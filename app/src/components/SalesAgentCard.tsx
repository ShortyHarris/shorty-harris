import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Bot } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { queryClient } from '../lib/queryClient';
import { useAuth } from '../auth/AuthProvider';
import { useGmailConnection } from '../hooks/useGmailConnection';
import { useEmailStyle } from '../hooks/useEmailStyle';
import { salesAgentKey, hasBookingLink } from '../lib/salesAgent';

/* Settings > Outreach: the sales agent (AI closer) switch. When it is on, this client's hot
   leads go to the sales agent, which replies by itself from the client's own Gmail when it is
   sure, and tells the owner when it is stuck (a question it can't answer, a discount, a contract).
   Admins only for now: clients do not see this card, and the database
   (protect_client_admin_fields) ignores the change from anyone else.
   It needs a connected Gmail (replies go out from it) and a booking link (what the agent offers
   when a lead is ready), taken from the active email style. */

interface SalesAgentState { enabled: boolean; mode: string }

export function SalesAgentCard({ clientId, basePath = '/app', onToast }: {
  clientId: string;
  basePath?: string;
  onToast: (message: string, tone?: 'error') => void;
}) {
  const { profile } = useAuth();
  const isAdmin = profile?.role === 'admin';
  const [busy, setBusy] = useState(false);
  const { connection, loading: gmailLoading } = useGmailConnection(clientId);
  const style = useEmailStyle(clientId);

  const { data, isLoading, error } = useQuery({
    queryKey: salesAgentKey(clientId),
    queryFn: async (): Promise<SalesAgentState> => {
      const { data, error } = await supabase
        .from('clients').select('sales_agent_enabled, sales_agent_mode').eq('id', clientId).single();
      if (error) throw new Error(error.message);
      return { enabled: data?.sales_agent_enabled === true, mode: String(data?.sales_agent_mode ?? 'auto_safe') };
    },
    enabled: isAdmin && !!clientId && clientId !== '__preview__',
    staleTime: 60 * 1000,
    retry: false,
  });

  // Hidden for clients, and hidden while the database does not have the switch yet.
  if (!isAdmin || error) return null;

  const enabled = data?.enabled === true;
  const gmailOk = connection.connected && connection.status === 'active';
  const bookingOk = hasBookingLink(style.data?.active);
  const checking = isLoading || gmailLoading || style.isLoading;
  const missing = !gmailOk ? 'gmail' : !bookingOk ? 'booking' : null;
  // Turning it off is always allowed; turning it on needs Gmail and a booking link.
  const canToggle = !checking && !busy && (enabled || missing === null);

  async function toggle() {
    if (!canToggle) return;
    setBusy(true);
    const { data: rows, error } = await supabase
      .from('clients')
      .update({ sales_agent_enabled: !enabled, updated_at: new Date().toISOString() })
      .eq('id', clientId)
      .select('sales_agent_enabled');
    setBusy(false);
    if (error) { onToast(error.message, 'error'); return; }
    if (rows?.[0]?.sales_agent_enabled === enabled) { onToast("The change wasn't saved.", 'error'); return; }
    onToast(enabled ? 'Sales agent turned off.' : 'Sales agent turned on. It answers new hot leads from now on.');
    queryClient.invalidateQueries({ queryKey: salesAgentKey(clientId) });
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
          onClick={toggle}
          disabled={!canToggle}
          className="relative mt-1 h-6 w-11 shrink-0 rounded-full border-0 transition-colors disabled:cursor-not-allowed"
          style={{ background: enabled ? 'var(--leaf)' : 'var(--line-strong)', cursor: canToggle ? 'pointer' : 'not-allowed', opacity: canToggle ? 1 : 0.6 }}
        >
          <span className="absolute top-0.5 h-5 w-5 rounded-full bg-(--ad-surface) transition-all" style={{ left: enabled ? 22 : 2 }} />
        </button>
      </div>

      {!checking && missing === 'gmail' && (
        <p className="m-0 mt-3 text-[12.5px]" style={{ color: 'var(--ink-faint)' }}>
          Connect Gmail first. The sales agent replies from the connected mailbox.
        </p>
      )}
      {!checking && missing === 'booking' && (
        <p className="m-0 mt-3 text-[12.5px]" style={{ color: 'var(--ink-faint)' }}>
          Add a booking link first: in{' '}
          <Link to={`${basePath}/targeting/email-style`} className="font-semibold no-underline hover:underline" style={{ color: 'var(--leaf)' }}>
            Email style
          </Link>
          , ask for a call or meeting and paste the link.
        </p>
      )}

      <p className="m-0 mt-3 rounded-xl px-3.5 py-2.5 text-[12.5px]" style={{ background: 'var(--amber-tint)', color: 'var(--amber)' }}>
        It only replies when it is sure, to the lead in the same thread, up to 20 emails a day. Discounts, prices and contracts always come to you.
      </p>
      <p className="m-0 mt-2 text-[12.5px]" style={{ color: 'var(--ink-faint)' }}>Only admins see this for now.</p>
    </div>
  );
}

/* The same switch in the admin "Edit client" modal, where admins manage per-client settings.
   It saves straight away (not with the modal's Save) and hides itself if the database does
   not have the switch yet. */
export function AdminSalesAgentRow({ clientId, onToast }: { clientId: string; onToast?: (message: string, tone?: 'error') => void }) {
  const [busy, setBusy] = useState(false);
  const { connection, loading: gmailLoading } = useGmailConnection(clientId);
  const style = useEmailStyle(clientId);
  const { data, isLoading, error } = useQuery({
    queryKey: salesAgentKey(clientId),
    queryFn: async (): Promise<SalesAgentState> => {
      const { data, error } = await supabase
        .from('clients').select('sales_agent_enabled, sales_agent_mode').eq('id', clientId).single();
      if (error) throw new Error(error.message);
      return { enabled: data?.sales_agent_enabled === true, mode: String(data?.sales_agent_mode ?? 'auto_safe') };
    },
    enabled: !!clientId,
    staleTime: 60 * 1000,
    retry: false,
  });
  if (error) return null;

  const enabled = data?.enabled === true;
  const gmailOk = connection.connected && connection.status === 'active';
  const bookingOk = hasBookingLink(style.data?.active);
  const checking = isLoading || gmailLoading || style.isLoading;
  const canToggle = !checking && !busy && (enabled || (gmailOk && bookingOk));
  const hint = checking ? 'Checking Gmail and booking link…'
    : !gmailOk ? 'Needs a connected Gmail first.'
    : !bookingOk ? "Needs a booking link first (the client's Email style: ask for a call or meeting, with the link)."
    : 'Answers new hot leads by itself from the client\'s Gmail when sure; asks the owner when stuck. Saves right away.';

  async function toggle() {
    if (!canToggle) return;
    setBusy(true);
    const { data: rows, error } = await supabase
      .from('clients')
      .update({ sales_agent_enabled: !enabled, updated_at: new Date().toISOString() })
      .eq('id', clientId)
      .select('sales_agent_enabled');
    setBusy(false);
    if (error) { onToast?.(error.message, 'error'); return; }
    if (rows?.[0]?.sales_agent_enabled === enabled) { onToast?.("The sales agent change wasn't saved.", 'error'); return; }
    onToast?.(enabled ? 'Sales agent turned off.' : 'Sales agent turned on.');
    queryClient.invalidateQueries({ queryKey: salesAgentKey(clientId) });
  }

  return (
    <label className="flex items-start gap-2 text-[13px] text-(--ad-ink-soft)" style={{ cursor: canToggle ? 'pointer' : 'not-allowed' }} data-testid="admin-sales-agent">
      <input type="checkbox" checked={enabled} disabled={!canToggle} onChange={toggle} className="mt-0.5 accent-(--ad-green)" />
      <span>
        <span className="block font-semibold text-(--ad-ink)">Sales agent</span>
        <span className="block text-[11px] text-(--ad-ink-faint)">{hint}</span>
      </span>
    </label>
  );
}
