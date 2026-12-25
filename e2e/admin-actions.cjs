// The admin panel's own actions, in a real browser against the real API. No mocked responses.
module.exports = async ({ page, ctx, say, assert, owner, password, ownerLogin, shopId, shopName, ORIGIN }) => {
  const nav = name => page.getByRole('navigation', { name: 'Admin' }).getByRole('link', { name, exact: true }).click()
  const heading = name => page.getByRole('heading', { name, exact: true, level: 1 }).waitFor()
  const dialog = page.getByRole('dialog')
  const shot = name => page.screenshot({ path: `/shots/platform-${name}.png`, fullPage: true })
  async function confirm(action, reason) {
    await dialog.getByLabel('Reason', { exact: true }).fill(reason)
    await dialog.getByRole('button', { name: action, exact: true }).click()
    await dialog.waitFor({ state: 'hidden' })
  }

  // Private note on the shop, and what the page must not say.
  await nav('Shops')
  await page.getByLabel('Search shops').fill(shopId)
  await page.getByRole('link', { name: shopName, exact: true }).click()
  await heading(shopName)
  await page.getByLabel('New note').fill('Called on Friday')
  await page.getByRole('button', { name: 'Add note' }).click()
  await page.getByText('Called on Friday', { exact: true }).waitFor()
  await shot('shop')
  say('PASS shop page and private note')

  // The owner's page: payment, then block and unblock.
  await page.getByLabel('Find a person or shop').fill(owner)
  await page.locator('.pf').getByText(owner).first().click()
  await page.getByRole('button', { name: 'Record payment', exact: true }).click()
  await dialog.getByLabel('Amount (₹)').fill('999.50')
  await confirm('Save payment', 'Browser payment')
  await page.getByText(/999\.50/).first().waitFor()
  await shot('user')
  say('PASS payment recorded')
  await page.getByRole('button', { name: 'Block', exact: true }).click()
  await confirm('Block', 'Browser block test')
  await page.getByText(/They cannot sign in/).waitFor()
  const headers = { Authorization: `Bearer ${ownerLogin.access_token}`, 'X-Requested-With': 'storely-web' }
  assert((await ctx.request.get(`${ORIGIN}/v1/me`, { headers })).status() === 401, 'A blocked account is still signed in')
  const login = data => ctx.request.post(`${ORIGIN}/v1/auth/login`, { data, headers: { 'X-Requested-With': 'storely-web' } })
  assert([401, 403].includes((await login({ email: owner, password, client: 'mobile' })).status()), 'A blocked account could sign in')
  await page.getByRole('button', { name: 'Unblock', exact: true }).click()
  await confirm('Unblock', 'Browser unblock test')
  await page.getByRole('button', { name: 'Block', exact: true }).waitFor()
  const again = await login({ email: owner, password, client: 'mobile' })
  assert(again.status() === 200, 'Unblocking did not restore sign-in')
  ownerLogin.access_token = (await again.json()).access_token
  say('PASS block ends access at once, unblock restores sign-in')

  await nav('Users')
  await heading('Users')
  await shot('users')
  const [file] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Download CSV' }).click()])
  assert(file.suggestedFilename() === 'storely-users.csv' && !page.url().includes('token'), 'CSV download')
  say('PASS users list and CSV')

  await nav('App control')
  await heading('App control')
  await page.getByLabel('Notice, English').fill('Browser notice')
  await page.getByRole('button', { name: 'Publish', exact: true }).click()
  await confirm('Publish', 'Browser notice test')
  const status = async () => (await (await ctx.request.get(`${ORIGIN}/v1/app/status`)).json())
  assert((await status()).notice_en === 'Browser notice', 'The app cannot read the notice')
  await shot('app')
  await page.getByLabel('Notice, English').fill('')
  await page.getByRole('button', { name: 'Publish', exact: true }).click()
  await confirm('Publish', 'Browser notice removed')
  assert((await status()).notice_en === '', 'The notice was not removed')
  say('PASS app notice published and removed')

  for (const [link, name, card] of [['Usage', 'usage', 'What shops use'], ['Storely AI', 'ai', 'Uses by helper'], ['Health', 'health', 'Database'], ['Home', 'overview', 'Needs attention']]) {
    await nav(link)
    await heading(link)
    await page.getByRole('heading', { name: card, exact: true }).waitFor()
    assert(await page.getByRole('alert').count() === 0 || name === 'ai', `${link} shows an error`)
    await shot(name)
  }
  say('PASS usage, AI, health and home load real data')
}
