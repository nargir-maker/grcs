'use client';

// app/admin/organizers/[id]/page.tsx
// Admin — approve or reject a single organizer application.

import { useEffect, useState } from 'react';
import { useSession } from 'next-auth/react';
import { useParams } from 'next/navigation';
import { useRouter } from '@/i18n/navigation';
import { doc, getDoc, collection, query, where, getDocs } from 'firebase/firestore';
import { db } from '@/app/lib/firebase';
import { Link } from '@/i18n/navigation';

interface Application {
  id: string;
  email: string;
  fullName: string;
  phone: string;
  clubId: string;
  clubName: string;
  status: string;
  adminDecisionBy: string | null;
  adminDecisionAt: string | null;
  rejectionReason: string | null;
  createdAt: string | null;
  lastLoginAt: string | null;
}

export default function AdminOrganizerDetailPage() {
  const { data: session, status } = useSession();
  const router = useRouter();
  const params = useParams();
  const id = params.id as string;

  const [authorized, setAuthorized] = useState(false);
  const [checking, setChecking] = useState(true);
  const [loading, setLoading] = useState(true);
  const [app, setApp] = useState<Application | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [deciding, setDeciding] = useState(false);
  const [showRejectForm, setShowRejectForm] = useState(false);
  const [rejectionReason, setRejectionReason] = useState('');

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
      await loadApplication();
    } catch (e) {
      console.error('Admin check error:', e);
      router.replace('/');
    } finally {
      setChecking(false);
    }
  }

  async function loadApplication() {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch('/api/admin/organizer-applications/get', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? 'Load failed');
      setApp(json.application);
    } catch (e: any) {
      console.error('Organizer application load error:', e);
      setError(e.message ?? 'Σφάλμα φόρτωσης');
    } finally {
      setLoading(false);
    }
  }

  async function decide(decision: 'approve' | 'reject') {
    setDeciding(true);
    setError(null);
    try {
      const res = await fetch('/api/admin/organizer-applications/decide', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id, decision, rejectionReason: decision === 'reject' ? rejectionReason : undefined }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? 'Decision failed');
      await loadApplication();
      setShowRejectForm(false);
    } catch (e: any) {
      console.error('Organizer application decide error:', e);
      setError(e.message ?? 'Σφάλμα απόφασης');
    } finally {
      setDeciding(false);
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
      <div className="max-w-2xl mx-auto">

        <div className="mb-8">
          <Link href="/admin/organizers" className="text-cyan-400 text-xs hover:underline mb-2 inline-block">
            ← Διοργανωτές
          </Link>
          <div className="flex items-center gap-3 mb-2">
            <span className="text-2xl">🏁</span>
            <h1 className="text-2xl font-bold text-white">Αίτηση Διοργανωτή</h1>
          </div>
        </div>

        {loading ? (
          <div className="flex justify-center py-16">
            <div className="w-8 h-8 border-2 border-cyan-500 border-t-transparent rounded-full animate-spin" />
          </div>
        ) : !app ? (
          <p className="text-white/30 text-sm text-center py-16">Δεν βρέθηκε</p>
        ) : (
          <div className="space-y-6">
            <Section title="Στοιχεία">
              <Field label="Ονοματεπώνυμο" value={app.fullName} />
              <Field label="Email" value={app.email} />
              <Field label="Τηλέφωνο" value={app.phone} />
              <Field label="Σύλλογος" value={app.clubName} />
              <Field label="Κατάσταση" value={app.status} />
              {app.createdAt && <Field label="Ημ. αίτησης" value={new Date(app.createdAt).toLocaleString('el-GR')} />}
            </Section>

            {app.status === 'pending_admin_approval' && (
              <Section title="Απόφαση">
                {!showRejectForm ? (
                  <div className="flex gap-3">
                    <button
                      onClick={() => decide('approve')}
                      disabled={deciding}
                      className="flex-1 bg-green-600 hover:bg-green-500 disabled:opacity-50
                        text-white font-bold rounded-xl px-4 py-3 text-sm transition-colors"
                    >
                      {deciding ? '...' : '✓ Έγκριση'}
                    </button>
                    <button
                      onClick={() => setShowRejectForm(true)}
                      disabled={deciding}
                      className="flex-1 bg-red-600/80 hover:bg-red-500 disabled:opacity-50
                        text-white font-bold rounded-xl px-4 py-3 text-sm transition-colors"
                    >
                      ✕ Απόρριψη
                    </button>
                  </div>
                ) : (
                  <div className="space-y-3">
                    <textarea
                      value={rejectionReason}
                      onChange={e => setRejectionReason(e.target.value)}
                      placeholder="Λόγος απόρριψης (προαιρετικό)"
                      rows={3}
                      className="w-full bg-white/5 border border-white/10 text-white rounded-xl px-4 py-3 text-sm
                        focus:outline-none focus:border-cyan-500/50 resize-y"
                    />
                    <div className="flex gap-3">
                      <button
                        onClick={() => decide('reject')}
                        disabled={deciding}
                        className="flex-1 bg-red-600 hover:bg-red-500 disabled:opacity-50
                          text-white font-bold rounded-xl px-4 py-3 text-sm transition-colors"
                      >
                        {deciding ? '...' : 'Επιβεβαίωση απόρριψης'}
                      </button>
                      <button
                        onClick={() => setShowRejectForm(false)}
                        className="flex-1 bg-white/5 border border-white/10 text-white/60 hover:text-white
                          rounded-xl px-4 py-3 text-sm transition-colors"
                      >
                        Ακύρωση
                      </button>
                    </div>
                  </div>
                )}
              </Section>
            )}

            {app.status !== 'pending_admin_approval' && (
              <Section title="Απόφαση">
                <Field label="Από" value={app.adminDecisionBy ?? '—'} />
                <Field label="Ημ/νία" value={app.adminDecisionAt ? new Date(app.adminDecisionAt).toLocaleString('el-GR') : '—'} />
                {app.rejectionReason && <Field label="Λόγος" value={app.rejectionReason} />}
              </Section>
            )}

            {error && <p className="text-red-400 text-sm">{error}</p>}
          </div>
        )}
      </div>
    </div>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div>
      <h2 className="text-cyan-400 text-xs font-bold tracking-wide mb-3">{title}</h2>
      <div className="space-y-3">{children}</div>
    </div>
  );
}

function Field({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <label className="text-white/50 text-xs mb-1 block">{label}</label>
      <p className="text-white text-sm bg-white/5 border border-white/10 rounded-xl px-4 py-2.5">{value}</p>
    </div>
  );
}
