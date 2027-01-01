// รูปภาพใน QR
// QR เก็บลิงก์ที่มีข้อมูลรูปต่อท้ายหลัง #i= เปิดลิงก์แล้วหน้าเว็บวาดรูปจากข้อมูลนั้น
// ส่วนหลัง # ไม่ถูกส่งไปเซิร์ฟเวอร์ รูปจึงอยู่ในตัว QR เท่านั้น

import { digitRoom } from './qr.js';

const MARK = '#i=';

// รุ่นของ QR ยิ่งสูงยิ่งจุมากแต่ลายยิ่งแน่น
export const DENSITY = { easy: 18, balanced: 27, fine: 40 };

// ---------- ไบต์เป็นตัวเลข ----------
// 22 ไบต์พอดีกับเลข 53 หลัก จึงแทบไม่เสียที่เลย

const BLOCK = 22;
const DIGITS = Array.from({ length: BLOCK + 1 }, (_, bytes) => (256n ** BigInt(bytes) - 1n).toString().length * (bytes ? 1 : 0));

export function bytesToDigits(bytes) {
  let digits = '';
  for (let start = 0; start < bytes.length; start += BLOCK) {
    const block = bytes.subarray(start, start + BLOCK);
    let value = 0n;
    for (const byte of block) value = value * 256n + BigInt(byte);
    digits += value.toString().padStart(DIGITS[block.length], '0');
  }
  return digits;
}

// คืน null เมื่อตัวเลขไม่ได้มาจาก bytesToDigits
export function digitsToBytes(digits) {
  const bytes = [];
  for (let start = 0; start < digits.length; start += DIGITS[BLOCK]) {
    const group = digits.slice(start, start + DIGITS[BLOCK]);
    const length = DIGITS.indexOf(group.length);
    if (length < 1) return null;
    let value = BigInt(group);
    const block = new Array(length);
    for (let i = length - 1; i >= 0; i--) {
      block[i] = Number(value % 256n);
      value /= 256n;
    }
    if (value !== 0n) return null;
    bytes.push(...block);
  }
  return Uint8Array.from(bytes);
}

export function byteRoom(base, version) {
  const digits = digitRoom(base.length + MARK.length, version, 'L');
  const rest = digits % DIGITS[BLOCK];
  return Math.floor(digits / DIGITS[BLOCK]) * BLOCK + DIGITS.findLastIndex((needed) => needed <= rest);
}

export const pictureLink = (base, bytes) => base + MARK + bytesToDigits(bytes);

// อ่านรูปจากลิงก์ คืน { bytes, type } หรือ null
// รับเฉพาะ WebP และ JPEG ที่หน้าเว็บนี้สร้าง
export function readPicture(link) {
  const digits = link.match(/^https?:\/\/[^\s#]+#i=(\d+)$/)?.[1];
  const bytes = digits && digitsToBytes(digits);
  if (!bytes) return null;
  const text = (from, to) => String.fromCharCode(...bytes.slice(from, to));
  if (text(0, 4) === 'RIFF' && text(8, 12) === 'WEBP') return { bytes, type: 'image/webp' };
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return { bytes, type: 'image/jpeg' };
  return null;
}

// ---------- ย่อรูปให้พอดีกับที่ใน QR ----------

const SIDES = [320, 256, 208, 168, 136, 112, 92, 76, 62, 50, 40, 32];
const JUDGE = 192; // ด้านยาวที่ใช้เทียบกับต้นฉบับ

function paint(source, width, height) {
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(width));
  canvas.height = Math.max(1, Math.round(height));
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.fillStyle = '#fff'; // พื้นใสกินที่ จึงเปลี่ยนเป็นขาว
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(source, 0, 0, canvas.width, canvas.height);
  return canvas;
}

const encode = (canvas, type, quality) => new Promise((resolve) => { canvas.toBlob(resolve, type, quality); });

async function bestFit(canvas, type, room) {
  const lowest = await encode(canvas, type, 0);
  if (!lowest || lowest.size > room) return null;
  const perfect = await encode(canvas, type, 1);
  if (perfect.size <= room) return perfect;
  let best = lowest;
  let low = 0;
  let high = 0.99;
  for (let step = 0; step < 6; step++) {
    const middle = (low + high) / 2;
    const blob = await encode(canvas, type, middle);
    if (blob.size <= room) {
      best = blob;
      low = middle;
    } else {
      high = middle;
    }
  }
  return best;
}

function difference(a, b) {
  let sum = 0;
  for (let i = 0; i < a.length; i++) sum += (a[i] - b[i]) ** 2;
  return sum;
}

// ลองหลายขนาด แล้วเลือกขนาดที่ขยายกลับมาเหมือนต้นฉบับที่สุด
// คืน { bytes, type, width, height } หรือ null
export async function shrinkPicture(image, room) {
  const width = image.naturalWidth || image.width;
  const height = image.naturalHeight || image.height;
  const longest = Math.max(width, height);
  const at = (source, side) => paint(source, (width * side) / longest, (height * side) / longest);
  const pixels = (source) => {
    const canvas = at(source, JUDGE);
    return canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data;
  };

  // ย่อทีละครึ่งก่อน ภาพจะได้ไม่เป็นรอยหยัก
  let master = image;
  for (let side = longest; side > SIDES[0] * 2; side /= 2) master = at(master, side / 2);
  const target = pixels(master);

  const probe = await encode(paint(master, 8, 8), 'image/webp', 0.5);
  const type = probe?.type === 'image/webp' ? 'image/webp' : 'image/jpeg';

  const sides = longest < SIDES[0] ? [longest, ...SIDES.filter((side) => side < longest)] : SIDES;
  let best = null;
  let worse = 0;
  for (const side of sides) {
    const canvas = at(master, side);
    const blob = await bestFit(canvas, type, room);
    if (!blob) continue;
    const decoded = await createImageBitmap(blob);
    const error = difference(pixels(decoded), target);
    decoded.close();
    if (!best || error < best.error) {
      best = { blob, error, width: canvas.width, height: canvas.height };
      worse = 0;
    } else if (++worse === 2) {
      break;
    }
  }
  if (!best) return null;
  return { bytes: new Uint8Array(await best.blob.arrayBuffer()), type, width: best.width, height: best.height };
}
