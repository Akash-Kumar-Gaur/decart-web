import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    proxy: {
      // Frontend calls /api/token; Vite forwards it to the Express server
      // in dev so there's no CORS dance and no key anywhere near the browser.
      "/api": "http://localhost:8787",
    },
  },
});
