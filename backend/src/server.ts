import express from "express";
import dotenv from "dotenv";
import path from "path";
import { fileURLToPath } from "url";
import { createDecartClient } from "@decartai/sdk";

dotenv.config();

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT) || 8787;
const DECART_API_KEY = process.env.DECART_API_KEY;

if (!DECART_API_KEY) {
  console.error(
    "Missing DECART_API_KEY. Copy .env.example to .env and add your real key from platform.decart.ai"
  );
  process.exit(1);
}

const decart = createDecartClient({ apiKey: DECART_API_KEY });

const app = express();
app.use(express.json());

app.get("/api/health", (_req, res) => res.json({ ok: true }));

app.post("/api/token", async (_req, res) => {
  try {
    const token = await decart.tokens.create();
    res.json(token);
  } catch (err) {
    console.error("Token mint failed:", err);
    res.status(500).json({ error: "Failed to create client token" });
  }
});

// Serve the built frontend from this same server — one origin, no CORS.
const FRONTEND_DIST = path.join(__dirname, "../../frontend/dist");
app.use(express.static(FRONTEND_DIST));
app.get(/^(?!\/api).*/, (_req, res) => {
  res.sendFile(path.join(FRONTEND_DIST, "index.html"));
});

app.listen(PORT, () => console.log(`Server listening on http://localhost:${PORT}`));
