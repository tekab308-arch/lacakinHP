import { useEffect, useState } from 'react';

export interface ReleaseInfo {
  versionCode: number;
  versionName: string;
  apkUrl: string;
  certSha256: string;
  apkSha256: string;
  notes: string;
}

export const GITHUB_REPO_URL = 'https://github.com/tekab308-arch/lacakinHP';
export const GITHUB_RELEASES_URL =
  'https://github.com/tekab308-arch/lacakinHP/releases';
export const GITHUB_LICENSE_URL =
  'https://github.com/tekab308-arch/lacakinHP/blob/main/LICENSE';
export const GITHUB_SECURITY_URL =
  'https://github.com/tekab308-arch/lacakinHP/blob/main/SECURITY.md';
export const GITHUB_CONTRIBUTING_URL =
  'https://github.com/tekab308-arch/lacakinHP/blob/main/CONTRIBUTING.md';
export const GITHUB_ISSUES_URL =
  'https://github.com/tekab308-arch/lacakinHP/issues';
export const GITHUB_RELAY_NODE_URL =
  'https://github.com/tekab308-arch/lacakinHP/tree/main/relay-node';
export const GITHUB_ACTIONS_URL =
  'https://github.com/tekab308-arch/lacakinHP/actions';

const TRUSTED_DIRECT_APK_URLS = new Set([
  '/lacakhp-resmi.apk',
  'https://lacakinhp110.my.id/lacakhp-resmi.apk',
  'https://lacakinhp.pages.dev/lacakhp-resmi.apk',
  'https://tracker-web-xi.vercel.app/lacakhp-resmi.apk',
]);

const GITHUB_RELEASE_APK_PREFIX =
  'https://github.com/tekab308-arch/lacakinHP/releases/';

export const OFFICIAL_GITHUB_APK_URL =
  'https://github.com/tekab308-arch/lacakinHP/releases/download/v2.8/lacakhp-resmi.apk';

export const DEFAULT_RELEASE_INFO: ReleaseInfo = {
  versionCode: 10,
  versionName: '2.8',
  apkUrl: OFFICIAL_GITHUB_APK_URL,
  certSha256:
    '50:AE:5A:89:C8:1B:5F:A0:C9:E1:C7:F2:77:94:30:E5:78:87:E2:EB:B3:92:EB:75:31:77:08:BA:B5:BF:2F:93',
  apkSha256:
    'b5930d433c2d158c8d6cf5815a7bc6818999f5c670d07262b30af6da0058fdb6',
  notes: '',
};

export function isTrustedApkUrl(url: string): boolean {
  const clean = (url || '').trim();
  if (!clean || clean.includes('..') || /\s/.test(clean)) return false;
  if (TRUSTED_DIRECT_APK_URLS.has(clean)) return true;
  return (
    clean.startsWith(GITHUB_RELEASE_APK_PREFIX) &&
    clean.toLowerCase().endsWith('.apk')
  );
}

export function isExternalApkUrl(apkUrl: string): boolean {
  return /^https?:\/\//i.test((apkUrl || '').trim());
}

export function getProvisioningApkUrl(apkUrl: string): string {
  const clean = (apkUrl || '').trim();
  if (isTrustedApkUrl(clean) && clean.startsWith('https://')) {
    return clean;
  }
  return OFFICIAL_GITHUB_APK_URL;
}

export function triggerApkDownload(apkUrl: string): void {
  const target = isTrustedApkUrl(apkUrl)
    ? apkUrl.trim()
    : OFFICIAL_GITHUB_APK_URL;
  const link = document.createElement('a');
  link.href = target;
  if (isExternalApkUrl(target)) {
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
  } else {
    link.download = 'lacakhp-resmi.apk';
  }
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
}

let cachedReleaseInfo: ReleaseInfo | null = null;
let inflightPromise: Promise<ReleaseInfo> | null = null;

const SHA256_HEX_RE = /^[a-f0-9]{64}$/i;
const CERT_SHA256_RE = /^([A-F0-9]{2}:){31}[A-F0-9]{2}$/i;
const VERSION_NAME_RE = /^[0-9]+\.[0-9]+(\.[0-9]+)?$/;

async function fetchReleaseInfo(): Promise<ReleaseInfo> {
  if (cachedReleaseInfo) return cachedReleaseInfo;
  if (!inflightPromise) {
    inflightPromise = fetch('/version.json', { cache: 'no-store' })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (
          data &&
          typeof data.versionName === 'string' &&
          VERSION_NAME_RE.test(data.versionName.trim()) &&
          typeof data.apkSha256 === 'string' &&
          SHA256_HEX_RE.test(data.apkSha256.trim())
        ) {
          const validCert =
            typeof data.certSha256 === 'string' &&
            CERT_SHA256_RE.test(data.certSha256.trim())
              ? data.certSha256.trim().toUpperCase()
              : DEFAULT_RELEASE_INFO.certSha256;

          const rawApkUrl =
            typeof data.apkUrl === 'string' ? data.apkUrl.trim() : '';
          const resolvedApkUrl =
            rawApkUrl.startsWith(GITHUB_RELEASE_APK_PREFIX) &&
            isTrustedApkUrl(rawApkUrl)
              ? rawApkUrl
              : DEFAULT_RELEASE_INFO.apkUrl;

          cachedReleaseInfo = {
            versionCode:
              typeof data.versionCode === 'number' &&
              Number.isInteger(data.versionCode) &&
              data.versionCode > 0
                ? data.versionCode
                : DEFAULT_RELEASE_INFO.versionCode,
            versionName: data.versionName.trim(),
            apkUrl: resolvedApkUrl,
            certSha256: validCert,
            apkSha256: data.apkSha256.trim().toLowerCase(),
            notes: typeof data.notes === 'string' ? data.notes.slice(0, 500) : '',
          };
          return cachedReleaseInfo;
        }
        return DEFAULT_RELEASE_INFO;
      })
      .catch(() => DEFAULT_RELEASE_INFO)
      .finally(() => {
        inflightPromise = null;
      });
  }
  return inflightPromise;
}

export function useReleaseInfo(): ReleaseInfo {
  const [info, setInfo] = useState<ReleaseInfo>(
    () => cachedReleaseInfo ?? DEFAULT_RELEASE_INFO
  );

  useEffect(() => {
    let active = true;
    fetchReleaseInfo().then((resolved) => {
      if (active) setInfo(resolved);
    });
    return () => {
      active = false;
    };
  }, []);

  return info;
}

export function shortHexHash(hex: string): string {
  const clean = (hex || '').trim();
  if (clean.length <= 19) return clean;
  return `${clean.slice(0, 8)}...${clean.slice(-8)}`;
}

export function shortCertFingerprint(cert: string): string {
  const clean = (cert || '').trim();
  if (clean.length <= 23) return clean;
  return `${clean.slice(0, 11)}...${clean.slice(-8)}`;
}

export async function computeBufferSha256Hex(
  buffer: ArrayBuffer
): Promise<string> {
  const hashBuf = await crypto.subtle.digest('SHA-256', buffer);
  return Array.from(new Uint8Array(hashBuf), (b) =>
    b.toString(16).padStart(2, '0')
  ).join('');
}

export function verifyApkHash(
  actualSha256: string,
  expectedSha256: string
): boolean {
  const a = (actualSha256 || '').trim().toLowerCase();
  const e = (expectedSha256 || '').trim().toLowerCase();
  if (!SHA256_HEX_RE.test(a) || !SHA256_HEX_RE.test(e)) return false;
  return a === e;
}

export function isValidSha256Hex(value: string): boolean {
  return SHA256_HEX_RE.test((value || '').trim());
}

export function getVirusTotalFileUrl(sha256: string): string {
  const clean = (sha256 || '').trim().toLowerCase();
  const hash = SHA256_HEX_RE.test(clean)
    ? clean
    : DEFAULT_RELEASE_INFO.apkSha256;
  return `https://www.virustotal.com/gui/file/${hash}`;
}

export interface ApkInspectionResult {
  isValidZip: boolean;
  hasManifest: boolean;
  packageName: string | null;
  permissions: string[];
  hasAccessibilityService: boolean;
  nestedApks: string[];
  dexCount: number;
}

async function inflateRawBytes(
  compressed: Uint8Array,
  maxBytes: number
): Promise<Uint8Array | null> {
  if (typeof DecompressionStream === 'undefined') return null;
  try {
    const ds = new DecompressionStream('deflate-raw');
    const writer = ds.writable.getWriter();
    void writer.write(
      new Uint8Array(
        compressed.buffer as ArrayBuffer,
        compressed.byteOffset,
        compressed.byteLength
      )
    );
    void writer.close();

    const reader = ds.readable.getReader();
    const chunks: Uint8Array[] = [];
    let total = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value) {
        total += value.byteLength;
        if (total > maxBytes) {
          await reader.cancel();
          return null;
        }
        chunks.push(value);
      }
    }
    const out = new Uint8Array(total);
    let offset = 0;
    for (const c of chunks) {
      out.set(c, offset);
      offset += c.byteLength;
    }
    return out;
  } catch {
    return null;
  }
}

function parseAxmlManifestStrings(manifestBytes: Uint8Array): {
  packageName: string | null;
  permissions: string[];
  hasAccessibilityService: boolean;
} {
  const view = new DataView(
    manifestBytes.buffer,
    manifestBytes.byteOffset,
    manifestBytes.byteLength
  );
  const poolStrings: string[] = [];

  if (
    manifestBytes.byteLength >= 36 &&
    view.getUint16(0, true) === 0x0003 &&
    view.getUint16(8, true) === 0x0001
  ) {
    const spHeaderSize = view.getUint16(10, true);
    const scount = view.getUint32(16, true);
    const flags = view.getUint32(24, true);
    const stringsStart = view.getUint32(28, true);
    const isUtf8 = (flags & (1 << 8)) !== 0;
    const utf16Decoder = new TextDecoder('utf-16le');
    const utf8Decoder = new TextDecoder('utf-8');
    const maxCount = Math.min(scount, 4000);

    for (let i = 0; i < maxCount; i++) {
      const offsetPos = 8 + spHeaderSize + i * 4;
      if (offsetPos + 4 > manifestBytes.byteLength) break;
      let strOff = 8 + stringsStart + view.getUint32(offsetPos, true);
      if (strOff + 2 > manifestBytes.byteLength) continue;

      if (!isUtf8) {
        let u16len = view.getUint16(strOff, true);
        if ((u16len & 0x8000) !== 0) {
          if (strOff + 4 > manifestBytes.byteLength) continue;
          u16len = ((u16len & 0x7fff) << 16) | view.getUint16(strOff + 2, true);
          strOff += 4;
        } else {
          strOff += 2;
        }
        const byteLen = u16len * 2;
        if (byteLen >= 0 && strOff + byteLen <= manifestBytes.byteLength) {
          poolStrings.push(
            utf16Decoder.decode(
              manifestBytes.subarray(strOff, strOff + byteLen)
            )
          );
        }
      } else {
        // Skip UTF-16 length varint (1 or 2 bytes)
        strOff += (manifestBytes[strOff] & 0x80) !== 0 ? 2 : 1;
        if (strOff >= manifestBytes.byteLength) continue;
        let byteLen = manifestBytes[strOff];
        if ((byteLen & 0x80) !== 0) {
          if (strOff + 1 >= manifestBytes.byteLength) continue;
          byteLen = ((byteLen & 0x7f) << 8) | manifestBytes[strOff + 1];
          strOff += 2;
        } else {
          strOff += 1;
        }
        if (byteLen >= 0 && strOff + byteLen <= manifestBytes.byteLength) {
          poolStrings.push(
            utf8Decoder.decode(manifestBytes.subarray(strOff, strOff + byteLen))
          );
        }
      }
    }
  }

  // Fallback raw text scan in case an APK uses non-standard AXML string pool offsets
  const rawUtf16 = new TextDecoder('utf-16le').decode(manifestBytes);
  const rawLatin1 = new TextDecoder('latin1').decode(manifestBytes);
  const combinedRaw = `${poolStrings.join('\n')}\n${rawUtf16}\n${rawLatin1}`;

  const permMatches =
    combinedRaw.match(/android\.permission\.[A-Z0-9_]+/g) ?? [];
  const permissions = Array.from(new Set(permMatches)).sort();
  const hasAccessibilityService =
    permissions.includes('android.permission.BIND_ACCESSIBILITY_SERVICE') ||
    combinedRaw.includes('android.accessibilityservice.AccessibilityService');

  const pkgCandidate =
    poolStrings.find(
      (s) =>
        /^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)+$/.test(s) &&
        !s.startsWith('android.') &&
        !s.startsWith('androidx.') &&
        !s.startsWith('kotlin.') &&
        !s.startsWith('kotlinx.') &&
        !s.startsWith('dalvik.') &&
        !s.startsWith('java.')
    ) ?? null;

  return {
    packageName: pkgCandidate,
    permissions,
    hasAccessibilityService,
  };
}

export async function inspectApkBuffer(
  buffer: ArrayBuffer
): Promise<ApkInspectionResult> {
  const bytes = new Uint8Array(buffer);
  const view = new DataView(buffer);

  if (bytes.byteLength < 22) {
    return {
      isValidZip: false,
      hasManifest: false,
      packageName: null,
      permissions: [],
      hasAccessibilityService: false,
      nestedApks: [],
      dexCount: 0,
    };
  }

  // Find End of Central Directory (PK\x05\x06 = 0x06054b50) from the end
  const minEocdOffset = Math.max(0, bytes.byteLength - 65557);
  let eocdOffset = -1;
  for (let i = bytes.byteLength - 22; i >= minEocdOffset; i--) {
    if (view.getUint32(i, true) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }

  if (eocdOffset < 0) {
    return {
      isValidZip: false,
      hasManifest: false,
      packageName: null,
      permissions: [],
      hasAccessibilityService: false,
      nestedApks: [],
      dexCount: 0,
    };
  }

  const cdEntries = view.getUint16(eocdOffset + 10, true);
  const cdOffset = view.getUint32(eocdOffset + 16, true);
  const nameDecoder = new TextDecoder('utf-8');

  let pos = cdOffset;
  let dexCount = 0;
  const nestedApks: string[] = [];
  let manifestEntry: {
    method: number;
    csize: number;
    usize: number;
    lhoff: number;
  } | null = null;

  const maxEntries = Math.min(cdEntries, 15000);
  for (let i = 0; i < maxEntries; i++) {
    if (pos + 46 > bytes.byteLength) break;
    if (view.getUint32(pos, true) !== 0x02014b50) break;

    const method = view.getUint16(pos + 10, true);
    const csize = view.getUint32(pos + 20, true);
    const usize = view.getUint32(pos + 24, true);
    const nlen = view.getUint16(pos + 28, true);
    const elen = view.getUint16(pos + 30, true);
    const clen = view.getUint16(pos + 32, true);
    const lhoff = view.getUint32(pos + 42, true);

    if (pos + 46 + nlen > bytes.byteLength) break;
    const name = nameDecoder.decode(bytes.subarray(pos + 46, pos + 46 + nlen));

    if (name === 'AndroidManifest.xml') {
      manifestEntry = { method, csize, usize, lhoff };
    } else if (/^classes\d*\.dex$/i.test(name)) {
      dexCount++;
    } else if (name.toLowerCase().endsWith('.apk')) {
      nestedApks.push(name);
    }

    pos += 46 + nlen + elen + clen;
  }

  if (!manifestEntry) {
    return {
      isValidZip: true,
      hasManifest: false,
      packageName: null,
      permissions: [],
      hasAccessibilityService: false,
      nestedApks,
      dexCount,
    };
  }

  let manifestBytes: Uint8Array | null = null;
  const { method, csize, usize, lhoff } = manifestEntry;
  if (
    lhoff + 30 <= bytes.byteLength &&
    view.getUint32(lhoff, true) === 0x04034b50 &&
    csize > 0 &&
    csize <= 512 * 1024 &&
    usize > 0 &&
    usize <= 2 * 1024 * 1024
  ) {
    const localNameLen = view.getUint16(lhoff + 26, true);
    const localExtraLen = view.getUint16(lhoff + 28, true);
    const dataStart = lhoff + 30 + localNameLen + localExtraLen;
    if (dataStart + csize <= bytes.byteLength) {
      const rawSlice = bytes.subarray(dataStart, dataStart + csize);
      if (method === 0) {
        manifestBytes = rawSlice;
      } else if (method === 8) {
        manifestBytes = await inflateRawBytes(rawSlice, 2 * 1024 * 1024);
      }
    }
  }

  if (!manifestBytes) {
    return {
      isValidZip: true,
      hasManifest: true,
      packageName: null,
      permissions: [],
      hasAccessibilityService: false,
      nestedApks,
      dexCount,
    };
  }

  const parsed = parseAxmlManifestStrings(manifestBytes);
  return {
    isValidZip: true,
    hasManifest: true,
    packageName: parsed.packageName,
    permissions: parsed.permissions,
    hasAccessibilityService: parsed.hasAccessibilityService,
    nestedApks,
    dexCount,
  };
}
