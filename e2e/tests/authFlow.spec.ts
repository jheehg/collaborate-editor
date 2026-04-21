import { test, expect } from '@playwright/test'

test('register → create document → logout → protected route redirects', async ({ page }) => {
  const suffix = Date.now().toString()
  await page.goto('/register')
  await page.locator('input[type=email]').fill(`flow-${suffix}@example.com`)
  await page.locator('input[type=password]').fill(`password1`)
  await page.locator('input[required]:not([type])').fill(`Flow`)
  await page.getByRole('button', { name: /가입/ }).click()
  await page.waitForURL('**/')

  await page.getByRole('button', { name: /새 문서/ }).click()
  await page.waitForURL(/\/doc\//)
  const docUrl = page.url()

  // Logout from document list
  await page.goto('/')
  await page.getByRole('button', { name: /로그아웃/ }).click()
  await page.waitForURL(/\/login/)

  // Visiting the document URL while logged out should redirect to /login
  await page.goto(docUrl)
  await page.waitForURL(/\/login/)
})
