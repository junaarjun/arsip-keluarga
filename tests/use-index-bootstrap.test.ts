// Kelompok E — Bootstrap internal useIndex: muat awal tanpa token
// TIDAK boleh menghasilkan unhandled rejection (regresi yang ditemukan
// Albert pada uji CDP build produksi, commit 908f8f4: satu
// Runtime.exceptionThrown GoogleNotConnectedError dari efek internal
// useIndex di src/data/arsip-data.ts).
//
// Seam yang diuji (kontrak untuk implementasi di lapisan data):
//   - src/data/arsip-data.ts mengekspor runInitialIndexLoad(load,
//     reportError?) — jalur yang dipakai efek internal useIndex untuk
//     muat awal. Promise yang dikembalikannya TIDAK PERNAH menolak:
//       * GoogleNotConnectedError (keadaan belum-terhubung yang sah
//         saat bootstrap) ditelan diam-diam — keadaan itu surfaced
//         lewat index=null + isConnected() yang dibaca shell, BUKAN
//         lewat promise melayang.
//       * Error lain (mis. indeks korup, F-08) tetap TERLIHAT:
//         diteruskan ke reportError (bawaan console.error), bukan
//         ditelan dan bukan pula dibiarkan jadi unhandled rejection.
//   - Kontrak F-08 TIDAK berubah: pemanggil yang secara eksplisit
//     meminta indeks saat belum terhubung tetap menerima penolakan
//     GoogleNotConnectedError dari getIndex() — tidak ada fallback
//     data kosong/diam. E-04 mengunci ini pada provider sungguhan.
import { describe, expect, it, vi } from "vitest";

async function loadModules() {
  const data = await import("../src/data/arsip-data");
  const token = await import("../src/data/google-token");
  const provider = await import("../src/data/google-provider");
  return { data, token, provider };
}

/** Kumpulkan unhandled rejection proses selama fn berjalan. */
async function collectUnhandled(fn: () => Promise<void>): Promise<unknown[]> {
  const seen: unknown[] = [];
  const listener = (reason: unknown) => {
    seen.push(reason);
  };
  process.on("unhandledRejection", listener);
  try {
    await fn();
    // Beri loop kesempatan memunculkan penolakan melayang bila ada.
    await new Promise((r) => setTimeout(r, 25));
  } finally {
    process.off("unhandledRejection", listener);
  }
  return seen;
}

describe("E. Bootstrap useIndex — tanpa unhandled rejection", () => {
  it("E-01 muat awal tanpa token (GoogleNotConnectedError): promise bootstrap resolve dan tidak ada unhandled rejection", async () => {
    const { data, token } = await loadModules();
    const load = async (): Promise<void> => {
      throw new token.GoogleNotConnectedError();
    };
    const seen = await collectUnhandled(async () => {
      await expect(data.runInitialIndexLoad(load)).resolves.toBeUndefined();
    });
    expect(seen).toEqual([]);
  });

  it("E-02 muat awal sukses: load terpanggil tepat satu kali dan promise resolve", async () => {
    const { data } = await loadModules();
    const load = vi.fn(async (): Promise<void> => {});
    await expect(data.runInitialIndexLoad(load)).resolves.toBeUndefined();
    expect(load).toHaveBeenCalledTimes(1);
  });

  it("E-03 error sungguhan saat bootstrap: tetap tertangani (resolve) TETAPI diteruskan ke reportError — tidak hilang diam-diam", async () => {
    const { data } = await loadModules();
    const corrupt = new Error("indeks.json di Drive korup (bukan JSON valid)");
    const load = async (): Promise<void> => {
      throw corrupt;
    };
    const reported: unknown[] = [];
    const seen = await collectUnhandled(async () => {
      await expect(
        data.runInitialIndexLoad(load, (e) => reported.push(e)),
      ).resolves.toBeUndefined();
    });
    expect(reported).toEqual([corrupt]);
    expect(seen).toEqual([]);
  });

  it("E-04 kontrak F-08 tetap: getIndex() provider saat belum terhubung tetap MENOLAK dengan GoogleNotConnectedError (bukan data kosong)", async () => {
    const { token, provider } = await loadModules();
    const source = token.createGoogleTokenSource({
      loadGis: async () => {
        throw new Error("GIS tidak boleh dimuat oleh jalur data");
      },
    });
    const p = provider.createGoogleProvider({
      fetchFn: async () => {
        throw new Error("fetch tidak boleh dipanggil tanpa token");
      },
      getAccessToken: () => source.getAccessToken(),
    });
    await expect(p.getIndex()).rejects.toBeInstanceOf(
      token.GoogleNotConnectedError,
    );
  });
});
