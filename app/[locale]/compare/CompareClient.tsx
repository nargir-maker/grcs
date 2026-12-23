'use client';

// «Σύγκριση με μέλος» — mirrors the app's compare screen: pick a member with
// a public profile, then 15 rounds are revealed one by one with a running
// score and a winner at the end. Read-only (Firestore reads + ranks API).
//
// Winners are marked by brightness, weight and a ✓ / 🏆 symbol — never by
// colour alone.

import { useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { useSession } from 'next-auth/react';
import { useLocale, useTranslations } from 'next-intl';
import { useRouter, Link } from '@/i18n/navigation';
import {
  collection, doc, getDoc, getDocs, limit, orderBy, query, where,
  type DocumentData, type QueryDocumentSnapshot,
} from 'firebase/firestore';
import { db } from '@/app/lib/firebase';
import { parseMember, type MemberProfile } from '@/app/lib/memberProfile';
import { buildRounds, monthLabel, winnerOf, type CompareRound, type PantheonRanks } from '@/app/lib/compare';

const RANGE_END = '';
const PICK_LIMIT = 12;

// Full name: the page is for signed-in users only.
const shortName = (m: MemberProfile) => `${m.firstName} ${m.lastName}`.trim();

// ── Data loading ─────────────────────────────────────────────────────────────
async function loadMyMember(email: string): Promise<MemberProfile | null> {
  const us = await getDocs(query(collection(db, 'users'), where('email', '==', email)));
  if (us.empty) return null;
  const linked = us.docs[0].data().linkedLegacyMemberId?.toString() ?? '';
  if (!linked) return null;
  const snap = await getDoc(doc(db, 'members', linked));
  return snap.exists() ? parseMember(linked, snap.data()) : null;
}

async function searchPublic(term: string): Promise<MemberProfile[]> {
  const base = collection(db, 'members');
  const pf = where('profile_type', '==', 'public');
  let docs: QueryDocumentSnapshot<DocumentData>[] = [];
  if (/^\d+$/.test(term)) {
    // Registry ids are stored as numbers or strings — try both, both clubs.
    const n = parseInt(term, 10);
    const snaps = await Promise.all([
      getDocs(query(base, pf, where('reg_lepote.id', '==', n), limit(PICK_LIMIT))),
      getDocs(query(base, pf, where('reg_lepote.id', '==', term), limit(PICK_LIMIT))),
      getDocs(query(base, pf, where('reg_har.id', '==', n), limit(PICK_LIMIT))),
      getDocs(query(base, pf, where('reg_har.id', '==', term), limit(PICK_LIMIT))),
    ]);
    const seen = new Set<string>();
    docs = snaps.flatMap(s => s.docs).filter(d => (seen.has(d.id) ? false : (seen.add(d.id), true)));
  } else {
    const cap = term.charAt(0).toUpperCase() + term.slice(1);
    const snap = await getDocs(query(base, pf,
      where('surname_el', '>=', cap), where('surname_el', '<=', cap + RANGE_END),
      orderBy('surname_el'), limit(PICK_LIMIT)));
    docs = snap.docs;
  }
  return docs.map(d => parseMember(d.id, d.data())).filter(m => !m.deleted && m.firstName);
}

// ── Page ─────────────────────────────────────────────────────────────────────
export default function CompareClient() {
  const t = useTranslations('compare');
  const { data: session, status } = useSession();
  const router = useRouter();
  const params = useSearchParams();
  const withId = params.get('with') ?? '';

  const [me, setMe] = useState<MemberProfile | null>(null);
  const [meState, setMeState] = useState<'loading' | 'ok' | 'unlinked'>('loading');
  // Result of loading ?with=, keyed by id so a stale result is never shown.
  const [otherRes, setOtherRes] = useState<{ id: string; m: MemberProfile | null } | null>(null);
  const [ranks, setRanks] = useState<PantheonRanks | null>(null);

  useEffect(() => {
    if (status === 'loading') return;
    if (!session) router.replace('/login');
  }, [session, status, router]);

  const email = session?.user?.email ?? '';
  useEffect(() => {
    if (!email) return;
    let alive = true;
    loadMyMember(email)
      .then(m => { if (!alive) return; setMe(m); setMeState(m ? 'ok' : 'unlinked'); })
      .catch(e => { console.error('Compare: my member', e); if (alive) setMeState('unlinked'); });
    return () => { alive = false; };
  }, [email]);

  useEffect(() => {
    if (!email || !withId) return;
    let alive = true;
    getDoc(doc(db, 'members', withId))
      .then(snap => {
        if (!alive) return;
        const m = snap.exists() ? parseMember(withId, snap.data()) : null;
        const ok = !!m && !m.deleted && m.profileType === 'public';
        setOtherRes({ id: withId, m: ok ? m : null });
      })
      .catch(e => { console.error('Compare: other member', e); if (alive) setOtherRes({ id: withId, m: null }); });
    return () => { alive = false; };
  }, [email, withId]);
  const other = withId && otherRes?.id === withId ? otherRes.m : null;
  const otherState: 'idle' | 'loading' | 'ok' | 'unavailable' =
    !withId ? 'idle' : otherRes?.id !== withId ? 'loading' : other ? 'ok' : 'unavailable';

  useEffect(() => {
    if (!email) return;
    let alive = true;
    fetch('/api/pantheon-ranks')
      .then(r => (r.ok ? r.json() : null))
      .then(d => { if (alive && d?.km) setRanks(d as PantheonRanks); })
      .catch(() => {});
    return () => { alive = false; };
  }, [email]);

  // ── Guards (after all hooks) ──────────────────────────────────────────────
  const spinner = (
    <div className="min-h-screen bg-[#0A1628] flex items-center justify-center">
      <div className="w-8 h-8 border-2 border-cyan-500 border-t-transparent rounded-full animate-spin" />
    </div>
  );
  if (status === 'loading' || !session) return status === 'loading' ? spinner : null;
  if (meState === 'loading' || otherState === 'loading') return spinner;

  if (meState === 'unlinked' || !me) return (
    <Shell title={t('title')}>
      <div className="text-center py-16 bg-white/5 border border-white/10 rounded-2xl px-6">
        <div className="text-5xl mb-4">🔗</div>
        <p className="text-white/70 text-sm mb-6">{t('needLink')}</p>
        <Link href="/profile" className="inline-block bg-cyan-500 hover:bg-cyan-400 text-black font-bold px-6 py-3 rounded-full">
          {t('goToProfile')}
        </Link>
      </div>
    </Shell>
  );

  if (other && otherState === 'ok' && other.id !== me.id) return (
    <Shell title={t('title')}>
      <Duel key={other.id} me={me} other={other} ranks={ranks}
        onPickAnother={() => router.replace('/compare')} />
    </Shell>
  );

  return (
    <Shell title={t('pickTitle')}>
      {otherState === 'unavailable' && (
        <p className="text-amber-300/90 text-sm mb-4">⚠ {t('unavailable')}</p>
      )}
      <Picker excludeId={me.id} onPick={id => router.replace(`/compare?with=${encodeURIComponent(id)}`)} />
    </Shell>
  );
}

function Shell({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="min-h-screen bg-[#0A1628] px-4 sm:px-6 py-10">
      <div className="max-w-3xl mx-auto">
        <h1 className="text-2xl sm:text-3xl font-bold text-white mb-6">⇄ {title}</h1>
        {children}
      </div>
    </div>
  );
}

// ── Picker ───────────────────────────────────────────────────────────────────
function Picker({ excludeId, onPick }: { excludeId: string; onPick: (id: string) => void }) {
  const t = useTranslations('compare');
  const [term, setTerm] = useState('');
  // Search result keyed by its query; "busy" while it doesn't match the input.
  const [res, setRes] = useState<{ q: string; list: MemberProfile[] } | null>(null);
  const q = term.trim();
  const busy = !!q && res?.q !== q;
  const results = q && res?.q === q ? res.list : null;

  useEffect(() => {
    if (!q) return;
    let alive = true;
    const h = setTimeout(() => {
      searchPublic(q)
        .then(list => {
          if (!alive) return;
          // Exact registry-number match first, as in the app.
          const exact = (m: MemberProfile) => m.lepoteId === q || m.harId === q;
          setRes({ q, list: list.filter(m => m.id !== excludeId)
            .sort((a, b) => Number(exact(b)) - Number(exact(a))) });
        })
        .catch(e => { console.error('Compare search', e); if (alive) setRes({ q, list: [] }); });
    }, 350);
    return () => { alive = false; clearTimeout(h); };
  }, [q, excludeId]);

  return (
    <div>
      <input
        autoFocus
        value={term}
        onChange={e => setTerm(e.target.value)}
        placeholder={t('searchHint')}
        className="w-full bg-white/10 border border-white/20 text-white rounded-xl px-4 py-3 text-sm
          focus:outline-none focus:border-cyan-500/60 placeholder-white/35"
      />
      <p className="text-white/35 text-xs mt-2">{t('publicOnly')}</p>

      <div className="mt-5 flex flex-col gap-2">
        {!term.trim() && <p className="text-white/50 text-sm text-center py-10">{t('searchPrompt')}</p>}
        {term.trim() && busy && (
          <div className="flex justify-center py-10">
            <div className="w-6 h-6 border-2 border-cyan-500 border-t-transparent rounded-full animate-spin" />
          </div>
        )}
        {term.trim() && !busy && results?.length === 0 && (
          <p className="text-white/50 text-sm text-center py-10">{t('noMember')}</p>
        )}
        {!busy && results?.map(m => (
          <button key={m.id} onClick={() => onPick(m.id)}
            className="flex items-center justify-between gap-3 text-left bg-white/5 hover:bg-white/10
              border border-white/10 hover:border-cyan-500/50 rounded-xl px-4 py-3 transition-colors">
            <span className="flex items-center gap-3 min-w-0">
              <span className="text-2xl">{m.gender === 'F' ? '👩' : '👨'}</span>
              <span className="min-w-0">
                <span className="block text-white font-semibold truncate">{shortName(m)}</span>
                <span className="block text-white/40 text-xs font-mono">
                  {[m.lepoteId && m.lepoteId !== '0' ? `ΛΕ #${m.lepoteId}` : '', m.harId && m.harId !== '0' ? `HAR #${m.harId}` : '']
                    .filter(Boolean).join(' · ')}
                </span>
              </span>
            </span>
            <span className="text-cyan-300 text-sm shrink-0">⇄</span>
          </button>
        ))}
      </div>
    </div>
  );
}

// ── Duel ─────────────────────────────────────────────────────────────────────
const REVEAL_MS = 750;   // pause before the next round appears
const SETTLE_MS = 950;   // count-up time before a round's winner is shown

function Duel({ me, other, ranks, onPickAnother }: {
  me: MemberProfile; other: MemberProfile; ranks: PantheonRanks | null; onPickAnother: () => void;
}) {
  const t = useTranslations('compare');
  const rounds = useMemo(() => buildRounds(me, other, ranks), [me, other, ranks]);
  const N = rounds.length;
  // Client-only (the page shows a spinner until the session loads), so
  // matchMedia is safe here. Reduced motion: every round shown at once.
  const [reduced] = useState(() =>
    typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  const [shown, setShown] = useState(reduced ? N : 0);
  const [settled, setSettled] = useState(reduced ? N : 0);
  const listEnd = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (settled < shown) {
      const h = setTimeout(() => setSettled(shown), SETTLE_MS);
      return () => clearTimeout(h);
    }
    if (shown < N) {
      const h = setTimeout(() => setShown(s => s + 1), shown === 0 ? 500 : REVEAL_MS);
      return () => clearTimeout(h);
    }
  }, [shown, settled, N]);

  useEffect(() => {
    if (reduced || shown === 0) return;
    listEnd.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }, [shown, settled, reduced]);

  let myScore = 0, otherScore = 0;
  rounds.slice(0, settled).forEach(r => {
    const w = winnerOf(r);
    if (w === 1) myScore++;
    if (w === -1) otherScore++;
  });
  const finished = settled >= N;
  const final = finished ? Math.sign(myScore - otherScore) : 0;

  return (
    <div>
      <style>{'@keyframes cmpIn{from{opacity:0;transform:translateY(6px)}to{opacity:1;transform:none}}'}</style>
      {/* Scoreboard (sticky under the nav) */}
      <div className="sticky top-[73px] z-30 -mx-4 sm:mx-0 px-4 sm:px-0 pb-3 pt-2 bg-[#0A1628]/95 backdrop-blur">
        <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-3 bg-white/5 border border-white/15 rounded-2xl px-4 py-3">
          <Player m={me} lead={myScore > otherScore} winner={finished && final === 1} />
          <div className="text-center">
            <div className="text-white/40 text-[10px] uppercase tracking-widest">{t('score')}</div>
            <div className="text-white font-black text-3xl tabular-nums leading-tight">
              {myScore}<span className="text-white/30 mx-1.5">:</span>{otherScore}
            </div>
            <div className="text-white/35 text-[10px] tabular-nums">{Math.min(settled, N)} / {N}</div>
          </div>
          <Player m={other} lead={otherScore > myScore} winner={finished && final === -1} right />
        </div>
      </div>

      {/* Rounds */}
      <div className="flex flex-col gap-2 mt-2">
        {rounds.slice(0, shown).map((r, i) => (
          <RoundRow key={r.key} r={r} done={i < settled} animate={!reduced && i >= settled} />
        ))}
        <div ref={listEnd} />
      </div>

      {/* Result */}
      {finished && (
        <div className={`mt-6 text-center rounded-2xl px-6 py-8 border ${
          final === 0 ? 'bg-white/5 border-white/20' : 'bg-amber-400/10 border-amber-300/50'}`}>
          <div className="text-5xl mb-2">{final === 0 ? '🤝' : '🏆'}</div>
          <div className="text-white font-black text-2xl">
            {final === 0 ? t('tie') : t('winner')}
          </div>
          {final !== 0 && (
            <div className="text-white text-lg mt-1">{shortName(final === 1 ? me : other)}</div>
          )}
          <div className="text-white/60 text-sm mt-2 tabular-nums">{myScore} : {otherScore}</div>
        </div>
      )}

      {/* Controls */}
      <div className="flex flex-wrap justify-center gap-3 mt-6">
        {!finished ? (
          <button onClick={() => { setShown(N); setSettled(N); }}
            className="text-sm font-semibold px-4 py-2 rounded-full border border-white/25 text-white/80 hover:bg-white/10">
            ⏭ {t('showAll')}
          </button>
        ) : (
          <button onClick={() => { setSettled(0); setShown(0); }}
            className="text-sm font-semibold px-4 py-2 rounded-full border border-white/25 text-white/80 hover:bg-white/10">
            ↻ {t('replay')}
          </button>
        )}
        <button onClick={onPickAnother}
          className="text-sm font-semibold px-4 py-2 rounded-full border border-cyan-500/50 text-cyan-300 hover:bg-cyan-500/10">
          ⇄ {t('pickAnother')}
        </button>
        <Link href={`/members/${encodeURIComponent(other.id)}`}
          className="text-sm font-semibold px-4 py-2 rounded-full border border-white/25 text-white/80 hover:bg-white/10">
          👤 {t('viewProfile')}
        </Link>
      </div>
      {!ranks && <p className="text-white/30 text-xs text-center mt-4">{t('ranksUnavailable')}</p>}
    </div>
  );
}

function Player({ m, lead, winner, right = false }: { m: MemberProfile; lead: boolean; winner: boolean; right?: boolean }) {
  return (
    <div className={`min-w-0 flex items-center gap-2 ${right ? 'flex-row-reverse text-right' : ''}`}>
      <span className="text-2xl shrink-0">{winner ? '🏆' : m.gender === 'F' ? '👩' : '👨'}</span>
      <span className={`truncate text-sm sm:text-base ${lead || winner ? 'text-white font-bold' : 'text-white/60'}`}>
        {shortName(m)}
      </span>
    </div>
  );
}

function RoundRow({ r, done, animate }: { r: CompareRound; done: boolean; animate: boolean }) {
  const t = useTranslations('compare');
  const w = done ? winnerOf(r) : 0;
  const label = r.label ?? t(`round_${r.key}`);
  return (
    <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-2 bg-white/[0.04] border border-white/10 rounded-xl px-3 py-2.5
      motion-safe:animate-[cmpIn_.35s_ease-out]">
      <Side r={r} side="me" win={w === 1} lose={w === -1} animate={animate} />
      <div className="text-center px-1 max-w-[9rem]">
        <div className="text-lg leading-none">{r.icon}</div>
        <div className="text-white/55 text-[11px] leading-tight mt-1">{label}</div>
        {done && w === 0 && <div className="text-white/40 text-xs mt-0.5" aria-label="tie">=</div>}
      </div>
      <Side r={r} side="other" win={w === -1} lose={w === 1} animate={animate} />
    </div>
  );
}

function Side({ r, side, win, lose, animate }: {
  r: CompareRound; side: 'me' | 'other'; win: boolean; lose: boolean; animate: boolean;
}) {
  const v = side === 'me' ? r.me : r.other;
  const right = side === 'other';
  return (
    <div className={`flex items-center gap-1.5 min-w-0 ${right ? 'justify-start' : 'justify-end'}`}>
      {win && !right && <span className="text-white text-sm" aria-hidden>✓</span>}
      <span className={`tabular-nums transition-all duration-300 ${
        win ? 'text-white font-black text-lg' : lose ? 'text-white/35 text-base' : 'text-white/80 text-base font-semibold'}`}>
        <Value r={r} v={v} animate={animate} />
      </span>
      {win && right && <span className="text-white text-sm" aria-hidden>✓</span>}
    </div>
  );
}

function Value({ r, v, animate }: { r: CompareRound; v: number | null; animate: boolean }) {
  const locale = useLocale();
  const n = useCountUp(r.kind === 'date' ? 0 : (v ?? 0), animate && r.kind !== 'date');
  if (r.kind === 'date') return <>{monthLabel(v, locale)}</>;
  if (r.kind === 'rank') {
    if (!v) return <>—</>;
    return <>#{Math.round(n)}<span className="text-[10px] opacity-60"> / {r.rankTotal}</span></>;
  }
  return <>{Math.round(n).toLocaleString(locale === 'el' ? 'el-GR' : 'en-US')}{r.suffix ?? ''}</>;
}

function useCountUp(target: number, animate: boolean): number {
  const [cur, setCur] = useState(animate ? 0 : target);
  useEffect(() => {
    if (!animate) return;
    let raf = 0;
    const start = performance.now();
    const dur = SETTLE_MS - 150;
    const step = (now: number) => {
      const p = Math.min(1, (now - start) / dur);
      setCur(target * (1 - Math.pow(1 - p, 3)));
      if (p < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [target, animate]);
  return animate ? cur : target;
}
