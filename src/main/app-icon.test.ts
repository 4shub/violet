import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { inflateSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';

const icnsPath = resolve(__dirname, '../../assets/app-icon/violet.icns');
const pngSignature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

function parseIcnsEntries(data: Buffer): Map<string, Buffer> {
  expect(data.subarray(0, 4).toString('ascii')).toBe('icns');
  const entries = new Map<string, Buffer>();
  let offset = 8;
  while (offset + 8 <= data.length) {
    const type = data.subarray(offset, offset + 4).toString('ascii');
    const size = data.readUInt32BE(offset + 4);
    expect(size).toBeGreaterThanOrEqual(8);
    entries.set(type, data.subarray(offset + 8, offset + size));
    offset += size;
  }
  return entries;
}

function decodePngRgba(png: Buffer): { width: number; height: number; rgba: Uint8Array } {
  expect(png.subarray(0, 8).equals(pngSignature)).toBe(true);
  let width = 0;
  let height = 0;
  let bitDepth = 0;
  let colorType = 0;
  const idatChunks: Buffer[] = [];
  let offset = 8;

  while (offset + 12 <= png.length) {
    const length = png.readUInt32BE(offset);
    const type = png.subarray(offset + 4, offset + 8).toString('ascii');
    const chunkData = png.subarray(offset + 8, offset + 8 + length);
    offset += 12 + length;

    if (type === 'IHDR') {
      width = chunkData.readUInt32BE(0);
      height = chunkData.readUInt32BE(4);
      bitDepth = chunkData[8] ?? 0;
      colorType = chunkData[9] ?? 0;
    } else if (type === 'IDAT') {
      idatChunks.push(chunkData);
    } else if (type === 'IEND') {
      break;
    }
  }

  expect(bitDepth).toBe(8);
  expect(colorType).toBe(6);

  const raw = inflateSync(Buffer.concat(idatChunks));
  const bpp = 4;
  const stride = width * bpp;
  const rgba = new Uint8Array(height * stride);

  for (let y = 0; y < height; y++) {
    const rowStart = y * (stride + 1);
    const filter = raw[rowStart] ?? 0;
    const outRow = y * stride;

    for (let i = 0; i < stride; i++) {
      const a = i >= bpp ? (rgba[outRow + i - bpp] ?? 0) : 0;
      const b = y > 0 ? (rgba[outRow - stride + i] ?? 0) : 0;
      const c = y > 0 && i >= bpp ? (rgba[outRow - stride + i - bpp] ?? 0) : 0;
      const x = raw[rowStart + 1 + i] ?? 0;

      let value = x;
      if (filter === 1) {
        value = (x + a) & 0xff;
      } else if (filter === 2) {
        value = (x + b) & 0xff;
      } else if (filter === 3) {
        value = (x + ((a + b) >> 1)) & 0xff;
      } else if (filter === 4) {
        const p = a + b - c;
        const pa = Math.abs(p - a);
        const pb = Math.abs(p - b);
        const pc = Math.abs(p - c);
        const predictor = pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
        value = (x + predictor) & 0xff;
      }
      rgba[outRow + i] = value;
    }
  }

  return { width, height, rgba };
}

describe('macOS app icon', () => {
  it('uses the standard 824x824 icon body inside a 1024x1024 canvas', async () => {
    const entries = parseIcnsEntries(await readFile(icnsPath));
    for (const type of ['ic07', 'ic08', 'ic09', 'ic10', 'ic11', 'ic12', 'ic13', 'ic14']) {
      expect(entries.has(type)).toBe(true);
    }

    const ic10 = entries.get('ic10');
    expect(ic10).toBeDefined();
    const { width, height, rgba } = decodePngRgba(ic10!);
    expect({ width, height }).toEqual({ width: 1024, height: 1024 });

    let minX = width;
    let maxX = -1;
    let minY = height;
    let maxY = -1;

    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const alpha = rgba[(y * width + x) * 4 + 3] ?? 0;
        if (alpha >= 128) {
          if (x < minX) minX = x;
          if (x > maxX) maxX = x;
          if (y < minY) minY = y;
          if (y > maxY) maxY = y;
        }
      }
    }

    expect({
      x: minX,
      y: minY,
      width: maxX - minX + 1,
      height: maxY - minY + 1,
    }).toEqual({
      x: 100,
      y: 100,
      width: 824,
      height: 824,
    });

    // Outer corners must remain transparent padding.
    const corners: readonly [number, number][] = [
      [0, 0],
      [width - 1, 0],
      [0, height - 1],
      [width - 1, height - 1],
    ];
    for (const [x, y] of corners) {
      expect(rgba[(y * width + x) * 4 + 3]).toBe(0);
    }
  });
});
