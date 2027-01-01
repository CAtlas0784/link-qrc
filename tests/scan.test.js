// สร้าง QR แล้วให้ zbar อ่านกลับ ต้องได้เนื้อหาเดิมทุกตัวอักษร
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { encodeQr } from '../site/assets/qr.js';
import { clearFor, logoBox } from '../site/assets/render.js';
import { needs, toGray, zbar } from './helpers.js';

const skip = needs('zbarimg');
const scan = (modules) => zbar(toGray(modules));

const samples = [
  'https://a.co',
  'https://example.com/menu',
  'https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=42s',
  'https://th.wikipedia.org/wiki/%E0%B8%9B%E0%B8%A3%E0%B8%B0%E0%B9%80%E0%B8%97%E0%B8%A8%E0%B9%84%E0%B8%97%E0%B8%A2',
  'https://example.com/?a=1&b=%20x%2Fy#part-2',
  'mailto:someone@example.com',
  'รหัสโต๊ะ 12',
  'ร้านเปิดทุกวัน 8:00 ถึง 17:00 น.\nโทรจองก่อนได้ 😀',
];

for (const level of ['M', 'H']) {
  for (const text of samples) {
    test(`สแกนได้เนื้อหาเดิม (${level}) ${JSON.stringify(text)}`, { skip }, () => assert.equal(scan(encodeQr(text, level).modules), text));
  }

  test(`สแกนได้ทุกความยาวถึง 900 ตัวอักษร (${level})`, { skip }, () => {
    for (let length = 20; length <= 900; length += 40) {
      const link = `https://example.com/?q=${'aZ09-_~&b='.repeat(100)}`.slice(0, length);
      assert.equal(scan(encodeQr(link, level).modules), link, `ยาว ${length}`);
    }
  });
}

// โลโก้ทึบทั้งก้อนกลาง QR ที่ขนาดเริ่มต้นและขนาดที่ใหญ่ขึ้น
for (const ratio of [1, 3, 0.5]) {
  for (const scale of [0.22, 0.28]) {
    test(`มีโลโก้แล้วยังสแกนได้ สัดส่วน ${ratio} ขนาด ${scale}`, { skip }, () => {
      for (const text of samples) {
        const qr = encodeQr(text, 'H', 6);
        const box = logoBox(qr.size, ratio, scale);
        const modules = clearFor(qr.modules, box.pad).map((row, y) => row.map((dark, x) => dark
          || (x >= Math.round(box.x) && x < Math.round(box.x + box.width) && y >= Math.round(box.y) && y < Math.round(box.y + box.height))));
        assert.equal(scan(modules), text);
      }
    });
  }
}

test('ยาวเกินแบบทนรอยแล้วลดระดับให้เอง', () => assert.notEqual(encodeQr('a'.repeat(2000), 'H').level, 'H'));
test('ยาวเกินความจุแล้วแจ้งข้อผิดพลาด', () => assert.throws(() => encodeQr('a'.repeat(2954)), RangeError));
