// Approvals > Edit: choose between fixing this one draft and changing how every email sounds
// (the Email style page). Shown where clients already go to change an email, so they find it.
import { motion } from 'framer-motion';
import { ChevronRight, PenLine, Sparkles } from 'lucide-react';
import { useOverlayClose } from '../hooks/useOverlayClose';
import { ModalClose } from './ModalClose';

const FONT: React.CSSProperties = { fontFamily: "'Plus Jakarta Sans', sans-serif" };

export function EditChoice({ businessName, onEditThis, onEditStyle, onClose }: {
  businessName: string | null;
  onEditThis: () => void;
  onEditStyle: () => void;
  onClose: () => void;
}) {
  return (
    <motion.div
      className="fixed inset-0 z-50 flex items-end justify-center bg-[rgba(14,8,34,0.45)] sm:items-center sm:p-6"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.15 }}
      {...useOverlayClose(onClose, { escape: true })}
    >
      <motion.div
        style={FONT}
        role="dialog"
        aria-modal="true"
        aria-label="What do you want to change?"
        className="w-full rounded-t-2xl bg-(--ad-surface) p-5 pb-[max(20px,env(safe-area-inset-bottom))] shadow-2xl sm:max-w-[440px] sm:rounded-2xl"
        initial={{ y: 24, opacity: 0 }}
        animate={{ y: 0, opacity: 1 }}
        exit={{ y: 16, opacity: 0 }}
        transition={{ duration: 0.18 }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-4 flex items-start justify-between gap-3">
          <div>
            <h2 className="m-0 text-[18px] font-semibold text-(--ad-ink)">What do you want to change?</h2>
            {businessName && <p className="m-0 mt-0.5 text-[12.5px] text-(--ad-ink-soft)">Email to {businessName}</p>}
          </div>
          <ModalClose onClick={onClose} />
        </div>
        <div className="flex flex-col gap-2.5">
          <Option
            icon={PenLine}
            title="Edit this email"
            text="Change the words of this one draft before it goes out."
            onClick={onEditThis}
            autoFocus
          />
          <Option
            icon={Sparkles}
            title="Change how all your emails sound"
            text="Tell us your style once, in plain words. Every new email we write uses it."
            onClick={onEditStyle}
            highlight
          />
        </div>
      </motion.div>
    </motion.div>
  );
}

function Option({ icon: Icon, title, text, onClick, highlight = false, autoFocus = false }: {
  icon: typeof PenLine; title: string; text: string; onClick: () => void; highlight?: boolean; autoFocus?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      autoFocus={autoFocus}
      className="group flex w-full cursor-pointer items-center gap-3 rounded-xl border border-(--ad-line) bg-(--ad-surface) px-4 py-3.5 text-left transition-colors hover:border-(--ad-green) hover:bg-(--ad-green-tint) focus-visible:border-(--ad-green) focus-visible:outline-none"
    >
      <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full ${highlight ? 'bg-(--ad-green) text-white' : 'bg-(--ad-green-tint) text-(--ad-green)'}`}>
        <Icon size={18} strokeWidth={2.2} aria-hidden />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-[14px] font-semibold text-(--ad-ink)">{title}</span>
        <span className="mt-0.5 block text-[12.5px] leading-snug text-(--ad-ink-soft)">{text}</span>
      </span>
      <ChevronRight size={16} className="shrink-0 text-(--ad-ink-soft) transition-transform group-hover:translate-x-0.5" aria-hidden />
    </button>
  );
}
