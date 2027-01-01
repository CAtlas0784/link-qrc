import { encodeQr } from './qr.js';
import { readQr } from './qr-read.js';
import { readLink, fileStem, webAddress } from './link.js';
import { toSvg, toCanvas, printWidthCm } from './render.js';
import { loadImage, drawDown, pixelsOf, pastedImage } from './images.js';
import { DENSITY, byteRoom, pictureLink, readPicture, shrinkPicture } from './picture.js';
import { STICKERS } from './stickers.js';

const $ = (id) => document.getElementById(id);
const message = $('message');
const plate = $('plate');
const code = $('code');
const caption = $('caption');
const printNote = $('print-note');
const check = $('check');
const result = $('result');
const makeButtons = [$('png'), $('svg'), $('copy')];

const canPaste = Boolean(navigator.clipboard?.readText);
const canCopy = Boolean(navigator.clipboard?.write && window.ClipboardItem);
$('copy').hidden = !canCopy;

const MIN_VERSION_WITH_LOGO = 6; // QR เล็กกว่านี้เหลือที่ให้โลโก้น้อยเกินไป
const TIGHT = 0.65; // เสียหายเกินสัดส่วนนี้ถือว่าเหลือเผื่อน้อย

let current = null; // { qr, content, logo }
let logo = null; // { id, image, src, ratio }
let customLogo = null;
let chosen = null; // รูปต้นฉบับในโหมดรูปภาพ
let made = null; // { link, url } รูปที่ย่อแล้ว
let errorTimer;
let checkTimer;

const mode = () => document.querySelector('input[name="mode"]:checked').value;
const density = () => document.querySelector('input[name="density"]:checked').value;
const level = () => document.querySelector('input[name="level"]:checked').value;

function say(text, isError = false) {
  message.textContent = text;
  message.classList.toggle('error', isError);
}

// ---------- ทำ QR ----------

function showEmpty() {
  clearTimeout(checkTimer);
  current = null;
  plate.classList.add('empty');
  code.replaceChildren();
  caption.textContent = 'QR จะขึ้นตรงนี้';
  printNote.textContent = '';
  check.textContent = '';
  makeButtons.forEach((button) => { button.disabled = true; });
}

function activeLogo() {
  return logo && { ...logo, scale: Number($('logo-size').value) / 100 };
}

function readInput(input) {
  if (mode() === 'text') {
    return input.value.trim() ? { state: 'ok', content: input.value } : { state: 'empty' };
  }
  const read = readLink(input.value);
  return { ...read, content: read.link };
}

function update() {
  clearTimeout(errorTimer);
  if (mode() === 'read') return;
  if (mode() === 'picture') {
    showPictureQr();
    return;
  }
  const input = $(mode());
  const entry = input.parentElement;
  entry.querySelector('.clear').hidden = !input.value;
  entry.querySelector('.paste').hidden = Boolean(input.value) || !canPaste;
  result.textContent = '';
  input.setAttribute('aria-invalid', 'false');

  const fail = (text) => {
    say(text, true);
    input.setAttribute('aria-invalid', 'true');
  };

  const read = readInput(input);
  if (read.state !== 'ok') {
    showEmpty();
    say('');
    if (read.state === 'invalid') {
      // รอให้พิมพ์จบก่อน จะได้ไม่ขึ้นเตือนระหว่างพิมพ์
      errorTimer = setTimeout(() => fail('ลิงก์ยังไม่ครบ เช่น example.com/menu ถ้าเป็นข้อความธรรมดา ให้เลือกข้อความด้านบน'), 700);
    }
    return;
  }

  const wanted = logo ? 'H' : level();
  let qr;
  try {
    qr = encodeQr(read.content, wanted, logo ? MIN_VERSION_WITH_LOGO : 1);
  } catch {
    showEmpty();
    fail(mode() === 'text'
      ? 'ข้อความยาวเกินกว่าที่ QR เก็บได้ ภาษาไทยเก็บได้ราว 980 ตัวอักษร'
      : 'ลิงก์ยาวเกินกว่าที่ QR เก็บได้ ลองใช้ลิงก์ย่อ');
    return;
  }

  showQr(qr, read.content, activeLogo(), read.content);

  if (!logo && wanted === 'H' && qr.level !== 'H') say('เนื้อหายาวเกินแบบทนรอย จึงใช้แบบที่จุได้มากกว่าแทน');
  else if (read.added) say('เติม https:// ให้แล้ว');
  else say('');

  clearTimeout(checkTimer);
  if (logo) checkTimer = setTimeout(checkScan, 120);
  else check.textContent = '';
}

function showQr(qr, content, usedLogo, label) {
  current = { qr, content, logo: usedLogo };
  plate.classList.remove('empty');
  code.innerHTML = toSvg(qr, usedLogo);
  code.firstElementChild.setAttribute('role', 'img');
  code.firstElementChild.setAttribute('aria-label', `QR สำหรับ ${label}`);
  caption.textContent = label;
  printNote.textContent = `ถ้าจะพิมพ์ ให้กว้างอย่างน้อย ${printWidthCm(qr)} ซม.`;
  makeButtons.forEach((button) => { button.disabled = false; });
}

// โลโก้บังลายบางส่วน จึงอ่าน QR ที่วาดเสร็จแล้วจริงๆ ว่ายังได้เนื้อหาเดิม
function checkScan() {
  const { qr, content, logo: used } = current;
  const read = readQr(pixelsOf(toCanvas(qr, (qr.size + 8) * 6, used)));
  const works = read?.text === content;
  check.classList.toggle('warn', !works || read.strain > TIGHT);
  if (!works) check.textContent = 'สแกนไม่ติด ลดขนาดโลโก้ลงก่อนนำไปใช้';
  else if (read.strain > TIGHT) check.textContent = 'สแกนได้ แต่เผื่อรอยเปื้อนน้อย ลองลดขนาดลง';
  else check.textContent = 'ลองอ่านแล้ว สแกนได้';
}

// ---------- รูปภาพเป็น QR ----------

const HOME = location.origin + location.pathname;

function showPictureQr() {
  result.textContent = '';
  if (!made) {
    showEmpty();
    return;
  }
  showQr(encodeQr(made.link, 'L'), made.link, null, 'สแกนแล้วเปิดเว็บนี้พร้อมรูป');
  clearTimeout(checkTimer);
  checkTimer = setTimeout(() => {
    const { qr, content } = current;
    const works = readQr(pixelsOf(toCanvas(qr, (qr.size + 8) * 4)))?.text === content;
    check.classList.toggle('warn', !works);
    check.textContent = works ? 'ลองอ่านแล้ว ได้รูปเดิมกลับมา' : 'อ่านกลับไม่ได้ ลองเลือกแบบที่สแกนง่ายกว่านี้';
  }, 120);
}

let shrinkRun = 0;
async function makePicture() {
  const run = ++shrinkRun;
  if (made) URL.revokeObjectURL(made.url);
  made = null;
  showEmpty();
  if (!chosen) return;
  say('กำลังย่อรูป');
  let small = null;
  try {
    small = await shrinkPicture(chosen, byteRoom(HOME, DENSITY[density()]));
  } catch { /* แจ้งด้านล่าง */ }
  if (run !== shrinkRun) return; // มีรูปหรือตัวเลือกใหม่กว่าแล้ว
  if (!small) {
    $('compare').hidden = true;
    say('ย่อรูปนี้ให้พอดีไม่ได้ ลองใช้รูปอื่น', true);
    return;
  }
  made = { link: pictureLink(HOME, small.bytes), url: URL.createObjectURL(new Blob([small.bytes], { type: small.type })) };
  $('after').src = made.url;
  $('compare').hidden = false;
  if (mode() !== 'picture') return;
  say(`รูปใน QR กว้าง ${small.width} สูง ${small.height} พิกเซล`);
  showPictureQr();
}

async function usePicture(file) {
  try {
    chosen = drawDown(await loadImage(file), 1280);
  } catch {
    say('เปิดรูปนี้ไม่ได้ ลองใช้ไฟล์ PNG หรือ JPG', true);
    return;
  }
  const before = $('before');
  before.width = chosen.width;
  before.height = chosen.height;
  before.getContext('2d').drawImage(chosen, 0, 0);
  await makePicture();
}

document.querySelectorAll('input[name="density"]').forEach((radio) => radio.addEventListener('change', makePicture));

// ---------- โลโก้และสติกเกอร์ ----------

function drawStickers() {
  const tiles = [{ id: '', name: 'ไม่ใส่' }, ...STICKERS, ...(customLogo ? [{ id: 'custom', name: 'รูปของคุณ', src: customLogo.src }] : [])];
  $('stickers').replaceChildren(...tiles.map((tile) => {
    const label = document.createElement('label');
    const radio = document.createElement('input');
    radio.type = 'radio';
    radio.name = 'sticker';
    radio.value = tile.id;
    radio.checked = tile.id === (logo?.id ?? '');
    radio.setAttribute('aria-label', tile.name);
    radio.addEventListener('change', () => chooseSticker(tile.id));
    const face = document.createElement('span');
    face.title = tile.name;
    if (tile.id) {
      const image = document.createElement('img');
      image.alt = '';
      image.src = tile.src ?? stickerUrl(tile);
      face.append(image);
    } else {
      face.textContent = 'ไม่ใส่';
    }
    label.append(radio, face);
    return label;
  }));
}

function stickerUrl({ svg }) {
  return `data:image/svg+xml,${encodeURIComponent(svg)}`;
}

function useLogo(next) {
  logo = next;
  $('logo-size-row').hidden = !logo;
  $('levels').disabled = Boolean(logo);
  $('levels').querySelector('legend').textContent = logo ? 'ชนิดของลาย (มีโลโก้ จึงใช้แบบทนรอยให้เอง)' : 'ชนิดของลาย';
  update();
}

async function chooseSticker(id) {
  if (!id) useLogo(null);
  else if (id === 'custom') useLogo(customLogo);
  else {
    const src = stickerUrl(STICKERS.find((sticker) => sticker.id === id));
    const image = await loadImage(src);
    if (document.querySelector('input[name="sticker"]:checked')?.value === id) useLogo({ id, image, src, ratio: 1 });
  }
}

async function useOwnLogo(file) {
  try {
    const canvas = drawDown(await loadImage(file), 640);
    const ratio = Math.min(5, Math.max(0.2, canvas.width / canvas.height));
    customLogo = { id: 'custom', image: canvas, src: canvas.toDataURL('image/png'), ratio };
  } catch {
    check.classList.add('warn');
    check.textContent = 'เปิดรูปนี้ไม่ได้ ลองใช้ไฟล์ PNG หรือ JPG';
    return;
  }
  useLogo(customLogo);
  drawStickers();
}

$('logo-file').addEventListener('change', (event) => {
  const [file] = event.target.files;
  event.target.value = ''; // เลือกไฟล์เดิมซ้ำได้
  if (file) useOwnLogo(file);
});
$('logo-size').addEventListener('input', update);

// ---------- บันทึกและคัดลอก ----------

function save(blob, extension) {
  const anchor = document.createElement('a');
  anchor.href = URL.createObjectURL(blob);
  anchor.download = `${{ text: 'qr-text', picture: 'qr-picture' }[mode()] ?? fileStem(current.content)}.${extension}`;
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(anchor.href), 10_000);
}

function pngBlob() {
  const canvas = toCanvas(current.qr, Number($('size').value), current.logo);
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('toBlob'))), 'image/png');
  });
}

$('png').addEventListener('click', async () => {
  try {
    save(await pngBlob(), 'png');
  } catch {
    result.textContent = 'สร้างไฟล์ PNG ไม่สำเร็จ ลองเลือกขนาดเล็กลง';
  }
});

$('svg').addEventListener('click', () => save(new Blob([toSvg(current.qr, current.logo)], { type: 'image/svg+xml' }), 'svg'));

$('copy').addEventListener('click', async () => {
  try {
    // ส่ง promise เข้าไปตรงๆ เพราะ Safari ต้องเรียก write ทันทีที่กด
    await navigator.clipboard.write([new ClipboardItem({ 'image/png': pngBlob() })]);
    result.textContent = 'คัดลอกรูปแล้ว';
  } catch {
    result.textContent = 'คัดลอกรูปไม่ได้ในเบราว์เซอร์นี้ ใช้ดาวน์โหลด PNG แทน';
  }
});

// ---------- อ่าน QR จากรูป ----------

let decoded = null;
let pictureUrl = null;

function showDecoded(text) {
  decoded = text;
  const picture = text === null ? null : readPicture(text);
  const address = text === null || picture ? null : webAddress(text);
  $('shot-plate').classList.toggle('found', text !== null);
  $('shot-plate').classList.toggle('with-picture', Boolean(picture));
  $('decoded').textContent = text === null ? 'สิ่งที่อยู่ใน QR จะขึ้นตรงนี้' : text || 'QR นี้ไม่มีข้อความ';

  if (pictureUrl) URL.revokeObjectURL(pictureUrl);
  pictureUrl = picture && URL.createObjectURL(new Blob([picture.bytes], { type: picture.type }));
  $('picture').hidden = !picture;
  $('save-picture').hidden = !picture;
  if (picture) {
    $('picture').src = pictureUrl;
    $('save-picture').href = pictureUrl;
    $('save-picture').download = `picture.${picture.type === 'image/webp' ? 'webp' : 'jpg'}`;
    $('decoded').textContent = 'รูปนี้มาจากข้อมูลใน QR';
  } else {
    $('picture').removeAttribute('src');
  }

  $('copy-text').disabled = !text;
  $('copy-text').hidden = Boolean(picture);
  $('remake').disabled = !text;
  $('remake').hidden = Boolean(picture);
  $('open').hidden = !address;
  if (address) $('open').href = address.href;
  else $('open').removeAttribute('href');
  $('host').textContent = address ? `จะพาไปที่ ${address.hostname}` : '';
  $('read-result').textContent = '';
}

$('picture').addEventListener('error', () => {
  if (!pictureUrl) return;
  showDecoded(null);
  say('ข้อมูลรูปใน QR นี้ไม่ครบ จึงเปิดรูปไม่ได้', true);
});

// สแกน QR รูปด้วยกล้องมือถือแล้วมาถึงหน้านี้ พร้อมข้อมูลรูปหลัง #
function openFromAddress() {
  if (!location.hash.startsWith('#i=')) return;
  document.querySelector('input[name="mode"][value="read"]').checked = true;
  switchMode();
  if (!readPicture(location.href)) {
    say('ลิงก์รูปนี้ไม่ครบ ลองสแกน QR อีกครั้ง', true);
    return;
  }
  $('shot').hidden = true;
  $('shot-plate').classList.remove('empty');
  $('shot-plate').classList.add('bare');
  showDecoded(location.href);
  say('นี่คือรูปจาก QR ที่คุณสแกน');
}
window.addEventListener('hashchange', openFromAddress);

function outline(canvas, corners) {
  const ctx = canvas.getContext('2d');
  ctx.beginPath();
  corners.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
  ctx.closePath();
  ctx.lineJoin = 'round';
  ctx.lineWidth = Math.max(3, Math.max(canvas.width, canvas.height) / 90);
  ctx.strokeStyle = '#f0a500';
  ctx.stroke();
}

async function readPhoto(file) {
  showDecoded(null);
  $('shot-plate').classList.remove('bare');
  say('กำลังอ่านรูป');
  let canvas;
  try {
    canvas = drawDown(await loadImage(file), 2600);
  } catch {
    $('shot').hidden = true;
    $('shot-plate').classList.add('empty');
    say('เปิดรูปนี้ไม่ได้ ลองใช้ไฟล์ PNG หรือ JPG', true);
    return;
  }
  await new Promise((resolve) => { setTimeout(resolve, 30); }); // ให้ข้อความขึ้นจอก่อนเริ่มคำนวณ
  const read = readQr(pixelsOf(canvas));
  if (read) outline(canvas, read.corners);

  const shot = $('shot');
  shot.width = canvas.width;
  shot.height = canvas.height;
  shot.getContext('2d').drawImage(canvas, 0, 0);
  shot.hidden = false;
  $('shot-plate').classList.remove('empty');
  if (!read) {
    $('decoded').textContent = 'ไม่พบ QR ในรูปนี้';
    say('หา QR ไม่เจอ ลองครอปให้เหลือแค่ QR หรือถ่ายใหม่ให้ชัดและตรงขึ้น', true);
    return;
  }
  say('');
  showDecoded(read.text);
}

// ---------- เลือก ลาก หรือวางรูป ----------

const takePhoto = { picture: usePicture, read: readPhoto };

for (const [name, input] of [['picture', $('picture-file')], ['read', $('photo')]]) {
  const take = takePhoto[name];
  const drop = $(`${name}-field`).querySelector('.drop');
  input.addEventListener('change', () => {
    const [file] = input.files;
    input.value = '';
    if (file) take(file);
  });
  drop.addEventListener('dragover', (event) => {
    event.preventDefault();
    drop.classList.add('over');
  });
  drop.addEventListener('dragleave', () => drop.classList.remove('over'));
  drop.addEventListener('drop', (event) => {
    event.preventDefault();
    drop.classList.remove('over');
    const [file] = event.dataTransfer.files;
    if (file) take(file);
  });
}

document.addEventListener('paste', (event) => {
  const file = pastedImage(event);
  const take = takePhoto[mode()];
  if (!take || !file) return;
  event.preventDefault();
  take(file);
});

$('copy-text').addEventListener('click', async () => {
  try {
    await navigator.clipboard.writeText(decoded);
    $('read-result').textContent = 'คัดลอกแล้ว';
  } catch {
    $('read-result').textContent = 'คัดลอกไม่ได้ในเบราว์เซอร์นี้ กดค้างที่ข้อความเพื่อเลือกแทน';
  }
});

$('remake').addEventListener('click', () => {
  const target = webAddress(decoded) ? 'link' : 'text';
  $(target).value = decoded;
  document.querySelector(`input[name="mode"][value="${target}"]`).checked = true;
  switchMode();
  window.scrollTo({ top: 0 });
});

// ---------- สลับโหมดและช่องกรอก ----------

function switchMode() {
  const now = mode();
  for (const name of ['link', 'text', 'picture', 'read']) $(`${name}-field`).hidden = name !== now;
  $('maker').hidden = now === 'read';
  $('options').hidden = now === 'read';
  $('reader').hidden = now !== 'read';
  $('logo').hidden = now === 'picture';
  $('levels').hidden = now === 'picture';
  $('densities').hidden = now !== 'picture';
  say('');
  update();
}

document.querySelectorAll('input[name="mode"]').forEach((radio) => radio.addEventListener('change', () => {
  if (location.hash) history.replaceState(null, '', HOME); // เปิดหน้านี้ซ้ำจะได้ไม่กลับไปที่รูปเดิม
  switchMode();
}));
document.querySelectorAll('input[name="level"]').forEach((radio) => radio.addEventListener('change', update));

for (const input of [$('link'), $('text')]) {
  input.addEventListener('input', update);
  input.parentElement.querySelector('.clear').addEventListener('click', () => {
    input.value = '';
    update();
    input.focus();
  });
  input.parentElement.querySelector('.paste').addEventListener('click', async () => {
    try {
      input.value = await navigator.clipboard.readText();
      update();
    } catch {
      say('เบราว์เซอร์ไม่ให้อ่านคลิปบอร์ด กดค้างในช่องแล้วเลือกวางแทน', true);
    }
    input.focus();
  });
}

$('link').addEventListener('keydown', (event) => {
  // ลิงก์มีบรรทัดเดียว Enter จึงใช้ปิดแป้นพิมพ์แทนการขึ้นบรรทัดใหม่
  if (event.key === 'Enter' && !event.isComposing) {
    event.preventDefault();
    event.target.blur();
  }
});

drawStickers();
switchMode();
openFromAddress();
