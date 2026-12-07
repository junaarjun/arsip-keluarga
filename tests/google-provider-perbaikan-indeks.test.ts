// Kelompok C — Perbaikan indeks (spec BEKU John 7 Des 2026:
// tahap-b/spec-perbaikan-indeks.md, kasus wajib K-1 s.d. K-9).
//
// TDD MERAH (Rio): berkas ini ditulis MELAWAN implementasi saat ini
// yang belum diubah. Kasus penangkap cacat (K-3, K-4, K-5, K-8, K-9)
// WAJIB gagal sekarang; kasus penjaga perilaku benar (K-1, K-2, K-6,
// K-7) boleh hijau dari awal — mereka mengunci perilaku yang tidak
// boleh berubah oleh perbaikan.
//
// Seam sama dengan kelompok B: interface publik createGoogleProvider
// (src/data/google-provider.ts) melawan FakeGoogleServer di batas
// HTTP. Method provider tidak di-mock; verifikasi lewat hasil
// interface + keadaan akhir Drive tiruan + catatan permintaan tiruan
// (server.requests, kini termasuk uploadType & body — perluasan
// harness tercatat di laporan tes merah).
//
// Nilai harapan independen: spec perbaikan indeks (struktur indeks
// awal: 15 kategori kanonis design.md §4, 5 orang, 0 dokumen).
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

function makeProvider(
  fetchFn: unknown = undefined,
  getAccessToken: () => Promise<string | null> = async () => TOKEN,
) {
  if (!factory) {
    throw new Error(
      "SEAM BELUM ADA: src/data/google-provider.ts (createGoogleProvider) belum dapat dimuat " +
        `(${loadError instanceof Error ? loadError.message : String(loadError)}).`,
    );
  }
  return factory({ fetchFn: fetchFn ?? server.fetch, getAccessToken });
}

beforeEach(() => {
  server = new FakeGoogleServer();
  provider = makeProvider();
});

// 15 kategori kanonis — literal dari design.md §4 / spec K-1 (sumber
// kebenaran independen, BUKAN dibaca dari provider).
const KATEGORI_KANONIS = [
  "KTP", "KK", "Akta", "Ijazah", "Paspor", "SIM", "STNK", "BPJS",
  "Asuransi", "Sertifikat", "Piagam", "Lainnya", "Buku Nikah", "KIA", "NPWP",
];
const FOLDER_MIME = "application/vnd.google-apps.folder";

interface IndexLike {
  categories: string[];
  people: string[];
  documents: Array<Record<string, unknown>>;
}

function foldersNamed(name: string) {
  return [...server.files.values()].filter(
    (f) => f.name === name && f.mimeType === FOLDER_MIME,
  );
}
function filesNamed(name: string) {
  return [...server.files.values()].filter((f) => f.name === name);
}

const DOK_PENANDA = {
  id: "doc-penanda", category: "SIM", person: "Orang A", title: "SIM Penanda",
  number: "PENANDA-1", issuedAt: "2025-01-10", expiresAt: null,
  fileId: "file-penanda", fileName: "SIM_Penanda.pdf", history: [],
  createdBy: "Orang A", updatedAt: "2026-12-01T00:00:00.000Z",
};

describe("C. Perbaikan indeks — pencarian tekun & pembuatan awal (spec K-1 s.d. K-3)", () => {
  it("K-1 folder tidak ada + indeks tidak ada -> folder dibuat, indeks dibuat, hasil indeks awal (15 kategori, 5 orang, 0 dokumen)", async () => {
    const idx = (await provider.getIndex()) as IndexLike;
    expect(idx.categories).toEqual(KATEGORI_KANONIS);
    expect(idx.people.length).toBe(5);
    expect(idx.documents).toEqual([]);
    expect(foldersNamed("Arsip Keluarga").length).toBe(1);
    const indeks = filesNamed("indeks.json");
    expect(indeks.length).toBe(1);
    const parsed = JSON.parse(indeks[0].content) as IndexLike;
    expect(parsed.categories).toEqual(KATEGORI_KANONIS);
    expect(parsed.documents).toEqual([]);
  });

  it("K-2 folder sudah ada + indeks valid berisi dokumen -> dibaca apa adanya; isi indeks TIDAK berubah; tidak ada folder/indeks kedua", async () => {
    const root = server.seedFolder("Arsip Keluarga");
    const stored = {
      version: 1, updatedAt: "2026-12-01T00:00:00.000Z",
      categories: KATEGORI_KANONIS,
      people: ["Orang A", "Orang B", "Anak A", "Anak B", "Keluarga Bersama"],
      documents: [DOK_PENANDA],
    };
    const seeded = server.seedFile("indeks.json", JSON.stringify(stored), [root.id]);
    const contentBefore = seeded.content;
    const idx = (await provider.getIndex()) as IndexLike;
    expect(idx.documents.length).toBe(1);
    expect(idx.documents[0].id).toBe("doc-penanda");
    expect(server.files.get(seeded.id)!.content).toBe(contentBefore);
    expect(foldersNamed("Arsip Keluarga").length).toBe(1);
    expect(filesNamed("indeks.json").length).toBe(1);
  });

  it("K-3 folder sudah ada di antara >100 berkas saudara (folder di urutan akhir daftar) -> tetap ditemukan; folder bernama sama tetap 1", async () => {
    // 120 berkas pengisi mendahului folder pada daftar isi root;
    // Drive asli hanya mengembalikan halaman pertama (100) tanpa
    // nextPageToken diikuti / query bertarget.
    for (let i = 1; i <= 120; i++) {
      server.seedFile(`berkas-lain-${String(i).padStart(3, "0")}.bin`, "x", ["root"], "application/octet-stream");
    }
    const root = server.seedFolder("Arsip Keluarga");
    const stored = {
      version: 1, updatedAt: "2026-12-01T00:00:00.000Z",
      categories: [...KATEGORI_KANONIS, "Penanda-K3"],
      people: ["Orang A", "Orang B", "Anak A", "Anak B", "Keluarga Bersama"],
      documents: [DOK_PENANDA],
    };
    server.seedFile("indeks.json", JSON.stringify(stored), [root.id]);
    const idx = (await provider.getIndex()) as IndexLike;
    expect(idx.categories).toContain("Penanda-K3");
    expect(idx.documents.length).toBe(1);
    expect(idx.documents[0].id).toBe("doc-penanda");
    expect(foldersNamed("Arsip Keluarga").length).toBe(1);
    expect(filesNamed("indeks.json").length).toBe(1);
  });
});

describe("C. Perbaikan indeks — pulih-sendiri indeks kosong (spec K-4 s.d. K-7)", () => {
  it("K-4 indeks.json ada, konten kosong \"\" -> getIndex TIDAK melempar; mengembalikan indeks awal; berkas di Drive menjadi JSON awal yang valid", async () => {
    const root = server.seedFolder("Arsip Keluarga");
    const seeded = server.seedFile("indeks.json", "", [root.id]);
    const idx = (await provider.getIndex()) as IndexLike;
    expect(idx.categories).toEqual(KATEGORI_KANONIS);
    expect(idx.people.length).toBe(5);
    expect(idx.documents).toEqual([]);
    const after = server.files.get(seeded.id)!;
    const parsed = JSON.parse(after.content) as IndexLike;
    expect(parsed.categories).toEqual(KATEGORI_KANONIS);
    expect(parsed.people.length).toBe(5);
    expect(parsed.documents).toEqual([]);
  });

  it("K-5 indeks.json ada, konten hanya spasi/newline -> sama seperti K-4", async () => {
    const root = server.seedFolder("Arsip Keluarga");
    const seeded = server.seedFile("indeks.json", "  \n\t\r\n ", [root.id]);
    const idx = (await provider.getIndex()) as IndexLike;
    expect(idx.categories).toEqual(KATEGORI_KANONIS);
    expect(idx.people.length).toBe(5);
    expect(idx.documents).toEqual([]);
    const after = server.files.get(seeded.id)!;
    const parsed = JSON.parse(after.content) as IndexLike;
    expect(parsed.categories).toEqual(KATEGORI_KANONIS);
    expect(parsed.documents).toEqual([]);
  });

  it("K-6 indeks.json ada, konten JSON terpotong (non-kosong, tidak valid) -> melempar Error terlihat; isi berkas TIDAK berubah", async () => {
    const root = server.seedFolder("Arsip Keluarga");
    const rusak = '{"version":1,"categories":["KTP"],"peo';
    const seeded = server.seedFile("indeks.json", rusak, [root.id]);
    await expect(provider.getIndex()).rejects.toThrow(Error);
    expect(server.files.get(seeded.id)!.content).toBe(rusak);
  });

  it("K-7 indeks.json ada, JSON valid tetapi struktur tidak dikenal -> melempar Error terlihat; isi berkas TIDAK berubah", async () => {
    const root = server.seedFolder("Arsip Keluarga");
    const asing = JSON.stringify({ halo: "dunia", angka: 42 });
    const seeded = server.seedFile("indeks.json", asing, [root.id]);
    await expect(provider.getIndex()).rejects.toThrow(Error);
    expect(server.files.get(seeded.id)!.content).toBe(asing);
  });
});

describe("C. Perbaikan indeks — pembuatan berkas atomik (spec K-8, K-9)", () => {
  it("K-8a pembuatan indeks.json = tepat SATU permintaan multipart ke endpoint upload; TIDAK ada POST-metadata + PATCH-media terpisah untuk pembuatan", async () => {
    await provider.getIndex();
    const multipart = server.requests.filter((r) => r.uploadType === "multipart");
    expect(multipart.length).toBe(1);
    expect(multipart[0].url).toContain("/upload/drive/v3/files");
    expect(multipart[0].body).toContain("indeks.json");
    const metaPost = server.requests.filter(
      (r) => r.method === "POST" &&
        r.url.startsWith("https://www.googleapis.com/drive/v3/files") &&
        r.body.includes("indeks.json"),
    );
    expect(metaPost.length).toBe(0);
    const indeks = server.fileByName("indeks.json")!;
    const mediaPatch = server.requests.filter(
      (r) => r.method === "PATCH" && r.uploadType === "media" && r.url.includes(indeks.id),
    );
    expect(mediaPatch.length).toBe(0);
  });

  it("K-8b pembuatan berkas dokumen (saveDocument) = tepat SATU permintaan multipart untuk berkas itu; TIDAK ada POST-metadata + PATCH-media terpisah untuk pembuatan", async () => {
    await provider.getIndex();
    server.requests.length = 0;
    const fileName = "SIM_K8.pdf";
    await provider.saveDocument({
      category: "SIM", person: "Orang A", title: "SIM A", number: "K8-1",
      issuedAt: "2026-01-31", expiresAt: null, fileName, content: "%PDF-K8",
    } as never);
    const docFile = server.fileByName(fileName);
    expect(docFile).toBeDefined();
    const multipartForDoc = server.requests.filter(
      (r) => r.uploadType === "multipart" && r.body.includes(fileName),
    );
    expect(multipartForDoc.length).toBe(1);
    const metaPost = server.requests.filter(
      (r) => r.method === "POST" &&
        r.url.startsWith("https://www.googleapis.com/drive/v3/files") &&
        r.body.includes(fileName),
    );
    expect(metaPost.length).toBe(0);
    const mediaPatch = server.requests.filter(
      (r) => r.method === "PATCH" && r.uploadType === "media" && r.url.includes(docFile!.id),
    );
    expect(mediaPatch.length).toBe(0);
  });

  it("K-9 pembuatan terputus tidak menyisakan berkas hantu: permintaan pembuatan indeks gagal (transport melempar) -> getIndex menolak DAN tidak ada indeks.json sama sekali sesudahnya", async () => {
    // Transport melempar pada permintaan PEMBUATAN berkas: multipart
    // (jalur atomik spec) maupun PATCH media pengisi berkas yang baru
    // dibuat lewat metadata (jalur dua langkah lama). Pada jalur lama
    // berkas metadata 0 byte sudah lahir sebelum lemparan -> hantu.
    const failingFetch = async (input: string | URL, init: RequestInit = {}): Promise<Response> => {
      const url = String(input);
      const method = (init.method ?? "GET").toUpperCase();
      if (url.includes("uploadType=multipart")) {
        throw new Error("transport terputus (simulasi uji K-9)");
      }
      if (method === "PATCH" && url.includes("uploadType=media")) {
        throw new Error("transport terputus (simulasi uji K-9)");
      }
      return server.fetch(input, init);
    };
    const p = makeProvider(failingFetch);
    await expect(p.getIndex()).rejects.toThrow(Error);
    expect(filesNamed("indeks.json").length).toBe(0);
  });
});
