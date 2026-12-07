// Konfigurasi Vitest — Arsip Keluarga (Tahap B, TDD per Amandemen A-02).
//
// Sengaja TERPISAH dari vite.config.ts: konfigurasi build memuat plugin
// PWA + Tailwind yang tidak relevan (dan memperlambat) untuk uji unit/
// kontrak. Vitest memakai transformer Vite yang sama (ESM + TypeScript)
// tanpa memuat plugin build. Lihat tahap-b/rencana-uji-tahap-b.md §2.
//
// Lingkungan "node": kelompok uji saat ini (PIN, kontrak GoogleProvider
// melawan mock fetch, artefak seed) tidak butuh DOM. Uji komponen DOM
// adalah seam terpisah yang belum disepakati (lihat rencana §6).
import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "node",
    include: ["tests/**/*.test.ts"],
    // Tes kontrak GoogleProvider menjalankan PBKDF2/fetch tiruan lokal;
    // batas waktu longgar supaya kegagalan lambat terbaca sebagai
    // kegagalan tes, bukan timeout harness yang mengaburkan akar masalah.
    testTimeout: 20000,
  },
});
