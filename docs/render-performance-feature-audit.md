# Finora — pengukuran render dan audit fitur

## Render

Pembanding: `37fafd1`. Metro web, Orca browser, iframe sekitar 390 × 844 CSS px, sesi demo lokal, riwayat pendek. Satu sampel per aksi per versi: hitung pemanggilan fungsi layar setelah aksi; waktu dari kirim event sampai perubahan DOM terlihat (pencarian: render layar). Ini bukan waktu frame perangkat, uji riwayat besar, atau hasil statistik. Instrumen sementara tidak ikut di-commit.

| Layar | Buka Catat Transaksi | Ketik pencarian | Simpan transaksi demo |
|---|---:|---:|---:|
| Beranda | 1 → 0 | 1 → 0 | 1 → 1 |
| Transaksi | 1 → 0 | 1 → 1 | 1 → 1 |
| Anggaran | 1 → 0 | 1 → 0 | 1 → 1 |
| Profil | 1 → 0 | 1 → 0 | 1 → 1 |
| **Total** | **4 → 0** | **4 → 1** | **4 → 4** |
| **Event ke DOM, ms** | **59,7 → 18,7** | **49,3 → 16,0** | **52,4 → 63,1** |

Simpan menyentuh data transaksi, anggaran, dan akun. Tidak ada percepatan simpan yang terbukti. `FlatList` menyiapkan 12 baris awal dengan key ID stabil; clipping hanya Android. Tinggi baris berbeda jika ada aksi Klasifikasi, jadi tidak ada `getItemLayout` perkiraan. Pager tetap memakai `scrollTo({ animated: true })` dan `onMomentumScrollEnd`, tanpa handler per frame. Modal memakai animasi bawaan RN; animasi toast yang sudah ada memakai native driver. Waktu sentuh/frame, clipping, gestur, dan modal bertumpuk di Android/iOS belum diukur.

- `React.memo`: enam layar, lima kartu ringkasan, baris transaksi, dan baris akun Profil. Editor akun tetap di induk, sehingga mengetik tidak memanggil ulang baris akun lain.
- `useMemo`: snapshot Assistant, kelompok akun aktif/arsip Profil, total Transaksi sesudah filter tanggal (satu lintasan). Fakta insight dibentuk sekali oleh `useFinancialInsights`, dibagi dengan Assistant. Filter transaksi, daftar terbaru, total/pilar portofolio, dan `categorySpendings` sudah dimemo; dipertahankan. Agregasi anggaran sekarang satu lintasan transaksi per perubahan input, bukan menyaring ulang per kategori. Ringkasan transaksi sebelum filter tanggal yang tidak dipakai dihapus.
- `useCallback`: navigasi tab/pager dan auth, pembuka modal/kartu, CTA, pemilih gambar, simpan/hapus transaksi, klasifikasi, ubah saldo dan rename. Handler arsip/pulihkan memakai callback stabil yang sudah ada. `FlatList` memakai renderer baris stabil selama data terkait tidak berubah.

## Audit jalur fitur

**Web demo** berarti hasil terlihat langsung pada sesi lokal. **Terhubung** berarti pemicu, handler, dan hasil dirunut dari kode; bukan bukti permintaan server atau perangkat berhasil. **Parsial/tidak berjalan** berarti ada batas atau jalur belum diimplementasi. Tidak ada perubahan backend, data remote, atau perilaku fitur untuk menutup temuan ini.

| Fitur | Pemicu dan fungsi | Hasil / status |
|---|---|---|
| Login email / username | `LoginScreen` → `login` → `signInWithPassword`; username terlebih dulu memanggil `resolve_email_by_username` | Web demo: Beranda terbuka. Email/username Supabase terhubung; sukses remote tidak diuji. |
| Registrasi | `RegisterScreen` → `register` → `signUp` | Form validasi, status error atau pesan berhasil/sesi; terhubung, tidak membuat akun uji. |
| Lupa kata sandi / OTP | Login → `ForgotPasswordModal` → `resetPassword`/`verifyResetOtp` → `resetPasswordForEmail`/`verifyOtp`/`updateUser` | Form kirim kode, verifikasi, dan dialog masuk kembali; terhubung. Perlu template recovery yang mengirim OTP dan email uji. |
| Logout | Profil → Keluar → konfirmasi → `logout`/`signOut` | Kembali ke Login; terhubung. |
| Ubah profil / Pengaturan Akun | Kedua tombol Profil → `EditProfileModal` → `updateCurrentUser` → `profileService.updateProfile` | Nama/avatar/email dapat diperbarui di UI; sukses simpan server tidak diuji. |
| Ganti foto | Profil/editor → `pickAvatar` → `launchImageLibraryAsync` → `updateCurrentUser`; akun remote dapat mengunggah melalui `uploadAvatarImage` | Avatar terganti; terhubung, akses galeri dan upload belum diuji. |
| Tampilan | Profil → `ThemeModal` → `setThemeMode` | Terang/gelap/sistem mengubah token; terhubung. Preferensi tidak dipersist setelah restart. |
| Notifikasi (pengaturan) | Profil → `NotificationSettingsModal` → `savePreferences` | Pengaturan disimpan lokal dan dicoba disinkronkan; bukan bukti notifikasi terjadwal. |
| Profil finansial 3 langkah | Profil/CTA Home → `FinancialProfileModal` → `saveProfile` → `upsertProfile` | Pendapatan, komitmen, tujuan memengaruhi Safe-to-Spend; terhubung untuk akun remote; tidak tersimpan di demo lokal. |
| PIN / privasi | Profil → item keamanan → `showFinoraDialog` | **Belum fungsional:** hanya dialog informasi; tidak ada pengaturan PIN/biometrik atau kontrol privasi di sini. |
| Tambah akun dari merk / ubah saldo | Auto-Portfolio → konfirmasi saldo / Profil → Ubah saldo → `updateBalance` → `upsertAccount` untuk remote | Daftar dan total berubah; terhubung. Sukses simpan server tidak diuji. |
| Merk kustom | Tambah merk / Ubah nama / Hapus merk → `useAccountBrands` | Chip lokal berubah; hapus ditolak bila nama dipakai akun. Aturan unit lulus; tidak tersinkron antar perangkat. |
| Rename akun | Profil → Ganti nama → `renameAccount` | UI mengganti nama secara optimistis. **Parsial remote:** upsert berkunci nama bisa membuat baris baru, bukan rename UUID lama; jangan dianggap rename remote yang aman. |
| Arsipkan / pulihkan | Profil → dialog Arsipkan atau Pulihkan → `useArchivedAccounts` → `liveAccounts` | Terhubung: keluar/masuk total dan pilihan akun; riwayat tetap ada; arsip lokal. |
| Scan saldo AI | Auto-Portfolio → galeri/kamera → `processPortfolioWithOCR` → `ai-extract-document` → review → `confirmAndSaveBalance` | Review nama/pilar/saldo dan konfirmasi; terhubung, pemindaian nyata belum diuji. |
| Catat manual | Beranda → Catat Transaksi → `handleTransactionAdded`/`addTransaction` | Web demo: baris baru terlihat. Jalur remote memanggil `create_transaction_atomic`; persistensi remote tidak diuji. |
| Edit / klasifikasi | Baris transaksi yang belum diklasifikasi → `ClassifyTransactionModal` → `updateTransactionRole`/`updateRoleOverride` | Peran finansial/tujuan diperbarui; terhubung. **Belum ada** edit transaksi umum atau pindah kategori dari daftar; `updateTransactionAtomic` tidak dipanggil UI. |
| Hapus transaksi | Tekan lama pada baris → konfirmasi → `removeTransaction`/`deleteTransactionAtomic` | Baris dihapus optimistis; kegagalan server mencoba mengembalikan baris. Terhubung; tekan lama dan konfirmasi native belum diuji. |
| Pencarian / filter kategori | Tab Transaksi → input/chip → `setQuery`/`setActiveCat` → `useTransactions.filtered` | Web demo: perubahan pencarian memanggil ulang layar Transaksi saja. Filter chip terhubung; hasil mengikuti kategori/nama/merchant sesuai filter. |
| Filter waktu | Filter Transaksi → `DateRangeFilterModal` → `setDateRange` | Web demo: periode 7 hari tampil. 30 hari dan rentang kustom terhubung; kustom hanya memilih hari pada bulan ini. |
| Anggaran | Tab Anggaran → Atur Batas → `setBudgetLimit`/`upsertBudget`; `calculateBudgetSummary` | Limit otomatis atau per kategori, progres, dan peringatan dalam layar; terhubung, perhitungan lolos regresi. Notifikasi anggaran OS belum dijadwalkan. |
| Target finansial | Kartu Beranda → `GoalsManagerModal` → `createGoal`, `updateGoal`, `updateGoalStatus`, `deleteGoal` → `calcGoalProjection` | Daftar, progres, selesai/jeda/pulih, dan proyeksi; terhubung, kalkulasi dan lifecycle lolos tes; mutasi server belum diuji. |
| Insight & Assistant | Beranda → `useFinancialInsights`, `useFinancialAssistant`; `handleAssistantCta` dan pembuka overview | Web demo: kartu fallback saat profil belum lengkap, CTA dan “Kenapa angka ini?” terlihat. CTA terhubung ke Profil, Target, rincian, atau Transaksi (filter `Perlu Klasifikasi` sesuai insight). AI advisor remote belum diuji. |
| OCR struk | Beranda → Pindai Struk → `launchImageLibraryAsync`/`launchCameraAsync` → `processReceiptWithOCR` → `confirmAndSaveTransaction` | Review sebelum transaksi disimpan; terhubung. Kamera web bergantung browser dan perangkat (Expo memakai file input dengan `capture`), tidak terverifikasi di desktop; galeri, hasil OCR, dan simpan dari gambar belum diuji langsung. |
| Pengingat harian | Simpan Notifikasi → `scheduleDailyReminder`/`cancelDailyReminder` | Terhubung pada native jika izin diberikan. Expo Notifications memperingatkan penanganan notifikasi tidak didukung pada web; pengiriman native/Expo Go tidak diuji. |
| Laporan mingguan / push | Toggle mingguan → penyimpanan preferensi | **Belum berjalan:** tidak ada scheduler mingguan; juga tidak ada alur push end-to-end yang terbukti. Push Android butuh development build, bukan Expo Go. |

## Verifikasi

- `npx tsc --noEmit`: lulus. `npx expo lint`: 30 masalah bawaan (16 error, 14 warning), bukan lint bersih.
- 38 tes Node lulus. Skrip regresi P1/P2/P3, antrean mutasi peran, Wave 1 dan Wave 2 lulus. Skrip P4 gagal pada pemeriksaan global `ZERO GEMINI/gemini` karena komentar di `ocrService.ts` yang sudah ada pada baseline; kode OCR tidak berubah di tugas ini.
- `npx expo export --platform web`: lulus. Smoke web dilakukan dengan demo lokal, tanpa memodifikasi data Finora-Dev.
