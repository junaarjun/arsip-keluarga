/* Arsip Keluarga — seed.js
 * Data contoh Tahap A (lokal, fiktif sepenuhnya).
 * Semua nomor dokumen bertanda CONTOH; semua fileId berawalan "contoh-".
 * Sumber kebenaran kategori/orang: SPEC-DESAIN.md keputusan 7 & 8,
 * design.md §3 & §4. Jangan ubah daftar 15 kategori / 5 orang tanpa
 * amandemen spec.
 */
(function () {
  "use strict";

  if (typeof window === "undefined") {
    return;
  }

  window.ARSIP_SEED = {
    version: 1,
    updatedAt: "2026-12-06T00:00:00+08:00",
    categories: [
      "KTP",
      "KK",
      "Akta",
      "Ijazah",
      "Paspor",
      "SIM",
      "STNK",
      "BPJS",
      "Asuransi",
      "Sertifikat",
      "Piagam",
      "Lainnya",
      "Buku Nikah",
      "KIA",
      "NPWP"
    ],
    people: ["Orang A", "Orang B", "Anak A", "Anak B", "Keluarga Bersama"],
    documents: [
      {
        id: "doc-contoh-001",
        category: "SIM",
        person: "Orang A",
        title: "SIM A (Contoh)",
        number: "CONTOH-0001",
        issuedAt: "2021-12-20",
        expiresAt: "2026-12-20",
        fileId: "contoh-file-001",
        fileName: "SIM_OrangA_2026-12-20.pdf",
        history: [],
        createdBy: "Orang A",
        updatedAt: "2026-12-06T00:00:00+08:00"
      },
      {
        id: "doc-contoh-002",
        category: "STNK",
        person: "Orang A",
        title: "STNK Motor (Contoh)",
        number: "CONTOH-0002",
        issuedAt: "2026-02-15",
        expiresAt: "2027-02-15",
        fileId: "contoh-file-002",
        fileName: "STNK_OrangA_2027-02-15.pdf",
        history: [],
        createdBy: "Orang A",
        updatedAt: "2026-12-06T00:00:00+08:00"
      },
      {
        id: "doc-contoh-003",
        category: "Paspor",
        person: "Orang B",
        title: "Paspor (Contoh)",
        number: "CONTOH-0003",
        issuedAt: "2024-05-10",
        expiresAt: "2034-05-10",
        fileId: "contoh-file-003",
        fileName: "Paspor_OrangB_2034-05-10.pdf",
        history: [
          { fileId: "contoh-file-003-lama", expiresAt: "2024-05-09" }
        ],
        createdBy: "Orang B",
        updatedAt: "2026-12-06T00:00:00+08:00"
      },
      {
        id: "doc-contoh-004",
        category: "KK",
        person: "Keluarga Bersama",
        title: "Kartu Keluarga (Contoh)",
        number: "CONTOH-0004",
        issuedAt: "2023-01-15",
        expiresAt: null,
        fileId: "contoh-file-004",
        fileName: "KK_KeluargaBersama_2023.pdf",
        history: [],
        createdBy: "Orang A",
        updatedAt: "2026-12-06T00:00:00+08:00"
      },
      {
        id: "doc-contoh-005",
        category: "KIA",
        person: "Anak A",
        title: "KIA Anak A (Contoh)",
        number: "CONTOH-0005",
        issuedAt: "2024-11-01",
        expiresAt: "2029-11-01",
        fileId: "contoh-file-005",
        fileName: "KIA_AnakA_2029-11-01.pdf",
        history: [],
        createdBy: "Orang A",
        updatedAt: "2026-12-06T00:00:00+08:00"
      },
      {
        id: "doc-contoh-006",
        category: "BPJS",
        person: "Anak B",
        title: "BPJS Kesehatan Anak B (Contoh)",
        number: "CONTOH-0006",
        issuedAt: "2026-11-01",
        expiresAt: null,
        fileId: "contoh-file-006",
        fileName: "BPJS_AnakB_2026.pdf",
        history: [],
        createdBy: "Orang B",
        updatedAt: "2026-12-06T00:00:00+08:00"
      },
      {
        id: "doc-contoh-007",
        category: "Akta",
        person: "Anak B",
        title: "Akta Kelahiran Anak B (Contoh)",
        number: "CONTOH-0007",
        issuedAt: "2026-11-05",
        expiresAt: null,
        fileId: "contoh-file-007",
        fileName: "Akta_AnakB_2026.pdf",
        history: [],
        createdBy: "Orang A",
        updatedAt: "2026-12-06T00:00:00+08:00"
      }
    ],
    album: {
      children: [
        {
          name: "Anak A",
          years: [
            {
              year: 2026,
              months: [
                { month: 11, count: 3 },
                { month: 10, count: 2 }
              ]
            },
            {
              year: 2025,
              months: [{ month: 12, count: 2 }]
            }
          ]
        },
        {
          name: "Anak B",
          years: [
            {
              year: 2026,
              months: [{ month: 11, count: 2 }]
            }
          ]
        }
      ],
      photos: [
        { id: "foto-contoh-001", name: "contoh-anak-a-2026-11-01.jpg", hash: "hash-contoh-001", child: "Anak A", year: 2026, month: 11 },
        { id: "foto-contoh-002", name: "contoh-anak-a-2026-11-02.jpg", hash: "hash-contoh-002", child: "Anak A", year: 2026, month: 11 },
        { id: "foto-contoh-003", name: "contoh-anak-a-2026-11-03.jpg", hash: "hash-contoh-003", child: "Anak A", year: 2026, month: 11 },
        { id: "foto-contoh-004", name: "contoh-anak-a-2026-10-01.jpg", hash: "hash-contoh-004", child: "Anak A", year: 2026, month: 10 },
        { id: "foto-contoh-005", name: "contoh-anak-a-2026-10-02.jpg", hash: "hash-contoh-005", child: "Anak A", year: 2026, month: 10 },
        { id: "foto-contoh-006", name: "contoh-anak-a-2025-12-01.jpg", hash: "hash-contoh-006", child: "Anak A", year: 2025, month: 12 },
        { id: "foto-contoh-007", name: "contoh-anak-a-2025-12-02.jpg", hash: "hash-contoh-007", child: "Anak A", year: 2025, month: 12 },
        { id: "foto-contoh-008", name: "contoh-anak-b-2026-11-01.jpg", hash: "hash-contoh-008", child: "Anak B", year: 2026, month: 11 },
        { id: "foto-contoh-009", name: "contoh-anak-b-2026-11-02.jpg", hash: "hash-contoh-009", child: "Anak B", year: 2026, month: 11 }
      ]
    }
  };
})();
