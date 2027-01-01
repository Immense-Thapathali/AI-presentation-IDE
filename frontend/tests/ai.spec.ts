import { test, expect } from '@playwright/test'

test('fixes a diagnostic with the mock AI: consent, diff, accept and undo', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.goto('/workspace')
  await expect(page.getByText('Mock mode', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: /Magnetic Flux/ }).click()

  const editor = page.locator('.cm-content')
  await editor.getByText('\\end{frame}').click()
  await page.keyboard.press('End')
  await page.keyboard.press('Enter')
  await page.keyboard.type('% MOCK_ERROR')
  await page.keyboard.press('ControlOrMeta+s')
  await page.getByRole('button', { name: 'Build slide' }).click()
  await page.getByRole('tab', { name: /Problems/ }).click()
  await page.getByRole('button', { name: 'Fix this error' }).click()

  const panel = page.getByRole('complementary', { name: 'AI assistant' })
  await expect(panel.getByRole('textbox', { name: 'Request' })).toHaveValue(
    /Fix this build error/,
  )
  await expect(
    panel.getByLabel('Content sent to the AI provider'),
  ).toContainText('MOCK_ERROR')
  const send = panel.getByRole('button', { name: 'Send' })
  await expect(send).toBeDisabled()
  await panel.getByRole('checkbox', { name: /I agree/ }).check()
  await send.click()

  const proposal = panel.getByRole('region', { name: 'Proposed edit' })
  await expect(proposal).toContainText('Removed: % MOCK_ERROR')
  await expect(editor).toContainText('MOCK_ERROR')
  await proposal.getByRole('button', { name: 'Accept' }).click()
  await expect(panel.getByText(/Applied\. Build the slide/)).toBeVisible()
  await expect(editor).not.toContainText('MOCK_ERROR')

  await panel.getByRole('button', { name: 'Undo AI edit' }).click()
  await expect(panel.getByText(/Undone/)).toBeVisible()
  await expect(editor).toContainText('MOCK_ERROR')

  await panel.getByRole('button', { name: 'Close AI assistant' }).click()
  await expect(panel).toBeHidden()
})
