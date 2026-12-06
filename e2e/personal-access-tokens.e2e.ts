import { expect, test } from '@playwright/test';
import { installApiMocks, seedAdminSession } from './support/apiMocks';

test('manages a personal access token without retaining its secret', async ({ page }) => {
  const state = await installApiMocks(page);
  state.authenticated = true;
  await seedAdminSession(page);

  let tokens: Array<Record<string, unknown>> = [];
  let createInput: Record<string, unknown> | undefined;
  let regenerateInput: Record<string, unknown> | undefined;
  await page.route('**/api/admin/graphql', async route => {
    const request = route.request().postDataJSON() as {
      query?: string;
      variables?: {
        input?: {
          name: string;
          description?: string;
          write: boolean;
          noExpiration: boolean;
          expiresInDays: number | null;
          expiresAt?: string;
        };
        id?: string;
        name?: string;
        description?: string | null;
        noExpiration?: boolean;
        expiresInDays?: number | null;
        expiresAt?: string;
      };
    };
    const query = request.query ?? '';
    let data: Record<string, unknown>;
    if (query.includes('personalAccessTokens')) {
      data = { personalAccessTokens: tokens };
    } else if (query.includes('createPersonalAccessToken')) {
      const input = request.variables?.input;
      if (!input) return route.abort();
      createInput = input;
      const item = {
        id: 'test-pat',
        name: input.name,
        description: input.description ?? null,
        scopes: input.write ? ['content:read', 'content:write'] : ['content:read'],
        createdAt: new Date().toISOString(),
        expiresAt: null,
        lastUsedAt: null,
        revokedAt: null,
      };
      tokens = [item];
      data = { createPersonalAccessToken: { token: 'test-only-secret', metadata: item } };
    } else if (query.includes('regeneratePersonalAccessToken')) {
      regenerateInput = {
        noExpiration: request.variables?.noExpiration,
        expiresInDays: request.variables?.expiresInDays,
        expiresAt: request.variables?.expiresAt,
      };
      const item = tokens.find(token => token.id === request.variables?.id);
      if (!item) return route.abort();
      data = { regeneratePersonalAccessToken: { token: 'test-only-rotated-secret', metadata: item } };
    } else if (query.includes('updatePersonalAccessToken')) {
      const item = tokens.find(token => token.id === request.variables?.id);
      if (!item) return route.abort();
      item.name = request.variables?.name;
      item.description = request.variables?.description;
      data = { updatePersonalAccessToken: item };
    } else if (query.includes('deletePersonalAccessToken')) {
      tokens = tokens.filter(item => item.id !== request.variables?.id);
      data = { deletePersonalAccessToken: { success: true } };
    } else {
      return route.fallback();
    }
    return route.fulfill({ status: 200, json: { data } });
  });

  await page.goto('/admin/settings/tokens');
  await page.getByRole('button', { name: 'Theme' }).click();
  await page.getByRole('button', { name: 'Dark Mode' }).click();
  await page.getByRole('link', { name: 'Create token' }).click();
  const nameLabelX = await page
    .getByText('Token name', { exact: true })
    .evaluate(element => element.getBoundingClientRect().x);
  const expiryLabelX = await page
    .getByText('Expires in days', { exact: true })
    .evaluate(element => element.getBoundingClientRect().x);
  expect(Math.abs(nameLabelX - expiryLabelX)).toBeLessThan(1);
  await page.getByRole('textbox', { name: 'Token name' }).fill('E2E client');
  await page.getByLabel('Expires in days').selectOption({ label: 'No expiration' });
  await expect(page.locator('main').getByRole('alert')).toContainText('remain valid');
  await page.getByRole('button', { name: 'Create token' }).click();
  await expect(page.getByLabel('Personal access token')).toHaveValue('test-only-secret');
  expect(createInput).toMatchObject({ noExpiration: true, expiresInDays: null });
  await page.getByRole('link', { name: 'Back' }).click();
  await expect(page.getByText('test-only-secret')).toHaveCount(0);
  const noExpirationWarning = page.getByText(/This token will remain valid until deleted/);
  await expect(noExpirationWarning).toHaveClass(/admin-personal-access-token-status-warning/);
  expect(await noExpirationWarning.evaluate(element => getComputedStyle(element).color)).not.toBe('rgb(102, 77, 3)');
  await page.getByRole('link', { name: 'E2E client' }).click();
  await expect(page.getByRole('heading', { name: 'E2E client' })).toBeVisible();
  await expect(page.getByText('No expiration')).toBeVisible();
  const tokenName = page.getByRole('textbox', { name: 'Token name' });
  const updateButton = page.getByRole('button', { name: 'Update token' });
  await expect(updateButton).toBeDisabled();
  await expect(page.getByRole('link', { name: 'Cancel' })).toHaveAttribute('href', '/admin/settings/tokens');
  await tokenName.fill(' ');
  await updateButton.click();
  await expect(tokenName).toHaveAttribute('aria-invalid', 'true');
  await expect(page.getByText('Enter a token name.')).toBeVisible();
  await tokenName.fill('E2E renamed');
  await expect(updateButton).toHaveClass(/btn-primary/);
  await updateButton.click();
  await expect(page.getByRole('heading', { name: 'E2E renamed' })).toBeVisible();
  await expect(page.getByText('This token has no expiration date.')).toBeVisible();
  await page.getByRole('button', { name: 'regenerate the token' }).click();
  await expect(page.getByText(/immediately invalidates/i)).toBeVisible();
  const expiry = page.getByLabel('Expires in days');
  await expect(expiry.locator('option')).toHaveText([
    /7 days \(.+\)/,
    /30 days \(.+\)/,
    /60 days \(.+\)/,
    /90 days \(.+\)/,
    'Custom',
    'No expiration',
  ]);
  await expiry.selectOption('custom');
  const dateInput = page.getByLabel('Select date');
  await expect(dateInput).toHaveAttribute('placeholder', 'mm.dd.yyyy');
  await expect(page.locator('.react-datepicker__calendar-icon')).toBeVisible();
  const calendarIcon = await page.locator('.react-datepicker__calendar-icon').evaluate(element => ({
    color: getComputedStyle(element).color,
    fill: getComputedStyle(element).fill,
  }));
  expect(calendarIcon.fill).toBe(calendarIcon.color);
  await dateInput.pressSequentially('12072026');
  await expect(dateInput).toHaveValue('12.07.2026');
  await dateInput.click();
  await expect(page.locator('.react-datepicker')).toBeVisible();
  const currentDate = new Date();
  const tomorrow = new Date(currentDate);
  tomorrow.setDate(tomorrow.getDate() + 1);
  if (tomorrow.getMonth() !== currentDate.getMonth()) {
    await page.getByRole('button', { name: 'Next Month' }).click();
  }
  await page
    .locator('.react-datepicker__day:not(.react-datepicker__day--outside-month)')
    .filter({ hasText: new RegExp(`^${tomorrow.getDate()}$`) })
    .click();
  await expect(dateInput).not.toHaveValue('');
  await page.locator('form').getByRole('button', { name: 'Regenerate token' }).click();
  expect(regenerateInput).toMatchObject({ noExpiration: false, expiresInDays: null, expiresAt: expect.any(String) });
  await expect(page.getByLabel('Personal access token')).toHaveValue('test-only-rotated-secret');
  await page.getByRole('button', { name: 'Done' }).click();
  await expect(page.getByText('test-only-rotated-secret')).toHaveCount(0);
  await page.getByRole('button', { name: 'Delete' }).click();
  const dialog = page.getByRole('dialog');
  const modalSurface = await dialog.locator('.modal-content').evaluate(element => ({
    background: getComputedStyle(element).backgroundColor,
    color: getComputedStyle(element).color,
  }));
  expect(modalSurface.background).not.toBe('rgb(255, 255, 255)');
  expect(modalSurface.color).toBe(await page.locator('body').evaluate(element => getComputedStyle(element).color));
  await expect(dialog).toContainText('E2E renamed');
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByRole('heading', { name: 'E2E renamed' })).toBeVisible();
  await page.getByRole('button', { name: 'Delete' }).click();
  await dialog.getByRole('button', { name: 'Delete' }).click();
  await expect(page.locator('main').getByRole('alert').filter({ hasText: 'Token deleted' })).toBeVisible();
});
