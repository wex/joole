import { createSignal, Show } from 'solid-js';
import { Dialog } from './Dialog';
import styles from './GameDataDialog.module.css';

export interface ExportResourcesDialogProps {
  readonly summary: { textures: number; sounds: number; sky: boolean; bspBytes: number | null };
  readonly onClose: () => void;
  readonly onExport: (options: {
    includeStock: boolean;
    includeBsp: boolean;
    format: 'zip' | 'pak';
  }) => void;
}

/** The Export Resources dialog (T4.11): the D4/D5 options and a summary. */
export function ExportResourcesDialog(props: ExportResourcesDialogProps) {
  const [includeStock, setIncludeStock] = createSignal(false);
  const [includeBsp, setIncludeBsp] = createSignal(false);
  const [format, setFormat] = createSignal<'zip' | 'pak'>('zip');
  return (
    <Dialog title="Export Resources" onClose={props.onClose} testId="export-resources-dialog">
      <p class={styles.hint}>
        Writes one .zip with the resources this map uses, at game-relative paths. Unpack it into a
        game directory — or rename it to .pkz for q2pro.
      </p>
      <p class={styles.hint} data-testid="export-summary">
        {props.summary.textures} texture{props.summary.textures === 1 ? '' : 's'}
        {props.summary.sky ? ', sky images' : ''}
        {props.summary.sounds > 0
          ? `, ${props.summary.sounds} sound${props.summary.sounds === 1 ? '' : 's'}`
          : ''}
        {includeBsp() && props.summary.bspBytes !== null
          ? `, compiled map (${Math.round(props.summary.bspBytes / 1024)} KiB)`
          : ''}
        .
      </p>
      <div class={styles.row} data-testid="export-format">
        <span class={styles.label}>Format</span>
        <label>
          <input
            type="radio"
            name="export-format"
            checked={format() === 'zip'}
            onChange={() => setFormat('zip')}
          />
          .zip
        </label>
        <label>
          <input
            type="radio"
            name="export-format"
            data-testid="export-format-pak"
            checked={format() === 'pak'}
            onChange={() => setFormat('pak')}
          />
          .pak
        </label>
      </div>
      <label class={styles.check}>
        <input
          type="checkbox"
          data-testid="export-include-stock"
          checked={includeStock()}
          onChange={(e) => setIncludeStock(e.currentTarget.checked)}
        />
        Include stock game data
      </label>
      <Show when={props.summary.bspBytes !== null}>
        <label class={styles.check}>
          <input
            type="checkbox"
            data-testid="export-include-bsp"
            checked={includeBsp()}
            onChange={(e) => setIncludeBsp(e.currentTarget.checked)}
          />
          Include the compiled .bsp
        </label>
      </Show>
      <div class={styles.actions}>
        <button
          type="button"
          data-testid="export-resources-go"
          onClick={() => {
            props.onExport({
              includeStock: includeStock(),
              includeBsp: includeBsp(),
              format: format(),
            });
            props.onClose();
          }}
        >
          Export…
        </button>
      </div>
    </Dialog>
  );
}
