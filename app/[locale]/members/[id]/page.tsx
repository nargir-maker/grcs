'use client';

// app/members/[id]/page.tsx
// Another member's profile, as in the app: logged-in users only; public
// profiles show stats, medals and years, private ones a "locked" note.
// Surname is shown as an initial (GDPR). Read-only.

import { useEffect, useState } from 'react';
import { useParams } from 'next/navigation';
import { useSession } from 'next-auth/react';
import { useTranslations } from 'next-intl';
import { useRouter, Link } from '@/i18n/navigation';
import { doc, getDoc } from 'firebase/firestore';
import { db } from '@/app/lib/firebase';
import { usePageEnabled, ComingSoon } from '@/app/lib/usePageEnabled';
import { FilteredProfile } from '@/app/components/ProfileDashboard';
import MemberHero from '@/app/components/MemberHero';
import { parseMember, type MemberProfile } from '@/app/lib/memberProfile';

type State = 'loading' | 'ok' | 'locked' | 'missing';

export default function MemberProfilePage() {
  const t = useTranslations('memberProfile');
  const tm = useTranslations('members');
  const params = useParams<{ id: string }>();
  const id = decodeURIComponent(params?.id ?? '');
  const { data: session, status } = useSession();
  const router = useRouter();
  const enabled = usePageEnabled('members');

  const [member, setMember] = useState<MemberProfile | null>(null);
  const [state, setState] = useState<State>('loading');

  useEffect(() => {
    if (status === 'loading') return;
    if (!session) router.replace('/login');
  }, [session, status, router]);

  useEffect(() => {
    if (!session || !id) return;
    let alive = true;
    (async () => {
      setState('loading');
      try {
        const snap = await getDoc(doc(db, 'members', id));
        if (!alive) return;
        if (!snap.exists()) { setState('missing'); return; }
        const m = parseMember(id, snap.data());
        if (m.deleted || !m.firstName) { setState('missing'); return; }
        setMember(m);
        setState(m.profileType === 'public' ? 'ok' : 'locked');
      } catch (e) {
        console.error('Member fetch error:', e);
        if (alive) setState('missing');
      }
    })();
    return () => { alive = false; };
  }, [session, id]);

  // ── Guards (after all hooks) ──────────────────────────────────────
  if (status === 'loading' || enabled === null || (session && state === 'loading')) return (
    <div className="min-h-screen bg-[#0A1628] flex items-center justify-center">
      <div className="w-8 h-8 border-2 border-cyan-500 border-t-transparent rounded-full animate-spin" />
    </div>
  );
  if (!session) return null;
  if (enabled === false) return <ComingSoon label={tm('comingSoonLabel')} />;

  const back = (
    <Link href="/members" className="inline-block text-white/50 hover:text-white text-sm mb-6">
      ← {t('back')}
    </Link>
  );

  if (state === 'missing' || !member) return (
    <div className="min-h-screen bg-[#0A1628] px-6 py-12">
      <div className="max-w-3xl mx-auto">
        {back}
        <div className="text-center py-20">
          <div className="text-5xl mb-4">🔍</div>
          <p className="text-white/60">{t('notFound')}</p>
        </div>
      </div>
    </div>
  );

  if (state === 'locked') return (
    <div className="min-h-screen bg-[#0A1628] px-6 py-12">
      <div className="max-w-3xl mx-auto">
        {back}
        <div className="text-center py-20 bg-white/5 border border-white/10 rounded-2xl px-6">
          <div className="text-5xl mb-4">🔒</div>
          <h1 className="text-white font-bold text-xl mb-2">
            {member.firstName} {member.lastName ? `${member.lastName[0]}.` : ''}
          </h1>
          <p className="text-white/60 text-sm">{t('lockedTitle')}</p>
          <p className="text-white/40 text-xs mt-2">{t('lockedBody')}</p>
        </div>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-[#0A1628] px-6 py-12">
      <div className="max-w-3xl mx-auto">
        {back}
        <MemberHero member={member} surnameInitial>
          <Link href={`/compare?with=${encodeURIComponent(member.id)}`}
            className="relative z-10 text-xs font-bold px-3 py-1.5 rounded-full border
              bg-cyan-500/10 border-cyan-500/40 text-cyan-300 hover:bg-cyan-500/20 transition-all">
            ⇄ {t('compareButton')}
          </Link>
        </MemberHero>
        <FilteredProfile member={member} ownProfile={false} />
      </div>
    </div>
  );
}
