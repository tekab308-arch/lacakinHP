# Panduan Mitigasi Sebelum Skenario Terburuk (Recovery Wipe / Flashing PC)

Dokumen ini merangkum batasan arsitektur Android, alur skenario terburuk saat HP dicuri, serta langkah mitigasi berlapis untuk memaksimalkan peluang pelacakan **sebelum** HP sempat di-reset paksa atau dibawa ke teknisi servis.

---

## 1. Mengapa Aplikasi Android Tidak Bisa Kebal 100% dari Wipe/Flashing?

Sistem keamanan Android memisahkan kendali perangkat ke dalam tiga lapisan:

| Lapisan | Komponen | Apa yang Bisa & Tidak Bisa Dicegah |
| :--- | :--- | :--- |
| **Layer 1: Hardware & BootROM** | Chipset (SoC), PMIC (tombol power paksa), mode servis pabrik (`EDL` / `BROM` / `Download Mode`) | Berjalan **sebelum** Android OS menyala. Aplikasi tidak punya akses ke lapisan ini. |
| **Layer 2: Bootloader & Recovery** | `Bootloader`, partisi `recovery`, `Fastboot` | Mengelola format partisi `/data` (`userdata` & `metadata`) dari luar Android OS. |
| **Layer 3: Android OS (Userspace)** | `DevicePolicyManager` (Device Owner), **LacakHP**, aplikasi pengguna | Memblokir uninstall, reset dari menu *Settings*, Safe Mode, USB Debugging, dan Mode Pesawat **selama Android OS berjalan**. |

**Intinya:** Mode *Device Owner* di [DeviceOwnerHelper.kt](tracker-android/app/src/main/java/com/lacakhp/app/DeviceOwnerHelper.kt) efektif menutup celah dari dalam Android OS (`DISALLOW_FACTORY_RESET`, `DISALLOW_SAFE_BOOT`, penguncian USB Debugging), sehingga pencuri tidak bisa mereset HP dari *Settings* dan dipaksa harus mematikan paksa HP atau membawanya ke teknisi servis. Jeda waktu sebelum sampai ke teknisi itulah **momen emas (*golden window*)** bagi LacakHP.

---

## 2. Tahap A — Persiapan Wajib Sebelum HP Hilang

Lakukan langkah ini selagi HP masih di tangan Anda:

1. **Aktifkan Kunci Layar yang Kuat & Akun FRP**
   - Gunakan PIN/password yang tidak mudah ditebak.
   - Pastikan akun **Google** (serta akun vendor seperti Samsung/Mi/Realme Account) aktif agar **FRP (*Factory Reset Protection*)** otomatis mengunci perangkat jika suatu saat di-wipe lewat *Recovery Mode*.
2. **Aktifkan PIN Kartu SIM (*SIM Card Lock*)**
   - Mencegah pencuri memindahkan kartu SIM Anda ke HP lain untuk membaca SMS OTP perbankan atau mengambil alih akun.
3. **Pertimbangkan eSIM (Jika Perangkat Mendukung)**
   - eSIM tidak dapat dicabut secara fisik seperti kartu SIM biasa, sehingga koneksi internet seluler tetap bertahan lebih lama selama baterai masih ada.
4. **Aktifkan Perlindungan Perangkat Tambahan (Tanpa Root)**
   - **Device Owner LacakHP** (jika perangkat Anda mendukung aktivasi `adb shell dpm set-device-owner ...`): memblokir reset dari *Settings*, memblokir *Safe Mode*, mengunci USB Debugging, serta memblokir Mode Pesawat dan perubahan lokasi saat mode darurat aktif.
   - **Fitur Bawaan Vendor (contoh Samsung One UI):** Aktifkan *Auto Blocker* (memblokir transfer data/perintah USB saat terkunci) dan kunci tombol daya di *lockscreen* agar HP tidak mudah dimatikan tanpa PIN.
5. **Simpan Bukti Kepemilikan & Tautan Pelacakan di Tempat Terpisah**
   - Catat **IMEI 1 & IMEI 2** (tersedia juga di kartu darurat lokal LacakHP) serta simpan dus/nota pembelian.
   - Simpan **Tautan 1-Klik** (`#id=...&key=...&relays=...`) di tempat aman (misalnya pengelola sandi atau catatan keluarga tepercaya), **jangan hanya di HP itu sendiri**.

---

## 3. Tahap B — Langkah Kritis Detik-Detik Pertama HP Hilang

Begitu menyadari HP hilang, segera bertindak sebelum HP kehabisan baterai atau sampai ke meja teknisi:

1. **Buka Portal Web Resmi LacakHP**
   - Pantau koordinat *real-time* dan periksa apakah masuk sinyal peringatan dini:
     - *Shutdown Last-Gasp* (tombol Matikan Daya ditekan)
     - Salah PIN layar kunci berulang (3x ke Nostr Relay, 5x ke SMS pemantau)
     - Pengaktifan Mode Pesawat atau baterai kritis (`<= 8%`)
     - Pergantian kartu SIM (`SimChangeReceiver`)
   - Jika HP sempat masuk area tanpa internet lalu menyala lagi, antrean SQLite offline (hingga 2.000 titik) dan *Direct Boot* (`LOCKED_BOOT_COMPLETED`) akan otomatis mengirim ulang jejaknya begitu tersambung jaringan.
2. **Picu Perintah Darurat (Khusus Versi `full`)**
   - Kirim SMS `<KATA_KUNCI> LACAK` dari nomor pemantau terdaftar (atau sertakan PIN SMS) untuk memancing pembaruan lokasi.
   - Kirim `<KATA_KUNCI> KUNCI` untuk mengunci layar secara paksa dari jarak jauh, atau `<KATA_KUNCI> BUNYI` jika lokasi terdeteksi sudah dekat.
3. **Amankan Akun Keuangan Terlebih Dahulu**
   - Hubungi CS bank untuk memblokir sementara *mobile banking* dan ganti kata sandi email utama dari perangkat lain.
4. **Kumpulkan Bukti & Buat Laporan Polisi**
   - Ambil tangkapan layar (*screenshot*) titik GPS terakhir, waktu kejadian, dan data IMEI.
   - Segera hubungi **Call Center Polri `110`** atau buat **LP / STPL** di kantor polisi terdekat sesuai panduan SOP di portal web `tracker-web/`.

---

## 4. Tahap C — Langkah Terakhir Jika HP Sudah Terlanjur di-Wipe

Jika HP tidak lagi mengirim sinyal sama sekali (kemungkinan baterai habis total, masuk mode servis, atau sudah di-wipe lewat Recovery/PC):

1. **JANGAN Hapus Perangkat dari Akun Google (*Find My Device*)**
   - Menghapus perangkat dari daftar akun Google justru berisiko melepaskan kunci **FRP**. Biarkan tetap tertaut dan pasang status *Amankan Perangkat*.
2. **Ajukan Pemblokiran IMEI**
   - Bawa **Surat Tanda Penerimaan Laporan (STPL)** dari kepolisian beserta bukti kepemilikan (dus/nota) untuk mengajukan pemblokiran IMEI ke operator seluler/instansi terkait agar perangkat tidak dapat mengakses jaringan seluler.
3. **Waspada Penipuan / Phishing**
   - Abaikan pesan SMS/WhatsApp yang mengaku dari pihak operator, vendor, atau LacakHP yang meminta PIN layar, kata sandi akun Google, kode OTP, atau tautan login palsu (pencuri sering memancing pemilik agar membuka kunci FRP secara sukarela).
