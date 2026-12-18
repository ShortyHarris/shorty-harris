// Sales agent (AI closer) switch: shared bits for the Settings card, the turn-on dialog and the admin row.

export const salesAgentKey = (clientId: string) => ['client-sales-agent', clientId] as const;

/** What the agent works toward. Only booking meetings exists in the first version. */
export const SALES_AGENT_GOALS = [
  { id: 'book_meetings', label: 'Book meetings', hint: 'Answers questions and sends your booking link when the lead is ready.', ready: true },
  { id: 'take_payments', label: 'Take payments', hint: 'Sends a payment link and follows up.', ready: false },
  { id: 'send_quotes', label: 'Send quotes', hint: 'Prepares a quote for you to check.', ready: false },
] as const;

export type SalesAgentGoal = 'book_meetings';

const BOOKING_ASKS = new Set(['call', 'meeting', 'link']);

/** The booking link the active email style already asks for (a call, meeting or link), if any. */
export function bookingLinkFromStyle(style: { ask_type?: string | null; ask_value?: string | null } | null | undefined): string | null {
  if (!style || !BOOKING_ASKS.has(String(style.ask_type))) return null;
  const value = String(style.ask_value ?? '').trim();
  return isBookingLink(value) ? value : null;
}

/** The active email style carries a booking link. */
export function hasBookingLink(style: { ask_type?: string | null; ask_value?: string | null } | null | undefined): boolean {
  return bookingLinkFromStyle(style) !== null;
}

/** A web link the agent can send: http(s), no spaces, at most 500 characters. Same rule as the database. */
export function isBookingLink(value: string): boolean {
  const v = value.trim();
  if (!v || v.length > 500 || !/^https?:\/\/[^\s<>"]+$/i.test(v)) return false;
  try {
    const u = new URL(v);
    return (u.protocol === 'http:' || u.protocol === 'https:') && u.hostname.includes('.');
  } catch {
    return false;
  }
}
