import { getCanonicalDisplay, normalizeForCluster, PHASES } from '../data/phases';
import { getFieldAffinity, SEMANTIC_FIELDS } from '../data/semanticFields';
import type { ChallengePayload, GuessEntry, HeatTier, Phase, SemanticFieldId } from '../types/game';

/** Clean user input (solo or chat): strip emojis, punctuation, numbers, extra spaces */
export function sanitizeInputWord(raw: string): string {
  return raw
    .replace(/[\u{1F000}-\u{1FFFF}\u{2600}-\u{27BF}\u{FE0F}]/gu, ' ')
    .replace(/[^\p{L}\s-]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Extract the first valid word (2 to 22 letters) from a TikTok chat comment */
export function extractChatWord(comment: string): string | null {
  const cleaned = sanitizeInputWord(comment);
  if (!cleaned) return null;
  const parts = cleaned.split(' ').filter(Boolean);
  for (const part of parts) {
    const lettersOnly = part.replace(/-/g, '');
    if (lettersOnly.length >= 2 && lettersOnly.length <= 22) {
      return part;
    }
  }
  return null;
}

export function normalizeWord(raw: string): string {
  return normalizeForCluster(sanitizeInputWord(raw));
}

export function getHeatTier(rank: number): HeatTier {
  if (rank === 1) return 'win';
  if (rank <= 150) return 'hot';
  if (rank <= 600) return 'warm';
  return 'cold';
}

export function getHeatBarWidth(rank: number): number {
  if (rank === 1) return 100;
  if (rank <= 150) {
    // 75% to 98%
    const ratio = (rank - 2) / 148;
    return Math.round((98 - ratio * 23) * 10) / 10;
  }
  if (rank <= 600) {
    // 40% to 74%
    const ratio = (rank - 151) / 449;
    return Math.round((74 - ratio * 34) * 10) / 10;
  }
  // 8% to 39%
  const clamped = Math.min(rank, 4999);
  const ratio = (clamped - 601) / (4999 - 601);
  return Math.round((39 - ratio * 31) * 10) / 10;
}

export function getHeatLabel(tier: HeatTier): string {
  switch (tier) {
    case 'win':
      return 'VITÓRIA';
    case 'hot':
      return 'MUITO QUENTE';
    case 'warm':
      return 'MORNO';
    case 'cold':
      return 'FRIO';
  }
}

export function getHeatColors(tier: HeatTier): {
  bar: string;
  text: string;
  border: string;
  softBg: string;
} {
  switch (tier) {
    case 'win':
      return {
        bar: '#10B981',
        text: '#34D399',
        border: 'rgba(16, 185, 129, 0.55)',
        softBg: 'rgba(16, 185, 129, 0.14)',
      };
    case 'hot':
      return {
        bar: '#22C55E',
        text: '#4ADE80',
        border: 'rgba(34, 197, 94, 0.45)',
        softBg: 'rgba(34, 197, 94, 0.12)',
      };
    case 'warm':
      return {
        bar: '#F59E0B',
        text: '#FBBF24',
        border: 'rgba(245, 158, 11, 0.45)',
        softBg: 'rgba(245, 158, 11, 0.12)',
      };
    case 'cold':
      return {
        bar: '#EF4444',
        text: '#F87171',
        border: 'rgba(239, 68, 68, 0.4)',
        softBg: 'rgba(239, 68, 68, 0.1)',
      };
  }
}

/** Deterministic FNV-1a hash */
function hashString(str: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/** Build fast index: normalized word -> matching semantic fields */
const WORD_TO_FIELDS: Map<string, SemanticFieldId[]> = (() => {
  const map = new Map<string, SemanticFieldId[]>();
  for (const field of Object.values(SEMANTIC_FIELDS)) {
    for (const w of field.words) {
      const norm = normalizeForCluster(w);
      if (!norm) continue;
      const list = map.get(norm) ?? [];
      if (!list.includes(field.id)) list.push(field.id);
      map.set(norm, list);
    }
  }
  return map;
})();

const PORTUGUESE_PREFIXES = ['des', 're', 'sub', 'auto', 'super', 'hiper', 'mega', 'micro', 'pre', 'pos', 'anti', 'in', 'im', 'con', 'com', 'trans', 'inter', 'extra'];
const PORTUGUESE_SUFFIXES = ['mente', 'cao', 'sao', 'mento', 'dade', 'ismo', 'ista', 'eiro', 'eira', 'inho', 'inha', 'zinho', 'zinha', 'ao', 'ona', 'agem', 'ario', 'aria', 'avel', 'ivel', 'oso', 'osa', 'dor', 'dora', 'ura'];

function extractStem(norm: string): string {
  let s = norm.replace(/s$/, '');
  for (const p of PORTUGUESE_PREFIXES) {
    if (s.startsWith(p) && s.length - p.length >= 4) {
      s = s.slice(p.length);
      break;
    }
  }
  for (const suf of PORTUGUESE_SUFFIXES) {
    if (s.endsWith(suf) && s.length - suf.length >= 3) {
      s = s.slice(0, s.length - suf.length);
      break;
    }
  }
  return s;
}

function getBigrams(s: string): Set<string> {
  const out = new Set<string>();
  const padded = ` ${s} `;
  for (let i = 0; i < padded.length - 1; i++) {
    out.add(padded.slice(i, i + 2));
  }
  return out;
}

function bigramSimilarity(a: string, b: string): number {
  if (!a || !b) return 0;
  const setA = getBigrams(a);
  const setB = getBigrams(b);
  let overlap = 0;
  setA.forEach((bg) => {
    if (setB.has(bg)) overlap++;
  });
  return (2 * overlap) / (setA.size + setB.size);
}

/** Detect which semantic fields relate to an arbitrary Portuguese word via exact lookup + stems */
function detectFields(norm: string): SemanticFieldId[] {
  const exact = WORD_TO_FIELDS.get(norm);
  if (exact && exact.length > 0) return exact;

  const detected: SemanticFieldId[] = [];
  for (const field of Object.values(SEMANTIC_FIELDS)) {
    for (const stem of field.stems) {
      if (norm.includes(stem)) {
        detected.push(field.id);
        break;
      }
    }
  }
  return detected;
}

/** Compute deterministic universal rank (#601 to #4999) with zero collisions */
function computeUniversalRank(phase: Phase, normGuess: string, usedRanks: Set<number>): number {
  const targetStem = extractStem(phase.normalizedWord);
  const guessStem = extractStem(normGuess);

  // 1) Cross 25 global semantic fields
  const guessFields = detectFields(normGuess);
  let fieldScore = 0;
  if (guessFields.length > 0) {
    let bestAffinity = 0;
    for (const gf of guessFields) {
      bestAffinity = Math.max(bestAffinity, getFieldAffinity(gf, phase.primaryField));
      for (const sf of phase.secondaryFields) {
        bestAffinity = Math.max(bestAffinity, getFieldAffinity(gf, sf) * 0.88);
      }
    }
    fieldScore = bestAffinity;
  }

  // 2) Morphological stem / prefix / suffix similarity against secret word & core cluster
  let morphScore = 0;
  if (targetStem.length >= 3 && guessStem.length >= 3) {
    if (targetStem === guessStem) {
      morphScore = 0.92;
    } else if (normGuess.includes(phase.normalizedWord) || phase.normalizedWord.includes(normGuess)) {
      morphScore = 0.82;
    } else if (guessStem.startsWith(targetStem.slice(0, 4)) || targetStem.startsWith(guessStem.slice(0, 4))) {
      morphScore = 0.6;
    }
  }

  // Best bigram similarity against target & top 8 core words
  let simScore = bigramSimilarity(normGuess, phase.normalizedWord);
  for (let i = 0; i < Math.min(8, phase.sortedCluster.length); i++) {
    const cSim = bigramSimilarity(normGuess, phase.sortedCluster[i].normalized);
    if (cSim * 0.85 > simScore) simScore = cSim * 0.85;
  }

  // 3) Combined score (0..1)
  const rawScore = Math.min(1, fieldScore * 0.58 + morphScore * 0.28 + simScore * 0.22);

  // Deterministic jitter so words distribute naturally inside #601–#4999
  const hash = hashString(`${phase.id}:${phase.normalizedWord}:${normGuess}`);
  const jitter = ((hash % 1000) / 1000 - 0.5) * 420;

  // Map high score -> closer to 601; low score -> closer to 4999
  let rank = Math.round(4700 - rawScore * 3950 + jitter);
  rank = Math.max(601, Math.min(4999, rank));

  // Strong root match (e.g. plural/diminutive/augmentative of target) gets boosted nicely near #601–#750
  if (morphScore >= 0.82) {
    rank = Math.min(rank, 610 + (hash % 140));
  }

  // Guarantee unique rank in this round
  let offset = 0;
  while (usedRanks.has(rank) && offset < 4500) {
    offset++;
    if (rank + offset <= 4999 && !usedRanks.has(rank + offset)) {
      rank = rank + offset;
      break;
    }
    if (rank - offset >= 601 && !usedRanks.has(rank - offset)) {
      rank = rank - offset;
      break;
    }
  }

  return rank;
}

export interface EvalResult {
  entry?: GuessEntry;
  duplicate?: GuessEntry;
  error?: string;
}

export function evaluateGuess(
  phase: Phase,
  rawInput: string,
  existingGuesses: GuessEntry[],
  meta?: {
    username?: string;
    nickname?: string;
    profilePictureUrl?: string;
    isHint?: boolean;
    hintLabel?: string;
  }
): EvalResult {
  const cleaned = sanitizeInputWord(rawInput);
  const norm = normalizeForCluster(cleaned);

  if (!norm || norm.replace(/[-\s]/g, '').length < 2) {
    return { error: 'Digite uma palavra válida (mínimo 2 letras).' };
  }

  // Check duplicate in current round
  const existing = existingGuesses.find((g) => g.normalized === norm);
  if (existing) {
    return { duplicate: existing };
  }

  const usedRanks = new Set<number>(existingGuesses.map((g) => g.rank));

  // Exact victory!
  if (norm === phase.normalizedWord) {
    return {
      entry: {
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        word: phase.word.toUpperCase(),
        normalized: norm,
        rank: 1,
        tier: 'win',
        isHint: meta?.isHint,
        hintLabel: meta?.hintLabel,
        timestamp: Date.now(),
        username: meta?.username,
        nickname: meta?.nickname,
        profilePictureUrl: meta?.profilePictureUrl,
      },
    };
  }

  // Check curated semanticClusters (#2–#600)
  const clusterHit = phase.semanticClusters[norm];
  let rank: number;
  let displayWord: string;

  if (clusterHit) {
    rank = clusterHit.rank;
    displayWord = clusterHit.word.toUpperCase();
    // Avoid duplicate ranks even if a previous universal guess took it
    while (usedRanks.has(rank) && rank < 600) rank++;
  } else {
    rank = computeUniversalRank(phase, norm, usedRanks);
    displayWord = getCanonicalDisplay(cleaned);
  }

  return {
    entry: {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      word: displayWord,
      normalized: norm,
      rank,
      tier: getHeatTier(rank),
      isHint: meta?.isHint,
      hintLabel: meta?.hintLabel,
      timestamp: Date.now(),
      username: meta?.username,
      nickname: meta?.nickname,
      profilePictureUrl: meta?.profilePictureUrl,
    },
  };
}

/**
 * Hint Calculator: picks a word around half the distance between bestRank and #1.
 * Never reveals #1 directly!
 */
export function getNextHintWord(phase: Phase, existingGuesses: GuessEntry[]): { word: string; rank: number } | null {
  const usedNorms = new Set<string>(existingGuesses.map((g) => g.normalized));
  const bestGuess = existingGuesses.reduce<number>((best, g) => (g.rank < best ? g.rank : best), 600);

  // Target rank is halfway between current best and #1 (clamped between #2 and #180)
  const targetRank =
    existingGuesses.length === 0
      ? 100
      : bestGuess <= 2
        ? 2
        : Math.max(2, Math.min(180, Math.floor(bestGuess / 2)));

  const candidates = phase.sortedCluster.filter((c) => !usedNorms.has(c.normalized));
  if (candidates.length === 0) return null;

  // Prefer candidates strictly closer than bestGuess if possible
  const closer = candidates.filter((c) => c.rank < bestGuess);
  const pool = closer.length > 0 ? closer : candidates;

  let chosen = pool[0];
  let minDiff = Math.abs(chosen.rank - targetRank);
  for (const item of pool) {
    const diff = Math.abs(item.rank - targetRank);
    if (diff < minDiff) {
      minDiff = diff;
      chosen = item;
    }
  }
  return { word: chosen.word, rank: chosen.rank };
}

/** Create a custom transient Phase when a user creates a ?desafio= with a custom word */
export function buildCustomPhase(customWord: string, categoryHint?: string): Phase {
  const display = sanitizeInputWord(customWord).toUpperCase() || 'MISTÉRIO';
  const norm = normalizeForCluster(display);

  // Try to match an existing curated phase first
  const curated = PHASES.find((p) => p.normalizedWord === norm);
  if (curated) return curated;

  // Otherwise build a semantic cluster dynamically using the 25 global fields
  const detected = detectFields(norm);
  const primaryField: SemanticFieldId = detected[0] ?? 'lazer';
  const secondaryFields: SemanticFieldId[] =
    detected.length > 1 ? detected.slice(1, 3) : SEMANTIC_FIELDS[primaryField].related.slice(0, 2);

  const semanticClusters: Record<string, { word: string; rank: number }> = {};
  const seen = new Set<string>([norm]);
  const pool: string[] = [
    ...SEMANTIC_FIELDS[primaryField].words,
    ...secondaryFields.flatMap((sf) => SEMANTIC_FIELDS[sf].words),
  ];

  const sortedPool = pool
    .map((w) => ({ w, n: normalizeForCluster(w), h: hashString(`${norm}:${w}`) }))
    .filter((x) => {
      if (!x.n || seen.has(x.n)) return false;
      seen.add(x.n);
      return true;
    })
    .sort((a, b) => a.h - b.h);

  const sortedCluster: Array<{ word: string; normalized: string; rank: number }> = [];
  sortedPool.slice(0, 140).forEach((item, idx) => {
    const rank = idx < 29 ? idx + 2 : idx < 85 ? 31 + Math.round(((idx - 29) / 56) * 119) : 151 + Math.round(((idx - 85) / 55) * 449);
    semanticClusters[item.n] = { word: item.w, rank };
    sortedCluster.push({ word: item.w, normalized: item.n, rank });
  });

  return {
    id: 0,
    word: display,
    normalizedWord: norm,
    categoryHint: categoryHint?.trim() || 'Desafio especial enviado por um amigo',
    extraHints: [`Começa com a letra "${display[0]}".`, `Tem ${display.replace(/\s/g, '').length} letras no total.`],
    primaryField,
    secondaryFields,
    semanticClusters,
    sortedCluster,
  };
}

/** Generate Wordle/Contexto colored squares summary for sharing */
export function buildShareSummary(
  phaseLabel: string,
  guesses: GuessEntry[],
  hintsUsed: number
): string {
  const realGuesses = guesses.filter((g) => !g.isHint);
  const hot = realGuesses.filter((g) => g.tier === 'hot' || g.tier === 'win').length;
  const warm = realGuesses.filter((g) => g.tier === 'warm').length;
  const cold = realGuesses.filter((g) => g.tier === 'cold').length;

  const greenCount = Math.min(8, Math.max(1, Math.round((hot / Math.max(1, realGuesses.length)) * 8)));
  const yellowCount = Math.min(8 - greenCount, Math.round((warm / Math.max(1, realGuesses.length)) * 8));
  const redCount = Math.max(0, 8 - greenCount - yellowCount);

  const bar = '🟩'.repeat(greenCount) + '🟨'.repeat(yellowCount) + '🟥'.repeat(redCount);

  return [
    `🧠 NEXUS PALAVRAS — ${phaseLabel}`,
    `Acertei em ${realGuesses.length} tentativa${realGuesses.length === 1 ? '' : 's'}${hintsUsed > 0 ? ` e ${hintsUsed} dica${hintsUsed === 1 ? '' : 's'}` : ''}!`,
    bar,
    `🟢 ${hot}  🟡 ${warm}  🔴 ${cold}`,
    typeof window !== 'undefined' ? window.location.origin + window.location.pathname : '',
  ]
    .filter(Boolean)
    .join('\n');
}

/** Encode / decode ?desafio=... URL parameter */
export function encodeChallenge(payload: ChallengePayload): string {
  try {
    const json = JSON.stringify(payload);
    const bytes = new TextEncoder().encode(json);
    let binary = '';
    bytes.forEach((b) => {
      binary += String.fromCharCode(b);
    });
    return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  } catch {
    return '';
  }
}

export function decodeChallenge(token: string): ChallengePayload | null {
  try {
    const normalized = token.replace(/-/g, '+').replace(/_/g, '/');
    const pad = normalized.length % 4 === 0 ? '' : '='.repeat(4 - (normalized.length % 4));
    const binary = atob(normalized + pad);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    const json = new TextDecoder().decode(bytes);
    const parsed = JSON.parse(json) as ChallengePayload;
    if (!parsed || (typeof parsed.phaseId !== 'number' && !parsed.customWord)) return null;
    return parsed;
  } catch {
    return null;
  }
}
