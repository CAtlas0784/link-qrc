// แปลงสิ่งที่ผู้ใช้วางให้เป็นลิงก์ที่พร้อมใส่ใน QR
// คืน { state: 'empty' | 'invalid' | 'ok', link, added }

const SCHEME = /^(https?|ftp|line|tg|whatsapp|market|itms-apps):\/\//i;
const CONTACT = /^(mailto|tel|sms):\S+$/i;

export function readLink(input) {
  let text = input.trim();
  if (!text) return { state: 'empty' };

  // ข้อความที่แชร์มาจากแอปมักมีคำอธิบายติดมาด้วย จึงหยิบเฉพาะลิงก์แรก
  if (/\s/.test(text)) {
    const found = text.match(/https?:\/\/\S+/i);
    if (!found) return { state: 'invalid' };
    text = found[0];
  }

  if (CONTACT.test(text)) return { state: 'ok', link: text, added: false };

  const added = !SCHEME.test(text);
  const link = added ? `https://${text}` : text;
  let url;
  try {
    url = new URL(link);
  } catch {
    return { state: 'invalid' };
  }
  if (/^https?:$/.test(url.protocol)) {
    const labels = url.hostname.split('.');
    const complete = labels.length > 1 && labels.every(Boolean);
    if (!complete && url.hostname !== 'localhost' && !url.hostname.startsWith('[')) return { state: 'invalid' };
  }

  // ลิงก์ที่มีอักษรไทยต้องเข้ารหัสก่อน เครื่องสแกนบางรุ่นอ่านอักษรไทยตรงๆ ไม่ได้
  const ascii = /^[\x21-\x7e]+$/.test(link);
  return { state: 'ok', link: ascii ? link : url.href, added };
}

// ชื่อโฮสต์สำหรับตั้งชื่อไฟล์
export function fileStem(link) {
  let host = '';
  try {
    host = new URL(link).hostname;
  } catch { /* ใช้ชื่อกลางแทน */ }
  const safe = host.replace(/^www\./, '').replace(/[^a-z0-9.-]/gi, '');
  return safe ? `qr-${safe}` : 'qr-link';
}

// ข้อความที่อ่านจาก QR เป็นที่อยู่เว็บทั้งก้อนหรือไม่ คืน URL หรือ null
// รับเฉพาะ http และ https เพื่อไม่ให้ QR สั่งเปิดอย่างอื่น
export function webAddress(text) {
  const trimmed = text.trim();
  if (!/^https?:\/\/\S+$/i.test(trimmed)) return null;
  try {
    return new URL(trimmed);
  } catch {
    return null;
  }
}
