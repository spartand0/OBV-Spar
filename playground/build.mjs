import fs from 'node:fs'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { build, transform } from 'esbuild'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { checkoutBytecode } from './example/bytecode.mjs'
process.chdir(fileURLToPath(new URL('.', import.meta.url)))
const { version } = JSON.parse(fs.readFileSync('../package.json', 'utf8'))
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
const fonts = ['inter', 'jetbrains-mono', 'manrope']
for (const f of fonts)
  fs.copyFileSync(
    'node_modules/@fontsource-variable/' +
      f +
      '/files/' +
      f +
      '-latin-wght-normal.woff2',
    out + f + '.woff2',
  )
fs.copyFileSync(
  'node_modules/@fontsource/instrument-serif/files/instrument-serif-latin-400-italic.woff2',
  out + 'serif.woff2',
)
const css = ['style.css', 'studio.css', 'bytes.css']
  .map((f) => fs.readFileSync(f, 'utf8'))
  .join('\n')
fs.writeFileSync(
  out + 'style.css',
  (await transform(css, { loader: 'css', minify: true })).code,
)
fs.writeFileSync(
  out + 'home.css',
  (
    await transform(fs.readFileSync('home.css', 'utf8'), {
      loader: 'css',
      minify: true,
    })
  ).code,
)
const sample = await checkoutBytecode()
sample.input = Object.fromEntries(
  ['src/discount.ts', 'src/server.ts', 'src/package.json'].map((f) => [
    f,
    fs.readFileSync('example/' + f, 'utf8'),
  ]),
)
const built = await build({
  entryPoints: ['src/app.js', 'src/home.js', 'src/worker.js'],
  outdir: out,
  metafile: true,
  bundle: true,
  platform: 'browser',
  target: 'es2022',
  format: 'esm',
  minify: true,
  legalComments: 'eof',
  define: {
    __OBV_VERSION__: JSON.stringify(version),
    __CHECKOUT__: JSON.stringify(sample),
    __NODE_EXAMPLE__: JSON.stringify(
      fs.readFileSync('../src/editions.cjs', 'utf8'),
    ),
    __LAYOUTS__: JSON.stringify(fs.readFileSync('../src/layouts.cjs', 'utf8')),
    'process.env.NODE_ENV': '"production"',
  },
})
const notices = new Set(
  fonts.map(
    (f) =>
      f +
      '\n' +
      fs.readFileSync(
        'node_modules/@fontsource-variable/' + f + '/LICENSE',
        'utf8',
      ),
  ),
)
notices.add(
  'Instrument Serif\n' +
    fs.readFileSync(
      'node_modules/@fontsource/instrument-serif/LICENSE',
      'utf8',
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
fs.copyFileSync('mark.svg', out + 'mark.svg')
fs.writeFileSync(
  out + 'editor.html',
  fs.readFileSync('editor.html', 'utf8').replace('__OBV_VERSION__', version),
)
fs.writeFileSync(
  out + 'index.html',
  fs
    .readFileSync('index.html', 'utf8')
    .replace('<!-- compiler -->', () =>
      fs.readFileSync('compiler.svg', 'utf8'),
    ),
)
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
