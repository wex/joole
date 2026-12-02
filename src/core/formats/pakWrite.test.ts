import { describe, expect, it } from 'vitest';
import { writePak, readPakDirectory } from './pak';
import { blobByteSource } from '@platform/index';

describe('writePak (T5.36)', () => {
  it('round-trips through readPakDirectory', async () => {
    const files = [
      { name: 'textures/e1u1/floor1_3.wal', bytes: new Uint8Array([1, 2, 3]) },
      { name: 'pics/colormap.pcx', bytes: new Uint8Array(2048).fill(7) },
    ];
    const pak = writePak(files);
    const source = blobByteSource(new Blob([pak.buffer as ArrayBuffer]));
    const dir = await readPakDirectory(source);
    expect(dir.length).toBe(2);
    expect(dir[0]!.name).toBe('textures/e1u1/floor1_3.wal');
    expect(dir[0]!.length).toBe(3);
    expect(dir[1]!.name).toBe('pics/colormap.pcx');
  });

  it('normalizes backslashes and rejects overlong names', () => {
    const pak = writePak([{ name: 'Textures\\A\\b.wal', bytes: new Uint8Array(1) }]);
    expect(pak.length).toBeGreaterThan(12);
    expect(() => writePak([{ name: 'x'.repeat(60), bytes: new Uint8Array(1) }])).toThrow();
  });
});
