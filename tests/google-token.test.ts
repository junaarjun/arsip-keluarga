// Kelompok D — Sumber token GIS + konfigurasi Client ID + pemilih
// provider aktif (Tahap B, tugas Gilbert: aktifkan GoogleProvider).
//
// Seam yang diuji (kontrak untuk implementasi):
//   - src/data/google-config.ts mengekspor GOOGLE_CLIENT_ID (nilai
//     publik dari Jun, muncul TEPAT SATU KALI di seluruh src/),
//     SCOPES_DRIVE & SCOPES_CALENDAR (putusan S-01 Satria).
//   - src/data/google-token.ts mengekspor createGoogleTokenSource({
//     loadGis?, now?, clientId?, expiryMarginMs? }) dengan method
//     getAccessToken/connect/revoke/killToken/isConnected. Token
//     HANYA di memori modul (M-01); getAccessToken TIDAK memicu GIS;
//     tanpa token / token kedaluwarsa -> GoogleNotConnectedError.
//   - Mock HANYA di lapisan antarmuka GIS (loadGis disuntikkan),
//     setara pola FakeGoogleServer: bukan login Google asli.
//   - src/data/provider-select.ts: resolveProviderMode() — bawaan
//     (rilis) = "google"; hanya nilai persis "local" yang memilih
//     LocalProvider (mode dev).
//   - createGoogleProvider: respons 401/403 dari API Google memanggil
//     deps.onAuthError (pemilik token membuang token memori, M-04)
//     dan method tetap melempar Error terlihat — bukan retry diam.
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/* ---------- GIS tiruan (mock di batas sistem GIS) ---------- */

interface FakeTokenResponse {
  access_token?: string;
  expires_in?: number;
  scope?: string;
  error?: string;
  error_description?: string;
}

class FakeGis {
  initConfigs: Array<{
    client_id: string;
    scope: string;
    callback: (r: FakeTokenResponse) => void;
  }> = [];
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
          this.initConfigs.push(cfg);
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

async function loadModules() {
  const config = await import("../src/data/google-config");
  const token = await import("../src/data/google-token");
  const select = await import("../src/data/provider-select");
  return { config, token, select };
}

function walkSrc(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walkSrc(p));
    else if (entry.isFile()) out.push(p);
  }
  return out;
}

const SRC_DIR = new URL("../src", import.meta.url).pathname;

describe("D. Konfigurasi Google (satu titik, nilai Jun)", () => {
  it("D-01 GOOGLE_CLIENT_ID adalah Client ID yang diserahkan Jun; scope sesuai putusan S-01", async () => {
    const { config } = await loadModules();
    expect(config.GOOGLE_CLIENT_ID).toBe(
      "624964342067-4s0fnurerbpa5b0rhvvn2ngk5jim14p2.apps.googleusercontent.com",
    );
    expect(config.SCOPES_DRIVE).toBe("https://www.googleapis.com/auth/drive");
    expect(config.SCOPES_CALENDAR).toBe(
      "https://www.googleapis.com/auth/calendar.app.created",
    );
  });

  it("D-02 Client ID muncul tepat satu kali di seluruh src/ dan tidak ada clientId kosong tersisa", async () => {
    const files = walkSrc(SRC_DIR).filter((f) => statSync(f).isFile());
    let hits = 0;
    for (const f of files) {
      const text = readFileSync(f, "utf8");
      hits += text.split("apps.googleusercontent.com").length - 1;
      expect(text, f).not.toMatch(/clientId\s*:\s*""/);
      expect(text, f).not.toMatch(/client_id\s*:\s*""/);
    }
    expect(hits).toBe(1);
  });
});

describe("D. Sumber token GIS — memori saja, gestur saja", () => {
  it("D-03 getAccessToken tanpa token melempar 'belum terhubung' dan TIDAK memuat GIS sama sekali", async () => {
    const { token } = await loadModules();
    let gisLoads = 0;
    const src = token.createGoogleTokenSource({
      loadGis: async () => {
        gisLoads += 1;
        return new FakeGis().api;
      },
    });
    await expect(src.getAccessToken()).rejects.toThrow(/belum terhubung/i);
    await expect(src.getAccessToken()).rejects.toBeInstanceOf(
      token.GoogleNotConnectedError,
    );
    expect(gisLoads).toBe(0);
    expect(src.isConnected()).toBe(false);
  });

  it("D-04 connect('drive') menjalankan initTokenClient (client_id konfigurasi + scope Drive) dan requestAccessToken({prompt:''}); token sesudahnya tersedia", async () => {
    const { token, config } = await loadModules();
    const gis = new FakeGis();
    const src = token.createGoogleTokenSource({ loadGis: async () => gis.api });
    await src.connect("drive");
    expect(gis.initConfigs.length).toBe(1);
    expect(gis.initConfigs[0].client_id).toBe(config.GOOGLE_CLIENT_ID);
    expect(gis.initConfigs[0].scope).toBe(config.SCOPES_DRIVE);
    expect(gis.requestCalls).toEqual([{ prompt: "" }]);
    expect(await src.getAccessToken()).toBe("token-uji-bukan-kredensial");
    expect(src.isConnected()).toBe(true);
  });

  it("D-05 connect('calendar') meminta scope Calendar saja (inkremental O-04, terpisah dari Drive)", async () => {
    const { token, config } = await loadModules();
    const gis = new FakeGis();
    const src = token.createGoogleTokenSource({ loadGis: async () => gis.api });
    await src.connect("calendar");
    expect(gis.initConfigs[0].scope).toBe(config.SCOPES_CALENDAR);
    expect(gis.initConfigs[0].scope).not.toContain("auth/drive");
  });

  it("D-06 token kedaluwarsa (expires_in dihormati dengan margin aman) -> getAccessToken melempar 'belum terhubung'", async () => {
    const { token } = await loadModules();
    const gis = new FakeGis();
    let nowMs = 1_000_000;
    const src = token.createGoogleTokenSource({
      loadGis: async () => gis.api,
      now: () => nowMs,
    });
    await src.connect("drive");
    expect(await src.getAccessToken()).toBe("token-uji-bukan-kredensial");
    // Maju melewati umur token (3600 dtk) -> kedaluwarsa.
    nowMs += 3601_000;
    await expect(src.getAccessToken()).rejects.toThrow(/belum terhubung/i);
    expect(src.isConnected()).toBe(false);
  });

  it("D-07 killToken membersihkan token memori seketika (kait auto-lock M-06)", async () => {
    const { token } = await loadModules();
    const gis = new FakeGis();
    const src = token.createGoogleTokenSource({ loadGis: async () => gis.api });
    await src.connect("drive");
    expect(src.isConnected()).toBe(true);
    src.killToken();
    expect(src.isConnected()).toBe(false);
    await expect(src.getAccessToken()).rejects.toThrow(/belum terhubung/i);
  });

  it("D-08 revoke memanggil google.accounts.oauth2.revoke atas token memori lalu membersihkannya (M-05)", async () => {
    const { token } = await loadModules();
    const gis = new FakeGis();
    const src = token.createGoogleTokenSource({ loadGis: async () => gis.api });
    await src.connect("drive");
    await src.revoke();
    expect(gis.revokeCalls).toEqual(["token-uji-bukan-kredensial"]);
    expect(src.isConnected()).toBe(false);
    await expect(src.getAccessToken()).rejects.toThrow(/belum terhubung/i);
  });

  it("D-09 revoke tanpa token: selesai tanpa memanggil revoke GIS dan tanpa error", async () => {
    const { token } = await loadModules();
    const gis = new FakeGis();
    const src = token.createGoogleTokenSource({ loadGis: async () => gis.api });
    await expect(src.revoke()).resolves.toBeUndefined();
    expect(gis.revokeCalls).toEqual([]);
  });

  it("D-10 GIS gagal dimuat (offline) -> connect melempar Error terlihat dan tetap belum terhubung", async () => {
    const { token } = await loadModules();
    const src = token.createGoogleTokenSource({
      loadGis: async () => {
        throw new Error("gagal memuat GIS (tiruan offline)");
      },
    });
    await expect(src.connect("drive")).rejects.toThrow(Error);
    expect(src.isConnected()).toBe(false);
  });

  it("D-11 TokenResponse berisi error (izin ditolak) -> connect melempar Error terlihat, token tidak disimpan", async () => {
    const { token } = await loadModules();
    const gis = new FakeGis();
    gis.nextResponse = { error: "access_denied", error_description: "ditolak" };
    const src = token.createGoogleTokenSource({ loadGis: async () => gis.api });
    await expect(src.connect("drive")).rejects.toThrow(Error);
    expect(src.isConnected()).toBe(false);
  });
});

describe("D. Pemilih provider aktif — satu titik, rilis = Google", () => {
  it("D-12 bawaan (tanpa nilai / 'google' / nilai tak dikenal) = 'google'; hanya 'local' persis = 'local'", async () => {
    const { select } = await loadModules();
    expect(select.resolveProviderMode(undefined)).toBe("google");
    expect(select.resolveProviderMode("")).toBe("google");
    expect(select.resolveProviderMode("google")).toBe("google");
    expect(select.resolveProviderMode("acak")).toBe("google");
    expect(select.resolveProviderMode("local")).toBe("local");
  });
});

describe("D. GoogleProvider — 401/403 membuang token (M-04)", () => {
  it("D-13 respons 401 dari API: onAuthError dipanggil sekali dan method melempar Error terlihat", async () => {
    const { createGoogleProvider } = await import(
      "../src/data/google-provider"
    );
    let authErrors = 0;
    const p = createGoogleProvider({
      fetchFn: async () =>
        new Response(JSON.stringify({ error: { message: "unauthorized" } }), {
          status: 401,
        }),
      getAccessToken: async () => "token-uji-bukan-kredensial",
      onAuthError: () => {
        authErrors += 1;
      },
    });
    await expect(p.getIndex()).rejects.toThrow(Error);
    expect(authErrors).toBeGreaterThanOrEqual(1);
  });

  it("D-14 respons 403 dari API: onAuthError dipanggil dan method melempar Error terlihat", async () => {
    const { createGoogleProvider } = await import(
      "../src/data/google-provider"
    );
    let authErrors = 0;
    const p = createGoogleProvider({
      fetchFn: async () =>
        new Response(JSON.stringify({ error: { message: "forbidden" } }), {
          status: 403,
        }),
      getAccessToken: async () => "token-uji-bukan-kredensial",
      onAuthError: () => {
        authErrors += 1;
      },
    });
    await expect(p.getIndex()).rejects.toThrow(Error);
    expect(authErrors).toBeGreaterThanOrEqual(1);
  });
});
