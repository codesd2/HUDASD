import type { CSSProperties } from 'react';
import type { ImageFocalPoint } from '../types';

export const DEFAULT_FOCAL_POINT: ImageFocalPoint = { x: 50, y: 50, zoom: 1 };

export function normalizeFocalPoint(fp?: Partial<ImageFocalPoint> | null): ImageFocalPoint {
  const x =
    typeof fp?.x === 'number' && Number.isFinite(fp.x)
      ? Math.max(0, Math.min(100, Math.round(fp.x)))
      : 50;
  const y =
    typeof fp?.y === 'number' && Number.isFinite(fp.y)
      ? Math.max(0, Math.min(100, Math.round(fp.y)))
      : 50;
  const rawZoom = typeof fp?.zoom === 'number' && Number.isFinite(fp.zoom) ? fp.zoom : 1;
  const zoom = Math.max(1, Math.min(2.4, Math.round(rawZoom * 100) / 100));
  return { x, y, zoom };
}

export function getImageFocalStyle(fp?: Partial<ImageFocalPoint> | null): CSSProperties {
  const { x, y, zoom = 1 } = normalizeFocalPoint(fp);
  return {
    objectPosition: `${x}% ${y}%`,
    ...(zoom > 1
      ? {
          transform: `scale(${zoom})`,
          transformOrigin: `${x}% ${y}%`,
        }
      : {}),
  };
}
