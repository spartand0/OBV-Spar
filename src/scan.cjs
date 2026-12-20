'use strict'
// A release hygiene filter for common accidents. No pattern matcher is a
// substitute for an explicit inventory and a review of application outputs.
function scan(data, policy) {
  policy?.scan(data)
  const text = typeof data === 'string' ? data : data.toString('utf8')
  if (/-----BEGIN (?:[A-Z0-9 ]+ )?PRIVATE KEY-----/.test(text))
    throw Error('Private key material in release')
  if (/[#@]\s*sourceMappingURL\s*=/.test(text))
    throw Error('Source map reference in release')
  if (
    /\b(?:gh[pousr]_[A-Za-z0-9]{36,}|github_pat_[\w]{60,}|npm_[A-Za-z0-9]{36}|AKIA[A-Z0-9]{16})\b/.test(
      text,
    )
  )
    throw Error('Possible credential in release')
}
// Check decoded string literals as well as on-disk bytes. This catches escaped
// values and short literals that are folded into the cache format.
function scanProgram(tree, policy) {
  require('acorn-walk').simple(tree, {
    Literal(node) {
      if (typeof node.value === 'string') scan(node.value, policy)
    },
    TemplateElement(node) {
      if (typeof node.value.cooked === 'string') scan(node.value.cooked, policy)
    },
  })
}
module.exports = { scan, scanProgram }
