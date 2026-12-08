/* Arsip Keluarga — google-token.ts
 * Sumber token Google Identity Services (GIS) untuk lapisan data.
 *
 * Kontrak untuk UI (Albert) — fungsi diekspor dari sini dan dari
 * src/data/index.ts:
 *   getAccessToken(): Promise<string>
 *   connect(scopeGroup: ScopeGroup): Promise<void>
 *   revoke(): Promise<void>
 *   killToken(): void            <- kait auto-lock (M-06)
 *   isConnected(): boolean
 * plus pabrik createGoogleTokenSource(deps) untuk pengujian dengan
 * GIS tiruan (mock di lapisan antarmuka GIS, bukan login asli).
 *
 * Aturan yang ditegakkan modul ini (arsitektur Tahap B §1 + Satria):
 * - M-01/O-02: access token HANYA hidup di variabel modul ini.
 *   Tidak ada penulisan ke penyimpanan persisten apa pun; token
 *   hilang saat halaman dimuat ulang / killToken() / revoke().
 * - O-03/M-02: token hanya diperoleh lewat connect(), yang WAJIB
 *   dipanggil UI dari gestur pengguna. getAccessToken() TIDAK
 *   pernah memuat GIS atau memicu popup: tanpa token yang masih
 *   berlaku ia melempar GoogleNotConnectedError ("belum
 *   terhubung") — Error terlihat, bukan fallback diam (F-08).
 * - O-04/M-07: connect meminta scope INKREMENTAL per kelompok:
 *   "drive" dan "calendar" terpisah (konstanta di google-config.ts).
 * - M-03: expires_in dihormati dengan margin aman 60 detik; token
 *   yang masuk margin dianggap sudah tidak ada.
 * - M-05: revoke() mencabut token lewat GIS lalu membersihkan
 *   memori. M-06: killToken() membersihkan memori seketika.
 * - Tanpa client secret dan tanpa refresh token (O-01): model
 *   token GIS implicit; client_id dibaca dari google-config.ts.
 */
import {
  GIS_SCRIPT_URL,
  GOOGLE_CLIENT_ID,
  SCOPES_CALENDAR,
  SCOPES_DRIVE,
} from "./google-config";

export type ScopeGroup = "drive" | "calendar";

/** Error "belum terhubung": UI menampilkan keadaan hubungkan-akun. */
export class GoogleNotConnectedError extends Error {
  constructor(
    message = "Belum terhubung ke Google — tekan tombol Hubungkan untuk masuk dengan akun keluarga.",
  ) {
    super(message);
    this.name = "GoogleNotConnectedError";
  }
}

/* ---------- Bentuk antarmuka GIS (subset yang dipakai) ---------- */

export interface GisTokenResponse {
  access_token?: string;
  expires_in?: number | string;
  scope?: string;
  token_type?: string;
  error?: string;
  error_description?: string;
}

export interface GisTokenClient {
  requestAccessToken: (opts?: {
    prompt?: string;
    scope?: string;
    login_hint?: string;
  }) => void;
}

export interface GisApi {
  accounts: {
    oauth2: {
      initTokenClient: (cfg: {
        client_id: string;
        scope: string;
        callback: (resp: GisTokenResponse) => void;
        error_callback?: (err: { type?: string; message?: string }) => void;
      }) => GisTokenClient;
      revoke: (accessToken: string, done?: () => void) => void;
    };
  };
}

/** Bentuk minimal penyimpanan sesi (pola injeksi; localStorage cocok). */
export interface SessionStorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

/**
 * Kunci penanda sesi persisten (Amandemen A-03). Nilai pada kunci ini
 * HANYA JSON { version: 1, connected: true, emailHint: string | null }
 * — data non-rahasia. Token TIDAK PERNAH menjadi bagian nilai ini
 * (M-01 utuh: token tetap hanya di memori modul ini).
 */
export const SESSION_MARKER_KEY = "arsip-keluarga-sesi-v1";

export interface GoogleTokenSourceDeps {
  /** Pemuatan GIS yang bisa disuntikkan (tes memakai tiruan). */
  loadGis?: () => Promise<GisApi>;
  /** Jam yang bisa disuntikkan (ms epoch); bawaan Date.now. */
  now?: () => number;
  /** Override client ID (bawaan: GOOGLE_CLIENT_ID dari konfigurasi). */
  clientId?: string;
  /** Margin aman sebelum kedaluwarsa (ms); bawaan 60 detik (M-03). */
  expiryMarginMs?: number;
  /**
   * Penyimpanan penanda sesi (A-03). Bawaan produksi: pembungkus
   * localStorage yang aman (try/catch) bila localStorage tersedia;
   * tanpa localStorage penanda tidak ditulis sama sekali.
   */
  storage?: SessionStorageLike;
  /**
   * Petunjuk email akun, dipanggil SESUDAH token berhasil diperoleh
   * (gestur atau senyap) dengan token yang baru terbit. Bawaan
   * produksi: Drive about.get?fields=user (keputusan Lead Q-1 —
   * tercakup scope Drive S-01, tanpa scope OAuth baru). Gagal ->
   * null; kegagalan petunjuk TIDAK menggagalkan koneksi.
   */
  fetchAccountHint?: (accessToken: string) => Promise<string | null>;
}

export interface GoogleTokenSource {
  getAccessToken: () => Promise<string>;
  connect: (scopeGroup: ScopeGroup) => Promise<void>;
  trySilentConnect: (scopeGroup?: ScopeGroup) => Promise<boolean>;
  hasSessionMarker: () => boolean;
  getAccountHint: () => string | null;
  revoke: () => Promise<void>;
  killToken: () => void;
  isConnected: () => boolean;
}

const SCOPES: Record<ScopeGroup, string> = {
  drive: SCOPES_DRIVE,
  calendar: SCOPES_CALENDAR,
};

/* ---------- Pemuatan GIS malas, satu kali (bawaan browser) ---------- */

let gisPromise: Promise<GisApi> | null = null;

function readWindowGis(): GisApi | null {
  if (typeof window === "undefined") return null;
  const g = (window as unknown as { google?: GisApi }).google;
  return g?.accounts?.oauth2 ? g : null;
}

function defaultLoadGis(): Promise<GisApi> {
  const existing = readWindowGis();
  if (existing) return Promise.resolve(existing);
  if (gisPromise) return gisPromise;
  gisPromise = new Promise<GisApi>((resolve, reject) => {
    if (typeof document === "undefined") {
      reject(
        new Error(
          "Google Identity Services hanya bisa dimuat di browser — lingkungan ini tidak punya document.",
        ),
      );
      return;
    }
    const script = document.createElement("script");
    script.src = GIS_SCRIPT_URL;
    script.async = true;
    script.defer = true;
    script.onload = () => {
      const g = readWindowGis();
      if (g) {
        resolve(g);
      } else {
        gisPromise = null;
        reject(
          new Error(
            "Skrip Google Identity Services termuat tetapi objek google.accounts.oauth2 tidak tersedia.",
          ),
        );
      }
    };
    script.onerror = () => {
      // Gagal muat tidak di-cache: connect berikutnya boleh mencoba lagi.
      gisPromise = null;
      reject(
        new Error(
          "Gagal memuat Google Identity Services (periksa koneksi internet) — belum terhubung ke Google.",
        ),
      );
    };
    document.head.appendChild(script);
  });
  return gisPromise;
}

/* ---------- Penanda sesi: penyimpanan lokal aman + petunjuk bawaan ---------- */

/** Pembungkus localStorage yang aman (pola readKey/writeKey App.tsx). */
export function createLocalSessionStorage(): SessionStorageLike {
  return {
    getItem: (key) => {
      try {
        return typeof localStorage === "undefined"
          ? null
          : localStorage.getItem(key);
      } catch {
        return null;
      }
    },
    setItem: (key, value) => {
      try {
        if (typeof localStorage !== "undefined") {
          localStorage.setItem(key, value);
        }
      } catch {
        /* penyimpanan penuh/ditolak — penanda bersifat oportunistik */
      }
    },
    removeItem: (key) => {
      try {
        if (typeof localStorage !== "undefined") {
          localStorage.removeItem(key);
        }
      } catch {
        /* abaikan */
      }
    },
  };
}

function hasLocalStorage(): boolean {
  try {
    return typeof localStorage !== "undefined" && localStorage != null;
  } catch {
    return false;
  }
}

/**
 * Petunjuk email bawaan produksi (keputusan Lead Q-1): Drive
 * about.get?fields=user memakai token yang baru terbit — di dalam
 * scope Drive S-01 yang sudah ada, TANPA scope OAuth baru. Gagal /
 * menolak -> null (penanda tetap ditulis dengan emailHint null).
 */
async function fetchDriveAccountHint(
  accessToken: string,
): Promise<string | null> {
  try {
    const res = await fetch(
      "https://www.googleapis.com/drive/v3/about?fields=user",
      { headers: { Authorization: `Bearer ${accessToken}` } },
    );
    if (!res.ok) return null;
    const data = (await res.json()) as {
      user?: { emailAddress?: string };
    };
    return data.user?.emailAddress ?? null;
  } catch {
    return null;
  }
}

interface SessionMarker {
  version: 1;
  connected: true;
  emailHint: string | null;
}

/* ---------- Pabrik sumber token ---------- */

export function createGoogleTokenSource(
  deps: GoogleTokenSourceDeps = {},
): GoogleTokenSource {
  const loadGis = deps.loadGis ?? defaultLoadGis;
  const now = deps.now ?? (() => Date.now());
  const clientId = deps.clientId ?? GOOGLE_CLIENT_ID;
  const expiryMarginMs = deps.expiryMarginMs ?? 60_000;
  // Penanda hanya ditulis bila ada penyimpanan nyata: injeksi tes,
  // atau localStorage browser. Di luar itu (mis. lingkungan node
  // tanpa injeksi) penanda nonaktif dan petunjuk tidak pernah
  // dipanggil — tidak ada akses jaringan dari jalur penanda.
  const storage: SessionStorageLike | null =
    deps.storage ?? (hasLocalStorage() ? createLocalSessionStorage() : null);
  const fetchAccountHint =
    deps.fetchAccountHint ?? fetchDriveAccountHint;

  // M-01: SATU-SATUNYA tempat token hidup — variabel modul/pabrik ini.
  let accessToken: string | null = null;
  let expiresAtMs = 0;

  function clear(): void {
    accessToken = null;
    expiresAtMs = 0;
  }

  function hasValidToken(): boolean {
    return accessToken != null && now() < expiresAtMs - expiryMarginMs;
  }

  /* ---------- Penanda sesi (A-03): HANYA data non-rahasia ---------- */

  function readMarker(): SessionMarker | null {
    if (!storage) return null;
    try {
      const raw = storage.getItem(SESSION_MARKER_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw) as Partial<SessionMarker>;
      if (!parsed || parsed.connected !== true) return null;
      return {
        version: 1,
        connected: true,
        emailHint:
          typeof parsed.emailHint === "string" ? parsed.emailHint : null,
      };
    } catch {
      // Penanda rusak = dianggap tidak ada penanda, tidak melempar.
      return null;
    }
  }

  function hasSessionMarker(): boolean {
    return readMarker() != null;
  }

  function getAccountHint(): string | null {
    return readMarker()?.emailHint ?? null;
  }

  function removeMarker(): void {
    if (!storage) return;
    try {
      storage.removeItem(SESSION_MARKER_KEY);
    } catch {
      /* abaikan */
    }
  }

  /**
   * Tulis penanda sesudah token berhasil diperoleh. Isi penanda
   * HANYA { version, connected, emailHint } — token yang dipakai
   * untuk mengambil petunjuk TIDAK PERNAH ditulis (M-01). Kegagalan
   * petunjuk/penyimpanan tidak menggagalkan koneksi.
   */
  async function persistMarker(token: string): Promise<void> {
    if (!storage) return;
    let emailHint: string | null = null;
    try {
      emailHint = await fetchAccountHint(token);
    } catch {
      emailHint = null;
    }
    const marker: SessionMarker = { version: 1, connected: true, emailHint };
    try {
      storage.setItem(SESSION_MARKER_KEY, JSON.stringify(marker));
    } catch {
      /* abaikan — penanda oportunistik, koneksi tetap sah */
    }
  }

  async function getAccessToken(): Promise<string> {
    // Sengaja TIDAK memuat GIS / memicu popup (O-03): panggilan data
    // tanpa token yang berlaku adalah keadaan "belum terhubung".
    if (!hasValidToken()) {
      clear();
      throw new GoogleNotConnectedError();
    }
    return accessToken as string;
  }

  /**
   * Inti perolehan token: TEPAT SATU initTokenClient + SATU
   * requestAccessToken. Dipakai connect() (gestur) dan
   * trySilentConnect() (senyap) dengan KONFIGURASI TERPISAH
   * (diagnosis Bimo P-0/K-1/K-2):
   * - Jalur gestur: requestAccessToken({ prompt: "" }) persis,
   *   tanpa login_hint — perilaku terbukti tidak berubah.
   * - Jalur senyap: requestAccessToken({ prompt: "none",
   *   login_hint: <emailHint penanda> }) — "none" adalah mode
   *   tanpa-UI terdokumentasi; login_hint dari penanda sesi
   *   (readMarker()?.emailHint, data non-rahasia — BUKAN
   *   kredensial, M-01 utuh). Bila emailHint null/kosong, kunci
   *   login_hint TIDAK dikirim sama sekali.
   */
  async function requestToken(
    scopeGroup: ScopeGroup,
    silent = false,
  ): Promise<void> {
    const scope = SCOPES[scopeGroup];
    let gis: GisApi;
    try {
      gis = await loadGis();
    } catch (err) {
      throw err instanceof Error
        ? err
        : new Error("Gagal memuat Google Identity Services.");
    }
    await new Promise<void>((resolve, reject) => {
      let settled = false;
      const fail = (err: Error) => {
        if (!settled) {
          settled = true;
          reject(err);
        }
      };
      const client = gis.accounts.oauth2.initTokenClient({
        client_id: clientId,
        scope,
        callback: (resp: GisTokenResponse) => {
          if (settled) return;
          settled = true;
          if (resp.error || !resp.access_token) {
            reject(
              new Error(
                `Hubungkan ke Google gagal${resp.error ? ` (${resp.error})` : ""}` +
                  `${resp.error_description ? `: ${resp.error_description}` : ""} — belum terhubung.`,
              ),
            );
            return;
          }
          const expiresInSec = Number(resp.expires_in ?? 3600);
          accessToken = resp.access_token;
          expiresAtMs =
            now() + (Number.isFinite(expiresInSec) ? expiresInSec : 3600) * 1000;
          resolve();
        },
        error_callback: (err) => {
          fail(
            new Error(
              `Hubungkan ke Google gagal${err?.type ? ` (${err.type})` : ""} — belum terhubung.`,
            ),
          );
        },
      });
      if (silent) {
        const emailHint = readMarker()?.emailHint;
        client.requestAccessToken(
          emailHint
            ? { prompt: "none", login_hint: emailHint }
            : { prompt: "none" },
        );
      } else {
        client.requestAccessToken({ prompt: "" });
      }
    });
  }

  async function connect(scopeGroup: ScopeGroup): Promise<void> {
    await requestToken(scopeGroup);
    // A-03: sesudah gestur berhasil, tulis penanda + petunjuk.
    await persistMarker(accessToken as string);
  }

  /**
   * Penyambungan ulang diam-diam (A-03): tanpa penanda -> resolve
   * false dan GIS TIDAK dimuat sama sekali. Dengan penanda -> tepat
   * satu percobaan senyap; gagal (respons error / error_callback /
   * GIS gagal muat) -> resolve false TANPA melempar, memori bersih,
   * tanpa percobaan kedua. Penanda DIPERTAHANKAN pada kegagalan
   * (keputusan Lead Q-2: kegagalan bisa sesaat).
   */
  async function trySilentConnect(
    scopeGroup: ScopeGroup = "drive",
  ): Promise<boolean> {
    if (!hasSessionMarker()) return false;
    try {
      await requestToken(scopeGroup, true);
    } catch {
      clear();
      return false;
    }
    await persistMarker(accessToken as string);
    return true;
  }

  async function revoke(): Promise<void> {
    // A-03: penanda dihapus pada SEMUA jalur revoke — termasuk
    // jalur tanpa token memori (app baru dibuka, pengguna menekan
    // Putuskan sebelum token sempat terbit).
    removeMarker();
    const token = accessToken;
    if (!token) {
      clear();
      return;
    }
    try {
      const gis = await loadGis();
      await new Promise<void>((resolve) => {
        gis.accounts.oauth2.revoke(token, () => resolve());
      });
    } finally {
      // M-05: memori dibersihkan apa pun hasil panggilan revoke.
      clear();
    }
  }

  function killToken(): void {
    // M-06: kait auto-lock — token mati seketika, tanpa panggilan GIS.
    // A-03: penanda SENGAJA TIDAK dihapus di sini — sesudah auto-lock
    // lalu buka PIN, trySilentConnect harus masih menemukan penanda.
    clear();
  }

  function isConnected(): boolean {
    return hasValidToken();
  }

  return {
    getAccessToken,
    connect,
    trySilentConnect,
    hasSessionMarker,
    getAccountHint,
    revoke,
    killToken,
    isConnected,
  };
}

/* ---------- Sumber token bawaan (singleton app) ---------- */

// Pengkabelan produksi A-03: storage lokal perangkat (pembungkus
// localStorage aman) + fetchAccountHint bawaan Drive about.get
// (keputusan Lead Q-1) — keduanya bawaan pabrik di atas, dinyatakan
// eksplisit di sini supaya titik kabelnya terbaca satu tempat.
export const googleTokenSource: GoogleTokenSource = createGoogleTokenSource({
  storage: createLocalSessionStorage(),
  fetchAccountHint: fetchDriveAccountHint,
});

/** Kontrak UI: token memori yang masih berlaku, atau lempar GoogleNotConnectedError. */
export const getAccessToken: () => Promise<string> =
  googleTokenSource.getAccessToken;

/** Kontrak UI (gestur pengguna): jalankan alur GIS untuk kelompok scope. */
export const connect: (scopeGroup: ScopeGroup) => Promise<void> =
  googleTokenSource.connect;

/** Kontrak UI (A-03): coba sambung ulang diam-diam bila penanda ada. */
export const trySilentConnect: (
  scopeGroup?: ScopeGroup,
) => Promise<boolean> = googleTokenSource.trySilentConnect;

/** Kontrak UI (A-03): apakah penanda sesi tersimpan di perangkat ini. */
export const hasSessionMarker: () => boolean =
  googleTokenSource.hasSessionMarker;

/** Kontrak UI (A-03): petunjuk email akun terakhir terhubung, bila ada. */
export const getAccountHint: () => string | null =
  googleTokenSource.getAccountHint;

/** Kontrak UI (tombol "Putuskan akses", M-05): cabut + bersihkan token. */
export const revoke: () => Promise<void> = googleTokenSource.revoke;

/** Kontrak UI (kait auto-lock App, M-06): bunuh token seketika. */
export const killToken: () => void = googleTokenSource.killToken;

/** Kontrak UI: apakah token memori masih berlaku saat ini. */
export const isConnected: () => boolean = googleTokenSource.isConnected;
