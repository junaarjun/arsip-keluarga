import { useState } from "react";
import { Button } from "@heroui/react/button";
import { Card } from "@heroui/react/card";
import { Input } from "@heroui/react/input";
import { Label } from "@heroui/react/label";
import { Modal } from "@heroui/react/modal";
import { TextField } from "@heroui/react/textfield";
import { toast } from "@heroui/react/toast";
import { createIndexCache, disconnectSession, revoke, useArsipData } from "../data";
import type { ArsipIndex } from "../data";
import { DRAFT_LABEL } from "../lib/ui";

function Group({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}) {
  return (
    <div style={{ marginBottom: 20 }}>
      <h2 style={{ fontSize: 15, margin: "0 0 8px", color: "#374151" }}>
        {title}
      </h2>
      <Card>
        <Card.Content style={{ padding: "4px 14px" }}>{children}</Card.Content>
      </Card>
    </div>
  );
}

function Row({
  label,
  sub,
  onPress,
}: {
  label: string;
  sub: string;
  onPress?: () => void;
}) {
  const inner = (
    <>
      <span>{label}</span>
      <span style={{ color: "#6b7280", fontSize: 12 }}>{sub}</span>
    </>
  );
  const style: React.CSSProperties = {
    display: "flex",
    justifyContent: "space-between",
    alignItems: "center",
    gap: 12,
    width: "100%",
    minHeight: 48,
    padding: "8px 0",
    borderBottom: "1px solid #f3f4f6",
    textAlign: "left",
    background: "none",
    borderTop: "none",
    borderLeft: "none",
    borderRight: "none",
    fontSize: 14,
  };
  return onPress ? (
    <button type="button" style={{ ...style, cursor: "pointer" }} onClick={onPress}>
      {inner}
    </button>
  ) : (
    <div style={style}>{inner}</div>
  );
}

export function Pengaturan({
  index,
  onReload,
  onLock,
  googleMode = false,
  googleConnected = false,
  connectBusy = false,
  onConnectDrive,
  onDisconnected,
}: {
  index: ArsipIndex | null;
  onReload: () => Promise<void>;
  onLock: () => void;
  googleMode?: boolean;
  googleConnected?: boolean;
  connectBusy?: boolean;
  onConnectDrive?: () => void;
  onDisconnected?: () => void;
}) {
  const data = useArsipData();
  const [addKind, setAddKind] = useState<"kategori" | "orang" | null>(null);
  const [newName, setNewName] = useState("");
  const [revokeBusy, setRevokeBusy] = useState(false);
  const [revokeMsg, setRevokeMsg] = useState<{
    kind: "success" | "error";
    text: string;
  } | null>(null);
  const docs = index?.documents || [];

  // "Putuskan akses" (M-05 + A-03, kontrak sesi §1.4 butir 3):
  // komposisi resmi lapisan data disconnectSession({revoke, cache})
  // — revoke() mencabut token lewat GIS, menghapus penanda sesi,
  // dan membersihkan memori; lalu cache indeks lokal ikut
  // dibersihkan. Sesudah ini refresh app TIDAK menyambung senyap
  // lagi (penanda sudah hilang — konsekuensi yang benar). Hasilnya
  // WAJIB terlihat: sukses ditampilkan apa adanya; kegagalan —
  // termasuk GIS gagal dimuat, di mana penanda + memori tetap
  // dibersihkan lapisan data tetapi error diteruskan — ditampilkan
  // sebagai error, bukan ditelan; pada jalur gagal itu cache tetap
  // dibersihkan di sini supaya tidak ada sisa metadata keluarga di
  // perangkat. Pada kedua hasil UI induk diberi tahu agar keadaan
  // kembali ke belum-terhubung.
  const handleRevoke = async () => {
    setRevokeBusy(true);
    setRevokeMsg(null);
    // Cache = pembungkus tanpa-state atas INDEX_CACHE_KEY yang
    // sama dengan yang dipakai useIndex — instance ini membersihkan
    // kunci yang sama.
    const cache = createIndexCache();
    try {
      await disconnectSession({ revoke, cache });
      setRevokeMsg({
        kind: "success",
        text: "Akses Google diputuskan. Token dicabut dari Google dan dihapus dari memori; penanda sesi dan cache indeks di perangkat ikut dibersihkan — app tidak akan menyambung sendiri lagi. Hubungkan lagi untuk memuat data Drive.",
      });
    } catch (e) {
      cache.clear();
      setRevokeMsg({
        kind: "error",
        text:
          "Token di memori, penanda sesi, dan cache indeks sudah dibersihkan, tetapi pencabutan akses di Google gagal: " +
          (e instanceof Error ? e.message : String(e)),
      });
    } finally {
      setRevokeBusy(false);
      onDisconnected?.();
    }
  };

  const submitAdd = async () => {
    const name = newName.trim();
    if (!name || !addKind) return;
    try {
      if (addKind === "kategori") await data.addCategory(name);
      else await data.addPerson(name);
      toast.success(
        addKind === "kategori" ? "Kategori ditambahkan" : "Orang ditambahkan",
      );
      setAddKind(null);
      setNewName("");
      await onReload();
    } catch (e) {
      toast.danger("Gagal: " + (e instanceof Error ? e.message : String(e)));
    }
  };

  return (
    <div>
      <Group title="Kategori">
        {(index?.categories || []).map((c) => (
          <Row
            key={c}
            label={c}
            sub={docs.filter((d) => d.category === c).length + " dokumen"}
          />
        ))}
        <div style={{ padding: "10px 0" }}>
          <Button
            className="touch-target"
            variant="secondary"
            fullWidth
            onPress={() => {
              setNewName("");
              setAddKind("kategori");
            }}
          >
            + Tambah Kategori
          </Button>
        </div>
      </Group>

      <Group title="Orang">
        {(index?.people || []).map((p) => (
          <Row
            key={p}
            label={p}
            sub={docs.filter((d) => d.person === p).length + " dokumen"}
          />
        ))}
        <div style={{ padding: "10px 0" }}>
          <Button
            className="touch-target"
            variant="secondary"
            fullWidth
            onPress={() => {
              setNewName("");
              setAddKind("orang");
            }}
          >
            + Tambah Orang
          </Button>
        </div>
      </Group>

      <Group title="Keamanan">
        <Row label="Ganti PIN" sub="Tahap berikutnya" />
        <Row label="Biometrik" sub="Tahap berikutnya (belum aktif)" />
        <Row label="Kunci Sekarang" sub="Ketuk untuk mengunci" onPress={onLock} />
      </Group>

      <Group title="Data & Cadangan">
        <Row
          label="Akun Drive"
          sub={
            !googleMode
              ? "Mode lokal (dev) — tanpa akun Google"
              : googleConnected
                ? "Terhubung — token hanya di memori sesi ini"
                : "Belum terhubung"
          }
        />
        {googleMode && !googleConnected && (
          <div style={{ padding: "10px 0" }}>
            <Button
              className="touch-target"
              fullWidth
              isDisabled={connectBusy}
              onPress={() => onConnectDrive?.()}
            >
              {connectBusy ? "Menghubungkan…" : "Hubungkan"}
            </Button>
          </div>
        )}
        {googleMode && googleConnected && (
          <div style={{ padding: "10px 0" }}>
            <Button
              className="touch-target"
              variant="secondary"
              fullWidth
              isDisabled={revokeBusy}
              onPress={() => void handleRevoke()}
            >
              {revokeBusy ? "Memutuskan…" : "Putuskan akses"}
            </Button>
          </div>
        )}
        {revokeMsg && (
          <p
            role="alert"
            style={{
              fontSize: 13,
              margin: "4px 0 10px",
              padding: "10px 12px",
              borderRadius: 10,
              background: revokeMsg.kind === "success" ? "#ecfdf5" : "#fef2f2",
              color: revokeMsg.kind === "success" ? "#065f46" : "#b91c1c",
            }}
          >
            {revokeMsg.text}
          </p>
        )}
        <Row
          label="Indeks terakhir diperbarui"
          sub={index?.updatedAt ? String(index.updatedAt).slice(0, 10) : "—"}
        />
        <Row label="Unduh Cadangan Indeks" sub="Tahap B" />
      </Group>

      <Group title="Batas Keamanan PIN (F-03)">
        <div
          style={{ fontSize: 13, color: "#374151", padding: "10px 0" }}
        >
          <p style={{ margin: "0 0 8px" }}>
            PIN aplikasi adalah <strong>kunci layar, bukan enkripsi</strong>.
            PIN menjaga app tidak dibuka sembarangan di perangkat ini,
            tetapi PIN tidak mengenkripsi data di Google Drive maupun
            salinan indeks di perangkat.
          </p>
          <p style={{ margin: "0 0 8px" }}>
            Perlindungan data bertumpu berlapis: pertama kunci perangkat
            &amp; biometrik HP, lalu biometrik app, lalu PIN app.
          </p>
          <p style={{ margin: 0 }}>
            Token akses Google <strong>tidak disimpan persisten</strong>{" "}
            di perangkat — token hanya hidup di memori selama sesi app
            terbuka dan terhapus saat app dikunci (termasuk auto-lock 5
            menit) atau akses diputuskan.
          </p>
        </div>
      </Group>

      <p style={{ fontSize: 12, color: "#6b7280" }}>
        Arsip Keluarga • Status: {DRAFT_LABEL}. Auto-lock 5 menit aktif
        (ikut menghapus token Google dari memori); biometrik belum aktif.
      </p>

      <Modal
        isOpen={addKind !== null}
        onOpenChange={(open) => {
          if (!open) setAddKind(null);
        }}
      >
        <Modal.Backdrop>
          <Modal.Container>
            <Modal.Dialog>
              <Modal.Header>
                <Modal.Heading>
                  Tambah {addKind === "kategori" ? "Kategori" : "Orang"}
                </Modal.Heading>
              </Modal.Header>
              <Modal.Body>
                <TextField value={newName} onChange={setNewName}>
                  <Label>
                    Nama {addKind === "kategori" ? "kategori" : "orang"} baru
                  </Label>
                  <Input placeholder="Ketik nama…" />
                </TextField>
              </Modal.Body>
              <Modal.Footer>
                <Button
                  className="touch-target"
                  variant="tertiary"
                  onPress={() => setAddKind(null)}
                >
                  Batal
                </Button>
                <Button
                  className="touch-target"
                  isDisabled={!newName.trim()}
                  onPress={submitAdd}
                >
                  Tambah
                </Button>
              </Modal.Footer>
            </Modal.Dialog>
          </Modal.Container>
        </Modal.Backdrop>
      </Modal>
    </div>
  );
}
