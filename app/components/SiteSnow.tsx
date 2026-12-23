'use client';

// The holiday effect on the pages other than home (whose hero has its own),
// plus the round button that picks it everywhere: snow, fireworks or nothing,
// kept on this device (app/lib/festive.ts).
// Left out where it would get in the way: live tracking, admin, organizer tools
// and the 3D universes.

import { useEffect, useRef, useState } from 'react';
import { useTranslations } from 'next-intl';
import { usePathname } from '@/i18n/navigation';
import { setFestiveFx, useFestiveFx, type FestiveFx } from '@/app/lib/festive';
import HeroSnow from './HeroSnow';

const NO_SNOW = ['/live', '/admin', '/organizer', '/brevet-universe'];

// Each choice has its own shape, so the state never rests on colour.
function FxIcon({ fx, className = 'w-5 h-5' }: { fx: FestiveFx; className?: string }) {
  if (fx === 'fireworks') {
    return (
      <svg viewBox="0 0 24 24" className={className} fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" aria-hidden>
        <path d="M12 3v3M12 18v3M3 12h3M18 12h3M5.6 5.6l2.1 2.1M16.3 16.3l2.1 2.1M18.4 5.6l-2.1 2.1M7.7 16.3l-2.1 2.1" />
        <circle cx="12" cy="12" r="1.6" fill="currentColor" stroke="none" />
      </svg>
    );
  }
  if (fx === 'off') {
    return (
      <svg viewBox="0 0 24 24" className={className} fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" aria-hidden>
        <circle cx="12" cy="12" r="8" />
        <path d="M6.3 17.7 17.7 6.3" />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 24 24" className={className} fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" aria-hidden>
      <path d="M12 2v20M3.3 7l17.4 10M20.7 7 3.3 17M9 4l3 2 3-2M9 20l3-2 3 2M4.2 10.5 6.6 9 6.4 6.1M19.8 13.5 17.4 15l.2 2.9M19.8 10.5 17.4 9l.2-2.9M4.2 13.5 6.6 15l-.2 2.9" />
    </svg>
  );
}

const CHOICES: { fx: FestiveFx; label: 'fxSnow' | 'fxFireworks' | 'fxOff' }[] = [
  { fx: 'snow', label: 'fxSnow' },
  { fx: 'fireworks', label: 'fxFireworks' },
  { fx: 'off', label: 'fxOff' },
];

export default function SiteSnow() {
  const t = useTranslations('festive');
  const fx = useFestiveFx();
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const boxRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => { if (!boxRef.current?.contains(e.target as Node)) setOpen(false); };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('pointerdown', onDown);
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('pointerdown', onDown); document.removeEventListener('keydown', onKey); };
  }, [open]);

  if (!fx) return null;
  if (NO_SNOW.some((p) => pathname === p || pathname.startsWith(`${p}/`) || pathname.startsWith(`${p}-`))) return null;

  return (
    <>
      {pathname !== '/' && <HeroSnow variant="page" />}
      <div ref={boxRef} className="fixed bottom-3 right-3 sm:bottom-4 sm:right-4 z-40 flex flex-col items-end gap-2">
        {open && (
          <div role="menu" aria-label={t('fxMenu')}
            className="rounded-xl border border-white/15 bg-[#0A1628]/95 backdrop-blur p-1 shadow-xl min-w-[11rem]">
            <p className="px-3 pt-1.5 pb-1 text-[11px] uppercase tracking-wider text-white/45">{t('fxMenu')}</p>
            {CHOICES.map((c) => {
              const on = c.fx === fx;
              return (
                <button key={c.fx} type="button" role="menuitemradio" aria-checked={on}
                  onClick={() => { setFestiveFx(c.fx); setOpen(false); }}
                  className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-sm text-left transition-colors ${on
                    ? 'bg-white/10 text-white font-semibold'
                    : 'text-white/60 hover:text-white hover:bg-white/5'}`}>
                  <FxIcon fx={c.fx} className="w-4 h-4 shrink-0" />
                  <span className="flex-1">{t(c.label)}</span>
                  {on && <span aria-hidden>✓</span>}
                </button>
              );
            })}
          </div>
        )}
        <button type="button" onClick={() => setOpen((o) => !o)}
          aria-haspopup="menu" aria-expanded={open} title={t('fxMenu')} aria-label={t('fxMenu')}
          className={`w-9 h-9 sm:w-10 sm:h-10 rounded-full border flex items-center justify-center
            bg-[#0A1628]/80 backdrop-blur transition-colors ${fx !== 'off'
              ? 'border-white/20 text-white hover:border-cyan-400/60'
              : 'border-white/10 text-white/35 hover:text-white/70'}`}>
          <FxIcon fx={fx} />
        </button>
      </div>
    </>
  );
}
