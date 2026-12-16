import { test, expect } from '@playwright/test';
import { MockSupabase, json, draft, CLIENT_ID, CAMPAIGN_ARCH } from './mockSupabase';

// The Email style page (docs/EMAIL_STYLE_UI_PLAN.md): from the Targeting profile card, a sample
// email for a real prospect, a one-tap change rewritten by the AI, then "Use this style".

const saved = {
  id: 'e5000000-0000-4000-8000-000000000001', client_id: CLIENT_ID, version: 1, is_active: true,
  sender_name: 'Nat', style_prompt: 'Plain and friendly. No praise, no hype, no jargon.', offer: null,
  ask_type: 'reply', ask_value: null, length: 'standard', example_email: null, created_at: '2026-12-15T09:00:00Z',
};
const prospect = { id: 'b0000000-0000-4000-8000-000000000001', business_name: 'Breathe Pilates', category: 'Pilates studio', location: 'Ooltewah' };
const bodyBefore = 'Hello,\n\nBreathe Pilates in Ooltewah opened its second studio this autumn.\n\nWe keep your social posts going every week, so more people find your website.\n\nWould that help?\n\nBest,\nNat\nPostKing';
const bodyAfter = 'Hello,\n\nBreathe Pilates in Ooltewah opened its second studio this autumn.\n\nWe keep your posts going, so more people visit.\n\nBest,\nNat\nPostKing';

const callsTo = (db: MockSupabase, key: string) => db.calls.filter((c) => `${c.method} ${c.path}` === key);

function setUp(db: MockSupabase) {
  db.override('POST /rest/v1/rpc/get_email_style', (r) => json(r, {
    ok: true, can_edit: true, active: saved,
    versions: [{ id: saved.id, version: 1, sender_name: 'Nat', created_at: saved.created_at, is_active: true }],
  }));
  db.override('POST /rest/v1/rpc/save_email_style', (r, b) => json(r, { ok: true, style: { ...saved, ...(b?.p_style as object), version: 2 } }));
  db.override('POST /functions/v1/wizard-ai', (r, b) => {
    const changed = typeof b?.message === 'string';
    const style = { sender_name: 'Nat', style_prompt: saved.style_prompt, offer: null, ask_type: 'reply', ask_value: null, length: changed ? 'short' : 'standard', example_email: null };
    return json(r, {
      ok: true, style, changed: changed ? ['length'] : [], reply: changed ? 'I cut it down to a short email.' : '',
      summary: { signed_by: 'Nat, PostKing', asks_for: 'a reply', length: changed ? 'short, 40 to 70 words' : 'medium, 65 to 95 words', offer: '' },
      kind: b?.kind ?? 'initial',
      sample: { subject: 'more visitors for Breathe Pilates', body: changed ? bodyAfter : bodyBefore, problems: [] },
      prospect,
    });
  });
}

test('a client changes how their emails sound and saves it', async ({ page }, info) => {
  const db = new MockSupabase([]);
  setUp(db);
  await db.install(page);
  await page.goto('/app/targeting');
  await expect(page.getByText('Signed by Nat', { exact: false })).toBeVisible();
  await page.getByRole('link', { name: 'Change how your emails sound' }).click();
  await expect(page).toHaveURL(/\/app\/targeting\/email-style$/);

  await expect(page.getByRole('heading', { name: 'How should your emails sound?' })).toBeVisible();
  await expect(page.getByText('more visitors for Breathe Pilates')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Use this style' })).toBeDisabled();
  await page.screenshot({ path: info.outputPath('email-style-start.png'), fullPage: false });

  await page.getByRole('button', { name: 'Shorter' }).click();
  await expect(page.getByText('I cut it down to a short email.')).toBeVisible();
  await expect(page.getByText('We keep your posts going, so more people visit.')).toBeVisible();
  const ai = callsTo(db, 'POST /functions/v1/wizard-ai');
  expect(ai.at(-1)?.body).toMatchObject({ action: 'style', message: 'Make it shorter', kind: 'initial', prospect_id: prospect.id });
  await expect(page.getByRole('button', { name: 'Use this style' })).toBeEnabled();
  await page.screenshot({ path: info.outputPath('email-style-changed.png'), fullPage: false });

  // Undo goes back to the saved style, so there is nothing to save; redo the change and save.
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(page.getByRole('button', { name: 'Use this style' })).toBeDisabled();
  await page.getByRole('button', { name: 'Shorter' }).click();
  await page.getByRole('button', { name: 'Use this style' }).click();
  await expect(page.getByRole('heading', { name: 'Your style is saved' })).toBeVisible();
  const save = callsTo(db, 'POST /rest/v1/rpc/save_email_style');
  expect(save).toHaveLength(1);
  expect(save[0].body).toMatchObject({ p_client_id: CLIENT_ID, p_style: { length: 'short', sender_name: 'Nat' } });
});

test('leaving with unsaved changes asks first, and Escape keeps editing', async ({ page }) => {
  const db = new MockSupabase([]);
  setUp(db);
  await db.install(page);
  await page.goto('/app/targeting/email-style');
  await page.getByRole('button', { name: 'Shorter' }).click();
  await expect(page.getByText('I cut it down to a short email.')).toBeVisible();
  await page.getByRole('button', { name: 'Save & exit' }).click();
  await expect(page.getByRole('alertdialog', { name: 'Keep your changes?' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('alertdialog')).toHaveCount(0);
  await expect(page).toHaveURL(/email-style$/);
  await page.getByRole('button', { name: 'Save & exit' }).click();
  await page.getByRole('button', { name: 'Leave without saving' }).click();
  await expect(page).toHaveURL(/\/app\/targeting$/);
  expect(callsTo(db, 'POST /rest/v1/rpc/save_email_style')).toHaveLength(0);
});

// Approvals > Edit asks what to change, so clients find the style page where they already edit.
const followUp = () => draft(1, { business_name: 'ateliér novák', location: 'Prague 13', campaign_id: CAMPAIGN_ARCH.id, message_type: 'follow_up_d7' });

async function openEditChoice(page: import('@playwright/test').Page, db: MockSupabase) {
  await db.install(page);
  await page.goto('/app/approvals');
  const row = page.getByTestId('approval-row').filter({ visible: true, hasText: 'ateliér novák' }).first();
  await row.getByRole('button', { name: 'Edit' }).click();
  const choice = page.getByRole('dialog', { name: 'What do you want to change?' });
  await expect(choice).toBeVisible();
  return choice;
}

test('Edit in Approvals offers the style page, opened on that draft', async ({ page }) => {
  const db = new MockSupabase([followUp()]);
  setUp(db);
  const choice = await openEditChoice(page, db);
  await choice.getByRole('button', { name: /Change how all your emails sound/ }).click();
  await expect(page).toHaveURL(/\/app\/targeting\/email-style\?/);
  await expect(page.getByRole('heading', { name: 'How should your emails sound?' })).toBeVisible();
  expect(callsTo(db, 'POST /functions/v1/wizard-ai')[0]?.body).toMatchObject({ action: 'style', kind: 'follow_up', prospect_id: followUp().prospect_id });
  await expect(page.getByRole('tab', { name: 'Follow-up' })).toHaveAttribute('aria-selected', 'true');
  // Nothing changed, so Save & exit goes straight back to Approvals.
  await page.getByRole('button', { name: 'Save & exit' }).click();
  await expect(page).toHaveURL(/\/app\/approvals$/);
});

test('Edit in Approvals still edits the one draft', async ({ page }) => {
  const db = new MockSupabase([followUp()]);
  setUp(db);
  const choice = await openEditChoice(page, db);
  await choice.getByRole('button', { name: /Edit this email/ }).click();
  await expect(page.getByRole('dialog', { name: 'Review draft' })).toBeVisible();
  expect(callsTo(db, 'POST /functions/v1/wizard-ai')).toHaveLength(0);
});
