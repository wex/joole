/** A texture converted to RGBA8 pixels, ready for a WebGL upload. */
export interface ConvertedTexture {
  readonly width: number;
  readonly height: number;
  /** width times height times 4 bytes, red, green, blue, alpha order. */
  readonly rgba: Uint8Array;
}

/** Request sent to the texture worker. wal and palette are transferred. */
export interface TextureConvertRequest {
  readonly type: 'convert';
  readonly id: number;
  readonly wal: ArrayBuffer;
  /** The 768 bytes of RGB triples read from pics/colormap.pcx. */
  readonly palette: ArrayBuffer;
}

export interface TextureConvertedResponse {
  readonly type: 'converted';
  readonly id: number;
  readonly width: number;
  readonly height: number;
  readonly rgba: ArrayBuffer;
}

export interface TextureErrorResponse {
  readonly type: 'error';
  readonly id: number;
  readonly message: string;
}

/** Request to quantise rgba8 into a .wal in the texture worker (T6.15). */
export interface TextureImportRequest {
  readonly type: 'import';
  readonly id: number;
  /** RGBA8 pixels, width times height times 4. */
  readonly rgba: ArrayBuffer;
  readonly width: number;
  readonly height: number;
  readonly palette: ArrayBuffer;
  readonly name: string;
  readonly dither: boolean;
  readonly animname: string;
  readonly flags: number;
  readonly contents: number;
  readonly value: number;
}

export interface TextureImportedResponse {
  readonly type: 'imported';
  readonly id: number;
  /** The finished .wal file. */
  readonly wal: ArrayBuffer;
}

/** Request to decode a pcx or tga image to rgba8 in the worker (T6.6i). */
export interface TextureDecodeRequest {
  readonly type: 'decode';
  readonly id: number;
  readonly image: ArrayBuffer;
  readonly format: 'pcx' | 'tga';
}

export interface TextureDecodedResponse {
  readonly type: 'decoded';
  readonly id: number;
  readonly width: number;
  readonly height: number;
  readonly rgba: ArrayBuffer;
}

export type TextureWorkerRequest =
  | TextureConvertRequest
  | TextureImportRequest
  | TextureDecodeRequest;

export type TextureWorkerResponse =
  | TextureConvertedResponse
  | TextureErrorResponse
  | TextureImportedResponse
  | TextureDecodedResponse;
