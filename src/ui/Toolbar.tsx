import { createSignal, For, onSettled, Show } from 'solid-js';
import { SPHERE_SIDE_PRESETS, type PrimitiveKind } from '@core/geom/index';
import { Icon } from './Icon';
import { toolInfo } from '@app/toolInfo';
import { effectiveBindings, formatChord } from '@app/commands';
import styles from './Toolbar.module.css';

export type ToolbarTool =
  | 'select'
  | 'brush'
  | 'clip'
  | 'mirror'
  | 'vertex'
  | 'face'
  | 'texture'
  | 'entity'
  | 'rotate'
  | 'scale'
  | 'measure';

export interface ToolbarProps {
  /** Key-binding overrides per command id, for menu shortcut labels (T5.1). */
  readonly keyOverrides?: Record<string, string>;
  readonly gridSize: number;
  readonly scale: number;
  readonly theme: 'dark' | 'light';
  readonly activeTool: ToolbarTool;
  readonly brushPrimitive: PrimitiveKind;
  readonly brushSides: number;
  readonly recentFiles?: readonly string[];
  readonly onOpenRecent?: (name: string) => void;
  readonly onNewMap: () => void;
  readonly onCloseMap: () => void;
  readonly onOpenGameData: () => void;
  readonly onExportResources: () => void;
  readonly onOpenMap: () => void;
  readonly onOpenSettings: () => void;
  readonly onExportMap: () => void;
  readonly onSaveAs: () => void;
  readonly onSaveProject: () => void;
  readonly onUndo: () => void;
  readonly onRedo: () => void;
  readonly canUndo: boolean;
  readonly canRedo: boolean;
  readonly onDelete: () => void;
  readonly onGroup: () => void;
  readonly onUngroup: () => void;
  readonly onToggleGroupPick: () => void;
  readonly groupPick: () => boolean;
  readonly onCsgSubtract: () => void;
  readonly onCsgIntersect: () => void;
  readonly onCsgMerge: () => void;
  readonly onHollow: (direction: 'inward' | 'outward') => void;
  readonly onFlip: (axis: 0 | 1 | 2) => void;
  readonly onMirror: (axis: 0 | 1 | 2) => void;
  readonly onAlign: (mode: 'center' | 'left' | 'right' | 'bottom' | 'top') => void;
  readonly onRotate90: () => void;
  readonly onApplyTexture: () => void;
  readonly onFitTexture: () => void;
  readonly onResetTexture: () => void;
  readonly onJustifyTexture: (edge: 'left' | 'right' | 'top' | 'bottom') => void;
  readonly onGridSize: (size: number) => void;
  readonly textureLock: boolean;
  readonly onToggleTheme: () => void;
  readonly onToggleTextureLock: () => void;
  readonly onTool: (tool: ToolbarTool) => void;
  readonly onBrushPrimitive: (kind: PrimitiveKind, sides: number) => void;
  readonly onCompile: () => void;
  readonly gameOpen: boolean;
}

function tool(
  id: ToolbarTool,
  label: string,
  icon: Parameters<typeof Icon>[0]['name'],
  enabled = false,
) {
  return { id, label, icon, enabled };
}

// The titles come from the one tool-metadata table (T1.16).
const tools = [
  tool(
    'select',
    `${toolInfo('select').name} (${toolInfo('select').shortcut})`,
    'mousePointer',
    true,
  ),
  tool('brush', `${toolInfo('brush').name} (${toolInfo('brush').shortcut})`, 'box', true),
  tool('entity', `${toolInfo('entity').name} (${toolInfo('entity').shortcut})`, 'circleUser', true),
  tool('clip', `${toolInfo('clip').name} (${toolInfo('clip').shortcut})`, 'clip', true),
  tool('mirror', `${toolInfo('mirror').name} (${toolInfo('mirror').shortcut})`, 'mirror', true),
  tool('rotate', `${toolInfo('rotate').name} (${toolInfo('rotate').shortcut})`, 'rotateCcw', true),
  tool('scale', `${toolInfo('scale').name} (${toolInfo('scale').shortcut})`, 'scale', true),
  tool('vertex', `Vertex/edge (${toolInfo('vertex').shortcut})`, 'move', true),
  tool('face', `${toolInfo('face').name} (${toolInfo('face').shortcut})`, 'scan', true),
  tool('texture', `${toolInfo('texture').name} (${toolInfo('texture').shortcut})`, 'brush', true),
];

const primitives: PrimitiveKind[] = ['box', 'wedge', 'cylinder', 'cone', 'sphere'];

export function Toolbar(props: ToolbarProps) {
  // The effective menu shortcut label of a command, or empty when unbound
  // (T5.1): menus mirror rebinds because the registry is the single source.
  const sc = (id: string) => {
    const chord = effectiveBindings(props.keyOverrides ?? {}).get(id);
    return chord ? formatChord(chord) : '';
  };
  const [fileOpen, setFileOpen] = createSignal(false);
  const [editOpen, setEditOpen] = createSignal(false);
  const [fileMenuAt, setFileMenuAt] = createSignal({ left: 0, top: 0 });
  const [editMenuAt, setEditMenuAt] = createSignal({ left: 0, top: 0 });
  let root: HTMLDivElement | undefined;
  let fileButton: HTMLButtonElement | undefined;
  let editButton: HTMLButtonElement | undefined;

  const menuPosition = (element: HTMLElement) => {
    const rect = element.getBoundingClientRect();
    // The fixed menu inherits the toolbar zoom. CSS zoom scales even fixed
    // coordinates, so convert the desired viewport position back into the
    // zoomed element's coordinate space. The visual gap is the scaled 2px
    // space-2xs token.
    return {
      left: rect.left / props.scale,
      top: (rect.bottom + 2 * props.scale) / props.scale,
    };
  };
  const closeMenus = () => {
    setFileOpen(false);
    setEditOpen(false);
  };

  onSettled(() => {
    const close = (event: PointerEvent) => {
      if (root && event.target instanceof Node && !root.contains(event.target)) {
        setFileOpen(false);
        setEditOpen(false);
      }
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setFileOpen(false);
        setEditOpen(false);
      }
    };
    document.addEventListener('pointerdown', close);
    document.addEventListener('keydown', escape);
    return () => {
      document.removeEventListener('pointerdown', close);
      document.removeEventListener('keydown', escape);
    };
  });

  const choose = (action: () => void) => {
    setFileOpen(false);
    setEditOpen(false);
    action();
  };
  const gridPower = () => Math.round(Math.log2(props.gridSize));
  const setGridPower = (power: number) => props.onGridSize(2 ** power);

  return (
    <div
      class={styles.toolbar}
      style={{ zoom: `${props.scale}` }}
      ref={(el) => (root = el)}
      onScroll={closeMenus}
    >
      <div class={styles.menuHolder}>
        <button
          type="button"
          class={styles.menuButton}
          aria-haspopup="menu"
          aria-expanded={fileOpen() ? 'true' : 'false'}
          ref={(el) => (fileButton = el)}
          onClick={() => {
            const open = !fileOpen();
            setEditOpen(false);
            if (open && fileButton) {
              setFileMenuAt(menuPosition(fileButton));
            }
            setFileOpen(open);
          }}
        >
          File <Icon name="chevronDown" />
        </button>
        <Show when={fileOpen()}>
          <ul
            class={styles.menu}
            role="menu"
            style={{ left: `${fileMenuAt().left}px`, top: `${fileMenuAt().top}px` }}
          >
            <li role="none">
              <button
                type="button"
                role="menuitem"
                data-testid="menu-new-map"
                onClick={() => choose(props.onNewMap)}
              >
                New
              </button>
            </li>
            <li role="none">
              <button
                type="button"
                role="menuitem"
                data-testid="menu-close-map"
                onClick={() => choose(props.onCloseMap)}
              >
                Close
              </button>
            </li>
            <li role="none">
              <button
                type="button"
                role="menuitem"
                data-testid="menu-game-data"
                onClick={() => choose(props.onOpenGameData)}
              >
                Game Data…
              </button>
            </li>
            <li role="none">
              <button type="button" role="menuitem" onClick={() => choose(props.onOpenMap)}>
                Open Map…
              </button>
            </li>
            <Show when={(props.recentFiles ?? []).length > 0}>
              <li role="separator" class={styles.separator} aria-hidden="true" />
              <For each={(props.recentFiles ?? []).slice(0, 8)}>
                {(name) => (
                  <li role="none">
                    <button
                      type="button"
                      role="menuitem"
                      data-testid={`menu-recent-${name}`}
                      onClick={() => choose(() => props.onOpenRecent?.(name))}
                    >
                      {name}
                    </button>
                  </li>
                )}
              </For>
              <li role="separator" class={styles.separator} aria-hidden="true" />
            </Show>
            <li role="none">
              <button
                type="button"
                role="menuitem"
                data-testid="menu-save-as"
                onClick={() => choose(props.onSaveAs)}
              >
                Save As… <span class={styles.shortcut}>{sc('save-as')}</span>
              </button>
            </li>
            <li role="none">
              <button type="button" role="menuitem" onClick={() => choose(props.onExportMap)}>
                Export .map…
              </button>
            </li>
            <li role="none">
              <button
                type="button"
                role="menuitem"
                data-testid="menu-export-resources"
                onClick={() => choose(props.onExportResources)}
              >
                Export Resources…
              </button>
            </li>
            <li role="none">
              <button type="button" role="menuitem" onClick={() => choose(props.onOpenSettings)}>
                Settings… <span class={styles.shortcut}>{sc('settings')}</span>
              </button>
            </li>
          </ul>
        </Show>
      </div>
      <div class={styles.menuHolder}>
        <button
          type="button"
          class={styles.menuButton}
          aria-haspopup="menu"
          aria-expanded={editOpen() ? 'true' : 'false'}
          ref={(el) => (editButton = el)}
          onClick={() => {
            const open = !editOpen();
            setFileOpen(false);
            if (open && editButton) {
              setEditMenuAt(menuPosition(editButton));
            }
            setEditOpen(open);
          }}
        >
          Edit <Icon name="chevronDown" />
        </button>
        <Show when={editOpen()}>
          <ul
            class={styles.menu}
            role="menu"
            style={{ left: `${editMenuAt().left}px`, top: `${editMenuAt().top}px` }}
          >
            <li role="none">
              <button
                type="button"
                role="menuitem"
                disabled={!props.canUndo}
                onClick={() => choose(props.onUndo)}
              >
                Undo {sc('undo') ? <span class={styles.shortcut}>{sc('undo')}</span> : null}
              </button>
            </li>
            <li role="none">
              <button
                type="button"
                role="menuitem"
                disabled={!props.canRedo}
                onClick={() => choose(props.onRedo)}
              >
                Redo {sc('redo') ? <span class={styles.shortcut}>{sc('redo')}</span> : null}
              </button>
            </li>
            <li role="none">
              <button type="button" role="menuitem" onClick={() => choose(props.onDelete)}>
                Delete {sc('delete') ? <span class={styles.shortcut}>{sc('delete')}</span> : null}
              </button>
            </li>
            <li role="none">
              <button type="button" role="menuitem" onClick={() => choose(props.onGroup)}>
                Group {sc('group') ? <span class={styles.shortcut}>{sc('group')}</span> : null}
              </button>
            </li>
            <li role="none">
              <button type="button" role="menuitem" onClick={() => choose(props.onUngroup)}>
                Ungroup{' '}
                {sc('ungroup') ? <span class={styles.shortcut}>{sc('ungroup')}</span> : null}
              </button>
            </li>
            <li role="none">
              <button
                type="button"
                role="menuitemcheckbox"
                aria-checked={props.groupPick() ? 'true' : 'false'}
                onClick={() => choose(props.onToggleGroupPick)}
              >
                Group Pick Mode <span class={styles.shortcut}>G</span>
              </button>
            </li>
            <li role="none">
              <button type="button" role="menuitem" onClick={() => choose(props.onCsgSubtract)}>
                CSG Subtract
              </button>
            </li>
            <li role="none">
              <button type="button" role="menuitem" onClick={() => choose(props.onCsgMerge)}>
                CSG Merge (convex)
              </button>
              <button type="button" role="menuitem" onClick={() => choose(props.onCsgIntersect)}>
                CSG Intersect
              </button>
            </li>
            <li role="none">
              <button
                type="button"
                role="menuitem"
                onClick={() => choose(() => props.onHollow('inward'))}
              >
                Hollow Inward
              </button>
            </li>
            <li role="none">
              <button
                type="button"
                role="menuitem"
                onClick={() => choose(() => props.onHollow('outward'))}
              >
                Hollow Outward
              </button>
            </li>
            <li role="none">
              <button type="button" role="menuitem" onClick={() => choose(() => props.onFlip(0))}>
                Flip X
              </button>
            </li>
            <li role="none">
              <button type="button" role="menuitem" onClick={() => choose(() => props.onFlip(1))}>
                Flip Y
              </button>
            </li>
            <li role="none">
              <button type="button" role="menuitem" onClick={() => choose(() => props.onFlip(2))}>
                Flip Z
              </button>
            </li>
            <li role="none">
              <button type="button" role="menuitem" onClick={() => choose(() => props.onMirror(0))}>
                Mirror X
              </button>
            </li>
            <li role="none">
              <button type="button" role="menuitem" onClick={() => choose(() => props.onMirror(1))}>
                Mirror Y
              </button>
            </li>
            <li role="none">
              <button type="button" role="menuitem" onClick={() => choose(() => props.onMirror(2))}>
                Mirror Z
              </button>
            </li>
            <li role="none">
              <button type="button" role="menuitem" onClick={() => choose(props.onRotate90)}>
                Rotate 90°
              </button>
            </li>
            <li role="none">
              <button
                type="button"
                role="menuitem"
                onClick={() => choose(() => props.onAlign('center'))}
              >
                Align Center
              </button>
            </li>
            <li role="none">
              <button
                type="button"
                role="menuitem"
                onClick={() => choose(() => props.onAlign('top'))}
              >
                Align Top
              </button>
            </li>
            <li role="none">
              <button
                type="button"
                role="menuitem"
                onClick={() => choose(() => props.onAlign('bottom'))}
              >
                Align Bottom
              </button>
            </li>
            <li role="none">
              <button
                type="button"
                role="menuitem"
                onClick={() => choose(() => props.onAlign('left'))}
              >
                Align Left
              </button>
            </li>
            <li role="none">
              <button
                type="button"
                role="menuitem"
                onClick={() => choose(() => props.onAlign('right'))}
              >
                Align Right
              </button>
            </li>
            <li role="none">
              <button type="button" role="menuitem" onClick={() => choose(props.onApplyTexture)}>
                Apply Texture
              </button>
            </li>
            <li role="none">
              <button type="button" role="menuitem" onClick={() => choose(props.onFitTexture)}>
                Fit Texture
              </button>
            </li>
            <li role="none">
              <button
                type="button"
                role="menuitem"
                onClick={() => choose(() => props.onJustifyTexture('left'))}
              >
                Justify Left
              </button>
            </li>
            <li role="none">
              <button
                type="button"
                role="menuitem"
                onClick={() => choose(() => props.onJustifyTexture('right'))}
              >
                Justify Right
              </button>
            </li>
            <li role="none">
              <button
                type="button"
                role="menuitem"
                onClick={() => choose(() => props.onJustifyTexture('top'))}
              >
                Justify Top
              </button>
            </li>
            <li role="none">
              <button
                type="button"
                role="menuitem"
                onClick={() => choose(() => props.onJustifyTexture('bottom'))}
              >
                Justify Bottom
              </button>
            </li>
            <li role="none">
              <button type="button" role="menuitem" onClick={() => choose(props.onResetTexture)}>
                Reset Texture
              </button>
            </li>
          </ul>
        </Show>
      </div>
      <button
        type="button"
        class={styles.iconButton}
        title="Save"
        aria-label="Save"
        onClick={() => props.onSaveProject()}
      >
        <Icon name="save" />
      </button>
      <span class={styles.separator} />
      <button
        type="button"
        class={styles.iconButton}
        title="Undo"
        aria-label="Undo"
        disabled={!props.canUndo}
        onClick={() => props.onUndo()}
      >
        <Icon name="undo" />
      </button>
      <button
        type="button"
        class={styles.iconButton}
        title="Redo"
        aria-label="Redo"
        disabled={!props.canRedo}
        onClick={() => props.onRedo()}
      >
        <Icon name="redo" />
      </button>
      <span class={styles.separator} />
      <For each={tools}>
        {(item) => (
          <button
            type="button"
            class={styles.iconButton}
            title={item.label}
            aria-label={item.label}
            aria-pressed={props.activeTool === item.id ? 'true' : 'false'}
            disabled={!item.enabled}
            onClick={() => {
              props.onTool(item.id);
            }}
          >
            <Icon name={item.icon} />
            <kbd class={styles.badge} data-testid={`hotkey-${item.id}`}>
              {toolInfo(item.id).shortcut.toUpperCase()}
            </kbd>
          </button>
        )}
      </For>
      <Show when={props.activeTool === 'brush'}>
        <label class={styles.primitiveControl}>
          <span>Primitive</span>
          <select
            aria-label="Brush primitive"
            value={props.brushPrimitive}
            onChange={(event) =>
              props.onBrushPrimitive(event.currentTarget.value as PrimitiveKind, props.brushSides)
            }
          >
            <For each={primitives}>{(kind) => <option value={kind}>{kind}</option>}</For>
          </select>
        </label>
        <label class={styles.primitiveControl}>
          <span>Sides</span>
          <Show
            when={props.brushPrimitive === 'sphere'}
            fallback={
              <input
                type="number"
                min="3"
                max="64"
                value={props.brushSides}
                aria-label="Primitive sides"
                onChange={(event) =>
                  props.onBrushPrimitive(props.brushPrimitive, Number(event.currentTarget.value))
                }
              />
            }
          >
            <select
              aria-label="Primitive sides"
              value={props.brushSides}
              onChange={(event) =>
                props.onBrushPrimitive(props.brushPrimitive, Number(event.currentTarget.value))
              }
            >
              <For each={SPHERE_SIDE_PRESETS}>
                {(sides) => <option value={sides}>{sides}</option>}
              </For>
            </select>
          </Show>
        </label>
      </Show>
      <span class={styles.separator} />
      <button
        type="button"
        class={styles.iconButton}
        title="CSG Subtract"
        aria-label="CSG Subtract"
        onClick={() => props.onCsgSubtract()}
      >
        <Icon name="csgSubtract" />
      </button>
      <button
        type="button"
        class={styles.iconButton}
        title="Hollow"
        aria-label="Hollow"
        onClick={() => props.onHollow('inward')}
      >
        <Icon name="hollow" />
      </button>
      <span class={styles.separator} />
      <span class={styles.gridControl}>
        <Icon name="grid" />
        <input
          type="range"
          min="0"
          max="8"
          step="1"
          value={gridPower()}
          aria-label="Grid size"
          onInput={(event) => setGridPower(Number(event.currentTarget.value))}
        />
        <output>{`Grid ${props.gridSize}`}</output>
      </span>
      <button
        type="button"
        class={styles.iconButton}
        title="Texture lock"
        aria-label="Texture lock"
        aria-pressed={props.textureLock ? 'true' : 'false'}
        onClick={() => props.onToggleTextureLock()}
      >
        <Icon name="lock" />
      </button>
      <span class={styles.spacer} />
      <span class={styles.version} data-testid="app-version" title={`Build ${__JOOLE_BUILD__}`}>
        v{__JOOLE_VERSION__}
      </span>
      <button
        type="button"
        class={styles.iconButton}
        title={props.theme === 'dark' ? 'Use Light Theme' : 'Use Dark Theme'}
        aria-label={props.theme === 'dark' ? 'Use Light Theme' : 'Use Dark Theme'}
        onClick={() => props.onToggleTheme()}
      >
        <Icon name="sunMoon" />
      </button>
      <button
        type="button"
        class={styles.compileButton}
        data-testid="compile-button"
        disabled={!props.gameOpen}
        title={props.gameOpen ? 'Compile the map' : 'Open a game folder before compiling'}
        onClick={() => props.onCompile()}
      >
        <Icon name="play" /> Compile
      </button>
    </div>
  );
}
