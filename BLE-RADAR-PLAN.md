# Rencana Teknis: Suar Senyap BLE & Radar Jarak Dekat (Local SAR Mesh)
## Solusi Mengatasi "The Last-Meter Problem" pada LacakHP

Dokumen ini merinci rencana arsitektur, spesifikasi teknis, mekanisme keamanan privasi, dan alur implementasi fitur **Suar Bluetooth Low Energy (BLE Beacon)** serta **Radar Jarak Dekat (Proximity Radar)** untuk menutup *gap jarak* (5–25 meter) saat pencarian fisik di lapangan.

---

## 1. Latar Belakang & Masalah (*The Problem*)

### 1.1 Keterbatasan GPS Makro
* GPS satelit dan triangulasi BTS sangat efektif membawa pemilik/aparat dari jarak jauh (lintas kota/kecamatan) hingga tiba di area sekitar target.
* Namun, GPS memiliki margin kesalahan (*accuracy error*) $\pm 5$ hingga 25 meter.
* Pada skenario nyata di perkotaan atau pemukiman padat:
  * **Area Gang Padat:** GPS tidak bisa membedakan apakah HP berada di rumah nomor 12, nomor 14, atau di dalam warung seberang jalan.
  * **Gedung Bertingkat / Apartemen / Mall:** GPS mengalami *vertical blindness* (tidak bisa menentukan apakah HP berada di Lantai 1, Lantai 5, atau Basement).
  * **Sembunyi Fisik:** GPS tidak bisa menunjukkan apakah HP ada di dalam jok motor, di saku celana seseorang, atau tertimbun barang.

### 1.2 Bahaya Membunyikan Alarm Terlalu Dini pada Kasus Pencurian
* Jika HP dibunyikan (sirine) saat pencuri masih memegang kendali:
  * Pencuri akan **panik**, memicu tindakan merusak HP (dibanting/dihancurkan), membuang HP ke selokan/sungai, atau mematikan paksa HP.
* **Kebutuhan Taktis:** Diperlukan pelacakan **senyap (*silent/covert*)** yang memungkinkan korban dan aparat mendekat hingga jarak 1–2 meter tanpa disadari oleh pencuri, dan alarm suara hanya dijadikan pembuktian akhir ketika aparat sudah berhadapan langsung dengan target.

---

## 2. Arsitektur Sistem: Suar Senyap & Radar Pencari

Sistem ini membagi peran perangkat menjadi dua:
1. **Target (HP yang Hilang):** Bertindak sebagai **Pemancar Suar (*BLE Advertiser*)**.
2. **Tim Pencari (HP Keluarga / Relawan):** Bertindak sebagai **Penerima / Radar (*BLE Scanner*)**.

```
+-------------------------------------------------------------------+
|                     1. HP TARGET (YANG HILANG)                    |
|                                                                   |
|   Status Normal: MATI (0% Baterai)                                |
|   Pemicu Aktif : Remote (Nostr Web / SMS) atau Sabotase Lokal     |
|   Fungsi       : Memancarkan BLE Advertisement Non-Connectable    |
|   Payload      : [Service UUID LacakHP] + [Rotating Ephemeral ID] |
+---------------------------------+---------------------------------+
                                  |
                                  | Gelombang BLE (Radius 10-30m)
                                  v
+-------------------------------------------------------------------+
|               2. HP TIM PENCARI (KELUARGA / PETUGAS)              |
|                                                                   |
|   Status Normal: MATI (0% Baterai)                                |
|   Pemicu Aktif : Tombol "Mulai Sisir Radar" saat sudah di TKP     |
|   Fungsi       : ScanFilter mencocokkan UUID & Token Kriptografi  |
|   Indikator    : Visual Meter Panas/Dingin (Signal RSSI dBm)      |
+-------------------------------------------------------------------+
```

---

## 3. Mekanisme Aktivasi & Hemat Baterai (*Zero-Idle-Power*)

### 3.1 Pada HP Target (Pemancar)
Suar BLE **TIDAK** memancar setiap saat dalam pemakaian normal agar konsumsi baterai harian tetap 0%. Suar hanya dibangunkan melalui 2 jalur:

1. **Aktivasi Jarak Jauh (Remote Command):**
   * **Jalur Internet:** Event perintah terenkripsi Nostr NIP-04/NIP-44 yang dikirim dari tombol web `tracker-web`.
   * **Jalur SMS (Offline):** Perintah SMS: `<KATA_KUNCI> BLE ON` (terverifikasi nomor pemantau atau PIN SMS).
2. **Aktivasi Otomatis (Event-Driven Sabotage):**
   * SIM card diganti (`SimChangeReceiver`).
   * Salah memasukkan PIN layar 3x berturut-turut.
   * Daya baterai kritis $\le 8\%$ (*Last-Gasp*).
3. **Profil Hemat Daya & Auto-Off:**
   * Menggunakan parameter `AdvertiseSettings.ADVERTISE_MODE_LOW_POWER` (interval siar ~1.000 ms, konsumsi daya $< 0,05\%$ per jam).
   * **Safety Timer:** Suar otomatis mati setelah **2 jam** jika tidak diperpanjang, mencegah sisa baterai habis sia-sia.

### 3.2 Pada HP Keluarga / Pencari (Pemindai)
* Layanan scanner **TIDAK berjalan di latar belakang seharian**.
* Fitur scanner hanya hidup saat aplikasi LacakHP dibuka di HP keluarga dan tombol **"Mulai Sisir Radar"** ditekan di TKP.
* Begitu pencarian selesai, tombol **"Selesai"** ditekan dan scanner Bluetooth seketika mati total.

---

## 4. Kriptografi & Privasi (*Zero-Knowledge & Anti-Stalking*)

Untuk mencegah pihak ketiga yang tidak bertanggung jawab menyadap atau melacak HP pengguna:

1. **Paket Suar Non-Connectable:**
   * Paket BLE berstatus `setConnectable(false)`. Tidak ada perangkat lain yang bisa melakukan *pairing* atau menghubungkan koneksi ke HP target.
2. **Rotating Ephemeral Token (Token Berotasi):**
   * Payload suar tidak memuat IMEI, nomor telepon, atau ID perangkat mentah.
   * Payload memuat 16-byte token terenkripsi yang dihitung menggunakan:
     $$\text{Token} = \text{HMAC-SHA256}\Big(\text{Kunci Rahasia}, \;\text{Timestamp Window 15 Menit} \parallel \text{DeviceID}\Big)\big[0..15\big]$$
   * Nilai token berubah otomatis setiap 15 menit.
3. **Otorisasi Tim Pencari:**
   * Hanya anggota keluarga yang memegang *Kunci Rahasia* (diperoleh lewat scan QR Code di dashboard pemilik) yang dapat memverifikasi bahwa token tersebut cocok.
   * Orang asing dengan aplikasi scanner umum hanya melihat deretan byte acak yang tidak dapat dihubungkan dengan identitas pemilik.

---

## 5. Antarmuka Radar Jarak Dekat (Tampilan Visual RSSI)

Indikator visual di HP pencari menerjemahkan kekuatan sinyal radio (*RSSI dalam satuan dBm*) menjadi panduan langkah demi langkah:

| Indikator Visual | Nilai RSSI (dBm) | Estimasi Jarak | Tindakan Taktis |
| :--- | :--- | :--- | :--- |
| 🔵 **Dingin (Cold)** | $-85\text{ s.d. } -95\text{ dBm}$ | $15 - 25\text{ meter}$ | Masuk ke radius suar; terus berjalan perlahan menyusuri gang/koridor. |
| 🟡 **Hangat (Warm)** | $-65\text{ s.d. } -80\text{ dBm}$ | $4 - 12\text{ meter}$ | Sinyal menguat; periksa objek sekitar (warung, kendaraan parkir, pintu kamar). |
| 🔴 **Panas (Hot)** | $> -55\text{ dBm}$ | $< 2\text{ meter}$ | Posisi target tepat di depan mata (jarak jangkauan tangan). |

### Opsi Eskalasi Akhir: "Sirine Pembuktian"
Ketika radar sudah berada pada status **Panas ($> -55\text{ dBm}$)** dan tim pencari sudah bersama aparat di depan terduga pelaku, aplikasi menyediakan tombol:
* **"Bunyikan Sirine Pembuktian (3 Detik)"**: Memaksa alarm berbunyi keras sesaat untuk membuktikan kepemilikan fisik tanpa memberi celah pelaku untuk mengelak.

---

## 6. Rencana Modul Kode yang Akan Dibuat

### Komponen Android (`tracker-android/`)
1. **`BleBeaconManager.kt`** (Baru):
   * Mengatur `BluetoothLeAdvertiser`, penyusunan paket advertisement (Service UUID + Ephemeral Token), dan pewaktu mati otomatis (*auto-shutdown timer*).
2. **`BleRadarScanner.kt`** (Baru):
   * Mengatur `BluetoothLeScanner` dengan `ScanFilter` hardware, parser token HMAC, dan konversi RSSI ke estimasi jarak.
3. **`TrackerService.kt`** (Modifikasi):
   * Menerima intent internal `ACTION_START_BLE_BEACON` dan `ACTION_STOP_BLE_BEACON`.
4. **`SmsCommandReceiver.kt`** (Modifikasi - Varian Full):
   * Menambahkan perintah SMS: `<KATA_KUNCI> BLE ON` dan `<KATA_KUNCI> BLE OFF`.
5. **`RadarActivity.kt` / UI Fragment** (Baru):
   * Tampilan visual kompas/radar dengan animasi gelombang dan indikator persentase kekuatan sinyal.

### Komponen Web (`tracker-web/`)
1. **Peta Kontrol:**
   * Menambahkan tombol kontrol jarak jauh: **"Aktifkan Suar Senyap (BLE)"**.
2. **Nostr Command Protocol:**
   * Menerbitkan event kontrol Nostr terenkripsi ke Pubkey HP target.
3. **Web Bluetooth API (Opsional):**
   * Dukungan pencarian langsung via browser Chrome Android jika HP pencari belum menginstal aplikasi APK.

---

## 7. Kebutuhan Izin Android (Manifest & Runtime)

Untuk Android 12 ke atas (API 31+):
* `android.permission.BLUETOOTH_ADVERTISE` (Untuk HP target).
* `android.permission.BLUETOOTH_SCAN` (Untuk HP pencari).
* `android.permission.BLUETOOTH_CONNECT` (Untuk pemeriksaan status Bluetooth).
* `android.permission.ACCESS_FINE_LOCATION` (Dibutuhkan Android saat memindai BLE).

---

## 8. Kesimpulan

Rencana fitur ini memberikan solusi tuntas untuk **"The Last-Meter Problem"**:
* Tetap mempertahankan prinsip **Zero-Knowledge** (terenkripsi penuh, anti-stalking).
* Menjaga konsumsi baterai harian tetap **0% saat normal**.
* Melindungi keselamatan korban dan meminimalkan kepanikan pencuri dengan pendekatan **senyap terlebih dahulu, pembuktian suara kemudian**.