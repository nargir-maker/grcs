'use client';

// The holiday effect, holidays only (app/lib/festive.ts): falling snow, or
// fireworks with confetti and a greeting where a rocket bursts (as in the app,
// lib/widgets/festive_overlay.dart). Two looks:
// - hero: in the home page hero, over the video;
// - page: a fixed layer over the other pages (SiteSnow), sparser and fainter,
//   since there it falls over tables and text.
// Off for people who ask their device for less motion or pick «nothing» with
// the button; paused while off-screen or the tab is hidden.

import { useEffect, useRef } from 'react';
import { useFestiveFx, welcomedYear, type FestiveFx } from '@/app/lib/festive';

type Variant = 'hero' | 'page';

interface Scene {
  resize(w: number, h: number): void;
  frame(ctx: CanvasRenderingContext2D, dt: number): void;
}

const rand = (a: number, b: number) => a + Math.random() * (b - a);
const pick = <T,>(xs: readonly T[]): T => xs[Math.floor(Math.random() * xs.length)];

// ── Snow ─────────────────────────────────────────────────────────────────────

interface Flake { x: number; y: number; r: number; vy: number; drift: number; phase: number; a: number }

const SNOW = {
  hero: { max: 130, min: 55, area: 11000, r: [1.0, 2.2], a: [0.35, 0.5] },
  page: { max: 75, min: 30, area: 18000, r: [0.7, 1.5], a: [0.2, 0.35] },
} as const;

function snowScene(variant: Variant): Scene {
  const look = SNOW[variant];
  let w = 0, h = 0;
  const flakes: Flake[] = [];
  const make = (y: number): Flake => ({
    x: Math.random() * w, y,
    r: look.r[0] + Math.random() * look.r[1],
    vy: 12 + Math.random() * 26,          // px per second
    drift: 6 + Math.random() * 14,
    phase: Math.random() * Math.PI * 2,
    a: look.a[0] + Math.random() * look.a[1],
  });
  return {
    resize(nw, nh) {
      w = nw; h = nh;
      const count = Math.round(Math.min(look.max, Math.max(look.min, (w * h) / look.area)));
      // Keep the flakes already falling (on phones the address bar resizes the
      // view while scrolling); only add or drop some to match the new size.
      while (flakes.length < count) flakes.push(make(Math.random() * h));
      flakes.length = count;
    },
    frame(ctx, dt) {
      ctx.fillStyle = '#ffffff';
      for (const f of flakes) {
        f.y += f.vy * dt;
        f.phase += dt * 0.8;
        const x = f.x + Math.sin(f.phase) * f.drift;
        if (f.y - f.r > h) Object.assign(f, make(-4));
        ctx.globalAlpha = f.a;
        ctx.beginPath();
        ctx.arc(x, f.y, f.r, 0, Math.PI * 2);
        ctx.fill();
      }
    },
  };
}

// ── Fireworks ────────────────────────────────────────────────────────────────

const PALETTE = ['#FFD54F', '#F5F5F5', '#4DD0E1', '#F06292', '#81C784', '#FF8A65'] as const;
const GOLD = '#FFD54F';

interface Confetti {
  x: number; y: number; w: number; h: number; vy: number;
  sway: number; swayFreq: number; phase: number;
  rot: number; rotSpeed: number; flip: number; flipSpeed: number; color: string;
}
interface Rocket { x: number; startY: number; targetY: number; age: number; dur: number; color: string }
interface Spark { x: number; y: number; vx: number; vy: number; age: number; life: number; r: number; color: string }
interface Flash { x: number; y: number; age: number; color: string }
interface Greeting { text: string; color: string; x: number; y: number; age: number }

const FIREWORKS = {
  // as in the app
  hero: { confetti: [14, 40, 15000], confettiA: 0.8, rockets: 2, every: [1.3, 3.0], sparkA: 0.95, font: 28 },
  // over the content: fewer pieces, one rocket at a time, fainter
  page: { confetti: [6, 18, 32000], confettiA: 0.5, rockets: 1, every: [2.4, 5.0], sparkA: 0.7, font: 22 },
} as const;

const GREETING_LIFE = 2.6;

function easeOutBack(t: number) {
  const c1 = 1.70158, c3 = c1 + 1;
  return 1 + c3 * (t - 1) ** 3 + c1 * (t - 1) ** 2;
}

function fireworksScene(variant: Variant, fontFamily: string): Scene {
  const look = FIREWORKS[variant];
  let w = 0, h = 0, time = 0;
  let nextRocketIn = 0.7, burstsSinceGreeting = 0;
  const confetti: Confetti[] = [];
  const rockets: Rocket[] = [];
  let sparks: Spark[] = [];
  let flashes: Flash[] = [];
  let greeting: Greeting | null = null;
  const greetings = ['Καλή Χρονιά!', 'Happy New Year!', String(welcomedYear()), 'Χρόνια Πολλά!'];

  const makeConfetti = (initial: boolean): Confetti => ({
    w: rand(4, 8), h: rand(2, 4),
    x: rand(0, w), y: initial ? rand(0, h) : -10 - rand(0, 40),
    vy: rand(22, 48), sway: rand(6, 18), swayFreq: rand(0.2, 0.5), phase: rand(0, 2 * Math.PI),
    rot: rand(0, 2 * Math.PI), rotSpeed: rand(-2.5, 2.5), flip: rand(0, 2 * Math.PI), flipSpeed: rand(2, 5),
    color: pick(PALETTE),
  });

  const launch = () => rockets.push({
    x: rand(w * 0.14, w * 0.86),
    startY: h * rand(0.70, 0.85),
    targetY: h * rand(0.08, 0.34),
    age: 0, dur: rand(0.7, 1.0), color: pick(PALETTE),
  });
  // Ease-out: fast launch, slowing near the top.
  const rocketY = (r: Rocket) => r.startY + (r.targetY - r.startY) * (1 - (1 - Math.min(1, r.age / r.dur)) ** 2.2);

  const maybeGreeting = (r: Rocket) => {
    burstsSinceGreeting++;
    if (greeting || burstsSinceGreeting < 2) return;
    if (burstsSinceGreeting < 5 && Math.random() >= 1 / 3) return;
    burstsSinceGreeting = 0;
    greeting = { text: pick(greetings), color: Math.random() < 0.5 ? GOLD : r.color, x: r.x, y: r.targetY, age: 0 };
  };

  const burst = (r: Rocket) => {
    const n = 30 + Math.floor(Math.random() * 16);
    // Some bursts mix in gold for a two-tone look.
    const second = Math.random() < 0.5 ? GOLD : r.color;
    for (let i = 0; i < n; i++) {
      const a = (2 * Math.PI * i) / n + rand(-0.08, 0.08);
      const v = rand(60, 140);
      sparks.push({
        x: r.x, y: r.targetY, vx: Math.cos(a) * v, vy: Math.sin(a) * v,
        age: 0, life: rand(1.1, 1.8), r: rand(1.2, 2.0), color: i % 2 === 0 ? r.color : second,
      });
    }
    flashes.push({ x: r.x, y: r.targetY, age: 0, color: r.color });
    maybeGreeting(r);
  };

  return {
    resize(nw, nh) {
      w = nw; h = nh;
      const [min, max, area] = look.confetti;
      const count = Math.round(Math.min(max, Math.max(min, (w * h) / area)));
      while (confetti.length < count) confetti.push(makeConfetti(true));
      confetti.length = count;
    },
    frame(ctx, dt) {
      time += dt;

      // ── step
      for (const c of confetti) {
        c.y += c.vy * dt; c.rot += c.rotSpeed * dt; c.flip += c.flipSpeed * dt;
        if (c.y > h + 12) Object.assign(c, makeConfetti(false));
      }
      nextRocketIn -= dt;
      if (nextRocketIn <= 0 && rockets.length < look.rockets) {
        launch();
        nextRocketIn = rand(look.every[0], look.every[1]);
      }
      for (let i = rockets.length - 1; i >= 0; i--) {
        const r = rockets[i];
        r.age += dt;
        if (r.age >= r.dur) { burst(r); rockets.splice(i, 1); }
      }
      const drag = 0.25 ** dt; // loses 75% of its speed per second
      for (const s of sparks) {
        s.age += dt;
        s.vx *= drag;
        s.vy = s.vy * drag + 55 * dt; // gravity
        s.x += s.vx * dt; s.y += s.vy * dt;
      }
      sparks = sparks.filter((s) => s.age < s.life);
      for (const f of flashes) f.age += dt;
      flashes = flashes.filter((f) => f.age < 0.3);
      if (greeting) {
        greeting.age += dt;
        greeting.y += 10 * dt; // drifts down with the sparks
        if (greeting.age >= GREETING_LIFE) greeting = null;
      }

      // ── draw
      for (const c of confetti) {
        const x = c.x + Math.sin(time * c.swayFreq * 2 * Math.PI + c.phase) * c.sway;
        ctx.save();
        ctx.translate(x, c.y);
        ctx.rotate(c.rot);
        // Flutters like paper turning in the air.
        ctx.scale(1, Math.max(0.15, Math.abs(Math.cos(c.flip))));
        ctx.globalAlpha = look.confettiA;
        ctx.fillStyle = c.color;
        ctx.fillRect(-c.w / 2, -c.h / 2, c.w, c.h);
        ctx.restore();
      }

      ctx.lineCap = 'round';
      for (const r of rockets) {
        const y = rocketY(r);
        const g = ctx.createLinearGradient(0, y, 0, y + 22);
        g.addColorStop(0, r.color);
        g.addColorStop(1, `${r.color}00`);
        ctx.globalAlpha = 0.9;
        ctx.strokeStyle = g;
        ctx.lineWidth = 2;
        ctx.beginPath(); ctx.moveTo(r.x, y); ctx.lineTo(r.x, y + 22); ctx.stroke();
        ctx.globalAlpha = 0.95;
        ctx.fillStyle = '#ffffff';
        ctx.beginPath(); ctx.arc(r.x, y, 1.8, 0, Math.PI * 2); ctx.fill();
      }

      for (const f of flashes) {
        const k = f.age / 0.3;
        ctx.globalAlpha = 0.35 * (1 - k) * (look.sparkA / 0.95);
        ctx.fillStyle = f.color;
        ctx.beginPath(); ctx.arc(f.x, f.y, 6 + 16 * k, 0, Math.PI * 2); ctx.fill();
      }

      if (greeting) {
        const t = greeting.age;
        // Pops in (0.35 s), holds, then fades over the last 0.9 s.
        const grow = easeOutBack(Math.min(1, t / 0.35));
        const alpha = t < 0.2 ? t / 0.2 : Math.max(0, Math.min(1, (GREETING_LIFE - t) / 0.9));
        ctx.save();
        ctx.font = `800 ${look.font}px ${fontFamily}`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        const half = ctx.measureText(greeting.text).width / 2 + 10;
        const x = w <= half * 2 ? w / 2 : Math.min(Math.max(greeting.x, half), w - half);
        ctx.translate(x, greeting.y);
        ctx.scale(0.55 + 0.45 * grow, 0.55 + 0.45 * grow);
        ctx.globalAlpha = alpha * (look.sparkA / 0.95);
        ctx.fillStyle = greeting.color;
        ctx.shadowColor = 'rgba(0,0,0,0.55)'; ctx.shadowBlur = 4;
        ctx.fillText(greeting.text, 0, 0);
        ctx.shadowColor = greeting.color; ctx.shadowBlur = 12;
        ctx.fillText(greeting.text, 0, 0);
        ctx.restore();
      }

      for (const s of sparks) {
        ctx.globalAlpha = look.sparkA * (1 - s.age / s.life) ** 1.3;
        ctx.strokeStyle = s.color;
        ctx.fillStyle = s.color;
        ctx.lineWidth = s.r;
        // Short tail along the motion.
        ctx.beginPath(); ctx.moveTo(s.x - s.vx * 0.06, s.y - s.vy * 0.06); ctx.lineTo(s.x, s.y); ctx.stroke();
        ctx.beginPath(); ctx.arc(s.x, s.y, s.r * 0.8, 0, Math.PI * 2); ctx.fill();
      }
      ctx.globalAlpha = 1;
    },
  };
}

// ── Canvas ───────────────────────────────────────────────────────────────────

export default function HeroSnow({ variant = 'hero' }: { variant?: Variant }) {
  const fx = useFestiveFx();
  const effect: Exclude<FestiveFx, 'off'> | null = fx === 'snow' || fx === 'fireworks' ? fx : null;
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!effect || !canvas) return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const scene = effect === 'snow'
      ? snowScene(variant)
      : fireworksScene(variant, getComputedStyle(document.body).fontFamily || 'sans-serif');
    let w = 0, h = 0, raf = 0, last = 0, onScreen = true;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const resize = () => {
      w = canvas.clientWidth; h = canvas.clientHeight;
      canvas.width = w * dpr; canvas.height = h * dpr;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      scene.resize(w, h);
    };
    resize();

    const tick = (t: number) => {
      raf = requestAnimationFrame(tick);
      if (!onScreen || document.hidden) { last = t; return; }
      // Capped so a hiccup (or coming back to the tab) doesn't jump.
      const dt = Math.min(0.05, (t - last) / 1000 || 0);
      last = t;
      ctx.clearRect(0, 0, w, h);
      scene.frame(ctx, dt);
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
  }, [effect, variant]);

  if (!effect) return null;
  if (variant === 'page') {
    return <canvas ref={canvasRef} aria-hidden className="fixed inset-0 w-full h-full pointer-events-none z-40" />;
  }
  return <canvas ref={canvasRef} aria-hidden className="absolute inset-0 w-full h-full pointer-events-none"
    // over the whole hero (a reload keeps the scroll, so the visible part may be
    // its lower half), fading only at the very bottom into the page
    style={{ maskImage: 'linear-gradient(to bottom, black 75%, transparent 100%)', WebkitMaskImage: 'linear-gradient(to bottom, black 75%, transparent 100%)' }} />;
}
