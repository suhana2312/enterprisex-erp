import { expect, test } from '@playwright/test';

const WEB_URL = process.env.WEB_URL ?? 'http://localhost:3000';

test.describe('EnterpriseX End-to-End Flows (Assessment 12)', () => {
  test('manager logs in and sees role-scoped modules + AI assistant', async ({ page }) => {
    await page.goto(WEB_URL);
    await expect(page.getByRole('heading', { name: 'EnterpriseX ERP' })).toBeVisible();
    await page.getByRole('button', { name: 'Sign In' }).click();

    await expect(page.getByText(/department_manager/i)).toBeVisible();
    await expect(page.getByRole('button', { name: 'Procurement' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Finance' })).toBeVisible();
    await expect(page.getByLabel('EnterpriseX AI Assistant')).toBeVisible();
  });
});
