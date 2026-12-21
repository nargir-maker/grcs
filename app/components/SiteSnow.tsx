'use client';

// Holiday snow on the pages other than home (whose hero has its own), plus the
// ❄ button that turns snow on or off everywhere, kept on this device.
// Left out where it would get in the way: live tracking, admin, organizer tools
// and the 3D universes.

import { useTranslations } from 'next-intl';
import { usePathname } from '@/i18n/navigation';
import { setSnowOn, useFestive, useSnowOn } from '@/app/lib/festive';
import HeroSnow from './HeroSnow';

const NO_SNOW = ['/live', '/admin', '/organizer', '/brevet-universe'];

export default function SiteSnow() {
  const t = useTranslations('festive');
  const festive = useFestive();
  const snowOn = useSnowOn();
  const pathname = usePathname();

  if (!festive) return null;
  if (NO_SNOW.some((p) => pathname === p || pathname.startsWith(`${p}/`) || pathname.startsWith(`${p}-`))) return null;

  return (
    <>
      {pathname !== '/' && <HeroSnow variant="page" />}
      <button type="button" onClick={() => setSnowOn(!snowOn)}
        aria-pressed={snowOn} title={snowOn ? t('snowOff') : t('snowOn')} aria-label={snowOn ? t('snowOff') : t('snowOn')}
        className={`fixed bottom-3 right-3 sm:bottom-4 sm:right-4 z-40 w-9 h-9 sm:w-10 sm:h-10 rounded-full border flex items-center justify-center
          bg-[#0A1628]/80 backdrop-blur transition-colors ${snowOn
            ? 'border-white/20 text-white hover:border-cyan-400/60'
            : 'border-white/10 text-white/35 hover:text-white/70'}`}>
        <svg viewBox="0 0 24 24" className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" aria-hidden>
          <path d="M12 2v20M3.3 7l17.4 10M20.7 7 3.3 17M9 4l3 2 3-2M9 20l3-2 3 2M4.2 10.5 6.6 9 6.4 6.1M19.8 13.5 17.4 15l.2 2.9M19.8 10.5 17.4 9l.2-2.9M4.2 13.5 6.6 15l-.2 2.9" />
          {!snowOn && <path d="M4 4l16 16" stroke="#FF5252" />}
        </svg>
      </button>
    </>
  );
}
