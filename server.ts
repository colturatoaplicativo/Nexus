import 'dotenv/config';
import express from 'express';
import http from 'http';
import path from 'path';
import { fileURLToPath } from 'url';
import { WebSocketServer, WebSocket } from 'ws';
import { ControlEvent, TikTokLiveConnection, WebcastEvent } from 'tiktok-live-connector';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const HOST = '0.0.0.0';
const isProd = process.env.NODE_ENV === 'production';

// Strict TikTok username validation (accepts letters, digits, underscores, dots)
const USERNAME_REGEX = /^[a-zA-Z0-9._]{2,32}$/;

function safeImageUrl(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  try {
    const u = new URL(trimmed);
    if (u.protocol === 'https:' || u.protocol === 'http:') return u.toString();
    return undefined;
  } catch {
    return undefined;
  }
}

function extractUser(data: Record<string, unknown>): {
  uniqueId: string;
  nickname: string;
  profilePictureUrl?: string;
} {
  const userObj = (data.user && typeof data.user === 'object' ? data.user : data) as Record<
    string,
    unknown
  >;

  const uniqueIdRaw =
    typeof userObj.uniqueId === 'string'
      ? userObj.uniqueId
      : typeof data.uniqueId === 'string'
        ? data.uniqueId
        : 'visitante';
  const uniqueId = uniqueIdRaw.replace(/^@+/, '').slice(0, 40) || 'visitante';

  const nicknameRaw =
    typeof userObj.nickname === 'string'
      ? userObj.nickname
      : typeof data.nickname === 'string'
        ? data.nickname
        : uniqueId;
  const nickname = nicknameRaw.slice(0, 60) || uniqueId;

  // Support both v2 (user.profilePicture.urlList / urls) and v1 (profilePictureUrl)
  const profilePicObj = userObj.profilePicture as Record<string, unknown> | undefined;
  const avatarThumbObj = userObj.avatarThumb as Record<string, unknown> | undefined;
  const urlsA = Array.isArray(profilePicObj?.urls) ? profilePicObj.urls : [];
  const urlsB = Array.isArray(profilePicObj?.urlList) ? profilePicObj.urlList : [];
  const urlsC = Array.isArray(avatarThumbObj?.urlList) ? avatarThumbObj.urlList : [];

  const candidateUrl =
    urlsA[0] ?? urlsB[0] ?? urlsC[0] ?? userObj.profilePictureUrl ?? data.profilePictureUrl;

  return {
    uniqueId,
    nickname,
    profilePictureUrl: safeImageUrl(candidateUrl),
  };
}

function sanitizeUsername(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  let cleaned = raw.trim().replace(/^@+/, '');
  // If user pasted full TikTok live link, extract username safely
  const urlMatch = cleaned.match(/tiktok\.com\/@([a-zA-Z0-9._]{2,32})/i);
  if (urlMatch && urlMatch[1]) {
    cleaned = urlMatch[1];
  }
  if (!USERNAME_REGEX.test(cleaned)) return null;
  return cleaned;
}

function sendJson(ws: WebSocket, payload: Record<string, unknown>) {
  if (ws.readyState === WebSocket.OPEN) {
    try {
      ws.send(JSON.stringify(payload));
    } catch {
      // Ignore send errors on closed sockets
    }
  }
}

async function startServer() {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, bridge: 'tiktok-live-ws' });
  });

  const server = http.createServer(app);

  // Integrated WebSocket bridge on /ws (same port & domain as the app!)
  const wss = new WebSocketServer({
    server,
    path: '/ws',
    maxPayload: 4096,
  });

  wss.on('connection', (ws) => {
    let tiktokConn: TikTokLiveConnection | null = null;
    let lastConnectAt = 0;

    const closeTikTok = () => {
      if (tiktokConn) {
        const old = tiktokConn;
        tiktokConn = null;
        try {
          old.removeAllListeners();
          void old.disconnect();
        } catch {
          // Ignore disconnect errors
        }
      }
    };

    sendJson(ws, {
      type: 'status',
      connected: false,
      status: 'Pronto',
      message: 'Pronto para conectar',
    });

    ws.on('message', async (rawBuf) => {
      let msg: Record<string, unknown>;
      try {
        msg = JSON.parse(rawBuf.toString('utf8')) as Record<string, unknown>;
      } catch {
        return;
      }
      if (!msg || typeof msg.action !== 'string') return;

      if (msg.action === 'ping') {
        sendJson(ws, { type: 'pong', ts: Date.now() });
        return;
      }

      if (msg.action === 'disconnect') {
        closeTikTok();
        sendJson(ws, {
          type: 'status',
          connected: false,
          status: 'Desconectado',
          message: 'Desconectado',
        });
        return;
      }

      if (msg.action === 'connect') {
        const now = Date.now();
        if (now - lastConnectAt < 2500) {
          return; // Basic per-socket reconnect cooldown
        }
        lastConnectAt = now;

        const uniqueId = sanitizeUsername(msg.uniqueId);
        if (!uniqueId) {
          sendJson(ws, {
            type: 'status',
            connected: false,
            status: 'erro',
            message: '@ inválido (use apenas letras, números, . ou _)',
          });
          return;
        }

        closeTikTok();
        sendJson(ws, {
          type: 'status',
          connected: false,
          status: 'conectando',
          message: `Buscando @${uniqueId}...`,
        });

        try {
          const apiKey = process.env.EULERSTREAM_API_KEY?.trim() || undefined;
          const conn = new TikTokLiveConnection(uniqueId, {
            apiKey,
            processInitialData: false,
            fetchRoomInfoOnConnect: true,
            enableExtendedGiftInfo: false,
          });
          tiktokConn = conn;

          conn.on(WebcastEvent.CHAT, (data: unknown) => {
            if (!data || typeof data !== 'object') return;
            const rec = data as Record<string, unknown>;
            const comment = typeof rec.comment === 'string' ? rec.comment.slice(0, 200) : '';
            if (!comment.trim()) return;
            const user = extractUser(rec);
            sendJson(ws, {
              type: 'chat',
              uniqueId: user.uniqueId,
              nickname: user.nickname,
              comment,
              profilePictureUrl: user.profilePictureUrl,
            });
          });

          conn.on(WebcastEvent.LIKE, (data: unknown) => {
            if (!data || typeof data !== 'object') return;
            const rec = data as Record<string, unknown>;
            const user = extractUser(rec);
            const rawCount = Number(rec.likeCount ?? 1);
            const likeCount = Number.isFinite(rawCount) && rawCount > 0 ? Math.min(rawCount, 500) : 1;
            sendJson(ws, {
              type: 'like',
              uniqueId: user.uniqueId,
              likeCount,
            });
          });

          conn.on(WebcastEvent.GIFT, (data: unknown) => {
            if (!data || typeof data !== 'object') return;
            const rec = data as Record<string, unknown>;
            // Avoid firing duplicate hints during combo streak updates (fire on end or non-streak gift)
            const giftDetails = rec.giftDetails as Record<string, unknown> | undefined;
            const giftType = Number(rec.giftType ?? giftDetails?.type ?? 0);
            if (giftType === 1 && rec.repeatEnd === false) {
              return;
            }
            const user = extractUser(rec);
            const giftNameRaw =
              typeof giftDetails?.giftName === 'string'
                ? giftDetails.giftName
                : typeof rec.giftName === 'string'
                  ? rec.giftName
                  : 'Presente';
            sendJson(ws, {
              type: 'gift',
              uniqueId: user.uniqueId,
              nickname: user.nickname,
              giftName: giftNameRaw.slice(0, 40),
              profilePictureUrl: user.profilePictureUrl,
            });
          });

          conn.on(WebcastEvent.STREAM_END, () => {
            sendJson(ws, {
              type: 'status',
              connected: false,
              status: 'encerrada',
              message: 'Live encerrada',
            });
            closeTikTok();
          });

          conn.on(ControlEvent.DISCONNECTED, () => {
            if (tiktokConn === conn) {
              sendJson(ws, {
                type: 'status',
                connected: false,
                status: 'desconectado',
                message: 'Conexão encerrada',
              });
            }
          });

          conn.on(ControlEvent.ERROR, () => {
            if (tiktokConn === conn) {
              sendJson(ws, {
                type: 'status',
                connected: false,
                status: 'erro',
                message: 'Erro na leitura da live',
              });
            }
          });

          await conn.connect();

          if (tiktokConn === conn) {
            sendJson(ws, {
              type: 'status',
              connected: true,
              status: 'connected',
              message: 'AO VIVO',
            });
          }
        } catch (err: unknown) {
          const rawMsg = err instanceof Error ? err.message : '';
          let friendly = 'Não foi possível conectar (verifique se está ao vivo)';
          if (/offline|not live|room_id|isn't online/i.test(rawMsg)) {
            friendly = `@${uniqueId} não está ao vivo agora`;
          } else if (/captcha|rate|limit|sign|429/i.test(rawMsg)) {
            friendly = 'Limite temporário do TikTok. Tente novamente em 1 min';
          } else if (/not found|invalid/i.test(rawMsg)) {
            friendly = `Usuário @${uniqueId} não encontrado`;
          }
          sendJson(ws, {
            type: 'status',
            connected: false,
            status: 'erro',
            message: friendly,
          });
          closeTikTok();
        }
      }
    });

    ws.on('close', () => {
      closeTikTok();
    });

    ws.on('error', () => {
      closeTikTok();
    });
  });

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  server.listen(PORT, HOST, () => {
    console.log(`NEXUS PALAVRAS rodando em http://${HOST}:${PORT} (WebSocket /ws ativo)`);
  });
}

startServer().catch((err) => {
  console.error('Erro ao iniciar servidor:', err);
  process.exit(1);
});
