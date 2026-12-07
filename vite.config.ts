import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { VitePWA } from "vite-plugin-pwa";

// base diselaraskan subpath GitHub Pages repo `arsip-keluarga`
// (keputusan-heroui.md §3.3 butir 5). Rio: layani dist/ pada subpath
// /arsip-keluarga/ saat verifikasi.
export default defineConfig({
  base: "/arsip-keluarga/",
  plugins: [
    react(),
    tailwindcss(),
    VitePWA({
      registerType: "prompt",
      strategies: "generateSW",
      includeAssets: ["icons/icon.svg"],
      manifest: {
        name: "Arsip Keluarga",
        short_name: "Arsip Keluarga",
        description: "Arsip dokumen dan album foto keluarga",
        lang: "id",
        display: "standalone",
        orientation: "portrait",
        background_color: "#ffffff",
        theme_color: "#1a56db",
        icons: [
          { src: "icons/icon.svg", sizes: "any", type: "image/svg+xml", purpose: "any" },
          { src: "icons/icon.svg", sizes: "any", type: "image/svg+xml", purpose: "maskable" },
        ],
      },
      workbox: {
        // Precache HANYA shell statis hasil build; respons API tidak
        // pernah masuk cache SW (keputusan §3.3 butir 2).
        globPatterns: ["**/*.{js,css,html,svg}"],
        navigateFallback: "index.html",
      },
    }),
  ],
});
