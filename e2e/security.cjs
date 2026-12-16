// Real-browser check of the security hardening on the local stack (make up in
// ../storelyapi). Emailed-code sign-in, the wrong-code lockout, session storage,
// the refresh cookie, CSP and the body limit. Creates throwaway example.com users.
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright')
const assert = require('node:assert/strict')
const crypto = require('node:crypto')
const ORIGIN = process.env.STORELY_WEB_ORIGIN || 'https://app.storely.localhost'
const MAIL = process.env.STORELY_MAIL_ORIGIN || 'http://host.docker.internal:8025'
const say = (m) => process.stdout.write(m + '\n')

async function mailCode(email, after = 0) {
  for (let i = 0; i < 80; i++) {
    const found = await (await fetch(`${MAIL}/api/v1/search?query=${encodeURIComponent(`to:${email}`)}`)).json()
    for (const row of found.messages || []) {
      if (Date.parse(row.Created) < after) continue
      const message = await (await fetch(`${MAIL}/api/v1/message/${row.ID}`)).json()
      const code = /\b(\d{6})\b/.exec(message.Text)
      if (code) return code[1]
    }
    await new Promise((r) => setTimeout(r, 250))
  }
  throw new Error('no code email for ' + email)
}

async function askForCode(page, email) {
  await page.goto(ORIGIN + '/login')
  await page.getByRole('button', { name: 'Continue with email' }).click()
  await page.getByLabel('Email', { exact: true }).fill(email)
  await page.getByRole('button', { name: 'Email me a code' }).click()
  await page.getByLabel('6-digit code').waitFor()
}

;(async () => {
  const browser = await chromium.launch({ args: process.env.STORELY_PROXY_IP ? [`--host-resolver-rules=MAP app.storely.localhost ${process.env.STORELY_PROXY_IP}`] : [] })
  let failed = 0
  const step = async (name, fn) => {
    try { await fn(); say('  PASS  ' + name) } catch (e) { failed++; say('  FAIL  ' + name + '\n        ' + String(e.message).split('\n')[0]) }
  }
  const ctx = await browser.newContext({ ignoreHTTPSErrors: true })
  const page = await ctx.newPage()
  page.setDefaultTimeout(15000)
  const problems = []
  page.on('pageerror', (e) => problems.push(e.message))
  page.on('console', (m) => { if (m.type() === 'error' && /Content Security Policy|Refused to/.test(m.text())) problems.push(m.text()) })

  const locked = `locked-${crypto.randomUUID()}@example.com`
  await step('ten wrong codes lock the email; the right code is then refused too', async () => {
    const since = Date.now() - 1000
    await askForCode(page, locked)
    const right = await mailCode(locked, since)
    const wrong = right === '000000' ? '111111' : '000000'
    for (let i = 0; i < 10; i++) {
      await page.getByLabel('6-digit code').fill(wrong)
      await page.getByRole('button', { name: 'Sign in', exact: true }).click()
      await page.getByRole('alert').first().waitFor()
    }
    await page.getByLabel('6-digit code').fill(right)
    await page.getByRole('button', { name: 'Sign in', exact: true }).click()
    await page.getByText('Too many wrong codes. Try again later.').waitFor()
    assert.ok(!page.url().includes('/businesses'), 'locked email signed in')
  })

  const owner = `security-${crypto.randomUUID()}@example.com`
  await step('emailed-code sign-in works', async () => {
    const since = Date.now() - 1000
    await askForCode(page, owner)
    await page.getByLabel('6-digit code').fill(await mailCode(owner, since))
    await page.getByRole('button', { name: 'Sign in', exact: true }).click()
    await page.waitForURL((u) => !u.pathname.startsWith('/login'))
  })

  await step('no token in localStorage or sessionStorage', async () => {
    const stored = await page.evaluate(() => JSON.stringify({ ...localStorage }) + JSON.stringify({ ...sessionStorage }))
    assert.ok(!/eyJ[\w-]+\.[\w-]+\./.test(stored), 'a JWT is in browser storage')
  })

  await step('refresh cookie is httpOnly, Secure, SameSite=Strict, scoped to /v1/auth', async () => {
    const cookie = (await ctx.cookies()).find((c) => /refresh/i.test(c.name))
    assert.ok(cookie, 'no refresh cookie')
    assert.equal(cookie.httpOnly, true); assert.equal(cookie.secure, true)
    assert.equal(cookie.sameSite, 'Strict'); assert.equal(cookie.path, '/v1/auth')
  })

  await step('reload keeps the session', async () => {
    await page.reload()
    await page.waitForLoadState('networkidle')
    assert.ok(!new URL(page.url()).pathname.startsWith('/login'), 'reload went back to sign-in')
  })

  await step('a 1 MiB body to sign-in is refused before parsing (413)', async () => {
    const status = await page.evaluate(async () => (await fetch('/v1/auth/login', {
      method: 'POST', headers: { 'content-type': 'application/json', 'X-Requested-With': 'storely-web' },
      body: JSON.stringify({ email: 'a'.repeat(1 << 20) }),
    })).status)
    assert.equal(status, 413)
  })

  await step('/health is not served by the web origin', async () => {
    const body = await page.evaluate(async () => (await fetch('/health')).text())
    assert.ok(!body.includes('"status"'), 'the API answered /health through the web origin')
  })

  await step('Google nonce endpoint answers through the web origin', async () => {
    const out = await page.evaluate(async () => (await fetch('/v1/auth/google/nonce', {
      method: 'POST', headers: { 'content-type': 'application/json', 'X-Requested-With': 'storely-web' }, body: '{}',
    })).json())
    assert.ok(typeof out.nonce === 'string' && out.nonce.length >= 16)
  })

  await step('no page errors or CSP violations', async () => {
    assert.deepEqual(problems, [])
  })

  await browser.close()
  say(failed ? `${failed} step(s) FAILED` : 'all steps passed')
  process.exit(failed ? 1 : 0)
})()
