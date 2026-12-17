import {
  ImageManipulator,
  SaveFormat,
  type ImageRef,
} from 'expo-image-manipulator';
import { Images } from 'react-native-nitro-image';
import type { Rect, Size } from '../types/geometry';
import {
  blurScore,
  enhanceRawImage,
  lumaOf,
  type PixelFormat,
  type RawImageData,
} from './ocrPreprocess';

/**
 * Camada de I/O de imagem: decodifica a foto uma vez, recorta cada variante e,
 * quando pedido, aplica realce de contraste nos pixels crus (nitro-image).
 *
 * - JPEG 0.70 (e não PNG): o PNG gasta 5–10× mais tempo de encode sem ganho
 *   nenhum para o OCR; 0.92 era só custo extra de encode, o ML Kit não se
 *   importa com o artefato.
 * - `maxWidth` no decode: nunca carregamos 12 MP na memória; 2600 px mantém os
 *   caracteres do rodapé acima do mínimo do ML Kit.
 */

export const MAX_DECODE_WIDTH = 2600;
export const CROP_QUALITY = 0.7;

export interface LoadedPhoto {
  image: ImageRef;
  size: Size;
}

export interface SavedCrop {
  uri: string;
  width: number;
  height: number;
}

export async function loadPhoto(photoUri: string): Promise<LoadedPhoto> {
  const image = await ImageManipulator.manipulate(photoUri, {
    maxWidth: MAX_DECODE_WIDTH,
  }).renderAsync();

  return { image, size: { width: image.width, height: image.height } };
}

export async function saveCrop(
  image: ImageRef,
  rect: Rect,
): Promise<SavedCrop> {
  const cropped = await ImageManipulator.manipulate(image)
    .crop({
      originX: rect.x,
      originY: rect.y,
      width: rect.width,
      height: rect.height,
    })
    .renderAsync();

  const saved = await cropped.saveAsync({
    format: SaveFormat.JPEG,
    compress: CROP_QUALITY,
  });

  return { uri: saved.uri, width: saved.width, height: saved.height };
}

/**
 * Realce (cinza + contraste + unsharp) a partir do **recorte já salvo**.
 *
 * Trabalhar sobre o recorte (≈1.000×300) em vez da foto de 12 MP evita um
 * segundo pico de memória no Android — e é o único ponto do fluxo que precisa
 * de pixels crus. Devolve `null` quando o formato de pixel não é reconhecido.
 */
export async function saveEnhancedCrop(
  cropUri: string,
): Promise<SavedCrop | null> {
  const raw = await readRawImage(cropUri);

  if (!raw) {
    return null;
  }

  const enhanced = enhanceRawImage(raw);

  const image = Images.loadFromRawPixelData({
    buffer: enhanced.buffer as ArrayBuffer,
    width: raw.width,
    height: raw.height,
    pixelFormat: raw.pixelFormat,
  });

  const path = await image.saveToTemporaryFileAsync('jpg', 70);

  return {
    uri: toFileUrl(path),
    width: raw.width,
    height: raw.height,
  };
}

/**
 * Nitidez do recorte (variância do laplaciano), usada para decidir a
 * recaptura automática. Recebe o arquivo do recorte, não a foto inteira.
 */
export async function measureBlurFromFile(
  cropUri: string,
): Promise<number | null> {
  const raw = await readRawImage(cropUri);

  if (!raw) {
    return null;
  }

  return blurScore(lumaOf(raw), raw.width, raw.height);
}

async function readRawImage(uri: string): Promise<RawImageData | null> {
  const image = await Images.loadFromFileAsync(toFilePath(uri));
  const raw = await image.toRawPixelDataAsync();

  if (!isSupportedPixelFormat(raw.pixelFormat)) {
    return null;
  }

  return {
    data: new Uint8Array(raw.buffer),
    width: raw.width,
    height: raw.height,
    pixelFormat: raw.pixelFormat,
  };
}

const SUPPORTED_PIXEL_FORMATS: readonly PixelFormat[] = [
  'RGBA',
  'BGRA',
  'ARGB',
  'ABGR',
  'RGBX',
  'BGRX',
  'XRGB',
  'XBGR',
  'RGB',
  'BGR',
];

function isSupportedPixelFormat(format: string): format is PixelFormat {
  return (SUPPORTED_PIXEL_FORMATS as readonly string[]).includes(format);
}

/** `Images.*` usa caminho de arquivo; o ML Kit precisa de URL `file://`. */
export function toFilePath(uri: string): string {
  return uri.startsWith('file://') ? uri.slice('file://'.length) : uri;
}

export function toFileUrl(path: string): string {
  return path.startsWith('file://') ? path : `file://${path}`;
}
