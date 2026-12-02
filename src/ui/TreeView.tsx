import { createSignal, For, Show, untrack } from 'solid-js';
import type { EditorApp } from '@app/index';
import type { Id, MapNode } from '@core/types/index';
import styles from './TreeView.module.css';

export interface TreeViewProps {
  readonly app: EditorApp;
  readonly version: () => number;
  /** T5.24: ordering of sibling rows — the document order is never changed. */
  readonly sort?: () => 'document' | 'name' | 'x' | 'y' | 'z';
  readonly onSortChange?: (sort: 'document' | 'name' | 'x' | 'y' | 'z') => void;
}

interface Row {
  readonly id: Id;
  readonly depth: number;
  readonly node: MapNode;
}

/** The document tree: worldspawn hierarchy with selection, reparent drag and group actions. */
export function TreeView(props: TreeViewProps) {
  const app = untrack(() => props.app);

  // T5.24: sibling ordering as a view option — the document is untouched.
  const sortedChildren = (node: MapNode): readonly Id[] => {
    if (node.kind === 'brush') return [];
    const mode = props.sort?.() ?? 'document';
    if (mode === 'document') return node.children;
    const key = (id: Id): [number, string] => {
      const child = app.document.nodes.get(id);
      if (!child) return [0, ''];
      if (mode === 'name') return [0, (child.name ?? '').toLowerCase()];
      const axis = mode === 'x' ? 0 : mode === 'y' ? 1 : 2;
      const box = app.nodeBounds(id);
      return [box ? (box.min[axis]! + box.max[axis]!) / 2 : 0, child.name ?? ''];
    };
    return [...node.children].sort((a, b) => {
      const [av, an] = key(a);
      const [bv, bn] = key(b);
      if (mode === 'name') return an.localeCompare(bn) || a.localeCompare(b);
      return av - bv || a.localeCompare(b);
    });
  };

  const rows = (): Row[] => {
    props.version();
    const out: Row[] = [];
    const doc = app.document;
    const walk = (id: Id, depth: number) => {
      const node = doc.nodes.get(id);
      if (!node) return;
      out.push({ id, depth, node });
      if (node.kind === 'entity' || node.kind === 'group') {
        for (const child of sortedChildren(node)) walk(child, depth + 1);
      }
    };
    walk(doc.worldspawn, 0);
    return out;
  };

  const label = (node: MapNode): string => {
    if (node.name) return node.name;
    if (node.kind === 'brush') return 'brush';
    if (node.kind === 'group') return 'group';
    return node.props.find(([k]) => k === 'classname')?.[1] ?? 'entity';
  };

  // T5.22: every node kind carries the flags — the buttons show on all rows.
  const groupState = (node: MapNode): { hidden: boolean; locked: boolean } => ({
    hidden: !!node.hidden,
    locked: !!node.locked,
  });

  let dragId: Id | null = null;
  const [editingId, setEditingId] = createSignal<Id | null>(null);
  const [menu, setMenu] = createSignal<{ x: number; y: number; id: Id } | null>(null);

  return (
    <div class={styles.tree} data-testid="tree-view" role="tree">
      <div class={styles.actions}>
        <button
          type="button"
          class={styles.actionButton}
          title="Tree ordering — document, then by name or position"
          data-testid="tree-sort"
          onClick={() => {
            const order = ['document', 'name', 'x', 'y', 'z'] as const;
            const current = props.sort?.() ?? 'document';
            const next = order[(order.indexOf(current) + 1) % order.length]!;
            props.onSortChange?.(next);
          }}
        >
          {(props.sort?.() ?? 'document') === 'document'
            ? 'A↕'
            : (props.sort?.() ?? '').toUpperCase()}
        </button>
        <button
          type="button"
          class={styles.actionButton}
          data-testid="tree-group"
          onClick={() => {
            // T5.21: the prompt is optional — empty keeps the default name.
            const name = window.prompt('Group name', '');
            app.groupSelection(name?.trim() || undefined);
          }}
        >
          Group
        </button>
        <button
          type="button"
          class={styles.actionButton}
          data-testid="tree-ungroup"
          onClick={() => app.ungroupSelection()}
        >
          Ungroup
        </button>
      </div>
      <For each={rows()}>
        {(row) => (
          <div
            role="treeitem"
            aria-selected={app.selection.has(row.id) ? 'true' : 'false'}
            class={[styles.row, app.selection.has(row.id) ? styles.rowSelected : '']}
            draggable={row.id !== app.document.worldspawn ? 'true' : 'false'}
            data-testid={`tree-row-${row.id}`}
            data-node-id={row.id}
            onDblClick={() => {
              if (row.node.kind === 'group') {
                if (app.scope === row.id) {
                  app.exitScope();
                } else {
                  app.enterScope(row.id);
                }
              }
            }}
            onClick={(e) => {
              setMenu(null);
              if (e.shiftKey) {
                app.setSelection([...app.selection, row.id]);
              } else {
                app.setSelection([row.id]);
              }
            }}
            onContextMenu={(e) => {
              // T5.23: the row menu operates on the row — select it first
              // when it is outside the current selection.
              e.preventDefault();
              e.stopPropagation();
              if (!app.selection.has(row.id)) app.setSelection([row.id]);
              setMenu({ x: e.clientX, y: e.clientY, id: row.id });
            }}
            onDragStart={(e) => {
              dragId = row.id;
              e.dataTransfer?.setData('text/plain', row.id);
            }}
            onDragOver={(e) => {
              const node = row.node;
              if (node.kind === 'entity' || node.kind === 'group') e.preventDefault();
            }}
            onDrop={(e) => {
              e.preventDefault();
              const id = dragId ?? e.dataTransfer?.getData('text/plain');
              // T5.23: Ctrl turns the reparent drag into a copy (brushes only
              // until T5.37).
              if (id && id !== row.id) {
                if (e.ctrlKey || e.metaKey) {
                  app.copyNodeTo(id, row.id);
                } else {
                  app.reparentNode(id, row.id);
                }
              }
              dragId = null;
            }}
            ref={(el) => {
              el.style.paddingLeft = `${row.depth * 14 + 6}px`;
            }}
          >
            <Show
              when={editingId() === row.id}
              fallback={
                <span
                  class={styles.rowLabel}
                  data-testid={`tree-label-${row.id}`}
                  onDblClick={(e) => {
                    // T5.21: double-clicking the label edits it in place; the
                    // group scope double-click stays on the row around it.
                    e.stopPropagation();
                    setEditingId(row.id);
                  }}
                >
                  {label(row.node)}
                </span>
              }
            >
              <input
                class={styles.rowEdit}
                data-testid={`tree-rename-${row.id}`}
                value={row.node.name ?? ''}
                ref={(el) => {
                  el.focus();
                  el.select();
                }}
                onClick={(e) => e.stopPropagation()}
                onDblClick={(e) => e.stopPropagation()}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    app.renameNode(row.id, e.currentTarget.value);
                    setEditingId(null);
                  }
                  if (e.key === 'Escape') setEditingId(null);
                  e.stopPropagation();
                }}
                onBlur={(e) => {
                  app.renameNode(row.id, e.currentTarget.value);
                  setEditingId(null);
                }}
              />
            </Show>
            <Show when={row.id !== app.document.worldspawn}>
              <button
                type="button"
                class={[styles.flagButton, groupState(row.node).hidden ? styles.flagOn : '']}
                title="Hide or show the node"
                data-testid={`tree-hide-${row.id}`}
                onClick={(e) => {
                  e.stopPropagation();
                  const node = row.node;
                  app.setGroupFlag(row.id, 'hidden', !node.hidden);
                }}
              >
                H
              </button>
              <button
                type="button"
                class={[styles.flagButton, groupState(row.node).locked ? styles.flagOn : '']}
                title="Lock or unlock the node"
                data-testid={`tree-lock-${row.id}`}
                onClick={(e) => {
                  e.stopPropagation();
                  const node = row.node;
                  app.setGroupFlag(row.id, 'locked', !node.locked);
                }}
              >
                L
              </button>
            </Show>
          </div>
        )}
      </For>
      <Show when={menu()}>
        {(m) => (
          <div
            class={styles.menu}
            data-testid="tree-context-menu"
            style={{ left: `${m().x}px`, top: `${m().y}px` }}
            ref={(el) => {
              el.addEventListener('pointerdown', (ev) => ev.stopPropagation());
            }}
          >
            <button
              type="button"
              class={styles.menuItem}
              data-testid="tree-menu-rename"
              onClick={() => {
                setEditingId(m().id);
                setMenu(null);
              }}
            >
              Rename
            </button>
            <button
              type="button"
              class={styles.menuItem}
              data-testid="tree-menu-cut"
              onClick={() => {
                void app.cutSelection();
                setMenu(null);
              }}
            >
              Cut
            </button>
            <button
              type="button"
              class={styles.menuItem}
              data-testid="tree-menu-copy"
              onClick={() => {
                void app.copySelection();
                setMenu(null);
              }}
            >
              Copy
            </button>
            <button
              type="button"
              class={styles.menuItem}
              data-testid="tree-menu-delete"
              onClick={() => {
                app.deleteSelection();
                setMenu(null);
              }}
            >
              Delete
            </button>
            <button
              type="button"
              class={styles.menuItem}
              data-testid="tree-menu-group"
              onClick={() => {
                app.groupSelection();
                setMenu(null);
              }}
            >
              Group
            </button>
            <button
              type="button"
              class={styles.menuItem}
              data-testid="tree-menu-ungroup"
              onClick={() => {
                app.ungroupSelection();
                setMenu(null);
              }}
            >
              Ungroup
            </button>
          </div>
        )}
      </Show>
    </div>
  );
}
