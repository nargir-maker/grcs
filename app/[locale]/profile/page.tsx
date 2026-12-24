'use client';

// app/profile/page.tsx
// Shows the logged-in rider's profile fetched from Firestore
// Flow:
//   1. User logs in with Google (NextAuth)
//   2. Query users/{} by email → get linkedLegacyMemberId
//   3. Fetch members/{id} → display profile
//   4. If no link → show member ID form → link → display profile


import { useEffect, useState } from 'react';
import { useTranslations } from 'next-intl';
import { useSession, signIn } from 'next-auth/react';
import { useRouter, Link } from '@/i18n/navigation';
import { collection, query, where, getDocsFromServer, doc, getDoc, setDoc, updateDoc, increment } from 'firebase/firestore';
import { db } from '@/app/lib/firebase';
import { auth } from '@/app/lib/firebase';
import { FilteredProfile } from '@/app/components/ProfileDashboard';
import MemberHero from '@/app/components/MemberHero';
import { parseMember, type MemberProfile } from '@/app/lib/memberProfile';

// ── Main page ──────────────────────────────────────────────────────────────────
export default function ProfilePage() {
  const t = useTranslations('profile');
  const { data: session, status } = useSession();
    const router = useRouter();

  // Redirect to landing page if not logged in
  useEffect(() => {
    if (status !== 'loading' && !session) {
      router.replace('/');
    }
  }, [session, status, router]);
  const [member, setMember]         = useState<MemberProfile | null>(null);
  const [loading, setLoading]       = useState(true);
  const [needsLink, setNeedsLink]   = useState(false);
  const [lepoteInput, setLepoteInput] = useState('');
  const [harInput, setHarInput]     = useState('');
  const [linking, setLinking]       = useState(false);
  const [linkError, setLinkError]   = useState('');




  // getDocsFromServer throws 'unavailable' when the browser can't reach Firestore
  // (blocked network / extension). Plain getDocs would quietly return an empty
  // cached result, which looked like "no member found".
  const isFirestoreUnreachable = (e: unknown) =>
    (e as { code?: string } | null)?.code === 'unavailable';

  // ── Fetch profile ────────────────────────────────────────────────────────────
  useEffect(() => {
    if (status === 'loading') return;
    if (!session?.user?.email) { setLoading(false); return; }
    fetchProfile(session.user.email);
  }, [session, status]);

 
  async function fetchProfile(email: string) {
      console.log('Firebase auth user:', auth.currentUser);
  console.log('Firebase auth uid:', auth.currentUser?.uid);
    setLoading(true);
    try {
      // 1. Find users doc by email
      const usersSnap = await getDocsFromServer(
        query(collection(db, 'users'), where('email', '==', email))
      );

      if (!usersSnap.empty) {
        const userDoc  = usersSnap.docs[0].data();
        const linkedId = userDoc.linkedLegacyMemberId?.toString() ?? '';

        if (linkedId) {
          // 2. Fetch member document
          const memberSnap = await getDoc(doc(db, 'members', linkedId));
          if (memberSnap.exists()) {
            setMember(parseMember(linkedId, memberSnap.data()));

            // 3. Track web activity (fire-and-forget)
            const userRef = usersSnap.docs[0].ref;
            const userData = usersSnap.docs[0].data();
            const now = new Date().toISOString();
            const updates: Record<string, unknown> = { lastSeenWeb: now, loginCountWeb: increment(1) };
            if (!userData.firstSeenWeb) updates.firstSeenWeb = now;
            updateDoc(userRef, updates).catch(() => {});

            setLoading(false);
            return;
          }
        }
      }

      // No link found — ask for member ID
      setNeedsLink(true);
    } catch (e) {
      console.error('Profile fetch error:', e);
      if (isFirestoreUnreachable(e)) setLinkError(t('linkErrorOffline'));
      setNeedsLink(true);
    } finally {
      setLoading(false);
    }
  }

  // ── Link member ID ───────────────────────────────────────────────────────────
  async function handleLink() {
    if (!session?.user?.email) return;
    if (!lepoteInput.trim() && !harInput.trim()) {
      setLinkError(t('linkErrorNoInput'));
      return;
    }

    setLinking(true);
    setLinkError('');

    try {
      let memberSnap = null;

      // Search by lepoteId first
      if (lepoteInput.trim()) {
        const q = await getDocsFromServer(
          query(collection(db, 'members'),
            where('reg_lepote.id', '==', lepoteInput.trim()))
        );
        if (!q.empty) memberSnap = q.docs[0];
      }

      // Then by harId
      if (!memberSnap && harInput.trim()) {
        const q = await getDocsFromServer(
          query(collection(db, 'members'),
            where('reg_har.id', '==', harInput.trim()))
        );
        if (!q.empty) memberSnap = q.docs[0];
      }

      if (!memberSnap) {
        setLinkError(t('linkErrorNotFound'));
        setLinking(false);
        return;
      }

      const memberId = memberSnap.id;
      const email    = session.user.email!;
      const today    = new Date().toISOString().split('T')[0];

      // Check if already claimed by someone else
      const claimKeys = [];
      if (lepoteInput.trim()) claimKeys.push(lepoteInput.trim());
      if (harInput.trim())    claimKeys.push(`har_${harInput.trim()}`);

      for (const key of claimKeys) {
        const claimDoc = await getDoc(doc(db, 'claimed_members', key));
        if (claimDoc.exists()) {
          const existingEmail = claimDoc.data().googleEmail ?? '';
          if (existingEmail !== email) {
            setLinkError(t('linkErrorAlreadyClaimed'));
            setLinking(false);
            return;
          }
        }
      }

      // Write claims
      for (const key of claimKeys) {
        await setDoc(doc(db, 'claimed_members', key), {
          googleEmail: email,
          claimedAt:   today,
        }, { merge: true });
      }

      // Upsert users doc
      const usersSnap = await getDocsFromServer(
        query(collection(db, 'users'), where('email', '==', email))
      );

      if (!usersSnap.empty) {
        await updateDoc(usersSnap.docs[0].ref, {
          linkedLegacyMemberId: memberId,
          lepoteId: lepoteInput.trim(),
          harId:    harInput.trim(),
          lastSeen: today,
        });
      } else {
        await setDoc(doc(collection(db, 'users')), {
          email,
          displayName:          session.user.name ?? '',
          linkedLegacyMemberId: memberId,
          lepoteId:             lepoteInput.trim(),
          harId:                harInput.trim(),
          createdAt:            today,
          lastSeen:             today,
        });
      }

      // Show profile
      setMember(parseMember(memberId, memberSnap.data()));
      setNeedsLink(false);
    } catch (e) {
      console.error('Link error:', e);
      setLinkError(t(isFirestoreUnreachable(e) ? 'linkErrorOffline' : 'linkErrorGeneric'));
    } finally {
      setLinking(false);
    }
  }

  // ── Not logged in ────────────────────────────────────────────────────────────
  if (status !== 'loading' && !session) {
    return (
      <div className="min-h-screen bg-[#0A1628] flex items-center justify-center px-6">
        <div className="text-center max-w-sm">
          <div className="text-5xl mb-4">🚴</div>
          <h1 className="text-white font-bold text-xl mb-2">{t('notLoggedInTitle')}</h1>
          <p className="text-white/50 text-sm mb-6">
            {t('notLoggedInSubtitle')}
          </p>
          <button
            onClick={() => signIn('google', {}, { prompt: 'select_account' })}
            className="bg-cyan-500 hover:bg-cyan-400 text-black font-bold
              px-6 py-3 rounded-full transition-colors"
          >
            {t('signInWithGoogle')}
          </button>
        </div>
      </div>
    );
  }

  // ── Loading ──────────────────────────────────────────────────────────────────
  if (loading || status === 'loading') {
    return (
      <div className="min-h-screen bg-[#0A1628] flex items-center justify-center">
        <div className="text-center">
          <div className="w-8 h-8 border-2 border-cyan-500 border-t-transparent
            rounded-full animate-spin mx-auto mb-4" />
          <p className="text-white/50 text-sm">{t('loadingProfile')}</p>
        </div>
      </div>
    );
  }

  // ── Needs link ───────────────────────────────────────────────────────────────
  if (needsLink) {
    return (
      <div className="min-h-screen bg-[#0A1628] flex items-center justify-center px-6">
        <div className="w-full max-w-sm">
          <div className="text-center mb-8">
            <div className="text-5xl mb-4">🔗</div>
            <h1 className="text-white font-bold text-xl mb-2">
              {t('linkTitle')}
            </h1>
            <p className="text-white/50 text-sm">
              {t('linkSubtitle')}
            </p>
          </div>

          <div className="bg-white/5 border border-white/10 rounded-2xl p-6 flex flex-col gap-4">
            <div>
              <label className="text-white/60 text-xs font-semibold uppercase
                tracking-wider mb-1.5 block">
                {t('lepoteIdLabel')}
              </label>
              <input
                type="number"
                value={lepoteInput}
                onChange={e => setLepoteInput(e.target.value)}
                placeholder={t('lepotePlaceholder')}
                className="w-full bg-white/10 border border-white/20 text-white
                  rounded-xl px-4 py-3 text-sm focus:outline-none
                  focus:border-cyan-500/50 placeholder-white/30"
              />
            </div>
            <div>
              <label className="text-white/60 text-xs font-semibold uppercase
                tracking-wider mb-1.5 block">
                {t('harIdLabel')}
              </label>
              <input
                type="number"
                value={harInput}
                onChange={e => setHarInput(e.target.value)}
                placeholder={t('harPlaceholder')}
                className="w-full bg-white/10 border border-white/20 text-white
                  rounded-xl px-4 py-3 text-sm focus:outline-none
                  focus:border-cyan-500/50 placeholder-white/30"
              />
            </div>

            {linkError && (
              <div className="bg-red-500/10 border border-red-500/30
                rounded-xl px-4 py-3 text-red-400 text-sm whitespace-pre-line">
                ⚠️ {linkError}
              </div>
            )}

            <button
              onClick={handleLink}
              disabled={linking}
              className="w-full bg-cyan-500 hover:bg-cyan-400 text-black
                font-bold py-3 rounded-xl transition-colors
                disabled:opacity-50 disabled:cursor-not-allowed
                flex items-center justify-center gap-2"
            >
              {linking ? (
                <div className="w-4 h-4 border-2 border-black/30
                  border-t-black rounded-full animate-spin" />
              ) : null}
              {linking ? t('searching') : t('linkProfileButton')}
            </button>

            <p className="text-white/25 text-xs text-center">
              {t('eitherNumberHint')}
            </p>
          </div>
        </div>
      </div>
    );
  }

  // ── Profile ──────────────────────────────────────────────────────────────────
  if (!member) return null;

  return (
    <div className="min-h-screen bg-[#0A1628] px-6 py-12">
      <div className="max-w-3xl mx-auto">

        <MemberHero member={member} avatarUrl={session?.user?.image} showPatronymic>
          <span className={`text-xs font-bold px-3 py-1.5 rounded-full border ${
            member.isInsured
              ? 'bg-green-500/10 border-green-500/30 text-green-400'
              : 'bg-red-500/10 border-red-500/30 text-red-400'
          }`}>
            {member.isInsured ? t('insuredBadge') : t('uninsuredBadge')}
          </span>
          {/* Privacy toggle — only on own profile */}
          <button
            onClick={async () => {
              const newType = member.profileType === 'public' ? 'private' : 'public';
              try {
                const res = await fetch('/api/member/set-privacy', {
                  method: 'POST',
                  headers: { 'Content-Type': 'application/json' },
                  body: JSON.stringify({ memberId: member.id, profileType: newType }),
                });
                if (!res.ok) throw new Error(await res.text());
                setMember(prev => prev ? { ...prev, profileType: newType } : prev);
              } catch (e) {
                console.error('Privacy update failed:', e);
              }
            }}
            className={`relative z-10 text-xs font-bold px-3 py-1.5 rounded-full border
              transition-all cursor-pointer ${
              member.profileType === 'public'
                ? 'bg-green-500/10 border-green-500/30 text-green-400 hover:bg-green-500/20'
                : 'bg-red-500/10 border-red-500/30 text-red-400 hover:bg-red-500/20'
            }`}
          >
            {member.profileType === 'public' ? t('publicBadge') : t('privateBadge')}
          </button>
          <Link href="/compare"
            className="relative z-10 text-xs font-bold px-3 py-1.5 rounded-full border
              bg-cyan-500/10 border-cyan-500/40 text-cyan-300 hover:bg-cyan-500/20 transition-all">
            ⇄ {t('compareButton')}
          </Link>
        </MemberHero>

        <FilteredProfile member={member} />

      </div>
    </div>
  );
}
