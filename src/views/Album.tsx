import { useEffect, useRef, useState } from "react";
import { Button } from "@heroui/react/button";
import { SearchField } from "@heroui/react/search-field";
import { Skeleton } from "@heroui/react/skeleton";
import { toast } from "@heroui/react/toast";
import { useArsipData } from "../data";
import type { AlbumPhoto, AlbumTree } from "../data";
import { FilterChip } from "../components/chrome";
import { Icon, MONTH_SHORT, monthName, simpleFileHash } from "../lib/ui";

interface Report {
  added: number;
  skipped: number;
  skippedNames: string[];
  target: string;
}

function photoLabel(p: AlbumPhoto): string {
  const m = /(\d{4})-(\d{2})-(\d{2})/.exec(p.name || "");
  if (m) {
    const mon = MONTH_SHORT[Number(m[2]) - 1] || m[2];
    return Number(m[3]) + " " + mon + " " + m[1];
  }
  if (p.month && p.year) return monthName(p.month) + " " + p.year;
  return "Foto";
}

export function Album() {
  const data = useArsipData();
  const [tree, setTree] = useState<AlbumTree | null>(null);
  const [child, setChild] = useState("");
  const [year, setYear] = useState("");
  const [month, setMonth] = useState("");
  const [search, setSearch] = useState("");
  const [report, setReport] = useState<Report | null>(null);
  const [photosByMonth, setPhotosByMonth] = useState<
    Record<string, AlbumPhoto[]>
  >({});
  const fileRef = useRef<HTMLInputElement>(null);

  const loadTree = async () => {
    try {
      const t = await data.getAlbumTree();
      setTree(t);
      return t;
    } catch {
      setTree(null);
      return null;
    }
  };

  useEffect(() => {
    void loadTree();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const children = tree?.children || [];
  const activeChild =
    children.find((c) => c.name === child) || children[0];
  const years = [...(activeChild?.years || [])].sort((a, b) => b.year - a.year);
  // Default tahun = TERBARU pada data (QC Frank temuan 3c)
  const activeYear =
    years.find((y) => String(y.year) === year) || years[0];
  const months = [...(activeYear?.months || [])].sort(
    (a, b) => b.month - a.month,
  );
  const activeMonth =
    months.find((m) => String(m.month) === month) || months[0];

  useEffect(() => {
    if (!activeChild || !activeYear) return;
    let cancelled = false;
    (async () => {
      const out: Record<string, AlbumPhoto[]> = {};
      for (const m of months) {
        try {
          out[String(m.month)] = await data.getAlbumPhotos(
            activeChild.name,
            activeYear.year,
            m.month,
          );
        } catch {
          out[String(m.month)] = [];
        }
      }
      if (!cancelled) setPhotosByMonth(out);
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tree, activeChild?.name, activeYear?.year]);

  const handleFiles = async (list: FileList | null) => {
    const files = Array.from(list || []);
    if (!files.length) return;
    if (!activeChild || !activeYear || !activeMonth) {
      toast.danger("Pilih anak, tahun, dan bulan dulu sebelum tambah foto");
      return;
    }
    const target =
      activeChild.name +
      " • " +
      monthName(activeMonth.month) +
      " " +
      activeYear.year;
    let added = 0;
    const skippedNames: string[] = [];
    for (let i = 0; i < files.length; i++) {
      const f = files[i];
      const hash = await simpleFileHash(f);
      let dup = false;
      try {
        dup = await data.checkAlbumDuplicate(hash);
      } catch {
        dup = false;
      }
      if (dup) {
        skippedNames.push(f.name);
        continue;
      }
      try {
        await data.saveAlbumPhoto({
          id: "foto-" + Date.now() + "-" + i,
          name: f.name,
          hash,
          child: activeChild.name,
          year: activeYear.year,
          month: activeMonth.month,
        });
        added++;
      } catch (e) {
        toast.danger(
          "Gagal menyimpan " +
            f.name +
            ": " +
            (e instanceof Error ? e.message : String(e)),
        );
      }
    }
    setReport({
      added,
      skipped: skippedNames.length,
      skippedNames,
      target,
    });
    await loadTree();
    toast.success(
      added + " foto masuk, " + skippedNames.length + " di-skip (duplikat)",
    );
  };

  if (!tree) {
    return (
      <div style={{ display: "grid", gap: 12 }}>
        <Skeleton style={{ height: 120, borderRadius: 12 }} />
        <Skeleton style={{ height: 120, borderRadius: 12 }} />
      </div>
    );
  }
  if (!children.length) {
    return (
      <div style={{ textAlign: "center", padding: "32px 16px" }}>
        <Icon name="image" size={36} />
        <p>
          Belum ada album. Album akan tampil sesudah migrasi folder Album
          pada Tahap B.
        </p>
      </div>
    );
  }

  const q = search.trim().toLowerCase();
  let anyShown = false;

  return (
    <div>
      <div className="ak-search-sticky">
        <SearchField value={search} onChange={setSearch} aria-label="Cari foto">
          <SearchField.Group>
            <SearchField.SearchIcon />
            <SearchField.Input placeholder="Cari foto…" />
            <SearchField.ClearButton />
          </SearchField.Group>
        </SearchField>
      </div>

      <div className="ak-chiprow" aria-label="Pilih anak">
        {children.map((c) => (
          <FilterChip
            key={c.name}
            label={c.name}
            selected={activeChild?.name === c.name}
            onToggle={() => {
              setChild(c.name);
              setYear("");
              setMonth("");
            }}
          />
        ))}
      </div>
      <div className="ak-chiprow" aria-label="Pilih tahun">
        {years.map((y) => (
          <FilterChip
            key={y.year}
            label={String(y.year)}
            selected={activeYear?.year === y.year}
            onToggle={() => setYear(String(y.year))}
          />
        ))}
      </div>
      <div style={{ fontSize: 12, color: "#6b7280", marginTop: 4 }}>
        Bulan tujuan upload
      </div>
      <div className="ak-chiprow" aria-label="Pilih bulan">
        {months.map((m) => (
          <FilterChip
            key={m.month}
            label={monthName(m.month)}
            selected={activeMonth?.month === m.month}
            onToggle={() => setMonth(String(m.month))}
          />
        ))}
      </div>

      <p style={{ fontSize: 13, color: "#4b5563" }}>
        {activeMonth
          ? "Foto baru masuk ke: " +
            activeChild?.name +
            " • " +
            monthName(activeMonth.month) +
            " " +
            activeYear?.year +
            ". Duplikat otomatis di-skip dan dilaporkan."
          : "Pilih anak, tahun, dan bulan dulu."}
      </p>
      <Button
        className="touch-target"
        fullWidth
        onPress={() => fileRef.current?.click()}
      >
        Tambah Foto
      </Button>
      <input
        ref={fileRef}
        type="file"
        accept="image/*"
        multiple
        hidden
        onChange={(e) => {
          void handleFiles(e.target.files);
          e.target.value = "";
        }}
      />
      {report && (
        <div
          style={{
            background: "#ecfdf5",
            borderRadius: 10,
            padding: "10px 12px",
            fontSize: 14,
            marginTop: 10,
          }}
        >
          <strong>Hasil upload ke {report.target}:</strong> {report.added}{" "}
          foto masuk, {report.skipped} di-skip (duplikat).
          {report.skippedNames.length > 0 && (
            <ul style={{ margin: "6px 0 0", paddingLeft: 18 }}>
              {report.skippedNames.map((n) => (
                <li key={n}>{n} — sudah ada</li>
              ))}
            </ul>
          )}
        </div>
      )}

      <div style={{ marginTop: 10 }}>
        {months.length === 0 ? (
          <p style={{ color: "#6b7280" }}>Belum ada foto pada tahun ini.</p>
        ) : (
          months.map((m) => {
            const photos = photosByMonth[String(m.month)] || [];
            const shown = q
              ? photos.filter(
                  (p) =>
                    (p.name || "").toLowerCase().includes(q) ||
                    photoLabel(p).toLowerCase().includes(q),
                )
              : photos;
            if (q && !shown.length) return null;
            anyShown = true;
            return (
              <div key={m.month}>
                <div className="ak-sticky-month">
                  {monthName(m.month)} {activeYear?.year} • {shown.length} foto
                </div>
                {shown.length === 0 ? (
                  <p style={{ color: "#6b7280", fontSize: 13 }}>
                    Belum ada foto pada bulan ini.
                  </p>
                ) : (
                  <div className="ak-photogrid">
                    {shown.map((p) => (
                      <button
                        key={p.id}
                        type="button"
                        className="ak-photocell"
                        title={p.name}
                        onClick={() => toast("Nama file: " + p.name)}
                      >
                        <Icon name="image" size={22} />
                        <span>{photoLabel(p)}</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            );
          })
        )}
        {q && !anyShown && (
          <p style={{ color: "#6b7280", textAlign: "center", padding: 24 }}>
            Tidak ada foto yang cocok dengan pencarian.
          </p>
        )}
      </div>
    </div>
  );
}
