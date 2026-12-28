import { resolve } from "node:path";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import arayuzOlcegi from "./postcss-olcek.mjs";

// Tarayıcı sürümü: masaüstündeki aynı React arayüzü, sunucunun /uygulama/ adresinden servis edilir.
// Çıktı apps/server/public-app (git'e girmez): `npm run web:build` ile üretilir. Masaüstü derlemesini (electron.vite.config.ts) etkilemez.
export default defineConfig({
  root: resolve(__dirname, "src/renderer"),
  base: "/uygulama/",
  resolve: { alias: { "@": resolve(__dirname, "src/renderer/src") } },
  plugins: [react(), tailwindcss()],
  css: { postcss: { plugins: [arayuzOlcegi()] } },
  build: {
    outDir: resolve(__dirname, "../server/public-app"),
    emptyOutDir: true,
    rollupOptions: { input: resolve(__dirname, "src/renderer/web.html") },
  },
});
