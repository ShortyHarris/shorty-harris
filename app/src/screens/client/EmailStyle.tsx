// Email style page (docs/EMAIL_STYLE_UI_PLAN.md, mockup docs/email-style-mockup.html).
// Full screen like the Campaign Wizard. The client sees a real email written for one of their
// prospects, types what to change (or pastes an email they like), and the AI rewrites it.
// Nothing is saved until they press "Use this style" (save_email_style); the AI never saves.

import { forwardRef, useCallback, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { motion, useReducedMotion } from 'framer-motion';
import type { SupabaseClient } from '@supabase/supabase-js';
import { ArrowUp, Check, ChevronDown, History, Sparkles } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { Button } from '../../components/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '../../components/ui/popover';
import { AITextLoading } from '../../components/ui/ai-text-loading';
import { NextButton, Orb, Rise, Title, WizardFrame } from '../../components/wizard/WizardParts';
import { cn } from '../../lib/utils';
import {
  activateEmailStyle, fetchEmailStyle, resetEmailStyle, runStyleAi, saveEmailStyle, type EmailStyleState,
} from '../../hooks/useEmailStyle';
import {
  changedParagraphs, initialOf, paragraphs, sameStyle, styleErrorMessage, suggestions, summaryParts,
  type SampleKind, type SampleProspect, type StyleFields, type StyleSample, type StyleSummary,
} from '../../lib/emailStyle';

interface Snapshot { style: StyleFields; summary: StyleSummary; sample: StyleSample | null; prospect: SampleProspect | null; kind: SampleKind }
type Phase = { kind: 'loading' } | { kind: 'ready' } | { kind: 'saved' } | { kind: 'error'; message: string };
type Busy = null | 'change' | 'sample';
type Pending = null | { kind: 'exit' } | { kind: 'version'; id: string; label: string } | { kind: 'reset' };

const WORKING_LINES = ['Reading what you asked for…', 'Rewriting your email…', 'Checking it follows your style…'];
const SAMPLE_LINES = ['Picking one of your prospects…', 'Writing your email…', 'Checking it follows your style…'];

export function EmailStyle({ clientId, client = supabase, basePath = '/app' }: {
  clientId: string; client?: SupabaseClient; basePath?: string;
}) {
  const navigate = useNavigate();
  // Opened from Approvals > Edit: start on that draft's prospect and kind of email, and go back there.
  const [params] = useSearchParams();
  const fromApprovals = params.get('from') === 'approvals';
  const startProspect = params.get('prospect') || undefined;
  const startKind: SampleKind = params.get('kind') === 'follow_up' ? 'follow_up' : 'initial';
  const backTo = fromApprovals ? `${basePath}/approvals` : `${basePath}/targeting`;
  const backLabel = fromApprovals ? 'Back to Approvals' : 'Back to Targeting profile';
  const [phase, setPhase] = useState<Phase>({ kind: 'loading' });
  const [saved, setSaved] = useState<EmailStyleState | null>(null);
  const [baseline, setBaseline] = useState<StyleFields | null>(null);
  const [cur, setCur] = useState<Snapshot | null>(null);
  const [history, setHistory] = useState<Snapshot[]>([]);
  const [seen, setSeen] = useState<string[]>([]);
  const [busy, setBusy] = useState<Busy>(null);
  const [said, setSaid] = useState<string | null>(null);
  const [reply, setReply] = useState<{ text: string; error?: boolean } | null>(null);
  const [flash, setFlash] = useState<boolean[]>([]);
  const [saving, setSaving] = useState(false);
  const [pending, setPending] = useState<Pending>(null);
  // Tapping part of the summary line puts a starter sentence in the composer.
  const composerRef = useRef<{ fill: (text: string) => void }>(null);
  const keepEditing = useCallback(() => setPending(null), []);

  const dirty = !!cur && !!baseline && !sameStyle(cur.style, baseline);

  /** Loads the saved style and writes the first sample. */
  const load = useCallback(async () => {
    try {
      const state = await fetchEmailStyle(clientId, client);
      setSaved(state);
      if (!state.canEdit) { setPhase({ kind: 'error', message: "You can look at this client's style, but not change it." }); return; }
      const res = await runStyleAi(clientId, { kind: startKind, prospectId: startProspect }, client);
      if (!res.ok) { setPhase({ kind: 'error', message: styleErrorMessage(res.error) }); return; }
      const d = res.data;
      setCur({ style: d.style, summary: d.summary, sample: d.sample, prospect: d.prospect, kind: startKind });
      setBaseline(d.style);
      setSeen(d.prospect ? [d.prospect.id] : []);
      setPhase({ kind: 'ready' });
    } catch (e) {
      setPhase({ kind: 'error', message: styleErrorMessage((e as Error).message) });
    }
  }, [clientId, client, startKind, startProspect]);

  /** Starts over (after switching versions, or Try again). */
  const start = useCallback(async () => {
    setPhase({ kind: 'loading' });
    setHistory([]); setSaid(null); setReply(null); setFlash([]);
    await load();
  }, [load]);

  useEffect(() => {
    let cancelled = false;
    void Promise.resolve().then(() => { if (!cancelled) void load(); });
    return () => { cancelled = true; };
  }, [load]);

  /** One request to the AI: a change (message), another prospect, or the other kind of email. */
  async function run(opts: { message?: string; kind?: SampleKind; another?: boolean }) {
    if (!cur || busy) return;
    const kind = opts.kind ?? cur.kind;
    setBusy(opts.message ? 'change' : 'sample');
    if (opts.message) { setSaid(opts.message); setReply(null); }
    const res = await runStyleAi(clientId, {
      style: cur.style, message: opts.message, kind,
      prospectId: opts.another ? undefined : cur.prospect?.id,
      excludeIds: opts.another ? seen : undefined,
    }, client);
    setBusy(null);
    if (!res.ok) {
      setReply({ text: styleErrorMessage(res.error), error: true });
      return;
    }
    const d = res.data;
    const next: Snapshot = { style: d.style, summary: d.summary, sample: d.sample, prospect: d.prospect, kind };
    if (opts.message) {
      setHistory((h) => [...h, cur]);
      setReply({ text: d.reply });
    }
    setFlash(opts.message && cur.sample && d.sample ? changedParagraphs(paragraphs(cur.sample.body), paragraphs(d.sample.body)) : []);
    if (d.prospect && !seen.includes(d.prospect.id)) setSeen((s) => [...s, d.prospect!.id]);
    setCur(next);
  }

  // The flash on changed paragraphs fades after a moment.
  useEffect(() => {
    if (!flash.some(Boolean)) return;
    const t = setTimeout(() => setFlash([]), 1400);
    return () => clearTimeout(t);
  }, [flash]);

  function undo() {
    const prev = history[history.length - 1];
    if (!prev || busy) return;
    setHistory((h) => h.slice(0, -1));
    setCur(prev); setSaid(null); setReply(null); setFlash([]);
  }

  async function save(): Promise<boolean> {
    if (!cur) return false;
    setSaving(true);
    const res = await saveEmailStyle(clientId, cur.style, client);
    setSaving(false);
    if (!res.ok) { setReply({ text: styleErrorMessage(res.error), error: true }); return false; }
    setBaseline(cur.style);
    setHistory([]);
    return true;
  }

  async function confirmPending(action: 'save' | 'discard') {
    const p = pending;
    if (!p) return;
    if (p.kind === 'exit') {
      if (action === 'save' && !(await save())) { setPending(null); return; }
      navigate(backTo);
      return;
    }
    setPending(null);
    await applyVersionChange(p);
  }

  async function applyVersionChange(p: Exclude<Pending, null | { kind: 'exit' }>) {
    const res = p.kind === 'reset' ? await resetEmailStyle(clientId, client) : await activateEmailStyle(clientId, p.id, client);
    if (!res.ok) { setReply({ text: styleErrorMessage(res.error), error: true }); return; }
    await start();
  }

  function pickVersion(p: Exclude<Pending, null | { kind: 'exit' }>) {
    if (dirty) setPending(p);
    else void applyVersionChange(p);
  }

  const exit = () => (dirty ? setPending({ kind: 'exit' }) : navigate(backTo));

  const earlier = saved && saved.versions.length > 0 && phase.kind === 'ready' ? (
    <EarlierStyles versions={saved.versions} onPick={(id, label) => pickVersion({ kind: 'version', id, label })} onReset={() => pickVersion({ kind: 'reset' })} />
  ) : null;

  if (phase.kind === 'loading') {
    return (
      <WizardFrame label="Your email style" onExit={() => navigate(backTo)}>
        <div className="flex flex-col items-center py-14 text-center" aria-live="polite">
          <div className="mb-6"><Orb /></div>
          <h1 className="m-0 text-[26px] font-semibold tracking-tight md:text-[30px]">Writing a sample email</h1>
          <AITextLoading texts={SAMPLE_LINES} interval={2600} stopAtEnd className="mt-4 text-[16px] font-medium" />
        </div>
      </WizardFrame>
    );
  }

  if (phase.kind === 'error') {
    return (
      <WizardFrame label="Your email style" onExit={() => navigate(backTo)}>
        <Title sub={phase.message}>We couldn't open your email style</Title>
        <div className="flex gap-2">
          <NextButton onClick={() => void start()}>Try again</NextButton>
          <Button variant="outline" className="h-12 rounded-xl px-6 text-[15px] font-semibold" onClick={() => navigate(backTo)}>Back</Button>
        </div>
      </WizardFrame>
    );
  }

  if (phase.kind === 'saved') {
    return (
      <WizardFrame label="Your email style" onExit={() => navigate(backTo)} exitLabel="Done">
        <Rise className="flex flex-col items-center pt-8 text-center">
          <span className="mb-6 flex h-[72px] w-[72px] items-center justify-center rounded-full bg-primary text-primary-foreground">
            <Check className="h-9 w-9" strokeWidth={2.6} aria-hidden />
          </span>
          <h1 className="m-0 text-[28px] font-semibold tracking-tight md:text-[34px]">Your style is saved</h1>
          <p className="m-0 mt-3 text-[16px] leading-relaxed text-muted-foreground">Every new email we write for you uses it from now on. Emails already waiting for your approval stay as they are.</p>
          <div className="mt-8 flex flex-wrap justify-center gap-2">
            <NextButton onClick={() => navigate(backTo)}>{backLabel}</NextButton>
            <Button variant="outline" className="h-12 rounded-xl px-6 text-[15px] font-semibold" onClick={() => setPhase({ kind: 'ready' })}>Keep editing</Button>
          </div>
        </Rise>
      </WizardFrame>
    );
  }

  if (!cur) return null;

  return (
    <WizardFrame
      label="Your email style"
      eyebrow="Email style"
      onExit={exit}
      actions={earlier}
      footer={(
        <>
          <Button variant="ghost" className="h-10 rounded-full px-4 text-[14px] font-semibold" onClick={undo} disabled={history.length === 0 || !!busy}>Undo</Button>
          <span className="flex items-center gap-3">
            <span className="hidden text-[13px] text-muted-foreground sm:inline" role="status">
              {dirty ? 'Not saved yet' : said ? 'No changes to save' : 'Try a suggestion, or type what you want'}
            </span>
            <NextButton disabled={!dirty || !!busy || saving} onClick={async () => { if (await save()) setPhase({ kind: 'saved' }); }}>
              {saving ? 'Saving…' : 'Use this style'}
            </NextButton>
          </span>
        </>
      )}
    >
      <Title sub="This is a real email we'd send to one of your prospects. Tell us what to change, or paste an email you like, and we'll rewrite it.">
        How should your emails sound?
      </Title>

      <Understood summary={cur.summary} onPick={(prompt) => composerRef.current?.fill(prompt)} />

      <div className="mb-3 mt-6 flex flex-wrap items-center justify-between gap-3">
        <KindSwitch value={cur.kind} disabled={!!busy} onChange={(k) => void run({ kind: k })} />
        {cur.prospect && (
          <span className="text-[14px] text-muted-foreground">
            For <b className="font-semibold text-foreground">{[cur.prospect.business_name, cur.prospect.location].filter(Boolean).join(', ')}</b>
            {' · '}
            <button type="button" className="font-semibold text-foreground underline underline-offset-4 disabled:opacity-50" disabled={!!busy} onClick={() => void run({ another: true })}>Try another</button>
          </span>
        )}
      </div>

      <EmailCard snap={cur} busy={busy} flash={flash} />

      <Conversation said={said} reply={reply} busy={busy === 'change'} />

      <Composer ref={composerRef} disabled={!!busy} chips={suggestions(cur.style, cur.kind)} onSend={(m) => void run({ message: m })} />

      <p className="m-0 mt-3 text-[13px] text-muted-foreground">Nothing changes for your prospects until you press Use this style.</p>

      {pending && (
        <LeaveDialog
          pending={pending}
          saving={saving}
          onKeep={keepEditing}
          onDiscard={() => void confirmPending('discard')}
          onSave={() => void confirmPending('save')}
        />
      )}
    </WizardFrame>
  );
}

// ── What we understood ──────────────────────────────────────────────────────────────────────
function Understood({ summary, onPick }: { summary: StyleSummary; onPick: (prompt: string) => void }) {
  const parts = summaryParts(summary);
  const sig = parts.map((p) => p.text).join('|');
  // The parts that just changed light up for a moment (worked out while rendering, not in an effect).
  const [seenSig, setSeenSig] = useState(sig);
  const [lit, setLit] = useState<string[]>([]);
  if (sig !== seenSig) {
    const before = seenSig.split('|');
    setSeenSig(sig);
    setLit(parts.filter((p) => !before.includes(p.text)).map((p) => p.key));
  }
  useEffect(() => {
    if (lit.length === 0) return;
    const t = setTimeout(() => setLit([]), 1400);
    return () => clearTimeout(t);
  }, [lit]);
  return (
    <p className="m-0 flex items-start gap-2 rounded-xl bg-primary/5 px-4 py-3 text-[14px] leading-relaxed text-foreground" aria-live="polite">
      <Sparkles className="mt-[3px] h-4 w-4 shrink-0 text-primary" aria-hidden />
      <span>
        <span className="font-semibold">What we understood: </span>
        {parts.map((p, i) => (
          <span key={p.key}>
            {i > 0 && ' · '}
            <button type="button" title="Change this" onClick={() => onPick(p.prompt)}
              className={cn('rounded px-0.5 text-left underline decoration-primary/30 underline-offset-4 transition-colors duration-700 hover:decoration-primary',
                lit.includes(p.key) && 'bg-primary/15')}>
              {p.text}
            </button>
          </span>
        ))}
      </span>
    </p>
  );
}

// ── First email / Follow-up ─────────────────────────────────────────────────────────────────
function KindSwitch({ value, disabled, onChange }: { value: SampleKind; disabled: boolean; onChange: (k: SampleKind) => void }) {
  const opts: [SampleKind, string][] = [['initial', 'First email'], ['follow_up', 'Follow-up']];
  return (
    <div className="inline-flex rounded-full bg-muted p-1" role="tablist" aria-label="Which email">
      {opts.map(([k, label]) => (
        <button key={k} type="button" role="tab" aria-selected={value === k} disabled={disabled || value === k}
          onClick={() => onChange(k)}
          className={cn('h-9 rounded-full px-4 text-[14px] font-semibold transition-colors',
            value === k ? 'bg-background text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground disabled:hover:text-muted-foreground')}>
          {label}
        </button>
      ))}
    </div>
  );
}

// ── The email ───────────────────────────────────────────────────────────────────────────────
function EmailCard({ snap, busy, flash }: { snap: Snapshot; busy: Busy; flash: boolean[] }) {
  const sender = snap.summary.signed_by;
  const paras = snap.sample ? paragraphs(snap.sample.body) : [];
  return (
    <article className="relative overflow-hidden rounded-2xl border border-border bg-background shadow-sm" aria-busy={!!busy}>
      <div className={cn('p-5 transition-[filter,opacity] duration-300 md:p-7', busy && 'opacity-40 blur-[3px]')}>
        {snap.sample ? (
          <>
            <div className="mb-4 flex items-center gap-3">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-primary text-[15px] font-semibold text-primary-foreground" aria-hidden>{initialOf(sender)}</span>
              <span className="min-w-0 leading-tight">
                <span className="block truncate text-[15px] font-semibold">{sender.replace(', ', ' · ')}</span>
                <span className="block truncate text-[13px] text-muted-foreground">to {snap.prospect?.business_name ?? 'your prospect'}</span>
              </span>
            </div>
            <h2 className="m-0 mb-4 text-[18px] font-semibold">{snap.sample.subject}</h2>
            <div className="text-[15px] leading-relaxed">
              {paras.map((p, i) => (
                <p key={i} className={cn('m-0 mb-3 whitespace-pre-line rounded-md transition-colors duration-700 last:mb-0', flash[i] && 'bg-primary/10')}>{p}</p>
              ))}
            </div>
            <p className="m-0 mt-5 border-t border-dashed border-border pt-3 text-[12.5px] text-muted-foreground">The footer and unsubscribe link are added automatically.</p>
            {snap.sample.problems.length > 0 && (
              <p className="m-0 mt-3 rounded-lg bg-amber-500/10 px-3 py-2 text-[13px] text-foreground" role="status">
                This sample slipped ({snap.sample.problems.join(', ')}). We check every email before it goes out, so one like this would be held back. Try another, or tell us what to fix.
              </p>
            )}
          </>
        ) : (
          <p className="m-0 py-6 text-center text-[15px] text-muted-foreground">
            We'll show a sample here once we've found your first prospects. You can still tell us how your emails should sound.
          </p>
        )}
      </div>
      {busy && (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-3" aria-live="polite">
          <Orb size={72} />
          <AITextLoading texts={busy === 'change' ? WORKING_LINES : SAMPLE_LINES} interval={2200} stopAtEnd className="text-[15px] font-medium" />
        </div>
      )}
    </article>
  );
}

// ── The last thing they said, and the AI's one-line reply ───────────────────────────────────
function Conversation({ said, reply, busy }: { said: string | null; reply: { text: string; error?: boolean } | null; busy: boolean }) {
  const reduce = useReducedMotion();
  if (!said && !reply) return null;
  const rise = reduce ? {} : { initial: { opacity: 0, y: 8 }, animate: { opacity: 1, y: 0 }, transition: { duration: 0.3, ease: 'easeOut' as const } };
  return (
    <div className="mt-5 flex flex-col gap-2" aria-live="polite">
      {said && (
        <motion.p key={said} {...rise} className="m-0 max-w-[85%] self-end whitespace-pre-line rounded-2xl rounded-br-md bg-primary px-4 py-2.5 text-[14px] text-primary-foreground">
          {said.length > 280 ? `${said.slice(0, 280)}…` : said}
        </motion.p>
      )}
      {reply && !busy && (
        <motion.p key={reply.text} {...rise} className={cn('m-0 flex max-w-[85%] items-start gap-2 self-start text-[14px]', reply.error ? 'text-destructive' : 'text-foreground')}>
          <span className={cn('mt-[7px] h-2 w-2 shrink-0 rounded-full', reply.error ? 'bg-destructive' : 'bg-primary')} aria-hidden />
          {reply.text}
        </motion.p>
      )}
    </div>
  );
}

// ── Composer: suggestion chips above a growing text box and a round send button ────────────

const Composer = forwardRef<{ fill: (text: string) => void }, { disabled: boolean; chips: { label: string; say: string }[]; onSend: (m: string) => void }>(
  function Composer({ disabled, chips, onSend }, ref) {
    const [text, setText] = useState('');
    const box = useRef<HTMLTextAreaElement>(null);
    useImperativeHandle(ref, () => ({
      fill: (t: string) => { setText(t); requestAnimationFrame(() => { const el = box.current; if (el) { el.focus(); el.setSelectionRange(t.length, t.length); } }); },
    }), []);
    useEffect(() => {
      const el = box.current;
      if (!el) return;
      el.style.height = 'auto';
      el.style.height = `${Math.min(el.scrollHeight, 220)}px`;
    }, [text]);
    const send = (m: string) => {
      const t = m.trim();
      if (!t || disabled) return;
      onSend(t);
      setText('');
    };
    return (
      <form className="mt-5 rounded-2xl border border-border bg-background p-3 shadow-sm focus-within:ring-2 focus-within:ring-primary/30"
        onSubmit={(e) => { e.preventDefault(); send(text); }}>
        {chips.length > 0 && (
          <div className="mb-2 flex flex-wrap gap-1.5">
            {chips.map((c) => (
              <button key={c.label} type="button" disabled={disabled} onClick={() => send(c.say)}
                className="inline-flex h-8 items-center gap-1.5 rounded-full border border-border px-3 text-[13px] font-semibold text-foreground transition-colors hover:border-primary hover:bg-primary/5 disabled:opacity-50">
                <Sparkles className="h-3.5 w-3.5 text-primary" aria-hidden />
                {c.label}
              </button>
            ))}
          </div>
        )}
        <div className="flex items-end gap-2">
          <label htmlFor="style-ask" className="sr-only">Tell us what to change</label>
          <textarea id="style-ask" ref={box} rows={1} value={text} maxLength={4000}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); send(text); } }}
            placeholder="Tell us what to change, or paste an email you like…"
            className="min-h-10 flex-1 resize-none bg-transparent px-2 py-2 text-[16px] leading-snug outline-none placeholder:text-muted-foreground" />
          <button type="submit" aria-label="Send" disabled={disabled || !text.trim()}
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-primary text-primary-foreground transition-opacity disabled:opacity-40">
            <ArrowUp className="h-[18px] w-[18px]" strokeWidth={2.4} aria-hidden />
          </button>
        </div>
      </form>
    );
  },
);

// ── Earlier styles menu ─────────────────────────────────────────────────────────────────────
function EarlierStyles({ versions, onPick, onReset }: {
  versions: EmailStyleState['versions']; onPick: (id: string, label: string) => void; onReset: () => void;
}) {
  const [open, setOpen] = useState(false);
  const fmt = (d: string) => new Date(d).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button variant="ghost" className="h-9 rounded-full px-3 text-[13px] font-semibold sm:px-4">
          <History className="h-4 w-4 sm:hidden" aria-hidden />
          <span className="hidden sm:inline">Earlier styles</span>
          <ChevronDown className="h-3.5 w-3.5" aria-hidden />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-72 p-1.5" style={{ fontFamily: "'Plus Jakarta Sans', sans-serif" }}>
        <p className="m-0 px-2.5 pb-1 pt-1.5 text-[12px] font-semibold text-muted-foreground">Saved styles</p>
        {versions.map((v) => (
          <button key={v.id} type="button" disabled={v.is_active}
            onClick={() => { setOpen(false); onPick(v.id, `version ${v.version}`); }}
            className="flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left text-[14px] hover:bg-muted disabled:hover:bg-transparent">
            <span>
              <span className="font-semibold">Version {v.version}</span>
              <span className="text-muted-foreground"> · {fmt(v.created_at)}{v.sender_name ? ` · ${v.sender_name}` : ''}</span>
            </span>
            {v.is_active && <span className="flex items-center gap-1 text-[12px] font-semibold text-primary"><Check className="h-3.5 w-3.5" aria-hidden />In use</span>}
          </button>
        ))}
        <div className="my-1 h-px bg-border" />
        <button type="button" onClick={() => { setOpen(false); onReset(); }}
          className="w-full rounded-lg px-2.5 py-2 text-left text-[14px] hover:bg-muted">
          Go back to our standard emails
        </button>
      </PopoverContent>
    </Popover>
  );
}

// ── Unsaved changes ─────────────────────────────────────────────────────────────────────────
function LeaveDialog({ pending, saving, onKeep, onDiscard, onSave }: {
  pending: Exclude<Pending, null>; saving: boolean; onKeep: () => void; onDiscard: () => void; onSave: () => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    box.current?.querySelector<HTMLButtonElement>('button')?.focus();
    // Escape keeps editing: it never throws the client's changes away.
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onKeep(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onKeep]);
  const exit = pending.kind === 'exit';
  const title = exit ? 'Keep your changes?' : 'Discard your changes?';
  const text = exit
    ? "You changed your style but haven't saved it. Save it so new emails use it, or leave without saving."
    : `Switching to ${pending.kind === 'reset' ? 'our standard emails' : pending.label} drops the changes you haven't saved.`;
  return (
    <div className="fixed inset-0 z-[90] flex items-center justify-center bg-black/40 p-5" onClick={onKeep}>
      <div ref={box} role="alertdialog" aria-modal="true" aria-label={title} onClick={(e) => e.stopPropagation()}
        className="w-full max-w-[440px] rounded-2xl bg-background p-6 shadow-2xl">
        <h2 className="m-0 text-[20px] font-semibold tracking-tight">{title}</h2>
        <p className="m-0 mt-2 text-[15px] leading-relaxed text-muted-foreground">{text}</p>
        <div className="mt-6 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button variant="ghost" className="h-11 rounded-xl px-4 text-[14px] font-semibold" onClick={onKeep} disabled={saving}>Keep editing</Button>
          <Button variant="outline" className="h-11 rounded-xl px-4 text-[14px] font-semibold" onClick={onDiscard} disabled={saving}>{exit ? 'Leave without saving' : 'Discard changes'}</Button>
          {exit && <Button className="h-11 rounded-xl px-5 text-[14px] font-semibold" onClick={onSave} disabled={saving}>{saving ? 'Saving…' : 'Use this style'}</Button>}
        </div>
      </div>
    </div>
  );
}
