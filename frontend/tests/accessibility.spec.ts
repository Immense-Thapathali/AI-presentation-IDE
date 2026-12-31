import { expect, test } from '@playwright/test'

test('the two theme examples expose keyboard tabs, tooltips, and dialogs', async ({
  page,
}, testInfo) => {
  await page.setViewportSize({ width: 1280, height: 760 })
  await page.goto('/kitchen-sink')

  for (const theme of ['graphite', 'paper']) {
    const example = page.locator(`.theme-example[data-theme="${theme}"]`)
    const copy = example.getByRole('button', { name: 'Copy', exact: true })
    const tooltip = example.getByRole('tooltip')
    await expect(copy).toHaveAccessibleDescription('Copy selected item')
    await copy.focus()
    await expect(tooltip).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(tooltip).toBeHidden()
    await expect(copy).toBeFocused()

    const tabs = example.getByRole('tablist')
    const first = tabs.getByRole('tab', { name: 'One' })
    const last = tabs.getByRole('tab', { name: 'Two' })
    await page.keyboard.press('Tab')
    await expect(first).toBeFocused()
    await page.keyboard.press('ArrowLeft')
    await expect(last).toBeFocused()
    await expect(last).toHaveAttribute('aria-selected', 'true')
    await expect(first).toHaveAttribute('tabindex', '-1')
    const panel = example.getByRole('tabpanel', { name: 'Two' })
    const panelId = await panel.getAttribute('id')
    expect(panelId).toBeTruthy()
    await expect(last).toHaveAttribute('aria-controls', panelId!)
    await page.keyboard.press('Tab')
    await expect(panel).toBeFocused()
    await page.keyboard.press('Shift+Tab')
    await expect(last).toBeFocused()
    await page.keyboard.press('ArrowRight')
    await expect(first).toBeFocused()
    await page.keyboard.press('End')
    await expect(last).toBeFocused()
    await page.keyboard.press('Home')
    await expect(first).toBeFocused()

    await copy.hover()
    await expect(tooltip).toBeVisible()
    const tip = await tooltip.boundingBox()
    expect(tip).not.toBeNull()
    await page.mouse.move(tip!.x + tip!.width / 2, tip!.y + tip!.height / 2, {
      steps: 24,
    })
    await expect(tooltip).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(tooltip).toBeHidden()
    await page.mouse.move(0, 0)

    const opener = example.getByRole('button', { name: 'Open dialog' })
    await opener.focus()
    await page.keyboard.press('Enter')
    const dialog = page.getByRole('dialog', { name: `${theme} dialog` })
    const close = dialog.getByRole('button', { name: 'Close' })
    await expect(close).toBeFocused()
    await page.keyboard.press('Tab')
    await expect(close).toBeFocused()
    await page.keyboard.press('Shift+Tab')
    await expect(close).toBeFocused()
    await page.keyboard.press('Escape')
    await expect(dialog).toBeHidden()
    await expect(opener).toBeFocused()
  }

  if (process.env.F7_SCREENSHOT === '1') {
    await page.reload()
    await expect(
      page.getByRole('heading', { name: 'paper theme' }),
    ).toBeVisible()
    await page.screenshot({
      path: testInfo.outputPath('f7-kitchen-sink.png'),
      animations: 'disabled',
      fullPage: true,
    })
  }
})

for (const scheme of ['dark', 'light'] as const) {
  test.describe(scheme === 'dark' ? 'Graphite' : 'Paper', () => {
    test.use({ colorScheme: scheme, viewport: { width: 1100, height: 760 } })

    test('navigates the explorer, console, and slide dialogs at 1100px', async ({
      page,
    }) => {
      await page.goto('/workspace')
      await expect(page.getByText('MOCK API · NO REAL RENDER')).toBeVisible()
      const slide = page.getByRole('button', { name: /slide Magnetic Flux/ })
      await expect(slide).toBeVisible()
      await expect(
        page.getByRole('textbox', {
          name: 'Source editor: slides/001-title/slide.tex',
        }),
      ).toBeVisible()

      const explorer = page.getByRole('tablist', { name: 'Explorer sections' })
      const slides = explorer.getByRole('tab', { name: 'Slides' })
      await slides.focus()
      await page.keyboard.press('ArrowRight')
      await expect(explorer.getByRole('tab', { name: 'Files' })).toBeFocused()
      const tree = page
        .getByRole('tabpanel', { name: 'Files' })
        .getByRole('tree')
      await page.keyboard.press('Tab')
      await expect(
        tree.getByRole('button', { name: 'slides', exact: true }),
      ).toBeFocused()
      await page.keyboard.press('ArrowRight')
      await expect(
        tree.getByRole('button', { name: '001-title' }),
      ).toBeFocused()
      await page.keyboard.press('ArrowDown')
      await page.keyboard.press('ArrowRight')
      await page.keyboard.press('ArrowRight')
      await expect(
        tree.getByRole('button', { name: 'slide.json' }),
      ).toBeFocused()
      await page.keyboard.press('ArrowDown')
      await expect(
        tree.getByRole('button', { name: 'slide.tex' }),
      ).toBeFocused()
      await page.keyboard.press('Enter')
      await expect(
        page.getByRole('textbox', { name: /002-magnetic-flux\/slide.tex/ }),
      ).toBeVisible()
      await page.keyboard.press('Tab')

      const separator = page.getByRole('separator', {
        name: 'Resize slides panel',
      })
      await expect(separator).toBeFocused()
      const before = await separator.getAttribute('aria-valuenow')
      expect(before).toBeTruthy()
      await page.keyboard.press('ArrowRight')
      await expect(separator).not.toHaveAttribute('aria-valuenow', before!)
      const otherSeparator = page.getByRole('separator', {
        name: 'Resize source panel',
      })
      await otherSeparator.focus()
      const otherBefore = await otherSeparator.getAttribute('aria-valuenow')
      expect(otherBefore).toBeTruthy()
      await page.keyboard.press('ArrowRight')
      await expect(otherSeparator).not.toHaveAttribute(
        'aria-valuenow',
        otherBefore!,
      )
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth),
      ).toBe(1100)

      const consoleTabs = page.getByRole('tablist', { name: 'Console' })
      const buildLog = consoleTabs.getByRole('tab', { name: 'Build log' })
      await buildLog.focus()
      await page.keyboard.press('Tab')
      const filters = page.getByRole('radiogroup', { name: 'Log level' })
      await expect(filters.getByRole('radio', { name: 'All' })).toBeFocused()
      await page.keyboard.press('ArrowRight')
      await expect(filters.getByRole('radio', { name: 'Info' })).toBeChecked()
      await buildLog.focus()
      await page.keyboard.press('ArrowRight')
      await expect(
        consoleTabs.getByRole('tab', { name: 'Problems' }),
      ).toBeFocused()
      await page.keyboard.press('Tab')
      await expect(
        page.getByRole('tabpanel', { name: 'Problems' }),
      ).toBeFocused()

      await explorer.getByRole('tab', { name: 'Files' }).focus()
      await page.keyboard.press('ArrowLeft')
      await page.keyboard.press('Tab')
      await expect(page.locator('.source-slide').first()).toBeFocused()
      const createTrigger = page.getByRole('button', {
        name: 'New slide',
        exact: true,
      })
      await createTrigger.focus()
      await page.keyboard.press('Enter')
      const create = page.getByRole('dialog', { name: 'New text slide' })
      await expect(create.getByRole('textbox', { name: 'Title' })).toBeFocused()
      await page.keyboard.press('Tab')
      await expect(
        create.getByRole('combobox', { name: 'Layout' }),
      ).toBeFocused()
      await page.keyboard.press('Tab')
      await expect(create.getByRole('button', { name: 'Close' })).toBeFocused()
      await page.keyboard.press('Shift+Tab')
      await expect(
        create.getByRole('combobox', { name: 'Layout' }),
      ).toBeFocused()
      await page.keyboard.press('Shift+Tab')
      await expect(create.getByRole('textbox', { name: 'Title' })).toBeFocused()
      await page.keyboard.press('Escape')
      await expect(createTrigger).toBeFocused()

      await slide.focus()
      await page.keyboard.press('Delete')
      const confirm = page.getByRole('dialog', { name: 'Delete slide' })
      await expect(
        confirm.getByRole('button', { name: 'Cancel' }),
      ).toBeFocused()
      await page.keyboard.press('Enter')
      await expect(confirm).toBeHidden()
      await expect(slide).toBeFocused()

      await page.keyboard.press('Delete')
      await page.keyboard.press('Tab')
      await expect(
        confirm.getByRole('button', { name: 'Delete' }),
      ).toBeFocused()
      await page.keyboard.press('Enter')
      await expect(slide).toHaveCount(0)
      await expect(
        page.locator('.source-slide[aria-current="true"]'),
      ).toBeFocused()
    })

    test('keeps interactive boundaries and selected text at AA contrast', async ({
      page,
    }) => {
      await page.goto('/workspace')
      await expect(
        page.getByRole('button', { name: /slide Magnetic Flux/ }),
      ).toBeVisible()
      const pairs = await page.evaluate(() => {
        const root = getComputedStyle(document.documentElement)
        const token = (name: string) => root.getPropertyValue(name).trim()
        const primary = getComputedStyle(
          document.querySelector('.studio-actions .button-primary')!,
        )
        const selected = document.querySelector(
          '.source-slides li[data-active="true"]',
        )!
        const index = getComputedStyle(
          selected.querySelector('.source-slide-index')!,
        )
        const separator = getComputedStyle(
          document.querySelector('.resize-separator')!,
        )
        return [
          {
            name: 'primary label',
            fg: primary.color,
            bg: primary.backgroundColor,
            min: 4.5,
          },
          {
            name: 'slide index',
            fg: index.color,
            bg: getComputedStyle(selected).backgroundColor,
            min: 4.5,
          },
          {
            name: 'selected muted label',
            fg: token('--text-3'),
            bg: token('--selection'),
            min: 4.5,
          },
          {
            name: 'idle separator',
            fg: separator.backgroundColor,
            bg: token('--bg-editor'),
            min: 3,
          },
          {
            name: 'separator focus',
            fg: token('--accent'),
            bg: token('--bg-panel'),
            min: 3,
          },
        ]
      })
      for (const { name, fg, bg, min } of pairs) {
        expect(contrast(fg, bg), name).toBeGreaterThanOrEqual(min)
      }
    })
  })
}

function contrast(first: string, second: string): number {
  const luminance = (color: string) => {
    const rgb = color.startsWith('#')
      ? color
          .slice(1)
          .match(/../g)!
          .map((component) => Number.parseInt(component, 16))
      : color
          .match(/[\d.]+/g)!
          .slice(0, 3)
          .map(Number)
    const [red, green, blue] = rgb.map((channel) => {
      const sRGB = channel / 255
      return sRGB <= 0.04045 ? sRGB / 12.92 : ((sRGB + 0.055) / 1.055) ** 2.4
    })
    return 0.2126 * red + 0.7152 * green + 0.0722 * blue
  }
  const a = luminance(first)
  const b = luminance(second)
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)
}
