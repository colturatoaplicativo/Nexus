import { useState } from 'react';
import { Check, Copy, Link2, Share2, X } from 'lucide-react';
import type { Phase } from '../types/game';
import { encodeChallenge, sanitizeInputWord } from '../utils/semanticEngine';

interface ChallengeModalProps {
  open: boolean;
  onClose: () => void;
  currentPhase: Phase;
  currentAttempts: number;
}

export function ChallengeModal({ open, onClose, currentPhase, currentAttempts }: ChallengeModalProps) {
  const [mode, setMode] = useState<'current' | 'custom'>('current');
  const [customWord, setCustomWord] = useState('');
  const [customHint, setCustomHint] = useState('');
  const [senderName, setSenderName] = useState('');
  const [copied, setCopied] = useState(false);

  if (!open) return null;

  const baseUrl =
    typeof window !== 'undefined'
      ? `${window.location.origin}${window.location.pathname}`
      : '';

  const validCustom = sanitizeInputWord(customWord).length >= 2;
  const token =
    mode === 'current'
      ? encodeChallenge({
          phaseId: currentPhase.id > 0 ? currentPhase.id : 1,
          sender: senderName.trim() || undefined,
          attempts: currentAttempts > 0 ? currentAttempts : undefined,
        })
      : validCustom
        ? encodeChallenge({
            customWord: sanitizeInputWord(customWord).toUpperCase(),
            categoryHint: customHint.trim() || undefined,
            sender: senderName.trim() || undefined,
          })
        : '';

  const challengeLink = token ? `${baseUrl}?desafio=${token}` : '';
  const shareMessage =
    mode === 'current'
      ? `Consegue descobrir a palavra da Fase ${currentPhase.id} no NEXUS PALAVRAS?${
          currentAttempts > 0 ? ` Eu tentei ${currentAttempts}x.` : ''
        } Aceite o desafio:\n${challengeLink}`
      : `Criei uma palavra secreta para você adivinhar no NEXUS PALAVRAS!${
          senderName.trim() ? ` Desafio de ${senderName.trim()}.` : ''
        }\n${challengeLink}`;

  const handleCopy = async () => {
    if (!challengeLink) return;
    try {
      await navigator.clipboard.writeText(challengeLink);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2200);
    } catch {
      const el = document.createElement('textarea');
      el.value = challengeLink;
      document.body.appendChild(el);
      el.select();
      document.execCommand('copy');
      document.body.removeChild(el);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2200);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/75 backdrop-blur-sm p-0 sm:p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="challenge-modal-title"
    >
      <div
        className="animate-win-pop flex w-full max-w-md flex-col rounded-t-3xl sm:rounded-2xl border border-[#222E46] bg-[#131A29] shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-4 border-b border-[#222E46] px-5 py-4">
          <div className="flex items-center gap-2.5">
            <Link2 className="h-5 w-5 text-[#10B981]" />
            <h2
              id="challenge-modal-title"
              className="text-lg font-bold text-[#F8FAFC]"
              style={{ fontFamily: 'var(--font-display)' }}
            >
              Desafiar amigo
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex h-10 w-10 items-center justify-center rounded-xl text-[#94A3B8] transition-colors hover:bg-[#192236] hover:text-white cursor-pointer"
            aria-label="Fechar desafio"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          {/* Segmented mode selector */}
          <div className="grid grid-cols-2 gap-1 rounded-xl bg-[#090D16] p-1 border border-[#222E46]">
            <button
              type="button"
              onClick={() => setMode('current')}
              className={`h-10 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                mode === 'current'
                  ? 'bg-[#192236] text-[#F8FAFC]'
                  : 'text-[#94A3B8] hover:text-[#F8FAFC]'
              }`}
            >
              Fase atual ({currentPhase.id > 0 ? `#${currentPhase.id}` : 'Atual'})
            </button>
            <button
              type="button"
              onClick={() => setMode('custom')}
              className={`h-10 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                mode === 'custom'
                  ? 'bg-[#192236] text-[#F8FAFC]'
                  : 'text-[#94A3B8] hover:text-[#F8FAFC]'
              }`}
            >
              Palavra secreta
            </button>
          </div>

          {mode === 'custom' && (
            <div className="space-y-3">
              <div>
                <label htmlFor="custom-word" className="mb-1.5 block text-xs font-medium text-[#CBD5E1]">
                  Sua palavra secreta
                </label>
                <input
                  id="custom-word"
                  type="text"
                  value={customWord}
                  onChange={(e) => setCustomWord(e.target.value)}
                  placeholder="Ex: GIRASSOL"
                  className="h-11 w-full rounded-xl border border-[#222E46] bg-[#090D16] px-3.5 text-sm font-medium text-[#F8FAFC] placeholder-[#64748B] outline-none focus:border-[#10B981]"
                  maxLength={24}
                />
              </div>
              <div>
                <label htmlFor="custom-hint" className="mb-1.5 block text-xs font-medium text-[#CBD5E1]">
                  Pista sutil (opcional)
                </label>
                <input
                  id="custom-hint"
                  type="text"
                  value={customHint}
                  onChange={(e) => setCustomHint(e.target.value)}
                  placeholder="Ex: Flor que acompanha o sol"
                  className="h-11 w-full rounded-xl border border-[#222E46] bg-[#090D16] px-3.5 text-sm text-[#F8FAFC] placeholder-[#64748B] outline-none focus:border-[#10B981]"
                  maxLength={60}
                />
              </div>
            </div>
          )}

          <div>
            <label htmlFor="sender-name" className="mb-1.5 block text-xs font-medium text-[#CBD5E1]">
              Seu nome (opcional)
            </label>
            <input
              id="sender-name"
              type="text"
              value={senderName}
              onChange={(e) => setSenderName(e.target.value)}
              placeholder="Ex: Marcelo"
              className="h-11 w-full rounded-xl border border-[#222E46] bg-[#090D16] px-3.5 text-sm text-[#F8FAFC] placeholder-[#64748B] outline-none focus:border-[#10B981]"
              maxLength={24}
            />
          </div>

          {challengeLink ? (
            <>
              <div className="rounded-xl border border-[#222E46] bg-[#090D16] px-3 py-2.5">
                <p className="truncate font-mono text-[11px] text-[#94A3B8]">{challengeLink}</p>
              </div>
              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={handleCopy}
                  className="flex h-12 items-center justify-center gap-2 rounded-xl border border-[#222E46] bg-[#192236] px-3 text-xs font-semibold text-[#F8FAFC] transition-colors hover:border-[#334569] whitespace-nowrap cursor-pointer"
                >
                  {copied ? <Check className="h-4 w-4 text-[#10B981]" /> : <Copy className="h-4 w-4" />}
                  {copied ? 'Link copiado!' : 'Copiar link'}
                </button>
                <a
                  href={`https://wa.me/?text=${encodeURIComponent(shareMessage)}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex h-12 items-center justify-center gap-2 rounded-xl bg-[#10B981] px-3 text-xs font-bold text-[#052E16] transition-colors hover:bg-[#34D399] whitespace-nowrap"
                >
                  <Share2 className="h-4 w-4" />
                  Enviar WhatsApp
                </a>
              </div>
            </>
          ) : (
            <p className="text-center text-xs text-[#94A3B8]">
              Digite uma palavra com pelo menos 2 letras para gerar o link.
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
