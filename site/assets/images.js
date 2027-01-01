// โหลดรูปจากไฟล์หรือ URL ภายในหน้า รูปไม่ถูกส่งออกจากเครื่อง

export async function loadImage(source) {
  const url = typeof source === 'string' ? source : URL.createObjectURL(source);
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    return image;
  } finally {
    if (typeof source !== 'string') URL.revokeObjectURL(url);
  }
}

// วาดลง canvas ให้ด้านยาวไม่เกิน limit
export function drawDown(image, limit) {
  // ไฟล์ SVG บางไฟล์ไม่ระบุขนาด
  const width = image.naturalWidth || limit;
  const height = image.naturalHeight || limit;
  const scale = Math.min(1, limit / Math.max(width, height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(width * scale));
  canvas.height = Math.max(1, Math.round(height * scale));
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
  return canvas;
}

export function pixelsOf(canvas) {
  return canvas.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, canvas.width, canvas.height);
}

export function pastedImage(event) {
  return [...(event.clipboardData?.files ?? [])].find((file) => file.type.startsWith('image/')) ?? null;
}
