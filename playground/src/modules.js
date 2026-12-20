import { build } from 'esbuild-wasm'
import { simple } from 'acorn-walk'

// Only resolve user-selected files. Unknown paths and packages are left to Node.
export function inspect(tree) {
  let link = false,
    host = false,
    commonjs = false
  simple(tree, {
    ImportDeclaration() {
      link = true
    },
    ExportAllDeclaration() {
      link = true
    },
    ExportNamedDeclaration(n) {
      if (n.source) link = true
    },
    ImportExpression() {
      link = true
      host = true
    },
    CallExpression(n) {
      if (n.callee.name === 'require') link = true
    },
    Identifier(n) {
      if (['__dirname', '__filename', 'process', 'Buffer'].includes(n.name))
        host = true
      if (['exports', 'module'].includes(n.name)) commonjs = true
    },
  })
  return { link, host, commonjs }
}
const suffixes = [
  '',
  '.ts',
  '.js',
  '.mjs',
  '.cjs',
  '.mts',
  '.cts',
  '.json',
  '/index.js',
  '/index.ts',
  '/index.cjs',
]
function relative(from, path) {
  const parts = from.split('/').slice(0, -1)
  for (const next of path.split('/')) {
    if (!next || next === '.') continue
    if (next === '..') {
      if (!parts.length) return null
      parts.pop()
    } else parts.push(next)
  }
  return parts.join('/')
}
export async function linkModules(config, define, compact, format) {
  const { code, language, entry = 'main.' + language, files = [] } = config
  const contents = new Map([...files, [entry, code]])
  const unresolved = new Set()
  const linked = await build({
    entryPoints: [entry],
    write: false,
    bundle: true,
    platform: 'node',
    metafile: true,
    format,
    target: 'node22',
    minify: compact,
    define,
    legalComments: 'inline',
    logLevel: 'silent',
    plugins: [
      {
        name: 'local-modules',
        setup(b) {
          b.onResolve({ filter: /.*/ }, ({ kind, importer, path }) => {
            if (kind === 'entry-point')
              return { path: entry, namespace: 'project' }
            if (path.startsWith('.')) {
              const name = relative(importer, path)
              if (name !== null)
                for (const suffix of suffixes)
                  if (contents.has(name + suffix))
                    return { path: name + suffix, namespace: 'project' }
            }
            unresolved.add(path)
            return { path, external: true }
          })
          b.onLoad({ filter: /.*/, namespace: 'project' }, ({ path }) => ({
            contents: contents.get(path),
            loader:
              path === entry
                ? language
                : path.endsWith('.json')
                  ? 'json'
                  : path.endsWith('ts')
                    ? 'ts'
                    : 'js',
          }))
        },
      },
    ],
  })
  const output = linked.outputFiles[0].text
  return {
    output,
    imports: [...unresolved].sort(),
    modules: Object.keys(linked.metafile.inputs).length,
    warnings: linked.warnings.map((w) => w.text),
  }
}
