import { createSignal, For, Show } from 'solid-js';
import { FloatingWindow } from './FloatingWindow';
import type { WindowRect } from '@app/windowGeometry';
import type { ImportResizeRule } from '@app/textureImport';
import { decodePcx } from '@core/formats/pcxDecode';
import { decodeTga } from '@core/formats/tga';
import { decodeBrowserImage } from '@platform/pngDecode';
import { planImport, resizeRgba, type ImportPlan } from '@app/textureImport';
import styles from './ImportTexturesWindow.module.css';

export interface ImportResult {
  readonly path: string;
  readonly wal: ArrayBuffer;
}

export interface ImportTexturesWindowProps {
  readonly onClose: () => void;
  readonly geometry: WindowRect | null;
  readonly onGeometry: (rect: WindowRect) => void;
  /** The 768-byte game palette. */
  readonly palette: Uint8Array;
  /** Existing texture stems in the target directory. */
  readonly existingIn: (directory: string) => string[];
  /** Quantises one image in the texture worker; the buffers are copied first. */
  readonly quantise: (input: {
    rgba: ArrayBuffer;
    width: number;
    height: number;
    name: string;
    dither: boolean;
    flags: number;
    contents: number;
    value: number;
  }) => Promise<ArrayBuffer>;
  /** Stores the finished wals in the Imported textures source. */
  readonly store: (files: readonly ImportResult[]) => Promise<void>;
  readonly log: (kind: 'ok' | 'error', message: string) => void;
}

interface Entry {
  readonly fileName: string;
  readonly width: number;
  readonly height: number;
  readonly rgba: Uint8Array;
  readonly error: string | null;
}

async function decodeFile(file: File): Promise<Entry> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  const lower = file.name.toLowerCase();
  try {
    if (lower.endsWith('.pcx')) {
      const image = decodePcx(bytes);
      return { fileName: file.name, ...image, error: null };
    }
    if (lower.endsWith('.tga')) {
      const image = decodeTga(bytes);
      return { fileName: file.name, ...image, error: null };
    }
    const type = lower.endsWith('.png') ? 'image/png' : '';
    const image = await decodeBrowserImage(bytes, type);
    return { fileName: file.name, ...image, error: null };
  } catch (error) {
    return {
      fileName: file.name,
      width: 0,
      height: 0,
      rgba: new Uint8Array(0),
      error: error instanceof Error ? error.message : String(error),
    };
  }
}

/** A small nearest-neighbour thumbnail as a data-url-free canvas paint. */
function paint(canvas: HTMLCanvasElement, rgba: Uint8Array, width: number, height: number): void {
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d');
  if (!context) return;
  const data = new ImageData(new Uint8ClampedArray(rgba), width, height);
  context.putImageData(data, 0, 0);
}

/**
 * The Import Textures floating window (T6.17): pick images, choose the
 * texture directory, see each image before and after quantisation, toggle
 * dithering, pick the resize rule and set the surface attributes. Import
 * writes the .wals into the Imported textures source at once.
 */
export function ImportTexturesWindow(props: ImportTexturesWindowProps) {
  const [entries, setEntries] = createSignal<Entry[]>([]);
  const [directory, setDirectory] = createSignal('e1u1');
  const [dither, setDither] = createSignal(false);
  const [resizeRule, setResizeRule] = createSignal<ImportResizeRule>('pad');
  const [flags, setFlags] = createSignal(0);
  const [contents, setContents] = createSignal(0);
  const [value, setValue] = createSignal(0);
  const [busy, setBusy] = createSignal(false);
  const [plans, setPlans] = createSignal<(ImportPlan | string)[]>([]);

  const replan = (list: Entry[], dir: string, rule: ImportResizeRule) => {
    const existing = props.existingIn(dir);
    setPlans(
      list.map((entry) => {
        if (entry.error) return entry.error;
        try {
          return planImport(
            {
              fileName: entry.fileName,
              width: entry.width,
              height: entry.height,
              directory: dir,
              existing,
            },
            rule,
          );
        } catch (error) {
          return error instanceof Error ? error.message : String(error);
        }
      }),
    );
  };

  const addFiles = async (files: FileList) => {
    const decoded = await Promise.all([...files].map((file) => decodeFile(file)));
    const next = [...entries(), ...decoded];
    setEntries(next);
    replan(next, directory(), resizeRule());
  };

  const runImport = async () => {
    setBusy(true);
    const out: ImportResult[] = [];
    try {
      const list = entries();
      const planList = plans();
      for (let i = 0; i < list.length; i++) {
        const entry = list[i]!;
        const plan = planList[i];
        if (!plan || typeof plan === 'string' || entry.error) continue;
        let rgba = entry.rgba;
        let width = entry.width;
        let height = entry.height;
        if (plan.resize) {
          rgba = resizeRgba(
            rgba,
            width,
            height,
            plan.resize.width,
            plan.resize.height,
            resizeRule(),
          );
          width = plan.resize.width;
          height = plan.resize.height;
        }
        const buffer = rgba.buffer.slice(0) as ArrayBuffer;
        try {
          const wal = await props.quantise({
            rgba: buffer,
            width,
            height,
            name: plan.textureName,
            dither: dither(),
            flags: flags(),
            contents: contents(),
            value: value(),
          });
          out.push({ path: `textures/${plan.textureName}.wal`, wal });
          props.log('ok', `${entry.fileName} → ${plan.textureName}.wal`);
        } catch (error) {
          props.log(
            'error',
            `${entry.fileName}: ${error instanceof Error ? error.message : error}`,
          );
        }
      }
      if (out.length > 0) {
        await props.store(out);
      }
      props.onClose();
    } finally {
      setBusy(false);
    }
  };

  const ready = () => plans().some((p) => typeof p !== 'string');

  return (
    <FloatingWindow
      title="Import Textures"
      onClose={props.onClose}
      initial={props.geometry}
      onGeometry={props.onGeometry}
      testId="import-textures-window"
    >
      <div class={styles.body}>
        <div class={styles.row}>
          <label class={styles.pick}>
            Pick images…
            <input
              data-testid="import-files"
              type="file"
              multiple
              accept=".png,.pcx,.tga,image/png"
              class={styles.hidden}
              onChange={(event) => {
                const files = event.currentTarget.files;
                if (files?.length) void addFiles(files);
              }}
            />
          </label>
          <label>
            Directory
            <input
              data-testid="import-directory"
              value={directory()}
              onInput={(event) => {
                setDirectory(event.currentTarget.value);
                replan(entries(), event.currentTarget.value, resizeRule());
              }}
            />
          </label>
          <label>
            Resize
            <select
              data-testid="import-resize"
              value={resizeRule()}
              onChange={(event) => {
                const rule = event.currentTarget.value as ImportResizeRule;
                setResizeRule(rule);
                replan(entries(), directory(), rule);
              }}
            >
              <option value="pad">Pad</option>
              <option value="crop">Crop</option>
              <option value="stretch">Stretch</option>
            </select>
          </label>
          <label>
            <input
              type="checkbox"
              data-testid="import-dither"
              checked={dither()}
              onChange={(event) => setDither(event.currentTarget.checked)}
            />
            Dither
          </label>
        </div>
        <div class={styles.row}>
          <label>
            Flags
            <input
              type="number"
              data-testid="import-flags"
              value={flags()}
              onInput={(event) => setFlags(Number(event.currentTarget.value) || 0)}
            />
          </label>
          <label>
            Contents
            <input
              type="number"
              data-testid="import-contents"
              value={contents()}
              onInput={(event) => setContents(Number(event.currentTarget.value) || 0)}
            />
          </label>
          <label>
            Value
            <input
              type="number"
              data-testid="import-value"
              value={value()}
              onInput={(event) => setValue(Number(event.currentTarget.value) || 0)}
            />
          </label>
        </div>
        <ul class={styles.list}>
          <For each={entries()}>
            {(entry, index) => {
              const plan = () => plans()[index()];
              return (
                <li class={styles.entry} data-testid="import-entry">
                  <canvas
                    class={styles.thumb}
                    ref={(canvas) => {
                      if (!entry.error && entry.width > 0)
                        paint(canvas, entry.rgba, entry.width, entry.height);
                    }}
                  />
                  <div class={styles.meta}>
                    <div>{entry.fileName}</div>
                    <Show when={entry.error}>
                      <div class={styles.error}>{entry.error}</div>
                    </Show>
                    <Show when={!entry.error}>
                      <Show
                        when={typeof plan() !== 'string' ? (plan() as ImportPlan) : null}
                        fallback={<div class={styles.error}>{plan() as string}</div>}
                      >
                        {(p) => (
                          <>
                            <div>{p().textureName}.wal</div>
                            <Show when={p().resize}>
                              <div>
                                resize to {p().resize!.width}×{p().resize!.height}
                              </div>
                            </Show>
                            <Show when={p().collision}>
                              <div class={styles.error}>replaces the existing texture</div>
                            </Show>
                          </>
                        )}
                      </Show>
                    </Show>
                  </div>
                </li>
              );
            }}
          </For>
        </ul>
        <div class={styles.row}>
          <button
            data-testid="import-run"
            disabled={busy() || !ready()}
            onClick={() => void runImport()}
          >
            {busy() ? 'Importing…' : 'Import'}
          </button>
          <button data-testid="import-cancel" onClick={props.onClose}>
            Cancel
          </button>
        </div>
      </div>
    </FloatingWindow>
  );
}
