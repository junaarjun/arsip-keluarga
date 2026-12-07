// Fake Google APIs — tiruan transport untuk tes kontrak GoogleProvider.
//
// Prinsip (skill tdd, mocking.md): mock HANYA di batas sistem. Batas
// sistem GoogleProvider adalah HTTP ke googleapis.com, jadi tiruan ini
// meniru fetch() ke endpoint Drive v3 + Calendar v3 dengan penyimpanan
// dalam memori. Tes TIDAK mem-mock method provider; tes memanggil
// interface publik provider dan mengamati (1) hasil yang dikembalikan
// provider dan (2) keadaan akhir di "Drive/Calendar tiruan" ini —
// setara membuka Drive asli untuk memeriksa file benar-benar ada.
//
// Cakupan endpoint sengaja toleran terhadap variasi pola pemanggilan
// yang wajar (list dengan query q=, create metadata, upload
// multipart/media/resumable sederhana, patch metadata & isi, delete).
// Bila implementasi memakai pola di luar ini, kegagalannya harus
// dibaca sebagai sinyal untuk menyelaraskan pola ATAU memperluas
// tiruan ini — bukan otomatis vonis salah pada implementasi; catat di
// laporan bila itu terjadi.
//
// Perluasan Rio 7 Des 2026 (spec perbaikan indeks, dicatat di
// tahap-b/tes-merah-perbaikan-indeks-rio.md):
//  (a) List files kini meniru batas halaman Drive asli: pageSize
//      bawaan 100 (maks 1000), nextPageToken disertakan bila hasil
//      terpotong, pageToken diterima untuk halaman berikutnya.
//      Diperlukan K-3 (folder di antara >100 berkas saudara).
//  (b) RecordedRequest kini juga merekam uploadType (dari query URL)
//      dan body mentah (string), agar pola pembuatan berkas dapat
//      dibuktikan dari catatan permintaan. Diperlukan K-8.
// Kedua perluasan bersifat aditif: field baru pada catatan, dan
// paginasi hanya mengubah hasil list bila jumlah hasil > pageSize.

export interface FakeFile {
  id: string;
  name: string;
  mimeType: string;
  parents: string[];
  content: string;
  createdTime: string;
}

export interface FakeEvent {
  id: string;
  calendarId: string;
  summary: string;
  start: Record<string, string>;
  end: Record<string, string>;
  description?: string;
}

export interface RecordedRequest {
  method: string;
  url: string;
  authorization: string | null;
  /** Nilai query uploadType pada URL (null bila tidak ada) — perluasan (b). */
  uploadType: string | null;
  /** Body mentah bila string, selain itu "" — perluasan (b). */
  body: string;
}

const FOLDER_MIME = "application/vnd.google-apps.folder";

export class FakeGoogleServer {
  files = new Map<string, FakeFile>();
  events = new Map<string, FakeEvent>();
  calendars = new Map<string, { id: string; summary: string }>();
  requests: RecordedRequest[] = [];
  private seq = 0;
  private uploadSessions = new Map<string, { metadata: Partial<FakeFile> }>();

  constructor() {
    // Kalender utama selalu ada; kalender bernama dibuat provider.
    this.calendars.set("primary", { id: "primary", summary: "Utama" });
  }

  private nextId(prefix: string): string {
    this.seq += 1;
    return `${prefix}-fake-${this.seq}`;
  }

  // --- API pemeriksaan untuk tes (mengamati keadaan sistem luar) ---
  fileByName(name: string): FakeFile | undefined {
    return [...this.files.values()].find((f) => f.name === name);
  }
  childrenOf(parentId: string): FakeFile[] {
    return [...this.files.values()].filter((f) => f.parents.includes(parentId));
  }
  findFolderPath(path: string[]): FakeFile | undefined {
    let parent = "root";
    let current: FakeFile | undefined;
    for (const seg of path) {
      current = this.childrenOf(parent).find(
        (f) => f.name === seg && f.mimeType === FOLDER_MIME,
      );
      if (!current) return undefined;
      parent = current.id;
    }
    return current;
  }
  eventsOn(calendarId: string): FakeEvent[] {
    return [...this.events.values()].filter((e) => e.calendarId === calendarId);
  }
  allEvents(): FakeEvent[] {
    return [...this.events.values()];
  }

  seedFile(name: string, content: string, parents: string[] = ["root"], mimeType = "application/json"): FakeFile {
    const file: FakeFile = {
      id: this.nextId("file"),
      name,
      mimeType,
      parents,
      content,
      createdTime: new Date().toISOString(),
    };
    this.files.set(file.id, file);
    return file;
  }
  seedFolder(name: string, parents: string[] = ["root"]): FakeFile {
    return this.seedFile(name, "", parents, FOLDER_MIME);
  }

  // --- fetch tiruan ---
  fetch = async (input: string | URL, init: RequestInit = {}): Promise<Response> => {
    const url = new URL(String(input));
    const method = (init.method ?? "GET").toUpperCase();
    const headers = new Headers(init.headers ?? {});
    const bodyText = typeof init.body === "string" ? init.body : "";
    this.requests.push({
      method,
      url: url.toString(),
      authorization: headers.get("authorization"),
      uploadType: url.searchParams.get("uploadType"),
      body: bodyText,
    });

    if (url.hostname === "www.googleapis.com" || url.hostname === "upload.googleapis.com") {
      return this.handleGoogleApis(url, method, bodyText, init);
    }
    if (url.hostname === "content.googleapis.com") {
      return this.handleGoogleApis(url, method, bodyText, init);
    }
    return new Response(JSON.stringify({ error: { message: `host tidak dikenal: ${url.hostname}` } }), { status: 404 });
  };

  private json(data: unknown, status = 200): Response {
    return new Response(JSON.stringify(data), {
      status,
      headers: { "content-type": "application/json" },
    });
  }

  private meta(f: FakeFile): Record<string, unknown> {
    return {
      id: f.id,
      name: f.name,
      mimeType: f.mimeType,
      parents: f.parents,
      createdTime: f.createdTime,
    };
  }

  private matchesQuery(f: FakeFile, q: string | null): boolean {
    if (!q) return true;
    // Pola q Drive yang umum: name='X', 'ID' in parents, mimeType='Y',
    // trashed=false, digabung " and ". Cukup untuk kontrak perilaku.
    for (const clause of q.split(/\s+and\s+/i)) {
      const c = clause.trim();
      const nameEq = c.match(/^name\s*=\s*'([^']*)'$/);
      if (nameEq) { if (f.name !== nameEq[1]) return false; continue; }
      const nameContains = c.match(/^name\s+contains\s+'([^']*)'$/);
      if (nameContains) { if (!f.name.includes(nameContains[1])) return false; continue; }
      const inParents = c.match(/^'([^']*)'\s+in\s+parents$/);
      if (inParents) { if (!f.parents.includes(inParents[1])) return false; continue; }
      const mimeEq = c.match(/^mimeType\s*=\s*'([^']*)'$/);
      if (mimeEq) { if (f.mimeType !== mimeEq[1]) return false; continue; }
      if (/^trashed\s*=\s*false$/.test(c)) continue;
      // Klausa tak dikenal: abaikan (toleran).
    }
    return true;
  }

  private async handleGoogleApis(url: URL, method: string, bodyText: string, init: RequestInit): Promise<Response> {
    const path = url.pathname;

    // ---------- Drive: upload ----------
    if (path.startsWith("/upload/drive/v3/files")) {
      const uploadType = url.searchParams.get("uploadType");
      const idMatch = path.match(/^\/upload\/drive\/v3\/files\/(.+)$/);
      if (method === "POST" && uploadType === "resumable" && !idMatch) {
        let meta: Partial<FakeFile> = {};
        try { meta = JSON.parse(bodyText || "{}"); } catch { /* abaikan */ }
        const sessionId = this.nextId("upload");
        this.uploadSessions.set(sessionId, { metadata: meta });
        return new Response("", {
          status: 200,
          headers: { location: `https://upload.googleapis.com/upload/drive/v3/files?uploadType=resumable&session_id=${sessionId}` },
        });
      }
      if ((method === "PUT" || method === "POST") && url.searchParams.get("session_id")) {
        const session = this.uploadSessions.get(url.searchParams.get("session_id")!);
        if (!session) return this.json({ error: { message: "sesi upload tidak dikenal" } }, 404);
        const file: FakeFile = {
          id: this.nextId("file"),
          name: session.metadata.name ?? "tanpa-nama",
          mimeType: session.metadata.mimeType ?? "application/octet-stream",
          parents: session.metadata.parents ?? ["root"],
          content: bodyText,
          createdTime: new Date().toISOString(),
        };
        this.files.set(file.id, file);
        return this.json(this.meta(file));
      }
      if (method === "POST" && uploadType === "multipart") {
        // Multipart sederhana: bagian JSON = metadata, bagian lain = isi.
        const raw = typeof init.body === "string" ? init.body : bodyText;
        const jsonMatch = raw.match(/\{[\s\S]*?\}/);
        let meta: Partial<FakeFile> = {};
        try { meta = jsonMatch ? JSON.parse(jsonMatch[0]) : {}; } catch { /* abaikan */ }
        const afterJson = raw.slice(raw.indexOf(jsonMatch?.[0] ?? "") + (jsonMatch?.[0].length ?? 0));
        const content = afterJson.replace(/^[\r\n-]+[^\r\n]*[\r\n]+/, "").replace(/[\r\n-]+[^\r\n]*--[\r\n]*$/, "");
        const file: FakeFile = {
          id: this.nextId("file"),
          name: meta.name ?? "tanpa-nama",
          mimeType: meta.mimeType ?? "application/octet-stream",
          parents: meta.parents ?? ["root"],
          content,
          createdTime: new Date().toISOString(),
        };
        this.files.set(file.id, file);
        return this.json(this.meta(file));
      }
      if (method === "POST" && uploadType === "media") {
        const file: FakeFile = {
          id: this.nextId("file"),
          name: url.searchParams.get("name") ?? "tanpa-nama",
          mimeType: "application/octet-stream",
          parents: ["root"],
          content: bodyText,
          createdTime: new Date().toISOString(),
        };
        this.files.set(file.id, file);
        return this.json(this.meta(file));
      }
      if ((method === "PATCH" || method === "PUT") && idMatch) {
        const file = this.files.get(decodeURIComponent(idMatch[1]));
        if (!file) return this.json({ error: { message: "file tidak ditemukan" } }, 404);
        file.content = bodyText;
        return this.json(this.meta(file));
      }
      return this.json({ error: { message: "pola upload tidak didukung tiruan" } }, 400);
    }

    // ---------- Drive: files ----------
    if (path === "/drive/v3/files" && method === "GET") {
      const q = url.searchParams.get("q");
      const all = [...this.files.values()].filter((f) => this.matchesQuery(f, q));
      // Paginasi ala Drive asli — perluasan (a): bawaan pageSize 100,
      // pageToken = offset hasil berikutnya (token buram bagi pemanggil).
      const rawSize = Number(url.searchParams.get("pageSize") ?? "100");
      const pageSize = Number.isFinite(rawSize) && rawSize > 0 ? Math.min(Math.floor(rawSize), 1000) : 100;
      const rawToken = Number(url.searchParams.get("pageToken") ?? "0");
      const offset = Number.isFinite(rawToken) && rawToken > 0 ? Math.floor(rawToken) : 0;
      const page = all.slice(offset, offset + pageSize);
      const payload: Record<string, unknown> = { files: page.map((f) => this.meta(f)) };
      if (offset + pageSize < all.length) {
        payload.nextPageToken = String(offset + pageSize);
      }
      return this.json(payload);
    }
    if (path === "/drive/v3/files" && method === "POST") {
      let meta: Partial<FakeFile> = {};
      try { meta = JSON.parse(bodyText || "{}"); } catch { /* abaikan */ }
      const file: FakeFile = {
        id: this.nextId("file"),
        name: meta.name ?? "tanpa-nama",
        mimeType: meta.mimeType ?? "application/octet-stream",
        parents: meta.parents ?? ["root"],
        content: "",
        createdTime: new Date().toISOString(),
      };
      this.files.set(file.id, file);
      return this.json(this.meta(file));
    }
    const fileMatch = path.match(/^\/drive\/v3\/files\/(.+)$/);
    if (fileMatch) {
      const id = decodeURIComponent(fileMatch[1]);
      const file = this.files.get(id);
      if (!file) return this.json({ error: { message: "file tidak ditemukan" } }, 404);
      if (method === "GET") {
        if (url.searchParams.get("alt") === "media") {
          return new Response(file.content, { status: 200, headers: { "content-type": file.mimeType } });
        }
        return this.json(this.meta(file));
      }
      if (method === "PATCH" || method === "PUT") {
        let patch: Partial<FakeFile> & { addParents?: string; removeParents?: string } = {};
        try { patch = JSON.parse(bodyText || "{}"); } catch { /* isi mentah */ }
        if (patch.name) file.name = patch.name;
        if (patch.parents) file.parents = patch.parents;
        const add = url.searchParams.get("addParents") ?? patch.addParents;
        const remove = url.searchParams.get("removeParents") ?? patch.removeParents;
        if (remove) file.parents = file.parents.filter((p) => !remove.split(",").includes(p));
        if (add) file.parents = [...new Set([...file.parents, ...add.split(",")])];
        return this.json(this.meta(file));
      }
      if (method === "DELETE") {
        this.files.delete(id);
        return new Response(null, { status: 204 });
      }
    }

    // ---------- Calendar ----------
    if (path === "/calendar/v3/users/me/calendarList" && method === "GET") {
      return this.json({ items: [...this.calendars.values()].map((c) => ({ id: c.id, summary: c.summary })) });
    }
    if (path === "/calendar/v3/calendars" && method === "POST") {
      let body: { summary?: string } = {};
      try { body = JSON.parse(bodyText || "{}"); } catch { /* abaikan */ }
      const cal = { id: this.nextId("cal"), summary: body.summary ?? "" };
      this.calendars.set(cal.id, cal);
      return this.json(cal);
    }
    const evList = path.match(/^\/calendar\/v3\/calendars\/(.+)\/events$/);
    if (evList && method === "GET") {
      const calId = decodeURIComponent(evList[1]);
      return this.json({ items: this.eventsOn(calId) });
    }
    if (evList && method === "POST") {
      const calId = decodeURIComponent(evList[1]);
      let body: Omit<FakeEvent, "id" | "calendarId"> = { summary: "", start: {}, end: {} };
      try { body = JSON.parse(bodyText || "{}"); } catch { /* abaikan */ }
      const ev: FakeEvent = { ...body, id: this.nextId("event"), calendarId: calId };
      this.events.set(ev.id, ev);
      return this.json(ev);
    }
    const evMatch = path.match(/^\/calendar\/v3\/calendars\/(.+)\/events\/(.+)$/);
    if (evMatch && method === "DELETE") {
      this.events.delete(decodeURIComponent(evMatch[2]));
      return new Response(null, { status: 204 });
    }

    return this.json({ error: { message: `endpoint tidak didukung tiruan: ${method} ${path}` } }, 404);
  }
}
