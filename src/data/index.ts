/* Arsip Keluarga — titik impor tunggal lapisan data untuk UI React.
 *
 * Contoh pakai dari komponen:
 *   import {
 *     ArsipDataProvider,
 *     useArsipData,
 *     useIndex,
 *     isoToCalendarDate,
 *     calendarDateToIso,
 *   } from "../data";
 *
 * Kontrak token Google untuk UI (Tahap B, dari ./google-token.ts):
 *   import { connect, revoke, killToken, isConnected } from "../data";
 *   - connect("drive" | "calendar"): panggil HANYA dari gestur
 *     pengguna (tombol Hubungkan); menjalankan alur GIS.
 *   - revoke(): tombol "Putuskan akses" (M-05).
 *   - killToken(): kait auto-lock App (M-06) — bunuh token seketika.
 *   - isConnected(): keadaan tombol/status koneksi Google.
 *
 * Implementasi provider ada di ./arsip-data.ts; berkas ini hanya
 * meneruskan ekspornya.
 */
export {
  ArsipDataProvider,
  calendarDateToIso,
  createIndexCache,
  disconnectSession,
  INDEX_CACHE_KEY,
  isoToCalendarDate,
  loadIndexWithCache,
  runInitialIndexLoad,
  useArsipData,
  useIndex,
} from "./arsip-data";
export type {
  AlbumChild,
  AlbumMonth,
  AlbumPhoto,
  AlbumTree,
  AlbumYear,
  ArsipDocument,
  ArsipDocumentHistoryEntry,
  ArsipIndex,
  ArsipProvider,
  CachedIndexLoad,
  IndexCache,
  UseIndexResult,
} from "./arsip-data";
export {
  connect,
  createGoogleTokenSource,
  createLocalSessionStorage,
  getAccessToken,
  getAccountHint,
  googleTokenSource,
  GoogleNotConnectedError,
  hasSessionMarker,
  isConnected,
  killToken,
  revoke,
  SESSION_MARKER_KEY,
  trySilentConnect,
} from "./google-token";
export type {
  GisApi,
  GisTokenResponse,
  GoogleTokenSource,
  GoogleTokenSourceDeps,
  ScopeGroup,
  SessionStorageLike,
} from "./google-token";
export {
  GIS_SCRIPT_URL,
  GOOGLE_CLIENT_ID,
  SCOPES_CALENDAR,
  SCOPES_DRIVE,
} from "./google-config";
export { resolveProviderMode } from "./provider-select";
export type { ProviderMode } from "./provider-select";
