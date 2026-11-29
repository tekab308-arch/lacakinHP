import React, { useState } from 'react';
import {
  ShieldCheck,
  ShieldAlert,
  FileCheck2,
  Upload,
  Loader2,
  AlertTriangle,
  CheckCircle2,
  ExternalLink,
  Copy,
  Check,
  Search,
  Sparkles,
  ChevronDown,
} from 'lucide-react';
import {
  useReleaseInfo,
  computeBufferSha256Hex,
  verifyApkHash,
  isValidSha256Hex,
  getVirusTotalFileUrl,
  inspectApkBuffer,
  ApkInspectionResult,
  shortHexHash,
} from '../lib/releaseInfo';

interface ThreatCheckItem {
  id: string;
  title: string;
  techLabel: string;
  detected: boolean;
  severity: 'critical' | 'warning';
  safeDesc: string;
  dangerDesc: string;
}

function buildHirudoThreatChecks(
  inspection: ApkInspectionResult
): ThreatCheckItem[] {
  const perms = new Set(inspection.permissions);
  const hasAccessibility =
    inspection.hasAccessibilityService ||
    perms.has('android.permission.BIND_ACCESSIBILITY_SERVICE');
  const hasDeletePkgs = perms.has('android.permission.REQUEST_DELETE_PACKAGES');
  const hasInstallPkgs =
    perms.has('android.permission.REQUEST_INSTALL_PACKAGES') ||
    inspection.nestedApks.length > 0;
  const hasOverlay = perms.has('android.permission.SYSTEM_ALERT_WINDOW');
  const hasReadSmsInbox = perms.has('android.permission.READ_SMS');

  return [
    {
      id: 'accessibility',
      title: 'Bajak Layar & Klik Otomatis (Trojan Hirudo / RAT)',
      techLabel: 'BIND_ACCESSIBILITY_SERVICE',
      detected: hasAccessibility,
      severity: 'critical',
      safeDesc:
        'Aman: Tidak meminta kontrol Aksesibilitas untuk membaca layar atau mengklik PIN m-Banking.',
      dangerDesc:
        'TERDETEKSI: Meminta kontrol Aksesibilitas penuh! Ciri utama malware Hirudo & RAT untuk menyadap layar, merekam PIN, dan mengklik transfer otomatis.',
    },
    {
      id: 'app_replacement',
      title: 'Penghapusan Aplikasi Lain (Modus App Replacement Hirudo)',
      techLabel: 'REQUEST_DELETE_PACKAGES',
      detected: hasDeletePkgs,
      severity: 'critical',
      safeDesc:
        'Aman: Tidak memiliki izin untuk mencopot aplikasi m-Banking atau aplikasi lain di HP Anda.',
      dangerDesc:
        'TERDETEKSI: Meminta izin menghapus paket aplikasi lain (modus Hirudo mencopot m-Banking asli untuk diganti APK tiruan).',
    },
    {
      id: 'dropper',
      title: 'Pemasangan APK Siluman / Dropper Update Palsu',
      techLabel:
        inspection.nestedApks.length > 0
          ? `Nested APK (${inspection.nestedApks.join(', ')})`
          : 'REQUEST_INSTALL_PACKAGES',
      detected: hasInstallPkgs,
      severity: inspection.nestedApks.length > 0 ? 'critical' : 'warning',
      safeDesc:
        'Aman: Tidak menyembunyikan biner APK kedua atau memasang paket siluman di latar belakang.',
      dangerDesc:
        inspection.nestedApks.length > 0
          ? `TERDETEKSI PAYLOAD BERSARANG: Menyembunyikan file APK di dalam APK (${inspection.nestedApks.join(', ')}) — ciri khas dropper malware!`
          : 'TERDETEKSI: Meminta izin menginstal paket APK eksternal (waspadai modus Fake In-App Update pada aplikasi tidak dikenal).',
    },
    {
      id: 'overlay',
      title: 'Layar Phishing Tumpuk di Atas Aplikasi Lain (Overlay Attack)',
      techLabel: 'SYSTEM_ALERT_WINDOW',
      detected: hasOverlay,
      severity: 'warning',
      safeDesc:
        'Aman: Tidak meminta izin menggambar jendela palsu di atas layar aplikasi perbankan.',
      dangerDesc:
        'TERDETEKSI: Meminta izin menampilkan jendela di atas aplikasi lain (sering disalahgunakan trojan untuk layar login bank palsu).',
    },
    {
      id: 'read_sms',
      title: 'Pembacaan Riwayat Kotak Masuk SMS & OTP Bank',
      techLabel: 'READ_SMS',
      detected: hasReadSmsInbox,
      severity: 'warning',
      safeDesc:
        'Aman: Tidak memiliki izin READ_SMS untuk mengintip daftar kotak masuk SMS/OTP perbankan Anda.',
      dangerDesc:
        'TERDETEKSI: Meminta izin READ_SMS untuk membaca seluruh isi kotak masuk SMS (rawan penyadapan kode OTP bank).',
    },
  ];
}

export const ApkSecurityScanner: React.FC = () => {
  const releaseInfo = useReleaseInfo();
  const [copiedOfficialHash, setCopiedOfficialHash] = useState(false);
  const [manualHash, setManualHash] = useState('');
  const [scanState, setScanState] = useState<{
    status:
      | 'idle'
      | 'scanning'
      | 'official_match'
      | 'impersonation_danger'
      | 'third_party_danger'
      | 'third_party_unknown'
      | 'invalid_apk'
      | 'error';
    fileName?: string;
    fileSizeMb?: string;
    computedSha256?: string;
    inspection?: ApkInspectionResult;
    threats?: ThreatCheckItem[];
    errorMsg?: string;
  }>({ status: 'idle' });

  const officialVtUrl = getVirusTotalFileUrl(releaseInfo.apkSha256);

  const handleCopyOfficialHash = () => {
    navigator.clipboard.writeText(releaseInfo.apkSha256).then(() => {
      setCopiedOfficialHash(true);
      setTimeout(() => setCopiedOfficialHash(false), 2200);
    });
  };

  const runBufferAnalysis = async (
    buffer: ArrayBuffer,
    fileName: string,
    fileSizeBytes: number
  ) => {
    const sizeMb = (fileSizeBytes / (1024 * 1024)).toFixed(2);
    const [sha256, inspection] = await Promise.all([
      computeBufferSha256Hex(buffer),
      inspectApkBuffer(buffer),
    ]);

    const isOfficialMatch = verifyApkHash(sha256, releaseInfo.apkSha256);
    const threats = buildHirudoThreatChecks(inspection);
    const hasCriticalOrWarningThreat = threats.some((t) => t.detected);
    const claimsOfficialPackage =
      inspection.packageName === 'com.lacakhp.app' ||
      inspection.packageName === 'com.lacakhp.app.play';

    if (isOfficialMatch) {
      setScanState({
        status: 'official_match',
        fileName,
        fileSizeMb: sizeMb,
        computedSha256: sha256,
        inspection,
        threats,
      });
      return;
    }

    if (!inspection.isValidZip || !inspection.hasManifest) {
      setScanState({
        status: 'invalid_apk',
        fileName,
        fileSizeMb: sizeMb,
        computedSha256: sha256,
        inspection,
        threats,
      });
      return;
    }

    if (claimsOfficialPackage) {
      setScanState({
        status: 'impersonation_danger',
        fileName,
        fileSizeMb: sizeMb,
        computedSha256: sha256,
        inspection,
        threats,
      });
      return;
    }

    setScanState({
      status: hasCriticalOrWarningThreat
        ? 'third_party_danger'
        : 'third_party_unknown',
      fileName,
      fileSizeMb: sizeMb,
      computedSha256: sha256,
      inspection,
      threats,
    });
  };

  const handleScanLocalFile = async (file: File | null | undefined) => {
    if (!file) return;
    if (file.size === 0) {
      setScanState({
        status: 'error',
        fileName: file.name,
        errorMsg: 'File kosong (0 byte).',
      });
      return;
    }
    if (file.size > 120 * 1024 * 1024) {
      setScanState({
        status: 'error',
        fileName: file.name,
        errorMsg: 'Ukuran file melebihi batas pemindaian RAM browser (120 MB).',
      });
      return;
    }

    const sizeMb = (file.size / (1024 * 1024)).toFixed(2);
    setScanState({
      status: 'scanning',
      fileName: file.name,
      fileSizeMb: sizeMb,
    });

    try {
      const buf = await file.arrayBuffer();
      await runBufferAnalysis(buf, file.name, file.size);
    } catch {
      setScanState({
        status: 'error',
        fileName: file.name,
        errorMsg: 'Gagal membaca atau membedah file di browser.',
      });
    }
  };

  const handleSelfAuditOfficialApk = async () => {
    setScanState({
      status: 'scanning',
      fileName: `lacakhp-resmi.apk (Server Live v${releaseInfo.versionName})`,
      fileSizeMb: '~11.65',
    });
    try {
      const res = await fetch('/lacakhp-resmi.apk', { cache: 'no-store' });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      const buf = await res.arrayBuffer();
      await runBufferAnalysis(
        buf,
        `lacakhp-resmi.apk (v${releaseInfo.versionName})`,
        buf.byteLength
      );
    } catch {
      setScanState({
        status: 'error',
        errorMsg:
          'Tidak dapat memuat /lacakhp-resmi.apk langsung. Silakan unduh APK terlebih dahulu lalu pilih filenya.',
      });
    }
  };

  const cleanManualHash = manualHash.trim().toLowerCase();
  const isManualValid = isValidSha256Hex(cleanManualHash);
  const isManualOfficial =
    isManualValid && verifyApkHash(cleanManualHash, releaseInfo.apkSha256);

  return (
    <div className="rounded-xl bg-slate-950/90 border border-slate-800 p-4 sm:p-5 space-y-4">
      {/* Header Banner */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-sm sm:text-base font-bold text-slate-100">
          <FileCheck2 className="w-4 h-4 sm:w-5 sm:h-5 text-emerald-400 shrink-0" />
          <span>
            Pemindai Keamanan APK, Anti-Trojan Hirudo &amp; Cek VirusTotal
          </span>
        </div>
        <span className="text-[0.6875rem] font-mono px-2.5 py-0.5 rounded-full bg-emerald-500/10 text-emerald-300 border border-emerald-500/30">
          100% Dipindai di RAM Browser • Tanpa Upload
        </span>
      </div>

      <p className="text-[0.8125rem] sm:text-sm text-slate-200 leading-relaxed max-w-[68ch]">
        Waspadai modus malware perbankan baru seperti <b>Trojan Hirudo</b> yang
        menyamar lewat APK kiriman WhatsApp/iklan, meminta izin{' '}
        <b>Aksesibilitas</b>, lalu <b>mencopot m-Banking asli</b> untuk diganti
        APK tiruan. Gunakan alat ini untuk membedah izin{' '}
        <code>AndroidManifest.xml</code> file APK apa pun secara lokal dan
        mengecek reputasinya di <b>70+ mesin antivirus VirusTotal</b>.
      </p>

      {/* Section 1: Official LacakHP VirusTotal & Clean Manifest Guarantee Card */}
      <div className="rounded-xl bg-slate-900/80 border border-emerald-500/30 p-3.5 sm:p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-xs sm:text-[0.8125rem] font-bold text-emerald-300">
            <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0" />
            <span>
              Status Audit Rilis Resmi LacakHP v{releaseInfo.versionName} (
              <code>lacakhp-resmi.apk</code>)
            </span>
          </div>
          <span className="text-[0.6875rem] font-semibold px-2 py-0.5 rounded bg-emerald-500/15 text-emerald-200 border border-emerald-500/30">
            Bebas Izin Aksesibilitas &amp; Bebas Spyware
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-xs">
          <div className="p-2.5 rounded-lg bg-slate-950/80 border border-slate-800/90 flex items-start gap-2">
            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0 mt-0.5" />
            <div>
              <span className="font-bold text-slate-100 block">
                0% Izin Aksesibilitas
              </span>
              <span className="text-slate-300 text-[0.6875rem]">
                Tidak bisa membaca layar m-Banking atau melakukan klik otomatis.
              </span>
            </div>
          </div>
          <div className="p-2.5 rounded-lg bg-slate-950/80 border border-slate-800/90 flex items-start gap-2">
            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0 mt-0.5" />
            <div>
              <span className="font-bold text-slate-100 block">
                0% Izin Baca Inbox (READ_SMS)
              </span>
              <span className="text-slate-300 text-[0.6875rem]">
                Tidak bisa membaca riwayat SMS atau menyadap kode OTP bank Anda.
              </span>
            </div>
          </div>
          <div className="p-2.5 rounded-lg bg-slate-950/80 border border-slate-800/90 flex items-start gap-2">
            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0 mt-0.5" />
            <div>
              <span className="font-bold text-slate-100 block">
                0% Izin Hapus Aplikasi Lain
              </span>
              <span className="text-slate-300 text-[0.6875rem]">
                Tidak memiliki izin <code>REQUEST_DELETE_PACKAGES</code> ala
                Hirudo.
              </span>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2.5 pt-1">
          <div className="flex flex-wrap items-center gap-2">
            <a
              href={officialVtUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-sky-500 hover:bg-sky-400 text-slate-950 text-xs sm:text-[0.8125rem] font-bold shadow-md shadow-sky-500/15 transition min-h-[38px]"
            >
              <ShieldCheck className="w-4 h-4 shrink-0" />
              <span>Buka Laporan VirusTotal Resmi (v{releaseInfo.versionName})</span>
              <ExternalLink className="w-3.5 h-3.5 shrink-0" />
            </a>

            <button
              type="button"
              onClick={() => void handleSelfAuditOfficialApk()}
              disabled={scanState.status === 'scanning'}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 disabled:opacity-50 border border-slate-700 text-xs font-semibold text-emerald-300 transition min-h-[38px] cursor-pointer"
            >
              <Sparkles className="w-3.5 h-3.5 shrink-0" />
              <span>Uji Bedah APK Resmi Server</span>
            </button>
          </div>

          <button
            type="button"
            onClick={handleCopyOfficialHash}
            title="Salin SHA-256 Resmi untuk dicocokkan di VirusTotal"
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-slate-950 hover:bg-slate-800 border border-slate-800 font-mono text-[0.6875rem] text-slate-300 transition cursor-pointer"
          >
            <span>SHA-256: {shortHexHash(releaseInfo.apkSha256)}</span>
            {copiedOfficialHash ? (
              <Check className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
            ) : (
              <Copy className="w-3.5 h-3.5 text-slate-400 shrink-0" />
            )}
          </button>
        </div>
      </div>

      {/* Section 2: Interactive Drag & Drop APK Scanner */}
      <div
        onDragOver={(e) => {
          e.preventDefault();
        }}
        onDrop={(e) => {
          e.preventDefault();
          const f = e.dataTransfer?.files?.[0];
          if (f) void handleScanLocalFile(f);
        }}
        className="rounded-xl bg-slate-900/50 border-2 border-dashed border-slate-700/80 hover:border-sky-500/50 p-4 space-y-3 transition"
      >
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="space-y-1">
            <div className="text-xs sm:text-sm font-bold text-slate-100">
              Pindai File .APK dari HP / Komputer Anda (Deteksi Hirudo &amp;
              Cek Keaslian)
            </div>
            <p className="text-xs text-slate-300 leading-relaxed">
              Pilih atau seret file <code>.apk</code> apa pun ke kotak ini.
              Browser akan menghitung hash SHA-256, mengekstrak daftar izin{' '}
              <code>AndroidManifest.xml</code>, dan menyiapkan tautan laporan
              VirusTotal.
            </p>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <label className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs sm:text-[0.8125rem] font-bold cursor-pointer shadow-lg shadow-emerald-500/15 transition min-h-[42px] touch-manipulation">
              <Upload className="w-4 h-4 shrink-0" />
              <span>Pilih File .APK</span>
              <input
                type="file"
                accept=".apk,application/vnd.android.package-archive"
                className="sr-only"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  void handleScanLocalFile(f);
                  e.target.value = '';
                }}
              />
            </label>
            {scanState.status !== 'idle' && (
              <button
                type="button"
                onClick={() => setScanState({ status: 'idle' })}
                className="text-xs text-slate-300 hover:text-white underline underline-offset-4 px-2 py-1 cursor-pointer"
              >
                Reset
              </button>
            )}
          </div>
        </div>

        {/* Scanning Loader */}
        {scanState.status === 'scanning' && (
          <div className="flex items-center gap-2.5 text-xs sm:text-[0.8125rem] text-sky-200 bg-sky-500/10 border border-sky-500/30 rounded-xl px-3.5 py-3">
            <Loader2 className="w-4 h-4 animate-spin shrink-0 text-sky-400" />
            <span>
              Membedah struktur ZIP, <code>AndroidManifest.xml</code>, dan
              menghitung SHA-256 untuk <b>{scanState.fileName}</b> (
              {scanState.fileSizeMb} MB)...
            </span>
          </div>
        )}

        {/* Error State */}
        {scanState.status === 'error' && (
          <div className="flex items-center gap-2 text-xs sm:text-[0.8125rem] text-amber-200 bg-amber-500/10 border border-amber-500/30 rounded-xl px-3.5 py-3">
            <AlertTriangle className="w-4 h-4 shrink-0 text-amber-400" />
            <span>{scanState.errorMsg}</span>
          </div>
        )}

        {/* Scan Results */}
        {(scanState.status === 'official_match' ||
          scanState.status === 'impersonation_danger' ||
          scanState.status === 'third_party_danger' ||
          scanState.status === 'third_party_unknown' ||
          scanState.status === 'invalid_apk') &&
          scanState.computedSha256 && (
            <div className="space-y-3 pt-1">
              {/* Verdict Banner */}
              {scanState.status === 'official_match' && (
                <div className="rounded-xl bg-emerald-950/70 border border-emerald-500/50 p-3.5 space-y-2 text-xs sm:text-[0.8125rem]">
                  <div className="flex items-center gap-2 font-bold text-emerald-300 text-sm">
                    <CheckCircle2 className="w-4 h-4 sm:w-5 sm:h-5 shrink-0" />
                    <span>
                      ASLI &amp; TERVERIFIKASI — 100% Cocok dengan APK Resmi
                      LacakHP v{releaseInfo.versionName}
                    </span>
                  </div>
                  <p className="text-emerald-100 leading-relaxed">
                    File <b>{scanState.fileName}</b> ({scanState.fileSizeMb} MB)
                    identik bit-demi-bit dengan rilis resmi dan bersih dari
                    indikator trojan perbankan / Hirudo.
                  </p>
                </div>
              )}

              {scanState.status === 'impersonation_danger' && (
                <div className="rounded-xl bg-rose-950/80 border-2 border-rose-500 p-3.5 space-y-2 text-xs sm:text-[0.8125rem]">
                  <div className="flex items-center gap-2 font-bold text-rose-200 text-sm">
                    <ShieldAlert className="w-5 h-5 text-rose-400 shrink-0" />
                    <span>
                      BAHAYA KRITIS — APK Mengaku LacakHP (
                      <code>{scanState.inspection?.packageName}</code>) Tetapi
                      Hash Berbeda!
                    </span>
                  </div>
                  <p className="text-rose-100 leading-relaxed">
                    File <b>{scanState.fileName}</b> ({scanState.fileSizeMb} MB)
                    tidak cocok dengan sidik jari resmi v
                    {releaseInfo.versionName}. Waspadai APK hasil modifikasi /
                    kloningan trojan (modus <i>App Replacement</i>) atau versi
                    usang. <b>Jangan instal file ini!</b>
                  </p>
                </div>
              )}

              {scanState.status === 'third_party_danger' && (
                <div className="rounded-xl bg-rose-950/75 border border-rose-500/60 p-3.5 space-y-2 text-xs sm:text-[0.8125rem]">
                  <div className="flex items-center gap-2 font-bold text-rose-300 text-sm">
                    <ShieldAlert className="w-5 h-5 text-rose-400 shrink-0" />
                    <span>
                      PERINGATAN RISIKO TINGGI — Ditemukan Izin Berbahaya (Ciri
                      Malware Hirudo / RAT / Dropper)!
                    </span>
                  </div>
                  <p className="text-rose-100 leading-relaxed">
                    File <b>{scanState.fileName}</b> ({scanState.fileSizeMb} MB
                    {scanState.inspection?.packageName
                      ? ` • Paket: ${scanState.inspection.packageName}`
                      : ''}
                    ) bukan aplikasi LacakHP dan meminta izin sensitif yang
                    sering dipakai trojan pembobol m-Banking. Periksa rincian di
                    bawah dan cek di VirusTotal sebelum menginstal!
                  </p>
                </div>
              )}

              {scanState.status === 'third_party_unknown' && (
                <div className="rounded-xl bg-amber-950/50 border border-amber-500/45 p-3.5 space-y-2 text-xs sm:text-[0.8125rem]">
                  <div className="flex items-center gap-2 font-bold text-amber-300 text-sm">
                    <AlertTriangle className="w-4 h-4 sm:w-5 sm:h-5 shrink-0" />
                    <span>
                      APK Eksternal / Bukan Rilis Resmi LacakHP v
                      {releaseInfo.versionName}
                    </span>
                  </div>
                  <p className="text-amber-100 leading-relaxed">
                    File <b>{scanState.fileName}</b> ({scanState.fileSizeMb} MB
                    {scanState.inspection?.packageName
                      ? ` • Paket: ${scanState.inspection.packageName}`
                      : ''}
                    ) memiliki hash yang berbeda dari rilis resmi LacakHP. Gunakan
                    tombol VirusTotal di bawah untuk melihat hasil pindai 70+
                    antivirus.
                  </p>
                </div>
              )}

              {scanState.status === 'invalid_apk' && (
                <div className="rounded-xl bg-rose-950/60 border border-rose-500/45 p-3.5 space-y-2 text-xs sm:text-[0.8125rem]">
                  <div className="flex items-center gap-2 font-bold text-rose-300">
                    <AlertTriangle className="w-4 h-4 shrink-0" />
                    <span>
                      Bukan Struktur Paket APK Android Valid (
                      <code>AndroidManifest.xml</code> Tidak Ditemukan)
                    </span>
                  </div>
                  <p className="text-rose-100 leading-relaxed">
                    File <b>{scanState.fileName}</b> tidak memiliki struktur ZIP
                    APK standar. Anda tetap dapat mengecek hash SHA-256 file ini
                    di VirusTotal.
                  </p>
                </div>
              )}

              {/* Hash & Direct VirusTotal Lookup Action Bar */}
              <div className="rounded-xl bg-slate-950 border border-slate-800 p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="font-mono text-xs space-y-1 break-all min-w-0">
                  <div className="text-slate-300">
                    SHA-256 File Dipindai:{' '}
                    <span className="text-sky-300 font-semibold">
                      {scanState.computedSha256}
                    </span>
                  </div>
                  {scanState.inspection?.hasManifest && (
                    <div className="text-[0.6875rem] text-slate-400">
                      Paket:{' '}
                      <span className="text-slate-200">
                        {scanState.inspection.packageName || 'Tidak terdeteksi'}
                      </span>{' '}
                      • File DEX: {scanState.inspection.dexCount} • Total Izin
                      Manifest: {scanState.inspection.permissions.length}
                    </div>
                  )}
                </div>

                <a
                  href={getVirusTotalFileUrl(scanState.computedSha256)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-sky-500 hover:bg-sky-400 text-slate-950 text-xs font-bold shrink-0 shadow-md shadow-sky-500/15 transition"
                >
                  <Search className="w-3.5 h-3.5 shrink-0" />
                  <span>Cek File Ini di VirusTotal (70+ AV)</span>
                  <ExternalLink className="w-3.5 h-3.5 shrink-0" />
                </a>
              </div>

              {/* 5 Hirudo / Banking Trojan Heuristic Checks */}
              {scanState.inspection?.hasManifest && scanState.threats && (
                <div className="rounded-xl bg-slate-950/90 border border-slate-800/90 p-3.5 space-y-2.5">
                  <div className="text-xs font-bold text-slate-200">
                    Hasil Bedah Heuristik <code>AndroidManifest.xml</code> (5
                    Indikator Malware Hirudo / RAT):
                  </div>
                  <div className="grid grid-cols-1 gap-2">
                    {scanState.threats.map((item) => (
                      <div
                        key={item.id}
                        className={`p-2.5 rounded-lg border text-xs flex items-start justify-between gap-2.5 ${
                          item.detected
                            ? item.severity === 'critical'
                              ? 'bg-rose-950/50 border-rose-500/50 text-rose-100'
                              : 'bg-amber-950/40 border-amber-500/40 text-amber-100'
                            : 'bg-slate-900/70 border-slate-800/90 text-slate-200'
                        }`}
                      >
                        <div className="flex items-start gap-2 min-w-0">
                          {item.detected ? (
                            <AlertTriangle
                              className={`w-4 h-4 shrink-0 mt-0.5 ${
                                item.severity === 'critical'
                                  ? 'text-rose-400'
                                  : 'text-amber-400'
                              }`}
                            />
                          ) : (
                            <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                          )}
                          <div className="space-y-0.5 min-w-0">
                            <div className="font-bold leading-snug">
                              {item.title}
                            </div>
                            <div className="text-[0.75rem] opacity-90 leading-relaxed">
                              {item.detected ? item.dangerDesc : item.safeDesc}
                            </div>
                          </div>
                        </div>
                        <code className="text-[0.6875rem] font-mono px-2 py-0.5 rounded bg-slate-950/90 border border-slate-800 text-slate-300 shrink-0 hidden sm:inline-block">
                          {item.techLabel}
                        </code>
                      </div>
                    ))}
                  </div>

                  {/* Collapsible Full Manifest Permissions List */}
                  {scanState.inspection.permissions.length > 0 && (
                    <details className="rounded-lg bg-slate-900/60 border border-slate-800 overflow-hidden">
                      <summary className="px-3 py-2 cursor-pointer flex items-center justify-between gap-2 text-xs font-semibold text-sky-300 hover:bg-slate-900 transition select-none">
                        <span>
                          Lihat Daftar Lengkap{' '}
                          {scanState.inspection.permissions.length} Izin di{' '}
                          <code>AndroidManifest.xml</code>
                        </span>
                        <ChevronDown className="details-chevron w-3.5 h-3.5 text-slate-400 shrink-0 transition-transform duration-200" />
                      </summary>
                      <div className="p-3 pt-2 border-t border-slate-800/80 flex flex-wrap gap-1.5">
                        {scanState.inspection.permissions.map((perm) => {
                          const shortPerm = perm.replace(
                            'android.permission.',
                            ''
                          );
                          const isHighRisk =
                            shortPerm === 'BIND_ACCESSIBILITY_SERVICE' ||
                            shortPerm === 'REQUEST_DELETE_PACKAGES' ||
                            shortPerm === 'REQUEST_INSTALL_PACKAGES' ||
                            shortPerm === 'SYSTEM_ALERT_WINDOW' ||
                            shortPerm === 'READ_SMS';
                          return (
                            <span
                              key={perm}
                              className={`font-mono text-[0.6875rem] px-2 py-0.5 rounded border ${
                                isHighRisk
                                  ? 'bg-rose-950/80 border-rose-500/50 text-rose-200 font-bold'
                                  : 'bg-slate-950 border-slate-800 text-slate-300'
                              }`}
                            >
                              {shortPerm}
                            </span>
                          );
                        })}
                      </div>
                    </details>
                  )}
                </div>
              )}
            </div>
          )}
      </div>

      {/* Section 3: Quick Manual SHA-256 Hash Lookup to VirusTotal */}
      <div className="pt-1 flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
        <div className="relative flex-1 min-w-0">
          <input
            type="text"
            value={manualHash}
            onChange={(e) => setManualHash(e.target.value)}
            placeholder="Atau tempel kode hash SHA-256 (64 karakter hex) untuk dicek di VirusTotal..."
            aria-label="Input Hash SHA-256 untuk cek VirusTotal"
            className="w-full px-3 py-2 rounded-xl bg-slate-900 border border-slate-800 focus:border-sky-500/60 focus:outline-none font-mono text-xs text-slate-100 placeholder:text-slate-500"
          />
        </div>
        {cleanManualHash.length > 0 && (
          <div className="flex items-center gap-2 shrink-0">
            {isManualOfficial && (
              <span className="px-2.5 py-1.5 rounded-lg bg-emerald-500/15 border border-emerald-500/35 text-emerald-300 text-xs font-bold">
                ✓ Hash Resmi LacakHP
              </span>
            )}
            {isManualValid ? (
              <a
                href={getVirusTotalFileUrl(cleanManualHash)}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl bg-sky-500 hover:bg-sky-400 text-slate-950 text-xs font-bold transition"
              >
                <Search className="w-3.5 h-3.5 shrink-0" />
                <span>Buka di VirusTotal</span>
                <ExternalLink className="w-3 h-3 shrink-0" />
              </a>
            ) : (
              <span className="text-xs text-amber-300 px-2">
                Masukkan 64 karakter hex SHA-256 valid
              </span>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
