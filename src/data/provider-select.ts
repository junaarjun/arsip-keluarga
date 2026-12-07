/* Arsip Keluarga — provider-select.ts
 * Logika murni TITIK PILIH provider aktif (dipakai arsip-data.ts).
 *
 * Aturan (satu-satunya tempat keputusan ini dibuat):
 * - Bawaan = "google": build RILIS selalu memakai GoogleProvider TS
 *   (createGoogleProvider) dengan sumber token GIS.
 * - Hanya nilai persis "local" yang memilih LocalProvider — mode
 *   dev/lokal sadar (mis. VITE_ARSIP_PROVIDER=local saat npm run dev).
 * - Nilai lain apa pun (kosong, "google", salah ketik) jatuh ke
 *   "google": rilis tidak pernah diam-diam jatuh ke data lokal/seed
 *   (larangan fallback diam F-08).
 */
export type ProviderMode = "google" | "local";

export function resolveProviderMode(
  raw: string | undefined | null,
): ProviderMode {
  return raw === "local" ? "local" : "google";
}
