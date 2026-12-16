// Shared look of the full-screen AI pages: the Campaign Wizard (screens/client/CampaignWizard.tsx)
// and the Email style page (screens/client/EmailStyle.tsx). Full screen, one centred column,
// big type, a small top bar and a fixed bottom bar.
import { Children } from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import { ThinkingOrb, type OrbState } from 'thinking-orbs';
import { Button } from '../ui/button';
import { BrandMark } from '../BrandLockup';
import { AITextLoading } from '../ui/ai-text-loading';
import { cn } from '../../lib/utils';

const WIZARD_FONT: React.CSSProperties = { fontFamily: "'Plus Jakarta Sans', sans-serif" };
const BRAND = '#7412ef';

/** Top bar (brand mark, page name, extra actions, Save & exit), one centred column, and an
 *  optional bottom bar with progress segments above it. */
export function WizardFrame({ label, eyebrow, progress, actions, onExit, exitLabel = 'Save & exit', children, footer, wide }: {
  label: React.ReactNode; eyebrow?: React.ReactNode; progress?: number[]; actions?: React.ReactNode;
  onExit: () => void; exitLabel?: string; children: React.ReactNode; footer?: React.ReactNode; wide?: boolean;
}) {
  return (
    <div style={WIZARD_FONT} className="fixed inset-0 z-[70] flex flex-col bg-background text-foreground">
      <header className="flex h-16 shrink-0 items-center justify-between gap-3 pl-[max(20px,env(safe-area-inset-left))] pr-[max(20px,env(safe-area-inset-right))] md:px-10">
        <span className="flex items-center gap-2 text-[14px] font-semibold">
          <BrandMark size={22} />
          {label}
        </span>
        <span className="flex items-center gap-1.5">
          {actions}
          <Button variant="outline" className="h-9 rounded-full px-4 text-[13px] font-semibold" onClick={onExit}>{exitLabel}</Button>
        </span>
      </header>
      <main className="flex-1 overflow-y-auto">
        <div className={cn('mx-auto w-full px-6 pb-16 pt-6 md:pt-14', wide ? 'max-w-[880px]' : 'max-w-[600px]')}>
          {eyebrow && <p className="m-0 mb-3 text-[13px] font-semibold text-muted-foreground">{eyebrow}</p>}
          {children}
        </div>
      </main>
      {footer !== undefined && (
        <footer className="shrink-0 bg-background pb-[env(safe-area-inset-bottom)]">
          {progress && (
            <div className="grid gap-1.5" style={{ gridTemplateColumns: `repeat(${progress.length}, minmax(0, 1fr))` }} aria-hidden>
              {progress.map((v, i) => (
                <div key={i} className="h-1 overflow-hidden bg-border">
                  <div className="h-full bg-foreground transition-[width] duration-500 ease-out" style={{ width: `${v * 100}%` }} />
                </div>
              ))}
            </div>
          )}
          {!progress && <div className="h-px bg-border" aria-hidden />}
          <div className="flex min-h-20 items-center justify-between gap-3 py-3 pl-[max(20px,env(safe-area-inset-left))] pr-[max(20px,env(safe-area-inset-right))] md:px-10">
            {footer}
          </div>
        </footer>
      )}
    </div>
  );
}

export function Title({ children, sub }: { children: React.ReactNode; sub?: React.ReactNode }) {
  return (
    <div className="mb-8 md:mb-10">
      <h1 className="m-0 text-[28px] font-semibold leading-[1.15] tracking-tight text-balance md:text-[34px]">{children}</h1>
      {sub && <p className="m-0 mt-3 text-[16px] leading-relaxed text-muted-foreground">{sub}</p>}
    </div>
  );
}

export function NextButton({ children, ...props }: React.ComponentProps<typeof Button>) {
  return <Button className="h-12 rounded-xl px-6 text-[15px] font-semibold" {...props}>{children}</Button>;
}

/** The thinking orb, faded slowly instead of animated when the device asks for reduced motion. */
export function Orb({ state = 'working', size = 104 }: { state?: OrbState; size?: number }) {
  const reduce = useReducedMotion();
  return (
    // With reduced motion on, the orb library draws one still frame; a slow fade keeps the
    // screen from looking frozen while the AI works (opacity only, nothing moves).
    <motion.div initial={{ opacity: 0, scale: 0.9 }}
      animate={reduce ? { opacity: [1, 0.5, 1], scale: 1 } : { opacity: 1, scale: 1 }}
      transition={reduce ? { duration: 1.8, ease: 'easeInOut', repeat: Number.POSITIVE_INFINITY } : { duration: 0.5, ease: 'easeOut' }}
      className="flex items-center justify-center">
      {/* The orb's largest tuned size is 64px; it is scaled up with CSS. */}
      <ThinkingOrb state={state} size={64} color={BRAND} dotSize={1.35} style={{ width: size, height: size }} aria-hidden />
    </motion.div>
  );
}

/** While the AI works: a thinking orb and shimmering text saying what is happening. */
export function Working({ title, lines, orb = 'working' }: { title: string; lines: string[]; orb?: OrbState }) {
  return (
    <div className="flex flex-col items-center py-14 text-center" aria-live="polite">
      <div className="mb-6"><Orb state={orb} /></div>
      <h1 className="m-0 text-[26px] font-semibold tracking-tight md:text-[30px]">{title}</h1>
      <AITextLoading texts={lines} interval={2600} stopAtEnd className="mt-4 text-[16px] font-medium" />
    </div>
  );
}

/** Content arriving after the AI: children fade up one after another (still for reduced motion). */
export function Rise({ children, className, itemClassName, gap = 0.06, ...aria }: { children: React.ReactNode; className?: string; itemClassName?: string; gap?: number; role?: string; 'aria-label'?: string }) {
  const reduce = useReducedMotion();
  if (reduce) return <div className={className} {...aria}>{Children.toArray(children).map((child, i) => <div key={i} className={itemClassName}>{child}</div>)}</div>;
  return (
    <motion.div className={className} {...aria} initial="hidden" animate="show" variants={{ show: { transition: { staggerChildren: gap } } }}>
      {Children.toArray(children).map((child, i) => (
        <motion.div key={i} className={itemClassName} variants={{ hidden: { opacity: 0, y: 10 }, show: { opacity: 1, y: 0, transition: { duration: 0.35, ease: 'easeOut' } } }}>
          {child}
        </motion.div>
      ))}
    </motion.div>
  );
}
