'use strict'
const fs = require('node:fs')
const path = require('node:path')
const crypto = require('node:crypto')
const digest = (bytes) =>
  crypto.createHash('sha256').update(bytes).digest('hex')

function file(dir, name) {
  const p = path.join(dir, name)
  if (!fs.lstatSync(p).isFile())
    throw new Error('Expected regular file: ' + name)
  return fs.readFileSync(p)
}
function keygen(dir) {
  const { privateKey, publicKey } = crypto.generateKeyPairSync('ed25519')
  fs.mkdirSync(path.dirname(path.resolve(dir)), { recursive: true })
  fs.mkdirSync(dir, { mode: 0o700 })
  fs.writeFileSync(
    path.join(dir, 'signing.pem'),
    privateKey.export({ format: 'pem', type: 'pkcs8' }),
    { mode: 0o600, flag: 'wx' },
  )
  fs.writeFileSync(
    path.join(dir, 'verify.pem'),
    publicKey.export({ format: 'pem', type: 'spki' }),
    { flag: 'wx' },
  )
}
function sign(dir, metadata, privateKey, inventory) {
  const key = crypto.createPrivateKey(privateKey)
  if (key.asymmetricKeyType !== 'ed25519')
    throw new Error('Use an Ed25519 signing key')
  const files =
    inventory ??
    Object.fromEntries(
      fs
        .readdirSync(dir)
        .sort()
        .map((name) => [name, digest(file(dir, name))]),
    )
  const manifest = Buffer.from(
    JSON.stringify({ ...metadata, files }, null, 2) + '\n',
  )
  fs.writeFileSync(path.join(dir, 'manifest.json'), manifest)
  fs.writeFileSync(
    path.join(dir, 'signature.bin'),
    crypto.sign(null, manifest, key),
  )
  return verify(dir, crypto.createPublicKey(key))
}
function verify(dir, publicKey, expected = {}) {
  if (
    !expected ||
    typeof expected !== 'object' ||
    Array.isArray(expected) ||
    (expected.outcomesOnly !== undefined && expected.outcomesOnly !== true) ||
    (expected.guard !== undefined && expected.guard !== true) ||
    Object.keys(expected).some(
      (k) => !['pin', 'customer', 'outcomesOnly', 'guard'].includes(k),
    )
  )
    throw Error('Invalid verification expectations')
  if (!fs.lstatSync(dir).isDirectory())
    throw Error('Expected a regular release directory')
  const key =
    publicKey instanceof crypto.KeyObject
      ? publicKey
      : crypto.createPublicKey(publicKey)
  if (key.asymmetricKeyType !== 'ed25519')
    throw Error('Expected Ed25519 public key')
  const bytes = file(dir, 'manifest.json')
  if (
    key.asymmetricKeyType !== 'ed25519' ||
    !crypto.verify(null, bytes, key, file(dir, 'signature.bin'))
  )
    throw new Error('Release signature verification failed')
  const meta = JSON.parse(bytes)
  if (meta.mode === 'guard' && !expected.outcomesOnly) {
    if (expected.customer !== undefined && expected.customer !== meta.customer)
      throw Error('Customer mismatch')
    return require('./guard.cjs').verifyGuarded(
      dir,
      key.export({ type: 'spki', format: 'pem' }),
      { pin: expected.pin },
    )
  }
  if (
    expected.guard &&
    (meta.mode !== 'bytecode' ||
      meta.integrity !== 'continuous' ||
      !meta.files?.['module.v8'] ||
      !meta.files?.['index.cjs'])
  )
    throw Error('Expected signed bytecode with continuous integrity checks')
  if (expected.outcomesOnly) {
    const entry = meta.moduleFormat === 'esm' ? 'index.mjs' : 'index.cjs'
    if (
      meta.outcomesOnly !== true ||
      meta.mode !== 'portable' ||
      meta.isolation?.modules !== 1 ||
      !Number.isSafeInteger(meta.isolation.functions) ||
      meta.isolation.functions < 1 ||
      !Number.isSafeInteger(meta.isolation.rows) ||
      meta.isolation.rows < meta.isolation.functions ||
      meta.isolation.machines !== 0 ||
      !meta.files ||
      Object.keys(meta.files).length !== 2 ||
      !Object.hasOwn(meta.files, entry) ||
      !Object.hasOwn(meta.files, 'package.json')
    )
      throw Error('Expected a signed outcomes-only release')
  }
  if (expected.pin !== undefined && digest(bytes) !== expected.pin)
    throw Error('Release pin mismatch')
  if (expected.customer !== undefined && expected.customer !== meta.customer)
    throw Error('Customer mismatch')
  if (
    meta.format !== 1 ||
    !['bytecode', 'portable', 'tree'].includes(meta.mode)
  )
    throw new Error('Unsupported Obv-Spar manifest')
  if (meta.mode === 'tree') {
    if (
      JSON.stringify(fs.readdirSync(dir).sort()) !==
      JSON.stringify(['app', 'manifest.json', 'signature.bin'])
    )
      throw Error('Unexpected release files')
    const actual = require('./tree.cjs').inventory(path.join(dir, 'app'))
    if (!require('node:util').isDeepStrictEqual(meta.files, actual))
      throw Error('Framework file set or hash mismatch')
    return meta
  }
  const names = Object.keys(meta.files)
  const actual = fs.readdirSync(dir).sort()
  if (
    JSON.stringify(actual) !==
    JSON.stringify([...names, 'manifest.json', 'signature.bin'].sort())
  )
    throw new Error('Missing or unexpected release files')
  for (const name of names) {
    if (digest(file(dir, name)) !== meta.files[name])
      throw new Error('Hash mismatch: ' + name)
  }
  return meta
}
module.exports = { keygen, sign, verify, digest }
