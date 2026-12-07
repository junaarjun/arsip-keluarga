// Kelompok A — Pengerasan PIN (F-01/F-02) — Arsip Keluarga Tahap B.
//
// Seam yang diuji (kontrak untuk implementasi, lihat
// tahap-b/rencana-uji-tahap-b.md §3):
//   modul BARU app-heroui/src/lib/pin.ts, fungsi publik:
//     createPinRecord(pin)            -> Promise<PinRecord>
//     verifyPin(pin, record)          -> Promise<boolean>
//     serializePinRecord(record)      -> string
//     parsePinRecord(raw)             -> PinRecord | {legacy:true,...} | null
//     isLegacyPinRecord(raw)          -> boolean
//     migrateLegacyPinRecord(pin,raw) -> Promise<PinRecord | null>
//     createAttemptState()            -> PinAttemptState
//     recordFailedAttempt(state, now) -> PinAttemptState
//     recordSuccessfulAttempt(state)  -> PinAttemptState
//     getLockStatus(state, now)       -> {locked, retryAfterMs, ...}
//     serializeAttemptState(state) / parseAttemptState(raw)
//     shouldAutoLock(lastActiveAt, now, timeoutMs?) -> boolean
//     konstanta: PIN_KDF_ITERATIONS, AUTO_LOCK_TIMEOUT_MS
//
// Modul itu BELUM ADA — kegagalan "belum dimuat" di bawah adalah merah
// yang sah (implementasi belum ditulis), bukan harness rusak; harness
// dibuktikan terpisah oleh tests/harness.test.ts.
//
// Nilai harapan berasal dari acuan independen: tinjauan Satria Tahap A
// (PBKDF2-HMAC-SHA-256 >= 600.000 iterasi OWASP, salt >= 128 bit) dan
// design.md §2 (auto-lock ±5 menit). Tes memeriksa PERILAKU lewat
// interface publik (buat -> verifikasi benar/salah), bukan menghitung
// ulang PBKDF2 dengan cara yang sama seperti implementasi.
import { beforeAll, describe, expect, it } from "vitest";

type PinModule = Record<string, unknown>;
let pin: PinModule | null = null;
let loadError: unknown = null;

beforeAll(async () => {
  try {
    pin = (await import("../src/lib/pin")) as PinModule;
  } catch (err) {
    loadError = err;
    pin = null;
  }
});

function mod(): PinModule {
  if (!pin) {
    throw new Error(
      "SEAM BELUM ADA: src/lib/pin.ts belum dapat dimuat " +
        `(${loadError instanceof Error ? loadError.message : String(loadError)}). ` +
        "Ini merah implementasi F-01/F-02, bukan kegagalan harness.",
    );
  }
  return pin;
}

function fn(name: string): (...args: never[]) => unknown {
  const m = mod();
  const f = m[name];
  if (typeof f !== "function") {
    throw new Error(`SEAM KURANG: src/lib/pin.ts tidak mengekspor fungsi ${name}()`);
  }
  return f as (...args: never[]) => unknown;
}

interface PinRecordLike {
  version?: unknown;
  algorithm?: unknown;
  iterations?: unknown;
  salt?: unknown;
  hash?: unknown;
}

const PIN_BENAR = "123456";
const PIN_SALAH = "654321";
// SHA-256("123456") — literal independen (lihat harness H-01).
const LEGACY_SHA256_123456 =
  "8d969eef6ecad3c29a3a629280e686cf0c3f5d5a86aff3ca12020c923adc6c92";

describe("A. Pengerasan PIN — catatan KDF (F-01)", () => {
  it("A-01 createPinRecord menghasilkan catatan berversi dengan algoritma PBKDF2-HMAC-SHA-256", async () => {
    const rec = (await fn("createPinRecord")(PIN_BENAR)) as PinRecordLike;
    expect(typeof rec.version).toBe("number");
    expect(rec.version as number).toBeGreaterThanOrEqual(2);
    expect(String(rec.algorithm)).toMatch(/PBKDF2/i);
    expect(String(rec.algorithm)).toMatch(/SHA-?256/i);
  });

  it("A-02 iterasi KDF minimal 600.000 (rujukan OWASP pada tinjauan Satria)", async () => {
    const rec = (await fn("createPinRecord")(PIN_BENAR)) as PinRecordLike;
    expect(typeof rec.iterations).toBe("number");
    expect(rec.iterations as number).toBeGreaterThanOrEqual(600_000);
    const konst = mod()["PIN_KDF_ITERATIONS"];
    if (konst !== undefined) {
      expect(konst as number).toBeGreaterThanOrEqual(600_000);
      expect(rec.iterations).toBe(konst);
    }
  });

  it("A-03 salt acak minimal 128 bit dan berbeda antar catatan untuk PIN yang sama", async () => {
    const a = (await fn("createPinRecord")(PIN_BENAR)) as PinRecordLike;
    const b = (await fn("createPinRecord")(PIN_BENAR)) as PinRecordLike;
    expect(typeof a.salt).toBe("string");
    // Kontrak seam: salt base64; 16 byte -> 24 karakter base64.
    expect(Buffer.from(String(a.salt), "base64").length).toBeGreaterThanOrEqual(16);
    expect(a.salt).not.toBe(b.salt);
    expect(a.hash).not.toBe(b.hash);
  });

  it("A-04 hash catatan bukan SHA-256 polos atas PIN dan bukan PIN itu sendiri", async () => {
    const rec = (await fn("createPinRecord")(PIN_BENAR)) as PinRecordLike;
    expect(rec.hash).not.toBe(LEGACY_SHA256_123456);
    expect(rec.hash).not.toBe(PIN_BENAR);
    expect(Buffer.from(String(rec.hash), "base64").length).toBeGreaterThanOrEqual(32);
  });

  it("A-05 verifyPin menerima PIN yang benar terhadap catatannya sendiri", async () => {
    const rec = await fn("createPinRecord")(PIN_BENAR);
    expect(await fn("verifyPin")(PIN_BENAR, rec)).toBe(true);
  });

  it("A-06 verifyPin menolak PIN yang salah", async () => {
    const rec = await fn("createPinRecord")(PIN_BENAR);
    expect(await fn("verifyPin")(PIN_SALAH, rec)).toBe(false);
  });

  it("A-07 verifyPin menolak catatan yang hash-nya diubah (tamper)", async () => {
    const rec = (await fn("createPinRecord")(PIN_BENAR)) as PinRecordLike;
    const tampered = { ...rec, hash: Buffer.alloc(32, 7).toString("base64") };
    expect(await fn("verifyPin")(PIN_BENAR, tampered)).toBe(false);
  });

  it("A-08 catatan bertahan round-trip serialize -> parse dan tetap terverifikasi", async () => {
    const rec = await fn("createPinRecord")(PIN_BENAR);
    const raw = fn("serializePinRecord")(rec) as string;
    expect(typeof raw).toBe("string");
    expect(raw).not.toBe(LEGACY_SHA256_123456);
    const parsed = fn("parsePinRecord")(raw);
    expect(parsed).not.toBeNull();
    expect(await fn("verifyPin")(PIN_BENAR, parsed)).toBe(true);
  });
});

describe("A. Pengerasan PIN — migrasi hash lama (F-01)", () => {
  it("A-09 isLegacyPinRecord mengenali string SHA-256 polos format lama", () => {
    expect(fn("isLegacyPinRecord")(LEGACY_SHA256_123456)).toBe(true);
  });

  it("A-10 isLegacyPinRecord menolak catatan berversi baru", async () => {
    const rec = await fn("createPinRecord")(PIN_BENAR);
    const raw = fn("serializePinRecord")(rec) as string;
    expect(fn("isLegacyPinRecord")(raw)).toBe(false);
  });

  it("A-11 migrasi pada PIN benar: hash lama terverifikasi lalu diganti catatan KDF yang lolos verifyPin", async () => {
    const migrated = (await fn("migrateLegacyPinRecord")(
      PIN_BENAR,
      LEGACY_SHA256_123456,
    )) as PinRecordLike | null;
    expect(migrated).not.toBeNull();
    expect(migrated!.iterations as number).toBeGreaterThanOrEqual(600_000);
    expect(await fn("verifyPin")(PIN_BENAR, migrated)).toBe(true);
  });

  it("A-12 migrasi pada PIN salah menghasilkan null (tidak ada catatan baru)", async () => {
    const migrated = await fn("migrateLegacyPinRecord")(
      PIN_SALAH,
      LEGACY_SHA256_123456,
    );
    expect(migrated).toBeNull();
  });
});

describe("A. Pengerasan PIN — batas percobaan & kunci (F-02)", () => {
  const T0 = 1_700_000_000_000;

  it("A-13 empat gagal beruntun belum mengunci; percobaan berikutnya masih diizinkan statusnya", () => {
    let s = fn("createAttemptState")() as never;
    for (let i = 0; i < 4; i++) s = fn("recordFailedAttempt")(s, T0 + i * 1000) as never;
    const status = fn("getLockStatus")(s, T0 + 4000) as { locked: boolean };
    expect(status.locked).toBe(false);
  });

  it("A-14 gagal ke-5 beruntun mengunci dengan jeda 30 detik (acuan Satria)", () => {
    let s = fn("createAttemptState")() as never;
    for (let i = 0; i < 5; i++) s = fn("recordFailedAttempt")(s, T0 + i * 1000) as never;
    const atLock = fn("getLockStatus")(s, T0 + 4000) as {
      locked: boolean;
      retryAfterMs: number;
    };
    expect(atLock.locked).toBe(true);
    expect(atLock.retryAfterMs).toBeGreaterThan(25_000);
    expect(atLock.retryAfterMs).toBeLessThanOrEqual(30_000);
    const after = fn("getLockStatus")(s, T0 + 4000 + 31_000) as { locked: boolean };
    expect(after.locked).toBe(false);
  });

  it("A-15 kunci berikutnya sesudah kunci pertama lebih lama (naik eksponensial)", () => {
    let s = fn("createAttemptState")() as never;
    for (let i = 0; i < 5; i++) s = fn("recordFailedAttempt")(s, T0 + i * 1000) as never;
    const first = fn("getLockStatus")(s, T0 + 4000) as { retryAfterMs: number };
    const t1 = T0 + 4000 + first.retryAfterMs + 1000; // sesudah kunci pertama lepas
    for (let i = 0; i < 5; i++) s = fn("recordFailedAttempt")(s, t1 + i * 1000) as never;
    const second = fn("getLockStatus")(s, t1 + 4000) as {
      locked: boolean;
      retryAfterMs: number;
    };
    expect(second.locked).toBe(true);
    expect(second.retryAfterMs).toBeGreaterThan(first.retryAfterMs);
  });

  it("A-16 keberhasilan masuk mereset penghitung gagal beruntun", () => {
    let s = fn("createAttemptState")() as never;
    for (let i = 0; i < 4; i++) s = fn("recordFailedAttempt")(s, T0 + i * 1000) as never;
    s = fn("recordSuccessfulAttempt")(s) as never;
    for (let i = 0; i < 4; i++) s = fn("recordFailedAttempt")(s, T0 + 10_000 + i * 1000) as never;
    const status = fn("getLockStatus")(s, T0 + 14_000) as { locked: boolean };
    expect(status.locked).toBe(false);
  });

  it("A-17 status percobaan bertahan round-trip serialize -> parse (persisten antar sesi)", () => {
    let s = fn("createAttemptState")() as never;
    for (let i = 0; i < 5; i++) s = fn("recordFailedAttempt")(s, T0 + i * 1000) as never;
    const raw = fn("serializeAttemptState")(s) as string;
    expect(typeof raw).toBe("string");
    const restored = fn("parseAttemptState")(raw);
    const status = fn("getLockStatus")(restored, T0 + 4000) as { locked: boolean };
    expect(status.locked).toBe(true);
  });

  it("A-18 parseAttemptState atas data rusak/null menghasilkan keadaan awal yang tidak terkunci", () => {
    const restored = fn("parseAttemptState")(null);
    const status = fn("getLockStatus")(restored, T0) as { locked: boolean };
    expect(status.locked).toBe(false);
  });
});

describe("A. Pengerasan PIN — auto-lock (F-02, design.md §2)", () => {
  const T0 = 1_700_000_000_000;

  it("A-19 timeout auto-lock baku adalah ±5 menit (300.000 ms)", () => {
    const konst = mod()["AUTO_LOCK_TIMEOUT_MS"];
    expect(konst).toBe(300_000);
  });

  it("A-20 belum auto-lock pada 4 menit tidak aktif; terkunci pada 6 menit", () => {
    expect(fn("shouldAutoLock")(T0, T0 + 4 * 60_000)).toBe(false);
    expect(fn("shouldAutoLock")(T0, T0 + 6 * 60_000)).toBe(true);
  });

  it("A-21 aktivitas terbaru menunda auto-lock (jendela dihitung dari aktivitas terakhir)", () => {
    const lastActive = T0 + 10 * 60_000;
    expect(fn("shouldAutoLock")(lastActive, lastActive + 60_000)).toBe(false);
  });
});
