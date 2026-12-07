import { useRef, useState } from "react";
import { Button } from "@heroui/react/button";
import { Input } from "@heroui/react/input";
import { Label } from "@heroui/react/label";
import { TextField } from "@heroui/react/textfield";
import { toast } from "@heroui/react/toast";
import { useArsipData } from "../data";
import type { ArsipIndex } from "../data";
import { FilterChip, Stepper } from "../components/chrome";
import { DateFieldIso } from "../components/DateFieldIso";
import type { View } from "../components/chrome";
import { fmtDate } from "../lib/ui";

interface PageFile {
  name: string;
  type: string;
  url: string | null;
}

export function Tambah({
  index,
  onNavigate,
  onSaved,
  ensureCalendar,
}: {
  index: ArsipIndex | null;
  onNavigate: (v: View) => void;
  onSaved: () => Promise<void>;
  /**
   * Scope Calendar inkremental (O-04/M-07): dipanggil di dalam gestur
   * simpan yang sama bila dokumen punya tanggal kedaluwarsa.
   * Mengembalikan teks peringatan bila Calendar gagal/ditolak, atau
   * null bila siap — TIDAK pernah melempar ke pemanggil.
   */
  ensureCalendar?: (expiresAt: string) => Promise<string | null>;
}) {
  const data = useArsipData();
  const [step, setStep] = useState(1);
  const [files, setFiles] = useState<PageFile[]>([]);
  const [title, setTitle] = useState("");
  const [number, setNumber] = useState("");
  const [fileName, setFileName] = useState("");
  const [issued, setIssued] = useState("");
  const [expires, setExpires] = useState("");
  const [cat, setCat] = useState("");
  const [person, setPerson] = useState("");
  const [error, setError] = useState("");
  const camRef = useRef<HTMLInputElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const addFiles = (list: FileList | null) => {
    if (!list) return;
    const next: PageFile[] = [];
    Array.from(list).forEach((f) => {
      next.push({
        name: f.name,
        type: f.type,
        url: f.type.startsWith("image/") ? URL.createObjectURL(f) : null,
      });
    });
    setFiles((prev) => [...prev, ...next]);
  };

  // Contoh hasil OCR (temuan 5): kategori mengikuti petunjuk OCR pada
  // judul; ORANG sengaja TIDAK terpraseleksi.
  const fillOcrExample = () => {
    const t = title || "SIM A";
    if (!title) setTitle(t);
    if (!number) setNumber("CONTOH-0000");
    if (!fileName && files.length) setFileName(files[0].name);
    const hay = (t + " " + (fileName || files[0]?.name || "")).toUpperCase();
    const cats = [...(index?.categories || [])].sort(
      (a, b) => b.length - a.length,
    );
    let found = "";
    for (const c of cats) {
      if (hay.includes(c.toUpperCase())) {
        found = c;
        break;
      }
    }
    setCat(found);
    setPerson("");
    setError("");
  };

  const validateStep2 = (): boolean => {
    const msgs: string[] = [];
    if (!cat) msgs.push("Kategori belum dipilih — pilih kategori dulu.");
    if (!person)
      msgs.push("Pemilik/orang belum dipilih — pilih pemilik dulu.");
    setError(msgs.join(" "));
    if (msgs.length) toast.danger(msgs[0]);
    return msgs.length === 0;
  };

  const save = async () => {
    if (!title.trim()) {
      toast.danger("Judul dokumen wajib diisi");
      setStep(2);
      return;
    }
    if (!cat || !person) {
      toast.danger("Kategori dan pemilik wajib dipilih");
      setStep(2);
      validateStep2();
      return;
    }
    // Scope Calendar inkremental di gestur simpan yang sama (O-04):
    // dokumen bermasa berlaku memicu pembuatan pengingat, jadi
    // connect("calendar") diminta SEBELUM simpan bila belum terhubung.
    // Kegagalan/penolakan Calendar TIDAK menggagalkan penyimpanan
    // (design §7) — cukup jadi peringatan terlihat sesudah tersimpan.
    let calendarWarning: string | null = null;
    if (expires && ensureCalendar) {
      try {
        calendarWarning = await ensureCalendar(expires);
      } catch (e) {
        calendarWarning =
          "Pengingat kalender belum aktif: " +
          (e instanceof Error ? e.message : String(e)) +
          " Dokumen tetap disimpan.";
      }
    }
    try {
      await data.saveDocument({
        id: "doc-" + Date.now(),
        category: cat,
        person,
        title: title.trim(),
        number: number.trim(),
        issuedAt: issued || null,
        expiresAt: expires || null,
        fileName: fileName.trim() || files[0]?.name || "",
        history: [],
        createdBy: "Jun",
        updatedAt: new Date().toISOString(),
      });
      toast.success("Dokumen tersimpan");
      // Peringatan Calendar tampil SETELAH sukses simpan: dokumen
      // sudah tersimpan, yang gagal hanya pengingatnya (design §7).
      if (calendarWarning) toast.danger(calendarWarning);
      setFiles([]);
      setCat("");
      setPerson("");
      setTitle("");
      setNumber("");
      setFileName("");
      setIssued("");
      setExpires("");
      setStep(1);
      await onSaved();
      onNavigate("dokumen");
    } catch (e) {
      toast.danger(
        "Gagal menyimpan: " + (e instanceof Error ? e.message : String(e)),
      );
    }
  };

  const summaryRows: Array<[string, string]> = [
    ["Judul", title || "—"],
    ["Nomor", number || "—"],
    ["Kategori", cat || "—"],
    ["Pemilik", person || "—"],
    ["Tanggal terbit", fmtDate(issued || null)],
    ["Berlaku sampai", fmtDate(expires || null)],
    ["Nama file", fileName || "—"],
    ["Jumlah halaman/file", String(files.length)],
  ];

  return (
    <div>
      <Stepper step={step} />

      {step === 1 && (
        <div>
          <p style={{ color: "#4b5563", fontSize: 14 }}>
            Foto dokumen dengan kamera atau unggah file PDF/JPG. Multi-halaman
            akan digabung jadi satu PDF pada tahap integrasi (belum aktif di
            Tahap A).
          </p>
          <div style={{ display: "flex", gap: 8 }}>
            <Button
              className="touch-target"
              style={{ flex: 1 }}
              onPress={() => camRef.current?.click()}
            >
              Ambil Foto
            </Button>
            <Button
              className="touch-target"
              variant="secondary"
              style={{ flex: 1 }}
              onPress={() => fileRef.current?.click()}
            >
              Upload File
            </Button>
          </div>
          <input
            ref={camRef}
            type="file"
            accept="image/*"
            capture="environment"
            multiple
            hidden
            onChange={(e) => {
              addFiles(e.target.files);
              e.target.value = "";
            }}
          />
          <input
            ref={fileRef}
            type="file"
            accept="image/*,.pdf"
            multiple
            hidden
            onChange={(e) => {
              addFiles(e.target.files);
              e.target.value = "";
            }}
          />
          <div
            style={{
              display: "flex",
              gap: 8,
              flexWrap: "wrap",
              marginTop: 14,
            }}
          >
            {files.map((f, i) => (
              <div key={i} className="ak-thumb">
                {f.url ? (
                  <img src={f.url} alt="" />
                ) : (
                  <span
                    style={{
                      display: "flex",
                      height: "100%",
                      alignItems: "center",
                      justifyContent: "center",
                      fontSize: 10,
                      padding: 6,
                      textAlign: "center",
                    }}
                  >
                    {f.name}
                  </span>
                )}
                <button
                  type="button"
                  className="ak-thumb-remove"
                  aria-label="Hapus halaman"
                  onClick={() =>
                    setFiles((prev) => prev.filter((_, j) => j !== i))
                  }
                >
                  <span className="ak-thumb-remove-glyph" aria-hidden="true">
                    ✕
                  </span>
                </button>
              </div>
            ))}
          </div>
          {files.length === 0 && (
            <p style={{ color: "#6b7280", fontSize: 14 }}>
              Belum ada halaman. Tambahkan minimal satu foto/file untuk
              lanjut.
            </p>
          )}
          <Button
            className="touch-target"
            fullWidth
            isDisabled={files.length === 0}
            onPress={() => {
              fillOcrExample();
              setStep(2);
            }}
            style={{ marginTop: 12 }}
          >
            Lanjut ke Cek OCR
          </Button>
        </div>
      )}

      {step === 2 && (
        <div>
          <p
            style={{
              background: "#fef3c7",
              borderRadius: 10,
              padding: "10px 12px",
              fontSize: 14,
            }}
          >
            Hasil OCR — <strong>CONTOH</strong> (wajib dicek &amp; betulkan
            sebelum simpan)
          </p>
          <div style={{ display: "grid", gap: 14 }}>
            <TextField value={title} onChange={setTitle}>
              <Label>Judul dokumen</Label>
              <Input placeholder="mis. SIM A" />
            </TextField>
            <TextField value={number} onChange={setNumber}>
              <Label>Nomor dokumen</Label>
              <Input placeholder="Nomor dokumen" />
            </TextField>
            <div>
              <div style={{ fontSize: 14, marginBottom: 4 }}>
                Kategori (wajib dipilih)
              </div>
              <div className="ak-chipwrap">
                {(index?.categories || []).map((c) => (
                  <FilterChip
                    key={c}
                    label={c}
                    selected={cat === c}
                    onToggle={() => {
                      setCat(c);
                      if (person) setError("");
                    }}
                  />
                ))}
              </div>
            </div>
            <div>
              <div style={{ fontSize: 14, marginBottom: 4 }}>
                Pemilik / Orang (wajib dipilih)
              </div>
              <div className="ak-chipwrap">
                {(index?.people || []).map((p) => (
                  <FilterChip
                    key={p}
                    label={p}
                    selected={person === p}
                    onToggle={() => {
                      setPerson(p);
                      if (cat) setError("");
                    }}
                  />
                ))}
              </div>
            </div>
            <DateFieldIso
              label="Tanggal terbit"
              valueIso={issued}
              onChange={setIssued}
            />
            <DateFieldIso
              label="Berlaku sampai"
              valueIso={expires}
              onChange={setExpires}
            />
            <TextField value={fileName} onChange={setFileName}>
              <Label>Nama file</Label>
              <Input placeholder="Nama file" />
            </TextField>
          </div>
          {error && (
            <p role="alert" style={{ color: "#b91c1c", fontSize: 14 }}>
              {error}
            </p>
          )}
          <div style={{ display: "flex", gap: 8, marginTop: 14 }}>
            <Button
              className="touch-target"
              variant="secondary"
              onPress={() => setStep(1)}
            >
              Kembali
            </Button>
            <Button
              className="touch-target"
              onPress={() => {
                if (validateStep2()) setStep(3);
              }}
              style={{ flex: 1 }}
            >
              Lanjut ke Ringkasan
            </Button>
          </div>
        </div>
      )}

      {step === 3 && (
        <div>
          <h2 style={{ fontSize: 17, margin: "0 0 8px" }}>Ringkasan</h2>
          <dl>
            {summaryRows.map(([k, v]) => (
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
                <dd style={{ margin: 0, fontSize: 14 }}>{v}</dd>
              </div>
            ))}
          </dl>
          <p style={{ color: "#6b7280", fontSize: 13 }}>
            File akan disimpan ke Dokumen/&lt;Kategori&gt;/&lt;Orang&gt;/ dan
            indeks diperbarui. Bila ada masa berlaku, app meminta izin
            Calendar pada gestur simpan ini dan membuat pengingat H-30
            &amp; H-7; bila izin Calendar ditolak, dokumen tetap tersimpan
            tanpa pengingat dan peringatan ditampilkan.
          </p>
          <div style={{ display: "flex", gap: 8, marginTop: 14 }}>
            <Button
              className="touch-target"
              variant="secondary"
              onPress={() => setStep(2)}
            >
              Kembali
            </Button>
            <Button
              className="touch-target"
              onPress={save}
              style={{ flex: 1 }}
            >
              Simpan Dokumen
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
