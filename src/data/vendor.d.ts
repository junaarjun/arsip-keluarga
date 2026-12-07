/* Arsip Keluarga — deklarasi tipe untuk berkas vendor vanilla.
 *
 * Berkas di ./vendor/ adalah salinan byte-identik dari app/js/data/
 * (kontrak lama berbasis window.*). Yang masih dimuat app-heroui
 * hanya seed.js dan local-provider.js (mode "local") — untuk efek
 * sampingnya mengisi window.ARSIP_SEED dan window.LocalProvider —
 * dan tidak mengekspor apa pun dalam pengertian modul ES.
 * google-provider.js (kerangka TODO-OAuth) dan provider.js (titik
 * pilih lama) sudah dihapus di Tahap B: provider aktif kini
 * GoogleProvider TS (./google-provider.ts) lewat titik pilih di
 * arsip-data.ts. Deklarasi wildcard ini membuat impor efek-samping
 * "./vendor/*.js" di arsip-data.ts lolos pemeriksaan tipe.
 */
declare module "*.js";
