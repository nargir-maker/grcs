import { getServerSession } from 'next-auth';
import { adminDb } from '@/app/lib/firebaseAdmin';

export async function isAdmin(email: string): Promise<boolean> {
  if (!adminDb) return false;
  const usersSnap = await adminDb
    .collection('users')
    .where('email', '==', email)
    .limit(1)
    .get();
  if (usersSnap.empty) return false;
  const linkedId = usersSnap.docs[0].data().linkedLegacyMemberId?.toString() ?? '';
  if (!linkedId) return false;
  const memberSnap = await adminDb.collection('members').doc(linkedId).get();
  if (!memberSnap.exists) return false;
  return (memberSnap.data()?.account_type?.toString() ?? '') === 'admin';
}

export async function requireAdminEmail(): Promise<string | null> {
  const session = await getServerSession();
  if (!session?.user?.email) return null;
  if (!(await isAdmin(session.user.email))) return null;
  return session.user.email;
}
