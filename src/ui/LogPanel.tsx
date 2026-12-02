import { createEffect, For } from 'solid-js';
import type { LogEntry, LogLevel } from '@app/index';
import { compileHelpFor } from '@app/compileHelp';
import styles from './LogPanel.module.css';

const labels: Record<LogLevel, string> = {
  info: 'Info',
  ok: 'Ok',
  warning: 'Warning',
  error: 'Error',
};

export function LogPanel(props: {
  entries: readonly LogEntry[];
  /** T5.44: the log menu — copy everything, clear the log. */
  onCopy?: () => void;
  onClear?: () => void;
}) {
  let scroller: HTMLDivElement | undefined;
  createEffect(
    () => props.entries.length,
    () => {
      if (scroller) {
        scroller.scrollTop = scroller.scrollHeight;
      }
    },
  );

  return (
    <div class={styles.wrap}>
      <div class={styles.toolbar}>
        <button
          type="button"
          class={styles.toolButton}
          data-testid="log-copy"
          onClick={() => props.onCopy?.()}
        >
          Copy
        </button>
        <button
          type="button"
          class={styles.toolButton}
          data-testid="log-clear"
          onClick={() => props.onClear?.()}
        >
          Clear
        </button>
      </div>
      <div class={styles.log} ref={(el) => (scroller = el)} data-testid="log-panel">
        <For each={props.entries}>
          {(entry) => (
            <div class={styles.row}>
              <span class={[styles.level, styles[entry.level]]}>{labels[entry.level]}:</span>
              <span>{entry.text}</span>
              {(() => {
                const help = compileHelpFor(entry.text);
                if (!help) return null;
                return (
                  <div class={styles.help} data-testid="compile-help">
                    <span>{help.explanation}</span>
                    <span class={styles.helpFix}>{help.fix}</span>
                  </div>
                );
              })()}
            </div>
          )}
        </For>
      </div>
    </div>
  );
}
