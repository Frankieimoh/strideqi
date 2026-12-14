// Getting a photo or PDF ready to send (board 16). A photo is redrawn at most
// 1600 pixels on its longest side and saved as a JPEG before it leaves the
// device: that makes it small enough for a slow connection and drops the
// camera details, including the place it was taken. The server checks again.
export const MAX_SIDE = 1600;
export const MAX_BYTES = 4 * 1024 * 1024;

const readAsDataUrl = (file) => new Promise((resolve, reject) => {
  const reader = new FileReader();
  reader.onload = () => resolve(reader.result);
  reader.onerror = () => reject(new Error('The file could not be read. Choose it again.'));
  reader.readAsDataURL(file);
});

async function loadImage(file) {
  if (typeof createImageBitmap === 'function') {
    try { return await createImageBitmap(file, { imageOrientation: 'from-image' }); } catch { /* fall back below */ }
  }
  const url = URL.createObjectURL(file);
  try {
    return await new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error('This file is not a photo the browser can open.'));
      img.src = url;
    });
  } finally {
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
}

/** A photo file as a resized JPEG data URL with no metadata. */
export async function photoToDataUrl(file) {
  if (!file?.type?.startsWith('image/')) throw new Error('Choose a photo.');
  const img = await loadImage(file);
  const w = img.width;
  const h = img.height;
  const scale = Math.min(1, MAX_SIDE / Math.max(w, h));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(w * scale));
  canvas.height = Math.max(1, Math.round(h * scale));
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  img.close?.();
  for (const quality of [0.85, 0.7, 0.55]) {
    const url = canvas.toDataURL('image/jpeg', quality);
    if (url.length * 0.75 < MAX_BYTES) return url;
  }
  throw new Error('The photo is too big even after shrinking it.');
}

/** An attendance sheet: a photo (made smaller) or a PDF as it is. */
export async function sheetToDataUrl(file) {
  if (file?.type === 'application/pdf') {
    if (file.size > MAX_BYTES) throw new Error('The PDF is too big. The most is 4 MB.');
    return readAsDataUrl(file);
  }
  return photoToDataUrl(file);
}

/** Shows a stored file: fetches it with the sign-in and returns an object URL. */
export async function fileUrl(api, id) {
  const blob = await api(`/evidence/files/${id}`, { as: 'blob' });
  return URL.createObjectURL(blob);
}
