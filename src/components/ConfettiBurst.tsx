import { useMemo } from 'react';

interface ConfettiBurstProps {
  active: boolean;
  count?: number;
}

const COLORS = ['#10B981', '#22C55E', '#F59E0B', '#38BDF8', '#F472B6', '#F8FAFC'];

export function ConfettiBurst({ active, count = 42 }: ConfettiBurstProps) {
  const pieces = useMemo(() => {
    return Array.from({ length: count }, (_, i) => {
      const left = ((i * 37 + (i % 7) * 13) % 98) + 1;
      const drift = ((i % 2 === 0 ? 1 : -1) * (25 + ((i * 19) % 70))) + 'px';
      const spin = ((i % 2 === 0 ? 1 : -1) * (360 + ((i * 47) % 520))) + 'deg';
      const duration = (2.1 + ((i * 13) % 15) / 10).toFixed(2) + 's';
      const delay = (((i * 7) % 9) / 18).toFixed(2) + 's';
      const width = 6 + (i % 5) * 2;
      const height = 8 + ((i * 3) % 6);
      const color = COLORS[i % COLORS.length];
      return { i, left, drift, spin, duration, delay, width, height, color };
    });
  }, [count]);

  if (!active) return null;

  return (
    <div className="pointer-events-none fixed inset-0 z-[70] overflow-hidden" aria-hidden="true">
      {pieces.map((p) => (
        <span
          key={p.i}
          className="animate-confetti absolute -top-6 rounded-[2px]"
          style={
            {
              left: `${p.left}%`,
              width: p.width,
              height: p.height,
              backgroundColor: p.color,
              '--drift': p.drift,
              '--spin': p.spin,
              '--duration': p.duration,
              '--delay': p.delay,
            } as React.CSSProperties
          }
        />
      ))}
    </div>
  );
}
