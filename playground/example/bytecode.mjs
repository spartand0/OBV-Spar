import { createHash, generateKeyPairSync } from 'node:crypto'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import compiler from '../../src/index.cjs'

// Generate the real CLI package for the Node target running the site build.
// The demo signing key stays in this process.
export async function checkoutBytecode() {
  const root = mkdtempSync(join(tmpdir(), 'obv-bytecode-'))
  const out = join(root, 'release')
  try {
    const { privateKey, publicKey } = generateKeyPairSync('ed25519')
    await compiler.build({
      entry: fileURLToPath(new URL('./src/server.ts', import.meta.url)),
      out,
      customer: 'checkout-demo',
      guard: true,
      privateKey: privateKey.export({ type: 'pkcs8', format: 'pem' }),
    })
    const manifest = compiler.verify(out, publicKey, { guard: true })
    const output = {}
    for (const file of [
      ...Object.keys(manifest.files),
      'manifest.json',
      'signature.bin',
    ]) {
      output['release/' + file] = readFileSync(
        join(out, file),
        /\.(v8|bin)$/.test(file) ? 'base64' : 'utf8',
      )
    }
    output['verify.pem'] = publicKey.export({ type: 'spki', format: 'pem' })
    return {
      output,
      pin: createHash('sha256')
        .update(output['release/manifest.json'])
        .digest('hex'),
      flags: compiler.flags,
    }
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
}
