import { test, expect } from '@playwright/test'

async function registerAndCreateDoc(page: import('@playwright/test').Page, suffix: string) {
  await page.goto('/register')
  await page.locator('input[type=email]').fill(`user-${suffix}@example.com`)
  await page.locator('input[type=password]').fill(`password1`)
  await page.locator('input[required]:not([type])').fill(`User${suffix}`)
  await page.getByRole('button', { name: /가입/ }).click()
  await page.waitForURL('**/')
  await page.getByRole('button', { name: /새 문서/ }).click()
  await page.waitForURL(/\/doc\//)
  return page.url()
}

test('two authenticated users see each other edits', async ({ browser }) => {
  const ctxA = await browser.newContext()
  const ctxB = await browser.newContext()
  const pageA = await ctxA.newPage()
  const pageB = await ctxB.newPage()

  const suffix = Date.now().toString()
  const docUrl = await registerAndCreateDoc(pageA, `a-${suffix}`)

  // Second user registers separately, then opens the same URL
  await pageB.goto('/register')
  await pageB.locator('input[type=email]').fill(`user-b-${suffix}@example.com`)
  await pageB.locator('input[type=password]').fill(`password1`)
  await pageB.locator('input[required]:not([type])').fill(`UserB${suffix}`)
  await pageB.getByRole('button', { name: /가입/ }).click()
  await pageB.waitForURL('**/')
  await pageB.goto(docUrl)

  await pageA.locator('.ProseMirror').click()
  await pageA.keyboard.type('Hello from Alice')

  await expect(pageB.locator('.ProseMirror')).toContainText('Hello from Alice', { timeout: 10_000 })

  await ctxA.close()
  await ctxB.close()
})
