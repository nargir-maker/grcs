// What a brevet's type code reads as on the site. The codes ('BRM', …) stay as
// they are in Firestore, shared with the app; only the label changes.
// «BRM» belongs to ACP (ΛΕ.ΠΟ.Τ.Ε. in Greece), so a BRM-coded brevet certified
// only by H.A.R. reads «Brevet». ACP ones, including 100 Years, keep «BRM».
export function isHarCert(cert: string | null | undefined): boolean {
  return (cert ?? '').replace(/\./g, '').trim().toUpperCase() === 'HAR';
}

export function brevetTypeLabel(type: string | null | undefined, harOnly: boolean): string {
  const t = (type ?? '').trim();
  return harOnly && t.toUpperCase() === 'BRM' ? 'Brevet' : t;
}
