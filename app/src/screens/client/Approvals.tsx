import { btn } from '../../lib/clientButtons';
import { SendingLine } from '../../components/SendingPanel';
import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { motion, AnimatePresence } from 'framer-motion';
import type { SupabaseClient } from '@supabase/supabase-js';
import { supabase } from '../../lib/supabase';
import {
  useClientApprovals, DEFAULT_QUEUE_SORT, QUEUE_SORT_OPTIONS, type ApprovedQueueSort, invalidateApprovalQueries,
} from '../../hooks/useClientApprovals';
import { useClientCampaignList, myCampaignsKey } from '../../hooks/useClientCampaigns';
import { queryClient } from '../../lib/queryClient';
import { followUpBar, blockedBreakdown, setFollowUpsNow, writingEta } from '../../lib/followUpsNow';
import { isEuCountry } from '../../lib/countries';
import { SendQueue } from '../../components/SendQueue';
import { useGmailConnection } from '../../hooks/useGmailConnection';
import { useOverlayClose } from '../../hooks/useOverlayClose';
import { confirmDiscard } from '../../lib/confirmDiscard';
import { SkeletonTable } from '../../components/Skeleton';
import { HelpButton, type HelpContent } from '../../components/HelpButton';
import { useToast, ToastHost } from '../../components/Toast';
import { RefreshButton } from '../../components/RefreshButton';
import { useRefreshHandler } from '../../hooks/useRefreshHandler';
import { ConfirmDialog } from '../../components/ConfirmDialog';
import { previewSequenceApproval, approveSequences, type ApprovalPreview } from '../../hooks/useSequenceActions';
import { BlockBadge } from '../../components/BlockBadge';
import { partialFailureMessage } from '../../lib/chunkedBulk';
import { describeApprovalsLoadError } from '../../lib/approvalErrors';
import type { ClientMessageItem } from '../../types';
import {
  approvalTypeLabel, APPROVAL_STEP_ORDER, APPROVAL_EXPLAINER, rejectedTotalsLine, REJECTED_TOTALS_HINT,
  bulkApproveBlockedReason, signOffMissingLine, campaignBreakdownLabel,
} from '../../lib/approvalLabels';
import {
  applyApprovalView, DEFAULT_APPROVAL_SORT, APPROVAL_SORT_OPTIONS,
  type ApprovalSort, type ApprovalTypeFilter,
} from '../../lib/approvalsView';
import { ModalClose } from '../../components/ModalClose';
import { EditChoice } from '../../components/EditChoice';
import { ScheduledCell, HeldBadge, AnglePill, ObservationDetails, SignOffWarning } from '../../components/ApprovalCells';
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from '../../components/ui/select';
import { formatPendingSince, pendingSinceOf, type ScheduleMap } from '../../lib/approvalsView';
import { useApprovalsSchedule } from '../../hooks/useApprovalsSchedule';

type ApprovalTab = 'pending' | 'approved' | 'blocked';
import { Clock, CheckCircle2, Send, Ban, ClipboardCheck, AlertCircle, Layers } from 'lucide-react';

const GMAIL_REQUIRED_TITLE = "Connect your Gmail in Settings before approving - that's what actually sends this.";

const HELP: HelpContent = {
  title: 'Approvals',
  body: [
    { type: 'p', text: "Every email we draft for your prospects lands here before it goes anywhere. Nothing sends until you approve it." },
    { type: 'p', text: "Read the draft, edit the copy if you want to tweak it, then Approve or Reject - one at a time, or select several to handle in bulk." },
    { type: 'ul', items: [
      "Approve - sends the message exactly as written",
      "Edit then approve - change the copy first, then send",
      "Reject - discards the draft and cancels that prospect's remaining follow-ups",
    ]},
    { type: 'p', text: "Approved emails wait on the Approved tab until the daily sending limit lets them out. Until one shows \"Sending now\" you can still open it, correct the copy (it stays approved), move it back to Pending, or cancel it." },
  ],
};

const PAGE_SIZE = 10;


const TYPE_FILTER_OPTIONS: { value: ApprovalTypeFilter; label: string }[] = [
  { value: 'all', label: 'All types' },
  ...APPROVAL_STEP_ORDER.map((t) => ({ value: t as ApprovalTypeFilter, label: approvalTypeLabel(t) })),
];
const EU_RECIPIENT_NOTE =
  'Emails to generic addresses (info@) and free-mail addresses (gmail, yahoo) are skipped automatically.';

function formatPhone(raw: string): string {
  const digits = raw.replace(/\D/g, '');
  const ten = digits.length === 11 && digits.startsWith('1') ? digits.slice(1) : digits;
  if (ten.length !== 10) return raw;
  return `(${ten.slice(0, 3)}) ${ten.slice(3, 6)}-${ten.slice(6)}`;
}

const FONT: React.CSSProperties = { fontFamily: "'Plus Jakarta Sans', sans-serif" };

function FilterSelect({ label, ariaLabel, value, onChange, options, className = '' }: {
  label: string; ariaLabel: string; value: string; onChange: (v: string) => void;
  options: { value: string; label: string }[]; className?: string;
}) {
  return (
    <Select value={value} onValueChange={onChange}>
      <SelectTrigger
        style={FONT}
        aria-label={ariaLabel}
        className={`h-10 min-w-0 max-w-full basis-0 shrink max-md:basis-full gap-2 rounded-lg border-(--ad-line) bg-(--ad-surface-2) px-3 text-[13px] font-semibold text-(--ad-ink) focus:border-(--ad-green) focus:ring-0 focus:ring-offset-0 ${className}`}
      >
        <span className="w-14 shrink-0 text-left text-[11px] font-semibold uppercase tracking-[.06em] text-(--ad-ink-soft)">{label}</span>
        <span className="min-w-0 flex-1 truncate text-left"><SelectValue /></span>
      </SelectTrigger>
      <SelectContent style={FONT} className="bg-(--ad-surface) text-[13px] text-(--ad-ink)">
        {options.map((o) => <SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>)}
      </SelectContent>
    </Select>
  );
}

function Detail({ label, value, children }: { label: string; value?: string | null; children?: React.ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-[12px] font-semibold text-(--ad-ink-soft)">{label}</dt>
      <dd className="m-0 mt-0.5 wrap-break-word text-(--ad-ink)">{children ?? (value || '-')}</dd>
    </div>
  );
}

const READ_ONLY_MSG = 'You\'re viewing read-only. Turn on "Edit as admin" in the banner to approve, edit or reject.';

export function Approvals({
  clientId, client = supabase, readOnly = false, basePath = '/app',
}: { clientId: string; client?: SupabaseClient; readOnly?: boolean; basePath?: string }) {
  const [tab, setTab] = useState<ApprovalTab>('pending');
  const [sort, setSort] = useState<ApprovalSort>(DEFAULT_APPROVAL_SORT);
  const [queueSort, setQueueSort] = useState<ApprovedQueueSort>(DEFAULT_QUEUE_SORT);
  const [typeFilter, setTypeFilter] = useState<ApprovalTypeFilter>('all');
  const [page, setPage] = useState(1);
  // Blocked is paged on the server by approved_queue, Approved by send_queue (<SendQueue>);
  // Pending is still sorted and paged here.
  const {
    items, stats, approvedQueue, timeZone, loading, isFetching, dataUpdatedAt, error,
    approve: approveRaw, saveEdits, reject: rejectRaw, bulkReject: bulkRejectRaw, reload,
  } = useClientApprovals(clientId, client, tab !== 'blocked' ? null : {
    tab, page, pageSize: PAGE_SIZE, sort: queueSort,
    messageType: typeFilter === 'all' ? null : typeFilter, reason: null,
  });
  // One source of truth: the same is_admin() call that chose which rows to return. An impersonation
  // token reads as non-admin there, so View-as-client renders exactly what the client sees. Until a
  // response is loaded, render the non-admin view rather than guess.
  const isAdmin = approvedQueue?.isAdmin ?? false;
  const { schedule } = useApprovalsSchedule(clientId, client);
  const { connection: gmailConnection } = useGmailConnection(clientId);
  const { rows: campaigns } = useClientCampaignList(clientId, client);
  const { toasts, toast, dismiss } = useToast();
  const handleRefresh = useRefreshHandler(reload, toast, 'Failed to refresh approvals.');
  const [editItem, setEditItem] = useState<ClientMessageItem | null>(null);
  // Edit first asks what to change: this draft, or how every email sounds (the Email style page).
  // In read-only mode there is no style page to go to, so Edit opens the draft straight away.
  const [choiceItem, setChoiceItem] = useState<ClientMessageItem | null>(null);
  const navigate = useNavigate();
  const startEdit = (item: ClientMessageItem) => (readOnly ? setEditItem(item) : setChoiceItem(item));
  const openStyle = (item: ClientMessageItem) => {
    const kind = item.message_type === 'initial' ? 'initial' : 'follow_up';
    navigate(`${basePath}/targeting/email-style?${new URLSearchParams({ prospect: item.prospect_id, kind, from: 'approvals' })}`);
  };
  // Drafts waiting on the reject confirmation - one row, or the bulk selection. The campaign line
  // is worked out when the modal opens: reject() takes the draft out of the cached list before the
  // request goes out, and looking it up again then is what showed "Unknown campaign".
  const [rejectPlan, setRejectPlan] = useState<{ ids: string[]; campaignsLabel: string } | null>(null);
  const rejectIds = rejectPlan?.ids ?? null;
  const [rejecting, setRejecting] = useState(false);

  // View-as-client is read-only; every action says so instead of silently doing nothing.
  async function doApprove(id: string, body?: string, subject?: string) {
    if (readOnly) { toast(READ_ONLY_MSG, 'warning'); return; }
    const { error: err } = await approveRaw(id, body, subject);
    if (err) toast(`Couldn't approve the email: ${err}`, 'error');
    else toast(body !== undefined || subject !== undefined ? 'Edits saved and email approved.' : 'Email approved.');
  }

  // A single row can be rejected from any tab (incl. approved-but-blocked).
  function askReject(ids: string[]) {
    if (readOnly) { toast(READ_ONLY_MSG, 'warning'); return; }
    if (ids.length === 0) return;
    setRejectPlan({ ids, campaignsLabel: campaignBreakdown(ids.map((id) => draftById.get(id) ?? { campaign_id: null })) });
  }

  // Bulk reject only ever covers drafts that are loaded and still pending.
  function askBulkReject() {
    const loaded = new Set(items.map((i) => i.id));
    askReject(Array.from(selected).filter((id) => loaded.has(id)));
  }

  async function confirmReject() {
    if (!rejectIds || rejecting) return;
    setRejecting(true);
    const n = rejectIds.length;
    let err: string | null = null;
    let done = n;
    let failed = false;
    // Whatever happens (timeout, network error, a bug), the modal must leave "Working…".
    try {
      if (n === 1) {
        ({ error: err } = await rejectRaw(rejectIds[0]));
      } else {
        const res = await bulkRejectRaw(rejectIds);
        done = res.affected;
        failed = res.failedBatches > 0;
        if (failed) err = partialFailureMessage(res, 'rejected', 'reject');
      }
    } catch (e) {
      err = e instanceof Error ? e.message : 'the request failed';
    } finally {
      setRejecting(false);
      setRejectPlan(null);
    }
    if (failed) {
      // Partial progress is real: the rows that did go through are gone from the list.
      toast(err as string, 'error');
      return;
    }
    if (err) { toast(`Couldn't reject: ${err}`, 'error'); return; }
    setSelected((prev) => {
      const next = new Set(prev);
      rejectIds.forEach((id) => next.delete(id));
      return next;
    });
    if (n === 1) toast('Draft rejected.');
    else if (done === n) toast(`${n} drafts rejected.`);
    else toast(`${done} of ${n} drafts rejected - the rest were already handled.`, 'warning');
  }

  async function handleSaveDraft(id: string, body?: string, subject?: string) {
    if (readOnly) { toast(READ_ONLY_MSG, 'warning'); return; }
    const { error: err } = await saveEdits(id, body, subject);
    if (err) { toast(`Couldn't save the draft: ${err}`, 'error'); return; }
    toast('Draft saved');
    // Re-baseline the open modal so it's no longer dirty.
    setEditItem((cur) => (cur?.id === id ? { ...cur, body: body ?? cur.body, subject: subject ?? cur.subject } : cur));
  }
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [bulkBusy, setBulkBusy] = useState(false);
  const [approvalPlan, setApprovalPlan] = useState<{ prospectIds: string[]; preview: ApprovalPreview; campaignsLabel: string } | null>(null);
  const [approving, setApproving] = useState(false);

  // Approving an email-channel message only matters if it can actually be
  // sent - which needs the client's own connected Gmail. Non-email channels
  // (whatsapp/sms) don't depend on it, so those stay approvable regardless.
  function needsGmail(item: ClientMessageItem) {
    return item.channel === 'email' && !gmailConnection.connected;
  }

  // Show the EU recipient-filter note only when a waiting draft belongs to a
  // campaign that targets an EU country.
  const euCampaignIds = new Set(campaigns.filter((c) => isEuCountry(c.country)).map((c) => c.id));
  const hasEuDrafts = items.some((i) => i.campaign_id != null && euCampaignIds.has(i.campaign_id));

  // Why Pending has no follow-ups yet, and what the Blocked tab holds.
  const followUps = approvedQueue ? followUpBar(approvedQueue.counts) : null;
  const blockedLines = approvedQueue ? blockedBreakdown(approvedQueue.counts.blockedByReason) : [];
  const [switchingFollowUps, setSwitchingFollowUps] = useState(false);

  // "Write follow-ups now" for every live campaign: on for the ones without it, or off for all.
  async function switchFollowUps(on: boolean) {
    if (readOnly) { toast(READ_ONLY_MSG, 'warning'); return; }
    const targets = campaigns.filter((c) => c.status === 'active' && c.upfrontSequence !== on);
    if (targets.length === 0) return;
    setSwitchingFollowUps(true);
    const results = await Promise.all(targets.map((c) => setFollowUpsNow(client, c.id, on)));
    setSwitchingFollowUps(false);
    const failed = results.filter((r) => r.error);
    const toWrite = results.reduce((n, r) => n + (r.data?.followUpsToWrite ?? 0), 0);
    queryClient.invalidateQueries({ queryKey: myCampaignsKey(clientId) });
    invalidateApprovalQueries(clientId);
    if (failed.length > 0) toast(`Couldn't change it for ${failed.length} campaign${failed.length === 1 ? '' : 's'}: ${failed[0].error}`, 'error');
    else if (on) toast(writingEta(toWrite));
    else toast('Turned off. Follow-ups already drafted stay here; new ones are written after each email sends.');
  }

  const approvedCount  = approvedQueue?.counts.approved ?? 0;
  const blockedCount   = approvedQueue?.counts.blocked ?? 0;
  // Sendable and scheduled follow-ups both go out on their own; blocked ones need action.
  const sendableCount  = (approvedQueue?.counts.sendable ?? 0) + (approvedQueue?.counts.scheduled ?? 0);
  const isPendingTab = tab === 'pending';
  // Server tabs hold one page already filtered and sorted; the type filter is applied there.
  const tabTotal = tab === 'approved' ? approvedCount : blockedCount;
  const queueReady = isPendingTab || approvedQueue !== null;
  const queueRows = approvedQueue?.items ?? [];
  const pendingView = applyApprovalView(items, { sort, type: typeFilter, schedule });
  const rowCount = isPendingTab ? pendingView.length : approvedQueue?.total ?? 0;

  // The pending list is paged up to a ceiling; stats.pending is the exact count.
  // When they differ, "all" would mean rows that aren't loaded, so bulk-by-scope is off.
  const totalPending = Math.max(stats.pending, items.length);
  const pendingCapped = stats.pending > items.length;

  // "Prague Restaurants (12), Berlin Cafes (3)" for the given loaded drafts; '' while campaigns load.
  const campaignBreakdown = (drafts: { campaign_id?: string | null }[]) => campaignBreakdownLabel(drafts, campaigns);
  const draftById = new Map([...items, ...queueRows].map((d) => [d.id, d]));

  function switchTab(next: ApprovalTab) {
    setTab(next);
    setPage(1);
    setSelected(new Set());
  }

  function changeSort(next: ApprovalSort) { setSort(next); setPage(1); }
  function changeQueueSort(next: ApprovedQueueSort) { setQueueSort(next); setPage(1); }
  const sortIsDefault = isPendingTab ? sort === DEFAULT_APPROVAL_SORT : queueSort === DEFAULT_QUEUE_SORT;
  function changeTypeFilter(next: ApprovalTypeFilter) { setTypeFilter(next); setPage(1); }

  const totalPages = Math.max(1, Math.ceil(rowCount / PAGE_SIZE));
  const safePage   = Math.min(page, totalPages);
  const paged      = isPendingTab ? pendingView.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE) : queueRows;

  // After rejecting the last row of a page, step back instead of showing an empty page.
  if (!isPendingTab && approvedQueue && page > totalPages) setPage(totalPages);

  const allSelected = !pendingCapped && paged.length > 0 && paged.every((i) => selected.has(i.id));
  const selectedBlockedByGmail = Array.from(selected).some((id) => {
    const item = items.find((i) => i.id === id);
    return item ? needsGmail(item) : false;
  });
  const approveBlockedReason = bulkApproveBlockedReason({
    selectedCount: selected.size,
    gmailMissing: selected.size > 0 ? selectedBlockedByGmail : items.some(needsGmail),
    capped: pendingCapped,
    loaded: items.length,
    totalPending,
  });

  function toggleOne(id: string) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  }

  function toggleAll() {
    setSelected((prev) => {
      if (allSelected) {
        const next = new Set(prev);
        paged.forEach((i) => next.delete(i.id));
        return next;
      }
      const next = new Set(prev);
      paged.forEach((i) => next.add(i.id));
      return next;
    });
  }

  // Sequence-level bulk approval: selected rows map to their prospects; with
  // nothing selected it covers every prospect that has a draft waiting.
  async function handleBulkApprove() {
    if (readOnly) { toast(READ_ONLY_MSG, 'warning'); return; }
    // "All" only when the whole queue is loaded; otherwise a selection is required.
    if (selected.size === 0 && pendingCapped) return;
    const source = selected.size > 0 ? items.filter((i) => selected.has(i.id)) : items;
    const prospectIds = Array.from(new Set(source.map((i) => i.prospect_id)));
    if (prospectIds.length === 0) return;
    const campaignsLabel = campaignBreakdown(source);

    setBulkBusy(true);
    let res: Awaited<ReturnType<typeof previewSequenceApproval>>;
    try {
      res = await previewSequenceApproval(clientId, prospectIds);
    } catch (e) {
      res = { data: null, error: e instanceof Error ? e.message : 'the request failed' };
    } finally {
      setBulkBusy(false);
    }
    if (res.data === null) { toast(`Couldn't check what would be approved: ${res.error}`, 'error'); return; }
    if (res.data.emails === 0) {
      toast('Nothing to approve - these prospects have replied or are no longer active.', 'warning');
      return;
    }
    setApprovalPlan({ prospectIds, preview: res.data, campaignsLabel });
  }

  async function confirmBulkApprove() {
    if (!approvalPlan || approving) return;
    setApproving(true);
    let res: Awaited<ReturnType<typeof approveSequences>>;
    try {
      res = await approveSequences(clientId, approvalPlan.prospectIds);
    } catch (e) {
      res = { data: null, error: e instanceof Error ? e.message : 'the request failed' };
    } finally {
      setApproving(false);
      setApprovalPlan(null);
    }
    if (res.data === null) {
      toast(`Couldn't approve ${approvalPlan.preview.emails} email${approvalPlan.preview.emails === 1 ? '' : 's'}${approvalPlan.campaignsLabel ? ` in ${approvalPlan.campaignsLabel}` : ''}: ${res.error}. Nothing was approved - try again.`, 'error');
      return;
    }
    setSelected(new Set());
    const { emails_approved: e, prospects: p } = res.data;
    toast(`${e} email${e === 1 ? '' : 's'} approved across ${p} prospect${p === 1 ? '' : 's'}`);
  }

  const pagBtnCls = btn('secondary', 'md');

  return (
    <div style={FONT} className="flex flex-col gap-6 content">

      {/* Header */}
      <header className="page-header flex items-start justify-between gap-4">
        <div>
          <h1 className="m-0 text-[26px] flex items-center gap-2 font-extrabold tracking-tight text-(--ad-ink)">
            <ClipboardCheck size={24} strokeWidth={2} className="text-(--ad-green)" aria-hidden />
            Approvals
          </h1>
          <p className="m-0 mt-1 text-[13px] text-(--ad-ink-soft)">
            Nothing sends until you approve it. Review each draft, edit if needed, then approve or reject.
          </p>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <HelpButton content={HELP} />
          <RefreshButton
            onRefresh={handleRefresh}
            isFetching={isFetching}
            dataUpdatedAt={dataUpdatedAt}
            className={btn('secondary', 'lg')}
          />
        </div>
      </header>

      <SendingLine clientId={clientId} client={client} settingsHref={readOnly ? null : `${basePath}/settings`} />

      {/* Stat tiles */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        <StatTile
          icon={Clock}
          iconColor="var(--ad-green)"
          label="Awaiting Review"
          value={stats.pending}
          sub={stats.pending > 0 ? 'needs your decision' : 'queue is clear'}
          subColor={stats.pending > 0 ? 'var(--ad-green)' : 'var(--ad-ink-soft)'}
        />
        <StatTile
          icon={CheckCircle2}
          iconColor="var(--ad-green)"
          label="Approved today"
          value={stats.approvedToday}
          sub="includes any already sent"
          subColor="var(--ad-ink-soft)"
        />
        <StatTile
          icon={Send}
          iconColor="var(--ad-green)"
          label="Sent Today"
          value={stats.sentToday}
          sub="emails delivered"
          subColor="color-mix(in srgb, var(--ad-on-accent) 55%, transparent)"
          accent
        />
        <StatTile
          icon={Ban}
          iconColor="var(--ad-ink)"
          label="Rejected today"
          value={stats.rejectedToday}
          sub={rejectedTotalsLine(stats)}
          subColor="var(--ad-ink-soft)"
          hint={REJECTED_TOTALS_HINT}
        />
      </div>

      {error && (
        <div className="rounded-xl border border-(--ad-ink)/20 bg-(--ad-surface-2) px-4 py-3 text-[13px] text-(--ad-ink)">
          {describeApprovalsLoadError(error)}
        </div>
      )}

      {/* Drafts whose sign-off is missing the sender's name: caught here before anyone approves them. */}
      {!loading && approvedQueue && signOffMissingLine(approvedQueue.counts.signOffMissingName) && (
        <p
          role="status"
          data-testid="sign-off-missing"
          className="m-0 flex items-start gap-2 rounded-xl border border-(--ad-line) bg-(--ad-surface-2) px-4 py-3 text-[13px] leading-relaxed text-(--ad-ink)"
        >
          <AlertCircle size={15} strokeWidth={2} className="mt-0.5 shrink-0 text-(--ad-green)" aria-hidden />
          <span>{signOffMissingLine(approvedQueue.counts.signOffMissingName)}</span>
        </p>
      )}

      {/* Follow-ups switch, above the tabs so it is visible whichever tab is open. */}
      {!loading && followUps && (
        <div
          role="status"
          data-testid="follow-up-bar"
          className={`flex flex-col gap-2.5 rounded-xl border px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between ${
            followUps.on ? 'border-(--ad-green-line) bg-(--ad-green-tint)/40' : 'border-(--ad-line) bg-(--ad-surface)'
          }`}
        >
          <p className="m-0 flex items-start gap-2 text-[13px] leading-relaxed text-(--ad-ink)">
            <Layers size={15} strokeWidth={2} className="mt-0.5 shrink-0 text-(--ad-green)" aria-hidden />
            <span>{followUps.text}</span>
          </p>
          {!readOnly && (
            <button
              onClick={() => switchFollowUps(followUps.action === 'on')}
              disabled={switchingFollowUps}
              className={`${btn(followUps.action === 'on' ? 'primary' : 'secondary', 'md')} shrink-0`}
            >
              {switchingFollowUps ? 'Saving…' : followUps.actionLabel}
            </button>
          )}
        </div>
      )}

      {/* Approved summary - sendable and blocked are never lumped together */}
      {approvedQueue && (sendableCount > 0 || blockedCount > 0) && (
        <p className="m-0 text-[13px] font-semibold text-(--ad-ink)" data-testid="approved-summary">
          Approved: {sendableCount} sendable, {blockedCount} blocked
        </p>
      )}

      {/* Tabs */}
      {!loading && (
        <div role="tablist" className="flex flex-wrap gap-1.5">
          {([
            ['pending', `Pending (${totalPending})`],
            ['approved', `Approved (${approvedCount})`],
            ['blocked', `Blocked (${blockedCount})`],
          ] as const).map(([key, label]) => (
            <button
              key={key}
              role="tab"
              aria-selected={tab === key}
              onClick={() => switchTab(key)}
              className={`cursor-pointer rounded-full border px-3.5 py-1.5 text-[12.5px] font-semibold transition-colors ${
                tab === key
                  ? key === 'blocked' ? 'border-(--ad-ink) bg-(--ad-ink) text-(--ad-on-accent)' : 'border-(--ad-green) bg-(--ad-green) text-(--ad-on-accent)'
                  : 'border-(--ad-line) bg-(--ad-surface) text-(--ad-ink-soft) hover:bg-(--ad-surface-2)'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      )}

      {tab === 'approved' && (
        <p className="m-0 text-[12.5px] leading-relaxed text-(--ad-ink-soft)" data-testid="approved-explainer">
          Approved emails waiting to go out, soonest first. Open one to check or correct it: saving keeps it approved and in its place.
          You can also move it back to Pending or cancel it, until it shows <strong className="text-(--ad-ink)">Sending now</strong>.
        </p>
      )}

      {tab === 'blocked' && blockedCount > 0 && (
        <div className="flex flex-col gap-1.5" data-testid="blocked-breakdown">
          <p className="m-0 text-[12.5px] text-(--ad-ink-soft)">
            These drafts are approved but won't send until the reason shown is cleared. You can reject any you don't want to keep.
            {' '}Blocked is different from Pending: Pending drafts are waiting for your approval, Blocked ones are approved but held back.
          </p>
          {blockedLines.length > 0 && (
            <ul className="m-0 flex list-none flex-col gap-0.5 p-0 text-[12.5px] text-(--ad-ink)">
              {blockedLines.map((l) => (
                <li key={l.reason}><span className="font-semibold tabular-nums">{l.count}</span> · {l.text}</li>
              ))}
            </ul>
          )}
        </div>
      )}

      {/* Sort + type filter */}
      {!loading && tab !== 'approved' && (isPendingTab ? items.length : tabTotal) > 0 && (
        <div className="flex flex-wrap items-center gap-2.5 md:flex-nowrap rounded-xl border border-(--ad-line) bg-(--ad-surface) p-2.5">
          <FilterSelect
            label="Type"
            className="grow-2"
            ariaLabel="Filter by email type"
            value={typeFilter}
            onChange={(v) => changeTypeFilter(v as ApprovalTypeFilter)}
            options={TYPE_FILTER_OPTIONS.map((o) => ({ value: o.value, label: o.value === 'all' ? 'All' : o.label }))}
          />
          <FilterSelect
            label="Sort"
            className="grow-3"
            ariaLabel="Sort drafts"
            value={isPendingTab ? sort : queueSort}
            onChange={(v) => (isPendingTab ? changeSort(v as ApprovalSort) : changeQueueSort(v as ApprovedQueueSort))}
            options={isPendingTab ? APPROVAL_SORT_OPTIONS : QUEUE_SORT_OPTIONS}
          />
          {(typeFilter !== 'all' || !sortIsDefault) && (
            <button
              onClick={() => {
                changeTypeFilter('all');
                if (isPendingTab) changeSort(DEFAULT_APPROVAL_SORT); else changeQueueSort(DEFAULT_QUEUE_SORT);
              }}
              className="cursor-pointer rounded-md border-0 bg-transparent px-2 py-1.5 text-[12.5px] font-semibold text-(--ad-ink-soft) underline-offset-2 transition-colors hover:text-(--ad-ink) hover:underline"
            >
              Reset
            </button>
          )}
        </div>
      )}

      {/* Table / Cards */}
      {tab === 'approved' && !loading ? (
        <SendQueue
          clientId={clientId}
          client={client}
          readOnly={readOnly}
          readOnlyMessage={READ_ONLY_MSG}
          toast={toast}
          compact
        />
      ) : loading || !queueReady ? (
        <SkeletonTable rows={PAGE_SIZE} cols={5} />
      ) : rowCount === 0 ? (
        <div className="flex flex-col items-center gap-1 rounded-2xl border border-dashed border-(--ad-line) bg-(--ad-surface) p-10 text-center">
          <strong className="text-[15px] font-semibold text-(--ad-ink)">
            {(isPendingTab ? items.length : tabTotal) > 0 ? 'No drafts match this filter.' : isPendingTab ? "Queue's clear." : tab === 'approved' ? 'Nothing approved and waiting.' : 'Nothing blocked.'}
          </strong>
          <span className="text-[13px] text-(--ad-ink-soft)">
            {(isPendingTab ? items.length : tabTotal) > 0 ? 'Choose "All types" to see everything on this tab.' : isPendingTab
              ? 'No drafts waiting for review. New ones appear here as we write them for your prospects.'
              : tab === 'approved'
                ? 'Approved drafts that are ready or scheduled to send show up here.'
                : 'No approved drafts are being held back.'}
          </span>
        </div>
      ) : (
        <>
          {/* Selection bar */}
          <div className="rounded-lg border border-(--ad-line) bg-(--ad-surface) px-4 py-3">
          <div className="flex items-center justify-between gap-3">
            {isPendingTab ? (
              <label
                className={`flex items-center gap-2 text-[12.5px] font-semibold text-(--ad-ink-soft) ${pendingCapped ? 'cursor-not-allowed opacity-50' : 'cursor-pointer'}`}
                title={pendingCapped ? `Only ${items.length} of ${totalPending} pending drafts are loaded, so select-all is off. Tick rows individually, or work through the queue to bring it under the limit.` : undefined}
              >
                <input type="checkbox" checked={allSelected} onChange={toggleAll} disabled={pendingCapped} className="accent-(--ad-green)" />
                Select all
              </label>
            ) : <span />}
            <div className="flex flex-wrap items-center justify-end gap-2">
              {isPendingTab && (selected.size > 0 || pendingCapped) && (
                <span className="text-[12.5px] text-(--ad-ink-soft)">
                  {pendingCapped ? `${selected.size} of ${totalPending} selected (${items.length} loaded)` : `${selected.size} selected`}
                </span>
              )}
              {isPendingTab && (
              <button
                onClick={handleBulkApprove}
                disabled={bulkBusy || approving || approveBlockedReason !== null}
                aria-describedby={approveBlockedReason ? 'bulk-approve-blocked' : undefined}
                className={btn('primary', 'md')}
              >
                {bulkBusy ? 'Checking…' : selected.size > 0 ? 'Approve selected sequences' : 'Approve all pending'}
              </button>
              )}
              {isPendingTab && selected.size > 0 && (
                <button
                  onClick={askBulkReject}
                  disabled={bulkBusy || rejecting}
                  className={btn('danger', 'md')}
                >
                  Reject selected
                </button>
              )}
            </div>
          </div>
          {/* Said out loud, not only on hover: a greyed-out Approve next to an active Reject is
              how a whole batch got rejected instead of approved. */}
          {isPendingTab && approveBlockedReason && (
            <p
              id="bulk-approve-blocked"
              role="status"
              className="m-0 mt-2 flex items-start gap-1.5 text-[12.5px] font-semibold leading-snug text-(--ad-ink)"
            >
              <AlertCircle size={14} strokeWidth={2} className="mt-px shrink-0 text-(--ad-green)" aria-hidden />
              <span>
                {approveBlockedReason.text}
                {approveBlockedReason.kind === 'gmail' && !readOnly && (
                  <> <Link to={`${basePath}/settings`} className="text-(--ad-green) underline underline-offset-2">Open Settings</Link></>
                )}
              </span>
            </p>
          )}
          <p className="m-0 mt-2 text-[12px] leading-relaxed text-(--ad-ink-soft)">{APPROVAL_EXPLAINER}</p>
          {hasEuDrafts && (
            <p className="m-0 mt-1.5 text-[12px] leading-relaxed text-(--ad-ink-soft)">{EU_RECIPIENT_NOTE}</p>
          )}
          </div>

          {/* Desktop table */}
          <div className="atbl hidden md:block">
            <table className="table-fixed">
              <colgroup>
                <col className="w-9" />
                <col className="w-[30%]" />
                <col className="w-[40%]" />
                <col className="w-[30%]" />
              </colgroup>
              <thead>
                <tr>
                  <th className="w-9" />
                  {['Prospect', 'Subject', ''].map((h, i) => (
                    <th key={i}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {paged.map((item) => (
                  <tr
                    key={item.id}
                    data-testid="approval-row"
                    onClick={isPendingTab ? () => setEditItem(item) : undefined}
                    className={isPendingTab ? 'cursor-pointer' : undefined}
                  >
                    <td className="px-3" onClick={(e) => e.stopPropagation()}>
                      {isPendingTab && <input type="checkbox" checked={selected.has(item.id)} onChange={() => toggleOne(item.id)} className="accent-(--ad-green)" />}
                    </td>
                    <td className="min-w-0">
                      <div className="line-clamp-2 font-semibold text-(--ad-ink)" title={item.prospect?.business_name ?? undefined}>
                        {item.prospect?.business_name ?? 'Unknown'}
                      </div>
                      {(item.prospect?.contact_name || item.prospect?.location) && (
                        <div className="mt-0.5 truncate text-[11px] text-(--ad-ink-soft)">
                          {[item.prospect?.contact_name, item.prospect?.location].filter(Boolean).join(' · ')}
                        </div>
                      )}
                    </td>
                    <td className="min-w-0 text-(--ad-ink-soft)">
                      <div className="line-clamp-2" title={item.subject ?? undefined}>
                        {item.subject ?? <span className="italic text-(--ad-ink-ghost)">No subject</span>}
                      </div>
                      <div className="mt-1 flex flex-wrap items-center gap-1">
                        {item.message_type !== 'initial' && (
                          <span className="atbl-pill" style={{ background: 'var(--ad-green-tint)', color: 'var(--ad-green)' }}>
                            {approvalTypeLabel(item.message_type)}
                          </span>
                        )}
                        <AnglePill angle={item.angle} />
                      </div>
                      <BlockBadge reason={item.block_reason} campaignStatus={item.campaign_status} className="mt-1" />
                      {item.sign_off_missing_name && <SignOffWarning className="mt-1" />}
                      {isAdmin && <HeldBadge row={schedule.get(item.id)} settingsPath={readOnly ? null : `${basePath}/settings`} className="mt-1" />}
                    </td>
                    <td className="px-3" onClick={(e) => e.stopPropagation()}>
                      <div className="flex flex-nowrap items-center justify-end gap-1.5">
                        {isPendingTab && (<>
                        <button
                          onClick={() => doApprove(item.id)}
                          disabled={needsGmail(item)}
                          title={needsGmail(item) ? GMAIL_REQUIRED_TITLE : undefined}
                          className={btn('primary', 'md')}
                        >
                          Approve
                        </button>
                        <button
                          onClick={() => startEdit(item)}
                          className={btn('secondary', 'md')}
                        >
                          Edit
                        </button>
                        </>)}
                        <button
                          onClick={() => askReject([item.id])}
                          className={btn('danger', 'md')}
                        >
                          Reject
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Mobile cards */}
          <div className="md:hidden flex flex-col gap-3">
            {paged.map((item) => (
              <div key={item.id} data-testid="approval-row" className="rounded-xl border border-(--ad-line) bg-(--ad-surface) p-4">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-start gap-2 min-w-0">
                    {isPendingTab && (
                      <input
                        type="checkbox"
                        checked={selected.has(item.id)}
                        onChange={() => toggleOne(item.id)}
                        className="mt-1 accent-(--ad-green) shrink-0"
                      />
                    )}
                    <div className="min-w-0">
                      <div className="font-semibold text-(--ad-ink) truncate">{item.prospect?.business_name ?? 'Unknown'}</div>
                      {item.prospect?.contact_name && (
                        <div className="mt-0.5 truncate text-[11px] text-(--ad-ink-soft)">{item.prospect.contact_name}</div>
                      )}
                      <ProspectMeta item={item} className="mt-0.5" />
                    </div>
                  </div>
                  <span className="flex shrink-0 flex-col items-end gap-1">
                    <span className="inline-flex items-center whitespace-nowrap rounded-full bg-(--ad-green-tint) px-2.5 py-1 text-[11px] font-semibold uppercase tracking-[.04em] text-(--ad-green)">
                      {approvalTypeLabel(item.message_type)}
                    </span>
                    <AnglePill angle={item.angle} />
                  </span>
                </div>
                {item.subject && (
                  <div className="mt-1.5 truncate text-[12px] text-(--ad-ink-soft)">{item.subject}</div>
                )}
                <BlockBadge reason={item.block_reason} campaignStatus={item.campaign_status} className="mt-1.5" />
                {item.sign_off_missing_name && <SignOffWarning className="mt-1.5" />}
                {isAdmin && <HeldBadge row={schedule.get(item.id)} settingsPath={readOnly ? null : `${basePath}/settings`} className="mt-1.5" />}
                <div className="mt-3 flex items-center gap-2 border-t border-(--ad-surface-2) pt-3">
                  {isPendingTab && (<>
                  <button
                    onClick={() => doApprove(item.id)}
                    disabled={needsGmail(item)}
                    title={needsGmail(item) ? GMAIL_REQUIRED_TITLE : undefined}
                    className={`${btn('primary', 'md')} flex-1`}
                  >
                    Approve
                  </button>
                  <button
                    onClick={() => startEdit(item)}
                    className={`${btn('secondary', 'md')} flex-1`}
                  >
                    Edit
                  </button>
                  </>)}
                  <button
                    onClick={() => askReject([item.id])}
                    className={`${btn('danger', 'md')} flex-1`}
                  >
                    Reject
                  </button>
                </div>
              </div>
            ))}
          </div>

          {/* Shared pagination */}
          {totalPages > 1 && (
            <div className="flex items-center justify-between rounded-lg border border-(--ad-line) bg-(--ad-surface) px-4 py-3 text-[12.5px] text-(--ad-ink-soft)">
              <span>Page {safePage} of {totalPages}</span>
              <div className="flex gap-2">
                <button
                  onClick={() => setPage(safePage - 1)}
                  disabled={safePage <= 1}
                  className={pagBtnCls}
                >
                  Previous
                </button>
                <button
                  onClick={() => setPage(safePage + 1)}
                  disabled={safePage >= totalPages}
                  className={pagBtnCls}
                >
                  Next
                </button>
              </div>
            </div>
          )}
        </>
      )}

      <AnimatePresence>
        {choiceItem && (
          <EditChoice
            key="edit-choice"
            businessName={choiceItem.prospect?.business_name ?? null}
            onClose={() => setChoiceItem(null)}
            onEditThis={() => { setEditItem(choiceItem); setChoiceItem(null); }}
            onEditStyle={() => openStyle(choiceItem)}
          />
        )}
      </AnimatePresence>

      <AnimatePresence>
        {editItem && (
          <EditModal
            key="edit-modal"
            item={editItem}
            schedule={schedule}
            timeZone={timeZone}
            blockedByGmail={needsGmail(editItem)}
            settingsPath={readOnly ? null : `${basePath}/settings`}
            onClose={() => setEditItem(null)}
            onSave={handleSaveDraft}
            onApprove={(id, body, subject) => {
              // Read-only: warn and leave the modal (and its edits) open.
              if (readOnly) { toast(READ_ONLY_MSG, 'warning'); return; }
              doApprove(id, body, subject);
              setEditItem(null);
            }}
          />
        )}
      </AnimatePresence>

      <AnimatePresence>
        {rejectIds && (
          <ConfirmDialog
            key="reject-confirm"
            title={rejectIds.length === 1 ? 'Reject this draft?' : `Reject ${rejectIds.length} pending drafts?`}
            confirmLabel="Reject"
            cancelLabel="Keep"
            danger
            busy={rejecting}
            onConfirm={confirmReject}
            onCancel={() => setRejectPlan(null)}
          >
            <p className="m-0 mb-2 font-semibold text-(--ad-ink)">
              {rejectIds.length} draft{rejectIds.length === 1 ? '' : 's'}{rejectPlan?.campaignsLabel ? ` in ${rejectPlan.campaignsLabel}` : ''}
            </p>
            {rejectIds.length === 1 ? 'It' : 'They'} won't be sent, and any follow-ups still planned for {rejectIds.length === 1 ? 'that prospect' : 'those prospects'} are cancelled too. This can't be undone.
          </ConfirmDialog>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {approvalPlan && (
          <ConfirmDialog
            key="bulk-approve"
            title={`Approve ${approvalPlan.preview.emails} email${approvalPlan.preview.emails === 1 ? '' : 's'} across ${approvalPlan.preview.prospects} prospect${approvalPlan.preview.prospects === 1 ? '' : 's'}?`}
            confirmLabel="Approve"
            busy={approving}
            onConfirm={confirmBulkApprove}
            onCancel={() => setApprovalPlan(null)}
          >
            {approvalPlan.campaignsLabel && <p className="m-0 mb-2 font-semibold text-(--ad-ink)">Campaign: {approvalPlan.campaignsLabel}</p>}
            <ul className="m-0 mb-3 list-none p-0">
              {APPROVAL_STEP_ORDER.filter((k) => (approvalPlan.preview.by_step[k] ?? 0) > 0).map((k) => (
                <li key={k} className="flex justify-between border-b border-(--ad-surface-2) py-1 last:border-0">
                  <span>{approvalTypeLabel(k)}</span>
                  <span className="font-semibold text-(--ad-ink)">{approvalPlan.preview.by_step[k]}</span>
                </li>
              ))}
            </ul>
            {APPROVAL_EXPLAINER}
          </ConfirmDialog>
        )}
      </AnimatePresence>

      <ToastHost toasts={toasts} onDismiss={dismiss} />
    </div>
  );
}

function ProspectMeta({ item, className = '' }: { item: ClientMessageItem; className?: string }) {
  const location = item.prospect?.location;
  const phone    = item.prospect?.phone;
  if (!location && !phone) return null;
  return (
    <div className={`flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-(--ad-ink-soft) ${className}`}>
      {location && <span>{location}</span>}
      {location && phone && <span className="text-(--ad-ink-ghost)">·</span>}
      {phone && <span className="font-mono">{formatPhone(phone)}</span>}
    </div>
  );
}

function StatTile({
  icon: Icon,
  iconColor,
  label,
  value,
  sub,
  subColor,
  hint,
  accent,
}: {
  icon: React.ElementType;
  iconColor: string;
  label: string;
  value: number;
  sub: string;
  subColor: string;
  /** Hover text explaining the sub-line. */
  hint?: string;
  accent?: boolean;
}) {
  const bg   = accent ? 'var(--ad-green)' : 'var(--ad-surface)';
  const bdr  = accent ? 'var(--ad-green)' : 'var(--ad-line)';
  const inkC = accent ? 'var(--ad-on-accent)' : 'var(--ad-ink)';
  const lblC = accent ? 'color-mix(in srgb, var(--ad-on-accent) 65%, transparent)' : 'var(--ad-ink-soft)';
  const icnC = accent ? 'color-mix(in srgb, var(--ad-on-accent) 70%, transparent)' : iconColor;

  return (
    <div
      style={{ background: bg, borderColor: bdr }}
      className="flex flex-col rounded-lg border px-5 py-[18px] gap-0"
    >
      <div className="flex items-center gap-[5px] mb-[10px]">
        <Icon size={13} strokeWidth={2} style={{ color: icnC, flexShrink: 0 }} />
        <span
          style={{ color: lblC }}
          className="text-[11px] font-semibold uppercase tracking-[.08em] leading-none"
        >
          {label}
        </span>
      </div>

      <span
        style={{ color: inkC }}
        className="text-[30px] font-extrabold leading-none tracking-[-0.04em] tabular-nums mb-[7px]"
      >
        {value}
      </span>

      <span
        style={{ color: subColor }}
        className="text-[11px] font-semibold leading-snug"
        title={hint}
      >
        {sub}
      </span>
    </div>
  );
}

function EditModal({
  item,
  schedule,
  timeZone,
  blockedByGmail,
  settingsPath,
  onClose,
  onSave,
  onApprove,
}: {
  item: ClientMessageItem;
  schedule: ScheduleMap;
  timeZone: string;
  blockedByGmail: boolean;
  /** null in view-as-client, which has no Settings page to link to. */
  settingsPath: string | null;
  onClose: () => void;
  onSave: (id: string, body?: string, subject?: string) => Promise<void>;
  onApprove: (id: string, body?: string, subject?: string) => void;
}) {
  const [draft, setDraft] = useState(item.body);
  const [subjectDraft, setSubjectDraft] = useState(item.subject ?? '');
  const [saving, setSaving] = useState(false);
  const bodyDirty    = draft.trim() !== item.body.trim();
  const subjectDirty = subjectDraft.trim() !== (item.subject ?? '').trim();
  const dirty = bodyDirty || subjectDirty;
  const requestClose = () => { if (confirmDiscard(dirty)) onClose(); };

  async function handleSave() {
    setSaving(true);
    try { await onSave(item.id, bodyDirty ? draft : undefined, subjectDirty ? subjectDraft : undefined); }
    finally { setSaving(false); }
  }

  return (
    <motion.div
      className="fixed inset-0 z-50 flex flex-col md:items-center md:justify-center md:bg-[rgba(14,8,34,0.45)] md:p-6"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.15 }}
      {...useOverlayClose(requestClose, { escape: true })}
    >
      <motion.div
        style={FONT}
        role="dialog"
        aria-modal="true"
        aria-label="Review draft"
        className="modal-card flex w-full flex-col bg-(--ad-surface) overflow-hidden h-full md:h-auto md:max-h-[calc(100vh-48px)] md:max-w-[600px] md:rounded-md md:border md:border-(--ad-line)"
        initial={{ y: '100%' }}
        animate={{ y: 0 }}
        exit={{ y: '100%' }}
        transition={{ type: 'spring', damping: 30, stiffness: 300 }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex shrink-0 items-start justify-between gap-4 border-b border-(--ad-line) px-5 py-4">
          <div>
            <h2 className="m-0 text-[18px] font-semibold text-(--ad-ink)">Review draft</h2>
            <p className="m-0 mt-0.5 text-[12px] text-(--ad-ink-soft)">
              {item.prospect?.business_name ?? 'Unknown'}
              <span className="mx-1.5 text-(--ad-ink-ghost)">·</span>
              {approvalTypeLabel(item.message_type)}
            </p>
          </div>
          <ModalClose onClick={requestClose} />
        </div>

        {/* Scrollable content */}
        <div className="modal-scroll flex-1 overflow-y-auto px-5 py-5 flex flex-col gap-4">
          {item.subject !== null && (
            <div>
              <div className="mb-1.5 block text-[13px] font-semibold text-(--ad-ink)">Subject</div>
              <input
                value={subjectDraft}
                onChange={(e) => setSubjectDraft(e.target.value)}
                style={{ ...FONT, boxShadow: '0 0 0 3px rgba(116, 18, 239, 0.14)' }}
                className="w-full rounded-xl border border-(--ad-green) bg-(--ad-surface) px-3.5 py-2.5 text-[13px] font-semibold text-(--ad-ink) outline-none"
              />
            </div>
          )}
          <div>
            <div className="mb-1.5 block text-[13px] font-semibold text-(--ad-ink)">Message body</div>
            <textarea
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              rows={Math.max(6, draft.split('\n').length + 1)}
              style={{ ...FONT, boxShadow: '0 0 0 3px rgba(116, 18, 239, 0.14)' }}
              className="w-full resize-y rounded-xl border border-(--ad-green) bg-(--ad-surface) px-4 py-3 text-[13px] leading-relaxed text-(--ad-ink) outline-none"
            />
          </div>
          <dl className="m-0 grid grid-cols-2 gap-x-4 gap-y-3 rounded-xl border border-(--ad-line) bg-(--ad-surface-2) px-3.5 py-3 text-[12px] text-(--ad-ink-soft)">
            <Detail label="Prospect" value={[item.prospect?.category, item.prospect?.location].filter(Boolean).join(' · ')} />
            <Detail label="Phone" value={item.prospect?.phone ? formatPhone(item.prospect.phone) : null} />
            <Detail label="Scheduled send">
              <ScheduledCell schedule={schedule} id={item.id} tz={timeZone} now={new Date()} />
            </Detail>
            <Detail label="Waiting since" value={formatPendingSince(pendingSinceOf(item, schedule), timeZone)} />
            <ObservationDetails observation={item.observation} sourceUrl={item.observation_source_url} Detail={Detail} />
          </dl>
          {blockedByGmail && (
            <div className="rounded-xl border border-(--ad-green-line) bg-(--ad-green-tint) px-3.5 py-2.5 text-[12px] text-(--ad-green-hover)">
              {settingsPath
                ? <Link to={settingsPath} className="font-semibold underline">Connect your Gmail</Link>
                : <strong className="font-semibold">Connect your Gmail</strong>} in Settings before approving - that's what actually sends this.
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="shrink-0 border-t border-(--ad-line) px-5 py-4 flex justify-end gap-2.5">
          <button onClick={onClose} className={btn('secondary', 'lg')}>
            Cancel
          </button>
          <button
            onClick={handleSave}
            disabled={!dirty || saving}
            title={dirty ? undefined : 'Change the subject or message to save a draft'}
            className={`cursor-pointer rounded-xl border px-4 py-2 text-[13px] font-semibold transition-colors disabled:cursor-not-allowed ${
              dirty
                ? 'border-(--ad-green) bg-(--ad-green-tint) text-(--ad-green-hover) hover:bg-(--ad-green-line)'
                : 'border-(--ad-line-mid) bg-transparent text-(--ad-ink-soft)'
            }`}
          >
            {saving ? 'Saving…' : 'Save draft'}
          </button>
          <button
            onClick={() => onApprove(item.id, bodyDirty ? draft : undefined, subjectDirty ? subjectDraft : undefined)}
            disabled={blockedByGmail || saving}
            title={blockedByGmail ? GMAIL_REQUIRED_TITLE : undefined}
            className={btn('primary', 'lg')}
          >
            {dirty ? 'Save & approve' : 'Approve'}
          </button>
        </div>
      </motion.div>
    </motion.div>
  );
}
