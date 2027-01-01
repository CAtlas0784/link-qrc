// ตัวอ่านของเว็บต้องอ่าน QR ที่โปรแกรมอื่นสร้างได้ และอ่านรูปที่เอียงหรือมีรอยได้
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { encodeQr } from '../site/assets/qr.js';
import { readQr } from '../site/assets/qr-read.js';
import { webAddress } from '../site/assets/link.js';
import { needs, qrencode, toGray, toImageData } from './helpers.js';

const read = (image) => readQr(toImageData(image));
const skip = needs('qrencode');

for (const level of ['L', 'M', 'Q', 'H']) {
  test(`อ่าน QR จาก qrencode ระดับ ${level}`, { skip }, () => {
    const texts = [
      ['https://example.com/menu?table=12'],
      ['0123456789012345'],
      ['HELLO WORLD $1.50'],
      ['สวัสดีครับ ยินดีต้อนรับ', '-8'],
      ['https://example.com/'.padEnd(300, 'a1B2')],
      ['ABC123abc'.repeat(70)],
    ];
    for (const [text, ...options] of texts) {
      assert.equal(read(toGray(qrencode(text, '-l', level, ...options)))?.text, text);
    }
  });
}

test('อ่านข้อความไทยหลายบรรทัดและอีโมจิได้ครบ', () => {
  const text = 'ร้านกาแฟ น้ำใจ ก๊อกๆ\nเปิด 8:00 น. 😀\n  เว้นวรรคหน้า';
  assert.equal(read(toGray(encodeQr(text).modules)).text, text);
});

// หมุนและบีบรูปเหมือนถ่ายจากมุมเฉียง
function tilt({ gray, width }, angle, skew) {
  const side = Math.round(width * 1.7);
  const out = Buffer.alloc(side * side, 150);
  for (let y = 0; y < side; y++) {
    for (let x = 0; x < side; x++) {
      const dx = x - side / 2;
      const dy = y - side / 2;
      const u = dx * Math.cos(angle) + dy * Math.sin(angle);
      const v = dy * Math.cos(angle) - dx * Math.sin(angle);
      const w = 1 + (skew * u) / width;
      const sx = Math.floor(u / w + width / 2);
      const sy = Math.floor(v / w + width / 2);
      if (sx >= 0 && sy >= 0 && sx < width && sy < width) out[y * side + x] = gray[sy * width + sx] * 0.7 + 30;
    }
  }
  return { gray: out, width: side, height: side };
}

test('อ่านรูปที่หมุนและเอียงได้', () => {
  for (const text of ['hi', 'https://example.com/menu?table=12', 'ข้อความยาวขึ้นอีกหน่อย '.repeat(12)]) {
    const flat = toGray(encodeQr(text).modules, 6);
    for (const [degrees, skew] of [[0, 0.2], [12, 0], [45, 0.1], [90, 0.2], [200, 0.25]]) {
      assert.equal(read(tilt(flat, (degrees * Math.PI) / 180, skew))?.text, text, `${degrees} องศา`);
    }
  }
});

test('อ่าน QR ที่กลับสีได้', () => {
  const image = toGray(encodeQr('https://example.com').modules);
  assert.equal(read({ ...image, gray: image.gray.map((value) => 255 - value) })?.text, 'https://example.com');
});

test('รูปที่ไม่มี QR คืน null', () => {
  const gray = Buffer.from(Array.from({ length: 90_000 }, (_, i) => ((i * 7919) % 251)));
  assert.equal(read({ gray, width: 300, height: 300 }), null);
});

test('เปิดเป็นลิงก์ได้เฉพาะที่อยู่เว็บ', () => {
  assert.equal(webAddress('https://example.com/a').hostname, 'example.com');
  assert.equal(webAddress('https://google.com@evil.example/a').hostname, 'evil.example');
  for (const text of ['javascript:alert(1)', 'data:text/html,x', 'โทร 02-000-0000', 'ดู https://example.com นะ', 'https://']) {
    assert.equal(webAddress(text), null);
  }
});
