import { expect, test, type Page } from '@playwright/test';

const API_BASE = 'http://localhost:4000';

async function loginAs(
  page: Page,
  email: string,
  password: string,
): Promise<void> {
  await page.goto('/login');
  await expect(page.getByRole('heading', { name: 'CNC COMMAND' })).toBeVisible();
  await page.locator('#login-email').fill(email);
  await page.locator('#login-password').fill(password);
  await page.getByRole('button', { name: /SIGN IN/i }).click();
  await expect(
    page.getByRole('heading', { name: 'Shop Floor Dashboard' }),
  ).toBeVisible();
}

function trackErrors(page: Page): {
  consoleErrors: string[];
  pageErrors: string[];
} {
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
  return { consoleErrors, pageErrors };
}

test.describe.serial('CNC Command 6-Flow End-to-End Suite', () => {
  test.beforeAll(async ({ request }) => {
    const res = await request.post(`${API_BASE}/api/test/reset-rate-limits`);
    expect(res.ok()).toBeTruthy();
  });

  test.afterAll(async ({ request }) => {
    await request.post(`${API_BASE}/api/test/reset-rate-limits`).catch(() => {});
  });

  // Flow 1 — Admin Login, Dashboard KPIs, Maintenance Alert & Fleet View
  test('Flow 1: Admin login, Dashboard KPIs, maintenance alert & fleet view', async ({
    page,
  }) => {
    const { consoleErrors, pageErrors } = trackErrors(page);

    await loginAs(page, 'admin@cnccommand.local', 'Password@123');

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

    expect(pageErrors).toEqual([]);
    expect(consoleErrors).toEqual([]);
  });

  // Flow 2 — 6-Section Job Wizard Creation & Cascading Machine Start
  test('Flow 2: 6-Section Job Wizard creation & cascading machine start', async ({
    page,
  }) => {
    const { consoleErrors, pageErrors } = trackErrors(page);
    const createdJobNumber = 'J-9003';

    await loginAs(page, 'admin@cnccommand.local', 'Password@123');
    await page.getByRole('link', { name: /Job Management/i }).click();
    await expect(
      page.getByRole('heading', { name: 'Job Management' }),
    ).toBeVisible();

    // Launch 6-section Job Wizard
    await page.getByRole('button', { name: /New Job/i }).click();
    const wizard = page.getByRole('dialog', { name: 'New Job Wizard' });
    await expect(wizard).toBeVisible();

    // Section 1: Job ID + new part designation
    const jobIdInput = wizard.locator('section').nth(0).locator('input').nth(0);
    await jobIdInput.fill(createdJobNumber);
    const partInput = wizard.locator('section').nth(0).locator('input').nth(1);
    await partInput.fill('E2E Impeller Housing');
    await wizard.locator('section').nth(0).locator('input').nth(2).fill('E2E Aero Corp');
    // Close dropdown if open by pressing Escape? No — Escape closes wizard! Click heading instead.
    await wizard.getByRole('heading', { name: /01 \/\/ Job Identification/i }).click();

    // Section 2: Target qty 100, Daily target 40
    const sec2 = wizard.locator('section').nth(1);
    await sec2.locator('input[type="number"]').nth(0).fill('100');
    await sec2.locator('input[type="number"]').nth(1).fill('40');

    // Section 3: Machine CNC-03, Operator OP-4201
    const machineSelect = wizard
      .locator('select')
      .filter({ has: page.locator('option', { hasText: /CNC-03/i }) });
    const cnc03Value = await machineSelect
      .locator('option', { hasText: /CNC-03/i })
      .first()
      .getAttribute('value');
    expect(cnc03Value).toBeTruthy();
    await machineSelect.selectOption(cnc03Value!);

    const operatorSelect = wizard
      .locator('select')
      .filter({ has: page.locator('option', { hasText: /OP-4201/i }) });
    const op4201Value = await operatorSelect
      .locator('option', { hasText: /OP-4201/i })
      .first()
      .getAttribute('value');
    expect(op4201Value).toBeTruthy();
    await operatorSelect.selectOption(op4201Value!);

    // Section 5: Shift A toggle
    await wizard.getByRole('button', { name: /Shift A/i }).click();

    // Save job
    const [createResp] = await Promise.all([
      page.waitForResponse(
        (res) =>
          res.url().includes('/api/jobs') &&
          res.request().method() === 'POST' &&
          res.status() === 201,
      ),
      wizard.getByRole('button', { name: 'ADD JOB' }).click(),
    ]);
    expect(createResp.ok()).toBeTruthy();
    await expect(wizard).toBeHidden();

    // Select newly created job in queue and start operation
    await page.getByRole('button', { name: new RegExp(createdJobNumber) }).click();
    const startBtn = page.getByRole('button', { name: 'START OPERATION' });
    await expect(startBtn).toBeEnabled();

    const [startResp] = await Promise.all([
      page.waitForResponse(
        (res) =>
          res.url().includes('/start') && res.request().method() === 'POST',
      ),
      startBtn.click(),
    ]);
    expect(startResp.status()).toBe(200);

    await expect(page.getByText('IN PROGRESS').first()).toBeVisible();
    await expect(startBtn).toBeDisabled();

    // Verify CNC-03 cascaded to running with the new job active
    await page.getByRole('link', { name: /Machine Management/i }).click();
    await expect(
      page.getByRole('heading', { name: 'Machine Management' }),
    ).toBeVisible();

    const cnc03Heading = page.getByRole('heading', {
      name: /CNC-03.*Vertical Machining Center/i,
    });
    await expect(cnc03Heading).toBeVisible();
    const cnc03Card = cnc03Heading.locator(
      'xpath=ancestor::div[contains(@class,"border-[#333333]")][1]',
    );
    await expect(cnc03Card.getByText(new RegExp(createdJobNumber))).toBeVisible();
    await expect(cnc03Card.getByText('RUNNING', { exact: true }).first()).toBeVisible();

    expect(pageErrors).toEqual([]);
    expect(consoleErrors).toEqual([]);
  });

  // Flow 3 — Timeline View Persistence & Job Progress Sync
  test('Flow 3: Timeline View H1 persistence & J-1001 progress sync', async ({
    page,
  }) => {
    const { consoleErrors, pageErrors } = trackErrors(page);

    await loginAs(page, 'admin@cnccommand.local', 'Password@123');
    await page.getByRole('link', { name: /Timeline View/i }).click();
    await expect(
      page.getByRole('heading', { name: 'Timeline View' }),
    ).toBeVisible();

    // Explicitly select Shift A
    const shiftSelect = page
      .locator('select')
      .filter({ has: page.locator('option', { hasText: /Shift A/i }) });
    const shiftAValue = await shiftSelect
      .locator('option', { hasText: /Shift A/i })
      .first()
      .getAttribute('value');
    expect(shiftAValue).toBeTruthy();

    const timelineLoaded = page.waitForResponse(
      (res) =>
        res.url().includes('/api/timeline?') &&
        res.request().method() === 'GET' &&
        res.ok(),
    );
    await shiftSelect.selectOption(shiftAValue!);
    await timelineLoaded;

    const h1Input = page.locator('input[aria-label="CNC-01 H1 good parts"]');
    await expect(h1Input).toBeVisible();
    const initialVal = Number(await h1Input.inputValue());
    const targetVal = initialVal + 5;
    await h1Input.fill(String(targetVal));

    const cnc01Row = page.locator('tr', { hasText: 'CNC-01' }).first();
    const saveBtn = cnc01Row.getByRole('button', { name: 'SAVE' });
    await expect(saveBtn).toBeEnabled();

    const [saveResp] = await Promise.all([
      page.waitForResponse(
        (res) =>
          res.url().includes('/api/timeline/save-row') &&
          res.request().method() === 'POST',
      ),
      saveBtn.click(),
    ]);
    expect(saveResp.status()).toBe(200);
    await expect(page.getByText(/Saved CNC-01/i)).toBeVisible();

    // Reload and verify H1 persisted from Postgres
    await page.reload();
    await expect(
      page.getByRole('heading', { name: 'Timeline View' }),
    ).toBeVisible();
    const shiftSelectAfter = page
      .locator('select')
      .filter({ has: page.locator('option', { hasText: /Shift A/i }) });
    await shiftSelectAfter.selectOption(shiftAValue!);
    const h1After = page.locator('input[aria-label="CNC-01 H1 good parts"]');
    await expect(h1After).toHaveValue(String(targetVal));

    // Verify J-1001 completedQuantity updated from 120 to 125 on /jobs
    await page.getByRole('link', { name: /Job Management/i }).click();
    await page.getByRole('button', { name: /J-1001/i }).click();
    await expect(page.getByText('125 / 500')).toBeVisible();

    expect(pageErrors).toEqual([]);
    expect(consoleErrors).toEqual([]);
  });

  // Flow 4 — Attendance PIN Clock-In & 5-Attempt Rate-Limit Lockout
  test('Flow 4: Attendance PIN clock-in & 5-attempt 429 rate-limit lockout', async ({
    page,
    request,
  }) => {
    const resetRes = await request.post(`${API_BASE}/api/test/reset-rate-limits`);
    expect(resetRes.ok()).toBeTruthy();

    const unexpectedConsoleErrors: string[] = [];
    const pageErrors: string[] = [];
    page.on('console', (msg) => {
      if (msg.type() === 'error') {
        const text = msg.text();
        // Intentional 401/429 responses from wrong-PIN attempts log Chromium resource errors
        if (
          /Failed to load resource.*status of (401|429)/i.test(text)
        ) {
          return;
        }
        unexpectedConsoleErrors.push(text);
      }
    });
    page.on('pageerror', (err) => {
      pageErrors.push(err.message);
    });

    try {
      await loginAs(page, 'admin@cnccommand.local', 'Password@123');
      await page.getByRole('link', { name: /Attendance/i }).click();
      await expect(
        page.getByRole('heading', { name: 'Attendance & Shifts' }),
      ).toBeVisible();

      const rosterSelect = page.locator(
        'select[aria-label="Select employee from roster"]',
      );
      const pinInput = page.locator('input[aria-label="Operator PIN"]');
      const clockInBtn = page.getByRole('button', { name: 'Clock In' });

      // Clock in OP-4202 (Priya Nair, seeded absent)
      await rosterSelect.selectOption('OP-4202');
      await pinInput.fill('2345');

      const [clockInResp] = await Promise.all([
        page.waitForResponse(
          (res) =>
            res.url().includes('/api/attendance/clock') &&
            res.request().method() === 'POST',
        ),
        clockInBtn.click(),
      ]);
      expect(clockInResp.status()).toBe(201);

      // Verify Priya Nair appears in Present Operators as ON SITE
      await expect(
        page.getByRole('main').getByText(/OP-4202.*CLOCKED IN/i),
      ).toBeVisible();
      const presentHeading = page.getByRole('heading', {
        name: /Present Operators/i,
      });
      await expect(presentHeading).toBeVisible();
      const presentPanel = presentHeading.locator(
        'xpath=ancestor::div[contains(@class,"border-[#333333]")][1]',
      );
      await expect(presentPanel.getByText('Priya Nair')).toBeVisible();
      await expect(presentPanel.getByText(/OP-4202/)).toBeVisible();
      await expect(presentPanel.getByText('ON SITE').first()).toBeVisible();

      // Submit 5 wrong PIN attempts for OP-4204 (Vikram Singh), then trigger 429 lockout
      await rosterSelect.selectOption('OP-4204');
      await pinInput.fill('9999');

      for (let attempt = 1; attempt <= 5; attempt += 1) {
        const [badResp] = await Promise.all([
          page.waitForResponse(
            (res) =>
              res.url().includes('/api/attendance/clock') &&
              res.request().method() === 'POST',
          ),
          clockInBtn.click(),
        ]);
        expect(badResp.status()).toBe(401);
      }

      // 6th attempt hits sliding-window rate-limit lockout -> 429
      const [lockResp] = await Promise.all([
        page.waitForResponse(
          (res) =>
            res.url().includes('/api/attendance/clock') &&
            res.request().method() === 'POST',
        ),
        clockInBtn.click(),
      ]);
      expect(lockResp.status()).toBe(429);

      const errorBanner = page.locator('[data-testid="attendance-error-banner"]');
      await expect(errorBanner).toBeVisible();
      await expect(errorBanner).toContainText(/429|lockout|retry/i);

      expect(pageErrors).toEqual([]);
      expect(unexpectedConsoleErrors).toEqual([]);
    } finally {
      await request.post(`${API_BASE}/api/test/reset-rate-limits`).catch(() => {});
    }
  });

  // Flow 5 — G-Code Editor & Interactive 2D Toolpath Canvas
  test('Flow 5: G-Code editor & interactive 2D toolpath canvas pixels/stats', async ({
    page,
  }) => {
    const { consoleErrors, pageErrors } = trackErrors(page);

    await loginAs(page, 'admin@cnccommand.local', 'Password@123');
    await page.getByRole('link', { name: /G-Codes/i }).click();
    await expect(
      page.getByRole('heading', { name: /G-Codes & 2D Toolpath/i }),
    ).toBeVisible();

    await page.getByRole('button', { name: /T-4_MAIN_ROUGH\.NC/i }).first().click();

    const canvas = page.locator('[data-testid="gcode-toolpath-canvas"]');
    await expect(canvas).toBeVisible();
    const box = await canvas.boundingBox();
    expect(box).not.toBeNull();
    expect(box!.width).toBeGreaterThan(100);
    expect(box!.height).toBeGreaterThan(100);

    // Wait one animation frame for canvas draw after file switch
    await page.waitForTimeout(150);

    const coloredPixelCount = await canvas.evaluate((el) => {
      const c = el as HTMLCanvasElement;
      const ctx = c.getContext('2d');
      if (!ctx) return 0;
      const data = ctx.getImageData(0, 0, c.width, c.height).data;
      let colorful = 0;
      for (let i = 0; i < data.length; i += 4) {
        const r = data[i];
        const g = data[i + 1];
        const b = data[i + 2];
        const a = data[i + 3];
        if (a < 200) continue;
        // Bright cyan (#22D3EE), orange (#FF6600), or emerald (#34D399) stroke pixels
        const chroma = Math.max(r, g, b) - Math.min(r, g, b);
        if (chroma > 60) {
          colorful += 1;
        }
      }
      return colorful;
    });
    expect(coloredPixelCount).toBeGreaterThan(50);

    const stats = page.locator('[data-testid="gcode-toolpath-stats"]');
    await expect(stats).toBeVisible();
    const statsText = (await stats.textContent()) ?? '';
    const bbMatch = statsText.match(/(\d+\.\d+)\s*×\s*(\d+\.\d+)/);
    expect(bbMatch).not.toBeNull();
    expect(Number(bbMatch![1])).toBeGreaterThan(0);
    expect(Number(bbMatch![2])).toBeGreaterThan(0);
    const lenMatch = statsText.match(/Path Length\s*(\d+\.\d+)/i);
    expect(lenMatch).not.toBeNull();
    expect(Number(lenMatch![1])).toBeGreaterThan(0);

    expect(pageErrors).toEqual([]);
    expect(consoleErrors).toEqual([]);
  });

  // Flow 6 — Operator RBAC Enforcement (UI & API)
  test('Flow 6: Operator RBAC enforcement across UI, routes, embedded tooling & API', async ({
    browser,
    request,
  }) => {
    const context = await browser.newContext();
    const page = await context.newPage();
    const { consoleErrors, pageErrors } = trackErrors(page);

    try {
      await loginAs(page, 'operator@cnccommand.local', 'Password@123');

      // Restricted nav links and Settings gear icon MUST NOT be visible
      await expect(page.getByRole('link', { name: /^Inventory$/i })).toHaveCount(0);
      await expect(page.getByRole('link', { name: /^G-Codes$/i })).toHaveCount(0);
      await expect(
        page.getByRole('button', { name: 'System Settings' }),
      ).toHaveCount(0);

      // Direct navigation to /settings must be blocked (never renders RBAC matrix)
      await page.goto('/settings');
      await expect(
        page.getByRole('heading', { name: 'Insufficient Permission' }),
      ).toBeVisible();
      await expect(page.getByText(/RBAC Permission Matrix/i)).toHaveCount(0);

      // /job-history renders rows while hiding Delete job action button
      await page.getByRole('link', { name: /Job History/i }).click();
      await expect(
        page.getByRole('heading', { name: 'Job History' }),
      ).toBeVisible();
      await expect(page.getByText('J-1001').first()).toBeVisible();
      await expect(page.locator('button[title="Delete job"]')).toHaveCount(0);

      // /jobs displays J-1001 with embedded tooling availability dots (T06, T11)
      await page.getByRole('link', { name: /Job Management/i }).click();
      await expect(
        page.getByRole('heading', { name: 'Job Management' }),
      ).toBeVisible();
      await page.getByRole('button', { name: /J-1001/i }).click();
      await expect(page.getByText(/T06\s*—/)).toBeVisible();
      await expect(page.getByText(/T11\s*—/)).toBeVisible();

      // Stored operator access token MUST receive HTTP 403 on GET /api/settings/permissions
      const operatorToken = await page.evaluate(() =>
        window.localStorage.getItem('cnc_access_token'),
      );
      expect(operatorToken).toBeTruthy();

      const apiResp = await request.get(`${API_BASE}/api/settings/permissions`, {
        headers: {
          Authorization: `Bearer ${operatorToken}`,
        },
      });
      expect(apiResp.status()).toBe(403);

      expect(pageErrors).toEqual([]);
      expect(consoleErrors).toEqual([]);
    } finally {
      await context.close();
    }
  });
});
