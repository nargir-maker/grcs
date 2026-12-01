'use client';

import { useState, useEffect } from 'react';
import { collection, getDocs } from 'firebase/firestore';
import { db } from '@/app/lib/firebase';
import { Link } from '@/i18n/navigation';
import { useTranslations } from 'next-intl';

interface Club {
  id: string;
  shortNameGr: string;
  shortNameEn: string;
}

export default function OrganizerRegisterPage() {
  const t = useTranslations('organizerRegister');

  const [clubs, setClubs] = useState<Club[]>([]);
  const [clubsLoading, setClubsLoading] = useState(true);

  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [clubId, setClubId] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');

  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [done, setDone] = useState(false);

  useEffect(() => {
    getDocs(collection(db, 'clubs'))
      .then(snap => {
        const data: Club[] = snap.docs
          .map(d => ({
            id: d.id,
            shortNameGr: d.data().CLUB_NAME_SHORT_GR ?? d.id,
            shortNameEn: d.data().ACP_CLUB_NAME_EN ?? '',
          }))
          .sort((a, b) => a.shortNameGr.localeCompare(b.shortNameGr, 'el'));
        setClubs(data);
        if (data.length > 0) setClubId(data[0].id);
      })
      .catch(() => {})
      .finally(() => setClubsLoading(false));
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');

    if (!fullName.trim() || !email.trim() || !phone.trim() || !clubId) {
      setError(t('missingFieldsError'));
      return;
    }
    if (password.length < 8) {
      setError(t('weakPasswordError'));
      return;
    }
    if (password !== confirmPassword) {
      setError(t('passwordMismatchError'));
      return;
    }

    setLoading(true);
    try {
      const res = await fetch('/api/organizer/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fullName: fullName.trim(),
          email: email.trim(),
          phone: phone.trim(),
          clubId,
          password,
        }),
      });
      if (res.status === 409) {
        setError(t('alreadyAppliedError'));
        return;
      }
      if (!res.ok) {
        setError(t('genericError'));
        return;
      }
      setDone(true);
    } catch {
      setError(t('genericError'));
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-900 via-blue-950 to-slate-900 flex items-center justify-center p-4">
      <div className="absolute inset-0 opacity-5"
        style={{
          backgroundImage: `radial-gradient(circle at 2px 2px, white 1px, transparent 0)`,
          backgroundSize: '40px 40px',
        }}
      />

      <div className="relative w-full max-w-lg">
        <div className="rounded-3xl border border-white/20 shadow-2xl overflow-hidden
          bg-gradient-to-t from-white/5 to-white/10">

          <div className="text-center px-6 pt-8 pb-2">
            <h1 className="text-2xl font-bold text-white tracking-wide">GRC Platform</h1>
            <p className="text-blue-300 text-sm mt-1">Greek Randonneuring Community</p>
          </div>

          <div className="bg-white/10 backdrop-blur-md border-t border-white/20 p-8">
            {done ? (
              <div className="text-center">
                <div className="text-4xl mb-3">⏳</div>
                <h2 className="text-white font-semibold text-lg mb-2">{t('doneTitle')}</h2>
                <p className="text-blue-200 text-sm">{t('doneBody')}</p>
                <Link href="/login"
                  className="inline-block mt-6 text-purple-300 hover:text-white text-sm transition-colors">
                  ← {t('backToLogin')}
                </Link>
              </div>
            ) : (
              <>
                <div className="text-center mb-6">
                  <div className="text-4xl mb-3">🏁</div>
                  <h2 className="text-white font-semibold text-lg">{t('title')}</h2>
                  <p className="text-purple-200 text-sm mt-1">{t('subtitle')}</p>
                </div>

                <form onSubmit={handleSubmit} className="flex flex-col gap-4">
                  <div>
                    <label className="text-purple-200 text-xs font-semibold uppercase tracking-wider mb-1.5 block">
                      {t('fullNameLabel')}
                    </label>
                    <input
                      value={fullName}
                      onChange={e => setFullName(e.target.value)}
                      className="w-full bg-white/10 border border-purple-400/40 text-white rounded-xl
                        px-4 py-3 text-sm focus:outline-none focus:border-purple-400 focus:ring-1 focus:ring-purple-400/50"
                    />
                  </div>

                  <div>
                    <label className="text-purple-200 text-xs font-semibold uppercase tracking-wider mb-1.5 block">
                      {t('emailLabel')}
                    </label>
                    <input
                      type="email"
                      value={email}
                      onChange={e => setEmail(e.target.value)}
                      autoComplete="email"
                      className="w-full bg-white/10 border border-purple-400/40 text-white rounded-xl
                        px-4 py-3 text-sm focus:outline-none focus:border-purple-400 focus:ring-1 focus:ring-purple-400/50"
                    />
                  </div>

                  <div>
                    <label className="text-purple-200 text-xs font-semibold uppercase tracking-wider mb-1.5 block">
                      {t('phoneLabel')}
                    </label>
                    <input
                      type="tel"
                      value={phone}
                      onChange={e => setPhone(e.target.value)}
                      className="w-full bg-white/10 border border-purple-400/40 text-white rounded-xl
                        px-4 py-3 text-sm focus:outline-none focus:border-purple-400 focus:ring-1 focus:ring-purple-400/50"
                    />
                  </div>

                  <div>
                    <label className="text-purple-200 text-xs font-semibold uppercase tracking-wider mb-1.5 block">
                      {t('clubLabel')}
                    </label>
                    {clubsLoading ? (
                      <div className="flex items-center gap-2 py-3 text-purple-300 text-sm">
                        <div className="w-4 h-4 border-2 border-purple-400 border-t-transparent rounded-full animate-spin" />
                        {t('loadingClubs')}
                      </div>
                    ) : (
                      <select
                        value={clubId}
                        onChange={e => setClubId(e.target.value)}
                        className="w-full bg-white/10 border border-purple-400/40 text-white rounded-xl
                          px-4 py-3 text-sm focus:outline-none focus:border-purple-400
                          focus:ring-1 focus:ring-purple-400/50
                          [&>option]:bg-slate-800 [&>option]:text-white"
                      >
                        {clubs.map(c => (
                          <option key={c.id} value={c.id}>
                            {c.shortNameGr}{c.shortNameEn ? ` · ${c.shortNameEn}` : ''}
                          </option>
                        ))}
                      </select>
                    )}
                  </div>

                  <div>
                    <label className="text-purple-200 text-xs font-semibold uppercase tracking-wider mb-1.5 block">
                      {t('passwordLabel')}
                    </label>
                    <input
                      type="password"
                      value={password}
                      onChange={e => setPassword(e.target.value)}
                      autoComplete="new-password"
                      placeholder="••••••••"
                      className="w-full bg-white/10 border border-purple-400/40 text-white
                        placeholder-purple-300/50 rounded-xl px-4 py-3 text-sm
                        focus:outline-none focus:border-purple-400 focus:ring-1 focus:ring-purple-400/50"
                    />
                  </div>

                  <div>
                    <label className="text-purple-200 text-xs font-semibold uppercase tracking-wider mb-1.5 block">
                      {t('confirmPasswordLabel')}
                    </label>
                    <input
                      type="password"
                      value={confirmPassword}
                      onChange={e => setConfirmPassword(e.target.value)}
                      autoComplete="new-password"
                      placeholder="••••••••"
                      className="w-full bg-white/10 border border-purple-400/40 text-white
                        placeholder-purple-300/50 rounded-xl px-4 py-3 text-sm
                        focus:outline-none focus:border-purple-400 focus:ring-1 focus:ring-purple-400/50"
                    />
                  </div>

                  {error && (
                    <div className="flex items-center gap-2 text-red-300 text-sm
                      bg-red-500/10 border border-red-400/30 rounded-lg px-3 py-2">
                      <span>⚠️</span><span>{error}</span>
                    </div>
                  )}

                  <button
                    type="submit"
                    disabled={loading || clubsLoading}
                    className="w-full py-3.5 bg-purple-600 hover:bg-purple-500 text-white font-semibold
                      rounded-xl shadow-lg transition-all duration-200 disabled:opacity-50
                      disabled:cursor-not-allowed flex items-center justify-center gap-2"
                  >
                    {loading ? (
                      <div className="w-4 h-4 border-2 border-white/50 border-t-white rounded-full animate-spin" />
                    ) : t('submit')}
                  </button>
                </form>

                <Link href="/login"
                  className="block text-center mt-5 text-purple-300/60 hover:text-white text-xs transition-colors">
                  ← {t('backToLogin')}
                </Link>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
