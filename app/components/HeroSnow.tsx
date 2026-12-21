'use client';

// Light snowfall, holidays only (app/lib/festive.ts). Two looks:
// - hero: in the home page hero, over the video;
// - page: a fixed layer over the other pages (SiteSnow), sparser and fainter,
//   since there it falls over tables and text.
// Off for people who ask their device for less motion or switch it off with
// the ❄ button; paused while off-screen or the tab is hidden.

import { useEffect, useRef } from 'react';
import { useFestive, useSnowOn } from '@/app/lib/festive';

interface Flake { x: number; y: number; r: number; vy: number; drift: number; phase: number; a: number }

const LOOK = {
  hero: { max: 130, min: 55, area: 11000, r: [1.0, 2.2], a: [0.35, 0.5] },
  page: { max: 75, min: 30, area: 18000, r: [0.7, 1.5], a: [0.2, 0.35] },
} as const;

export default function HeroSnow({ variant = 'hero' }: { variant?: 'hero' | 'page' }) {
  const festive = useFestive();
  const snowOn = useSnowOn();
  const active = !!festive && snowOn;
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!active || !canvas) return;
    const look = LOOK[variant];
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let w = 0, h = 0, raf = 0, last = 0, onScreen = true;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const flakes: Flake[] = [];
    const make = (y: number): Flake => ({
      x: Math.random() * w, y,
      r: look.r[0] + Math.random() * look.r[1],
      vy: 12 + Math.random() * 26,          // px per second
      drift: 6 + Math.random() * 14,
      phase: Math.random() * Math.PI * 2,
      a: look.a[0] + Math.random() * look.a[1],
    });
    const resize = () => {
      w = canvas.clientWidth; h = canvas.clientHeight;
      canvas.width = w * dpr; canvas.height = h * dpr;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const count = Math.round(Math.min(look.max, Math.max(look.min, (w * h) / look.area)));
      // Keep the flakes already falling (on phones the address bar resizes the
      // view while scrolling); only add or drop some to match the new size.
      while (flakes.length < count) flakes.push(make(Math.random() * h));
      flakes.length = count;
    };
    resize();

    const tick = (t: number) => {
      raf = requestAnimationFrame(tick);
      if (!onScreen || document.hidden) { last = t; return; }
      const dt = Math.min(0.05, (t - last) / 1000 || 0);
      last = t;
      ctx.clearRect(0, 0, w, h);
      for (const f of flakes) {
        f.y += f.vy * dt;
        f.phase += dt * 0.8;
        const x = f.x + Math.sin(f.phase) * f.drift;
        if (f.y - f.r > h) Object.assign(f, make(-4));
        ctx.globalAlpha = f.a;
        ctx.beginPath();
        ctx.arc(x, f.y, f.r, 0, Math.PI * 2);
        ctx.fillStyle = '#ffffff';
        ctx.fill();
      }
    };
    raf = requestAnimationFrame(tick);

    const io = new IntersectionObserver(([e]) => { onScreen = e.isIntersecting; });
    io.observe(canvas);
    window.addEventListener('resize', resize);
    return () => {
      cancelAnimationFrame(raf);
      io.disconnect();
      window.removeEventListener('resize', resize);
    };
  }, [active, variant]);

  if (!active) return null;
  if (variant === 'page') {
    return <canvas ref={canvasRef} aria-hidden className="fixed inset-0 w-full h-full pointer-events-none z-40" />;
  }
  return <canvas ref={canvasRef} aria-hidden className="absolute inset-0 w-full h-full pointer-events-none"
    // over the whole hero (a reload keeps the scroll, so the visible part may be
    // its lower half), fading only at the very bottom into the page
    style={{ maskImage: 'linear-gradient(to bottom, black 75%, transparent 100%)', WebkitMaskImage: 'linear-gradient(to bottom, black 75%, transparent 100%)' }} />;
}
