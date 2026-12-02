import type { DecodedImage } from '../core/formats/pcxDecode';

/**
 * Decodes a PNG (or any browser-supported image format) to RGBA8 through
 * the browser's own codecs (T6.14). The core stays DOM-free, so the
 * browser path lives here in the platform layer.
 */
export async function decodeBrowserImage(bytes: Uint8Array, type: string): Promise<DecodedImage> {
  const blob = new Blob([bytes.buffer as ArrayBuffer], { type });
  const bitmap = await createImageBitmap(blob);
  const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
  const context = canvas.getContext('2d');
  if (!context) throw new Error('png: no 2d context');
  context.drawImage(bitmap, 0, 0);
  bitmap.close();
  const data = context.getImageData(0, 0, canvas.width, canvas.height);
  return { width: data.width, height: data.height, rgba: new Uint8Array(data.data.buffer) };
}
