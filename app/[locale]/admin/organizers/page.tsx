'use client';

// app/admin/organizers/page.tsx
// Admin — review organizer account applications (registration + approval queue).

import { useEffect, useState } from 'react';
import { useSession } from 'next-auth/react';
import { useRouter } from '@/i18n/navigation';
import { doc, getDoc, collection, query, where, getDocs } from 'firebase/firestore';
import { db } from '@/app/lib/firebase';
import { Link } from '@/i18n/navigation';

type StatusFilter = 'pending_admin_approval' | 'approved' | 'rejected' | 'all';

interface Application {
  id: string;
  email: string;
  fullName: string;
  phone: string;
  clubId: string;
  clubName: string;
  status: string;
  createdAt: string | null;
}

const TABS: { value: StatusFilter; label: string }[] = [
  { value: 'pending_admin_approval', label: 'Προς έγκριση' },
  { value: 'approved', label: 'Εγκεκριμένοι' },
  { value: 'rejected', label: 'Απορριφθέντες' },
  { value: 'all', label: 'Όλοι' },
];

const STATUS_BADGE: Record<string, string> = {
  pending_admin_approval: 'bg-amber-500/20 text-amber-300 border border-amber-500/30',
  approved: 'bg-green-500/20 text-green-400 border border-green-500/30',
  rejected: 'bg-red-500/20 text-red-400 border border-red-500/30',
};

export default function AdminOrganizersPage() {
  const { data: session, status } = useSession();
  const router = useRouter();

  const [authorized, setAuthorized] = useState(false);
  const [checking, setChecking] = useState(true);

  const [tab, setTab] = useState<StatusFilter>('pending_admin_approval');
  const [applications, setApplications] = useState<Application[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (status === 'loading') return;
    if (!session?.user?.email) { router.replace('/'); return; }
    checkAdmin(session.user.email);
  }, [session, status]);

  async function checkAdmin(email: string) {
    try {
      const usersSnap = await getDocs(query(collection(db, 'users'), where('email', '==', email)));
      if (usersSnap.empty) { router.replace('/'); return; }

      const linkedId = usersSnap.docs[0].data().linkedLegacyMemberId?.toString() ?? '';
      if (!linkedId) { router.replace('/'); return; }

      const memberSnap = await getDoc(doc(db, 'members', linkedId));
      if (!memberSnap.exists()) { router.replace('/'); return; }

      if ((memberSnap.data().account_type?.toString() ?? 'user') !== 'admin') { router.replace('/'); return; }

      setAuthorized(true);
    } catch (e) {
      console.error('Admin check error:', e);
      router.replace('/');
    } finally {
      setChecking(false);
    }
  }

  useEffect(() => {
    if (!authorized) return;
    loadApplications();
  }, [authorized, tab]);

  async function loadApplications() {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch('/api/admin/organizer-applications/list', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: tab }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? 'Load failed');
      setApplications(json.applications ?? []);
    } catch (e: any) {
      console.error('Organizer applications load error:', e);
      setError(e.message ?? 'Σφάλμα φόρτωσης');
    } finally {
      setLoading(false);
    }
  }

  if (checking || status === 'loading') {
    return (
      <div className="min-h-screen bg-[#0A1628] flex items-center justify-center">
        <div className="w-8 h-8 border-2 border-cyan-500 border-t-transparent rounded-full animate-spin" />
      </div>
    );
  }
  if (!authorized) return null;

  return (
    <div className="min-h-screen bg-[#0A1628] px-6 py-12">
      <div className="max-w-3xl mx-auto">

        <div className="mb-8">
          <div className="flex items-center gap-3 mb-2">
            <span className="text-2xl">🏁</span>
            <h1 className="text-3xl font-bold text-white">Διοργανωτές</h1>
            <span className="text-xs bg-red-500/20 text-red-400 border border-red-500/30
              px-2 py-1 rounded-full font-bold">ADMIN</span>
          </div>
          <p className="text-white/40 text-sm">Αιτήσεις εγγραφής διοργανωτών προς έγκριση</p>
          <Link href="/admin" className="text-cyan-400 text-xs hover:underline mt-1 inline-block">
            ← Admin Panel
          </Link>
        </div>

        <div className="flex gap-1 bg-white/5 border border-white/10 rounded-xl p-1 mb-6 w-fit">
          {TABS.map(t => (
            <button
              key={t.value}
              onClick={() => setTab(t.value)}
              className={`px-3 py-2 rounded-lg text-xs font-bold transition-all ${
                tab === t.value ? 'bg-cyan-500 text-black' : 'text-white/50 hover:text-white'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        {error && <p className="text-red-400 text-sm mb-4">{error}</p>}

        {loading ? (
          <div className="flex justify-center py-16">
            <div className="w-8 h-8 border-2 border-cyan-500 border-t-transparent rounded-full animate-spin" />
          </div>
        ) : applications.length === 0 ? (
          <p className="text-white/30 text-sm text-center py-16">Δεν υπάρχουν αιτήσεις σε αυτή την κατηγορία</p>
        ) : (
          <div className="bg-white/5 border border-white/10 rounded-2xl divide-y divide-white/5 overflow-hidden">
            {applications.map(a => (
              <Link
                key={a.id}
                href={`/admin/organizers/${a.id}`}
                className="flex items-center justify-between px-5 py-3 hover:bg-white/5 transition-colors"
              >
                <div className="min-w-0">
                  <p className="text-white text-sm font-medium truncate">{a.fullName}</p>
                  <p className="text-white/40 text-xs truncate">{a.clubName} · {a.email}</p>
                </div>
                <div className="flex items-center gap-2 shrink-0 ml-3">
                  <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${STATUS_BADGE[a.status] ?? ''}`}>
                    {a.status}
                  </span>
                  <span className="text-white/30 text-xs">→</span>
                </div>
              </Link>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
