'use strict'
// Copied into guarded distributions. Only Node built-ins are needed on the host.
function inventory(root) {
  const fs = require('node:fs')
  const path = require('node:path')
  const crypto = require('node:crypto')
  const files = Object.create(null)
  function visit(rel) {
    for (const item of fs.readdirSync(path.join(root, rel), {
      withFileTypes: true,
    })) {
      const name = rel ? rel + '/' + item.name : item.name
      if (name.includes('\\')) throw Error('Invalid filename')
      if (name === 'manifest.json' || name === 'signature.bin') continue
      if (item.isDirectory()) {
        files[name] = null
        visit(name)
      } else if (item.isFile()) {
        files[name] = crypto
          .createHash('sha256')
          .update(fs.readFileSync(path.join(root, name)))
          .digest('hex')
      } else throw Error('Unexpected link or special file: ' + name)
    }
  }
  if (!fs.lstatSync(root).isDirectory())
    throw Error('Expected a regular directory')
  visit('')
  return files
}

function verifyGuard(root, key, inventoryFn, mode = 'guard') {
  const fs = require('node:fs'),
    path = require('node:path'),
    crypto = require('node:crypto')
  function read(name) {
    const f = path.join(root, name)
    if (!fs.lstatSync(f).isFile()) throw Error('Missing integrity data')
    return fs.readFileSync(f)
  }
  const bytes = read('manifest.json'),
    sig = read('signature.bin')
  const pub = crypto.createPublicKey(key)
  if (
    pub.asymmetricKeyType !== 'ed25519' ||
    !crypto.verify(null, bytes, pub, sig)
  )
    throw Error('Invalid release signature')
  const meta = JSON.parse(bytes)
  if (
    meta.format !== 1 ||
    meta.mode !== mode ||
    (mode === 'bytecode'
      ? meta.integrity !== 'continuous' ||
        !Object.hasOwn(meta.files, 'module.v8') ||
        !Object.hasOwn(meta.files, 'index.cjs')
      : !Array.isArray(meta.entries))
  )
    throw Error('Invalid guarded release')
  const actual = inventoryFn(root)
  if (
    Object.keys(actual).length !== Object.keys(meta.files).length ||
    Object.keys(actual).some(
      (name) =>
        !Object.hasOwn(meta.files, name) || actual[name] !== meta.files[name],
    )
  )
    throw Error('Release inventory mismatch')
  return meta
}

// A worker sweeps the entire tree even when a filesystem loses events.
// The sweep runs off the HTTP event loop. Its failure also stops the host.
function audit(root, inventoryFn, expected) {
  const { parentPort } = require('node:worker_threads')
  const fs = require('node:fs'),
    path = require('node:path'),
    crypto = require('node:crypto')
  const digest = (b) => crypto.createHash('sha256').update(b).digest('hex')
  const period = Object.keys(expected).length < 512 ? 1000 : 15000
  function scan() {
    const actual = inventoryFn(root)
    for (const name of ['manifest.json', 'signature.bin']) {
      const f = path.join(root, name)
      if (!fs.lstatSync(f).isFile()) throw Error('Invalid metadata')
      actual[name] = digest(fs.readFileSync(f))
    }
    if (
      Object.keys(actual).length !== Object.keys(expected).length ||
      Object.keys(actual).some(
        (name) =>
          !Object.hasOwn(expected, name) || actual[name] !== expected[name],
      )
    ) {
      parentPort.postMessage('changed')
      return
    }
    setTimeout(scan, period)
  }
  setTimeout(scan, period)
}

function monitor(root, publicKey, inventoryFn, verify, sweep, mode) {
  const fs = require('node:fs'),
    path = require('node:path'),
    crypto = require('node:crypto')
  const { Worker } = require('node:worker_threads')
  const digest = (b) => crypto.createHash('sha256').update(b).digest('hex')
  const owners = new Map()
  let expected
  function stop() {
    try {
      fs.writeSync(
        2,
        'Obv-Spar integrity check failed. Restore the signed release.\n',
      )
    } finally {
      process.exit(78)
    }
  }
  function check(rel) {
    if (!Object.hasOwn(expected, rel)) return stop()
    const file = path.join(root, rel)
    const stat = fs.lstatSync(file)
    if (expected[rel] === null) {
      if (!stat.isDirectory()) stop()
    } else if (
      !stat.isFile() ||
      digest(fs.readFileSync(file)) !== expected[rel]
    )
      stop()
  }
  function changed(event, filename) {
    try {
      // macOS can deliver a late rename for the release directory itself
      // after atomic publication. Verify the complete pinned inventory.
      if (
        !filename ||
        (event === 'rename' && filename === path.basename(root))
      ) {
        const actual = inventoryFn(root)
        if (Object.keys(actual).length + 2 !== Object.keys(expected).length)
          return stop()
        for (const name of Object.keys(expected)) {
          if (name === 'manifest.json' || name === 'signature.bin') check(name)
          else if (actual[name] !== expected[name]) return stop()
        }
        return
      }
      const rel = filename.split(path.sep).join('/')
      const watch = owners.get(rel)
      if (watch) watch()
      else check(rel) // Also covers assets, dependencies and cold modules.
    } catch {
      stop()
    }
  }
  let meta
  try {
    const listener = fs.watch(
      root,
      { recursive: mode === 'guard', persistent: false },
      changed,
    )
    listener.on('error', stop)
    const metadata = Object.fromEntries(
      ['manifest.json', 'signature.bin'].map((name) => [
        name,
        digest(fs.readFileSync(path.join(root, name))),
      ]),
    )
    meta = verify(root, publicKey, inventoryFn, mode)
    expected = Object.assign(Object.create(null), meta.files, metadata)
    for (const name of Object.keys(metadata)) check(name)
    const worker = new Worker(
      'const {workerData:d}=require("node:worker_threads");(' +
        sweep.toString() +
        ')(d.root,(' +
        inventoryFn.toString() +
        '),d.expected)',
      { eval: true, workerData: { root, expected } },
    )
    worker.on('message', stop)
    worker.on('error', stop)
    worker.on('exit', stop)
    worker.unref()
  } catch {
    stop()
  }
  return { meta, check, stop, owners }
}

function boot(root, { meta, check, stop, owners }) {
  const path = require('node:path')
  const members = new Set()
  // Each application module owns the next member of the signed ring.
  // No per-module file handles, no checks on request dispatch.
  function join(filename, peer) {
    const name = path.relative(root, filename).split(path.sep).join('/')
    if (members.has(name)) return
    try {
      const watch = () => {
        check(name)
        check(peer)
      }
      watch()
      owners.set(peer, watch)
      members.add(name)
    } catch {
      stop()
    }
  }
  if (require.main === module) {
    const entry = process.argv[2] || meta.entries[0]
    if (!meta.entries.includes(entry)) stop()
    const main = path.join(root, 'app', entry)
    process.argv.splice(1, 2, main)
    module.exports = join
    require('node:module').runMain()
  }
  return join
}

// Emit the same built-in-only monitor for flat V8 releases and application trees.
function monitorSource(publicKey, mode) {
  return `(${monitor})(__dirname,${JSON.stringify(publicKey)},${inventory},${verifyGuard},${audit},${JSON.stringify(mode)})`
}
module.exports = { inventory, verifyGuard, boot, monitorSource }
