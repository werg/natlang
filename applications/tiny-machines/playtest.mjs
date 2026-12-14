// Run against a running server. Hold a radio call until the player has assigned
// both routes, then replay all three missions in the browser without a model.
import { chromium } from '../../ts-host/node_modules/playwright-core/index.mjs'
import assert from 'node:assert/strict'
const browser = await chromium.launch({ args: ['--enable-unsafe-swiftshader'] })
try {
  const page = await browser.newPage({ reducedMotion: 'reduce', viewport: { width: 960, height: 680 } })
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  let release
  const gate = new Promise((resolve) => {
    release = resolve
  })
  await page.route('**/dispatch', async (route) => {
    await gate
    await route.fulfill({ json: { target: 1 } })
  })
  await page.goto('http://127.0.0.1:' + (process.env.TINY_PORT || 4175))
  const click = (selector) => page.locator(selector).click()
  const route = async (p, i) => {
    await click('.pilot:nth-child(' + (p + 1) + ')')
    await click('#site' + i)
  }
  async function fly() {
    await click('#launch')
    await page.waitForFunction(() => !document.querySelector('#restart').disabled)
  }
  await route(0, 2)
  await route(1, 0)
  const replied = page.waitForResponse('**/dispatch')
  release()
  await replied
  await page.waitForLoadState('networkidle')
  assert.match(await page.locator('#crew').innerText(), /Rose Rock[\s\S]*Pine Peak/)
  await page.unroute('**/dispatch')
  await page.route('**/dispatch', (r) => r.fulfill({ json: { manual: true } }))
  await route(1, 3)
  await fly()
  assert.match(await page.locator('dialog').innerText(), /Storm over/)
  await click('dialog button:first-child')
  for (const [level, plan] of [
    [
      [2, 0],
      [null, 1],
      [null, 3],
    ],
    [
      [1, 3],
      [1, 0],
      [0, 2],
      [2, null],
    ],
    [
      [3, 3],
      [1, 0],
      [2, 1],
      [2, 2],
    ],
  ].entries()) {
    if (level === 2) {
      await page.setViewportSize({ width: 390, height: 844 })
      await click('#shield')
      await click('#site0')
    }
    for (const orders of plan) {
      for (const [p, i] of orders.entries()) if (i !== null) await route(p, i)
      await fly()
    }
    assert.match(await page.locator('dialog').innerText(), /home!|clear!/)
    await click('dialog button:first-child')
  }
  assert.deepEqual(errors, [])
  console.log('Passed late reply, storm loss, retry, all missions and mobile shield.')
} finally {
  await browser.close()
}
