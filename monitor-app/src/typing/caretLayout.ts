export type CaretStyle = 'underline' | 'bar' | 'block';

export interface CharBox {
  x: number;
  y: number;
  w: number;
  h: number;
  bottom: number;
  top: number;
}

export interface CaretMetrics {
  width: string;
  height: string;
  transform: string;
}

export interface PaceMetrics {
  height: string;
  transform: string;
}

export function computeNextScrollTop(
  idx: number,
  box: CharBox,
  currentScrollTop: number,
  clientHeight: number
): number {
  if (idx === 0) return 0;
  if (box.bottom > currentScrollTop + clientHeight - 22) {
    return box.bottom - clientHeight + 22;
  }
  if (box.top < currentScrollTop) {
    return Math.max(0, box.top);
  }
  return currentScrollTop;
}

export function computeCaretTransform(box: CharBox, style: CaretStyle): CaretMetrics {
  if (style === 'bar') {
    return {
      width: '2.5px',
      height: `${Math.max(14, box.h - 4)}px`,
      transform: `translate3d(${box.x}px,${box.y + 2}px,0)`
    };
  }
  if (style === 'block') {
    return {
      width: `${Math.max(8, box.w)}px`,
      height: `${Math.max(16, box.h - 2)}px`,
      transform: `translate3d(${box.x}px,${box.y + 1}px,0)`
    };
  }
  return {
    width: `${Math.max(5, box.w - 2)}px`,
    height: '3px',
    transform: `translate3d(${box.x + 1}px,${box.bottom - 3}px,0)`
  };
}

export function computePaceTransform(
  entries: readonly (CharBox | undefined)[] | null | undefined,
  paceIdx: number | null,
  isPaused: boolean,
  maxLen: number
): PaceMetrics | null {
  if (
    paceIdx === null ||
    paceIdx < 0 ||
    isPaused ||
    maxLen <= 0 ||
    !entries ||
    entries.length === 0
  ) {
    return null;
  }
  const clampedIdx = Math.min(Math.max(0, maxLen - 1), paceIdx);
  const box = entries[clampedIdx];
  if (!box) return null;
  return {
    height: `${Math.max(14, box.h - 4)}px`,
    transform: `translate3d(${box.x}px,${box.y + 2}px,0)`
  };
}
