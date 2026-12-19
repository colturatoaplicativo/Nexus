import type { LiveConnectionState, LiveIncomingMessage } from '../types/game';

export interface TikTokLiveCallbacks {
  onStateChange: (state: LiveConnectionState, label: string) => void;
  onMessage: (msg: LiveIncomingMessage) => void;
}

/** Returns the built-in same-origin WebSocket bridge URL (works directly on mobile HTTPS/WSS!) */
export function getDefaultWsUrl(): string {
  if (typeof window === 'undefined') return 'ws://localhost:3000/ws';
  const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${proto}//${window.location.host}/ws`;
}

/** Validate WS URL safely (only ws:// or wss://) */
export function isValidWsUrl(url: string): boolean {
  try {
    const parsed = new URL(url.trim());
    return parsed.protocol === 'ws:' || parsed.protocol === 'wss:';
  } catch {
    return false;
  }
}

export class TikTokLiveClient {
  private ws: WebSocket | null = null;
  private pingTimer: number | null = null;
  private reconnectTimer: number | null = null;
  private shouldReconnect = false;
  private reconnectAttempts = 0;
  private currentUrl = '';
  private currentUsername = '';
  private callbacks: TikTokLiveCallbacks;

  constructor(callbacks: TikTokLiveCallbacks) {
    this.callbacks = callbacks;
  }

  public connect(wsUrl: string, username: string) {
    const cleanUrl = wsUrl.trim() || getDefaultWsUrl();
    let cleanUser = username.trim().replace(/^@+/, '');
    const urlMatch = cleanUser.match(/tiktok\.com\/@([a-zA-Z0-9._]{2,32})/i);
    if (urlMatch && urlMatch[1]) {
      cleanUser = urlMatch[1];
    }

    if (!isValidWsUrl(cleanUrl)) {
      this.callbacks.onStateChange('error', 'URL inválida (use ws:// ou wss://)');
      return;
    }
    if (!cleanUser) {
      this.callbacks.onStateChange('error', 'Informe seu @ do TikTok');
      return;
    }

    this.disconnect(false);
    this.shouldReconnect = true;
    this.currentUrl = cleanUrl;
    this.currentUsername = cleanUser;
    this.openSocket();
  }

  private openSocket() {
    this.callbacks.onStateChange('connecting', 'Conectando...');

    try {
      const socket = new WebSocket(this.currentUrl);
      this.ws = socket;

      socket.onopen = () => {
        this.reconnectAttempts = 0;
        this.callbacks.onStateChange('connecting', `Buscando @${this.currentUsername}...`);
        // Send initial connect payload expected by built-in or external TikTok Live bridge
        try {
          socket.send(
            JSON.stringify({
              action: 'connect',
              uniqueId: this.currentUsername,
            })
          );
        } catch {
          // Ignore send failure
        }
        this.startPing();
      };

      socket.onmessage = (event) => {
        try {
          const data = JSON.parse(String(event.data)) as Record<string, unknown>;
          if (!data || typeof data.type !== 'string') return;

          if (data.type === 'status') {
            const statusText =
              typeof data.message === 'string'
                ? data.message
                : typeof data.status === 'string'
                  ? data.status
                  : 'AO VIVO';
            const isConnected = typeof data.connected === 'boolean' ? data.connected : true;
            this.callbacks.onMessage({
              type: 'status',
              status: typeof data.status === 'string' ? data.status : undefined,
              message: statusText,
              connected: isConnected,
            });
          } else if (data.type === 'chat' && typeof data.comment === 'string') {
            this.callbacks.onMessage({
              type: 'chat',
              uniqueId: String(data.uniqueId || data.username || 'visitante').replace(/^@+/, ''),
              nickname: typeof data.nickname === 'string' ? data.nickname : undefined,
              comment: data.comment,
              profilePictureUrl:
                typeof data.profilePictureUrl === 'string' ? data.profilePictureUrl : undefined,
            });
          } else if (data.type === 'like') {
            const count = Number(data.likeCount ?? data.count ?? 1);
            this.callbacks.onMessage({
              type: 'like',
              uniqueId: typeof data.uniqueId === 'string' ? data.uniqueId.replace(/^@+/, '') : undefined,
              likeCount: Number.isFinite(count) && count > 0 ? Math.min(count, 5000) : 1,
            });
          } else if (data.type === 'gift') {
            this.callbacks.onMessage({
              type: 'gift',
              uniqueId: String(data.uniqueId || data.username || 'apoiador').replace(/^@+/, ''),
              nickname: typeof data.nickname === 'string' ? data.nickname : undefined,
              giftName: typeof data.giftName === 'string' ? data.giftName : 'Presente',
              profilePictureUrl:
                typeof data.profilePictureUrl === 'string' ? data.profilePictureUrl : undefined,
            });
          }
        } catch {
          // Ignore malformed JSON frames or pong strings
        }
      };

      socket.onerror = () => {
        if (this.shouldReconnect) {
          this.callbacks.onStateChange('error', 'Sem conexão com a ponte');
        }
      };

      socket.onclose = () => {
        this.stopPing();
        this.ws = null;
        if (this.shouldReconnect) {
          this.scheduleReconnect();
        } else {
          this.callbacks.onStateChange('disconnected', 'Desconectado');
        }
      };
    } catch {
      this.callbacks.onStateChange('error', 'Falha ao abrir WebSocket');
      if (this.shouldReconnect) {
        this.scheduleReconnect();
      }
    }
  }

  private startPing() {
    this.stopPing();
    this.pingTimer = window.setInterval(() => {
      if (this.ws && this.ws.readyState === WebSocket.OPEN) {
        try {
          this.ws.send(JSON.stringify({ action: 'ping', ts: Date.now() }));
        } catch {
          // Ignore
        }
      }
    }, 25000);
  }

  private stopPing() {
    if (this.pingTimer !== null) {
      window.clearInterval(this.pingTimer);
      this.pingTimer = null;
    }
  }

  private scheduleReconnect() {
    if (this.reconnectTimer !== null) {
      window.clearTimeout(this.reconnectTimer);
    }
    this.reconnectAttempts += 1;
    const delay = Math.min(15000, 1500 * Math.pow(1.5, Math.min(this.reconnectAttempts, 6)));
    this.callbacks.onStateChange('connecting', `Reconectando em ${Math.round(delay / 1000)}s...`);
    this.reconnectTimer = window.setTimeout(() => {
      if (this.shouldReconnect) {
        this.openSocket();
      }
    }, delay);
  }

  public disconnect(notify = true) {
    this.shouldReconnect = false;
    this.stopPing();
    if (this.reconnectTimer !== null) {
      window.clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.ws) {
      try {
        if (this.ws.readyState === WebSocket.OPEN) {
          this.ws.send(JSON.stringify({ action: 'disconnect' }));
        }
        this.ws.close();
      } catch {
        // Ignore
      }
      this.ws = null;
    }
    if (notify) {
      this.callbacks.onStateChange('disconnected', 'Desconectado');
    }
  }
}
