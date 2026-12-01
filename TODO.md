# TODO

List of items to implement or fix:

- Phase 1: New features
  - When a brush is selected, click a texture in the texture list to apply it to the brush
  - When a face is selected, click a texture in the texture list to apply it to the face
  - While painting a brush, a box should be displayed to show the current size of the brush
  - Painting a brush should respect the grid size and auto-lock to it
  - While using texture tool, current brush OR side should be highlighted in 2D and 3D view
  - When using mouse right click in a view/panel, it should not do anything unless there is a context menu for that view/panel
  - Mouse wheel in 3D view should move forward/backward even even when the free camera mode is not enabled
  - When using texture tool, and a brush OR side is selected, there should be a previous/next button in Properties-view to navigate between the main brush and all sides
  - When handling a brush, the brush should be highlighted in 2D and 3D view (like when selected)
  - In vertex/edge mode, the edge should be highlighted with a larger highlighted dot which is easier to see and easier to select/click
  - In face mode, the face should be highlighted with a larger highlighted dot which is located at the center of the face - this way it's easier to see and select/click
  - When a whole brush is selected, pressing delete should delete the brush without asking for confirmation
  - Resizing a brush should respect the grid size and auto-lock to it
  - Vertex/edge/face mode should also respect the grid size and auto-lock to it
  - When moving a vertex/edge/face, it should snap to the grid size
  - When moving a vertex/edge/face, it should also show a box to show the current size of the brush
  - Properties-view should be a collapsible panel that can be opened/closed
  - Texture list should be in the same panel as Properties-view
  - Texture list should have a slider to adjust the size of the texture previews
  - You should be able to enable grouping mode visually in 2D and 3D view by pressing G - all brushes that are selected will be grouped together when Ctrl+G is pressed
  - You should be able to ungroup brushes by pressing Shift+G
  - Hollow and CSG tools should create groups automatically
  - We need a persisent options/settings modal that can be opened from the menu bar
  - When selecting a tool from a toolbar (or using a hotkey), the app should show a transparent overlay with the shortcut/keybind, icon and tool name & description for a few seconds - this needs to be possible to disable in settings

- Phase 1.5: More features and fixes
  - Thumbnail size is only resizing the boxes, not the images inside
  - S button (backwards) is not working in 3D view
  - Dots added in previous phase should be larger
  - While moving a vertex/edge/face, the dot is rendered "one frame behind" - so when moving from origon to position (10, 10, 10), the dot will be at (0, 0, 0) - it should be tied to the actual position
  - In Brush-mode clicking a single point in 2D view should open an inline input field to enter the size of the brush
    - Size will be entered as X Y Z (width, height, depth) separated by spaces or commas
    - When enter is pressed in the input field, the brush should be created with the specified dimensions
    - Orientation should be set to the current view orientation
    - Origin should be set to the clicked point
    - Also selected brush in Select-mode should be editable in the same way
  - When a brush is selected and space is pressed, hovered view should be centered on the brush and zoomed ~50% out
  - Pressing TAB in Texture-mode should cycle through it's faces (same as next face)
  - Face should be highlighted with a different border color than the rest of the brush (brush is now red, face should be yellow)
  - In last phase we added a tooltip that shows the shortcut/keybind, icon and tool name & description
    - This should be larger (200% size)
  - Bottom panel (Tree / Prefabs / Log) should be collapsible and closed by default
  - All colors should be configurable in settings
    - Add tabs for settings - keep current settings in General -tab and add a new tab for Colors
    - Add a reset button to reset all colors to default

- Phase 1.6: More features and fixes
  - Add a version & build number to the app
    - It should be displayed in top bar, before the dark/light mode toggle
  - When a group is selected, pressing space should focus on the group
  - There is a gap between bottom panel and app window while it's toggled closed - it should be flush with the window
  - App should remember panel widths/heights, when those are resized - now resizing Properties/textures -panel is resetted - store in settings.

- Phase 2: More features and fixes
  - [x] When clicking a brush in 2D view, selection should cycle through all brushes at that position, starting from the closest one
  - [x] Point entities should be selectable and movable in the views; brush entities should be movable as whole objects
  - [x] Worldspawn should expose its documented entity properties
  - [x] Entities should expose all documented properties and verified creation defaults
  - [x] Creating spheres should use working Qoole-like 14/18/20/26-sided presets instead of a broken arbitrary side count
  - [x] The disabled Save, Undo and Redo toolbar buttons should be wired
  - [x] User should be able to create custom arrangements of panels/views and save them as named layouts
  - [x] Compile lighting should be investigated and fixed; edited surface light attributes must reach the compiler
  - [x] Compile options should be an explicit matrix: BSP always, optional VIS, optional lighting with quality
  - [x] Compile should show the current stage with a spinner and an always-available cancel button
  - [x] Compile should support building only a plain BSP without VIS or lightmaps for quick playtesting

- Phase 3: More features and mostly fixes
  - [x] Scale tool in the toolbar, scaling selected brushes (textures scale per the texture-lock rule)
  - [x] Rotate tool in the toolbar, rotating selected brushes
  - [x] Texture scale option in the texture tool's numeric properties editor
  - [x] Apply texture properties (rotation, scale, offsets) to selected brushes/faces/groups
    - If only brush is selected, it should apply to all faces of that brush
    - If only faces are selected, it should apply to those faces
    - If a group is selected, it should apply to all parts of that group - faces or brushes
  - [x] No red unselected objects; red is reserved for selection
    - "info_player_start" and other red entities render in blue/green/cyan instead
  - [x] Entities should ALWAYS be selectable; "info_player_start" was not, if there was any other brushes in the scene
  - [x] Toolbar hotkeys visible as small colored labels on the buttons
  - [x] Toolbar size configurable - default to current size (minimum), maximum 3x
  - [x] Analyze and explain the "Clip" tool with visual feedback
  - [x] In 3D fly mode, Space moves up and Ctrl moves down

- Phase 3.5: Fixes and polish (work order `docs/50-build7.md`)
  - [x] The bug where "dots" are lagging behind (we fixed this in phase 1.5) is back in scaling mode
  - [x] ~~Hotkey for Redo should be Ctrl+Y~~ — dropped: Ctrl+Y already works as a redo shortcut
  - [x] Changing the texture dimensions (offsets, rotation, scale) should auto-apply changes live per keystroke
  - [x] When a single face is selected in Texture-mode, changing faces should continue forever (with a 6 faces going to previous from 1 -> 6, going next from 6 -> 1) — no whole-brush stop mid-cycle
  - [x] Texture preview in Properties is now too big - it should be smaller and togglable (show/hide) - toggle should be remembered
  - [x] Qoole's .qle format should be supported (import only: object tree becomes nested groups, object transforms baked into world geometry)
    - There are example files in `ext/examples/`

- Phase 3.75: Qoole parity gaps (from the qoole source + installer analysis)
  - [x] Texture bookmarks: assign favorite textures to slots and jump the browser to them (qoole: 8 slots, set/goto keys, save/load)
  - [x] Align selection to grid: snap the selection bbox center or top/bottom/left/right edge onto the grid post-hoc — done as Edit → Align; the custom Set Mark pivot was deliberately dropped as the 5% case
  - [x] Plane mirror mode: interactive two-click mirror plane like the clip tool, with Flip (mirror in place) and Mirror (mirrored copy) — axis-aligned Mirror X/Y/Z already exists
  - [x] Movement constraints: done as the transient Shift-drag dominant-axis constraint per the owner's modifier-not-modal decision
  - [x] View depth clipping: adjustable per-view depth range — done on ,/. since the brackets are the grid size in joole so dense maps can be inspected from outside
  - [x] Configurable hollow wall thickness (qoole: settings + optional ask-every-time prompt; joole: fixed 8)
  - [x] Configurable rotation snap angle (qoole: settings degrees + on/off; joole: fixed 15°, Alt disables transiently)
  - [x] Entity display toggle: hide/show all entity wireframes at once to unclutter the views (qoole: Ctrl+F2)
  - [x] Animated textures: wal animation chains (water/lava/conveyors) — needs a design decision against the draw-on-change frame loop
  - [x] Rebindable fly-mode movement keys (qoole 99: all six keys rebindable)
  - [x] Fly-mode movement speed setting (qoole: walk speed; joole: fixed)
  - [x] Prefab starter library: done as an original starter library built with joole's own primitives per the owner's zero-licensing-risk decision — qoole's collections stay out
  - [x] Orbit-style 3D navigation around the editing focus — done as the right-drag orbit gesture alongside the free camera
  - [x] Manual bug: the fly-mode backward-movement (S) caveat is stale — fly keys correctly own WASD while pointer-locked since T15.2; verify and remove the caveat
  - Entity-related gaps from the same analysis stay in Phase 4: per-mod entity sets (Action Quake 2), entity angle rewriting on rotation, mission-pack definitions

- Phase 3.8: BSP import (work order `docs/50-build9.md`)
  - [x] Open standard Quake 2 IBSP38 `.bsp` files through Open Map as explicitly lossy recovered editable documents

- Phase 3.9: UI bugs and v2.0 (work order `docs/50-build10.md`)
  - [x] T39.1 Toolbar scale layout: scaling the toolbar scales the shell row too, the views never slide underneath it, and oversized toolbars scroll horizontally instead of clipping controls
  - [x] T39.2 Highlight layering: the yellow highlight wins over red selection outlines where they overlap, including selected entity geometry, in every view and render mode
  - [ ] T39.3 v2.0 documentation sweep: the manual, spec, README and `RELEASES.md` are accurate for phases 2–3.9, stale limitations are removed, and the v1.5.0/v2.0.0 release history is complete
  - [ ] T39.4 v2.0 release candidate: bump `package.json` to `2.0.0`, close the production-smoke compile coverage gap, and pass the release verification matrix
  - [ ] T39.5 v2.0 launch: merge, verify the Cloudflare production deployment with `pnpm e2e:production`, tag `v2.0.0`, and publish the GitHub release

- Phase 4: Entities
  - Clipboard operations (copy/paste/cut/duplicate) are brush-only; entities cannot be copied — now visible because entities are reliably selectable
  - We shall check the entities for entitys against the Qoole's source code and original installer. It is possible, that we have that data already, but it is not used.
  - We need a dynamic support for entities - most of the maps nowdays are made for Action Quake 2, which is recycling the old entities, but with different meanings. (RAIL = SSG and so on, maybe)

- Phase 5: Reality
  - I will provide a new source: Action Quake 2
    - It will be containing a ton of new maps, entities and ideas - analyze those
  - Renderer is still doing weird shit, when applied in application - rendering a playtest view of map causes some leaks, and there should be non since we are not rendering leaking stuff.

- Phase 99: Investigation for future development
  - Create a native desktop version
  - Run Quake 2 in browser using WebAssembly
