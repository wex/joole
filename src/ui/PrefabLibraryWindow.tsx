/**
 * The Prefab Library floating window (T6.21, D9): folder tree and
 * searchable list on the left, the always-visible preview on the right
 * with the prefab's statistics, and the full set of actions. Rows drag
 * into the 2D views exactly as they do from the compact tab.
 */
import { createSignal, For, onSettled, Show, untrack } from 'solid-js';
import type { EditorApp } from '@app/index';
import { FloatingWindow } from './FloatingWindow';
import { PrefabPreview } from './PrefabPreview';
import type { WindowRect } from '@app/windowGeometry';
import {
  buildFolderTree,
  planMove,
  planRename,
  searchPrefabs,
  validatePrefabName,
} from '@app/prefabList';
import { parseMap } from '@core/formats/index';
import { isSnippetText, snippetToPastePatch } from '@app/snippet';
import { applyPatch, createEmptyDocument } from '@core/doc/index';
import styles from './PrefabLibraryWindow.module.css';

export interface PrefabLibraryWindowProps {
  readonly app: EditorApp;
  readonly version: () => number;
  readonly onClose: () => void;
  readonly geometry: WindowRect | null;
  readonly onGeometry: (rect: WindowRect) => void;
}

interface Stats {
  readonly brushes: number;
  readonly entities: number;
  readonly size: [number, number, number];
}

function prefabStats(text: string): Stats | null {
  try {
    let doc;
    if (isSnippetText(text)) {
      const { patch } = snippetToPastePatch(createEmptyDocument(), text);
      doc = patch ? applyPatch(createEmptyDocument(), patch) : createEmptyDocument();
    } else {
      doc = parseMap(text);
    }
    let brushes = 0;
    let entities = 0;
    const min = [Infinity, Infinity, Infinity];
    const max = [-Infinity, -Infinity, -Infinity];
    for (const node of doc.nodes.values()) {
      if (node.kind === 'brush') {
        brushes++;
        for (const face of node.faces) {
          for (const point of face.points) {
            for (let i = 0; i < 3; i++) {
              min[i] = Math.min(min[i]!, point[i]!);
              max[i] = Math.max(max[i]!, point[i]!);
            }
          }
        }
      } else if (node.kind === 'entity') {
        entities++;
      }
    }
    const size: [number, number, number] =
      brushes > 0 ? [max[0]! - min[0]!, max[1]! - min[1]!, max[2]! - min[2]!] : [0, 0, 0];
    return { brushes, entities, size };
  } catch {
    return null;
  }
}

export function PrefabLibraryWindow(props: PrefabLibraryWindowProps) {
  const app = untrack(() => props.app);
  const [entries, setEntries] = createSignal<readonly { name: string; savedAt: number }[]>([]);
  const [query, setQuery] = createSignal('');
  const [selected, setSelected] = createSignal<string | null>(null);
  const [previewText, setPreviewText] = createSignal<string | null>(null);
  const [previewTick, setPreviewTick] = createSignal(0);
  const [collapsed, setCollapsed] = createSignal<ReadonlySet<string>>(new Set());
  const [error, setError] = createSignal<string | null>(null);

  const refresh = async () => {
    const list = await app.listPrefabs();
    setEntries([...list].sort((a, b) => a.name.localeCompare(b.name)));
  };

  onSettled(() => {
    const unsubscribe = app.subscribe(() => void refresh());
    void refresh();
    return unsubscribe;
  });

  const names = () => entries().map((entry) => entry.name);
  const visible = () => searchPrefabs(names(), query());
  const tree = () => buildFolderTree(visible());

  const select = async (name: string) => {
    setSelected(name);
    setError(null);
    const text = await app.prefabText(name);
    setPreviewText(text);
    setPreviewTick((v) => v + 1);
  };

  const stats = () => {
    const text = previewText();
    return text ? prefabStats(text) : null;
  };

  const toggleFolder = (folder: string) => {
    const next = new Set(collapsed());
    if (next.has(folder)) next.delete(folder);
    else next.add(folder);
    setCollapsed(next);
  };

  const isVisible = (name: string) => {
    const folder = name.includes('/') ? name.slice(0, name.lastIndexOf('/')) : '';
    if (!folder) return true;
    // Hidden when any ancestor folder is collapsed.
    let walk = '';
    for (const part of folder.split('/')) {
      walk = walk ? `${walk}/${part}` : part;
      if (collapsed().has(walk)) return false;
    }
    return true;
  };

  const saveSelection = async () => {
    const name = window.prompt('Prefab name — folder/name makes folders');
    if (!name) return;
    try {
      const valid = validatePrefabName(name, names());
      await app.savePrefab(valid);
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const importFiles = () => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.map,.qle';
    input.multiple = true;
    input.onchange = async () => {
      for (const file of input.files ?? []) {
        await app.importPrefab(file.name, await file.text());
      }
      await refresh();
    };
    input.click();
  };

  const rename = async () => {
    const name = selected();
    if (!name || name.startsWith('library/')) return;
    const next = window.prompt('Rename to', name);
    if (!next || next === name) return;
    try {
      const target = planRename(name, next, names());
      await app.renamePrefab(name, target);
      setSelected(target);
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const move = async () => {
    const name = selected();
    if (!name || name.startsWith('library/')) return;
    const folder = window.prompt('Move to folder (empty for the root)');
    if (folder === null) return;
    try {
      const target = planMove(name, folder.trim(), names());
      if (target !== name) {
        await app.renamePrefab(name, target);
        setSelected(target);
        await refresh();
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const readonly = () => selected()?.startsWith('library/') ?? false;

  return (
    <FloatingWindow
      title="Prefab Library"
      onClose={props.onClose}
      initial={props.geometry}
      onGeometry={props.onGeometry}
      testId="prefab-library-window"
    >
      <div class={styles.body}>
        <div class={styles.left}>
          <input
            type="search"
            placeholder="Search prefabs"
            data-testid="library-search"
            value={query()}
            onInput={(e) => setQuery(e.currentTarget.value)}
          />
          <div class={styles.list}>
            <For each={tree().folders}>
              {(folder) => {
                const depth = folder.split('/').length - 1;
                const hasEntries = (tree().byFolder.get(folder) ?? []).length > 0;
                const hidden = depth > 0 && !isVisible(`${folder}/x`);
                return (
                  <Show when={!hidden}>
                    <button
                      type="button"
                      class={styles.folder}
                      style={{ 'padding-left': `${8 + depth * 12}px` }}
                      data-testid={`library-folder-${folder}`}
                      onClick={() => toggleFolder(folder)}
                    >
                      {collapsed().has(folder) ? '▸' : '▾'} {folder.split('/').pop()}/
                    </button>
                    <Show when={!collapsed().has(folder) && hasEntries}>
                      <For each={tree().byFolder.get(folder) ?? []}>
                        {(name) => (
                          <Row
                            name={name}
                            depth={depth + 1}
                            selected={selected() === name}
                            onSelect={() => void select(name)}
                          />
                        )}
                      </For>
                    </Show>
                  </Show>
                );
              }}
            </For>
            <For each={tree().byFolder.get('') ?? []}>
              {(name) => (
                <Row
                  name={name}
                  depth={0}
                  selected={selected() === name}
                  onSelect={() => void select(name)}
                />
              )}
            </For>
          </div>
        </div>
        <div class={styles.right}>
          <PrefabPreview text={previewText} version={previewTick} />
          <Show when={selected()}>
            <div class={styles.meta} data-testid="library-meta">
              <div class={styles.metaName}>{selected()}</div>
              <Show when={stats()}>
                {(s) => (
                  <div>
                    {s()
                      .size.map((v) => Math.round(v))
                      .join(' × ')}{' '}
                    — {s().brushes} brushes, {s().entities} entities
                  </div>
                )}
              </Show>
            </div>
          </Show>
          <Show when={error()}>
            <div class={styles.error} data-testid="library-error">
              {error()}
            </div>
          </Show>
          <div class={styles.actions}>
            <button type="button" data-testid="library-save" onClick={() => void saveSelection()}>
              Save Selection As…
            </button>
            <button type="button" data-testid="library-import" onClick={importFiles}>
              Import…
            </button>
            <button
              type="button"
              data-testid="library-rename"
              disabled={!selected() || readonly()}
              onClick={() => void rename()}
            >
              Rename
            </button>
            <button
              type="button"
              data-testid="library-move"
              disabled={!selected() || readonly()}
              onClick={() => void move()}
            >
              Move to Folder
            </button>
            <button
              type="button"
              data-testid="library-delete"
              disabled={!selected() || readonly()}
              onClick={async () => {
                const name = selected();
                if (!name) return;
                await app.deletePrefab(name);
                setSelected(null);
                setPreviewText(null);
                await refresh();
              }}
            >
              Delete
            </button>
            <button
              type="button"
              data-testid="library-insert"
              disabled={!selected()}
              onClick={() => {
                const name = selected();
                if (name) void app.insertPrefab(name);
              }}
            >
              Insert
            </button>
          </div>
        </div>
      </div>
    </FloatingWindow>
  );
}

function Row(props: {
  readonly name: string;
  readonly depth: number;
  readonly selected: boolean;
  readonly onSelect: () => void;
}) {
  const base = () =>
    props.name.includes('/') ? props.name.slice(props.name.lastIndexOf('/') + 1) : props.name;
  return (
    <div
      class={`${styles.row} ${props.selected ? styles.rowSelected : ''}`}
      style={{ 'padding-left': `${8 + props.depth * 12}px` }}
      draggable="true"
      data-testid={`library-row-${props.name}`}
      data-prefab-name={props.name}
      onClick={props.onSelect}
      onDragStart={(e) => {
        e.dataTransfer?.setData('application/x-joole-prefab', props.name);
        e.dataTransfer?.setData('text/plain', props.name);
      }}
    >
      {base()}
    </div>
  );
}
