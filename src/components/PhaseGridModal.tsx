import { Check, X } from 'lucide-react';
import { PHASES } from '../data/phases';

interface PhaseGridModalProps {
  open: boolean;
  onClose: () => void;
  currentPhaseId: number;
  completedPhaseIds: number[];
  onSelectPhase: (phaseId: number) => void;
}

export function PhaseGridModal({
  open,
  onClose,
  currentPhaseId,
  completedPhaseIds,
  onSelectPhase,
}: PhaseGridModalProps) {
  if (!open) return null;

  const completedSet = new Set(completedPhaseIds);
  const progressPct = Math.round((completedSet.size / PHASES.length) * 100);

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/75 backdrop-blur-sm p-0 sm:p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="phases-modal-title"
    >
      <div
        className="animate-win-pop flex w-full max-w-2xl max-h-[88dvh] flex-col rounded-t-3xl sm:rounded-2xl border border-[#222E46] bg-[#131A29] shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-4 border-b border-[#222E46] px-5 py-4">
          <div>
            <h2
              id="phases-modal-title"
              className="text-lg font-bold text-[#F8FAFC]"
              style={{ fontFamily: 'var(--font-display)' }}
            >
              Fases de 1 a 100
            </h2>
            <p className="text-xs text-[#94A3B8] tabular-nums">
              {completedSet.size} de {PHASES.length} concluídas · {progressPct}% completo
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-[#222E46] text-[#CBD5E1] transition-colors hover:bg-[#192236] hover:text-white cursor-pointer"
            aria-label="Fechar seleção de fases"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="nexus-scroll flex-1 overflow-y-auto p-4 sm:p-5">
          <div className="grid grid-cols-5 sm:grid-cols-8 md:grid-cols-10 gap-2">
            {PHASES.map((phase) => {
              const isCompleted = completedSet.has(phase.id);
              const isCurrent = phase.id === currentPhaseId;
              return (
                <button
                  key={phase.id}
                  type="button"
                  onClick={() => {
                    onSelectPhase(phase.id);
                    onClose();
                  }}
                  className={`relative flex h-12 items-center justify-center rounded-xl border font-mono text-sm font-bold tabular-nums transition-all active:scale-95 cursor-pointer ${
                    isCurrent
                      ? 'border-[#10B981] bg-[#10B981]/20 text-[#34D399]'
                      : isCompleted
                        ? 'border-[#22C55E]/40 bg-[#22C55E]/10 text-[#4ADE80] hover:bg-[#22C55E]/20'
                        : 'border-[#222E46] bg-[#090D16] text-[#CBD5E1] hover:border-[#334569] hover:text-white'
                  }`}
                  title={`Fase ${phase.id}${isCompleted ? ' (Concluída)' : ''}`}
                >
                  {phase.id}
                  {isCompleted && (
                    <Check
                      className="absolute right-1 top-1 h-3 w-3 text-[#22C55E]"
                      aria-hidden="true"
                    />
                  )}
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}
