import { useState } from 'react';
import { ArrowRight, Check, Copy, Share2, Trophy, X } from 'lucide-react';
import type { GuessEntry, Phase } from '../types/game';
import { buildShareSummary, getHeatColors, getHeatTier } from '../utils/semanticEngine';

interface VictoryModalProps {
  open: boolean;
  onClose: () => void;
  phase: Phase;
  guesses: GuessEntry[];
  hintsUsed: number;
  isCustomChallenge: boolean;
  onNextPhase: () => void;
}

export function VictoryModal({
  open,
  onClose,
  phase,
  guesses,
  hintsUsed,
  isCustomChallenge,
  onNextPhase,
}: VictoryModalProps) {
  const [copied, setCopied] = useState(false);

  if (!open) return null;

  const realAttempts = guesses.filter((g) => !g.isHint).length;
  const top30 = phase.sortedCluster.slice(0, 30);
  const label = isCustomChallenge ? 'Desafio Especial' : `Fase ${phase.id}`;
  const shareText = buildShareSummary(label, guesses, hintsUsed);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(shareText);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2200);
    } catch {
      // Fallback hidden textarea copy
      const el = document.createElement('textarea');
      el.value = shareText;
      document.body.appendChild(el);
      el.select();
      document.execCommand('copy');
      document.body.removeChild(el);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2200);
    }
  };

  const whatsappUrl = `https://wa.me/?text=${encodeURIComponent(shareText)}`;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/80 backdrop-blur-sm p-0 sm:p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="victory-modal-title"
    >
      <div
        className="animate-win-pop flex w-full max-w-lg max-h-[90dvh] flex-col rounded-t-3xl sm:rounded-2xl border border-[#10B981]/45 bg-[#131A29] shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Top banner */}
        <div className="relative border-b border-[#222E46] px-6 pt-6 pb-5 text-center">
          <button
            type="button"
            onClick={onClose}
            className="absolute right-4 top-4 flex h-10 w-10 items-center justify-center rounded-xl text-[#94A3B8] transition-colors hover:bg-[#192236] hover:text-white cursor-pointer"
            aria-label="Fechar janela de vitória"
          >
            <X className="h-5 w-5" />
          </button>

          <div className="mx-auto mb-3 flex h-14 w-14 items-center justify-center rounded-2xl bg-[#10B981]/15 border border-[#10B981]/40">
            <Trophy className="h-7 w-7 text-[#10B981]" />
          </div>
          <p className="text-xs font-medium text-[#34D399]">{label} concluída</p>
          <h2
            id="victory-modal-title"
            className="mt-1 text-3xl font-extrabold tracking-tight text-[#F8FAFC]"
            style={{ fontFamily: 'var(--font-display)' }}
          >
            {phase.word}
          </h2>
          <p className="mt-2 text-sm text-[#94A3B8] tabular-nums">
            {realAttempts} {realAttempts === 1 ? 'tentativa' : 'tentativas'}
            <span className="mx-2" aria-hidden="true">·</span>
            {hintsUsed} {hintsUsed === 1 ? 'dica usada' : 'dicas usadas'}
          </p>
        </div>

        {/* Actions */}
        <div className="grid grid-cols-1 gap-2.5 px-5 pt-4 pb-3">
          <button
            type="button"
            onClick={onNextPhase}
            className="flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-[#10B981] px-5 text-sm font-bold text-[#052E16] transition-transform hover:bg-[#34D399] active:scale-[0.98] whitespace-nowrap cursor-pointer"
          >
            {isCustomChallenge ? 'Jogar Fases' : 'PRÓXIMA FASE'}
            <ArrowRight className="h-4 w-4" />
          </button>

          <div className="grid grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={handleCopy}
              className="flex h-11 items-center justify-center gap-2 rounded-xl border border-[#222E46] bg-[#090D16] px-3 text-xs font-semibold text-[#F8FAFC] transition-colors hover:border-[#334569] hover:bg-[#192236] whitespace-nowrap cursor-pointer"
            >
              {copied ? <Check className="h-4 w-4 text-[#10B981]" /> : <Copy className="h-4 w-4 text-[#94A3B8]" />}
              {copied ? 'Copiado!' : 'COMPARTILHAR'}
            </button>
            <a
              href={whatsappUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="flex h-11 items-center justify-center gap-2 rounded-xl border border-[#22C55E]/35 bg-[#22C55E]/10 px-3 text-xs font-semibold text-[#4ADE80] transition-colors hover:bg-[#22C55E]/20 whitespace-nowrap"
            >
              <Share2 className="h-4 w-4" />
              WhatsApp
            </a>
          </div>
        </div>

        {/* Scrollable Top 30 closest words */}
        <div className="flex flex-1 flex-col overflow-hidden border-t border-[#222E46] px-5 pt-3 pb-4">
          <p className="mb-2.5 text-xs font-semibold text-[#94A3B8]">
            Top 30 palavras mais próximas
          </p>
          <div className="nexus-scroll flex-1 overflow-y-auto pr-1 space-y-1.5 max-h-[260px]">
            <div className="flex items-center justify-between rounded-lg bg-[#10B981]/15 border border-[#10B981]/40 px-3 py-2 text-sm">
              <span className="font-bold text-[#F8FAFC]">{phase.word}</span>
              <span className="font-mono font-bold text-[#34D399] tabular-nums">#1</span>
            </div>
            {top30.map((item) => {
              const tier = getHeatTier(item.rank);
              const colors = getHeatColors(tier);
              return (
                <div
                  key={item.normalized}
                  className="flex items-center justify-between rounded-lg border border-[#222E46] bg-[#090D16] px-3 py-2 text-sm"
                >
                  <span className="font-medium text-[#E2E8F0]">{item.word.toUpperCase()}</span>
                  <span className="font-mono text-xs font-bold tabular-nums" style={{ color: colors.text }}>
                    #{item.rank}
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}
