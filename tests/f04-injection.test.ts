// F-04 §1.3.3 — Uji suntik markup lewat field indeks (Rio, QA).
//
// Vonis Satria (tahap-b/vonis-f04-satria.md §1.3 butir 3 +
// tahap-b/vonis-penutupan-f04-satria.md §5): Rio wajib membuktikan
// markup dari data TIDAK PERNAH menjadi HTML hidup sesudah Icon
// diganti ke JSX murni (commit 908f8f4).
//
// Jalur yang diuji di sini persis jalur data nyata:
//   field kategori indeks -> catIconName(cat) -> Icon(name)
// (pemanggil: Beranda.tsx, Dokumen.tsx, Detail.tsx — kategori adalah
// satu-satunya masukan dari indeks/Drive yang mencapai Icon, dan ia
// hanya MEMILIH kunci peta tertutup CAT_ICON; lihat ui.tsx.)
//
// Metode: render server-side (react-dom/server, dependensi yang
// sudah ada — TANPA dependensi baru) lalu periksa string markup
// hasil render. Ini menguji perilaku React yang sama dengan render
// klien: nilai string dari data hanya bisa menjadi (a) kunci lookup
// atau (b) anak teks yang di-escape React — tidak pernah elemen.
//
// Berkas ini milik harness Rio; bukan kode produk.

import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { CAT_ICON, Icon, catIconName } from "../src/lib/ui";

const PAYLOADS = [
  '<img src=x onerror="window.__rioPwned=1">',
  "<script>window.__rioPwned=2</script>",
  '"><svg onload="window.__rioPwned=3"></svg>',
  "<b onclick=\"window.__rioPwned=4\">KTP</b>",
  "KTP<img src=x onerror=alert(1)>",
];

const KNOWN_ICONS = [
  "home", "file", "image", "folder", "plus", "check", "idcard",
  "users", "cap", "book", "car", "bike", "heart", "shield",
  "award", "rings", "smile", "receipt", "gear",
];

function renderIcon(name: string): string {
  return renderToStaticMarkup(createElement(Icon, { name }));
}

describe("F-04 §1.3.3 — suntik markup lewat nama kategori (catIconName → Icon)", () => {
  it("F04-01 payload markup sebagai kategori jatuh ke fallback tertutup 'folder', bukan diteruskan", () => {
    for (const p of PAYLOADS) {
      expect(catIconName(p)).toBe("folder");
    }
  });

  it("F04-02 render Icon dengan nama bermuatan payload: nol elemen suntikan, nol atribut handler, nol penanda eksekusi", () => {
    for (const p of PAYLOADS) {
      const html = renderIcon(p);
      expect(html).not.toContain("<img");
      expect(html).not.toContain("<script");
      expect(html).not.toContain("<b");
      expect(html).not.toContain("onerror");
      expect(html).not.toContain("onload");
      expect(html).not.toContain("onclick");
      expect(html).not.toContain("__rioPwned");
      // Satu-satunya elemen adalah <svg> ikon itu sendiri.
      expect(html.startsWith("<svg")).toBe(true);
      expect(html.match(/<svg/g)).toHaveLength(1);
    }
  });

  it("F04-03 nama tak dikenal / payload dirender PERSIS sebagai ikon fallback 'file' (byte-per-byte)", () => {
    const fallback = renderIcon("file");
    for (const p of [...PAYLOADS, "ikon-yang-tidak-ada", "", "FILE"]) {
      expect(renderIcon(p)).toBe(fallback);
    }
  });

  it("F04-04 rantai penuh kategori jahat: Icon(catIconName(payload)) === Icon('folder')", () => {
    const folder = renderIcon("folder");
    for (const p of PAYLOADS) {
      expect(renderIcon(catIconName(p))).toBe(folder);
    }
  });

  it("F04-05 kategori sah tetap terpetakan (sanity — peta tidak rusak oleh uji)", () => {
    expect(catIconName("KTP")).toBe("idcard");
    expect(catIconName("KK")).toBe("users");
    expect(catIconName("Buku Nikah")).toBe("rings");
    for (const v of Object.values(CAT_ICON)) {
      expect(KNOWN_ICONS).toContain(v);
    }
  });

  it("F04-06 payload sebagai ANAK TEKS JSX (pola {c} di Beranda/Dokumen): tampil sebagai teks ter-escape, bukan elemen", () => {
    for (const p of PAYLOADS) {
      const html = renderToStaticMarkup(createElement("span", null, p));
      // Tidak ada tag hidup dari payload di dalam hasil render.
      expect(html).not.toContain("<img");
      expect(html).not.toContain("<script");
      expect(html).not.toContain("<svg onload");
      expect(html).toContain("&lt;");
      // String payload utuh TIDAK muncul mentah; bentuk ter-escape-nya muncul.
      expect(html).not.toContain(p);
    }
    expect((globalThis as Record<string, unknown>).__rioPwned).toBeUndefined();
  });

  it("F04-07 seluruh 19 ikon sah ter-render sebagai <svg> ber-viewBox utuh dengan geometri anak", () => {
    expect(KNOWN_ICONS).toHaveLength(19);
    for (const name of KNOWN_ICONS) {
      const html = renderIcon(name);
      expect(html).toContain('viewBox="0 0 24 24"');
      expect(html).toContain('stroke-width="1.9"');
      expect(/<(path|rect|circle)[ >]/.test(html)).toBe(true);
      expect(html).not.toContain("__rioPwned");
    }
  });
});
