# Megaplan: Joole Phase 6 / build 13 — deferred features, GUI audit and the settings window

**Status:** planned; T6.0 (this document) is the only finished package and implementation has not started.  
**Source:** the Phase-6 list in `TODO.md` (the phase-5 leftovers plus the owner's additions), with the owner decisions of 02.12.2026 in section 2.  
**Base:** `main` after the phase-5 merge (`d2fe6e5`, version 2.4.0).  
**Shape:** seven milestones (A–G), 23 work packages (T6.0–T6.22). The owner deferred T6.2, T6.6 (the GUI audit, D12/D13) and the T6.22 release to a later separate run; every other package is implemented in this branch.  
**Branch:** `phase-6` when implementation starts.  
**Integration:** one branch and one pull request for the whole phase (D4); the work packages stay as small commits in the branch and the milestones are checkpoints inside it.  
**Version:** no bump inside the branch; `2.5.0` in T6.22.  
**Commit prefix/package numbering:** `T6.<n>`, numbered continuously across the milestones.  
**Rules:** one package per commit, tests first for `core/` and `app/`, `pnpm check` before committing, `pnpm e2e` for UI and render changes, documentation (spec, manual, design system, this file) in the same commit. PR titles follow the Conventional Commits pattern the CI enforces.

As in build 12, the plan fixes the scope, the order, the shared foundations and the design decisions that cross packages. A package's first step is always to re-read the spec section it touches and the source it refers to.

## 1. Scope

### In scope

| #   | `TODO.md` Phase-6 item                                                      | Packages    |
| --- | --------------------------------------------------------------------------- | ----------- |
| R1  | A loading screen at start-up instead of a black page                        | T6.1        |
| R2  | Analyze every earlier feature for missing or unwired GUI, and fix it        | T6.2–T6.6   |
| R3  | Settings dialog rework: larger, movable, resizable, better organized        | T6.7–T6.9   |
| R4  | Linked views with Lock 2D Views / Lock 3D View                              | T6.10       |
| R5  | Screenshot of a view                                                        | T6.11       |
| R6  | Persistent dimension labels on the selection                                | T6.12       |
| R7  | Load a leak file manually                                                   | T6.13       |
| R8  | Custom texture import: PNG/TGA/PCX converted to `.wal` with palette mapping | T6.14–T6.17 |
| R9  | Lighting preview                                                            | T6.18–T6.20 |
| R10 | Prefab screen rework: the preview is hidden, a separate dialog              | T6.21       |

T6.22 is the release.

### Out of scope

- **Modern compilers (ericw-tools)** — moved to Phase X by D1. Nothing in this phase prepares for it.
- **Phase X:** extra view windows, multiple open documents, skinned md2 models, Valve 220 import, the entity audit and per-mod entity sets.
- **Phase 99:** unchanged.
- **Lighting equal to qrad3 output:** the preview of R9 is an approximation by decision (D2, D6). Shadows, bounced light and lightmap-resolution detail stay excluded.
- **Embedding textures in the project file** (D5): the project stays reference-only.

## 2. Owner decisions (02.12.2026)

| #   | Question                                                                                                   | Decision                                                                                                                                                                                                                                       | Affects     |
| --- | ---------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------- |
| D1  | **ericw-tools.** A C++20 code base far larger than the id tools port.                                      | **Deferred to Phase X.** Not planned, not spiked.                                                                                                                                                                                              | –           |
| D2  | **Lighting preview form.** The spec's _Not in v1_ table excludes it.                                       | **An approximate live preview**, not a display of compiled lightmaps. The spec row is reworded when T6.18 lands: only the qrad3-equivalent preview stays excluded.                                                                             | T6.18–T6.20 |
| D3  | **GUI audit deliverable.**                                                                                 | **Audit and fix in this phase.** A written matrix, then menus rendered from the command registry and a fix for every unwired or missing feature found.                                                                                         | T6.2–T6.6   |
| D4  | **Integration and release.**                                                                               | **One branch, one PR, v2.5.0.**                                                                                                                                                                                                                | T6.22       |
| D5  | **Where imported textures live.**                                                                          | **A local "Imported textures" game-data source** in browser storage (cached mode, top of the source list). The textures work in the browser, in the compile and in Export Resources like any custom texture; the project stays reference-only. | T6.16       |
| D6  | **Preview fidelity.**                                                                                      | **Per-vertex direct light, no shadows:** `light` entities, spotlights and surface lights, shown as a fourth 3D render style, _Lit_.                                                                                                            | T6.18–T6.20 |
| D7  | **Linked-view semantics.**                                                                                 | **The Qoole model** with two persisted toggles, both off by default: Lock 2D Views and Lock 3D View.                                                                                                                                           | T6.10       |
| D8  | **Settings shape.**                                                                                        | **A floating window with a category sidebar:** non-modal, draggable, resizable, geometry remembered, a search field that filters settings.                                                                                                     | T6.7–T6.9   |
| D9  | **Prefab screen.** The preview is hidden and the owner asked whether it should be a separate dialog.       | **A Prefab Library floating window plus a compact tab.** The window has the folder tree, a searchable list and an always-visible preview; the bottom Prefabs tab stays as a compact drag-to-place list with an Open Library button.            | T6.21       |
| D10 | **Lit sampling.** Faces are drawn unsubdivided, so per-vertex light would be sampled only at face corners. | **Tessellated lit meshes:** the Lit style has its own face meshes subdivided on a world grid (a setting, default 64 units), built only while the style is active.                                                                              | T6.19       |
| D11 | **Depth under Lock 2D Views.** A view's depth coordinate is the working plane for new brushes.             | **Depth follows the focus,** as in Qoole: one shared 3D point, so the working planes of the other views move with it.                                                                                                                          | T6.10       |
| D12 | **Where the audit matrix lives.**                                                                          | **An appendix of this document,** not a new `docs/` file.                                                                                                                                                                                      | T6.2        |
| D13 | **Audit findings larger than a wiring fix.**                                                               | **Everything is fixed in phase 6** before the release, whatever its size.                                                                                                                                                                      | T6.6        |

Each decision is recorded in the spec's decisions section when its package lands, together with the behaviour it changes.

## 3. Where the code stands today

Verified in the source on 02.12.2026.

- **Start-up is a chain of top-level `await`s before anything is mounted.** `index.html` holds an empty `<div id="app">`. `src/main.ts` awaits `TextureCache.openLocal()`, `ProjectStore.openLocal()`, `PrefabStore.openLocal()`, the settings, `restoreCachedSources()` (reads every cached pak back from browser storage), `restoreLinkedSources()`, `app.addRestoredSources()` and `loadAutosave()`, and only then creates the canvas and calls `mountEditorShell`. With cached game data this takes seconds, and the page is black the whole time. An exception in the chain also leaves a black page.
- **The command registry is metadata only.** `src/app/commands.ts` lists 100 commands. The handlers are a `switch` in `EditorShell.tsx` (`runCommandRef`); the `tool-*` and `generate-*` ids fall through to its `default` branch. Nothing checks at compile time that an id has a handler.
- **Menus are not rendered from the registry.** `Toolbar.tsx` has exactly two menus, File and Edit, hand-wired through some 35 `props.on…` callbacks. The T5.1 text "menus render from it" holds only for the shortcut labels. Every command added in phase 5 that is not in those two menus is reachable only from the command palette or a key: the display filters, the selection commands, hide/lock/unhide, make detail/structural, the texture-alignment commands, Find and Replace Texture, the generators, the measure tool, the portal viewer, the render styles, zoom, Focus Origin and the scope commands.
- **Known functional gaps** (from the build-12 notes and a registry scan; the audit will find more):
  - T5.20 lists "select by classname"; the registry has no such command.
  - T5.47 lists off-grid vertices, duplicate brushes and the Q2 limits; `core/doc/problems.ts` checks only the player start, target pairing, missing textures, degenerate brushes and the brush count.
  - T5.13's snap toggle and T375.7's entity display toggle are settings and key handlers, not registry commands, so they are missing from the palette and the Keys tab.
  - T5.28 layer colours are stored but never tint the views (a documented deferral).
- **The settings dialog** is `SettingsDialog.tsx` (1,024 lines) inside the modal `Dialog` (`max-width: min(480px, 90vw)`, a scrim, a focus trap). Four tabs: General, Layout, Colors, Keys. The General tab holds five groups (General, Views, Grid, Textures, Tools) with some 40 hand-written controls; `main.ts` forwards every setting field by hand to `mountEditorShell`.
- **Leak display** takes its data only from a compile: `EditorApp.leakPath` is set from `result.pts` (the pipeline's `.lin` output parsed with `parsePts`) and pushed to `Renderer.setLeakPath`; `N` steps the cameras along it. Qoole has `ID_COMPILE_LOADLEAK` ("Display Leaks", `Interface/QMainFrm.cpp`, `OnCompileLoadLeak`; `Game/Quake2.cpp`, `Quake2::LoadLeakFile`).
- **Views are independent.** `CameraController` (`src/ui/cameras.ts`) keeps one camera per view. Qoole's link is `QMainFrame::SetEditFocusPos` and `Set2DLockedZoom` (`Interface/QMainFrm.cpp`): locked 2D views are all positioned on the edit focus point and share one zoom; a locked 3D view keeps its orientation and distance and is repositioned to look at the focus. Qoole's defaults are 2D locked, 3D not; its crosshair is shown while the 2D lock is on. T5.10 already draws a crosshair at the 3D orbit pivot.
- **The WebGL context** is created without `preserveDrawingBuffer` (`renderer.ts`), so the canvas cannot be read back outside the task that drew it. Size labels, coordinate readouts and the measure labels are DOM overlays, not GL.
- **Dimension labels** exist as `MeasureOverlay.tsx`, fed only by the active tool's `measure` output during a drag.
- **The prefab screen** is `PrefabBrowser.tsx` in the bottom panel's Prefabs tab. It renders the name field, the Save and Import buttons, the flat list with folder headers and then `PrefabPreview` after the last row, so in the short bottom panel the preview is below the fold and effectively hidden. The component borrows `TreeView.module.css`, sets inline `style` attributes and its preview stylesheet hard-codes fallback colours, all against the UI rules. There is no search, no rename and no collapsible folder; a row click loads the preview, `+` inserts at the origin and a drag places the prefab in a 2D view.
- **Texture formats.** `core/formats/wal.ts` reads headers and mip 0; `pcx.ts` reads only the palette; there is no writer, no image decoder and no quantiser. The texture worker (`workers/texture.worker.ts`) has one request type, `convert`. Game-data sources (`app/gameSources.ts`) have a kind, a mount point and a `linked`/`cached` mode; cached bytes live in the blob store (`platform/sourceCache.ts`).
- **3D rendering.** `Mode3d` is `'wireframe' | 'flat' | 'textured'`. A face vertex is 28 bytes: position, UV, a signed-byte normal and the state index (`brushMesh.ts`, `FACE_STRIDE`). Faces are drawn as their polygons with no subdivision, so a per-vertex quantity is sampled only at the corners of a face.

## 4. Shared foundations

- **T6.3 command handlers and menu metadata.** The registry gains a menu placement and an enabled-predicate name per command, the shell's `switch` becomes a handler table typed over the command ids so a missing handler is a type error, and the toolbar renders its menus from the registry. Every later package then adds a registry entry and a handler instead of threading a new `props.on…` through `Toolbar`.
- **T6.7 floating window.** One non-modal window component with drag, resize and persisted geometry. The settings window uses it first; the texture-import dialog (T6.17) and the prefab library (T6.21) reuse it.
- **T6.8 settings schema.** Settings described as data (category, label, help text, control, range, search keywords). The new settings of milestones C–E are schema entries, not hand-written JSX.

## 5. Milestones and order

| Milestone | Theme                     | Packages    | Depends on |
| --------- | ------------------------- | ----------- | ---------- |
| A         | Start-up, audit and menus | T6.0–T6.6   | –          |
| B         | Settings window           | T6.7–T6.9   | A          |
| C         | Views and leak file       | T6.10–T6.13 | A, B       |
| D         | Custom texture import     | T6.14–T6.17 | A, B       |
| E         | Lighting preview          | T6.18–T6.20 | A, B       |
| F         | Prefab library            | T6.21       | A, B       |
| G         | Release 2.5.0             | T6.22       | A–F        |

```mermaid
flowchart LR
  A[A start-up, audit, menus] --> B[B settings window]
  B --> C[C views and leak file]
  B --> D[D texture import]
  B --> E[E lighting preview]
  B --> F[F prefab library]
  C --> G[G release 2.5.0]
  D --> G
  E --> G
  F --> G
```

Rationale:

- **A first** because the loader is the most visible defect, and the audit decides the menu structure every later command lands in.
- **B before C–E** because each of them adds settings, and adding them to the old dialog first would mean moving them twice.
- **C–F are independent of each other.** C–E are ordered by risk: small view features, then a self-contained format pipeline, then the renderer change, which touches the geometry cache, the hottest code in the renderer.
- **F** was added to the `TODO.md` list while this plan was being written and needs only the floating window of B; it can be pulled forward to any point after T6.7 if the broken prefab screen gets in the way.

## 6. Work packages

Sizes are relative: **S** fits one sitting, **M** needs design within the package, **L** is split into sub-commits when it starts.

### Milestone A — start-up, audit and menus

| WP   | Size | Contents                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | Depends on |
| ---- | ---- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------- |
| T6.0 | S    | Scope and this work order — done                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | –          |
| T6.1 | S    | **Start-up loading screen — DONE.** Static markup inside `#app` in `index.html` (the wordmark and "Loading…"), styled by a small stylesheet linked from `index.html` that uses the design tokens' dark surface and ink values, so it paints before any script runs. `main.ts` updates one status line at each stage ("Opening local storage…", "Restoring game data…", "Restoring the last session…") through a tiny `platform/bootScreen.ts` helper and the shell's mount replaces the markup. A failure in the start-up chain shows the error text and a Reload button on the same screen instead of a black page. No progress bar (owner). No animation beyond what the design system allows. | –          |
| T6.2 | M    | **GUI audit** (D12). The matrix is written into this document as _Appendix A — GUI audit_: one row per user-facing work package of builds 2–12 and `PLAN.md` phases 1–5 with its entry points (menu, toolbar, panel, context menu, palette, key, setting), whether a handler exists, whether an E2E or unit test exercises it, and a verdict: _ok_, _palette-only_, _unwired_, _partial_ or _missing_. Each row is checked by running the feature in the dev build, not by reading the plan. Every non-_ok_ row gets a target package (T6.4, T6.5 or T6.6); "stays as is" is allowed only for a row that is not a defect, with the reason written down. No code changes.                         | T6.0       |
| T6.3 | M    | **Typed command handlers and menu metadata — DONE.** `CommandSpec` gains `menu`/`paletteOnly` reachability marks and `enabledWhen` (a predicate name evaluated by the shell); ordering and grouping live in `app/menuLayout.ts` because array-order coupling is fragile. The command ids become a literal union; the shell's `switch` becomes `Record<CommandId, handler>`, so a registry entry without a handler fails `pnpm typecheck`. The `tool-*` and `generate-*` ids get explicit handlers. Behaviour is unchanged; the existing binding characterization tests must stay green untouched.                                                                                                | T6.2       |
| T6.4 | M    | **Menus from the registry — DONE.** `Toolbar` renders File and Edit from the registry and gains View, Select, Tools, Texture and Compile menus, structured from the audit. Checkbox items for toggles (filters, snap, grid lines, entities, portals, texture lock, render style as a radio group). Disabled items follow the `enabled` predicates. The hand-wired `props.on…` callbacks that only forward a command are removed. The existing `data-testid`s of File and Edit items are kept. The design system's menu section is updated.                                                                                                                                                       | T6.3       |
| T6.5 | M    | **Known gaps. — DONE** (a) `select-by-classname` command using the existing criteria predicates; (b) problem checker: off-grid vertices, duplicate brushes and the remaining Q2 limits verified from `ext/Quake-2-Tools` (`common/qfiles.h`, `MAX_MAP_*`), each with a fixture map and click-to-select; (c) `toggle-snap` and `toggle-entities` as registry commands replacing the ad-hoc key handling, keeping their current keys; (d) layer colour tint in the 2D views behind a setting, default off.                                                                                                                                                                                         | T6.3       |
| T6.6 | L    | **Audit fixes.** One commit per finding of T6.2 that is not covered by T6.4 or T6.5. Every finding is fixed in this phase, whatever its size (D13): the package is sized when T6.2 is finished, and a feature-sized finding becomes its own sub-package (T6.6a, T6.6b, …) with tests and a row in this table instead of leaving the phase.                                                                                                                                                                                                                                                                                                                                                       | T6.4       |

**Tests:** E2E for the loader (visible while a delayed restore is pending, gone after mount, error state on a rejected store); a unit test that every registry command has a menu placement or an explicit `palette-only` mark; E2E that opens each menu and runs one item per menu; fixture maps for the new problem classes; selection-criteria unit test for classname.

**Done when:** the page never shows a blank screen during start-up, Appendix A has no row with an open verdict, and every command is reachable from a menu, a toolbar control or a panel — the palette is a shortcut, not the only door.

### Milestone B — settings window

| WP   | Size | Contents                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | Depends on |
| ---- | ---- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------- |
| T6.7 | M    | **Floating window. — DONE** `ui/FloatingWindow.tsx`: non-modal (no scrim, the editor stays usable), dragged by its title bar, resized from its edges and corners, kept inside the viewport on window resize, Escape closes it when it has the focus, the opener gets the focus back. Geometry maths (clamp, resize with minimum size) is pure code in `app/windowGeometry.ts`. Geometry persists per window id in a new `windows` settings key. Position and size are set through the CSSOM, never an inline `style` attribute. Added to the design system.                            | T6.4       |
| T6.8 | M    | **Settings schema. — DONE** `app/settingsSchema.ts`: every simple setting as an entry — key, category, section, label, help text, control (toggle, number with range and step, select, text), search keywords. A unit test asserts that every `EditorSettings` key is either in the schema or in an explicit list of custom-pane keys (layout, colours, key overrides, window geometry, bookmarks, texture lists). `main.ts` passes the settings object as a whole instead of field by field.                                                                                          | T6.3       |
| T6.9 | L    | **Settings window. — DONE** `SettingsDialog.tsx` is replaced by a `FloatingWindow` (default 880 × 600, minimum 560 × 360) with a category sidebar — General, Views, Grid and Snap, Tools, Textures, Compile, Layout, Colors, Keys — and a search field that filters across categories and shows the matches grouped by category. Simple categories render from the schema; Layout, Colors and Keys stay custom panes moved into their own files. Each category has a reset-to-defaults button. Changes still apply live. Split: window shell, schema renderer, the three custom panes. | T6.7, T6.8 |

**Tests:** unit tests for the window geometry and the schema completeness; schema search unit tests; `settings.spec.ts` rewritten for the window (drag, resize, reopen at the remembered geometry, search, one control per category, Escape); the existing settings round-trip tests unchanged.

**Done when:** every setting of the old dialog is reachable in the new window with the same effect, the window can be moved and resized and reopens where it was left, and the editor can be used while it is open.

### Milestone C — views and leak file

| WP    | Size | Contents                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | Depends on |
| ----- | ---- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------- |
| T6.10 | M    | **Linked views — DONE** (D7). One edit focus point in `app/`. With **Lock 2D Views** on, panning or framing one 2D view moves the focus, and the other two 2D views centre on it — including each view's depth coordinate, which is what one shared point means — and all three share one zoom (qoole: `SetEditFocusPos`, `Set2DLockedZoom`). With **Lock 3D View** on, the 3D camera keeps its orientation and its distance and is repositioned to look at the focus, and the T5.10 crosshair marks it. Pure camera maths in `ui/cameras.ts` beside the existing functions. Two settings, both off by default, two commands in the View menu. Fly mode ignores the 3D lock while the pointer is locked. | T6.9       |
| T6.11 | M    | **Screenshot of a view. — DONE** `Renderer.captureView(view)` draws and reads the view's rectangle back in the same task (`readPixels`, flipped), so `preserveDrawingBuffer` stays off. The platform layer encodes a PNG and saves it through the existing save path (picker in Chromium, download elsewhere) as `<map>-<view>-<timestamp>.png`. Command `screenshot-view` for the view under the pointer, in the View menu and each view's title bar; unbound by default. The image contains the GL content at the backing-store resolution; DOM overlays (size labels, readouts) are not part of it, and the manual says so.                                                                           | T6.4       |
| T6.12 | S    | **Persistent dimension labels. — DONE** A setting and a View-menu toggle, off by default: while something is selected and no drag is measuring, `MeasureOverlay` shows the selection bounds' extents in the 2D views. A drag's own measure box takes precedence. Updates on selection, document and camera changes only.                                                                                                                                                                                                                                                                                                                                                                                 | T6.9       |
| T6.13 | S    | **Load a leak file. — DONE** Compile → Load Leak File… opens a `.lin` or `.pts` file, parses it with `parsePts` and shows it through the existing leak path (drawing, `N` stepping). A Clear Leak Display command removes it. First step: verify the two file layouts from the compiler source in `tools/` and `ext/Quake-2-Tools/bsp/qbsp3/leakfile.c` and record the result in the spec. A malformed file is reported in the log and changes nothing.                                                                                                                                                                                                                                                  | T6.4       |

**Tests:** camera-maths unit tests for both locks (pan in each view, zoom, 3D reposition keeps orientation and distance); a harness screenshot test that the captured PNG equals the on-screen view; `parsePts` cases for both layouts and for malformed input; E2E for loading a leak fixture and stepping it.

**Done when:** qoole's View menu and Compile → Display Leaks have equivalents, and the `MeasureOverlay` half of T5.50 is closed.

### Milestone D — custom texture import

| WP    | Size | Contents                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | Depends on  |
| ----- | ---- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------- |
| T6.14 | M    | **Image decoders. — DONE** In `core/formats/`, pure functions returning RGBA8: a full PCX decoder (8-bit, RLE, 256-colour palette; `pcx.ts` keeps `readPcxPalette`) and a TGA decoder (uncompressed and RLE; true-colour 24/32-bit, colour-mapped and greyscale; both origins). PNG is decoded by the browser (`createImageBitmap`) in `platform/`, because the core has no DOM and a PNG decoder of our own is not justified. Format details are verified from `ext/Quake-2` (`ref_gl/gl_image.c`, `LoadPCX`, `LoadTGA`) and recorded in the spec. Synthetic fixtures come from `tests/fixtures/build-fixtures.ts`.                                           | –           |
| T6.15 | M    | **Quantiser and `.wal` writer. — DONE** `core/formats/walWrite.ts`: map RGBA to the game palette (nearest colour through a precomputed lookup table; optional Floyd–Steinberg dithering; transparent pixels to palette index 255), build the four mip levels by averaging in RGB and quantising each level, and write the header with name, size, offsets, `animname`, flags, contents and value. The mip construction and the size rule (multiples of 16) are verified from `ext/Quake-2-Tools/qdata/images.c` (`Cmd_Miptex`) and recorded. Runs in the texture worker as a new `import` request. Write → read round trip with `readWalHeader`/`readWalMip0`. | T6.14       |
| T6.16 | M    | **The Imported textures source — DONE** (D5). `app/textureImport.ts` plans an import (name validation against the 32-byte `.wal` name field, target directory, collision with existing textures, resize rule) and `app/gameSources.ts` gains a browser-owned source that is created on first import, lives in the blob store in cached mode, mounts at `textures/`, sits at the top of the list and counts as custom data, so Export Resources includes it. It is listed in the Game Data dialog, where its files can be removed. An older build must ignore the new registry entry without losing it.                                                         | T6.15       |
| T6.17 | M    | **Import dialog. — DONE** File → Import Textures… in a `FloatingWindow`: pick several images, choose the texture directory, see each image before and after quantisation, toggle dithering, pick the resize rule when the size is not a multiple of 16, set default surface flags, contents and value. Import needs open game data (the palette); without it the command is disabled with a reason. The result is logged per file and the browser shows the new textures at once. Manual: a new section under _Textures and surface properties_.                                                                                                               | T6.16, T6.7 |

**Tests:** decoder unit tests per format variant; quantiser tests (exact palette colours map to themselves, transparency, dithering is deterministic); `.wal` round trip; import-plan unit tests; a compile test that a map using an imported texture compiles with qbsp3.wasm; E2E importing a synthetic PNG and applying it to a brush.

**Done when:** a PNG, a TGA and a PCX can each be imported, applied, compiled into a BSP and exported with Export Resources, with no step outside the editor.

### Milestone E — lighting preview

| WP    | Size | Contents                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  | Depends on  |
| ----- | ---- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------- |
| T6.18 | M    | **Light model. — DONE** `core/geom/lightPreview.ts`: a `PreviewLight` core type (point, spot, surface patch; position, colour, intensity, direction and cone) and a pure `shadePoint(point, normal, lights)` at float64 returning linear RGB. `game/q2/` owns the Q2 specifics: which classnames are lights, the `light` default, `_color`, `_cone`, the target lookup for spotlights, `SURF_LIGHT` and its value. `app/lightPreview.ts` extracts the light list from the document and the texture attributes. The falloff and cone formulas are taken from the compiler source in `tools/` (qrad3, `lightmap.c`) and recorded in the spec with the date, so the preview differs from qrad3 only in what D6 leaves out. The spec's _Not in v1_ row is reworded here (D2).                                                                                                 | –           |
| T6.19 | L    | **Lit render style. — DONE** `Mode3d` gains `'lit'`. Because faces are not subdivided, per-vertex light on plain polygons would sample only face corners; lit mode therefore uses its own face meshes, tessellated on a world-aligned grid (a setting, default 64 units) with an RGB8 colour per vertex, built lazily when the style is first selected and freed when it is left. The renderer receives the lights as core types (`setPreviewLights`) and shades inside the geometry cache. Updates are incremental: a brush patch rebuilds that brush's lit mesh; a light change re-shades only the brushes inside the light's influence radius, found through the BVH. A full rebuild runs in time-sliced chunks with a redraw per chunk — work on change, not a frame loop. Sky and warp faces stay fullbright. Split: mesh and shader, incremental updates, chunking. | T6.18       |
| T6.20 | S    | **Preview controls and documentation. — DONE** The Lit entry in the render-style radio group, the 3D title control and the palette; settings for the tessellation grid, an ambient level and a brightness scale; a manual section that states plainly what the preview is not: no shadows, no bounced light, not the compiled result. Harness baseline for the lit style.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | T6.19, T6.9 |

**Tests:** `shadePoint` unit tests against hand-computed values per light type; a property test that light never increases with distance; extraction tests against a fixture with each light kind; renderer tests that a brush patch touches only that brush's lit mesh; a harness screenshot baseline; `pnpm bench` for the full lit build.

**Performance targets** (added to the spec's performance table when T6.19 lands): a full lit build of the 2,000-brush stress map finishes within 500 ms of total main-thread work with no single slice over 16 ms; a single-brush edit in lit mode stays within the existing per-edit budget plus 2 ms; the other render styles are unaffected, measured before and after.

**Done when:** switching to Lit shows light entities, spotlights and surface lights brightening the faces around them, moving a light updates the view on release at the latest, and the manual's wording matches what the preview does.

### Milestone F — prefab library

| WP    | Size | Contents                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  | Depends on |
| ----- | ---- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------- |
| T6.21 | M    | **Prefab Library window and compact tab — DONE** (D9). A `FloatingWindow` opened from the Tools menu, the palette and an Open Library button in the tab: on the left a collapsible folder tree and a searchable list; on the right the preview, always visible and sized with the window, with the prefab's name, bounds size and brush and entity counts; actions Save Selection As…, Import…, Rename, Move to Folder, Delete and Insert, with the starter `library/` entries read-only as today. Rows drag from the window into the 2D views exactly as they do from the tab. The bottom Prefabs tab becomes a compact list (folders, drag-to-place, insert) without the preview. List logic — folder tree building, search, name validation, rename and move planning — moves to `app/prefabList.ts` with unit tests; rename and move are store operations in `platform/prefabStore.ts`. The component gets its own CSS Module, token colours only, and no inline `style` attributes. The existing `data-testid`s are kept where the element survives. | T6.7       |

**Tests:** unit tests for the folder tree, search and rename/move planning; `prefabs.spec.ts` extended: the preview is visible without scrolling when a prefab is selected, rename and move survive a reload, a drag from the window places the prefab, the compact tab still inserts.

**Done when:** selecting a prefab always shows its preview, and every prefab operation is available in one window that can stay open while editing.

### Milestone G — release

| WP    | Size | Contents                                                                                                                                                                                                                                                                                                                       | Depends on |
| ----- | ---- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------- |
| T6.22 | M    | **Release 2.5.0.** Documentation sweep (manual limitation list, spec decisions D1–D13, design system, `README.md`, `RELEASES.md`), `TODO.md` ticked, `package.json` to `2.5.0`, the verification of section 9 on the whole branch, the PR, and after the merge `pnpm e2e:production`, the `v2.5.0` tag and the GitHub release. | all        |

## 7. TODO coverage

| `TODO.md` Phase-6 item                | Packages    |
| ------------------------------------- | ----------- |
| Loader in the start screen            | T6.1        |
| Analyze features missing from the GUI | T6.2–T6.6   |
| Load a leak file manually             | T6.13       |
| Linked views                          | T6.10       |
| Screenshot of a view                  | T6.11       |
| Custom texture import                 | T6.14–T6.17 |
| Persistent dimension labels           | T6.12       |
| Modern compilers (ericw-tools)        | – (Phase X) |
| Lighting preview                      | T6.18–T6.20 |
| Settings dialog rework                | T6.7–T6.9   |
| Prefab screen rework                  | T6.21       |

## 8. Cross-cutting rules

- **Layering.** New logic goes to `app/` or `core/`; `ui/` presents and forwards. `editor.ts` (3,968 lines), `EditorShell.tsx` (3,251), `tools.ts` (2,312) and `geometryCache.ts` (1,109) do not grow: each feature area gets its own module, and T6.3, T6.4 and T6.9 must leave `EditorShell.tsx` and `Toolbar.tsx` shorter than they found them.
- **Render interface.** The renderer still accepts only core types: `PreviewLight` is a core type, and the Q2 light rules stay in `game/q2/`.
- **Settings.** Every new setting has a default that reproduces today's behaviour (both locks off, labels off, render style unchanged) and a schema entry from T6.8 on.
- **Formats.** No project-format change in this phase. The source registry gains one source kind (T6.16) and must stay readable by the previous build. `.wal` writing follows id's layout byte for byte.
- **Rendering.** No continuous frame loop. The lit build's time slicing ends when the work ends.
- **Security and privacy.** No CSP change. Screenshots and imported images never leave the browser. Window geometry is set through the CSSOM.
- **Sources.** A package that mirrors qoole or id behaviour cites the file and function in the spec, verified in `ext/` when the package starts. Nothing from `ext/Qoole_250_levelEditor` is copied.
- **Dependencies.** None are planned. A decoder, the quantiser and the window component are narrow implementations of our own.
- **Manual.** Each milestone ends with the manual's limitation list re-checked.

## 9. Verification per milestone

1. `pnpm check` on a cold `tsc -b`.
2. `pnpm e2e` in all three browsers, with every changed screenshot baseline inspected and explained in the commit message.
3. `pnpm bench` for T6.5 (problem checker), T6.15 (quantiser) and T6.18–T6.19.
4. The spec, the manual, the design system and this file updated; finished packages marked done here and ticked in `TODO.md`.
5. A manual pass through the milestone's features in Chromium and one of Firefox or Safari.

## 10. Risks

| Risk                                                                            | Mitigation                                                                                                                                                                                       |
| ------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| The audit (T6.2) finds more than expected, and D13 keeps all of it in the phase | T6.6 is re-sized right after the audit and feature-sized findings become sub-packages with their own tests; milestone A's checkpoint is the point where the growth is visible, before B–F start. |
| T6.3/T6.4 break an existing shortcut, menu item or E2E selector                 | Behaviour-neutral refactor first (T6.3), menus second (T6.4); the binding characterization tests and the existing `data-testid`s are kept.                                                       |
| The settings rewrite loses a setting or changes a default                       | The schema completeness test (T6.8) fails on any `EditorSettings` key that is neither in the schema nor in the custom-pane list; the round-trip tests stay as they are.                          |
| A non-modal settings window lets keyboard shortcuts fire while typing in it     | The shell's existing input-focus guard for shortcuts is extended to the window and covered by an E2E.                                                                                            |
| Locked 2D views move the working depth of the other views                       | It follows from D7 and is documented; both locks are off by default, so current behaviour is untouched.                                                                                          |
| `readPixels` capture differs per browser or pixel ratio                         | The capture uses the backing-store rectangle the renderer already tracks; covered by the harness in all three browsers and by `hidpi.spec.ts`.                                                   |
| Quantised textures look poor                                                    | Before/after preview and optional dithering in the dialog; the quantiser is replaceable behind one function.                                                                                     |
| Imported textures are lost when browser storage is cleared                      | The dialog and the manual say where they live; Export Resources is the backup path, and re-import is cheap.                                                                                      |
| The lit style slows the renderer or bloats GPU memory                           | Separate meshes that exist only while the style is active, the stated performance targets, and a coarser tessellation grid as the first fallback.                                                |
| Users read the lit view as the compiled result                                  | The style is named Lit, not Lightmap; the manual and the control's tooltip state the limits.                                                                                                     |

## Appendix A — GUI audit

Filled in by T6.2 (D12). One row per user-facing work package of builds 2–12 and `PLAN.md` phases 1–5.

| Package | Feature     | Entry points | Handler | Test | Verdict | Fixed in |
| ------- | ----------- | ------------ | ------- | ---- | ------- | -------- |
| –       | Not started | –            | –       | –    | –       | –        |
