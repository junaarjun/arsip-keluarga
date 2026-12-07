/* Arsip Keluarga — adaptor lapisan data untuk React (migrasi HeroUI).
 *
 * Kontrak provider (interface ArsipProvider di bawah) TIDAK berubah
 * sejak Tahap A. Yang berubah di Tahap B adalah IMPLEMENTASI aktif:
 *
 *   - TITIK PILIH PROVIDER (satu-satunya): resolveActiveProvider()
 *     di berkas ini, memakai resolveProviderMode() dari
 *     ./provider-select.ts atas nilai import.meta.env
 *     .VITE_ARSIP_PROVIDER. Bawaan (termasuk build RILIS) =
 *     GoogleProvider TS (./google-provider.ts, teruji 21/21 melawan
 *     FakeGoogleServer) yang disambungkan ke sumber token GIS
 *     (./google-token.ts, token hanya memori M-01). Hanya nilai
 *     persis "local" yang memilih LocalProvider vendor (mode dev).
 *   - Kerangka vendor/google-provider.js (TODO-OAuth, clientId
 *     kosong) dan titik pilih lama vendor/provider.js SUDAH DICABUT
 *     dari jalur aktif dan berkasnya dihapus; konfigurasi Client ID
 *     hidup di SATU tempat: ./google-config.ts.
 *   - Vendor yang masih dimuat: seed.js + local-provider.js (hanya
 *     untuk mode "local"; pada mode "google" keduanya tidak dipakai
 *     provider aktif).
 *   - ArsipDataProvider menyediakan provider aktif lewat context.
 *   - useArsipData() mengembalikan objek provider aktif apa adanya
 *     (method async sama persis seperti kontrak lama).
 *   - useIndex() membungkus getIndex() dengan state loading + reload.
 *   - isoToCalendarDate() / calendarDateToIso() adalah satu-satunya
 *     titik konversi tanggal ISO <-> CalendarDate untuk DatePicker
 *     HeroUI (keputusan Bimo, keputusan-heroui.md §2.1 & R-4: objek
 *     CalendarDate tidak bocor ke lapisan data; indeks tetap
 *     menyimpan string ISO "YYYY-MM-DD").
 */

import {
  createContext,
  createElement,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { CalendarDate, parseDate } from "@internationalized/date";

// Muat vendor yang masih dipakai (mode "local" saja): seed +
// local-provider. Kerangka google-provider.js TODO-OAuth dan
// provider.js (titik pilih lama) tidak lagi dimuat — lihat header.
import "./vendor/seed.js";
import "./vendor/local-provider.js";
import { createGoogleProvider } from "./google-provider";
import {
  GoogleNotConnectedError,
  googleTokenSource,
  type SessionStorageLike,
} from "./google-token";
import { resolveProviderMode } from "./provider-select";

/* ---------- Tipe kontrak (cermin bentuk data lama, tidak diubah) ---------- */

export interface ArsipDocumentHistoryEntry {
  fileId: string;
  expiresAt: string | null;
}

export interface ArsipDocument {
  id: string;
  category: string;
  person: string;
  title: string;
  number: string;
  issuedAt: string | null;
  expiresAt: string | null;
  fileId: string;
  fileName: string;
  history: ArsipDocumentHistoryEntry[];
  createdBy: string;
  updatedAt: string;
}

export interface ArsipIndex {
  version: number;
  updatedAt: string;
  categories: string[];
  people: string[];
  documents: ArsipDocument[];
}

export interface AlbumMonth {
  month: number;
  count: number;
}

export interface AlbumYear {
  year: number;
  months: AlbumMonth[];
}

export interface AlbumChild {
  name: string;
  years: AlbumYear[];
}

export interface AlbumTree {
  children: AlbumChild[];
}

export interface AlbumPhoto {
  id: string;
  name: string;
  hash: string;
  child: string;
  year: number;
  month: number;
}

/** Objek provider aktif — method async sama seperti kontrak lama. */
export interface ArsipProvider {
  getIndex(): Promise<ArsipIndex>;
  getDocument(id: string): Promise<ArsipDocument | null>;
  saveDocument(doc: Partial<ArsipDocument>): Promise<ArsipDocument>;
  updateDocument(
    id: string,
    changes: Partial<ArsipDocument>,
  ): Promise<ArsipDocument | null>;
  addCategory(name: string): Promise<string[]>;
  addPerson(name: string): Promise<string[]>;
  getAlbumTree(): Promise<AlbumTree>;
  getAlbumPhotos(
    child: string,
    year: number,
    month: number,
  ): Promise<AlbumPhoto[]>;
  checkAlbumDuplicate(hash: string): Promise<boolean>;
  saveAlbumPhoto(photo: Partial<AlbumPhoto>): Promise<AlbumPhoto>;
}

/* ---------- Provider aktif (TITIK PILIH SATU-SATUNYA) ---------- */

function resolveActiveProvider(): ArsipProvider {
  // Keputusan mode dibuat resolveProviderMode (provider-select.ts):
  // bawaan/rilis = "google"; "local" hanya bila env secara eksplisit
  // VITE_ARSIP_PROVIDER=local (mode dev). Tidak ada jalur lain.
  const mode = resolveProviderMode(import.meta.env.VITE_ARSIP_PROVIDER);
  if (mode === "local") {
    const w = window as unknown as { LocalProvider?: ArsipProvider };
    if (!w.LocalProvider) {
      throw new Error(
        "Mode local dipilih tetapi LocalProvider vendor gagal dimuat.",
      );
    }
    return w.LocalProvider;
  }
  // Mode "google" (rilis): GoogleProvider TS yang teruji, token dari
  // sumber token GIS (memori saja); 401/403 dari API membuang token
  // lewat onAuthError -> killToken (M-04). A-03: sebelum jatuh ke
  // M-04, provider mencoba TEPAT SATU penyegaran senyap lewat
  // trySilentConnect("drive") pada sumber token yang sama.
  return createGoogleProvider({
    fetchFn: (input: RequestInfo | URL, init?: RequestInit) =>
      fetch(input, init),
    getAccessToken: () => googleTokenSource.getAccessToken(),
    onAuthError: () => googleTokenSource.killToken(),
    refreshSilently: () => googleTokenSource.trySilentConnect("drive"),
  });
}

/* ---------- Cache lokal indeks (Amandemen A-03) ---------- */

/**
 * Kunci cache indeks lokal. Isi cache = salinan JSON ArsipIndex
 * terakhir yang tersinkron dari Drive — metadata dokumen keluarga,
 * BUKAN token/kredensial apa pun (M-01 tidak tersentuh). Cache
 * persisten di perangkat dan perenderannya tetap di balik gerbang
 * PIN (keputusan Lead Q-3 atas A-03; vonis privasi final milik
 * tinjauan keamanan gabungan).
 */
export const INDEX_CACHE_KEY = "arsip-keluarga-indeks-cache-v1";

export interface IndexCache {
  /** Indeks tersimpan, atau null bila kosong/rusak — tidak melempar. */
  read(): ArsipIndex | null;
  write(index: ArsipIndex): void;
  clear(): void;
}

/** Pembungkus localStorage yang aman (pola readKey/writeKey App.tsx). */
function defaultCacheStorage(): SessionStorageLike {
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
        /* penyimpanan penuh/ditolak — cache oportunistik */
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

export function createIndexCache(
  storage?: SessionStorageLike,
): IndexCache {
  const store = storage ?? defaultCacheStorage();
  return {
    read(): ArsipIndex | null {
      try {
        const raw = store.getItem(INDEX_CACHE_KEY);
        if (!raw) return null;
        const parsed: unknown = JSON.parse(raw);
        if (!parsed || typeof parsed !== "object") return null;
        return parsed as ArsipIndex;
      } catch {
        // Cache kosong/rusak = tidak ada cache, bukan error (pemanggil
        // tetap wajib sinkron ke Drive; lihat loadIndexWithCache).
        return null;
      }
    },
    write(index: ArsipIndex): void {
      try {
        store.setItem(INDEX_CACHE_KEY, JSON.stringify(index));
      } catch {
        /* abaikan — cache oportunistik */
      }
    },
    clear(): void {
      try {
        store.removeItem(INDEX_CACHE_KEY);
      } catch {
        /* abaikan */
      }
    },
  };
}

export interface CachedIndexLoad {
  /** Dibaca SINKRON dari cache saat loadIndexWithCache dipanggil. */
  cached: ArsipIndex | null;
  /** true <=> cached != null (belum tersinkron: label basi wajib). */
  stale: boolean;
  /** Hasil sinkron Drive; menulis cache SEBELUM resolve. */
  synced: Promise<ArsipIndex>;
}

/**
 * Muat indeks dengan cache lokal lebih dulu (A-03): `cached` dibaca
 * sinkron supaya Beranda bisa langsung merender data terakhir, dan
 * `synced` menjalankan provider.getIndex() di belakangnya. Pada
 * sukses, hasil sinkron ditulis ke cache SEBELUM `synced` resolve.
 * Pada gagal, `synced` MENOLAK persis seperti getIndex() — F-08
 * utuh: cache BUKAN fallback diam; pemanggil yang memutuskan
 * menampilkan cached + label basi.
 */
export function loadIndexWithCache(
  provider: ArsipProvider,
  cache: IndexCache,
): CachedIndexLoad {
  const cached = cache.read();
  const synced = (async (): Promise<ArsipIndex> => {
    const fresh = await provider.getIndex();
    cache.write(fresh);
    return fresh;
  })();
  return { cached, stale: cached != null, synced };
}

/**
 * Komposisi resmi tombol "Putuskan akses" (A-03): cabut sesi Google
 * (revoke menghapus penanda sesi) LALU bersihkan cache indeks, jadi
 * tidak ada sisa petunjuk akun / metadata keluarga di perangkat.
 */
export async function disconnectSession(deps: {
  revoke: () => Promise<void>;
  cache: IndexCache;
}): Promise<void> {
  await deps.revoke();
  deps.cache.clear();
}

const ArsipDataContext = createContext<ArsipProvider | null>(null);

/**
 * Bungkus pohon React app dengan komponen ini (satu kali, di akar).
 * Memastikan vendor sudah dimuat (lewat impor modul di atas) dan
 * menyediakan provider aktif ke semua useArsipData()/useIndex().
 */
export function ArsipDataProvider({ children }: { children: ReactNode }) {
  const provider = useMemo(resolveActiveProvider, []);
  return createElement(ArsipDataContext.Provider, { value: provider }, children);
}

/** Hook: objek provider aktif, method async sama seperti kontrak lama. */
export function useArsipData(): ArsipProvider {
  const provider = useContext(ArsipDataContext);
  if (!provider) {
    throw new Error(
      "useArsipData() harus dipanggil di dalam <ArsipDataProvider>.",
    );
  }
  return provider;
}

/* ---------- useIndex ---------- */

export interface UseIndexResult {
  index: ArsipIndex | null;
  loading: boolean;
  /**
   * A-03 (§1.4 kontrak sesi): true selama indeks yang tampil berasal
   * dari cache lokal dan BELUM digantikan hasil sinkron Drive —
   * pemanggil WAJIB menandai tampilannya basi (banner/label yang
   * sudah ada) selama field ini true. Field ADITIF: kontrak provider
   * (getIndex) tidak berubah.
   */
  stale: boolean;
  reload: () => Promise<void>;
}

/**
 * Jalankan SATU muat awal indeks untuk efek bootstrap internal
 * useIndex — promise yang dikembalikan TIDAK PERNAH menolak.
 *
 * Kenapa ada: efek bootstrap menembak reload() tanpa ada pemanggil
 * yang menunggu hasilnya ("fire-and-forget"). Pola lama
 * `void reload()` membiarkan penolakan reload melayang menjadi
 * unhandled rejection di konsol (temuan Albert pada uji CDP build
 * produksi: GoogleNotConnectedError muncul sebagai
 * Runtime.exceptionThrown saat muat awal tanpa token).
 *
 * Aturan penanganan di sini (kontrak F-08 TIDAK berubah):
 * - GoogleNotConnectedError adalah keadaan SAH saat bootstrap
 *   (pengguna belum menekan Hubungkan): ditelan diam-diam. Keadaan
 *   itu tampil lewat index yang tetap null + isConnected() yang
 *   dibaca shell — bukan lewat promise melayang.
 * - Error LAIN (mis. indeks korup) tetap TERLIHAT: diteruskan ke
 *   reportError (bawaan console.error) supaya tidak hilang
 *   diam-diam, tetapi tetap tertangani — bukan unhandled rejection.
 * - reload() sendiri TIDAK diubah: pemanggil yang secara eksplisit
 *   meng-await reload() tetap menerima penolakannya persis seperti
 *   sebelumnya (F-08: error terlihat, bukan fallback data kosong).
 */
export async function runInitialIndexLoad(
  load: () => Promise<void>,
  reportError: (error: unknown) => void = (error) => {
    console.error("Muat awal indeks Arsip Keluarga gagal:", error);
  },
): Promise<void> {
  try {
    await load();
  } catch (error) {
    if (error instanceof GoogleNotConnectedError) {
      return;
    }
    reportError(error);
  }
}

/**
 * Hook: indeks dokumen (getIndex) + status loading + reload manual.
 *
 * Mode Google (A-03, kontrak sesi §1.4 butir 2): muat CACHE-FIRST
 * lewat loadIndexWithCache — cache lokal diterapkan ke state
 * SEGERA (sinkron saat reload dipanggil) dengan stale=true, lalu
 * hasil sinkron Drive menggantikannya dan stale kembali false.
 * Sinkron gagal: error DILEMPAR persis seperti getIndex() (F-08
 * utuh — jalur error terlihat pemanggil), indeks cache TETAP
 * tampil dengan stale=true, bukan layar kosong.
 * Mode lokal/dev ("local"): perilaku lama persis — getIndex()
 * langsung, tanpa cache, stale selalu false.
 */
export function useIndex(): UseIndexResult {
  const data = useArsipData();
  const [index, setIndex] = useState<ArsipIndex | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [stale, setStale] = useState<boolean>(false);

  const reload = useCallback(async () => {
    if (
      resolveProviderMode(import.meta.env.VITE_ARSIP_PROVIDER) === "local"
    ) {
      setLoading(true);
      try {
        setIndex(await data.getIndex());
        setStale(false);
      } finally {
        setLoading(false);
      }
      return;
    }
    // Cache adalah pembungkus tanpa-state atas kunci localStorage
    // yang sama (INDEX_CACHE_KEY): instance baru per muat setara
    // dengan instance mana pun, termasuk yang dipakai tombol
    // Putuskan untuk membersihkannya.
    const { cached, synced } = loadIndexWithCache(data, createIndexCache());
    if (cached != null) {
      // Render cache SEGERA; sinkron berjalan di belakangnya.
      setIndex(cached);
      setStale(true);
      setLoading(false);
    } else {
      setLoading(true);
    }
    try {
      const fresh = await synced;
      setIndex(fresh);
      setStale(false);
    } finally {
      setLoading(false);
    }
  }, [data]);

  useEffect(() => {
    // Bootstrap internal: tidak ada konsumen promise ini, jadi
    // jalankan lewat runInitialIndexLoad yang menanganinya penuh —
    // JANGAN `void reload()` mentah (unhandled rejection, lihat
    // komentar runInitialIndexLoad di atas).
    void runInitialIndexLoad(reload);
  }, [reload]);

  return { index, loading, stale, reload };
}

/* ---------- Konversi tanggal ISO <-> CalendarDate (DatePicker) ---------- */

/**
 * String ISO "YYYY-MM-DD" -> CalendarDate untuk DatePicker HeroUI.
 * null/undefined/string kosong -> null (eksplisit, tidak melempar).
 * String tidak valid juga -> null, supaya field tanggal yang rusak
 * tidak menjatuhkan seluruh form.
 */
export function isoToCalendarDate(
  iso: string | null | undefined,
): CalendarDate | null {
  if (!iso) {
    return null;
  }
  try {
    return parseDate(iso);
  } catch {
    return null;
  }
}

/**
 * CalendarDate -> string ISO "YYYY-MM-DD" untuk disimpan ke indeks.
 * null/undefined -> null (eksplisit, tidak melempar).
 */
export function calendarDateToIso(
  cd: CalendarDate | null | undefined,
): string | null {
  if (!cd) {
    return null;
  }
  return cd.toString();
}
