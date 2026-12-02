import { createEffect, createSignal, For, Show, untrack } from 'solid-js';
import type { EditorApp } from '@app/index';
import type { SurfaceState } from '@app/surfaceProps';
import styles from './PropertiesPanel.module.css';
import { EntityPanel } from './EntityPanel';

export interface PropertiesPanelProps {
  readonly app: EditorApp;
  readonly mapName: string | null;
  readonly gameOpen: boolean;
  readonly gameSourceCount?: number;
  /** Bumped by the shell on selection/document/tool events; re-reads the app. */
  readonly version: () => number;
  /** The texture preview is visible (T35.4); the toggle is persisted in settings. */
  readonly texturePreview: boolean;
  readonly onToggleTexturePreview: () => void;
}

const texPropFields = [
  { key: 'offsetX', label: 'X offset', step: 4 },
  { key: 'offsetY', label: 'Y offset', step: 4 },
  { key: 'rotation', label: 'Rotation', step: 15 },
  { key: 'scaleX', label: 'X scale', step: 0.25 },
  { key: 'scaleY', label: 'Y scale', step: 0.25 },
] as const;

function tri(
  state: SurfaceState,
  field: 'flags' | 'contents',
  bit: number,
): 'on' | 'off' | 'mixed' {
  return (field === 'flags' ? state.flags : state.contents).get(bit) ?? 'off';
}

/** The properties panel: ObjectPreview of the selection texture and the per-face surface attributes. */
export function PropertiesPanel(props: PropertiesPanelProps) {
  const app = untrack(() => props.app);
  const [thumb, setThumb] = createSignal<ImageBitmap | null>(null);
  let thumbName = '';

  const textureNames = () => {
    props.version();
    return app.selectionTextureNames();
  };

  const state = () => {
    props.version();
    return app.surfaceState();
  };

  // The texture tool's brush/face navigation (T1.6).
  const focus = () => {
    props.version();
    return app.activeTool === 'texture' ? app.textureFocus() : null;
  };

  const focusLabel = () => {
    const f = focus();
    if (!f || !f.brush) return null;
    const total = f.faces.length;
    return f.position === 0 ? `Brush (${total} faces)` : `Face ${f.position} of ${total}`;
  };

  const singleTexture = () => {
    const names = textureNames();
    return names.length === 1 ? names[0]! : null;
  };

  const walDefault = () => {
    props.version();
    const name = singleTexture();
    return name ? app.walDefaultAttribs(name) : null;
  };

  // Loads the single selection texture's bitmap for the ObjectPreview.
  createEffect(
    () => singleTexture(),
    (name) => {
      if (!name || name === thumbName) return;
      thumbName = name;
      void app.loadTexture(name).then(async (loaded) => {
        if (loaded && thumbName === name) {
          const data = new ImageData(
            new Uint8ClampedArray(loaded.rgba),
            loaded.width,
            loaded.height,
          );
          setThumb(await createImageBitmap(data));
        } else if (!loaded) {
          setThumb(null);
        }
      });
    },
  );

  let previewCanvas: HTMLCanvasElement | undefined;
  createEffect(
    () => thumb(),
    (bitmap) => {
      const canvas = previewCanvas;
      if (!canvas) return;
      const context = canvas.getContext('2d');
      if (!context) return;
      context.clearRect(0, 0, canvas.width, canvas.height);
      if (bitmap) {
        context.imageSmoothingEnabled = false;
        const scale = Math.min(canvas.width / bitmap.width, canvas.height / bitmap.height, 1);
        const w = bitmap.width * scale;
        const h = bitmap.height * scale;
        context.drawImage(bitmap, (canvas.width - w) / 2, (canvas.height - h) / 2, w, h);
      }
    },
  );

  let surfaceValueInput: HTMLInputElement | undefined;
  createEffect(
    () => state(),
    (st) => {
      const el = surfaceValueInput;
      if (!el) return;
      el.value = st && st.value !== 'mixed' ? String(st.value) : '';
      el.placeholder = st?.value === 'mixed' ? 'mixed' : '0';
    },
  );

  const differs = (field: 'flags' | 'contents', bit: number): boolean => {
    const wal = walDefault();
    const st = state();
    if (!wal || !st) return false;
    const walOn = (wal[field] & bit) !== 0;
    const bitState = tri(st, field, bit);
    return bitState !== 'off' && bitState === 'on' ? !walOn : bitState === 'off' ? walOn : true;
  };

  const flagRow = (field: 'flags' | 'contents', bit: number, label: string) => {
    let input: HTMLInputElement | undefined;
    createEffect(
      () => state(),
      (st) => {
        if (!input) return;
        const value = st ? tri(st, field, bit) : 'off';
        input.checked = value === 'on';
        input.indeterminate = value === 'mixed';
      },
    );
    return (
      <label class={styles.flag} title={differs(field, bit) ? 'Differs from the wal default' : ''}>
        <input
          type="checkbox"
          ref={(el) => (input = el)}
          onChange={() => app.toggleSurfaceBit(field, bit)}
        />
        <span class={styles.flagName}>{label}</span>
        <Show when={differs(field, bit)}>
          <span class={styles.diff} title="Differs from the wal default">
            ●
          </span>
        </Show>
      </label>
    );
  };

  return (
    <aside class={styles.panel} aria-label="Properties" data-testid="properties-panel">
      <div class={styles.body}>
        <EntityPanel app={app} version={props.version} />
        <Show when={focus()?.brush}>
          <div class={styles.focusRow} data-testid="texture-focus">
            <button
              type="button"
              class={styles.focusButton}
              aria-label="Previous face"
              onClick={() => app.stepTextureFocus(-1)}
            >
              ◀
            </button>
            <span class={styles.focusLabel}>{focusLabel()}</span>
            <button
              type="button"
              class={styles.focusButton}
              aria-label="Next face"
              onClick={() => app.stepTextureFocus(1)}
            >
              ▶
            </button>
          </div>
        </Show>
        <div class={styles.selectionHeader}>
          <span class={styles.groupLabel}>Selection</span>
          <button
            type="button"
            class={styles.previewToggle}
            data-testid="texture-preview-toggle"
            title={props.texturePreview ? 'Hide the texture preview' : 'Show the texture preview'}
            onClick={() => props.onToggleTexturePreview()}
          >
            {props.texturePreview ? 'Hide preview' : 'Show preview'}
          </button>
        </div>
        <Show
          when={textureNames().length > 0}
          fallback={
            <Show when={props.texturePreview}>
              <div class={styles.previewEmpty}>No selection</div>
            </Show>
          }
        >
          <Show when={props.texturePreview}>
            <div class={styles.preview} data-testid="object-preview">
              <Show
                when={singleTexture()}
                fallback={<span class={styles.multiple}>Multiple textures</span>}
              >
                {(name) => (
                  <>
                    <canvas
                      width={128}
                      height={128}
                      class={styles.previewCanvas}
                      ref={(el) => (previewCanvas = el)}
                    />
                    <span class={styles.previewLabel}>{name()}</span>
                  </>
                )}
              </Show>
            </div>
          </Show>
        </Show>
        <Show when={state()}>
          <>
            <span class={styles.groupLabel}>Surface flags</span>
            <div class={styles.flags} data-testid="surface-flags">
              <For each={app.surfaceFlagBits}>{([bit, label]) => flagRow('flags', bit, label)}</For>
            </div>
            <span class={styles.groupLabel}>Contents</span>
            <div class={styles.flags} data-testid="content-flags">
              <For each={app.contentFlagBits}>
                {([bit, label]) => flagRow('contents', bit, label)}
              </For>
            </div>
            <span class={styles.groupLabel}>Value</span>
            <input
              type="number"
              class={styles.valueInput}
              data-testid="surface-value"
              ref={(el) => (surfaceValueInput = el)}
              onChange={(event) => {
                const parsed = Number.parseInt(event.currentTarget.value, 10);
                if (Number.isFinite(parsed)) app.setSurfaceValue(parsed);
              }}
            />
          </>
        </Show>
        <Show when={textureNames().length > 0}>
          <span class={styles.groupLabel}>Texture properties</span>
          <div class={styles.texProps} data-testid="texture-properties">
            <For each={texPropFields}>
              {(field) => {
                let input: HTMLInputElement | undefined;
                createEffect(
                  () => props.version(),
                  () => {
                    // Live editing (T35.2): the field being typed in
                    // keeps its raw text — rewriting it from the
                    // document would clobber intermediate input and the
                    // caret. On blur the display normalizes instead.
                    if (!input || document.activeElement === input) return;
                    const values = app.textureProperties();
                    if (values) {
                      input.value = String(values[field.key]);
                    }
                  },
                );
                return (
                  <label class={styles.texPropRow}>
                    <span>{field.label}</span>
                    <button
                      type="button"
                      class={styles.stepperButton}
                      data-testid={`texprop-${field.key}-dec`}
                      onClick={() => {
                        // T5.30: offsets step by the grid, rotation and scale
                        // by their natural increments.
                        const step = field.key.startsWith('offset') ? app.gridSize : field.step;
                        app.stepTextureProperty(field.key, -step);
                      }}
                    >
                      −
                    </button>
                    <button
                      type="button"
                      class={styles.stepperButton}
                      data-testid={`texprop-${field.key}-inc`}
                      onClick={() => {
                        const step = field.key.startsWith('offset') ? app.gridSize : field.step;
                        app.stepTextureProperty(field.key, step);
                      }}
                    >
                      +
                    </button>
                    <input
                      type="number"
                      step={field.step}
                      data-testid={`texprop-${field.key}`}
                      ref={(el) => (input = el)}
                      onInput={(event) => {
                        const parsed = Number.parseFloat(event.currentTarget.value);
                        app.applyTexturePropertyLive(field.key, parsed);
                      }}
                      onBlur={(event) => {
                        const values = app.textureProperties();
                        if (values) {
                          event.currentTarget.value = String(values[field.key]);
                        }
                      }}
                    />
                  </label>
                );
              }}
            </For>
            <span class={styles.texPropHint}>Changes apply immediately.</span>
          </div>
        </Show>
        <span class={styles.groupLabel}>Status</span>
        <dl class={styles.status}>
          <dt>Map</dt>
          <dd>{props.mapName ?? 'None'}</dd>
          <dt>Game data</dt>
          <dd>
            {props.gameOpen
              ? `Open — ${props.gameSourceCount ?? 0} source${(props.gameSourceCount ?? 0) === 1 ? '' : 's'}`
              : (props.gameSourceCount ?? 0) > 0
                ? 'No palette found'
                : 'Not open'}
          </dd>
        </dl>
      </div>
    </aside>
  );
}
