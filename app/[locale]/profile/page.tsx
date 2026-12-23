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
import { useRouter } from '@/i18n/navigation';
import { collection, query, where, getDocs, doc, getDoc, setDoc, updateDoc, increment } from 'firebase/firestore';
import { db } from '@/app/lib/firebase';
import { YearCard, ClubsProvider } from '@/app/components/BrevetCards';
import { auth } from '@/app/lib/firebase';
import { OrosimaDiadomon, TaksidiXrono, Epiteugmata } from '@/app/components/ProfileSections';
import { FilteredProfile } from '@/app/components/ProfileDashboard';
import { parseIsr, type IsrCert } from '@/app/lib/isr';



// ── Types ──────────────────────────────────────────────────────────────────────
interface YearData {
  km: number;
  brevets: number;
  events: BrevetEvent[];
}

interface BrevetEvent {
  n: string;   // name
  d: number;   // distance
  t: string;   // type
  as: number;  // ascent
  dt: string;  // date
  og: string;  // organizer
  acp: string;
  har: string;
  mt: string;  // time limit
  rt: string;  // ride time
  rm?: string; // 'pre' | 'post' ride mode (self-recorded pre/post-ride)
  ds?: string; // legacy Preride/Postride convention
}

interface MemberProfile {
  id: string;
  firstName: string;
  lastName: string;
  firstNameEn: string;
  lastNameEn: string;
  fatherNameEl: string;
  gender: string;
  lepoteId: string;
  harId: string;
  profileType: string;
  accountType: string;
  isInsured: boolean;
  insuranceValue: string;
  totalKm: number;
  totalBrevets: number;
  pbpCount: number;
  lrmCount: number;
  flcCount: number;
  sreCount: number;
  isrCount: number;
  isrList: IsrCert[];
  lepertelCount: number;
  maxDist: number;
  history: Record<string, YearData>;
}

// ── Date sort helper ───────────────────────────────────────────────────────────
function getFullDate(dt: string): number {
  const yearMatch = dt.match(/\d{4}/);
  const year = yearMatch ? parseInt(yearMatch[0]) : 0;

  const months: Record<string, number> = {
    'Ιαν': 1, 'Φεβ': 2, 'Μαρ': 3, 'Απρ': 4,
    'Μαΐ': 5, 'Μαϊ': 5, 'Μάϊ': 5, 'Μάι': 5, 'Μαι': 5,
    'Ιουν': 6, 'Ιουλ': 7, 'Αυγ': 8,
    'Σεπ': 9, 'Οκτ': 10, 'Νοε': 11, 'Δεκ': 12,
  };
  let month = 0;
  for (const [key, val] of Object.entries(months)) {
    if (dt.includes(key)) { month = val; break; }
  }

  const dayMatches = [...dt.matchAll(/(?<!\d)(\d{1,2})(?!\d)/g)];
  const day = dayMatches
    .map(m => parseInt(m[0]))
    .find(v => v >= 1 && v <= 31) ?? 0;

  return year * 10000 + month * 100 + day;
}

// ── Parse Firestore member document ───────────────────────────────────────────
function parseMember(id: string, data: any): MemberProfile {
  const regLepote = data.reg_lepote ?? {};
  const regHar    = data.reg_har    ?? {};
  const stats     = data.stats      ?? {};

  // Parse history
  let history: Record<string, YearData> = {};
  try {
    if (stats.history_raw) {
      const decoded = JSON.parse(stats.history_raw);
      const raw = decoded.history ?? decoded;
      Object.entries(raw).forEach(([year, val]: [string, any]) => {
const events = (val.events ?? []).map((e: any) => ({
  n:   e.n  ?? '',
  d:   parseFloat(e.d  ?? '0') || 0,
  t:   e.t  ?? '',
  as:  parseFloat(e.as ?? '0') || 0,
  dt:  e.dt ?? '',
  og:  e.og ?? '',
  acp: e.acp ?? '',
  har: e.har ?? '',
  mt:  e.mt ?? '',
  rt:  e.rt ?? '',
  rm:  e.rm ?? '',
  ds:  typeof e.ds === 'string' ? e.ds : '',
}));

history[year] = {
  km:      parseFloat(val.km ?? '0') || 0,
  brevets: events.length,
  events,
};
      });
    }
  } catch { history = {}; }

  const insVal = regLepote.insurance?.toString().trim() ?? '';

  return {
    id,
    firstName:      data.name_el    ?? '',
    lastName:       data.surname_el ?? '',
    firstNameEn:    data.name_en    ?? '',
    lastNameEn:     data.surname_en ?? '',
    fatherNameEl:   data.father_name_el ?? '',
    gender:         data.gender ?? 'M',
    lepoteId:       regLepote.id?.toString() ?? '',
    harId:          regHar.id?.toString()    ?? '',
    profileType:    data.profile_type  ?? 'private',
    accountType:    data.account_type  ?? 'user',
    isInsured:      insVal.length > 0,
    insuranceValue: insVal,
    totalKm:        parseFloat(stats.total_km  ?? '0') || 0,
    totalBrevets:   parseInt(stats.total_brm   ?? '0') || 0,
    pbpCount:       parseInt(stats.pbp         ?? '0') || 0,
    lrmCount:       parseInt(stats.lrm         ?? '0') || 0,
    flcCount:       parseInt(stats.flc         ?? '0') || 0,
    sreCount:       parseInt(stats.sre ?? '0') || 0,
    ...parseIsr(stats),
    lepertelCount:  parseInt(stats.lepertel ?? '0') || 0,
    maxDist:        parseInt(stats.max_dist    ?? '0') || 0,
    history,
  };
}

// ── Stat card ──────────────────────────────────────────────────────────────────
function StatCard({ emoji, value, label, unit, color }: {
  emoji: string; value: string; label: string; unit: string; color: string;
}) {
  return (
    <div className="bg-white/5 border border-white/10 rounded-xl p-4 text-center">
      <div className="text-2xl mb-1">{emoji}</div>
      <div className="font-bold text-xl" style={{ color }}>
        {value} <span className="text-xs text-white/40">{unit}</span>
      </div>
      <div className="text-white/40 text-xs mt-1">{label}</div>
    </div>
  );
}

// ── Year card ──────────────────────────────────────────────────────────────────
/*function YearCard({ year, data }: { year: string; data: YearData }) {
  const [open, setOpen] = useState(false);

  // SR check
  const has200 = data.events.some(e => e.d >= 200 && e.d < 300);
  const has300 = data.events.some(e => e.d >= 300 && e.d < 400);
  const has400 = data.events.some(e => e.d >= 400 && e.d < 600);
  const has600 = data.events.some(e => e.d >= 600);
  const isSR   = has200 && has300 && has400 && has600;
  const isPBP  = data.events.some(e => e.t?.toUpperCase() === 'PBP');
  const isFLC  = data.events.some(e => e.t?.toUpperCase() === 'FLC' || e.n?.toUpperCase().includes('FLECHE'));

  return (
    <div className="bg-white/5 border border-white/10 rounded-xl overflow-hidden mb-3">
      <button
        onClick={() => setOpen(o => !o)}
        className="w-full flex items-center justify-between px-5 py-4 hover:bg-white/5 transition-colors"
      >
        <div className="flex items-center gap-4">
          <div className="bg-[#0A1628] border border-cyan-500/30 rounded-xl px-3 py-2 text-center min-w-[56px]">
            <div className="text-cyan-400 font-bold text-lg leading-none">{year}</div>
          </div>
          <div className="text-left">
            <div className="text-white font-bold">
              {data.km.toLocaleString('el-GR')}km
            </div>
            <div className="text-white/40 text-xs">{data.brevets} brevets</div>
          </div>
        </div>
        <div className="flex items-center gap-2">
          {isSR  && <span className="text-xs bg-red-500/20 text-red-400 border border-red-500/30 px-2 py-0.5 rounded-full font-bold">SR</span>}
          {isPBP && <span className="text-xs bg-blue-500/20 text-blue-400 border border-blue-500/30 px-2 py-0.5 rounded-full font-bold">PBP</span>}
          {isFLC && <span className="text-xs bg-orange-500/20 text-orange-400 border border-orange-500/30 px-2 py-0.5 rounded-full font-bold">FLECHE</span>}
          <span className="text-white/30 text-lg">{open ? '▲' : '▼'}</span>
        </div>
      </button>

      {open && (
        <div className="border-t border-white/10 divide-y divide-white/5">
          {data.events.map((e, i) => (
            <div key={i} className="px-5 py-3 flex items-start justify-between gap-4">
              <div className="flex-1 min-w-0">
                <p className="text-white text-sm font-medium truncate">{e.n}</p>
                <p className="text-white/40 text-xs mt-0.5">{e.og} · {e.dt}</p>
              </div>
              <div className="text-right shrink-0">
                <span className="text-cyan-400 font-bold text-sm">{e.d}km</span>
                {e.rt && <p className="text-white/30 text-xs">{e.rt}</p>}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}*/

// ── Main page ──────────────────────────────────────────────────────────────────
export default function ProfilePage() {
  const t = useTranslations('profile');
  const tfdc = useTranslations('profileSections');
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
      const usersSnap = await getDocs(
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
        const q = await getDocs(
          query(collection(db, 'members'),
            where('reg_lepote.id', '==', lepoteInput.trim()))
        );
        if (!q.empty) memberSnap = q.docs[0];
      }

      // Then by harId
      if (!memberSnap && harInput.trim()) {
        const q = await getDocs(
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
      const usersSnap = await getDocs(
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
      setLinkError(t('linkErrorGeneric'));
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

  const sortedYears = Object.keys(member.history).sort((a, b) => b.localeCompare(a));
  const totalElevation = Object.values(member.history).reduce((sum, y) =>
    sum + y.events.reduce((s, e) => s + (e.as || 0), 0), 0);

  // SR count
  let srCount = 0;
  Object.values(member.history).forEach(y => {
    const has200 = y.events.some(e => e.d >= 200 && e.d < 300);
    const has300 = y.events.some(e => e.d >= 300 && e.d < 400);
    const has400 = y.events.some(e => e.d >= 400 && e.d < 600);
    const has600 = y.events.some(e => e.d >= 600);
    if (has200 && has300 && has400 && has600) srCount++;
  });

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

  return (
    <div className="min-h-screen bg-[#0A1628] px-6 py-12">
      <div className="max-w-3xl mx-auto">

{/* ── HERO HEADER ── */}
<div className="relative mb-10">

  {/* Top gradient band */}
  <div className="h-36 rounded-t-2xl overflow-hidden" style={{
    background: 'linear-gradient(135deg, #0D3B5E 0%, #1a1a4e 45%, #2d1b69 100%)',
    borderLeft: '1px solid rgba(255,255,255,0.1)',
    borderRight: '1px solid rgba(255,255,255,0.1)',
    borderTop: '1px solid rgba(255,255,255,0.1)',
  }}>
    {/* Subtle pattern overlay */}
    <div className="absolute inset-0 opacity-10" style={{
      backgroundImage: 'radial-gradient(circle at 2px 2px, rgba(255,255,255,0.4) 1px, transparent 0)',
      backgroundSize: '28px 28px',
    }} />
  </div>

  {/* Avatar — straddles the two halves */}
  <div className="absolute left-1/2 -translate-x-1/2" style={{ top: 72 }}>
    <div className="w-36 h-36 rounded-full overflow-hidden border-4 border-[#0A1628]
      shadow-2xl ring-2 ring-cyan-500/40">
      {session?.user?.image ? (
        <img
          src={session.user.image}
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
      {member.firstName} {member.lastName}
    </h1>
    {member.fatherNameEl && (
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
      {member.lepoteId && (
        <span className="bg-blue-900/40 border border-blue-500/30
          text-blue-300 text-xs font-bold px-3 py-1.5 rounded-full">
          ΛΕ.ΠΟ.Τ.Ε. {member.lepoteId}
        </span>
      )}
      {member.harId && (
        <span className="bg-purple-900/40 border border-purple-500/30
          text-purple-300 text-xs font-bold px-3 py-1.5 rounded-full">
          H.A.R. {member.harId}
        </span>
      )}
      <span className={`text-xs font-bold px-3 py-1.5 rounded-full border ${
        member.isInsured
          ? 'bg-green-500/10 border-green-500/30 text-green-400'
          : 'bg-red-500/10 border-red-500/30 text-red-400'
      }`}>
        {member.isInsured ? t('insuredBadge') : t('uninsuredBadge')}
      </span>
      {/* Privacy toggle — only show on own profile */}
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
    </div>
  </div>

</div>


       <FilteredProfile member={member} />

      </div>
    </div>
  );
}
