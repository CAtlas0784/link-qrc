// ตัวสร้าง QR Code (ISO/IEC 18004) โหมด byte รุ่น 1-40 ไม่พึ่งไลบรารีภายนอก
// encodeQr(text, level, minVersion) คืน { size, modules, version, level, mask }
// modules[y][x] เป็น true เมื่อช่องนั้นเป็นสีเข้ม

export const LEVELS = {
  L: { bits: 1, ecc: [7, 10, 15, 20, 26, 18, 20, 24, 30, 18, 20, 24, 26, 30, 22, 24, 28, 30, 28, 28, 28, 28, 30, 30, 26, 28, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30],
    blocks: [1, 1, 1, 1, 1, 2, 2, 2, 2, 4, 4, 4, 4, 4, 6, 6, 6, 6, 7, 8, 8, 9, 9, 10, 12, 12, 12, 13, 14, 15, 16, 17, 18, 19, 19, 20, 21, 22, 24, 25] },
  M: { bits: 0, ecc: [10, 16, 26, 18, 24, 16, 18, 22, 22, 26, 30, 22, 22, 24, 24, 28, 28, 26, 26, 26, 26, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28],
    blocks: [1, 1, 1, 2, 2, 4, 4, 4, 5, 5, 5, 8, 9, 9, 10, 10, 11, 13, 14, 16, 17, 17, 18, 20, 21, 23, 25, 26, 28, 29, 31, 33, 35, 37, 38, 40, 43, 45, 47, 49] },
  Q: { bits: 3, ecc: [13, 22, 18, 26, 18, 24, 18, 22, 20, 24, 28, 26, 24, 20, 30, 24, 28, 28, 26, 30, 28, 30, 30, 30, 30, 28, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30],
    blocks: [1, 1, 2, 2, 4, 4, 6, 6, 8, 8, 8, 10, 12, 16, 12, 17, 16, 18, 21, 20, 23, 23, 25, 27, 29, 34, 34, 35, 38, 40, 43, 45, 48, 51, 53, 56, 59, 62, 65, 68] },
  H: { bits: 2, ecc: [17, 28, 22, 16, 22, 28, 26, 26, 24, 28, 24, 28, 22, 24, 24, 30, 28, 28, 26, 28, 30, 24, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30],
    blocks: [1, 1, 2, 4, 4, 4, 5, 6, 8, 8, 11, 11, 16, 16, 18, 16, 19, 21, 25, 25, 25, 34, 30, 32, 35, 37, 40, 42, 45, 48, 51, 54, 57, 60, 63, 66, 70, 74, 77, 81] },
};

const FALLBACK = { H: 'Q', Q: 'M', M: 'L', L: null };

// จำนวนบิตที่ใช้ได้ทั้งหมดหลังหักลวดลายบังคับของแต่ละรุ่น
export function rawBits(version) {
  let bits = (16 * version + 128) * version + 64;
  if (version >= 2) {
    const align = Math.floor(version / 7) + 2;
    bits -= (25 * align - 10) * align - 55;
    if (version >= 7) bits -= 36;
  }
  return bits;
}

function dataCodewords(version, level) {
  const { ecc, blocks } = LEVELS[level];
  return Math.floor(rawBits(version) / 8) - ecc[version - 1] * blocks[version - 1];
}

// ข้อความที่ไม่ใช่อังกฤษล้วนต้องติดป้าย UTF-8 (ECI 26) ไว้หน้าเนื้อหา
// ไม่อย่างนั้นเครื่องสแกนบางตัวเดาภาษาผิด อ่านภาษาไทยออกมาเป็นภาษาอื่น
const UTF8_LABEL = [[0b0111, 4], [26, 8]];
const labelFor = (bytes) => (bytes.some((byte) => byte > 127) ? UTF8_LABEL : []);

// ตัวเลขยาวๆ ท้ายข้อความเก็บแบบตัวเลข ใช้ที่น้อยกว่าแบบปกติกว่าครึ่ง
function splitContent(text) {
  const [digits] = text.match(/\d{20,}$/) ?? [''];
  return { bytes: new TextEncoder().encode(text.slice(0, text.length - digits.length)), digits };
}

const byteCountBits = (version) => (version < 10 ? 8 : 16);
const digitCountBits = (version) => (version < 10 ? 10 : version < 27 ? 12 : 14);

function bitLength({ bytes, digits }, version) {
  let bits = labelFor(bytes).reduce((sum, [, length]) => sum + length, 0);
  if (bytes.length || !digits) bits += 4 + byteCountBits(version) + bytes.length * 8;
  if (digits) bits += 4 + digitCountBits(version) + Math.floor(digits.length / 3) * 10 + [0, 4, 7][digits.length % 3];
  return bits;
}

function pickVersion(content, level, minVersion) {
  for (let version = minVersion; version <= 40; version++) {
    if (bitLength(content, version) <= dataCodewords(version, level) * 8) return version;
  }
  return null;
}

// จำนวนตัวเลขมากที่สุดที่ต่อท้ายข้อความยาว prefixLength ไบต์ได้ใน QR รุ่นนี้
export function digitRoom(prefixLength, version, level) {
  const left = dataCodewords(version, level) * 8 - (8 + byteCountBits(version) + digitCountBits(version) + prefixLength * 8);
  const rest = left % 10;
  return Math.floor(left / 10) * 3 + (rest >= 7 ? 2 : rest >= 4 ? 1 : 0);
}

function multiply(a, b) {
  let result = 0;
  for (let i = 7; i >= 0; i--) {
    result = (result << 1) ^ ((result >>> 7) * 0x11d);
    result ^= ((b >>> i) & 1) * a;
  }
  return result;
}

function generator(degree) {
  const poly = new Array(degree).fill(0);
  poly[degree - 1] = 1;
  let root = 1;
  for (let i = 0; i < degree; i++) {
    for (let j = 0; j < degree; j++) {
      poly[j] = multiply(poly[j], root) ^ (poly[j + 1] ?? 0);
    }
    root = multiply(root, 2);
  }
  return poly;
}

function remainder(data, divisor) {
  const result = new Array(divisor.length).fill(0);
  for (const byte of data) {
    const factor = byte ^ result.shift();
    result.push(0);
    divisor.forEach((coef, i) => { result[i] ^= multiply(coef, factor); });
  }
  return result;
}

function packData({ bytes, digits }, version, level) {
  const bits = [];
  const push = (value, length) => {
    for (let i = length - 1; i >= 0; i--) bits.push((value >>> i) & 1);
  };
  const capacity = dataCodewords(version, level) * 8;
  for (const [value, length] of labelFor(bytes)) push(value, length);
  if (bytes.length || !digits) {
    push(0b0100, 4);
    push(bytes.length, byteCountBits(version));
    for (const byte of bytes) push(byte, 8);
  }
  if (digits) {
    push(0b0001, 4);
    push(digits.length, digitCountBits(version));
    for (const group of digits.match(/\d{1,3}/g)) push(Number(group), [0, 4, 7, 10][group.length]);
  }
  push(0, Math.min(4, capacity - bits.length));
  push(0, (8 - (bits.length % 8)) % 8);
  for (let pad = 0xec; bits.length < capacity; pad ^= 0xec ^ 0x11) push(pad, 8);

  const data = [];
  for (let i = 0; i < bits.length; i += 8) {
    data.push(bits.slice(i, i + 8).reduce((acc, bit) => (acc << 1) | bit, 0));
  }
  return data;
}

// แบ่งบล็อก เติมรหัสแก้ข้อผิดพลาด แล้วสลับลำดับตามมาตรฐาน
function interleave(data, version, level) {
  const blockCount = LEVELS[level].blocks[version - 1];
  const eccLength = LEVELS[level].ecc[version - 1];
  const total = Math.floor(rawBits(version) / 8);
  const shortBlocks = blockCount - (total % blockCount);
  const shortLength = Math.floor(total / blockCount) - eccLength;
  const divisor = generator(eccLength);

  const blocks = [];
  let offset = 0;
  for (let i = 0; i < blockCount; i++) {
    const length = shortLength + (i < shortBlocks ? 0 : 1);
    const chunk = data.slice(offset, offset + length);
    offset += length;
    blocks.push({ chunk, ecc: remainder(chunk, divisor) });
  }

  const result = [];
  for (let i = 0; i <= shortLength; i++) {
    for (const { chunk } of blocks) if (i < chunk.length) result.push(chunk[i]);
  }
  for (let i = 0; i < eccLength; i++) {
    for (const { ecc } of blocks) result.push(ecc[i]);
  }
  return result;
}

export function alignmentPositions(version) {
  if (version === 1) return [];
  const count = Math.floor(version / 7) + 2;
  const step = version === 32 ? 26 : Math.ceil((version * 4 + 4) / (count * 2 - 2)) * 2;
  const positions = [6];
  for (let pos = version * 4 + 10; positions.length < count; pos -= step) positions.splice(1, 0, pos);
  return positions;
}

export const MASKS = [
  (x, y) => (x + y) % 2 === 0,
  (x, y) => y % 2 === 0,
  (x, y) => x % 3 === 0,
  (x, y) => (x + y) % 3 === 0,
  (x, y) => (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0,
  (x, y) => ((x * y) % 2) + ((x * y) % 3) === 0,
  (x, y) => (((x * y) % 2) + ((x * y) % 3)) % 2 === 0,
  (x, y) => (((x + y) % 2) + ((x * y) % 3)) % 2 === 0,
];

export function makeGrid(version) {
  const size = version * 4 + 17;
  const modules = Array.from({ length: size }, () => new Array(size).fill(false));
  const reserved = Array.from({ length: size }, () => new Array(size).fill(false));
  const set = (x, y, dark) => {
    modules[y][x] = dark;
    reserved[y][x] = true;
  };

  for (let i = 0; i < size; i++) {
    set(6, i, i % 2 === 0);
    set(i, 6, i % 2 === 0);
  }

  for (const [cx, cy] of [[3, 3], [size - 4, 3], [3, size - 4]]) {
    for (let dy = -4; dy <= 4; dy++) {
      for (let dx = -4; dx <= 4; dx++) {
        const x = cx + dx;
        const y = cy + dy;
        if (x < 0 || y < 0 || x >= size || y >= size) continue;
        const ring = Math.max(Math.abs(dx), Math.abs(dy));
        set(x, y, ring !== 2 && ring !== 4);
      }
    }
  }

  const align = alignmentPositions(version);
  const last = align.length - 1;
  align.forEach((cx, i) => align.forEach((cy, j) => {
    if ((i === 0 && j === 0) || (i === 0 && j === last) || (i === last && j === 0)) return;
    for (let dy = -2; dy <= 2; dy++) {
      for (let dx = -2; dx <= 2; dx++) set(cx + dx, cy + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
    }
  }));

  if (version >= 7) {
    let rem = version;
    for (let i = 0; i < 12; i++) rem = (rem << 1) ^ ((rem >>> 11) * 0x1f25);
    const bits = (version << 12) | rem;
    for (let i = 0; i < 18; i++) {
      const dark = ((bits >>> i) & 1) === 1;
      const a = size - 11 + (i % 3);
      const b = Math.floor(i / 3);
      set(a, b, dark);
      set(b, a, dark);
    }
  }
  return { size, modules, reserved, set };
}

export function drawFormat(grid, level, mask) {
  const { size, set } = grid;
  const data = (LEVELS[level].bits << 3) | mask;
  let rem = data;
  for (let i = 0; i < 10; i++) rem = (rem << 1) ^ ((rem >>> 9) * 0x537);
  const bits = ((data << 10) | rem) ^ 0x5412;
  const bit = (i) => ((bits >>> i) & 1) === 1;

  for (let i = 0; i <= 5; i++) set(8, i, bit(i));
  set(8, 7, bit(6));
  set(8, 8, bit(7));
  set(7, 8, bit(8));
  for (let i = 9; i < 15; i++) set(14 - i, 8, bit(i));
  for (let i = 0; i < 8; i++) set(size - 1 - i, 8, bit(i));
  for (let i = 8; i < 15; i++) set(8, size - 15 + i, bit(i));
  set(8, size - 8, true);
}

function drawData({ size, modules, reserved }, codewords) {
  let i = 0;
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    const upward = ((right + 1) & 2) === 0;
    for (let step = 0; step < size; step++) {
      const y = upward ? size - 1 - step : step;
      for (const x of [right, right - 1]) {
        if (reserved[y][x] || i >= codewords.length * 8) continue;
        modules[y][x] = ((codewords[i >>> 3] >>> (7 - (i & 7))) & 1) === 1;
        i++;
      }
    }
  }
}

function applyMask({ size, modules, reserved }, mask) {
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      if (!reserved[y][x] && MASKS[mask](x, y)) modules[y][x] = !modules[y][x];
    }
  }
}

// คะแนนยิ่งต่ำ เครื่องสแกนยิ่งอ่านง่าย
function penalty({ size, modules }) {
  let score = 0;
  let dark = 0;
  const finder = /(?=10111010000|00001011101)/g;

  for (let a = 0; a < size; a++) {
    let row = '';
    let col = '';
    for (let b = 0; b < size; b++) {
      row += modules[a][b] ? '1' : '0';
      col += modules[b][a] ? '1' : '0';
      if (modules[a][b]) dark++;
      if (a > 0 && b > 0) {
        const c = modules[a][b];
        if (c === modules[a - 1][b] && c === modules[a][b - 1] && c === modules[a - 1][b - 1]) score += 3;
      }
    }
    for (const line of [row, col]) {
      for (const run of line.match(/0{5,}|1{5,}/g) ?? []) score += run.length - 2;
      score += (line.match(finder) ?? []).length * 40;
    }
  }
  const percent = (dark * 100) / (size * size);
  return score + Math.floor(Math.abs(percent - 50) / 5) * 10;
}

export function encodeQr(text, wanted = 'M', minVersion = 1) {
  const content = splitContent(text);
  let level = wanted;
  let version = pickVersion(content, level, minVersion);
  while (version === null && FALLBACK[level]) {
    level = FALLBACK[level];
    version = pickVersion(content, level, minVersion);
  }
  if (version === null) throw new RangeError('ข้อความยาวเกินความจุของ QR Code');

  const grid = makeGrid(version);
  drawFormat(grid, level, 0);
  drawData(grid, interleave(packData(content, version, level), version, level));

  let best = { mask: 0, score: Infinity };
  for (let mask = 0; mask < 8; mask++) {
    applyMask(grid, mask);
    drawFormat(grid, level, mask);
    const score = penalty(grid);
    if (score < best.score) best = { mask, score };
    applyMask(grid, mask);
  }
  applyMask(grid, best.mask);
  drawFormat(grid, level, best.mask);
  return { size: grid.size, modules: grid.modules, version, level, mask: best.mask };
}
