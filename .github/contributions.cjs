'use strict'
const { readFileSync } = require('node:fs')
const { join } = require('node:path')

// Only read the event as data. The contributor's checkout is never needed.
function sections(markdown) {
  const result = new Map()
  let current
  for (const line of markdown.replace(/<!--[\s\S]*?-->/g, '').split(/\r?\n/)) {
    const text = line.trim()
    if (text.startsWith('## ')) {
      current = []
      result.set(text, current)
    } else if (text) current?.push(text)
  }
  return result
}

const template = readFileSync(join(__dirname, 'pull_request_template.md'), 'utf8')
const event = JSON.parse(readFileSync(process.env.GITHUB_EVENT_PATH, 'utf8'))
const submitted = sections(event.pull_request.body ?? '')
for (const [heading, lines] of sections(template)) {
  const answers = submitted.get(heading) ?? []
  const tasks = lines.filter((line) => line.startsWith('- [ ] '))
  if (tasks.length) {
    const done = new Set(answers.map((line) => line.replace(/^- \[x\] /i, '- [x] ')))
    for (const task of tasks) {
      if (!done.has(task.replace('[ ]', '[x]'))) {
        console.error('Please complete this item in the PR description:', task)
        process.exitCode = 1
      }
    }
  } else if (!answers.length) {
    console.error('Please complete the PR description under', heading)
    process.exitCode = 1
  }
}
