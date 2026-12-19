import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Flame,
  Grid2x2,
  Lightbulb,
  Link2,
  Mic,
  MicOff,
  RotateCcw,
  Send,
  Trophy,
  Video,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { ChallengeModal } from './components/ChallengeModal';
import { ConfettiBurst } from './components/ConfettiBurst';
import { HeatBar } from './components/HeatBar';
import { LiveTikTokMode } from './components/LiveTikTokMode';
import { PhaseGridModal } from './components/PhaseGridModal';
import { VictoryModal } from './components/VictoryModal';
import { getPhaseById, PHASES } from './data/phases';
import type { AudioSettings, ChallengePayload, GameProgress, GuessEntry, Phase, SoloRoundState } from './types/game';
import { soundEngine } from './utils/audio';
import {
  buildCustomPhase,
  decodeChallenge,
  evaluateGuess,
  getNextHintWord,
} from './utils/semanticEngine';
import {
  loadAudioSettings,
  loadProgress,
  saveAudioSettings,
  saveProgress,
} from './utils/storage';

function emptyRound(phaseId: number): SoloRoundState {
  return {
    phaseId,
    guesses: [],
    hintsUsed: 0,
    extraHintsUnlocked: 0,
    won: false,
  };
}

export default function App() {
  const [mode, setMode] = useState<'solo' | 'live'>('solo');
  const [progress, setProgress] = useState<GameProgress>(() => loadProgress());
  const [audioSettings, setAudioSettings] = useState<AudioSettings>(() => loadAudioSettings());

  // Optional challenge loaded from ?desafio=...
  const [activeChallenge, setActiveChallenge] = useState<{
    payload: ChallengePayload;
    phase: Phase;
  } | null>(null);
  const [challengeRound, setChallengeRound] = useState<SoloRoundState>(() => emptyRound(0));

  const [inputValue, setInputValue] = useState('');
  const [errorText, setErrorText] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [pulsingNorm, setPulsingNorm] = useState<string | null>(null);
  const [latestGuessId, setLatestGuessId] = useState<string | null>(null);

  // Modals
  const [phasesOpen, setPhasesOpen] = useState(false);
  const [challengeOpen, setChallengeOpen] = useState(false);
  const [victoryOpen, setVictoryOpen] = useState(false);

  const inputRef = useRef<HTMLInputElement | null>(null);

  // Sync audio preferences with Web Audio API synthesizer
  useEffect(() => {
    soundEngine.configure(audioSettings.soundEnabled, audioSettings.voiceEnabled);
    saveAudioSettings(audioSettings);
  }, [audioSettings]);

  // Persist solo progress
  useEffect(() => {
    saveProgress(progress);
  }, [progress]);

  // Read ?desafio=... query parameter on first mount
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    const token = params.get('desafio');
    if (!token) return;
    const payload = decodeChallenge(token);
    if (!payload) return;

    if (payload.customWord) {
      const customPhase = buildCustomPhase(payload.customWord, payload.categoryHint);
      setActiveChallenge({ payload, phase: customPhase });
      setChallengeRound(emptyRound(0));
    } else if (typeof payload.phaseId === 'number') {
      const targetId = Math.max(1, Math.min(PHASES.length, payload.phaseId));
      setProgress((prev) => ({
        ...prev,
        currentPhaseId: targetId,
      }));
      setActiveChallenge({ payload, phase: getPhaseById(targetId) });
    }
  }, []);

  const isCustomChallenge = Boolean(activeChallenge?.payload.customWord);

  const currentPhase: Phase = useMemo(() => {
    if (isCustomChallenge && activeChallenge) return activeChallenge.phase;
    return getPhaseById(progress.currentPhaseId);
  }, [isCustomChallenge, activeChallenge, progress.currentPhaseId]);

  const currentRound: SoloRoundState = useMemo(() => {
    if (isCustomChallenge) return challengeRound;
    return progress.roundsByPhase[currentPhase.id] ?? emptyRound(currentPhase.id);
  }, [isCustomChallenge, challengeRound, progress.roundsByPhase, currentPhase.id]);

  const updateCurrentRound = useCallback(
    (updater: (prev: SoloRoundState) => SoloRoundState) => {
      if (isCustomChallenge) {
        setChallengeRound((prev) => updater(prev));
      } else {
        setProgress((prev) => {
          const existing = prev.roundsByPhase[currentPhase.id] ?? emptyRound(currentPhase.id);
          const updated = updater(existing);
          return {
            ...prev,
            roundsByPhase: {
              ...prev.roundsByPhase,
              [currentPhase.id]: updated,
            },
          };
        });
      }
    },
    [isCustomChallenge, currentPhase.id]
  );

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    window.setTimeout(() => {
      setToast((curr) => (curr === msg ? null : curr));
    }, 2400);
  }, []);

  const handleSubmitGuess = (e: React.FormEvent) => {
    e.preventDefault();
    if (currentRound.won) {
      setVictoryOpen(true);
      return;
    }

    const res = evaluateGuess(currentPhase, inputValue, currentRound.guesses);
    if (res.error) {
      setErrorText(res.error);
      return;
    }
    setErrorText(null);

    if (res.duplicate) {
      soundEngine.playDuplicate();
      setPulsingNorm(res.duplicate.normalized);
      showToast('Palavra já tentada!');
      const el = document.getElementById(`guess-bar-${res.duplicate.normalized}`);
      el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      window.setTimeout(() => {
        setPulsingNorm((curr) => (curr === res.duplicate?.normalized ? null : curr));
      }, 720);
      setInputValue('');
      return;
    }

    if (res.entry) {
      const newEntry = res.entry;
      setLatestGuessId(newEntry.id);
      setInputValue('');

      if (newEntry.tier === 'win') {
        soundEngine.playVictory();
        soundEngine.speakPTBR(`Parabéns! Você acertou a palavra secreta ${currentPhase.word}!`);
        updateCurrentRound((prev) => ({
          ...prev,
          guesses: [...prev.guesses, newEntry].sort((a, b) => a.rank - b.rank),
          won: true,
          wonAt: Date.now(),
        }));

        if (!isCustomChallenge) {
          setProgress((prev) => {
            const alreadyDone = prev.completedPhaseIds.includes(currentPhase.id);
            const nextStreak = prev.streak + 1;
            const realAttempts =
              currentRound.guesses.filter((g) => !g.isHint).length + 1;
            const prevRec = prev.phaseRecords[currentPhase.id];
            const bestAttempts = prevRec ? Math.min(prevRec.attempts, realAttempts) : realAttempts;
            return {
              ...prev,
              completedPhaseIds: alreadyDone
                ? prev.completedPhaseIds
                : [...prev.completedPhaseIds, currentPhase.id],
              phaseRecords: {
                ...prev.phaseRecords,
                [currentPhase.id]: {
                  attempts: bestAttempts,
                  hints: currentRound.hintsUsed,
                  completedAt: Date.now(),
                },
              },
              streak: nextStreak,
              bestStreak: Math.max(prev.bestStreak, nextStreak),
            };
          });
        }
        window.setTimeout(() => setVictoryOpen(true), 420);
      } else {
        soundEngine.playHeat(newEntry.tier);
        updateCurrentRound((prev) => ({
          ...prev,
          guesses: [...prev.guesses, newEntry].sort((a, b) => a.rank - b.rank),
        }));
      }
    }
  };

  const handleUseHint = () => {
    if (currentRound.won) return;

    const hint = getNextHintWord(currentPhase, currentRound.guesses);
    if (!hint) {
      showToast('Todas as dicas já foram usadas!');
      return;
    }

    const res = evaluateGuess(currentPhase, hint.word, currentRound.guesses, {
      isHint: true,
      hintLabel: 'DICA',
    });
    if (res.entry) {
      soundEngine.playHintOrGift();
      setLatestGuessId(res.entry.id);
      updateCurrentRound((prev) => ({
        ...prev,
        guesses: [...prev.guesses, res.entry!].sort((a, b) => a.rank - b.rank),
        hintsUsed: prev.hintsUsed + 1,
        extraHintsUnlocked: Math.min(2, prev.extraHintsUnlocked + 1),
      }));
      showToast(`Dica revelada: ${res.entry.word} (#${res.entry.rank})`);
    }
  };

  const handleSelectPhase = (phaseId: number) => {
    setActiveChallenge(null);
    if (typeof window !== 'undefined' && window.location.search.includes('desafio=')) {
      window.history.replaceState({}, '', window.location.pathname);
    }
    setProgress((prev) => ({ ...prev, currentPhaseId: phaseId }));
    setErrorText(null);
    setInputValue('');
    setVictoryOpen(false);
    inputRef.current?.focus();
  };

  const handleNextPhase = () => {
    setVictoryOpen(false);
    if (isCustomChallenge) {
      handleSelectPhase(progress.currentPhaseId);
      return;
    }
    const nextId = currentPhase.id < PHASES.length ? currentPhase.id + 1 : 1;
    handleSelectPhase(nextId);
  };

  const handleResetRound = () => {
    updateCurrentRound(() => emptyRound(currentPhase.id));
    setErrorText(null);
    setInputValue('');
    setVictoryOpen(false);
    showToast('Rodada reiniciada!');
    inputRef.current?.focus();
  };

  const toggleSound = () =>
    setAudioSettings((s) => ({ ...s, soundEnabled: !s.soundEnabled }));
  const toggleVoice = () =>
    setAudioSettings((s) => ({ ...s, voiceEnabled: !s.voiceEnabled }));

  if (mode === 'live') {
    return (
      <LiveTikTokMode
        onExit={() => setMode('solo')}
        audioSettings={audioSettings}
        onToggleSound={toggleSound}
        onToggleVoice={toggleVoice}
      />
    );
  }

  const realAttempts = currentRound.guesses.filter((g) => !g.isHint).length;
  const bestGuess: GuessEntry | undefined = currentRound.guesses[0];
  const unlockedExtras = currentPhase.extraHints.slice(0, currentRound.extraHintsUnlocked);

  return (
    <div className="min-h-dvh bg-[#090D16] text-[#F8FAFC] flex flex-col">
      <ConfettiBurst active={victoryOpen} count={48} />

      {/* Toast alert */}
      {toast && (
        <div className="animate-toast-in pointer-events-none fixed left-1/2 top-16 z-50 rounded-xl border border-[#F59E0B]/50 bg-[#131A29] px-4 py-2 text-xs font-bold text-[#FBBF24] shadow-2xl whitespace-nowrap">
          {toast}
        </div>
      )}

      {/* Clean single-row Top Bar (max 3 zones, single-line controls) */}
      <header className="sticky top-0 z-30 border-b border-[#222E46] bg-[#090D16]/95 backdrop-blur-md">
        <div className="mx-auto flex h-14 max-w-6xl items-center justify-between gap-4 px-4 sm:px-6">
          {/* Zone 1: Brand wordmark */}
          <h1
            className="text-lg sm:text-xl font-extrabold tracking-tight text-[#F8FAFC] whitespace-nowrap shrink-0"
            style={{ fontFamily: 'var(--font-display)' }}
          >
            NEXUS <span className="text-[#10B981]">PALAVRAS</span>
          </h1>

          {/* Zone 2: Minimal inline desktop status */}
          <div className="hidden md:flex items-center gap-3 text-xs font-medium text-[#94A3B8] tabular-nums whitespace-nowrap">
            <span>{isCustomChallenge ? 'Desafio Especial' : `Fase ${currentPhase.id}`}</span>
            <span aria-hidden="true">·</span>
            <span>{realAttempts} tentativas</span>
            <span aria-hidden="true">·</span>
            <span className="inline-flex items-center gap-1 text-[#FBBF24]">
              <Flame className="h-3.5 w-3.5" />
              {progress.streak} sequência
            </span>
          </div>

          {/* Zone 3: Prominent Live TikTok button */}
          <button
            type="button"
            onClick={() => setMode('live')}
            className="flex h-9 shrink-0 items-center gap-1.5 rounded-xl bg-[#EF4444] px-3 sm:px-4 text-xs font-bold text-white transition-transform hover:bg-[#DC2626] active:scale-[0.97] whitespace-nowrap cursor-pointer"
          >
            <Video className="h-3.5 w-3.5" />
            MODO LIVE TIKTOK
          </button>
        </div>
      </header>

      {/* Main Content Workspace (mobile-first single column -> balanced 2-column on desktop) */}
      <main className="mx-auto flex w-full max-w-6xl flex-1 flex-col gap-5 px-4 py-4 sm:px-6 sm:py-6 lg:grid lg:grid-cols-12 lg:items-start lg:gap-7">
        {/* Left / Primary Play Column */}
        <section className="flex flex-col gap-4 lg:col-span-8">
          {/* Compact mobile status line + Action Toolbar */}
          <div className="flex flex-col gap-3">
            <div className="flex items-center justify-between gap-2 md:hidden text-xs font-medium text-[#94A3B8] tabular-nums">
              <div className="flex items-center gap-2">
                <span className="font-bold text-[#F8FAFC]">
                  {isCustomChallenge ? 'Desafio' : `FASE ${currentPhase.id}`}
                </span>
                <span aria-hidden="true">·</span>
                <span>{realAttempts} tent.</span>
              </div>
              <span className="inline-flex items-center gap-1 font-semibold text-[#FBBF24]">
                <Flame className="h-3.5 w-3.5" />
                {progress.streak}
              </span>
            </div>

            {/* Action buttons bar */}
            <div className="flex items-center gap-2 overflow-x-auto pb-0.5">
              <button
                type="button"
                onClick={handleUseHint}
                disabled={currentRound.won}
                className="flex h-10 shrink-0 items-center gap-1.5 rounded-xl border border-[#F59E0B]/40 bg-[#F59E0B]/10 px-3.5 text-xs font-bold text-[#FBBF24] transition-colors hover:bg-[#F59E0B]/20 disabled:opacity-45 cursor-pointer whitespace-nowrap"
              >
                <Lightbulb className="h-4 w-4" />
                DICA
              </button>

              <button
                type="button"
                onClick={() => setPhasesOpen(true)}
                className="flex h-10 shrink-0 items-center gap-1.5 rounded-xl border border-[#222E46] bg-[#131A29] px-3.5 text-xs font-semibold text-[#F8FAFC] transition-colors hover:bg-[#192236] cursor-pointer whitespace-nowrap"
              >
                <Grid2x2 className="h-4 w-4 text-[#94A3B8]" />
                FASES
              </button>

              <button
                type="button"
                onClick={() => setChallengeOpen(true)}
                className="flex h-10 shrink-0 items-center gap-1.5 rounded-xl border border-[#222E46] bg-[#131A29] px-3.5 text-xs font-semibold text-[#F8FAFC] transition-colors hover:bg-[#192236] cursor-pointer whitespace-nowrap"
              >
                <Link2 className="h-4 w-4 text-[#10B981]" />
                DESAFIAR AMIGO
              </button>

              <button
                type="button"
                onClick={toggleSound}
                className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-[#222E46] bg-[#131A29] text-[#CBD5E1] hover:bg-[#192236] hover:text-white cursor-pointer"
                title={audioSettings.soundEnabled ? 'Silenciar efeitos' : 'Ativar efeitos'}
                aria-label="Alternar som"
              >
                {audioSettings.soundEnabled ? (
                  <Volume2 className="h-4 w-4" />
                ) : (
                  <VolumeX className="h-4 w-4 text-[#EF4444]" />
                )}
              </button>

              <button
                type="button"
                onClick={toggleVoice}
                className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-[#222E46] bg-[#131A29] text-[#CBD5E1] hover:bg-[#192236] hover:text-white cursor-pointer"
                title={audioSettings.voiceEnabled ? 'Desativar narração' : 'Ativar narração'}
                aria-label="Alternar voz"
              >
                {audioSettings.voiceEnabled ? (
                  <Mic className="h-4 w-4 text-[#10B981]" />
                ) : (
                  <MicOff className="h-4 w-4 text-[#94A3B8]" />
                )}
              </button>
            </div>
          </div>

          {/* Clue card */}
          <div className="rounded-2xl border border-[#222E46] bg-[#131A29] px-4 py-3.5 sm:px-5 sm:py-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-xs font-medium text-[#34D399]">
                  {activeChallenge?.payload.sender
                    ? `Desafio de ${activeChallenge.payload.sender}`
                    : isCustomChallenge
                      ? 'Palavra secreta personalizada'
                      : `Pista da Fase ${currentPhase.id}`}
                </p>
                <p className="mt-1 text-base font-semibold text-[#F8FAFC] leading-snug">
                  {currentPhase.categoryHint}
                </p>
              </div>
              {currentRound.won && (
                <button
                  type="button"
                  onClick={() => setVictoryOpen(true)}
                  className="flex h-9 shrink-0 items-center gap-1.5 rounded-xl bg-[#10B981] px-3 text-xs font-bold text-[#052E16] cursor-pointer whitespace-nowrap"
                >
                  <Trophy className="h-3.5 w-3.5" />
                  Vitória
                </button>
              )}
            </div>

            {unlockedExtras.length > 0 && (
              <div className="mt-3 space-y-1.5 border-t border-[#222E46] pt-2.5">
                {unlockedExtras.map((hint, idx) => (
                  <p key={idx} className="text-xs text-[#CBD5E1]">
                    <span className="font-semibold text-[#FBBF24]">Pista {idx + 2}:</span> {hint}
                  </p>
                ))}
              </div>
            )}
          </div>

          {/* Guess input form */}
          <form onSubmit={handleSubmitGuess} className="flex items-stretch gap-2.5">
            <input
              ref={inputRef}
              type="text"
              value={inputValue}
              onChange={(e) => {
                setInputValue(e.target.value);
                if (errorText) setErrorText(null);
              }}
              placeholder={
                currentRound.won ? 'Você já acertou! Veja o resultado' : 'Digite uma palavra em português...'
              }
              disabled={currentRound.won}
              autoComplete="off"
              autoCorrect="off"
              spellCheck={false}
              className="h-13 flex-1 rounded-2xl border border-[#222E46] bg-[#131A29] px-4 text-base font-semibold text-[#F8FAFC] placeholder-[#64748B] outline-none transition-colors focus:border-[#10B981] disabled:opacity-60"
            />
            <button
              type="submit"
              className="flex h-13 shrink-0 items-center justify-center gap-2 rounded-2xl bg-[#10B981] px-5 text-sm font-bold text-[#052E16] transition-transform hover:bg-[#34D399] active:scale-[0.98] cursor-pointer whitespace-nowrap"
              aria-label="Enviar palpite"
            >
              <Send className="h-4 w-4" />
              <span className="hidden sm:inline">Testar</span>
            </button>
          </form>

          {errorText && (
            <p className="-mt-2 px-1 text-xs font-medium text-[#F87171]">{errorText}</p>
          )}

          {/* Sorted Heat Bars Feed */}
          <div className="space-y-2">
            {currentRound.guesses.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-[#222E46] bg-[#131A29]/50 px-5 py-10 text-center">
                <p className="text-base font-bold text-[#F8FAFC]">
                  Descubra a palavra secreta #1
                </p>
                <p className="mx-auto mt-1.5 max-w-md text-xs leading-relaxed text-[#94A3B8]">
                  Cada palavra recebe uma posição de proximidade semântica. Quanto menor o número, mais perto você está!
                </p>
              </div>
            ) : (
              currentRound.guesses.map((entry) => (
                <HeatBar
                  key={entry.id}
                  entry={entry}
                  isPulsing={pulsingNorm === entry.normalized}
                  isLatest={latestGuessId === entry.id}
                />
              ))
            )}
          </div>
        </section>

        {/* Right / Secondary Summary Sidebar */}
        <aside className="flex flex-col gap-4 lg:col-span-4 lg:sticky lg:top-20">
          {/* Heat Scale Guide */}
          <div className="rounded-2xl border border-[#222E46] bg-[#131A29] p-4 sm:p-5 space-y-3">
            <h2
              className="text-sm font-bold text-[#F8FAFC]"
              style={{ fontFamily: 'var(--font-display)' }}
            >
              Termômetro semântico
            </h2>
            <div className="space-y-2 text-xs">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-[#34D399]">#1 · Vitória</span>
                <span className="h-2 w-24 rounded-full bg-[#10B981]" />
              </div>
              <div className="flex items-center justify-between">
                <span className="font-semibold text-[#4ADE80]">#2 – #150 · Muito quente</span>
                <span className="h-2 w-20 rounded-full bg-[#22C55E]" />
              </div>
              <div className="flex items-center justify-between">
                <span className="font-semibold text-[#FBBF24]">#151 – #600 · Morno</span>
                <span className="h-2 w-14 rounded-full bg-[#F59E0B]" />
              </div>
              <div className="flex items-center justify-between">
                <span className="font-semibold text-[#F87171]">#601+ · Frio</span>
                <span className="h-2 w-8 rounded-full bg-[#EF4444]" />
              </div>
            </div>
          </div>

          {/* Round Stats */}
          <div className="rounded-2xl border border-[#222E46] bg-[#131A29] p-4 sm:p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h2
                className="text-sm font-bold text-[#F8FAFC]"
                style={{ fontFamily: 'var(--font-display)' }}
              >
                Seu progresso
              </h2>
              {currentRound.guesses.length > 0 && (
                <button
                  type="button"
                  onClick={handleResetRound}
                  className="flex items-center gap-1 text-[11px] font-semibold text-[#94A3B8] hover:text-[#F8FAFC] cursor-pointer"
                >
                  <RotateCcw className="h-3 w-3" />
                  Reiniciar
                </button>
              )}
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div className="rounded-xl border border-[#222E46] bg-[#090D16] p-3">
                <p className="text-[11px] text-[#94A3B8]">Fases vencidas</p>
                <p className="mt-0.5 font-mono text-xl font-bold text-[#F8FAFC] tabular-nums">
                  {progress.completedPhaseIds.length}
                  <span className="text-xs font-medium text-[#64748B]">/{PHASES.length}</span>
                </p>
              </div>
              <div className="rounded-xl border border-[#222E46] bg-[#090D16] p-3">
                <p className="text-[11px] text-[#94A3B8]">Melhor palpite</p>
                <p className="mt-0.5 font-mono text-xl font-bold text-[#34D399] tabular-nums">
                  {bestGuess ? `#${bestGuess.rank}` : '—'}
                </p>
              </div>
            </div>

            <div className="flex items-center justify-between border-t border-[#222E46] pt-3 text-xs text-[#94A3B8] tabular-nums">
              <span>Recorde de sequência</span>
              <span className="font-mono font-bold text-[#FBBF24]">
                {progress.bestStreak} vitórias
              </span>
            </div>
          </div>

          {/* TikTok Live Promo Card */}
          <div className="rounded-2xl border border-[#222E46] bg-[#131A29] p-4 sm:p-5 space-y-2.5">
            <h2
              className="text-sm font-bold text-[#F8FAFC]"
              style={{ fontFamily: 'var(--font-display)' }}
            >
              Transmitir ao vivo no celular
            </h2>
            <p className="text-xs leading-relaxed text-[#94A3B8]">
              Conecte seu chat do TikTok via WebSocket em layout 9:16 automático com placar de vencedores, meta de likes e dicas por presente.
            </p>
            <button
              type="button"
              onClick={() => setMode('live')}
              className="flex h-10 w-full items-center justify-center gap-2 rounded-xl border border-[#EF4444]/40 bg-[#EF4444]/15 text-xs font-bold text-[#FCA5A5] transition-colors hover:bg-[#EF4444]/25 cursor-pointer whitespace-nowrap"
            >
              <Video className="h-4 w-4" />
              Abrir Modo Live 9:16
            </button>
          </div>
        </aside>
      </main>

      {/* Modals */}
      <PhaseGridModal
        open={phasesOpen}
        onClose={() => setPhasesOpen(false)}
        currentPhaseId={currentPhase.id}
        completedPhaseIds={progress.completedPhaseIds}
        onSelectPhase={handleSelectPhase}
      />

      <ChallengeModal
        open={challengeOpen}
        onClose={() => setChallengeOpen(false)}
        currentPhase={currentPhase}
        currentAttempts={realAttempts}
      />

      <VictoryModal
        open={victoryOpen}
        onClose={() => setVictoryOpen(false)}
        phase={currentPhase}
        guesses={currentRound.guesses}
        hintsUsed={currentRound.hintsUsed}
        isCustomChallenge={isCustomChallenge}
        onNextPhase={handleNextPhase}
      />
    </div>
  );
}
