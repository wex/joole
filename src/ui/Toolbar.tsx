import { createSignal, For, onSettled, Show } from 'solid-js';
import { SPHERE_SIDE_PRESETS, type PrimitiveKind } from '@core/geom/index';
import { Icon } from './Icon';
import { toolInfo } from '@app/toolInfo';
import { commandSpec, effectiveBindings, formatChord, type CommandId } from '@app/commands';
import { MENUS, type MenuSpec } from '@app/menuLayout';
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
  /** The single command dispatch (T6.4): every menu item and command button routes here. */
  readonly onCommand: (id: CommandId) => void;
  /** The enabled state of a command, evaluated when a menu renders (T6.3). */
  readonly commandEnabled: (id: CommandId) => boolean;
  /** The checked state of a toggle command, or undefined for plain items (T6.4). */
  readonly commandChecked: (id: CommandId) => boolean | undefined;
  readonly onGridSize: (size: number) => void;
  readonly textureLock: boolean;
  readonly onBrushPrimitive: (kind: PrimitiveKind, sides: number) => void;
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
  tool('measure', `${toolInfo('measure').name}`, 'move', true),
];

// The toolbar tool buttons route through the command registry like every
// other command surface; the registry ids differ for two of them.
const TOOL_COMMAND: Record<ToolbarTool, CommandId> = {
  select: 'tool-select',
  brush: 'tool-brush',
  clip: 'tool-clip',
  mirror: 'tool-mirror',
  vertex: 'tool-vertex-edge',
  face: 'tool-face',
  texture: 'tool-texture',
  entity: 'tool-entity',
  rotate: 'tool-rotate',
  scale: 'tool-scale',
  measure: 'tool-measure',
};

const primitives: PrimitiveKind[] = ['box', 'wedge', 'cylinder', 'cone', 'sphere'];

export function Toolbar(props: ToolbarProps) {
  // The effective menu shortcut label of a command, or empty when unbound
  // (T5.1): menus mirror rebinds because the registry is the single source.
  const sc = (id: string) => {
    const chord = effectiveBindings(props.keyOverrides ?? {}).get(id);
    return chord ? formatChord(chord) : '';
  };
  const [openMenu, setOpenMenu] = createSignal<MenuSpec['id'] | null>(null);
  const [menuAt, setMenuAt] = createSignal({ left: 0, top: 0 });
  let root: HTMLDivElement | undefined;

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
  const closeMenus = () => setOpenMenu(null);

  onSettled(() => {
    const close = (event: PointerEvent) => {
      if (root && event.target instanceof Node && !root.contains(event.target)) {
        setOpenMenu(null);
      }
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpenMenu(null);
      }
    };
    document.addEventListener('pointerdown', close);
    document.addEventListener('keydown', escape);
    return () => {
      document.removeEventListener('pointerdown', close);
      document.removeEventListener('keydown', escape);
    };
  });

  const choose = (id: CommandId) => {
    setOpenMenu(null);
    props.onCommand(id);
  };
  const gridPower = () => Math.round(Math.log2(props.gridSize));
  const setGridPower = (power: number) => props.onGridSize(2 ** power);

  const menuItem = (id: CommandId) => {
    const spec = commandSpec(id);
    if (!spec) return null;
    const checked = props.commandChecked(id);
    const chord = sc(id);
    return (
      <li role="none">
        <button
          type="button"
          role={checked === undefined ? 'menuitem' : 'menuitemcheckbox'}
          aria-checked={checked === undefined ? undefined : checked ? 'true' : 'false'}
          data-testid={`menu-${id}`}
          disabled={!props.commandEnabled(id)}
          onClick={() => choose(id)}
        >
          {spec.title} {chord ? <span class={styles.shortcut}>{chord}</span> : null}
        </button>
      </li>
    );
  };

  return (
    <div
      class={styles.toolbar}
      style={{ zoom: `${props.scale}` }}
      ref={(el) => (root = el)}
      onScroll={(event) => {
        // Scrolling inside an open menu must not close it (T6.6b).
        if (!(event.target as HTMLElement).closest?.('[role=menu]')) closeMenus();
      }}
    >
      <For each={MENUS}>
        {(menu) => (
          <div class={styles.menuHolder}>
            <button
              type="button"
              class={styles.menuButton}
              aria-haspopup="menu"
              aria-expanded={openMenu() === menu.id ? 'true' : 'false'}
              data-testid={`menu-button-${menu.id}`}
              onClick={(event) => {
                const open = openMenu() !== menu.id;
                if (open) {
                  setMenuAt(menuPosition(event.currentTarget));
                }
                setOpenMenu(open ? menu.id : null);
              }}
            >
              {menu.title} <Icon name="chevronDown" />
            </button>
            <Show when={openMenu() === menu.id}>
              <ul
                class={styles.menu}
                role="menu"
                style={{
                  left: `${menuAt().left}px`,
                  top: `${menuAt().top}px`,
                  // T6.6b: cap the menu at the space below it so long menus
                  // scroll instead of running off a short window. The zoom
                  // scales viewport coordinates, so divide it out.
                  'max-height': `${window.innerHeight / props.scale - menuAt().top - 4}px`,
                  'overflow-y': 'auto',
                }}
              >
                <For each={menu.groups}>
                  {(group, groupIndex) => (
                    <>
                      <Show when={groupIndex() > 0}>
                        <li role="separator" class={styles.separator} aria-hidden="true" />
                      </Show>
                      <For each={group}>{(id) => menuItem(id)}</For>
                      {/* Recent files live in the File menu after the document group (T5.4). */}
                      <Show when={menu.id === 'file' && groupIndex() === 0}>
                        <Show when={(props.recentFiles ?? []).length > 0}>
                          <li role="separator" class={styles.separator} aria-hidden="true" />
                          <For each={(props.recentFiles ?? []).slice(0, 8)}>
                            {(name) => (
                              <li role="none">
                                <button
                                  type="button"
                                  role="menuitem"
                                  data-testid={`menu-recent-${name}`}
                                  onClick={() => {
                                    setOpenMenu(null);
                                    props.onOpenRecent?.(name);
                                  }}
                                >
                                  {name}
                                </button>
                              </li>
                            )}
                          </For>
                        </Show>
                      </Show>
                    </>
                  )}
                </For>
              </ul>
            </Show>
          </div>
        )}
      </For>
      <button
        type="button"
        class={styles.iconButton}
        title="Save"
        aria-label="Save"
        onClick={() => props.onCommand('save')}
      >
        <Icon name="save" />
      </button>
      <span class={styles.separator} />
      <button
        type="button"
        class={styles.iconButton}
        title="Undo"
        aria-label="Undo"
        disabled={!props.commandEnabled('undo')}
        onClick={() => props.onCommand('undo')}
      >
        <Icon name="undo" />
      </button>
      <button
        type="button"
        class={styles.iconButton}
        title="Redo"
        aria-label="Redo"
        disabled={!props.commandEnabled('redo')}
        onClick={() => props.onCommand('redo')}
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
              props.onCommand(TOOL_COMMAND[item.id]);
            }}
          >
            <Icon name={item.icon} />
            {toolInfo(item.id).shortcut && (
              <kbd class={styles.badge} data-testid={`hotkey-${item.id}`}>
                {toolInfo(item.id).shortcut.toUpperCase()}
              </kbd>
            )}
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
        onClick={() => props.onCommand('csg-subtract')}
      >
        <Icon name="csgSubtract" />
      </button>
      <button
        type="button"
        class={styles.iconButton}
        title="Hollow"
        aria-label="Hollow"
        onClick={() => props.onCommand('hollow-inward')}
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
        onClick={() => props.onCommand('toggle-texture-lock')}
      >
        <Icon name="lock" />
      </button>
      <span class={styles.spacer} />
      <a
        class={styles.version}
        data-testid="app-version"
        title={`Build ${__JOOLE_BUILD__}`}
        href="https://github.com/wex/joole"
        target="_blank"
        rel="noopener noreferrer"
      >
        Joole v{__JOOLE_VERSION__}
      </a>
      <button
        type="button"
        class={styles.iconButton}
        title={props.theme === 'dark' ? 'Use Light Theme' : 'Use Dark Theme'}
        aria-label={props.theme === 'dark' ? 'Use Light Theme' : 'Use Dark Theme'}
        onClick={() => props.onCommand('toggle-theme')}
      >
        <Icon name="sunMoon" />
      </button>
      <button
        type="button"
        class={styles.compileButton}
        data-testid="compile-button"
        disabled={!props.gameOpen}
        title={props.gameOpen ? 'Compile the map' : 'Open a game folder before compiling'}
        onClick={() => props.onCommand('compile')}
      >
        <Icon name="play" /> Compile
      </button>
    </div>
  );
}
