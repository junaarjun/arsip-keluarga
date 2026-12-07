import { useState } from "react";
import { Button } from "@heroui/react/button";
import { Card } from "@heroui/react/card";
import { Modal } from "@heroui/react/modal";
import { Sheet } from "@heroui/react/sheet";
import { toast } from "@heroui/react/toast";
import type { ArsipDocument } from "../data";
import { ExpiryBadge } from "../components/chrome";
import type { View } from "../components/chrome";
import { Icon, catIconName, fmtDate } from "../lib/ui";

const sheetBtnStyle: React.CSSProperties = {
  display: "flex",
  alignItems: "center",
  gap: 10,
  width: "100%",
  textAlign: "left",
};

export function Detail({
  doc,
  onClose,
  onNavigate,
}: {
  doc: ArsipDocument;
  onClose: () => void;
  onNavigate: (v: View) => void;
}) {
  const [sheetOpen, setSheetOpen] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const history = doc.history || [];

  const rows: Array<[string, React.ReactNode]> = [
    ["Kategori", doc.category],
    ["Pemilik", doc.person],
    ["Nomor", doc.number || "—"],
    ["Tanggal terbit", fmtDate(doc.issuedAt)],
    [
      "Berlaku sampai",
      <span key="exp">
        {fmtDate(doc.expiresAt)} <ExpiryBadge expiresAt={doc.expiresAt} />
      </span>,
    ],
    ["Nama file", doc.fileName || "—"],
    ["Dibuat oleh", doc.createdBy || "—"],
    ["Diperbarui", doc.updatedAt ? String(doc.updatedAt).slice(0, 10) : "—"],
  ];

  return (
    <div
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 50,
        background: "rgba(17,24,39,0.5)",
        display: "flex",
        justifyContent: "center",
      }}
      role="dialog"
      aria-modal="true"
      aria-label="Detail dokumen"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        style={{
          background: "#f6f7f9",
          width: "100%",
          maxWidth: 720,
          height: "100%",
          overflowY: "auto",
          padding: "16px 16px 110px",
        }}
      >
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 8,
          }}
        >
          <h2 style={{ fontSize: 19, margin: 0 }}>{doc.title}</h2>
          <Button
            className="touch-target"
            variant="secondary"
            isIconOnly
            aria-label="Tutup"
            onPress={onClose}
          >
            ✕
          </Button>
        </div>

        <Card style={{ marginTop: 14 }}>
          <Card.Content
            style={{ padding: 24, textAlign: "center", color: "#4b5563" }}
          >
            <Icon name={catIconName(doc.category)} size={44} />
            <p style={{ margin: "8px 0 0", fontSize: 13 }}>
              Pratinjau file (placeholder Tahap A)
              <br />
              {doc.fileName || "—"}
            </p>
          </Card.Content>
        </Card>

        <dl style={{ marginTop: 16 }}>
          {rows.map(([k, v]) => (
            <div
              key={k}
              style={{
                display: "flex",
                justifyContent: "space-between",
                gap: 16,
                padding: "9px 0",
                borderBottom: "1px solid #e5e7eb",
              }}
            >
              <dt style={{ color: "#6b7280", fontSize: 13 }}>{k}</dt>
              <dd style={{ margin: 0, textAlign: "right", fontSize: 14 }}>
                {v}
              </dd>
            </div>
          ))}
        </dl>

        <h3 style={{ fontSize: 16, margin: "20px 0 8px" }}>Riwayat Versi</h3>
        {history.length === 0 ? (
          <p style={{ color: "#6b7280", fontSize: 14 }}>
            Belum ada versi lama. Versi sebelumnya akan muncul di sini sesudah
            dokumen diperbarui.
          </p>
        ) : (
          <ul style={{ paddingLeft: 18, fontSize: 14 }}>
            {history.map((h, i) => (
              <li key={i}>
                Versi lama {i + 1} — berlaku s.d. {fmtDate(h.expiresAt)}
              </li>
            ))}
          </ul>
        )}

        <div
          style={{
            position: "fixed",
            bottom: 0,
            left: 0,
            right: 0,
            display: "flex",
            justifyContent: "center",
            padding: "10px 16px calc(10px + env(safe-area-inset-bottom))",
            background: "#fff",
            borderTop: "1px solid #e5e7eb",
          }}
        >
          <div style={{ width: "100%", maxWidth: 720 }}>
            <Button
              className="touch-target"
              fullWidth
              onPress={() => setSheetOpen(true)}
            >
              Aksi Dokumen
            </Button>
          </div>
        </div>
      </div>

      {/* Action sheet Detail: Sheet HeroUI, placement bottom (R-2) */}
      <Sheet
        isOpen={sheetOpen}
        onOpenChange={setSheetOpen}
        placement="bottom"
      >
        <Sheet.Backdrop>
          <Sheet.Content className="mx-auto max-w-[720px]">
            <Sheet.Dialog>
              <Sheet.Handle />
              <Sheet.Header>
                <Sheet.Heading>Aksi Dokumen</Sheet.Heading>
              </Sheet.Header>
              <Sheet.Body>
                <div style={{ display: "grid", gap: 6 }}>
                  <Button
                    className="touch-target"
                    variant="secondary"
                    style={sheetBtnStyle}
                    onPress={() => {
                      setSheetOpen(false);
                      toast("Fitur ini aktif pada tahap integrasi Drive (Tahap B)");
                    }}
                  >
                    Unduh
                  </Button>
                  <Button
                    className="touch-target"
                    variant="secondary"
                    style={sheetBtnStyle}
                    onPress={() => {
                      setSheetOpen(false);
                      toast("Fitur ini aktif pada tahap integrasi Drive (Tahap B)");
                    }}
                  >
                    Bagikan
                  </Button>
                  <Button
                    className="touch-target"
                    variant="secondary"
                    style={sheetBtnStyle}
                    onPress={() => {
                      setSheetOpen(false);
                      onClose();
                      onNavigate("tambah");
                      toast("Tambahkan file baru, lalu simpan sebagai versi terbaru");
                    }}
                  >
                    Perbarui Dokumen
                  </Button>
                  <Button
                    className="touch-target"
                    variant="secondary"
                    style={sheetBtnStyle}
                    onPress={() => {
                      setSheetOpen(false);
                      toast(
                        history.length
                          ? "Riwayat tampil di bagian bawah detail"
                          : "Belum ada riwayat versi",
                      );
                    }}
                  >
                    Lihat Riwayat
                  </Button>
                  <Button
                    className="touch-target"
                    variant="danger"
                    style={sheetBtnStyle}
                    onPress={() => {
                      setSheetOpen(false);
                      setConfirmOpen(true);
                    }}
                  >
                    Pindah ke Riwayat
                  </Button>
                  <Button
                    className="touch-target"
                    variant="tertiary"
                    style={sheetBtnStyle}
                    onPress={() => setSheetOpen(false)}
                  >
                    Batal
                  </Button>
                </div>
              </Sheet.Body>
            </Sheet.Dialog>
          </Sheet.Content>
        </Sheet.Backdrop>
      </Sheet>

      {/* Konfirmasi destruktif: Modal matang (R-2) */}
      <Modal isOpen={confirmOpen} onOpenChange={setConfirmOpen}>
        <Modal.Backdrop>
          <Modal.Container>
            <Modal.Dialog>
              <Modal.Header>
                <Modal.Heading>Pindah ke Riwayat?</Modal.Heading>
              </Modal.Header>
              <Modal.Body>
                <p>
                  Dokumen &quot;{doc.title}&quot; akan dipindah ke Riwayat.
                  Aksi ini perlu konfirmasi.
                </p>
              </Modal.Body>
              <Modal.Footer>
                <Button
                  className="touch-target"
                  variant="tertiary"
                  onPress={() => setConfirmOpen(false)}
                >
                  Batal
                </Button>
                <Button
                  className="touch-target"
                  variant="danger"
                  onPress={() => {
                    setConfirmOpen(false);
                    toast("Dipindah ke Riwayat — placeholder Tahap A (belum terhubung Drive)");
                    onClose();
                  }}
                >
                  Ya, Lanjutkan
                </Button>
              </Modal.Footer>
            </Modal.Dialog>
          </Modal.Container>
        </Modal.Backdrop>
      </Modal>
    </div>
  );
}
