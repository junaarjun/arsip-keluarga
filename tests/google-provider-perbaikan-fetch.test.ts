// Kelompok D — Perbaikan "Failed to fetch" (spec BEKU John:
// tahap-b/spec-diagnosis-fetch.md §2–§3; diagnosis Rio:
// tahap-b/diagnosis-fetch-rio.md, commit ea71203).
//
// TDD MERAH fase 1 (Amandemen A-02): berkas ini ditulis MELAWAN
// implementasi SAAT INI (google-provider.ts belum diubah sama
// sekali) + harness yang sudah diperketat meniru UploadServer
// asli. Kasus penangkap cacat D-1 s.d. D-5 WAJIB MERAH sekarang,
// masing-masing karena cacat yang terbukti:
//   Cacat A — UPLOAD_BASE = https://upload.googleapis.com/upload/
//     drive/v3: host itu tidak melayani CORS (preflight 404 tanpa
//     ACAO -> TypeError "Failed to fetch"). Host benar:
//     https://www.googleapis.com/upload/drive/v3.
//   Cacat B — body multipart uploadNewFile(): bagian isi tanpa
//     header Content-Type -> ditolak UploadServer asli
//     400 "Malformed multipart body." (respons 400 itu pun tanpa
//     ACAO, jadi ganti host saja TIDAK cukup).
//   Kelemahan C — request() membiarkan penolakan fetch (TypeError)
//     lolos mentah: banner hanya "Failed to fetch" telanjang,
//     tanpa konteks langkah + host tujuan (spec §3).
// Penjaga hijau D-6 s.d. D-8 mengunci perilaku yang SUDAH benar
// (jalur baca di www; parser ketat harness menerima body baku dan
// menolak body cacat) — mereka harus hijau dari awal dan tetap
// hijau sesudah perbaikan Gilbert.
//
// Seam (sama dengan kelompok B/C): interface publik
// createGoogleProvider melawan FakeGoogleServer di batas HTTP.
// Method provider tidak di-mock; verifikasi lewat hasil interface
// + keadaan akhir Drive tiruan + catatan permintaan tiruan
// (server.requests, kini termasuk host + path — perluasan (d)).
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

// 15 kategori kanonis — literal design.md §4 (sumber kebenaran
// independen, sama seperti kelompok B/C).
const KATEGORI_KANONIS = [
  "KTP", "KK", "Akta", "Ijazah", "Paspor", "SIM", "STNK", "BPJS",
  "Asuransi", "Sertifikat", "Piagam", "Lainnya", "Buku Nikah", "KIA", "NPWP",
];
const ORANG_AWAL = ["Orang A", "Orang B", "Anak A", "Anak B", "Keluarga Bersama"];

function seedIndeksValid(extra: Record<string, unknown> = {}) {
  const root = server.seedFolder("Arsip Keluarga");
  const stored = {
    version: 1,
    updatedAt: "2026-12-01T00:00:00.000Z",
    categories: KATEGORI_KANONIS,
    people: ORANG_AWAL,
    documents: [],
    ...extra,
  };
  const seeded = server.seedFile("indeks.json", JSON.stringify(stored), [root.id]);
  return { root, seeded };
}

interface IndexLike {
  categories: string[];
  people: string[];
  documents: Array<Record<string, unknown>>;
}

describe("D. Perbaikan fetch — host tujuan upload (cacat A)", () => {
  it("D-1 pembuatan berkas (getIndex di Drive kosong -> uploadNewFile indeks.json) mengirim POST multipart ke host www.googleapis.com, BUKAN upload.googleapis.com", async () => {
    // Host diisolasi dari hasil operasi: penolakan apa pun ditangkap
    // dulu, lalu host pada catatan permintaan ditegaskan. Dengan
    // begitu kegagalan kasus ini menunjuk HOST-nya, bukan bercampur
    // dengan cacat B (keberhasilan isi ditegaskan D-2/D-4).
    let caught: unknown = null;
    try {
      await provider.getIndex();
    } catch (err) {
      caught = err;
    }
    void caught;
    const uploads = server.requests.filter((r) => r.uploadType === "multipart");
    expect(uploads.length).toBeGreaterThanOrEqual(1);
    expect(uploads[0].method).toBe("POST");
    expect(uploads[0].path).toBe("/upload/drive/v3/files");
    expect(uploads.map((u) => u.host)).not.toContain("upload.googleapis.com");
    for (const u of uploads) {
      expect(u.host).toBe("www.googleapis.com");
    }
  });

  it("D-3 updateFileContent (PATCH uploadType=media) juga menuju host www.googleapis.com, BUKAN upload.googleapis.com", async () => {
    // Jalur publik yang mencapai updateFileContent TANPA lebih dulu
    // melewati uploadNewFile: writeIndex dengan 5 cadangan sudah
    // ada -> cadangan tertua DITIMPA via updateFileContent, indeks
    // DITIMPA via updateFileContent. Keduanya PATCH media murni,
    // jadi kasus ini mengisolasi host PATCH dari cacat multipart.
    const { root } = seedIndeksValid();
    for (let i = 1; i <= 5; i++) {
      server.seedFile(
        `indeks-backup-2026-01-0${i}T00-00-00-000Z-${i}.json`,
        "{}",
        [root.id],
      );
    }
    server.requests.length = 0;
    const cats = (await provider.addCategory("Kategori Penanda D3" as never)) as string[];
    expect(cats).toContain("Kategori Penanda D3");
    const mediaPatches = server.requests.filter(
      (r) => r.method === "PATCH" && r.uploadType === "media",
    );
    expect(mediaPatches.length).toBeGreaterThanOrEqual(1);
    expect(mediaPatches.map((u) => u.host)).not.toContain("upload.googleapis.com");
    for (const u of mediaPatches) {
      expect(u.host).toBe("www.googleapis.com");
      expect(u.path).toMatch(/^\/upload\/drive\/v3\/files\//);
    }
  });
});

describe("D. Perbaikan fetch — body multipart diterima UploadServer (cacat B)", () => {
  it("D-2 body multipart provider DITERIMA parser ketat harness: saveDocument menciptakan berkas dengan isi + mimeType utuh", async () => {
    seedIndeksValid();
    const saved = (await provider.saveDocument({
      category: "SIM", person: "Orang A", title: "SIM D2", number: "D2-1",
      issuedAt: "2026-01-31", expiresAt: null,
      fileName: "SIM_D2.pdf", content: "%PDF-D2-isi-utuh",
    } as never)) as { fileId: string };
    const docFile = server.fileByName("SIM_D2.pdf");
    expect(docFile).toBeDefined();
    expect(docFile!.id).toBe(saved.fileId);
    expect(docFile!.content).toBe("%PDF-D2-isi-utuh");
    expect(docFile!.mimeType).toBe("application/pdf");
  });

  it("D-4 pulih-sendiri kasus Jun ujung-ke-ujung di harness ketat: indeks 0 byte -> loadIndex menulis cadangan + indeks awal dan BERHASIL memuat", async () => {
    const root = server.seedFolder("Arsip Keluarga");
    const seeded = server.seedFile("indeks.json", "", [root.id]);
    const idx = (await provider.getIndex()) as IndexLike;
    expect(idx.categories).toEqual(KATEGORI_KANONIS);
    expect(idx.people.length).toBe(5);
    expect(idx.documents).toEqual([]);
    // Berkas indeks kini JSON awal yang valid (ditulis via
    // updateFileContent sesudah cadangan berhasil dibuat).
    const after = server.files.get(seeded.id)!;
    const parsed = JSON.parse(after.content) as IndexLike;
    expect(parsed.categories).toEqual(KATEGORI_KANONIS);
    expect(parsed.documents).toEqual([]);
    // Cadangan dari konten sebelumnya (kosong) benar-benar tercipta
    // lewat jalur upload multipart — langkah yang di lapangan
    // melempar "Failed to fetch".
    const backups = [...server.files.values()].filter((f) =>
      /^indeks-backup-.+\.json$/.test(f.name),
    );
    expect(backups.length).toBe(1);
    expect(backups[0].parents).toContain(root.id);
  });
});

describe("D. Perbaikan fetch — konteks error transport (kelemahan C, spec §3)", () => {
  it("D-5 penolakan fetch di lapisan transport (TypeError) menghasilkan Error yang menyebut langkah operasi + host tujuan, dan TIDAK memuat token/authorization apa pun", async () => {
    const throwingFetch = async (): Promise<Response> => {
      throw new TypeError("Failed to fetch");
    };
    const p = makeProvider(throwingFetch);
    let caught: unknown = null;
    try {
      await p.getIndex();
    } catch (err) {
      caught = err;
    }
    expect(caught).toBeInstanceOf(Error);
    const msg = (caught as Error).message;
    // Bukan lagi "Failed to fetch" telanjang:
    expect(msg).not.toBe("Failed to fetch");
    // Host tujuan request pertama jalur muat (listChildren Drive):
    expect(msg).toContain("www.googleapis.com");
    // Konteks langkah/operasi — kata kerja/objek langkah muat dalam
    // bentuk apa pun yang wajar (permintaan/metode/jalur/indeks):
    expect(msg).toMatch(/indeks|muat|permintaan|request|GET|list|daftar|drive|files/i);
    // Tanpa kredensial dalam bentuk apa pun:
    expect(msg).not.toContain(TOKEN);
    expect(msg.toLowerCase()).not.toContain("bearer");
    expect(msg.toLowerCase()).not.toContain("authorization");
  });
});

describe("D. Penjaga hijau — perilaku yang sudah benar terkunci", () => {
  it("D-6 jalur BACA tetap ke www.googleapis.com: getIndex atas indeks valid berhasil dan TIDAK ada satu pun request ke upload.googleapis.com", async () => {
    seedIndeksValid({
      documents: [
        {
          id: "doc-penanda-d6", category: "SIM", person: "Orang A",
          title: "SIM Penanda D6", number: "D6-1", issuedAt: "2025-01-10",
          expiresAt: null, fileId: "file-penanda-d6",
          fileName: "SIM_Penanda_D6.pdf", history: [],
          createdBy: "Orang A", updatedAt: "2026-12-01T00:00:00.000Z",
        },
      ],
    });
    const idx = (await provider.getIndex()) as IndexLike;
    expect(idx.documents.length).toBe(1);
    expect(idx.documents[0].id).toBe("doc-penanda-d6");
    expect(server.requests.length).toBeGreaterThan(0);
    expect(server.requests.map((r) => r.host)).not.toContain("upload.googleapis.com");
    for (const r of server.requests) {
      expect(r.host).toBe("www.googleapis.com");
    }
  });

  it("D-7 harness ketat MENERIMA body multipart baku (header Content-Type pada bagian isi): berkas tercipta dengan isi + mimeType utuh", async () => {
    const boundary = "UjiBoundaryD7";
    const metadata = JSON.stringify({
      name: "langsung-d7.txt", mimeType: "text/plain", parents: ["root"],
    });
    const body =
      `--${boundary}\r\n` +
      `Content-Type: application/json; charset=UTF-8\r\n\r\n` +
      `${metadata}\r\n` +
      `--${boundary}\r\n` +
      `Content-Type: text/plain\r\n\r\n` +
      `isi-langsung-d7-utuh\r\n` +
      `--${boundary}--`;
    const res = await server.fetch(
      "https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart",
      {
        method: "POST",
        headers: { "Content-Type": `multipart/related; boundary=${boundary}` },
        body,
      },
    );
    expect(res.status).toBe(200);
    const file = server.fileByName("langsung-d7.txt");
    expect(file).toBeDefined();
    expect(file!.content).toBe("isi-langsung-d7-utuh");
    expect(file!.mimeType).toBe("text/plain");
  });

  it("D-8 harness ketat MENOLAK body multipart cacat (bagian isi tanpa header Content-Type) dengan 400 'Malformed multipart body.' dan TIDAK menciptakan berkas", async () => {
    const boundary = "UjiBoundaryD8";
    const metadata = JSON.stringify({
      name: "langsung-d8.txt", mimeType: "text/plain", parents: ["root"],
    });
    // Bentuk PERSIS konstruksi provider saat ini: bagian isi
    // langsung mengikuti garis boundary tanpa header bagian.
    const body =
      `--${boundary}\r\n` +
      `Content-Type: application/json; charset=UTF-8\r\n\r\n` +
      `${metadata}\r\n` +
      `--${boundary}\r\n` +
      `isi-tanpa-header\r\n` +
      `--${boundary}--`;
    const res = await server.fetch(
      "https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart",
      {
        method: "POST",
        headers: { "Content-Type": `multipart/related; boundary=${boundary}` },
        body,
      },
    );
    expect(res.status).toBe(400);
    expect(await res.text()).toContain("Malformed multipart body");
    expect(server.fileByName("langsung-d8.txt")).toBeUndefined();
  });
});
