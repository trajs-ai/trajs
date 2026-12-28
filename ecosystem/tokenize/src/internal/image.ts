import { Predicate, Result } from "effect";
import { Base64 } from "effect/encoding";

export interface ImageSize {
  readonly width: number;
  readonly height: number;
}

const pngSignature = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

const jpegFrameMarkers = new Set([
  0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf,
]);

const jpegSize = (view: DataView): ImageSize | undefined => {
  let at = 2;

  while (at + 3 < view.byteLength && view.getUint8(at) === 0xff) {
    const marker = view.getUint8(at + 1);

    // Padding and standalone markers have no segment length.
    if (marker === 0xff || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd9)) {
      at += marker === 0xff ? 1 : 2;

      continue;
    }

    const length = view.getUint16(at + 2);

    if (marker === 0xda || length < 2) return undefined;

    if (jpegFrameMarkers.has(marker)) {
      if (length < 7 || at + 9 > view.byteLength) return undefined;

      return { width: view.getUint16(at + 7), height: view.getUint16(at + 5) };
    }

    at += 2 + length;
  }

  return undefined;
};

const dimensions = (bytes: Uint8Array): ImageSize | undefined => {
  if (bytes.length < 10) return undefined;

  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);

  const ascii = (at: number, length: number) =>
    String.fromCharCode(...bytes.subarray(at, at + length));

  if (view.getUint16(0) === 0xffd8) return jpegSize(view);

  if (ascii(0, 3) === "GIF")
    return { width: view.getUint16(6, true), height: view.getUint16(8, true) };

  if (bytes.length >= 24 && pngSignature.every((byte, at) => bytes[at] === byte)) {
    return { width: view.getUint32(16), height: view.getUint32(20) };
  }

  if (bytes.length < 25 || ascii(0, 4) !== "RIFF" || ascii(8, 4) !== "WEBP") return undefined;

  const uint24 = (at: number) => view.getUint16(at, true) | (view.getUint8(at + 2) << 16);

  switch (ascii(12, 4)) {
    case "VP8L": {
      const sizes = view.getUint32(21, true);

      return { width: (sizes & 0x3fff) + 1, height: ((sizes >> 14) & 0x3fff) + 1 };
    }

    case "VP8X":
      if (bytes.length < 30) return undefined;

      return { width: uint24(24) + 1, height: uint24(27) + 1 };
    case "VP8 ":
      if (bytes.length < 30 || ascii(23, 3) !== "\x9d\x01\x2a") return undefined;

      return {
        width: view.getUint16(26, true) & 0x3fff,
        height: view.getUint16(28, true) & 0x3fff,
      };
  }
};

const readBytes = (data: string | Uint8Array | URL): Uint8Array | undefined => {
  if (data instanceof URL) return undefined;

  if (!Predicate.isString(data)) return data;

  if (data.startsWith("data:")) {
    const separator = data.indexOf(",");

    if (separator < 0 || !data.slice(0, separator).endsWith(";base64")) return undefined;

    data = data.slice(separator + 1);
  }

  return Base64.decode(data).pipe(Result.getOrUndefined);
};

export const imageSize = (data: string | Uint8Array | URL): ImageSize | undefined => {
  const bytes = readBytes(data);

  if (bytes === undefined) return undefined;

  const size = dimensions(bytes);

  return size && size.width > 0 && size.height > 0 ? size : undefined;
};
