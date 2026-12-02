/** Layers panel (T5.28): manage named layers and assign the selection. */
import { For, Show } from 'solid-js';
import type { EditorApp } from '../app/editor';
import styles from './LayersPanel.module.css';

export function LayersPanel(props: { readonly app: EditorApp; readonly version: () => number }) {
  return (
    <div class={styles.panel} data-testid="layers-panel">
      {props.version()}
      <div class={styles.actions}>
        <button
          type="button"
          class={styles.actionButton}
          data-testid="layer-add"
          onClick={() => {
            props.app.addLayer('');
          }}
        >
          + Layer
        </button>
        <button
          type="button"
          class={styles.actionButton}
          data-testid="layer-assign"
          onClick={() => {
            const first = props.app.layers[0];
            if (first) props.app.assignSelectionToLayer(first.id);
          }}
        >
          Assign
        </button>
        <button
          type="button"
          class={styles.actionButton}
          data-testid="layer-clear"
          onClick={() => props.app.assignSelectionToLayer(null)}
        >
          Clear
        </button>
      </div>
      <For each={props.app.layers}>
        {(layer) => (
          <div class={styles.row} data-testid={`layer-row-${layer.id}`}>
            <input
              class={styles.name}
              value={layer.name}
              data-testid={`layer-name-${layer.id}`}
              onChange={(e) => props.app.renameLayer(layer.id, e.currentTarget.value)}
            />
            <input
              type="color"
              class={styles.color}
              value={layer.color ?? '#888888'}
              data-testid={`layer-color-${layer.id}`}
              onChange={(e) => props.app.renameLayerColor?.(layer.id, e.currentTarget.value)}
            />
            <button
              type="button"
              class={[styles.flagButton, layer.hidden ? styles.flagOn : '']}
              data-testid={`layer-hide-${layer.id}`}
              onClick={() => props.app.setLayerFlag(layer.id, 'hidden', !layer.hidden)}
            >
              H
            </button>
            <button
              type="button"
              class={[styles.flagButton, layer.locked ? styles.flagOn : '']}
              data-testid={`layer-lock-${layer.id}`}
              onClick={() => props.app.setLayerFlag(layer.id, 'locked', !layer.locked)}
            >
              L
            </button>
            <button
              type="button"
              class={styles.flagButton}
              data-testid={`layer-assign-${layer.id}`}
              title="Assign the selection to this layer"
              onClick={() => props.app.assignSelectionToLayer(layer.id)}
            >
              ←
            </button>
            <button
              type="button"
              class={styles.flagButton}
              data-testid={`layer-remove-${layer.id}`}
              onClick={() => props.app.removeLayer(layer.id)}
            >
              ×
            </button>
          </div>
        )}
      </For>
      <Show when={props.app.layers.length === 0}>
        <p class={styles.empty}>No layers yet. Layers group visibility independent of the tree.</p>
      </Show>
    </div>
  );
}
