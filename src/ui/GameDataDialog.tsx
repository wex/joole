import { For, Show } from 'solid-js';
import type { GameSource } from '@app/gameSources';
import { isStockSource } from '@app/gameSources';
import type { RegistryEntry } from '@app/sourceRegistry';
import { Dialog } from './Dialog';
import styles from './GameDataDialog.module.css';

export interface GameDataDialogProps {
  readonly sources: readonly GameSource[];
  /** Last session's entries with no live source yet: listed as not loaded. */
  readonly ghosts?: readonly RegistryEntry[];
  readonly onRemoveGhost?: (id: string) => void;
  readonly onClose: () => void;
  readonly onAddGameFolder: () => void;
  readonly onAddPaks: () => void;
  readonly onAddDirectory: () => void;
  readonly onSetMount: (id: string, mount: string) => void;
  readonly onReconnect?: () => void;
  readonly onClearCached?: () => void;
  readonly onRefresh?: (id: string) => void;
  readonly onRemove: (id: string) => void;
  readonly onMove: (id: string, direction: -1 | 1) => void;
  readonly onSetEnabled: (id: string, enabled: boolean) => void;
}

const kindLabels: Record<GameSource['kind'], string> = {
  'game-folder': 'Game folder',
  pack: 'Pak file',
  directory: 'Directory',
};

/**
 * The Game Data dialog (T4.3): the ordered source list with enable switches,
 * reordering and removal. Higher in the list means higher priority.
 */
export function GameDataDialog(props: GameDataDialogProps) {
  return (
    <Dialog title="Game Data" onClose={props.onClose} testId="game-data-dialog">
      <p class={styles.hint}>
        Sources are searched in list order, highest first. Textures found in a higher source shadow
        the same names below.
      </p>
      <div class={styles.actions}>
        <button type="button" data-testid="add-game-folder" onClick={() => props.onAddGameFolder()}>
          Set game folder…
        </button>
        <button type="button" data-testid="add-pak-files" onClick={() => props.onAddPaks()}>
          Add pak files…
        </button>
        <button type="button" data-testid="add-directory" onClick={() => props.onAddDirectory()}>
          Add directory…
        </button>
        <Show when={props.onReconnect && (props.ghosts ?? []).some((g) => g.mode === 'linked')}>
          <button
            type="button"
            data-testid="reconnect-game-data"
            onClick={() => props.onReconnect?.()}
          >
            Reconnect
          </button>
        </Show>
        <Show when={props.onClearCached}>
          <button
            type="button"
            data-testid="clear-cached-game-data"
            onClick={() => props.onClearCached?.()}
          >
            Clear cached game data
          </button>
        </Show>
      </div>
      <Show when={(props.ghosts?.length ?? 0) > 0}>
        <ul class={styles.list} data-testid="game-source-ghosts">
          <For each={props.ghosts ?? []}>
            {(ghost) => (
              <li class={styles.row} data-testid={`game-ghost-${ghost.id}`}>
                <span class={styles.name} title={ghost.name}>
                  {ghost.name}
                </span>
                <span class={styles.kind}>{kindLabels[ghost.kind]}</span>
                <span class={styles.stock}>
                  {ghost.mode === 'linked' ? 'reconnect needed' : 'not cached'}
                </span>
                <span class={styles.buttons}>
                  <button
                    type="button"
                    aria-label={`Forget ${ghost.name}`}
                    onClick={() => props.onRemoveGhost?.(ghost.id)}
                  >
                    ✕
                  </button>
                </span>
              </li>
            )}
          </For>
        </ul>
      </Show>
      <Show
        when={props.sources.length > 0}
        fallback={<p class={styles.empty}>No sources yet. Set the game folder or add pak files.</p>}
      >
        <ul class={styles.list} data-testid="game-source-list">
          <For each={props.sources}>
            {(source, index) => (
              <li class={styles.row} data-testid={`game-source-${source.id}`}>
                <input
                  type="checkbox"
                  checked={source.enabled}
                  aria-label={`Enable ${source.name}`}
                  onChange={(e) => props.onSetEnabled(source.id, e.currentTarget.checked)}
                />
                <span class={styles.name} title={source.name}>
                  {source.name}
                </span>
                <span class={styles.kind}>{kindLabels[source.kind]}</span>
                <Show when={source.kind === 'directory'}>
                  <input
                    class={styles.mount}
                    type="text"
                    value={source.mount}
                    placeholder="mount point"
                    aria-label={`Mount point of ${source.name}`}
                    onChange={(e) => props.onSetMount(source.id, e.currentTarget.value)}
                  />
                </Show>
                <Show when={isStockSource(source)}>
                  <span class={styles.stock}>stock</span>
                </Show>
                <span class={styles.buttons}>
                  <button
                    type="button"
                    aria-label={`Move ${source.name} up`}
                    disabled={index() === 0}
                    onClick={() => props.onMove(source.id, -1)}
                  >
                    ↑
                  </button>
                  <button
                    type="button"
                    aria-label={`Move ${source.name} down`}
                    disabled={index() === props.sources.length - 1}
                    onClick={() => props.onMove(source.id, 1)}
                  >
                    ↓
                  </button>
                  <Show when={source.mode === 'linked' && props.onRefresh}>
                    <button
                      type="button"
                      aria-label={`Refresh ${source.name}`}
                      onClick={() => props.onRefresh?.(source.id)}
                    >
                      ⟳
                    </button>
                  </Show>
                  <button
                    type="button"
                    aria-label={`Remove ${source.name}`}
                    onClick={() => props.onRemove(source.id)}
                  >
                    ✕
                  </button>
                </span>
              </li>
            )}
          </For>
        </ul>
      </Show>
    </Dialog>
  );
}
