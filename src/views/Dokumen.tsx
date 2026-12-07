import { useMemo, useState } from "react";
import { Button } from "@heroui/react/button";
import { Card } from "@heroui/react/card";
import { Chip } from "@heroui/react/chip";
import { SearchField } from "@heroui/react/search-field";
import { Skeleton } from "@heroui/react/skeleton";
import type { ArsipDocument, ArsipIndex } from "../data";
import { ExpiryBadge, FilterChip, NotConnectedPanel } from "../components/chrome";
import type { View } from "../components/chrome";
import { Icon, catIconName } from "../lib/ui";

export function Dokumen({
  index,
  loading,
  notConnected = false,
  connectBusy = false,
  onConnect,
  filterCats,
  setFilterCats,
  onOpenDoc,
  onNavigate,
}: {
  index: ArsipIndex | null;
  loading: boolean;
  notConnected?: boolean;
  connectBusy?: boolean;
  onConnect?: () => void;
  filterCats: Set<string>;
  setFilterCats: (s: Set<string>) => void;
  onOpenDoc: (d: ArsipDocument) => void;
  onNavigate: (v: View) => void;
}) {
  const [search, setSearch] = useState("");
  const [filterPeople, setFilterPeople] = useState<Set<string>>(new Set());

  const docs = useMemo(() => {
    const all = index?.documents || [];
    const q = search.trim().toLowerCase();
    return all.filter((d) => {
      if (filterCats.size && !filterCats.has(d.category)) return false;
      if (filterPeople.size && !filterPeople.has(d.person)) return false;
      if (q) {
        const hay = [d.title, d.number, d.category, d.person]
          .join(" ")
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [index, search, filterCats, filterPeople]);

  const toggle = (
    set: Set<string>,
    apply: (s: Set<string>) => void,
    v: string,
  ) => {
    const next = new Set(set);
    if (next.has(v)) next.delete(v);
    else next.add(v);
    apply(next);
  };

  return (
    <div>
      <div className="ak-search-sticky">
        <SearchField
          value={search}
          onChange={setSearch}
          aria-label="Cari dokumen"
        >
          <SearchField.Group>
            <SearchField.SearchIcon />
            <SearchField.Input placeholder="Cari nama, nomor, kategori…" />
            <SearchField.ClearButton />
          </SearchField.Group>
        </SearchField>
      </div>

      <div className="ak-chiprow" aria-label="Filter kategori">
        {(index?.categories || []).map((c) => (
          <FilterChip
            key={c}
            label={c}
            selected={filterCats.has(c)}
            onToggle={() => toggle(filterCats, setFilterCats, c)}
          />
        ))}
      </div>
      <div className="ak-chiprow" aria-label="Filter orang">
        {(index?.people || []).map((p) => (
          <FilterChip
            key={p}
            label={p}
            selected={filterPeople.has(p)}
            onToggle={() => toggle(filterPeople, setFilterPeople, p)}
          />
        ))}
      </div>

      {notConnected && !index ? (
        <NotConnectedPanel
          busy={connectBusy}
          onConnect={() => onConnect?.()}
        />
      ) : loading || !index ? (
        <div style={{ display: "grid", gap: 12, marginTop: 8 }}>
          <Skeleton style={{ height: 72, borderRadius: 12 }} />
          <Skeleton style={{ height: 72, borderRadius: 12 }} />
          <Skeleton style={{ height: 72, borderRadius: 12 }} />
        </div>
      ) : docs.length === 0 ? (
        <div style={{ textAlign: "center", padding: "32px 16px" }}>
          <Icon name="file" size={36} />
          <p>
            Belum ada dokumen yang cocok — coba ubah pencarian/filter, atau
            tambah dokumen baru.
          </p>
          <Button className="touch-target" onPress={() => onNavigate("tambah")}>
            Tambah Dokumen
          </Button>
        </div>
      ) : (
        <div style={{ display: "grid", gap: 10, marginTop: 8 }}>
          {docs.map((d) => (
            <Card key={d.id}>
              <button
                type="button"
                onClick={() => onOpenDoc(d)}
                className="touch-target"
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: 12,
                  width: "100%",
                  textAlign: "left",
                  background: "none",
                  border: "none",
                  cursor: "pointer",
                  padding: "12px 14px",
                }}
              >
                <Icon name={catIconName(d.category)} size={26} />
                <span style={{ flex: 1, minWidth: 0 }}>
                  <span style={{ fontWeight: 600, display: "block" }}>
                    {d.title}
                  </span>
                  {/* Sub-baris SATU baris (QC Frank temuan 2): kategori,
                      pemisah, dan chip orang tidak boleh membungkus —
                      sebelumnya chip "Keluarga Bersama" turun ke baris
                      sendiri dan "•" menggantung yatim, membuat baris KK
                      115px vs 72px baris lain. Chip dibungkus span
                      flex:none + nowrap karena .chip__label adalah elemen
                      blok di dalam chip. */}
                  <span
                    style={{
                      fontSize: 13,
                      color: "#4b5563",
                      display: "flex",
                      flexWrap: "nowrap",
                      whiteSpace: "nowrap",
                      gap: 6,
                      alignItems: "center",
                      minWidth: 0,
                    }}
                  >
                    <span style={{ flex: "none" }}>{d.category} •</span>
                    <span
                      style={{
                        flex: "none",
                        display: "inline-flex",
                        whiteSpace: "nowrap",
                      }}
                    >
                      <Chip
                        size="sm"
                        variant="secondary"
                        style={{ whiteSpace: "nowrap" }}
                      >
                        {d.person}
                      </Chip>
                    </span>
                  </span>
                </span>
                <ExpiryBadge expiresAt={d.expiresAt} />
              </button>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
