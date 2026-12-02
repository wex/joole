import { createMemo, createSignal, For, Show } from 'solid-js';
import { DEFAULT_SETTINGS } from '@app/settings';
import {
  CATEGORY_LABELS,
  SETTINGS_SCHEMA,
  searchSettings,
  type SettingsCategory,
  type SettingsEntry,
} from '@app/settingsSchema';
import { parseWindowRect, type WindowRect } from '@app/windowGeometry';
import type { WorkspaceLayout, WorkspaceLayoutSnapshot, NamedLayout } from '@app/layout';
import { FloatingWindow } from './FloatingWindow';
import { SettingsColorsPane } from './settingsColorsPane';
import { SettingsKeysPane } from './settingsKeysPane';
import { SettingsLayoutPane } from './settingsLayoutPane';
import styles from './SettingsWindow.module.css';
import formStyles from './SettingsDialog.module.css';

export interface SettingsWindowProps {
  /** Live setting values; keyed like EditorSettings. */
  readonly values: Record<string, unknown> & {
    readonly theme: 'dark' | 'light';
    readonly flyKeys: {
      readonly forward: string;
      readonly back: string;
      readonly left: string;
      readonly right: string;
      readonly up: string;
      readonly down: string;
    };
  };
  readonly colors: {
    readonly dark: Record<string, string>;
    readonly light: Record<string, string>;
  };
  readonly layout: WorkspaceLayout;
  readonly layouts: readonly NamedLayout[];
  readonly activeLayoutId: string | null;
  readonly currentLayoutSnapshot: () => WorkspaceLayoutSnapshot;
  readonly defaultLayoutSnapshot: WorkspaceLayoutSnapshot;
  readonly keyOverrides: Record<string, string>;
  /** Persisted geometry of the window itself, or null. */
  readonly geometry: WindowRect | null;
  readonly onGeometry: (rect: WindowRect) => void;
  readonly onChange: (partial: Record<string, unknown>) => void;
  readonly onResetColors: () => void;
  readonly onClose: () => void;
}

const CATEGORY_ORDER: readonly SettingsCategory[] = [
  'general',
  'views',
  'grid',
  'tools',
  'textures',
  'compile',
  'layout',
  'colors',
  'keys',
];

const kebab = (key: string) => key.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);

/** One schema row: the control follows the entry's control type. */
function SchemaRow(props: {
  readonly entry: SettingsEntry;
  readonly value: unknown;
  readonly onChange: (partial: Record<string, unknown>) => void;
}) {
  const testId = `settings-${kebab(props.entry.key)}`;
  const control = props.entry.control;
  return (
    <label class={formStyles.row} title={props.entry.help}>
      <span class={formStyles.label}>{props.entry.label}</span>
      <Show when={control.type === 'toggle'}>
        <input
          type="checkbox"
          data-testid={testId}
          checked={props.value === true}
          onChange={(event) => props.onChange({ [props.entry.key]: event.currentTarget.checked })}
        />
      </Show>
      <Show when={control.type === 'number'}>
        <input
          type="number"
          data-testid={testId}
          min={control.type === 'number' ? control.min : 0}
          max={control.type === 'number' ? control.max : 0}
          step={control.type === 'number' ? control.step : 1}
          value={typeof props.value === 'number' ? props.value : 0}
          onChange={(event) => {
            if (control.type !== 'number') return;
            const value = Number(event.currentTarget.value);
            if (Number.isFinite(value) && value >= control.min && value <= control.max) {
              props.onChange({ [props.entry.key]: value });
            }
          }}
        />
      </Show>
      <Show when={control.type === 'select'}>
        <select
          data-testid={testId}
          value={typeof props.value === 'string' ? props.value : ''}
          onChange={(event) => props.onChange({ [props.entry.key]: event.currentTarget.value })}
        >
          <For each={control.type === 'select' ? control.options : []}>
            {(option) => <option value={option.value}>{option.label}</option>}
          </For>
        </select>
      </Show>
      <Show when={control.type === 'text'}>
        <input
          type="text"
          data-testid={testId}
          placeholder={control.type === 'text' ? control.placeholder : ''}
          value={typeof props.value === 'string' ? props.value : ''}
          onInput={(event) => props.onChange({ [props.entry.key]: event.currentTarget.value })}
        />
      </Show>
    </label>
  );
}

/** A schema-rendered category: entries grouped by their section. */
function SchemaCategory(props: {
  readonly category: SettingsCategory;
  readonly entries: readonly SettingsEntry[];
  readonly values: Record<string, unknown>;
  readonly onChange: (partial: Record<string, unknown>) => void;
  readonly onReset: () => void;
}) {
  const sections = createMemo(() => {
    const groups = new Map<string, SettingsEntry[]>();
    for (const entry of props.entries) {
      const list = groups.get(entry.section) ?? [];
      list.push(entry);
      groups.set(entry.section, list);
    }
    return [...groups.entries()];
  });
  return (
    <div class={formStyles.form} data-testid={`settings-category-${props.category}`}>
      <For each={sections()}>
        {([section, entries]) => (
          <section class={formStyles.group}>
            <h3 class={formStyles.heading}>{section}</h3>
            <For each={entries}>
              {(entry) => (
                <SchemaRow
                  entry={entry}
                  value={props.values[entry.key]}
                  onChange={props.onChange}
                />
              )}
            </For>
          </section>
        )}
      </For>
      <footer class={formStyles.footer}>
        <button
          type="button"
          class={formStyles.reset}
          data-testid={`reset-category-${props.category}`}
          onClick={() => props.onReset()}
        >
          Reset {CATEGORY_LABELS[props.category]}
        </button>
      </footer>
    </div>
  );
}

/**
 * The settings window (T6.9): a floating window with a category sidebar and
 * a search field. Simple categories render from the settings schema;
 * Layout, Colors and Keys are custom panes. Changes apply live.
 */
export function SettingsWindow(props: SettingsWindowProps) {
  const [category, setCategory] = createSignal<SettingsCategory>('general');
  const [query, setQuery] = createSignal('');
  const searching = createMemo(() => query().trim().length > 0);
  const results = createMemo(() => searchSettings(query()));
  const resultsByCategory = createMemo(() => {
    const groups = new Map<SettingsCategory, SettingsEntry[]>();
    for (const entry of results()) {
      const list = groups.get(entry.category) ?? [];
      list.push(entry);
      groups.set(entry.category, list);
    }
    return [...groups.entries()];
  });
  const categoryEntries = createMemo(() =>
    SETTINGS_SCHEMA.filter((entry) => entry.category === category()),
  );

  /** Resets one simple category's keys to their defaults. */
  const resetCategory = (cat: SettingsCategory) => {
    const partial: Record<string, unknown> = {};
    for (const entry of SETTINGS_SCHEMA) {
      if (entry.category === cat) {
        partial[entry.key] = (DEFAULT_SETTINGS as Record<string, unknown>)[entry.key];
      }
    }
    props.onChange(partial);
  };

  return (
    <FloatingWindow
      title="Settings"
      onClose={props.onClose}
      initial={props.geometry}
      onGeometry={props.onGeometry}
      testId="settings-dialog"
    >
      <div class={styles.body}>
        <nav class={styles.sidebar} aria-label="Settings categories">
          <input
            type="search"
            class={styles.search}
            placeholder="Search settings"
            aria-label="Search settings"
            data-testid="settings-search"
            value={query()}
            onInput={(event) => setQuery(event.currentTarget.value)}
          />
          <For each={CATEGORY_ORDER}>
            {(cat) => (
              <button
                type="button"
                class={styles.categoryButton}
                aria-pressed={category() === cat && !searching() ? 'true' : 'false'}
                data-testid={`settings-category-button-${cat}`}
                onClick={() => {
                  setQuery('');
                  setCategory(cat);
                }}
              >
                {CATEGORY_LABELS[cat]}
              </button>
            )}
          </For>
        </nav>
        <div class={styles.content}>
          <Show when={searching()}>
            <div data-testid="settings-search-results">
              <Show when={results().length === 0}>
                <p class={formStyles.hint}>No settings match “{query()}”.</p>
              </Show>
              <For each={resultsByCategory()}>
                {([cat, entries]) => (
                  <section class={formStyles.group}>
                    <h3 class={formStyles.heading}>{CATEGORY_LABELS[cat]}</h3>
                    <For each={entries}>
                      {(entry) => (
                        <SchemaRow
                          entry={entry}
                          value={props.values[entry.key]}
                          onChange={props.onChange}
                        />
                      )}
                    </For>
                  </section>
                )}
              </For>
            </div>
          </Show>
          <Show
            when={
              !searching() &&
              category() !== 'layout' &&
              category() !== 'colors' &&
              category() !== 'keys'
            }
          >
            <SchemaCategory
              category={category()}
              entries={categoryEntries()}
              values={props.values}
              onChange={props.onChange}
              onReset={() => resetCategory(category())}
            />
          </Show>
          <Show when={!searching() && category() === 'layout'}>
            <SettingsLayoutPane
              layout={props.layout}
              layouts={props.layouts}
              activeLayoutId={props.activeLayoutId}
              currentLayoutSnapshot={props.currentLayoutSnapshot}
              defaultLayoutSnapshot={props.defaultLayoutSnapshot}
              onChange={props.onChange}
            />
          </Show>
          <Show when={!searching() && category() === 'colors'}>
            <SettingsColorsPane
              theme={props.values.theme}
              colors={props.colors}
              onChange={props.onChange}
              onResetColors={props.onResetColors}
            />
          </Show>
          <Show when={!searching() && category() === 'keys'}>
            <SettingsKeysPane
              keyOverrides={props.keyOverrides}
              flyKeys={props.values.flyKeys}
              onChange={props.onChange}
            />
          </Show>
        </div>
      </div>
    </FloatingWindow>
  );
}

export { parseWindowRect };
