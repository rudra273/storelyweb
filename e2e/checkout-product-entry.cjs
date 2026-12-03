// Localhost acceptance using a disposable shop/product supplied by the coordinator.
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright')
const fs = require('node:fs')
const assert = require('node:assert/strict')
const origin = process.env.STORELY_WEB_ORIGIN || 'http://127.0.0.1:5173'
if (!['localhost', '127.0.0.1', 'app.storely.localhost'].includes(new URL(origin).hostname)) throw new Error('Localhost origin required')
if (!process.env.STORELY_FIXTURE) throw new Error('Run-owned STORELY_FIXTURE required')
const fixture = JSON.parse(fs.readFileSync(process.env.STORELY_FIXTURE, 'utf8'))
const initialCode = 'CHECKOUT-MISSING-102'
const correctedBarcode = 'CHECKOUT-CORRECTED-103'

;(async () => {
  const browser = await chromium.launch({ ...(process.env.CHROME_EXECUTABLE ? { executablePath: process.env.CHROME_EXECUTABLE } : {}) })
  const context = await browser.newContext({ ignoreHTTPSErrors: true })
  const page = await context.newPage()
  page.setDefaultTimeout(15000)
  try {
    const login = await context.request.post(origin + '/v1/auth/login', {
      data: { email: fixture.email, password: fixture.password, client: 'mobile' },
      headers: { 'X-Requested-With': 'storely-web' },
    })
    assert.ok(login.ok())
    const headers = { authorization: `Bearer ${(await login.json()).access_token}` }
    const productsPath = `/v1/shops/${fixture.shop_id}/products`
    const originalResponse = await context.request.get(`${origin}${productsPath}/${fixture.product_uuid}`, { headers })
    assert.ok(originalResponse.ok())
    const original = (await originalResponse.json()).product
    await page.goto(origin + '/billing/new')
    await page.getByLabel('Email', { exact: true }).fill(fixture.email)
    await page.getByLabel('Password', { exact: true }).fill(fixture.password)
    await page.getByRole('button', { name: 'Sign in', exact: true }).click()
    const scan = page.getByLabel('Scan barcode or search items', { exact: true })
    async function scanCode(code) { await scan.fill(code); await scan.press('Enter') }
    const originalQuantity = page.getByLabel(`Quantity for ${original.name}`, { exact: true })
    await scanCode(original.name)
    await originalQuantity.waitFor()
    await originalQuantity.fill('2')
    await page.getByRole('button', { name: 'Add customer', exact: true }).click()
    await page.getByLabel('Name', { exact: true }).fill('Product entry customer')
    await page.getByRole('button', { name: 'Done', exact: true }).click()
    await page.locator('summary').filter({ hasText: /^\+ Discount/ }).click()
    const discount = page.getByLabel('Discount (%)', { exact: true })
    const discountedPreview = page.waitForResponse(r => {
      if (!r.ok() || r.request().method() !== 'POST' || !new URL(r.url()).pathname.endsWith('/bills/preview')) return false
      return Number(r.request().postDataJSON().discount_value) === 10
    })
    await discount.fill('10')
    await discountedPreview
    await page.getByLabel('Partial', { exact: true }).check()
    const partial = page.getByLabel('Amount received (₹)', { exact: true })
    await partial.fill('50.001')
    const createProduct = page.getByRole('button', { name: 'Create item with this barcode', exact: true })
    const editor = page.getByRole('dialog', { name: 'Create new item', exact: true })
    await scanCode(initialCode)
    await createProduct.click()
    await editor.waitFor()
    const barcode = editor.getByLabel('Item code / Barcode', { exact: true })
    assert.equal(await barcode.inputValue(), initialCode)
    await editor.getByRole('button', { name: 'Cancel', exact: true }).click()
    await editor.waitFor({ state: 'hidden' })
    assert.equal(await originalQuantity.inputValue(), '2')
    assert.equal(await partial.inputValue(), '50.001')
    if (!await createProduct.isVisible()) await scanCode(initialCode)
    await createProduct.click()
    await editor.waitFor()
    await editor.getByLabel('Item name', { exact: true }).fill('Checkout catalog addition')
    await editor.getByLabel('Sales price (₹)', { exact: true }).fill('20')
    await editor.getByLabel('Opening stock', { exact: false }).fill('3')
    await barcode.fill(correctedBarcode)
    const productSave = page.waitForResponse(r => r.request().method() === 'POST' && new URL(r.url()).pathname === productsPath)
    let oldCodeLookups = 0
    let productPosts = 0
    page.on('request', req => {
      if (req.method() === 'POST' && new URL(req.url()).pathname === productsPath) productPosts++
      const url = new URL(req.url())
      if (url.pathname === `${productsPath}/lookup` && url.searchParams.get('code') === initialCode) oldCodeLookups++
    })
    await page.evaluate(() => {
      const set = Storage.prototype.setItem
      Storage.prototype.setItem = function (key, value) {
        if (key.startsWith('storely.draft.bill.') && JSON.parse(value).data?.items.length > 1) {
          throw new DOMException('Fixture blocks the returned cart write', 'QuotaExceededError')
        }
        return set.call(this, key, value)
      }
    })
    await editor.getByRole('button', { name: 'Save', exact: true }).click()
    const response = await productSave
    assert.ok(response.ok(), 'Product creation accepted')
    const { product } = await response.json()
    assert.equal(product.barcode, correctedBarcode)
    await editor.waitFor({ state: 'hidden' })
    const newQuantity = page.getByLabel('Quantity for Checkout catalog addition', { exact: true })
    const retry = page.getByRole('button', { name: 'Retry adding saved product', exact: true })
    await retry.waitFor()
    assert.equal(await newQuantity.count(), 0, 'Failed cart persistence did not replace the draft')
    assert.equal(await originalQuantity.inputValue(), '2')
    await page.reload()
    await retry.waitFor()
    await retry.click()
    assert.equal(await newQuantity.inputValue(), '1')
    assert.equal(productPosts, 1, 'Cart recovery does not create the product again')
    assert.equal(await originalQuantity.inputValue(), '2')
    assert.equal(await discount.inputValue(), '10')
    await page.getByText('Product entry customer', { exact: true }).waitFor()
    await page.getByText(/Review the updated bill amounts and choose how the customer paid again/).waitFor()
    await page.getByLabel('Partial', { exact: true }).check()
    assert.equal(await partial.inputValue(), '50.001')
    assert.equal(oldCodeLookups, 0, 'The original scanned code does not identify the saved product')
    const accountDraft = await page.evaluate(shop => Object.keys(localStorage).find(k => k.startsWith('storely.draft.bill.') && k.endsWith(`.${shop}`)), fixture.shop_id)
    await page.waitForFunction(({ key, uuid }) => JSON.parse(localStorage.getItem(key)).data.items.some(row => row.product.uuid === uuid), { key: accountDraft, uuid: product.uuid })
    await page.reload()
    assert.equal(await page.getByLabel('Quantity for Checkout catalog addition', { exact: true }).inputValue(), '1')
    assert.equal(await originalQuantity.inputValue(), '2')
    const stock = await context.request.get(`${origin}${productsPath}/${product.uuid}`, { headers })
    assert.ok(stock.ok())
    assert.equal(Number((await stock.json()).product.quantity), 3, 'Returning from catalog does not post a sale')
    process.stdout.write('PASS prefilled code, cancelled editor preserves work, edited barcode survives failed cart write and reload, exact saved product added once, original checkout retained\n')
  } finally { await browser.close() }
})().catch(error => { process.stderr.write(String(error) + '\n'); process.exitCode = 1 })
