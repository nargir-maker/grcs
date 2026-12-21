'use client';

// Light snowfall in the home page hero sky, holidays only (app/lib/festive.ts).
// Sparse and slow on purpose; off for people who ask their device for less
// motion, and paused while the hero is off-screen or the tab is hidden.

import { useEffect, useRef } from 'react';
import { useFestive } from '@/app/lib/festive';

interface Flake { x: number; y: number; r: number; vy: number; drift: number; phase: number; a: number }

export default function HeroSnow() {
  const festive = useFestive();
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!festive || !canvas) return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let w = 0, h = 0, raf = 0, last = 0, onScreen = true;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    let flakes: Flake[] = [];
    const make = (y: number): Flake => ({
      x: Math.random() * w, y,
      r: 0.8 + Math.random() * 2.2,
      vy: 12 + Math.random() * 26,          // px per second
      drift: 6 + Math.random() * 14,
      phase: Math.random() * Math.PI * 2,
      a: 0.25 + Math.random() * 0.5,
    });
    const resize = () => {
      w = canvas.clientWidth; h = canvas.clientHeight;
      canvas.width = w * dpr; canvas.height = h * dpr;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const count = Math.round(Math.min(90, Math.max(35, (w * h) / 16000)));
      flakes = Array.from({ length: count }, () => make(Math.random() * h));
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
  }, [festive]);

  if (!festive) return null;
  return <canvas ref={canvasRef} aria-hidden className="absolute inset-0 w-full h-full pointer-events-none"
    // over the whole hero (a reload keeps the scroll, so the visible part may be
    // its lower half), fading only at the very bottom into the page
    style={{ maskImage: 'linear-gradient(to bottom, black 75%, transparent 100%)', WebkitMaskImage: 'linear-gradient(to bottom, black 75%, transparent 100%)' }} />;
}
