import { test } from 'node:test';
import assert from 'node:assert/strict';
import { encodeQr } from '../site/assets/qr.js';
import { readQr } from '../site/assets/qr-read.js';
import { byteRoom, bytesToDigits, DENSITY, digitsToBytes, pictureLink, readPicture } from '../site/assets/picture.js';
import { needs, toGray, toImageData, zbar } from './helpers.js';

const BASE = 'https://example.github.io/link-qrc/';

// ข้อมูลที่หัวเหมือนไฟล์ WebP ตามด้วยไบต์สุ่มแบบซ้ำได้
function fakeWebp(length) {
  const bytes = Uint8Array.from({ length }, (_, i) => (i * 7919 + (i >> 3) * 131) & 255);
  bytes.set(new TextEncoder().encode('RIFF....WEBP'));
  return bytes;
}

test('ไบต์เป็นตัวเลขแล้วแปลงกลับได้ครบทุกความยาว', () => {
  for (let length = 1; length <= 70; length++) {
    for (const bytes of [new Uint8Array(length), new Uint8Array(length).fill(255), Uint8Array.from({ length }, (_, i) => i * 37)]) {
      assert.deepEqual(digitsToBytes(bytesToDigits(bytes)), bytes);
    }
  }
});

for (const [name, version] of Object.entries(DENSITY)) {
  const room = byteRoom(BASE, version);
  const link = pictureLink(BASE, fakeWebp(room));

  test(`รูปเต็มความจุ ${room} ไบต์ อยู่ใน QR รุ่น ${version} พอดี (${name})`, () => {
    assert.equal(encodeQr(link, 'L').version, version);
    const bigger = pictureLink(BASE, fakeWebp(room + 1));
    if (version < 40) assert.equal(encodeQr(bigger, 'L').version, version + 1);
    else assert.throws(() => encodeQr(bigger, 'L'), RangeError);
  });

  test(`อ่าน QR รูปกลับได้ไบต์เดิม รุ่น ${version}`, () => {
    const read = readQr(toImageData(toGray(encodeQr(link, 'L').modules)));
    assert.deepEqual(readPicture(read.text), { bytes: fakeWebp(room), type: 'image/webp' });
  });

  test(`zbar อ่าน QR รูปได้ลิงก์เดิม รุ่น ${version}`, { skip: needs('zbarimg') }, () => {
    assert.equal(zbar(toGray(encodeQr(link, 'L').modules)), link);
  });
}

test('ลิงก์อื่นไม่ถือเป็นรูป', () => {
  for (const link of ['https://example.com', `${BASE}#i=`, `${BASE}#i=12`, `${BASE}#i=${'9'.repeat(53)}`, pictureLink(BASE, Uint8Array.from([60, 115, 118, 103, 62])), 'javascript:#i=123']) {
    assert.equal(readPicture(link), null);
  }
});
