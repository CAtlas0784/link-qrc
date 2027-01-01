// ตัวอ่าน QR Code จากรูป ไม่พึ่งไลบรารีภายนอก
// readQr({ data, width, height }) รับพิกเซลแบบ ImageData
// คืน { text, version, level, strain, corners } หรือ null เมื่อไม่พบ
// strain คือสัดส่วนความเสียหายต่อที่ QR ทนได้ในบล็อกที่แย่ที่สุด (0 ถึง 1)

import { LEVELS, MASKS, alignmentPositions, drawFormat, makeGrid, rawBits } from './qr.js';

// ---------- แก้ข้อผิดพลาดแบบ Reed-Solomon ----------

const EXP = new Uint8Array(512);
const LOG = new Uint8Array(256);
for (let i = 0, x = 1; i < 255; i++) {
  EXP[i] = x;
  EXP[i + 255] = x;
  LOG[x] = i;
  x = (x << 1) ^ (x & 0x80 ? 0x11d : 0);
}
const mul = (a, b) => (a && b ? EXP[LOG[a] + LOG[b]] : 0);
const div = (a, b) => (a ? EXP[LOG[a] + 255 - LOG[b]] : 0);
const evaluate = (poly, x) => poly.reduceRight((acc, coef) => mul(acc, x) ^ coef, 0);

function syndromes(block, count) {
  return Array.from({ length: count }, (_, i) => block.reduce((acc, byte) => mul(acc, EXP[i]) ^ byte, 0));
}

// แก้ block ในที่เดิม คืนจำนวนไบต์ที่แก้ หรือ -1 เมื่อเสียหายเกินไป
function repair(block, eccLength) {
  const synd = syndromes(block, eccLength);
  if (synd.every((s) => s === 0)) return 0;

  let locator = [1];
  let previous = [1];
  let errors = 0;
  let gap = 1;
  let lastDelta = 1;
  for (let n = 0; n < eccLength; n++) {
    let delta = synd[n];
    for (let i = 1; i <= errors; i++) delta ^= mul(locator[i] ?? 0, synd[n - i]);
    if (delta === 0) {
      gap++;
      continue;
    }
    const factor = div(delta, lastDelta);
    const next = locator.slice();
    previous.forEach((coef, i) => { next[i + gap] = (next[i + gap] ?? 0) ^ mul(factor, coef); });
    for (let i = 0; i < next.length; i++) next[i] ??= 0;
    if (2 * errors <= n) {
      previous = locator;
      errors = n + 1 - errors;
      lastDelta = delta;
      gap = 1;
    } else {
      gap++;
    }
    locator = next;
  }
  if (errors * 2 > eccLength) return -1;

  const omega = new Array(eccLength).fill(0);
  for (let i = 0; i < eccLength; i++) {
    for (let j = 0; j <= Math.min(i, locator.length - 1); j++) omega[i] ^= mul(locator[j], synd[i - j]);
  }

  let found = 0;
  for (let power = 0; power < block.length; power++) {
    const inverse = EXP[(255 - power) % 255];
    if (evaluate(locator, inverse) !== 0) continue;
    let slope = 0;
    for (let i = 1; i < locator.length; i += 2) slope ^= mul(locator[i], EXP[(LOG[inverse] * (i - 1)) % 255]);
    if (slope === 0) return -1;
    block[block.length - 1 - power] ^= mul(EXP[power], div(evaluate(omega, inverse), slope));
    found++;
  }
  if (found !== errors || syndromes(block, eccLength).some((s) => s !== 0)) return -1;
  return errors;
}

// ---------- ถอดตารางช่องเป็นข้อความ ----------

const ALPHANUMERIC = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ $%*+-./:';
const ECI_CHARSETS = { 3: 'windows-1252', 13: 'windows-874', 20: 'shift_jis', 26: 'utf-8' };

function decodeBytes(bytes, charset) {
  const array = Uint8Array.from(bytes);
  if (charset) return new TextDecoder(charset).decode(array);
  try {
    return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(array);
  } catch {
    return new TextDecoder('windows-1252').decode(array);
  }
}

function parsePayload(data, version) {
  let pos = 0;
  const left = () => data.length * 8 - pos;
  const take = (count) => {
    if (count > left()) throw new RangeError('ข้อมูลใน QR ไม่ครบ');
    let value = 0;
    for (let i = 0; i < count; i++, pos++) value = (value << 1) | ((data[pos >> 3] >> (7 - (pos & 7))) & 1);
    return value;
  };
  const tier = version < 10 ? 0 : version < 27 ? 1 : 2;

  let text = '';
  let charset = null;
  let pending = []; // ตัวอักษรหนึ่งตัวอาจถูกแบ่งข้ามช่วง จึงรวมไบต์ก่อนแล้วค่อยแปลง
  const flush = () => {
    if (pending.length) text += decodeBytes(pending, charset);
    pending = [];
  };

  while (left() >= 4) {
    const mode = take(4);
    if (mode === 0) break;
    if (mode !== 4) flush();
    if (mode === 4) {
      for (let n = take([8, 16, 16][tier]); n > 0; n--) pending.push(take(8));
    } else if (mode === 1) {
      let n = take([10, 12, 14][tier]);
      for (; n >= 3; n -= 3) text += String(take(10)).padStart(3, '0');
      if (n) text += String(take(n === 2 ? 7 : 4)).padStart(n, '0');
    } else if (mode === 2) {
      let n = take([9, 11, 13][tier]);
      for (; n >= 2; n -= 2) {
        const pair = take(11);
        text += ALPHANUMERIC[Math.floor(pair / 45)] + ALPHANUMERIC[pair % 45];
      }
      if (n) text += ALPHANUMERIC[take(6)];
    } else if (mode === 8) {
      const bytes = [];
      for (let n = take([8, 10, 12][tier]); n > 0; n--) {
        const packed = take(13);
        let code = (Math.floor(packed / 0xc0) << 8) | (packed % 0xc0);
        code += code < 0x1f00 ? 0x8140 : 0xc140;
        bytes.push(code >> 8, code & 0xff);
      }
      text += decodeBytes(bytes, 'shift_jis');
    } else if (mode === 7) {
      let id = take(8);
      if ((id & 0xc0) === 0x80) id = ((id & 0x3f) << 8) | take(8);
      else if ((id & 0xe0) === 0xc0) id = ((id & 0x1f) << 16) | take(16);
      charset = ECI_CHARSETS[id] ?? null;
    } else if (mode === 3) {
      take(16);
    } else if (mode === 9) {
      take(8);
    } else if (mode !== 5) {
      throw new RangeError('ไม่รู้จักรูปแบบข้อมูลใน QR');
    }
  }
  flush();
  return text;
}

const FORMATS = [];
for (const [level, { bits }] of Object.entries(LEVELS)) {
  for (let mask = 0; mask < 8; mask++) {
    const data = (bits << 3) | mask;
    let rem = data;
    for (let i = 0; i < 10; i++) rem = (rem << 1) ^ ((rem >>> 9) * 0x537);
    FORMATS.push({ level, mask, code: ((data << 10) | rem) ^ 0x5412 });
  }
}

function countBits(value) {
  let count = 0;
  for (let v = value; v; v &= v - 1) count++;
  return count;
}

function readFormat(modules) {
  const size = modules.length;
  const at = (x, y) => (modules[y][x] ? 1 : 0);
  let first = 0;
  let second = 0;
  for (let i = 0; i < 15; i++) {
    let a;
    if (i <= 5) a = at(8, i);
    else if (i === 6) a = at(8, 7);
    else if (i === 7) a = at(8, 8);
    else if (i === 8) a = at(7, 8);
    else a = at(14 - i, 8);
    const b = i < 8 ? at(size - 1 - i, 8) : at(8, size - 15 + i);
    first |= a << i;
    second |= b << i;
  }
  let best = { distance: 4 };
  for (const format of FORMATS) {
    const distance = Math.min(countBits(first ^ format.code), countBits(second ^ format.code));
    if (distance < best.distance) best = { ...format, distance };
  }
  return best.level ? best : null;
}

const reservedCache = new Map();
function reservedFor(version) {
  if (!reservedCache.has(version)) {
    const grid = makeGrid(version);
    drawFormat(grid, 'L', 0);
    reservedCache.set(version, grid);
  }
  return reservedCache.get(version);
}

export function decodeModules(modules) {
  const size = modules.length;
  const version = (size - 17) / 4;
  const format = readFormat(modules);
  if (!format) return null;
  const { level, mask } = format;
  const { reserved } = reservedFor(version);

  const total = Math.floor(rawBits(version) / 8);
  const codewords = new Uint8Array(total);
  let bit = 0;
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    const upward = ((right + 1) & 2) === 0;
    for (let step = 0; step < size; step++) {
      const y = upward ? size - 1 - step : step;
      for (const x of [right, right - 1]) {
        if (reserved[y][x] || bit >= total * 8) continue;
        if (modules[y][x] !== MASKS[mask](x, y)) codewords[bit >> 3] |= 0x80 >> (bit & 7);
        bit++;
      }
    }
  }

  const blockCount = LEVELS[level].blocks[version - 1];
  const eccLength = LEVELS[level].ecc[version - 1];
  const shortBlocks = blockCount - (total % blockCount);
  const shortLength = Math.floor(total / blockCount) - eccLength;
  const blocks = Array.from({ length: blockCount }, () => []);
  let i = 0;
  for (let n = 0; n <= shortLength; n++) {
    for (let b = 0; b < blockCount; b++) if (n < shortLength || b >= shortBlocks) blocks[b].push(codewords[i++]);
  }
  while (i < total) for (let b = 0; b < blockCount; b++) blocks[b].push(codewords[i++]);

  const data = [];
  let worst = 0;
  for (const block of blocks) {
    const fixed = repair(block, eccLength);
    if (fixed < 0) return null;
    worst = Math.max(worst, fixed);
    data.push(...block.slice(0, block.length - eccLength));
  }
  try {
    return { text: parsePayload(data, version), version, level, strain: worst / Math.floor(eccLength / 2) };
  } catch {
    return null;
  }
}

// ---------- หา QR ในรูป ----------

function toGray({ data, width, height }) {
  const gray = new Uint8Array(width * height);
  for (let i = 0, p = 0; i < gray.length; i++, p += 4) {
    const alpha = data[p + 3];
    const luma = (data[p] * 77 + data[p + 1] * 150 + data[p + 2] * 29) >> 8;
    gray[i] = alpha === 255 ? luma : Math.round((luma * alpha + 255 * (255 - alpha)) / 255);
  }
  return { gray, width, height };
}

function resize(image, scale) {
  const width = Math.max(1, Math.round(image.width * scale));
  const height = Math.max(1, Math.round(image.height * scale));
  const gray = new Uint8Array(width * height);
  for (let y = 0; y < height; y++) {
    const y0 = Math.floor((y * image.height) / height);
    const y1 = Math.max(y0 + 1, Math.floor(((y + 1) * image.height) / height));
    for (let x = 0; x < width; x++) {
      const x0 = Math.floor((x * image.width) / width);
      const x1 = Math.max(x0 + 1, Math.floor(((x + 1) * image.width) / width));
      let sum = 0;
      for (let v = y0; v < y1; v++) for (let u = x0; u < x1; u++) sum += image.gray[v * image.width + u];
      gray[y * width + x] = sum / ((y1 - y0) * (x1 - x0));
    }
  }
  return { gray, width, height };
}

function globalThreshold({ gray }) {
  const histogram = new Array(256).fill(0);
  for (const value of gray) histogram[value]++;
  let sumAll = 0;
  histogram.forEach((count, value) => { sumAll += count * value; });
  let best = { spread: -1, level: 128 };
  let count = 0;
  let sum = 0;
  for (let level = 0; level < 256; level++) {
    count += histogram[level];
    sum += histogram[level] * level;
    if (count === 0 || count === gray.length) continue;
    const diff = sum / count - (sumAll - sum) / (gray.length - count);
    const spread = count * (gray.length - count) * diff * diff;
    if (spread > best.spread) best = { spread, level };
  }
  return gray.map((value) => (value <= best.level ? 1 : 0));
}

// เทียบกับค่าเฉลี่ยรอบตัว ใช้กับรูปถ่ายที่แสงไม่เท่ากัน
function localThreshold({ gray, width, height }, divisor) {
  const radius = Math.max(4, Math.round(Math.max(width, height) / divisor / 2));
  const integral = new Float64Array((width + 1) * (height + 1));
  for (let y = 0; y < height; y++) {
    let row = 0;
    for (let x = 0; x < width; x++) {
      row += gray[y * width + x];
      integral[(y + 1) * (width + 1) + x + 1] = integral[y * (width + 1) + x + 1] + row;
    }
  }
  const dark = new Uint8Array(width * height);
  for (let y = 0; y < height; y++) {
    const y0 = Math.max(0, y - radius);
    const y1 = Math.min(height, y + radius + 1);
    for (let x = 0; x < width; x++) {
      const x0 = Math.max(0, x - radius);
      const x1 = Math.min(width, x + radius + 1);
      const sum = integral[y1 * (width + 1) + x1] - integral[y0 * (width + 1) + x1]
        - integral[y1 * (width + 1) + x0] + integral[y0 * (width + 1) + x0];
      const mean = sum / ((y1 - y0) * (x1 - x0));
      dark[y * width + x] = gray[y * width + x] < mean * 0.94 - 2 ? 1 : 0;
    }
  }
  return dark;
}

function looksLikeFinder(runs) {
  const total = runs[0] + runs[1] + runs[2] + runs[3] + runs[4];
  if (total < 7) return false;
  const unit = total / 7;
  const slack = unit * 0.7;
  return Math.abs(runs[0] - unit) < slack && Math.abs(runs[1] - unit) < slack
    && Math.abs(runs[2] - 3 * unit) < 2.2 * slack
    && Math.abs(runs[3] - unit) < slack && Math.abs(runs[4] - unit) < slack;
}

// วัดลาย 1:1:3:1:1 ผ่านจุด (x, y) ไปตามแกนที่กำหนด
function crossCheck(dark, width, height, x, y, dx, dy, limit) {
  const runs = [0, 0, 0, 0, 0];
  const walk = (sign, order) => {
    let cx = x + (sign > 0 ? dx : 0);
    let cy = y + (sign > 0 ? dy : 0);
    for (const index of order) {
      const want = index % 2 === 0 ? 1 : 0;
      let count = 0;
      while (cx >= 0 && cy >= 0 && cx < width && cy < height && dark[cy * width + cx] === want && count <= limit) {
        count++;
        cx += sign * dx;
        cy += sign * dy;
      }
      runs[index] += count;
      if (count === 0 && index !== 2) return;
    }
  };
  walk(-1, [2, 1, 0]);
  const back = runs[2];
  walk(1, [2, 3, 4]);
  if (runs.includes(0) || !looksLikeFinder(runs)) return null;
  const forward = runs[2] - back;
  return { offset: (forward - back + 1) / 2, unit: (runs[0] + runs[1] + runs[2] + runs[3] + runs[4]) / 7 };
}

function findFinders(dark, width, height) {
  const found = [];
  const limit = Math.max(width, height);
  const visit = (runs, endX, y) => {
    if (!looksLikeFinder(runs)) return;
    const centerX = Math.floor(endX - runs[4] - runs[3] - runs[2] / 2);
    const vertical = crossCheck(dark, width, height, centerX, y, 0, 1, limit);
    if (!vertical) return;
    const cy = Math.round(y + vertical.offset);
    if (cy < 0 || cy >= height || !dark[cy * width + centerX]) return;
    const horizontal = crossCheck(dark, width, height, centerX, cy, 1, 0, limit);
    if (!horizontal) return;
    const ratio = vertical.unit / horizontal.unit;
    if (ratio > 2 || ratio < 0.5) return;
    const point = {
      x: centerX + horizontal.offset + 0.5,
      y: y + vertical.offset + 0.5,
      ux: horizontal.unit,
      uy: vertical.unit,
      count: 1,
    };
    const near = found.find((f) => Math.hypot(f.x - point.x, f.y - point.y) < 2.5 * Math.min(f.ux, point.ux)
      && f.ux / point.ux < 1.6 && point.ux / f.ux < 1.6);
    if (!near) {
      found.push(point);
      return;
    }
    for (const key of ['x', 'y', 'ux', 'uy']) near[key] = (near[key] * near.count + point[key]) / (near.count + 1);
    near.count++;
  };

  for (let y = 0; y < height; y++) {
    const runs = [0, 0, 0, 0, 0];
    let current = 0;
    for (let x = 0; x <= width; x++) {
      const value = x < width ? dark[y * width + x] : 1 - current;
      if (value === current) {
        runs[4]++;
        continue;
      }
      if (current === 1) visit(runs, x, y);
      runs.shift();
      runs.push(1);
      current = value;
    }
  }
  return found.sort((a, b) => b.count - a.count).slice(0, 24);
}

// จับสามมุมที่เรียงเป็นมุมฉากและขนาดใกล้กัน
function findTriples(points) {
  const triples = [];
  for (let i = 0; i < points.length; i++) {
    for (let j = i + 1; j < points.length; j++) {
      for (let k = j + 1; k < points.length; k++) {
        const trio = [points[i], points[j], points[k]];
        const units = trio.map((p) => Math.sqrt(p.ux * p.uy));
        const spread = Math.max(...units) / Math.min(...units);
        if (spread > 2) continue;
        const between = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
        const sides = [between(trio[1], trio[2]), between(trio[0], trio[2]), between(trio[0], trio[1])];
        const corner = sides.indexOf(Math.max(...sides));
        const [a, b] = [0, 1, 2].filter((n) => n !== corner);
        const long = sides[corner];
        const legs = [sides[a], sides[b]];
        if (Math.min(...legs) < 10 * Math.min(...units)) continue;
        const skew = Math.abs(legs[0] - legs[1]) / Math.max(...legs);
        const bend = Math.abs(long * long - legs[0] ** 2 - legs[1] ** 2) / (long * long);
        if (skew > 0.5 || bend > 0.5) continue;
        const tl = trio[corner];
        let [tr, bl] = [trio[a], trio[b]];
        if ((tr.x - tl.x) * (bl.y - tl.y) - (tr.y - tl.y) * (bl.x - tl.x) < 0) [tr, bl] = [bl, tr];
        const weight = Math.min(...trio.map((p) => p.count / p.uy));
        triples.push({ tl, tr, bl, score: skew + bend + (spread - 1) * 0.5 + (weight < 0.8 ? 0.5 : 0) });
      }
    }
  }
  return triples.sort((a, b) => a.score - b.score).slice(0, 12);
}

// แมปพิกัดช่องใน QR ไปยังพิกัดในรูป จากจุดคู่กันตั้งแต่สี่จุดขึ้นไป
// pairs เป็น [[u, v], [x, y], น้ำหนัก]
function fitPerspective(pairs, size) {
  const [ox, oy] = pairs[0][1];
  const span = Math.max(...pairs.map(([, [x, y]]) => Math.hypot(x - ox, y - oy))) || 1;
  const normal = Array.from({ length: 8 }, () => new Array(9).fill(0));
  for (const [[mu, mv], [px, py], weight = 1] of pairs) {
    const u = mu / size;
    const v = mv / size;
    const x = (px - ox) / span;
    const y = (py - oy) / span;
    for (const row of [[u, v, 1, 0, 0, 0, -u * x, -v * x, x], [0, 0, 0, u, v, 1, -u * y, -v * y, y]]) {
      for (let r = 0; r < 8; r++) for (let c = 0; c < 9; c++) normal[r][c] += weight * row[r] * row[c];
    }
  }
  for (let col = 0; col < 8; col++) {
    let pivot = col;
    for (let r = col + 1; r < 8; r++) if (Math.abs(normal[r][col]) > Math.abs(normal[pivot][col])) pivot = r;
    if (Math.abs(normal[pivot][col]) < 1e-12) return null;
    [normal[col], normal[pivot]] = [normal[pivot], normal[col]];
    for (let r = 0; r < 8; r++) {
      if (r === col) continue;
      const factor = normal[r][col] / normal[col][col];
      for (let c = col; c < 9; c++) normal[r][c] -= factor * normal[col][c];
    }
  }
  const h = normal.map((row, i) => row[8] / row[i]);
  return (mu, mv) => {
    const u = mu / size;
    const v = mv / size;
    const w = h[6] * u + h[7] * v + 1;
    return [ox + (span * (h[0] * u + h[1] * v + h[2])) / w, oy + (span * (h[3] * u + h[4] * v + h[5])) / w];
  };
}

// หามุมนอกทั้งสี่ของสี่เหลี่ยมมุม QR โดยไล่พิกเซลของกรอบที่ติดกัน
// คืนตามลำดับ บนซ้าย บนขวา ล่างขวา ล่างซ้าย เมื่อมองตามแกนของ QR
function finderCorners(dark, width, height, finder, right, down) {
  const det = right[0] * down[1] - right[1] * down[0];
  let start = -1;
  for (const [u, v] of [[3, 0], [-3, 0], [0, 3], [0, -3]]) {
    const x = Math.floor(finder.x + right[0] * u + down[0] * v);
    const y = Math.floor(finder.y + right[1] * u + down[1] * v);
    if (x >= 0 && y >= 0 && x < width && y < height && dark[y * width + x]) {
      start = y * width + x;
      break;
    }
  }
  if (start < 0) return null;

  const reach = 8 * Math.max(Math.hypot(...right), Math.hypot(...down));
  const seen = new Set([start]);
  const stack = [start];
  const best = [0, 1, 2, 3].map(() => ({ score: -Infinity }));
  while (stack.length) {
    const index = stack.pop();
    const px = index % width;
    const py = (index - px) / width;
    const dx = px + 0.5 - finder.x;
    const dy = py + 0.5 - finder.y;
    if (Math.abs(dx) > reach || Math.abs(dy) > reach) return null;
    const u = (dx * down[1] - dy * down[0]) / det;
    const v = (dy * right[0] - dx * right[1]) / det;
    [-u - v, u - v, u + v, v - u].forEach((score, i) => {
      if (score > best[i].score) best[i] = { score, dx, dy };
    });
    if (px > 0 && dark[index - 1] && !seen.has(index - 1)) { seen.add(index - 1); stack.push(index - 1); }
    if (px < width - 1 && dark[index + 1] && !seen.has(index + 1)) { seen.add(index + 1); stack.push(index + 1); }
    if (py > 0 && dark[index - width] && !seen.has(index - width)) { seen.add(index - width); stack.push(index - width); }
    if (py < height - 1 && dark[index + width] && !seen.has(index + width)) { seen.add(index + width); stack.push(index + width); }
  }
  return best.map(({ dx, dy }) => {
    const push = 1 + 0.6 / Math.hypot(dx, dy); // ชดเชยครึ่งพิกเซลที่ขอบ
    return [finder.x + dx * push, finder.y + dy * push];
  });
}

function tryTriple(dark, width, height, { tl, tr, bl }) {
  const pick = ([x, y]) => {
    const px = Math.floor(x);
    const py = Math.floor(y);
    return px >= 0 && py >= 0 && px < width && py < height ? dark[py * width + px] : -1;
  };
  const axis = (a, b, points) => {
    const length = Math.hypot(b.x - a.x, b.y - a.y);
    const lean = Math.max(Math.abs(b.x - a.x), Math.abs(b.y - a.y)) / length;
    const unit = points.reduce((sum, p) => sum + p.ux + p.uy, 0) / (points.length * 2) * lean;
    return [((b.x - a.x) / length) * unit, ((b.y - a.y) / length) * unit];
  };
  const finders = [[tl, 0, 0], [tr, 1, 0], [bl, 0, 1]].map(([finder, right, down]) => ({
    finder,
    right,
    down,
    corners: finderCorners(dark, width, height, finder, axis(tl, tr, [finder]), axis(tl, bl, [finder])),
  }));
  if (finders.some(({ corners }) => !corners)) return null;

  // นับลายสลับดำขาวระหว่างมุม เพื่อรู้ว่า QR กว้างกี่ช่อง
  const inside = ({ corners: [a, b, c, d] }, u, v) => [0, 1].map((k) => (a[k] * (7 - u) * (7 - v) + b[k] * u * (7 - v) + c[k] * u * v + d[k] * (7 - u) * v) / 49);
  const changes = (from, to) => {
    const steps = Math.ceil(Math.hypot(to[0] - from[0], to[1] - from[1]) * 2);
    let count = 0;
    let last = 1;
    let run = 0;
    for (let i = 0; i <= steps; i++) {
      const value = pick([from[0] + ((to[0] - from[0]) * i) / steps, from[1] + ((to[1] - from[1]) * i) / steps]);
      run = value === last ? 0 : run + 1;
      if (run >= 2) {
        last = value;
        run = 0;
        count++;
      }
    }
    return count;
  };
  const counts = [
    changes(inside(finders[0], 6.5, 6.5), inside(finders[1], 0.5, 6.5)),
    changes(inside(finders[0], 6.5, 6.5), inside(finders[2], 6.5, 0.5)),
  ].map((count) => count + 13);
  const snap = (value) => Math.min(177, Math.max(21, Math.round((value - 17) / 4) * 4 + 17));
  const sizes = [...new Set([...counts, (counts[0] + counts[1]) / 2, counts[0] + 4, counts[0] - 4, counts[1] + 4, counts[1] - 4].map(snap))];

  const options = [];
  for (const size of sizes) {
    const pairs = [];
    for (const { finder, right, down, corners } of finders) {
      const u = right * (size - 7);
      const v = down * (size - 7);
      pairs.push([[u + 3.5, v + 3.5], [finder.x, finder.y], 2]);
      [[0, 0], [7, 0], [7, 7], [0, 7]].forEach(([cu, cv], i) => pairs.push([[u + cu, v + cv], corners[i]]));
    }
    const map = fitPerspective(pairs, size);
    if (!map) continue;
    let hits = 0;
    for (let i = 8; i < size - 8; i++) {
      const want = i % 2 === 0 ? 1 : 0;
      if (pick(map(i + 0.5, 6.5)) === want) hits++;
      if (pick(map(6.5, i + 0.5)) === want) hits++;
    }
    options.push({ size, pairs, map, fit: hits / ((size - 16) * 2) });
  }
  options.sort((a, b) => b.fit - a.fit);

  for (const { size, pairs, map, fit } of options.slice(0, 2)) {
    if (fit < 0.68) break;
    const attempt = (chart) => {
      const modules = sample(pick, chart, size);
      const result = decodeModules(modules) ?? decodeModules(modules[0].map((_, x) => modules.map((row) => row[x])));
      return result && { ...result, corners: [chart(0, 0), chart(size, 0), chart(size, size), chart(0, size)] };
    };
    let result = attempt(map);
    if (result) return result;
    if (size === 21) continue;
    // มุมล่างขวาไม่มีสี่เหลี่ยมใหญ่ จึงใช้ลายเล็งเล็กบอกความเอียงของรูปแทน
    for (const point of findAlignment(pick, map, size - 6.5, size - 6.5, Math.max(3, size * 0.1), 3)) {
      const tilted = fitPerspective([...pairs, [[size - 6.5, size - 6.5], point, 8]], size);
      if (!tilted) continue;
      result = attempt(tilted);
      if (result) return result;
      const bent = refine(pick, tilted, size);
      result = bent && attempt(bent);
      if (result) return result;
    }
  }
  return null;
}

// ค้นลายเล็งรอบตำแหน่งที่คาดไว้ คืนจุดที่น่าจะใช่ไม่เกิน limit จุด
function findAlignment(pick, map, u0, v0, reach, limit) {
  const spots = [];
  const step = reach > 3 ? 0.5 : 0.25;
  for (let dv = -reach; dv <= reach; dv += step) {
    for (let du = -reach; du <= reach; du += step) {
      const u = u0 + du;
      const v = v0 + dv;
      if (pick(map(u, v)) !== 1) continue;
      let hits = 1;
      let misses = 0;
      for (let y = -2; y <= 2 && misses < 5; y++) {
        for (let x = -2; x <= 2; x++) {
          if (!x && !y) continue;
          const want = Math.max(Math.abs(x), Math.abs(y)) !== 1 ? 1 : 0;
          if (pick(map(u + x, v + y)) === want) hits++;
          else misses++;
        }
      }
      if (hits >= 21) spots.push({ u, v, hits, rank: hits - Math.hypot(du, dv) * 0.2 });
    }
  }
  spots.sort((a, b) => b.rank - a.rank);
  const groups = [];
  for (const spot of spots) {
    const group = groups.find(([first]) => Math.hypot(first.u - spot.u, first.v - spot.v) < 1.2);
    if (!group) groups.push([spot]);
    else if (spot.hits >= group[0].hits) group.push(spot);
  }
  return groups.slice(0, limit).map((group) => {
    const mean = (key) => group.reduce((sum, spot) => sum + spot[key], 0) / group.length;
    return map(mean('u'), mean('v'));
  });
}

function sample(pick, map, size) {
  return Array.from({ length: size }, (_, y) => Array.from({ length: size }, (__, x) => {
    let votes = pick(map(x + 0.5, y + 0.5)) * 1.5;
    for (const [du, dv] of [[0.3, 0.3], [0.7, 0.3], [0.3, 0.7], [0.7, 0.7]]) votes += pick(map(x + du, y + dv));
    return votes > 2.75;
  }));
}

// QR ใหญ่มีลายเล็งหลายจุด ใช้ทุกจุดปรับตำแหน่งให้แม่นขึ้น รองรับกระดาษที่โค้งเล็กน้อย
function refine(pick, map, size) {
  const positions = alignmentPositions((size - 17) / 4);
  if (positions.length < 3) return null;
  const last = positions.length - 1;
  const shifts = [[3.5, 3.5], [size - 3.5, 3.5], [3.5, size - 3.5]].map(([u, v]) => ({ u, v, dx: 0, dy: 0 }));
  positions.forEach((cx, i) => positions.forEach((cy, j) => {
    if ((i === 0 && j === 0) || (i === 0 && j === last) || (i === last && j === 0)) return;
    const [point] = findAlignment(pick, map, cx + 0.5, cy + 0.5, 1.75, 1);
    if (!point) return;
    const [x, y] = map(cx + 0.5, cy + 0.5);
    shifts.push({ u: cx + 0.5, v: cy + 0.5, dx: point[0] - x, dy: point[1] - y });
  }));
  return (u, v) => {
    let sum = 0;
    let dx = 0;
    let dy = 0;
    for (const shift of shifts) {
      const weight = 1 / ((shift.u - u) ** 2 + (shift.v - v) ** 2 + 4) ** 1.5;
      sum += weight;
      dx += weight * shift.dx;
      dy += weight * shift.dy;
    }
    const [x, y] = map(u, v);
    return [x + dx / sum, y + dy / sum];
  };
}

function readAt(image, threshold, inverted) {
  const { width, height } = image;
  let dark = threshold(image);
  if (inverted) dark = dark.map((value) => 1 - value);
  const triples = findTriples(findFinders(dark, width, height));
  for (const triple of triples) {
    const result = tryTriple(dark, width, height, triple);
    if (result) return result;
  }
  return null;
}

export function readQr(imageData) {
  const source = toGray(imageData);
  const longest = Math.max(source.width, source.height);
  const scales = longest < 260 ? [Math.ceil(520 / longest), 1] : [...new Set([900, 1600, 450, 2600].map((side) => Math.min(1, side / longest)))];
  const thresholds = [globalThreshold, (image) => localThreshold(image, 7), (image) => localThreshold(image, 22)];
  const images = scales.map((scale) => ({ scale, image: scale === 1 ? source : resize(source, scale) }));
  for (const inverted of [false, true]) {
    for (const { scale, image } of images) {
      for (const threshold of thresholds) {
        const result = readAt(image, threshold, inverted);
        if (result) return { ...result, corners: result.corners.map(([x, y]) => [x / scale, y / scale]) };
      }
    }
  }
  return null;
}
