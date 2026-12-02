import { convertWalToRgba } from '../src/core/formats/index';
import { decodePcx } from '../src/core/formats/pcxDecode';
import { decodeTga } from '../src/core/formats/tga';
import { writeWal } from '../src/core/formats/walWrite';
import type { TextureWorkerRequest, TextureWorkerResponse } from '../src/core/types/index';

/**
 * The texture conversion worker: a .wal file plus the palette in, an RGBA8
 * ArrayBuffer out as a transferable. All parsing and conversion is the pure
 * core code of core/formats; this file is only the message plumbing. The
 * worker imports nothing outside core/ and game/ (the layer rules).
 */
function respond(message: TextureWorkerResponse, transfer: Transferable[] = []): void {
  postMessage(message, { transfer });
}

onmessage = (event: MessageEvent<TextureWorkerRequest>) => {
  const request = event.data;
  if (request.type === 'import') {
    try {
      const wal = writeWal({
        name: request.name,
        width: request.width,
        height: request.height,
        rgba: new Uint8Array(request.rgba),
        palette: new Uint8Array(request.palette),
        dither: request.dither,
        animname: request.animname,
        flags: request.flags,
        contents: request.contents,
        value: request.value,
      });
      const buffer = wal.buffer.slice(0) as ArrayBuffer;
      respond({ type: 'imported', id: request.id, wal: buffer }, [buffer]);
    } catch (error) {
      respond({
        type: 'error',
        id: request.id,
        message: error instanceof Error ? error.message : String(error),
      });
    }
    return;
  }
  if (request.type === 'decode') {
    try {
      const bytes = new Uint8Array(request.image);
      const decoded = request.format === 'pcx' ? decodePcx(bytes) : decodeTga(bytes);
      const rgba = decoded.rgba.buffer.slice(0) as ArrayBuffer;
      respond(
        { type: 'decoded', id: request.id, width: decoded.width, height: decoded.height, rgba },
        [rgba],
      );
    } catch (error) {
      respond({
        type: 'error',
        id: request.id,
        message: error instanceof Error ? error.message : String(error),
      });
    }
    return;
  }
  if (request.type !== 'convert') {
    return;
  }
  try {
    const result = convertWalToRgba(new Uint8Array(request.wal), new Uint8Array(request.palette));
    // Copy into a fresh buffer: the pixels are the whole message anyway, and
    // the copy is transferable while a subarray view need not be.
    const rgba = result.rgba.buffer.slice(0) as ArrayBuffer;
    respond(
      { type: 'converted', id: request.id, width: result.width, height: result.height, rgba },
      [rgba],
    );
  } catch (error) {
    respond({
      type: 'error',
      id: request.id,
      message: error instanceof Error ? error.message : String(error),
    });
  }
};
