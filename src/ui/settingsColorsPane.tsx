import { For, Show } from 'solid-js';
import { COLOR_TOKENS, defaultColor } from '@app/colors';
import styles from './SettingsDialog.module.css';

export interface ColorsPaneProps {
  readonly theme: 'dark' | 'light';
  readonly colors: {
    readonly dark: Record<string, string>;
    readonly light: Record<string, string>;
  };
  readonly onChange: (partial: Record<string, unknown>) => void;
  readonly onResetColors: () => void;
}

/** The Colors category pane (T6.9): moved unchanged from the tabbed dialog. */
export function SettingsColorsPane(props: ColorsPaneProps) {
  const setColor = (token: string, value: string | null) => {
    const theme = props.theme;
    const next = { ...props.colors[theme] };
    if (value === null) {
      delete next[token];
    } else {
      next[token] = value;
    }
    props.onChange({
      colors: { dark: { ...props.colors.dark }, light: { ...props.colors.light }, [theme]: next },
    });
  };

  return (
    <div class={styles.form} data-testid="settings-colors">
      <p class={styles.themeNote}>
        Colours of the {props.theme} theme. Changes apply at once; a row's button restores its
        default.
      </p>
      <For each={['views', 'interface'] as const}>
        {(group) => (
          <section class={styles.group}>
            <h3 class={styles.heading}>{group === 'views' ? 'Views' : 'Interface'}</h3>
            <For each={COLOR_TOKENS.filter((token) => token.group === group)}>
              {(token) => {
                const value = () =>
                  props.colors[props.theme][token.name] ?? defaultColor(token.name, props.theme);
                const overridden = () => token.name in props.colors[props.theme];
                return (
                  <label class={styles.row}>
                    <span class={styles.label}>{token.label}</span>
                    <input
                      type="color"
                      value={value()}
                      data-testid={`color-${token.name}`}
                      onInput={(event) => setColor(token.name, event.currentTarget.value)}
                    />
                    <span class={styles.hex}>{value()}</span>
                    <Show when={overridden()}>
                      <button
                        type="button"
                        class={styles.rowReset}
                        aria-label={`Reset ${token.label}`}
                        onClick={() => setColor(token.name, null)}
                      >
                        ×
                      </button>
                    </Show>
                  </label>
                );
              }}
            </For>
          </section>
        )}
      </For>
      <footer class={styles.footer}>
        <button
          type="button"
          class={styles.reset}
          data-testid="reset-colors"
          onClick={() => props.onResetColors()}
        >
          Reset colours
        </button>
      </footer>
    </div>
  );
}
