# Joole user manual

Joole is a browser-based, brush-based map editor for Quake 2. It follows the workflow of Qoole 99: four editing views, plane-based brushes, CSG operations, entity definitions, texture tools, prefabs and a compile pipeline that runs qbsp3, qvis3 and qrad3 in the browser.

This manual applies to Joole 1.0.0. The screenshots were captured with the repository's synthetic test textures, not with id Software's game data; real textures look different, but the controls and layout are the same.

![The Joole workspace in the dark theme](images/overview-dark.png)

_The default workspace: toolbar, four views, properties panel, texture browser and status areas._

## Contents

1. [Requirements and privacy](#requirements-and-privacy)
2. [Quick start](#quick-start)
3. [The workspace](#the-workspace)
4. [Files, saving and autosave](#files-saving-and-autosave)
5. [Toolbar reference](#toolbar-reference)
6. [Tool modes](#tool-modes)
7. [Brush editing commands](#brush-editing-commands)
8. [Textures and surface properties](#textures-and-surface-properties)
9. [Entities](#entities)
10. [Groups, the tree and prefabs](#groups-the-tree-and-prefabs)
11. [Compiling and testing a map](#compiling-and-testing-a-map)
12. [Complete editing workflow](#complete-editing-workflow)
13. [Keyboard and mouse reference](#keyboard-and-mouse-reference)
14. [Troubleshooting and current limitations](#troubleshooting-and-current-limitations)

## Requirements and privacy

- Use the current or previous major version of Chrome, Edge, Firefox or Safari. Chromium-based browsers have the most capable file integration through the File System Access API.
- A legal Quake 2 installation is required for real textures and for compilation input. Joole does not include or download id Software's game data.
- Joole is an offline-capable PWA. Once its application files have been cached, the editor shell can reopen without a network connection; game data itself is still read only from files the user makes available. Joole does not send maps, game files, texture data or telemetry to a server. Browser storage (OPFS and IndexedDB) is used for autosave, settings, converted textures, file handles and prefabs.
- WASM threads need the deployment's COOP/COEP headers. The production deployment at [joole.niko-hujanen.workers.dev](https://joole.niko-hujanen.workers.dev/) is configured for them.

## Quick start

The editor shows a loading screen while it opens local storage and restores game data. If start-up fails, the screen shows the error and a Reload button instead of a black page.

1. Open Joole in a supported browser.
2. Choose **File → Game Data…** and press **Set game folder…**, then select the Quake 2 installation directory — the directory that contains `baseq2/` (picking `baseq2/` itself also works). In browsers without a directory picker, use the folder upload fallback or press **Add pak files…** and select the `.pak` files in `baseq2/` — several can be picked at once.
3. Open an existing map with **File → Open Map…**. The same command accepts Quake 2 `.map` files, qoole `.qle` scenes, Quake 2 `.bsp` files and Joole `.joole.json` projects. To start from scratch, simply do not open a map. — `.qle` import bakes the object hierarchy's transforms into world geometry and mirrors the tree as nested groups, so scenes made of moved, rotated or scaled parts arrive exactly as qoole exported them.
4. Edit in the four views. Press `B` and drag in Top, Front or Side to create a brush; press `S` and click a brush to select it.
5. Save often with `Ctrl+S` (`Cmd+S` on macOS). This writes a `.joole.json` project, the primary lossless format.
6. Use **File → Export .map…** when the map is needed by another editor or by external compile tools.
7. Choose **Compile**, set VIS to **Fast** and Lighting to **Off** for a quick sealed-map check, then choose the menu’s **Compile** action. When the `.bsp` is produced, save or copy it into `baseq2/maps/` and test it in q2pro or another Quake 2 engine with `+map <name>`.

## The workspace

### Views

The workspace contains four views in a 2 × 2 arrangement:

| View  | Projection   | Axes shown  | Main use                                                            |
| ----- | ------------ | ----------- | ------------------------------------------------------------------- |
| 3D    | Perspective  | free camera | inspecting textured geometry, picking faces, flying through the map |
| Top   | Orthographic | X, Y        | floor-plan layout                                                   |
| Front | Orthographic | X, Z        | elevations and heights                                              |
| Side  | Orthographic | Y, Z        | profiles, ramps and heights                                         |

Quake 2 coordinates use the X/Y plane for the ground plan and Z for height. One unit is one Quake unit. The active view has a blue title bar. The title also shows either the coordinate axes or the live world coordinates under the pointer. In the 3D view it shows `Textured` normally and `Fly` while fly mode is active.

Each view has a maximise button. The same action is available everywhere with:

- `F1` — 3D
- `F2` — Top
- `F3` — Front
- `F4` — Side

Press the key again to restore the four-view grid. The view buttons are repeated at the right edge of the bottom tab strip.

### View navigation

| Action                               | Effect                                                               |
| ------------------------------------ | -------------------------------------------------------------------- |
| Middle-drag in Top, Front or Side    | pan the orthographic view                                            |
| Mouse wheel in Top, Front or Side    | zoom around the cursor; one notch multiplies or divides zoom by 1.32 |
| Mouse wheel in 3D                    | move forward or backward, one notch is 64 units                      |
| Middle-click in 3D                   | toggle pointer lock for mouse look                                   |
| Right-drag in 3D                     | orbit the camera around the selection or content centre              |
| Move mouse in pointer-lock mode      | look around                                                          |
| `W` / `A` / `D` in pointer-lock mode | move forward, left and right at 256 units/s                          |
| `S` in pointer-lock mode             | move backward                                                        |
| `Space` / `Ctrl` in pointer-lock     | move up and down in world Z                                          |
| Left mouse button                    | use the active tool                                                  |
| Right-click in Top, Front or Side    | open the view context menu                                           |

Right-dragging in the 3D view **orbits** the camera around the selection's centre — or the map content's centre when nothing is selected — keeping the current distance, which makes inspecting a subject from every angle a single gesture. The drag uses the mouse-look sensitivity, the wheel still moves closer or farther, and the orbit distance never collapses below 32 units.

Fly mode owns `W`, `A`, `S` and `D` while it is active: they move forward, left, backward and right relative to the camera's horizontal facing, and tool shortcuts are ignored. `Space` moves straight up and `Ctrl` straight down in world Z, independent of the camera pitch; vertical movement joins the same diagonal normalization as the horizontal keys. The six keys are rebindable in **Settings → Fly keys**: click a key field and press the replacement key. **Settings → Fly speed** sets the movement speed in units per second (default 256).

### Panels and splitters

- The **right dock** has two collapsible sections: **Properties** on top — entity properties, the selection texture, per-face surface attributes and file status — and **Textures** below. A section collapses to its header with the disclosure button, and the horizontal splitter between the sections moves with the mouse or the arrow keys.
- The **bottom panel** has three tabs: **Tree**, **Prefabs** and **Log**. It starts collapsed to its tab strip; clicking a tab or the chevron opens it. While it is collapsed — or another tab is up — the **Log** tab counts new errors, and it never opens by itself.
- Drag the vertical or horizontal splitter to resize a panel. A focused splitter can also be moved with the arrow keys in 8-pixel steps.
- The bottom panel can be enlarged when reading long compile logs or a deep document tree.
- The panel sizes, the dock's splitter position, the collapsed sections, panel order and visibility, the maximized-view arrangement, the thumbnail size, the grid size and the theme are remembered between sessions.

![The light UI theme](images/overview-light.png)

_The light theme changes the window chrome. Viewport colors deliberately remain the Qoole-style dark editing colors in both themes._

## Game data

Textures, the palette and other game content come from the **source list** in **File → Game Data…**. The list is global to the editor, remembered in browser storage and restored at every start, whatever map is open.

### Sources and priority

Three kinds of sources can be mixed freely:

- **Game folder** — the Quake 2 installation directory (or `baseq2/` itself). Exactly one can be in the list; setting a new one replaces the old in place. Inside it, the engine's own order holds: `.pak`/`.pkz` files beat loose files, and later-numbered paks shadow earlier ones. Everything under its `baseq2` is **stock** data.
- **Pak files** — individual `.pak` or `.pkz` files, multi-selectable. Packs named `pak0`–`pak9` count as stock even when added on their own.
- **Directories** — any loose directory. One containing `textures/`, `pics/`, `env/`, `models/` or `sound/` mounts at the root; a bare tree of `.wal` files mounts at `textures/`; anything else is rejected. The mount point is editable in the list.

Sources are searched **in list order, highest first**: a texture in a higher source shadows the same name below. Use the arrow buttons to reorder. The checkbox disables a source without removing it — useful for switching texture sets. Mod directories found next to `baseq2` appear as optional sources, off until ticked.

### Linked and cached sources

Each source is **linked** or **cached**:

- **Linked** (Chromium only): the file or directory handle is remembered. At start-up the source is re-read from disk, so changes on disk are picked up. If the browser needs permission again, the editor says so once and the dialog's **Reconnect** button grants it for all linked sources with one click. **⟳** re-reads a linked source on demand.
- **Cached** (every browser): the bytes are copied into browser storage and come back with no prompt. Before copying, the editor asks and shows the size and the remaining quota; a copy that fails or is refused leaves the source usable for the session. Removing a cached source deletes its copy; **Clear cached game data** in the dialog removes them all.

In Firefox and Safari there are no file handles, so caching is the only way for sources to survive a reload. Sources that could not be restored stay in the list greyed as "not loaded" or "reconnect needed"; forgetting them with **✕** removes them from the list.

### Exporting resources

**File → Export Resources…** writes one `.zip` of everything the map references: textures in use plus their animation frames, the sky images named by worldspawn `sky`, and `target_speaker` sounds, all at game-relative paths. Stock data is skipped unless the checkbox is ticked, and the compiled `.bsp` is opt-in. Unpack the archive into a game directory — or rename it to `.pkz` for q2pro — and the map finds every custom resource it uses.

## Files, saving and autosave

![File menu](images/file-menu.png)

### File menu

| Command               | Description                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| --------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Game Data…**        | Opens the game-data dialog: the ordered list of texture sources. Set the game folder, add pak files (multi-select), enable or disable sources, reorder them with the arrow buttons and remove them. Sources higher in the list shadow the same texture names below. A `stock` badge marks the base game's own data. Mod directories found next to `baseq2` appear as optional sources, off until ticked. **Add directory…** mounts any loose directory: one with `textures/`, `pics/`, `env/`, `models/` or `sound/` mounts at the root, and a bare tree of `.wal` files mounts at `textures/` — the mount point is editable in the list. |
| **Recent files**      | The File menu lists the eight most recently opened or saved files. In Chromium they reopen directly through the stored file handle; elsewhere the picker opens so the file can be pointed at again. Files that can no longer be read are dropped from the list.                                                                                                                                                                                                                                                                                                                                                                           |
| **Save As…**          | Saves the project under a new name, which becomes the document's name. `Ctrl+Shift+S`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| **Open Map…**         | Opens a `.map`, `.qle`, `.bsp` or `.joole.json` project. Opening replaces the current document.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| **Export Resources…** | Writes one `.zip` of the resources the map uses — custom textures with animation frames, sky images and `target_speaker` sounds — at game-relative paths. Unpack it into a game directory or rename it to `.pkz` for q2pro. Stock data is skipped unless the checkbox is ticked; the compiled `.bsp` is opt-in.                                                                                                                                                                                                                                                                                                                           |
| **Export .map…**      | Writes the current document in Quake 2 `.map` format for other editors and external compilers.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| **Settings…**         | Opens the settings dialog (`Ctrl+,`).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |

In Chromium the game-directory handle is remembered locally and permission is requested again on later starts. The native open picker initially filters for `.map`; use its all-files choice to open a `.joole.json` project.

### Project and export formats

`.joole.json` is the primary save format. It preserves editor data such as stable node ids, groups, hidden/locked flags and exact floating-point values. `.map` is an export and interchange format. Groups are represented there as `func_group` entities with `_joole_*` keys so they can be re-imported.

The `.map` export is compile-oriented:

- plane points are converted to the closest valid integer representation when necessary;
- warnings are written to the log if a conversion moves vertices measurably or cannot produce a valid integer brush;
- unknown entity keys and key order are preserved.

Texture offsets and rotations are written as stored, including fractional values imported from another file. The original qbsp3 still reads those two fields with integer conversion, so their fractional parts are truncated at compile time even though the current exporter does not warn about them. Joole's own texture operations produce integer offsets and rotations.

### BSP recovery

Opening a Quake 2 `.bsp` decompiles it into editable geometry. This is best understood as forensic recovery, not as getting the original `.map` back. Quake 2 stores collision-brush planes in the BSP, so most brush volumes, entities, brush entities, contents, surface flags and texture alignment can be recovered well. Compilation still destroys information: original grouping, CSG order, comments, per-face contents distinctions, origin-brush shapes and exact source formatting cannot be reconstructed. Joole reports recovery losses in the Log tab. Only standard Quake 2 `IBSP` version-38 files are supported; other BSP variants are rejected.

Save recovered work as a `.joole.json` project before editing. Export `.map` when the recovered map needs to be compiled again, and inspect the geometry before shipping a derivative map.

### Browser differences

In Chromium, save commands use the operating system's save dialog when available. In Firefox and Safari, saving is download-based. Opening a map likewise uses either a native picker or a file-input fallback. These differences do not change the document format.

### Autosave and recovery

After the first unsaved document change, Joole autosaves the project to OPFS every 30 seconds and again when the page is hidden. If the editor restarts with dirty autosaved work, it shows a recovery prompt:

![Autosave recovery prompt](images/recovery-prompt.png)

Choose **Recover** to load the autosave as `recovered.joole.json`, or **Discard** to delete the recovery copy. Saving a project explicitly clears the dirty autosave state.

### Settings

**File → Settings…** (`Ctrl+,`) opens the settings window. It is a floating window, not a modal dialog: the editor stays usable underneath, the window is dragged by its title bar, resized from its edges and corners, and remembers its position and size between sessions. Escape closes it when the focus is inside it. Every change applies immediately and is remembered between sessions; there is no OK or Cancel step.

The window has a category sidebar — **General**, **Views**, **Grid and Snap**, **Tools**, **Textures**, **Compile**, **Layout**, **Colors** and **Keys** — and a search field that filters settings across the simple categories and groups the matches by category. Each simple category has its own **Reset** button restoring only its settings.

**Layout** controls the bounded workspace arrangement: the right dock can be hidden, Properties and Textures can be reordered or hidden, the bottom dock can be hidden, Tree/Prefabs/Log can be reordered or hidden, and the viewport arrangement can be the four-view grid or one maximized view. A visible dock keeps at least one visible section or tab; hiding the whole dock is the explicit way to remove all of them. The same pane saves the current arrangement — including dock visibility, panel order/visibility, collapsed state, panel sizes, the dock split, the active bottom tab and the viewport arrangement — under a name. Saved layouts can be applied, renamed, updated with the current arrangement or deleted. **Reset layout** returns the current arrangement to the built-in default without deleting saved layouts. Layout names must be unique, are limited to 40 characters, and at most 32 layouts can be saved. Changing the arrangement manually makes it a custom arrangement again. **Colors** lists every colour of the editor — the views and the interface — for the current theme: change one with its colour well, restore one row with its × button, or restore them all with **Reset colours** (which clears both themes). Colours apply at once and are remembered per theme. **Keys** lists the fly keys and every command with its key binding: click the binding and press the new combination, **Unbind** removes it and **Reset** restores the default, and combinations that collide with another command are flagged.

| Setting                    | Effect                                                                            |
| -------------------------- | --------------------------------------------------------------------------------- |
| **Theme**                  | Dark or light window chrome. The viewport colors stay the editing colors in both. |
| **3D wheel step**          | How far one mouse-wheel notch moves the 3D camera, in units.                      |
| **Hollow wall thickness**  | The wall thickness Hollow Inward/Outward produce, in units (1–64).                |
| **Mouse-look sensitivity** | Degrees of turn per pixel of mouse movement in fly mode.                          |
| **Grid size at start-up**  | The snap grid a new session starts with.                                          |
| **Thumbnail size**         | The texture thumbnail size, the same slider as in the Textures section.           |
| **Show tool overlay**      | Whether the tool overlay is drawn.                                                |
| **Group CSG results**      | Whether Hollow and CSG Subtract group their fragments automatically.              |
| **Handle size**            | The size of the vertex, edge and face dots, 7–28 px (14 px by default).           |
| **Toolbar size**           | The scale of the whole toolbar, 1×–3× (1× by default).                            |

The panel sizes, the collapsed sections, the splitter positions and the arrangement made in the Layout tab are remembered too.

## Toolbar reference

![The complete toolbar](images/toolbar.png)

The toolbar is arranged left to right in functional groups. At the right end, before the theme toggle, the application version is shown in muted text — hovering it reveals the exact build.

Picking a tool — from the toolbar, with its shortcut or from a view's context menu — shows a large translucent overlay at the bottom centre of the views for a few seconds: the tool's icon, name, shortcut and a one-line description. The overlay never blocks the views, it hides while fly mode is on, and **Settings → Show tool overlay** turns it off.

### Menus

The menu bar has six menus, all rendered from the same command registry as the command palette and the key bindings, so every command shows its effective shortcut at the right edge of its row. Commands that need a selection, an undo step or a leak path are disabled rather than missing when they do not apply, and toggles render as checkbox items.

The **File** menu is documented in [Files, saving and autosave](#files-saving-and-autosave).

The **Edit** menu holds the clipboard, grouping, visibility and object-state operations: Undo and Redo, Cut/Copy/Paste/Duplicate/Delete, Group, Ungroup, Group Pick mode, entering and leaving a group scope, Hide/Lock/Unlock/Unhide All, Make Detail and Make Structural, Jump to Target and Clear Measurement.

The **Select** menu holds the selection commands: **Select All** (`Ctrl+A`), **Invert Selection**, **Select by Texture** (the current texture), **Select Touching** (anything overlapping the selection's bounds, counting face contact) and **Select Inside** (full containment). All respect scope, hidden and locked state.

- **Select by Classname…** asks for a classname and selects every entity of that kind.

The **Tools** menu lists every tool mode, the CSG and hollow operations, Flip, Mirror and Rotate, the Align commands and the parametric generators:

- **CSG Subtract** — inside a group scope only the scope's brushes are cut; outside a scope the whole map is eligible as before.
- **CSG Intersect**
- **CSG Merge (convex)** — combines same-parent selected brushes into one when their union is exactly convex; the log explains why otherwise. Merged faces keep their original textures.
- **Hollow Inward** and **Hollow Outward**
- **Flip X/Y/Z**, **Mirror X/Y/Z**, **Rotate 90°**
- **Align Center/Top/Bottom/Left/Right** — snap the selection bounding box's centre or the named edge onto the nearest grid line in the active view's axes, moving the whole selection by the difference. Useful for repairing geometry that drifted off the grid. The 3D view falls back to the top view's axes.
- **Generate Room/Stairs/Spiral Stairs/Arch** — the parametric generators.

The **Texture** menu holds the texture operations: Apply, Fit and Reset Texture, the four Justify commands, Copy/Paste Texture Alignment, Align Texture to Adjacent Face and Find and Replace Texture.

The **View** menu holds the view commands: zoom, Frame Selection, Focus Origin, the grid size steps, the three 3D render styles as a radio group, the display filters, the portal viewer, texture lock and theme toggles, Next Leak Point and the command palette.

Their exact behavior is described in [Brush editing commands](#brush-editing-commands) and [Textures and surface properties](#textures-and-surface-properties).

### Save, Undo and Redo icons

The Save, Undo and Redo toolbar icons perform the same commands as their shortcuts and are disabled only when the corresponding history operation is unavailable:

- `Ctrl+S` / `Cmd+S` — save project
- `Delete` / `Backspace` — delete the selection right away, with no confirmation; undo restores it
- `Ctrl+Z` / `Cmd+Z` — undo
- `Ctrl+Shift+Z`, `Ctrl+Y` / macOS equivalents — redo

### Tool buttons

The next buttons select the editing tools. Each button carries its shortcut as a small corner badge:

| Button        | Tool        | Shortcut |
| ------------- | ----------- | -------- |
| Mouse pointer | Select      | `S`      |
| Box           | Brush       | `B`      |
| Entity figure | Entity      | `E`      |
| Scissors      | Clip        | `C`      |
| Rotate arrow  | Rotate      | `R`      |
| Scale         | Scale       | `X`      |
| Move arrows   | Vertex/edge | `V`      |
| Frame/scan    | Face        | `F`      |
| Brush         | Texture     | `T`      |

The active tool is filled with the accent color.

### Rotate (`R`)

The Rotate tool rotates the selection in the 2D views. Clicking selects as usual — plain click picks, Shift-click toggles, dragging empty space box-selects — and dragging a selected object rotates it around the selection's bounding-box centre in the view plane. Rotation snaps to the **Rotation snap** angle from the settings — 15 degrees by default, zero disables snapping entirely; holding **Alt** while dragging rotates freely either way. The 3D view selects but has no rotate manipulator. Rotating rewrites the brush planes exactly and point entities in the selection rotate their `origin` positions along; one drag is one undo step.

### Scale (`X`)

The Scale tool scales the selection with bounding-box handles in the 2D views. Clicking selects as usual, and dragging empty space box-selects, but dragging the object body does not move it — scaling starts from the handles. The corner handles scale both axes of the view plane from the opposite corner; the edge-centre handles scale one axis from the opposite edge. Handle targets snap to the grid, scaling never crosses the anchor or collapses below one grid step, and one drag is one undo step. Point entities in the selection scale their `origin` positions along; their helper boxes and models do not scale. The 3D view selects but has no scale manipulator.

Textures follow the Texture lock toolbar toggle with a deliberate exception: with Texture lock **on**, scaling leaves the texture parameters unchanged, so the texture keeps its fixed world scale; with the lock **off**, the texture stretches and shrinks with the geometry. This is inverted compared to moving and rotating, where the lock keeps textures stuck to the surface. The same scaling is available in the Select tool as the corner-drag gesture.

### Primitive controls

When the Brush tool is active, two controls appear:

- **Primitive** — `box`, `wedge`, `cylinder`, `cone` or `sphere`.
- **Sides** — the side count for cylinders and cones, from 3 to 64. The default is 8. Box and wedge do not use the side count. For `sphere`, this is a fixed preset picker instead: 14, 18, 20 or 26 sides.

The `sphere` primitive is a convex ring-and-pole approximation. Its preset number is the exact number of triangular brush faces.

### CSG Subtract and Hollow buttons

The next two icon buttons are shortcuts for common geometry operations:

- **CSG Subtract** — identical to **Edit → CSG Subtract**.
- **Hollow** — identical to **Edit → Hollow Inward**. Outward hollowing is available only in the Edit menu.

Both require a suitable brush selection; otherwise they write an explanatory warning to the log. When an operation splits a brush into two or more fragments, the fragments are put into one group named `subtract` or `hollow` — one undo step covers both the cut and the grouping. Fragments produced inside an existing group stay in that group instead of nesting a new one, so repeated cuts on the same wall keep a flat structure.

### Grid control

The slider and readout control the snap grid. The grid is always a power of two from 1 to 256 units; the default is 8. The keyboard equivalents are:

- `[` — halve the grid
- `]` — double the grid

The grid affects brush drawing, movement, vertex editing, entity placement and texture shifting. It does not automatically round existing rotated geometry.

Press `,` in a 2D view to halve its **view depth** and `.` to double it, in powers of two from 32 to 65536 units. The view then shows only geometry inside a slab of that thickness centred on the view centre — everything nearer or farther along the view axis is clipped away, which makes it possible to see inside dense architecture. The active depth appears in the view's title bar, framing the view keeps the chosen depth, and the depth resets when the editor restarts. Qoole's `[`/`]` keys move to `,`/`.` here because the brackets already step the grid size.

### Texture lock

The padlock button toggles **Texture lock**. When enabled, moving or rotating a brush recomputes texture offsets, rotation and scale so the texture sticks to the surface. Quake 2's texture representation cannot encode every transformed orientation exactly; if the residual error exceeds 0.5 texels, the edit is still applied but a warning is written to the log.

### Theme and Compile

- The sun/moon button switches dark and light window chrome.
- **Compile** opens the compile matrix menu. It is disabled until game data has been opened, because compilation needs the texture `.wal` headers and `pics/colormap.pcx`.

![Compile profile menu](images/compile-menu.png)

VIS and lighting are selected independently; pressing the menu's **Compile** action starts the chain. While work is running, a persistent status chip shows the active tool and **Cancel**. See [Compiling and testing a map](#compiling-and-testing-a-map).

## Tool modes

### Select (`S`)

![A selected brush in all four views](images/tool-select.png)

The Select tool picks and transforms whole brushes.

**Picking:**

- Click a brush in any view to replace the selection.
- `Shift+click` adds a brush or removes an already selected brush.
- Repeated plain clicks at the same position cycle through every overlapping brush, starting with the brush closest to the viewer in that orthographic view. If you press the mouse on the already selected brush and actually drag, the drag keeps operating on that brush instead of advancing the cycle.
- Drag on empty space in an orthographic view for a box selection. Every brush or point entity whose projected bounding box intersects the rectangle is selected.
- Click empty space without `Shift` clears the selection.

**Transforms:**

- Drag a selected brush to move it in the two axes of the orthographic view. Movement snaps to the grid. Holding **Shift** during the drag constrains movement to the dominant axis — the axis of the larger total displacement from where the drag started — so straight horizontal and vertical moves stay exactly straight. While a drag moves, rotates, resizes or reshapes brushes, they stay highlighted in red in every view, the 3D view included, so you can see exactly what the edit is changing.
- `Ctrl+drag` (`Cmd+drag` on macOS) copies the selection and moves the copies in one undo step; the copies become the selection.
- Drag close to a projected selection bounding-box corner to scale around the opposite corner. The dragged corner snaps to the grid: the resized brush's moved faces always land on grid lines, the size never drops below one grid step and the corner cannot cross its anchor — use Mirror to flip a brush instead.
- Multi-brush selections move and rotate as one unit.

A drag is merged into one undo step even though intermediate positions are applied continuously. Texture lock affects move and rotate operations when enabled.

**Typing a size:** with brushes selected, point at an orthographic view and press `Enter`. A field opens at the selection's centre with its current size as _width height depth_ of that view — in Front, for example, width is X, height is Z and depth is Y. Type a new size and press `Enter`: the selection is resized around its centre in one undo step. `Escape` cancels. Typed sizes are used exactly and are not snapped to the grid.

Point entities can be picked in the 2D and 3D views by their visible representation — the md2 wireframe when the model is loaded, otherwise the definition bounding box or the small fallback box — and dragged like brushes; moving them rewrites their `origin` key. Clicking a brush that belongs to a brush entity selects the brush first; repeating the click escalates to the containing brush entity, and dragging that entity moves all its child brushes. Groups and entity containers can also be picked in the **Tree** tab; their properties then appear in the right panel.

### Brush (`B`)

![A newly drawn box brush, selected in a maximized Top view](images/tool-brush.png)

The Brush tool creates new convex primitives.

1. Press `B` or choose the box toolbar button.
2. Choose the primitive and, for round primitives, the side count.
3. Drag a rectangle in Top, Front or Side.
4. Release to create the brush. It becomes the selection.

The two dragged axes snap to the grid, and a small cross marks the snapped point under the cursor before the button is pressed. While dragging, a red box shows the brush in every orthographic view, with its in-plane extents labelled next to the edges and the full `W × D × H` size in the active view's title bar. The axis perpendicular to the view receives a depth of at least 64 units — the smallest multiple of the grid that reaches 64 — placed so that both faces lie on grid lines. Every bound of a painted brush is therefore a grid multiple at any grid size. Brush creation is not available in the 3D view.

**Typing a size:** click once in Top, Front or Side without dragging. A field opens at the clicked point; type the size as _width height depth_ of that view, separated by spaces or commas — for example `128 64 32` — and press `Enter`. The brush is created centred on the clicked point (snapped to the grid) and on the same working plane as a dragged brush, with the current primitive and side count. The size is used exactly, so a size that is not a multiple of the grid puts faces off the grid. `Escape` or clicking elsewhere cancels; an invalid entry shows a message and creates nothing. The field remembers the last size as its placeholder.

New brushes are created with Qoole's default texture, `e2u1/mine10_1`; choosing another texture in the browser does not change brushes that are already drawn.

Primitive notes:

- `box` — the normal building block for rooms and walls.
- `wedge` — a triangular prism for ramps and sloped pieces. It rises toward +X; flip or rotate it for other directions.
- `cylinder` — a vertical, Z-aligned n-sided prism.
- `cone` — a vertical, Z-aligned n-sided cone with its apex at +Z.
- `sphere` — a convex ring-and-pole approximation with exactly 14, 18, 20 or 26 triangular faces.

**Context-menu shortcut:** right-click an orthographic view and choose **Add Brush** to switch directly to this tool.

### Entity (`E`)

![A monster entity placed and selected, with generated entity properties](images/tool-entity.png)

The Entity tool places point entities such as lights, monsters, items and `info_player_start`.

- Press `E` and click in an orthographic view.
- The entity is placed at the clicked point, snapped to the grid.
- The current class is `light` until another class is chosen through the context menu.
- The new entity becomes selected, so its keys can be edited immediately in the properties panel.

A click supplies the two axes of the chosen view; the third coordinate comes from that orthographic camera's current depth plane. Use Top for floor-plan position and Front or Side when height/depth is the important axis, then fine-tune the remaining coordinate through the entity's `origin` key when necessary.

The usual way to choose a class is the view context menu:

1. Right-click in Top, Front or Side.
2. Choose **Add Entity →**.
3. Choose a category such as `monster`, `item` or `target`.
4. Choose the exact class, for example `monster_soldier`.

![Entity categories in the context menu](images/entity-categories.png)
![Monster classes in the context menu](images/entity-classes.png)

**Add Player Start** is a shortcut for `info_player_start`. Brush entities (`func_door`, `trigger_once`, and similar classes) are not placed as points. Select one or more brushes, right-click and use **Apply Entity →** instead; see [Entities](#entities).

Use orthographic views for predictable placement. The 3D view does not provide a useful ground-plane pick position in the current implementation.

### Clip (`C`)

![A clip line crossing the selected brush](images/tool-clip.png)

The generators build parametric shapes into the map. Run **Generate Room from Box…**, **Generate Stairs…**, **Generate Spiral Stairs…** or **Generate Arch…** from the command palette (`Ctrl+K`), fill in the dimensions and press Generate. The brushes appear at the origin, selected, in one undo step. The arch is a segmented semicircular arc on two pillars; spiral steps wind around the vertical axis.

The Measure tool reports distances in world units. It has no default key — run **Measure Tool** from the command palette (`Ctrl+K`).

1. Click the first point in an orthographic view; it snaps to the grid.
2. Move the cursor for a live line and distance in the viewport guide.
3. Click the second point. The distance is written to the log and the line stays until the next measurement starts or the tool changes. **Clear Measurement** forgets the stored measurement.

The Clip tool cuts selected brushes with a plane.

1. Select one or more brushes with the Select tool.
2. Press `C`.
3. Click the first plane point in an orthographic view.
4. Click a second, different point in the same view. The two points and the view's depth axis define the clipping plane.
5. Press `Tab` to cycle the result: keep front, keep back, or keep both sides as separate brushes.
6. Press `Enter` to apply, or `Escape` to cancel.

Both clicks snap to the grid. Once the plane is defined, the preview line gains a direction arrow at its midpoint: the arrow points to the side **Enter** keeps, `Tab` reverses it, and the both-sides mode shows a double-headed arrow. A persistent guide at the top of the views explains the current step — which point to click next, or what Enter will do — in arrow-side terms. If the kept side is not the side you intended, press `Tab`; do not redraw the line unless the plane itself is wrong.

Clipping replaces each selected brush by its fragment or fragments. The newly created cut face uses the target brush's first face texture and attributes in the current implementation. It is undoable like every other document edit.

### Mirror (`I`)

The Mirror tool flips the selection across an arbitrary plane — Qoole's plane mirror mode.

1. Select one or more brushes or point entities with the Select tool.
2. Press `I`.
3. Click the first plane point in an orthographic view, then a second, different point in the same view. The two points and the view's depth axis define the mirror plane, exactly like the Clip tool's plane.
4. `Enter` flips the selection across the plane in place. `Tab` switches to the copy mode — the originals stay and mirrored copies appear, selected — and back. `Escape` cancels.

Both clicks snap to the grid, and a persistent guide at the top of the views explains the current step. Brushes mirror exactly: the winding is corrected so outward normals stay outward. Point entities mirror their origins; for vertical planes — the common case — the `angle` yaw reflects across the plane's horizontal trace, so a monster facing the plane ends up facing away from its mirror image correctly. Quake cannot represent mirrored models, so the facing is the approximation the original editor also made.

### Vertex/edge (`V`)

![The Vertex/edge tool active on a selected brush](images/tool-vertex.png)

The Vertex/edge tool edits the derived geometry of selected brushes without changing the brush's plane-based truth.

- Press `V` for vertex/edge editing. The tool restores its last vertex or edge submode.
- Press `V` again while already in the tool to switch between vertex and edge handles. Returning from Face mode starts again in vertex mode.
- Every handle is a fixed-size square dot: yellow when idle, red when hovered or dragged. Vertices sit on the corners, edge dots sit at the edge midpoints and face dots at the face centres. The dots show in the 3D view too, but dragging works in the orthographic views. **Settings → Handle size** makes the dots larger or smaller; the area you can click grows with them.
- Drag a handle in an orthographic view. The grabbed point snaps onto the grid, so a vertex that started off the grid joins it with the first step. A small cross marks the snapped target and the brush's current size shows in the view's title bar while you drag.
- Connected planes are recomputed so the brush remains convex.
- A dragged vertex also snaps onto existing vertices of any visible brush when it comes within a few units of one; the vertex snap wins over the grid, and like the grid it is suppressed while you hold Alt.
- Ctrl+click a vertex dot to remove the vertex. Removal drops the faces that degenerate without it — small faces left by earlier truncations — so the neighbouring surfaces extend into the corner again. A removal that would change nothing is refused, because in this plane-based representation vertices that carry no plane of their own do not exist.

Edits are validated. A move that would create invalid or non-convex geometry is not applied; the rejected movement is shown as a dashed orange line. This is feedback, not a partial edit.

Vertex and edge editing operates only on already selected brushes. Use `S` first when you need to change the selection.

### Face (`F`)

![The Face tool active on a selected brush](images/tool-face.png)

The Face tool is the face submode of the same low-level editor.

- Press `F` to show face handles for the selected brushes.
- Drag a face handle in an orthographic view to move that face.
- The connected planes are recomputed from the moved face vertices and the result is validated before it is accepted.

The same grid snapping, convexity checking and dashed-orange rejection feedback apply as in vertex/edge editing. Pressing `V` afterwards returns to vertex mode.

### Texture (`T`)

![A face selected with the Texture tool and its surface properties](images/tool-texture.png)

The Texture tool selects individual faces in the 3D view.

- Click a visible face to select it. Clicking the same single selected face again clears it.
  The picked faces are highlighted in yellow: a translucent yellow fill in the 3D view and yellow outlines in the orthographic views, so the focused face stands out from the red selection. The ◀ ▶ row at the top of the Properties panel steps through the brush's faces in turn. Starting from the whole brush, the first step enters the face cycle at the first or last face; from there stepping cycles face to face forever in both directions — with a 6-face brush, backwards from face 1 reaches face 6 and forwards from face 6 reaches face 1. Stepping onto `Face n` picks just that face; clicking the brush itself targets the whole brush again. The highlight disappears with the face selection when you leave the tool.

- `Shift+click` adds or removes faces in a multi-face selection.
- `Ctrl+click` (`Cmd+click`) is the eyedropper: it copies the face's texture name to the current texture without changing the face selection.
- Click empty space without a modifier to clear the face selection.
- Repeated clicks at the same ray position cycle through overlapping hits.

Faces can be picked only in 3D. The 2D views show the result, but they are not face-picking views.

The texture operations target the picked faces. If no faces are picked, they target every face of every currently selected brush. This distinction is important: selecting a whole brush is a quick way to retexture all of it, while the Texture tool gives face-level control.

The toolbar Save button saves the current project exactly like `Ctrl+S` / `Cmd+S`. Its Undo and Redo buttons mirror `Ctrl+Z` and `Ctrl+Shift+Z` / `Ctrl+Y` and are enabled only when the corresponding history stack is non-empty. The same commands are also at the top of the Edit menu.

## Brush editing commands

### Numeric texture properties

The **Texture properties** section of the Properties panel edits the five texture transform values — X/Y offset, rotation and X/Y scale — for the current texture targets: the picked faces in the Texture tool, or every face of the selected brushes, expanding groups and brush entities to all their descendant brushes. **Every valid edit applies immediately**: typing in a field copies the complete five-value property set to every target face, so the views update live per keystroke. Continuous typing in one field is a single undo step; switching fields starts a new one. States that are invalid while typing — a lone minus sign, an empty field or a zero scale on the way to `0.5` — simply do not apply, and the field display normalizes to the applied values when it loses focus. While a field is focused, Ctrl+Z is the browser's text undo; click outside the fields for the document undo. Texture names, surface flags, contents and values are not affected. Offsets and rotation are quantized to integers, matching what the original qbsp3 compiler reads; scales may be fractional but not zero. When several faces are targeted, the fields initially show the focused or first target face's values.

### Clipboard and duplication

| Command            | Shortcut                                                                               | Behavior                                                                      |
| ------------------ | -------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------- |
| Cut                | `Ctrl+X` / `Cmd+X`                                                                     | copies the selected brushes as `.map` text and removes them                   |
| Copy               | `Ctrl+C` / `Cmd+C`                                                                     | copies the selected brushes as canonical `.map` text                          |
| Paste              | `Ctrl+V` / `Cmd+V`                                                                     | parses `.map` text from the clipboard or Joole's in-app clipboard mirror      |
| Duplicate          | `G`                                                                                    | toggle group-pick mode: clicks select whole groups, shown dashed in the views |
| `Ctrl+G`           | group the selection                                                                    |
| `Shift+G`          | ungroup every selected group                                                           |
| `Ctrl+D` / `Cmd+D` | copies and pastes the selected brushes in one step, offset by one grid unit in X and Y |

Because the clipboard payload is ordinary `.map` text, it can be exchanged with other editors that accept that format. Pasted brushes receive fresh ids. Clipboard and prefab copies keep full precision rather than forcing compile-oriented integer plane points. In the current implementation these clipboard commands operate on brushes only, not on point entities, entity containers or groups.

### CSG Subtract

The selected brushes are the **cutters**. Every overlapping unselected brush in the document is a target. The cutter volume is removed from each target; targets may be split into multiple convex fragments. Newly created cut faces receive the cutter's texture.

The cutter itself remains in the document. Delete or hide it separately if it was only a temporary carving volume. The current implementation considers overlapping targets in the whole document rather than limiting them to the active group scope, so inspect neighboring geometry before applying the operation.

Typical use:

1. Build the wall or solid volume to be cut.
2. Draw a cutter that overlaps it.
3. Select only the cutter.
4. Choose **Edit → CSG Subtract** or the CSG toolbar button.
5. Inspect the fragments, then remove or reuse the cutter as appropriate.

### CSG Intersect

**Edit → CSG Intersect** replaces two or more selected brushes with their common convex volume. The selected brushes must overlap and share the same parent in the document tree. The first selected brush keeps its id; the others are removed.

This is useful for trimming irregular overlaps down to a clean convex solid. It is not a union operation.

### Hollow

**Hollow Inward** and **Hollow Outward** turn exactly one selected solid brush into a shell made from wall fragments. The shell thickness is the **Hollow wall thickness** value in the settings, 8 units by default.

- **Inward** removes volume from the inside of the original brush; the outside dimensions stay unchanged. This is the toolbar button's behavior.
- **Outward** expands the shell outside the original volume.

Hollowing a very small brush can be impossible because an 8-unit shell does not fit. In that case the operation reports that it cannot apply.

### Flip, Mirror and Rotate

- **Flip X/Y/Z** mirrors the selection in place across the axis plane through its own center.
- **Mirror X/Y/Z** duplicates the selection first, flips the copies and selects those copies.
- **Rotate 90°** rotates the selection exactly 90° counterclockwise about Z through its center.

The point order of faces is corrected so face normals continue to point outward. Rotate 90° is exact for grid-aligned integer geometry.

## Textures and surface properties

### Importing custom textures

**File → Import Textures…** converts PNG, PCX and TGA images into `.wal` textures the editor, the compile and Export Resources use like any other custom texture. The command needs open game data, because quantising uses the game's palette.

The window lists every picked image with a thumbnail and the texture it becomes. The options:

- **Directory** — the texture directory inside `textures/` (for example `e1u1`);
- **Resize** — what to do when the image size is not a multiple of 16: **Pad** repeats the edge pixels, **Crop** cuts the bottom and right, **Stretch** resamples;
- **Dither** — Floyd–Steinberg dithering of the quantisation;
- **Flags**, **Contents** and **Value** — the surface attributes written into the `.wal` header.

The textures land in the browser-owned **Imported textures** game-data source, which sits at the top of the source list and is stored in browser storage, so they survive restarts without touching the game data. A name that already exists is replaced. Malformed images are reported in place and skipped.

### Texture browser

![The texture browser](images/texture-browser.png)

The **Textures** section of the right dock fills with thumbnails after game data is opened. It provides:

- a folder/source filter;
- substring search;
- an **In use** filter that keeps only textures referenced by the current document;
- a virtualised thumbnail grid;
- a **Thumbnail size** slider, from 32 to 128 pixels;
- a footer with the full texture name, pixel dimensions and source package or directory.

Clicking a thumbnail sets the **current texture** and applies it immediately: to the picked faces when the Texture tool has a face selection, or to every face of the selected brushes otherwise. Brushes inside a selected group or brush entity are textured as a whole. The change is one undo step. With nothing selected, clicking only sets the current texture. **Edit → Apply Texture** applies the current texture again without browsing.

Textures are converted lazily in a worker and cached in browser storage. Missing or not-yet-loaded textures use a checker fallback in views. Texture chains — water, lava, slime and conveyor animations — cycle in the textured 3D view at the Quake 2 engine's rate of two frames per second, exactly as the game plays them; **Settings → Animated textures** turns the cycling off. The animation is power-conscious: the views redraw for it only while an animated texture is actually visible in the map.

### Texture bookmarks

Eight bookmark slots sit above the texture grid for quick access to favourite textures. `Alt+1`–`Alt+8` (or Alt+click on a slot) stores the current texture in the slot; pressing `1`–`8` selects the slot's texture as the current texture without applying it, and the browser scrolls to reveal it — clearing an active search or folder filter when they would hide it. Clicking a slot swatch applies its texture exactly like a thumbnail click, and `Ctrl+click` on a slot clears it. The bookmarks are remembered between sessions.

### Applying and adjusting textures

1. Pick individual faces with the Texture tool, or select whole brushes with the Select tool.
2. Click a texture in the browser. The texture is applied in the same step. Alternatively, use `Ctrl+click` on an already textured face as the eyedropper and choose **Edit → Apply Texture**.

The remaining texture commands act on the same target faces:

| Command                                 | Behavior                                                                                                   |
| --------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| Arrow keys while Texture tool is active | shift texture offsets by one grid step in the arrow direction                                              |
| `Shift+Left` / `Shift+Right`            | rotate the texture by the grid size in degrees, negative or positive                                       |
| **Fit Texture**                         | scales and offsets the texture to fit the face dimensions                                                  |
| **Justify Left/Right/Top/Bottom**       | aligns the texture to the chosen face edge using its real pixel dimensions                                 |
| **Reset Texture**                       | restores zero offsets, zero rotation and scale `1 1` while keeping the texture name and surface attributes |

Unloaded texture dimensions are treated as 64 × 64 until the `.wal` has been converted.

### Surface flags, contents and value

![Surface properties for the selected face](images/properties-surface.png)

The right panel shows a small texture preview and the per-face surface attributes of the target faces. The **Hide preview** toggle next to the Selection heading collapses the preview; the choice is remembered across sessions. Mixed values use indeterminate checkboxes or a `mixed` placeholder. A dot marks a value that differs from the `.wal` file's default attributes.

Surface flag checkboxes:

`LIGHT`, `SLICK`, `SKY`, `WARP`, `TRANS33`, `TRANS66`, `FLOWING`, `NODRAW`, `HINT`, `SKIP`

Contents checkboxes:

`SOLID`, `WINDOW`, `AUX`, `LAVA`, `SLIME`, `WATER`, `MIST`, `AREAPORTAL`, `PLAYERCLIP`, `MONSTERCLIP`, `CURRENT_0`, `CURRENT_90`, `CURRENT_180`, `CURRENT_270`, `CURRENT_UP`, `CURRENT_DOWN`, `ORIGIN`, `DETAIL`, `TRANSLUCENT`, `LADDER`

**Value** is an integer. With `SURF_LIGHT`, it is the emitted light intensity used by qrad3; the emitted color is the emitting texture's average `.wal` color. If a face line omits attributes, the compiler falls back to the `.wal` header's contents, flags and value, while explicit edits travel in the exported `.map` and the compiled texinfo. Edits are undoable and apply to all target faces.

## Entities

### Entity definitions and display

Joole ships with Quake 2 entity definitions generated from the GPL game source. They provide:

- class names and categories;
- editor colors;
- point-entity box sizes;
- documented keys;
- spawnflag labels.

Known model classes can additionally display a frame-0 md2 wireframe loaded from the game data. Press `h` or uncheck **Settings → Show entities** to hide all point-entity wireframes, boxes and angle arrows when they clutter the views; brushes — including brush entities' geometry — always render, and hidden entities remain selectable in the Tree. The choice is remembered. Other point entities are drawn as colored boxes in their definition bounding box. Red is reserved for selection, so entity classes whose definition color is red or red-orange — `info_player_start` and most monsters, for example — are displayed with their hue rotated towards green-cyan instead; the definition data itself is not changed. `target`/`targetname` relationships are drawn as link lines in the orthographic views.

### Adding point entities

Use either of these workflows:

- right-click an orthographic view and choose **Add Player Start**;
- right-click and choose **Add Entity → category → class**;
- press `E` and click after the desired class has been made current.

The context-menu drill-down sets the chosen class as current, so subsequent Entity-tool clicks place the same class.

### Creating brush entities

A brush entity is geometry owned by an entity, such as `func_door`, `func_button`, `trigger_multiple` or `func_plat`.

1. Create and shape the brushes.
2. Select all brushes that should form the entity. They must share one parent in the document tree.
3. Right-click an orthographic view and choose **Apply Entity →**.
4. Choose a brush-entity category and class.

![The view context menu with Apply Entity](images/context-menu.png)

The brushes become children of the new entity in one undoable operation. The new entity is selected. **Apply Entity** appears only when the selection contains a brush.

### Entity properties panel

![Generated entity properties](images/properties-entity.png)

When an entity is selected, the right panel shows:

- **Category** and **Class** selectors;
- spawnflag checkboxes generated from the class definition;
- a key–value table;
- typed editors for common key types.

Typed editors include:

- an eight-direction compass and numeric field for `angle`;
- a color picker plus the raw `r g b` value for color keys;
- completion of existing `targetname` values in `target` fields.

Every documented key is visible even when the entity does not physically contain it. Absent rows are subdued and their verified default appears as a placeholder; editing one writes the key, but merely opening and saving a map never adds missing keys. New entities and brush-entity conversions physically receive implementation-verified defaults — for example a new light starts with `light` 300, white `_color`, `style` 0 and `_cone` 10. Select `worldspawn` in the Tree to edit map-level keys such as `message`, `sky`, `sounds` and `gravity`; a new document starts with `gravity` 800.

Unknown keys are preserved and can be edited in the raw table. To add a key, type its name in `(new key)` and commit a value in the adjacent field. Setting an existing key to an empty value removes it.

## Groups, the tree and prefabs

### Document tree

![The document tree enlarged in the bottom panel](images/tree-view.png)
Any node can be renamed by double-clicking its label — Enter or clicking away commits, Escape cancels, an empty name clears it, and the rename is undoable; grouping asks for an optional name. Every row has **H** and **L** buttons that hide or lock the node — hiding removes it from the views and locking makes it unpickable, and both inherit down the tree. **Hide Selection** (`Ctrl+H`) and **Lock Selection** (`Ctrl+L`) act on the selection, **Unlock Selection** and **Unhide All** are palette commands, and all of them are undoable. Right-clicking a tree row opens a menu with Rename, Cut, Copy, Delete, Group and Ungroup; dragging a row onto another reparents it, and holding **Ctrl** while dropping copies it instead. Cut, copy and paste accept entities and groups as whole subtrees — hierarchy, names, flags and layer membership included — and prefabs save and insert them the same way; pure brush selections keep the interoperable `.map` clipboard text. Prefab names with slashes group into folders in the browser, and **Import…** adds external `.map` and `.qle` files to the library through the existing parsers. Clicking a prefab row shows an orbitable wireframe preview below the list — drag to rotate it. Sky faces show their texture in the textured 3D view instead of the flat sky colour. The settings carry one extra-arguments field per compile tool — the text is split on whitespace and appended to the arguments the pipeline builds. The Log tab has **Copy** and **Clear** buttons, and known qbsp3/qvis3/qrad3 error lines carry an explanation and a fix suggestion underneath. The **Portal Viewer** command overlays the portals of the last compile in cyan. The **Problems** tab lists map problems — missing player start, unmatched targets, missing textures, degenerate brushes — and clicking one selects and frames the offending node. The **A↕** button cycles the tree ordering — document order, then by name or by X/Y/Z position — as a view option that never reorders the document itself. **Enter Group Scope** and **Exit Group Scope** (`Ctrl+U`) are palette commands; the settings add **Centre on scope entry**, which focuses the views on the scope's contents, and **Hide outside the scope**, which removes the rest of the map from the views instead of dimming it. The palette's **Filter:** commands hide whole categories from the views and from picking — clip brushes, hint and skip faces, detail brushes, liquids, sky, triggers and point entities — as view state that is never stored in the document. The status strip above the bottom panel shows the selection count, brush and entity counts, the bounds position and size, and the file name with its last-saved time. The **Layers** panel manages named layers independent of the group tree: assign the selection with **←**, clear it with **Clear**, and each layer's **H**/**L** buttons hide or lock everything in it — hidden layers drop out of the views, locked layers are unpickable. Layers live in the project file and are not exported to `.map`. The texture property fields have **−**/**+** steppers — offsets step by the grid, rotation and scale by their natural increments — and right-clicking a texture thumbnail opens a menu with Apply, Bookmark, Details and **Add to list…** — named texture lists filter the browser through the **All lists** dropdown, and the header's **Export**/**Import** buttons save and load bookmarks and lists as one JSON file. The Texture tool picks faces in the 2D views too — the ray runs along the view's depth axis and repeated clicks cycle overlapping faces exactly as in 3D. The palette's **Copy Texture Alignment** / **Paste Texture Alignment** carry one face's texture, rotation, scale and offset onto other faces in one undo step, and **Align Texture to Adjacent Face** additionally solves each target's offset so the texture continues across shared edges. **Make Detail** and **Make Structural** set or clear the detail flag on the selection's brushes in one undo step, and the settings' **Tint detail brushes** colours all-detail brushes teal in the 2D views. The resource export offers **.pak** next to **.zip** — the pak is uncompressed and drops straight into a game directory. Target lines carry arrowheads at the target end in every view, and the entity panel's **→ target** button — or **Jump to Target Entity** (`Ctrl+J`) — selects the entity the target key points at. Selecting a light draws its radius circle from the `light` key in every view, and a spotlight additionally shows the direction line to its target with the `_cone` spread circle at the far end. Double-clicking elsewhere on a group's row enters or leaves its scope as before.

The **Tree** tab shows the `worldspawn` hierarchy: groups, entities and their child brushes. Select `worldspawn` itself to edit map-level entity keys.

- Click a row to select that node.
- `Shift+click` adds it to the selection.
- Drag a row onto an entity or group row to reparent it.
- Select nodes and choose **Group** to create a group. The selected nodes must share the same parent; otherwise the command is rejected and the log explains why.
- Select a group and choose **Ungroup** to move its children back to its parent.
- Group rows have `H` and `L` buttons for hidden and locked state.

A hidden group's subtree is not drawn. A locked group's subtree cannot be selected in the views. These states are editor data and are preserved in the project format.

### Group scope

Double-click a group to enter it. Inside a group's scope:

- view selection is limited to that subtree;
- newly created brushes are inserted into the group;
- the rest of the map is dimmed.

Double-click the same group again to leave the scope. This is useful when editing dense interior sections without accidentally selecting neighboring architecture.

The current tree UI does not provide a rename field; newly created groups use the name `group`. The name is preserved when present in a file.

### Prefabs

The **Prefab Library** window — Tools → Prefab Library…, the palette, or the **Open Library** button of the bottom Prefabs tab — is the full management view: a collapsible folder tree and a searchable list on the left, and on the right an always-visible orbitable preview with the prefab's bounds size and brush and entity counts. Its actions are **Save Selection As…**, **Import…** (`.map`/`.qle` files), **Rename**, **Move to Folder**, **Delete** and **Insert**; the starter `library/` entries are read-only and cannot be renamed, moved or deleted. Rows drag from the window into the 2D views to place them, exactly as from the tab. The bottom tab stays as the compact drag-to-place list.

### Prefabs

![The prefab browser with one saved prefab](images/prefabs.png)

Prefabs are reusable `.map` snippets stored locally in OPFS.

The **starter library** ships with the editor: `library/archway`, `library/doorframe`, `library/stairs-straight`, `library/stairs-spiral`, `library/pillar` and `library/crates`. They are original shapes built with Joole's own brush primitives — there is no external content and no licensing question — and they insert exactly like saved prefabs, by drag-and-drop or the + button. Library rows are always present and cannot be deleted; copying one under a new name makes it editable like any saved prefab.

**Save a prefab:**

1. Select the brushes to reuse.
2. Open the **Prefabs** tab.
3. Type a name and choose **Save**.

**Insert a prefab:**

- Drag its row into an orthographic view. The drop point is snapped to the grid. Dropping in the 3D view inserts at the origin because there is no ground-plane projection.
- Alternatively choose `+` on the row to insert it at the origin.

**Delete a prefab:** choose `×` on its row. Deletion affects only the stored prefab, not copies already inserted in the map.

Prefab insertion is undoable. Because prefabs use `.map` text, they can contain full-precision brush geometry. In the current implementation prefab saving serializes brushes only; point entities, entity containers and group structure are not included.

## Lighting preview

The fourth 3D render style, **Lit** (the View menu, the style radio group, or cycling the 3D title button), shows an approximate live lighting preview: every face is tessellated on a world-aligned grid and every grid vertex is lit by the map's `light` and `light_spot` entities — including spotlight cones and targets — and by faces whose texture carries the LIGHT surface flag with a value.

The preview is **not** the compiled result: there are no shadows, no bounced light and no coloured style logic, and the sampling is per vertex rather than per luxel. It exists so light placement, intensity and colour read correctly while editing without a compile round-trip.

Three settings in _Settings → Views_ tune it: **Lit grid** (the tessellation size, default 64 units — smaller is smoother and slower), **Lit ambient** (light added everywhere) and **Lit brightness** (the scale of the direct light; the default suits the 300 of a default light).

## Compiling and testing a map

### Compile options

Compilation runs entirely in browser workers using WASM builds of id's Quake 2 tools. The tools communicate through an in-memory filesystem; no data leaves the browser. qbsp3 always runs. VIS and lighting are independent options:

| VIS      | Lighting | Steps                        | Intended use                                 |
| -------- | -------- | ---------------------------- | -------------------------------------------- |
| **Off**  | **Off**  | qbsp3                        | quickest plain-BSP playtest/structural check |
| **Fast** | **Off**  | qbsp3, qvis3 `-fast`         | quick leak and visibility check              |
| **Full** | Normal   | qbsp3, qvis3, qrad3          | regular testing with lighting                |
| **Full** | Final    | qbsp3, qvis3, qrad3 `-extra` | slower high-quality lighting pass            |

Lighting without VIS is allowed, but it is not equivalent lighting: qrad3 reports direct lighting only, skips radiosity bounces and applies a small ambient term. Use it only for quick direct-light checks; use VIS plus Normal/Final lighting for representative output. Choose **Compile**, adjust the two selectors and press the menu's **Compile** action. While compilation is active, a persistent status chip shows a spinner and the active tool (`qbsp3`, `qvis3` or `qrad3`) with a **Cancel** button.

The compile pipeline first performs the same export validation as `.map` export. It supplies the `.wal` headers of the textures used by the map and `pics/colormap.pcx` when available. Tool output streams line by line into the **Log** tab. Entries are labeled **Info**, **Ok**, **Warning** or **Error**; the label color distinguishes routine compiler output from editor warnings and failures.

![A successful fast compile in the log](images/compile-log.png)

When compilation succeeds, the resulting `.bsp` is offered through the browser's save mechanism. Save it directly to `baseq2/maps/` when possible, or copy the downloaded file there. Start the game engine with `+map <basename>`; for example, `sp-sample.bsp` is normally tested with `+map sp-sample`. Joole cannot start an external game process from the browser.

### Leaks

qbsp3 requires the playable interior to be sealed against the void. If it finds a leak, the compile chain stops before visibility or lighting. Joole reads the generated pointfile and draws the leak path as a magenta polyline in the views.

![A leak path and the corresponding log](images/leak-path.png)

Press `N` to center the orthographic cameras on the next point in the leak path. Repeated presses advance through the path. Follow the line from inside the map toward the outside and close the first gap it crosses; then compile again. Complex maps can have more than one hole, so a new leak path after the fix does not necessarily mean the first fix failed.

## Complete editing workflow

This example builds and tests a simple room using the features described above.

1. **Prepare game data.** Open the Quake 2 installation folder or `pak0.pak`. Confirm that **Game data** is `Open` in the properties panel and that the texture browser is populated.
2. **Set a working grid.** Start at `Grid 8`. Use `[` for detail work and `]` for large architectural strokes.
3. **Draw the floor.** Press `B`, choose `box`, drag the floor rectangle in Top, then adjust its height in Front or Side if the default 64-unit depth is not desired.
4. **Draw the walls.** Draw each wall in the appropriate orthographic view. Work in Top for footprint and Front/Side for height.
5. **Make the room hollow where appropriate.** For a solid block that should become a room, select it and use **Hollow Inward**. For walls built separately, align them on the grid.
6. **Cut openings.** Draw a cutter overlapping a wall, select only the cutter and run **CSG Subtract**. Remove the cutter afterwards unless it is also geometry.
7. **Refine shapes.** Use Clip for clean plane cuts and Vertex/edge or Face editing for controlled local adjustments. Watch for dashed orange rejection previews.
8. **Add the player start.** Right-click Top and choose **Add Player Start**. Position it with the grid before clicking; drag it for fine adjustment or edit its `origin` key in the entity panel.
9. **Add lights and gameplay entities.** Use **Add Entity →** for lights, monsters, items and targets. Convert door or trigger geometry with **Apply Entity →**.
10. **Configure entities.** Select each entity in the tree, set keys and spawnflags, and use `target`/`targetname` pairs for doors, buttons and triggers.
11. **Texture the map.** Pick faces in 3D with `T`, choose textures in the browser and apply them. Use arrow-key shifts, rotation, fit and justify for alignment.
12. **Set surface attributes.** Mark sky, water, translucency, nodraw and light-emitting surfaces as needed. Check the value field for light-emitting faces. For focused spotlights, use a `light_spot` or give a light a `target`; `_cone` is the cone angle in degrees.
13. **Organize.** Group repeated or dense areas in the Tree. Use scope when working inside them. Save reusable assemblies as prefabs.
14. **Save the project.** Press `Ctrl+S` / `Cmd+S` and keep the `.joole.json` as the authoritative source.
15. **Compile with Fast VIS and Lighting Off.** Fix leaks and geometry warnings first. Use `N` to inspect leak paths.
16. **Compile with Full VIS and Normal or Final lighting.** Save the `.bsp` into `baseq2/maps/` and test it in q2pro.
17. **Iterate.** Return to Joole, adjust the project, save and compile again.

## Keyboard and mouse reference

`Ctrl` in this manual means `Ctrl` on Windows/Linux and `Cmd` on macOS. Letter shortcuts are typed without Ctrl, Alt or Shift and are ignored in text fields. Alt-modified shortcuts are not used.

Every command's key binding can be changed in **Settings → Keys**: click the binding and press the new combination. **Unbind** removes the binding and **Reset** restores the default; combinations that collide with another command are flagged. Commands without a key binding — most of them — are reached through the menus or the command palette (`Ctrl+P`), which lists every command and runs it by name.

### Tools and views

| Shortcut                               | Action                                                           |
| -------------------------------------- | ---------------------------------------------------------------- |
| `S`                                    | Select tool                                                      |
| `B`                                    | Brush tool                                                       |
| `E`                                    | Entity tool                                                      |
| `C`                                    | Clip tool                                                        |
| `V`                                    | Vertex/edge tool; press again to toggle vertex and edge submodes |
| `F`                                    | Face editing mode                                                |
| `T`                                    | Texture tool                                                     |
| `F1`                                   | maximise/restore 3D                                              |
| `F2`                                   | maximise/restore Top                                             |
| `F3`                                   | maximise/restore Front                                           |
| `F4`                                   | maximise/restore Side                                            |
| Arrow keys on a focused panel splitter | resize the panel by 8 px per press                               |

### Editing commands

Point at a view and press `Space` to frame the selection so it fills about half of that view. The zoom and the centre change; the depth coordinate of an orthographic camera stays, so brush painting keeps its working plane. With the pointer over the 3D view, the perspective camera frames the selection from its current direction. With nothing selected, `Space` does nothing. A control focused with the keyboard keeps `Space` for itself. Groups and brush entities frame their member contents.

| Shortcut       | Action                                                                     |
| -------------- | -------------------------------------------------------------------------- |
| `Delete`       | delete the selection, no confirmation                                      |
| `Enter`        | in Select, type a new size for the selection in the view under the pointer |
| `Ctrl+Z`       | undo                                                                       |
| `Ctrl+Shift+Z` | redo                                                                       |
| `Ctrl+Y`       | redo                                                                       |
| `Ctrl+S`       | save `.joole.json` project                                                 |
| `Ctrl+X`       | cut selected brushes as `.map` text                                        |
| `Ctrl+C`       | copy selected brushes as `.map` text                                       |
| `Ctrl+V`       | paste `.map` text                                                          |
| `Ctrl+D`       | duplicate selected brushes, offset by one grid step in X and Y             |
| `[`            | halve grid size                                                            |
| `]`            | double grid size                                                           |
| `N`            | go to the next leak-path point after a leaking compile                     |
| `Tab`          | in the texture tool, step to the next face (`Shift+Tab` back)              |
| `,`            | halve the active 2D view's depth slab                                      |
| `.`            | double the active 2D view's depth slab                                     |
| `H`            | hide or show all entity wireframes                                         |
| `1`–`8`        | select the texture bookmarked in that slot (`Alt+digit` stores)            |

`Ctrl+H` and `Ctrl+L` are present in the key map as reserved hide/lock commands, but they currently do not execute an editing command. Use the `H` and `L` buttons on group rows in the Tree tab.

### Clip tool keys

| Shortcut | Action                                  |
| -------- | --------------------------------------- |
| `Tab`    | cycle front, back and both sides        |
| `Enter`  | apply the clip                          |
| `Escape` | cancel the pending clip or close a menu |

### Texture tool keys

| Shortcut           | Action                                                      |
| ------------------ | ----------------------------------------------------------- |
| `ArrowLeft`        | shift texture left visually by one grid step                |
| `ArrowRight`       | shift texture right visually by one grid step               |
| `ArrowUp`          | shift texture up visually by one grid step                  |
| `ArrowDown`        | shift texture down visually by one grid step                |
| `Shift+ArrowLeft`  | rotate texture counterclockwise by the grid size in degrees |
| `Shift+ArrowRight` | rotate texture clockwise by the grid size in degrees        |

### Mouse actions

| Pointer action             | Context                   | Action                         |
| -------------------------- | ------------------------- | ------------------------------ |
| Left-click                 | any view                  | use active tool                |
| `Shift+left-click`         | Select tool               | add/remove brush in selection  |
| `Ctrl+drag`                | Select tool on selection  | copy and move the selection    |
| Left-drag empty space      | Select tool, orthographic | box selection                  |
| Left-drag selection        | Select tool               | move selection                 |
| Left-drag selection corner | Select tool, orthographic | scale selection                |
| Middle-drag                | orthographic              | pan                            |
| Mouse wheel                | orthographic              | zoom around cursor             |
| Mouse wheel                | 3D                        | move forward/backward          |
| Middle-click               | 3D                        | toggle pointer lock            |
| `W/A/D`                    | in pointer-lock mode      | move in 3D                     |
| Right-click                | orthographic              | view context menu              |
| Right-drag                 | 3D                        | orbit around selection centre  |
| `Shift+left-drag`          | Select tool, moving       | constrain to the dominant axis |
| `Shift+click`              | Texture tool in 3D        | add/remove face                |
| `Ctrl+click`               | Texture tool in 3D        | texture eyedropper             |

## Troubleshooting and current limitations

### Game data does not open

- Select the directory that contains `baseq2/`, or the `baseq2` directory itself; both open the same data.
- The picker must include `baseq2/pics/colormap.pcx` and the texture files or packages.
- Only the `baseq2` tree is exposed by the current folder-opening UI. Mod-directory selection and mod `.def` loading are not yet user-facing workflows.

### Compile is disabled or fails immediately

- Open game data first.
- Check the log for missing `.wal` files. The compile can run without every texture, but missing headers produce warnings and incorrect defaults.
- Large Normal and Final compiles can take minutes. Use Fast while iterating and cancel a mistaken run from the Compile menu.

### A brush edit does nothing

Vertex, edge and face edits are rejected when they would make invalid or non-convex geometry. The rejected movement is dashed orange. Make a smaller move, increase the grid step only when appropriate, or use Clip/CSG to reach the shape in multiple valid operations.

### Texture lock warning

Quake texture axes cannot represent every transformed orientation exactly. A warning means the nearest representable result was used but its error exceeded 0.5 texels. Rotate in smaller steps, accept the small drift, or reset/fit the affected face.

### Selection seems impossible

- View picking selects brushes and point entities, and repeated clicks cycle overlapping candidates. Point entities can be moved by dragging; brush entities move as whole objects. Use the Tree for group containers or use group-pick mode.
- Locked groups prevent selection of their subtrees.
- While inside group scope, objects outside the scope cannot be selected. Double-click the scope group in the Tree to leave it.

### Current UI gaps to be aware of

- Entity placement is intended for orthographic views; 3D placement does not project onto a ground plane.
- Entities preview as wireframe models in the 3D view; the textured md2 skins are not drawn yet.
- Qoole's vertex insertion has no equivalent: brushes are plane intersections here, so a vertex can be removed (Ctrl+click in vertex mode) but not added on an edge or face. Use Clip or CSG to add detail instead.

These are implementation limitations, not intentional format restrictions. They do not affect the validity of saved `.joole.json` projects or exported `.map` files.### Leak files

When a compile finds a leak, the path is drawn automatically and `N` steps the camera along it. **View → Load Leak File…** loads a `.lin` or `.pts` pointfile written by an external qbsp3 — both share the one-point-per-line layout — and shows it through the same display. **View → Clear Leak Display** removes it. A malformed file is reported in the log and changes nothing.

### Screenshots

**View → Screenshot View** captures the view under the pointer, and the camera button in each view's title bar captures that view. The PNG is the GL content at the backing-store resolution — DOM overlays like size labels and readouts are not part of it — saved as `<map>-<view>-<timestamp>.png` through the usual save path.### Dimension labels

**View → Dimension Labels** shows the selection's extents next to its edges in the 2D views whenever nothing is being dragged; a drag's own measure box takes precedence. The toggle is off by default and remembered between sessions.
