// International Super Randonneur, as the app records it. ISR is never derived
// from history (history has no country, and most foreign brevets are missing):
// LRM awards it on application, and the app's admin import writes
//   members/{id}.stats.isr       count, stored as a string like the other stats
//   members/{id}.stats.isr_list  certificates, sorted by number
export type IsrCert = {
  c: string;      // certificate number
  e?: string;     // elevated: '600' | '1000' | '1200'
  k?: string;     // continents: '2C' | '3C' | '4C'
  cc?: string[];  // countries
  y?: string;     // year awarded
  src?: string;
};

export function parseIsr(stats: Record<string, unknown> | undefined): { isrCount: number; isrList: IsrCert[] } {
  const raw = stats?.isr_list;
  const isrList = Array.isArray(raw)
    ? raw.filter((x): x is IsrCert => !!x && typeof x === 'object' && 'c' in x)
    : [];
  const count = parseInt(String(stats?.isr ?? '0')) || 0;
  return { isrCount: Math.max(count, isrList.length), isrList };
}

// «ISR #309 · 1200 · 4C · 2025»
export function isrCertLine(c: IsrCert): string {
  return [`ISR #${c.c}`, c.e, c.k, c.y].filter(Boolean).join(' · ');
}
