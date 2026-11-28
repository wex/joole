# Megaplan: Joole Phase 3 / build 6

**Status:** implemented on the `phase-3` branch — all work packages T3.0–T3.10 done.  
**Base:** clean `main` at `2163793` plus the owner's currently uncommitted `TODO.md` Phase-3/4/5 edit.  
**Branch:** `phase-3` (following the `phase-2` precedent).  
**Integration:** one PR, merged without squashing so each feature commit remains visible.  
**Version:** no version bump in this branch, following the build-5 precedent.  
**Work-order file to create in T3.0:** `docs/50-build6.md`.  
**Commit prefix/package numbering:** `T3.<n>`.

## 1. Confirmed scope and product decisions

The owner clarified the Phase-3 scope as follows.

### Transform tools

- Add real toolbar tools for rotation and scaling; hidden Select-tool gestures alone are not sufficient.
- Hotkeys: **Rotate `R`**, **Scale `X`**. Plain `X` is free because only `Ctrl+X` is currently cut.
- Rotate is Qoole-like:
  - drag in an orthographic view around the selection center;
  - snap to **15°** steps;
  - holding **Alt** temporarily disables snapping;
  - no rotate manipulator in the 3D view.
- Scale uses anchored bounding-box handles in orthographic views:
  - corner handles scale the two in-plane axes from the opposite corner;
  - edge handles scale one in-plane axis from the opposite edge;
  - target positions snap to the grid;
  - zero/negative scaling is prevented;
  - no scale manipulator in the 3D view.
- The existing Select-tool `Ctrl+drag` rotate and corner-resize gestures remain for compatibility, but they should share the corrected implementation where practical.

### Texture behavior during geometry scaling

The owner explicitly chose this exact behavior:

- **Texture lock ON:** scaling leaves texture parameters unchanged; the texture keeps its fixed world scale.
- **Texture lock OFF:** scaling adjusts texture parameters so the texture shrinks/stretches with the brush.

This is intentionally asymmetric with move/rotate, where the existing Texture lock semantics remain unchanged (lock ON means textures stick to the surface). The spec and manual must state this exception plainly, because it is otherwise surprising.

Implementation note: proportional texture scaling under a non-uniform world-axis scale cannot generally be represented exactly in qbsp3's texture parameter form. The existing inverse-transpose solver is the right approximation machinery, but the scale command must invert the usual lock test for scaling only: use the solver when the UI lock is **off**, and use plain geometry transformation when it is **on**. Approximation warnings still apply when quantization exceeds the existing error limit.

### Texture-property editor

- Add a numeric texture-properties editor to Properties: X/Y offset, rotation, X/Y scale, plus an explicit **Apply** action.
- Multi-target semantics: **copy the full property set**. Fields represent the active/first target face (or edited draft); Apply writes all five values to every target face.
- Target expansion remains the existing texture-target rule:
  1. explicitly picked faces, if any;
  2. otherwise every face of every selected brush;
  3. groups and brush entities expand to all descendant brushes.
- Texture name, surface flags, contents and value are not changed by this Apply operation.
- Offsets and rotation remain integer-producing editor operations; X/Y scale may be floating point but must be finite and non-zero.

### Entity colors and selection

- Red remains reserved for selection/editing feedback.
- Unselected point entities must never be rendered in red or red-like colors. `info_player_start` must become blue/green/cyan-like rather than red.
- QUAKED parsing remains faithful; sanitization is a display concern, not a rewrite of the definition data.
- Proposed deterministic display rule: convert the definition color to HSL; if saturation is at least 0.2 and hue is in the red ranges `0–30°` or `330–360°`, rotate the hue by +150° while preserving saturation and lightness. Pure red becomes green-cyan; orange-red becomes cyan/blue-green; non-red colors are unchanged. This applies to vanilla and mod definitions alike.
- The owner could not reliably reproduce the entity-selection bug, but code inspection found two real defects:
  1. T2.2 specified visible hit volumes (md2 bounds, then definition bbox, then ±8 fallback), but the implementation still uses fixed ±8 boxes for picking and fallback rendering.
  2. repeated-click overlap cycling was finished for 2D but not for 3D; once a brush wins a 3D hit it can keep winning forever, making an overlapped entity unreachable.
- Phase 3 must fix both. Entity hit volumes must match the visible representation, and repeated plain clicks in 3D must cycle overlapping hits just as they do in 2D. In 2D, brush-edge priority must not completely suppress entity candidates.

### Toolbar

- Tool buttons get visible hotkey badges; the badge color must not be red.
- Also badge direct toolbar commands that have shortcuts where practical (at minimum Save/Undo/Redo in addition to the tool keys). Menu-only shortcuts remain visible in their menus.
- Add a persisted **Toolbar size** setting in Settings → General:
  - continuous range **1×–3×**, default/current **1×**;
  - scales the whole toolbar: row height, buttons, icons, badges, text, controls and spacing;
  - 1× must be pixel-identical to the current toolbar;
  - at large scales horizontal overflow must be scrollable rather than clipping controls.

### Clip tool

- Keep the existing interaction model; do not redesign it.
- First characterize and test what already works: two grid-snapped points define a plane, `Tab` cycles front/back/both, `Enter` applies, `Escape` cancels.
- Then make it understandable:
  - draw a direction arrow on the clipping preview, double-headed for “both”;
  - show a compact persistent guide while Clip is active, changing with the tool state;
  - use understandable text such as “keep the arrow side”, “keep the opposite side”, and “split into both sides” rather than exposing only internal front/back terminology;
  - fix bugs found by the characterization tests.
- The manual already contains a basic explanation, but it must be updated with the arrow/guide behavior. The tool metadata/hint should also be improved if needed.

### Fly mode

- In pointer-lock fly mode, **Space moves up** and **Ctrl moves down** in world Z.
- Movement is continuous while held, like WASD, and diagonal movement remains normalized.
- Fly keys continue to be checked before normal shortcuts only while pointer lock is active. Outside fly mode Space keeps its existing frame-selection meaning.

## 2. Explicitly out of scope

- Phase 4 entity semantics/Action Quake 2 dynamic entity reuse.
- Phase 5 Reality items, including playtest renderer leak artifacts.
- Qoole `.qle` import, native desktop, browser Quake 2.
- Entity-angle editing as part of rotate. Existing transform semantics remain: point-entity origins rotate/scale as positions, but entity `angle` keys and helper sizes are not edited.
- A free manipulator-style clipping-plane redesign.
- Changing the red selection color itself.
- A version bump/release decision.
- Refactoring unrelated toolbar/menu behavior beyond badges and scaling.

## 3. Branch and process

1. Preserve the owner's current `TODO.md` edit. Create `phase-3` from clean `main`; do not discard or overwrite owner input.
2. **Commit 0 / T3.0** is documentation-only:
   - commit the Phase-3 TODO scope in clarified form;
   - add `docs/50-build6.md` based on this plan;
   - update the documentation table in `AGENTS.md`;
   - record the owner-approved decisions in `docs/00-spec.md` with date `28.11.2026`.
3. Every following commit is one feature/fix (`T3.<n>`), with tests in the same commit. No separate refactor-only commits unless an emergency makes one unavoidable; needed refactors ride with the feature they enable.
4. Follow test-first for `core/` and `app/`: write failing tests before implementation. UI/render changes get focused unit or e2e coverage where practical.
5. Update documentation in the same commit as behavior: spec for normative behavior, manual for user-facing workflows, design-system docs for toolbar/clip/texture UI changes, and `docs/50-build6.md` status.
6. Do not squash the PR.
7. Before opening the PR, run the full verification matrix in section 7.

## 4. Work-package order

| WP    | Commit feature                                                          | Depends on |
| ----- | ----------------------------------------------------------------------- | ---------- |
| T3.0  | Phase-3 scope and build-6 work order                                    | –          |
| T3.1  | Entity visible hit volumes and 2D/3D selection reachability — done      | T3.0       |
| T3.2  | Non-red entity display colors — done                                    | T3.0       |
| T3.3  | Dedicated Rotate tool (`R`) with Qoole-like snapping — done             | T3.1       |
| T3.4  | Dedicated Scale tool (`X`) with bbox handles and texture scaling — done | T3.3       |
| T3.5  | Numeric texture properties editor and Apply — done                      | T3.0       |
| T3.6  | Clip characterization, visual direction feedback and guide — done       | T3.0       |
| T3.7  | Fly-mode Space/Ctrl vertical movement — done                            | T3.0       |
| T3.8  | Visible toolbar hotkey badges                                           | T3.3, T3.4 |
| T3.9  | Configurable whole-toolbar size 1×–3× — done                            | T3.8       |
| T3.10 | Final integration, documentation sweep and verification — done          | T3.1–T3.9  |

Rationale for the order:

- T3.1 lands first because selection hit correctness is foundational and affects the transform tools' tests.
- Rotate precedes Scale because it establishes the tool-mode plumbing/shared interaction shape with less new interaction surface; Scale then adds handles and the custom texture rule.
- Texture properties, Clip and Fly are independent and could be moved earlier if needed without harming the architecture.
- Hotkey badges wait until the Rotate/Scale buttons exist.
- Toolbar scaling follows badges so badges scale correctly from the start.

```mermaid
flowchart LR
  T30[T3.0 scope/docs] --> T31[T3.1 entity picking]
  T30 --> T32[T3.2 entity colors]
  T31 --> T33[T3.3 Rotate R]
  T33 --> T34[T3.4 Scale X]
  T30 --> T35[T3.5 texture properties]
  T30 --> T36[T3.6 Clip feedback]
  T30 --> T37[T3.7 fly up/down]
  T33 --> T38[T3.8 hotkey badges]
  T34 --> T38
  T38 --> T39[T3.9 toolbar scale]
  T31 --> T310[T3.10 final]
  T32 --> T310
  T34 --> T310
  T35 --> T310
  T36 --> T310
  T37 --> T310
  T39 --> T310
```

## 5. Detailed work packages

### T3.0 – Phase-3 scope and build-6 work order

**Goal:** make the repository documentation match the approved scope before code changes.

**Changes:**

- Commit the owner's Phase-3 TODO list in clarified form without losing Phase 4/5/99 additions.
- Create `docs/50-build6.md` from this plan.
- Add `docs/50-build6.md` to the documentation table in `AGENTS.md`.
- Update `docs/00-spec.md` decisions dated `28.11.2026`:
  - Rotate `R` and Scale `X` are first-class tool modes;
  - rotate uses 15° snapping with Alt as temporary override;
  - scale uses anchored bbox handles;
  - scaling has the owner-approved inverse texture-lock exception;
  - texture-property Apply copies the full five-value property set;
  - red is reserved for selection and entity-definition colors are sanitized only for display;
  - entity hit volumes must match visible representations and 3D overlap cycling is required;
  - toolbar size is persisted as a 1×–3× whole-toolbar scale;
  - fly mode uses Space/Ctrl for vertical movement;
  - Clip keeps its click-click/Tab/Enter model but gains directional and explanatory feedback.

**Tests:** documentation-only; run formatting/checks if required.

**Done when:** the scope is unambiguous and implementation can proceed package by package without further product decisions.

---

### T3.1 – Entity visible hit volumes and 2D/3D selection reachability

**TODO item:** entities should always be selectable; `info_player_start` intermittently could not be selected when brushes were present.

**Current state:**

- `SelectTool` scans point entities, but uses `ENTITY_PICK_HALF = 8` everywhere.
- The renderer's fallback entity representation also uses a fixed ±8 cube even though entity definitions carry bounding boxes and md2 wireframes carry bounds.
- `boundsOf` and marquee selection use the same fixed ±8 box.
- In 2D, if any brush edge is near the click, entity candidates are omitted entirely.
- In 3D, `pendingCycle` is explicitly disabled, so repeated plain clicks do not advance through overlapping brush/entity hits once one is selected.

**Design:**

1. Introduce one application-level entity visual-bounds helper:
   - loaded md2 wireframe bounds first;
   - otherwise the entity definition bbox for point entities;
   - otherwise the symmetric ±8 fallback.
2. Return bounds in entity-local coordinates and add the origin at the use site. Brush entities are excluded because they are represented by child brushes.
3. Inject the helper into:
   - the renderer/geometry cache, replacing the fixed fallback box and aligning visual representation with hit volume;
   - `SelectTool`, for 2D and 3D hit tests;
   - selection-bounds/framing and marquee selection.
4. Keep renderer layering clean: `render/` receives a callback and does not import `app/`.
5. In 2D, preserve brush edge-first behavior but include entity candidates after edge candidates instead of dropping them. Interior ordering remains closest-first.
6. Enable the existing deferred repeated-click cycle in 3D as well as 2D. A drag must still keep the initially selected object.
7. Use correct asymmetric bbox depth for 2D closeness rather than assuming a symmetric ±8 cube.

**Tests written first:**

- Unit: a synthetic entity definition bbox larger than ±8 is clickable at a point inside the visible bbox but outside ±8, in both 2D and 3D.
- Unit: md2 bounds win over definition bbox; missing model/definition falls back to ±8.
- Unit: repeated 3D clicks cycle brush → entity → brush when both are hit, while a drag still moves the initially selected object.
- Unit: in 2D an entity overlapping a brush edge remains reachable by repeated clicks.
- Unit: selection bounds/framing and marquee selection use definition bbox bounds.
- Regression: `info_player_start` `(-16 -16 -24)..(16 16 32)` is clickable at x/y positions outside the old ±8 box.
- E2E: load a small map with `info_player_start` overlapping a brush; repeated clicks in Top reach the entity, and dragging rewrites `origin` undoably.

**Docs:** spec entity-picking paragraph as a bug-fix clarification, manual entity selection/display text, build-6 status.

**Done when:** visible point-entity representations are reliably clickable, overlap cycling cannot strand an entity in 2D or 3D, and existing brush-first brush-entity behavior remains unchanged.

---

### T3.2 – Non-red entity display colors

**TODO item:** no object in the scene should be red; red is reserved for selection.

**Design:**

- Add a small app-level display-color sanitizer (no change to QUAKED parsing or stored definitions).
- Convert rgb 0..1 to HSL. If saturation ≥ 0.2 and hue is red (`h ≤ 30°` or `h ≥ 330°`), rotate hue by +150° and convert back. Preserve saturation/lightness.
- Wire the renderer's `entityColorOf` callback through this sanitizer in `main.ts` or an app helper.
- Do not alter `vp-select`; selected entities still use the selection color.
- Do not change error/warning UI colors; this requirement is about scene objects.
- Mod definitions get the same treatment because the callback reads merged definitions.

**Tests written first:**

- Unit: pure red `(1,0,0)` becomes non-red with hue in the green/cyan range.
- Unit: red-orange and magenta-red are remapped out of the red hue range.
- Unit: yellow, green, blue, white, gray and black remain unchanged.
- Unit: low-saturation neutrals remain unchanged.
- Unit/integration: `info_player_start`'s displayed color is no longer red while its parsed definition remains `(1 0 0)`.
- Visual/e2e: place or load `info_player_start` unselected and verify through the render/test hook or screenshot that its lines are not red; selecting it still turns red.

**Docs:** spec decision, manual entity display, design-system viewport color wording if it implies entities use raw definition colors.

**Done when:** no unselected point entity is displayed in a red-like definition color, while selection feedback remains red and deterministic non-red class colors are preserved.

---

### T3.3 – Dedicated Rotate tool (`R`)

**TODO item:** add a rotate tool in the toolbar that rotates selected brushes.

**Design:**

- Extend the tool mode union, metadata, toolbar union/icons and shortcut map:
  - id `rotate`;
  - name `Rotate`;
  - shortcut `R`;
  - Lucide rotate icon;
  - tool overlay picks it up through the single `TOOL_INFO` table.
- Reuse the existing selection/picking and transform machinery rather than duplicating hit logic. Prefer making the existing `SelectTool` interaction configurable (`select`, `rotate`, later `scale`) over cloning it.
- In Rotate mode:
  - clicking still uses normal selection semantics so the user can choose what to rotate;
  - dragging a selected hit in an orthographic view rotates immediately without requiring Ctrl;
  - box selection on empty space remains available;
  - 3D clicks may select, but 3D does not start a rotate drag.
- Rotate about the selection center in the active view plane.
- Accumulate raw drag angle and apply the delta to the snapped absolute angle. Snap step is 15°. Alt disables snapping for that event, matching Qoole's temporary-override behavior.
- One drag remains one merged undo step.
- Move/rotate Texture lock behavior remains the existing one: lock ON uses texture-lock solving.
- Share this corrected rotation path with the Select tool's existing Ctrl+drag gesture where practical.
- Rotation transforms point-entity origins as positions only; no entity `angle` editing.

**Tests written first:**

- Unit shortcut mapping: plain `r` selects Rotate; fly mode still owns keys only through the existing pointer-lock path.
- Unit: a small drag producing about 20° applies 15°, not 20°; accumulated movement reaches exact snapped totals without per-step drift.
- Unit: Alt produces free angular movement.
- Unit: rotation pivots around selection center, merges into one undo step, rotates mixed brush/entity selection origins, and rejects invalid geometry without a partial commit.
- Unit: texture lock ON still solves face texture parameters on rotation.
- E2E: draw a box, press `R` or click Rotate, drag in Top, verify plane points/selection bounds changed by the expected snapped rotation and undo restores exact original geometry.
- E2E/toolbar smoke: Rotate button exists with accessible name `Rotate (R)` and pressed state follows the active tool.

**Docs:** spec tool table/shortcut map, manual tool list and Rotate workflow, Toolbar design-system component if the tool list changes.

**Done when:** Rotate is visible in the toolbar, reachable by `R`, rotates selected brushes/entities predictably in orthographic views with Qoole-like snapping, and the old Ctrl+drag path does not diverge.

---

### T3.4 – Dedicated Scale tool (`X`) with bbox handles and texture scaling

**TODO item:** add a scale tool in the toolbar; textures should scale down/up with scaled brushes as clarified.

**Design:**

- Add tool mode/id `scale`, shortcut `X`, toolbar button and Lucide scale/scaling icon.
- In Scale mode:
  - normal click/box selection still selects objects;
  - dragging does not move the selection;
  - manipulation starts only from bounding-box handles in orthographic views;
  - 3D may select but does not scale.
- Show bounding-box manipulation handles using the existing screen-space handle-dot rendering path. Reuse the persisted handle size. Handles may appear in 3D as part of the shared overlay, but interaction is orthographic-only, consistent with vertex/edge/face handles.
- Handle semantics:
  - corners control the two axes of the active orthographic plane;
  - edge centers control one axis;
  - anchor is the opposite corner/edge of the current selection bounds;
  - target positions snap to the grid;
  - prevent crossing the anchor or collapsing below one grid step;
  - avoid cumulative floating-point error by computing targets from original drag state, as the existing corner scaling already does.
- Scaling uses one merged undo step per drag.
- Selected point entities scale their origin positions only; their helper/model sizes do not scale.
- Texture behavior per owner decision:
  - global Texture lock ON → plain geometry transform, texture parameters unchanged;
  - global Texture lock OFF → proportional texture scaling solved with the texture-lock math so texture follows the deformation;
  - quantization approximation warning uses the existing warning path but wording should distinguish texture scaling if practical.
- Apply the same scale-texture behavior to the compatibility corner gesture in Select and typed resize commands where they use scaling, so different scale entry points do not diverge.

**Tests written first:**

- Unit: corner drag scales both in-plane axes around the opposite corner; edge drag scales one axis around the opposite edge.
- Unit: snapped target positions and minimum one-grid extent; no zero/negative scale.
- Unit: one drag/one undo step; invalid geometry produces no partial patch.
- Unit: mixed brush/entity selection transforms entity origins but not entity keys other than `origin`.
- Unit texture matrix for a 64→32 scale with initial scale 1:
  - lock ON leaves scale at 1;
  - lock OFF produces approximately 0.5 on axis-aligned faces;
  - non-uniform scale behaves according to the inverse-transpose solve and stays within the documented error or warns.
- Regression: the Select-tool corner gesture and typed resize use the same texture behavior.
- E2E: press `X`, drag a visible bbox handle in Top, verify bounds, grid snapping, texture scale and undo/redo through project text.
- E2E/toolbar smoke: Scale button exists with accessible name `Scale (X)` and pressed state follows the active tool.

**Docs:** spec transform/texture-lock sections and shortcut map, manual Scale workflow and texture-lock explanation, design-system handle wording if scale handles join the handle family.

**Done when:** Scale is a discoverable toolbar tool with visible anchored handles, correct grid/undo behavior, and the exact owner-approved texture scaling matrix.

---

### T3.5 – Numeric texture properties editor and Apply

**TODO items:** texture tool lacks a scale option; there is no way to apply rotation/scale/other texture properties to selected brushes/faces/groups.

**Design:**

- Add an app/core helper for absolute texture-property editing:
  - input: X offset, Y offset, rotation, X scale, Y scale;
  - offsets and rotation are rounded to integers;
  - scales must be finite and non-zero;
  - writes all five properties to every target face while preserving texture name and surface attributes.
- Add a read helper for the source values of the active/first target face. Use a stable deterministic target ordering. If a focused texture face exists, prefer it; otherwise use the first target face.
- Properties panel gains a **Texture properties** section when target faces exist:
  - five numeric inputs;
  - steps inspired by Qoole: offsets 4, rotation 15, scale 0.25, while direct typed values remain accepted within validation;
  - explicit **Apply texture properties** button;
  - disabled or hidden state when there is no valid target;
  - invalid scale/number feedback without writing partial data.
- Draft behavior is explicit: changing inputs does not edit the document until Apply. Selection/document/target changes refresh or invalidate the draft deterministically so stale values are not applied accidentally.
- Apply is one undoable command named clearly, for example `Apply Texture Properties`.
- Existing arrow-key shift/rotate, Fit, Justify and Reset remain unchanged.

**Tests written first:**

- Unit patch helper writes all five values exactly and leaves name/flags/contents/value untouched.
- Unit: offsets/rotation quantize to integers; zero/NaN/infinite scale is rejected.
- Unit target expansion:
  - picked faces only;
  - whole brush → all faces;
  - group → all descendant brush faces;
  - brush entity → all child brush faces;
  - mixed selection does not duplicate faces.
- Unit: Apply is one undo step and undo restores exact prior per-face values.
- Round-trip: fractional scales survive `.map` write/read within documented formatting rules; integer offsets/rotation match qbsp3 truncation expectations.
- E2E: select a face or brush, edit X/Y scale plus rotation in Properties, click Apply, verify project JSON/map data and undo.
- E2E: select a group and verify all descendant brush faces receive the values.

**Docs:** manual texture section, spec texture tools, design-system Properties/ObjectPreview documentation if the panel structure changes, tool hint description if useful.

**Done when:** X/Y texture scale is visible and editable, and one explicit Apply operation can copy the complete texture-property set to every intended face target.

---

### T3.6 – Clip characterization, visual direction feedback and guide

**TODO item:** analyze the Clip tool; the owner does not know what it does or whether it works.

**Analysis already established during planning:**

- The tool exists and basically works.
- Two grid-snapped clicks in one orthographic view define a plane with the view depth axis.
- `Tab` cycles front/back/both; `Enter` applies; `Escape` cancels.
- Existing e2e proves one default clipping path and undo.
- The UX is opaque because the preview does not show which side is kept, and there is no persistent state/instruction display.

**Design:**

1. Add characterization tests before changing behavior:
   - front keeps the expected half;
   - back keeps the opposite half;
   - both creates two brushes where the plane cuts through;
   - Escape cancels without a document edit;
   - a plane missing the brush or producing no change does not create corrupt geometry;
   - invalid/degenerate point pairs do nothing.
2. Fix defects discovered by those tests in the same commit.
3. Extend the preview after the plane is defined:
   - line segment remains;
   - arrow at/around the midpoint points toward the positive/kept side;
   - back reverses the arrow;
   - both draws a double-headed pair.
4. Add a compact persistent clip guide in the viewport area while Clip is active:
   - idle: “Click the first plane point.”
   - first point placed: “Click the second plane point.”
   - plane defined/front: “Enter keeps the arrow side · Tab switches · Esc cancels.”
   - back: “Enter keeps the opposite side · Tab switches · Esc cancels.”
   - both: “Enter splits into both sides · Tab switches · Esc cancels.”
5. Keep the guide visually subordinate to the transient ToolHint and non-blocking (`pointer-events: none`).
6. Keep internal plane orientation consistent; user-facing text uses arrow/opposite language rather than relying on front/back alone.

**Tests written first:**

- Unit preview geometry includes an arrow after the second point and reverses/doubles with `Tab`.
- Unit status/state transitions produce the expected guide strings or state enum.
- Core/app clipping tests listed above.
- E2E: use Tab and Enter to clip the opposite half; verify geometry.
- E2E: both-mode creates two brushes and undo restores one.
- E2E/UI: guide text changes across first click, second click and Tab; arrows are covered at least by unit geometry and screenshot review.

**Docs:** manual Clip section with arrow/guide behavior, spec Clip row/decision, design-system documentation for the persistent guide if it becomes a new component, updated screenshot if baselines include Clip.

**Done when:** the user can see what Clip will do before pressing Enter, the workflow explains itself in the viewport, and characterization tests prove the existing operation or any corrected behavior.

---

### T3.7 – Fly-mode Space/Ctrl vertical movement

**TODO item:** in 3D fly mode, Space moves up and Ctrl moves down.

**Design:**

- Extend the fly-key mapping to recognize:
  - `' '` (Space) → up;
  - `'Control'` → down.
- Keep keys as event-key strings or canonicalize carefully so `keyup` removes exactly what `keydown` added. Note that current `keyup` lowercases keys; normalize consistently.
- `movePerspective` adds world-space +Z for up and −Z for down, independent of camera pitch.
- Include vertical components in diagonal normalization together with forward/right movement.
- Prevent Space page scrolling while fly mode owns it. Ctrl is only a fly key in pointer-lock mode; normal shortcuts remain unchanged outside it.
- Continue clearing held keys on blur/pointer-lock loss.

**Tests written first:**

- Unit `flyKey`: Space and Control map only when pointer-locked; unrelated keys still return null.
- Unit `movePerspective`: up/down move exactly ±Z at speed × time; combined forward+up is normalized; zero delta does not allocate/change state.
- Unit/EditorShell-level shortcut regression if practical: outside pointer lock Space still maps to frame-selection.
- E2E only if pointer lock can be automated reliably in Chromium; otherwise document manual verification and rely on unit coverage plus the existing fly-mode smoke path.

**Docs:** spec 3D view/keyboard map and manual fly-mode controls.

**Done when:** holding Space/Ctrl in fly mode continuously moves the camera vertically without breaking WASD or outside-fly shortcuts.

---

### T3.8 – Visible toolbar hotkey badges

**TODO item:** toolbar should visibly contain hotkeys as small colored labels.

**Design:**

- Add a reusable toolbar shortcut badge element/component:
  - small mono key cap;
  - accent-colored border/text/background treatment;
  - never red;
  - readable in pressed/unpressed/disabled states;
  - `aria-hidden` when the accessible button name already contains the shortcut, so screen readers do not hear it twice.
- Badge every tool-mode button: `S B E C R X V F T` (V remains the shared vertex/edge key).
- Badge direct toolbar commands with established shortcuts where practical: Save `Ctrl+S`, Undo `Ctrl+Z`, Redo `Ctrl+Shift+Z`. Do not invent badges for controls without shortcuts.
- Keep full names/shortcuts in tooltips and accessible names as today.
- Update the toolbar design-system spec and preview; document overflow behavior if badges widen controls.

**Tests written first:**

- UI/e2e smoke: tool buttons display visible key labels matching the single metadata table.
- Regression: activating a tool still shows pressed state and does not alter accessible names unexpectedly.
- Screenshot baseline review for dark/light themes and pressed/disabled states.
- Unit metadata consistency: every toolbar tool has a non-empty shortcut.

**Docs:** design-system Toolbar README/preview, manual toolbar overview, spec toolbar/shortcut wording.

**Done when:** keyboard shortcuts are visible on the toolbar itself rather than only in tooltips/menus, with no red coloring and no accessibility regression.

---

### T3.9 – Configurable whole-toolbar size 1×–3×

**TODO item:** toolbar size is configurable; current size is minimum/default and 3× maximum.

**Design:**

- Add `toolbarScale` to persisted settings:
  - number in `[1,3]`, default `1`;
  - corrupt/out-of-range stored values fall back to `1`;
  - unknown-setting round-trip behavior remains unchanged.
- Settings → General gets a slider or numeric paired control labelled **Toolbar size** with percent output (`100%`–`300%`). A practical step is 0.1/10%; exact continuous behavior can follow existing settings-control patterns.
- Editor shell applies the scale immediately and persists it through the existing debounced settings path.
- Scale the whole toolbar locally:
  - row height: 34px × scale;
  - control height/min-width: 26px × scale;
  - icons: 16px × scale;
  - hotkey badges, text, gaps, padding, separators, primitive controls, grid control, version text and Compile button proportionally.
- The layout grid's toolbar row must use the scaled height so the views are never overlapped.
- At 1× the computed current layout must remain unchanged.
- Use `overflow-x: auto` or equivalent within the toolbar at large scales/narrow widths so controls remain reachable rather than clipping. Menus must still position correctly.
- Avoid global token mutation: use toolbar-scoped CSS variables/calculations so other panels keep their normal control sizes.

**Tests written first:**

- Unit settings parsing: default 1, valid values survive, out-of-range/corrupt values reset, unknown keys still survive.
- E2E: changing the setting updates actual toolbar height (34px at 1×, approximately 68px at 2×, 102px at 3× times any exact border conventions) and persists across reload/autosave of settings.
- E2E/layout regression: viewport canvas starts below the toolbar at all tested scales and no overlap occurs.
- Screenshot review at 1×/2×/3× in dark and light themes.

**Docs:** spec Settings/toolbar decision, manual Settings and toolbar overview, design-system Toolbar documentation/token usage.

**Done when:** toolbar scaling is immediate, persisted, exactly 1× by default, scales the complete toolbar up to 3×, and does not disturb the rest of the UI.

---

### T3.10 – Final integration, documentation and verification

**Goal:** finish the branch as a coherent PR rather than a pile of commits.

**Changes:**

- Mark completed TODO Phase-3 checkboxes accurately.
- Complete `docs/50-build6.md` implementation notes/status for every package.
- Sweep docs for stale contradictions:
  - tool table and shortcut map include `R`/`X`;
  - manual toolbar tool list includes Rotate/Scale and badges;
  - texture lock/scaling exception is consistent everywhere;
  - entity display/selection text matches implementation;
  - Clip guide/arrows match final wording;
  - fly keys are documented.
- Review screenshots/baselines for intentional UI changes only.
- Inspect every commit diff for scope creep and commit-message accuracy.
- Confirm no TODO Phase 4/5 items were accidentally implemented.

**Done when:** the verification matrix below passes and the PR can be opened without known contradictions.

## 6. Cross-cutting implementation notes

### Tool interaction architecture

Do not clone `SelectTool` three times. The lowest-risk path appears to be making its interaction behavior configurable because Rotate and Scale share selection, scope, group-pick, hit resolution and document/BVH synchronization with Select. If a cleaner extraction emerges during implementation, keep it inside T3.3/T3.4 and preserve behavior tests.

### Entity visual bounds layering

`render/` must not import `app/` or entity-definition knowledge directly. Inject callbacks from `main.ts`/`EditorApp` exactly as the current color/wireframe callbacks do. The same app helper should feed picking so visuals and hit volumes cannot drift again.

### Handle rendering

Scale handles can reuse the existing handle-dot rendering pipeline and `handleSize` setting. If projecting full 3D bbox handles creates duplicate/misleading dots in individual orthographic views, implement a small view-visibility/filter representation rather than accepting incorrect hit targets. Do not compromise hit correctness for visual simplicity.

### Quantization and undo

- Texture offsets/rotation remain integer-producing in editor operations.
- Scale values are floats and round-trip according to `.map` rules.
- Long drags must merge into one undo step exactly as move currently does.
- Invalid transforms must not partially modify some brushes when one brush fails; preserve or improve the current transactional behavior consciously.

### Red reservation

Do not broaden this into a redesign of every orange/error/warning color. The requirement is scene objects/entity display. Selection remains red, face highlight remains yellow, invalid-edit preview remains orange.

## 7. Verification matrix before the PR

Run and record results in the final commit/PR notes:

1. `pnpm check` (format, lint, typecheck, unit tests, production build).
2. `pnpm e2e` in Chromium for the full suite.
3. Firefox and WebKit runs for the affected UI/input surface where the existing project practice requires them; do not parallel-overload Firefox on WSL.
4. Kill stale `vite preview` processes before e2e, per prior operational notes.
5. Screenshot-baseline review for deliberate toolbar/properties/clip/entity-color changes; accept only intentional diffs.
6. Existing compile/WASM integration tests that are part of the normal suite; no compiler changes are expected, so no `pnpm build:tools` rerun is needed.
7. Manual smoke in Chromium if pointer lock cannot be automated for fly-mode vertical movement.
8. Optional targeted picking benchmark only if entity scanning measurably enters hot picking paths; entity counts are normally small, and linear scans were already accepted in T2.2 design.

## 8. PR/commit shape target

Expected commit sequence (messages can be refined to repository style):

1. `docs(plan): define the phase-3 editor work order (T3.0)`
2. `fix(app): align entity picking with visible bounds (T3.1)`
3. `fix(render): reserve red for selection in entity colors (T3.2)`
4. `feat(app): add the rotate tool (T3.3)`
5. `feat(app): add the scale tool (T3.4)`
6. `feat(app): add texture property editing and apply (T3.5)`
7. `feat(app): explain and visualize clip direction (T3.6)`
8. `feat(ui): add vertical fly controls (T3.7)`
9. `feat(ui): show toolbar hotkey badges (T3.8)`
10. `feat(ui): make toolbar size configurable (T3.9)`
11. `docs(plan): verify and close build 6 (T3.10)`

Each implementation commit contains its own tests and documentation updates. The sequence may change slightly if a blocking implementation detail is discovered, but the one-feature-per-commit and no-squash constraints remain fixed.
