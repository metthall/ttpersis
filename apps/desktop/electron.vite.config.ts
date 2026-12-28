import { resolve } from "node:path";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "electron-vite";
import arayuzOlcegi from "./postcss-olcek.mjs";

// Çalışma alanı paketleri (TS kaynak) paketlenir; diğer bağımlılıklar node_modules'tan yüklenir.
const ICERIDE = ["@bordro/motor", "@bordro/db"];

export default defineConfig({
  main: {
    build: { externalizeDeps: { exclude: ICERIDE } },
  },
  preload: {
    build: { externalizeDeps: { exclude: ICERIDE } },
  },
  renderer: {
    resolve: { alias: { "@": resolve(__dirname, "src/renderer/src") } },
    plugins: [react(), tailwindcss()],
    css: { postcss: { plugins: [arayuzOlcegi()] } },
  },
});
