const QUIET = 4; // ขอบขาวขั้นต่ำตามมาตรฐาน QR

// พื้นที่ของโลโก้กลาง QR หน่วยเป็นช่อง
// ใช้พื้นที่เท่ากันไม่ว่าโลโก้จะจัตุรัสหรือแนวยาว และไม่ล้ำเข้าไปถึงมุมที่ใช้เล็ง
export function logoBox(size, ratio, scale) {
  const most = size - 16;
  let width = size * scale * Math.sqrt(ratio);
  let height = (size * scale) / Math.sqrt(ratio);
  const shrink = Math.min(1, (most - 0.8) / width, (most - 0.8) / height);
  width *= shrink;
  height *= shrink;
  const odd = (value) => 2 * Math.ceil((value - 1) / 2) + 1;
  const padWidth = odd(width + 0.8);
  const padHeight = odd(height + 0.8);
  return {
    x: (size - width) / 2,
    y: (size - height) / 2,
    width,
    height,
    pad: { x: (size - padWidth) / 2, y: (size - padHeight) / 2, width: padWidth, height: padHeight },
  };
}

// ตารางช่องหลังเว้นที่ให้โลโก้แล้ว
export function clearFor(modules, pad) {
  return modules.map((row, y) => row.map((dark, x) => dark
    && !(x >= pad.x && x < pad.x + pad.width && y >= pad.y && y < pad.y + pad.height)));
}

function darkPath(modules) {
  let path = '';
  modules.forEach((row, y) => {
    for (let x = 0; x < row.length; x++) {
      if (!row[x]) continue;
      let run = 1;
      while (row[x + run]) run++;
      path += `M${x + QUIET} ${y + QUIET}h${run}v1h-${run}z`;
      x += run;
    }
  });
  return path;
}

// logo: { image, src, ratio, scale } หรือ null
export function toSvg(qr, logo = null) {
  const full = qr.size + QUIET * 2;
  const box = logo && logoBox(qr.size, logo.ratio, logo.scale);
  const modules = box ? clearFor(qr.modules, box.pad) : qr.modules;
  const image = box
    ? `<image x="${box.x + QUIET}" y="${box.y + QUIET}" width="${box.width}" height="${box.height}" preserveAspectRatio="none" href="${logo.src}"/>`
    : '';
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${full} ${full}" width="1024" height="1024">`
    + `<g shape-rendering="crispEdges"><path fill="#fff" d="M0 0h${full}v${full}H0z"/><path fill="#000" d="${darkPath(modules)}"/></g>${image}</svg>`;
}

// ทุกช่องกว้างเป็นพิกเซลเต็ม ขอบจึงคม ส่วนที่เหลือเป็นขอบขาว
export function toCanvas(qr, pixels, logo = null) {
  const full = qr.size + QUIET * 2;
  const scale = Math.max(1, Math.floor(pixels / full));
  const side = Math.max(pixels, full * scale);
  const offset = Math.floor((side - qr.size * scale) / 2);
  const box = logo && logoBox(qr.size, logo.ratio, logo.scale);
  const modules = box ? clearFor(qr.modules, box.pad) : qr.modules;
  const canvas = document.createElement('canvas');
  canvas.width = side;
  canvas.height = side;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, side, side);
  ctx.fillStyle = '#000';
  modules.forEach((row, y) => row.forEach((dark, x) => {
    if (dark) ctx.fillRect(offset + x * scale, offset + y * scale, scale, scale);
  }));
  if (box) {
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(logo.image, offset + box.x * scale, offset + box.y * scale, box.width * scale, box.height * scale);
  }
  return canvas;
}

// ช่องละ 0.4 มม. เป็นขนาดที่กล้องมือถือทั่วไปอ่านได้สบาย
export function printWidthCm(qr) {
  const cm = ((qr.size + QUIET * 2) * 0.4) / 10;
  return Math.max(2, Math.ceil(cm * 2) / 2);
}
