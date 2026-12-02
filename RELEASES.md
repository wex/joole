# Release notes

## 2.5.0

Joole 2.5 is the build-13 GUI release: the settings and prefab windows are rebuilt, the views link and capture screenshots, textures import from PNG/TGA/PCX, a per-vertex lighting preview joins the render styles, and a full audit of the interface against every earlier phase fixed everything it found.

### Interface

- A start-up loading screen is visible from the first paint instead of a black page, and start-up errors are reported on it
- The menu bar renders from the command registry, so every command is reachable from a menu; long menus cap at the window height and scroll
- The settings dialog is a floating window with a category sidebar, search and immediate apply, driven by a schema that guarantees every setting is present
- The Prefab Library is a floating window with a folder tree, search, wireframe preview, statistics and drag-insert; the bottom tab compacts to quick save/insert
- Inapplicable commands say why instead of doing nothing

### Views

- Linked views: the 2D views optionally share one focus point and the 3D camera target follows it
- A screenshot of any view renders offscreen to a PNG at up to 4× resolution
- The selection's dimension labels stay visible after the drag ends
- Zoom In/Out moves the 3D camera, Frame Selection works from the menu and palette, and the measure tool has a toolbar button and a hint
- Textured md2 models draw with their skins in the textured 3D style, and the worldspawn `sky` environment renders behind the view

### Textures and lighting

- Import Textures converts PNG/TGA/PCX to `.wal` with palette quantisation, optional dithering, mip construction and per-file previews; imports persist in a browser-owned source that joins the search order and exports with resources
- The Lit render style tessellates faces and shades them per-vertex from point, spot and surface lights — an approximation without shadows, documented in the manual

### Compilation and checking

- A `.lin`/`.pts` pointfile can be loaded manually through the View menu
- The Problems tab renders the problem checker's output, including the new off-grid, duplicate-brush and Quake 2 limit checks

## 2.0.0 — 01.12.2026

Joole 2.0 builds on the 1.x editor with Qoole-parity interaction features, much stronger entity editing, configurable compile control, qoole scene import and lossy Quake 2 BSP recovery.

### Editing and workflow

- Point entities are selectable and movable in the views; repeated clicks cycle overlapping candidates in 2D and 3D, and brush entities move as whole objects
- Complete generated entity-property panels, including `worldspawn` keys and verified creation defaults
- Dedicated Rotate and Scale tools, grid-aligned bounding-box scaling, texture-scale controls and live numeric texture-property editing
- Qoole-like sphere presets, closest-first overlap picking, axis-constrained dragging and post-hoc alignment of selections to the grid
- Interactive arbitrary-plane clipping and mirroring with clearer visual guidance
- Custom viewport/panel arrangements and named persistent layouts; persistent panel sizes and collapsible docks
- Configurable toolbar size, handle size, colors, hollow thickness, rotation snap, fly speed and fly-key bindings
- Texture bookmarks, a toggleable small texture preview, animated water/lava/slime/conveyor texture chains and an entity wireframe display toggle
- Right-drag orbit navigation in the 3D view and adjustable depth clipping in orthographic views
- An original built-in prefab starter library
- Toolbar scaling now resizes the shell layout correctly, and texture-tool face highlights stay visibly above selection outlines

### Import and compilation

- Import qoole `.qle` scenes; object hierarchies become nested groups and object transforms are baked into world geometry
- Open standard Quake 2 `IBSP` version-38 `.bsp` files as explicitly lossy recovered editable documents
- Compile options are an explicit matrix: qbsp always runs, VIS is off/fast/full and lighting is off/normal/final
- Compile lighting fixes, including edited surface light attributes reaching qrad3
- Compile progress shows the active stage with cancellation; qbsp-only plain-BSP output is available for quick playtesting

### Platform

- The application remains an offline-capable, privacy-preserving PWA: no telemetry, analytics or external runtime requests
- Chromium, Firefox and WebKit browser coverage includes the new interaction, rendering and compile workflows

## 1.5.0 — 27.11.2026

Joole 1.5 is the first post-1.0 workflow-polish release.

### Editing and interface

- Clicking a texture applies it to the selected brush or face
- Brush painting and resizing snap to the grid, with live size feedback and typed brush dimensions
- Vertex, edge and face editing uses larger, fixed-size handles that follow drags without lag
- Texture-tool focus stepping, a distinct yellow focused-face highlight, and live brush/face highlighting in the views
- Previous/next face navigation in Properties; Tab and Shift+Tab cycle faces
- Tool hints show the tool icon, shortcut and description when tools change
- Grouping mode, ungrouping, automatic grouping of hollow/CSG results and Space framing for groups
- Settings dialog with persistent general options and configurable colors
- Collapsible Properties/Textures sections and bottom panel; panel sizes persist
- Save, Undo and Redo toolbar buttons are wired
- The top bar shows the application version and build

### Fixes

- Backward fly movement, thumbnail scaling, panel alignment and selection framing fixes
- Improved viewport selection behavior and compile workflow foundations later expanded in 2.0

## 1.0.0 — 26.11.2026

Joole 1.0 is a browser-based, brush-based Quake 2 map editor. It runs entirely client-side at [joole.niko-hujanen.workers.dev](https://joole.niko-hujanen.workers.dev/), works offline once installed, and never sends the user's files anywhere.

### Editing

- Brush creation, movement, rotation and resizing with grid snapping in one 3D and three orthographic views
- CSG subtract, intersect and hollow; plane clipping with a live preview; mirror operations
- Vertex, edge and face editing with validity enforcement
- Texture browser, application, alignment tools, texture lock and surface flags, reading textures and game data from a local Quake 2 installation, including mods and `.pkz` packages
- Entities from definitions generated out of id's GPL game source: placement, conversion of brushes to brush entities, a generated property panel, spawnflags, target link lines, class-coloured boxes and md2 wireframe previews
- Groups, hiding and locking in the tree view, and scoped editing inside a group
- Prefabs saved in the browser's persistent storage, insertable by click or drag-and-drop
- Full undo/redo; projects in the lossless `.joole.json` format; `.map` import/export with round-trip fidelity

### Compilation

- id's original qbsp3, qvis3 and qrad3 compiled to WebAssembly, running threaded in workers — a map compiles to a playable, lit BSP without leaving the browser
- Leak detection with the pointfile path drawn in the views; the N key steps along it
- Fast, normal and final compile profiles

### Platform

- Offline-capable progressive web application with an update prompt
- Chrome/Edge, Firefox and Safari (latest two major versions); threaded compilation where cross-origin isolation is available, single-threaded fallback elsewhere
- No telemetry, no analytics, no external runtime requests; enforced by a strict Content-Security-Policy in production

### Known limitations

- Qoole `.qle` import is planned after 1.0
- The performance targets are verified on the reference hardware (Ryzen 7 7800X3D + RTX 4080 Super): 208.7 fps orbiting 20,000 textured brushes against the 60 fps target, and 5.83 ms median drag frames against the 8 ms target. This hardware is far stronger than the integrated GPUs the targets were sized for; the reasoning and the accepted residual risk are recorded in the spec
