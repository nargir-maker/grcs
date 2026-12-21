'use client';

// Small seasonal ornament on the round GRC logo: a holly sprig at Christmas,
// a pomegranate (το γούρι της χρονιάς) from New Year's Day to Θεοφάνεια.
// Renders nothing outside the holidays (see app/lib/festive.ts).

import { useFestive } from '@/app/lib/festive';

function Holly() {
  return (
    <svg viewBox="0 0 32 24" className="w-full h-full" aria-hidden>
      <path d="M15 14 C11 6 4 5 1 8 C4 9 3 12 6 12 C5 15 8 16 9 15 C10 18 13 17 15 14Z"
        fill="#2E7D32" stroke="#1B5E20" strokeWidth={0.8} />
      <path d="M17 14 C21 6 28 5 31 8 C28 9 29 12 26 12 C27 15 24 16 23 15 C22 18 19 17 17 14Z"
        fill="#388E3C" stroke="#1B5E20" strokeWidth={0.8} />
      <path d="M15 13.5 L9 9 M17 13.5 L23 9" stroke="#1B5E20" strokeWidth={0.7} />
      <circle cx={13.5} cy={16} r={3.2} fill="#E53935" />
      <circle cx={18.5} cy={16} r={3.2} fill="#D32F2F" />
      <circle cx={16} cy={19.5} r={3.2} fill="#E53935" />
      <circle cx={12.6} cy={15} r={0.9} fill="#fff" fillOpacity={0.7} />
      <circle cx={17.6} cy={15} r={0.9} fill="#fff" fillOpacity={0.7} />
      <circle cx={15.1} cy={18.5} r={0.9} fill="#fff" fillOpacity={0.7} />
    </svg>
  );
}

function Pomegranate() {
  return (
    <svg viewBox="0 0 24 26" className="w-full h-full" aria-hidden>
      <path d="M9 5 L8 1.5 L10.5 3.2 L12 0.8 L13.5 3.2 L16 1.5 L15 5Z" fill="#B71C1C" stroke="#7F0000" strokeWidth={0.7} />
      <circle cx={12} cy={15} r={10} fill="#C62828" stroke="#7F0000" strokeWidth={0.8} />
      <path d="M7 10 C8.5 7.5 11 6.8 13 7" stroke="#fff" strokeOpacity={0.45} strokeWidth={1.6} fill="none" strokeLinecap="round" />
      <path d="M15.5 4.5 C18 2 21 2.5 22.5 4 C20 5.5 17.5 5.5 15.5 4.5Z" fill="#43A047" />
    </svg>
  );
}

export default function FestiveLogoBadge({ className = '' }: { className?: string }) {
  const festive = useFestive();
  if (!festive) return null;
  return (
    <span className={`pointer-events-none absolute drop-shadow ${className}`}>
      {festive === 'xmas' ? <Holly /> : <Pomegranate />}
    </span>
  );
}
