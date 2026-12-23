'use client';

// Supporter / beta-tester / admin marks, as on the mobile app's profile
// (new_profile_screen.dart): a corner badge on the avatar, a label chip, and
// for supporters and testers a thank-you message when either is tapped.
// The three roles differ by icon shape (heart, bug, shield) and by their
// text, not by colour alone.

import { useEffect, useRef } from 'react';
import { useTranslations } from 'next-intl';

export type RoleKind = 'supporter' | 'tester' | 'admin';

export const ROLE_COLOR: Record<RoleKind, string> = {
  supporter: '#FFD54F', // amber 300
  tester:    '#4DD0E1', // cyan 300
  admin:     '#FFAB40', // orange accent
};

const PATHS: Record<RoleKind, string> = {
  // Material "favorite"
  supporter: 'M12 21.35l-1.45-1.32C5.4 15.36 2 12.28 2 8.5 2 5.42 4.42 3 7.5 3c1.74 0 3.41.81 4.5 2.09C13.09 3.81 14.76 3 16.5 3 19.58 3 22 5.42 22 8.5c0 3.78-3.4 6.86-8.55 11.54L12 21.35z',
  // Material "bug_report"
  tester: 'M20 8h-2.81a5.985 5.985 0 0 0-1.82-1.96L17 4.41 15.59 3l-2.17 2.17C12.96 5.06 12.49 5 12 5s-.96.06-1.41.17L8.41 3 7 4.41l1.62 1.63C7.88 6.55 7.26 7.22 6.81 8H4v2h2.09c-.05.33-.09.66-.09 1v1H4v2h2v1c0 .34.04.67.09 1H4v2h2.81c1.04 1.79 2.97 3 5.19 3s4.15-1.21 5.19-3H20v-2h-2.09c.05-.33.09-.66.09-1v-1h2v-2h-2v-1c0-.34-.04-.67-.09-1H20V8zm-6 8h-4v-2h4v2zm0-4h-4v-2h4v2z',
  // Material "shield"
  admin: 'M12 1L3 5v6c0 5.55 3.84 10.74 9 12 5.16-1.26 9-6.45 9-12V5l-9-4z',
};

/** Decorative unless `label` is given (then it is announced and shown as a tooltip). */
export function RoleIcon({ kind, size = 14, color, label, className }: {
  kind: RoleKind; size?: number; color?: string; label?: string; className?: string;
}) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} fill={color ?? ROLE_COLOR[kind]}
      className={className} focusable="false"
      {...(label ? { role: 'img', 'aria-label': label } : { 'aria-hidden': true })}>
      {label && <title>{label}</title>}
      <path d={PATHS[kind]} />
    </svg>
  );
}

/** Thank-you dialog for a supporter or tester (the app's _showSupporterThanksDialog / _showTesterThanksDialog). */
export function RoleThanksDialog({ kind, onClose }: { kind: 'supporter' | 'tester' | null; onClose: () => void }) {
  const t = useTranslations('memberRoles');
  const ref = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (kind && !d.open) d.showModal();
    if (!kind && d.open) d.close();
  }, [kind]);

  const color = kind ? ROLE_COLOR[kind] : ROLE_COLOR.supporter;
  return (
    <dialog ref={ref} onClose={onClose}
      onClick={e => { if (e.target === e.currentTarget) e.currentTarget.close(); }}
      aria-labelledby="role-thanks-title"
      className="m-auto w-[calc(100%-2rem)] max-w-sm rounded-[20px] bg-[#0D1B2A] p-0 text-white
        backdrop:bg-black/65"
      style={{ border: `1px solid ${color}78` }}>
      {kind && (
        <div className="px-6 pt-6 pb-4 text-center">
          <RoleIcon kind={kind} size={44} className="mx-auto" />
          <h2 id="role-thanks-title" className="mt-2.5 text-base font-bold" style={{ color }}>
            {kind === 'supporter' ? t('supporterThanksTitle') : t('testerThanksTitle')}
          </h2>
          <p className="mt-3 text-[13.5px] leading-relaxed text-white/70">
            {kind === 'supporter' ? t('supporterThanksBody') : t('testerThanksBody')}
          </p>
          <button type="button" autoFocus onClick={() => ref.current?.close()}
            className="mt-4 rounded-lg px-4 py-2 text-sm font-bold hover:bg-white/10
              focus:outline-none focus-visible:ring-2 focus-visible:ring-white/60"
            style={{ color }}>
            {t('close')}
          </button>
        </div>
      )}
    </dialog>
  );
}
