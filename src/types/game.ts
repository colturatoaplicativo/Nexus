export type HeatTier = 'win' | 'hot' | 'warm' | 'cold';

export type SemanticFieldId =
  | 'alimentos'
  | 'bebidas'
  | 'natureza'
  | 'clima'
  | 'casa'
  | 'cozinha'
  | 'trabalho'
  | 'dinheiro'
  | 'transporte'
  | 'viagem'
  | 'saude'
  | 'corpo'
  | 'tecnologia'
  | 'comunicacao'
  | 'lazer'
  | 'musica'
  | 'arte'
  | 'esportes'
  | 'animais'
  | 'tempo'
  | 'emocoes'
  | 'familia'
  | 'educacao'
  | 'lugares'
  | 'ferramentas';

export interface PhaseSeed {
  id: number;
  word: string;
  categoryHint: string;
  extraHints: [string, string];
  primaryField: SemanticFieldId;
  secondaryFields: SemanticFieldId[];
  /** #2 a #30: sinônimos diretos, partes essenciais e itens inseparáveis */
  core: string[];
  /** #31 a #150: ambiente, ações e objetos muito próximos */
  near: string[];
  /** #151 a #600: contexto amplo e associações secundárias */
  broad: string[];
}

export interface Phase {
  id: number;
  word: string;
  normalizedWord: string;
  categoryHint: string;
  extraHints: [string, string];
  primaryField: SemanticFieldId;
  secondaryFields: SemanticFieldId[];
  /** Normalized word -> exact rank (#2 a #600) */
  semanticClusters: Record<string, { word: string; rank: number }>;
  /** Ordered list of clustered entries (rank ascending) */
  sortedCluster: Array<{ word: string; normalized: string; rank: number }>;
}

export interface GuessEntry {
  id: string;
  word: string;
  normalized: string;
  rank: number;
  tier: HeatTier;
  isHint?: boolean;
  hintLabel?: string;
  timestamp: number;
  // Live TikTok metadata (optional)
  username?: string;
  nickname?: string;
  profilePictureUrl?: string;
}

export interface LiveWinner {
  uniqueId: string;
  nickname: string;
  profilePictureUrl?: string;
  wins: number;
  lastWinAt: number;
}

export type LiveConnectionState = 'disconnected' | 'connecting' | 'connected' | 'error';

export interface LiveStatusMessage {
  type: 'status';
  status?: string;
  message?: string;
  connected?: boolean;
}

export interface LiveChatMessage {
  type: 'chat';
  uniqueId: string;
  nickname?: string;
  comment: string;
  profilePictureUrl?: string;
}

export interface LiveLikeMessage {
  type: 'like';
  uniqueId?: string;
  likeCount: number;
}

export interface LiveGiftMessage {
  type: 'gift';
  uniqueId: string;
  nickname?: string;
  giftName?: string;
  profilePictureUrl?: string;
}

export type LiveIncomingMessage =
  | LiveStatusMessage
  | LiveChatMessage
  | LiveLikeMessage
  | LiveGiftMessage;

export interface SoloRoundState {
  phaseId: number;
  guesses: GuessEntry[];
  hintsUsed: number;
  extraHintsUnlocked: number;
  won: boolean;
  wonAt?: number;
}

export interface GameProgress {
  currentPhaseId: number;
  completedPhaseIds: number[];
  phaseRecords: Record<number, { attempts: number; hints: number; completedAt: number }>;
  streak: number;
  bestStreak: number;
  roundsByPhase: Record<number, SoloRoundState>;
}

export interface AudioSettings {
  soundEnabled: boolean;
  voiceEnabled: boolean;
}

export interface LiveSettings {
  wsUrl: string;
  tiktokUsername: string;
  likeGoal: number;
}

export interface ChallengePayload {
  phaseId?: number;
  customWord?: string;
  categoryHint?: string;
  sender?: string;
  attempts?: number;
}
