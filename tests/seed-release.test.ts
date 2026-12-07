// Kelompok C — Generikisasi seed rilis (F-07) — Arsip Keluarga Tahap B.
//
// Seam yang diuji (kontrak, lihat tahap-b/rencana-uji-tahap-b.md §5):
// artefak seed yang IKUT TERBIT di repo publik GitHub Pages adalah
// app-heroui/src/data/vendor/seed.js (itulah yang dibundel & dibaca
// publik). Tes memeriksa ISI BERKAS itu langsung — bukan klaim siapa
// pun — dengan dua lapis:
//   1. pemindaian teks mentah berkas (menangkap nama di judul, nama
//      file, hash, komentar — di mana pun), dan
//   2. eksekusi berkas dalam konteks window tiruan lalu pemeriksaan
//      struktur datanya (15 kategori / 5 orang tetap utuh).
//
// Nama asli anak SENGAJA ditulis terpotong-potong di berkas tes ini
// ("Azka"+"ra") supaya berkas tes sendiri tidak memuat nama itu utuh
// bila ikut tersalin ke repo publik; daftar terlarang tetap persis
// nama yang tercatat di seed saat ini (baris people + documents +
// album pada seed.js, dibaca Rio 6 Des 2026).
//
// Nilai harapan independen: daftar 15 kategori kanonis dari
// design.md §4; hygiene data contoh dari tinjauan Satria §5
// (nomor CONTOH-*, fileId contoh-*).
import { readFileSync } from "node:fs";
import vm from "node:vm";
import { describe, expect, it } from "vitest";

const SEED_PATH = new URL("../src/data/vendor/seed.js", import.meta.url);
const seedText = readFileSync(SEED_PATH, "utf8");

// Nama asli anak — TIDAK boleh muncul di seed rilis (F-07).
const NAMA_TERLARANG: string[] = ["Azka" + "ra", "Afe" + "ef"];

interface SeedShape {
  categories: string[];
  people: string[];
  documents: Array<{
    person: string; title: string; number: string; fileId: string; fileName: string;
  }>;
  album: {
    children: Array<{ name: string }>;
    photos: Array<{ name: string; child: string }>;
  };
}

function loadSeed(): SeedShape {
  const sandbox: { window: Record<string, unknown> } = { window: {} };
  vm.createContext(sandbox);
  vm.runInContext(seedText, sandbox);
  const seed = sandbox.window.ARSIP_SEED as SeedShape | undefined;
  if (!seed) throw new Error("seed.js tidak mengisi window.ARSIP_SEED");
  return seed;
}

const KATEGORI_KANONIS = [
  "KTP", "KK", "Akta", "Ijazah", "Paspor", "SIM", "STNK", "BPJS",
  "Asuransi", "Sertifikat", "Piagam", "Lainnya", "Buku Nikah", "KIA", "NPWP",
];

describe("C. Seed rilis — struktur tetap (design.md §4)", () => {
  it("C-01 kategori seed persis 15 kategori kanonis, urut dan lengkap", () => {
    expect(loadSeed().categories).toEqual(KATEGORI_KANONIS);
  });

  it("C-02 daftar orang tetap 5 entri tak kosong dan memuat entri generik 'Keluarga Bersama'", () => {
    const people = loadSeed().people;
    expect(people.length).toBe(5);
    for (const p of people) expect(p.trim().length).toBeGreaterThan(0);
    expect(people).toContain("Keluarga Bersama");
  });

  it("C-03 integritas rujukan: person dokumen & anak album selalu anggota daftar orang", () => {
    const seed = loadSeed();
    for (const d of seed.documents) expect(seed.people).toContain(d.person);
    for (const c of seed.album.children) expect(seed.people).toContain(c.name);
    for (const ph of seed.album.photos) expect(seed.people).toContain(ph.child);
  });

  it("C-04 hygiene data contoh utuh: nomor CONTOH-* dan fileId contoh-* (Satria §5)", () => {
    const seed = loadSeed();
    expect(seed.documents.length).toBeGreaterThan(0);
    for (const d of seed.documents) {
      expect(d.number).toMatch(/^CONTOH-/);
      expect(d.fileId).toMatch(/^contoh-/);
    }
  });
});

describe("C. Seed rilis — nama asli tidak terbit (F-07)", () => {
  it("C-05 teks mentah seed.js tidak memuat nama asli anak (huruf besar/kecil diabaikan)", () => {
    const lower = seedText.toLowerCase();
    for (const nama of NAMA_TERLARANG) {
      expect(lower).not.toContain(nama.toLowerCase());
    }
  });

  it("C-06 daftar orang seed tidak memuat nama asli anak", () => {
    const people = loadSeed().people;
    for (const nama of NAMA_TERLARANG) expect(people).not.toContain(nama);
  });

  it("C-07 judul dokumen, nama file, dan nama foto album tidak memuat nama asli anak", () => {
    const seed = loadSeed();
    const strings: string[] = [];
    for (const d of seed.documents) strings.push(d.title, d.fileName, d.person);
    for (const ph of seed.album.photos) strings.push(ph.name, ph.child);
    for (const c of seed.album.children) strings.push(c.name);
    const blob = strings.join("\n").toLowerCase();
    for (const nama of NAMA_TERLARANG) {
      expect(blob).not.toContain(nama.toLowerCase());
    }
  });
});
