// Komponen kustom §10 (tidak ada di HeroUI): BottomNav, PinPad,
// ExpiryBadge, OfflineBanner, Stepper, FilterChip.
import { Button } from "@heroui/react/button";
import { Chip } from "@heroui/react/chip";
import { Icon, badgeInfo } from "../lib/ui";

export type View = "beranda" | "dokumen" | "tambah" | "album" | "pengaturan";

export const VIEW_TITLES: Record<View, string> = {
  beranda: "Beranda",
  dokumen: "Dokumen",
  tambah: "Tambah Dokumen",
  album: "Album",
  pengaturan: "Pengaturan",
};

export function BottomNav({
  view,
  onNavigate,
}: {
  view: View;
  onNavigate: (v: View) => void;
}) {
  const item = (v: View, icon: string, label: string) => (
    <button
      type="button"
      className={"ak-navitem" + (view === v ? " is-active" : "")}
      onClick={() => onNavigate(v)}
      aria-current={view === v ? "page" : undefined}
    >
      <Icon name={icon} size={22} />
      <span>{label}</span>
    </button>
  );
  return (
    <nav className="ak-bottomnav" aria-label="Navigasi utama">
      <div className="ak-bottomnav-inner">
        {item("beranda", "home", "Beranda")}
        {item("dokumen", "file", "Dokumen")}
        <button
          type="button"
          className={
            "ak-navitem ak-navitem-center" + (view === "tambah" ? " is-active" : "")
          }
          onClick={() => onNavigate("tambah")}
          aria-label="Tambah dokumen"
        >
          <span className="ak-plus-circle">+</span>
          <span>Tambah</span>
        </button>
        {item("album", "image", "Album")}
        {item("pengaturan", "gear", "Pengaturan")}
      </div>
    </nav>
  );
}

export function OfflineBanner() {
  return (
    <div className="ak-offline-banner" role="status">
      Tidak ada koneksi — data terakhir ditampilkan
    </div>
  );
}

/**
 * Label basi (A-03, pola keadaan §10.4 design.md): tampil selama
 * indeks yang terlihat berasal dari cache lokal dan sinkron Drive
 * belum selesai/gagal — redaksi sama dengan penanda basi di
 * GoogleConnectionBanner, gaya visual sama dengan OfflineBanner
 * (kelas ak-offline-banner). Hilang begitu data segar menggantikan
 * cache (stale=false di useIndex).
 */
export function StaleBanner() {
  return (
    <div className="ak-offline-banner" role="status">
      Data sesi sebelumnya bisa basi — belum tersinkron ke Google
    </div>
  );
}

/**
 * Banner keadaan BELUM TERHUBUNG ke Google + data basi (M-04 Satria).
 * Tampil selama token Google tidak ada di memori: data Drive belum
 * dimuat, dan data apa pun yang masih tampil dari sesi ini ditandai
 * basi (stale) — data lokal/contoh TIDAK ditampilkan seolah data
 * Google (larangan F-08). Tombol Hubungkan memanggil connect("drive")
 * dari gestur klik pengguna (satu-satunya jalur perolehan token).
 */
export function GoogleConnectionBanner({
  busy,
  error,
  onConnect,
}: {
  busy: boolean;
  error: string | null;
  onConnect: () => void;
}) {
  return (
    <div
      role="alert"
      style={{
        background: "#fef3c7",
        border: "1px solid #f59e0b",
        borderRadius: 12,
        padding: "12px 14px",
        margin: "8px 16px 0",
      }}
    >
      <strong style={{ fontSize: 14 }}>Belum terhubung ke Google</strong>
      <p style={{ margin: "4px 0 10px", fontSize: 13, color: "#4b5563" }}>
        Data Drive belum dimuat. Data yang tampil (bila ada) adalah data
        sesi sebelumnya dan bisa basi (stale) — bukan data Google
        terbaru.
      </p>
      {error && (
        <p
          role="alert"
          style={{ margin: "0 0 10px", fontSize: 13, color: "#b91c1c" }}
        >
          {error}
        </p>
      )}
      <Button
        className="touch-target"
        isDisabled={busy}
        onPress={onConnect}
      >
        {busy ? "Menghubungkan…" : "Hubungkan"}
      </Button>
    </div>
  );
}

/**
 * Panel keadaan belum-terhubung untuk layar yang datanya kosong
 * (Beranda/Dokumen tanpa indeks): pengganti skeleton tanpa akhir —
 * keadaan ditampilkan eksplisit, bukan data contoh.
 */
export function NotConnectedPanel({
  busy,
  onConnect,
}: {
  busy: boolean;
  onConnect: () => void;
}) {
  return (
    <div style={{ textAlign: "center", padding: "32px 16px" }}>
      <Icon name="file" size={36} />
      <p style={{ fontWeight: 600, margin: "8px 0 4px" }}>
        Belum terhubung ke Google
      </p>
      <p style={{ color: "#4b5563", fontSize: 14, margin: "0 0 12px" }}>
        Hubungkan akun keluarga untuk memuat data dari Drive. Belum ada
        data yang ditampilkan — app tidak menampilkan data contoh
        seolah data Google.
      </p>
      <Button
        className="touch-target"
        isDisabled={busy}
        onPress={onConnect}
      >
        {busy ? "Menghubungkan…" : "Hubungkan"}
      </Button>
    </div>
  );
}

/** Badge semantik masa berlaku: merah <30, kuning 30–90, NETRAL >90. */
export function ExpiryBadge({ expiresAt }: { expiresAt: string | null }) {
  const b = badgeInfo(expiresAt);
  const color =
    b.kind === "danger" ? "danger" : b.kind === "warn" ? "warning" : "default";
  return (
    <Chip color={color} size="sm" variant="soft">
      {b.label}
    </Chip>
  );
}

export function Stepper({ step }: { step: number }) {
  const labels = ["Foto / Upload", "Cek OCR", "Simpan"];
  return (
    <ol className="ak-stepper" aria-label="Langkah tambah dokumen">
      {labels.map((label, i) => {
        const n = i + 1;
        return (
          <li
            key={label}
            className={
              n === step ? "is-active" : n < step ? "is-done" : undefined
            }
            aria-current={n === step ? "step" : undefined}
          >
            <span className="ak-step-num">{n < step ? "✓" : n}</span>
            <span>{label}</span>
          </li>
        );
      })}
    </ol>
  );
}

/** Chip pemilih: tombol asli >=48px membungkus Chip HeroUI. */
export function FilterChip({
  label,
  selected,
  onToggle,
}: {
  label: string;
  selected: boolean;
  onToggle: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onToggle}
      aria-pressed={selected}
      style={{
        minHeight: 48,
        display: "inline-flex",
        alignItems: "center",
        background: "none",
        border: "none",
        padding: "4px 2px",
        cursor: "pointer",
        flex: "none",
      }}
    >
      <Chip color={selected ? "accent" : "default"} variant={selected ? "primary" : "secondary"}>
        {label}
      </Chip>
    </button>
  );
}

export function PinPad({
  entered,
  shake,
  onDigit,
  onDelete,
  onBiometric,
}: {
  entered: string;
  shake: boolean;
  onDigit: (d: string) => void;
  onDelete: () => void;
  onBiometric: () => void;
}) {
  const digits = ["1", "2", "3", "4", "5", "6", "7", "8", "9"];
  return (
    <div className={shake ? "ak-shake" : undefined}>
      <div
        style={{
          display: "flex",
          gap: 10,
          justifyContent: "center",
          margin: "18px 0 8px",
        }}
        aria-label="Indikator PIN"
      >
        {[0, 1, 2, 3, 4, 5].map((i) => (
          <span
            key={i}
            className={"ak-pin-dot" + (i < entered.length ? " filled" : "")}
          />
        ))}
      </div>
      <div
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(3, 72px)",
          gap: 12,
          justifyContent: "center",
          marginTop: 16,
        }}
      >
        {digits.map((d) => (
          <button
            key={d}
            type="button"
            className="ak-pin-key"
            onClick={() => onDigit(d)}
          >
            {d}
          </button>
        ))}
        <button
          type="button"
          className="ak-pin-key"
          disabled
          title="Biometrik — tahap berikutnya"
          onClick={onBiometric}
          style={{ fontSize: 11, opacity: 0.55 }}
        >
          Biometrik
        </button>
        <button type="button" className="ak-pin-key" onClick={() => onDigit("0")}>
          0
        </button>
        <button
          type="button"
          className="ak-pin-key"
          onClick={onDelete}
          aria-label="Hapus digit"
        >
          ⌫
        </button>
      </div>
    </div>
  );
}
