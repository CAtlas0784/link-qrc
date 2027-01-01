import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readLink, fileStem } from '../site/assets/link.js';

const ok = (input, link) => test(`ใช้ได้: ${input}`, () => {
  assert.equal(readLink(input).state, 'ok');
  assert.equal(readLink(input).link, link);
});
const invalid = (input) => test(`ใช้ไม่ได้: ${input}`, () => assert.equal(readLink(input).state, 'invalid'));

ok('https://example.com/a?b=1&c=2#top', 'https://example.com/a?b=1&c=2#top');
ok('  example.com/menu \n', 'https://example.com/menu');
ok('example.com:8080/x', 'https://example.com:8080/x');
ok('http://localhost:3000', 'http://localhost:3000');
ok('ดูร้านนี้สิ https://example.com/shop อร่อยมาก', 'https://example.com/shop');
ok('https://th.wikipedia.org/wiki/ไทย', 'https://th.wikipedia.org/wiki/%E0%B9%84%E0%B8%97%E0%B8%A2');
ok('mailto:someone@example.com', 'mailto:someone@example.com');
ok('HTTPS://EXAMPLE.COM/A', 'HTTPS://EXAMPLE.COM/A');

invalid('example');
invalid('example.');
invalid('สวัสดี ครับ');
invalid('https://');
invalid('javascript:alert(1)');

test('ช่องว่างเปล่า', () => assert.equal(readLink('  \n ').state, 'empty'));
test('ชื่อไฟล์มาจากโฮสต์', () => {
  assert.equal(fileStem('https://www.example.com/a'), 'qr-example.com');
  assert.equal(fileStem('mailto:a@b.co'), 'qr-link');
});
