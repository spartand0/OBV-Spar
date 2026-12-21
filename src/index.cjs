'use strict'
const fs = require('node:fs')
const path = require('node:path')
const { spawnSync } = require('node:child_process')
const { isBuiltin } = require('node:module')
const { keygen, sign, verify, digest } = require('./signatures.cjs')
const flags = ['--no-lazy', '--no-flush-bytecode']

const { scan, scanProgram } = require('./scan.cjs')
function audit(code, format, policy) {
  scan(code, policy)
  const tree = require('acorn').parse(code, {
    ecmaVersion: 'latest',
    sourceType: format === 'esm' ? 'module' : 'script',
    allowReturnOutsideFunction: format === 'cjs',
  })
  scanProgram(tree, policy)
  function reject(reason) {
    throw new Error('Unsupported in a self-contained release: ' + reason)
  }
  require('acorn-walk').ancestor(tree, {
    Identifier(n, parents) {
      if (n.name === 'OBV_FEATURES')
        reject('unresolved feature. Provide all referenced --features flags')
      if (n.name !== 'require') return
      if (format === 'esm') reject('require in ESM output')
      const parent = parents.at(-2)
      if (parent.type === 'CallExpression' && parent.callee === n) return
      if (
        parent.type === 'MemberExpression' &&
        parent.object === n &&
        !parent.computed &&
        parent.property.name === 'main'
      )
        return
      reject('indirect require')
    },
    ImportExpression() {
      reject('unresolved dynamic import')
    },
    CallExpression(n) {
      if (n.callee.name === 'eval' || n.callee.name === 'Function')
        reject('direct eval')
      if (n.callee.name === 'require') {
        const id = n.arguments[0]?.value
        if (typeof id !== 'string' || !isBuiltin(id))
          reject('unbundled require')
      }
    },
  })
  return tree
}
// Normalize the opt-in information-elimination options into concrete esbuild
// settings plus a plain summary recorded in the signed manifest. Defaults (no
// strip requested) reproduce 0.3 output exactly.
function elimination(strip) {
  if (strip === undefined || strip === false)
    return { legalComments: 'external' }
  if (strip === true) strip = {}
  if (!strip || typeof strip !== 'object' || Array.isArray(strip))
    throw new Error('strip must be a boolean or an options object')
  const dropDebugger = strip.debugger !== false
  const dropConsole = !!strip.console
  const stripLegal = !!strip.legal
  const drop = [
    ...(dropDebugger ? ['debugger'] : []),
    ...(dropConsole ? ['console'] : []),
  ]
  let mangleProps
  const pattern = strip.mangleProps
  if (pattern !== undefined) {
    if (typeof pattern !== 'string' || !pattern.length)
      throw new Error(
        'mangleProps must be a nonempty regular-expression string',
      )
    try {
      mangleProps = new RegExp(pattern)
    } catch {
      throw new Error('Invalid mangleProps regular expression: ' + pattern)
    }
  }
  return {
    drop: drop.length ? drop : undefined,
    mangleProps,
    legalComments: stripLegal ? 'none' : 'external',
    summary: {
      dropConsole,
      dropDebugger,
      mangleProps: pattern ?? null,
      legalComments: stripLegal ? 'none' : 'external',
    },
  }
}
async function bundle(
  entry,
  features,
  exclude,
  platform,
  format,
  filename,
  keepNames,
  expose,
  elim,
  policy,
  backend,
  customer,
) {
  const esbuild = require('esbuild')
  if (!features || typeof features !== 'object' || Array.isArray(features))
    throw new Error('Expected an object of boolean features')
  if (!Array.isArray(exclude))
    throw new Error('exclude must be a list of source files')
  const forbidden = new Set(exclude.map((file) => fs.realpathSync(file)))
  const define = {}
  for (const [name, value] of Object.entries(features)) {
    if (!/^[A-Z][A-Z0-9_]*$/.test(name) || typeof value !== 'boolean')
      throw new Error('Expected boolean feature NAME: ' + name)
    define['OBV_FEATURES.' + name] = String(value)
  }
  const absolute = fs.realpathSync(entry)
  if (
    expose !== undefined &&
    (!Array.isArray(expose) ||
      !expose.length ||
      new Set(expose).size !== expose.length ||
      expose.some(
        (k) => typeof k !== 'string' || !/^[$A-Za-z_][$A-Za-z0-9_]*$/.test(k),
      ))
  )
    throw Error('Expected unique public export names')
  if (policy?.buildOutcomes) {
    const generated = policy.buildOutcomes(absolute, define)
    const transformed = await esbuild.transform(generated.code, {
      format,
      minify: true,
      target: platform === 'node' ? 'node22' : 'es2022',
      charset: 'utf8',
      legalComments: 'none',
      sourcemap: false,
    })
    if (transformed.warnings.length)
      throw Error('Unexpected warning in generated lookup')
    audit(transformed.code, format, policy)
    return { code: transformed.code, checks: generated.checks }
  }
  const input = expose
    ? {
        stdin: {
          contents:
            'export {' +
            expose.join(',') +
            '} from ' +
            JSON.stringify(absolute),
          resolveDir: path.dirname(absolute),
          sourcefile: '<public-api>',
          loader: 'js',
        },
      }
    : { entryPoints: [absolute] }
  const result = await esbuild.build({
    ...input,
    plugins: policy ? [policy.plugin] : [],
    platform,
    format,
    keepNames,
    target: platform === 'node' ? 'node22' : 'es2022',
    bundle: true,
    treeShaking: true,
    minify: true,
    drop: elim.drop,
    mangleProps: elim.mangleProps,
    charset: 'utf8',
    sourcemap: false,
    write: false,
    metafile: true,
    legalComments: elim.legalComments,
    outfile: filename,
    logLevel: 'silent',
    logOverride: {
      'unsupported-require-call': 'error',
      'unsupported-dynamic-import': 'error',
      'direct-eval': 'error',
    },
    define,
  })
  policy?.checkGraph(result.metafile.inputs)
  if (expose) {
    const record = Object.entries(result.metafile.inputs).find(
      ([f]) => path.resolve(f) === absolute,
    )
    if (record?.[1].format !== 'esm')
      throw Error('Export selection requires an ESM entry')
  }
  if (result.warnings.length)
    throw new Error(result.warnings.map((x) => x.text).join('\n'))
  // Do not equate a disabled feature flag with exclusion. An import's
  // side effects can retain a module. Reject any contribution to output.
  if (forbidden.size) {
    for (const output of Object.values(result.metafile.outputs)) {
      for (const [file, contribution] of Object.entries(output.inputs)) {
        if (
          contribution.bytesInOutput > 0 &&
          !(expose && file.endsWith('<public-api>')) &&
          forbidden.has(fs.realpathSync(file))
        )
          throw new Error('Excluded source contributed to the release: ' + file)
      }
    }
  }
  const js = result.outputFiles.find((f) => f.path.endsWith(filename))
  const legal = result.outputFiles.find((f) => f.path.endsWith('.LEGAL.txt'))
  if (!js || result.outputFiles.length !== 1 + Number(!!legal))
    throw new Error(
      'Unexpected assets. Only self-contained JS modules are supported.',
    )
  const code = js.text.replace(/^#![^\n]*\n/, '')
  const ast = audit(code, format, policy)
  if (backend) {
    const optimized = require('./backend.cjs').optimize(code, ast, customer)
    if (optimized.code !== code) audit(optimized.code, format, policy)
    return { ...optimized, legal: legal?.contents }
  }
  return { code, legal: legal?.contents }
}

async function build(options) {
  const { entry, out, privateKey, onReport } = options
  if (!entry || !out || !privateKey)
    throw Error('entry, out and privateKey are required')
  if (onReport !== undefined && typeof onReport !== 'function')
    throw Error('Expected a report callback')
  if (fs.statSync(entry).isDirectory()) {
    return require('./backend.cjs').project(options)
  }
  if (
    ['config', 'entries', 'dependencies', 'probes'].some(
      (k) => options[k] !== undefined,
    )
  )
    throw Error('Project options require a staged source directory')
  return buildFile(options)
}

async function buildFile({
  onReport,
  entry,
  out,
  privateKey,
  outcomesOnly = false,
  mode = outcomesOnly ? 'portable' : 'bytecode',
  guard = mode === 'bytecode',
  platform = 'node',
  format = platform === 'browser' ? 'esm' : 'cjs',
  keepNames = false,
  gate,
  expose,
  features = {},
  exclude = [],
  customer = 'default',
  strip,
  edition,
  onAssessment,
  policy: policyFile,
}) {
  if (typeof outcomesOnly !== 'boolean')
    throw Error('outcomesOnly must be boolean')
  if (typeof guard !== 'boolean') throw Error('guard must be boolean')
  if (guard && mode !== 'bytecode')
    throw Error('Continuous guard requires a Node bytecode build')
  if (outcomesOnly) {
    if (!policyFile || mode !== 'portable')
      throw Error('Outcomes only requires a policy and portable mode')
    if (keepNames || strip || gate || !Array.isArray(exclude) || exclude.length)
      throw Error(
        'Outcomes only does not accept bundling options or benchmark metadata',
      )
  }
  if (!['bytecode', 'portable'].includes(mode))
    throw new Error('Mode must be bytecode or portable')
  if (typeof customer !== 'string' || !/^[a-zA-Z0-9._-]{1,80}$/.test(customer))
    throw new Error('Invalid customer ID')
  if (
    !['node', 'browser'].includes(platform) ||
    !['cjs', 'esm'].includes(format)
  )
    throw Error('Unsupported platform or format')
  if (platform === 'browser' && format !== 'esm')
    throw Error('Browser requires ESM')
  if (mode === 'bytecode' && (format !== 'cjs' || platform !== 'node'))
    throw Error(
      'Bytecode requires Node CommonJS. Explicitly select portable for ESM or browser.',
    )
  if (gate && platform !== 'node') throw Error('Performance gate requires Node')
  const filename = format === 'esm' ? 'index.mjs' : 'index.cjs'
  const elim = elimination(strip)
  const dest = path.resolve(out)
  if (fs.existsSync(dest))
    throw new Error(
      'Choose a new output directory. Refusing to overwrite ' + dest,
    )
  if (edition !== undefined) {
    if (!['A', 'B', 'C', 'D'].includes(edition) || !policyFile)
      throw Error('Specify an edition A, B, C or D with a policy')
  }
  if (onAssessment !== undefined && typeof onAssessment !== 'function')
    throw Error('Expected assessment callback')
  const policy = require('./policy.cjs').createPolicy(
    policyFile,
    dest,
    edition,
    customer,
    expose,
    outcomesOnly,
  )
  expose = policy?.expose ?? expose
  if (policy?.capabilities) {
    const approved = policy.capabilities.features ?? {}
    if (!features || typeof features !== 'object' || Array.isArray(features))
      throw Error('Expected an object of boolean features')
    if (
      Object.entries(features).some(
        ([k, v]) => !Object.hasOwn(approved, k) || approved[k] !== v,
      )
    )
      throw Error('Unauthorized feature')
    features = approved
  }
  if (policy?.disclosure && platform !== 'node')
    throw Error('Disclosure probes require Node')
  const { code, legal, checks, report } = await bundle(
    entry,
    features,
    exclude,
    platform,
    format,
    filename,
    keepNames,
    expose,
    elim,
    policy,
    mode === 'bytecode',
    customer,
  )
  if (report) await onReport?.(report)
  fs.mkdirSync(path.dirname(dest), { recursive: true })
  if (policy?.hidden(fs.realpathSync(path.dirname(dest))))
    throw Error('Output inside private directory')
  const stage = fs.mkdtempSync(dest + '.build-')
  try {
    const write = (name, data) =>
      fs.writeFileSync(path.join(stage, name), data, { flag: 'wx' })
    let runtime = null
    if (mode === 'bytecode') {
      if (![22, 24].includes(Number(process.versions.node.split('.')[0])))
        throw new Error('Use Node 22 or 24 for bytecode')
      const payload = path.join(stage, 'module.v8')
      const child = spawnSync(
        process.execPath,
        [...flags, path.join(__dirname, 'compile.cjs'), payload],
        {
          input: code,
          encoding: 'utf8',
          env: { ...process.env, NODE_OPTIONS: '', NODE_COMPILE_CACHE: '' },
        },
      )
      if (child.status !== 0)
        throw child.error || new Error(child.stderr || 'V8 compilation failed')
      const { length, ...target } = JSON.parse(child.stdout)
      runtime = target
      const header = {
        ...target,
        length,
        sha256: digest(fs.readFileSync(payload)),
      }
      const loader = fs.readFileSync(path.join(__dirname, 'loader.cjs'), 'utf8')
      const parts = loader.split(/^\/\/ LIVE_GUARD\r?\n/m)
      if (parts.length !== 2) throw Error('Missing guard insertion point')
      let monitor = ''
      if (guard) {
        const pub = require('node:crypto')
          .createPublicKey(privateKey)
          .export({ type: 'spki', format: 'pem' })
        monitor =
          require('./guard-runtime.cjs').monitorSource(pub, 'bytecode') + '\n'
      }
      write(
        'index.cjs',
        parts.join(monitor).replace('TARGET_METADATA', JSON.stringify(header)),
      )
      // Check actual loadability in a different process without invoking the module.
      const test = spawnSync(
        process.execPath,
        [
          ...flags,
          '-e',
          'const s=new (require("node:vm").Script)(" ".repeat(+process.argv[1]),{cachedData:require("node:fs").readFileSync(process.argv[2])});if(s.cachedDataRejected||typeof s.runInThisContext()!=="function")process.exit(1)',
          String(length),
          payload,
        ],
        { env: { ...process.env, NODE_OPTIONS: '', NODE_COMPILE_CACHE: '' } },
      )
      if (test.status !== 0)
        throw new Error('V8 rejected the trial load. No release published.')
    } else write(filename, code)
    write(
      'package.json',
      JSON.stringify({
        private: true,
        type: format === 'esm' ? 'module' : 'commonjs',
        main: filename,
      }) + '\n',
    )
    if (outcomesOnly) {
      const file = path.join(stage, filename)
      // The staged file is generated from public scalars alone.
      const api =
        format === 'esm'
          ? await import(require('node:url').pathToFileURL(file).href)
          : require(file)
      for (const replay of checks) replay(api)
      if (format === 'cjs') delete require.cache[file]
    }
    if (legal?.length) write('NOTICE.txt', legal)
    for (const file of fs.readdirSync(stage)) {
      const bytes = fs.readFileSync(path.join(stage, file))
      scan(bytes, policy)
    }
    const manifest = {
      format: 1,
      product: 'Obv-Spar',
      compiler: mode === 'bytecode' ? 'X' : undefined,
      version: require('../package.json').version,
      customer,
      mode,
      integrity: guard ? 'continuous' : undefined,
      runtime,
      platform,
      moduleFormat: format,
      measurement: undefined,
      elimination: elim.summary,
      edition,
      isolation: policy?.stats,
      outcomesOnly: outcomesOnly || undefined,
    }
    // Probes must exercise the guarded loader with a valid signature. Only
    // publish the final manifest, after the measured results are available.
    const trial = guard && (gate || policy?.disclosure)
    if (trial) sign(stage, manifest, privateKey)
    const before = fs
      .readdirSync(stage)
      .map((f) => [f, digest(fs.readFileSync(path.join(stage, f)))])
    const disclosures = policy?.disclosure
      ? require('./disclosure.cjs').check(
          path.join(stage, filename),
          mode === 'bytecode' ? flags : [],
          policy.disclosure,
        )
      : []
    const measurement = gate
      ? require('./gate.cjs').check(
          gate,
          path.join(stage, filename),
          mode === 'bytecode' ? flags : [],
        )
      : undefined
    if (gate || policy?.disclosure)
      require('node:assert/strict').deepEqual(
        fs
          .readdirSync(stage)
          .map((f) => [f, digest(fs.readFileSync(path.join(stage, f)))]),
        before,
        'Gate modified staged files',
      )
    if (trial) {
      fs.unlinkSync(path.join(stage, 'signature.bin'))
      fs.unlinkSync(path.join(stage, 'manifest.json'))
    }
    const metadata = sign(stage, { ...manifest, measurement }, privateKey)
    scan(fs.readFileSync(path.join(stage, 'manifest.json')), policy)
    if (fs.existsSync(dest)) throw new Error('Destination already exists')
    if ((edition || policy?.counterfactuals.length) && onAssessment) {
      // A delayed review must not publish a changed staging tree or overwrite
      // an output created by another task while the callback was running.
      const pin = digest(fs.readFileSync(path.join(stage, 'manifest.json')))
      await onAssessment({
        edition: edition ?? 'Base',
        counterfactuals: policy.counterfactuals.length
          ? policy.counterfactuals
          : undefined,
        workflow: !outcomesOnly && (edition === 'B' || edition === 'D'),
        exposed: expose?.slice(),
        modules: policy.assessments,
        disclosures,
        customer,
      })
      verify(stage, require('node:crypto').createPublicKey(privateKey), {
        customer,
        pin,
      })
      if (fs.existsSync(dest)) throw new Error('Destination already exists')
    }
    fs.renameSync(stage, dest)
    return metadata
  } finally {
    fs.rmSync(stage, { recursive: true, force: true })
  }
}
module.exports = {
  guard: require('./guard.cjs').guard,
  verifyGuarded: require('./guard.cjs').verifyGuarded,
  build,
  compare: require('./core.cjs').compare,
  verify,
  keygen,
  flags,
  seal: require('./tree.cjs').seal,
  archive: require('./archive.cjs').archive,
}
