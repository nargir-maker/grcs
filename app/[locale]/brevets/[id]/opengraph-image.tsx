import { ImageResponse } from 'next/og';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fetchBrevetMeta, formatBrevetDate } from '@/app/lib/brevetServer';
import { decodeParam } from '@/app/lib/routeParams';
import { badgeColor, BADGE_TEXT, isHbs } from '@/app/lib/brevetSchedule';

// The card shown when a brevet link is shared. Regenerated at most hourly.
export const revalidate = 3600;
export const alt = 'GRC brevet';
export const size = { width: 1200, height: 630 };
export const contentType = 'image/png';
// Without this the image is a function call on every request (no CDN cache).
export function generateStaticParams() {
  return [];
}

// Noto Sans: the default next/og font has no Greek glyphs.
const fontDir = join(process.cwd(), 'assets/fonts');

export default async function Image({
  params,
}: {
  params: Promise<{ locale: string; id: string }>;
}) {
  const { locale, id: rawId } = await params;
  const id = decodeParam(rawId);
  const [b, bold, regular, logo] = await Promise.all([
    fetchBrevetMeta(id),
    readFile(join(fontDir, 'NotoSans-Bold.ttf')),
    readFile(join(fontDir, 'NotoSans-Regular.ttf')),
    readFile(join(process.cwd(), 'public/grc-logo.png')),
  ]);
  const logoSrc = `data:image/png;base64,${logo.toString('base64')}`;

  const title = b?.title ?? 'Greek Randonneuring Community';
  const distance = b?.distance ?? 0;
  const color = b ? badgeColor({ id, title, distance, date: '', start: '', type: b.type }) : '#4FC3F7';
  const dateLine = b?.date ? formatBrevetDate(b.date, locale) : '';
  const meta = [b?.start, b?.organizer].filter(Boolean).join(' · ');
  const extra = [
    b && b.ascent > 0 ? `${b.ascent.toLocaleString(locale === 'el' ? 'el-GR' : 'en-GB')} m ↑` : '',
    b?.certification ?? '',
  ].filter(Boolean).join('  ·  ');
  const titleSize = title.length > 34 ? 56 : title.length > 22 ? 68 : 80;

  return new ImageResponse(
    (
      <div style={{
        width: '100%', height: '100%', display: 'flex', flexDirection: 'column',
        background: 'linear-gradient(135deg, #0A1628 0%, #0D2846 60%, #12385E 100%)',
        color: 'white', fontFamily: 'Noto Sans', padding: '56px 64px',
      }}>
        {/* Top: distance badge (HBS gets its own label) */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 24 }}>
          {distance > 0 && (
            <div style={{
              display: 'flex', alignItems: 'baseline', gap: 10, background: color, color: BADGE_TEXT,
              borderRadius: 18, padding: '10px 28px', fontSize: 64, fontWeight: 700,
            }}>
              {distance}<span style={{ fontSize: 34 }}>km</span>
            </div>
          )}
          {b && isHbs(b.type) && (
            <div style={{ display: 'flex', fontSize: 34, color, fontWeight: 700 }}>HBS</div>
          )}
        </div>

        {/* Middle: title, date, place */}
        <div style={{ display: 'flex', flexDirection: 'column', flex: 1, justifyContent: 'center', gap: 18 }}>
          <div style={{ display: 'flex', fontSize: titleSize, fontWeight: 700, lineHeight: 1.1 }}>{title}</div>
          {dateLine && <div style={{ display: 'flex', fontSize: 38, color: '#4FC3F7' }}>{dateLine}</div>}
          {meta && <div style={{ display: 'flex', fontSize: 32, color: 'rgba(255,255,255,0.75)' }}>{meta}</div>}
          {extra && <div style={{ display: 'flex', fontSize: 28, color: 'rgba(255,255,255,0.5)' }}>{extra}</div>}
        </div>

        {/* Bottom: brand */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 18 }}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={logoSrc} width={64} height={61} alt="" />
          <div style={{ display: 'flex', fontSize: 28, color: 'rgba(255,255,255,0.6)' }}>
            Greek Randonneuring Community
          </div>
        </div>
      </div>
    ),
    {
      ...size,
      fonts: [
        { name: 'Noto Sans', data: bold, style: 'normal', weight: 700 },
        { name: 'Noto Sans', data: regular, style: 'normal', weight: 400 },
      ],
    },
  );
}
