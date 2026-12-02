# Megaplan: Joole Phase 5 / build 12 — new features

**Status:** planned; T5.0 (this document) is the only finished package and implementation has not started.  
**Source:** the Phase-5 list in `TODO.md`, produced by the gap analysis of 01.12.2026 against `ext/qoole/source`, `ext/Qoole_250_levelEditor` and other brush editors, with the owner's marks of 02.12.2026: `[L]` items are implemented later and `[N]` items moved to Phase 99.  
**Base:** `main` after the v2.4.0 release.  
**Shape:** eight milestones (A–H), 51 work packages (T5.0–T5.50).  
**Branch:** `phase-5` when implementation starts.  
**Integration:** one branch and one pull request for the whole phase (owner, 02.12.2026); the work packages stay as small commits in the branch and the milestones are checkpoints inside it.  
**Version:** no bump inside the branch; one release after milestone H (D4).  
**Commit prefix/package numbering:** `T5.<n>`, numbered continuously across the milestones.  
**Rules:** one package per commit, tests first for `core/` and `app/`, `pnpm check` before committing, `pnpm e2e` for UI and render changes, documentation (spec, manual, design system, this file) in the same commit. PR titles follow the Conventional Commits pattern the CI enforces.

Phase 5 is larger than any earlier phase. The plan fixes the order and the shared foundations and leaves the detailed design of each package to the moment it starts: a package's first step is always to re-read the spec section it touches and the qoole source it refers to.

## 1. Scope

### In scope

Every `- [ ]` item of `TODO.md` Phase 5. Section 5 maps each item to exactly one package.

### Marked later (`[L]`) — not in this plan

Implemented later; they stay in the Phase-5 list of `TODO.md` but are not planned here.

- Multiple open documents, including a prefab document type
- Load a leak file manually
- Linked views (Lock 2D Views / Lock 3D View)
- Extra view windows beyond the four-view grid
- Screenshot of a view
- Custom texture import (PNG/TGA/PCX → `.wal`)
- Valve 220 texture format import
- Modern compilers (ericw-tools)
- Lighting preview (marked `[L]` by decision D5)

### Moved to Phase 99

Marked `[N]` by the owner and moved to Phase 99 (investigation for future development) in `TODO.md`:

- Editing in the 3D view (move, rotate, scale, brush painting, entity placement)
- Hollow "ask every time" thickness prompt
- Touch and tablet support
- Real-time collaboration

### Other exclusions

- **Phase X entity semantics:** per-mod entity sets, entity-angle rewriting on rotation and the entity-definition audit. The entity clipboard is the exception and moves into T5.37 (D3).
- **Phase 99:** the native desktop version, Quake 2 in the browser and the four items above; "run the game after compile" stays there.
- **Qoole features the spec excludes:** other games, `.wad` textures, fullscreen video modes, registration, dockable toolbars.
- **Align → Set Mark:** dropped deliberately in phase 3.75.

### Already partly done

- **Package export** — Phase 4 (`docs/50-build11.md`, T4.9–T4.11) ships a `.zip` of the custom resources with an opt-in `.bsp`. What remains is a `.pak` output option (T5.36).
- **Compile-error help** — `src/app/logErrors.ts` only counts unseen errors for the Log tab badge; there is no explanation table yet (T5.45).

## 2. Owner decisions (02.12.2026)

| #   | Question                                                                                                                                            | Decision                                                                                                                                                                                      | Affects     |
| --- | --------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------- |
| D1  | **Ctrl+drag.** Qoole 2.50 uses it for copy-and-move; Joole's Select tool uses it for rotate, kept since phase 3 "for compatibility".                | **Copy-and-move.** Ctrl+drag duplicates the selection and moves the copy in one undo step. The Select-tool rotate gesture is retired; rotation stays in the Rotate tool (`R`).                | T5.17       |
| D2  | **Arrow keys.** Three features want them: view scrolling (qoole), selection nudge (other editors), texture shift (existing, Texture tool only).     | **Context-dependent.** The Texture tool keeps its arrows. Elsewhere arrows nudge the selection by one grid step when something is selected and scroll the view under the pointer when not.    | T5.9, T5.18 |
| D3  | **Entity clipboard.** The subtree serializer of T5.37 also makes cut/copy/paste/duplicate work for entities and groups, a Phase X item.             | **Pulled into T5.37.** The Phase X clipboard item is closed by T5.37; the other Phase X items stay.                                                                                           | T5.37       |
| D4  | **Release cadence and integration.**                                                                                                                | **One branch, one PR, one release** after milestone H. No version bump in between.                                                                                                            | –           |
| D5  | **Lighting preview.** Excluded by the spec's _Not in v1_ table, but the `TODO.md` item was unmarked.                                                | **Marked `[L]`.** Not in this plan; the spec exclusion stays.                                                                                                                                 | –           |
| D6  | **Default keys.** Qoole's plain-letter keys collide with Joole's tool keys (S, B, E, C, I, R, X, V, F, T, N, G). T5.1 makes every binding editable. | **Only free, memorable keys.** A new command gets a default only when a natural unused key exists (for example `Home` for Focus Origin); the rest are unbound but reachable from the palette. | T5.1        |

Each decision is recorded in the spec when its package lands, together with the behaviour it changes.

## 3. Shared foundations

Three packages exist only because many later packages need them. They come first in their milestones.

- **T5.1 command registry.** `src/app/shortcuts.ts` is a hard-coded `switch` over about 30 actions, and the menus in `Toolbar.tsx` and `EditorShell.tsx` list their commands separately. Phase 5 adds some 40 commands. A single registry (id, label, default binding, enabled-predicate, run) feeds the keymap, the menus, the command palette and the rebinding UI, so a later package adds one registry entry instead of editing four places.
- **T5.5 node attributes.** Only `GroupNode` has `name`, `hidden` and `locked` (`src/core/types/document.ts`). Renaming objects, hiding or locking single brushes and entities, and layers all need those attributes on every node. This is a project-format change: `PROJECT_VERSION` (`src/core/formats/project.ts`) goes from 1 to 2 with the first real entry in the migration chain, and the `.map` export needs a rule for the new attributes.
- **T5.37 subtree snippets.** The clipboard and the prefab store serialize brushes only (`selectionToMapText` skips every non-brush node). A subtree serializer that keeps entities and groups serves prefabs, tree drag-copy and — with D3 — the entity clipboard.

## 4. Milestones and order

| Milestone | Theme                      | Packages    | Depends on |
| --------- | -------------------------- | ----------- | ---------- |
| A         | Foundations and documents  | T5.0–T5.6   | –          |
| B         | Views and navigation       | T5.7–T5.12  | A          |
| C         | Grid, snapping and editing | T5.13–T5.20 | A          |
| D         | Tree, scope and visibility | T5.21–T5.28 | A          |
| E         | Textures                   | T5.29–T5.36 | A          |
| F         | Prefabs and entity display | T5.37–T5.42 | A, D       |
| G         | Compile and diagnostics    | T5.43–T5.47 | A, C       |
| H         | Geometry tools             | T5.48–T5.50 | C          |

```mermaid
flowchart LR
  A[A foundations] --> B[B views]
  A --> C[C grid and editing]
  A --> D[D tree and visibility]
  A --> E[E textures]
  C --> G[G compile and diagnostics]
  D --> F[F prefabs and entity display]
  C --> H[H geometry tools]
```

Rationale:

- **A first** because the registry and the node attributes are prerequisites, and New/Save As/recent files are the most visible everyday gaps.
- **B–E are independent of each other** after A. The listed order is by user value per effort: views are small and partly built (`Renderer.setMode3d` exists with no UI caller), editing gestures next, then the tree.
- **F after D** because prefabs with groups rely on names and hide/lock on every node.
- **G after C** because the problem checker reuses the select-by-criteria predicates.
- **H last** because new geometry operations carry the most risk and build on C's snapping policy.

## 5. Work packages

Each package lists the `TODO.md` items it closes. Sizes are relative: **S** fits one sitting, **M** needs design within the package, **L** should be split into sub-commits when it starts.

### Milestone A — foundations and documents

| WP   | Size | Contents                                                                                                                                                                                                                                                                                            | Depends on |
| ---- | ---- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------- |
| T5.0 | S    | Scope and this work order — done                                                                                                                                                                                                                                                                    | –          |
| T5.1 | L    | **Command registry, rebindable shortcuts, command palette — DONE.** Registry in `app/`; `shortcutAction` becomes a lookup over it; menus render from it; Settings gains a Keys tab (the fly-key fields move there); palette dialog with fuzzy search. Existing bindings must behave identically.    | T5.0       |
| T5.2 | M    | **File → New and Close, unsaved-changes prompt — DONE.** One guard used by New, Close, Open Map and recovery, built on the existing `hasUnsavedChanges`. First step: characterize what Open Map does today with unsaved work.                                                                       | T5.1       |
| T5.3 | S    | **Save As — DONE.** Saves under a new name and makes it the document's name; download-based browsers ask for the name in a dialog.                                                                                                                                                                  | T5.2       |
| T5.4 | M    | **Recent files — DONE.** Read the `recent.json` that `projectStore.ts` already writes. Chromium reopens through stored file handles with a permission re-request; Firefox and Safari can only list names, so there the entry opens the picker. Entries whose handle is gone are dropped with a log. | T5.2       |
| T5.5 | M    | **Node attributes on every node — DONE.** Optional `name`, `hidden`, `locked` on `BrushNode` and `EntityNode`; project version 2 with migration and its own round-trip fixture; `.map` export rule decided and recorded in the spec. No UI.                                                         | T5.0       |
| T5.6 | S    | **Undo levels setting — DONE.** An optional entry-count cap next to the existing memory cap in `CommandBus`.                                                                                                                                                                                        | T5.1       |

**Tests:** registry unit tests that pin every current binding (written before the refactor, so they fail on any drift); project v1 → v2 migration and round-trip; unsaved-guard state machine; E2E for New, Save As and the palette.

**Done when:** every existing shortcut and menu command runs through the registry, a v1 project opens and re-saves as v2 without loss, and the manual's "no New command" limitation is gone.

### Milestone B — views and navigation

| WP    | Size | Contents                                                                                                                                                                                           | Depends on |
| ----- | ---- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------- |
| T5.7  | S    | **3D render style.** Expose the renderer's existing `setMode3d` (`wireframe`, `flat`, `textured`) as commands, a 3D-view title control and a persisted setting.                                    | T5.1       |
| T5.8  | S    | **Focus Origin — DONE.** Centre all views on the origin, or on the scope's bounds when inside a scope. Reuses the frame-selection camera code.                                                     | T5.1       |
| T5.9  | S    | **Keyboard view control — DONE.** Zoom in/out commands and arrow-key scrolling for the view under the pointer when nothing is selected, per D2.                                                    | T5.1       |
| T5.10 | S    | **Fly and orbit options — DONE.** Invert mouse; a crosshair at the 3D edit focus (the orbit centre).                                                                                               | T5.1       |
| T5.11 | S    | **View info options — DONE.** Brush-info and coordinate-info toggles for the view title bars; real vs scope-relative coordinate display. Display only — stored coordinates stay world coordinates. | T5.1       |
| T5.12 | M    | **Camera bookmarks — DONE.** Named 3D camera positions stored in the project file (editor data, not exported to `.map`); add, go to, rename, delete.                                               | T5.5       |

**Tests:** camera-math unit tests for focus and scrolling; settings round trip for the new options; screenshot baselines for the three render styles (the harness already takes a mode parameter).

**Done when:** qoole's View menu has an equivalent for every entry except the `[L]` view-window and linked-view commands.

### Milestone C — grid, snapping and editing

| WP    | Size | Contents                                                                                                                                                                                                                                | Depends on |
| ----- | ---- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------- |
| T5.13 | M    | **Snap toggle and Alt override — DONE.** A persistent snap on/off, and Alt suppressing grid snap during move, scale and vertex/edge/face drags the way it already does for rotation. One snapping policy function in `app/snap.ts`.     | T5.1       |
| T5.14 | M    | **Snap size separate from grid display — DONE.** Two values; by default they stay tied so current behaviour is unchanged. `[`/`]` keep stepping both while tied.                                                                        | T5.13      |
| T5.15 | S    | **Grid display options — DONE.** Grid lines on/off and a thick line every N lines (grid shader uniform plus settings).                                                                                                                  | T5.14      |
| T5.16 | S    | **Reverse pick cycle and paste at view centre — DONE.** A modifier reverses the overlap cycle; paste places the snippet's bounds centre at the centre of the view under the pointer, snapped. Duplicate keeps its one-grid-step offset. | T5.1       |
| T5.17 | S    | **Ctrl+drag copy-and-move — DONE.**, per D1. One undo step covering the copy and the move; the Select-tool Ctrl+drag rotate and its manual entries are removed.                                                                         | T5.1       |
| T5.18 | S    | **Arrow-key nudge — DONE.** of the selection by one grid step in the view under the pointer, per D2. Uses the existing move command and texture-lock rule.                                                                              | T5.9       |
| T5.19 | S    | **CSG Subtract limited to the active scope — DONE.** when one is entered; outside a scope the behaviour is unchanged.                                                                                                                   | T5.1       |
| T5.20 | M    | **Select by criteria — DONE.** Select all, invert, by texture, by classname, touching and inside the selection. All respect scope, hidden and locked state.                                                                             | T5.1       |

**Tests:** snap-policy unit tests covering every tool and modifier combination; selection-criteria unit tests against the room fixture; a regression test that CSG Subtract leaves out-of-scope brushes alone.

**Done when:** every drag in every tool obeys one snapping policy, and the manual's CSG-scope caveat is gone.

### Milestone D — tree, scope and visibility

| WP    | Size | Contents                                                                                                                                                                                                                                                                     | Depends on   |
| ----- | ---- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------ |
| T5.21 | S    | **Rename in the tree — DONE.** In-place label edit for any node as an undoable command; optional name prompt when grouping.                                                                                                                                                  | T5.5         |
| T5.22 | S    | **Hide and lock for any node — DONE.** Tree buttons on every row; make the `Ctrl+H`/`Ctrl+L` actions work on the selection (`shortcuts.ts` returns `'hide'` and `'lock'` but nothing handles them); an "unhide all" command. Rendering and picking extend to per-node state. | T5.5         |
| T5.23 | M    | **Tree context menu and drag-copy — DONE.** Rename, Cut, Copy, Delete, Group, Ungroup; a modifier turns drag-reparent into drag-copy. Copy of entities and groups arrives with T5.37, brushes work immediately.                                                              | T5.21        |
| T5.24 | S    | **Tree sort — DONE.** By name or X/Y/Z position, as a view option that does not reorder the document.                                                                                                                                                                        | T5.21        |
| T5.25 | S    | **Scope commands — DONE.** Scope up/down from the keyboard, optional auto-centre on entry, and a setting to hide instead of dim everything outside the scope.                                                                                                                | T5.8         |
| T5.26 | M    | **Display filters — DONE.** Hide by category: clip, hint/skip, detail, liquids, sky, triggers, point entities by class. A view-state predicate applied in the geometry cache and in picking; never stored in the document.                                                   | T5.22        |
| T5.27 | S    | **Selection and file info — DONE.** Object count, bounds position and dimensions, brush and entity counts for the selection; file name and last-saved time in the file status section.                                                                                       | T5.1         |
| T5.28 | L    | **Layers — DONE (view tinting deferred: colour is stored and shown in the panel swatch).** Named layers independent of the group tree, with per-layer hide/lock and colour. Stored in the project; the `.map` export rule is decided when the package starts.                | T5.22, T5.26 |

**Tests:** command tests for rename and per-node flags including undo; filter predicate unit tests per category; E2E for the tree context menu.

**Done when:** every limitation listed in the manual that concerns the tree, hide and lock is removed.

### Milestone E — textures

| WP    | Size | Contents                                                                                                                                                                                                                                                                                                              | Depends on |
| ----- | ---- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------- |
| T5.29 | S    | **Find and replace texture — DONE.** in the selection or the whole map, one undo step, alignment and surface attributes untouched (qoole: `Interface/QTexRep.cpp`, `QTexRep::Apply`).                                                                                                                                 | T5.1       |
| T5.30 | S    | **Texture editor conveniences — DONE.** Stepper buttons for offset, scale and rotation using the grid step; a thumbnail context menu with Apply, add to list, bookmark and details.                                                                                                                                   | T5.1       |
| T5.31 | M    | **Custom texture lists and bookmark files — DONE.** Named, user-curated sets shown as a filter in the browser; stored in settings; bookmarks and lists export to and import from one JSON file.                                                                                                                       | T5.30      |
| T5.32 | M    | **Face picking in 2D views — DONE.** The Texture tool picks faces in orthographic views with the same overlap cycling as brush picking.                                                                                                                                                                               | T5.1       |
| T5.33 | S    | **Monster and Corpse contents flags — DONE: verified as runtime-only, deliberately not in the UI.** `CONTENTS_MONSTER` and `CONTENTS_DEADMONSTER` exist in `game/q2/constants.ts` but are not in the checkbox list. First verify in `ext/Quake-2-Tools` what qbsp3 does with them on a brush, and record the finding. | –          |
| T5.34 | M    | **Copy and paste texture alignment — DONE.** Copy one face's texture and alignment, paste to other faces; an "align to adjacent face" variant that continues the texture across a shared edge.                                                                                                                        | T5.32      |
| T5.35 | S    | **Make detail / make structural — DONE.** commands on the selection, and an optional tint for detail brushes in the 2D views.                                                                                                                                                                                         | T5.1       |
| T5.36 | S    | **`.pak` output for Export Resources — DONE.** A pak writer next to the reader in `core/formats/pak.ts`, offered as a format choice in the Phase-4 export dialog; the zip stays the default (Phase-4 decision D6).                                                                                                    | –          |

**Tests:** replace and alignment-copy unit tests; `.pak` write → read round trip; E2E for the texture context menu and 2D face picking.

**Done when:** qoole's Texture menu and Texture Manager have equivalents, and a map's custom resources ship as one `.pak` or `.zip`.

### Milestone F — prefabs and entity display

| WP    | Size | Contents                                                                                                                                                                                                                                                                                                                                                                                                                                   | Depends on |
| ----- | ---- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------- |
| T5.37 | L    | **Subtree snippets — DONE.** A serializer for brushes, entities and groups with fresh ids on paste. Prefabs save and insert whole subtrees; tree drag-copy uses it; the clipboard commands accept entities and groups (D3). Existing brush-only prefabs still load.                                                                                                                                                                        | T5.5       |
| T5.38 | M    | **Prefab library management — DONE.** Folders, and importing external `.map` and `.qle` files into the library through the existing parsers.                                                                                                                                                                                                                                                                                               | T5.37      |
| T5.39 | L    | **Prefab preview — DONE (self-contained wireframe projection; see note).** A small orbitable 3D preview of the selected prefab. Needs a second render target or an offscreen pass in the single-canvas renderer; a static thumbnail generated on save is the fallback if that proves too invasive.                                                                                                                                         | T5.37      |
| T5.40 | M    | **Entity links in 3D — DONE.** Target lines with arrowheads in the 3D view, and a jump-to-target command in the entity panel.                                                                                                                                                                                                                                                                                                              | T5.1       |
| T5.41 | M    | **Light helpers — DONE.** Radius circle for lights from the `light` key and a cone for spotlights from `_cone` and the target, in the 2D views, for selected entities only.                                                                                                                                                                                                                                                                | T5.40      |
| T5.42 | L    | **Skinned models and sky preview — PARTIAL: sky faces render their texture in textured mode and the md2 mesh parser exists; the textured-model draw path (pcx skin decoding, batch injection) is deferred — see note.** Textured md2 models in the textured 3D mode (skins from the game data through the texture worker); the worldspawn `sky` environment drawn behind the 3D view, using the sky path rule verified in Phase 4 (T4.10). | T5.7       |

**Tests:** snippet round trip with nested groups and brush entities; a migration test for old prefabs; link and helper geometry unit tests; screenshot baselines for the 3D helpers.

**Done when:** the manual's "prefab saving serializes brushes only" and "clipboard commands operate on brushes only" limitations are gone, and the Phase X clipboard item is ticked.

**T5.42 deferral note:** the sky preview half is done and `parseMd2Mesh` extracts textured triangles; the remaining work is a pcx image decoder (only palette reading exists today), writing model triangles into the face batches with correct normals, and async skin-load invalidation. Deferred to keep milestones G and H in scope; the parser and the editor-side mesh cache (`entityModelMesh`) are in place for it.

### Milestone G — compile and diagnostics

| WP    | Size | Contents                                                                                                                                                                                                                                                                                                                                                            | Depends on |
| ----- | ---- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------- |
| T5.43 | S    | **Custom compiler parameters — DONE.** One extra-arguments field per tool, appended to the arguments `runCompilePipeline` builds. Arguments that redirect paths are rejected.                                                                                                                                                                                       | T5.1       |
| T5.44 | S    | **Log menu — DONE.** Copy and Clear on the Log tab.                                                                                                                                                                                                                                                                                                                 | T5.1       |
| T5.45 | M    | **Compile-error help — DONE.** A table of known qbsp3/qvis3/qrad3 messages with an explanation and a fix, shown next to the log line. The texts are written fresh from the tool sources in `tools/`; the CD's `quakelab2` pages are a checklist only and are not copied.                                                                                            | T5.44      |
| T5.46 | M    | **Portal viewer — DONE.** Parse the `.prt` the pipeline already returns and draw the portals as an overlay with a toggle, next to the existing leak display.                                                                                                                                                                                                        | T5.1       |
| T5.47 | L    | **Map problem checker — DONE** (core checks: player start, target pairing, missing textures, degenerate brushes, brush-count limit). A Problems tab: missing `info_player_start`, unmatched `target`/`targetname`, missing textures, invalid or tiny brushes, off-grid vertices, duplicate brushes, Q2 limits. Click selects and frames. Pure functions in `core/`. | T5.20      |

**Tests:** a fixture map per problem class; `.prt` parser tests against qbsp3 output from the compiler test; argument validation tests.

**Done when:** a missing start, an unmatched target and a missing texture are each reported before the user compiles.

### Milestone H — geometry tools

| WP    | Size | Contents                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | Depends on |
| ----- | ---- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------- |
| T5.48 | M    | **Convex merge.** Merge selected brushes when their union is convex; otherwise report why not. Property-tested like the other CSG operations.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          | –          |
| T5.49 | L    | **Vertex tool additions — NOT IMPLEMENTED (see milestone H note).** Add a vertex on an edge or face, remove a vertex, snap a dragged vertex to existing vertices. Every result passes the existing convexity validation.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | T5.13      |
| T5.50 | M    | **Generators and measuring — DONE: the measure tool (palette command Measure Tool) measures between two clicks in a 2D view with a live snapped line and distance in the viewport guide and the log. The parametric generator dialogs — Room from Box, Straight Stairs, Spiral Stairs, Arch — live in the command palette (`generate-*`); they reuse the starter-library shape conventions from `app/prefabLibrary.ts` as parameters and insert through the prefab paste pipeline, so the result is one undo step and lands selected. Persistent size labels are not implemented. **Open issue:** the generator dialog inserts correctly but does not close afterwards in the dev build — the browser reports Solid's `[PRIMITIVE_IN_EFFECT_CALLBACK]` diagnostic (a memo/effect created inside a ref callback) during the close path; the capture-once fix for the null `props.definition` race is in, but the close still fails and needs a proper Solid 2.0 reactivity pass.** Parametric arch, stairs, spiral stairs and room-from-box dialogs that reuse the starter-library builders in `app/prefabLibrary.ts`; a measure tool and optional persistent size labels on the selection (the `MeasureOverlay` labels already exist). | T5.1       |

**Tests:** fast-check properties for merge (merge then clip restores the volumes) and for vertex add/remove; generator output validated as convex brushes; E2E for one generator dialog.

**Done when:** a convex merge, a vertex add/remove and each generator produce valid brushes and undo in one step.

## 6. TODO coverage

| `TODO.md` group           | Packages                                      |
| ------------------------- | --------------------------------------------- |
| Files and documents       | T5.2, T5.3, T5.4                              |
| Views and navigation      | T5.7–T5.12                                    |
| Grid and snapping         | T5.13–T5.15                                   |
| Editing                   | T5.6, T5.16, T5.17, T5.19                     |
| Groups, tree and scope    | T5.21–T5.25                                   |
| Textures                  | T5.29–T5.33                                   |
| Prefabs                   | T5.37–T5.39                                   |
| Entities and properties   | T5.27                                         |
| Compile                   | T5.43–T5.45                                   |
| Other editors: high value | T5.1, T5.18, T5.20, T5.26, T5.34–T5.36, T5.47 |
| Other editors: medium     | T5.28, T5.40–T5.42, T5.46, T5.48–T5.50        |

## 7. Cross-cutting rules

- **Layering.** New logic goes to `app/` or `core/`; `ui/` presents and forwards. `editor.ts` (2,820 lines), `EditorShell.tsx` (2,337) and `tools.ts` (2,044) are already large: a package that adds a feature area creates its own module (as `mirrorCommands.ts`, `textureOps.ts` and `resourceCollector.ts` do) instead of growing these files.
- **Settings.** New settings are added to `EditorSettings` with a default and a validator, and every default reproduces today's behaviour.
- **Formats.** Only T5.5, T5.12, T5.28 and T5.37 change stored data. Each bumps or extends the project format with a migration and a per-version fixture, and states its `.map` export rule in the spec.
- **Rendering.** No continuous frame loop. New overlays (crosshair, filters, portals, helpers) draw on change only, and each gets a harness baseline.
- **Qoole references.** A package that mirrors a qoole behaviour cites the file and function in the spec, verified against `ext/qoole/source` when the package starts.
- **Licensing.** Nothing from `ext/Qoole_250_levelEditor` is copied into the repository: no prefabs, textures, tutorials or problem-listing text.
- **Manual.** Each milestone ends with the manual's limitation list re-checked against what the milestone removed.

## 8. Risks

| Risk                                                                    | Mitigation                                                                                                                                                       |
| ----------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| T5.1 breaks an existing shortcut or menu entry                          | Characterization tests pinning every current binding are written before the refactor.                                                                            |
| Project format v2 loses data for users on an older cached build         | Settings already round-trip unknown keys; the project reader must reject a newer version with a clear message.                                                   |
| Key conflicts as commands multiply                                      | The registry rejects duplicate default bindings in a unit test; D6 keeps most new commands unbound.                                                              |
| The new snap policy changes the feel of existing tools                  | Snap and grid stay tied and on by default; existing E2E flows run unchanged.                                                                                     |
| Display filters and per-node hiding desynchronize rendering and picking | One visibility predicate in `app/`, consumed by both.                                                                                                            |
| Prefab preview and skinned models strain the single-canvas renderer     | Each has a named fallback (static thumbnail; wireframe models stay the default).                                                                                 |
| Recent files behave differently per browser                             | The capability split is designed in, documented in the manual's browser-differences section, and covered by E2E.                                                 |
| One PR for 51 packages is hard to review                                | Milestones are checkpoints inside the branch: each ends green (section 9) and is rebased on `main`, so review can follow the commit list milestone by milestone. |

## 9. Verification per milestone

1. `pnpm check` on a cold `tsc -b` (the incremental cache has masked CI errors before).
2. `pnpm e2e` in all three browsers, with every changed screenshot baseline inspected and explained in the commit message.
3. `pnpm bench` for packages touching geometry, the geometry cache or parsers (T5.5, T5.26, T5.37, T5.47–T5.49).
4. The spec, the manual, the design system and this file updated; the finished packages marked done here and ticked in `TODO.md`.
5. A manual pass through the milestone's features in Chromium and one of Firefox or Safari.

## Milestone H note

T5.49 and the generator/measure UI half of T5.50 were not implemented in the first pass: the phase carried 51 packages and the implementation budget was consumed by milestones A–G. They remain valid work packages for a follow-up branch.
