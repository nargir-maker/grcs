import NextAuth from 'next-auth';
import GoogleProvider from 'next-auth/providers/google';
import CredentialsProvider from 'next-auth/providers/credentials';
import { adminDb } from '@/app/lib/firebaseAdmin';
import { verifyPassword } from '@/app/lib/passwords';

const handler = NextAuth({
  providers: [
    GoogleProvider({
      clientId: process.env.GOOGLE_CLIENT_ID!,
      clientSecret: process.env.GOOGLE_CLIENT_SECRET!,
    }),
    CredentialsProvider({
      id: 'organizer-credentials',
      name: 'Organizer',
      credentials: {
        email: { label: 'Email', type: 'email' },
        password: { label: 'Password', type: 'password' },
      },
      async authorize(credentials) {
        if (!credentials?.email || !credentials?.password || !adminDb) return null;
        const email = credentials.email.trim().toLowerCase();

        const snap = await adminDb
          .collection('organizer_accounts')
          .where('email', '==', email)
          .limit(1)
          .get();
        if (snap.empty) return null;

        const doc = snap.docs[0];
        const data = doc.data();
        if (!(await verifyPassword(credentials.password, data.passwordHash))) return null;

        if (data.status !== 'approved') {
          throw new Error(data.status === 'pending_admin_approval' ? 'PENDING_APPROVAL' : 'REJECTED');
        }

        doc.ref.update({ lastLoginAt: new Date() }).catch(() => {});

        return {
          id: doc.id,
          email: data.email,
          name: data.fullName,
          organizerClubId: data.clubId,
          organizerAccountId: doc.id,
          organizerFullName: data.fullName,
          organizerPhone: data.phone,
        } as any;
      },
    }),
  ],
  secret: process.env.NEXTAUTH_SECRET,
  pages: {
    signIn: '/login',
  },
  callbacks: {
    // Runs once at sign-in — store isAdmin/isOrganizer in the JWT so no per-page Firestore reads needed
    async jwt({ token, user, account, trigger, session }) {
      if (trigger === 'update' && token.isOrganizer && session) {
        if (typeof session.organizerFullName === 'string') token.organizerFullName = session.organizerFullName;
        if (typeof session.organizerPhone === 'string') token.organizerPhone = session.organizerPhone;
        return token;
      }

      if (user && account?.provider === 'organizer-credentials') {
        const u = user as any;
        token.isOrganizer = true;
        token.organizerClubId = u.organizerClubId;
        token.organizerAccountId = u.organizerAccountId;
        token.organizerFullName = u.organizerFullName;
        token.organizerPhone = u.organizerPhone;
        if (adminDb) {
          try {
            const clubSnap = await adminDb.collection('clubs').doc(u.organizerClubId).get();
            const clubData = clubSnap.data() ?? {};
            token.clubNameGr = clubData.CLUB_NAME_SHORT_GR ?? '';
            token.clubNameEn = clubData.ACP_CLUB_NAME_EN ?? '';
            token.clubFullNameGr = clubData.CLUB_NAME_FULL_GR ?? '';
          } catch {
            // leave club name fields unset
          }
        }
        return token;
      }

      if (user && adminDb) {
        token.isOrganizer = false;
        try {
          const usersSnap = await adminDb
            .collection('users')
            .where('email', '==', token.email)
            .limit(1)
            .get();

          if (!usersSnap.empty) {
            const linkedId = usersSnap.docs[0].data().linkedLegacyMemberId?.toString() ?? '';
            if (linkedId) {
              const memberDoc = await adminDb.collection('members').doc(linkedId).get();
              token.isAdmin = memberDoc.exists && memberDoc.data()?.account_type === 'admin';
            }
          }
        } catch {
          token.isAdmin = false;
        }
      }
      return token;
    },
    async session({ session, token }) {
      if (session.user) {
        (session.user as any).id = token.sub;
        (session.user as any).isAdmin = token.isAdmin ?? false;
        (session.user as any).isOrganizer = token.isOrganizer ?? false;
        (session.user as any).organizerClubId = token.organizerClubId ?? null;
        (session.user as any).organizerAccountId = token.organizerAccountId ?? null;
        (session.user as any).organizerFullName = token.organizerFullName ?? '';
        (session.user as any).organizerPhone = token.organizerPhone ?? '';
        (session.user as any).clubNameGr = token.clubNameGr ?? '';
        (session.user as any).clubNameEn = token.clubNameEn ?? '';
        (session.user as any).clubFullNameGr = token.clubFullNameGr ?? '';
      }
      return session;
    },
  },
});

export { handler as GET, handler as POST };
