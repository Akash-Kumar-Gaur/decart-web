import { useCallback, useEffect, useRef, useState } from "react";
import { createDecartClient, models } from "@decartai/sdk";
import "./App.css";

type Status = "idle" | "connecting" | "live" | "error";

interface HistoryEntry {
  id: string;
  text: string;
  time: string;
}

const PRESETS = ["Anime hero", "Renaissance oil painting", "Cyberpunk neon", "Vintage 16mm film"];

// Credits per second by model id, assuming 1 credit = $0.01 (inferred from
// the observed ~28 credits for a ~14s lucy-2.1 session at $0.02/sec — Decart's
// own pricing page only states $/sec, so verify this against your account's
// billing page if it matters for exact numbers).
// See https://docs.platform.decart.ai/getting-started/pricing
const CREDITS_PER_SECOND: Record<string, number> = {
  "lucy-2.1": 2,
  "lucy-restyle-2": 1,
  "lucy-vton-3": 2,
};
// All four presets below are pure style transforms, not character/reference-image
// swaps — lucy-restyle-2 is purpose-built for that and half the price of lucy-2.1.
const MODEL_ID = "lucy-restyle-2";
// Hard ceiling so a forgotten tab can never run past a fixed cost, independent
// of the tab-hidden/beforeunload checks below.
const MAX_SESSION_SECONDS = 90;

export default function App() {
  const [status, setStatus] = useState<Status>("idle");
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [promptValue, setPromptValue] = useState("");
  const [history, setHistory] = useState<HistoryEntry[]>([]);
  const [sessionSeconds, setSessionSeconds] = useState(0);

  const localVideoRef = useRef<HTMLVideoElement>(null);
  const outputVideoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const realtimeClientRef = useRef<any>(null);

  const logPrompt = (text: string) => {
    setHistory((prev) => [
      ...prev,
      { id: crypto.randomUUID(), text, time: new Date().toLocaleTimeString() },
    ]);
  };

  const stop = useCallback(() => {
    realtimeClientRef.current?.disconnect?.();
    realtimeClientRef.current = null;
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    setStatus("idle");
    setSessionSeconds(0);
  }, []);

  useEffect(() => () => stop(), [stop]);

  // Billing is purely time-connected, not per-prompt — so the biggest cost
  // lever is not leaving a session open when nobody's looking at it.
  useEffect(() => {
    const onVisibilityChange = () => {
      if (document.hidden && realtimeClientRef.current) stop();
    };
    window.addEventListener("beforeunload", stop);
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => {
      window.removeEventListener("beforeunload", stop);
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
  }, [stop]);

  const start = async () => {
    setErrorMsg(null);
    setStatus("connecting");

    const model = models.realtime(MODEL_ID);

    // 1. Camera
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        video: { frameRate: model.fps, width: model.width, height: model.height },
      });
    } catch (err) {
      if (err instanceof DOMException && err.name === "NotAllowedError") {
        setErrorMsg("Camera permission denied. Allow camera access and try again.");
      } else if (err instanceof DOMException && err.name === "NotFoundError") {
        setErrorMsg("No camera found. Connect a video device and try again.");
      } else {
        setErrorMsg("Could not access camera.");
      }
      setStatus("error");
      return;
    }
    streamRef.current = stream;
    if (localVideoRef.current) localVideoRef.current.srcObject = stream;

    // 2. Short-lived token from our backend — the real key stays server-side.
    const apiBase = import.meta.env.VITE_API_BASE ?? "";
    let token: { apiKey: string };
    try {
      const res = await fetch(`${apiBase}/api/token`, { method: "POST" });
      if (!res.ok) throw new Error(`Token request failed (${res.status})`);
      token = await res.json();
    } catch {
      setErrorMsg("Could not reach the token server. Is the backend running on :8787?");
      setStatus("error");
      stream.getTracks().forEach((t) => t.stop());
      return;
    }

    // 3. Connect realtime stream
    try {
      const client = createDecartClient({ apiKey: token.apiKey });
      const realtimeClient = await client.realtime.connect(stream, {
        model,
        mirror: "auto",
        onRemoteStream: (remoteStream: MediaStream) => {
          if (outputVideoRef.current) outputVideoRef.current.srcObject = remoteStream;
        },
        onConnectionChange: (state) => {
          if (state === "disconnected") setStatus("idle");
        },
        initialState: {
          prompt: { text: "Subtle color grade, keep the person unchanged.", enhance: true },
        },
      });
      realtimeClientRef.current = realtimeClient;
      realtimeClient.on("error", () => {
        setErrorMsg("Realtime connection error.");
        setStatus("error");
      });
      realtimeClient.on("generationTick", ({ seconds }: { seconds: number }) => {
        setSessionSeconds(seconds);
        if (seconds >= MAX_SESSION_SECONDS) {
          setErrorMsg(`Session limit (${MAX_SESSION_SECONDS}s) reached — disconnected automatically.`);
          stop();
        }
      });
      setStatus("live");
    } catch {
      setErrorMsg("Failed to start the realtime session.");
      setStatus("error");
      stream.getTracks().forEach((t) => t.stop());
    }
  };

  const sendPrompt = (text: string) => {
    const trimmed = text.trim();
    if (!trimmed || !realtimeClientRef.current) return;
    realtimeClientRef.current.setPrompt(trimmed);
    logPrompt(trimmed);
    setPromptValue("");
  };

  const statusLabel: Record<Status, string> = {
    idle: "○ IDLE",
    connecting: "◐ CONNECTING",
    live: "● LIVE",
    error: "● ERROR",
  };

  return (
    <div className="app">
      <header className="topbar">
        <div className="wordmark">
          SIGNAL<span className="wordmark-accent">LAB</span>
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          {status === "live" && (
            <div className="cost-readout">
              {sessionSeconds}s/{MAX_SESSION_SECONDS}s ·{" "}
              {Math.round(sessionSeconds * (CREDITS_PER_SECOND[MODEL_ID] ?? 0))} credits
            </div>
          )}
          <div className={`status-pill status-${status}`}>{statusLabel[status]}</div>
        </div>
      </header>

      <main className="stage">
        <div className="panel output-panel">
          <span className="tag tag-signal">SIGNAL</span>
          <video ref={outputVideoRef} className="video output-video" autoPlay playsInline muted />

          {status !== "live" && status !== "connecting" && (
            <div className="stage-overlay">
              <button className="start-btn" onClick={start}>
                {status === "error" ? "RETRY" : "START SIGNAL"}
              </button>
              {errorMsg && <p className="error-text">{errorMsg}</p>}
            </div>
          )}

          {status === "connecting" && (
            <div className="stage-overlay">
              <p className="connecting-text">establishing link…</p>
            </div>
          )}

          <div className="pip">
            <span className="tag tag-source">SOURCE</span>
            <video ref={localVideoRef} className="video pip-video" autoPlay playsInline muted />
          </div>
        </div>

        <section className="console">
          <div className="console-log">
            {history.length === 0 && (
              <p className="console-empty">// transformations you send will log here</p>
            )}
            {history.map((h) => (
              <div key={h.id} className="console-line">
                <span className="console-time">{h.time}</span>
                <span className="console-prompt-char">&gt;</span> {h.text}
              </div>
            ))}
          </div>

          <div className="presets">
            {PRESETS.map((p) => (
              <button
                key={p}
                className="preset-chip"
                disabled={status !== "live"}
                onClick={() => sendPrompt(p)}
              >
                {p}
              </button>
            ))}
          </div>

          <form
            className="console-input-row"
            onSubmit={(e) => {
              e.preventDefault();
              sendPrompt(promptValue);
            }}
          >
            <span className="console-prompt-char">&gt;</span>
            <input
              className="console-input"
              value={promptValue}
              onChange={(e) => setPromptValue(e.target.value)}
              placeholder={
                status === "live" ? "describe the transformation…" : "start the signal first"
              }
              disabled={status !== "live"}
            />
            <kbd className="kbd-hint">⏎</kbd>
          </form>
        </section>
      </main>

      {status === "live" && (
        <button className="stop-btn" onClick={stop}>
          STOP
        </button>
      )}
    </div>
  );
}
