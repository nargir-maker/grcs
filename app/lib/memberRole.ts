// Member roles from members.account_type, as the mobile app reads them
// (greek_brevets_tracker lib/utils/ui_helpers.dart):
//   'admin'            → administrator (exact match)
//   '...supporter...'  → financial supporter (substring, case-insensitive)
//   '...tester...'     → beta tester (substring, case-insensitive)
// The combined value 'supporter_tester' counts as both supporter and tester.
// account_type is set by hand in Firestore / the admin editor; the site only reads it.

export const isAdminAccount = (accountType?: string | null) => accountType === 'admin';

export const isSupporter = (accountType?: string | null) =>
  !!accountType && accountType.toLowerCase().includes('supporter');

export const isTester = (accountType?: string | null) =>
  !!accountType && accountType.toLowerCase().includes('tester');
