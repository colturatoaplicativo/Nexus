import { useState } from 'react';

interface AvatarProps {
  src?: string;
  name: string;
  size?: number;
  className?: string;
}

const PALETTES = [
  ['#10B981', '#065F46'],
  ['#F59E0B', '#92400E'],
  ['#3B82F6', '#1E40AF'],
  ['#EC4899', '#9D174D'],
  ['#8B5CF6', '#5B21B6'],
  ['#14B8A6', '#115E59'],
  ['#EF4444', '#991B1B'],
  ['#F97316', '#9A3412'],
];

function getPalette(name: string): [string, string] {
  let sum = 0;
  for (let i = 0; i < name.length; i++) {
    sum = (sum + name.charCodeAt(i) * (i + 3)) % 997;
  }
  const pair = PALETTES[sum % PALETTES.length];
  return [pair[0], pair[1]];
}

function getInitials(name: string): string {
  const clean = name.replace(/^@+/, '').trim();
  if (!clean) return '?';
  const parts = clean.split(/[\s._-]+/).filter(Boolean);
  if (parts.length >= 2) {
    return (parts[0][0] + parts[1][0]).toUpperCase();
  }
  return clean.slice(0, 2).toUpperCase();
}

export function Avatar({ src, name, size = 32, className = '' }: AvatarProps) {
  const [imgError, setImgError] = useState(false);
  const [bgA, bgB] = getPalette(name);
  const showImage = Boolean(src) && !imgError;

  return (
    <div
      className={`relative shrink-0 overflow-hidden rounded-full ring-1 ring-white/15 flex items-center justify-center font-bold text-white select-none ${className}`}
      style={{
        width: size,
        height: size,
        background: `linear-gradient(135deg, ${bgA}, ${bgB})`,
        fontSize: Math.max(10, Math.round(size * 0.36)),
      }}
      title={`@${name.replace(/^@+/, '')}`}
    >
      {showImage ? (
        <img
          src={src}
          alt={`Avatar de ${name}`}
          referrerPolicy="no-referrer"
          className="h-full w-full object-cover"
          onError={() => setImgError(true)}
        />
      ) : (
        <span>{getInitials(name)}</span>
      )}
    </div>
  );
}
