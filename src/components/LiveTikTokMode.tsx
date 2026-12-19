import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  Bot,
  Clock,
  Eye,
  EyeOff,
  Gift,
  Heart,
  Radio,
  RotateCcw,
  Send,
  Settings2,
  Trash2,
  Trophy,
  Volume2,
  VolumeX,
  Wifi,
  WifiOff,
} from 'lucide-react';
import { PHASES } from '../data/phases';
import { getDefaultWsUrl, TikTokLiveClient } from '../services/tiktokLive';
import type {
  AudioSettings,
  GuessEntry,
  LiveConnectionState,
  LiveIncomingMessage,
  LiveSettings,
  LiveWinner,
  Phase,
} from '../types/game';
import { soundEngine } from '../utils/audio';
import {
  evaluateGuess,
  extractChatWord,
  getHeatColors,
  getNextHintWord,
} from '../utils/semanticEngine';
import {
  clearLiveWinners,
  loadLiveSettings,
  loadLiveUsedPhases,
  loadLiveWinners,
  saveLiveSettings,
  saveLiveUsedPhases,
  saveLiveWinners,
} from '../utils/storage';
import { Avatar } from './Avatar';
import { ConfettiBurst } from './ConfettiBurst';
import { HeatBar } from './HeatBar';

interface LiveTikTokModeProps {
  onExit: () => void;
  audioSettings: AudioSettings;
  onToggleSound: () => void;
  onToggleVoice: () => void;
}

const ROUND_DURATION_SECONDS = 300; // 5 minutes
const VICTORY_OVERLAY_SECONDS = 8;
const TIMEOUT_OVERLAY_SECONDS = 5;

const SIMULATED_USERS = [
  { uniqueId: 'lucas.oliveira', nickname: 'Lucas' },
  { uniqueId: 'camila_santos', nickname: 'Camila' },
  { uniqueId: 'rafael.costa99', nickname: 'Rafael' },
  { uniqueId: 'mariana.br', nickname: 'Mariana' },
  { uniqueId: 'thiago_ferreira', nickname: 'Thiago' },
  { uniqueId: 'beatriz.lima', nickname: 'Beatriz' },
  { uniqueId: 'pedro.alves', nickname: 'Pedro' },
  { uniqueId: 'juliana_rocha', nickname: 'Juliana' },
  { uniqueId: 'gabriel.mendes', nickname: 'Gabriel' },
  { uniqueId: 'larissa.souza', nickname: 'Larissa' },
];

const SIMULATED_RANDOM_WORDS = [
  'casa', 'sol', 'agua', 'trabalho', 'mesa', 'festa', 'viagem', 'tempo',
  'musica', 'rua', 'amigo', 'noite', 'dia', 'cidade', 'carro', 'comida',
  'escola', 'natureza', 'calor', 'frio', 'janela', 'livro', 'celular', 'porta',
];

function pickNextPhase(usedIds: number[]): { phase: Phase; nextUsed: number[] } {
  let pool = PHASES.filter((p) => !usedIds.includes(p.id));
  let updatedUsed = usedIds;
  if (pool.length === 0) {
    pool = [...PHASES];
    updatedUsed = [];
  }
  const idx = Math.floor(Math.random() * pool.length);
  const chosen = pool[idx];
  return { phase: chosen, nextUsed: [...updatedUsed, chosen.id] };
}

function formatTimer(totalSec: number): string {
  const s = Math.max(0, totalSec);
  const mm = Math.floor(s / 60);
  const ss = s % 60;
  return `${String(mm).padStart(2, '0')}:${String(ss).padStart(2, '0')}`;
}

export function LiveTikTokMode({
  onExit,
  audioSettings,
  onToggleSound,
  onToggleVoice,
}: LiveTikTokModeProps) {
  const [liveSettings, setLiveSettings] = useState<LiveSettings>(() => loadLiveSettings());
  const [wsState, setWsState] = useState<LiveConnectionState>('disconnected');
  const [wsStatusLabel, setWsStatusLabel] = useState<string>('Desconectado');
  const [panelOpen, setPanelOpen] = useState(true);
  const [showCustomServer, setShowCustomServer] = useState(false);
  const [simulating, setSimulating] = useState(false);

  const [roundNumber, setRoundNumber] = useState(1);
  const [phase, setPhase] = useState<Phase>(() => {
    const used = loadLiveUsedPhases();
    const { phase: picked, nextUsed } = pickNextPhase(used);
    saveLiveUsedPhases(nextUsed);
    return picked;
  });

  const [guesses, setGuesses] = useState<GuessEntry[]>([]);
  const [latestGuess, setLatestGuess] = useState<GuessEntry | null>(null);
  const [likesCount, setLikesCount] = useState(0);
  const [timeLeft, setTimeLeft] = useState(ROUND_DURATION_SECONDS);
  const [winners, setWinners] = useState<LiveWinner[]>(() =>
    loadLiveWinners().sort((a, b) => b.wins - a.wins)
  );
  const [notice, setNotice] = useState<string | null>(null);
  const [pulsingNorm, setPulsingNorm] = useState<string | null>(null);

  // Victory / Timeout overlay state
  const [roundOutcome, setRoundOutcome] = useState<
    | null
    | {
        type: 'victory';
        winnerName: string;
        winnerUniqueId: string;
        winnerAvatar?: string;
        word: string;
        countdown: number;
      }
    | {
        type: 'timeout';
        word: string;
        countdown: number;
      }
  >(null);

  // Manual reserve input
  const [manualUser, setManualUser] = useState('convidado');
  const [manualWord, setManualWord] = useState('');

  // Wake Lock status (for user clarity only inside panel)
  const wakeLockRef = useRef<{ release: () => Promise<void> } | null>(null);

  // Refs for stable callbacks inside intervals / WebSocket handlers
  const phaseRef = useRef<Phase>(phase);
  const guessesRef = useRef<GuessEntry[]>(guesses);
  const outcomeRef = useRef(roundOutcome);
  const likeGoalRef = useRef(liveSettings.likeGoal || 500);
  const simStepRef = useRef(0);
  const wsClientRef = useRef<TikTokLiveClient | null>(null);

  useEffect(() => {
    phaseRef.current = phase;
  }, [phase]);
  useEffect(() => {
    guessesRef.current = guesses;
  }, [guesses]);
  useEffect(() => {
    outcomeRef.current = roundOutcome;
  }, [roundOutcome]);
  useEffect(() => {
    likeGoalRef.current = Math.max(50, liveSettings.likeGoal || 500);
  }, [liveSettings.likeGoal]);

  // Persist live settings
  useEffect(() => {
    saveLiveSettings(liveSettings);
  }, [liveSettings]);

  // Screen Wake Lock API so phone never turns off during live
  useEffect(() => {
    let cancelled = false;

    const acquireWakeLock = async () => {
      try {
        const nav = navigator as Navigator & {
          wakeLock?: { request: (type: 'screen') => Promise<{ release: () => Promise<void> }> };
        };
        if (nav.wakeLock && !cancelled && document.visibilityState === 'visible') {
          const lock = await nav.wakeLock.request('screen');
          if (cancelled) {
            await lock.release().catch(() => {});
          } else {
            wakeLockRef.current = lock;
          }
        }
      } catch {
        // Wake lock unsupported or denied
      }
    };

    acquireWakeLock();
    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        acquireWakeLock();
      }
    };
    document.addEventListener('visibilitychange', handleVisibility);

    return () => {
      cancelled = true;
      document.removeEventListener('visibilitychange', handleVisibility);
      if (wakeLockRef.current) {
        wakeLockRef.current.release().catch(() => {});
        wakeLockRef.current = null;
      }
    };
  }, []);

  const flashNotice = useCallback((text: string) => {
    setNotice(text);
    window.setTimeout(() => {
      setNotice((prev) => (prev === text ? null : prev));
    }, 2400);
  }, []);

  const startNextRound = useCallback(() => {
    const used = loadLiveUsedPhases();
    const { phase: nextPhase, nextUsed } = pickNextPhase(used);
    saveLiveUsedPhases(nextUsed);
    setPhase(nextPhase);
    setGuesses([]);
    setLatestGuess(null);
    setTimeLeft(ROUND_DURATION_SECONDS);
    setRoundOutcome(null);
    setRoundNumber((r) => r + 1);
    simStepRef.current = 0;
  }, []);

  const releaseHint = useCallback((hintLabel: string, byUser?: string, avatar?: string) => {
    if (outcomeRef.current) return;
    const hint = getNextHintWord(phaseRef.current, guessesRef.current);
    if (!hint) return;
    const res = evaluateGuess(phaseRef.current, hint.word, guessesRef.current, {
      isHint: true,
      hintLabel,
      username: byUser,
      profilePictureUrl: avatar,
    });
    if (res.entry) {
      soundEngine.playHintOrGift();
      setGuesses((prev) => [...prev, res.entry!].sort((a, b) => a.rank - b.rank));
      setLatestGuess(res.entry);
      if (hintLabel.includes('PRESENTE') && byUser) {
        soundEngine.speakPTBR(`Obrigado pelo presente, ${byUser}! Dica liberada.`);
      } else if (hintLabel.includes('LIKES')) {
        soundEngine.speakPTBR('Meta de likes batida! Dica grátis na tela.');
      }
    }
  }, []);

  const recordWinner = useCallback(
    (uniqueId: string, nickname: string, profilePictureUrl?: string) => {
      setWinners((prev) => {
        const cleanId = uniqueId.replace(/^@+/, '');
        const existingIdx = prev.findIndex((w) => w.uniqueId.toLowerCase() === cleanId.toLowerCase());
        let next: LiveWinner[];
        if (existingIdx >= 0) {
          next = prev.map((w, i) =>
            i === existingIdx
              ? {
                  ...w,
                  wins: w.wins + 1,
                  nickname: nickname || w.nickname,
                  profilePictureUrl: profilePictureUrl || w.profilePictureUrl,
                  lastWinAt: Date.now(),
                }
              : w
          );
        } else {
          next = [
            ...prev,
            {
              uniqueId: cleanId,
              nickname: nickname || cleanId,
              profilePictureUrl,
              wins: 1,
              lastWinAt: Date.now(),
            },
          ];
        }
        const sorted = next.sort((a, b) => b.wins - a.wins || b.lastWinAt - a.lastWinAt);
        saveLiveWinners(sorted);
        return sorted;
      });
    },
    []
  );

  const processChatGuess = useCallback(
    (rawWord: string, uniqueId: string, nickname?: string, profilePictureUrl?: string) => {
      if (outcomeRef.current) return;
      const word = extractChatWord(rawWord);
      if (!word) return;

      const cleanId = uniqueId.replace(/^@+/, '') || 'jogador';
      const displayNick = nickname || cleanId;

      const res = evaluateGuess(phaseRef.current, word, guessesRef.current, {
        username: cleanId,
        nickname: displayNick,
        profilePictureUrl,
      });

      if (res.duplicate) {
        setPulsingNorm(res.duplicate.normalized);
        window.setTimeout(() => {
          setPulsingNorm((curr) => (curr === res.duplicate?.normalized ? null : curr));
        }, 700);
        return;
      }

      if (res.entry) {
        const newEntry = res.entry;
        setGuesses((prev) => [...prev, newEntry].sort((a, b) => a.rank - b.rank));
        setLatestGuess(newEntry);

        if (newEntry.tier === 'win') {
          soundEngine.playVictory();
          recordWinner(cleanId, displayNick, profilePictureUrl);
          setRoundOutcome({
            type: 'victory',
            winnerName: displayNick,
            winnerUniqueId: cleanId,
            winnerAvatar: profilePictureUrl,
            word: phaseRef.current.word,
            countdown: VICTORY_OVERLAY_SECONDS,
          });
          soundEngine.speakPTBR(
            `Parabéns ${displayNick}, você acertou a palavra secreta ${phaseRef.current.word}!`,
            false
          );
        } else {
          soundEngine.playHeat(newEntry.tier);
        }
      }
    },
    [recordWinner]
  );

  const handleAddLikes = useCallback(
    (count: number) => {
      if (outcomeRef.current) return;
      const goal = likeGoalRef.current;
      setLikesCount((prev) => {
        const total = prev + count;
        if (total >= goal) {
          // Trigger free like hint outside state updater
          window.setTimeout(() => releaseHint('DICA DOS LIKES'), 0);
          return total % goal;
        }
        return total;
      });
    },
    [releaseHint]
  );

  const handleGift = useCallback(
    (uniqueId: string, nickname?: string, profilePictureUrl?: string) => {
      const cleanId = uniqueId.replace(/^@+/, '') || 'apoiador';
      releaseHint(`DICA DE @${cleanId}`, cleanId, profilePictureUrl);
      flashNotice(`🎁 @${nickname || cleanId} mandou presente e liberou dica!`);
    },
    [releaseHint, flashNotice]
  );

  // WebSocket setup & cleanup
  useEffect(() => {
    const client = new TikTokLiveClient({
      onStateChange: (state, label) => {
        setWsState(state);
        setWsStatusLabel(label);
      },
      onMessage: (msg: LiveIncomingMessage) => {
        if (msg.type === 'status') {
          const text = msg.message || msg.status || 'AO VIVO';
          setWsStatusLabel(text);
          if (msg.connected === true) {
            setWsState('connected');
            setSimulating(false);
            flashNotice('🟢 Conectado à sua live do TikTok!');
          } else if (msg.status === 'conectando') {
            setWsState('connecting');
          } else if (msg.status === 'erro' || msg.status === 'encerrada') {
            setWsState('error');
            flashNotice(text);
          } else if (msg.connected === false) {
            setWsState('disconnected');
          }
        } else if (msg.type === 'chat') {
          processChatGuess(msg.comment, msg.uniqueId, msg.nickname, msg.profilePictureUrl);
        } else if (msg.type === 'like') {
          handleAddLikes(msg.likeCount);
        } else if (msg.type === 'gift') {
          handleGift(msg.uniqueId, msg.nickname, msg.profilePictureUrl);
        }
      },
    });
    wsClientRef.current = client;

    return () => {
      client.disconnect(false);
      wsClientRef.current = null;
    };
  }, [processChatGuess, handleAddLikes, handleGift]);

  // Round 5-minute countdown timer
  useEffect(() => {
    if (roundOutcome) return;
    const id = window.setInterval(() => {
      setTimeLeft((prev) => {
        if (prev <= 1) {
          window.setTimeout(() => {
            if (!outcomeRef.current) {
              setRoundOutcome({
                type: 'timeout',
                word: phaseRef.current.word,
                countdown: TIMEOUT_OVERLAY_SECONDS,
              });
              soundEngine.speakPTBR(
                `Tempo esgotado! A palavra secreta era ${phaseRef.current.word}.`
              );
            }
          }, 0);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(id);
  }, [roundOutcome]);

  // Auto-cycle countdown during victory / timeout overlay
  useEffect(() => {
    if (!roundOutcome) return;
    const id = window.setInterval(() => {
      setRoundOutcome((prev) => {
        if (!prev) return null;
        if (prev.countdown <= 1) {
          window.setTimeout(() => startNextRound(), 0);
          return null;
        }
        return { ...prev, countdown: prev.countdown - 1 };
      });
    }, 1000);
    return () => window.clearInterval(id);
  }, [Boolean(roundOutcome), startNextRound]);

  // Chat simulator interval (every 2 seconds)
  useEffect(() => {
    if (!simulating) return;
    const id = window.setInterval(() => {
      if (outcomeRef.current) return;
      simStepRef.current += 1;
      const step = simStepRef.current;
      const user = SIMULATED_USERS[Math.floor(Math.random() * SIMULATED_USERS.length)];
      const currentPhase = phaseRef.current;
      const usedNorms = new Set(guessesRef.current.map((g) => g.normalized));

      let wordToGuess = '';

      if (step >= 12 && Math.random() < 0.25) {
        // Eventually someone wins #1 to showcase the 8s auto-cycle
        wordToGuess = currentPhase.word;
      } else if (step % 3 === 0 || step >= 7) {
        // Pick progressively closer words from the phase cluster
        const maxRank = step >= 8 ? 35 : step >= 5 ? 140 : 480;
        const pool = currentPhase.sortedCluster.filter(
          (c) => c.rank <= maxRank && !usedNorms.has(c.normalized)
        );
        if (pool.length > 0) {
          wordToGuess = pool[Math.floor(Math.random() * pool.length)].word;
        }
      }

      if (!wordToGuess) {
        const availableRandom = SIMULATED_RANDOM_WORDS.filter((w) => !usedNorms.has(w));
        wordToGuess =
          availableRandom[Math.floor(Math.random() * availableRandom.length)] ||
          currentPhase.sortedCluster[Math.floor(Math.random() * currentPhase.sortedCluster.length)]?.word ||
          'tempo';
      }

      processChatGuess(wordToGuess, user.uniqueId, user.nickname);

      // Organic likes ticking up while simulating
      handleAddLikes(12 + Math.floor(Math.random() * 28));
    }, 2000);

    return () => window.clearInterval(id);
  }, [simulating, processChatGuess, handleAddLikes]);

  const handleConnect = () => {
    if (wsState === 'connected' || wsState === 'connecting') {
      wsClientRef.current?.disconnect(true);
    } else {
      wsClientRef.current?.connect(liveSettings.wsUrl, liveSettings.tiktokUsername);
    }
  };

  const handleManualSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanedWord = manualWord.trim();
    if (!cleanedWord) return;
    processChatGuess(cleanedWord, manualUser.trim() || 'convidado', manualUser.trim() || 'Convidado');
    setManualWord('');
  };

  const handleResetWinners = () => {
    clearLiveWinners();
    setWinners([]);
    flashNotice('Placar da live zerado!');
  };

  const top8 = guesses.slice(0, 8);
  const topWinners = winners.slice(0, 3);
  const likePct = Math.min(100, Math.round((likesCount / Math.max(1, liveSettings.likeGoal || 500)) * 100));
  const bestRank = guesses.length > 0 ? guesses[0].rank : null;

  return (
    <div className="relative flex min-h-dvh w-full items-center justify-center bg-[#05070C] overflow-hidden">
      <ConfettiBurst active={roundOutcome?.type === 'victory'} count={55} />

      {/* Subtle desktop backdrop hint */}
      <div className="hidden md:flex fixed left-6 top-6 z-20 items-center gap-3">
        <button
          type="button"
          onClick={onExit}
          className="flex h-10 items-center gap-2 rounded-xl border border-[#222E46] bg-[#131A29] px-3.5 text-xs font-semibold text-[#F8FAFC] transition-colors hover:bg-[#192236] cursor-pointer whitespace-nowrap"
        >
          <ArrowLeft className="h-4 w-4" />
          Voltar ao Solo
        </button>
      </div>

      {/* 9:16 Vertical Mobile Broadcast Canvas */}
      <div
        className="relative flex h-dvh w-full sm:max-w-[430px] sm:h-[min(100dvh,920px)] sm:rounded-3xl sm:border sm:border-[#222E46] flex-col bg-[#090D16] overflow-hidden shadow-2xl"
      >
        {/* TOP 70% SAFE ZONE (free from TikTok chat & right icon rail) */}
        <div className="relative flex h-[72%] shrink-0 flex-col px-3.5 pt-2.5 pb-2 overflow-hidden">
          {/* Compact top controls inside safe zone */}
          <div className="mb-2 flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 min-w-0">
              <button
                type="button"
                onClick={onExit}
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[#222E46] bg-[#131A29] text-[#CBD5E1] hover:text-white cursor-pointer"
                aria-label="Voltar ao modo individual"
              >
                <ArrowLeft className="h-4 w-4" />
              </button>

              <div className="flex items-center gap-1.5 rounded-lg bg-[#131A29] border border-[#222E46] px-2.5 h-8 min-w-0">
                <span
                  className={`h-2 w-2 shrink-0 rounded-full ${
                    wsState === 'connected'
                      ? 'bg-[#10B981] animate-pulse'
                      : wsState === 'connecting'
                        ? 'bg-[#F59E0B] animate-pulse'
                        : simulating
                          ? 'bg-[#38BDF8] animate-pulse'
                          : 'bg-[#64748B]'
                  }`}
                />
                <span className="truncate text-[11px] font-bold tracking-wide text-[#F8FAFC]">
                  {wsState === 'connected'
                    ? 'AO VIVO'
                    : simulating
                      ? 'SIMULAÇÃO'
                      : wsStatusLabel}
                </span>
              </div>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={onToggleSound}
                className="flex h-8 w-8 items-center justify-center rounded-lg border border-[#222E46] bg-[#131A29] text-[#CBD5E1] hover:text-white cursor-pointer"
                aria-label="Alternar efeitos sonoros"
              >
                {audioSettings.soundEnabled ? <Volume2 className="h-3.5 w-3.5" /> : <VolumeX className="h-3.5 w-3.5 text-[#EF4444]" />}
              </button>
              <button
                type="button"
                onClick={() => setPanelOpen((v) => !v)}
                className={`flex h-8 items-center gap-1 rounded-lg border px-2.5 text-[11px] font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                  panelOpen
                    ? 'border-[#10B981]/50 bg-[#10B981]/15 text-[#34D399]'
                    : 'border-[#222E46] bg-[#131A29] text-[#CBD5E1]'
                }`}
                aria-label={panelOpen ? 'Ocultar painel' : 'Abrir painel'}
              >
                {panelOpen ? <EyeOff className="h-3.5 w-3.5" /> : <Settings2 className="h-3.5 w-3.5" />}
                {panelOpen ? 'Limpar' : 'Painel'}
              </button>
            </div>
          </div>

          {/* 1. TOP LEADERBOARD: 🏆 TOP VENCEDORES DA LIVE */}
          <div className="mb-2 rounded-xl border border-[#222E46] bg-[#131A29] px-3 py-2">
            <div className="mb-1.5 flex items-center justify-between">
              <span className="flex items-center gap-1.5 text-[11px] font-bold tracking-wide text-[#FBBF24]">
                <Trophy className="h-3.5 w-3.5 text-[#FBBF24]" />
                TOP VENCEDORES DA LIVE
              </span>
              <span className="font-mono text-[10px] font-medium text-[#94A3B8] tabular-nums">
                {winners.reduce((acc, w) => acc + w.wins, 0)} vitórias
              </span>
            </div>

            {topWinners.length === 0 ? (
              <p className="text-[11px] text-[#94A3B8]">
                Acerte #1 no chat para aparecer no pódio!
              </p>
            ) : (
              <div className="grid grid-cols-3 gap-2">
                {topWinners.map((w, idx) => (
                  <div
                    key={w.uniqueId}
                    className="flex items-center gap-1.5 rounded-lg bg-[#090D16] border border-[#222E46] px-2 py-1 min-w-0"
                  >
                    <Avatar src={w.profilePictureUrl} name={w.uniqueId} size={22} />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-[10px] font-semibold text-[#F8FAFC]">
                        @{w.uniqueId}
                      </p>
                      <p className="font-mono text-[10px] font-bold tabular-nums text-[#34D399]">
                        {idx === 0 ? '1º' : idx === 1 ? '2º' : '3º'} · {w.wins}x
                      </p>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* 2. SUB-TOP: Round, Clue, Likes Progress Bar & 5-min Timer */}
          <div className="mb-2 rounded-xl border border-[#222E46] bg-[#131A29] px-3 py-2 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <p className="text-[10px] font-bold uppercase tracking-wider text-[#34D399] tabular-nums">
                  RODADA {roundNumber}
                  {bestRank ? ` · MELHOR #${bestRank}` : ''}
                </p>
                <p className="truncate text-[13px] font-semibold text-[#F8FAFC]">
                  {phase.categoryHint}
                </p>
              </div>
              <div
                className={`flex shrink-0 items-center gap-1 rounded-lg border px-2 py-1 font-mono text-xs font-bold tabular-nums ${
                  timeLeft <= 30
                    ? 'border-[#EF4444]/60 bg-[#EF4444]/15 text-[#F87171]'
                    : 'border-[#222E46] bg-[#090D16] text-[#F8FAFC]'
                }`}
              >
                <Clock className="h-3.5 w-3.5" />
                {formatTimer(timeLeft)}
              </div>
            </div>

            {/* Likes progress bar */}
            <div className="space-y-1">
              <div className="flex items-center justify-between text-[11px]">
                <span className="flex items-center gap-1 font-semibold text-[#F472B6] tabular-nums">
                  <Heart className="h-3 w-3 fill-[#F472B6] text-[#F472B6]" />
                  {likesCount} / {liveSettings.likeGoal || 500} likes
                </span>
                <span className="text-[10px] font-medium text-[#CBD5E1]">Dica Grátis!</span>
              </div>
              <div className="h-2 w-full overflow-hidden rounded-full bg-[#090D16] border border-[#222E46]">
                <div
                  className="h-full origin-left bg-gradient-to-r from-[#EC4899] to-[#F43F5E] transition-transform duration-300"
                  style={{ width: '100%', transform: `scaleX(${Math.max(0.02, likePct / 100)})` }}
                />
              </div>
            </div>
          </div>

          {/* 3. CENTER: Top 8 Hottest Words Feed */}
          <div className="nexus-scroll flex-1 overflow-y-auto space-y-1.5 pr-0.5">
            {top8.length === 0 ? (
              <div className="flex h-full flex-col items-center justify-center rounded-xl border border-dashed border-[#222E46] bg-[#131A29]/60 px-4 text-center">
                <Radio className="mb-2 h-7 w-7 text-[#10B981]" />
                <p className="text-sm font-bold text-[#F8FAFC]">Pronto para o chat!</p>
                <p className="mt-1 text-xs text-[#94A3B8]">
                  Envie uma palavra no chat ou clique em &ldquo;Simular Chat&rdquo; no painel.
                </p>
              </div>
            ) : (
              top8.map((entry) => (
                <HeatBar
                  key={entry.id}
                  entry={entry}
                  variant="live"
                  isPulsing={pulsingNorm === entry.normalized}
                  isLatest={latestGuess?.id === entry.id}
                />
              ))
            )}
          </div>

          {/* 4. BASE OF SAFE ZONE: Animated Latest Guess Banner + Callout */}
          <div className="mt-2 space-y-1.5">
            {latestGuess && (
              <div
                key={latestGuess.id}
                className="animate-banner-in flex items-center justify-between gap-2 rounded-xl border bg-[#131A29] px-3 py-1.5"
                style={{ borderColor: getHeatColors(latestGuess.tier).border }}
              >
                <div className="flex min-w-0 items-center gap-2">
                  {latestGuess.username ? (
                    <Avatar
                      src={latestGuess.profilePictureUrl}
                      name={latestGuess.username}
                      size={22}
                    />
                  ) : (
                    <Gift className="h-4 w-4 shrink-0 text-[#FBBF24]" />
                  )}
                  <span className="truncate text-xs text-[#CBD5E1]">
                    <strong className="text-[#F8FAFC]">
                      {latestGuess.isHint ? latestGuess.hintLabel : `@${latestGuess.username}`}
                    </strong>{' '}
                    {latestGuess.isHint ? '→' : 'disse'} <strong className="text-[#F8FAFC]">{latestGuess.word}</strong>
                  </span>
                </div>
                <span
                  className="shrink-0 font-mono text-xs font-bold tabular-nums"
                  style={{ color: getHeatColors(latestGuess.tier).text }}
                >
                  #{latestGuess.rank}
                </span>
              </div>
            )}

            <div className="rounded-lg bg-[#131A29]/90 border border-[#222E46] px-2.5 py-1.5 text-center">
              <p className="text-[10px] font-bold tracking-wide text-[#F8FAFC]">
                💬 COMENTE UMA PALAVRA NO CHAT PARA JOGAR! · 🎁 PRESENTE = DICA NA HORA
              </p>
            </div>
          </div>

          {/* Floating quick notice */}
          {notice && (
            <div className="animate-toast-in pointer-events-none fixed left-1/2 top-14 z-50 rounded-xl border border-[#F59E0B]/50 bg-[#131A29] px-3.5 py-2 text-xs font-bold text-[#FBBF24] shadow-xl">
              {notice}
            </div>
          )}
        </div>

        {/* BOTTOM 28% ZONE: Collapsible Control Panel / Clean Screen Buffer */}
        <div className="relative flex-1 border-t border-[#222E46] bg-[#0B101C] overflow-y-auto nexus-scroll">
          {panelOpen ? (
            <div className="p-3 space-y-2.5">
              {/* Bridge header & clean screen */}
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-bold text-[#CBD5E1]">
                  Ponte integrada pronta para celular
                </span>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setShowCustomServer((v) => !v)}
                    className="flex h-7 items-center rounded-lg border border-[#222E46] bg-[#131A29] px-2 text-[10px] font-medium text-[#94A3B8] hover:text-[#F8FAFC] cursor-pointer whitespace-nowrap"
                  >
                    {showCustomServer ? 'Ocultar URL' : 'Avançado'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setPanelOpen(false)}
                    className="flex h-7 items-center gap-1 rounded-lg bg-[#192236] border border-[#222E46] px-2 text-[10px] font-semibold text-[#F8FAFC] hover:bg-[#222E46] cursor-pointer whitespace-nowrap"
                  >
                    <Eye className="h-3 w-3" />
                    Tela Limpa
                  </button>
                </div>
              </div>

              {/* Mobile-first @username input (full width by default!) */}
              <input
                type="text"
                value={liveSettings.tiktokUsername}
                onChange={(e) =>
                  setLiveSettings((s) => ({ ...s, tiktokUsername: e.target.value }))
                }
                placeholder="Digite seu @ do TikTok (ex: seuusuario)"
                aria-label="Seu @ do TikTok"
                className="h-10 w-full rounded-lg border border-[#222E46] bg-[#090D16] px-3 text-xs font-medium text-[#F8FAFC] placeholder-[#64748B] outline-none focus:border-[#10B981]"
              />

              {showCustomServer && (
                <div className="flex items-center gap-1.5">
                  <input
                    type="text"
                    value={liveSettings.wsUrl}
                    onChange={(e) => setLiveSettings((s) => ({ ...s, wsUrl: e.target.value }))}
                    placeholder={getDefaultWsUrl()}
                    aria-label="URL do Servidor Ponte"
                    className="h-9 flex-1 rounded-lg border border-[#222E46] bg-[#090D16] px-2.5 font-mono text-[11px] text-[#F8FAFC] placeholder-[#64748B] outline-none focus:border-[#10B981]"
                  />
                  <button
                    type="button"
                    onClick={() =>
                      setLiveSettings((s) => ({ ...s, wsUrl: getDefaultWsUrl() }))
                    }
                    className="h-9 shrink-0 rounded-lg border border-[#222E46] bg-[#131A29] px-2 text-[10px] font-semibold text-[#94A3B8] hover:text-white cursor-pointer whitespace-nowrap"
                  >
                    Padrão
                  </button>
                </div>
              )}

              {/* Connect & Simulator row */}
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={handleConnect}
                  className={`flex h-9 items-center justify-center gap-1.5 rounded-lg text-[11px] font-bold transition-colors cursor-pointer whitespace-nowrap ${
                    wsState === 'connected' || wsState === 'connecting'
                      ? 'border border-[#EF4444]/50 bg-[#EF4444]/15 text-[#F87171]'
                      : 'bg-[#10B981] text-[#052E16] hover:bg-[#34D399]'
                  }`}
                >
                  {wsState === 'connected' || wsState === 'connecting' ? (
                    <>
                      <WifiOff className="h-3.5 w-3.5" />
                      DESCONECTAR
                    </>
                  ) : (
                    <>
                      <Wifi className="h-3.5 w-3.5" />
                      CONECTAR LIVE
                    </>
                  )}
                </button>

                <button
                  type="button"
                  onClick={() => setSimulating((v) => !v)}
                  className={`flex h-9 items-center justify-center gap-1.5 rounded-lg border text-[11px] font-bold transition-colors cursor-pointer whitespace-nowrap ${
                    simulating
                      ? 'border-[#38BDF8]/60 bg-[#38BDF8]/15 text-[#7DD3FC]'
                      : 'border-[#222E46] bg-[#131A29] text-[#F8FAFC] hover:bg-[#192236]'
                  }`}
                >
                  <Bot className="h-3.5 w-3.5" />
                  {simulating ? 'Parar Simulador' : 'Simular Chat'}
                </button>
              </div>

              {/* Quick live action tests + Audio/Reset */}
              <div className="grid grid-cols-4 gap-1.5">
                <button
                  type="button"
                  onClick={() => handleAddLikes(100)}
                  className="flex h-8 items-center justify-center gap-1 rounded-lg border border-[#EC4899]/40 bg-[#EC4899]/10 text-[10px] font-bold text-[#F472B6] hover:bg-[#EC4899]/20 cursor-pointer whitespace-nowrap"
                >
                  +100 Likes
                </button>
                <button
                  type="button"
                  onClick={() => handleGift('apoiador_live', 'Apoiador')}
                  className="flex h-8 items-center justify-center gap-1 rounded-lg border border-[#F59E0B]/40 bg-[#F59E0B]/10 text-[10px] font-bold text-[#FBBF24] hover:bg-[#F59E0B]/20 cursor-pointer whitespace-nowrap"
                >
                  <Gift className="h-3 w-3" />
                  Presente
                </button>
                <button
                  type="button"
                  onClick={onToggleVoice}
                  className={`flex h-8 items-center justify-center rounded-lg border text-[10px] font-semibold cursor-pointer whitespace-nowrap ${
                    audioSettings.voiceEnabled
                      ? 'border-[#10B981]/40 bg-[#10B981]/10 text-[#34D399]'
                      : 'border-[#222E46] bg-[#131A29] text-[#94A3B8]'
                  }`}
                >
                  Voz {audioSettings.voiceEnabled ? 'ON' : 'OFF'}
                </button>
                <button
                  type="button"
                  onClick={handleResetWinners}
                  className="flex h-8 items-center justify-center gap-1 rounded-lg border border-[#222E46] bg-[#131A29] text-[10px] font-semibold text-[#CBD5E1] hover:text-[#F87171] cursor-pointer whitespace-nowrap"
                  title="Zerar placar da live"
                >
                  <Trash2 className="h-3 w-3" />
                  Zerar
                </button>
              </div>

              {/* Manual reserve input */}
              <form onSubmit={handleManualSubmit} className="flex items-center gap-1.5">
                <input
                  type="text"
                  value={manualUser}
                  onChange={(e) => setManualUser(e.target.value)}
                  placeholder="@usuario"
                  aria-label="Usuário manual"
                  className="h-8 w-[34%] rounded-lg border border-[#222E46] bg-[#090D16] px-2 text-[11px] text-[#F8FAFC] placeholder-[#64748B] outline-none focus:border-[#10B981]"
                />
                <input
                  type="text"
                  value={manualWord}
                  onChange={(e) => setManualWord(e.target.value)}
                  placeholder="Palpite manual..."
                  aria-label="Palavra manual"
                  className="h-8 flex-1 rounded-lg border border-[#222E46] bg-[#090D16] px-2 text-[11px] text-[#F8FAFC] placeholder-[#64748B] outline-none focus:border-[#10B981]"
                />
                <button
                  type="submit"
                  className="flex h-8 w-9 shrink-0 items-center justify-center rounded-lg bg-[#192236] border border-[#222E46] text-[#10B981] hover:bg-[#222E46] cursor-pointer"
                  aria-label="Enviar palpite manual"
                >
                  <Send className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={startNextRound}
                  className="flex h-8 w-9 shrink-0 items-center justify-center rounded-lg bg-[#192236] border border-[#222E46] text-[#CBD5E1] hover:text-white cursor-pointer"
                  title="Pular para próxima rodada"
                  aria-label="Pular rodada"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                </button>
              </form>
            </div>
          ) : (
            <div className="flex h-full flex-col items-center justify-center px-6 text-center">
              <p className="text-[11px] font-medium text-[#475569]">
                Área reservada para os comentários e ícones do TikTok
              </p>
              <button
                type="button"
                onClick={() => setPanelOpen(true)}
                className="mt-2.5 flex h-8 items-center gap-1.5 rounded-lg border border-[#222E46] bg-[#131A29]/80 px-3 text-[11px] font-semibold text-[#94A3B8] hover:text-[#F8FAFC] cursor-pointer"
              >
                <Settings2 className="h-3.5 w-3.5" />
                Mostrar Painel
              </button>
            </div>
          )}
        </div>

        {/* VICTORY / TIMEOUT AUTO-CYCLE OVERLAY (8s / 5s) */}
        {roundOutcome && (
          <div className="absolute inset-0 z-40 flex items-center justify-center bg-black/82 backdrop-blur-sm p-5">
            <div className="animate-win-pop w-full max-w-[320px] rounded-2xl border border-[#10B981]/60 bg-[#131A29] p-6 text-center shadow-2xl">
              {roundOutcome.type === 'victory' ? (
                <>
                  <div className="mx-auto mb-3 flex justify-center">
                    <div className="relative">
                      <Avatar
                        src={roundOutcome.winnerAvatar}
                        name={roundOutcome.winnerUniqueId}
                        size={72}
                        className="ring-4 ring-[#10B981]"
                      />
                      <span className="absolute -bottom-1 -right-1 flex h-7 w-7 items-center justify-center rounded-full bg-[#10B981] text-[#052E16]">
                        <Trophy className="h-4 w-4" />
                      </span>
                    </div>
                  </div>
                  <p className="text-xs font-bold tracking-wide text-[#34D399]">
                    ACERTOU A PALAVRA!
                  </p>
                  <p className="mt-1 truncate text-lg font-extrabold text-[#F8FAFC]">
                    @{roundOutcome.winnerUniqueId}
                  </p>
                  <p className="mt-3 text-xs text-[#94A3B8]">A palavra secreta era:</p>
                  <p
                    className="mt-0.5 text-3xl font-extrabold tracking-tight text-[#10B981]"
                    style={{ fontFamily: 'var(--font-display)' }}
                  >
                    {roundOutcome.word}
                  </p>
                </>
              ) : (
                <>
                  <div className="mx-auto mb-3 flex h-14 w-14 items-center justify-center rounded-2xl bg-[#F59E0B]/15 border border-[#F59E0B]/50">
                    <Clock className="h-7 w-7 text-[#FBBF24]" />
                  </div>
                  <p className="text-xs font-bold tracking-wide text-[#FBBF24]">
                    TEMPO ESGOTADO
                  </p>
                  <p className="mt-2 text-xs text-[#94A3B8]">A palavra secreta era:</p>
                  <p
                    className="mt-0.5 text-3xl font-extrabold tracking-tight text-[#F8FAFC]"
                    style={{ fontFamily: 'var(--font-display)' }}
                  >
                    {roundOutcome.word}
                  </p>
                </>
              )}

              <div className="mt-5 rounded-xl border border-[#222E46] bg-[#090D16] py-2 font-mono text-xs font-bold text-[#CBD5E1] tabular-nums">
                Próxima rodada em {roundOutcome.countdown}s...
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
