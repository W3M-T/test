'use client';
/**
 * Turns a picked photo into a square 512 px JPEG in the browser: centre-cropped, rotated the way
 * the phone took it, and re-encoded, which also drops EXIF metadata such as GPS location.
 */
export const AVATAR_SIZE = 512;

export async function squareJpeg(file: Blob, size = AVATAR_SIZE, quality = 0.85): Promise<Blob> {
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
  } catch {
    throw new Error('Couldn’t read that photo. Try a JPEG or PNG.');
  }
  const side = Math.min(bitmap.width, bitmap.height);
  const sx = (bitmap.width - side) / 2;
  const sy = (bitmap.height - side) / 2;
  const out = Math.min(size, side);
  const canvas = document.createElement('canvas');
  canvas.width = out;
  canvas.height = out;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Your browser couldn’t prepare that photo.');
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(bitmap, sx, sy, side, side, 0, 0, out, out);
  bitmap.close();
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', quality));
  if (!blob) throw new Error('Your browser couldn’t prepare that photo.');
  return blob;
}
