import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { runQbsp3Oracle } from '../../tests/compiler/runQbsp3';
import { EditorApp } from './editor';

function makeApp(): EditorApp {
  return new EditorApp({
    inflate: (data) => Promise.resolve(data),
    textureClient: {
      convert: () => Promise.reject(new Error('textures are not needed')),
    },
  });
}

describe('EditorApp BSP opening', () => {
  it('routes .bsp files through binary recovery and keeps the document untouched for invalid input', async () => {
    const app = makeApp();
    const before = app.document;
    expect(await app.openMapFile(new File([new Uint8Array(20)], 'bad.bsp'))).toBe(false);
    expect(app.document).toBe(before);

    const mapText = readFileSync('tests/fixtures/uvparity.map', 'utf8');
    const qbsp = await runQbsp3Oracle(mapText, 'app-bsp-open', ['e2u1/mine10_1']);
    const copy = new ArrayBuffer(qbsp.bsp.byteLength);
    new Uint8Array(copy).set(qbsp.bsp);
    expect(await app.openMapFile(new File([copy], 'recovered.bsp'))).toBe(true);
    expect(app.mapName).toBe('recovered.bsp');
    expect(app.document).not.toBe(before);
    expect(app.logEntries().some((entry) => entry.text.includes('Opened BSP recovered.bsp'))).toBe(
      true,
    );
    expect(app.logEntries().some((entry) => entry.text.includes('BSP recovery is lossy'))).toBe(
      true,
    );
  }, 30000);
});
