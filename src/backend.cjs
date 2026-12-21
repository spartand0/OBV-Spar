'use strict'
// The Rust planner works on parsed records only. Probes run in a separate process.
const fs = require('node:fs')
const path = require('node:path')
const acorn = require('acorn')
const walk = require('acorn-walk')
const esbuild = require('esbuild')
const { scan, scanProgram } = require('./scan.cjs')
const { spawnSync } = require('node:child_process')
const { plan, select } = require('./core.cjs')
const jsPath = (name) => name.replace(/\.(ts|mjs)$/, '.js')

async function parse(dir, file, names, specialize) {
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
  return analyze(file, code, ast, names, specialize)
}
function analyze(file, code, ast, names, specialize) {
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
    if (!specialize || n?.type !== 'BinaryExpression') return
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
        Number.isFinite(l.value) &&
        Number.isFinite(r.value) &&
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

function rewrite(code, edits) {
  let last = code.length,
    s = ''
  for (const [start, end, replacement] of edits.sort((a, b) => b[0] - a[0])) {
    if (end > last || start >= end) throw Error('Overlapping compiler passes')
    s = replacement + code.slice(end, last) + s
    last = start
  }
  return code.slice(0, last) + s
}

// The single-entry bundler already resolved the graph and private policies.
// Give its final CommonJS module to the same planner as a staged backend.
function optimize(code, ast, customer) {
  const file = 'index.cjs'
  const { files, report } = plan({
    inventory: [file],
    policy: { entries: [file], customer },
    modules: [analyze(file, code, ast, [], false)],
  })
  return { code: rewrite(code, files[0].edits), report }
}

function inventory(src) {
  const files = []
  function visit(dir) {
    for (const item of fs.readdirSync(path.join(src, dir), {
      withFileTypes: true,
    })) {
      const file = dir + item.name
      if (item.name.includes('\\') || item.isSymbolicLink())
        throw Error('Unsupported input path: ' + file)
      if (item.isDirectory()) {
        if (!['node_modules', '.git'].includes(item.name)) visit(file + '/')
      } else if (item.isFile()) files.push(file)
      else throw Error('Unexpected file type: ' + file)
    }
  }
  visit('')
  return files.sort()
}
function invoke(cmd, args, options = {}) {
  const child = spawnSync(cmd, args, {
    encoding: 'utf8',
    timeout: 120000,
    ...options,
  })
  if (child.error || child.status !== 0)
    throw child.error || Error(child.stderr || cmd + ' failed')
}
function addon(out, file, source) {
  const target = path.join(out, file)
  fs.mkdirSync(path.dirname(target), { recursive: true })
  const args = [
    '-',
    '--edition=2021',
    '--crate-name=obv_compute',
    '--crate-type=cdylib',
    '-O',
    '-Cpanic=abort',
    '-Aunused_parens',
    '-Adead_code',
  ]
  if (process.platform === 'darwin')
    args.push('-Clink-arg=-Wl,-undefined,dynamic_lookup')
  invoke('rustc', [...args, '-o', path.basename(file)], {
    cwd: path.dirname(target),
    input: source,
  })
  invoke(process.execPath, [
    '-e',
    'if(typeof require(process.argv[1])!=="function")process.exit(1)',
    target,
  ])
}
async function emit(src, dir, inventory, modules, policy) {
  const { files, addons, report } = plan({ policy, inventory, modules })
  const code = new Map(modules.map((m) => [m.file, m.code]))
  fs.mkdirSync(dir)
  for (const { file, edits, keepNames } of files) {
    const output = await esbuild.transform(rewrite(code.get(file), edits), {
      platform: 'node',
      target: 'node22',
      minify: true,
      keepNames,
      legalComments: 'inline',
      charset: 'utf8',
    })
    if (output.warnings.length) throw Error(output.warnings[0].text)
    scan(output.code)
    const dest = path.join(dir, file)
    fs.mkdirSync(path.dirname(dest), { recursive: true })
    fs.writeFileSync(dest, output.code, { flag: 'wx' })
  }
  for (const [file, source] of Object.entries(addons)) addon(dir, file, source)
  for (const file of policy.assets ?? []) {
    const dest = path.join(dir, file)
    fs.mkdirSync(path.dirname(dest), { recursive: true })
    fs.copyFileSync(path.join(src, file), dest, fs.constants.COPYFILE_EXCL)
  }
  return report
}
const changes = ['native', 'outcomes', 'dice']
function without(policy, drop) {
  const result = { ...policy }
  for (const key of changes)
    result[key] = Object.fromEntries(
      Object.entries(policy[key] ?? {}).filter(([file]) => !drop.has(file)),
    )
  result.allow_name_changes = (policy.allow_name_changes ?? []).filter(
    (f) => !drop.has(f),
  )
  return result
}
async function adaptive(work, policy, probes, build) {
  const { targets } = select(policy, probes)
  const reference = path.join(work, 'reference'),
    candidate = path.join(work, 'candidate')
  const file = path.join(work, 'probes.json'),
    samples = path.join(work, 'samples.json')
  fs.writeFileSync(file, JSON.stringify(probes))
  await build(reference, without(policy, new Set(targets)))
  const rejected = new Set(),
    rounds = []
  for (;;) {
    await build(candidate, without(policy, rejected))
    invoke(
      process.execPath,
      [
        path.join(__dirname, 'profile.cjs'),
        reference,
        candidate,
        file,
        samples,
      ],
      { cwd: work },
    )
    const assessment = select(
      policy,
      probes,
      JSON.parse(fs.readFileSync(samples, 'utf8')),
    )
    fs.unlinkSync(samples)
    fs.rmSync(candidate, { recursive: true })
    const previous = rejected.size
    for (const row of assessment.samples)
      if (rejected.has(row.module)) delete row.won
    rounds.push(assessment.samples)
    for (const name of assessment.losers) rejected.add(name)
    if (rejected.size === previous) break
  }
  const report = await build(
    path.join(work, 'compiled'),
    without(policy, rejected),
  )
  report.adaptive = {
    selected: targets.filter((f) => !rejected.has(f)),
    fallback: [...rejected],
    rounds,
  }
  return report
}

function read(file) {
  return JSON.parse(fs.readFileSync(file, 'utf8'))
}
async function project({
  entry,
  out,
  privateKey,
  customer,
  config,
  entries,
  dependencies,
  probes,
  onReport,
  ...extra
}) {
  const unsupported = Object.keys(extra).filter(
    (k) => extra[k] !== undefined && !(k === 'guard' && extra.guard === true),
  )
  if (unsupported.length)
    throw Error(
      'Unsupported directory build options: ' + unsupported.join(', '),
    )
  const src = fs.realpathSync(entry),
    dest = path.resolve(out)
  const settings = config === undefined ? {} : read(config)
  if (!settings || typeof settings !== 'object' || Array.isArray(settings))
    throw Error('Expected a project configuration object')
  if (entries !== undefined && settings.entries !== undefined)
    throw Error('Specify entries once in --config or --entry')
  if (
    customer !== undefined &&
    settings.customer !== undefined &&
    settings.customer !== customer
  )
    throw Error('Conflicting customer IDs')
  customer ??= settings.customer ?? 'default'
  if (typeof customer !== 'string' || !/^[a-zA-Z0-9._-]{1,80}$/.test(customer))
    throw Error('Invalid customer ID')
  const paths = inventory(src),
    files = paths.filter(
      (f) => !f.endsWith('.d.ts') && /\.(?:js|ts|mjs|cjs)$/.test(f),
    )
  entries ??= settings.entries
  if (entries === undefined) {
    const candidates =
      files.length === 1
        ? files
        : files.filter((f) => /^(?:server|index|main)\./.test(f))
    if (candidates.length !== 1)
      throw Error('Specify --entry for this directory')
    entries = candidates
  }
  if (
    !Array.isArray(entries) ||
    !entries.length ||
    entries.some((e) => typeof e !== 'string')
  )
    throw Error('Expected a list of entry paths')
  const policy = { ...settings, customer, entries: entries.map(jsPath) }
  if (paths.includes('package.json') && settings.assets === undefined)
    policy.assets = ['package.json']
  if (
    policy.assets?.includes('package.json') &&
    read(path.join(src, 'package.json')).type === 'module'
  )
    throw Error('A staged backend requires CommonJS package metadata')
  const modules = []
  for (const file of files) {
    const target = jsPath(file)
    const names = [
      ...(policy.native?.[target] ?? []),
      ...(policy.outcomes?.[target] ?? []),
      ...Object.keys(policy.dice?.[target] ?? {}),
    ]
    try {
      modules.push(await parse(src, file, names, !!policy.constants))
    } catch (e) {
      throw Error(file + ': ' + e.message)
    }
  }
  const { guard, checkDestination } = require('./guard.cjs')
  checkDestination(dest, [src, dependencies && fs.realpathSync(dependencies)])
  const work = fs.mkdtempSync(
    path.join(require('node:os').tmpdir(), 'obv-project-'),
  )
  try {
    const build = (dir, p) => emit(src, dir, paths, modules, p)
    const compiled = path.join(work, 'compiled')
    const report =
      probes === undefined
        ? await build(compiled, policy)
        : await adaptive(work, policy, read(probes), build)
    await onReport?.(report)
    guard({
      entry: compiled,
      out: dest,
      privateKey,
      entries: policy.entries,
      dependencies,
      customer,
    })
    return read(path.join(dest, 'manifest.json'))
  } finally {
    fs.rmSync(work, { force: true, recursive: true })
  }
}
module.exports = { project, optimize }
