import { test, expect } from '@playwright/test'

test('two users see each other edits', async ({ browser }) => {
  const ctxA = await browser.newContext()
  const ctxB = await browser.newContext()
  const pageA = await ctxA.newPage()
  const pageB = await ctxB.newPage()

  await pageA.goto('/')
  await pageA.getByRole('button', { name: /새 문서/ }).click()
  await pageA.getByRole('textbox').fill('Alice')
  await pageA.getByRole('button', { name: '시작' }).click()
  await pageA.getByRole('button', { name: /새 문서/ }).click()
  await pageA.waitForURL(/\/doc\//)

  const url = pageA.url()
  await pageB.goto(url)
  await pageB.getByRole('textbox').fill('Bob')
  await pageB.getByRole('button', { name: '시작' }).click()

  await pageA.locator('.ProseMirror').click()
  await pageA.keyboard.type('Hello from Alice')

  await expect(pageB.locator('.ProseMirror')).toContainText('Hello from Alice', { timeout: 10_000 })
})
