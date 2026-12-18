import { useState } from 'react';
import { createPortal } from 'react-dom';
import { motion } from 'framer-motion';
import { Check } from 'lucide-react';
import { useOverlayClose } from '../hooks/useOverlayClose';
import { actionBtn } from '../lib/actionButtons';
import { SALES_AGENT_GOALS, isBookingLink, type SalesAgentGoal } from '../lib/salesAgent';

/* Opens when someone turns the sales agent on. Three things, nothing else:
   1. the goal: "Book meetings" (the only one for now; the others show "Coming soon"),
   2. the booking link the agent sends when a lead is ready, prefilled when Shorty Harris
      already has one,
   3. Turn on, which works only with a valid link and a connected Gmail.
   Everything else (how sure it must be, daily limit, hours) stays on the defaults.
   Render inside <AnimatePresence> so it animates out. */

export function SalesAgentTurnOnDialog({
  initialLink, linkFromStyle, gmailEmail, busy = false, onConfirm, onCancel,
}: {
  initialLink: string;
  /** The prefilled link came from the client's email style. */
  linkFromStyle: boolean;
  /** The connected Gmail address, or null when Gmail is not connected. */
  gmailEmail: string | null;
  busy?: boolean;
  onConfirm: (choice: { goal: SalesAgentGoal; bookingLink: string }) => void;
  onCancel: () => void;
}) {
  const [link, setLink] = useState(initialLink);
  const [touched, setTouched] = useState(false);
  const linkOk = isBookingLink(link);
  const gmailOk = gmailEmail !== null;
  const canTurnOn = linkOk && gmailOk && !busy;
  const showLinkError = touched && link.trim() !== '' && !linkOk;

  // Portalled to <body> so a transformed parent (the admin Edit client modal) can't trap it.
  return createPortal(
    <motion.div
      className="fixed inset-0 z-[100] flex items-center justify-center p-5"
      style={{ background: 'rgba(14, 8, 34, 0.45)', fontFamily: "'Plus Jakarta Sans', sans-serif" }}
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.15 }}
      {...useOverlayClose(busy ? () => {} : onCancel, { escape: true })}
    >
      <motion.form
        role="dialog"
        aria-modal="true"
        aria-label="Turn on the sales agent"
        data-testid="sales-agent-dialog"
        className="w-full max-w-[460px] rounded-md bg-(--ad-surface) p-5 shadow-2xl"
        initial={{ y: 12, opacity: 0 }}
        animate={{ y: 0, opacity: 1 }}
        exit={{ y: 8, opacity: 0 }}
        transition={{ duration: 0.15 }}
        onClick={(e) => e.stopPropagation()}
        onSubmit={(e) => {
          e.preventDefault();
          if (canTurnOn) onConfirm({ goal: 'book_meetings', bookingLink: link.trim() });
        }}
      >
        <h2 className="m-0 text-[16px] font-bold text-(--ad-ink)">Turn on the sales agent</h2>
        <p className="m-0 mt-1 text-[13px] leading-relaxed text-(--ad-ink-soft)">
          It replies to your hot leads by itself and asks you when it is stuck.
        </p>

        <fieldset className="m-0 mt-4 border-0 p-0">
          <legend className="mb-2 p-0 text-[12px] font-bold uppercase tracking-wide text-(--ad-ink-faint)">1. What should it do?</legend>
          <div className="flex flex-col gap-2">
            {SALES_AGENT_GOALS.map((g) => {
              const selected = g.id === 'book_meetings';
              return (
                <label
                  key={g.id}
                  className="flex items-start gap-3 rounded-md border px-3 py-2.5"
                  style={{
                    borderColor: selected ? 'var(--ad-green)' : 'var(--ad-line)',
                    background: selected ? 'var(--ad-green-tint)' : 'transparent',
                    cursor: g.ready ? 'pointer' : 'not-allowed',
                    opacity: g.ready ? 1 : 0.55,
                  }}
                >
                  <input
                    type="radio"
                    name="sales-agent-goal"
                    value={g.id}
                    checked={selected}
                    disabled={!g.ready}
                    readOnly
                    className="mt-0.5 accent-(--ad-green)"
                  />
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center gap-2 text-[13.5px] font-semibold text-(--ad-ink)">
                      {g.label}
                      {!g.ready && (
                        <span className="rounded-full px-2 py-0.5 text-[10.5px] font-bold" style={{ background: 'var(--ad-line)', color: 'var(--ad-ink-soft)' }}>
                          Coming soon
                        </span>
                      )}
                    </span>
                    <span className="block text-[12px] text-(--ad-ink-faint)">{g.hint}</span>
                  </span>
                </label>
              );
            })}
          </div>
        </fieldset>

        <div className="mt-4">
          <label htmlFor="sales-agent-booking-link" className="mb-2 block text-[12px] font-bold uppercase tracking-wide text-(--ad-ink-faint)">
            2. Booking link
          </label>
          <input
            id="sales-agent-booking-link"
            type="url"
            inputMode="url"
            autoComplete="off"
            placeholder="https://calendly.com/you/30min"
            value={link}
            onChange={(e) => setLink(e.target.value)}
            onBlur={() => setTouched(true)}
            aria-invalid={showLinkError}
            className="w-full rounded-md border px-3 py-2 text-[13.5px] text-(--ad-ink) outline-none"
            style={{ borderColor: showLinkError ? 'var(--ad-danger)' : 'var(--ad-line-strong)', background: 'transparent' }}
          />
          <p className="m-0 mt-1.5 text-[12px]" style={{ color: showLinkError ? 'var(--ad-danger)' : 'var(--ad-ink-faint)' }}>
            {showLinkError
              ? 'Paste a full link that starts with https://'
              : linkFromStyle && link.trim() === initialLink
                ? 'Taken from your email style. The agent sends it when a lead is ready to talk.'
                : 'Your Calendly, Cal.com or other booking page. The agent sends it when a lead is ready to talk.'}
          </p>
        </div>

        <p className="m-0 mt-4 flex items-center gap-2 text-[12.5px]" style={{ color: gmailOk ? 'var(--ad-green)' : 'var(--ad-amber)' }} data-testid="sales-agent-dialog-gmail">
          {gmailOk ? <><Check size={14} /> Replies go out from {gmailEmail}</> : 'Connect Gmail first. The agent replies from your connected mailbox.'}
        </p>

        <div className="mt-5 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end sm:gap-2.5">
          <button type="button" onClick={onCancel} disabled={busy} className={actionBtn('secondary', 'lg')}>Cancel</button>
          <button type="submit" disabled={!canTurnOn} className={actionBtn('primary', 'lg')}>
            {busy ? 'Turning on…' : 'Turn on'}
          </button>
        </div>
      </motion.form>
    </motion.div>,
    document.body,
  );
}
