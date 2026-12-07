// Helper tampilan — paritas persis dengan app/js/app.js vanilla.
export const MONTH_NAMES = [
  "Januari", "Februari", "Maret", "April", "Mei", "Juni",
  "Juli", "Agustus", "September", "Oktober", "November", "Desember",
];
export const MONTH_SHORT = [
  "Jan", "Feb", "Mar", "Apr", "Mei", "Jun",
  "Jul", "Agu", "Sep", "Okt", "Nov", "Des",
];

export function daysLeft(expiresAt: string | null | undefined): number | null {
  if (!expiresAt) return null;
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const exp = new Date(expiresAt + "T00:00:00");
  if (isNaN(exp.getTime())) return null;
  return Math.round((exp.getTime() - today.getTime()) / 86400000);
}

export function fmtRemaining(d: number): string {
  if (d < 0) return "Lewat " + Math.abs(d) + " hari";
  if (d <= 90) return d + " hari lagi";
  if (d < 365) return "±" + Math.round(d / 30) + " bln lagi";
  return "±" + Math.round(d / 365) + " th lagi";
}

export type BadgeKind = "danger" | "warn" | "neutral";
export function badgeInfo(expiresAt: string | null | undefined): {
  kind: BadgeKind;
  label: string;
} {
  const d = daysLeft(expiresAt);
  if (d === null) return { kind: "neutral", label: "Tanpa masa berlaku" };
  if (d < 30) return { kind: "danger", label: fmtRemaining(d) };
  if (d <= 90) return { kind: "warn", label: fmtRemaining(d) };
  // >90 hari: NETRAL sesuai design.md §10.1 — bukan hijau (QC Frank temuan 1)
  return { kind: "neutral", label: fmtRemaining(d) };
}

export function fmtDate(iso: string | null | undefined): string {
  if (!iso) return "—";
  const d = new Date(iso + "T00:00:00");
  if (isNaN(d.getTime())) return iso;
  return d.toLocaleDateString("id-ID", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

export function monthName(m: number | string): string {
  return MONTH_NAMES[Number(m) - 1] || String(m);
}

export const DRAFT_LABEL =
  "Draf migrasi HeroUI — data contoh • Visual lolos QC Frank dengan catatan";

/* Ikon SVG inline — gaya sama seperti vanilla (stroke 1.9, 24x24).
 * F-04 (vonis Satria, tahap-b/vonis-f04-satria.md §1): dirender sebagai
 * elemen JSX React sungguhan — TIDAK ada HTML mentah yang disisipkan;
 * geometri tiap ikon persis konstanta lama (path/rect/circle yang sama,
 * atribut presentasi diwarisi dari elemen <svg> di komponen Icon). */
import type { ReactNode } from "react";

const ICON_NODES: Record<string, ReactNode> = {
  home: (
    <>
      <path d="M3 11l9-8 9 8" />
      <path d="M5 9.5V21h14V9.5" />
      <path d="M9 21v-6h6v6" />
    </>
  ),
  file: (
    <>
      <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
      <path d="M14 2v6h6M16 13H8M16 17H8M10 9H8" />
    </>
  ),
  image: (
    <>
      <rect x="3" y="3" width="18" height="18" rx="2" />
      <circle cx="9" cy="9" r="2" />
      <path d="M21 15l-5-5L5 21" />
    </>
  ),
  folder: (
    <path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1 2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z" />
  ),
  plus: <path d="M12 5v14M5 12h14" />,
  check: <path d="M20 6L9 17l-5-5" />,
  idcard: (
    <>
      <rect x="2" y="5" width="20" height="14" rx="2" />
      <circle cx="8" cy="11" r="2" />
      <path d="M5.6 16.5c.5-1.4 1.3-2 2.4-2s1.9.6 2.4 2M14 9.5h5M14 13h5" />
    </>
  ),
  users: (
    <>
      <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" />
      <circle cx="9" cy="7" r="4" />
      <path d="M23 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75" />
    </>
  ),
  cap: (
    <>
      <path d="M22 10L12 5 2 10l10 5 10-5z" />
      <path d="M6 12.5V16c0 1.7 2.7 3 6 3s6-1.3 6-3v-3.5" />
      <path d="M22 10v6" />
    </>
  ),
  book: (
    <>
      <path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20" />
      <path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z" />
      <circle cx="12" cy="10" r="3" />
    </>
  ),
  car: (
    <>
      <path d="M5 11l1.5-4.6A2 2 0 0 1 8.4 5h7.2a2 2 0 0 1 1.9 1.4L19 11" />
      <path d="M3 11h18v6h-2.3M3 17h2.3" />
      <circle cx="7.5" cy="17" r="1.8" />
      <circle cx="16.5" cy="17" r="1.8" />
      <path d="M9.3 17h5.4" />
    </>
  ),
  bike: (
    <>
      <circle cx="5.5" cy="17.5" r="3.5" />
      <circle cx="18.5" cy="17.5" r="3.5" />
      <path d="M5.5 17.5L9 10h6l3.5 7.5M9 10L7.6 6H5M15 10l-1-4h-2" />
    </>
  ),
  heart: (
    <path d="M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.6l-1-1a5.5 5.5 0 0 0-7.8 7.8l1 1L12 21.2l7.8-7.8 1-1a5.5 5.5 0 0 0 0-7.8z" />
  ),
  shield: (
    <>
      <path d="M12 22s8-3.6 8-10V5l-8-3-8 3v7c0 6.4 8 10 8 10z" />
      <path d="M9 12l2 2 4-4" />
    </>
  ),
  award: (
    <>
      <circle cx="12" cy="8" r="6" />
      <path d="M15.5 13l1.5 8-5-3-5 3 1.5-8" />
    </>
  ),
  rings: (
    <>
      <circle cx="9" cy="14" r="5" />
      <circle cx="15" cy="14" r="5" />
    </>
  ),
  smile: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M8 14s1.5 2 4 2 4-2 4-2" />
      <path d="M9 9h.01M15 9h.01" strokeWidth={2.6} />
    </>
  ),
  receipt: (
    <>
      <path d="M4 2h16v20l-3-2-2.5 2L12 20l-2.5 2L7 20l-3 2z" />
      <path d="M8 7h8M8 11h8M8 15h5" />
    </>
  ),
  gear: (
    <>
      <circle cx="12" cy="12" r="3" />
      <path d="M19.4 15a1.7 1.7 0 0 0 .34 1.87l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.7 1.7 0 0 0-1.87-.34 1.7 1.7 0 0 0-1 1.55V21a2 2 0 1 1-4 0v-.09a1.7 1.7 0 0 0-1-1.55 1.7 1.7 0 0 0-1.87.34l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.7 1.7 0 0 0 4.6 15a1.7 1.7 0 0 0-1.55-1H3a2 2 0 1 1 0-4h.09a1.7 1.7 0 0 0 1.55-1 1.7 1.7 0 0 0-.34-1.87l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.7 1.7 0 0 0 1.87.34h.01a1.7 1.7 0 0 0 1-1.55V3a2 2 0 1 1 4 0v.09a1.7 1.7 0 0 0 1 1.55h.01a1.7 1.7 0 0 0 1.87-.34l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.7 1.7 0 0 0-.34 1.87v.01a1.7 1.7 0 0 0 1.55 1H21a2 2 0 1 1 0 4h-.09a1.7 1.7 0 0 0-1.55 1z" />
    </>
  ),
};

export const CAT_ICON: Record<string, string> = {
  KTP: "idcard", KK: "users", Akta: "file", Ijazah: "cap", Paspor: "book",
  SIM: "car", STNK: "bike", BPJS: "heart", Asuransi: "shield",
  Sertifikat: "file", Piagam: "award", Lainnya: "folder",
  "Buku Nikah": "rings", KIA: "smile", NPWP: "receipt",
};

export function Icon({
  name,
  size = 22,
}: {
  name: string;
  size?: number;
}) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.9}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {ICON_NODES[name] || ICON_NODES.file}
    </svg>
  );
}

export function catIconName(cat: string): string {
  return CAT_ICON[cat] || "folder";
}

/** Hash isi file untuk cek duplikat album (paritas vanilla). */
export async function simpleFileHash(file: File): Promise<string> {
  try {
    const buf = await file.arrayBuffer();
    if (window.crypto?.subtle) {
      const digest = await crypto.subtle.digest("SHA-256", buf);
      return (
        "sha256-" +
        Array.from(new Uint8Array(digest))
          .map((b) => b.toString(16).padStart(2, "0"))
          .join("")
      );
    }
    const bytes = new Uint8Array(buf);
    let h = 0x811c9dc5;
    for (let i = 0; i < bytes.length; i++) {
      h ^= bytes[i];
      h = Math.imul(h, 0x01000193) >>> 0;
    }
    return "fnv1a-" + h.toString(16) + "-" + file.size;
  } catch {
    return "lokal-" + file.name + "-" + file.size + "-" + (file.lastModified || 0);
  }
}
