'use strict'
const fs = require('node:fs')
const path = require('node:path')
const { spawnSync } = require('node:child_process')
const { verify, digest } = require('./signatures.cjs')
const { scan } = require('./scan.cjs')
function tar(args) {
  const { status, error, stdout, stderr } = spawnSync('tar', args, {
    timeout: 60000,
    encoding: 'utf8',
    env: {
      PATH: process.env.PATH,
      COPYFILE_DISABLE: '1',
      SystemRoot: process.env.SystemRoot,
    },
  })
  if (error || status !== 0) throw error || Error('CI tar failed ' + stderr)
  return stdout
}
// Package only independently verified Node bytecode files. A workspace,
// framework tree or portable output must never become a delivery by accident.
function archive({ entry, out, publicKey, customer, target, pin }) {
  if (!entry || !out || !publicKey || !customer || !target)
    throw Error(
      'Specify release directory, archive output, trusted key, customer and target',
    )
  const meta = verify(entry, publicKey, { customer, pin })
  if (
    meta.product !== 'Obv-Spar' ||
    meta.mode !== 'bytecode' ||
    meta.moduleFormat !== 'cjs' ||
    meta.platform !== 'node'
  )
    throw Error('CI delivery requires Node bytecode')
  const rt = meta.runtime
  const actual = [rt.platform, rt.arch, rt.node].join('-')
  if (actual !== target)
    throw Error('Build target mismatch. Compiled for ' + actual)
  const files = ['index.cjs', 'module.v8', 'package.json']
  if (Object.hasOwn(meta.files, 'NOTICE.txt')) files.push('NOTICE.txt')
  if (
    Object.keys(meta.files).length !== files.length ||
    files.some((f) => !Object.hasOwn(meta.files, f))
  )
    throw Error('Unexpected runtime inventory')
  files.push('manifest.json', 'signature.bin')
  const dest = path.resolve(out),
    parent = path.dirname(dest)
  if (fs.existsSync(dest)) throw Error('Archive destination already exists')
  if (!dest.endsWith('.tgz') && !dest.endsWith('.tar.gz'))
    throw Error('Expected .tgz or .tar.gz')
  const root = fs.realpathSync(entry)
  // Check the closest existing ancestor before creating any output directories.
  let dir = parent
  while (!fs.existsSync(dir)) dir = path.dirname(dir)
  const ancestor = fs.realpathSync(dir)
  if (root === ancestor || ancestor.startsWith(root + path.sep))
    throw Error('Place the archive outside the release directory')
  fs.mkdirSync(parent, { recursive: true })
  const work = fs.mkdtempSync(path.join(parent, '.obv-archive-'))
  const staged = path.join(work, 'payload.tgz')
  const clean = path.join(work, 'clean')
  const unpacked = path.join(work, 'test')
  try {
    fs.mkdirSync(clean)
    fs.mkdirSync(unpacked)
    for (const file of files) {
      const data = fs.readFileSync(path.join(entry, file))
      if (file !== 'signature.bin') scan(data)
      const destFile = path.join(clean, file)
      fs.writeFileSync(destFile, data, { flag: 'wx' })
      fs.chmodSync(destFile, 0o644)
      fs.utimesSync(destFile, 0, 0)
    }
    const fingerprint = digest(
      fs.readFileSync(path.join(clean, 'manifest.json')),
    )
    const expected = { customer, pin: pin ?? fingerprint }
    verify(clean, publicKey, expected)
    // Never expose the CI user, group, ACLs or extended attributes via tar headers.
    const version = tar(['--version'])
    const ownership = /bsdtar/i.test(version)
      ? ['--uid', '0', '--gid', '0', '--uname', 'root', '--gname', 'root']
      : ['--numeric-owner', '--owner=0', '--group=0']
    tar([
      '-czf',
      staged,
      '--format',
      'ustar',
      ...ownership,
      '-C',
      clean,
      ...files,
    ])
    tar(['-xzf', staged, '-C', unpacked])
    verify(unpacked, publicKey, expected)
    const sha256 = digest(fs.readFileSync(staged))
    // Same-filesystem link publishes complete bytes and fails if out exists.
    fs.linkSync(staged, dest)
    return { customer, target, pin: fingerprint, sha256, files }
  } finally {
    fs.rmSync(work, { recursive: true, force: true })
  }
}
module.exports = { archive }
