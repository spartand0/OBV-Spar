import { chromium } from 'playwright'
import { createServer } from 'node:http'
import {
  readFileSync,
  writeFileSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { extname, join } from 'node:path'
import { pathToFileURL } from 'node:url'
import assert from 'node:assert/strict'
import { unzipSync } from 'fflate'
import compiler from '../../src/index.cjs'
const scratch = mkdtempSync(join(tmpdir(), 'obv-pages-'))
const server = createServer((req, res) => {
  const file =
    new URL(req.url, 'http://example.org').pathname.replace(
      /^\/OBV-Spar\//,
      '',
    ) || 'index.html'
  if (!/^[\w.-]+$/.test(file) || file.startsWith('.')) {
    res.writeHead(404)
    res.end()
    return
  }
  try {
    const types = {
      '.js': 'text/javascript',
      '.css': 'text/css',
      '.html': 'text/html',
      '.wasm': 'application/wasm',
      '.svg': 'image/svg+xml',
      '.woff2': 'font/woff2',
    }
    res.setHeader('Content-Type', types[extname(file)] || 'text/plain')
    res.end(readFileSync('dist/' + file))
  } catch {
    res.writeHead(404)
    res.end()
  }
})
await new Promise((r) => server.listen(0, '127.0.0.1', r))
const dest =
  process.env.PLAY_URL ||
  'http://127.0.0.1:' + server.address().port + '/OBV-Spar/?offline'
const browser = await chromium.launch({ channel: 'chrome', headless: true })
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
const logs = []
page.on('pageerror', (e) => logs.push(e.message))
page.on('console', (m) => {
  if (m.type() === 'error') logs.push(m.text().slice(0, 240))
})
const find = (s) => page.locator('#' + s)
const click = (s) => find(s).click()
const result = async () => {
  await page.waitForFunction(
    () =>
      ['Compiled', 'Compared', 'Build failed'].includes(
        document.getElementById('state').textContent,
      ),
    null,
    { timeout: 45000 },
  )
  assert.notEqual(
    await find('state').innerText(),
    'Build failed',
    await find('message').textContent(),
  )
}
const wait = async (id, s) =>
  find(id)
    .getByText(s, { exact: false })
    .first()
    .waitFor({ state: 'visible', timeout: 10000 })
const snap = async (name) => {
  if (process.env.SNAP)
    await page.screenshot({
      path: '../.scratch/' + name + '.png',
      fullPage: true,
    })
}
async function verifyDownload(saved, folder) {
  const files = unzipSync(readFileSync(await (await saved).path()))
  const client = join(scratch, folder)
  mkdirSync(client)
  for (const n of [
    'index.mjs',
    'package.json',
    'manifest.json',
    'signature.bin',
  ])
    writeFileSync(join(client, n), files['client/' + n])
  assert.equal(
    JSON.parse(readFileSync(join(client, 'manifest.json'))).outcomesOnly,
    true,
  )
  compiler.verify(client, Buffer.from(files['verify.pem']), {
    customer: 'demo',
    outcomesOnly: true,
  })
  return client
}
page.setDefaultTimeout(8000)
const edit = async (id, code) => {
  const loc = find(id).locator('.cm-content')
  await loc.fill(code)
}
try {
  await page.goto(dest)
  await page.waitForFunction(
    () => !document.getElementById('openEvidence').disabled,
    null,
    { timeout: 45000 },
  )
  await page.evaluate(() => document.fonts.ready)
  await snap('game')
  await wait('gameAnswer', '2')
  await click('openEvidence')
  await wait('publicCode', 'level')
  const caseDownload = page.waitForEvent('download')
  await click('getTarget')
  const targetFolder = await verifyDownload(caseDownload, 'target')
  const { level } = await import(
    pathToFileURL(join(targetFolder, 'index.mjs')).href
  )
  for (let n = 0; n < 1024; n++) assert.equal(level(n), n >> 8)
  await click('close')
  await find('gameInput').fill('767')
  await wait('gameAnswer', '2')
  await click('pick0')
  await click('pick2')
  await click('checkCase')
  await wait('modalTitle', 'Case solved')
  await wait('modalBody', '256 private models')
  await wait('modalBody', '767')
  await snap('reveal')
  await click('diff1')
  await wait('modalBody', 'differing offsets')
  await click('close')
  await click('checkCase')
  const opened = page.waitForEvent('popup')
  await click('openRule')
  const match = await opened
  await match
    .locator('#client')
    .getByText('2', { exact: true })
    .waitFor({ timeout: 30000 })
  assert.equal(
    await match.locator('#test input[type=number]').inputValue(),
    '767',
  )
  assert.match(
    await match.locator('#src .cm-content').innerText(),
    /Math.floor/,
  )
  await match.close()
  await click('checkCase')
  await click('nextCase')
  await wait('gameAnswer', '1')
  for (const i of [0, 1, 2]) await click('pick' + i)
  await click('checkCase')
  await wait('modalTitle', 'Case solved')
  await click('nextCase')
  await wait('gameAnswer', '1')
  await click('pick0')
  await click('checkCase')
  await wait('modalTitle', 'Take another look')
  await click('close')
  await click('pick0')
  await click('pick1')
  await click('checkCase')
  await wait('modalTitle', 'Case solved')
  await click('close')
  await page.setViewportSize({ width: 320, height: 800 })
  assert(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  )
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.locator('.gameLinks a[href="#playground"]').click()
  console.log(
    'Passed all 3 source cases, real package comparisons and a wrong answer',
  )
  await result()
  await wait('client', '150')
  await page.evaluate(() => document.fonts.ready)
  await snap('desktop')
  await click('plates')
  assert.equal(await find('plates').getAttribute('aria-pressed'), 'true')
  await click('orbit')
  await click('byteMap')
  const grids = page.locator('.bitmap')
  assert.equal(await grids.count(), 2)
  assert.equal(await grids.first().locator('span').count(), 153)
  await grids.first().press('ArrowRight')
  assert.equal(await grids.first().getAttribute('aria-valuenow'), '1')
  await snap('bytes')
  await click('close')
  await click('animate')
  assert.equal(
    await find('animate').getAttribute('aria-label'),
    'Play animation',
  )
  await click('animate')
  await click('focusMode')
  assert.equal(await find('hero').isVisible(), false)
  await page.keyboard.press('Escape')
  assert.equal(await find('hero').isVisible(), true)
  const originalSize = (await find('out').innerText()).length
  await click('minify')
  await result()
  await wait('client', '150')
  assert.equal(await find('minify').getAttribute('aria-checked'), 'true')
  assert((await find('out').innerText()).length < originalSize)
  await click('minify')
  await result()
  await wait('client', '150')
  await find('test').locator('input[type=number]').fill('12')
  await wait('client', '200')
  await click('benchTab')
  await click('measure')
  await wait('chart', 'calls per batch')
  await click('checkTab')
  await click('tamper')
  await wait('verdict', 'Modified copy rejected')
  await click('download')
  const saved = page.waitForEvent('download')
  await click('zip0')
  const client = await verifyDownload(saved, 'client')
  assert.equal(
    (await import(pathToFileURL(join(client, 'index.mjs')).href)).fee(6),
    150,
  )
  await click('close')
  console.log('Verified a browser-signed ZIP with the Node compiler')
  await click('navChallenge')
  await wait('challenge', 'Identical client files')
  await snap('challenge')
  await click('clientSignal')
  await wait('modalBody', 'Identical module bytes')
  await click('close')
  await edit('out', 'export function fee(units: number) { return 50 }')
  await click('compile')
  await wait('challenge', 'deliveries differ')
  await click('byteMap')
  await wait('modalBody', 'differing offsets')
  assert(await page.locator('.bitmap .different').count())
  await click('close')
  await click('navPlay')
  await wait('client', '150')
  for (const [i, value] of [
    '150',
    '1275',
    'watch',
    '64',
    'enter',
    '34',
  ].entries()) {
    if (i) await find('example').selectOption('' + i)
    await result()
    await wait('client', value)
    await wait('match', 'Match')
  }
  console.log(
    'Passed six runnable examples and both outcomes of the source challenge',
  )
  await find('example').selectOption('6')
  await wait('test', 'node:child_process')
  await snap('node')
  await click('byteMap')
  await grids.last().press('PageDown')
  assert.equal(await grids.last().getAttribute('aria-valuenow'), '576')
  await click('close')
  assert.match(await find('out').innerText(), /spawnSync/)
  await find('example').selectOption('1')
  await result()
  const nodeCode = process.env.PASTED
    ? readFileSync(process.env.PASTED, 'utf8')
    : `'use strict'
 const { spawnSync } = require('node:child_process')
 const path = require('node:path')
 module.exports = { compileCore(dir) { return spawnSync('rustc', [path.join(dir,'main.rs')]) } }`
  await edit('src', nodeCode)
  await click('compile')
  await wait('test', 'node:child_process')
  await wait('state', 'No output')
  assert.equal(await find('out').isVisible(), false)
  assert.equal(await find('download').isEnabled(), false)
  assert.equal(await find('copy').isEnabled(), false)
  await snap('blocked')
  await click('useNode')
  await wait('test', 'Node bundle')
  assert.match(await find('out').innerText(), /rustc/)
  await find('file').setInputFiles([
    {
      name: 'index.ts',
      mimeType: 'text/plain',
      buffer: Buffer.from(
        'import {scale} from "./helper"; export function fee(n:number){return scale(n)}',
      ),
    },
    {
      name: 'helper.ts',
      mimeType: 'text/plain',
      buffer: Buffer.from('export const scale = (n:number) => n*4'),
    },
  ])
  await click('chooseFile')
  await click('compile')
  await result()
  await wait('client', '24')
  console.log(
    'Blocked implicit source fallback and passed explicit Node mode and multi-file TypeScript',
  )
  await click('pass')
  await wait('modalBody', '1–16')
  await click('close')
  await find('example').selectOption('0')
  await result()
  for (const edition of ['Base', 'A', 'B', 'C', 'D']) {
    await find('edition').selectOption(edition)
    await click('compile')
    await result()
    await wait('client', '150')
  }
  await click('policyTab')
  await find('format').selectOption('cjs')
  await find('compact').check()
  await find('domain').fill('[{"min":0,"max":7}]')
  await click('compile')
  await result()
  await wait('pass', '8 / 8')
  await click('manifestTab')
  assert.match(await find('out').innerText(), /cjs/)
  await click('sourceTab')
  await edit('src', 'export const twice = (val: number) => val * 2')
  await click('compile')
  await result()
  await wait('client', '12')
  await edit(
    'src',
    'export const twice = () => typeof fetch + "/" + typeof document',
  )
  await click('compile')
  await wait('message', 'unapproved text')
  assert.equal(await find('download').isEnabled(), false)
  await click('policyTab')
  await find('publicStrings').fill('["undefined/undefined"]')
  await click('sourceTab')
  await click('compile')
  await result()
  await wait('client', 'undefined/undefined')
  for (const source of [
    'module.exports = { square: n => n*n }',
    'module.exports = n => n*n',
  ]) {
    await edit('src', source)
    await click('compile')
    await result()
    await wait('client', '36')
  }
  await edit('src', 'export const twice = (n: number) => [n]')
  await click('compile')
  await wait('message', 'scalar')
  await edit('src', 'export function twice(n: number) {return n + }')
  await click('compile')
  await wait('message', 'Line')
  await edit('src', 'export function forever(){ while(true){} }')
  await click('compile')
  await click('compile')
  await wait('state', 'Stopped')
  await click('reset')
  await result()
  await wait('client', '150')
  console.log(
    'Passed editions, new source, policy, encapsulation and error recovery',
  )
  for (const w of [1280, 926, 768, 640, 390, 360, 320]) {
    await page.setViewportSize({ width: w, height: w < 700 ? 840 : 870 })
    // Editing can scroll the hero off-screen, where it intentionally stops.
    // Wait for the first painted frame at the new viewport's actual size.
    await page.evaluate(() => window.scrollTo(0, 0))
    await page.waitForFunction(
      () => {
        const c = document.getElementById('scene')
        const ratio = Math.min(devicePixelRatio || 1, 2)
        return (
          c.width &&
          c.height &&
          c.width === Math.floor(c.clientWidth * ratio) &&
          c.height === Math.floor(c.clientHeight * ratio) &&
          c.getContext('2d').getImageData(c.width * 0.6, c.height * 0.49, 1, 1)
            .data[3] > 0
        )
      },
      null,
      { timeout: 5000 },
    )
    await snap('size' + w)
    assert(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
      'Overflow at ' + w,
    )
  }
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.waitForFunction(
    () => document.getElementById('animate').title === 'Play animation',
  )
  await click('byteMap')
  assert(await find('modal').evaluate((el) => el.scrollWidth <= el.clientWidth))
  await click('close')
  await click('theme')
  await snap('light')
  await click('guide')
  await wait('modalTitle', 'Playground guide')
  await click('close')
  await page.waitForFunction(
    () =>
      document.querySelector('#local').textContent.includes('Ready offline'),
    null,
    { timeout: 45000 },
  )
  await page.context().setOffline(true)
  await page.reload()
  await result()
  await wait('client', '150')
  await find('example').selectOption('1')
  await result()
  await wait('client', '1275')
  assert.deepEqual(logs, [])
  console.log(
    'Passed seven viewport widths, motion controls, focus mode, minify, theme toggle, guide and offline reload',
  )
} catch (e) {
  console.log(
    logs,
    await find('state').textContent(),
    (await page.locator('body').innerText()).slice(-700),
  )
  await snap('error')
  throw e
} finally {
  await browser.close()
  server.close()
  rmSync(scratch, { force: true, recursive: true })
}
