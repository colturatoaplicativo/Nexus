import type { Phase, PhaseSeed } from '../types/game';
import { SEMANTIC_FIELDS } from './semanticFields';
import { PHASES_A } from './phasesA';
import { PHASES_B } from './phasesB';
import { PHASES_C } from './phasesC';
import { PHASES_D } from './phasesD';

/** Normalize text for accent-insensitive, case-insensitive, emoji-free matching */
export function normalizeForCluster(raw: string): string {
  return raw
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z\s-]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Deterministic string hash (FNV-1a 32-bit) */
function hashStr(str: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/** Spread values deterministically across an inclusive rank range without repeats */
function assignRangeRanks(
  items: string[],
  startRank: number,
  endRank: number,
  usedRanks: Set<number>,
  seedKey: string
): Array<{ word: string; rank: number }> {
  const result: Array<{ word: string; rank: number }> = [];
  if (items.length === 0) return result;
  const span = Math.max(1, endRank - startRank);
  const step = span / Math.max(1, items.length);

  for (let i = 0; i < items.length; i++) {
    let target = Math.round(startRank + i * step);
    const jitter = (hashStr(`${seedKey}:${i}:${items[i]}`) % 5) - 2;
    target = Math.max(startRank, Math.min(endRank, target + jitter));
    while (usedRanks.has(target) && target <= endRank) target++;
    while (usedRanks.has(target) && target >= startRank) target--;
    if (!usedRanks.has(target)) {
      usedRanks.add(target);
      result.push({ word: items[i], rank: target });
    }
  }
  return result;
}

function compilePhase(seed: PhaseSeed): Phase {
  const normalizedTarget = normalizeForCluster(seed.word);
  const seen = new Set<string>([normalizedTarget]);
  const usedRanks = new Set<number>([1]);
  const semanticClusters: Record<string, { word: string; rank: number }> = {};

  const dedupe = (list: string[]): string[] => {
    const out: string[] = [];
    for (const w of list) {
      const clean = w.trim();
      const norm = normalizeForCluster(clean);
      if (norm.length < 2 || seen.has(norm)) continue;
      seen.add(norm);
      out.push(clean);
    }
    return out;
  };

  // Layer 1: #2 to #30 (exact core synonyms, essential parts, inseparable items)
  const coreUnique = dedupe(seed.core).slice(0, 29);
  for (let i = 0; i < coreUnique.length; i++) {
    const rank = i + 2;
    usedRanks.add(rank);
    const norm = normalizeForCluster(coreUnique[i]);
    semanticClusters[norm] = { word: coreUnique[i], rank };
  }

  // Layer 2: #31 to #150 (environment, actions, very close objects)
  const nearBase = dedupe(seed.near);
  // Top up near layer from primary semantic field (deterministic shuffle per phase)
  const primaryPool = SEMANTIC_FIELDS[seed.primaryField]?.words ?? [];
  const shuffledPrimary = [...primaryPool].sort(
    (a, b) => hashStr(`${seed.id}:p:${a}`) - hashStr(`${seed.id}:p:${b}`)
  );
  for (const w of shuffledPrimary) {
    if (nearBase.length >= 64) break;
    const norm = normalizeForCluster(w);
    if (norm.length < 2 || seen.has(norm)) continue;
    seen.add(norm);
    nearBase.push(w);
  }
  const nearRanked = assignRangeRanks(nearBase, 31, 150, usedRanks, `${seed.id}:near`);
  for (const entry of nearRanked) {
    semanticClusters[normalizeForCluster(entry.word)] = entry;
  }

  // Layer 3: #151 to #600 (broad context & secondary associations)
  const broadBase = dedupe(seed.broad);
  const secondaryWords: string[] = [];
  for (const sf of seed.secondaryFields) {
    const f = SEMANTIC_FIELDS[sf];
    if (f) secondaryWords.push(...f.words);
  }
  const shuffledSecondary = [...secondaryWords].sort(
    (a, b) => hashStr(`${seed.id}:s:${a}`) - hashStr(`${seed.id}:s:${b}`)
  );
  for (const w of shuffledSecondary) {
    if (broadBase.length >= 65) break; // Total per phase: ~29 + 64 + 65 = ~158 curated words!
    const norm = normalizeForCluster(w);
    if (norm.length < 2 || seen.has(norm)) continue;
    seen.add(norm);
    broadBase.push(w);
  }
  const broadRanked = assignRangeRanks(broadBase, 151, 600, usedRanks, `${seed.id}:broad`);
  for (const entry of broadRanked) {
    semanticClusters[normalizeForCluster(entry.word)] = entry;
  }

  const sortedCluster = Object.entries(semanticClusters)
    .map(([normalized, data]) => ({ word: data.word, normalized, rank: data.rank }))
    .sort((a, b) => a.rank - b.rank);

  return {
    id: seed.id,
    word: seed.word,
    normalizedWord: normalizedTarget,
    categoryHint: seed.categoryHint,
    extraHints: seed.extraHints,
    primaryField: seed.primaryField,
    secondaryFields: seed.secondaryFields,
    semanticClusters,
    sortedCluster,
  };
}

const ALL_SEEDS: PhaseSeed[] = [...PHASES_A, ...PHASES_B, ...PHASES_C, ...PHASES_D].sort(
  (a, b) => a.id - b.id
);

export const PHASES: Phase[] = ALL_SEEDS.map(compilePhase);

export function getPhaseById(id: number): Phase {
  return PHASES.find((p) => p.id === id) ?? PHASES[0];
}

/** Lookup canonical accented spelling for any known Portuguese word in the global bank */
const GLOBAL_ACCENT_MAP: Map<string, string> = (() => {
  const map = new Map<string, string>();
  for (const field of Object.values(SEMANTIC_FIELDS)) {
    for (const w of field.words) {
      const n = normalizeForCluster(w);
      if (n && !map.has(n)) map.set(n, w);
    }
  }
  for (const p of PHASES) {
    map.set(p.normalizedWord, p.word);
    for (const item of p.sortedCluster) {
      if (!map.has(item.normalized)) map.set(item.normalized, item.word);
    }
  }
  return map;
})();

export function getCanonicalDisplay(raw: string): string {
  const norm = normalizeForCluster(raw);
  const found = GLOBAL_ACCENT_MAP.get(norm);
  if (found) return found.toUpperCase();
  return raw.trim().toUpperCase();
}
