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
  requestAccessToken: (opts?: { prompt?: string; scope?: string }) => void;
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

export interface GoogleTokenSourceDeps {
  /** Pemuatan GIS yang bisa disuntikkan (tes memakai tiruan). */
  loadGis?: () => Promise<GisApi>;
  /** Jam yang bisa disuntikkan (ms epoch); bawaan Date.now. */
  now?: () => number;
  /** Override client ID (bawaan: GOOGLE_CLIENT_ID dari konfigurasi). */
  clientId?: string;
  /** Margin aman sebelum kedaluwarsa (ms); bawaan 60 detik (M-03). */
  expiryMarginMs?: number;
}

export interface GoogleTokenSource {
  getAccessToken: () => Promise<string>;
  connect: (scopeGroup: ScopeGroup) => Promise<void>;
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

/* ---------- Pabrik sumber token ---------- */

export function createGoogleTokenSource(
  deps: GoogleTokenSourceDeps = {},
): GoogleTokenSource {
  const loadGis = deps.loadGis ?? defaultLoadGis;
  const now = deps.now ?? (() => Date.now());
  const clientId = deps.clientId ?? GOOGLE_CLIENT_ID;
  const expiryMarginMs = deps.expiryMarginMs ?? 60_000;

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

  async function getAccessToken(): Promise<string> {
    // Sengaja TIDAK memuat GIS / memicu popup (O-03): panggilan data
    // tanpa token yang berlaku adalah keadaan "belum terhubung".
    if (!hasValidToken()) {
      clear();
      throw new GoogleNotConnectedError();
    }
    return accessToken as string;
  }

  async function connect(scopeGroup: ScopeGroup): Promise<void> {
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
      client.requestAccessToken({ prompt: "" });
    });
  }

  async function revoke(): Promise<void> {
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
    clear();
  }

  function isConnected(): boolean {
    return hasValidToken();
  }

  return { getAccessToken, connect, revoke, killToken, isConnected };
}

/* ---------- Sumber token bawaan (singleton app) ---------- */

export const googleTokenSource: GoogleTokenSource = createGoogleTokenSource();

/** Kontrak UI: token memori yang masih berlaku, atau lempar GoogleNotConnectedError. */
export const getAccessToken: () => Promise<string> =
  googleTokenSource.getAccessToken;

/** Kontrak UI (gestur pengguna): jalankan alur GIS untuk kelompok scope. */
export const connect: (scopeGroup: ScopeGroup) => Promise<void> =
  googleTokenSource.connect;

/** Kontrak UI (tombol "Putuskan akses", M-05): cabut + bersihkan token. */
export const revoke: () => Promise<void> = googleTokenSource.revoke;

/** Kontrak UI (kait auto-lock App, M-06): bunuh token seketika. */
export const killToken: () => void = googleTokenSource.killToken;

/** Kontrak UI: apakah token memori masih berlaku saat ini. */
export const isConnected: () => boolean = googleTokenSource.isConnected;
