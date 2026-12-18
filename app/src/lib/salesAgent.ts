// Sales agent (AI closer) switch: shared bits for the Settings card and the admin row.

export const salesAgentKey = (clientId: string) => ['client-sales-agent', clientId] as const;

const BOOKING_ASKS = new Set(['call', 'meeting', 'link']);

/** The active email style carries a booking link: it asks for a call, meeting or link, and gives one. */
export function hasBookingLink(style: { ask_type?: string | null; ask_value?: string | null } | null | undefined): boolean {
  return !!style && BOOKING_ASKS.has(String(style.ask_type)) && !!String(style.ask_value ?? '').trim();
}
