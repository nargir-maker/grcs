'use client';

// app/lib/useMyHistory.ts
// The signed-in rider's brevet history (members/{linkedLegacyMemberId}
// stats.history_raw), keyed by year. Same lookup as /profile: users doc by
// email → linkedLegacyMemberId → members doc. Read-only.
//   undefined = still loading, null = not signed in / no linked member.

import { useEffect, useState } from 'react';
import { useSession } from 'next-auth/react';
import { collection, doc, getDoc, getDocs, query, where } from 'firebase/firestore';
import { db } from '@/app/lib/firebase';

export interface HistoryEvent {
  n: string;   // title
  d: number;   // distance
  t: string;   // type (BRM, HBS, FLC, …)
  dt: string;  // Greek date text ("12 Μαΐ 2026")
  acp: string; // ΛΕ.ΠΟ.Τ.Ε. / ACP homologation, '' if none
  har: string; // HAR number, '' if none
  rt: string;  // result time, or 'DNF' / 'DNS'
  as: number;  // ascent in metres, 0 if unknown
}

export type MyHistory = Record<string, HistoryEvent[]>;

const str = (v: unknown) => (v ?? '').toString();

export function useMyHistory(): MyHistory | null | undefined {
  const { data: session, status } = useSession();
  const email = session?.user?.email ?? null;
  // Result tagged with the email it was loaded for, so a stale one never shows.
  const [loaded, setLoaded] = useState<{ email: string; history: MyHistory | null } | null>(null);

  useEffect(() => {
    if (!email) return;
    let cancelled = false;
    const setHistory = (history: MyHistory | null) => { if (!cancelled) setLoaded({ email, history }); };
    (async () => {
      try {
        const users = await getDocs(query(collection(db, 'users'), where('email', '==', email)));
        const linkedId = users.empty ? '' : str(users.docs[0].data().linkedLegacyMemberId);
        if (!linkedId) { setHistory(null); return; }
        const snap = await getDoc(doc(db, 'members', linkedId));
        const rawStr = snap.exists() ? snap.data().stats?.history_raw : undefined;
        const out: MyHistory = {};
        if (rawStr) {
          const decoded = JSON.parse(rawStr);
          const raw = decoded.history ?? decoded;
          for (const [year, val] of Object.entries<{ events?: Record<string, unknown>[] }>(raw)) {
            out[year] = (val?.events ?? []).map((e) => ({
              n: str(e.n), d: parseFloat(str(e.d)) || 0, t: str(e.t), dt: str(e.dt),
              acp: str(e.acp).trim(), har: str(e.har).trim(), rt: str(e.rt).trim(),
              as: parseFloat(str(e.as)) || 0,
            }));
          }
        }
        setHistory(snap.exists() ? out : null);
      } catch (e) {
        console.error('Failed to load my history:', e);
        setHistory(null);
      }
    })();
    return () => { cancelled = true; };
  }, [email]);

  if (status === 'loading') return undefined;
  if (!email) return null;
  return loaded?.email === email ? loaded.history : undefined;
}
