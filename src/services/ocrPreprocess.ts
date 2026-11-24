/**
 * Pré-processamento de imagem para OCR, puro (sem I/O) e testável no node.
 *
 * O ML Kit já normaliza a imagem internamente, então a transformação que
 * ajuda é a que aumenta o contraste entre glifo e fundo — típico em rodapés
 * cinzas, cartas foil e fotos com reflexo. Não binarizamos: caracteres de
 * ~30px com antialiasing perdem traço fino num threshold duro.
 */

export type PixelFormat =
  | 'RGBA'
  | 'BGRA'
  | 'ARGB'
  | 'ABGR'
  | 'RGBX'
  | 'BGRX'
  | 'XRGB'
  | 'XBGR'
  | 'RGB'
  | 'BGR';

export interface RawImageData {
  data: Uint8Array;
  width: number;
  height: number;
  pixelFormat: PixelFormat;
}

interface ChannelLayout {
  r: number;
  g: number;
  b: number;
  a: number | null;
  bytesPerPixel: number;
}

const LAYOUTS: Record<PixelFormat, ChannelLayout> = {
  RGBA: { r: 0, g: 1, b: 2, a: 3, bytesPerPixel: 4 },
  BGRA: { r: 2, g: 1, b: 0, a: 3, bytesPerPixel: 4 },
  ARGB: { r: 1, g: 2, b: 3, a: 0, bytesPerPixel: 4 },
  ABGR: { r: 3, g: 2, b: 1, a: 0, bytesPerPixel: 4 },
  RGBX: { r: 0, g: 1, b: 2, a: null, bytesPerPixel: 4 },
  BGRX: { r: 2, g: 1, b: 0, a: null, bytesPerPixel: 4 },
  XRGB: { r: 1, g: 2, b: 3, a: null, bytesPerPixel: 4 },
  XBGR: { r: 3, g: 2, b: 1, a: null, bytesPerPixel: 4 },
  RGB: { r: 0, g: 1, b: 2, a: null, bytesPerPixel: 3 },
  BGR: { r: 2, g: 1, b: 0, a: null, bytesPerPixel: 3 },
};

/** Luminância (Rec. 601) de cada pixel, em um buffer do tamanho da imagem. */
export function lumaOf(image: RawImageData): Uint8Array {
  const layout = LAYOUTS[image.pixelFormat];
  const { data, width, height } = image;
  const pixels = width * height;
  const out = new Uint8Array(pixels);
  const step = layout.bytesPerPixel;

  for (let index = 0; index < pixels; index += 1) {
    const offset = index * step;
    const r = data[offset + layout.r];
    const g = data[offset + layout.g];
    const b = data[offset + layout.b];
    out[index] = (r * 299 + g * 587 + b * 114) / 1000;
  }

  return out;
}

/**
 * Estica o histograma entre dois percentis: o que estava em `lowPct` vira 0 e
 * o que estava em `highPct` vira 255. Percentil (e não min/max) para ignorar
 * pixels isolados de ruído e brilho especular.
 */
export function percentileStretch(
  gray: Uint8Array,
  lowPct = 0.02,
  highPct = 0.98,
): Uint8Array {
  if (gray.length === 0) {
    return gray;
  }

  const histogram = new Uint32Array(256);
  for (let index = 0; index < gray.length; index += 1) {
    histogram[gray[index]] += 1;
  }

  const lowCount = Math.floor(gray.length * lowPct);
  const highCount = Math.floor(gray.length * highPct);

  let cumulative = 0;
  let low = 0;
  let high = 255;

  for (let value = 0; value < 256; value += 1) {
    cumulative += histogram[value];
    if (cumulative > lowCount) {
      low = value;
      break;
    }
  }

  cumulative = 0;
  for (let value = 0; value < 256; value += 1) {
    cumulative += histogram[value];
    if (cumulative >= highCount) {
      high = value;
      break;
    }
  }

  const span = high - low;

  if (span <= 8) {
    // Faixa dinâmica pequena demais: esticar amplificaria só ruído.
    return gray;
  }

  const out = new Uint8Array(gray.length);
  const scale = 255 / span;

  for (let index = 0; index < gray.length; index += 1) {
    const stretched = (gray[index] - low) * scale;
    out[index] = stretched <= 0 ? 0 : stretched >= 255 ? 255 : stretched;
  }

  return out;
}

/** Realce de bordas (unsharp mask) com blur de caixa 3×3 separável. */
export function unsharpMask(
  gray: Uint8Array,
  width: number,
  height: number,
  amount = 0.5,
): Uint8Array {
  if (width < 3 || height < 3 || amount <= 0) {
    return gray;
  }

  const blurred = boxBlur3(gray, width, height);
  const out = new Uint8Array(gray.length);

  for (let index = 0; index < gray.length; index += 1) {
    const sharpened = gray[index] + amount * (gray[index] - blurred[index]);
    out[index] = sharpened <= 0 ? 0 : sharpened >= 255 ? 255 : sharpened;
  }

  return out;
}

function boxBlur3(gray: Uint8Array, width: number, height: number): Uint8Array {
  const horizontal = new Uint8Array(gray.length);

  for (let y = 0; y < height; y += 1) {
    const row = y * width;

    for (let x = 0; x < width; x += 1) {
      const left = gray[row + Math.max(0, x - 1)];
      const center = gray[row + x];
      const right = gray[row + Math.min(width - 1, x + 1)];
      horizontal[row + x] = (left + center + right) / 3;
    }
  }

  const out = new Uint8Array(gray.length);

  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const up = horizontal[Math.max(0, y - 1) * width + x];
      const center = horizontal[y * width + x];
      const down = horizontal[Math.min(height - 1, y + 1) * width + x];
      out[y * width + x] = (up + center + down) / 3;
    }
  }

  return out;
}

/**
 * Variância do laplaciano: quão definidas são as bordas do recorte. Queda
 * muito quando a foto tremeu; é o sinal usado para uma recaptura automática.
 */
export function blurScore(
  gray: Uint8Array,
  width: number,
  height: number,
): number {
  if (width < 3 || height < 3) {
    return 0;
  }

  let sum = 0;
  let sumSquares = 0;
  let count = 0;

  for (let y = 1; y < height - 1; y += 1) {
    for (let x = 1; x < width - 1; x += 1) {
      const index = y * width + x;
      const laplacian =
        4 * gray[index] -
        gray[index - 1] -
        gray[index + 1] -
        gray[index - width] -
        gray[index + width];

      sum += laplacian;
      sumSquares += laplacian * laplacian;
      count += 1;
    }
  }

  if (count === 0) {
    return 0;
  }

  const mean = sum / count;
  return sumSquares / count - mean * mean;
}

/** Abaixo disso a foto provavelmente tremeu (valores observados: 5–40 borrado, 100+ nítido). */
export const BLUR_RECOMMENDED_MIN = 40;
/** Abaixo disso vale gastar uma recaptura automática. */
export const BLUR_RETAKE_BELOW = 25;

/**
 * Versão realçada do recorte, no **mesmo** formato de pixel da entrada, para
 * poder ser reencodada sem conversão. Grava o cinza realçado em todos os
 * canais de cor e força alpha opaco.
 */
export function enhanceRawImage(image: RawImageData): Uint8Array {
  const layout = LAYOUTS[image.pixelFormat];
  const gray = lumaOf(image);
  const stretched = percentileStretch(gray);
  const sharpened = unsharpMask(stretched, image.width, image.height);
  const out = new Uint8Array(image.data);
  const step = layout.bytesPerPixel;

  for (let index = 0; index < sharpened.length; index += 1) {
    const offset = index * step;
    const value = sharpened[index];

    out[offset + layout.r] = value;
    out[offset + layout.g] = value;
    out[offset + layout.b] = value;

    if (layout.a !== null) {
      out[offset + layout.a] = 255;
    }
  }

  return out;
}
