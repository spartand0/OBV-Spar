'use strict'
const fs = require('node:fs')
const path = require('node:path')
const crypto = require('node:crypto')
const {
  inventory,
  verifyGuard,
  boot,
  monitorSource,
} = require('./guard-runtime.cjs')
const { digest } = require('./signatures.cjs')

function checkDestination(dest, inputs) {
  if (fs.existsSync(dest)) throw Error('Destination exists')
  let ancestor = path.dirname(dest)
  while (!fs.existsSync(ancestor)) ancestor = path.dirname(ancestor)
  const parent = fs.realpathSync(ancestor)
  for (const root of inputs.filter(Boolean)) {
    if (parent === root || parent.startsWith(root + path.sep))
      throw Error('Destination must be outside inputs')
  }
}
function guard({ entry, out, entries, privateKey, dependencies, customer }) {
  const src = fs.realpathSync(entry)
  const dest = path.resolve(out)
  if (!Array.isArray(entries) || !entries.length)
    throw Error('Specify at least one CommonJS entry')
  const deps = dependencies && fs.realpathSync(dependencies)
  checkDestination(dest, [src, deps])
  const key = crypto.createPrivateKey(privateKey)
  if (key.asymmetricKeyType !== 'ed25519')
    throw Error('Expected Ed25519 signing key')
  const pub = crypto
    .createPublicKey(key)
    .export({ type: 'spki', format: 'pem' })
    .toString()
  fs.mkdirSync(path.dirname(dest), { recursive: true })
  const stage = fs.mkdtempSync(dest + '.build-')
  try {
    const app = path.join(stage, 'app')
    fs.mkdirSync(app)
    const originals = require('./tree.cjs').inventory(src, app)
    const modules = Object.keys(originals).filter((f) => /\.(c?js)$/.test(f))
    if (
      Object.keys(originals).some(
        (f) => f.endsWith('.mjs') || f.includes('/node_modules/'),
      ) ||
      entries.some((e) => !modules.includes('app/' + e))
    )
      throw Error('Expected staged CommonJS application and valid entries')
    for (const f of Object.keys(originals)) {
      if (
        f.endsWith('/package.json') &&
        JSON.parse(fs.readFileSync(path.join(stage, f))).type === 'module'
      )
        throw Error('Guard requires CommonJS')
    }
    const launcher = path.join(stage, 'guard.cjs')
    fs.writeFileSync(
      launcher,
      `'use strict'\nmodule.exports=(${boot})(__dirname,${monitorSource(pub, 'guard')})\n`,
    )
    const pin = digest(fs.readFileSync(launcher))
    modules.forEach((file, i) => {
      const target = path.join(stage, file)
      const source = fs.readFileSync(target, 'utf8')
      const ast = require('acorn').parse(source, {
        sourceType: 'commonjs',
        ecmaVersion: 'latest',
        allowHashBang: true,
      })
      // Keep the shebang and all directive prologues (especially strict mode).
      let pos = source.startsWith('#!') ? source.indexOf('\n') + 1 : 0
      for (const node of ast.body) {
        if (node.directive === undefined) break
        pos = node.end
      }
      const loader = path
        .relative(path.dirname(target), launcher)
        .split(path.sep)
        .join('/')
      const next = modules[(i + 1) % modules.length]
      // An unchanged leaf also authenticates its verifier when a replacement
      // entry point imports the leaf directly, without using the launcher.
      const hook =
        ';((g)=>{try{if(require("node:crypto").hash("sha256",require("node:fs").readFileSync(g))!==' +
        JSON.stringify(pin) +
        ')throw Error();require(g)(__filename,' +
        JSON.stringify(next) +
        ')}catch{require("node:process").exit(78)}})(require("node:path").resolve(__dirname,' +
        JSON.stringify(loader) +
        '));\n'
      fs.writeFileSync(target, source.slice(0, pos) + hook + source.slice(pos))
    })
    if (deps) {
      if (!fs.statSync(deps).isDirectory())
        throw Error('Expected production dependency directory')
      // Only regular files may be copied from internal bin links.
      function copy(dir, to) {
        fs.mkdirSync(to)
        for (const item of fs.readdirSync(dir, { withFileTypes: true })) {
          const src = path.join(dir, item.name),
            dst = path.join(to, item.name)
          if (item.isDirectory()) copy(src, dst)
          else if (item.isFile()) fs.copyFileSync(src, dst)
          else if (item.isSymbolicLink()) {
            const real = fs.realpathSync(src)
            if (
              !real.startsWith(deps + path.sep) ||
              !fs.statSync(real).isFile()
            )
              throw Error('Invalid dependency link')
            fs.copyFileSync(real, dst)
          } else throw Error('Unexpected dependency type')
        }
      }
      copy(deps, path.join(stage, 'node_modules'))
    }
    const files = inventory(stage)
    const meta = {
      format: 1,
      mode: 'guard',
      product: 'Obv-Spar',
      version: require('../package.json').version,
      integrity: 'continuous',
      customer,
      compiler: customer === undefined ? undefined : 'X',
      entries,
      modules: modules.length,
      files,
    }
    const bytes = Buffer.from(JSON.stringify(meta) + '\n')
    fs.writeFileSync(path.join(stage, 'manifest.json'), bytes)
    fs.writeFileSync(
      path.join(stage, 'signature.bin'),
      crypto.sign(null, bytes, key),
    )
    verifyGuard(stage, pub, inventory)
    if (fs.existsSync(dest)) throw Error('Destination exists')
    fs.renameSync(stage, dest)
    return {
      modules: modules.length,
      files: Object.values(files).filter(Boolean).length,
      pin: digest(bytes),
      launcher: digest(fs.readFileSync(path.join(dest, 'guard.cjs'))),
    }
  } finally {
    fs.rmSync(stage, { recursive: true, force: true })
  }
}

function verifyGuarded(dir, key, { pin } = {}) {
  const meta = verifyGuard(dir, key, inventory)
  if (
    pin !== undefined &&
    digest(fs.readFileSync(path.join(dir, 'manifest.json'))) !== pin
  )
    throw Error('Release pin mismatch')
  return meta
}
module.exports = { guard, verifyGuarded, checkDestination }
