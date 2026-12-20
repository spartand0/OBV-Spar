import fs from 'node:fs'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { build } from 'esbuild'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
process.chdir(fileURLToPath(new URL('.', import.meta.url)))
const out = 'dist/'
fs.rmSync(out, { recursive: true, force: true })
fs.mkdirSync(out)
execFileSync('rustc', [
  '--edition=2021',
  '--target',
  'wasm32-unknown-unknown',
  '--crate-type=cdylib',
  '-C',
  'opt-level=s',
  '-C',
  'strip=symbols',
  '../rust/main.rs',
  '-o',
  out + 'compiler.wasm',
])
fs.copyFileSync('node_modules/esbuild-wasm/esbuild.wasm', out + 'esbuild.wasm')
for (const f of ['inter', 'jetbrains-mono', 'space-grotesk'])
  fs.copyFileSync(
    'node_modules/@fontsource-variable/' +
      f +
      '/files/' +
      f +
      '-latin-wght-normal.woff2',
    out + f + '.woff2',
  )
const built = await build({
  entryPoints: ['src/app.js', 'src/worker.js'],
  outdir: out,
  metafile: true,
  bundle: true,
  platform: 'browser',
  target: 'es2022',
  format: 'esm',
  minify: true,
  legalComments: 'eof',
  define: {
    __NODE_EXAMPLE__: JSON.stringify(
      fs.readFileSync('../src/editions.cjs', 'utf8'),
    ),
    __LAYOUTS__: JSON.stringify(fs.readFileSync('../src/layouts.cjs', 'utf8')),
    'process.env.NODE_ENV': '"production"',
  },
})
const notices = new Set(
  ['inter', 'space-grotesk', 'jetbrains-mono'].map(
    (f) =>
      f +
      '\n' +
      fs.readFileSync(
        'node_modules/@fontsource-variable/' + f + '/LICENSE',
        'utf8',
      ),
  ),
)
for (const file of Object.keys(built.metafile.inputs)) {
  const base = file.match(/^(.*node_modules\/(?:@[^/]+\/)?[^/]+)/)?.[1]
  if (!base) continue
  for (const license of fs
    .readdirSync(base)
    .filter((x) => /^(LICENSE|COPYING|OFL)(\..+)?$/i.test(x))) {
    notices.add(
      path.basename(base) +
        '\n' +
        fs.readFileSync(path.join(base, license), 'utf8'),
    )
  }
}
fs.writeFileSync(out + 'licenses.txt', Array.from(notices).join('\n\n'))
for (const f of ['index.html', 'style.css', 'mark.svg'])
  fs.copyFileSync(f, out + f)
fs.writeFileSync(out + '.nojekyll', '')
const assets = fs.readdirSync(out).filter((x) => !x.startsWith('.'))
const hash = createHash('sha256')
for (const file of assets) hash.update(fs.readFileSync(out + file))
const sw = fs.readFileSync('src/offline.js', 'utf8')
fs.writeFileSync(
  out + 'sw.js',
  sw
    .replace('BUILD_HASH', hash.update(sw).digest('hex').slice(0, 16))
    .replace('ASSET_LIST', JSON.stringify(assets)),
)
