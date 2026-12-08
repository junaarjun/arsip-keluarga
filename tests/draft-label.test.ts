// Kelompok F — Label draf dihapus dari app produksi (keputusan Lead John,
// 8 Des 2026): konstanta label status era draf di src/lib/ui.tsx
// menyesatkan di app live — Jun menemukannya di footer Beranda saat data
// Google asli tampil.
//
// Seam yang diuji (kontrak teks tampilan, pola sama seperti C/seed-release
// dan D-02/google-token yang memeriksa isi berkas src/ langsung):
//   - Tidak ada sisa referensi konstanta label draf maupun teks labelnya
//     di seluruh src/.
//   - Beranda: footer cukup "Total {docs.length} dokumen" (status koneksi
//     sebenarnya sudah ditampilkan banner/header yang ada).
//   - Pengaturan: "Arsip Keluarga • Auto-lock 5 menit aktif" (info
//     auto-lock faktual dipertahankan, klausa status draf dibuang).
//   - App (PinGate): teks faktual "Biometrik — tahap berikutnya (belum
//     aktif)" dipertahankan, baris status draf dibuang.
//
// Nama konstanta & teks label SENGAJA ditulis terpotong-potong di berkas
// tes ini ("DRAFT_"+"LABEL") supaya berkas tes sendiri bersih dari kedua
// string itu — grep di seluruh src/ dan tests/ harus nol hit.
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const NAMA_KONSTANTA = "DRAFT_" + "LABEL";
const TEKS_LABEL = "Draf " + "migrasi";
const BARIS_STATUS = "Status: {" + NAMA_KONSTANTA + "}";

const SRC_DIR = new URL("../src", import.meta.url).pathname;

function walkSrc(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walkSrc(p));
    else if (entry.isFile()) out.push(p);
  }
  return out;
}

function readSrc(rel: string): string {
  return readFileSync(new URL(`../src/${rel}`, import.meta.url), "utf8");
}

describe("F. Label draf — tidak ada sisa di src/", () => {
  it("F-01 tidak ada referensi konstanta label draf maupun teks labelnya di seluruh src/", () => {
    const files = walkSrc(SRC_DIR).filter((f) => statSync(f).isFile());
    expect(files.length).toBeGreaterThan(0);
    for (const f of files) {
      const text = readFileSync(f, "utf8");
      expect(text, f).not.toContain(NAMA_KONSTANTA);
      expect(text, f).not.toContain(TEKS_LABEL);
    }
  });
});

describe("F. Label draf — teks pengganti faktual terkunci", () => {
  it("F-02 Beranda: footer hanya 'Total {docs.length} dokumen', tanpa status tampilan", () => {
    const text = readSrc("views/Beranda.tsx");
    expect(text).toContain("Total {docs.length} dokumen");
    expect(text).not.toContain("Status tampilan");
  });

  it("F-03 Pengaturan: 'Arsip Keluarga • Auto-lock 5 menit aktif', tanpa klausa status", () => {
    const text = readSrc("views/Pengaturan.tsx");
    expect(text).toContain("Arsip Keluarga • Auto-lock 5 menit aktif");
    expect(text).not.toContain("Status:");
  });

  it("F-04 App PinGate: teks biometrik faktual tetap, baris status draf hilang", () => {
    const text = readSrc("App.tsx");
    expect(text).toContain("Biometrik — tahap berikutnya (belum aktif)");
    expect(text).not.toContain(BARIS_STATUS);
    expect(text).not.toContain(NAMA_KONSTANTA);
  });
});
