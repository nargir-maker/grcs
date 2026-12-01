'use client';

import { createContext, useContext } from 'react';
import { useSession, signIn, signOut } from 'next-auth/react';
import { useLocale } from 'next-intl';
import { routing } from '@/i18n/routing';

export interface OrganizerSession {
  role: 'organizer';
  clubId: string;
  clubNameGr: string;
  clubNameEn: string;
  clubFullNameGr: string;
  accountId: string;
  fullName: string;
  phone: string;
  loginAt: string;
}

interface AuthContextType {
  user: { name?: string | null; email?: string | null; image?: string | null } | null;
  loading: boolean;
  signInWithGoogle: () => Promise<void>;
  logout: () => Promise<void>;
  organizer: OrganizerSession | null;
  isOrganizer: boolean;
  organizerLoaded: boolean;   // true once the NextAuth session has settled
  logoutOrganizer: () => void;
}

const AuthContext = createContext<AuthContextType>({
  user: null,
  loading: true,
  signInWithGoogle: async () => {},
  logout: async () => {},
  organizer: null,
  isOrganizer: false,
  organizerLoaded: false,
  logoutOrganizer: () => {},
});

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const { data: session, status } = useSession();
  const locale = useLocale();
  const withLocale = (path: string) =>
    locale === routing.defaultLocale ? path : `/${locale}${path}`;

  const signInWithGoogle = async () => {
     await signIn('google', { callbackUrl: withLocale('/profile') }, { prompt: 'select_account' });
  };

  const logout = async () => {
     await signOut({ callbackUrl: withLocale('/') });
  };

  const sessionUser = session?.user as any;
  const isOrganizer = !!sessionUser?.isOrganizer;

  const organizer: OrganizerSession | null = isOrganizer ? {
    role: 'organizer',
    clubId: sessionUser.organizerClubId ?? '',
    clubNameGr: sessionUser.clubNameGr ?? '',
    clubNameEn: sessionUser.clubNameEn ?? '',
    clubFullNameGr: sessionUser.clubFullNameGr ?? '',
    accountId: sessionUser.organizerAccountId ?? '',
    fullName: sessionUser.organizerFullName ?? '',
    phone: sessionUser.organizerPhone ?? '',
    loginAt: '',
  } : null;

  const organizerLoaded = status !== 'loading';

  const logoutOrganizer = () => {
    signOut({ callbackUrl: '/login' });
  };

  return (
    <AuthContext.Provider value={{
      user: isOrganizer ? null : (session?.user ?? null),
      loading: status === 'loading',
      signInWithGoogle,
      logout,
      organizer,
      isOrganizer,
      organizerLoaded,
      logoutOrganizer,
    }}>
      {children}
    </AuthContext.Provider>
  );
}

export const useAuth = () => useContext(AuthContext);
