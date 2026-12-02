import type {
  TextureDecodeRequest,
  ConvertedTexture,
  TextureConvertRequest,
  TextureImportRequest,
  TextureWorkerResponse,
} from '@core/types/index';

/**
 * The minimal slice of the Worker interface the client uses, structural so
 * tests can substitute a fake worker in Node.
 */
export interface WorkerLike {
  postMessage(message: unknown, transfer?: Transferable[]): void;
  terminate(): void;
  onmessage: ((event: MessageEvent<TextureWorkerResponse>) => void) | null;
  onerror: ((event: ErrorEvent) => void) | null;
}

export type WorkerFactory = () => WorkerLike;

/** The production factory: the worker bundle built by Vite. */
export function createTextureWorker(): WorkerLike {
  return new Worker(new URL('../../workers/texture.worker.ts', import.meta.url), {
    type: 'module',
  }) as unknown as WorkerLike;
}

// The two request kinds answer with disjoint types, so the resolve is
// stored through a cast; the call sites know which is which.
interface Pending {
  resolve: (value: unknown) => void;
  reject: (error: Error) => void;
}

/** The inputs of a .wal import, rgb pixels as rgba8 (T6.15). */
export interface ImportTextureInput {
  readonly rgba: ArrayBuffer;
  readonly width: number;
  readonly height: number;
  readonly palette: ArrayBuffer;
  readonly name: string;
  readonly dither?: boolean;
  readonly animname?: string;
  readonly flags?: number;
  readonly contents?: number;
  readonly value?: number;
}

/**
 * The worker client: one texture worker behind a promise interface. The
 * conversion requests carry transferable buffers, so the caller's copy is
 * neutered and the answer comes back without copying. Requests are answered
 * in any order and matched by id.
 */
export class TextureClient {
  private readonly worker: WorkerLike;
  private nextId = 1;
  private readonly pending = new Map<number, Pending>();

  constructor(factory: WorkerFactory = createTextureWorker) {
    this.worker = factory();
    this.worker.onmessage = (event) => this.handleMessage(event.data);
    this.worker.onerror = (event) => {
      const error = new Error(event.message || 'texture worker failed');
      for (const pending of this.pending.values()) {
        pending.reject(error);
      }
      this.pending.clear();
    };
  }

  /** Converts a .wal file to RGBA8. Both buffers are transferred away. */
  convert(wal: ArrayBuffer, palette: ArrayBuffer): Promise<ConvertedTexture> {
    const id = this.nextId++;
    const request: TextureConvertRequest = { type: 'convert', id, wal, palette };
    return new Promise<ConvertedTexture>((resolve, reject) => {
      this.pending.set(id, { resolve: resolve as (value: unknown) => void, reject });
      this.worker.postMessage(request, [wal, palette]);
    });
  }

  /** Quantises rgba8 to a .wal file. The buffers are transferred away. */
  importTexture(input: ImportTextureInput): Promise<ArrayBuffer> {
    const id = this.nextId++;
    const request: TextureImportRequest = {
      type: 'import',
      id,
      rgba: input.rgba,
      width: input.width,
      height: input.height,
      palette: input.palette,
      name: input.name,
      dither: input.dither ?? false,
      animname: input.animname ?? '',
      flags: input.flags ?? 0,
      contents: input.contents ?? 0,
      value: input.value ?? 0,
    };
    return new Promise<ArrayBuffer>((resolve, reject) => {
      this.pending.set(id, { resolve: resolve as (value: unknown) => void, reject });
      this.worker.postMessage(request, [input.rgba, input.palette]);
    });
  }

  /** Decodes a pcx or tga image to RGBA8 (T6.6i). The buffer is transferred. */
  decode(image: ArrayBuffer, format: 'pcx' | 'tga'): Promise<ConvertedTexture> {
    const id = this.nextId++;
    const request: TextureDecodeRequest = { type: 'decode', id, image, format };
    return new Promise<ConvertedTexture>((resolve, reject) => {
      this.pending.set(id, { resolve: resolve as (value: unknown) => void, reject });
      this.worker.postMessage(request, [image]);
    });
  }

  terminate(): void {
    this.worker.terminate();
    const error = new Error('texture worker terminated');
    for (const pending of this.pending.values()) {
      pending.reject(error);
    }
    this.pending.clear();
  }

  private handleMessage(message: TextureWorkerResponse): void {
    const pending = this.pending.get(message.id);
    if (!pending) {
      return;
    }
    this.pending.delete(message.id);
    if (message.type === 'converted') {
      pending.resolve({
        width: message.width,
        height: message.height,
        rgba: new Uint8Array(message.rgba),
      });
    } else if (message.type === 'imported') {
      pending.resolve(message.wal);
    } else if (message.type === 'decoded') {
      pending.resolve({
        width: message.width,
        height: message.height,
        rgba: new Uint8Array(message.rgba),
      });
    } else {
      pending.reject(new Error(message.message));
    }
  }
}
