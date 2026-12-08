// Kelompok G — Kontrak Jalur Senyap BARU (TDD A-02, fase MERAH).
//
// Spec BEKU Lead (diagnosis Bimo tahap-b/diagnosis-sesi-senyap-bimo.md
// keputusan P-0/K-1..K-5 + probe Rio tahap-b/probe-sesi-senyap-rio.md):
//   1. Jalur SENYAP (trySilentConnect) memakai konfigurasi TERPISAH
//      dari jalur gestur di dalam requestToken():
//        - requestAccessToken dipanggil dengan prompt: "none"
//          (mode tanpa-UI terdokumentasi) — BUKAN prompt: "" lagi.
//        - login_hint diteruskan dari emailHint penanda sesi, pada
//          panggilan requestAccessToken (OverridableTokenClientConfig
//          { prompt: "none", login_hint }); bila emailHint kosong/null
//          field login_hint DIHILANGKAN (tidak dikirim ""/null).
//   2. Jalur GESTUR (connect) TIDAK berubah:
//      requestAccessToken({ prompt: "" }), tanpa login_hint.
//   3. Kegagalan senyap (callback resp.error / error_callback,
//      termasuk type "popup_closed") tetap: resolve false, memori
//      token bersih, penanda DIPERTAHANKAN, tidak melempar, tepat
//      satu percobaan.
//   4. Keberhasilan senyap tetap menulis penanda (persistMarker).
//
// Keadaan saat berkas ini ditulis: implementasi google-token.ts
// masih memakai requestToken() bersama dengan prompt: "" untuk
// KEDUA jalur dan belum mengenal login_hint sama sekali. Maka:
//   - G-1, G-2, G-3 WAJIB MERAH sekarang — merahnya persis pada
//     argumen requestAccessToken jalur senyap (itulah kontrak baru).
//   - G-4 s.d. G-7 adalah PENJAGA: perilaku yang spec nyatakan TIDAK
//     berubah (gestur, semantik gagal/berhasil senyap) — WAJIB HIJAU
//     dari awal dan tetap hijau sesudah implementasi Gilbert.
// Bila G-1..G-3 hijau TANPA perubahan src/, kontrak ini tidak terbukti.
//
// Mock HANYA di batas sistem: GIS (loadGis injeksi, mencatat argumen
// initTokenClient + requestAccessToken persis), penyimpanan (storage
// injeksi Map), petunjuk email (fetchAccountHint injeksi). Tidak ada
// login Google asli; semua string token di sini data uji.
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
  dump(): string {
    return [...this.map.entries()].map(([k, v]) => `${k}=${v}`).join("\n");
  }
}

/* ---------- GIS tiruan pencatat argumen (batas sistem GIS) ---------- */

interface FakeTokenResponse {
  access_token?: string;
  expires_in?: number;
  error?: string;
  error_description?: string;
}

type FakeRequestOpts = {
  prompt?: string;
  scope?: string;
  login_hint?: string;
};

class FakeGis {
  initConfigs: Array<{
    client_id: string;
    scope: string;
    hasErrorCallback: boolean;
  }> = [];
  requestCalls: Array<FakeRequestOpts> = [];
  revokeCalls: string[] = [];
  nextResponse: FakeTokenResponse = {
    access_token: "token-uji-bukan-kredensial",
    expires_in: 3600,
  };
  /** Bila diisi: requestAccessToken memanggil error_callback GIS
   *  dengan error ini, BUKAN callback respons (jalur popup_closed). */
  errorCallbackError: { type?: string; message?: string } | null = null;

  api = {
    accounts: {
      oauth2: {
        initTokenClient: (cfg: {
          client_id: string;
          scope: string;
          callback: (r: FakeTokenResponse) => void;
          error_callback?: (err: { type?: string; message?: string }) => void;
        }) => {
          this.initConfigs.push({
            client_id: cfg.client_id,
            scope: cfg.scope,
            hasErrorCallback: typeof cfg.error_callback === "function",
          });
          return {
            requestAccessToken: (opts?: FakeRequestOpts) => {
              this.requestCalls.push(opts ?? {});
              if (this.errorCallbackError) {
                cfg.error_callback?.(this.errorCallbackError);
              } else {
                cfg.callback(this.nextResponse);
              }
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
const EMAIL_BARU = "keluarga-baru@example.invalid";
const TOKEN_GESTUR = "token-gestur-uji-bukan-kredensial";
const TOKEN_SENYAP = "token-senyap-uji-bukan-kredensial";

async function loadToken() {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return (await import("../src/data/google-token")) as any;
}

/** Tanam penanda sesi langsung di storage (bentuk A-03 persis). */
function seedMarker(
  storage: FakeStorage,
  markerKey: string,
  emailHint: string | null,
): void {
  storage.setItem(
    markerKey,
    JSON.stringify({ version: 1, connected: true, emailHint }),
  );
}

/** Sumber token "sesi sebelumnya": connect gestur menulis penanda. */
async function seedViaConnect(
  token: any,
  storage: FakeStorage,
  emailHint: string | null,
): Promise<void> {
  const gis = new FakeGis();
  gis.nextResponse = { access_token: TOKEN_GESTUR, expires_in: 3600 };
  const src = token.createGoogleTokenSource({
    loadGis: async () => gis.api,
    storage,
    fetchAccountHint: async () => emailHint,
  });
  await src.connect("drive");
}

describe("G. Jalur senyap baru — argumen requestAccessToken (kontrak P-0/K-1/K-2)", () => {
  it("G-1 senyap DENGAN emailHint: requestAccessToken persis {prompt:'none', login_hint:<email penanda>} — tepat satu init + satu request", async () => {
    const token = await loadToken();
    const storage = new FakeStorage();
    await seedViaConnect(token, storage, EMAIL_UJI);
    // "Refresh app": sumber BARU (memori kosong), storage sama.
    const gis2 = new FakeGis();
    gis2.nextResponse = { access_token: TOKEN_SENYAP, expires_in: 3600 };
    const src2 = token.createGoogleTokenSource({
      loadGis: async () => gis2.api,
      storage,
      fetchAccountHint: async () => EMAIL_UJI,
    });
    await expect(src2.trySilentConnect("drive")).resolves.toBe(true);
    expect(gis2.initConfigs.length).toBe(1);
    expect(gis2.requestCalls).toEqual([
      { prompt: "none", login_hint: EMAIL_UJI },
    ]);
  });

  it("G-2 senyap TANPA emailHint (penanda emailHint null): requestAccessToken persis {prompt:'none'} — kunci login_hint TIDAK ada", async () => {
    const token = await loadToken();
    const storage = new FakeStorage();
    seedMarker(storage, token.SESSION_MARKER_KEY, null);
    const gis = new FakeGis();
    gis.nextResponse = { access_token: TOKEN_SENYAP, expires_in: 3600 };
    const src = token.createGoogleTokenSource({
      loadGis: async () => gis.api,
      storage,
      fetchAccountHint: async () => null,
    });
    await expect(src.trySilentConnect("drive")).resolves.toBe(true);
    expect(gis.initConfigs.length).toBe(1);
    expect(gis.requestCalls).toEqual([{ prompt: "none" }]);
    expect(gis.requestCalls[0]).not.toHaveProperty("login_hint");
  });

  it("G-3 senyap dengan emailHint KOSONG (''): login_hint tetap DIHILANGKAN — requestAccessToken persis {prompt:'none'}", async () => {
    const token = await loadToken();
    const storage = new FakeStorage();
    seedMarker(storage, token.SESSION_MARKER_KEY, "");
    const gis = new FakeGis();
    gis.nextResponse = { access_token: TOKEN_SENYAP, expires_in: 3600 };
    const src = token.createGoogleTokenSource({
      loadGis: async () => gis.api,
      storage,
      fetchAccountHint: async () => null,
    });
    await expect(src.trySilentConnect("drive")).resolves.toBe(true);
    expect(gis.requestCalls).toEqual([{ prompt: "none" }]);
    expect(gis.requestCalls[0]).not.toHaveProperty("login_hint");
  });

  it("G-4 PENJAGA gestur: connect() tetap requestAccessToken({prompt:''}) persis, tanpa login_hint — walau penanda ber-emailHint sudah ada", async () => {
    const token = await loadToken();
    const storage = new FakeStorage();
    seedMarker(storage, token.SESSION_MARKER_KEY, EMAIL_UJI);
    const gis = new FakeGis();
    gis.nextResponse = { access_token: TOKEN_GESTUR, expires_in: 3600 };
    const src = token.createGoogleTokenSource({
      loadGis: async () => gis.api,
      storage,
      fetchAccountHint: async () => EMAIL_UJI,
    });
    await src.connect("drive");
    expect(gis.initConfigs.length).toBe(1);
    expect(gis.requestCalls).toEqual([{ prompt: "" }]);
    expect(gis.requestCalls[0]).not.toHaveProperty("login_hint");
    expect(await src.getAccessToken()).toBe(TOKEN_GESTUR);
  });
});

describe("G. Jalur senyap baru — semantik gagal/berhasil TIDAK berubah (penjaga spec butir 3–4)", () => {
  it("G-5 senyap gagal via callback resp.error: resolve false (tidak melempar), memori bersih, penanda + emailHint DIPERTAHANKAN, tepat satu percobaan", async () => {
    const token = await loadToken();
    const storage = new FakeStorage();
    await seedViaConnect(token, storage, EMAIL_UJI);
    const gis2 = new FakeGis();
    gis2.nextResponse = {
      error: "interaction_required",
      error_description: "senyap tidak bisa dipenuhi (tiruan)",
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
    expect(gis2.initConfigs.length).toBe(1);
    expect(gis2.requestCalls.length).toBe(1);
    // Penanda dipertahankan utuh (Q-2): kegagalan bisa sesaat.
    expect(src2.hasSessionMarker()).toBe(true);
    expect(src2.getAccountHint()).toBe(EMAIL_UJI);
    expect(storage.dump()).not.toContain(TOKEN_GESTUR);
    expect(storage.dump()).not.toContain(TOKEN_SENYAP);
  });

  it("G-6 senyap gagal via error_callback type 'popup_closed' (bukti probe Rio): resolve false, memori bersih, penanda DIPERTAHANKAN, tepat satu percobaan", async () => {
    const token = await loadToken();
    const storage = new FakeStorage();
    await seedViaConnect(token, storage, EMAIL_UJI);
    const gis2 = new FakeGis();
    gis2.errorCallbackError = {
      type: "popup_closed",
      message: "Popup window closed",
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
    expect(gis2.initConfigs.length).toBe(1);
    expect(gis2.requestCalls.length).toBe(1);
    expect(src2.hasSessionMarker()).toBe(true);
    expect(src2.getAccountHint()).toBe(EMAIL_UJI);
  });

  it("G-7 senyap berhasil: resolve true, token senyap berlaku di memori, penanda TERTULIS ULANG dari token baru (petunjuk diperbarui), token tidak menyentuh storage (M-01)", async () => {
    const token = await loadToken();
    const storage = new FakeStorage();
    await seedViaConnect(token, storage, EMAIL_UJI);
    const gis2 = new FakeGis();
    gis2.nextResponse = { access_token: TOKEN_SENYAP, expires_in: 3600 };
    const hintCalls: string[] = [];
    const src2 = token.createGoogleTokenSource({
      loadGis: async () => gis2.api,
      storage,
      fetchAccountHint: async (t: string) => {
        hintCalls.push(t);
        return EMAIL_BARU;
      },
    });
    await expect(src2.trySilentConnect("drive")).resolves.toBe(true);
    expect(src2.isConnected()).toBe(true);
    expect(await src2.getAccessToken()).toBe(TOKEN_SENYAP);
    // persistMarker berjalan atas token SENYAP: petunjuk diminta
    // dengan token baru dan penanda kini memuat emailHint baru.
    expect(hintCalls).toEqual([TOKEN_SENYAP]);
    expect(src2.hasSessionMarker()).toBe(true);
    expect(src2.getAccountHint()).toBe(EMAIL_BARU);
    const parsed = JSON.parse(
      storage.getItem(token.SESSION_MARKER_KEY) as string,
    );
    expect(parsed.emailHint).toBe(EMAIL_BARU);
    expect(storage.dump()).not.toContain(TOKEN_SENYAP);
  });
});
