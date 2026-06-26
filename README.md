# Signal Lab — Decart Realtime Web Demo

Live webcam → AI-transformed video, running in the browser via Decart's
Realtime API (WebRTC). React/Vite frontend, tiny Express/TypeScript
backend whose only job is minting short-lived client tokens so your real
API key never touches the browser.

In production the backend also serves the built frontend — one origin, one
deploy, no CORS.

```
decart-web/
├── backend/   Express + TS — POST /api/token + serves frontend/dist
├── frontend/  React + Vite + TS — camera capture, console UI, realtime SDK
└── package.json  root build/start scripts for Render
```

## 1. Get a key

Sign up at platform.decart.ai → API Keys → create a key (`dct_...`).
**Never put this key in frontend code, a repo, or chat — backend `.env` only.**

If you've ever pasted a key somewhere it could leak, rotate it immediately
from the same dashboard before using it here.

## 2. Local dev

Backend (token server):

```bash
cd backend
cp .env.example .env       # then paste your real dct_ key into .env
npm install
npm run dev                 # http://localhost:8787
```

Frontend (Vite dev server proxies `/api` → backend):

```bash
cd frontend
npm install
npm run dev                 # http://localhost:5173
```

Open the frontend URL, click **START SIGNAL**, allow camera access. Use
the preset chips or type your own transformation into the console — it's
sent live via `realtimeClient.setPrompt()`.

## 3. Deploy to signallab.redevolve.in (Render)

One web service serves both the app and the API.

**Render → New Web Service**

- Connect the repo, root directory blank (repo root)
- Build command: `npm run build`
- Start command: `npm start`
- Env var: `DECART_API_KEY` = your real `dct_...` key
- Deploy and confirm it works at the temp `*.onrender.com` URL

**Custom domain**

- Render → your service → Settings → Custom Domains → add `signallab.redevolve.in`
- Render shows a CNAME target
- In redevolve.in DNS: add a `CNAME` record, host `signallab`, value = that target
- Render auto-issues TLS once DNS verifies — usually a few minutes

> Render's free tier sleeps the service after ~15 min idle (~30–60s cold
> start on the next visit). Fine for sharing a demo link; use a paid
> instance if you want it always warm.

## How auth works

1. Frontend calls `POST /api/token` (proxied to the backend in dev, same
   origin in production).
2. Backend uses the permanent `dct_` key to call `decart.tokens.create()`,
   returning a short-lived `ek_` token (~10 min TTL).
3. Frontend creates its own `createDecartClient({ apiKey: ek_token })` and
   connects — the permanent key never leaves the server.
4. An active WebRTC session keeps working even if the token expires
   mid-session; mint a fresh one per new session, not per request.

## Known next steps (not in this scaffold)

- **Reconnection logic** for disconnect — currently just resets to idle.
- **Session/cost guardrails** — realtime is billed per second; consider an
  auto-stop timer if you deploy this publicly.
- Swap `lucy-latest` for a pinned model version before shipping, per
  Decart's model docs.
