'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const os = require('node:os')
const { execFileSync } = require('node:child_process')
const { build, verify, keygen, archive, flags } = require('..')
function project(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'obv-rust-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  const file = (n) => path.join(root, n)
  const write = (n, data) => fs.writeFileSync(file(n), data)
  keygen(file('keys'))
  fs.mkdirSync(file('vendor'))
  write(
    'index.ts',
    'import {score,session} from "./vendor/one";import {discount} from "./vendor/two";export {score,session,discount}; export function quote(x){return [score("a",x),score("b",x),discount(x),session()("reset")]}',
  )
  write(
    'vendor/one.ts',
    `
 import {machine} from ${JSON.stringify(require.resolve('../src/model.cjs'))}
 export const score=(unit:string,x:number)=>unit==="b"?x<37?true:null:x>100?17:"small"
 export const session=machine(0,(s,e)=>e==="reset"?[0,"ready"]:e==="fail"?[2,"blocked"]:[1,"blocked"])
 `,
  )
  write('vendor/two.js', 'export const discount = x => x === 0 ? 0 : x + 0.375')
  write(
    'policy.json',
    JSON.stringify({
      private: ['vendor'],
      modules: [
        {
          file: 'vendor/one.ts',
          functions: { score: [['a', 'b'], { min: -11, max: 512 }] },
          machines: { session: ['reset', 'fail', 'cancel'] },
        },
        {
          file: 'vendor/two.js',
          functions: { discount: [{ min: 0, max: 35 }] },
        },
      ],
    }),
  )
  return {
    file,
    publicKey: fs.readFileSync(file('keys/verify.pem')),
    options: {
      entry: file('index.ts'),
      out: file('client'),
      privateKey: fs.readFileSync(file('keys/signing.pem')),
      policy: file('policy.json'),
    },
  }
}
for (const edition of 'ABCD') {
  const workflow = 'BD'.includes(edition)
  for (const mode of ['bytecode', 'portable']) {
    test(
      edition + ' multi-module replay and private report ' + mode,
      async (t) => {
        const { file, options, publicKey } = project(t)
        let report
        const meta = await build({
          ...options,
          edition,
          mode,
          ...(workflow ? { expose: ['quote'] } : {}),
          ...(mode === 'portable'
            ? { platform: 'browser', format: 'esm' }
            : {}),
          onAssessment: (r) => {
            report = r
          },
        })
        assert.equal(meta.edition, edition)
        assert.equal(meta.isolation.modules, 2)
        assert.equal(meta.isolation.emittedStates, workflow ? 1 : 3)
        assert.equal(report.workflow, workflow)
        const decisions = report.modules
          .flat()
          .filter((x) => x.kind !== 'machine')
        assert.equal(decisions.length, 2)
        assert.equal(
          decisions.some((d) => d.witnesses > 0),
          'CD'.includes(edition),
        )
        assert.deepEqual(
          decisions.find((d) => d.cells > 1000).probes.map((p) => p.queries),
          [64, 256, 1024],
        )
        assert.deepEqual(verify(options.out, publicKey), meta)
        assert(!JSON.stringify(meta).includes('probes'))
        assert(!Object.keys(meta.files).some((k) => k.endsWith('.node')))
        if (mode === 'bytecode') {
          const target = [
            process.platform,
            process.arch,
            process.versions.node,
          ].join('-')
          archive({
            entry: options.out,
            out: file('app.tgz'),
            publicKey,
            target,
            customer: 'default',
          })
        }
        const run = `
      import assert from 'node:assert/strict'
      const api=${mode === 'portable' ? 'await import("./client/index.mjs")' : '(await import("./client/index.cjs")).default'}
      assert.deepEqual(Object.keys(api).sort(),${JSON.stringify(workflow ? ['quote'] : ['discount', 'quote', 'score', 'session'])})
      for(let x=0;x<=35;x++)assert.deepEqual(api.quote(x),['small',true,x?x+0.375:0,'ready'])
      assert.throws(()=>api.quote(-2),RangeError)
      if(api.score){
        for(let x=-11;x<=512;x++){
          assert.equal(api.score('a',x),x>100?17:'small')
          assert.equal(api.score('b',x),x<37?true:null)
        }
        assert.throws(()=>api.score('c',1),RangeError)
        assert.throws(()=>api.score('a',0,0),RangeError)
        const step=api.session()
        assert.equal(step('cancel'),'blocked')
        assert.throws(()=>step('unknown'),RangeError)
        assert.equal(step('reset'),'ready')
      }
    `
        execFileSync(
          process.execPath,
          [...flags, '--no-addons', '--input-type=module', '-e', run],
          { cwd: file('.') },
        )
      },
    )
  }
}
test('incomplete or overly broad workflow policies fail closed', async (t) => {
  const { options, file } = project(t)
  await assert.rejects(build({ ...options, edition: 'Z' }), /edition/)
  await assert.rejects(build({ ...options, edition: 'B' }), /expose/)
  await assert.rejects(
    build({ ...options, edition: 'D', expose: ['score'] }),
    /helper/,
  )
  await assert.rejects(
    build({ ...options, edition: 'B', policy: undefined }),
    /edition/,
  )
  fs.writeFileSync(file('policy.json'), JSON.stringify({ private: ['vendor'] }))
  await assert.rejects(
    build({ ...options, edition: 'D', expose: ['quote'] }),
    /bounded/,
  )
  assert(!fs.existsSync(options.out))
})
test('assessment can stop publication', async (t) => {
  const { options } = project(t)
  await assert.rejects(
    build({
      ...options,
      edition: 'A',
      onAssessment() {
        throw Error('rejected by release check')
      },
    }),
    /rejected by release check/,
  )
  assert(!fs.existsSync(options.out))
})
