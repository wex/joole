import { createEffect, createSignal, For, onSettled, Show } from 'solid-js';
import styles from './TextureBrowser.module.css';

export interface TextureEntry {
  readonly name: string;
  readonly source: string;
}

export interface TextureBrowserProps {
  readonly entries: readonly TextureEntry[];
  readonly inUse: () => ReadonlySet<string>;
  readonly selected: () => string;
  /** The thumbnail size in CSS pixels (T1.12); the cells are derived from it. */
  readonly thumbSize?: () => number;
  readonly onSelect: (name: string) => void;
  /** Bookmark slots 1–8 (T375.6); empty strings are empty slots. */
  readonly bookmarks?: () => readonly string[];
  /** Assigns or clears a bookmark slot: name or '' (T375.6). */
  readonly onBookmarkAssign?: (slot: number, name: string) => void;
  /** T5.31: named texture lists and the active filter. */
  readonly lists?: () => readonly { readonly name: string; readonly textures: readonly string[] }[];
  readonly activeList?: () => string;
  readonly onListFilter?: (name: string) => void;
  readonly onAddToList?: (listName: string, texture: string) => void;
  readonly onExportLists?: () => void;
  readonly onImportLists?: () => void;
  /** Loads and converts a texture, returning its rgba bitmap and size. */
  readonly load: (
    name: string,
  ) => Promise<{ width: number; height: number; rgba: Uint8Array } | null>;
}

// The cell metrics follow the thumbnail slider: the label row adds 32 px.
const cellPaddingX = 28;
const cellLabelHeight = 32;
const overscanRows = 2;

function folderOf(name: string): string {
  const slash = name.lastIndexOf('/');
  return slash < 0 ? '' : name.slice(0, slash);
}

function baseName(name: string): string {
  const slash = name.lastIndexOf('/');
  return slash < 0 ? name : name.slice(slash + 1);
}

interface Thumb {
  readonly bitmap: ImageBitmap | null;
  readonly width: number;
  readonly height: number;
}

/** Bitmaps survive re-mounts; conversion happens once per texture. */
const thumbCache = new Map<string, Thumb>();

/**
 * The texture browser: folder filter, name search, in-use filter, a
 * virtualised thumbnail grid with lazy conversion and a details footer.
 * Follows the design system's TextureBrowser component.
 */
export function TextureBrowser(props: TextureBrowserProps) {
  const [search, setSearch] = createSignal('');
  const [onlyInUse, setOnlyInUse] = createSignal(false);
  const [folder, setFolder] = createSignal<string | null>(null);
  const [scrollTop, setScrollTop] = createSignal(0);
  const [viewport, setViewport] = createSignal({ width: 600, height: 200 });
  // T5.30: right-click menu on a thumbnail.
  const [menu, setMenu] = createSignal<{ x: number; y: number; entry: TextureEntry } | null>(null);
  const [details, setDetails] = createSignal<string | null>(null);
  const requested = new Set<string>();
  let scrollElement: HTMLDivElement | undefined;

  const folders = () => {
    const roots = new Map<string, Set<string>>();
    for (const entry of props.entries) {
      const root = entry.source.split('/')[0] ?? entry.source;
      if (!roots.has(root)) roots.set(root, new Set());
      roots.get(root)!.add(folderOf(entry.name));
    }
    return [...roots.entries()].map(([root, set]) => ({
      root,
      folders: [...set].sort(),
    }));
  };

  const filtered = () => {
    const needle = search().trim().toLowerCase();
    const used = onlyInUse() ? props.inUse() : null;
    return props.entries.filter((entry) => {
      if (folder() !== null && folderOf(entry.name) !== folder()) return false;
      if (needle && !entry.name.toLowerCase().includes(needle)) return false;
      if (used && !used.has(entry.name)) return false;
      return true;
    });
  };

  const thumbPixels = () => props.thumbSize?.() ?? 64;
  const cellWidth = () => thumbPixels() + cellPaddingX;
  const cellHeight = () => thumbPixels() + cellLabelHeight;
  const columns = () => Math.max(1, Math.floor(viewport().width / cellWidth()));
  // T5.31: the active list filter narrows the search-filtered entries.
  const listFiltered = () => {
    const active = props.activeList?.() ?? '';
    const items = filtered();
    if (!active) return items;
    const list = props.lists?.().find((row) => row.name === active);
    if (!list) return items;
    const members = new Set(list.textures);
    return items.filter((entry) => members.has(entry.name));
  };

  const rows = () => Math.ceil(listFiltered().length / columns());
  const gridHeight = () => rows() * cellHeight();
  const firstRow = () => Math.max(0, Math.floor(scrollTop() / cellHeight()) - overscanRows);
  const lastRow = () =>
    Math.min(rows(), Math.ceil((scrollTop() + viewport().height) / cellHeight()) + overscanRows);

  const visible = () => {
    const out: { entry: TextureEntry; index: number }[] = [];
    const items = listFiltered();
    for (let row = firstRow(); row < lastRow(); row++) {
      for (let col = 0; col < columns(); col++) {
        const index = row * columns() + col;
        if (index < items.length) out.push({ entry: items[index]!, index });
      }
    }
    return out;
  };

  const [version, setVersion] = createSignal(0);

  const request = (name: string) => {
    if (requested.has(name)) return;
    requested.add(name);
    void props.load(name).then(async (loaded) => {
      if (loaded) {
        const data = new ImageData(new Uint8ClampedArray(loaded.rgba), loaded.width, loaded.height);
        thumbCache.set(name, {
          bitmap: await createImageBitmap(data),
          width: loaded.width,
          height: loaded.height,
        });
      } else {
        thumbCache.set(name, { bitmap: null, width: 0, height: 0 });
      }
      setVersion((v) => v + 1);
    });
  };

  const selectedEntry = () => props.entries.find((entry) => entry.name === props.selected());

  onSettled(() => {
    if (!scrollElement) return;
    const observer = new ResizeObserver(() => {
      if (scrollElement) {
        setViewport({ width: scrollElement.clientWidth, height: scrollElement.clientHeight });
      }
    });
    observer.observe(scrollElement);
    return () => observer.disconnect();
  });

  // Scroll the selected texture into view when it is not visible (T375.6):
  // bookmark keys change the selection externally. A selection hidden by the
  // search or folder filter clears the filters so the jump target shows.
  createEffect(
    () => props.selected(),
    (name) => {
      if (!name || !scrollElement) return;
      const items = filtered();
      let index = items.findIndex((entry) => entry.name === name);
      if (index < 0) {
        if (!search() && folder() === null) return;
        setSearch('');
        setFolder(null);
        index = filtered().findIndex((entry) => entry.name === name);
        if (index < 0) return;
      }
      const row = Math.floor(index / columns());
      const top = row * cellHeight();
      const bottom = top + cellHeight();
      const viewTop = scrollElement.scrollTop;
      const viewBottom = viewTop + scrollElement.clientHeight;
      if (top < viewTop) {
        scrollElement.scrollTop = top;
      } else if (bottom > viewBottom) {
        scrollElement.scrollTop = bottom - scrollElement.clientHeight;
      }
    },
  );

  return (
    <div class={styles.browser} data-testid="texture-browser">
      <div class={styles.controls}>
        <select
          aria-label="Texture folder"
          class={styles.folder}
          value={folder() ?? ''}
          onChange={(event) => setFolder(event.currentTarget.value || null)}
        >
          <option value="">All textures ({props.entries.length})</option>
          <For each={folders()}>
            {(group) => (
              <For each={group.folders}>
                {(name) => (
                  <option value={name}>
                    {group.root}: {name || '(root)'}
                  </option>
                )}
              </For>
            )}
          </For>
        </select>
        <select
          class={styles.listFilter}
          aria-label="Texture list filter"
          data-testid="texture-list-filter"
          value={props.activeList?.() ?? ''}
          onChange={(event) => props.onListFilter?.(event.currentTarget.value)}
        >
          <option value="">All lists</option>
          <For each={props.lists?.() ?? []}>
            {(list) => <option value={list.name}>{list.name}</option>}
          </For>
        </select>
        <button
          type="button"
          class={styles.headerButton}
          title="Export bookmarks and lists to a JSON file"
          data-testid="texture-lists-export"
          onClick={() => props.onExportLists?.()}
        >
          Export
        </button>
        <button
          type="button"
          class={styles.headerButton}
          title="Import bookmarks and lists from a JSON file"
          data-testid="texture-lists-import"
          onClick={() => props.onImportLists?.()}
        >
          Import
        </button>
        <input
          type="search"
          aria-label="Search textures"
          placeholder="Search textures"
          class={styles.search}
          value={search()}
          onInput={(event) => setSearch(event.currentTarget.value)}
        />
        <label class={styles.inuse}>
          <input
            type="checkbox"
            checked={onlyInUse()}
            onChange={(event) => setOnlyInUse(event.currentTarget.checked)}
          />
          In use
        </label>
      </div>
      <Show when={props.bookmarks}>
        {(bookmarks) => (
          <div class={styles.bookmarks} data-testid="texture-bookmarks">
            <For each={bookmarks()().slice(0, 8)}>
              {(name, slot) => (
                <button
                  type="button"
                  class={[
                    styles.bookmark,
                    { [styles.selected as string]: props.selected() === name && name !== '' },
                  ]}
                  title={
                    name
                      ? `${slot() + 1}: ${name} — click applies, Alt+click reassigns, Ctrl+click clears`
                      : `${slot() + 1}: empty — Alt+click or Alt+${slot() + 1} stores the current texture`
                  }
                  onClick={(event) => {
                    if (event.altKey) {
                      props.onBookmarkAssign?.(slot(), props.selected());
                    } else if (event.ctrlKey || event.metaKey) {
                      props.onBookmarkAssign?.(slot(), '');
                    } else if (name) {
                      props.onSelect(name);
                    }
                  }}
                >
                  <Show when={name} fallback={<span class={styles.slotnum}>{slot() + 1}</span>}>
                    <ThumbCanvas name={name} request={request} version={version} size={() => 20} />
                  </Show>
                </button>
              )}
            </For>
          </div>
        )}
      </Show>
      <div
        class={styles.grid}
        ref={(el) => (scrollElement = el)}
        onScroll={(event) => setScrollTop(event.currentTarget.scrollTop)}
      >
        <div
          class={styles.spacer}
          ref={(el) => {
            createEffect(
              () => gridHeight(),
              (height) => {
                el.style.height = `${height}px`;
              },
            );
          }}
        >
          <For each={visible()}>
            {({ entry, index }) => {
              const staticRow = Math.floor(index / columns());
              const staticCol = index % columns();
              return (
                <button
                  type="button"
                  data-testid="texture-cell"
                  class={[
                    styles.cell,
                    { [styles.selected as string]: props.selected() === entry.name },
                  ]}

                  ref={(el) => {
                    el.style.left = `${staticCol * cellWidth()}px`;
                    el.style.top = `${staticRow * cellHeight()}px`;
                    el.style.width = `${cellWidth()}px`;
                    el.style.height = `${cellHeight()}px`;
                  }}
                  title={entry.name}
                  onClick={() => {
                    setMenu(null);
                    props.onSelect(entry.name);
                  }}
                  onContextMenu={(event) => {
                    event.preventDefault();
                    setMenu({ x: event.clientX, y: event.clientY, entry });
                  }}
                >
                  <ThumbCanvas
                    name={entry.name}
                    request={request}
                    version={version}
                    size={thumbPixels}
                  />
                  <span class={styles.name}>{baseName(entry.name)}</span>
                </button>
              );
            }}
          </For>
        </div>
      </div>
      <Show when={menu()}>
        {(m) => (
          <div
            class={styles.menu}
            data-testid="texture-menu"
            style={{ left: `${m().x}px`, top: `${m().y}px` }}
          >
            <button
              type="button"
              class={styles.menuItem}
              data-testid="texture-menu-apply"
              onClick={() => {
                props.onSelect(m().entry.name);
                setMenu(null);
              }}
            >
              Apply
            </button>
            <button
              type="button"
              class={styles.menuItem}
              data-testid="texture-menu-add-to-list"
              onClick={() => {
                const listName = window.prompt('Add to list (new or existing):');
                if (listName) props.onAddToList?.(listName, m().entry.name);
                setMenu(null);
              }}
            >
              Add to list…
            </button>
            <button
              type="button"
              class={styles.menuItem}
              data-testid="texture-menu-bookmark"
              onClick={() => {
                // First empty slot wins; otherwise the menu item is a no-op.
                const slots = props.bookmarks?.() ?? [];
                const free = slots.findIndex((name) => name === '');
                if (free >= 0) props.onBookmarkAssign?.(free, m().entry.name);
                setMenu(null);
              }}
            >
              Bookmark
            </button>
            <button
              type="button"
              class={styles.menuItem}
              data-testid="texture-menu-details"
              onClick={() => {
                const entry = m().entry;
                setMenu(null);
                void props.load(entry.name).then((loaded) => {
                  setDetails(
                    loaded
                      ? `${entry.name}
${loaded.width}×${loaded.height}
Source: ${entry.source}`
                      : `${entry.name}
Source: ${entry.source}
(could not be loaded)`,
                  );
                });
              }}
            >
              Details
            </button>
          </div>
        )}
      </Show>
      <Show when={details()}>
        {(text) => (
          <div
            class={styles.details}
            data-testid="texture-details"
            onClick={() => setDetails(null)}
          >
            <pre>{text()}</pre>
          </div>
        )}
      </Show>
      <div class={styles.footer} data-testid="texture-browser-footer">
        <Show when={selectedEntry()} fallback={<span>No texture selected.</span>}>
          {(entry) => {
            version();
            const thumb = () => thumbCache.get(entry().name);
            return (
              <span title={entry().name}>
                {entry().name}
                {thumb()?.width ? ` ${thumb()!.width}×${thumb()!.height}` : ''} — {entry().source}
              </span>
            );
          }}
        </Show>
      </div>
    </div>
  );
}

/** One cell's thumbnail: requests conversion lazily and redraws on arrival. */
function ThumbCanvas(props: {
  readonly name: string;
  readonly request: (name: string) => void;
  readonly version: () => number;
  readonly size: () => number;
}) {
  let canvas: HTMLCanvasElement | undefined;
  createEffect(
    () => [props.version(), props.size()] as const,
    () => {
      const context = canvas?.getContext('2d');
      if (!canvas || !context) return;
      const cached = thumbCache.get(props.name);
      // The backing store follows the device pixel ratio so a scaled
      // thumbnail stays sharp on HiDPI screens (T15.1).
      const size = Math.round(props.size() * (window.devicePixelRatio || 1));
      if (canvas.width !== size) canvas.width = size;
      if (canvas.height !== size) canvas.height = size;
      context.clearRect(0, 0, size, size);
      if (cached?.bitmap) {
        // No upper cap: small textures scale up to fill the cell, pixelated.
        const scale = Math.min(size / cached.width, size / cached.height);
        const w = cached.width * scale;
        const h = cached.height * scale;
        context.imageSmoothingEnabled = false;
        context.drawImage(cached.bitmap, (size - w) / 2, (size - h) / 2, w, h);
      }
    },
  );
  return (
    <canvas
      class={styles.thumb}
      style={{ width: `${props.size()}px`, height: `${props.size()}px` }}
      ref={(el) => {
        canvas = el;
        props.request(props.name);
      }}
    />
  );
}
