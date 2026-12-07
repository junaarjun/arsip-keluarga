/* Arsip Keluarga — google-provider.ts
 * GoogleProvider Tahap B: implementasi interface beku ArsipProvider
 * berbicara HTTP ke Drive v3 + Calendar v3 lewat transport yang
 * DISUNTIKKAN (fetchFn + getAccessToken) — seam tes Rio
 * (tahap-b/rencana-uji-tahap-b.md §5).
 *
 * Keamanan (Satria tahap-b §1.6):
 * - Token HANYA dari getAccessToken() yang disuntikkan, per panggilan;
 *   token tidak pernah disimpan di localStorage/sessionStorage atau
 *   penyimpanan apa pun (M-01: token hanya memori, milik pemanggil).
 * - Tidak ada kredensial/secret apa pun di berkas ini.
 * - indeks.json korup = Error terlihat, BUKAN fallback diam ke seed
 *   (F-08).
 *
 * Perilaku mengikuti design.md §3/§4/§6 + header vendor/google-provider.js:
 * folder dibuat malas, cadangan indeks rotasi <= 5 sebelum timpa,
 * event Calendar H-30 & H-7 di kalender pengingat khusus.
 */
import type {
  ArsipDocument,
  ArsipIndex,
  ArsipProvider,
  AlbumPhoto,
  AlbumTree,
} from "./arsip-data";

export interface GoogleProviderDeps {
  fetchFn: typeof fetch;
  getAccessToken: () => Promise<string | null> | string | null;
  /**
   * Dipanggil saat API Google menjawab 401/403 (M-04): pemilik token
   * (sumber token GIS) membuang token memori pada titik ini. Provider
   * sendiri tetap melempar Error terlihat — berhenti, bukan retry.
   */
  onAuthError?: () => void;
  /**
   * Penyegaran senyap (Amandemen A-03): pada respons 401/403, bila
   * deps ini ada, provider memanggilnya TEPAT SATU kali sebelum
   * jatuh ke jalur M-04. Mengembalikan true -> request asal diulang
   * TEPAT satu kali dengan token baru dari getAccessToken();
   * onAuthError TIDAK dipanggil pada jalur itu. false/melempar,
   * atau pengulangan juga 401/403 -> jalur M-04 persis seperti
   * tanpa deps ini. Tanpa deps ini: perilaku M-04 lama persis.
   * Pengkabelan produksi (arsip-data.ts):
   *   refreshSilently: () => googleTokenSource.trySilentConnect("drive")
   */
  refreshSilently?: () => Promise<boolean>;
  rootFolderName?: string;
  reminderCalendarName?: string;
  now?: () => Date;
}

type DocInput = Partial<ArsipDocument> & {
  content?: unknown;
  calendarEventIds?: string[];
};

const DRIVE_BASE = "https://www.googleapis.com/drive/v3";
// Cacat A (perbaikan fetch fase 1, diagnosis Rio): host
// upload.googleapis.com TIDAK melayani CORS untuk endpoint ini
// (preflight OPTIONS 404 tanpa Access-Control-Allow-Origin ->
// fetch() menolak TypeError "Failed to fetch" sebelum request
// terkirim). Host www.googleapis.com melayani preflight + respons
// ber-ACAO untuk jalur upload yang sama, jadi UPLOAD_BASE memakai
// host yang sama dengan DRIVE_BASE.
const UPLOAD_BASE = "https://www.googleapis.com/upload/drive/v3";
const CALENDAR_BASE = "https://www.googleapis.com/calendar/v3";
const FOLDER_MIME = "application/vnd.google-apps.folder";
const INDEX_FILE_NAME = "indeks.json";
const ALBUM_INDEX_FILE_NAME = "album-indeks.json";
const MAX_INDEX_BACKUPS = 5;

const CANONICAL_CATEGORIES = [
  "KTP", "KK", "Akta", "Ijazah", "Paspor", "SIM", "STNK", "BPJS",
  "Asuransi", "Sertifikat", "Piagam", "Lainnya", "Buku Nikah", "KIA", "NPWP",
];
const INITIAL_PEOPLE = [
  "Orang A", "Orang B", "Anak A", "Anak B", "Keluarga Bersama",
];

interface DriveMeta {
  id: string;
  name: string;
  mimeType: string;
  parents?: string[];
  createdTime?: string;
}

export function createGoogleProvider(deps: GoogleProviderDeps): ArsipProvider {
  const fetchFn = deps.fetchFn;
  const rootFolderName = deps.rootFolderName ?? "Arsip Keluarga";
  const reminderCalendarName =
    deps.reminderCalendarName ?? "Arsip Keluarga — Pengingat";
  const now = deps.now ?? (() => new Date());
  let seq = 0;

  const nowIso = () => now().toISOString();
  const clone = <T,>(v: T): T => JSON.parse(JSON.stringify(v)) as T;

  /* ---------- transport & otorisasi ---------- */

  async function request(
    url: string,
    init: RequestInit = {},
    step?: string,
    isAuthRetry = false,
  ): Promise<Response> {
    const token = await deps.getAccessToken();
    if (!token) {
      throw new Error(
        "Token akses Google tidak tersedia — hubungkan ulang akun Google keluarga.",
      );
    }
    const headers = new Headers(init.headers ?? {});
    headers.set("Authorization", `Bearer ${token}`);
    let res: Response;
    try {
      res = await fetchFn(url, { ...init, headers });
    } catch (err) {
      // Kelemahan C (perbaikan fetch fase 1, spec diagnosis §3):
      // penolakan di lapisan fetch (TypeError "Failed to fetch"
      // dari CORS/jaringan) TIDAK boleh naik telanjang — bungkus
      // dengan konteks langkah operasi + method + host/path tujuan
      // supaya banner berikutnya terbaca. Pesan ini TIDAK PERNAH
      // memuat nilai token, header otorisasi, atau isi sensitif:
      // yang disebut hanya langkah, method, host, path, dan pesan
      // penolakan fetch itu sendiri; nilai token yang mungkin
      // muncul pada pesan asal tetap disaring keluar di bawah.
      // Jalur respons HTTP (401/403 M-04 dan error berstatus di
      // bawah) TIDAK melewati cabang ini dan tidak berubah.
      const method = (init.method ?? "GET").toUpperCase();
      let hostPath = url.split("?")[0];
      try {
        const u = new URL(url);
        hostPath = `${u.hostname}${u.pathname}`;
      } catch { /* URL tak terurai: pakai bentuk tanpa query */ }
      const rawMsg = err instanceof Error ? err.message : String(err);
      const safeMsg = rawMsg.split(token).join("[disaring]");
      const langkah = step ?? "permintaan Google";
      throw new Error(
        `Gagal memuat data Google pada langkah ${langkah}: ${method} ${hostPath} — lapisan fetch menolak (${safeMsg}). Periksa koneksi, lalu coba lagi.`,
      );
    }
    if (res.status === 401 || res.status === 403) {
      // A-03 (di atas M-04): bila penyegaran senyap dikabelkan dan
      // percobaan ini belum pernah menyegarkan, coba TEPAT SATU
      // penyegaran. Berhasil -> ulangi request asal TEPAT satu kali
      // (token diambil ulang dari getAccessToken() di awal request
      // pengulangan); bendera isAuthRetry menjamin pengulangan
      // TIDAK memicu penyegaran kedua — anti-loop terstruktur,
      // tidak ada request ketiga dalam satu pemanggilan ini.
      if (!isAuthRetry && deps.refreshSilently) {
        let refreshed = false;
        try {
          refreshed = await deps.refreshSilently();
        } catch {
          refreshed = false;
        }
        if (refreshed) {
          return request(url, init, step, true);
        }
      }
      // M-04: token ditolak Google -> pemilik token membuangnya dari
      // memori, lalu operasi BERHENTI dengan Error terlihat. Tidak
      // ada retry diam-diam dan tidak ada fallback ke data lokal.
      deps.onAuthError?.();
      throw new Error(
        `Sesi Google ditolak (${res.status}) — token dibuang; hubungkan ulang akun Google keluarga untuk melanjutkan.`,
      );
    }
    if (!res.ok) {
      let detail = "";
      try {
        detail = (await res.text()).slice(0, 200);
      } catch { /* abaikan */ }
      throw new Error(
        `Permintaan Google API gagal (${res.status}) ${url.split("?")[0]} ${detail}`.trim(),
      );
    }
    return res;
  }

  async function requestJson<T>(
    url: string,
    init: RequestInit = {},
    step?: string,
  ): Promise<T> {
    const res = await request(url, init, step);
    return (await res.json()) as T;
  }

  /* ---------- primitif Drive ---------- */

  async function listChildren(parentId: string): Promise<DriveMeta[]> {
    const q = `'${parentId}' in parents and trashed=false`;
    // Pencarian tekun (perbaikan indeks K-3): minta halaman sebesar
    // yang wajar (1000 = maks Drive) DAN ikuti nextPageToken sampai
    // habis — findChild tidak boleh melewatkan berkas/folder yang
    // sudah ada hanya karena ia berada di luar halaman pertama.
    const all: DriveMeta[] = [];
    let pageToken: string | undefined;
    do {
      const fields = "files(id,name,mimeType,parents,createdTime),nextPageToken";
      let url =
        `${DRIVE_BASE}/files?q=${encodeURIComponent(q)}` +
        `&fields=${encodeURIComponent(fields)}&pageSize=1000`;
      if (pageToken) url += `&pageToken=${encodeURIComponent(pageToken)}`;
      const data = await requestJson<{
        files?: DriveMeta[];
        nextPageToken?: string;
      }>(url, {}, "listChildren (memuat daftar isi folder Drive)");
      all.push(...(data.files ?? []));
      pageToken = data.nextPageToken;
    } while (pageToken);
    return all;
  }

  async function findChild(
    name: string,
    parentId: string,
    folderOnly = false,
  ): Promise<DriveMeta | undefined> {
    const children = await listChildren(parentId);
    return children.find(
      (f) => f.name === name && (!folderOnly || f.mimeType === FOLDER_MIME),
    );
  }

  async function createFolder(name: string, parentId: string): Promise<DriveMeta> {
    return requestJson<DriveMeta>(`${DRIVE_BASE}/files`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name,
        mimeType: FOLDER_MIME,
        parents: [parentId],
      }),
    }, "createFolder (membuat folder Drive)");
  }

  async function ensureRootFolder(): Promise<DriveMeta> {
    const found = await findChild(rootFolderName, "root", true);
    if (found) return found;
    return createFolder(rootFolderName, "root");
  }

  async function ensureFolder(
    name: string,
    parentId: string,
  ): Promise<DriveMeta> {
    const found = await findChild(name, parentId, true);
    if (found) return found;
    return createFolder(name, parentId);
  }

  /** Telusur folder dari folder induk; buat malas bila belum ada. */
  async function ensureFolderPath(segments: string[]): Promise<DriveMeta> {
    let current = await ensureRootFolder();
    for (const seg of segments) {
      current = await ensureFolder(seg, current.id);
    }
    return current;
  }

  /** Telusur folder baca-saja (tanpa membuat); undefined bila tak ada. */
  async function findFolderPath(
    segments: string[],
  ): Promise<DriveMeta | undefined> {
    let current = await findChild(rootFolderName, "root", true);
    if (!current) return undefined;
    for (const seg of segments) {
      current = await findChild(seg, current.id, true);
      if (!current) return undefined;
    }
    return current;
  }

  function mimeForName(name: string): string {
    const lower = name.toLowerCase();
    if (lower.endsWith(".pdf")) return "application/pdf";
    if (lower.endsWith(".jpg") || lower.endsWith(".jpeg")) return "image/jpeg";
    if (lower.endsWith(".png")) return "image/png";
    if (lower.endsWith(".json")) return "application/json";
    return "application/octet-stream";
  }

  async function uploadNewFile(
    name: string,
    parentId: string,
    content: string,
    mimeType = mimeForName(name),
  ): Promise<DriveMeta> {
    // Pembuatan ATOMIK (perbaikan indeks K-8/K-9): metadata + isi
    // dalam SATU permintaan POST uploadType=multipart ke endpoint
    // upload — tidak ada lagi POST metadata (berkas lahir 0 byte)
    // diikuti PATCH media yang bila terputus menyisakan berkas
    // hantu. Body dibangun sebagai STRING (kontrak harness Rio:
    // parser multipart FakeGoogleServer hanya mendukung body
    // string).
    // Cacat B (perbaikan fetch fase 1, rumusan Satria Catatan-1):
    // konstruksi multipart/related BAKU — SETIAP bagian membawa
    // baris header Content-Type-nya sendiri diikuti baris kosong:
    // bagian metadata "application/json; charset=UTF-8", bagian isi
    // mimeType berkas. Konstruksi lama (bagian isi tanpa header)
    // ditolak UploadServer asli 400 "Malformed multipart body.";
    // parser harness kini ketat meniru penolakan itu.
    const boundary = "ArsipKeluargaBoundary7MA4YWxkTrZu0gW";
    const metadata = JSON.stringify({ name, mimeType, parents: [parentId] });
    const body =
      `--${boundary}\r\n` +
      `Content-Type: application/json; charset=UTF-8\r\n\r\n` +
      `${metadata}\r\n` +
      `--${boundary}\r\n` +
      `Content-Type: ${mimeType}\r\n\r\n` +
      `${content}\r\n` +
      `--${boundary}--`;
    return requestJson<DriveMeta>(`${UPLOAD_BASE}/files?uploadType=multipart`, {
      method: "POST",
      headers: { "Content-Type": `multipart/related; boundary=${boundary}` },
      body,
    }, "uploadNewFile (mengunggah berkas baru ke Drive)");
  }

  async function updateFileContent(fileId: string, content: string): Promise<void> {
    await request(`${UPLOAD_BASE}/files/${encodeURIComponent(fileId)}?uploadType=media`, {
      method: "PATCH",
      body: content,
    }, "updateFileContent (menulis isi berkas Drive)");
  }

  async function downloadFile(fileId: string): Promise<string> {
    const res = await request(
      `${DRIVE_BASE}/files/${encodeURIComponent(fileId)}?alt=media`,
      {},
      "downloadFile (mengunduh isi berkas Drive)",
    );
    return res.text();
  }

  async function moveFile(
    fileId: string,
    addParent: string,
    removeParent: string,
  ): Promise<void> {
    const qs = `addParents=${encodeURIComponent(addParent)}&removeParents=${encodeURIComponent(removeParent)}`;
    await request(`${DRIVE_BASE}/files/${encodeURIComponent(fileId)}?${qs}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: "{}",
    }, "moveFile (memindahkan berkas Drive)");
  }

  /* ---------- indeks.json (design.md §4) ---------- */

  function initialIndex(): ArsipIndex {
    return {
      version: 1,
      updatedAt: nowIso(),
      categories: [...CANONICAL_CATEGORIES],
      people: [...INITIAL_PEOPLE],
      documents: [],
    };
  }

  async function writeIndex(index: ArsipIndex): Promise<void> {
    const root = await ensureRootFolder();
    const existing = await findChild(INDEX_FILE_NAME, root.id);
    const payload = JSON.stringify(
      { ...index, updatedAt: nowIso() },
      null,
      2,
    );
    if (existing) {
      // Cadangan SEBELUM timpa + rotasi <= 5 (design.md §4).
      // Rotasi berbentuk cincin: bila 5 cadangan sudah ada, cadangan
      // tertua DITIMPA isinya + diganti namanya menjadi cadangan
      // terbaru — himpunan yang tersimpan selalu 5 cadangan terakhir,
      // tanpa perlu menghapus file.
      const previous = await downloadFile(existing.id);
      seq += 1;
      const stamp = nowIso().replace(/[:.]/g, "-");
      const backupName = `indeks-backup-${stamp}-${seq}.json`;
      const backups = (await listChildren(root.id))
        .filter((f) => /^indeks-backup-.+\.json$/.test(f.name))
        // Nama memuat cap waktu ISO + nomor urut: urut nama = urut umur.
        .sort((a, b) => a.name.localeCompare(b.name));
      if (backups.length >= MAX_INDEX_BACKUPS) {
        const oldest = backups[0];
        await updateFileContent(oldest.id, previous);
        await request(
          `${DRIVE_BASE}/files/${encodeURIComponent(oldest.id)}`,
          {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ name: backupName }),
          },
          "writeIndex (mengganti nama cadangan indeks)",
        );
      } else {
        await uploadNewFile(backupName, root.id, previous, "application/json");
      }
      await updateFileContent(existing.id, payload);
    } else {
      await uploadNewFile(INDEX_FILE_NAME, root.id, payload, "application/json");
    }
  }

  async function loadIndex(): Promise<ArsipIndex> {
    const root = await ensureRootFolder();
    const file = await findChild(INDEX_FILE_NAME, root.id);
    if (!file) {
      const fresh = initialIndex();
      await writeIndex(fresh);
      return clone(fresh);
    }
    const raw = await downloadFile(file.id);
    if (raw.trim() === "") {
      // Pulih-sendiri (perbaikan indeks K-4/K-5): konten kosong /
      // hanya spasi = belum terinisialisasi (sisa pembuatan dua
      // langkah lama yang terputus), BUKAN korup. Tulis indeks awal
      // lewat jalur tulis yang ada lalu kembalikan indeks awal itu.
      // Konten non-kosong yang rusak tetap melempar F-08 di bawah
      // dan tidak pernah ditimpa.
      const fresh = initialIndex();
      await writeIndex(fresh);
      return clone(fresh);
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch {
      // F-08: indeks korup = error terlihat, bukan fallback diam.
      throw new Error(
        "indeks.json di Drive korup (bukan JSON valid) — indeks tidak dimuat.",
      );
    }
    if (
      !parsed ||
      typeof parsed !== "object" ||
      !Array.isArray((parsed as ArsipIndex).categories) ||
      !Array.isArray((parsed as ArsipIndex).people) ||
      !Array.isArray((parsed as ArsipIndex).documents)
    ) {
      throw new Error(
        "indeks.json di Drive korup (struktur tidak dikenal) — indeks tidak dimuat.",
      );
    }
    return clone(parsed as ArsipIndex);
  }

  /* ---------- Calendar pengingat (design.md §6) ---------- */

  function shiftDate(isoDate: string, days: number): string {
    const [y, m, d] = isoDate.slice(0, 10).split("-").map(Number);
    const dt = new Date(Date.UTC(y, m - 1, d + days));
    return dt.toISOString().slice(0, 10);
  }

  async function findReminderCalendarId(
    createIfMissing: boolean,
  ): Promise<string | null> {
    const data = await requestJson<{
      items?: Array<{ id: string; summary: string }>;
    }>(`${CALENDAR_BASE}/users/me/calendarList`, {}, "findReminderCalendarId (memuat daftar kalender)");
    const found = (data.items ?? []).find(
      (c) => c.summary === reminderCalendarName,
    );
    if (found) return found.id;
    if (!createIfMissing) return null;
    const created = await requestJson<{ id: string }>(`${CALENDAR_BASE}/calendars`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ summary: reminderCalendarName }),
    }, "findReminderCalendarId (membuat kalender pengingat)");
    return created.id;
  }

  async function createReminderEvents(doc: ArsipDocument): Promise<string[]> {
    if (!doc.expiresAt) return [];
    const calId = await findReminderCalendarId(true);
    if (!calId) return [];
    const ids: string[] = [];
    for (const daysBefore of [30, 7]) {
      const date = shiftDate(doc.expiresAt, -daysBefore);
      const ev = await requestJson<{ id: string }>(
        `${CALENDAR_BASE}/calendars/${encodeURIComponent(calId)}/events`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            summary: `Pengingat masa berlaku: ${doc.title}`,
            description: `doc:${doc.id} H-${daysBefore} sebelum masa berlaku berakhir (${doc.expiresAt}).`,
            start: { date },
            end: { date: shiftDate(date, 1) },
          }),
        },
        "createReminderEvents (membuat event pengingat)",
      );
      ids.push(ev.id);
    }
    return ids;
  }

  async function deleteReminderEvents(doc: ArsipDocument): Promise<void> {
    const calId = await findReminderCalendarId(false);
    if (!calId) return;
    const data = await requestJson<{
      items?: Array<{ id: string; description?: string }>;
    }>(`${CALENDAR_BASE}/calendars/${encodeURIComponent(calId)}/events`, {}, "deleteReminderEvents (memuat daftar event pengingat)");
    const stored = new Set(
      ((doc as DocInput).calendarEventIds ?? []) as string[],
    );
    for (const ev of data.items ?? []) {
      const belongs =
        stored.has(ev.id) ||
        (typeof ev.description === "string" &&
          ev.description.startsWith(`doc:${doc.id} `));
      if (belongs) {
        // DELETE Calendar menjawab 204 No Content saat sukses;
        // request() hanya melempar untuk status non-2xx, jadi 204
        // lolos sebagai sukses tanpa penanganan khusus.
        await request(
          `${CALENDAR_BASE}/calendars/${encodeURIComponent(calId)}/events/${encodeURIComponent(ev.id)}`,
          { method: "DELETE" },
          "deleteReminderEvents (menghapus event pengingat)",
        );
      }
    }
  }

  /* ---------- method interface ---------- */

  async function getIndex(): Promise<ArsipIndex> {
    return loadIndex();
  }

  async function getDocument(id: string): Promise<ArsipDocument | null> {
    const index = await loadIndex();
    const found = index.documents.find((d) => d.id === id);
    return found ? clone(found) : null;
  }

  async function saveDocument(docInput: Partial<ArsipDocument>): Promise<ArsipDocument> {
    const input = docInput as DocInput;
    const index = await loadIndex();
    seq += 1;
    const id = input.id ?? `doc-${now().getTime()}-${seq}`;
    const category = String(input.category ?? "Lainnya");
    const person = String(input.person ?? "");
    const folder = await ensureFolderPath(["Dokumen", category, person]);
    const fileName = String(
      input.fileName ?? `${input.title ?? "dokumen"}.pdf`,
    );
    const content =
      input.content == null
        ? ""
        : typeof input.content === "string"
          ? input.content
          : String(input.content);
    const uploaded = await uploadNewFile(fileName, folder.id, content);
    const entry: ArsipDocument & { calendarEventIds: string[] } = {
      id,
      category,
      person,
      title: String(input.title ?? ""),
      number: String(input.number ?? ""),
      issuedAt: input.issuedAt ?? null,
      expiresAt: input.expiresAt ?? null,
      fileId: uploaded.id,
      fileName,
      history: Array.isArray(input.history) ? clone(input.history) : [],
      createdBy: String(input.createdBy ?? person),
      updatedAt: nowIso(),
      calendarEventIds: [],
    };
    entry.calendarEventIds = await createReminderEvents(entry);
    index.documents.push(entry);
    await writeIndex(index);
    return clone(entry);
  }

  async function updateDocument(
    id: string,
    changes: Partial<ArsipDocument>,
  ): Promise<ArsipDocument | null> {
    const patch = changes as DocInput;
    const index = await loadIndex();
    const pos = index.documents.findIndex((d) => d.id === id);
    if (pos === -1) return null;
    const old = index.documents[pos] as ArsipDocument & {
      calendarEventIds?: string[];
    };
    const category = String(patch.category ?? old.category);
    const person = String(patch.person ?? old.person);
    const folder = await ensureFolderPath(["Dokumen", category, person]);

    let fileId = old.fileId;
    let fileName = String(patch.fileName ?? old.fileName);
    const hasNewFile = patch.content !== undefined || patch.fileName !== undefined;
    if (hasNewFile) {
      const content =
        patch.content == null
          ? ""
          : typeof patch.content === "string"
            ? patch.content
            : String(patch.content);
      const uploaded = await uploadNewFile(fileName, folder.id, content);
      fileId = uploaded.id;
      // Versi lama pindah ke Riwayat/ (design.md §6).
      const riwayat = await ensureFolder("Riwayat", folder.id);
      await moveFile(old.fileId, riwayat.id, folder.id);
    }

    const updated: ArsipDocument & { calendarEventIds: string[] } = {
      ...old,
      ...patch,
      id: old.id,
      category,
      person,
      fileId,
      fileName,
      history: [
        ...(Array.isArray(old.history) ? old.history : []),
        ...(hasNewFile
          ? [{ fileId: old.fileId, expiresAt: old.expiresAt ?? null }]
          : []),
      ],
      updatedAt: nowIso(),
      calendarEventIds: [],
    };
    delete (updated as DocInput).content;
    await deleteReminderEvents(old as ArsipDocument);
    updated.calendarEventIds = await createReminderEvents(updated);
    index.documents[pos] = updated;
    await writeIndex(index);
    return clone(updated);
  }

  async function addCategory(name: string): Promise<string[]> {
    const index = await loadIndex();
    const trimmed = String(name ?? "").trim();
    if (trimmed && !index.categories.includes(trimmed)) {
      index.categories.push(trimmed);
      await writeIndex(index); // folder dibuat malas saat pertama dipakai
    }
    return [...index.categories];
  }

  async function addPerson(name: string): Promise<string[]> {
    const index = await loadIndex();
    const trimmed = String(name ?? "").trim();
    if (trimmed && !index.people.includes(trimmed)) {
      index.people.push(trimmed);
      await writeIndex(index);
    }
    return [...index.people];
  }

  async function getAlbumTree(): Promise<AlbumTree> {
    const album = await findFolderPath(["Album"]);
    if (!album) return { children: [] };
    const childFolders = (await listChildren(album.id))
      .filter((f) => f.mimeType === FOLDER_MIME)
      .sort((a, b) => a.name.localeCompare(b.name));
    const children = [];
    for (const child of childFolders) {
      const yearFolders = (await listChildren(child.id))
        .filter((f) => f.mimeType === FOLDER_MIME)
        .sort((a, b) => a.name.localeCompare(b.name));
      const years = [];
      for (const yearFolder of yearFolders) {
        const monthFolders = (await listChildren(yearFolder.id))
          .filter((f) => f.mimeType === FOLDER_MIME)
          .sort((a, b) => Number(a.name) - Number(b.name));
        const months = [];
        for (const monthFolder of monthFolders) {
          const files = (await listChildren(monthFolder.id)).filter(
            (f) => f.mimeType !== FOLDER_MIME,
          );
          months.push({ month: Number(monthFolder.name), count: files.length });
        }
        years.push({ year: Number(yearFolder.name), months });
      }
      children.push({ name: child.name, years });
    }
    return { children };
  }

  async function getAlbumPhotos(
    child: string,
    year: number,
    month: number,
  ): Promise<AlbumPhoto[]> {
    const folder = await findFolderPath([
      "Album",
      String(child),
      String(year),
      String(month),
    ]);
    if (!folder) return [];
    const files = (await listChildren(folder.id)).filter(
      (f) => f.mimeType !== FOLDER_MIME,
    );
    return files.map((f) => ({
      id: f.id,
      name: f.name,
      hash: "",
      child: String(child),
      year: Number(year),
      month: Number(month),
    }));
  }

  async function checkAlbumDuplicate(hash: string): Promise<boolean> {
    if (!hash) return false;
    const root = await findChild(rootFolderName, "root", true);
    if (!root) return false;
    const file = await findChild(ALBUM_INDEX_FILE_NAME, root.id);
    if (!file) return false;
    const raw = await downloadFile(file.id);
    const parsed: unknown = JSON.parse(raw);
    const entries: Array<{ hash?: string }> = Array.isArray(parsed)
      ? (parsed as Array<{ hash?: string }>)
      : [];
    return entries.some((e) => e.hash === hash);
  }

  async function saveAlbumPhoto(
    photo: Partial<AlbumPhoto>,
  ): Promise<AlbumPhoto> {
    const child = String(photo.child ?? "");
    const year = Number(photo.year ?? 0);
    const month = Number(photo.month ?? 0);
    const folder = await ensureFolderPath([
      "Album",
      child,
      String(year),
      String(month),
    ]);
    const name = String(photo.name ?? "foto.jpg");
    const uploaded = await uploadNewFile(name, folder.id, "");
    const saved: AlbumPhoto = {
      id: uploaded.id,
      name,
      hash: String(photo.hash ?? ""),
      child,
      year,
      month,
    };
    // Catat hash ke album-indeks.json (design.md §4).
    const root = await ensureRootFolder();
    const file = await findChild(ALBUM_INDEX_FILE_NAME, root.id);
    let entries: unknown[] = [];
    if (file) {
      try {
        const parsed: unknown = JSON.parse(await downloadFile(file.id));
        if (Array.isArray(parsed)) entries = parsed;
      } catch { /* indeks album rusak: mulai daftar baru untuk entri ini */ }
    }
    entries.push({
      fileId: saved.id,
      hash: saved.hash,
      child,
      year,
      month,
    });
    const payload = JSON.stringify(entries, null, 2);
    if (file) await updateFileContent(file.id, payload);
    else await uploadNewFile(ALBUM_INDEX_FILE_NAME, root.id, payload, "application/json");
    return saved;
  }

  return {
    getIndex,
    getDocument,
    saveDocument,
    updateDocument,
    addCategory,
    addPerson,
    getAlbumTree,
    getAlbumPhotos,
    checkAlbumDuplicate,
    saveAlbumPhoto,
  };
}
