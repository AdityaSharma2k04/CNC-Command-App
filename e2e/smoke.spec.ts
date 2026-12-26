import { expect, test } from '@playwright/test';

test('Admin login -> Dashboard KPIs & alert banner -> Machines fleet view', async ({
  page,
}) => {
  const consoleErrors: string[] = [];
  const pageErrors: string[] = [];

  page.on('console', (msg) => {
    if (msg.type() === 'error') {
      consoleErrors.push(msg.text());
    }
  });
  page.on('pageerror', (err) => {
    pageErrors.push(err.message);
  });

  // 1. Login via /login UI
  await page.goto('/login');
  await expect(page.getByRole('heading', { name: 'CNC COMMAND' })).toBeVisible();

  await page.locator('#login-email').fill('admin@cnccommand.local');
  await page.locator('#login-password').fill('Password@123');
  await page.getByRole('button', { name: /SIGN IN/i }).click();

  // 2. Verify Dashboard KPIs and orange SYSTEM ALERT banner
  await expect(
    page.getByRole('heading', { name: 'Shop Floor Dashboard' }),
  ).toBeVisible();
  await expect(page.getByText('SYSTEM ALERT')).toBeVisible();
  await expect(page.getByText("Today's Output")).toBeVisible();
  await expect(page.getByText('Quality Yield')).toBeVisible();
  await expect(page.getByText('Target Attainment')).toBeVisible();
  await expect(page.getByText('Live OEE')).toBeVisible();
  await expect(page.getByText('Active Machines')).toBeVisible();
  const alertBanner = page.getByRole('region', { name: 'System Alerts' });
  await expect(alertBanner).toBeVisible();
  await expect(alertBanner.getByText('[CNC-01]')).toBeVisible();
  await expect(
    alertBanner.getByText(/maintenance due within 24 hours/i),
  ).toBeVisible();
  await expect(page.getByRole('heading', { name: 'CNC-01' })).toBeVisible();

  // 3. Navigate to /machines and verify CNC-01 & CNC-02 (fault E-404)
  await page.getByRole('link', { name: /Machine Management/i }).click();
  await expect(
    page.getByRole('heading', { name: 'Machine Management' }),
  ).toBeVisible();

  await expect(
    page.getByRole('heading', { name: /CNC-01.*5-Axis Milling Center/i }),
  ).toBeVisible();
  await expect(
    page.getByRole('heading', { name: /CNC-02.*CNC Lathe/i }),
  ).toBeVisible();
  await expect(page.getByText(/FAULT E-404/i)).toBeVisible();

  // Verify zero console errors and zero uncaught page errors
  expect(pageErrors).toEqual([]);
  expect(consoleErrors).toEqual([]);
});
