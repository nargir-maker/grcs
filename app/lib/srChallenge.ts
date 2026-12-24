// Super Randonnées challenges 10 / 20 / 30 / 40 SR (Provence Randonneurs), as
// the app records them. Never derived from history (foreign SRs are missing):
// the app's admin import reads the Honor Lists and writes
//   members/{id}.stats.sr_challenge       highest level, a string ("10".."40")
//   members/{id}.stats.sr_challenge_list  entries, sorted by level then N°
export type SrChallengeEntry = {
  c: string;        // N° on that level's Honor List
  t: number;        // level: 10 | 20 | 30 | 40
  y?: string;       // year awarded
  rando?: boolean;  // «10 Rando»: all as Randonneur, within 60 h
  routes?: boolean; // «10 Routes»: 10 different routes
  src?: string;
};

export function parseSrChallenge(stats: Record<string, unknown> | undefined): {
  srChallenge: number; srChallengeList: SrChallengeEntry[];
} {
  const raw = stats?.sr_challenge_list;
  const srChallengeList = Array.isArray(raw)
    ? raw.filter((x): x is SrChallengeEntry => !!x && typeof x === 'object' && 'c' in x && 't' in x)
    : [];
  const level = parseInt(String(stats?.sr_challenge ?? '0')) || 0;
  const listMax = srChallengeList.reduce((m, e) => Math.max(m, Number(e.t) || 0), 0);
  return { srChallenge: Math.max(level, listMax), srChallengeList };
}

// «10× #14 · 2020 · Rando»
export function srChallengeLine(e: SrChallengeEntry): string {
  return [`${e.t}× #${e.c}`, e.y, e.rando && 'Rando', e.routes && 'Routes'].filter(Boolean).join(' · ');
}
