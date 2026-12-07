/* Arsip Keluarga — pin.ts
 * Modul keamanan PIN murni (F-01/F-02, kriteria final Satria
 * tahap-b/tinjauan-keamanan-tahap-b.md §2–§3).
 *
 * - KDF: PBKDF2-HMAC-SHA-256 via WebCrypto (crypto.subtle),
 *   iterasi 600.000, salt acak 16 byte dari crypto.getRandomValues,
 *   keluaran 256 bit, perbandingan waktu-konstan (akumulasi XOR).
 * - Format catatan berversi (version 2).
 * - Migrasi legacy: PIN benar terhadap hash SHA-256 polos lama ->
 *   catatan KDF baru; PIN salah -> null. Penghapusan kunci legacy
 *   adalah tanggung jawab pemanggil, hanya sesudah catatan baru
 *   terverifikasi (fungsi ini tidak menyentuh penyimpanan sama sekali).
 * - State percobaan MURNI ber-jam-suntik: semua fungsi waktu menerima
 *   `nowMs` sebagai argumen; tidak ada Date.now()/timer di modul ini
 *   selain cap waktu pembuatan catatan.
 *   Kunci sesudah 5 gagal beruntun; durasi kunci ke-n =
 *   min(30 * 2^(n-1), 1800) detik; sukses mereset penuh.
 */

export const PIN_KDF_ITERATIONS = 600_000;
export const AUTO_LOCK_TIMEOUT_MS = 300_000;

const PIN_RECORD_VERSION = 2;
const PIN_ALGORITHM = "PBKDF2-HMAC-SHA-256";
const SALT_BYTES = 16;
const HASH_BITS = 256;
const MAX_FAILURES_BEFORE_LOCK = 5;
const LOCK_BASE_SECONDS = 30;
const LOCK_MAX_SECONDS = 1800;

export interface PinRecord {
  version: number;
  algorithm: string;
  /** Alias Satria K-05: nama field KDF pada format catatan. */
  kdf: string;
  iterations: number;
  salt: string;
  hash: string;
  createdAt: string;
}

export interface PinAttemptState {
  failCount: number;
  lockCount: number;
  lockedUntil: number;
}

export interface LockStatus {
  locked: boolean;
  retryAfterMs: number;
  consecutiveFailures: number;
}

/* ---------- util base64 & byte (browser + node) ---------- */

function bytesToBase64(bytes: Uint8Array): string {
  let bin = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    bin += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(bin);
}

function base64ToBytes(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function utf8(text: string): Uint8Array {
  return new TextEncoder().encode(text);
}

/** Perbandingan waktu-konstan atas byte mentah (akumulasi XOR). */
function constantTimeEqual(a: Uint8Array, b: Uint8Array): boolean {
  let diff = a.length ^ b.length;
  const len = Math.max(a.length, b.length);
  for (let i = 0; i < len; i++) {
    diff |= (a[i % a.length] ?? 0) ^ (b[i % b.length] ?? 0);
  }
  // Panjang beda sudah tercermin di diff awal; loop di atas hanya
  // untuk menyamakan waktu proses pada panjang yang sama.
  return diff === 0 && a.length === b.length;
}

async function deriveBits(
  pin: string,
  salt: Uint8Array,
  iterations: number,
): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey(
    "raw",
    utf8(pin) as BufferSource,
    "PBKDF2",
    false,
    ["deriveBits"],
  );
  const bits = await crypto.subtle.deriveBits(
    {
      name: "PBKDF2",
      salt: salt as BufferSource,
      iterations,
      hash: "SHA-256",
    },
    key,
    HASH_BITS,
  );
  return new Uint8Array(bits);
}

async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", utf8(text) as BufferSource);
  return [...new Uint8Array(digest)]
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

/* ---------- catatan PIN (F-01) ---------- */

export async function createPinRecord(pin: string): Promise<PinRecord> {
  const salt = new Uint8Array(SALT_BYTES);
  crypto.getRandomValues(salt);
  const hash = await deriveBits(pin, salt, PIN_KDF_ITERATIONS);
  return {
    version: PIN_RECORD_VERSION,
    algorithm: PIN_ALGORITHM,
    kdf: PIN_ALGORITHM,
    iterations: PIN_KDF_ITERATIONS,
    salt: bytesToBase64(salt),
    hash: bytesToBase64(hash),
    createdAt: new Date().toISOString(),
  };
}

export async function verifyPin(
  pin: string,
  record: PinRecord,
): Promise<boolean> {
  try {
    if (!record || typeof record !== "object") return false;
    const iterations = Number(record.iterations);
    // K-02 Satria: catatan non-legacy di bawah lantai iterasi ditolak.
    if (!Number.isFinite(iterations) || iterations < PIN_KDF_ITERATIONS) {
      return false;
    }
    const algo = String(record.algorithm ?? record.kdf ?? "");
    if (!/PBKDF2/i.test(algo) || !/SHA-?256/i.test(algo)) return false;
    if (typeof record.salt !== "string" || typeof record.hash !== "string") {
      return false;
    }
    const salt = base64ToBytes(record.salt);
    const expected = base64ToBytes(record.hash);
    if (salt.length < 16 || expected.length < 32) return false;
    const actual = await deriveBits(pin, salt, iterations);
    return constantTimeEqual(actual, expected);
  } catch {
    return false;
  }
}

export function serializePinRecord(record: PinRecord): string {
  return JSON.stringify(record);
}

export function isLegacyPinRecord(raw: string | null): boolean {
  if (typeof raw !== "string") return false;
  return /^[0-9a-fA-F]{64}$/.test(raw.trim());
}

export function parsePinRecord(
  raw: string | null,
): PinRecord | { legacy: true } | null {
  if (raw == null) return null;
  const trimmed = String(raw).trim();
  if (!trimmed) return null;
  if (isLegacyPinRecord(trimmed)) return { legacy: true };
  try {
    const parsed = JSON.parse(trimmed) as Partial<PinRecord>;
    if (
      parsed &&
      typeof parsed === "object" &&
      typeof parsed.version === "number" &&
      parsed.version >= 2 &&
      typeof parsed.salt === "string" &&
      typeof parsed.hash === "string" &&
      typeof parsed.iterations === "number"
    ) {
      const algorithm = String(parsed.algorithm ?? parsed.kdf ?? PIN_ALGORITHM);
      return {
        version: parsed.version,
        algorithm,
        kdf: String(parsed.kdf ?? algorithm),
        iterations: parsed.iterations,
        salt: parsed.salt,
        hash: parsed.hash,
        createdAt: String(parsed.createdAt ?? ""),
      };
    }
    return null; // versi/format tak dikenal: gagal tertutup (K-05)
  } catch {
    return null;
  }
}

export async function migrateLegacyPinRecord(
  pin: string,
  raw: string,
): Promise<PinRecord | null> {
  if (!isLegacyPinRecord(raw)) return null;
  const actualHex = await sha256Hex(pin);
  const expectedHex = String(raw).trim().toLowerCase();
  const a = utf8(actualHex);
  const b = utf8(expectedHex);
  if (!constantTimeEqual(a, b)) return null;
  return createPinRecord(pin);
}

/* ---------- state percobaan & kunci (F-02) ---------- */

export function createAttemptState(): PinAttemptState {
  return { failCount: 0, lockCount: 0, lockedUntil: 0 };
}

function normalizeState(state: unknown): PinAttemptState {
  if (!state || typeof state !== "object") return createAttemptState();
  const s = state as Record<string, unknown>;
  const num = (v: unknown, fallback: number) =>
    typeof v === "number" && Number.isFinite(v) && v >= 0 ? v : fallback;
  return {
    failCount: num(s.failCount ?? s.consecutiveFailures, 0),
    lockCount: num(s.lockCount, 0),
    lockedUntil: num(s.lockedUntil, 0),
  };
}

export function recordFailedAttempt(
  state: PinAttemptState,
  nowMs: number,
): PinAttemptState {
  const s = normalizeState(state);
  // Selama lockout, entri tidak diterima dan tidak dihitung (L-02).
  if (s.lockedUntil > nowMs) return { ...s };
  const failCount = s.failCount + 1;
  if (failCount >= MAX_FAILURES_BEFORE_LOCK) {
    const lockCount = s.lockCount + 1;
    const seconds = Math.min(
      LOCK_BASE_SECONDS * 2 ** (lockCount - 1),
      LOCK_MAX_SECONDS,
    );
    return {
      failCount: 0,
      lockCount,
      lockedUntil: nowMs + seconds * 1000,
    };
  }
  return { failCount, lockCount: s.lockCount, lockedUntil: 0 };
}

export function recordSuccessfulAttempt(
  _state: PinAttemptState,
): PinAttemptState {
  // L-04: sukses mereset penuh (failCount, lockCount, lockedUntil).
  return createAttemptState();
}

export function getLockStatus(
  state: PinAttemptState,
  nowMs: number,
): LockStatus {
  const s = normalizeState(state);
  if (s.lockedUntil > nowMs) {
    return {
      locked: true,
      retryAfterMs: s.lockedUntil - nowMs,
      consecutiveFailures: s.failCount,
    };
  }
  return { locked: false, retryAfterMs: 0, consecutiveFailures: s.failCount };
}

export function serializeAttemptState(state: PinAttemptState): string {
  return JSON.stringify(normalizeState(state));
}

export function parseAttemptState(raw: string | null): PinAttemptState {
  if (raw == null) return createAttemptState();
  try {
    const parsed: unknown = JSON.parse(String(raw));
    if (!parsed || typeof parsed !== "object") return createAttemptState();
    const s = parsed as Record<string, unknown>;
    const valid = (v: unknown) =>
      typeof v === "number" && Number.isFinite(v) && v >= 0;
    const failRaw = s.failCount ?? s.consecutiveFailures;
    if (!valid(failRaw) || !valid(s.lockCount ?? 0) || !valid(s.lockedUntil ?? 0)) {
      // Ada field inti yang rusak -> keadaan awal tak terkunci
      // (A-18: data rusak tidak mengunci pengguna selamanya).
      if (failRaw !== undefined && !valid(failRaw)) return createAttemptState();
    }
    return normalizeState(parsed);
  } catch {
    return createAttemptState();
  }
}

/* ---------- auto-lock (F-02, design.md §2) ---------- */

export function shouldAutoLock(
  lastActiveAtMs: number,
  nowMs: number,
  timeoutMs: number = AUTO_LOCK_TIMEOUT_MS,
): boolean {
  if (!Number.isFinite(lastActiveAtMs) || !Number.isFinite(nowMs)) return false;
  return nowMs - lastActiveAtMs >= timeoutMs;
}
