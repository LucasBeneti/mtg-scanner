import type { Rect, Size } from '../types/geometry';

/**
 * Geometria do scanner em um só lugar: moldura da carta, janela do rodapé,
 * mapeamento view → foto e a escada de recortes usada pelo OCR.
 *
 * Este módulo é puro (só importa tipos) para poder ser testado no node.
 */

const CARD_FRAME = {
  /** Largura da moldura como fração da largura do container */
  widthFraction: 0.78,
  /** Proporção real de uma carta de Magic (63mm x 88mm) */
  aspectRatio: 88 / 63,
  /** Limite máximo da altura da carta em relação à altura do container */
  maxHeightFraction: 0.64,
} as const;

const COLLECTOR_BOX = {
  /** Percentuais da sub-caixa em relação à moldura da carta */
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

/**
 * O preview da câmera preenche a tela (`resizeMode='cover'`) com um stream
 * 4:3 — a mesma proporção da foto. É essa premissa que permite mapear o guia
 * desenhado na tela para a foto. Vision-camera não expõe o tamanho do stream,
 * então a premissa é verificada pelo overlay do painel de debug.
 */
export const PREVIEW_ASPECT = 4 / 3;

/** Escala da carta em relação ao guia que a escada de recortes tenta cobrir. */
export const CARD_SCALES = [1, 1.15, 0.85] as const;

/** Margem aplicada em volta da janela do rodapé, como fração da janela. */
export const CROP_PADDING = 0.12;

/** Abaixo disso o recorte não compensa o custo do OCR. */
const MIN_CROP_WIDTH = 96;
const MIN_CROP_HEIGHT = 40;

/**
 * Moldura da carta em coordenadas da view, sempre centralizada e com a
 * proporção real de uma carta (nunca distorce o guia).
 */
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

/**
 * Sub-caixa do rodapé (SET • NÚMERO) em coordenadas da view. É a mesma região
 * usada como guia, como ponto de foco e como base dos recortes de OCR.
 */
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

/** Faixa do título (nome + custo de mana) em coordenadas da view. */
export function titleBoxRect(frame: Rect): Rect {
  return {
    x: Math.round(frame.x + frame.width * TITLE_BOX.leftFraction),
    y: Math.round(frame.y + frame.height * TITLE_BOX.topFraction),
    width: Math.round(frame.width * TITLE_BOX.widthFraction),
    height: Math.round(frame.height * TITLE_BOX.heightFraction),
  };
}

/**
 * Recorte único do título: união da faixa do título nas mesmas escalas da
 * escada do rodapé (±15 %) — um OCR só cobre carta no guia, maior ou menor.
 */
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
  /** Pixels da view por pixel da foto. */
  scale: number;
  /** Deslocamento (negativo) em pixels da view do canto superior esquerdo da foto. */
  offsetX: number;
  offsetY: number;
}

/**
 * Mapeamento de um preview `cover` (preenche a tela, cortando as sobras) para
 * a foto: `viewX = photoX * scale + offsetX`.
 */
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

/** Converte um retângulo da view para pixels da foto (limitado à foto). */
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
  /** Escala da carta em relação ao guia (1 = carta encaixada na moldura). */
  cardScale: number;
  /** Precisa de realce de contraste antes do OCR. */
  enhanced: boolean;
  /** Região a recortar, em pixels da foto. */
  rect: Rect;
}

/**
 * Escada de recortes, em ordem de tentativa.
 *
 * Todas as variantes derivam do **mesmo** retângulo que desenha a caixa
 * amarela do guia: o recorte usa exatamente a região que o usuário foi
 * instruído a preencher. As variantes de escala cobrem o erro humano mais
 * comum (carta um pouco mais perto ou mais longe que a moldura). O recorte
 * amplo é a última rede de segurança para carta pequena, quando nenhuma das
 * escalas acerta o rodapé.
 */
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
