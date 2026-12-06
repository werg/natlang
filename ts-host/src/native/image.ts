/**
 * First-class binary `Image` values and inline image intangibles in the natlang runtime.
 *
 * Just like Neuralese values appear inline as native state parts inside conversation text and code-expressed variable
 * listings, `Image` values carry a compact private-use sentinel (`\uE004nzi1_<id>\uE005`) in conversation text that
 * `encodeMessages` / `textToParts` expands into OpenAI-compatible `{ type: 'image_url', image_url: { url } }` parts
 * at the exact position, while remaining ordinary typed binary data structures (`bytes`, `mimeType`, `width`, `height`,
 * `byteLength`) in JS/TS `eval` across both Node (`node:vm`) and Browser realms.
 */
import { digest } from './hash.js';
import { decisionInputError, requireDataProperties, requirePlainRecordPrototype } from './value-shape.js';

export const IMAGE_SENTINEL_OPEN = '\uE004';
export const IMAGE_SENTINEL_CLOSE = '\uE005';
export const IMAGE_ID_PATTERN = /^nzi1_[a-z2-7]{52}$/;
const IMAGE_SENTINEL_GLOBAL = /\uE004(nzi1_[a-z2-7]{52})\uE005/g;
const IMAGE_SENTINEL_EXACT = /^\uE004(nzi1_[a-z2-7]{52})\uE005$/;

/** Effective display width charged to one image sentinel in scope/cutoff preview budgets. */
export const IMAGE_SENTINEL_DISPLAY_CHARS = 16;

/** Cross-realm brand symbol so `node:vm` and host realms recognize `NatlangImage` without prototype mismatch. */
const IMAGE_BRAND: unique symbol = Symbol.for('natlang.image') as never;

const BASE32 = 'abcdefghijklmnopqrstuvwxyz234567';
function encodeBase32(bytes: Uint8Array): string {
  let out = '', bits = 0, value = 0;
  for (const byte of bytes) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      out += BASE32[(value >>> (bits - 5)) & 31]!;
      bits -= 5;
    }
  }
  if (bits > 0) out += BASE32[(value << (5 - bits)) & 31]!;
  return out;
}

/** Pure-JS base64 encoder (zero Node-only dependencies; works identically in Node and Browser). */
export function bytesToBase64(bytes: Uint8Array): string {
  const maybeBuffer = (globalThis as { Buffer?: { from(data: Uint8Array): { toString(encoding: string): string } } }).Buffer;
  if (maybeBuffer && typeof maybeBuffer.from === 'function') {
    return maybeBuffer.from(bytes).toString('base64');
  }
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  let out = '';
  const len = bytes.length;
  for (let i = 0; i < len; i += 3) {
    const b0 = bytes[i]!;
    const b1 = i + 1 < len ? bytes[i + 1]! : 0;
    const b2 = i + 2 < len ? bytes[i + 2]! : 0;
    const triplet = (b0 << 16) | (b1 << 8) | b2;
    out += alphabet[(triplet >>> 18) & 63]! +
      alphabet[(triplet >>> 12) & 63]! +
      (i + 1 < len ? alphabet[(triplet >>> 6) & 63]! : '=') +
      (i + 2 < len ? alphabet[triplet & 63]! : '=');
  }
  return out;
}

/** Sniffed image container metadata from raw header bytes. */
export type SniffedImageHeader = {
  mimeType: string;
  width?: number;
  height?: number;
};

const readU16BE = (b: Uint8Array, o: number): number => ((b[o]! << 8) | b[o + 1]!) >>> 0;
const readU16LE = (b: Uint8Array, o: number): number => (b[o]! | (b[o + 1]! << 8)) >>> 0;
const readU32BE = (b: Uint8Array, o: number): number =>
  (((b[o]! << 24) | (b[o + 1]! << 16) | (b[o + 2]! << 8) | b[o + 3]!) >>> 0);

/**
 * Pure-JS header MIME & dimension sniffer for PNG, JPEG, GIF, and WebP.
 * Zero native dependencies; works identically in Node and Browser.
 */
export function sniffImageHeader(bytes: Uint8Array): SniffedImageHeader | undefined {
  const len = bytes.length;
  if (len < 2) return undefined;

  // PNG: 89 50 4E 47 0D 0A 1A 0A, IHDR width/height at offsets 16..23 (big-endian u32)
  if (len >= 8 &&
      bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4E && bytes[3] === 0x47 &&
      bytes[4] === 0x0D && bytes[5] === 0x0A && bytes[6] === 0x1A && bytes[7] === 0x0A) {
    if (len >= 24 && bytes[12] === 0x49 && bytes[13] === 0x48 && bytes[14] === 0x44 && bytes[15] === 0x52) {
      const width = readU32BE(bytes, 16), height = readU32BE(bytes, 20);
      if (width > 0 && height > 0) return { mimeType: 'image/png', width, height };
    }
    return { mimeType: 'image/png' };
  }

  // GIF: 'GIF87a' or 'GIF89a', logical screen width/height at 6..9 (little-endian u16)
  if (len >= 6 &&
      bytes[0] === 0x47 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x38 &&
      (bytes[4] === 0x37 || bytes[4] === 0x39) && bytes[5] === 0x61) {
    if (len >= 10) {
      const width = readU16LE(bytes, 6), height = readU16LE(bytes, 8);
      if (width > 0 && height > 0) return { mimeType: 'image/gif', width, height };
    }
    return { mimeType: 'image/gif' };
  }

  // WebP: 'RIFF' .... 'WEBP' followed by VP8 / VP8L / VP8X chunk
  if (len >= 12 &&
      bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46 &&
      bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50) {
    if (len >= 16) {
      const c0 = bytes[12], c1 = bytes[13], c2 = bytes[14], c3 = bytes[15];
      // VP8X (extended): canvas width-1 at 24..26 (24-bit LE), height-1 at 27..29 (24-bit LE)
      if (c0 === 0x56 && c1 === 0x50 && c2 === 0x38 && c3 === 0x58 && len >= 30) {
        const width = (bytes[24]! | (bytes[25]! << 8) | (bytes[26]! << 16)) + 1;
        const height = (bytes[27]! | (bytes[28]! << 8) | (bytes[29]! << 16)) + 1;
        return { mimeType: 'image/webp', width, height };
      }
      // VP8L (lossless): signature 0x2F at 20, packed 14-bit width-1 and 14-bit height-1 at 21..24
      if (c0 === 0x56 && c1 === 0x50 && c2 === 0x38 && c3 === 0x4C && len >= 25 && bytes[20] === 0x2F) {
        const b0 = bytes[21]!, b1 = bytes[22]!, b2 = bytes[23]!, b3 = bytes[24]!;
        const width = (b0 | ((b1 & 0x3F) << 8)) + 1;
        const height = (((b1 & 0xC0) >> 6) | (b2 << 2) | ((b3 & 0x0F) << 10)) + 1;
        return { mimeType: 'image/webp', width, height };
      }
      // VP8  (lossy): frame tag at 20..22, keyframe start code 9D 01 2A at 23..25, u16 LE dims at 26..29
      if (c0 === 0x56 && c1 === 0x50 && c2 === 0x38 && c3 === 0x20 && len >= 30 &&
          bytes[23] === 0x9D && bytes[24] === 0x01 && bytes[25] === 0x2A) {
        const width = readU16LE(bytes, 26) & 0x3FFF;
        const height = readU16LE(bytes, 28) & 0x3FFF;
        if (width > 0 && height > 0) return { mimeType: 'image/webp', width, height };
      }
    }
    return { mimeType: 'image/webp' };
  }

  // JPEG: SOI (FF D8) followed by marker segments; SOF0..SOF15 (except DHT C4, JPG C8, DAC CC)
  if (bytes[0] === 0xFF && bytes[1] === 0xD8) {
    let offset = 2;
    while (offset + 1 < len) {
      if (bytes[offset] !== 0xFF) { offset++; continue; }
      while (offset < len && bytes[offset] === 0xFF) offset++;
      if (offset >= len) break;
      const marker = bytes[offset++]!;
      // Standalone markers without payload length
      if (marker === 0x00 || marker === 0x01 || (marker >= 0xD0 && marker <= 0xD8)) continue;
      if (marker === 0xD9 || marker === 0xDA) break; // EOI or SOS
      if (offset + 2 > len) break;
      const segmentLength = readU16BE(bytes, offset);
      if (segmentLength < 2 || offset + segmentLength > len) break;
      const isSof = marker >= 0xC0 && marker <= 0xCF && marker !== 0xC4 && marker !== 0xC8 && marker !== 0xCC;
      if (isSof && segmentLength >= 7 && offset + 7 <= len) {
        const height = readU16BE(bytes, offset + 3);
        const width = readU16BE(bytes, offset + 5);
        if (width > 0 && height > 0) return { mimeType: 'image/jpeg', width, height };
      }
      offset += segmentLength;
    }
    return { mimeType: 'image/jpeg' };
  }

  return undefined;
}

/** Portable reference/wire shape of an image value (accepted by `isImageValue` / `asImageValue` across realms). */
export type PortableImageShape = {
  readonly $image: {
    readonly mimeType?: string;
    readonly bytes: Uint8Array;
    readonly width?: number;
    readonly height?: number;
    readonly id?: string;
  };
};

/** OpenAI-compatible multimodal image content part. */
export type ImageUrlContentPart = {
  type: 'image_url';
  image_url: { url: string; detail?: 'auto' | 'low' | 'high' };
};

export function isImageUrlPart(value: unknown): value is ImageUrlContentPart {
  if (!value || typeof value !== 'object') return false;
  const part = value as { type?: unknown; image_url?: unknown };
  if (part.type !== 'image_url' || !part.image_url || typeof part.image_url !== 'object') return false;
  const img = part.image_url as { url?: unknown; detail?: unknown };
  return typeof img.url === 'string' && img.url.length > 0 &&
    (img.detail === undefined || img.detail === 'auto' || img.detail === 'low' || img.detail === 'high');
}

/** Whether `value` is a `Uint8Array` (or cross-realm `Uint8Array` / `Buffer`). */
function isUint8ArrayLike(value: unknown): value is Uint8Array {
  if (value instanceof Uint8Array) return true;
  if (!ArrayBuffer.isView(value)) return false;
  const tag = Object.prototype.toString.call(value);
  return tag === '[object Uint8Array]' || tag === '[object Uint8ClampedArray]';
}

/** Copy any cross-realm `Uint8Array` / `ArrayBuffer` into a host-realm `Uint8Array`. */
function toHostUint8Array(data: Uint8Array | ArrayBuffer): Uint8Array {
  if (isUint8ArrayLike(data)) {
    const out = new Uint8Array(data.byteLength);
    out.set(new Uint8Array(data.buffer, data.byteOffset, data.byteLength));
    return out;
  }
  if (data instanceof ArrayBuffer || Object.prototype.toString.call(data) === '[object ArrayBuffer]') {
    const out = new Uint8Array(data.byteLength);
    out.set(new Uint8Array(data));
    return out;
  }
  throw new TypeError('image bytes must be a Uint8Array or ArrayBuffer');
}

/** Content-addressed ID (`nzi1_<52 base32 chars>`) from MIME type and raw image bytes. */
export function computeImageId(mimeType: string, bytes: Uint8Array): string {
  const prefix = new TextEncoder().encode(`natlang.image/1\0${mimeType}\0`);
  const combined = new Uint8Array(prefix.byteLength + bytes.byteLength);
  combined.set(prefix, 0);
  combined.set(bytes, prefix.byteLength);
  return `nzi1_${encodeBase32(digest(combined))}`;
}

export function isImageId(value: unknown): value is string {
  return typeof value === 'string' && IMAGE_ID_PATTERN.test(value);
}

/** Format byte size compactly (e.g. `412 B`, `14.2 KB`, `1.4 MB`). */
function formatBytes(byteLength: number): string {
  if (byteLength < 1024) return `${byteLength} B`;
  if (byteLength < 1024 * 1024) return `${(byteLength / 1024).toFixed(1)} KB`;
  return `${(byteLength / (1024 * 1024)).toFixed(2)} MB`;
}

/** Weak cache of RFC 2397 data URLs so frozen `NatlangImage` instances never mutate themselves. */
const DATA_URL_CACHE = new WeakMap<NatlangImage, string>();

/**
 * First-class binary `Image` value.
 *
 * Exposes direct JS fields (`bytes`, `mimeType`, `width`, `height`, `byteLength`, `id`, `toDataUrl()`)
 * plus a portable `$image` metadata view, and crosses `node:vm` realm boundaries cleanly via `Symbol.for('natlang.image')`.
 */
export class NatlangImage {
  readonly id: string;
  readonly mimeType: string;
  readonly bytes: Uint8Array;
  readonly width: number | undefined;
  readonly height: number | undefined;
  readonly byteLength: number;
  declare readonly $image: Readonly<{
    readonly id: string;
    readonly mimeType: string;
    readonly bytes: Uint8Array;
    readonly width?: number;
    readonly height?: number;
    readonly byteLength: number;
  }>;

  constructor(options: { bytes: Uint8Array | ArrayBuffer; mimeType?: string; width?: number; height?: number; id?: string }) {
    const hostBytes = toHostUint8Array(options.bytes);
    if (hostBytes.byteLength === 0) throw new RangeError('image bytes must not be empty');
    const sniffed = sniffImageHeader(hostBytes);
    const mimeType = (options.mimeType ?? sniffed?.mimeType ?? '').trim().toLowerCase();
    if (!mimeType || !mimeType.startsWith('image/')) {
      throw new TypeError(options.mimeType
        ? `invalid image MIME type ${JSON.stringify(options.mimeType)}; expected "image/..."`
        : 'cannot determine image MIME type from header bytes; pass an explicit mimeType (e.g. "image/png")');
    }
    const width = options.width !== undefined ? options.width : sniffed?.width;
    const height = options.height !== undefined ? options.height : sniffed?.height;
    if (width !== undefined && (!Number.isInteger(width) || width < 1))
      throw new RangeError(`invalid image width: ${width}`);
    if (height !== undefined && (!Number.isInteger(height) || height < 1))
      throw new RangeError(`invalid image height: ${height}`);
    const id = options.id && isImageId(options.id) ? options.id : computeImageId(mimeType, hostBytes);

    this.id = id;
    this.mimeType = mimeType;
    this.bytes = hostBytes;
    this.width = width;
    this.height = height;
    this.byteLength = hostBytes.byteLength;

    const imageMeta = Object.freeze({
      id,
      mimeType,
      bytes: hostBytes,
      byteLength: hostBytes.byteLength,
      ...(width !== undefined ? { width } : {}),
      ...(height !== undefined ? { height } : {}),
    });
    Object.defineProperty(this, '$image', { value: imageMeta, enumerable: false, configurable: false, writable: false });
    Object.defineProperty(this, IMAGE_BRAND, { value: true, enumerable: false, configurable: false, writable: false });
    Object.freeze(this);
  }

  get [Symbol.toStringTag](): string { return 'NatlangImage'; }

  /** Construct a `NatlangImage` from raw bytes, sniffing MIME type and dimensions from headers when omitted. */
  static fromBytes(bytes: Uint8Array | ArrayBuffer, mimeType?: string): NatlangImage {
    return new NatlangImage({ bytes, mimeType });
  }

  /** Encode as an RFC 2397 data URL (`data:<mimeType>;base64,...`) for OpenAI-compatible `image_url` parts. */
  toDataUrl(): string {
    let url = DATA_URL_CACHE.get(this);
    if (url === undefined) {
      url = `data:${this.mimeType};base64,${bytesToBase64(this.bytes)}`;
      DATA_URL_CACHE.set(this, url);
    }
    return url;
  }

  toString(): string {
    return imageDisplayText(this);
  }
}

export type ImageValue = NatlangImage;

/** Construct a `NatlangImage` from raw bytes (sniffs PNG/JPEG/GIF/WebP MIME type and dimensions automatically). */
export function imageFromBytes(bytes: Uint8Array | ArrayBuffer, mimeType?: string): NatlangImage {
  return NatlangImage.fromBytes(bytes, mimeType);
}

/**
 * Whether `value` is a first-class `Image` value (host `NatlangImage`, cross-realm branded `NatlangImage`,
 * or portable `{ $image: { bytes, mimeType?, width?, height?, id? } }` shape).
 */
export function isImageValue(value: unknown): value is NatlangImage | PortableImageShape {
  if (!value || typeof value !== 'object') return false;
  if (value instanceof NatlangImage) return true;
  if ((value as Record<symbol, unknown>)[IMAGE_BRAND] === true) return true;
  if (!Array.isArray(value) && '$image' in value) {
    const keys = Object.keys(value);
    if (keys.length === 1 && keys[0] === '$image') {
      const inner = (value as { $image?: unknown }).$image;
      if (inner && typeof inner === 'object' && isUint8ArrayLike((inner as { bytes?: unknown }).bytes)) {
        const mime = (inner as { mimeType?: unknown }).mimeType;
        return mime === undefined || (typeof mime === 'string' && mime.trim().toLowerCase().startsWith('image/'));
      }
    }
  }
  return false;
}

/** Preserve the constructor's known metadata while refusing evidence a portable image payload would omit. */
export function requireCompleteImageValue(value: NatlangImage | PortableImageShape, label: string): void {
  const branded = value instanceof NatlangImage || Object.getOwnPropertyDescriptor(value, IMAGE_BRAND)?.value === true;
  if (branded) requireDataProperties(value, label,
    ['id', 'mimeType', 'bytes', 'width', 'height', 'byteLength', '$image', IMAGE_BRAND], ['$image', IMAGE_BRAND]);
  else {
    requirePlainRecordPrototype(value, label);
    requireDataProperties(value, label, ['$image']);
  }
  const body: unknown = Object.getOwnPropertyDescriptor(value, '$image')?.value;
  if (!body || typeof body !== 'object') throw decisionInputError(label, 'has no complete image payload metadata');
  requirePlainRecordPrototype(body, label);
  requireDataProperties(body, label, ['id', 'mimeType', 'bytes', 'width', 'height', 'byteLength']);
}

/** Normalize any `NatlangImage` (including cross-realm VM instances or `{ $image: ... }`) into a host `NatlangImage`. */
export function asImageValue(value: unknown): NatlangImage {
  if (value instanceof NatlangImage) return value;
  if (value && typeof value === 'object' && (value as Record<symbol, unknown>)[IMAGE_BRAND] === true) {
    const img = value as { bytes: Uint8Array; mimeType: string; width?: number; height?: number; id?: string };
    return new NatlangImage({ bytes: img.bytes, mimeType: img.mimeType, width: img.width, height: img.height, id: img.id });
  }
  if (isImageValue(value)) {
    const inner = (value as PortableImageShape).$image;
    return new NatlangImage({ bytes: inner.bytes, mimeType: inner.mimeType, width: inner.width, height: inner.height, id: inner.id });
  }
  throw new TypeError('expected an Image value');
}

/** Compact JSON-safe metadata snapshot for traces/dumps (never dumps raw binary bytes). */
export function imageMetadataDump(value: NatlangImage | PortableImageShape): Record<string, unknown> {
  const img = asImageValue(value);
  return {
    $image: {
      id: img.id,
      mimeType: img.mimeType,
      byteLength: img.byteLength,
      ...(img.width !== undefined ? { width: img.width } : {}),
      ...(img.height !== undefined ? { height: img.height } : {}),
    },
  };
}

/**
 * Crisp one-line plain-text summary of an image, used in `console.log`, `JSON.stringify` inside `eval`,
 * `NATLANG_INLINE_IMAGES=0` opt-out, and text-only model fallbacks.
 */
export function imageDisplayText(value: NatlangImage | PortableImageShape, reason?: string): string {
  const img = asImageValue(value);
  const dims = img.width !== undefined && img.height !== undefined ? ` ${img.width}x${img.height}` : '';
  const size = formatBytes(img.byteLength);
  const note = reason ?? 'visible to you where it was shown, access .bytes/.width/.height in eval';
  return `[Image ${img.mimeType}${dims} (${size}): binary image value; ${note}]`;
}

/** Opt-out `NATLANG_INLINE_IMAGES=0` disables inline `image_url` parts and renders plain text summaries instead. */
export function inlineImagesEnabled(): boolean {
  return (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env?.NATLANG_INLINE_IMAGES !== '0';
}

/** Opt-out `NATLANG_RAW_IMAGE_DISPLAY=1` disables crisp image summary sanitization in eval `console.log`/`JSON.stringify`. */
export function rawImageDisplayEnabled(): boolean {
  return (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env?.NATLANG_RAW_IMAGE_DISPLAY === '1';
}

/**
 * Per-session / per-runtime registry mapping compact image IDs (`nzi1_...`) to `NatlangImage` values
 * so conversation text carries only compact sentinels (`\uE004nzi1_...\uE005`) instead of megabytes of base64.
 */
export class ImageRegistry {
  private readonly entries = new Map<string, NatlangImage>();
  constructor(private readonly maxEntries = 512) {}

  register(value: NatlangImage | PortableImageShape): NatlangImage {
    const img = asImageValue(value);
    if (this.entries.has(img.id)) {
      // Refresh LRU recency.
      this.entries.delete(img.id);
    } else if (this.maxEntries > 0 && this.entries.size >= this.maxEntries) {
      const oldest = this.entries.keys().next().value;
      if (oldest !== undefined) this.entries.delete(oldest);
    }
    this.entries.set(img.id, img);
    return img;
  }

  get(id: string): NatlangImage | undefined {
    return this.entries.get(id);
  }

  has(id: string): boolean {
    return this.entries.has(id);
  }

  clear(): void {
    this.entries.clear();
  }

  get size(): number {
    return this.entries.size;
  }
}

/** Shared bounded fallback registry for standalone `renderValue` / `encodeMessages` calls without an explicit session registry. */
export const defaultImageRegistry = new ImageRegistry(512);

/** Register `image` in `registry` (and the default fallback registry) and return its compact inline sentinel. */
export function imageSentinel(value: NatlangImage | PortableImageShape, registry?: ImageRegistry): string {
  const img = defaultImageRegistry.register(value);
  registry?.register(img);
  return `${IMAGE_SENTINEL_OPEN}${img.id}${IMAGE_SENTINEL_CLOSE}`;
}

/** Look up an image by ID in an optional session registry, falling back to `defaultImageRegistry`. */
export function lookupImage(id: string, registry?: ImageRegistry): NatlangImage | undefined {
  return registry?.get(id) ?? defaultImageRegistry.get(id);
}

export const hasImageSentinel = (text: string): boolean => text.includes(IMAGE_SENTINEL_OPEN) && /(?:\uE004nzi1_[a-z2-7]{52}\uE005)/.test(text);

export function imageSentinelIds(text: string): string[] {
  if (!text.includes(IMAGE_SENTINEL_OPEN)) return [];
  return [...text.matchAll(IMAGE_SENTINEL_GLOBAL)].map(match => match[1]!);
}

export function soleImageSentinel(text: string): string | undefined {
  return IMAGE_SENTINEL_EXACT.exec(text)?.[1];
}

/** Replace every image sentinel in `text` with its crisp plain-text summary (for `NATLANG_INLINE_IMAGES=0` or text-only fallbacks). */
export function replaceImageSentinelsWithText(text: string, options: { images?: ImageRegistry; fallbackReason?: string; jsonEscape?: boolean } = {}): string {
  if (!text.includes(IMAGE_SENTINEL_OPEN)) return text;
  return text.replace(IMAGE_SENTINEL_GLOBAL, (_whole, id: string) => {
    const img = lookupImage(id, options.images);
    const summary = img ? imageDisplayText(img, options.fallbackReason) : `[Image ${id}: binary image data unavailable]`;
    return options.jsonEscape ? JSON.stringify(summary).slice(1, -1) : summary;
  });
}

/** Whether a model driver accepts inline OpenAI-compatible `image_url` content parts. */
export const supportsImages = (driver: unknown): boolean => {
  if (!driver || (typeof driver !== 'function' && typeof driver !== 'object')) return false;
  const record = driver as { images?: unknown; supportsImages?: unknown };
  return record.images === true || record.supportsImages === true;
};
