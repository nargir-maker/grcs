// The organizer of a brevet in history_raw (`og`) is usually the club's short
// name («Π.Ε.Π.Α.») but sometimes its numeric club id («650001»), so the same
// organizer would show up twice, once as a bare code. This turns either form
// into one organizer, named from the `clubs` collection (document id = club
// id, CLUB_NAME_SHORT_GR / CLUB_NAME_SHORT_EN). Names that match no club are
// kept as written.

export interface ClubName { id: string; gr?: string; en?: string }
export interface Organizer { id: string | null; name: string }

// Legacy numeric ids for the same club.
const ID_ALIASES: Record<string, string> = { '65999': '659999' };

// Other spellings found in history for a known club.
const NAME_ALIASES: Record<string, string> = {
  'Π.Α.Σ. ΘΕΣΣΑΛΟΝΙΚΗΣ': '650061',
  'AUDAX RAND. PEPA': '650001',
  'A.S. ATLANTIDA': '650090',
  'INDIVIDUEL': '650099',
  'P.A.O. KIFISIAS': '650012',
  'P.A.O.KIFISIAS': '650012',
  'PROTEAS': '650014',
  'ΑΡΜΕΝΙΚΗ': '650096',
};

// Individual H.A.R. organizers are stored as «ΣΤΡΑΤΟΣ ΠΑΪΣΙΟΣ (HAR)»; history
// writes just the name.
const stripHar = (s: string) => s.replace(/\s*\(HAR\)\s*$/i, '').trim();
const norm = (s: string) =>
  stripHar(s).normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase().replace(/\s+/g, ' ').trim();

export function clubNamesFrom(docs: { id: string; data(): Record<string, unknown> }[]): ClubName[] {
  return docs.map((d) => {
    const x = d.data();
    return { id: d.id, gr: (x.CLUB_NAME_SHORT_GR as string) || undefined, en: (x.CLUB_NAME_SHORT_EN as string) || undefined };
  });
}

export function organizerResolver(clubs: ClubName[]): (og: unknown) => Organizer | null {
  const byId = new Map<string, Organizer>();
  const byName = new Map<string, Organizer>();
  for (const c of clubs) {
    const o: Organizer = { id: c.id, name: stripHar(c.gr || c.en || c.id) };
    byId.set(c.id, o);
    for (const n of [c.gr, c.en]) if (n && !byName.has(norm(n))) byName.set(norm(n), o);
  }
  for (const [n, id] of Object.entries(NAME_ALIASES)) {
    const o = byId.get(id);
    if (o && !byName.has(norm(n))) byName.set(norm(n), o);
  }
  const memo = new Map<string, Organizer | null>();
  return (og) => {
    const raw = (og ?? '').toString().trim();
    let hit = memo.get(raw);
    if (hit !== undefined) return hit;
    if (!raw) hit = null;
    else if (/^\d+$/.test(raw)) hit = byId.get(ID_ALIASES[raw] ?? raw) ?? { id: raw, name: raw };
    else hit = byName.get(norm(raw)) ?? { id: null, name: raw };
    memo.set(raw, hit);
    return hit;
  };
}
