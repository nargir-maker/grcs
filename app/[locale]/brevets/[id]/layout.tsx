import type { Metadata } from 'next';
import { fetchBrevetMeta, formatBrevetDate } from '@/app/lib/brevetServer';
import { decodeParam } from '@/app/lib/routeParams';

// Render each brevet page on its first visit, then serve it from the CDN cache
// for up to an hour (ISR) instead of running a function on every request.
export const revalidate = 3600;
export function generateStaticParams() {
  return [];
}

// Link previews (Viber, Facebook, Messenger, X…) for one brevet. The page
// itself is a client component, so its metadata lives here. The preview image
// comes from opengraph-image.tsx in this folder.
export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string; id: string }>;
}): Promise<Metadata> {
  const { locale, id: rawId } = await params;
  const id = decodeParam(rawId);
  const b = await fetchBrevetMeta(id);
  if (!b) return {};

  const isEl = locale === 'el';
  const title = `${b.title} · ${b.distance} km`;
  const parts = [
    b.date ? formatBrevetDate(b.date, locale) : '',
    b.start,
    b.organizer,
    b.ascent > 0 ? `${b.ascent.toLocaleString(isEl ? 'el-GR' : 'en-GB')} m ↑` : '',
  ].filter(Boolean);
  const description = parts.join(' · ');
  const path = `${isEl ? '' : '/en'}/brevets/${encodeURIComponent(id)}`;

  return {
    title: `${title} — GRC`,
    description,
    alternates: { canonical: path },
    openGraph: {
      title,
      description,
      url: path,
      siteName: 'GRC Platform',
      locale: isEl ? 'el_GR' : 'en_US',
      type: 'website',
    },
    twitter: { card: 'summary_large_image', title, description },
  };
}

export default function BrevetDetailLayout({ children }: { children: React.ReactNode }) {
  return children;
}
