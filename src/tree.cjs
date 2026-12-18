'use strict'
const fs = require('node:fs')
const path = require('node:path')
const { digest, sign } = require('./signatures.cjs')

// A framework owns chunk names, import paths and integrity attributes.
// Preserve its bytes and keep signatures outside its web root.
function inventory(dir, copyTo) {
  const items = []
  function visit(base, relative) {
    if (!fs.lstatSync(base).isDirectory())
      throw Error('Expected a regular directory')
    for (const name of fs.readdirSync(base).sort()) {
      const rel = relative ? relative + '/' + name : name
      const file = path.join(base, name)
      const stat = fs.lstatSync(file)
      if (stat.isSymbolicLink() || !(stat.isFile() || stat.isDirectory()))
        throw Error('Unsupported file type: ' + rel)
      if (
        /^\.(git|npmrc|netrc|ssh|aws|yarnrc|yarnrc\.yml)$|^\.env(?:\.|$)|^id_(?:rsa|ed25519|ecdsa)$|\.(?:pem|key|pfx|p12|map|jks|keystore)(?:\.gz|\.br)?$/i.test(
          name,
        )
      )
        throw Error('Disallowed release file: ' + rel)
      const dest = copyTo && path.join(copyTo, rel)
      if (stat.isDirectory()) {
        if (dest) fs.mkdirSync(dest)
        visit(file, rel)
      } else {
        const data = fs.readFileSync(file)
        require('./scan.cjs').scan(data)
        items.push(['app/' + rel, digest(data)])
        if (dest)
          fs.writeFileSync(dest, data, { flag: 'wx', mode: stat.mode & 0o777 })
      }
    }
  }
  visit(dir, '')
  if (!items.length) throw Error('Empty framework output')
  return Object.fromEntries(items)
}
function seal({ entry, out, privateKey }) {
  const root = fs.realpathSync(entry)
  const dest = path.resolve(out)
  if (fs.existsSync(dest)) throw Error('Destination already exists')
  let parent = path.dirname(dest)
  while (!fs.existsSync(parent)) parent = path.dirname(parent)
  const relative = path.relative(root, fs.realpathSync(parent))
  if (
    !relative ||
    (relative !== '..' &&
      !relative.startsWith('..' + path.sep) &&
      !path.isAbsolute(relative))
  )
    throw Error('Output must be outside the input tree')
  fs.mkdirSync(path.dirname(dest), { recursive: true })
  const stage = fs.mkdtempSync(dest + '.build-')
  try {
    const app = path.join(stage, 'app')
    fs.mkdirSync(app)
    const files = inventory(root, app)
    const meta = sign(
      stage,
      {
        product: 'Obv-Spar',
        format: 1,
        version: require('../package.json').version,
        mode: 'tree',
      },
      privateKey,
      files,
    )
    if (fs.existsSync(dest)) throw Error('Destination already exists')
    fs.renameSync(stage, dest)
    return meta
  } finally {
    fs.rmSync(stage, { recursive: true, force: true })
  }
}
module.exports = { seal, inventory }
