import { zipSync } from 'fflate'
const bytes = (s) => new TextEncoder().encode(s)
const json = (x) => JSON.stringify(x, null, 2) + '\n'
const hex = (b) =>
  Array.from(new Uint8Array(b), (x) => x.toString(16).padStart(2, '0')).join('')
export const hash = async (data) =>
  hex(await crypto.subtle.digest('SHA-256', data))
let session
export async function sign(report, spec) {
  const ext = spec.format === 'esm' ? 'mjs' : 'cjs'
  const filename = 'index.' + ext
  const files = {
    [filename]: bytes(report.delivered),
    'package.json': bytes(
      json({
        private: true,
        type: ext === 'mjs' ? 'module' : 'commonjs',
        main: './' + filename,
      }),
    ),
  }
  const hashes = {}
  for (const [k, f] of Object.entries(files)) hashes[k] = await hash(f)
  const stats = report.stats
  const manifest = json({
    product: 'Obv-Spar',
    version: __OBV_VERSION__,
    format: 1,
    mode: 'portable',
    platform: 'node',
    moduleFormat: spec.format,
    customer: spec.customer,
    edition:
      ['node', 'bundle'].includes(spec.kind) || spec.edition === 'Base'
        ? undefined
        : spec.edition,
    outcomesOnly: report.outcomesOnly || undefined,
    isolation: ['node', 'bundle'].includes(spec.kind)
      ? undefined
      : {
          modules: 1,
          functions: stats.functions,
          rows: stats.rows,
          machines: stats.machines,
          transitions: stats.transitions,
        },
    files: hashes,
  })
  files['manifest.json'] = bytes(manifest)
  let pub = null
  try {
    session ??= await crypto.subtle.generateKey({ name: 'Ed25519' }, false, [
      'sign',
      'verify',
    ])
    files['signature.bin'] = new Uint8Array(
      await crypto.subtle.sign(
        'Ed25519',
        session.privateKey,
        files['manifest.json'],
      ),
    )
    pub = new Uint8Array(
      await crypto.subtle.exportKey('spki', session.publicKey),
    )
  } catch {
    delete files['signature.bin']
  }
  const result = { files, pub, manifest, filename, digest: hashes[filename] }
  if (pub && !(await verify(result)))
    throw Error('Signature verification failed')
  return result
}
export async function verify({ files, pub }, tamper = false) {
  if (!pub) return false
  const key = await crypto.subtle.importKey(
    'spki',
    pub,
    { name: 'Ed25519' },
    false,
    ['verify'],
  )
  if (
    !(await crypto.subtle.verify(
      'Ed25519',
      key,
      files['signature.bin'],
      files['manifest.json'],
    ))
  )
    return false
  const { files: hashes } = JSON.parse(
    new TextDecoder().decode(files['manifest.json']),
  )
  for (const [k, d] of Object.entries(hashes)) {
    const data = files[k].slice()
    if (tamper) data[0] ^= 1
    if ((await hash(data)) !== d) return false
  }
  return true
}
export function zip({ files, pub }) {
  if (!pub)
    throw Error('Ed25519 is unavailable. Download the JS module instead.')
  const all = {}
  for (const [k, data] of Object.entries(files)) all['client/' + k] = data
  all['verify.pem'] = bytes(
    '-----BEGIN PUBLIC KEY-----\n' +
      btoa(String.fromCharCode(...pub)) +
      '\n-----END PUBLIC KEY-----\n',
  )
  all['README.txt'] = bytes(
    'Obv-Spar browser demo\n\nCheck locally with obv-spar verify client --public-key verify.pem\nThe public key is from a temporary browser session. Obtain a trusted key independently for production.\n',
  )
  return zipSync(all)
}
export function download(filename, data) {
  const url = URL.createObjectURL(
    new Blob([data], { type: 'application/octet-stream' }),
  )
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 30000)
}
