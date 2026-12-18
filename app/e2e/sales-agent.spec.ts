import { test, expect } from '@playwright/test';
import { MockSupabase, json, USER_ID, CLIENT_ID } from './mockSupabase';

// Settings > Outreach: the "Sales agent" switch (AI closer). Admins only for now; it needs a
// connected Gmail and a booking link in the active email style before it can go on. It replies by
// itself when sure and asks the owner when stuck.

const style = (askType: string, askValue: string | null) => ({
  id: 'e5000000-0000-4000-8000-000000000001', client_id: CLIENT_ID, version: 1, is_active: true,
  sender_name: 'Martin', style_prompt: 'Plain and friendly.', offer: 'Office fit-outs in 6 weeks',
  ask_type: askType, ask_value: askValue, length: 'standard', example_email: null, created_at: '2026-12-15T09:00:00Z',
});

function setUp(db: MockSupabase, opts: { role: 'admin' | 'client'; askType?: string; askValue?: string | null; gmail?: boolean }) {
  let enabled = false;
  db.override('GET /rest/v1/profiles', (r) => json(r, { id: USER_ID, role: opts.role, full_name: 'Martin', client_id: CLIENT_ID }));
  db.override('GET /rest/v1/clients', (r) => json(r, {
    id: CLIENT_ID, business_name: 'TUTEL s.r.o.', is_sandbox: false, send_timezone: 'Europe/Prague', country: 'CZ',
    auto_approve_campaigns: false, sales_agent_enabled: enabled, sales_agent_mode: 'auto_safe',
  }));
  db.override('PATCH /rest/v1/clients', (r, b) => {
    if (opts.role === 'admin' && typeof b?.sales_agent_enabled === 'boolean') enabled = b.sales_agent_enabled;
    return json(r, [{ sales_agent_enabled: enabled }]);
  });
  db.override('POST /rest/v1/rpc/get_email_style', (r) => json(r, {
    ok: true, can_edit: true, active: style(opts.askType ?? 'call', opts.askValue === undefined ? 'https://cal.com/tutel/15min' : opts.askValue), versions: [],
  }));
  if (opts.gmail === false) db.override('POST /functions/v1/gmail-client', (r) => json(r, { connected: false }));
}

const card = (page: import('@playwright/test').Page) => page.getByTestId('sales-agent-card');

test('an admin turns the sales agent on and off', async ({ page }, info) => {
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
  await expect(sw).toHaveAttribute('aria-checked', 'true');
  const patch = db.calls.filter((c) => c.method === 'PATCH' && c.path === '/rest/v1/clients').at(-1);
  expect(patch?.body).toMatchObject({ sales_agent_enabled: true });
  await card(page).screenshot({ path: info.outputPath('sales-agent-on.png') });
  await page.screenshot({ path: info.outputPath('settings-page.png'), fullPage: true });

  await sw.click();
  await expect(sw).toHaveAttribute('aria-checked', 'false');
});

test('the switch waits for a booking link', async ({ page }, info) => {
  const db = new MockSupabase([]);
  setUp(db, { role: 'admin', askType: 'reply', askValue: null });
  await db.install(page);
  await page.goto('/app/settings');
  await expect(card(page).getByRole('switch', { name: 'Sales agent' })).toBeDisabled();
  await expect(card(page).getByText('Add a booking link first', { exact: false })).toBeVisible();
  await card(page).scrollIntoViewIfNeeded();
  await card(page).screenshot({ path: info.outputPath('sales-agent-needs-booking-link.png') });
});

test('the switch waits for Gmail', async ({ page }) => {
  const db = new MockSupabase([]);
  setUp(db, { role: 'admin', gmail: false });
  await db.install(page);
  await page.goto('/app/settings');
  await expect(card(page).getByRole('switch', { name: 'Sales agent' })).toBeDisabled();
  await expect(card(page).getByText('Connect Gmail first', { exact: false })).toBeVisible();
});

test('clients do not see the sales agent card yet', async ({ page }) => {
  const db = new MockSupabase([]);
  setUp(db, { role: 'client' });
  await db.install(page);
  await page.goto('/app/settings');
  await expect(page.getByRole('heading', { name: 'Auto-approve new campaigns' })).toBeVisible();
  await expect(card(page)).toHaveCount(0);
});
