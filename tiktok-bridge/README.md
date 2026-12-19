# Ponte TikTok Live — NEXUS PALAVRAS (para uso com Vercel)

Este servidor leve mantém a conexão WebSocket aberta com o chat do TikTok Live e envia os eventos em tempo real para o app hospedado na Vercel.

## Como subir no Render (Grátis)
1. Suba esta pasta (`tiktok-bridge`) para o seu repositório no GitHub.
2. Acesse [render.com](https://render.com) → **New** → **Web Service** → escolha seu repositório.
3. Configure:
   - **Root Directory:** `tiktok-bridge`
   - **Runtime:** `Node`
   - **Build Command:** `npm install`
   - **Start Command:** `npm start`
   - **Plan:** Free
4. *(Opcional)* Em **Environment Variables**, adicione:
   - `ALLOWED_ORIGINS` = `https://nexus-eight-topaz-78.vercel.app`
   - `EULERSTREAM_API_KEY` = sua chave gratuita do Euler Stream (melhora estabilidade em lives com muito tráfego).
5. Após o deploy terminar, copie a URL gerada (ex: `https://nexus-bridge.onrender.com`) e troque `https://` por `wss://` e adicione `/ws` no final:
   - `wss://nexus-bridge.onrender.com/ws`

## Como conectar no celular (Vercel)
1. Abra `https://nexus-eight-topaz-78.vercel.app/` → **MODO LIVE TIKTOK**.
2. Toque em **Avançado**, cole `wss://SEU-SERVICO.onrender.com/ws` (fica salvo no celular).
3. Digite seu **`@usuario`** (com a live já aberta e pública no TikTok) e toque em **CONECTAR LIVE**.
4. Toque em **Tela Limpa**.
