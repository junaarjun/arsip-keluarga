import { useCallback, useEffect, useRef, useState } from "react";
import { Toast } from "@heroui/react/toast";
import {
  connect,
  GoogleNotConnectedError,
  isConnected,
  killToken,
  resolveProviderMode,
  trySilentConnect,
  useArsipData,
  useIndex,
} from "./data";
import type { ArsipDocument } from "./data";
import {
  BottomNav,
  GoogleConnectionBanner,
  OfflineBanner,
  PinPad,
  StaleBanner,
  VIEW_TITLES,
} from "./components/chrome";
import type { View } from "./components/chrome";
import { DRAFT_LABEL } from "./lib/ui";
import {
  createAttemptState,
  createPinRecord,
  getLockStatus,
  isLegacyPinRecord,
  migrateLegacyPinRecord,
  parseAttemptState,
  parsePinRecord,
  recordFailedAttempt,
  recordSuccessfulAttempt,
  serializeAttemptState,
  serializePinRecord,
  shouldAutoLock,
  verifyPin,
} from "./lib/pin";
import { Beranda } from "./views/Beranda";
import { Dokumen } from "./views/Dokumen";
import { Detail } from "./views/Detail";
import { Tambah } from "./views/Tambah";
import { Album } from "./views/Album";
import { Pengaturan } from "./views/Pengaturan";

/* ------------------------------------------------------------------ */
/* Gerbang PIN — Tahap B (F-01/F-02, kriteria Satria di               */
/* tahap-b/tinjauan-keamanan-tahap-b.md §2–§3).                        */
/*                                                                     */
/* Logika kriptografi & aturan kunci TIDAK tinggal di berkas ini:      */
/* semuanya lewat seam murni src/lib/pin.ts (Gilbert; kontrak di       */
/* tests/pin.test.ts). Berkas ini hanya mengkabelkan seam itu ke       */
/* penyimpanan lokal + UI PinGate:                                     */
/*   - catatan PIN v2  : localStorage "arsip-keluarga-pin-v2"          */
/*                       (isi = serializePinRecord, K-05)              */
/*   - catatan legacy  : localStorage "arsip-keluarga-pin-hash"        */
/*                       (SHA-256 polos lama; dimigrasikan pada login   */
/*                       sukses pertama, §2.3)                         */
/*   - keadaan guard   : localStorage "arsip-keluarga-pin-guard-v1"    */
/*                       (isi = serializeAttemptState, L-03)           */
/* Bentuk/visual pad PIN tidak berubah (keputusan Jun 6 Des 20:54:     */
/* tombol pad dibiarkan oval penuh — observasi Frank DITERIMA).        */
/* ------------------------------------------------------------------ */

const PIN_V2_KEY = "arsip-keluarga-pin-v2";
const PIN_LEGACY_KEY = "arsip-keluarga-pin-hash";
const PIN_GUARD_KEY = "arsip-keluarga-pin-guard-v1";

type PinRecordT = Awaited<ReturnType<typeof createPinRecord>>;
type AttemptStateT = ReturnType<typeof createAttemptState>;

function readKey(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function writeKey(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {
    /* penyimpanan penuh/ditolak — pemanggil memeriksa baca-ulang bila kritis */
  }
}

function removeKey(key: string): void {
  try {
    localStorage.removeItem(key);
  } catch {
    /* abaikan */
  }
}

function pinRecordExists(): boolean {
  return readKey(PIN_V2_KEY) != null || readKey(PIN_LEGACY_KEY) != null;
}

function guardRawIsCorrupt(raw: string): boolean {
  try {
    JSON.parse(raw);
    return false;
  } catch {
    return true;
  }
}

/**
 * L-05 (Satria): catatan PIN ada tetapi guard hilang/rusak total =
 * indikasi utak-atik → mulai dari lockout awal 60 detik, BUKAN dari
 * keadaan bersih. Seam pin.ts tidak menyediakan API "kunci sekarang",
 * jadi lockout disintesis lewat jalur publiknya: 5 kegagalan pada cap
 * waktu +30 detik menghasilkan lockedUntil = sekarang + 60 detik
 * (durasi kunci pertama 30 detik dihitung dari kegagalan ke-5).
 * Ini perilaku lapisan penyimpanan/pengkabelan, bukan aturan seam.
 */
function synthesizeTamperLock(now: number): AttemptStateT {
  let s = createAttemptState();
  const t = now + 30_000;
  for (let i = 0; i < 5; i++) s = recordFailedAttempt(s, t);
  return s;
}

function loadInitialAttemptState(): AttemptStateT {
  const raw = readKey(PIN_GUARD_KEY);
  if (raw != null && !guardRawIsCorrupt(raw)) {
    return parseAttemptState(raw);
  }
  if (pinRecordExists()) {
    // Guard hilang (raw null) atau rusak total (JSON tidak terbaca)
    // padahal catatan PIN ada → L-05.
    return synthesizeTamperLock(Date.now());
  }
  // Belum ada catatan PIN (pembuatan pertama) atau guard rusak tanpa
  // catatan: keadaan awal bersih memang sah di sini.
  return parseAttemptState(raw);
}

/** Klasifikasi catatan v2 tersimpan: "ok" | "legacy" | "error". */
function classifyV2Record(raw: string): "ok" | "legacy" | "error" {
  try {
    if (isLegacyPinRecord(raw)) return "legacy";
    const parsed = parsePinRecord(raw);
    if (parsed == null) return "error";
    if ((parsed as { legacy?: unknown }).legacy) return "legacy";
    return "ok";
  } catch {
    return "error";
  }
}

function fmtCountdown(ms: number): string {
  const totalSec = Math.max(1, Math.ceil(ms / 1000));
  const min = Math.floor(totalSec / 60);
  const sec = totalSec % 60;
  if (min <= 0) return `${sec} detik`;
  return `${min} menit ${sec} detik`;
}

type PinMode = "create" | "confirm" | "enter" | "error";

function PinGate({ onUnlock }: { onUnlock: () => void }) {
  const [entered, setEntered] = useState("");
  const [mode, setMode] = useState<PinMode>(() => {
    const v2 = readKey(PIN_V2_KEY);
    if (v2 != null) {
      const cls = classifyV2Record(v2);
      // K-05: format tak dikenal/JSON rusak = gagal tertutup (mode
      // error), BUKAN diam-diam jatuh ke mode buat-baru.
      return cls === "error" ? "error" : "enter";
    }
    return readKey(PIN_LEGACY_KEY) != null ? "enter" : "create";
  });
  const [pending, setPending] = useState("");
  const [message, setMessage] = useState("");
  const [shake, setShake] = useState(false);
  const [attemptState, setAttemptState] = useState<AttemptStateT>(
    loadInitialAttemptState,
  );
  // Detak jam untuk hitung mundur lockout + status kunci turunan.
  const [nowMs, setNowMs] = useState(() => Date.now());
  const busyRef = useRef(false);

  useEffect(() => {
    const id = setInterval(() => setNowMs(Date.now()), 500);
    return () => clearInterval(id);
  }, []);

  // Persistensi guard: keadaan awal (termasuk lockout utak-atik L-05)
  // ditulis sekali saat gerbang tampil; perubahan berikutnya ditulis
  // pada setiap perubahan lewat persistGuard().
  useEffect(() => {
    writeKey(PIN_GUARD_KEY, serializeAttemptState(attemptState));
    // Hanya pada mount — perubahan selanjutnya lewat persistGuard.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const persistGuard = useCallback((s: AttemptStateT) => {
    setAttemptState(s);
    writeKey(PIN_GUARD_KEY, serializeAttemptState(s));
  }, []);

  const lockStatus = getLockStatus(attemptState, nowMs);
  // Lockout hanya mengikat mode masuk; pembuatan pertama (belum ada
  // catatan) tidak pernah terkunci (L-01).
  const padLocked = mode === "enter" && lockStatus.locked;
  const padBlocked = padLocked || mode === "error";

  const doShake = () => {
    setShake(true);
    setTimeout(() => setShake(false), 450);
  };

  const successUnlock = useCallback(
    (state: AttemptStateT) => {
      // L-04: satu verifikasi sukses mereset penghitung ke nol.
      persistGuard(recordSuccessfulAttempt(state));
      setEntered("");
      setMessage("");
      onUnlock();
    },
    [onUnlock, persistGuard],
  );

  const failAttempt = useCallback(
    (state: AttemptStateT) => {
      const now = Date.now();
      const next = recordFailedAttempt(state, now);
      persistGuard(next);
      setEntered("");
      // Bila kegagalan ini memicu lockout, hitung mundur mengambil alih
      // area pesan (lihat render) — pesan "PIN salah" tidak ditumpuk.
      setMessage(getLockStatus(next, now).locked ? "" : "PIN salah. Coba lagi.");
      doShake();
    },
    [persistGuard],
  );

  /**
   * Jalur legacy (SHA-256 polos): PIN dibuktikan lewat
   * migrateLegacyPinRecord, lalu urutan wajib Satria §2.3 —
   * tulis catatan v2 → baca ulang & verifikasi dari v2 → baru hapus
   * kunci lama. Bila migrasi gagal di tengah (exception / verifikasi
   * ulang gagal), sesi TETAP terbuka untuk kali ini dan kunci lama
   * DIPERTAHANKAN — kegagalan migrasi tidak boleh mengunci keluarga
   * dari app-nya sendiri; migrasi dicoba lagi pada login berikutnya.
   */
  const attemptLegacyUnlock = useCallback(
    async (pin: string, raw: string, state: AttemptStateT) => {
      let migrated: PinRecordT | null = null;
      try {
        migrated = await migrateLegacyPinRecord(pin, raw);
      } catch {
        migrated = null;
      }
      if (!migrated) {
        // PIN salah terhadap legacy = jalur gagal biasa (dihitung F-02).
        failAttempt(state);
        return;
      }
      let persisted = false;
      try {
        writeKey(PIN_V2_KEY, serializePinRecord(migrated));
        const reread = readKey(PIN_V2_KEY);
        if (reread != null && classifyV2Record(reread) === "ok") {
          const reparsed = parsePinRecord(reread);
          if (reparsed && !(reparsed as { legacy?: unknown }).legacy) {
            persisted = await verifyPin(pin, reparsed as PinRecordT);
          }
        }
      } catch {
        persisted = false;
      }
      if (persisted) {
        removeKey(PIN_LEGACY_KEY);
      }
      // persisted maupun tidak: PIN sudah terbukti benar → buka sesi.
      successUnlock(state);
    },
    [failAttempt, successUnlock],
  );

  const handleComplete = useCallback(
    async (pin: string) => {
      if (busyRef.current) return;
      if (mode === "create") {
        setPending(pin);
        setEntered("");
        setMode("confirm");
        setMessage("");
        return;
      }
      if (mode === "confirm") {
        // Ketidakcocokan buat/konfirmasi TIDAK dihitung sebagai
        // kegagalan F-02 (L-01: belum ada PIN yang dilindungi).
        if (pin !== pending) {
          setEntered("");
          setPending("");
          setMode("create");
          setMessage("PIN tidak sama. Buat ulang PIN baru.");
          doShake();
          return;
        }
        busyRef.current = true;
        try {
          const rec = await createPinRecord(pin);
          writeKey(PIN_V2_KEY, serializePinRecord(rec));
          if (readKey(PIN_V2_KEY) == null) {
            setEntered("");
            setPending("");
            setMode("create");
            setMessage("PIN gagal disimpan di perangkat ini. Coba lagi.");
            doShake();
            return;
          }
          setEntered("");
          setPending("");
          setMessage("");
          // Pembuatan/ganti PIN yang sukses juga mereset guard (L-04).
          persistGuard(recordSuccessfulAttempt(attemptState));
          onUnlock();
        } catch {
          setEntered("");
          setMessage("PIN gagal dibuat. Coba lagi.");
          doShake();
        } finally {
          busyRef.current = false;
        }
        return;
      }
      if (mode !== "enter") return;
      // Selama lockout entri tidak diterima dan tidak dihitung (L-02).
      if (getLockStatus(attemptState, Date.now()).locked) return;

      busyRef.current = true;
      try {
        const v2raw = readKey(PIN_V2_KEY);
        if (v2raw != null) {
          const cls = classifyV2Record(v2raw);
          if (cls === "error") {
            // K-05 gagal tertutup: catatan tidak ditimpa, tidak dibuka.
            setEntered("");
            setMode("error");
            return;
          }
          if (cls === "legacy") {
            await attemptLegacyUnlock(pin, v2raw, attemptState);
            return;
          }
          const parsed = parsePinRecord(v2raw) as PinRecordT;
          const ok = await verifyPin(pin, parsed);
          if (ok) {
            // Migrasi tuntas: sisa kunci legacy (bila ada) dibersihkan
            // sesudah v2 terverifikasi — nol jalur SHA-256 polos (K-07).
            if (readKey(PIN_LEGACY_KEY) != null) removeKey(PIN_LEGACY_KEY);
            successUnlock(attemptState);
          } else {
            failAttempt(attemptState);
          }
          return;
        }
        const legacyRaw = readKey(PIN_LEGACY_KEY);
        if (legacyRaw != null) {
          await attemptLegacyUnlock(pin, legacyRaw, attemptState);
          return;
        }
        // Catatan hilang di tengah sesi gerbang — kembali ke buat baru.
        setEntered("");
        setMode("create");
      } finally {
        busyRef.current = false;
      }
    },
    [mode, pending, attemptState, attemptLegacyUnlock, successUnlock, failAttempt, onUnlock, persistGuard],
  );

  const pressDigit = (d: string) => {
    if (padBlocked) return;
    if (entered.length >= 6) return;
    const next = entered + d;
    setEntered(next);
    if (next.length === 6) {
      setTimeout(() => void handleComplete(next), 120);
    }
  };

  const subtitle =
    mode === "create"
      ? "Buat PIN 6 digit baru"
      : mode === "confirm"
        ? "Konfirmasi PIN baru — masukkan sekali lagi"
        : mode === "error"
          ? "Catatan PIN tidak dapat dibaca"
          : padLocked
            ? "Terlalu banyak percobaan salah"
            : "Masukkan PIN 6 digit";

  const alertText = padLocked
    ? `Terkunci. Coba lagi dalam ${fmtCountdown(lockStatus.retryAfterMs)}.`
    : mode === "error"
      ? "Format catatan PIN tidak dikenal atau rusak. Catatan lama tidak diubah — hubungi John/Jun."
      : message;

  return (
    <div
      style={{
        minHeight: "100dvh",
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        justifyContent: "center",
        padding: 24,
        background: "#fff",
      }}
      role="dialog"
      aria-modal="true"
      aria-label="Kunci aplikasi"
    >
      <h1 style={{ fontSize: 24, margin: "0 0 4px" }}>Arsip Keluarga</h1>
      <p style={{ color: "#4b5563", margin: 0 }}>{subtitle}</p>
      <PinPad
        entered={entered}
        shake={shake}
        onDigit={pressDigit}
        onDelete={() => {
          if (!padBlocked) setEntered((e) => e.slice(0, -1));
        }}
        onBiometric={() => {
          if (!padLocked) {
            setMessage("Biometrik tersedia pada tahap berikutnya.");
          }
        }}
      />
      <p
        role="alert"
        aria-live="polite"
        style={{ color: "#b91c1c", minHeight: 20, fontSize: 14 }}
      >
        {alertText}
      </p>
      <p style={{ fontSize: 12, color: "#6b7280", textAlign: "center" }}>
        Biometrik — tahap berikutnya (belum aktif)
        <br />
        Status: {DRAFT_LABEL}
      </p>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Auto-lock (F-02 §3.2 + M-06 Satria).                                */
/*                                                                     */
/* - Status terbuka TIDAK PERNAH persisten: `unlocked` hanya state     */
/*   memori — reload selalu mulai dari PinGate (A-03, dipertahankan).  */
/* - Mengunci = PinGate tampil lagi DAN komponen shell (yang memegang  */
/*   data indeks lewat useIndex) di-unmount, jadi data indeks dibuang  */
/*   dari state UI dan dimuat ulang sesudah buka kunci (A-04 butir 2). */
/* - Token OAuth (Tahap B aktif): mengunci WAJIB ikut membunuh token  */
/*   Google di memori (M-06) — kunci PIN menutup akses Drive          */
/*   sungguhan, bukan hanya UI. killToken TIDAK menghapus penanda    */
/*   sesi (A-03), jadi sesudah buka kunci app mencoba menyambung      */
/*   ulang diam-diam SATU kali (trySilentConnect di UnlockedShell);   */
/*   tombol Hubungkan (gestur) tetap jalur bila penyambungan senyap   */
/*   gagal atau penanda tidak ada.                                    */
/* ------------------------------------------------------------------ */

function killOAuthTokenOnLock(): void {
  // M-06: bunuh token GIS di memori seketika lewat kontrak lapisan
  // data (killToken dari src/data) — tanpa panggilan jaringan, tanpa
  // popup. Token hanya hidup di memori (M-01), jadi ini menutup
  // akses Drive pada transisi kunci yang sama.
  killToken();
}

function errMsg(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

function UnlockedShell({ onLock }: { onLock: () => void }) {
  const [view, setView] = useState<View>("beranda");
  const [detail, setDetail] = useState<ArsipDocument | null>(null);
  const [filterCats, setFilterCats] = useState<Set<string>>(new Set());
  const [online, setOnline] = useState<boolean>(navigator.onLine);
  const { index, loading, stale, reload: rawReload } = useIndex();
  const data = useArsipData();

  /* ----- Keadaan koneksi Google (Tahap B, wilayah UI) -----
   * Mode rilis bawaan = Google (resolveProviderMode); hanya mode dev
   * eksplisit "local" yang tidak memakai token Google sama sekali.
   * Keadaan terhubung dibaca dari lapisan data (isConnected) dan dari
   * GoogleNotConnectedError yang dilempar provider saat indeks
   * dimuat tanpa token (M-04: berhenti terlihat + banner stale,
   * BUKAN menampilkan data lokal/seed seolah data Google — F-08). */
  const googleMode =
    resolveProviderMode(import.meta.env.VITE_ARSIP_PROVIDER) === "google";
  const [connected, setConnected] = useState<boolean>(() =>
    googleMode ? isConnected() : true,
  );
  const [calendarConnected, setCalendarConnected] = useState(false);
  const [connectBusy, setConnectBusy] = useState(false);
  const [connectError, setConnectError] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [calendarWarning, setCalendarWarning] = useState<string | null>(
    null,
  );
  const notConnected = googleMode && !connected;

  useEffect(() => {
    const on = () => setOnline(true);
    const off = () => setOnline(false);
    window.addEventListener("online", on);
    window.addEventListener("offline", off);
    return () => {
      window.removeEventListener("online", on);
      window.removeEventListener("offline", off);
    };
  }, []);

  // reload terbungkus: kegagalan muat indeks TIDAK dilempar ulang ke
  // pemanggil (aksi simpan dll. tidak boleh gagal hanya karena muat
  // ulang sesudahnya gagal) — kesalahan ditangkap sebagai keadaan UI:
  // belum-terhubung (banner stale) atau error muat yang terlihat.
  const reload = useCallback(async () => {
    try {
      await rawReload();
      setLoadError(null);
      if (googleMode) setConnected(isConnected());
    } catch (e) {
      if (e instanceof GoogleNotConnectedError || !isConnected()) {
        if (googleMode) setConnected(false);
      }
      setLoadError(errMsg(e));
    }
  }, [rawReload, googleMode]);

  // Picu senyap A-03 (kontrak sesi §1.4 butir 1): SATU kali per
  // pembukaan gerbang PIN — UnlockedShell hanya ter-mount sesudah
  // PIN lolos dan ter-unmount saat kunci, jadi efek mount = satu
  // pembukaan; ref penjaga menahan pemanggilan ganda StrictMode
  // (dev) dan render ulang. TIDAK pernah jalan sebelum PIN terbuka
  // (komponen ini belum ada saat PinGate tampil) dan tidak jalan di
  // mode lokal. Tanpa penanda, lapisan token resolve false TANPA
  // menyentuh GIS sama sekali; hasil false = keadaan belum
  // terhubung yang sudah ada (banner + tombol Hubungkan), TANPA
  // error baru. Hasil true = muat/segarkan indeks seperti alur
  // terhubung biasa lewat reload terbungkus di atas.
  const silentTriedRef = useRef(false);
  useEffect(() => {
    if (!googleMode || silentTriedRef.current) return;
    silentTriedRef.current = true;
    let cancelled = false;
    void (async () => {
      let ok = false;
      try {
        ok = await trySilentConnect("drive");
      } catch {
        // Kontrak lapisan token: trySilentConnect tidak melempar;
        // jaga-jaga — kegagalan senyap bukan error baru bagi UI.
        ok = false;
      }
      if (cancelled) return;
      if (ok) {
        setConnected(true);
        await reload();
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [googleMode, reload]);

  // Gestur pengguna: hubungkan Drive (scope inkremental kelompok
  // "drive"). Sesudah berhasil, indeks DIMUAT ULANG dari provider
  // agar UI menampilkan data Google (atau keadaan indeks kosong yang
  // sah), bukan error/sisa sesi (butir C5).
  const handleConnectDrive = useCallback(async () => {
    setConnectBusy(true);
    setConnectError(null);
    try {
      await connect("drive");
      setConnected(true);
      await reload();
    } catch (e) {
      setConnected(isConnected());
      setConnectError("Gagal menghubungkan ke Google: " + errMsg(e));
    } finally {
      setConnectBusy(false);
    }
  }, [reload]);

  // Gestur simpan dokumen bermasa berlaku (Tambah): scope Calendar
  // diminta INKREMENTAL di gestur yang sama bila Calendar belum
  // terhubung sesi ini (O-04/M-07). Kegagalan/penolakan Calendar
  // TIDAK menggagalkan penyimpanan — dikembalikan sebagai peringatan
  // terlihat; dokumen tetap disimpan pemanggil (keputusan design §7).
  const ensureCalendarForReminder = useCallback(
    async (_expiresAt: string): Promise<string | null> => {
      if (!googleMode || calendarConnected) return null;
      // Drive belum terhubung: penyimpanan sendiri akan memunculkan
      // error belum-terhubung; jangan memicu popup Calendar terpisah.
      if (!isConnected()) return null;
      try {
        await connect("calendar");
        setCalendarConnected(true);
        setCalendarWarning(null);
        return null;
      } catch (e) {
        const warn =
          "Pengingat kalender belum aktif: " +
          errMsg(e) +
          " Dokumen tetap disimpan; pengingat H-30 & H-7 dibuat sesudah Calendar terhubung.";
        setCalendarWarning(warn);
        return warn;
      }
    },
    [googleMode, calendarConnected],
  );

  // Sesudah "Putuskan akses" di Pengaturan (sukses maupun gagal muat
  // GIS — memori token tetap dibersihkan lapisan data): UI kembali ke
  // keadaan belum-terhubung; indeks yang masih tampil ditandai basi
  // oleh banner (M-04), bukan dihapus diam-diam.
  const handleDisconnected = useCallback(() => {
    setConnected(false);
    setCalendarConnected(false);
  }, []);

  const navigate = (v: View) => {
    setView(v);
    window.scrollTo(0, 0);
  };

  const openDoc = async (d: ArsipDocument) => {
    try {
      const full = await data.getDocument(d.id);
      setDetail(full || d);
    } catch {
      setDetail(d);
    }
  };

  return (
    <>
      <Toast.Provider placement="bottom" />
      {!online && <OfflineBanner />}
      {/* A-03: terhubung tetapi indeks yang tampil masih cache yang
          belum tersinkron → label basi tetap tampil sampai sinkron
          menggantikannya. Keadaan belum-terhubung ditandai oleh
          GoogleConnectionBanner di bawah (redaksi basi yang sama);
          keadaan luring ditandai OfflineBanner di atas. */}
      {online && connected && stale && index && <StaleBanner />}
      <div className="ak-shell">
        <header
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            padding: "14px 16px 6px",
          }}
        >
          <h1 style={{ fontSize: 20, margin: 0 }}>{VIEW_TITLES[view]}</h1>
          <span style={{ fontSize: 12, color: "#6b7280" }}>
            {googleMode
              ? connected
                ? "Akun keluarga • Google terhubung"
                : "Akun keluarga • Google belum terhubung"
              : "Akun keluarga • mode lokal (dev)"}
          </span>
        </header>
        {notConnected && (
          <GoogleConnectionBanner
            busy={connectBusy}
            error={connectError}
            onConnect={() => void handleConnectDrive()}
          />
        )}
        {connected && loadError && (
          <div
            role="alert"
            style={{
              background: "#fef2f2",
              border: "1px solid #fca5a5",
              borderRadius: 12,
              padding: "10px 14px",
              margin: "8px 16px 0",
              fontSize: 13,
              color: "#b91c1c",
            }}
          >
            Gagal memuat data Google: {loadError}
          </div>
        )}
        {calendarWarning && (
          <div
            role="alert"
            style={{
              background: "#fef3c7",
              border: "1px solid #f59e0b",
              borderRadius: 12,
              padding: "10px 14px",
              margin: "8px 16px 0",
              fontSize: 13,
              color: "#92400e",
              display: "flex",
              gap: 10,
              alignItems: "flex-start",
              justifyContent: "space-between",
            }}
          >
            <span>{calendarWarning}</span>
            <button
              type="button"
              aria-label="Tutup peringatan kalender"
              onClick={() => setCalendarWarning(null)}
              style={{
                background: "none",
                border: "none",
                cursor: "pointer",
                fontSize: 14,
              }}
            >
              ✕
            </button>
          </div>
        )}
        <main style={{ padding: "8px 16px 16px" }}>
          {view === "beranda" && (
            <Beranda
              index={index}
              loading={loading}
              notConnected={notConnected}
              connectBusy={connectBusy}
              onConnect={() => void handleConnectDrive()}
              onNavigate={navigate}
              onOpenDoc={(d) => void openDoc(d)}
              onOpenCategory={(cat) => {
                setFilterCats(new Set([cat]));
                navigate("dokumen");
              }}
            />
          )}
          {view === "dokumen" && (
            <Dokumen
              index={index}
              loading={loading}
              notConnected={notConnected}
              connectBusy={connectBusy}
              onConnect={() => void handleConnectDrive()}
              filterCats={filterCats}
              setFilterCats={setFilterCats}
              onOpenDoc={(d) => void openDoc(d)}
              onNavigate={navigate}
            />
          )}
          {view === "tambah" && (
            <Tambah
              index={index}
              onNavigate={navigate}
              onSaved={reload}
              ensureCalendar={ensureCalendarForReminder}
            />
          )}
          {view === "album" && <Album />}
          {view === "pengaturan" && (
            <Pengaturan
              index={index}
              onReload={reload}
              onLock={onLock}
              googleMode={googleMode}
              googleConnected={connected}
              connectBusy={connectBusy}
              onConnectDrive={() => void handleConnectDrive()}
              onDisconnected={handleDisconnected}
            />
          )}
        </main>
      </div>
      <BottomNav view={view} onNavigate={navigate} />
      {detail && (
        <Detail
          doc={detail}
          onClose={() => setDetail(null)}
          onNavigate={navigate}
        />
      )}
    </>
  );
}

export default function App() {
  const [unlocked, setUnlocked] = useState(false);
  const lastActiveRef = useRef<number>(Date.now());
  const hiddenAtRef = useRef<number | null>(null);

  const lock = useCallback(() => {
    killOAuthTokenOnLock();
    setUnlocked(false);
  }, []);

  const unlock = useCallback(() => {
    lastActiveRef.current = Date.now();
    hiddenAtRef.current = null;
    setUnlocked(true);
  }, []);

  // Pelacak aktivitas + auto-lock — hanya hidup selama app terbuka.
  useEffect(() => {
    if (!unlocked) return;
    lastActiveRef.current = Date.now();
    hiddenAtRef.current = null;

    const markActive = () => {
      lastActiveRef.current = Date.now();
    };
    const listenerOpts: AddEventListenerOptions = {
      capture: true,
      passive: true,
    };
    // Interaksi ketuk/klik/ketik memperbarui aktivitas terakhir (A-01).
    window.addEventListener("pointerdown", markActive, listenerOpts);
    window.addEventListener("keydown", markActive, listenerOpts);
    window.addEventListener("touchstart", markActive, listenerOpts);

    const onVisibility = () => {
      if (document.visibilityState === "hidden") {
        // Berbasis cap waktu, bukan timer (timer membeku di latar) — A-02.
        hiddenAtRef.current = Date.now();
        return;
      }
      const hiddenAt = hiddenAtRef.current;
      hiddenAtRef.current = null;
      if (hiddenAt != null && shouldAutoLock(hiddenAt, Date.now())) {
        lock();
        return;
      }
      if (shouldAutoLock(lastActiveRef.current, Date.now())) {
        lock();
      }
    };
    document.addEventListener("visibilitychange", onVisibility);

    const id = setInterval(() => {
      if (shouldAutoLock(lastActiveRef.current, Date.now())) {
        lock();
      }
    }, 5000);

    return () => {
      window.removeEventListener("pointerdown", markActive, listenerOpts);
      window.removeEventListener("keydown", markActive, listenerOpts);
      window.removeEventListener("touchstart", markActive, listenerOpts);
      document.removeEventListener("visibilitychange", onVisibility);
      clearInterval(id);
    };
  }, [unlocked, lock]);

  if (!unlocked) {
    return (
      <>
        <Toast.Provider placement="bottom" />
        <PinGate onUnlock={unlock} />
      </>
    );
  }

  return <UnlockedShell onLock={lock} />;
}
