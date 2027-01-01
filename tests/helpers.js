import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// บน GitHub Actions ต้องมีเครื่องมือครบเสมอ ในเครื่องที่ไม่มีให้ข้าม
export function needs(command) {
  const found = spawnSync(command, ['--version']).error === undefined;
  return found || process.env.CI ? false : `ต้องติดตั้ง ${command} ก่อน`;
}

// วาดตารางช่องเป็นรูปขาวดำ ช่องละ scale พิกเซล
export function toGray(modules, scale = 4, quiet = 4) {
  const side = (modules.length + quiet * 2) * scale;
  const gray = Buffer.alloc(side * side, 255);
  for (let y = 0; y < side; y++) {
    for (let x = 0; x < side; x++) {
      if (modules[Math.floor(y / scale) - quiet]?.[Math.floor(x / scale) - quiet]) gray[y * side + x] = 0;
    }
  }
  return { gray, width: side, height: side };
}

export function toImageData({ gray, width, height }) {
  const data = new Uint8ClampedArray(gray.length * 4).fill(255);
  gray.forEach((value, i) => data.fill(value, i * 4, i * 4 + 3));
  return { data, width, height };
}

// อ่านด้วย zbar ซึ่งเป็นตัวสแกนอิสระ
export function zbar({ gray, width, height }) {
  const dir = mkdtempSync(join(tmpdir(), 'qr-'));
  try {
    const file = join(dir, 'qr.pgm');
    writeFileSync(file, Buffer.concat([Buffer.from(`P5\n${width} ${height}\n255\n`), gray]));
    return execFileSync('zbarimg', ['-q', '--raw', '-Sdisable', '-Sqrcode.enable', file], { encoding: 'utf8' }).replace(/\n$/, '');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

// สร้าง QR ด้วย qrencode ซึ่งเป็นตัวสร้างอิสระ
export function qrencode(text, ...options) {
  const art = execFileSync('qrencode', ['-t', 'ASCII', '-m', '0', '-o', '-', ...options, '--', text], { encoding: 'utf8' });
  return art.split('\n').filter((line) => line.trim()).map((line) => Array.from({ length: line.length / 2 }, (_, i) => line[i * 2] === '#'));
}
