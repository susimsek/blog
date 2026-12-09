import { expect, test } from '@playwright/test';
import { installApiMocks } from './support/apiMocks';

test.beforeEach(async ({ page }) => {
  await installApiMocks(page);
});

for (const locale of ['', '/tr']) {
  test(`renders article enhancements in ${locale || 'en'}`, async ({ page }) => {
    await page.goto(`${locale}/posts/helm-release-lifecycle-upgrade-rollback`);
    await expect(page.locator('.markdown-alert-warning').first()).toBeVisible();
    await expect(page.locator('.mermaid-diagram svg').first()).toBeVisible();

    await page.goto(`${locale}/posts/go-context-timeouts-cancellation`);
    await expect(page.locator('.code-highlighted-line').first()).toBeVisible();

    await page.goto(`${locale}/posts/spring-boot-kafka`);
    await page.waitForLoadState('networkidle');
    const tabs = page.getByRole('tab', { name: 'Kotlin' });
    await expect(tabs).toHaveCount(4);
    const firstJava = page.getByRole('tab', { name: 'Java', exact: true }).first();
    const panelId = await firstJava.getAttribute('aria-controls');
    const tabId = await firstJava.getAttribute('id');
    expect(panelId).toBeTruthy();
    expect(tabId).toBeTruthy();
    await expect(page.locator(`[id="${panelId}"]`)).toHaveAttribute('aria-labelledby', tabId!);
    await firstJava.focus();
    await page.keyboard.press('ArrowRight');
    await expect(tabs.first()).toBeFocused();
    await tabs.first().click();
    for (const tab of await tabs.all()) await expect(tab).toHaveAttribute('aria-selected', 'true');
    await page.reload();
    await page.waitForLoadState('networkidle');
    for (const tab of await page.getByRole('tab', { name: 'Kotlin' }).all()) {
      await expect(tab).toHaveAttribute('aria-selected', 'true');
    }
  });
}

for (const theme of ['light', 'dark', 'oceanic', 'forest']) {
  test(`renders warning and diagram in ${theme} theme on mobile`, async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.addInitScript(value => localStorage.setItem('theme', value), theme);
    await page.goto('/posts/helm-release-lifecycle-upgrade-rollback');
    if (theme !== 'light') await expect(page.locator('html')).toHaveClass(new RegExp(`${theme}-theme`));
    const warning = page.locator('.markdown-alert-warning').first();
    await expect(warning).toBeVisible();
    await expect(page.locator('.mermaid-diagram svg').first()).toBeVisible();
    const contrast = await warning.evaluate(element => {
      const style = getComputedStyle(element);
      const canvas = document.createElement('canvas');
      const context = canvas.getContext('2d')!;
      const luminance = (color: string) => {
        context.fillStyle = color;
        context.fillRect(0, 0, 1, 1);
        const values = context.getImageData(0, 0, 1, 1).data;
        return [values[0], values[1], values[2]]
          .map(value => value / 255)
          .map(value => (value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4))
          .reduce((sum, value, index) => sum + value * [0.2126, 0.7152, 0.0722][index], 0);
      };
      const values = [luminance(style.color), luminance(style.backgroundColor)].sort((a, b) => b - a);
      return (values[0] + 0.05) / (values[1] + 0.05);
    });
    expect(contrast).toBeGreaterThanOrEqual(4.5);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);

    await page.goto('/posts/go-context-timeouts-cancellation');
    await expect(page.locator('.code-highlighted-line').first()).toBeVisible();
    await expect(page.locator('.code-highlighted-line').first()).not.toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');

    await page.goto('/posts/spring-boot-kafka');
    await page.waitForLoadState('networkidle');
    const kotlin = page.getByRole('tab', { name: 'Kotlin' }).first();
    await kotlin.click();
    await expect(kotlin).toHaveAttribute('aria-selected', 'true');
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  });
}
