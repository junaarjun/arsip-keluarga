/* Arsip Keluarga — google-config.ts
 * SATU titik konfigurasi Google untuk seluruh lapisan data.
 *
 * Client ID di bawah adalah nilai PUBLIK untuk app statis (model
 * token GIS, tanpa client secret — arsitektur Tahap B §1.1): ia
 * memang akan terbit di sumber repo publik dan BUKAN rahasia.
 * Nilai ini diserahkan Jun sesudah takeover OAuth (7 Des 2026) dan
 * hanya boleh muncul SATU KALI di seluruh src/ — modul lain membaca
 * dari sini, tidak menyalin literalnya (dijaga tes D-02).
 *
 * Scope mengikuti putusan S-01 Satria (tinjauan-keamanan-tahap-b.md
 * §1.6): Drive penuh untuk akun keluarga + Calendar terbatas pada
 * kalender buatan app. Keduanya diminta INKREMENTAL (O-04/M-07):
 * lihat SCOPES untuk kelompok "drive" dan "calendar" di
 * google-token.ts.
 */

export const GOOGLE_CLIENT_ID =
  "624964342067-4s0fnurerbpa5b0rhvvn2ngk5jim14p2.apps.googleusercontent.com";

/** Scope Drive (S-01): akses penuh Drive akun keluarga. */
export const SCOPES_DRIVE = "https://www.googleapis.com/auth/drive";

/** Scope Calendar (S-01): hanya kalender yang dibuat app sendiri. */
export const SCOPES_CALENDAR =
  "https://www.googleapis.com/auth/calendar.app.created";

/** URL pustaka Google Identity Services (dimuat malas oleh google-token.ts). */
export const GIS_SCRIPT_URL = "https://accounts.google.com/gsi/client";
