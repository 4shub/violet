import type { MemoryFile } from '../shared/memory';

interface Bounds {
  x: number;
  y: number;
  width: number;
  height: number;
}

interface Tile {
  file: MemoryFile;
  bounds: Bounds;
}

export function memoryTiles(files: MemoryFile[]): Tile[] {
  const weighted = files
    .map((file) => ({ file, weight: Math.max(1, file.bytes) }))
    .sort((a, b) => b.weight - a.weight || a.file.path.localeCompare(b.file.path));
  const tiles: Tile[] = [];

  function split(
    { start, end, total }: { start: number; end: number; total: number },
    bounds: Bounds,
  ) {
    const first = weighted[start];
    if (!first) return;
    if (end - start === 1) {
      tiles.push({ file: first.file, bounds });
      return;
    }

    let middle = start + 1;
    let leftTotal = first.weight;
    while (middle < end - 1) {
      const nextTotal = leftTotal + (weighted[middle]?.weight ?? 0);
      if (Math.abs(nextTotal - total / 2) > Math.abs(leftTotal - total / 2)) break;
      leftTotal = nextTotal;
      middle += 1;
    }

    const ratio = leftTotal / total;
    const firstHalf = { start, end: middle, total: leftTotal };
    const secondHalf = { start: middle, end, total: total - leftTotal };
    const { x, y, width, height } = bounds;
    if (width >= height) {
      const leftWidth = width * ratio;
      split(firstHalf, { x, y, width: leftWidth, height });
      split(secondHalf, {
        x: x + leftWidth,
        y,
        width: width - leftWidth,
        height,
      });
    } else {
      const topHeight = height * ratio;
      split(firstHalf, { x, y, width, height: topHeight });
      split(secondHalf, {
        x,
        y: y + topHeight,
        width,
        height: height - topHeight,
      });
    }
  }

  if (weighted.length) {
    // Work at the map's aspect ratio, then normalize for percentage positioning.
    split(
      {
        start: 0,
        end: weighted.length,
        total: weighted.reduce((total, item) => total + item.weight, 0),
      },
      {
        x: 0,
        y: 0,
        width: 100,
        height: 54,
      },
    );
  }
  return tiles.map(({ file, bounds: { x, y, width, height } }) => ({
    file,
    bounds: { x, y: y / 0.54, width, height: height / 0.54 },
  }));
}
