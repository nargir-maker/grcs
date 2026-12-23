'use client';

// Profile hero header (gradient band, avatar, name, rider tier, Fond de
// Culotte), shared by the rider's own profile and other members' profiles.
// Own-profile extras (insurance, privacy toggle) come in through `children`.

import type { ReactNode } from 'react';
import { useTranslations } from 'next-intl';
import type { MemberProfile } from '@/app/lib/memberProfile';

export default function MemberHero({ member, avatarUrl, surnameInitial = false, showPatronymic = false, children }: {
  member: MemberProfile;
  avatarUrl?: string | null;
  /** Public view of another member: surname as an initial (GDPR). */
  surnameInitial?: boolean;
  showPatronymic?: boolean;
  /** Extra badges / actions, rendered in the badges row after the club ids. */
  children?: ReactNode;
}) {
  const t = useTranslations('profile');
  const tfdc = useTranslations('profileSections');

  // Rider Tier + Fond de Culotte (mirrors Flutter _computeBaptism exactly)
  let b200 = 0, b300r = 0, b400r = 0, b6r = 0, b10r = 0, fdcHours = 0;
  Object.values(member.history).forEach(y => y.events.forEach(e => {
    const d = e.d;
    if (d <= 0) return;
    if (d <= 250)      b200++;
    else if (d <= 350) b300r++;
    else if (d <= 450) b400r++;
    else if (d < 1000) b6r++;
    else               b10r++;
    const rt = e.rt?.trim() ?? '';
    if (rt && rt.includes(':')) {
      const [h, m] = rt.split(':');
      fdcHours += (parseFloat(h) || 0) + (parseFloat(m) || 0) / 60;
    } else if (d > 0) {
      fdcHours += d / 15;
    }
  }));
  const isFemale = member.gender === 'F';
  let tier = 'VOYAGER';
  let tierColor = '#90CAF9';
  let tierNickname = isFemale ? t('tierNicknameVoyagerF') : t('tierNicknameVoyagerM');
  let maxBucket = b200;
  if (b300r > maxBucket) { maxBucket = b300r; tier = 'CRUISER';    tierColor = '#66BB6A'; tierNickname = isFemale ? t('tierNicknameCruiserF') : t('tierNicknameCruiserM'); }
  if (b400r > maxBucket) { maxBucket = b400r; tier = 'NIGHTRIDER'; tierColor = '#7986CB'; tierNickname = isFemale ? t('tierNicknameNightriderF') : t('tierNicknameNightriderM'); }
  if (b6r   > maxBucket) { maxBucket = b6r;   tier = 'HARDCORE';   tierColor = '#FF7043'; tierNickname = isFemale ? t('tierNicknameHardcoreF') : t('tierNicknameHardcoreM'); }
  if (b10r  > maxBucket) {                     tier = 'LEGENDARY';  tierColor = '#CE93D8'; tierNickname = isFemale ? t('tierNicknameLegendaryF') : t('tierNicknameLegendaryM'); }
  const fdcLabel = fdcHours < 20 ? tfdc('fdcAkomaNowo')
    : fdcHours < 80   ? tfdc('fdcSeDiamorfosi')
    : fdcHours < 200  ? tfdc('fdcDoulemeno')
    : fdcHours < 500  ? tfdc('fdcGallikisKopis')
    : fdcHours < 750  ? tfdc('fdcAtsalino')
    : fdcHours < 1000 ? tfdc('fdcSfyrilato')
    : tfdc('fdcAdiaperato');

  const lastName = surnameInitial && member.lastName ? `${member.lastName[0]}.` : member.lastName;
  const hasLepote = !!member.lepoteId && member.lepoteId !== '0';
  const hasHar = !!member.harId && member.harId !== '0';

  return (
    <div className="relative mb-10">

      {/* Top gradient band */}
      <div className="h-36 rounded-t-2xl overflow-hidden" style={{
        background: 'linear-gradient(135deg, #0D3B5E 0%, #1a1a4e 45%, #2d1b69 100%)',
        borderLeft: '1px solid rgba(255,255,255,0.1)',
        borderRight: '1px solid rgba(255,255,255,0.1)',
        borderTop: '1px solid rgba(255,255,255,0.1)',
      }}>
        <div className="absolute inset-0 opacity-10" style={{
          backgroundImage: 'radial-gradient(circle at 2px 2px, rgba(255,255,255,0.4) 1px, transparent 0)',
          backgroundSize: '28px 28px',
        }} />
      </div>

      {/* Avatar — straddles the two halves */}
      <div className="absolute left-1/2 -translate-x-1/2" style={{ top: 72 }}>
        <div className="w-36 h-36 rounded-full overflow-hidden border-4 border-[#0A1628]
          shadow-2xl ring-2 ring-cyan-500/40">
          {avatarUrl ? (
            <img
              src={avatarUrl}
              alt="Profile"
              className="w-full h-full object-cover"
              referrerPolicy="no-referrer"
            />
          ) : (
            <div className="w-full h-full flex items-center justify-center"
              style={{ background: 'linear-gradient(135deg, #0D3B5E, #2d1b69)' }}>
              <span className="text-3xl font-bold text-cyan-400">
                {member.firstName[0]}{member.lastName[0]}
              </span>
            </div>
          )}
        </div>
      </div>

      {/* Bottom info band */}
      <div className="rounded-b-2xl pt-24 pb-6 px-6 text-center" style={{
        background: 'linear-gradient(180deg, #111827 0%, #0f172a 100%)',
        borderLeft: '1px solid rgba(255,255,255,0.1)',
        borderRight: '1px solid rgba(255,255,255,0.1)',
        borderBottom: '1px solid rgba(255,255,255,0.1)',
      }}>
        <h1 className="text-white font-bold text-2xl tracking-wide">
          {member.firstName} {lastName}
        </h1>
        {showPatronymic && member.fatherNameEl && (
          <p className="text-white/40 text-sm mt-1">{t('patronymicPrefix', { name: member.fatherNameEl })}</p>
        )}

        {/* Rider Tier + Fond de Culotte */}
        <div style={{ marginTop: 10, marginBottom: 2 }}>
          <span style={{
            color: tierColor, fontWeight: 800, fontSize: 12, letterSpacing: 2,
            textShadow: `0 0 12px ${tierColor}66`,
          }}>{tier}</span>
          <span style={{ color: 'rgba(255,255,255,0.25)', fontSize: 12, margin: '0 6px' }}>·</span>
          <span style={{ color: tierColor, fontSize: 13, fontStyle: 'italic', opacity: 0.9 }}>{tierNickname}</span>
        </div>
        <div style={{ marginBottom: 6 }}>
          <span style={{
            color: '#CE93D8', fontSize: 10, letterSpacing: 1.5, opacity: 0.7,
            fontVariant: 'small-caps',
          }}>Fond de Culotte · </span>
          <span style={{ color: '#CE93D8', fontSize: 10, opacity: 0.85, fontWeight: 600 }}>{fdcLabel}</span>
        </div>

        {/* Badges row */}
        <div className="flex justify-center gap-3 mt-4 flex-wrap">
          {hasLepote && (
            <span className="bg-blue-900/40 border border-blue-500/30
              text-blue-300 text-xs font-bold px-3 py-1.5 rounded-full">
              ΛΕ.ΠΟ.Τ.Ε. {member.lepoteId}
            </span>
          )}
          {hasHar && (
            <span className="bg-purple-900/40 border border-purple-500/30
              text-purple-300 text-xs font-bold px-3 py-1.5 rounded-full">
              H.A.R. {member.harId}
            </span>
          )}
          {children}
        </div>
      </div>

    </div>
  );
}
