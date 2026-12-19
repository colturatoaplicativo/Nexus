import http from 'http';
import { WebSocketServer, WebSocket } from 'ws';
import { ControlEvent, TikTokLiveConnection, WebcastEvent } from 'tiktok-live-connector';

const PORT = Number(process.env.PORT) || 3000;
const HOST = '0.0.0.0';
const USERNAME_REGEX = /^[a-zA-Z0-9._]{2,32}$/;

// Optional comma-separated allowed origins (e.g. "https://nexus-eight-topaz-78.vercel.app")
const ALLOWED_ORIGINS = (process.env.ALLOWED_ORIGINS || '')
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean);

function safeImageUrl(raw) {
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

function sanitizeUsername(raw) {
  if (typeof raw !== 'string') return null;
  let cleaned = raw.trim().replace(/^@+/, '');
  const urlMatch = cleaned.match(/tiktok\.com\/@([a-zA-Z0-9._]{2,32})/i);
  if (urlMatch && urlMatch[1]) {
    cleaned = urlMatch[1];
  }
  return USERNAME_REGEX.test(cleaned) ? cleaned : null;
}

function extractUser(data) {
  const userObj = data && typeof data.user === 'object' ? data.user : data || {};
  const uniqueIdRaw =
    typeof userObj.uniqueId === 'string'
      ? userObj.uniqueId
      : typeof data?.uniqueId === 'string'
        ? data.uniqueId
        : 'visitante';
  const uniqueId = uniqueIdRaw.replace(/^@+/, '').slice(0, 40) || 'visitante';

  const nicknameRaw =
    typeof userObj.nickname === 'string'
      ? userObj.nickname
      : typeof data?.nickname === 'string'
        ? data.nickname
        : uniqueId;
  const nickname = nicknameRaw.slice(0, 60) || uniqueId;

  const urlsA = Array.isArray(userObj.profilePicture?.urls) ? userObj.profilePicture.urls : [];
  const urlsB = Array.isArray(userObj.profilePicture?.urlList) ? userObj.profilePicture.urlList : [];
  const urlsC = Array.isArray(userObj.avatarThumb?.urlList) ? userObj.avatarThumb.urlList : [];
  const candidate =
    urlsA[0] ?? urlsB[0] ?? urlsC[0] ?? userObj.profilePictureUrl ?? data?.profilePictureUrl;

  return {
    uniqueId,
    nickname,
    profilePictureUrl: safeImageUrl(candidate),
  };
}

function sendJson(ws, payload) {
  if (ws.readyState === WebSocket.OPEN) {
    try {
      ws.send(JSON.stringify(payload));
    } catch {
      // Ignore send errors on closed sockets
    }
  }
}

const server = http.createServer((req, res) => {
  res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify({ ok: true, service: 'nexus-palavras-tiktok-bridge', wsPath: '/ws' }));
});

const wss = new WebSocketServer({
  server,
  path: '/ws',
  maxPayload: 4096,
  verifyClient: ({ origin }, done) => {
    if (ALLOWED_ORIGINS.length === 0 || !origin) {
      done(true);
      return;
    }
    const allowed = ALLOWED_ORIGINS.includes(origin);
    done(allowed, allowed ? 200 : 403, allowed ? 'OK' : 'Origin not allowed');
  },
});

wss.on('connection', (ws) => {
  let tiktokConn = null;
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
    let msg;
    try {
      msg = JSON.parse(rawBuf.toString('utf8'));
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
      if (now - lastConnectAt < 2500) return;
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

        conn.on(WebcastEvent.CHAT, (data) => {
          if (!data || typeof data !== 'object') return;
          const comment = typeof data.comment === 'string' ? data.comment.slice(0, 200) : '';
          if (!comment.trim()) return;
          const user = extractUser(data);
          sendJson(ws, {
            type: 'chat',
            uniqueId: user.uniqueId,
            nickname: user.nickname,
            comment,
            profilePictureUrl: user.profilePictureUrl,
          });
        });

        conn.on(WebcastEvent.LIKE, (data) => {
          if (!data || typeof data !== 'object') return;
          const user = extractUser(data);
          const rawCount = Number(data.likeCount ?? 1);
          const likeCount = Number.isFinite(rawCount) && rawCount > 0 ? Math.min(rawCount, 500) : 1;
          sendJson(ws, {
            type: 'like',
            uniqueId: user.uniqueId,
            likeCount,
          });
        });

        conn.on(WebcastEvent.GIFT, (data) => {
          if (!data || typeof data !== 'object') return;
          const giftType = Number(data.giftType ?? data.giftDetails?.type ?? 0);
          if (giftType === 1 && data.repeatEnd === false) return;
          const user = extractUser(data);
          const giftNameRaw =
            typeof data.giftDetails?.giftName === 'string'
              ? data.giftDetails.giftName
              : typeof data.giftName === 'string'
                ? data.giftName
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
      } catch (err) {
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

  ws.on('close', closeTikTok);
  ws.on('error', closeTikTok);
});

server.listen(PORT, HOST, () => {
  console.log(`NEXUS PALAVRAS Bridge ativo na porta ${PORT} (WebSocket em /ws)`);
});
