import { Button } from "@heroui/react/button";
import { Card } from "@heroui/react/card";
import { Skeleton } from "@heroui/react/skeleton";
import type { ArsipDocument, ArsipIndex } from "../data";
import { ExpiryBadge, NotConnectedPanel } from "../components/chrome";
import type { View } from "../components/chrome";
import { DRAFT_LABEL, Icon, catIconName, daysLeft, fmtDate } from "../lib/ui";

export function BerandaSkeleton() {
  return (
    <div style={{ display: "grid", gap: 12 }}>
      <Skeleton style={{ height: 76, borderRadius: 12 }} />
      <Skeleton style={{ height: 76, borderRadius: 12 }} />
      <Skeleton style={{ height: 76, borderRadius: 12 }} />
    </div>
  );
}

export function Beranda({
  index,
  loading,
  notConnected = false,
  connectBusy = false,
  onConnect,
  onNavigate,
  onOpenDoc,
  onOpenCategory,
}: {
  index: ArsipIndex | null;
  loading: boolean;
  notConnected?: boolean;
  connectBusy?: boolean;
  onConnect?: () => void;
  onNavigate: (v: View) => void;
  onOpenDoc: (d: ArsipDocument) => void;
  onOpenCategory: (cat: string) => void;
}) {
  // Belum terhubung + belum ada indeks: tampilkan keadaan itu secara
  // eksplisit (bukan skeleton tanpa akhir, bukan data contoh — F-08).
  if (notConnected && !index) {
    return (
      <NotConnectedPanel
        busy={connectBusy}
        onConnect={() => onConnect?.()}
      />
    );
  }
  if (loading || !index) return <BerandaSkeleton />;
  const docs = index.documents || [];
  // Daftar peringatan HANYA <=90 hari, urut urgensi (QC Frank temuan 2)
  const expiring = docs
    .filter((d) => {
      if (!d.expiresAt) return false;
      const dl = daysLeft(d.expiresAt);
      return dl !== null && dl <= 90;
    })
    .sort(
      (a, b) =>
        (daysLeft(a.expiresAt) ?? 99999) - (daysLeft(b.expiresAt) ?? 99999),
    )
    .slice(0, 8);

  return (
    <div>
      <div style={{ display: "flex", gap: 8, marginBottom: 16 }}>
        <Button
          className="touch-target"
          onPress={() => onNavigate("tambah")}
          style={{ flex: 1 }}
        >
          + Tambah Dokumen
        </Button>
        <Button
          className="touch-target"
          variant="secondary"
          onPress={() => onNavigate("album")}
          style={{ flex: 1 }}
        >
          Tambah Foto
        </Button>
      </div>

      <h2 style={{ fontSize: 17, margin: "8px 0 10px" }}>Segera Berakhir</h2>
      {expiring.length === 0 ? (
        <Card>
          <Card.Content style={{ padding: 16, textAlign: "center" }}>
            <Icon name="check" />{" "}
            <p style={{ margin: "6px 0 0" }}>
              Tidak ada dokumen yang mendekati masa berlaku.
            </p>
          </Card.Content>
        </Card>
      ) : (
        <div style={{ display: "grid", gap: 10 }}>
          {expiring.map((d) => (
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
                  {/* Tanpa ellipsis: tahun tidak boleh terpotong (poles C-1) */}
                  <span style={{ fontSize: 13, color: "#4b5563" }}>
                    {d.person} • s.d. {fmtDate(d.expiresAt)}
                  </span>
                </span>
                <ExpiryBadge expiresAt={d.expiresAt} />
              </button>
            </Card>
          ))}
        </div>
      )}

      <h2 style={{ fontSize: 17, margin: "20px 0 10px" }}>Kategori</h2>
      {index.categories.length === 0 ? (
        <p style={{ color: "#6b7280" }}>Belum ada kategori.</p>
      ) : (
        <div
          className="ak-wide-2col"
          style={{
            display: "grid",
            gridTemplateColumns: "1fr 1fr",
            gap: 10,
          }}
        >
          {index.categories.map((c) => (
            <Card key={c}>
              <button
                type="button"
                onClick={() => onOpenCategory(c)}
                className="touch-target"
                style={{
                  display: "flex",
                  flexDirection: "column",
                  alignItems: "flex-start",
                  gap: 4,
                  width: "100%",
                  textAlign: "left",
                  background: "none",
                  border: "none",
                  cursor: "pointer",
                  padding: "12px 14px",
                }}
              >
                <Icon name={catIconName(c)} size={24} />
                <span style={{ fontWeight: 600 }}>{c}</span>
                <span style={{ fontSize: 12, color: "#6b7280" }}>
                  {docs.filter((d) => d.category === c).length} dokumen
                </span>
              </button>
            </Card>
          ))}
        </div>
      )}
      <p style={{ marginTop: 16, fontSize: 12, color: "#6b7280" }}>
        Total {docs.length} dokumen • Status tampilan: {DRAFT_LABEL}
      </p>
    </div>
  );
}
