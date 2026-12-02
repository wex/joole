import { createMemo, createSignal, For } from 'solid-js';
import { COMMANDS, effectiveBindings, formatChord, fuzzyScore } from '@app/index';
import styles from './CommandPalette.module.css';

export interface CommandPaletteProps {
  readonly keyOverrides: Record<string, string>;
  readonly onClose: () => void;
  readonly onRun: (command: string) => void;
}

/**
 * The command palette (T5.1): a non-modal floating filter over the command
 * registry. Ctrl+P toggles it, arrows move the highlight, Enter runs,
 * Escape closes. Unbound commands are reachable here by design (D6).
 */
export function CommandPalette(props: CommandPaletteProps) {
  const [query, setQuery] = createSignal('');
  const [selected, setSelected] = createSignal(0);
  let input: HTMLInputElement | undefined;
  let list: HTMLDivElement | undefined;

  const bindings = createMemo(() => effectiveBindings(props.keyOverrides));
  const matches = createMemo(() => {
    const q = query().trim();
    return COMMANDS.map((command) => ({
      command,
      score: fuzzyScore(q, `${command.category}/${command.title}`),
    }))
      .filter((entry) => entry.score >= 0)
      .sort((a, b) => b.score - a.score || a.command.title.localeCompare(b.command.title))
      .map((entry) => entry.command);
  });

  const run = (index: number) => {
    const command = matches()[index];
    if (!command) {
      return;
    }
    props.onClose();
    props.onRun(command.id);
  };

  const keyDown = (event: KeyboardEvent) => {
    event.stopPropagation();
    if (event.key === 'Escape') {
      event.preventDefault();
      props.onClose();
      return;
    }
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      const delta = event.key === 'ArrowDown' ? 1 : -1;
      const count = matches().length;
      if (count > 0) {
        setSelected((current) => (current + delta + count) % count);
        list
          ?.querySelector(`[data-index="${(selected() + delta + count) % count}"]`)
          ?.scrollIntoView({ block: 'nearest' });
      }
      return;
    }
    if (event.key === 'Enter') {
      event.preventDefault();
      run(selected());
    }
  };

  queueMicrotask(() => input?.focus());

  return (
    <div class={styles.scrim} onClick={() => props.onClose()} data-testid="command-palette-scrim">
      <div class={styles.palette} onClick={(event) => event.stopPropagation()}>
        <input
          ref={input}
          class={styles.input}
          data-testid="command-palette-input"
          placeholder="Type a command…"
          value={query()}
          onInput={(event) => {
            setQuery(event.currentTarget.value);
            setSelected(0);
          }}
          onKeyDown={keyDown}
        />
        <div class={styles.list} ref={list} data-testid="command-palette">
          <For each={matches()}>
            {(command, index) => (
              <button
                type="button"
                data-index={index()}
                data-testid={`palette-${command.id}`}
                class={[styles.item, { [styles.itemActive!]: index() === selected() }]}
                onMouseEnter={() => setSelected(index())}
                onClick={() => run(index())}
              >
                <span class={styles.itemTitle}>{command.title}</span>
                <span class={styles.itemKey}>
                  {bindings().get(command.id) ? formatChord(bindings().get(command.id)!) : ''}
                </span>
              </button>
            )}
          </For>
        </div>
      </div>
    </div>
  );
}
