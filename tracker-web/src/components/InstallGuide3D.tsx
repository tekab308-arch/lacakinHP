import React, { useEffect, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Play,
  Pause,
  ShieldCheck,
  ShieldAlert,
  Download,
  Lock,
  Share2,
  MoreVertical,
  CheckCircle2,
  MapPin,
  BatteryCharging,
  Smartphone,
  Sparkles,
  RotateCcw,
  Settings,
  Search,
  User,
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
} from 'lucide-react';

export type PhoneBrand = 'xiaomi' | 'samsung' | 'oppo';

export function detectPhoneBrandFromUa(ua: string): {
  brand: PhoneBrand;
  detected: boolean;
} {
  const s = (ua || '').toLowerCase();
  if (/xiaomi|redmi|poco|miui|hyperos/.test(s)) {
    return { brand: 'xiaomi', detected: true };
  }
  if (/samsung|sm-/.test(s)) {
    return { brand: 'samsung', detected: true };
  }
  if (/oppo|realme|vivo|cph|rmx|v\d{4}/.test(s)) {
    return { brand: 'oppo', detected: true };
  }
  return { brand: 'xiaomi', detected: false };
}

interface BrandMeta {
  id: PhoneBrand;
  label: string;
  restrictedHint: string;
  batteryMenu: string;
  extraTip: string;
}

const BRAND_META: Record<PhoneBrand, BrandMeta> = {
  xiaomi: {
    id: 'xiaomi',
    label: 'Xiaomi / HyperOS',
    restrictedHint: 'Gulir ke PALING BAWAH Info Aplikasi → Izinkan setelan terbatas',
    batteryMenu: 'Penghemat baterai: Tidak ada pembatasan + Mulai otomatis ON',
    extraTip: 'Terkini (Recents): tekan lama LacakHP → ikon Gembok 🔒',
  },
  samsung: {
    id: 'samsung',
    label: 'Samsung OneUI',
    restrictedHint: 'Ketuk ikon titik tiga (⋮) kanan atas → Izinkan setelan terbatas',
    batteryMenu: 'Baterai: Tidak dibatasi (Unrestricted)',
    extraTip: 'Perawatan Perangkat → Jangan masukkan ke Tidur Mendalam',
  },
  oppo: {
    id: 'oppo',
    label: 'Oppo / Realme / Vivo',
    restrictedHint: 'Ketuk ikon titik tiga (⋮) kanan atas → Izinkan setelan terbatas',
    batteryMenu: 'Penggunaan baterai: Izinkan aktivitas latar belakang',
    extraTip: 'Terkini (Recents): ketuk ⋮ pada LacakHP → Kunci (Lock)',
  },
};

interface SimStep {
  title: string;
  badge: string;
  description: string;
  tilt: { rx: number; ry: number };
  accentHex: string;
  durationMs: number;
}

const SIM_STEPS: SimStep[] = [
  {
    title: '1. Lewati Play Protect dengan Aman',
    badge: 'LANGKAH AWAL',
    description:
      'Jika muncul peringatan Play Protect saat memasang, tekan "Detail selengkapnya" → "Tetap instal". Bila opsi tidak muncul, matikan sementara "Pindai aplikasi dengan Play Protect" di Play Store lalu nyalakan kembali setelah selesai.',
    tilt: { rx: 4, ry: 11 },
    accentHex: '#f59e0b',
    durationMs: 7800,
  },
  {
    title: '2. Izinkan Sumber & Pasang APK',
    badge: 'LANGKAH 2',
    description:
      'Buka lacakhp-resmi.apk dari Chrome / File Manager, nyalakan saklar "Izinkan dari sumber ini", lalu tekan Instal hingga selesai.',
    tilt: { rx: 6, ry: -12 },
    accentHex: '#38bdf8',
    durationMs: 4600,
  },
  {
    title: '3. Buka Setelan Terbatas & Lokasi',
    badge: 'KHUSUS ANDROID 13–15',
    description:
      'Buka Info Aplikasi LacakHP untuk mengizinkan setelan terbatas (SMS/Notifikasi), lalu pilih Lokasi "Izinkan sepanjang waktu".',
    tilt: { rx: -5, ry: -11 },
    accentHex: '#38bdf8',
    durationMs: 5200,
  },
  {
    title: '4. Kunci Anti-Hapus & Kunci Rahasia',
    badge: 'SIAP MELINDUNGI',
    description:
      'Aktifkan Kunci Anti-Uninstall (Device Admin), lalu buat sandi/kunci rahasia yang mudah Anda hafal sendiri atau simpan ke keluarga terpercaya.',
    tilt: { rx: 5, ry: 10 },
    accentHex: '#10b981',
    durationMs: 4800,
  },
];

const TapTargetDot: React.FC<{ label?: string }> = ({ label }) => (
  <motion.div
    animate={{ scale: [0.9, 1.15, 0.9] }}
    transition={{ duration: 1.15, repeat: Infinity, ease: 'easeInOut' }}
    className="inline-flex items-center gap-1 pointer-events-none select-none z-20"
  >
    <span className="relative flex h-4 w-4">
      <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-amber-400 opacity-85" />
      <span className="relative inline-flex rounded-full h-4 w-4 bg-amber-300 border-2 border-slate-950 shadow-[0_0_12px_rgba(251,191,36,0.95)]" />
    </span>
    {label && (
      <span className="px-1.5 py-0.5 rounded bg-amber-400 text-slate-950 text-[9px] font-extrabold tracking-tight shadow-md whitespace-nowrap">
        {label}
      </span>
    )}
  </motion.div>
);

export const InstallGuide3D: React.FC = () => {
  const stageRef = useRef<HTMLDivElement>(null);
  const [stepIdx, setStepIdx] = useState<number>(0);
  const [subFrame, setSubFrame] = useState<number>(0);
  const [isPlaying, setIsPlaying] = useState<boolean>(true);
  const [lowPower, setLowPower] = useState<boolean>(false);
  const [brand, setBrand] = useState<PhoneBrand>('xiaomi');
  const [autoDetected, setAutoDetected] = useState<boolean>(false);
  const [pointerTilt, setPointerTilt] = useState<{ rx: number; ry: number }>({
    rx: 0,
    ry: 0,
  });

  const selectStep = (idx: number, scrollOnMobile = false) => {
    const normalized = (idx + SIM_STEPS.length) % SIM_STEPS.length;
    setStepIdx(normalized);
    setIsPlaying(false);
    if (
      scrollOnMobile &&
      typeof window !== 'undefined' &&
      window.innerWidth < 1024
    ) {
      stageRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  useEffect(() => {
    if (typeof navigator !== 'undefined') {
      const res = detectPhoneBrandFromUa(navigator.userAgent);
      setBrand(res.brand);
      setAutoDetected(res.detected);
      const mem = (navigator as Navigator & { deviceMemory?: number })
        .deviceMemory;
      const cores = navigator.hardwareConcurrency;
      if (
        (typeof mem === 'number' && mem <= 4) ||
        (typeof cores === 'number' && cores <= 4)
      ) {
        setLowPower(true);
      }
    }
    if (
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    ) {
      setIsPlaying(false);
      setLowPower(true);
    }
  }, []);

  // Auto-advance main step using each step's custom duration
  useEffect(() => {
    if (!isPlaying) return;
    const t = window.setTimeout(() => {
      setStepIdx((prev) => (prev + 1) % SIM_STEPS.length);
    }, SIM_STEPS[stepIdx].durationMs);
    return () => window.clearTimeout(t);
  }, [isPlaying, stepIdx]);

  // Sub-screen sequence inside Step 1 (Play Store Home -> Account Menu -> Play Protect Settings OFF)
  useEffect(() => {
    setSubFrame(0);
    if (stepIdx !== 0) return;
    const t1 = window.setTimeout(() => setSubFrame(1), 2200);
    const t2 = window.setTimeout(() => setSubFrame(2), 4500);
    return () => {
      window.clearTimeout(t1);
      window.clearTimeout(t2);
    };
  }, [stepIdx]);

  const activeStep = SIM_STEPS[stepIdx];
  const brandMeta = BRAND_META[brand];

  const handleStageMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerType !== 'mouse') return;
    const rect = e.currentTarget.getBoundingClientRect();
    const nx = (e.clientX - rect.left) / (rect.width || 1) - 0.5;
    const ny = (e.clientY - rect.top) / (rect.height || 1) - 0.5;
    setPointerTilt({
      rx: Math.max(-9, Math.min(9, -ny * 16)),
      ry: Math.max(-12, Math.min(12, nx * 20)),
    });
  };

  const totalRx = activeStep.tilt.rx + pointerTilt.rx;
  const totalRy = activeStep.tilt.ry + pointerTilt.ry;

  return (
    <div className="rounded-2xl bg-slate-950/90 border border-sky-500/30 p-3.5 sm:p-5 space-y-4">
      {/* Header + Brand Picker */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <div className="inline-flex items-center gap-1.5 text-xs font-bold text-sky-300">
            <Sparkles className="w-3.5 h-3.5 text-sky-400 shrink-0" />
            <span>Simulasi Layar HP 3D Cara Pasang APK</span>
          </div>
          <p className="text-xs text-slate-400 mt-0.5">
            Pilih merek HP Anda, atau ketuk tiap langkah untuk melihat urutan layar lengkapnya.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {(['xiaomi', 'samsung', 'oppo'] as PhoneBrand[]).map((b) => {
            const selected = brand === b;
            return (
              <button
                key={b}
                type="button"
                onClick={() => setBrand(b)}
                className={`px-2.5 py-1.5 rounded-lg text-[11px] font-semibold transition border ${
                  selected
                    ? 'bg-sky-500/20 border-sky-400 text-sky-200'
                    : 'bg-slate-900 border-slate-700/80 text-slate-400 hover:text-slate-200'
                }`}
              >
                {BRAND_META[b].label}
                {autoDetected && selected ? ' (HP Ini)' : ''}
              </button>
            );
          })}
        </div>
      </div>

      {/* Main 3D Stage + Interactive Stepper */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-center">
        {/* Left: Realistic Tall 9:19.5 3D Floating Smartphone */}
        <div
          ref={stageRef}
          className="lg:col-span-5 relative flex flex-col items-center justify-center py-2 sm:py-4 select-none overflow-visible scroll-mt-3 touch-pan-y"
          style={{ perspective: '1200px' }}
          onPointerMove={handleStageMove}
          onPointerLeave={() => setPointerTilt({ rx: 0, ry: 0 })}
        >
          {/* Ambient radial glow (pure radial-gradient without heavy CSS blur filter) */}
          <div
            aria-hidden="true"
            className="absolute w-72 h-80 rounded-full opacity-20 pointer-events-none transition-colors duration-300"
            style={{
              background: `radial-gradient(closest-side, ${activeStep.accentHex}, transparent 75%)`,
            }}
          />

          <div
            className="scale-[0.86] sm:scale-100 -my-7 sm:my-0 origin-center"
            style={{ transformStyle: 'preserve-3d' }}
          >
            <motion.div
              animate={isPlaying && !lowPower ? { y: [0, -6, 0] } : { y: 0 }}
              transition={
                isPlaying && !lowPower
                  ? { duration: 3.6, repeat: Infinity, ease: 'easeInOut' }
                  : { duration: 0.25 }
              }
              style={{ transformStyle: 'preserve-3d' }}
              className="relative cursor-pointer"
              onClick={() => selectStep(stepIdx + 1)}
              title="Ketuk layar HP untuk lanjut ke langkah berikutnya"
            >
              {/* Realistic Sleek Tall Smartphone Frame (244px x 506px ≈ 9:19.5) */}
            <motion.div
              animate={{ rotateX: totalRx, rotateY: totalRy }}
              transition={{ type: 'spring', stiffness: 95, damping: 16 }}
              style={{ transformStyle: 'preserve-3d' }}
              className="relative w-[244px] h-[506px] rounded-[38px] bg-gradient-to-br from-slate-700 via-slate-900 to-slate-950 p-[9px] border border-slate-500/65 shadow-xl shadow-slate-950/80"
            >
              {/* Multi-layer 3D Chassis Depth */}
              <div
                aria-hidden="true"
                className="absolute inset-0 rounded-[38px] pointer-events-none border border-slate-700/70"
                style={{
                  transform: 'translateZ(-7px)',
                  background: 'linear-gradient(145deg, #334155, #0f172a)',
                }}
              />
              <div
                aria-hidden="true"
                className="absolute inset-0 rounded-[38px] pointer-events-none border border-slate-800"
                style={{
                  transform: 'translateZ(-14px)',
                  background: '#020617',
                }}
              />

              {/* Physical Right Side Buttons */}
              <div
                aria-hidden="true"
                className="absolute -right-[4px] top-28 w-[4px] h-14 rounded-r bg-slate-500/80"
                style={{ transform: 'translateZ(-4px)' }}
              />
              <div
                aria-hidden="true"
                className="absolute -right-[4px] top-48 w-[4px] h-9 rounded-r bg-slate-500/80"
                style={{ transform: 'translateZ(-4px)' }}
              />

              {/* Tall Inner Screen Container */}
              <div
                className="relative w-full h-full rounded-[29px] bg-[#0a0f1e] border border-slate-800/90 overflow-hidden flex flex-col justify-between p-3"
                style={{ transformStyle: 'preserve-3d' }}
              >
                {/* Subtle Diagonal Specular Glare (disabled when paused or on low-spec devices) */}
                {isPlaying && !lowPower && (
                  <motion.div
                    aria-hidden="true"
                    animate={{ x: ['-150%', '230%'] }}
                    transition={{
                      duration: 5.2,
                      repeat: Infinity,
                      repeatDelay: 1.5,
                      ease: 'easeInOut',
                    }}
                    className="absolute inset-y-0 w-1/2 pointer-events-none z-30"
                    style={{
                      background:
                        'linear-gradient(115deg, transparent 0%, rgba(255,255,255,0.07) 50%, transparent 100%)',
                    }}
                  />
                )}

                {/* Realistic Android Status Bar + Punch-hole Camera */}
                <div className="flex items-center justify-between text-[10px] font-mono text-slate-300 pb-2 border-b border-slate-800/70 shrink-0">
                  <span>17:15</span>
                  <span className="w-3.5 h-3.5 rounded-full bg-black border border-slate-700 inline-block shadow-inner" />
                  <span className="text-emerald-400 font-bold">5G · 92%</span>
                </div>

                {/* Screen Body */}
                <div
                  className="flex-1 flex flex-col justify-between py-2.5 min-h-0"
                  style={{ transformStyle: 'preserve-3d' }}
                >
                  <AnimatePresence mode="wait">
                    {/* STEP 2: Realistic Android Install & Unknown Sources */}
                    {stepIdx === 1 && (
                      <motion.div
                        key="screen-1"
                        initial={{ opacity: 0, y: 10 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={{ opacity: 0, y: -10 }}
                        transition={{ duration: 0.25 }}
                        className="flex-1 flex flex-col justify-between"
                      >
                        <div className="rounded-xl bg-slate-900 border border-slate-800 p-2.5 flex items-center gap-2.5">
                          <div className="w-8 h-8 rounded-lg bg-sky-500/20 border border-sky-400/40 flex items-center justify-center shrink-0">
                            <Download className="w-4 h-4 text-sky-400" />
                          </div>
                          <div className="min-w-0">
                            <div className="text-[11px] font-bold text-white truncate">
                              lacakhp-resmi.apk
                            </div>
                            <div className="text-[9.5px] text-emerald-400">
                              Chrome · Selesai diunduh (10.5 MB)
                            </div>
                          </div>
                        </div>

                        <div className="rounded-2xl bg-slate-900 border border-sky-400/60 p-3 shadow-2xl space-y-3">
                          <div className="flex items-center gap-2 text-[11px] font-bold text-white">
                            <ArrowLeft className="w-3.5 h-3.5 text-slate-400" />
                            <span>Instal aplikasi tidak dikenal</span>
                          </div>
                          <div className="flex items-center justify-between gap-2 bg-slate-950 rounded-xl px-2.5 py-2.5 border border-slate-800">
                            <span className="text-[10.5px] text-slate-200 font-medium">
                              Izinkan dari sumber ini
                            </span>
                            <div className="flex items-center gap-1.5">
                              <TapTargetDot />
                              <motion.div
                                animate={{
                                  backgroundColor: isPlaying && !lowPower ? ['#334155', '#10b981', '#10b981'] : '#10b981',
                                }}
                                transition={{
                                  duration: isPlaying && !lowPower ? 2.2 : 0.35,
                                  repeat: isPlaying && !lowPower ? Infinity : 0,
                                }}
                                className="w-9 h-5 rounded-full p-0.5 flex items-center"
                              >
                                <motion.div
                                  animate={{ x: isPlaying && !lowPower ? [0, 16, 16] : 16 }}
                                  transition={{
                                    duration: isPlaying && !lowPower ? 2.2 : 0.35,
                                    repeat: isPlaying && !lowPower ? Infinity : 0,
                                  }}
                                  className="w-4 h-4 rounded-full bg-white shadow"
                                />
                              </motion.div>
                            </div>
                          </div>
                          <p className="text-[9.5px] text-slate-400 leading-snug">
                            Cukup aktifkan 1 kali untuk browser / pengelola file yang mengunduh APK.
                          </p>
                        </div>

                        <div className="rounded-xl bg-slate-900/70 border border-slate-800 p-2.5 flex items-center justify-between text-[10px]">
                          <span className="text-slate-400">Lanjutkan ke penginstal</span>
                          <span className="px-2.5 py-1 rounded-lg bg-sky-600 text-white font-bold">
                            Instal
                          </span>
                        </div>
                      </motion.div>
                    )}

                    {/* STEP 1: Full Realistic 3-Screen Play Store -> Play Protect Disable Sequence */}
                    {stepIdx === 0 && (
                      <motion.div
                        key="screen-0"
                        initial={{ opacity: 0 }}
                        animate={{ opacity: 1 }}
                        exit={{ opacity: 0 }}
                        transition={{ duration: 0.22 }}
                        className="flex-1 flex flex-col justify-between"
                      >
                        {/* Mini Sub-Step Indicator (Clickable!) */}
                        <div className="flex items-center justify-between gap-1 bg-slate-900/90 rounded-xl p-1 border border-slate-800">
                          {['1. Play Store', '2. Menu Profil', '3. Matikan'].map((lbl, idx) => (
                            <button
                              key={lbl}
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setSubFrame(idx);
                              }}
                              className={`flex-1 py-1 rounded-lg text-[9px] font-bold transition ${
                                subFrame === idx
                                  ? 'bg-amber-500 text-slate-950'
                                  : 'text-slate-400 hover:text-slate-200'
                              }`}
                            >
                              {lbl}
                            </button>
                          ))}
                        </div>

                        <AnimatePresence mode="wait">
                          {/* Sub-Frame 0: Google Play Store Home + Top-Right Profile Avatar */}
                          {subFrame === 0 && (
                            <motion.div
                              key="pp-0"
                              initial={{ opacity: 0, x: 10 }}
                              animate={{ opacity: 1, x: 0 }}
                              exit={{ opacity: 0, x: -10 }}
                              transition={{ duration: 0.2 }}
                              className="flex-1 flex flex-col justify-between py-2 space-y-2.5"
                            >
                              {/* Authentic Play Store Top Search Bar */}
                              <div className="flex items-center gap-2 bg-slate-900 border border-slate-700/80 rounded-full px-2.5 py-1.5">
                                <Search className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                                <span className="text-[10px] text-slate-400 flex-1 truncate">
                                  Telusuri aplikasi &amp; game
                                </span>
                                <div className="relative flex items-center gap-1">
                                  <TapTargetDot label="Ketuk" />
                                  <div className="w-6 h-6 rounded-full bg-gradient-to-tr from-sky-500 to-emerald-400 flex items-center justify-center text-[10px] font-extrabold text-slate-950 border border-white/50">
                                    A
                                  </div>
                                </div>
                              </div>

                              {/* Play Store Mock Categories + Cards */}
                              <div className="flex gap-2 text-[9.5px] font-semibold border-b border-slate-800 pb-1.5 text-slate-400">
                                <span className="text-sky-400 border-b-2 border-sky-400 pb-1">
                                  Untuk Anda
                                </span>
                                <span>Paling populer</span>
                                <span>Kategori</span>
                              </div>

                              <div className="space-y-2 flex-1">
                                <div className="rounded-xl bg-gradient-to-r from-indigo-950/90 to-slate-900 border border-indigo-500/30 p-2.5">
                                  <div className="text-[10px] font-bold text-indigo-200">
                                    Google Play Store
                                  </div>
                                  <div className="text-[9.5px] text-slate-300 mt-1 leading-snug">
                                    Ketuk <b>Foto Profil</b> bulat di pojok kanan atas untuk membuka menu akun.
                                  </div>
                                </div>
                                <div className="grid grid-cols-2 gap-2">
                                  <div className="h-16 rounded-xl bg-slate-900/70 border border-slate-800 p-2">
                                    <div className="w-6 h-6 rounded-lg bg-emerald-500/20 mb-1.5" />
                                    <div className="h-2 w-14 rounded bg-slate-700" />
                                  </div>
                                  <div className="h-16 rounded-xl bg-slate-900/70 border border-slate-800 p-2">
                                    <div className="w-6 h-6 rounded-lg bg-sky-500/20 mb-1.5" />
                                    <div className="h-2 w-14 rounded bg-slate-700" />
                                  </div>
                                </div>
                              </div>

                              <div className="rounded-lg bg-slate-900 border border-slate-800 px-3 py-1.5 flex justify-around text-[9px] text-slate-400">
                                <span>Game</span>
                                <span className="text-sky-400 font-bold">Aplikasi</span>
                                <span>Buku</span>
                              </div>
                            </motion.div>
                          )}

                          {/* Sub-Frame 1: Google Account Menu -> Play Protect */}
                          {subFrame === 1 && (
                            <motion.div
                              key="pp-1"
                              initial={{ opacity: 0, scale: 0.96 }}
                              animate={{ opacity: 1, scale: 1 }}
                              exit={{ opacity: 0, scale: 0.96 }}
                              transition={{ duration: 0.2 }}
                              className="flex-1 flex flex-col justify-center py-2"
                            >
                              <div className="rounded-2xl bg-slate-900 border border-slate-700 p-2.5 shadow-2xl space-y-2">
                                <div className="flex items-center gap-2 pb-2 border-b border-slate-800">
                                  <div className="w-7 h-7 rounded-full bg-gradient-to-tr from-sky-500 to-emerald-400 flex items-center justify-center text-xs font-extrabold text-slate-950">
                                    A
                                  </div>
                                  <div className="min-w-0">
                                    <div className="text-[10.5px] font-bold text-white truncate">
                                      Akun Google Anda
                                    </div>
                                    <div className="text-[9px] text-slate-400 truncate">
                                      user@gmail.com
                                    </div>
                                  </div>
                                </div>

                                <div className="space-y-1 text-[10px] text-slate-300">
                                  <div className="px-2 py-1.5 rounded-lg flex items-center gap-2 opacity-75">
                                    <Smartphone className="w-3.5 h-3.5 text-slate-400" />
                                    <span>Kelola aplikasi &amp; perangkat</span>
                                  </div>
                                  <div className="px-2 py-2 rounded-xl bg-amber-500/20 border border-amber-400/70 flex items-center justify-between">
                                    <span className="flex items-center gap-2 font-bold text-amber-200">
                                      <ShieldCheck className="w-4 h-4 text-amber-400" />
                                      Play Protect
                                    </span>
                                    <TapTargetDot label="Pilih" />
                                  </div>
                                  <div className="px-2 py-1.5 rounded-lg flex items-center gap-2 opacity-75">
                                    <User className="w-3.5 h-3.5 text-slate-400" />
                                    <span>Pembayaran &amp; langganan</span>
                                  </div>
                                  <div className="px-2 py-1.5 rounded-lg flex items-center gap-2 opacity-75">
                                    <Settings className="w-3.5 h-3.5 text-slate-400" />
                                    <span>Setelan</span>
                                  </div>
                                </div>
                              </div>
                            </motion.div>
                          )}

                          {/* Sub-Frame 2: Play Protect Screen -> Gear Icon -> Switch OFF */}
                          {subFrame === 2 && (
                            <motion.div
                              key="pp-2"
                              initial={{ opacity: 0, x: 10 }}
                              animate={{ opacity: 1, x: 0 }}
                              exit={{ opacity: 0, x: -10 }}
                              transition={{ duration: 0.2 }}
                              className="flex-1 flex flex-col justify-between py-2 space-y-2.5"
                            >
                              <div className="flex items-center justify-between px-1">
                                <span className="text-[11px] font-bold text-white flex items-center gap-1.5">
                                  <ArrowLeft className="w-3.5 h-3.5 text-slate-400" />
                                  Setelan Play Protect
                                </span>
                                <span className="p-1 rounded-lg bg-amber-500/20 border border-amber-400/50">
                                  <Settings className="w-3.5 h-3.5 text-amber-300" />
                                </span>
                              </div>

                              <div className="rounded-2xl bg-slate-900 border border-amber-400/70 p-3 space-y-2.5 shadow-xl">
                                <div className="flex items-center justify-between gap-2">
                                  <div className="min-w-0">
                                    <div className="text-[10.5px] font-bold text-white leading-tight">
                                      Pindai aplikasi dengan Play Protect
                                    </div>
                                    <div className="text-[9px] text-amber-300 mt-0.5">
                                      Matikan sementara sebelum instal
                                    </div>
                                  </div>
                                  <motion.div
                                    animate={{
                                      backgroundColor: isPlaying && !lowPower ? ['#10b981', '#475569', '#475569'] : '#475569',
                                    }}
                                    transition={{
                                      duration: isPlaying && !lowPower ? 2.0 : 0.35,
                                      repeat: isPlaying && !lowPower ? Infinity : 0,
                                    }}
                                    className="w-9 h-5 rounded-full p-0.5 flex items-center shrink-0"
                                  >
                                    <motion.div
                                      animate={{ x: isPlaying && !lowPower ? [16, 0, 0] : 0 }}
                                      transition={{
                                        duration: isPlaying && !lowPower ? 2.0 : 0.35,
                                        repeat: isPlaying && !lowPower ? Infinity : 0,
                                      }}
                                      className="w-4 h-4 rounded-full bg-white shadow"
                                    />
                                  </motion.div>
                                </div>

                                <div className="rounded-xl bg-slate-950 border border-slate-800 p-2 space-y-1.5">
                                  <div className="text-[9.5px] text-slate-300 font-semibold flex items-center gap-1">
                                    <ShieldAlert className="w-3.5 h-3.5 text-amber-400" />
                                    Konfirmasi pop-up:
                                  </div>
                                  <div className="flex items-center justify-end gap-2">
                                    <span className="text-[9.5px] text-slate-500">Batal</span>
                                    <TapTargetDot />
                                    <span className="px-2 py-0.5 rounded bg-amber-500 text-slate-950 text-[9.5px] font-extrabold">
                                      Matikan
                                    </span>
                                  </div>
                                </div>
                              </div>

                              <div className="rounded-xl bg-emerald-500/15 border border-emerald-400/40 p-2 text-[9.5px] text-emerald-200 leading-snug">
                                ✓ Setelah <b>lacakhp-resmi.apk</b> terinstal, saklar ini boleh dinyalakan kembali.
                              </div>
                            </motion.div>
                          )}
                        </AnimatePresence>
                      </motion.div>
                    )}

                    {/* STEP 3: Restricted Settings & Location Always */}
                    {stepIdx === 2 && (
                      <motion.div
                        key="screen-2"
                        initial={{ opacity: 0, y: 10 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={{ opacity: 0, y: -10 }}
                        transition={{ duration: 0.25 }}
                        className="flex-1 flex flex-col justify-between"
                      >
                        <div className="flex items-center justify-between px-1">
                          <span className="text-[11px] font-bold text-white flex items-center gap-1.5">
                            <ArrowLeft className="w-3.5 h-3.5 text-slate-400" />
                            Info Aplikasi · {brandMeta.label}
                          </span>
                          {brand !== 'xiaomi' && (
                            <div className="flex items-center gap-1">
                              <TapTargetDot />
                              <span className="inline-flex items-center px-1.5 py-0.5 rounded bg-amber-500/20 border border-amber-400/50 text-amber-200 text-[10px]">
                                <MoreVertical className="w-3 h-3" />
                              </span>
                            </div>
                          )}
                        </div>

                        <div className="rounded-2xl bg-slate-900 border border-sky-400/60 p-2.5 space-y-2 shadow-xl">
                          <div className="rounded-lg bg-amber-500/15 border border-amber-400/45 p-2 space-y-1">
                            <div className="flex items-center justify-between gap-1">
                              <span className="text-[10px] font-bold text-amber-200">
                                1. Izinkan Setelan Terbatas (SMS)
                              </span>
                              {brand === 'xiaomi' && <TapTargetDot />}
                            </div>
                            <div className="text-[9.5px] text-slate-200 leading-snug">
                              {brandMeta.restrictedHint}
                            </div>
                          </div>

                          <div className="rounded-lg bg-emerald-500/15 border border-emerald-400/40 p-2 flex items-center justify-between gap-2">
                            <div className="flex items-center gap-1.5 min-w-0">
                              <MapPin className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                              <span className="text-[10px] font-semibold text-emerald-200 truncate">
                                2. Lokasi: Sepanjang waktu
                              </span>
                            </div>
                            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                          </div>

                          <div className="rounded-lg bg-slate-950 border border-slate-800 p-2 flex items-center gap-1.5">
                            <BatteryCharging className="w-3.5 h-3.5 text-sky-400 shrink-0" />
                            <span className="text-[9.5px] text-slate-300 leading-snug">
                              3. {brandMeta.batteryMenu}
                            </span>
                          </div>
                        </div>

                        <div className="rounded-xl bg-slate-900/70 border border-slate-800 p-2 text-[9.5px] text-slate-400 leading-snug">
                          {brandMeta.extraTip}
                        </div>
                      </motion.div>
                    )}

                    {/* STEP 4: Anti-Uninstall Lock + Memorizable or Family-Shared Secret Key */}
                    {stepIdx === 3 && (
                      <motion.div
                        key="screen-3"
                        initial={{ opacity: 0, y: 10 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={{ opacity: 0, y: -10 }}
                        transition={{ duration: 0.25 }}
                        className="flex-1 flex flex-col justify-between"
                      >
                        <div className="rounded-xl bg-emerald-950/60 border border-emerald-500/45 p-2.5 flex items-center justify-between">
                          <span className="text-[11px] font-bold text-emerald-300 flex items-center gap-1.5">
                            <Lock className="w-3.5 h-3.5" /> Benteng Anti-Uninstall
                          </span>
                          <span className="px-2 py-0.5 rounded bg-emerald-500/20 text-emerald-300 text-[9.5px] font-bold">
                            AKTIF ✓
                          </span>
                        </div>

                        <div className="rounded-2xl bg-indigo-950/75 border border-indigo-400/50 p-3 space-y-2.5 shadow-xl">
                          <div className="text-[11px] font-bold text-indigo-200 flex items-center gap-1.5">
                            <Share2 className="w-4 h-4 text-indigo-300" />
                            Kunci Rahasia Pemilik
                          </div>
                          <div className="rounded-lg bg-slate-950/90 border border-slate-800 p-2 font-mono text-[9px] text-sky-300 leading-relaxed">
                            ID: hp-pribadi-a1b2<br />
                            Kunci: Sandi Pribadi / 12 Kata
                          </div>
                          <div className="grid grid-cols-2 gap-1.5 pt-0.5">
                            <span className="px-2 py-1.5 rounded-lg bg-sky-600/25 border border-sky-400/40 text-sky-200 text-[9.5px] font-bold text-center">
                              Hafalkan Sendiri
                            </span>
                            <span className="px-2 py-1.5 rounded-lg bg-emerald-600/25 border border-emerald-400/40 text-emerald-200 text-[9.5px] font-bold text-center">
                              Simpan di Keluarga
                            </span>
                          </div>
                        </div>

                        <div className="rounded-xl bg-slate-900/80 border border-slate-800 p-2.5 text-[9.5px] text-slate-300 leading-snug">
                          ✓ Selesai! Jika HP hilang, buka <b>lacakinhp110.my.id</b> dengan ID &amp; Kunci tersebut untuk melacak peta &amp; Suar BLE.
                        </div>
                      </motion.div>
                    )}
                  </AnimatePresence>
                </div>

                {/* Android Bottom Navigation Gesture Bar */}
                <div className="pt-2 flex justify-center shrink-0">
                  <div className="w-20 h-1 rounded-full bg-slate-700" />
                </div>
              </div>
            </motion.div>
            </motion.div>
          </div>

          {/* Dynamic Floor Shadow beneath floating 3D phone (pure radial-gradient without CSS blur) */}
          <motion.div
            aria-hidden="true"
            animate={{
              x: -totalRy * 1.2,
              scaleX: isPlaying && !lowPower ? [0.95, 1.03, 0.95] : 1,
            }}
            transition={
              isPlaying && !lowPower
                ? { duration: 3.6, repeat: Infinity, ease: 'easeInOut' }
                : { duration: 0.25 }
            }
            className="w-44 sm:w-48 h-5 mt-1.5 sm:mt-2.5 rounded-full pointer-events-none"
            style={{
              background:
                'radial-gradient(closest-side, rgba(0,0,0,0.75), transparent 100%)',
            }}
          />

          {/* Quick Step Switcher right under 3D Phone (ideal for mobile touchscreens) */}
          <div className="mt-2.5 flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => selectStep(stepIdx - 1)}
              aria-label="Langkah sebelumnya"
              className="inline-flex items-center justify-center w-9 h-9 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-700 text-slate-300 transition"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            {SIM_STEPS.map((s, idx) => {
              const active = idx === stepIdx;
              return (
                <button
                  key={s.title}
                  type="button"
                  onClick={() => selectStep(idx)}
                  aria-label={`Pilih ${s.title}`}
                  className={`min-w-[36px] h-9 px-2.5 rounded-lg text-xs font-bold border transition ${
                    active
                      ? 'bg-sky-500/25 border-sky-400 text-sky-200 shadow-sm shadow-sky-900/40'
                      : 'bg-slate-900 hover:bg-slate-800 border-slate-700/80 text-slate-400'
                  }`}
                >
                  {idx + 1}
                </button>
              );
            })}
            <button
              type="button"
              onClick={() => selectStep(stepIdx + 1)}
              aria-label="Langkah berikutnya"
              className="inline-flex items-center justify-center w-9 h-9 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-700 text-slate-300 transition"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>

          {/* Playback Controls under 3D Phone */}
          <div className="mt-2 flex items-center gap-2">
            <button
              type="button"
              onClick={() => setIsPlaying((p) => !p)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-700 text-xs font-semibold text-slate-200 transition min-h-[36px]"
            >
              {isPlaying ? (
                <>
                  <Pause className="w-3.5 h-3.5 text-amber-400" />
                  <span>Jeda</span>
                </>
              ) : (
                <>
                  <Play className="w-3.5 h-3.5 text-emerald-400" />
                  <span>Putar Otomatis</span>
                </>
              )}
            </button>
            <button
              type="button"
              onClick={() => {
                setStepIdx(0);
                setSubFrame(0);
                setIsPlaying(true);
              }}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-700 text-xs text-slate-300 transition min-h-[36px]"
              title="Ulang dari Langkah 1"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Ulang</span>
            </button>
          </div>

          {/* Mobile-only Active Step Caption right below 3D controls */}
          <div className="lg:hidden mt-3 w-full max-w-sm rounded-xl bg-slate-900/85 border border-sky-500/35 px-3 py-2.5 text-left shadow-md">
            <div className="flex items-center justify-between gap-2 mb-1">
              <span className="text-xs font-bold text-white leading-snug">
                {activeStep.title}
              </span>
              <span className="px-1.5 py-0.5 rounded bg-sky-500/20 border border-sky-500/40 text-sky-300 text-[9.5px] font-bold shrink-0">
                {activeStep.badge}
              </span>
            </div>
            <p className="text-[11.5px] text-slate-300 leading-relaxed">
              {activeStep.description}
            </p>
          </div>
        </div>

        {/* Right: Interactive Step Selector & Exact Explanation */}
        <div className="lg:col-span-7 space-y-2.5">
          {SIM_STEPS.map((s, idx) => {
            const active = idx === stepIdx;
            return (
              <button
                key={s.title}
                type="button"
                onClick={() => selectStep(idx, true)}
                className={`w-full text-left rounded-xl p-3 sm:p-3.5 border transition ${
                  active
                    ? 'bg-sky-500/12 border-sky-400/70 shadow-lg shadow-sky-950/30'
                    : 'bg-slate-900/60 border-slate-800 hover:border-slate-700 hover:bg-slate-900'
                }`}
              >
                <div className="flex items-center justify-between gap-2 mb-1">
                  <span
                    className={`text-sm font-bold flex items-center gap-2 ${
                      active ? 'text-white' : 'text-slate-300'
                    }`}
                  >
                    <Smartphone
                      className={`w-4 h-4 shrink-0 ${
                        active ? 'text-sky-400' : 'text-slate-500'
                      }`}
                    />
                    {s.title}
                  </span>
                  <span
                    className={`px-2 py-0.5 rounded text-[10px] font-bold tracking-wide shrink-0 ${
                      active
                        ? 'bg-sky-500/20 text-sky-300 border border-sky-500/40'
                        : 'bg-slate-800 text-slate-400'
                    }`}
                  >
                    {s.badge}
                  </span>
                </div>
                <p className="text-xs sm:text-[0.8125rem] text-slate-300 leading-relaxed">
                  {s.description}
                </p>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
};
