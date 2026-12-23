import type { Rect, Size } from '../types/geometry';

const CARD_FRAME = {
  widthFraction: 0.78,
  aspectRatio: 88 / 63,
  maxHeightFraction: 0.64,
} as const;

const COLLECTOR_BOX = {
  leftFraction: 0.03,
  bottomFraction: 0.025,
  widthFraction: 0.56,
  heightFraction: 0.13,
} as const;

const TITLE_BOX = {
  leftFraction: 0.05,
  topFraction: 0.035,
  widthFraction: 0.78,
  heightFraction: 0.095,
} as const;

export const PREVIEW_ASPECT = 4 / 3;

export const CARD_SCALES = [1, 1.15, 0.85] as const;

export const CROP_PADDING = 0.12;

const MIN_CROP_WIDTH = 96;
const MIN_CROP_HEIGHT = 40;

export function cardFrameRect(container: Size): Rect {
  const maxWidth = container.width * CARD_FRAME.widthFraction;
  const height = Math.round(
    Math.min(
      container.height * CARD_FRAME.maxHeightFraction,
      maxWidth * CARD_FRAME.aspectRatio,
    ),
  );
  const width = Math.round(height / CARD_FRAME.aspectRatio);

  return {
    x: Math.round((container.width - width) / 2),
    y: Math.round((container.height - height) / 2),
    width,
    height,
  };
}

export function collectorBoxRect(frame: Rect): Rect {
  const width = Math.round(frame.width * COLLECTOR_BOX.widthFraction);
  const height = Math.round(frame.height * COLLECTOR_BOX.heightFraction);

  return {
    x: Math.round(frame.x + frame.width * COLLECTOR_BOX.leftFraction),
    y: Math.round(
      frame.y +
        frame.height *
          (1 - COLLECTOR_BOX.bottomFraction - COLLECTOR_BOX.heightFraction),
    ),
    width,
    height,
  };
}

export function titleBoxRect(frame: Rect): Rect {
  return {
    x: Math.round(frame.x + frame.width * TITLE_BOX.leftFraction),
    y: Math.round(frame.y + frame.height * TITLE_BOX.topFraction),
    width: Math.round(frame.width * TITLE_BOX.widthFraction),
    height: Math.round(frame.height * TITLE_BOX.heightFraction),
  };
}

export function titleBandRect(container: Size): Rect {
  const frame = cardFrameRect(container);
  const center = { x: container.width / 2, y: container.height / 2 };
  const boxes = CARD_SCALES.map((scale) =>
    scaleRectAbout(titleBoxRect(frame), center, scale),
  );

  const left = Math.min(...boxes.map((box) => box.x));
  const top = Math.min(...boxes.map((box) => box.y));
  const right = Math.max(...boxes.map((box) => box.x + box.width));
  const bottom = Math.max(...boxes.map((box) => box.y + box.height));
  const band = expandRect(
    { x: left, y: top, width: right - left, height: bottom - top },
    0.04,
  );

  return clampRect(band, container);
}

export interface CoverMapping {
  scale: number;
  offsetX: number;
  offsetY: number;
}

export function coverMapping(viewport: Size, photo: Size): CoverMapping {
  if (
    !isPositive(viewport.width) ||
    !isPositive(viewport.height) ||
    !isPositive(photo.width) ||
    !isPositive(photo.height)
  ) {
    return { scale: 1, offsetX: 0, offsetY: 0 };
  }

  const scale = Math.max(
    viewport.width / photo.width,
    viewport.height / photo.height,
  );

  return {
    scale,
    offsetX: (viewport.width - photo.width * scale) / 2,
    offsetY: (viewport.height - photo.height * scale) / 2,
  };
}

export function viewRectToPhotoRect(
  rect: Rect,
  viewport: Size,
  photo: Size,
): Rect {
  const mapping = coverMapping(viewport, photo);

  return clampRect(
    {
      x: (rect.x - mapping.offsetX) / mapping.scale,
      y: (rect.y - mapping.offsetY) / mapping.scale,
      width: rect.width / mapping.scale,
      height: rect.height / mapping.scale,
    },
    photo,
  );
}

export type ShotVariantId = 'base' | 'closer' | 'farther' | 'contrast' | 'wide';

export interface ShotVariant {
  id: ShotVariantId;
  cardScale: number;
  enhanced: boolean;
  rect: Rect;
}

export function buildShotVariants(viewport: Size, photo: Size): ShotVariant[] {
  const frame = cardFrameRect(viewport);
  const center = { x: viewport.width / 2, y: viewport.height / 2 };
  const variants: ShotVariant[] = [];

  for (const cardScale of CARD_SCALES) {
    const box = scaleRectAbout(collectorBoxRect(frame), center, cardScale);
    const padded = expandRect(box, CROP_PADDING);
    const rect = viewRectToPhotoRect(padded, viewport, photo);

    if (!isUsableCrop(rect)) {
      continue;
    }

    variants.push({
      id: cardScale === 1 ? 'base' : cardScale > 1 ? 'closer' : 'farther',
      cardScale,
      enhanced: false,
      rect,
    });
  }

  const base = variants[0];
  if (base) {
    variants.push({ ...base, id: 'contrast', enhanced: true });
  }

  const wide = clampRect(
    {
      x: 0,
      y: photo.height * 0.5,
      width: photo.width * 0.85,
      height: photo.height * 0.5,
    },
    photo,
  );

  if (isUsableCrop(wide)) {
    variants.push({ id: 'wide', cardScale: 0, enhanced: false, rect: wide });
  }

  return variants;
}

function isPositive(value: number): boolean {
  return Number.isFinite(value) && value > 0;
}

function isUsableCrop(rect: Rect): boolean {
  return rect.width >= MIN_CROP_WIDTH && rect.height >= MIN_CROP_HEIGHT;
}

function scaleRectAbout(
  rect: Rect,
  origin: { x: number; y: number },
  scale: number,
): Rect {
  return {
    x: origin.x + (rect.x - origin.x) * scale,
    y: origin.y + (rect.y - origin.y) * scale,
    width: rect.width * scale,
    height: rect.height * scale,
  };
}

function expandRect(rect: Rect, padding: number): Rect {
  const padX = rect.width * padding;
  const padY = rect.height * padding;

  return {
    x: rect.x - padX,
    y: rect.y - padY,
    width: rect.width + padX * 2,
    height: rect.height + padY * 2,
  };
}

export function clampRect(rect: Rect, bounds: Size): Rect {
  const x = Math.max(0, Math.min(bounds.width, Math.round(rect.x)));
  const y = Math.max(0, Math.min(bounds.height, Math.round(rect.y)));
  const right = Math.max(
    x,
    Math.min(bounds.width, Math.round(rect.x + rect.width)),
  );
  const bottom = Math.max(
    y,
    Math.min(bounds.height, Math.round(rect.y + rect.height)),
  );

  return { x, y, width: right - x, height: bottom - y };
}
