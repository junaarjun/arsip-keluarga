/* Arsip Keluarga — guard-seed.mjs (F-07, Satria tahap-b §4.2)
 * Penjaga build otomatis: menggagalkan build (exit non-nol) bila pola
 * terlarang Tingkat 1 ditemukan pada target yang dipindai.
 *
 * Pola SENGAJA disusun dari fragmen karakter di bawah — bentuk
 * harfiahnya tidak tertulis di berkas ini, supaya penjaga tidak
 * mencemari dirinya sendiri / tree yang ia jaga.
 *
 * Pakai:
 *   node scripts/guard-seed.mjs [target ...]
 *   target baku: src   (prebuild memeriksa src, postbuild memeriksa dist)
 */
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

const FRAGMENTS = [
  ["a", "z", "k", "a", "r", "a"],
  ["a", "f", "e", "e", "f"],
  [
    "a", "z", "k", "a", "r", "a", "a", "y", "y", "a",
    "s", "h", "r", "a", "f", "e", "e",
  ],
];
const PATTERNS = FRAGMENTS.map((f) => f.join("").toLowerCase());

const SKIP_DIRS = new Set(["node_modules", ".git"]);

function* walk(target) {
  const st = statSync(target);
  if (st.isFile()) {
    yield target;
    return;
  }
  for (const entry of readdirSync(target, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      if (SKIP_DIRS.has(entry.name)) continue;
      yield* walk(join(target, entry.name));
    } else if (entry.isFile()) {
      yield join(target, entry.name);
    }
  }
}

const targets = process.argv.slice(2);
if (targets.length === 0) targets.push("src");

let failures = 0;
for (const target of targets) {
  if (!existsSync(target)) {
    console.error(`[guard-seed] target tidak ditemukan: ${target}`);
    failures += 1;
    continue;
  }
  for (const file of walk(target)) {
    let text;
    try {
      text = readFileSync(file, "utf8");
    } catch {
      continue; // berkas tak terbaca sebagai teks: lewati
    }
    const lower = text.toLowerCase();
    PATTERNS.forEach((pattern, idx) => {
      if (lower.includes(pattern)) {
        console.error(
          `[guard-seed] POLA TERLARANG #${idx + 1} ditemukan di: ${file}`,
        );
        failures += 1;
      }
    });
  }
}

if (failures > 0) {
  console.error(
    `[guard-seed] GAGAL: ${failures} temuan pola terlarang (F-07). Build dihentikan.`,
  );
  process.exit(1);
}
console.log(
  `[guard-seed] lolos: tidak ada pola terlarang pada ${targets.join(", ")}`,
);
