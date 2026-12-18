import { test, expect } from '@playwright/test';
import { MockSupabase, json, USER_ID, CLIENT_ID } from './mockSupabase';

// Settings > Outreach: the "Sales agent" switch (AI closer). Admins only for now. Turning it on
// opens a dialog: goal (Book meetings; the rest "Coming soon"), booking link (prefilled from the
// email style when there is one), and Turn on, which needs a valid link and a connected Gmail.

const style = (askType: string, askValue: string | null) => ({
  id: 'e5000000-0000-4000-8000-000000000001', client_id: CLIENT_ID, version: 1, is_active: true,
  sender_name: 'Martin', style_prompt: 'Plain and friendly.', offer: 'Office fit-outs in 6 weeks',
  ask_type: askType, ask_value: askValue, length: 'standard', example_email: null, created_at: '2026-12-15T09:00:00Z',
});

function setUp(db: MockSupabase, opts: { role: 'admin' | 'client'; askType?: string; askValue?: string | null; gmail?: boolean }) {
  let enabled = false;
  let link: string | null = null;
  db.override('GET /rest/v1/profiles', (r) => json(r, { id: USER_ID, role: opts.role, full_name: 'Martin', client_id: CLIENT_ID }));
  db.override('GET /rest/v1/clients', (r) => json(r, {
    id: CLIENT_ID, business_name: 'TUTEL s.r.o.', is_sandbox: false, send_timezone: 'Europe/Prague', country: 'CZ',
    auto_approve_campaigns: false, sales_agent_enabled: enabled, sales_agent_mode: 'auto_safe',
    sales_agent_goal: 'book_meetings', sales_agent_booking_link: link,
  }));
  db.override('PATCH /rest/v1/clients', (r, b) => {
    if (opts.role === 'admin' && typeof b?.sales_agent_enabled === 'boolean') enabled = b.sales_agent_enabled;
    if (opts.role === 'admin' && typeof b?.sales_agent_booking_link === 'string') link = b.sales_agent_booking_link;
    return json(r, [{ sales_agent_enabled: enabled }]);
  });
  db.override('POST /rest/v1/rpc/get_email_style', (r) => json(r, {
    ok: true, can_edit: true, active: style(opts.askType ?? 'call', opts.askValue === undefined ? 'https://cal.com/tutel/15min' : opts.askValue), versions: [],
  }));
  db.override('POST /functions/v1/gmail-client', (r) => json(r, opts.gmail === false
    ? { connected: false }
    : { connected: true, email: 'martin@tutel.cz', status: 'active', error_message: null, last_used: null }));
}

const card = (page: import('@playwright/test').Page) => page.getByTestId('sales-agent-card');

const dialog = (page: import('@playwright/test').Page) => page.getByTestId('sales-agent-dialog');
// The dialog fades in; wait for it to settle before taking a picture.
const settled = async (page: import('@playwright/test').Page) => {
  await expect(dialog(page)).toHaveCSS('opacity', '1');
  await page.waitForTimeout(200);
};
const lastPatch = (db: MockSupabase) => db.calls.filter((c) => c.method === 'PATCH' && c.path === '/rest/v1/clients').at(-1);

test('turning it on opens a dialog with the goal and the booking link', async ({ page }, info) => {
  const db = new MockSupabase([]);
  setUp(db, { role: 'admin' });
  await db.install(page);
  await page.goto('/app/settings');
  const sw = card(page).getByRole('switch', { name: 'Sales agent' });
  await expect(sw).toBeEnabled();
  await expect(sw).toHaveAttribute('aria-checked', 'false');
  await card(page).scrollIntoViewIfNeeded();
  await card(page).screenshot({ path: info.outputPath('sales-agent-off.png') });

  await sw.click();
  const d = dialog(page);
  await expect(d).toBeVisible();
  // Nothing saved just by opening it.
  expect(lastPatch(db)).toBeUndefined();
  await expect(d.getByRole('radio', { name: /Book meetings/ })).toBeChecked();
  await expect(d.getByRole('radio', { name: /Take payments/ })).toBeDisabled();
  await expect(d.getByRole('radio', { name: /Send quotes/ })).toBeDisabled();
  await expect(d.getByText('Coming soon')).toHaveCount(2);
  await expect(d.getByLabel('2. Booking link')).toHaveValue('https://cal.com/tutel/15min');
  await expect(d.getByText('Taken from your email style', { exact: false })).toBeVisible();
  await expect(d.getByTestId('sales-agent-dialog-gmail')).toContainText('martin@tutel.cz');
  await settled(page);
  await page.screenshot({ path: info.outputPath('sales-agent-dialog.png') });

  await d.getByRole('button', { name: 'Turn on' }).click();
  await expect(d).toHaveCount(0);
  await expect(sw).toHaveAttribute('aria-checked', 'true');
  expect(lastPatch(db)?.body).toMatchObject({
    sales_agent_enabled: true, sales_agent_goal: 'book_meetings', sales_agent_booking_link: 'https://cal.com/tutel/15min',
  });
  await expect(card(page).getByTestId('sales-agent-summary')).toContainText('cal.com/tutel/15min');
  await card(page).screenshot({ path: info.outputPath('sales-agent-on.png') });

  // Turning it off is one click, no dialog.
  await sw.click();
  await expect(sw).toHaveAttribute('aria-checked', 'false');
  expect(lastPatch(db)?.body).toMatchObject({ sales_agent_enabled: false });
  await expect(dialog(page)).toHaveCount(0);
});

test('without a booking link the dialog asks for one', async ({ page }, info) => {
  const db = new MockSupabase([]);
  setUp(db, { role: 'admin', askType: 'reply', askValue: null });
  await db.install(page);
  await page.goto('/app/settings');
  await card(page).getByRole('switch', { name: 'Sales agent' }).click();
  const d = dialog(page);
  const input = d.getByLabel('2. Booking link');
  const turnOn = d.getByRole('button', { name: 'Turn on' });
  await expect(input).toHaveValue('');
  await expect(turnOn).toBeDisabled();

  await input.fill('calendly.com/martin');
  await input.blur();
  await expect(d.getByText('Paste a full link that starts with https://')).toBeVisible();
  await expect(turnOn).toBeDisabled();
  await settled(page);
  await page.screenshot({ path: info.outputPath('sales-agent-dialog-bad-link.png') });

  await input.fill('https://calendly.com/martin/30min');
  await expect(turnOn).toBeEnabled();
  await settled(page);
  await page.screenshot({ path: info.outputPath('sales-agent-dialog-pasted-link.png') });

  // Cancel saves nothing.
  await d.getByRole('button', { name: 'Cancel' }).click();
  await expect(d).toHaveCount(0);
  expect(lastPatch(db)).toBeUndefined();
  await expect(card(page).getByRole('switch', { name: 'Sales agent' })).toHaveAttribute('aria-checked', 'false');
});

test('Turn on waits for Gmail', async ({ page }) => {
  const db = new MockSupabase([]);
  setUp(db, { role: 'admin', gmail: false });
  await db.install(page);
  await page.goto('/app/settings');
  await expect(card(page).getByText('Connect Gmail first', { exact: false })).toBeVisible();
  await card(page).getByRole('switch', { name: 'Sales agent' }).click();
  const d = dialog(page);
  await expect(d.getByLabel('2. Booking link')).toHaveValue('https://cal.com/tutel/15min');
  await expect(d.getByTestId('sales-agent-dialog-gmail')).toContainText('Connect Gmail first');
  await expect(d.getByRole('button', { name: 'Turn on' })).toBeDisabled();
});

test('clients do not see the sales agent card yet', async ({ page }) => {
  const db = new MockSupabase([]);
  setUp(db, { role: 'client' });
  await db.install(page);
  await page.goto('/app/settings');
  await expect(page.getByRole('heading', { name: 'Auto-approve new campaigns' })).toBeVisible();
  await expect(card(page)).toHaveCount(0);
});
