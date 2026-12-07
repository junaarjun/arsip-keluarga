// Kelompok B — Kontrak GoogleProvider melawan mock Drive/Calendar API.
//
// Seam yang diuji (kontrak untuk implementasi, lihat
// tahap-b/rencana-uji-tahap-b.md §4):
//   modul BARU app-heroui/src/data/google-provider.ts mengekspor
//     createGoogleProvider({ fetchFn, getAccessToken,
//                            rootFolderName?, reminderCalendarName?, now? })
//   yang mengembalikan objek dengan 9 method interface beku
//   (getIndex, getDocument, saveDocument, updateDocument, addCategory,
//   addPerson, getAlbumTree, getAlbumPhotos, checkAlbumDuplicate).
//
// Mock HANYA di lapisan transport: fetchFn adalah FakeGoogleServer
// (tests/helpers/fake-google.ts) yang meniru endpoint googleapis.com.
// Method provider TIDAK di-mock; perilaku diverifikasi lewat hasil
// interface publik + keadaan akhir Drive/Calendar tiruan.
//
// Modul provider BELUM ADA (yang ada hanya kerangka window-global
// TODO-OAuth di src/data/vendor/google-provider.js) — kegagalan
// "belum dimuat" di bawah adalah merah implementasi yang sah.
//
// Nilai harapan independen: design.md §3 (struktur folder), §4
// (indeks.json, cadangan rotasi 5, album-indeks.json), §6 (alur
// tambah/perbarui/album, event H-30 & H-7), dan peta method di header
// vendor/google-provider.js.
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { FakeGoogleServer } from "./helpers/fake-google";

type ProviderFactory = (opts: {
  fetchFn: unknown;
  getAccessToken: () => Promise<string | null> | string | null;
  rootFolderName?: string;
  reminderCalendarName?: string;
  now?: () => Date;
}) => Record<string, (...args: never[]) => Promise<unknown>>;

let factory: ProviderFactory | null = null;
let loadError: unknown = null;

beforeAll(async () => {
  try {
    const m = (await import("../src/data/google-provider")) as {
      createGoogleProvider?: ProviderFactory;
    };
    factory = m.createGoogleProvider ?? null;
    if (!factory) loadError = new Error("ekspor createGoogleProvider tidak ditemukan");
  } catch (err) {
    loadError = err;
    factory = null;
  }
});

const TOKEN = "token-uji-bukan-kredensial";
let server: FakeGoogleServer;
let provider: Record<string, (...args: never[]) => Promise<unknown>>;

function makeProvider(getAccessToken: () => Promise<string | null> = async () => TOKEN) {
  if (!factory) {
    throw new Error(
      "SEAM BELUM ADA: src/data/google-provider.ts (createGoogleProvider) belum dapat dimuat " +
        `(${loadError instanceof Error ? loadError.message : String(loadError)}). ` +
        "Ini merah implementasi Tahap B, bukan kegagalan harness.",
    );
  }
  return factory({ fetchFn: server.fetch, getAccessToken });
}

beforeEach(() => {
  server = new FakeGoogleServer();
  provider = makeProvider();
});

// 15 kategori kanonis — literal dari design.md §4 (sumber kebenaran
// independen, BUKAN dibaca dari seed/provider).
const KATEGORI_KANONIS = [
  "KTP", "KK", "Akta", "Ijazah", "Paspor", "SIM", "STNK", "BPJS",
  "Asuransi", "Sertifikat", "Piagam", "Lainnya", "Buku Nikah", "KIA", "NPWP",
];

interface IndexLike {
  categories: string[];
  people: string[];
  documents: Array<Record<string, unknown>>;
}

describe("B. GoogleProvider — transport & otorisasi", () => {
  it("B-01 setiap permintaan ke googleapis membawa Authorization Bearer dari getAccessToken", async () => {
    await provider.getIndex();
    expect(server.requests.length).toBeGreaterThan(0);
    for (const r of server.requests) {
      expect(r.authorization).toBe(`Bearer ${TOKEN}`);
    }
  });

  it("B-02 tanpa token akses, method menolak dengan Error yang jelas (bukan TODO-OAuth)", async () => {
    const p = makeProvider(async () => null);
    await expect(p.getIndex()).rejects.toThrow(Error);
    await expect(p.getIndex()).rejects.not.toThrow(/TODO-OAuth/);
  });
});

describe("B. GoogleProvider — getIndex (design.md §4)", () => {
  it("B-03 indeks belum ada di Drive -> dibuat dari struktur awal: 15 kategori kanonis + 5 orang + 0 dokumen", async () => {
    const idx = (await provider.getIndex()) as IndexLike;
    expect(idx.categories).toEqual(KATEGORI_KANONIS);
    expect(idx.people.length).toBe(5);
    expect(idx.documents).toEqual([]);
    const root = server.findFolderPath(["Arsip Keluarga"]);
    expect(root).toBeDefined();
    const indeks = server.childrenOf(root!.id).find((f) => f.name === "indeks.json");
    expect(indeks).toBeDefined();
  });

  it("B-04 indeks yang sudah ada dibaca apa adanya (dokumen dari indeks, bukan hasil scan folder)", async () => {
    const root = server.seedFolder("Arsip Keluarga");
    const stored = {
      version: 1,
      updatedAt: "2026-12-01T00:00:00+08:00",
      categories: KATEGORI_KANONIS,
      people: ["Orang A", "Orang B", "Orang C", "Orang D", "Keluarga Bersama"],
      documents: [
        { id: "doc-uji-1", category: "SIM", person: "Orang A", title: "SIM A", number: "UJI-1", issuedAt: "2025-01-10", expiresAt: "2030-01-10", fileId: "file-uji-1", fileName: "SIM_OrangA_2030-01-10.pdf", history: [], createdBy: "Orang A", updatedAt: "2026-12-01T00:00:00+08:00" },
      ],
    };
    server.seedFile("indeks.json", JSON.stringify(stored), [root.id]);
    const idx = (await provider.getIndex()) as IndexLike;
    expect(idx.documents.length).toBe(1);
    expect(idx.documents[0].id).toBe("doc-uji-1");
  });
});

describe("B. GoogleProvider — getDocument", () => {
  it("B-05 dokumen ditemukan dari entri indeks berdasarkan id", async () => {
    await provider.getIndex();
    const saved = (await provider.saveDocument({
      category: "SIM", person: "Orang A", title: "SIM A", number: "UJI-2",
      issuedAt: "2025-01-10", expiresAt: null, fileName: "SIM_OrangA.pdf",
      content: "%PDF-uji",
    } as never)) as { id: string };
    const found = (await provider.getDocument(saved.id as never)) as { id: string; title: string } | null;
    expect(found).not.toBeNull();
    expect(found!.title).toBe("SIM A");
  });

  it("B-06 id tak dikenal menghasilkan null (kontrak ArsipProvider), bukan lemparan", async () => {
    await provider.getIndex();
    expect(await provider.getDocument("doc-tidak-ada" as never)).toBeNull();
  });
});

describe("B. GoogleProvider — saveDocument (design.md §4 & §6)", () => {
  const docBaru = {
    category: "SIM", person: "Orang A", title: "SIM A", number: "UJI-3",
    issuedAt: "2026-01-31", expiresAt: "2030-01-31",
    fileName: "SIM_OrangA_2030-01-31.pdf", content: "%PDF-isi-uji-3",
  };

  it("B-07 file terupload ke Dokumen/<Kategori>/<Orang>/ dengan isi yang sama; folder dibuat malas", async () => {
    await provider.getIndex();
    await provider.saveDocument(docBaru as never);
    const folder = server.findFolderPath(["Arsip Keluarga", "Dokumen", "SIM", "Orang A"]);
    expect(folder).toBeDefined();
    const files = server.childrenOf(folder!.id).filter((f) => f.name === docBaru.fileName);
    expect(files.length).toBe(1);
    expect(files[0].content).toContain("%PDF-isi-uji-3");
  });

  it("B-08 sesudah simpan, indeks.json di Drive memuat dokumen dengan fileId versi aktif", async () => {
    await provider.getIndex();
    const saved = (await provider.saveDocument(docBaru as never)) as { id: string; fileId: string };
    const idx = (await provider.getIndex()) as IndexLike;
    const entry = idx.documents.find((d) => d.id === saved.id);
    expect(entry).toBeDefined();
    expect(entry!.fileId).toBe(saved.fileId);
    expect(entry!.fileId).toBeTruthy();
  });

  it("B-09 tulis ulang indeks didahului cadangan indeks-backup-*; rotasi menyimpan maksimal 5", async () => {
    await provider.getIndex();
    for (let i = 0; i < 7; i++) {
      await provider.saveDocument({ ...docBaru, number: `UJI-ROT-${i}`, title: `Dok Rotasi ${i}` } as never);
    }
    const root = server.findFolderPath(["Arsip Keluarga"])!;
    const backups = server.childrenOf(root.id).filter((f) => /^indeks-backup-.+\.json$/.test(f.name));
    expect(backups.length).toBeGreaterThanOrEqual(1);
    expect(backups.length).toBeLessThanOrEqual(5);
  });

  it("B-10 dokumen bermasa berlaku membuat tepat 2 event Calendar: H-30 dan H-7 dari expiresAt", async () => {
    await provider.getIndex();
    await provider.saveDocument(docBaru as never);
    // expiresAt 2030-01-31 -> H-30 = 2030-01-01, H-7 = 2030-01-24
    // (tanggal harapan adalah literal hasil hitung kalender manual).
    const dates = server.allEvents().map((e) => e.start.date ?? e.start.dateTime?.slice(0, 10)).sort();
    expect(server.allEvents().length).toBe(2);
    expect(dates).toEqual(["2030-01-01", "2030-01-24"]);
    const calNames = [...server.calendars.values()].map((c) => c.summary);
    expect(calNames).toContain("Arsip Keluarga — Pengingat");
  });

  it("B-11 dokumen tanpa masa berlaku tidak membuat event Calendar apa pun", async () => {
    await provider.getIndex();
    await provider.saveDocument({ ...docBaru, expiresAt: null } as never);
    expect(server.allEvents().length).toBe(0);
  });
});

describe("B. GoogleProvider — updateDocument (design.md §6)", () => {
  it("B-12 versi lama pindah ke Riwayat/, indeks menunjuk file baru, history mencatat fileId lama", async () => {
    await provider.getIndex();
    const saved = (await provider.saveDocument({
      category: "Paspor", person: "Orang B", title: "Paspor", number: "UJI-4",
      issuedAt: "2024-05-10", expiresAt: "2029-05-10",
      fileName: "Paspor_OrangB_2029-05-10.pdf", content: "%PDF-lama",
    } as never)) as { id: string; fileId: string };
    const updated = (await provider.updateDocument(saved.id as never, {
      expiresAt: "2034-05-10", fileName: "Paspor_OrangB_2034-05-10.pdf", content: "%PDF-baru",
    } as never)) as { fileId: string; history: Array<{ fileId: string }> };
    expect(updated.fileId).not.toBe(saved.fileId);
    expect(updated.history.map((h) => h.fileId)).toContain(saved.fileId);
    const riwayat = server.findFolderPath(["Arsip Keluarga", "Dokumen", "Paspor", "Orang B", "Riwayat"]);
    expect(riwayat).toBeDefined();
    const oldFile = server.files.get(saved.fileId);
    expect(oldFile).toBeDefined();
    expect(oldFile!.parents).toContain(riwayat!.id);
  });

  it("B-13 perbarui masa berlaku menghapus event lama dan membuat event H-30/H-7 baru", async () => {
    await provider.getIndex();
    const saved = (await provider.saveDocument({
      category: "SIM", person: "Orang A", title: "SIM A", number: "UJI-5",
      issuedAt: "2026-01-31", expiresAt: "2030-01-31",
      fileName: "SIM_OrangA.pdf", content: "%PDF-v1",
    } as never)) as { id: string };
    expect(server.allEvents().length).toBe(2);
    await provider.updateDocument(saved.id as never, {
      expiresAt: "2031-01-31", fileName: "SIM_OrangA.pdf", content: "%PDF-v2",
    } as never);
    // expiresAt baru 2031-01-31 -> H-30 = 2031-01-01, H-7 = 2031-01-24.
    const dates = server.allEvents().map((e) => e.start.date ?? e.start.dateTime?.slice(0, 10)).sort();
    expect(server.allEvents().length).toBe(2);
    expect(dates).toEqual(["2031-01-01", "2031-01-24"]);
  });
});

describe("B. GoogleProvider — addCategory & addPerson (folder malas)", () => {
  it("B-14 addCategory menambah baris indeks; folder kategori TIDAK dibuat sebelum pertama dipakai", async () => {
    await provider.getIndex();
    const cats = (await provider.addCategory("Sertifikat Tanah" as never)) as string[];
    expect(cats).toContain("Sertifikat Tanah");
    expect(server.findFolderPath(["Arsip Keluarga", "Dokumen", "Sertifikat Tanah"])).toBeUndefined();
    await provider.saveDocument({
      category: "Sertifikat Tanah", person: "Orang A", title: "Sertifikat", number: "UJI-6",
      issuedAt: "2020-01-01", expiresAt: null, fileName: "Sertifikat.pdf", content: "%PDF-6",
    } as never);
    expect(server.findFolderPath(["Arsip Keluarga", "Dokumen", "Sertifikat Tanah", "Orang A"])).toBeDefined();
  });

  it("B-15 addPerson menambah baris indeks; folder orang dibuat saat dokumen pertamanya masuk", async () => {
    await provider.getIndex();
    const people = (await provider.addPerson("Orang Baru" as never)) as string[];
    expect(people).toContain("Orang Baru");
    expect(people.length).toBe(6);
    await provider.saveDocument({
      category: "KTP", person: "Orang Baru", title: "KTP", number: "UJI-7",
      issuedAt: "2020-01-01", expiresAt: null, fileName: "KTP_OrangBaru.pdf", content: "%PDF-7",
    } as never);
    expect(server.findFolderPath(["Arsip Keluarga", "Dokumen", "KTP", "Orang Baru"])).toBeDefined();
  });

  it("B-16 addCategory/addPerson atas nama yang sudah ada tidak menggandakan baris", async () => {
    await provider.getIndex();
    await provider.addCategory("SIM" as never);
    const idx = (await provider.getIndex()) as IndexLike;
    expect(idx.categories.filter((c) => c === "SIM").length).toBe(1);
  });
});

describe("B. GoogleProvider — Album (design.md §3, §4, §6)", () => {
  function seedAlbum() {
    const root = server.seedFolder("Arsip Keluarga");
    const album = server.seedFolder("Album", [root.id]);
    const anak = server.seedFolder("Anak Contoh", [album.id]);
    const tahun = server.seedFolder("2026", [anak.id]);
    const bulan = server.seedFolder("11", [tahun.id]);
    server.seedFile("foto-1.jpg", "isi-foto-1", [bulan.id], "image/jpeg");
    server.seedFile("foto-2.jpg", "isi-foto-2", [bulan.id], "image/jpeg");
    server.seedFile("album-indeks.json", JSON.stringify([
      { fileId: "file-foto-1", hash: "hash-isi-foto-1", child: "Anak Contoh", year: 2026, month: 11 },
    ]), [root.id]);
    return { root };
  }

  it("B-17 getAlbumTree menelusur Album/<Anak>/<Tahun>/<Bulan> dengan hitungan per bulan", async () => {
    seedAlbum();
    const tree = (await provider.getAlbumTree()) as {
      children: Array<{ name: string; years: Array<{ year: number; months: Array<{ month: number; count: number }> }> }>;
    };
    expect(tree.children.length).toBe(1);
    expect(tree.children[0].name).toBe("Anak Contoh");
    expect(tree.children[0].years[0].year).toBe(2026);
    expect(tree.children[0].years[0].months[0]).toEqual({ month: 11, count: 2 });
  });

  it("B-18 getAlbumPhotos mengembalikan daftar file pada bulan yang diminta saja", async () => {
    seedAlbum();
    const photos = (await provider.getAlbumPhotos("Anak Contoh" as never, 2026 as never, 11 as never)) as Array<{ name: string }>;
    expect(photos.map((p) => p.name).sort()).toEqual(["foto-1.jpg", "foto-2.jpg"]);
    const kosong = (await provider.getAlbumPhotos("Anak Contoh" as never, 2026 as never, 10 as never)) as unknown[];
    expect(kosong).toEqual([]);
  });

  it("B-19 checkAlbumDuplicate true untuk hash yang ada di album-indeks.json, false untuk hash baru", async () => {
    seedAlbum();
    expect(await provider.checkAlbumDuplicate("hash-isi-foto-1" as never)).toBe(true);
    expect(await provider.checkAlbumDuplicate("hash-belum-ada" as never)).toBe(false);
  });

  it("B-20 checkAlbumDuplicate atas hash kosong menghasilkan false (selaras LocalProvider)", async () => {
    seedAlbum();
    expect(await provider.checkAlbumDuplicate("" as never)).toBe(false);
  });
});

describe("B. GoogleProvider — larangan fallback diam (F-08 / R-04)", () => {
  it("B-21 indeks.json korup di Drive -> method melempar Error terlihat, BUKAN jatuh diam ke data contoh", async () => {
    const root = server.seedFolder("Arsip Keluarga");
    server.seedFile("indeks.json", "{ini bukan json", [root.id]);
    await expect(provider.getIndex()).rejects.toThrow(Error);
  });
});
