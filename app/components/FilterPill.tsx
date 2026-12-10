'use client';

// Dropdown filter button shared by the /brevets list and /history.
// Anchored under the button on desktop, a bottom sheet on phones.

import { useEffect, useState, type CSSProperties, type ReactNode, type RefObject } from 'react';

// Closes a dropdown on a click outside its wrapper or on Escape (onClose: stable).
export function useOutsideClose(ref: RefObject<HTMLElement | null>, open: boolean, onClose: () => void) {
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) onClose();
    };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [ref, open, onClose]);
}

// One filter as a compact button: shows its value when set, and opens a panel.
export default function FilterPill({
  label, title, active, activeClass, activeStyle, open, onToggle, onClose,
  panelWidth, disabled, children,
}: {
  label: ReactNode;
  title: string;
  active: boolean;
  activeClass?: string;
  activeStyle?: CSSProperties;
  open: boolean;
  onToggle: () => void;
  onClose: () => void;
  panelWidth: number;
  disabled?: boolean;
  children: ReactNode;
}) {
  const [alignRight, setAlignRight] = useState(false);
  const shown = open && !disabled;
  return (
    <div className="relative flex-shrink-0">
      <button
        type="button"
        disabled={disabled}
        title={title}
        aria-haspopup="dialog"
        aria-expanded={shown}
        onClick={(e) => {
          if (!shown) {
            // Keep the panel on screen for buttons near the right edge.
            const r = e.currentTarget.getBoundingClientRect();
            setAlignRight(r.left + panelWidth > window.innerWidth - 16);
          }
          onToggle();
        }}
        className={`flex items-center gap-1.5 h-11 pl-3 pr-2.5 rounded-lg text-sm font-bold border whitespace-nowrap
          transition-colors disabled:opacity-35 disabled:cursor-not-allowed ${
          active ? (activeClass ?? 'bg-cyan-500 text-black border-transparent')
          : shown ? 'bg-white/10 text-white border-white/25'
          : 'bg-white/5 text-white/70 hover:text-white border-white/10'}`}
        style={active ? activeStyle : undefined}
      >
        {label}
        <span aria-hidden className={`text-[10px] transition-transform ${shown ? 'rotate-180' : ''}`}>▾</span>
      </button>
      {shown && (
        <>
          <div className="fixed inset-0 z-[60] bg-black/50 sm:hidden" onClick={onClose} aria-hidden />
          <div
            role="dialog"
            aria-label={title}
            className={`fixed inset-x-0 bottom-0 z-[61] max-h-[75vh] overflow-y-auto rounded-t-2xl border-t border-white/10
              bg-[#0D2846] p-4 pb-8 shadow-xl shadow-black/40
              sm:absolute sm:inset-x-auto sm:bottom-auto sm:top-full sm:mt-1 sm:w-[var(--pw)] sm:max-w-[calc(100vw-3rem)]
              sm:max-h-none sm:overflow-visible sm:rounded-lg sm:border sm:p-3 ${alignRight ? 'sm:right-0' : 'sm:left-0'}`}
            style={{ '--pw': `${panelWidth}px` } as CSSProperties}
          >
            <div className="sm:hidden flex items-center justify-between mb-3">
              <p className="text-sm font-bold text-white">{title}</p>
              <button type="button" onClick={onClose} aria-label="✕" className="text-white/60 hover:text-white px-2 text-lg leading-none">
                ✕
              </button>
            </div>
            {children}
          </div>
        </>
      )}
    </div>
  );
}

// A row in a single-choice panel.
export const optionRow = (on: boolean) =>
  `w-full flex items-center gap-2 text-left px-3 py-2 rounded-md text-sm transition-colors ${
    on ? 'bg-cyan-500/15 text-cyan-300 font-bold' : 'text-white/80 hover:bg-white/5'}`;
