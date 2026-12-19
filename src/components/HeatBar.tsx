import { Flame, Gift, Heart, Lightbulb, Snowflake, Sun, Trophy } from 'lucide-react';
import type { GuessEntry } from '../types/game';
import { getHeatBarWidth, getHeatColors } from '../utils/semanticEngine';
import { Avatar } from './Avatar';

interface HeatBarProps {
  entry: GuessEntry;
  isPulsing?: boolean;
  isLatest?: boolean;
  variant?: 'solo' | 'live';
}

export function HeatBar({ entry, isPulsing = false, isLatest = false, variant = 'solo' }: HeatBarProps) {
  const widthPct = getHeatBarWidth(entry.rank);
  const colors = getHeatColors(entry.tier);
  const isLive = variant === 'live';

  const renderTierIcon = () => {
    if (entry.tier === 'win') {
      return <Trophy className="h-4 w-4 shrink-0 text-[#10B981]" aria-label="Vitória" />;
    }
    if (entry.tier === 'hot') {
      return <Flame className="h-3.5 w-3.5 shrink-0 text-[#4ADE80]" aria-label="Muito quente" />;
    }
    if (entry.tier === 'warm') {
      return <Sun className="h-3.5 w-3.5 shrink-0 text-[#FBBF24]" aria-label="Morno" />;
    }
    return <Snowflake className="h-3.5 w-3.5 shrink-0 text-[#F87171]" aria-label="Frio" />;
  };

  const renderHintIcon = () => {
    if (!entry.isHint) return null;
    if (entry.hintLabel?.includes('PRESENTE') || entry.hintLabel?.includes('DICA DE')) {
      return <Gift className="h-3.5 w-3.5 shrink-0 text-[#FBBF24]" />;
    }
    if (entry.hintLabel?.includes('LIKES')) {
      return <Heart className="h-3.5 w-3.5 shrink-0 text-[#F472B6] fill-[#F472B6]" />;
    }
    return <Lightbulb className="h-3.5 w-3.5 shrink-0 text-[#FBBF24]" />;
  };

  return (
    <div
      id={`guess-bar-${entry.normalized}`}
      className={`relative overflow-hidden rounded-xl border bg-[#131A29] transition-transform duration-200 ${
        isPulsing ? 'animate-duplicate-pulse' : 'animate-bar-enter'
      } ${isLive ? 'min-h-[46px]' : 'min-h-[50px]'}`}
      style={{
        borderColor: isPulsing
          ? '#F59E0B'
          : isLatest || entry.tier === 'win'
            ? colors.border
            : '#222E46',
      }}
    >
      {/* Heat fill bar (compositor-friendly transform scaleX) */}
      <div
        className="pointer-events-none absolute inset-y-0 left-0 origin-left transition-transform duration-500 ease-out"
        style={{
          width: '100%',
          transform: `scaleX(${Math.max(0.08, widthPct / 100)})`,
          background:
            entry.tier === 'win'
              ? 'linear-gradient(90deg, rgba(16,185,129,0.52) 0%, rgba(16,185,129,0.28) 100%)'
              : entry.tier === 'hot'
                ? 'linear-gradient(90deg, rgba(34,197,94,0.42) 0%, rgba(34,197,94,0.16) 100%)'
                : entry.tier === 'warm'
                  ? 'linear-gradient(90deg, rgba(245,158,11,0.40) 0%, rgba(245,158,11,0.14) 100%)'
                  : 'linear-gradient(90deg, rgba(239,68,68,0.38) 0%, rgba(239,68,68,0.12) 100%)',
        }}
        aria-hidden="true"
      />

      {/* Bar edge highlight */}
      <div
        className="pointer-events-none absolute bottom-0 left-0 h-[2px] transition-all duration-500"
        style={{
          width: `${widthPct}%`,
          backgroundColor: colors.bar,
        }}
        aria-hidden="true"
      />

      {/* Content */}
      <div className={`relative z-10 flex items-center justify-between gap-2.5 ${isLive ? 'px-3 py-2' : 'px-3.5 py-2.5'}`}>
        <div className="flex min-w-0 items-center gap-2.5">
          {isLive && entry.username ? (
            <Avatar src={entry.profilePictureUrl} name={entry.username} size={28} />
          ) : (
            renderTierIcon()
          )}

          <div className="min-w-0 flex flex-col">
            <div className="flex items-center gap-1.5 min-w-0">
              {isLive && renderHintIcon()}
              <span
                className={`truncate font-bold tracking-wide text-[#F8FAFC] ${
                  isLive ? 'text-[14px]' : 'text-[15px]'
                }`}
              >
                {entry.word}
              </span>
              {!isLive && entry.isHint && (
                <span className="shrink-0 text-[11px] font-medium text-[#FBBF24]">
                  · Dica
                </span>
              )}
              {isLive && entry.isHint && entry.hintLabel && (
                <span className="truncate text-[10px] font-semibold text-[#FBBF24]">
                  · {entry.hintLabel}
                </span>
              )}
            </div>

            {isLive && entry.username && !entry.isHint && (
              <span className="truncate text-[11px] font-medium text-[#CBD5E1]">
                @{entry.username}
              </span>
            )}
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-2">
          {isLive && !entry.username && renderTierIcon()}
          <span
            className={`font-mono font-bold tabular-nums ${
              isLive ? 'text-[15px]' : 'text-[16px]'
            }`}
            style={{ color: colors.text }}
          >
            #{entry.rank}
          </span>
        </div>
      </div>
    </div>
  );
}
