import { PILL, type StatusPillStyle } from '../components/StatusPill';

// A campaign that has found prospects but was never launched is still "draft" in
// the database; "Draft" alone reads as if nothing ran, so say what state it is in.
export function campaignStatusLabel(status: string, prospectCount: number, fallback: Record<string, string>): string {
  if (status === 'draft' && prospectCount > 0) return 'Ready to launch';
  return fallback[status] ?? status;
}

/* Campaign status, the same on the client and admin Campaigns pages. Active is the normal,
   running state: quiet, with a live green dot (the palette's one green). Launching and In review
   carry the purple because something is still happening before it runs. */
export const CAMPAIGN_PILL: Record<string, StatusPillStyle> = {
  active:         { bg: 'var(--ad-live-tint, #ecfdf3)', text: 'var(--ad-live-ink, #067647)', icon: 'live' },
  launching:      { ...PILL.waiting, icon: 'clock' },
  pending_review: { ...PILL.waiting, icon: 'eye' },
  scheduled:      { ...PILL.waiting, icon: 'clock' },
  paused:         { bg: 'transparent', text: 'var(--ad-ink-soft, #605978)', border: '1px dashed var(--ad-ink-ghost, #8f8aa8)', icon: 'pause' },
  draft:          { ...PILL.closed, icon: 'ring' },
  completed:      { ...PILL.closed, icon: 'check' },
  archived:       { ...PILL.closed, icon: 'minus' },
};
