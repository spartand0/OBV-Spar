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
const page = await browser.newPage({
  hasTouch: true,
  viewport: { width: 1440, height: 900 },
})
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
      ['Compiled', 'Build failed'].includes(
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
    () => document.querySelector('#status')?.classList.contains('ok'),
    null,
    { timeout: 45000 },
  )
  await page.evaluate(() => document.fonts.ready)
  await wait('amount', '$60')
  await wait('status', 'All 20 prices match')
  const key = (name) => page.locator('[data-key="' + name + '"]')
  const padKey = async (name) => {
    await key(name).hover({ force: true })
    await key(name).click()
  }
  await page.waitForFunction(
    () => document.querySelector('.device').getAnimations().length > 0,
  )
  await padKey('8')
  await wait('readout', '$84')
  await wait('amount', '$84')
  assert.equal(await find('seats').inputValue(), '8')
  await padKey('print')
  await page.waitForFunction(
    () => {
      const transform = getComputedStyle(
        document.querySelector('#ticket'),
      ).transform
      return transform !== 'none' && new DOMMatrix(transform).m42 > 20
    },
    null,
    { timeout: 3500 },
  )
  await click('motion')
  assert.equal(
    await find('motion').getAttribute('aria-label'),
    'Play calculator animation',
  )
  const artAnimations = () =>
    page
      .locator('.machine')
      .evaluate((el) => el.getAnimations({ subtree: true }).length)
  assert.equal(await artAnimations(), 0)
  await padKey('20')
  await padKey('+')
  await wait('readout', '$192')
  await padKey('−')
  await wait('paperSeats', '19 SEATS')
  await key('8').press('ArrowDown')
  await page.keyboard.press('Enter')
  await wait('paperSeats', '5 SEATS')
  await wait('amount', '$48')
  await padKey('C')
  await wait('amount', '$60')
  await click('motion')
  await page.waitForFunction(
    () => document.querySelector('.device').getAnimations().length > 0,
  )
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.waitForFunction(() =>
    document.querySelector('.illustration').classList.contains('still'),
  )
  assert.equal(await artAnimations(), 0)
  await padKey('7')
  await wait('amount', '$72')
  assert.equal(await artAnimations(), 0)
  await padKey('C')
  await page.mouse.move(0, 0)
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  await page.waitForFunction(
    () => document.querySelector('.device').getAnimations().length > 0,
  )
  console.log(
    'Verified moving paper, keypad, shared slider, pause, keyboard and reduced motion',
  )
  await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }))
  if (process.env.SNAP) {
    await page.setViewportSize({ width: 1440, height: 1055 })
    await page.screenshot({
      path: '../.scratch/pricing.png',
      animations: 'disabled',
    })
  }
  for (const width of [1280, 926, 768, 640, 390, 360, 320]) {
    await page.setViewportSize({ width, height: 850 })
    assert(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
      'Pricing page overflow at ' + width,
    )
    if (width === 390) {
      await page.evaluate(() =>
        window.scrollTo({ top: 0, behavior: 'instant' }),
      )
      const hit = await key('10').boundingBox()
      await page.touchscreen.tap(hit.x + hit.width / 2, hit.y + hit.height / 2)
      await wait('amount', '$96')
      const clear = await key('C').boundingBox()
      await page.touchscreen.tap(
        clear.x + clear.width / 2,
        clear.y + clear.height / 2,
      )
      await wait('paperSeats', '6 SEATS')
      await page.mouse.move(0, 0)
    }
    if (width === 390 || width === 768) await snap('pricing' + width)
  }
  await page.setViewportSize({ width: 1440, height: 900 })
  await find('seats').fill('5')
  await wait('amount', '$48')
  await wait('paperSeats', '5 SEATS')
  await wait('readout', '$48')
  await find('seats').fill('4')
  await wait('amount', '$48')
  await click('inspect')
  await wait('clientCode', 'quote')
  assert.doesNotMatch(
    await find('clientCode').textContent(),
    /const rate|seats - free|Math.floor/,
  )
  const download = page.waitForEvent('download')
  await click('save')
  const moduleFile = join(scratch, 'index.mjs')
  await (await download).saveAs(moduleFile)
  assert.equal(
    readFileSync(moduleFile, 'utf8'),
    await find('clientCode').textContent(),
  )
  const { quote } = await import(pathToFileURL(moduleFile).href)
  for (let n = 1; n <= 20; n++)
    assert.equal(quote(n), (n - Math.floor(n / 5)) * 12)
  for (const n of [0, 2.5, 21]) assert.throws(() => quote(n), RangeError)
  await click('dismiss')
  await edit('rule', 'export const quote = (seats:number) => seats * 17')
  await wait('amount', '$68')
  await wait('paperPrice', '$68')
  await edit('rule', 'export const quote = () =>')
  await wait('status', 'Line')
  assert.equal(await find('inspect').isEnabled(), false)
  await click('restore')
  await wait('amount', '$60')
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => true))
  await page.locator('.editorLink').click()
  console.log(
    'Verified the pricing example, downloaded JS, all 20 calls, edits, error recovery and responsive layout',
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
  await click('reset')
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
  console.log('Passed six runnable examples')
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
  await click('navPlay')
  await wait('amount', '$60')
  await find('seats').fill('20')
  await wait('amount', '$192')
  assert.deepEqual(logs, [])
  console.log(
    'Passed seven viewport widths, motion controls, focus mode, minify, theme toggle, guide and offline reload',
  )
} catch (e) {
  console.log(
    logs,
    await page
      .locator('#state, #status')
      .first()
      .textContent({ timeout: 1500 })
      .catch(() => 'unavailable'),
    (await page.locator('body').innerText()).slice(-700),
  )
  await snap('error')
  throw e
} finally {
  await browser.close()
  server.close()
  rmSync(scratch, { force: true, recursive: true })
}
