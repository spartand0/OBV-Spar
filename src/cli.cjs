#!/usr/bin/env node
'use strict'
const fs = require('node:fs')
const path = require('node:path')
const { parseArgs } = require('node:util')
const { spawnSync } = require('node:child_process')
const { build, keygen, verify, flags, seal, archive } = require('./index.cjs')
const help = `Obv-Spar | offline JavaScript release compiler

obv-spar demo [--json]          Prove two different sources produce identical release bytes
obv-spar init DIR               Create a TypeScript starter in a fresh directory
obv-spar doctor [--json]        Check Node, esbuild, Rust and tar
obv-spar --version
obv-spar keygen KEYS
obv-spar build DIR --out DIR --key KEYS/signing.pem [--entry server.ts ...]
                   [--config FILE] [--probes FILE] [--dependencies node_modules] [--customer ID]
obv-spar compare SAMPLES.json [--budget PERCENT]
obv-spar build ENTRY --out DIR --key KEYS/signing.pem [--mode bytecode|portable] [--no-guard]
                     [--customer ID] [--policy FILE] [--outcomes-only] [--edition A|B|C|D] [--features features.json] [--exclude FILE ...]
                     [--platform node|browser] [--format cjs|esm] [--keep-names] [--expose NAME ...]
                     [--strip] [--drop-console] [--mangle-props REGEX] [--strip-legal]
                     [--baseline FILE --fixtures FILE --export NAME --max-overhead 5]
obv-spar archive DIR --out FILE.tgz --public-key FILE --customer ID --target OS-ARCH-NODE [--pin SHA256]
obv-spar seal DIR --out DIR --key KEYS/signing.pem
obv-spar guard DIR --out DIR --key KEYS/signing.pem --entry app.js [--entry worker.js] [--dependencies node_modules]
obv-spar verify-guard DIR --public-key KEYS/verify.pem [--pin SHA256]
obv-spar verify DIR --public-key KEYS/verify.pem [--customer ID] [--pin SHA256] [--outcomes-only] [--guard]
obv-spar run DIR --public-key KEYS/verify.pem [--customer ID] [--pin SHA256] [--guard] [--entry worker.js] -- [app arguments]

Pass --key - to read a signing key from stdin in CI. Policy modules run on the build host.
Use --outcomes-only with a private function entry and --policy to publish only generated lookups.
Node builds use the X compiler and continuous checks by default. A mismatch exits with status 78.
For a staged directory use --config for project settings. Only pass --probes for trusted code.
Use --no-guard on a bytecode entry for a startup checksum only.
Use verify --guard or run --guard to require a release built with those checks.
For B and D workflows select public exports in policy customers or with --expose. Keep build JSON private.
Use a fresh output directory. Feature names are uppercase boolean keys read as
OBV_FEATURES.NAME at build time. The run command verifies and launches a CLI app.
Information elimination is opt-in: --strip removes debugger statements,
--drop-console removes console.* calls, --mangle-props REGEX renames internal
properties matching the pattern (use a private naming convention such as _$ so
public names are preserved), and --strip-legal drops extracted legal comments.
Review licenses separately when stripping them. For exported libraries see README.md.`
async function main() {
  const args = process.argv.slice(2)
  const cut = args.indexOf('--')
  const forwarded = cut < 0 ? [] : args.splice(cut).slice(1)
  const { positionals, values } = parseArgs({
    args,
    allowPositionals: true,
    options: {
      version: { type: 'boolean', short: 'v' },
      json: { type: 'boolean' },
      expose: { type: 'string', multiple: true },
      entry: { type: 'string', multiple: true },
      dependencies: { type: 'string' },
      platform: { type: 'string' },
      target: { type: 'string' },
      format: { type: 'string' },
      'keep-names': { type: 'boolean' },
      strip: { type: 'boolean' },
      'drop-console': { type: 'boolean' },
      'mangle-props': { type: 'string' },
      'strip-legal': { type: 'boolean' },
      export: { type: 'string' },
      baseline: { type: 'string' },
      fixtures: { type: 'string' },
      'max-overhead': { type: 'string' },
      help: { type: 'boolean', short: 'h' },
      out: { type: 'string' },
      mode: { type: 'string' },
      guard: { type: 'boolean' },
      'no-guard': { type: 'boolean' },
      config: { type: 'string' },
      probes: { type: 'string' },
      budget: { type: 'string' },
      key: { type: 'string' },
      exclude: { type: 'string', multiple: true },
      customer: { type: 'string' },
      edition: { type: 'string' },
      policy: { type: 'string' },
      'outcomes-only': { type: 'boolean' },
      pin: { type: 'string' },
      features: { type: 'string' },
      'public-key': { type: 'string' },
    },
  })
  const [cmd, file] = positionals
  if (values.version && !cmd && Object.keys(values).length === 1 && cut < 0)
    return console.log(require('../package.json').version)
  if (values.help || cmd === 'help' || (!args.length && cut < 0))
    return console.log(help)
  if (!cmd) throw Error(help)
  if (cmd === 'demo' || cmd === 'doctor') {
    if (
      positionals.length !== 1 ||
      cut >= 0 ||
      Object.keys(values).some((k) => k !== 'json')
    )
      throw new Error(help)
    const start = require('./start.cjs')
    const report = cmd === 'demo' ? await start.demo() : start.doctor()
    if (values.json) return console.log(JSON.stringify(report, null, 2))
    if (cmd === 'doctor')
      return console.log(
        [
          'Obv-Spar ' + report.version + '  /  ' + report.target,
          'Node compiler      X (Rust / WebAssembly)',
          'Portable builds    esbuild ' + report.esbuild,
          'Node bytecode      ' +
            (report.bytecode
              ? 'supported Node major'
              : 'requires Node 22 or 24'),
          'Native / A–D       ' +
            (report.rustc ||
              'optional rustc missing (use portable policies without --edition)'),
          'CI archives        ' + (report.tar || 'tar unavailable'),
        ].join('\n'),
      )
    return console.log(
      [
        'Two different TypeScript implementations',
        report.matchedInputs +
          ' / ' +
          report.matchedInputs +
          ' inputs matched in both releases',
        Object.keys(report.files).length +
          ' identical files, including the signature',
        'quote(6) → ' + JSON.stringify(report.example),
        'SHA-256  ' + report.files['index.cjs'],
        'The bytes cannot distinguish these two originals. The prices are still observable.',
      ].join('\n'),
    )
  }
  if (positionals.length !== 2 || (!['run'].includes(cmd) && cut >= 0))
    throw new Error(help)
  const allowed = {
    init: [],
    compare: ['budget'],
    keygen: [],
    archive: ['out', 'public-key', 'customer', 'target', 'pin'],
    seal: ['out', 'key'],
    guard: ['out', 'key', 'entry', 'dependencies'],
    'verify-guard': ['public-key', 'pin'],
    build: [
      'config',
      'probes',
      'entry',
      'dependencies',
      'no-guard',
      'expose',
      'platform',
      'format',
      'keep-names',
      'strip',
      'drop-console',
      'mangle-props',
      'strip-legal',
      'baseline',
      'fixtures',
      'max-overhead',
      'export',
      'out',
      'key',
      'mode',
      'guard',
      'customer',
      'edition',
      'policy',
      'outcomes-only',
      'features',
      'exclude',
    ],
    verify: ['public-key', 'customer', 'pin', 'outcomes-only', 'guard'],
    run: ['public-key', 'customer', 'pin', 'guard', 'entry'],
  }
  if (
    !Object.hasOwn(allowed, cmd) ||
    Object.keys(values).some((k) => !allowed[cmd].includes(k))
  )
    throw new Error(help)
  if (cmd === 'compare') {
    const report = require('./core.cjs').compare(
      JSON.parse(fs.readFileSync(file, 'utf8')),
      Number(values.budget ?? 0),
    )
    console.log(JSON.stringify(report, null, 2))
    if (!report.pass) process.exitCode = 2
    return
  }
  if (cmd === 'init') {
    require('./start.cjs').init(file)
    console.log('Starter created in ' + path.resolve(file))
    console.log(
      'From that directory, run these commands with the installed CLI on PATH.',
    )
    console.log(
      'obv-spar keygen keys\nobv-spar build index.ts --policy policy.json --mode portable --key keys/signing.pem --out client\nobv-spar verify client --public-key keys/verify.pem',
    )
  } else if (cmd === 'keygen') {
    keygen(file)
    console.log('Created signing.pem and verify.pem. Keep signing.pem private.')
  } else if (cmd === 'archive') {
    if (!values['public-key']) throw Error('Specify --public-key')
    const receipt = archive({
      entry: file,
      out: values.out,
      customer: values.customer,
      target: values.target,
      pin: values.pin,
      publicKey: fs.readFileSync(values['public-key']),
    })
    console.log(JSON.stringify(receipt, null, 2))
  } else if (cmd === 'guard') {
    if (!values.key || !values.out) throw Error('Specify --key and --out')
    const result = require('./guard.cjs').guard({
      entry: file,
      entries: values.entry,
      dependencies: values.dependencies,
      out: values.out,
      privateKey: fs.readFileSync(values.key === '-' ? 0 : values.key),
    })
    console.log(JSON.stringify(result, null, 2))
  } else if (cmd === 'verify-guard') {
    if (!values['public-key']) throw Error('Specify --public-key')
    const result = require('./guard.cjs').verifyGuarded(
      file,
      fs.readFileSync(values['public-key']),
      { pin: values.pin },
    )
    console.log('Verified ' + result.modules + ' guarded modules')
  } else if (cmd === 'seal') {
    if (!values.key || !values.out) throw Error('Specify --key and --out')
    const meta = seal({
      entry: file,
      out: values.out,
      privateKey: fs.readFileSync(values.key === '-' ? 0 : values.key),
    })
    console.log('Sealed ' + Object.keys(meta.files).length + ' files')
  } else if (cmd === 'build') {
    if (!values.key || !values.out) throw new Error('Specify --key and --out')
    const features = values.features
      ? JSON.parse(fs.readFileSync(values.features, 'utf8'))
      : undefined
    if (values.guard && values['no-guard'])
      throw Error('Conflicting guard options')
    let report
    let assessment
    const result = await build({
      onReport: (value) => {
        report = value
      },
      onAssessment: values.policy
        ? (value) => {
            assessment = value
          }
        : undefined,
      entries: values.entry,
      dependencies: values.dependencies,
      config: values.config,
      probes: values.probes,
      entry: file,
      out: values.out,
      privateKey: fs.readFileSync(values.key === '-' ? 0 : values.key),
      mode: values.mode,
      guard: values['no-guard'] ? false : values.guard,
      expose: values.expose,
      platform: values.platform,
      format: values.format,
      keepNames: values['keep-names'],
      gate: ['baseline', 'fixtures', 'export', 'max-overhead'].some((k) =>
        Object.hasOwn(values, k),
      )
        ? {
            baseline: values.baseline,
            fixtures: values.fixtures,
            exportName: values.export,
            maxOverhead: Number(values['max-overhead'] ?? 5),
          }
        : undefined,
      customer: values.customer,
      edition: values.edition,
      policy: values.policy,
      outcomesOnly: values['outcomes-only'],
      features,
      exclude: values.exclude,
      strip: ['strip', 'drop-console', 'mangle-props', 'strip-legal'].some(
        (k) => Object.hasOwn(values, k),
      )
        ? {
            debugger: true,
            console: !!values['drop-console'],
            mangleProps: values['mangle-props'],
            legal: !!values['strip-legal'],
          }
        : undefined,
    })
    console.log(
      JSON.stringify(
        {
          ...result,
          report,
          assessment,
          pin: require('./signatures.cjs').digest(
            fs.readFileSync(path.join(values.out, 'manifest.json')),
          ),
        },
        null,
        2,
      ),
    )
  } else {
    if (!values['public-key']) throw new Error('Supply a trusted --public-key')
    const meta = verify(file, fs.readFileSync(values['public-key']), {
      outcomesOnly: values['outcomes-only'],
      guard: values.guard,
      customer: values.customer,
      pin: values.pin,
    })
    if (cmd === 'verify')
      return console.log(
        'Verified ' +
          (meta.customer || 'framework output') +
          ' (' +
          (meta.mode === 'guard'
            ? 'backend'
            : meta.outcomesOnly
              ? 'outcomes only'
              : meta.mode) +
          (meta.integrity === 'continuous' ? ' + continuous guard' : '') +
          ')',
      )
    if (meta.mode === 'tree' || meta.platform === 'browser')
      throw Error('Run requires a Node build')
    if (
      values.entry &&
      (meta.mode !== 'guard' ||
        values.entry.length !== 1 ||
        !meta.entries.includes(values.entry[0]))
    )
      throw Error('Specify one declared backend entry')
    const argv = meta.mode === 'bytecode' ? flags : []
    const child = spawnSync(
      process.execPath,
      [
        ...argv,
        path.resolve(
          file,
          meta.mode === 'guard'
            ? 'guard.cjs'
            : meta.moduleFormat === 'esm'
              ? 'index.mjs'
              : 'index.cjs',
        ),
        ...(meta.mode === 'guard'
          ? [values.entry?.[0] ?? meta.entries[0]]
          : []),
        ...forwarded,
      ],
      { stdio: 'inherit' },
    )
    if (child.error) throw child.error
    process.exitCode = child.status ?? 1
  }
}
main().catch((err) => {
  console.error('Obv-Spar: ' + err.message)
  process.exitCode = 1
})
