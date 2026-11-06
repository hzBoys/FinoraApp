# Finora Autonomous Development Environment (ADE v2.1)

Pedoman operasional pengembangan adaptif multi-agent pada repositori Finora.

---

## 1. Lima Peran Kanonikal (Canonical Roles)

Machine-readable role identifier strictly:
- `Architect`
- `Builder`
- `QA`
- `Reviewer`
- `Remediation Engineer`

Dilarang membuat alias peran baru. Setiap peran dilarang melakukan *self-approval*.

---

## 2. Tingkat Risiko (Risk Modes) & Bentuk Graf (Workflow Shapes)

### A. Execution Modes
1. **FAST:** Perubahan styling UI murni, perbaikan teks/wording, atau refaktor lokal berisiko rendah tanpa dampak logika/data.
   - Pipeline: `Builder → Targeted QA`
2. **STANDARD:** Fitur atau komponen aplikasi normal tanpa mutasi skema database/keamanan.
   - Pipeline: `Architect → DAG → Builder(s) → Targeted QA → Integration QA → Reviewer`
3. **CRITICAL:** Menyentuh kalkulasi/semantik finansial, skema database, migrasi, autentikasi, otorisasi/RLS, kunci API, dan operasi destruktif.
   - Pipeline: `Architect → Risk Audit → [Human Gate jika perlu] → Isolated Builder(s) → Full Relevant QA → Reviewer → [Human Gate]`

### B. Workflow Shapes
- **IMPLEMENTATION:** Menggunakan alur standar mode terkait.
- **VERIFICATION_ONLY:** `Architect → QA(s) Paralel → Konsolidasi Laporan` (tanpa memanggil Builder).
- **DEFECT_FIX:** `Remediation Engineer → Targeted QA → Reviewer`.
- **ANALYSIS_ONLY:** `Architect → Reviewer` (read-only).

---

## 3. Human Gates (Persetujuan Wajib Manusia)

Human approval mutlak diperlukan sebelum:
1. Perubahan metodologi finansial atau spesifikasi produk yang belum ditentukan.
2. Operasi database yang bersifat destruktif atau ireversibel.
3. Tindakan keamanan atau manipulasi kredensial lokal.
4. **Material Dependency / Infrastructure Change** (pustaka baru dengan implikasi keamanan/privasi, perubahan runtime, atau penyedia cloud baru).
5. Perluasan cakupan (*scope expansion*) yang mengubah batasan deliverable.
6. Pembuatan commit Git (`git commit`).
7. Pengunggahan cabang Git (`git push`).
8. Penggabungan cabang Git (`git merge`).
9. Rilis / Deployment ke staging atau produksi.

---

## 4. Kebijakan Konkurensi & Worktree

- **Default Writer Cap:** Sekitar 3 concurrent writer (`Builder` / `Remediation Engineer`). Worker read-only (`Architect`, `Reviewer`) dan `QA` tidak dihitung ke writer cap.
- **Git Worktree Terisolasi (`--worktree new-child`):**
  - Wajib saat terdapat $\ge 2$ writer paralel atau potensi tumpang tindih berkas.
  - Single writer dapat menggunakan `current` workspace jika aman dan terisolasi.
- **Otoritas Git Integration:** Koordinator berwenang menyusun integrasi dan memeriksa konflik, tetapi komit/merge/push mutlak berada di bawah Human Gate.

---

## 5. Perlindungan Database & Keamanan Kredensial

- **SHARED_TEAM_DB_WRITE:** `DENY BY DEFAULT`. Dilarang keras melakukan write ke database tim (`ophepwhbraswwuizyssv`).
- **Finora-Dev:** Project ref `xlzwbptcxwneaecwqfzh` adalah lingkungan pengembangan terisolasi yang diizinkan (maksimal 1 writer database aktif).
- **Secret Policy:** Dilarang mencetak, mengekspos ke argv, atau menyimpan connection URI/password ke dalam log maupun repositori.

---

## 6. Evidence Ledger & Invalidation Protocol

- Seluruh bukti pengujian (`PASS`/`FAIL`) dicatat bersama snapshot identitas (`diff_fingerprint` & `file_state_hash`).
- Jika berkas dalam scope pengujian berubah setelah bukti dicatat, bukti tersebut otomatis berstatus `INVALIDATED` dan wajib diuji ulang.

---

## 7. Remediation & Retries

- Batas perbaikan otomatis: Maksimal **2 siklus perbaikan** per defect lineage (`Cacat → Remediation Engineer → QA`).
- Jika gagal setelah 2 siklus: Koordinator wajib melakukan **ESCALATE TO HUMAN GATE**.
