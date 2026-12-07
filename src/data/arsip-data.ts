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
import { GoogleNotConnectedError, googleTokenSource } from "./google-token";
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
  // lewat onAuthError -> killToken (M-04).
  return createGoogleProvider({
    fetchFn: (input: RequestInfo | URL, init?: RequestInit) =>
      fetch(input, init),
    getAccessToken: () => googleTokenSource.getAccessToken(),
    onAuthError: () => googleTokenSource.killToken(),
  });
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

/** Hook: indeks dokumen (getIndex) + status loading + reload manual. */
export function useIndex(): UseIndexResult {
  const data = useArsipData();
  const [index, setIndex] = useState<ArsipIndex | null>(null);
  const [loading, setLoading] = useState<boolean>(true);

  const reload = useCallback(async () => {
    setLoading(true);
    try {
      setIndex(await data.getIndex());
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

  return { index, loading, reload };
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
