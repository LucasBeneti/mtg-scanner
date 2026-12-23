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
 * Enhancement (grayscale + contrast + unsharp) from the **already saved crop**.
 *
 * Working on the crop (≈1,000×300) instead of the 12 MP photo avoids a second
 * memory peak on Android — and it is the only point in the flow that needs raw
 * pixels. Returns `null` when the pixel format is not recognized.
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
 * Crop sharpness (Laplacian variance), used to decide automatic recapture.
 * Receives the crop file, not the whole photo.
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

/** `Images.*` uses a file path; ML Kit needs a `file://` URL. */
export function toFilePath(uri: string): string {
  return uri.startsWith('file://') ? uri.slice('file://'.length) : uri;
}

export function toFileUrl(path: string): string {
  return path.startsWith('file://') ? path : `file://${path}`;
}
