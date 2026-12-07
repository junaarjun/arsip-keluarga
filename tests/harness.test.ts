// Harness sanity — Arsip Keluarga Tahap B (Rio).
//
// Berkas ini BUKAN tes produk. Tujuannya satu: membuktikan runner,
// transformer, dan primitif platform yang diasumsikan tes lain
// (WebCrypto + PBKDF2, fetch yang bisa diganti, fs) benar-benar bekerja
// di lingkungan ini. Bila berkas ini GAGAL, keadaan merah berkas lain
// tidak boleh dipercaya (harness rusak). Bila berkas ini LOLOS dan
// berkas lain gagal, kegagalannya adalah kegagalan implementasi —
// persis pembedaan yang diwajibkan langkah merah TDD (A-02).
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { FakeGoogleServer } from "./helpers/fake-google";

describe("harness", () => {
  it("H-01 WebCrypto tersedia dan SHA-256 atas vektor yang diketahui benar cocok", async () => {
    // Nilai harapan adalah literal independen yang diketahui benar:
    // SHA-256("123456") — vektor publik yang terverifikasi luas, juga
    // dipakai tes PIN sebagai format hash lama (pra-migrasi).
    const buf = await crypto.subtle.digest(
      "SHA-256",
      new TextEncoder().encode("123456"),
    );
    const hex = Array.from(new Uint8Array(buf))
      .map((b) => b.toString(16).padStart(2, "0"))
      .join("");
    expect(hex).toBe(
      "8d969eef6ecad3c29a3a629280e686cf0c3f5d5a86aff3ca12020c923adc6c92",
    );
  });

  it("H-02 WebCrypto mendukung PBKDF2 (prasyarat seam PIN F-01)", async () => {
    const key = await crypto.subtle.importKey(
      "raw",
      new TextEncoder().encode("123456"),
      "PBKDF2",
      false,
      ["deriveBits"],
    );
    const bits = await crypto.subtle.deriveBits(
      {
        name: "PBKDF2",
        hash: "SHA-256",
        salt: new Uint8Array(16),
        iterations: 1000,
      },
      key,
      256,
    );
    expect(new Uint8Array(bits).length).toBe(32);
  });

  it("H-03 fetch adalah fungsi yang bisa diganti dengan tiruan lokal", async () => {
    const fakeFetch = async () =>
      new Response(JSON.stringify({ ok: true }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    const res = await fakeFetch("https://www.googleapis.com/drive/v3/files");
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
  });

  it("H-04 berkas proyek bisa dibaca dari disk (prasyarat tes artefak seed)", () => {
    const pkg = JSON.parse(
      readFileSync(new URL("../package.json", import.meta.url), "utf8"),
    ) as { name?: string };
    expect(pkg.name).toBe("arsip-keluarga-heroui");
  });

  // H-05/H-06 — regresi cacat harness FakeGoogleServer (laporan tahap B
  // §5 butir 1): respons DELETE dibangun sebagai
  // `new Response("", { status: 204 })`. Status 204 adalah null-body
  // status; konstruktor Response di Node menolak body string untuknya
  // dan melempar TypeError — padahal penghapusan sudah terjadi. Tes
  // kontrak provider TIDAK bisa membuktikan perbaikan ini karena
  // provider masih punya helper toleransi yang menelan TypeError
  // persis itu. Karena itu kedua kasus ini memanggil fetch tiruan
  // LANGSUNG (tanpa provider di tengah): bila TypeError masih ada,
  // promise fetch reject dan kasus ini GAGAL; lolos hanya bila respons
  // 204 benar-benar diterima.
  it("H-05 DELETE file Drive di FakeGoogleServer mengembalikan 204 tanpa TypeError dan file hilang", async () => {
    const server = new FakeGoogleServer();
    const seeded = server.seedFile("dokumen-uji.json", "{}");
    const res = await server.fetch(
      `https://www.googleapis.com/drive/v3/files/${seeded.id}`,
      { method: "DELETE" },
    );
    expect(res.status).toBe(204);
    expect(await res.text()).toBe("");
    expect(server.files.has(seeded.id)).toBe(false);
  });

  it("H-06 DELETE event Calendar di FakeGoogleServer mengembalikan 204 tanpa TypeError dan event hilang", async () => {
    const server = new FakeGoogleServer();
    const created = await server.fetch(
      "https://www.googleapis.com/calendar/v3/calendars/primary/events",
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          summary: "Pengingat uji",
          start: { date: "2027-01-01" },
          end: { date: "2027-01-01" },
        }),
      },
    );
    expect(created.status).toBe(200);
    const ev = (await created.json()) as { id: string };
    const res = await server.fetch(
      `https://www.googleapis.com/calendar/v3/calendars/primary/events/${ev.id}`,
      { method: "DELETE" },
    );
    expect(res.status).toBe(204);
    expect(await res.text()).toBe("");
    expect(server.events.has(ev.id)).toBe(false);
  });
});
