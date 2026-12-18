import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { AnimatePresence } from 'framer-motion';
import { Bot } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { queryClient } from '../lib/queryClient';
import { useAuth } from '../auth/AuthProvider';
import { useGmailConnection } from '../hooks/useGmailConnection';
import { useEmailStyle } from '../hooks/useEmailStyle';
import { salesAgentKey, bookingLinkFromStyle, type SalesAgentGoal } from '../lib/salesAgent';
import { SalesAgentTurnOnDialog } from './SalesAgentTurnOnDialog';

/* Settings > Outreach: the sales agent (AI closer) switch. When it is on, this client's hot
   leads go to the sales agent, which replies by itself from the client's own Gmail when it is
   sure, and tells the owner when it is stuck (a question it can't answer, a discount, a contract).
   Turning it on opens a small dialog: the goal (book meetings for now) and the booking link,
   prefilled from the saved link or the active email style. Turning it off is one click.
   Admins only for now: clients do not see this card, and the database
   (protect_client_admin_fields) ignores the change from anyone else. */

interface SalesAgentState { enabled: boolean; mode: string; goal: string; bookingLink: string | null }

type Toast = (message: string, tone?: 'error') => void;

function useSalesAgent(clientId: string, active: boolean) {
  const { connection, loading: gmailLoading } = useGmailConnection(clientId);
  const style = useEmailStyle(clientId);
  const query = useQuery({
    queryKey: salesAgentKey(clientId),
    queryFn: async (): Promise<SalesAgentState> => {
      const { data, error } = await supabase
        .from('clients')
        .select('sales_agent_enabled, sales_agent_mode, sales_agent_goal, sales_agent_booking_link')
        .eq('id', clientId)
        .single();
      if (error) throw new Error(error.message);
      return {
        enabled: data?.sales_agent_enabled === true,
        mode: String(data?.sales_agent_mode ?? 'auto_safe'),
        goal: String(data?.sales_agent_goal ?? 'book_meetings'),
        bookingLink: (data?.sales_agent_booking_link as string | null) ?? null,
      };
    },
    enabled: active && !!clientId && clientId !== '__preview__',
    staleTime: 60 * 1000,
    retry: false,
  });
  const [busy, setBusy] = useState(false);
  const [dialogOpen, setDialogOpen] = useState(false);

  const enabled = query.data?.enabled === true;
  const gmailEmail = connection.connected && connection.status === 'active' ? (connection.email ?? 'your Gmail') : null;
  const styleLink = bookingLinkFromStyle(style.data?.active);
  // Prefill: the link saved last time, else the one the email style already asks for.
  const initialLink = query.data?.bookingLink ?? styleLink ?? '';
  const checking = query.isLoading || gmailLoading || style.isLoading;

  async function save(patch: Record<string, unknown>, onToast?: Toast): Promise<boolean> {
    setBusy(true);
    const { data: rows, error } = await supabase
      .from('clients')
      .update({ ...patch, updated_at: new Date().toISOString() })
      .eq('id', clientId)
      .select('sales_agent_enabled');
    setBusy(false);
    if (error) { onToast?.(error.message, 'error'); return false; }
    if (rows?.[0]?.sales_agent_enabled !== patch.sales_agent_enabled) { onToast?.("The change wasn't saved.", 'error'); return false; }
    queryClient.invalidateQueries({ queryKey: salesAgentKey(clientId) });
    return true;
  }

  async function turnOn(choice: { goal: SalesAgentGoal; bookingLink: string }, onToast?: Toast) {
    const ok = await save({ sales_agent_enabled: true, sales_agent_goal: choice.goal, sales_agent_booking_link: choice.bookingLink }, onToast);
    if (ok) { setDialogOpen(false); onToast?.('Sales agent turned on. It answers new hot leads from now on.'); }
  }

  async function turnOff(onToast?: Toast) {
    if (await save({ sales_agent_enabled: false }, onToast)) onToast?.('Sales agent turned off.');
  }

  const dialog = (onToast?: Toast) => (
    <AnimatePresence>
      {dialogOpen && (
        <SalesAgentTurnOnDialog
          initialLink={initialLink}
          linkFromStyle={!query.data?.bookingLink && !!styleLink}
          gmailEmail={gmailEmail}
          busy={busy}
          onCancel={() => setDialogOpen(false)}
          onConfirm={(choice) => turnOn(choice, onToast)}
        />
      )}
    </AnimatePresence>
  );

  return { query, enabled, gmailEmail, checking, busy, setDialogOpen, turnOff, dialog };
}

export function SalesAgentCard({ clientId, onToast }: {
  clientId: string;
  /** Kept for callers; links now live in the dialog. */
  basePath?: string;
  onToast: Toast;
}) {
  const { profile } = useAuth();
  const isAdmin = profile?.role === 'admin';
  const sa = useSalesAgent(clientId, isAdmin);

  // Hidden for clients, and hidden while the database does not have the switch yet.
  if (!isAdmin || sa.query.error) return null;

  const { enabled, checking, busy } = sa;
  const canToggle = !checking && !busy;

  function onSwitch() {
    if (!canToggle) return;
    if (enabled) void sa.turnOff(onToast);
    else sa.setDialogOpen(true);
  }

  return (
    <div className="border-t p-5" style={{ borderColor: 'var(--line)' }} data-testid="sales-agent-card">
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 items-start gap-3">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl" style={{ background: 'var(--leaf-tint)' }}>
            <Bot size={16} style={{ color: 'var(--leaf)' }} />
          </span>
          <div className="min-w-0">
            <h2 className="m-0 text-[15px] font-semibold" style={{ color: 'var(--ink)' }}>Sales agent</h2>
            <p className="m-0 mt-0.5 text-[13px]" style={{ color: 'var(--ink-soft)' }}>
              Replies to your hot leads by itself from your Gmail, offers a call and follows up. When it can't answer, it asks you.
            </p>
          </div>
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={enabled}
          aria-label="Sales agent"
          onClick={onSwitch}
          disabled={!canToggle}
          className="relative mt-1 h-6 w-11 shrink-0 rounded-full border-0 transition-colors disabled:cursor-not-allowed"
          style={{ background: enabled ? 'var(--leaf)' : 'var(--line-strong)', cursor: canToggle ? 'pointer' : 'not-allowed', opacity: canToggle ? 1 : 0.6 }}
        >
          <span className="absolute top-0.5 h-5 w-5 rounded-full bg-(--ad-surface) transition-all" style={{ left: enabled ? 22 : 2 }} />
        </button>
      </div>

      {enabled && sa.query.data?.bookingLink && (
        <p className="m-0 mt-3 text-[12.5px]" style={{ color: 'var(--ink-soft)' }} data-testid="sales-agent-summary">
          Goal: book meetings. Booking link:{' '}
          <a href={sa.query.data.bookingLink} target="_blank" rel="noreferrer" className="font-semibold no-underline hover:underline" style={{ color: 'var(--leaf)' }}>
            {sa.query.data.bookingLink.replace(/^https?:\/\//, '')}
          </a>
        </p>
      )}
      {!checking && !enabled && !sa.gmailEmail && (
        <p className="m-0 mt-3 text-[12.5px]" style={{ color: 'var(--ink-faint)' }}>
          Connect Gmail first. The sales agent replies from the connected mailbox.
        </p>
      )}

      <p className="m-0 mt-3 rounded-xl px-3.5 py-2.5 text-[12.5px]" style={{ background: 'var(--amber-tint)', color: 'var(--amber)' }}>
        It only replies when it is sure, to the lead in the same thread, up to 20 emails a day. Discounts, prices and contracts always come to you.
      </p>
      <p className="m-0 mt-2 text-[12.5px]" style={{ color: 'var(--ink-faint)' }}>Only admins see this for now.</p>

      {sa.dialog(onToast)}
    </div>
  );
}

/* The same switch in the admin "Edit client" modal, where admins manage per-client settings.
   Ticking it opens the same turn-on dialog; it saves straight away (not with the modal's Save)
   and hides itself if the database does not have the switch yet. */
export function AdminSalesAgentRow({ clientId, onToast }: { clientId: string; onToast?: Toast }) {
  const sa = useSalesAgent(clientId, true);
  if (sa.query.error) return null;

  const { enabled, checking, busy } = sa;
  const canToggle = !checking && !busy;
  const hint = checking ? 'Checking Gmail…'
    : enabled ? `On: books meetings with ${sa.query.data?.bookingLink ?? 'the saved link'}. Saves right away.`
    : !sa.gmailEmail ? 'Needs a connected Gmail first.'
    : "Answers new hot leads by itself from the client's Gmail when sure; asks the owner when stuck. Asks for the booking link.";

  return (
    <>
      <label className="flex items-start gap-2 text-[13px] text-(--ad-ink-soft)" style={{ cursor: canToggle ? 'pointer' : 'not-allowed' }} data-testid="admin-sales-agent">
        <input
          type="checkbox"
          checked={enabled}
          disabled={!canToggle}
          onChange={() => { if (enabled) void sa.turnOff(onToast); else sa.setDialogOpen(true); }}
          className="mt-0.5 accent-(--ad-green)"
        />
        <span>
          <span className="block font-semibold text-(--ad-ink)">Sales agent</span>
          <span className="block text-[11px] text-(--ad-ink-faint)">{hint}</span>
        </span>
      </label>
      {sa.dialog(onToast)}
    </>
  );
}
