// Kelompok E — Paket Sesi Persisten (Amandemen A-03, fase 2 run
// diagnosis "Failed to fetch"; spec: tahap-b/spec-diagnosis-fetch.md
// §6 + Amandemen A-03 SPEC-DESAIN.md/design.md).
//
// TDD MERAH fase 2 (Amandemen A-02): berkas ini ditulis MELAWAN
// implementasi SAAT INI (suite 98/98 hijau, commit 7632562) yang
// BELUM punya perilaku sesi persisten apa pun. Kasus E-1 s.d. E-8
// WAJIB MERAH sekarang, masing-masing karena seam perilakunya
// belum ada. Penjaga P-1 s.d. P-3 WAJIB HIJAU dari awal (perilaku
// lama yang tidak boleh berubah oleh implementasi A-03).
//
// ============================================================
// KONTRAK SEAM (acuan implementasi Gilbert + Albert — versi
// lengkap di tahap-b/tes-merah-sesi-rio.md)
// ============================================================
// Lapisan token — src/data/google-token.ts:
//   GoogleTokenSourceDeps ditambah (semua opsional, pola injeksi
//   yang sudah ada):
//     storage?: SessionStorageLike
//       { getItem(k): string|null; setItem(k,v): void;
//         removeItem(k): void }
//       Bawaan produksi: pembungkus localStorage yang aman
//       (try/catch seperti readKey/writeKey di App.tsx).
//     fetchAccountHint?: (accessToken: string) =>
//       Promise<string | null>
//       Dipanggil SESUDAH token berhasil diperoleh (gestur atau
//       senyap) untuk mendapat petunjuk email akun; bawaan
//       produksi: GET userinfo Google dengan token itu, null
//       bila gagal (kegagalan petunjuk TIDAK menggagalkan
//       koneksi — penanda tetap disimpan, emailHint null).
//   Konstanta diekspor: SESSION_MARKER_KEY =
//     "arsip-keluarga-sesi-v1". Isi storage pada kunci itu HANYA
//     JSON { version: 1, connected: true,
//     emailHint: string | null } — TANPA token dalam bentuk apa
//     pun (M-01 utuh).
//   GoogleTokenSource ditambah:
//     trySilentConnect(scopeGroup?: ScopeGroup):
//       Promise<boolean>
//       - Tanpa penanda: resolve false, GIS TIDAK dimuat sama
//         sekali (nol panggilan).
//       - Dengan penanda: TEPAT SATU initTokenClient +
//         requestAccessToken({ prompt: "" }); berhasil -> token
//         memori terisi (+ petunjuk diperbarui) resolve true;
//         gagal (error response / error_callback / GIS gagal
//         muat) -> resolve false (TIDAK melempar), memori bersih.
//     hasSessionMarker(): boolean  (baca storage, sinkron)
//     getAccountHint(): string | null
//   connect() gestur: perilaku lama TIDAK berubah, ditambah
//   menulis penanda + petunjuk sesudah berhasil.
//   revoke(): perilaku lama ditambah menghapus penanda dari
//   storage — pada SEMUA jalur (termasuk tanpa token memori).
//   killToken(): TIDAK berubah — memori saja; penanda TIDAK
//   dihapus (auto-lock M-06 lalu buka PIN harus bisa menyambung
//   senyap lagi).
//
// Lapisan provider — src/data/google-provider.ts:
//   GoogleProviderDeps ditambah opsional:
//     refreshSilently?: () => Promise<boolean>
//   request(): pada respons 401/403, BILA refreshSilently ada dan
//   percobaan ini belum menyegarkan: panggil TEPAT SATU kali.
//   Berhasil (true) -> ulangi request asal TEPAT satu kali dengan
//   token baru dari getAccessToken(); onAuthError TIDAK dipanggil.
//   Gagal (false/lempar) ATAU pengulangan juga 401/403 ->
//   jalur M-04 persis seperti sekarang: onAuthError() satu kali
//   + Error "Sesi Google ditolak (<status>) ...". TANPA loop:
//   tidak ada penyegaran kedua, tidak ada request ketiga.
//   Bila refreshSilently TIDAK disuntikkan: perilaku M-04 lama
//   persis (penjaga P-3).
//
// Lapisan cache data — src/data/arsip-data.ts (murni, non-React):
//   INDEX_CACHE_KEY = "arsip-keluarga-indeks-cache-v1"
//   createIndexCache(storage?: SessionStorageLike): IndexCache
//     { read(): ArsipIndex | null;  // JSON rusak -> null, tidak melempar
//       write(index: ArsipIndex): void;
//       clear(): void }
//   loadIndexWithCache(provider, cache): CachedIndexLoad
//     { cached: ArsipIndex | null;  // dibaca SINKRON dari cache
//       stale: boolean;             // true bila cached != null
//                                   // (belum tersinkron = label basi wajib tampil)
//       synced: Promise<ArsipIndex> }
//     synced = provider.getIndex(); bila berhasil cache.write()
//     hasilnya SEBELUM resolve; bila gagal synced menolak persis
//     seperti getIndex() (F-08: cache BUKAN fallback diam —
//     pemanggil memutuskan menampilkan cached + label basi).
//   disconnectSession(deps: { revoke(): Promise<void>;
//     cache: IndexCache }): Promise<void>
//     = await revoke() lalu cache.clear() — komposisi yang
//     dipanggil tombol "Putuskan akses" (Albert, Pengaturan).
//   Albert (bootstrap App): sesudah gerbang PIN terbuka panggil
//   trySilentConnect("drive") pada sumber token singleton, lalu
//   useIndex memakai loadIndexWithCache: render cached lebih
//   dulu dengan stale=true (banner basi chrome.tsx yang sudah
//   ada), ganti dengan hasil synced sesudahnya.
// ============================================================
//
// Mock HANYA di batas sistem: GIS (loadGis injeksi), HTTP
// (fetchFn injeksi), penyimpanan (storage injeksi Map), dan
// petunjuk email (fetchAccountHint injeksi). Tidak ada login
// Google asli; semua string token di sini data uji.
import { describe, expect, it } from "vitest";

/* ---------- Tiruan penyimpanan lokal (batas sistem) ---------- */

class FakeStorage {
  map = new Map<string, string>();
  getItem = (k: string): string | null => this.map.get(k) ?? null;
  setItem = (k: string, v: string): void => {
    this.map.set(k, String(v));
  };
  removeItem = (k: string): void => {
    this.map.delete(k);
  };
  /** Seluruh isi (kunci + nilai) sebagai satu string — untuk pindai token. */
  dump(): string {
    return [...this.map.entries()].map(([k, v]) => `${k}=${v}`).join("\n");
  }
}

/* ---------- GIS tiruan (batas sistem GIS) ---------- */

interface FakeTokenResponse {
  access_token?: string;
  expires_in?: number;
  error?: string;
  error_description?: string;
}

class FakeGis {
  initConfigs: Array<{ client_id: string; scope: string }> = [];
  requestCalls: Array<{ prompt?: string; scope?: string }> = [];
  revokeCalls: string[] = [];
  nextResponse: FakeTokenResponse = {
    access_token: "token-uji-bukan-kredensial",
    expires_in: 3600,
  };
  api = {
    accounts: {
      oauth2: {
        initTokenClient: (cfg: {
          client_id: string;
          scope: string;
          callback: (r: FakeTokenResponse) => void;
        }) => {
          this.initConfigs.push({ client_id: cfg.client_id, scope: cfg.scope });
          return {
            requestAccessToken: (opts?: { prompt?: string; scope?: string }) => {
              this.requestCalls.push(opts ?? {});
              cfg.callback(this.nextResponse);
            },
          };
        },
        revoke: (token: string, done?: () => void) => {
          this.revokeCalls.push(token);
          if (done) done();
        },
      },
    },
  };
}

const EMAIL_UJI = "keluarga-uji@example.invalid";
const TOKEN_GESTUR = "token-gestur-uji-bukan-kredensial";
const TOKEN_SENYAP = "token-senyap-uji-bukan-kredensial";

async function loadToken() {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return (await import("../src/data/google-token")) as any;
}
async function loadProvider() {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return (await import("../src/data/google-provider")) as any;
}
async function loadData() {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return (await import("../src/data/arsip-data")) as any;
}

describe("E. Sesi persisten — penanda lokal tanpa token (token source)", () => {
  it("E-1 sesudah connect() gestur berhasil: penanda + petunjuk email TERSIMPAN di storage injeksi, dan TIDAK ada nilai token tertulis di storage mana pun", async () => {
    const token = await loadToken();
    expect(typeof token.SESSION_MARKER_KEY).toBe("string");
    const storage = new FakeStorage();
    const gis = new FakeGis();
    gis.nextResponse = { access_token: TOKEN_GESTUR, expires_in: 3600 };
    const hintCalls: string[] = [];
    const src = token.createGoogleTokenSource({
      loadGis: async () => gis.api,
      storage,
      fetchAccountHint: async (t: string) => {
        hintCalls.push(t);
        return EMAIL_UJI;
      },
    });
    await src.connect("drive");
    // Koneksi gestur sendiri bekerja seperti sebelumnya.
    expect(await src.getAccessToken()).toBe(TOKEN_GESTUR);
    expect(src.isConnected()).toBe(true);
    // Penanda + petunjuk tersimpan pada kunci kontrak.
    expect(src.hasSessionMarker()).toBe(true);
    expect(src.getAccountHint()).toBe(EMAIL_UJI);
    const raw = storage.getItem(token.SESSION_MARKER_KEY);
    expect(raw).not.toBeNull();
    const parsed = JSON.parse(raw as string);
    expect(parsed.connected).toBe(true);
    expect(parsed.emailHint).toBe(EMAIL_UJI);
    expect(hintCalls).toEqual([TOKEN_GESTUR]);
    // M-01: pindai SELURUH isi storage — token tidak boleh muncul
    // di kunci/nilai mana pun, dalam bentuk apa pun.
    expect(storage.dump()).not.toContain(TOKEN_GESTUR);
    expect(storage.dump()).not.toContain("access_token");
  });

  it("E-2 app dibuka ulang (sumber token BARU, storage sama): penanda ada + GIS menjawab senyap -> terhubung TANPA connect() gestur, tepat satu permintaan senyap", async () => {
    const token = await loadToken();
    const storage = new FakeStorage();
    // Sesi sebelumnya: connect gestur pada sumber pertama.
    const gis1 = new FakeGis();
    gis1.nextResponse = { access_token: TOKEN_GESTUR, expires_in: 3600 };
    const src1 = token.createGoogleTokenSource({
      loadGis: async () => gis1.api,
      storage,
      fetchAccountHint: async () => EMAIL_UJI,
    });
    await src1.connect("drive");
    // "Refresh app": sumber token BARU (memori kosong), storage sama.
    const gis2 = new FakeGis();
    gis2.nextResponse = { access_token: TOKEN_SENYAP, expires_in: 3600 };
    let gis2Loads = 0;
    const src2 = token.createGoogleTokenSource({
      loadGis: async () => {
        gis2Loads += 1;
        return gis2.api;
      },
      storage,
      fetchAccountHint: async () => EMAIL_UJI,
    });
    expect(src2.isConnected()).toBe(false);
    const ok = await src2.trySilentConnect("drive");
    expect(ok).toBe(true);
    expect(src2.isConnected()).toBe(true);
    expect(await src2.getAccessToken()).toBe(TOKEN_SENYAP);
    // Tepat satu percobaan senyap: satu init + satu request jalur
    // senyap BARU (kontrak P-0/K-1/K-2: prompt "none" + login_hint
    // dari emailHint penanda sesi sebelumnya).
    expect(gis2Loads).toBe(1);
    expect(gis2.initConfigs.length).toBe(1);
    expect(gis2.requestCalls).toEqual([
      { prompt: "none", login_hint: EMAIL_UJI },
    ]);
    // Token senyap pun tidak pernah menyentuh storage (M-01).
    expect(storage.dump()).not.toContain(TOKEN_SENYAP);
  });

  it("E-3 penanda ada + GIS menolak senyap: resolve false, keadaan belum terhubung BERSIH, tepat satu percobaan (tanpa pengulangan)", async () => {
    const token = await loadToken();
    const storage = new FakeStorage();
    const gis1 = new FakeGis();
    gis1.nextResponse = { access_token: TOKEN_GESTUR, expires_in: 3600 };
    const src1 = token.createGoogleTokenSource({
      loadGis: async () => gis1.api,
      storage,
      fetchAccountHint: async () => EMAIL_UJI,
    });
    await src1.connect("drive");
    // Sesi browser mati / izin dicabut: GIS menjawab error.
    const gis2 = new FakeGis();
    gis2.nextResponse = {
      error: "interaction_required",
      error_description: "sesi berakhir (tiruan)",
    };
    const src2 = token.createGoogleTokenSource({
      loadGis: async () => gis2.api,
      storage,
      fetchAccountHint: async () => EMAIL_UJI,
    });
    await expect(src2.trySilentConnect("drive")).resolves.toBe(false);
    expect(src2.isConnected()).toBe(false);
    await expect(src2.getAccessToken()).rejects.toBeInstanceOf(
      token.GoogleNotConnectedError,
    );
    // Tepat batas kontrak: SATU init + SATU request, tidak diulang.
    expect(gis2.initConfigs.length).toBe(1);
    expect(gis2.requestCalls.length).toBe(1);
    // Tidak ada token sisa di storage (M-01 tetap utuh).
    expect(storage.dump()).not.toContain(TOKEN_GESTUR);
    expect(storage.dump()).not.toContain(TOKEN_SENYAP);
  });

  it("E-4 tanpa penanda: TIDAK ada percobaan senyap sama sekali saat app dibuka (nol pemuatan GIS, nol request)", async () => {
    const token = await loadToken();
    const storage = new FakeStorage(); // kosong: tidak pernah terhubung
    const gis = new FakeGis();
    let gisLoads = 0;
    const src = token.createGoogleTokenSource({
      loadGis: async () => {
        gisLoads += 1;
        return gis.api;
      },
      storage,
      fetchAccountHint: async () => EMAIL_UJI,
    });
    expect(src.hasSessionMarker()).toBe(false);
    await expect(src.trySilentConnect("drive")).resolves.toBe(false);
    expect(gisLoads).toBe(0);
    expect(gis.initConfigs.length).toBe(0);
    expect(gis.requestCalls.length).toBe(0);
    expect(src.isConnected()).toBe(false);
  });
});

describe("E. Sesi persisten — 401/403 di tengah pemakaian (provider, M-04 baru)", () => {
  // Operasi provider paling ramping yang melewati request():
  // getAlbumTree() atas root tanpa folder Album = TEPAT SATU
  // request GET listChildren. fetchFn tiruan menghitung panggilan
  // + merekam header Authorization per panggilan.
  function makeCountingFetch(statuses: number[]) {
    const calls: Array<{ authorization: string | null }> = [];
    const fetchFn = async (
      _input: unknown,
      init?: { headers?: unknown },
    ): Promise<Response> => {
      const headers = new Headers(
        (init?.headers ?? {}) as HeadersInit,
      );
      calls.push({ authorization: headers.get("authorization") });
      const status = statuses[Math.min(calls.length - 1, statuses.length - 1)];
      if (status === 200) {
        return new Response(JSON.stringify({ files: [] }), { status: 200 });
      }
      return new Response(
        JSON.stringify({ error: { message: "ditolak (tiruan)" } }),
        { status },
      );
    };
    return { calls, fetchFn };
  }

  it("E-5 provider menerima 401 -> tepat SATU penyegaran senyap -> operasi diulang dengan token baru dan BERHASIL (request asal 2x, refresh 1x, onAuthError 0x)", async () => {
    const { createGoogleProvider } = await loadProvider();
    let currentToken = "token-lama-uji-bukan-kredensial";
    let refreshCalls = 0;
    let authErrors = 0;
    const { calls, fetchFn } = makeCountingFetch([401, 200]);
    const p = createGoogleProvider({
      fetchFn,
      getAccessToken: async () => currentToken,
      onAuthError: () => {
        authErrors += 1;
      },
      refreshSilently: async () => {
        refreshCalls += 1;
        currentToken = "token-baru-uji-bukan-kredensial";
        return true;
      },
    });
    const tree = await p.getAlbumTree();
    expect(tree).toEqual({ children: [] });
    expect(calls.length).toBe(2);
    expect(refreshCalls).toBe(1);
    expect(authErrors).toBe(0);
    // Pengulangan memakai token BARU, bukan token yang ditolak.
    expect(calls[0].authorization).toBe(
      "Bearer token-lama-uji-bukan-kredensial",
    );
    expect(calls[1].authorization).toBe(
      "Bearer token-baru-uji-bukan-kredensial",
    );
  });

  it("E-6 provider menerima 401 -> penyegaran senyap GAGAL -> error sesi M-04 seperti sekarang, onAuthError 1x, request asal TIDAK diulang (total 1x, tanpa loop)", async () => {
    const { createGoogleProvider } = await loadProvider();
    let refreshCalls = 0;
    let authErrors = 0;
    const { calls, fetchFn } = makeCountingFetch([401]);
    const p = createGoogleProvider({
      fetchFn,
      getAccessToken: async () => "token-lama-uji-bukan-kredensial",
      onAuthError: () => {
        authErrors += 1;
      },
      refreshSilently: async () => {
        refreshCalls += 1;
        return false;
      },
    });
    await expect(p.getAlbumTree()).rejects.toThrow(
      /Sesi Google ditolak \(401\)/,
    );
    expect(calls.length).toBe(1);
    expect(refreshCalls).toBe(1);
    expect(authErrors).toBe(1);
  });

  it("E-6b penyegaran berhasil tetapi pengulangan juga 401 -> berhenti sesudah request ke-2: refresh tetap 1x, onAuthError 1x, TIDAK ada request ketiga", async () => {
    const { createGoogleProvider } = await loadProvider();
    let refreshCalls = 0;
    let authErrors = 0;
    const { calls, fetchFn } = makeCountingFetch([401, 401, 401]);
    const p = createGoogleProvider({
      fetchFn,
      getAccessToken: async () => "token-uji-bukan-kredensial",
      onAuthError: () => {
        authErrors += 1;
      },
      refreshSilently: async () => {
        refreshCalls += 1;
        return true;
      },
    });
    await expect(p.getAlbumTree()).rejects.toThrow(
      /Sesi Google ditolak \(401\)/,
    );
    expect(calls.length).toBe(2);
    expect(refreshCalls).toBe(1);
    expect(authErrors).toBe(1);
  });
});

const INDEKS_V1 = {
  version: 1,
  updatedAt: "2026-12-01T00:00:00.000Z",
  categories: ["KTP", "SIM"],
  people: ["Orang A"],
  documents: [],
};
const INDEKS_V2 = {
  version: 1,
  updatedAt: "2026-12-07T00:00:00.000Z",
  categories: ["KTP", "SIM", "KK"],
  people: ["Orang A", "Orang B"],
  documents: [
    {
      id: "doc-penanda-e7",
      category: "SIM",
      person: "Orang A",
      title: "SIM Penanda E7",
      number: "E7-1",
      issuedAt: "2025-01-10",
      expiresAt: null,
      fileId: "file-penanda-e7",
      fileName: "SIM_Penanda_E7.pdf",
      history: [],
      createdBy: "Orang A",
      updatedAt: "2026-12-07T00:00:00.000Z",
    },
  ],
};

describe("E. Sesi persisten — cache lokal indeks + putuskan akses (lapisan data murni)", () => {
  it("E-7 cache indeks: getIndex() berhasil -> indeks tersimpan di cache; muat berikutnya mengembalikan cache LEBIH DULU bertanda basi, lalu hasil sinkron menggantikannya di cache", async () => {
    const data = await loadData();
    expect(typeof data.INDEX_CACHE_KEY).toBe("string");
    const storage = new FakeStorage();
    const cache = data.createIndexCache(storage);
    expect(cache.read()).toBeNull();
    // Sinkron pertama (cache kosong): cached null, synced = V2,
    // dan V2 kini tersimpan di cache lokal.
    const providerV2 = { getIndex: async () => structuredClone(INDEKS_V2) };
    const first = data.loadIndexWithCache(providerV2, cache);
    expect(first.cached).toBeNull();
    expect(first.stale).toBe(false);
    await expect(first.synced).resolves.toEqual(INDEKS_V2);
    expect(cache.read()).toEqual(INDEKS_V2);
    expect(storage.getItem(data.INDEX_CACHE_KEY)).not.toBeNull();
    // App dibuka ulang: cache (V2) tampil lebih dulu bertanda basi;
    // sinkron Drive (V1 berubah di perangkat lain, mis.) lalu
    // menggantikan isi cache.
    const providerV1 = { getIndex: async () => structuredClone(INDEKS_V1) };
    const second = data.loadIndexWithCache(providerV1, cache);
    expect(second.cached).toEqual(INDEKS_V2);
    expect(second.stale).toBe(true);
    await expect(second.synced).resolves.toEqual(INDEKS_V1);
    expect(cache.read()).toEqual(INDEKS_V1);
  });

  it("E-8 revoke()/putuskan akses membersihkan penanda + petunjuk email + cache: tidak ada sisa petunjuk akun di perangkat", async () => {
    const token = await loadToken();
    const data = await loadData();
    const storage = new FakeStorage();
    const gis = new FakeGis();
    gis.nextResponse = { access_token: TOKEN_GESTUR, expires_in: 3600 };
    const src = token.createGoogleTokenSource({
      loadGis: async () => gis.api,
      storage,
      fetchAccountHint: async () => EMAIL_UJI,
    });
    await src.connect("drive");
    const cache = data.createIndexCache(storage);
    cache.write(structuredClone(INDEKS_V2));
    // Keadaan awal terbukti kotor dulu (penanda + email + cache ada).
    expect(storage.dump()).toContain(EMAIL_UJI);
    expect(cache.read()).toEqual(INDEKS_V2);
    // Komposisi "Putuskan akses" yang dikontrakkan untuk Albert.
    await data.disconnectSession({ revoke: () => src.revoke(), cache });
    expect(gis.revokeCalls).toEqual([TOKEN_GESTUR]);
    expect(src.isConnected()).toBe(false);
    expect(src.hasSessionMarker()).toBe(false);
    expect(src.getAccountHint()).toBeNull();
    expect(cache.read()).toBeNull();
    expect(storage.getItem(token.SESSION_MARKER_KEY)).toBeNull();
    expect(storage.getItem(data.INDEX_CACHE_KEY)).toBeNull();
    // Pindai seluruh perangkat tiruan: nol sisa petunjuk akun/token.
    expect(storage.dump()).not.toContain(EMAIL_UJI);
    expect(storage.dump()).not.toContain(TOKEN_GESTUR);
    expect(storage.dump()).toBe("");
  });
});

describe("P. Penjaga hijau — perilaku lama yang TIDAK boleh berubah", () => {
  it("P-1 connect() gestur tanpa deps sesi baru tetap bekerja persis seperti sebelumnya (token memori tersedia, GIS tepat satu init)", async () => {
    const token = await loadToken();
    const gis = new FakeGis();
    const src = token.createGoogleTokenSource({ loadGis: async () => gis.api });
    await src.connect("drive");
    expect(gis.initConfigs.length).toBe(1);
    expect(gis.requestCalls).toEqual([{ prompt: "" }]);
    expect(await src.getAccessToken()).toBe("token-uji-bukan-kredensial");
    expect(src.isConnected()).toBe(true);
  });

  it("P-2 killToken() tetap membersihkan memori seketika TANPA panggilan GIS apa pun (M-06)", async () => {
    const token = await loadToken();
    const gis = new FakeGis();
    const src = token.createGoogleTokenSource({ loadGis: async () => gis.api });
    await src.connect("drive");
    const initsBefore = gis.initConfigs.length;
    src.killToken();
    expect(src.isConnected()).toBe(false);
    await expect(src.getAccessToken()).rejects.toBeInstanceOf(
      token.GoogleNotConnectedError,
    );
    expect(gis.initConfigs.length).toBe(initsBefore);
    expect(gis.revokeCalls).toEqual([]);
  });

  it("P-3 provider TANPA deps refreshSilently: 401 tetap jalur M-04 lama persis — onAuthError dipanggil, error terlihat, request tepat 1x (tidak ada retry)", async () => {
    const { createGoogleProvider } = await loadProvider();
    let authErrors = 0;
    let fetchCalls = 0;
    const p = createGoogleProvider({
      fetchFn: async () => {
        fetchCalls += 1;
        return new Response(
          JSON.stringify({ error: { message: "unauthorized" } }),
          { status: 401 },
        );
      },
      getAccessToken: async () => "token-uji-bukan-kredensial",
      onAuthError: () => {
        authErrors += 1;
      },
    });
    await expect(p.getAlbumTree()).rejects.toThrow(
      /Sesi Google ditolak \(401\)/,
    );
    expect(fetchCalls).toBe(1);
    expect(authErrors).toBe(1);
  });
});
