import { createSignal, For, Show } from 'solid-js';
import {
  bindingConflicts,
  chordOf,
  COMMANDS,
  effectiveBindings,
  formatChord,
  parseChord,
} from '@app/commands';
import styles from './SettingsDialog.module.css';

export interface KeysPaneProps {
  readonly keyOverrides: Record<string, string>;
  readonly flyKeys: {
    readonly forward: string;
    readonly back: string;
    readonly left: string;
    readonly right: string;
    readonly up: string;
    readonly down: string;
  };
  readonly onChange: (partial: Record<string, unknown>) => void;
}

/** The display name of a fly key binding: Space and Ctrl instead of ' ' and 'control'. */
function displayKey(key: string): string {
  if (key === ' ') return 'Space';
  if (key === 'control') return 'Ctrl';
  return key.length === 1 ? key.toUpperCase() : key;
}

const commandCategories = ['file', 'edit', 'view', 'tool', 'texture', 'compile'] as const;
const flyActions = ['forward', 'back', 'left', 'right', 'up', 'down'] as const;

/** The Keys category pane (T6.9): command bindings plus the fly keys. */
export function SettingsKeysPane(props: KeysPaneProps) {
  const [capturing, setCapturing] = createSignal<string | null>(null);
  const bindings = () => effectiveBindings(props.keyOverrides);
  const conflicts = () => bindingConflicts(props.keyOverrides);
  const captureKey = (event: KeyboardEvent) => {
    const id = capturing();
    if (!id) {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    if (event.key === 'Escape') {
      setCapturing(null);
      return;
    }
    // Modifier-only presses are not bindings yet.
    if (
      event.key === 'Control' ||
      event.key === 'Shift' ||
      event.key === 'Alt' ||
      event.key === 'Meta'
    ) {
      return;
    }
    const chord = chordOf({
      key: event.key,
      ctrl: event.ctrlKey || event.metaKey,
      shift: event.shiftKey,
      alt: event.altKey,
    });
    if (!chord || !parseChord(chord)) {
      return;
    }
    props.onChange({ keyOverrides: { ...props.keyOverrides, [id]: chord } });
    setCapturing(null);
  };
  const resetBinding = (id: string) => {
    const next = { ...props.keyOverrides };
    delete next[id];
    props.onChange({ keyOverrides: next });
  };
  const unbind = (id: string) => {
    props.onChange({ keyOverrides: { ...props.keyOverrides, [id]: '' } });
  };

  return (
    <div class={styles.keys} onKeyDown={captureKey} data-testid="settings-keys">
      <p class={styles.hint}>
        Click a binding and press the new key combination. Ctrl covers Cmd on macOS. Conflicting
        combinations are marked.
      </p>
      <Show when={conflicts().length > 0}>
        <p class={styles.conflict} data-testid="key-conflicts" role="alert">
          Conflicting bindings: {conflicts().join('; ')}
        </p>
      </Show>
      <section>
        <h3 class={styles.keysHeading}>fly</h3>
        <div class={styles.row} data-testid="fly-key-bindings">
          <span class={styles.label}>Fly keys</span>
          <span class={styles.flykeys}>
            <For each={flyActions}>
              {(action) => (
                <label class={styles.flykey}>
                  <span>{action}</span>
                  <input
                    type="text"
                    readonly
                    value={displayKey(props.flyKeys[action])}
                    data-testid={`fly-key-${action}`}
                    onKeyDown={(event) => {
                      event.preventDefault();
                      if (event.key === 'Escape') return;
                      const key = event.key.toLowerCase();
                      props.onChange({ flyKeys: { ...props.flyKeys, [action]: key } });
                    }}
                  />
                </label>
              )}
            </For>
          </span>
        </div>
      </section>
      <For each={commandCategories}>
        {(category) => (
          <section>
            <h3 class={styles.keysHeading}>{category}</h3>
            <For each={COMMANDS.filter((command) => command.category === category)}>
              {(command) => {
                const bound = () => bindings().get(command.id) ?? '';
                const overridden = () => command.id in props.keyOverrides;
                return (
                  <div class={styles.keyRow}>
                    <span class={styles.keyTitle}>{command.title}</span>
                    <button
                      type="button"
                      class={styles.keyBinding}
                      data-testid={`keybind-${command.id}`}
                      title="Click to rebind; Backspace while capturing unbinds"
                      onClick={() => setCapturing(command.id)}
                    >
                      {capturing() === command.id
                        ? 'Press keys…'
                        : bound()
                          ? formatChord(bound())
                          : '—'}
                    </button>
                    <button
                      type="button"
                      class={styles.keyAction}
                      data-testid={`keyunbind-${command.id}`}
                      disabled={!bound()}
                      onClick={() => unbind(command.id)}
                    >
                      Unbind
                    </button>
                    <button
                      type="button"
                      class={styles.keyAction}
                      data-testid={`keyreset-${command.id}`}
                      disabled={!overridden()}
                      onClick={() => resetBinding(command.id)}
                    >
                      Reset
                    </button>
                  </div>
                );
              }}
            </For>
          </section>
        )}
      </For>
    </div>
  );
}
