const test = require('node:test'),
  assert = require('node:assert/strict')
const fs = require('node:fs'),
  os = require('node:os'),
  path = require('node:path')
const { pathToFileURL } = require('node:url')
const { execFileSync } = require('node:child_process')
const { build, seal, keygen, verify } = require('..')
function sample(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'spar-'))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  const p = (f) => path.join(dir, f)
  keygen(p('keys'))
  const write = (f, data) => {
    fs.writeFileSync(p(f), data)
    return p(f)
  }
  const pub = fs.readFileSync(p('keys/verify.pem'))
  const options = {
    privateKey: fs.readFileSync(p('keys/signing.pem')),
    out: p('dist'),
  }
  return { p, write, pub, options }
}
test('Node ESM preserves live exports, async, built-ins and top-level await', async (t) => {
  const { p, write, pub, options } = sample(t)
  const entry = write(
    'entry.ts',
    `import {basename} from 'node:path'
 export let count:number=await Promise.resolve(2)
 export function increment(){return ++count}
 export default basename('/a/b')`,
  )
  const meta = await build({
    ...options,
    entry,
    mode: 'portable',
    format: 'esm',
  })
  assert.deepEqual(verify(options.out, pub), meta)
  const m = await import(pathToFileURL(p('dist/index.mjs')))
  assert.equal(m.default, 'b')
  assert.equal(m.increment(), 3)
  assert.equal(m.count, 3)
})
for (const extension of ['tsx', 'jsx'])
  test(
    'browser ' +
      extension +
      ' bundles local JSX factory and excludes unused code',
    async (t) => {
      const { p, write, options } = sample(t)
      write(
        'element.js',
        'export const React={createElement:(tag,props,text)=>({tag,text})};export function unused(){return "PRIVATE_MARKER"}',
      )
      const entry = write(
        'ui.' + extension,
        `import {React} from './element'
 export const label=(s${extension === 'tsx' ? ':string' : ''})=><span>{s}</span>`,
      )
      await assert.rejects(
        build({ ...options, entry, platform: 'browser' }),
        /Bytecode/,
      )
      await build({ ...options, entry, platform: 'browser', mode: 'portable' })
      const source = fs.readFileSync(p('dist/index.mjs'), 'utf8')
      assert.doesNotMatch(source, /PRIVATE_MARKER|sourceMappingURL/)
      const m = await import(pathToFileURL(p('dist/index.mjs')))
      assert.deepEqual(m.label('hello'), { tag: 'span', text: 'hello' })
    },
  )
test('framework output preserves chunks, prevents unexpected files and symlinks', (t) => {
  const { p, write, pub, options } = sample(t)
  const entry = p('site')
  fs.mkdirSync(p('site/assets'), { recursive: true })
  write('site/index.html', '<script src="/assets/a.js"></script>')
  write('site/assets/a.js', 'console.log(1)')
  write('site/icon.bin', Buffer.from([1, 2, 255]))
  const meta = seal({ ...options, entry })
  assert.deepEqual(verify(options.out, pub), meta)
  assert.deepEqual(
    fs.readFileSync(p('dist/app/icon.bin')),
    Buffer.from([1, 2, 255]),
  )
  write('dist/app/assets/a.js', 'console.log(2)')
  assert.throws(() => verify(options.out, pub), /mismatch/)
  write('dist/app/assets/a.js', 'console.log(1)')
  write('dist/app/new.js', '1')
  assert.throws(() => verify(options.out, pub), /mismatch/)
  fs.unlinkSync(p('dist/app/new.js'))
  fs.symlinkSync(p('site/index.html'), p('dist/app/pointer'))
  assert.throws(() => verify(options.out, pub), /Unsupported/)
})
test('framework seal rejects sensitive files and nested destinations', (t) => {
  const { p, write, options } = sample(t)
  const entry = p('site')
  fs.mkdirSync(entry)
  for (const [name, data] of [
    ['.env.local', 'secret'],
    ['info.js.map', '{}'],
    ['app.js', '//# sourceMappingURL=data:foo'],
    ['secret.txt', '-----BEGIN PRIVATE KEY-----'],
  ]) {
    const f = write('site/' + name, data)
    assert.throws(
      () => seal({ ...options, entry }),
      /Disallowed|Private key|Source map/,
    )
    assert(!fs.existsSync(options.out))
    fs.unlinkSync(f)
  }
  assert.throws(
    () => seal({ ...options, entry, out: p('site/build') }),
    /outside/,
  )
})
test('build gate compares results and throws, then signs measurements', async (t) => {
  const { p, write, options, pub } = sample(t)
  const entry = write(
    'math.ts',
    'export function twice(x:number){if(x<0)throw Error("low");return x*2}',
  )
  const baseline = write(
    'ref.cjs',
    'exports.twice=x=>{if(x<0)throw Error("low");return x+x}',
  )
  const fixtures = write('args.json', '[[3],[-1],[0]]')
  const gate = { baseline, fixtures, exportName: 'twice', maxOverhead: 10000 }
  const meta = await build({ ...options, entry, gate })
  assert.equal(meta.measurement.fixtures, 3)
  assert.deepEqual(meta, verify(options.out, pub))
})
test('CLI refuses regression and mismatch without publishing', (t) => {
  const { p, write, options } = sample(t)
  const baseline = write('ref.cjs', 'module.exports=x=>x')
  const fixtures = write('args.json', '[[2]]')
  const compile = (src) =>
    execFileSync(
      process.execPath,
      [
        path.resolve(__dirname, '../src/cli.cjs'),
        'build',
        write('fn.cjs', src),
        '--key',
        p('keys/signing.pem'),
        '--out',
        options.out,
        '--baseline',
        baseline,
        '--fixtures',
        fixtures,
      ],
      { stdio: 'pipe' },
    )
  assert.throws(() => compile('module.exports=x=>x+1'), /Behavior mismatch/)
  assert.throws(
    () =>
      compile(
        'module.exports=x=>{let t=performance.now();while(performance.now()-t<0.02){}return x}',
      ),
    /Overhead budget/,
  )
  assert(!fs.existsSync(options.out))
})
test('explicit exports prune private ESM dependencies before bytecode generation', async (t) => {
  const { p, write, options } = sample(t)
  const priv = write(
    'internal.ts',
    'export function hidden(){return "INTERNAL_ONLY_93642"}',
  )
  const entry = write(
    'index.ts',
    'export {hidden} from "./internal";export function hello(){return "hello"}',
  )
  await build({ ...options, entry, expose: ['hello'], exclude: [priv] })
  assert(!fs.readFileSync(p('dist/module.v8')).includes('INTERNAL_ONLY_93642'))
  const result = execFileSync(
    process.execPath,
    [
      '--no-lazy',
      '--no-flush-bytecode',
      '-e',
      'console.log(Object.keys(require(process.argv[1])))',
      options.out,
    ],
    { encoding: 'utf8' },
  )
  assert.equal(result.trim(), "[ 'hello' ]")
  await assert.rejects(
    build({ ...options, entry, expose: ['missing'], out: p('bad') }),
    /No matching export/,
  )
  await assert.rejects(
    build({
      ...options,
      entry: write('a.cjs', 'exports.hello=1'),
      expose: ['hello'],
      out: p('bad'),
    }),
    /ESM entry/,
  )
})
test('embedded key material aborts the build', async (t) => {
  const { write, options } = sample(t)
  await assert.rejects(
    build({
      ...options,
      entry: write('a.cjs', 'module.exports="-----BEGIN PRIVATE KEY-----"'),
    }),
    /Private key/,
  )
  assert(!fs.existsSync(options.out))
})
