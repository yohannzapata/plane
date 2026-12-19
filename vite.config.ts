import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

// In dev, Vite serves the UI and forwards the Plane server's routes (API, SSE, widgets) to it.
const server = "http://127.0.0.1:4747";
export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: { port: 5173, proxy: { "/api": server, "/widgets": server } },
  build: { outDir: "dist", emptyOutDir: true },
});
