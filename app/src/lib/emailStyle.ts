// Email style page (docs/EMAIL_STYLE_UI_PLAN.md): the pure logic the app needs. The AI side
// lives in supabase/functions/_shared/emailStyle.ts; the shapes here match what it returns.

export type AskType = 'reply' | 'call' | 'meeting' | 'link' | 'other';
export type StyleLength = 'short' | 'standard' | 'long';
export type SampleKind = 'initial' | 'follow_up';

/** The saved fields of a style (email_style_versions), as save_email_style takes them. */
export interface StyleFields {
  sender_name: string | null;
  style_prompt: string;
  offer: string | null;
  ask_type: AskType;
  ask_value: string | null;
  length: StyleLength;
  example_email: string | null;
}

export const FIELD_KEYS = ['sender_name', 'style_prompt', 'offer', 'ask_type', 'ask_value', 'length', 'example_email'] as const;

export interface StyleSummary { signed_by: string; asks_for: string; length: string; offer: string }

export interface StyleSample { subject: string; body: string; problems: string[] }

export interface SampleProspect { id: string; business_name: string | null; category: string | null; location: string | null }

/** What wizard-ai's `style` action returns. */
export interface StyleResult {
  ok: true;
  style: StyleFields;
  changed: string[];
  reply: string;
  summary: StyleSummary;
  kind?: SampleKind;
  sample: StyleSample | null;
  prospect: SampleProspect | null;
}

export interface StyleVersion { id: string; version: number; sender_name: string | null; created_at: string; is_active: boolean }

/** Only the style fields of a row (drops id, version, client_id and the rest). */
export function pickFields(row: Partial<StyleFields> | null | undefined): StyleFields | null {
  if (!row) return null;
  return {
    sender_name: row.sender_name ?? null,
    style_prompt: row.style_prompt ?? '',
    offer: row.offer ?? null,
    ask_type: (row.ask_type ?? 'reply') as AskType,
    ask_value: row.ask_value ?? null,
    length: (row.length ?? 'standard') as StyleLength,
    example_email: row.example_email ?? null,
  };
}

export function sameStyle(a: StyleFields | null, b: StyleFields | null): boolean {
  if (!a || !b) return a === b;
  return FIELD_KEYS.every((k) => (a[k] ?? '') === (b[k] ?? ''));
}

const LENGTH_WORDS: Record<StyleLength, string> = { short: 'short', standard: 'medium length', long: 'longer' };

/** The "What we understood" line, as short parts. Each part names the field it comes from, so
 *  tapping it can start a message about that part. */
export function summaryParts(s: StyleSummary | null): { key: string; text: string; prompt: string }[] {
  if (!s) return [];
  const parts = [
    { key: 'sender_name', text: `signed by ${s.signed_by}`, prompt: 'Sign the emails as ' },
    { key: 'ask', text: `asks for ${s.asks_for}`, prompt: 'Ask them to ' },
  ];
  if (s.offer) parts.push({ key: 'offer', text: `offers ${lowerFirst(s.offer)}`, prompt: 'The offer should be ' });
  parts.push({ key: 'length', text: s.length.split(',')[0], prompt: 'Make the emails ' });
  return parts;
}

/** The same line for a saved style, without calling the AI (the Targeting profile card). */
export function describeStyle(style: StyleFields | null, client: { business_name?: string | null; representative_name?: string | null }): string {
  const biz = (client.business_name ?? '').trim();
  if (!style) return `Our standard emails: friendly and plain, signed by ${(client.representative_name ?? '').trim() || biz || 'you'}.`;
  const sender = (style.sender_name || client.representative_name || '').trim();
  const v = style.ask_value ?? '';
  const ask: Record<AskType, string> = {
    reply: v ? `ask them to reply "${v}"` : 'ask for a reply',
    call: 'ask for a short call',
    meeting: 'ask for a meeting',
    link: 'point them to your link',
    other: v ? lowerFirst(v.replace(/\.$/, '')) : 'ask for one next step',
  };
  const bits = [`Signed by ${sender || biz || 'you'}`];
  if (style.offer) bits.push(`offer ${lowerFirst(style.offer.replace(/\.$/, ''))}`);
  bits.push(ask[style.ask_type] ?? ask.reply);
  bits.push(LENGTH_WORDS[style.length] ?? 'medium length');
  return bits.join(' · ');
}

/** One-tap suggestions for things the style doesn't do yet (at most four). */
export function suggestions(style: StyleFields | null, kind: SampleKind): { label: string; say: string }[] {
  if (!style) return [];
  const rules = style.style_prompt.toLowerCase();
  const out: { label: string; say: string }[] = [];
  if (style.length !== 'short') out.push({ label: 'Shorter', say: 'Make it shorter' });
  if (!/never open with|problem/.test(rules)) out.push({ label: 'Open with their problem', say: 'Open with their problem, not our product' });
  if (!(style.ask_type === 'reply' && style.ask_value)) out.push({ label: 'Just ask for a reply', say: 'Ask them to just reply "interested", no calls or meetings' });
  if (!/\bno links?\b/.test(rules)) out.push({ label: 'No links', say: 'No links in the emails' });
  if (!/friendl|warm/.test(rules)) out.push({ label: 'Friendlier', say: 'Make it sound warmer and more friendly' });
  if (kind === 'follow_up') out.unshift({ label: 'Shorter follow-ups', say: 'Keep the follow-ups to two sentences' });
  return out.slice(0, 4);
}

/** The email body as paragraphs; the sign-off (the last block) keeps its line breaks. */
export function paragraphs(body: string): string[] {
  return body.replace(/\r\n/g, '\n').split(/\n{2,}/).map((p) => p.trim()).filter(Boolean);
}

/** Which paragraphs of `next` are new compared with `prev` (to flash them after a change). */
export function changedParagraphs(prev: string[] | null, next: string[]): boolean[] {
  if (!prev) return next.map(() => false);
  const seen = new Set(prev.map(norm));
  return next.map((p) => !seen.has(norm(p)));
}

/** First letter for the sender's round avatar. */
export function initialOf(signedBy: string): string {
  return (signedBy.trim().charAt(0) || '?').toUpperCase();
}

export const STYLE_ERRORS: Record<string, string> = {
  ai_failed: "Our AI couldn't rewrite the email just now. Try again in a moment.",
  rate_limited: "You've made a lot of changes in the last hour. Try again a little later.",
  not_permitted: "You can't change this client's email style.",
  network: "We couldn't reach our servers. Check your connection and try again.",
};

export function styleErrorMessage(code: string): string {
  return STYLE_ERRORS[code] ?? `Something went wrong (${code}). Try again.`;
}

function norm(s: string): string {
  return s.replace(/\s+/g, ' ').trim().toLowerCase();
}

function lowerFirst(s: string): string {
  return s ? s.charAt(0).toLowerCase() + s.slice(1) : s;
}
