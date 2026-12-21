'use strict'
// Parsing and printing only. No application module is loaded here.
const fs = require('node:fs')
const path = require('node:path')
const acorn = require('acorn')
const walk = require('acorn-walk')
const esbuild = require('esbuild')
const { scan, scanProgram } = require('../src/scan.cjs')
const [mode, dir] = process.argv.slice(2)
const jsPath = (name) => name.replace(/\.(ts|mjs)$/, '.js')

async function parse(file, names) {
  let code = fs.readFileSync(path.join(dir, file), 'utf8')
  scan(code)
  const options = {
    ecmaVersion: 'latest',
    sourceType: 'commonjs',
    allowHashBang: true,
  }
  let ast
  if (!/\.(ts|mjs)$/.test(file)) {
    try {
      ast = acorn.parse(code, options)
    } catch (error) {
      if (!file.endsWith('.js')) throw error
    }
  }
  if (!ast) {
    const transform = await esbuild.transform(code, {
      loader: file.endsWith('.ts') ? 'ts' : 'js',
      target: 'node22',
      format: 'cjs',
      platform: 'node',
      legalComments: 'inline',
    })
    if (transform.warnings.length) throw Error(transform.warnings[0].text)
    code = transform.code
    ast = acorn.parse(code, options)
  }
  scanProgram(ast)
  const data = {
    file: jsPath(file),
    code,
    imports: [],
    dynamic: 0,
    env: [],
    math: [],
    functions: Object.create(null),
    dict: Object.create(null),
  }
  const id = (n) => (n?.type === 'Identifier' ? n.name : null)
  const literal = (n) =>
    n?.type === 'Literal' && typeof n.value === 'string' ? n.value : null
  function flag(n) {
    if (n?.type !== 'BinaryExpression') return
    const { left: l, right: r, operator: op } = n
    if (
      ['===', '!=='].includes(op) &&
      literal(r) !== null &&
      !l.computed &&
      !l.object?.computed &&
      id(l.property) &&
      id(l.object?.property) === 'env' &&
      id(l.object.object) === 'process'
    )
      return [op, l.property.name, r.value]
  }
  function add(node, parents) {
    const p = literal(node)
    if (p === null) {
      data.dynamic++
      return
    }
    const guards = []
    for (let i = 0; i + 1 < parents.length; i++) {
      const branch = parents[i],
        child = parents[i + 1]
      if (
        branch.type !== 'IfStatement' &&
        branch.type !== 'ConditionalExpression'
      )
        continue
      const check = flag(branch.test)
      if (check && child !== branch.test)
        guards.push([...check, child === branch.consequent])
    }
    data.imports.push({ spec: p, start: node.start, end: node.end, guards })
  }
  let processShadowed = false
  walk.ancestor(ast, {
    VariableDeclarator(n) {
      if (id(n.id) === 'process') processShadowed = true
    },
    Function(n) {
      if (n.params.some((x) => id(x) === 'process')) processShadowed = true
    },
    CallExpression(n, parents) {
      if (
        id(n.callee) === 'require' ||
        (id(n.callee.object) === 'require' &&
          id(n.callee.property) === 'resolve')
      )
        add(n.arguments[0], parents)
      if (id(n.callee) === 'eval') data.dynamic++
    },
    ImportExpression(n, parents) {
      add(n.source, parents)
    },
    BinaryExpression(n) {
      const { left: l, right: r, operator: op, start, end } = n
      if (
        l.type === 'Literal' &&
        r.type === 'Literal' &&
        typeof l.value === 'number' &&
        typeof r.value === 'number' &&
        ['+', '-', '*', '/', '%'].includes(op)
      )
        data.math.push([start, end, op, l.value, r.value])
      const check = flag(n)
      if (check) data.env.push([start, end, ...check])
    },
  })
  if (processShadowed && data.env.length)
    throw Error(file + ': ambiguous process binding')
  if (names.length)
    for (const n of ast.body)
      if (n.kind === 'const')
        for (const d of n.declarations) {
          const init = d.init
          if (
            id(d.id) &&
            init?.type === 'CallExpression' &&
            id(init.callee.object) === 'Object' &&
            id(init.callee.property) === 'freeze' &&
            !init.callee.computed &&
            init.arguments[0]?.type === 'ObjectExpression'
          ) {
            const fields = init.arguments[0].properties
            if (
              fields.every(
                (p) =>
                  p.kind === 'init' &&
                  !p.computed &&
                  id(p.key) &&
                  p.value.type === 'Literal' &&
                  !p.value.regex &&
                  !p.value.bigint,
              )
            )
              data.dict[d.id.name] = Object.fromEntries(
                fields.map((p) => [p.key.name, p.value.value]),
              )
          }
        }
  for (const n of ast.body)
    if (n.type === 'FunctionDeclaration' && names.includes(n.id.name)) {
      if (Object.hasOwn(data.functions, n.id.name) || n.generator || n.async)
        throw Error(file + ': unsupported function declaration')
      data.functions[n.id.name] = {
        ...n,
        digest: require('node:crypto')
          .createHash('sha256')
          .update(code.slice(n.start, n.end))
          .digest('hex'),
      }
    }
  return data
}
async function main() {
  const input = JSON.parse(fs.readFileSync(0, 'utf8'))
  if (mode === 'parse') {
    for (const file of input.files) {
      try {
        const result = await parse(file, input.names[jsPath(file)] || [])
        process.stdout.write(
          JSON.stringify(result, (_, v) =>
            typeof v === 'bigint' ? String(v) + 'n' : v,
          ) + '\n',
        )
      } catch (err) {
        throw Error(file + ': ' + err.message)
      }
    }
  } else if (mode === 'emit') {
    for (const { file, code, edits, keepNames } of input) {
      let last = code.length,
        s = ''
      for (const [start, end, replacement] of edits.sort(
        (a, b) => b[0] - a[0],
      )) {
        if (end > last || start >= end)
          throw Error(file + ': overlapping compiler passes')
        s = replacement + code.slice(end, last) + s
        last = start
      }
      const output = await esbuild.transform(code.slice(0, last) + s, {
        platform: 'node',
        target: 'node22',
        minify: true,
        keepNames,
        legalComments: 'inline',
        charset: 'utf8',
      })
      scan(output.code)
      const dest = path.join(dir, file)
      fs.mkdirSync(path.dirname(dest), { recursive: true })
      fs.writeFileSync(dest, output.code, { flag: 'wx' })
    }
  } else throw Error('unknown mode')
}
main().catch((e) => {
  console.error(e.message)
  process.exitCode = 1
})
