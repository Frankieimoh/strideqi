// Evidence files: before and after photos on a plan, and the attendance sheet
// of a CQI meeting (agreed 14 December 2026, mockup board 16).
//
// Safeguards:
// - The page shrinks each photo to at most 1600 pixels and turns it into a
//   JPEG before it is sent, which drops the camera details. The server checks
//   it is really a JPEG and removes any metadata block that is still there
//   (EXIF holds the place a photo was taken), so no location is ever kept.
// - Only JPEG photos, and PDF for an attendance sheet. At most 4 MB a file.
// - Files are kept in a folder on the server (UPLOAD_DIR, default
//   backend/uploads), under a random name. They can move to cloud storage
//   later without changing the database: storage_key is the file name.
// - Who can see a file follows the plan or the facility, and every view or
//   download is written to document_access_logs.
import { randomUUID } from 'node:crypto';
import { mkdir, readFile, unlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const MAX_FILE_BYTES = 4 * 1024 * 1024;
export const MAX_PHOTO_SIDE = 1600;

const here = path.dirname(fileURLToPath(import.meta.url));
export const uploadDir = () => process.env.UPLOAD_DIR || path.resolve(here, '../../../uploads');

const TYPES = {
  'image/jpeg': { ext: 'jpg', magic: (b) => b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff },
  'application/pdf': { ext: 'pdf', magic: (b) => b.length > 4 && b.subarray(0, 5).toString('latin1') === '%PDF-' }
};

/**
 * Reads "data:<type>;base64,<data>" into { mime, buffer }, or returns
 * { problem } in plain words. allowed lists the types this upload accepts.
 */
export function parseDataUrl(value, allowed = ['image/jpeg']) {
  const m = /^data:([a-z/+.-]+);base64,([A-Za-z0-9+/=\s]+)$/.exec(String(value || ''));
  if (!m) return { problem: 'The file did not arrive. Choose it again.' };
  const mime = m[1].toLowerCase();
  if (!allowed.includes(mime) || !TYPES[mime]) {
    return { problem: allowed.includes('application/pdf') ? 'Send a photo or a PDF.' : 'Send a photo (JPEG).' };
  }
  const buffer = Buffer.from(m[2], 'base64');
  if (!buffer.length) return { problem: 'The file is empty.' };
  if (buffer.length > MAX_FILE_BYTES) return { problem: 'The file is too big. The most is 4 MB.' };
  if (!TYPES[mime].magic(buffer)) return { problem: 'This is not a real photo or PDF file.' };
  return { mime, buffer };
}

/**
 * Removes the metadata blocks from a JPEG: APP1 to APP15 (EXIF with the GPS
 * place and camera details, XMP, and so on) and comments. Keeps APP0 (JFIF)
 * and everything needed to show the picture.
 */
export function stripJpegMetadata(buffer) {
  if (!(buffer[0] === 0xff && buffer[1] === 0xd8)) return buffer;
  const parts = [buffer.subarray(0, 2)];
  let i = 2;
  while (i + 4 <= buffer.length) {
    if (buffer[i] !== 0xff) return buffer; // not a marker: leave the file as it was
    const marker = buffer[i + 1];
    if (marker === 0xda) { // start of scan: the picture data runs to the end
      parts.push(buffer.subarray(i));
      return Buffer.concat(parts);
    }
    if (marker === 0xd8 || (marker >= 0xd0 && marker <= 0xd7) || marker === 0x01 || marker === 0xff) {
      parts.push(buffer.subarray(i, i + 2));
      i += 2;
      continue;
    }
    const length = buffer.readUInt16BE(i + 2);
    const end = i + 2 + length;
    if (end > buffer.length) return buffer;
    const drop = (marker >= 0xe1 && marker <= 0xef) || marker === 0xfe;
    if (!drop) parts.push(buffer.subarray(i, end));
    i = end;
  }
  return Buffer.concat(parts);
}

/** Saves the file under a random name and returns the storage key. */
export async function storeFile({ mime, buffer }) {
  const clean = mime === 'image/jpeg' ? stripJpegMetadata(buffer) : buffer;
  const key = `${randomUUID()}.${TYPES[mime].ext}`;
  await mkdir(uploadDir(), { recursive: true });
  await writeFile(path.join(uploadDir(), key), clean, { flag: 'wx' });
  return { key, size: clean.length };
}

const safeKey = (key) => /^[0-9a-f-]{36}\.(jpg|pdf)$/.test(key);

export async function readStoredFile(key) {
  if (!safeKey(key)) throw new Error('Bad storage key');
  return readFile(path.join(uploadDir(), key));
}

export async function removeStoredFile(key) {
  if (!safeKey(key)) return;
  await unlink(path.join(uploadDir(), key)).catch(() => {});
}

/** Writes who opened a file. */
export async function logFileAccess(client, attachmentId, userId, action = 'view') {
  await client.query(
    'INSERT INTO document_access_logs (attachment_id, user_id, action) VALUES ($1, $2, $3)',
    [attachmentId, userId, action]
  );
}
