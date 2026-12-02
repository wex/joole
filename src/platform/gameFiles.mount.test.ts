import { describe, expect, it } from 'vitest';
import { detectDirectoryMount } from './gameFiles';

describe('detectDirectoryMount (T4.4)', () => {
  it('a directory with textures/ mounts at the root', () => {
    expect(detectDirectoryMount(['textures/e2u1/x.wal'])).toEqual({ mount: '' });
  });

  it('pics/, env/, models/ and sound/ also mark a game directory', () => {
    for (const dir of ['pics/x.pcx', 'env/unit1_rt.pcx', 'models/x.md2', 'sound/x.wav']) {
      expect(detectDirectoryMount([dir])).toEqual({ mount: '' });
    }
  });

  it('bare .wal files at any depth mount at textures/', () => {
    expect(detectDirectoryMount(['e2u1/x.wal'])).toEqual({ mount: 'textures/' });
    expect(detectDirectoryMount(['x.wal'])).toEqual({ mount: 'textures/' });
    expect(detectDirectoryMount(['deep/nested/path/x.wal'])).toEqual({ mount: 'textures/' });
  });

  it('rejects a directory without game content, naming what was looked for', () => {
    const result = detectDirectoryMount(['readme.txt', 'docs/manual.pdf']);
    expect('error' in result && result.error).toContain('textures/');
  });

  it('matches case-insensitively and with backslashes', () => {
    expect(detectDirectoryMount(['TEXTURES\\e2u1\\x.WAL'])).toEqual({ mount: '' });
  });
});
