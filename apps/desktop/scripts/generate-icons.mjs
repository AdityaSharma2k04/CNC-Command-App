import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { deflateSync } from 'node:zlib';

const __dirname = dirname(fileURLToPath(import.meta.url));
const buildDir = resolve(__dirname, '..', 'build');
mkdirSync(buildDir, { recursive: true });

// Precompute CRC-32 lookup table
const CRC_TABLE = new Uint32Array(256);
for (let i = 0; i < 256; i += 1) {
  let c = i;
  for (let k = 0; k < 8; k += 1) {
    c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  }
  CRC_TABLE[i] = c >>> 0;
}

function crc32(buf) {
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i += 1) {
    crc = CRC_TABLE[(crc ^ buf[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const typeBuf = Buffer.from(type, 'ascii');
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(data.length, 0);
  const crcInput = Buffer.concat([typeBuf, data]);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(crcInput), 0);
  return Buffer.concat([lenBuf, typeBuf, data, crcBuf]);
}

function createPngBuffer(size = 256) {
  const raw = Buffer.alloc(size * (1 + size * 4));
  const bg = [0x15, 0x15, 0x15, 0xff];
  const card = [0x1c, 0x1c, 0x1c, 0xff];
  const border = [0x33, 0x33, 0x33, 0xff];
  const accent = [0xff, 0x66, 0x00, 0xff];
  const cyan = [0x22, 0xd3, 0xee, 0xff];

  const cx = size / 2;
  const cy = size / 2;

  for (let y = 0; y < size; y += 1) {
    const rowOffset = y * (1 + size * 4);
    raw[rowOffset] = 0; // filter byte: None
    for (let x = 0; x < size; x += 1) {
      let color = bg;

      // Inner terminal panel
      const inPanel = x >= 16 && x < size - 16 && y >= 16 && y < size - 16;
      const onBorder =
        inPanel && (x < 22 || x >= size - 22 || y < 22 || y >= size - 22);

      // L-shaped orange corner brackets
      const bracketLen = 46;
      const bracketThick = 10;
      const inOuterBox = x >= 16 && x < size - 16 && y >= 16 && y < size - 16;
      const nearTop = y < 16 + bracketThick;
      const nearBottom = y >= size - 16 - bracketThick;
      const nearLeft = x < 16 + bracketThick;
      const nearRight = x >= size - 16 - bracketThick;
      const topOrBottomBracket =
        (nearTop || nearBottom) &&
        (x < 16 + bracketLen || x >= size - 16 - bracketLen);
      const leftOrRightBracket =
        (nearLeft || nearRight) &&
        (y < 16 + bracketLen || y >= size - 16 - bracketLen);

      // Stylized CNC spindle crosshair + diamond toolpath emblem
      const dx = Math.abs(x - cx);
      const dy = Math.abs(y - cy);
      const manhattan = dx + dy;
      const onDiamond = manhattan >= 52 && manhattan <= 68;
      const inCore = dx <= 16 && dy <= 16;
      const onCrosshair =
        (dx <= 4 && dy >= 28 && dy <= 88) ||
        (dy <= 4 && dx >= 28 && dx <= 88);

      if (inPanel) color = card;
      if (onBorder) color = border;
      if (onCrosshair) color = cyan;
      if (onDiamond || inCore) color = accent;
      if (inOuterBox && (topOrBottomBracket || leftOrRightBracket)) {
        color = accent;
      }

      const px = rowOffset + 1 + x * 4;
      raw[px] = color[0];
      raw[px + 1] = color[1];
      raw[px + 2] = color[2];
      raw[px + 3] = color[3];
    }
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // color type RGBA
  ihdr[10] = 0; // compression
  ihdr[11] = 0; // filter
  ihdr[12] = 0; // interlace

  const idat = deflateSync(raw, { level: 9 });
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

  return Buffer.concat([
    signature,
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', idat),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

function createIcoFromPng(pngBuf) {
  // ICONDIR (6 bytes) + ICONDIRENTRY (16 bytes) + embedded PNG payload
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0); // reserved
  header.writeUInt16LE(1, 2); // type 1 = ICO
  header.writeUInt16LE(1, 4); // count = 1 image

  const entry = Buffer.alloc(16);
  entry[0] = 0; // width 0 means 256px
  entry[1] = 0; // height 0 means 256px
  entry[2] = 0; // palette count
  entry[3] = 0; // reserved
  entry.writeUInt16LE(1, 4); // color planes
  entry.writeUInt16LE(32, 6); // bits per pixel
  entry.writeUInt32LE(pngBuf.length, 8); // byte size
  entry.writeUInt32LE(22, 12); // offset after header + entry

  return Buffer.concat([header, entry, pngBuf]);
}

const png = createPngBuffer(256);
const ico = createIcoFromPng(png);

const pngPath = resolve(buildDir, 'icon.png');
const icoPath = resolve(buildDir, 'icon.ico');
writeFileSync(pngPath, png);
writeFileSync(icoPath, ico);

console.log(`Generated ${pngPath} (${png.length} bytes)`);
console.log(`Generated ${icoPath} (${ico.length} bytes)`);
