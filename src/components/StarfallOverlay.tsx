import React, { useEffect, useRef } from 'react';

interface StarfallOverlayProps {
  /** Pause animation & hide while fullscreen video player is active. */
  isPaused?: boolean;
}

interface StarParticle {
  x: number;
  y: number;
  size: number;
  speedY: number;
  driftX: number;
  swayAmp: number;
  swayFreq: number;
  swayPhase: number;
  alpha: number;
  twinkleFreq: number;
  twinklePhase: number;
  isFourPoint: boolean;
  rotation: number;
  spinSpeed: number;
  tint: string;
}

const STAR_TINTS = [
  '255, 255, 255', // crisp white
  '236, 242, 255', // soft starlight silver
  '255, 238, 186', // warm stardusty gold
];

function createStar(width: number, height: number, scatterY: boolean): StarParticle {
  const isFourPoint = Math.random() < 0.34;
  const size = isFourPoint ? 2.8 + Math.random() * 3.4 : 1.1 + Math.random() * 1.9;
  return {
    x: Math.random() * width,
    y: scatterY ? Math.random() * height : -12 - Math.random() * 40,
    size,
    speedY: 18 + Math.random() * 30, // calm, snowfall-like fall speed (px/s)
    driftX: (Math.random() - 0.5) * 9,
    swayAmp: 7 + Math.random() * 16,
    swayFreq: 0.42 + Math.random() * 0.65,
    swayPhase: Math.random() * Math.PI * 2,
    alpha: isFourPoint ? 0.62 + Math.random() * 0.34 : 0.42 + Math.random() * 0.44,
    twinkleFreq: 1.3 + Math.random() * 2.5,
    twinklePhase: Math.random() * Math.PI * 2,
    isFourPoint,
    rotation: Math.random() * Math.PI,
    spinSpeed: (Math.random() - 0.5) * 0.5,
    tint: STAR_TINTS[Math.floor(Math.random() * STAR_TINTS.length)],
  };
}

function drawFourPointStar(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  outerR: number,
  rotation: number,
  fillStyle: string
): void {
  const innerR = outerR * 0.24;
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(rotation);
  ctx.beginPath();
  for (let i = 0; i < 8; i++) {
    const r = i % 2 === 0 ? outerR : innerR;
    const angle = (i * Math.PI) / 4;
    const px = Math.cos(angle) * r;
    const py = Math.sin(angle) * r;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
  ctx.fillStyle = fillStyle;
  ctx.fill();
  ctx.restore();
}

export const StarfallOverlay: React.FC<StarfallOverlayProps> = ({ isPaused = false }) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    if (isPaused || typeof window === 'undefined') return;
    if (
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches
    ) {
      return;
    }

    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let width = window.innerWidth;
    let height = window.innerHeight;
    let dpr = Math.min(window.devicePixelRatio || 1, 2);

    const resize = () => {
      width = window.innerWidth;
      height = window.innerHeight;
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.max(1, Math.floor(width * dpr));
      canvas.height = Math.max(1, Math.floor(height * dpr));
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();

    const targetCount = width < 768 ? 42 : 84;
    const stars: StarParticle[] = [];
    for (let i = 0; i < targetCount; i++) {
      stars.push(createStar(width, height, true));
    }

    let rafId = 0;
    let lastTs = performance.now();
    let elapsed = 0;
    let running = !document.hidden;

    const renderFrame = (now: number) => {
      if (!running) return;
      const dt = Math.min(0.05, Math.max(0.001, (now - lastTs) / 1000));
      lastTs = now;
      elapsed += dt;

      ctx.clearRect(0, 0, width, height);

      for (let i = 0; i < stars.length; i++) {
        const s = stars[i];
        s.y += s.speedY * dt;
        s.x += s.driftX * dt;
        s.rotation += s.spinSpeed * dt;

        if (s.y > height + 16) {
          stars[i] = createStar(width, height, false);
          continue;
        }
        if (s.x < -16) s.x = width + 16;
        else if (s.x > width + 16) s.x = -16;

        const swayX = s.x + Math.sin(elapsed * s.swayFreq + s.swayPhase) * s.swayAmp;
        const twinkle = 0.65 + 0.35 * Math.sin(elapsed * s.twinkleFreq + s.twinklePhase);
        const alpha = Math.max(0.08, Math.min(1, s.alpha * twinkle));

        if (s.isFourPoint) {
          // Subtle soft halo drawn with translucent circle (much faster than shadowBlur)
          ctx.beginPath();
          ctx.arc(swayX, s.y, s.size * 1.45, 0, Math.PI * 2);
          ctx.fillStyle = `rgba(${s.tint}, ${(alpha * 0.16).toFixed(3)})`;
          ctx.fill();

          drawFourPointStar(
            ctx,
            swayX,
            s.y,
            s.size,
            s.rotation,
            `rgba(${s.tint}, ${alpha.toFixed(3)})`
          );
        } else {
          ctx.beginPath();
          ctx.arc(swayX, s.y, s.size * 0.65, 0, Math.PI * 2);
          ctx.fillStyle = `rgba(${s.tint}, ${alpha.toFixed(3)})`;
          ctx.fill();
        }
      }

      rafId = window.requestAnimationFrame(renderFrame);
    };

    const handleVisibility = () => {
      running = !document.hidden;
      if (running) {
        lastTs = performance.now();
        rafId = window.requestAnimationFrame(renderFrame);
      } else if (rafId) {
        window.cancelAnimationFrame(rafId);
        rafId = 0;
      }
    };

    window.addEventListener('resize', resize, { passive: true });
    document.addEventListener('visibilitychange', handleVisibility);

    if (running) {
      rafId = window.requestAnimationFrame(renderFrame);
    }

    return () => {
      running = false;
      if (rafId) window.cancelAnimationFrame(rafId);
      window.removeEventListener('resize', resize);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [isPaused]);

  if (isPaused) return null;

  return (
    <canvas
      ref={canvasRef}
      id="stardusty-starfall"
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 z-[2] h-full w-full"
    />
  );
};
