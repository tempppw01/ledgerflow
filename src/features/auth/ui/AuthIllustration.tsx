import { useEffect, useRef } from 'react';

function Eyes({ x, y, spacing = 35 }: { x: number; y: number; spacing?: number }) {
  return (
    <g transform={`translate(${x} ${y})`}>
      {[0, spacing].map((offset) => (
        <g key={offset} transform={`translate(${offset} 0)`}>
          <g className="auth-eye">
            <ellipse rx="10" ry="12" fill="white" />
            <circle className="auth-pupil" r="6" fill="#201e32" />
          </g>
          <path
            className="auth-lid"
            d="M-8 0 Q0 7 8 0"
            stroke="#201e32"
            strokeWidth="4"
            strokeLinecap="round"
            fill="none"
          />
        </g>
      ))}
    </g>
  );
}

export function AuthIllustration() {
  const art = useRef<SVGSVGElement>(null);
  useEffect(() => {
    const svg = art.current!;
    const motion = window.matchMedia?.('(prefers-reduced-motion: reduce)');
    function follow(event: PointerEvent) {
      if (motion?.matches || event.pointerType !== 'mouse') return;
      const box = svg.getBoundingClientRect();
      const dx = event.clientX - box.left - box.width / 2;
      const dy = event.clientY - box.top - box.height / 2;
      const scale = 4 / Math.max(90, Math.hypot(dx, dy));
      svg.style.setProperty('--look', `translate(${dx * scale}px, ${dy * scale}px)`);
    }
    window.addEventListener('pointermove', follow);
    return () => window.removeEventListener('pointermove', follow);
  }, []);

  return (
    <svg ref={art} className="auth-art" viewBox="0 0 460 360" aria-hidden="true">
      <ellipse cx="228" cy="327" rx="201" ry="13" fill="#211a40" opacity=".14" />
      <g className="auth-day">
        <circle cx="358" cy="74" r="28" fill="#ffbc37" />
        <path
          stroke="#ffbc37"
          strokeWidth="5"
          strokeLinecap="round"
          d="M358 26v10m0 76v10m-48-48h10m76 0h10m-82-34 7 7m54 54 7 7m0-68-7 7m-54 54-7 7"
        />
        <path
          fill="white"
          d="M30 126a15 15 0 0 1 3-30 23 23 0 0 1 45 2 14 14 0 0 1 0 28Z M321 156a12 12 0 0 1 2-24 20 20 0 0 1 39 0 12 12 0 0 1 2 24Z"
        />
      </g>
      <path className="auth-night" fill="#fff1be" d="M325 38a36 36 0 1 0 37 54 36 36 0 0 1-37-54" />
      <path
        className="auth-night"
        transform="translate(20 0)"
        fill="#ffbc37"
        d="M71 90q0 23 20 24-20 1-20 24-1-23-20-24 19-1 20-24M359 40q1 29 25 30-24 1-25 30-1-29-25-30 24-1 25-30"
      />
      <g className="auth-friend">
        <rect x="110" y="34" width="133" height="292" rx="14" fill="#8465fa" />
        <path d="M110 312V48q0-14 14-14h9v292h-9q-14 0-14-14" fill="#6847d9" />
        <Eyes x={170} y={90} spacing={41} />
        <path
          d="M184 115q7 6 14 0"
          fill="none"
          stroke="#211a40"
          strokeWidth="4"
          strokeLinecap="round"
        />
      </g>
      <g className="auth-friend">
        <path fill="#57d4b2" d="M215 326V134q0-10 10-10h83q10 0 10 10v192Z" />
        <Eyes x={256} y={163} />
        <path d="M270 187h12" stroke="#201e32" strokeWidth="5" strokeLinecap="round" />
      </g>
      <g className="auth-friend">
        <path fill="#ffca38" d="M293 326v-97a59 59 0 0 1 118 0v97Z" />
        <Eyes x={345} y={222} spacing={31} />
        <path d="M356 248h62" stroke="#201e32" strokeLinecap="round" strokeWidth="5" />
      </g>
      <g className="auth-friend">
        <path fill="#ff8052" d="M32 326a115 115 0 0 1 230 0Z" />
        <Eyes x={145} y={272} spacing={46} />
        <path fill="#352038" d="M156 289h25a12.5 12.5 0 0 1-25 0" />
        <path stroke="#ef5947" strokeLinecap="round" strokeWidth="10" d="M120 289h9m77 0h9" />
      </g>
    </svg>
  );
}
