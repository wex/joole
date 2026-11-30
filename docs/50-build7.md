# Megaplan: Joole Phase 3.5 / build 7

**Status:** in progress on the `phase-3-5` branch.  
**Base:** clean `main` at `a2863c4` plus the owner's uncommitted `TODO.md` Phase-3.5 edit.  
**Branch:** `phase-3-5`.  
**Integration:** one PR, merged without squashing so each feature commit remains visible.  
**Version:** no version bump in this branch.  
**Work-order file:** `docs/50-build7.md`.  
**Commit prefix/package numbering:** `T35.<n>`.

## 1. Confirmed scope and product decisions

The owner clarified the Phase-3.5 scope as follows.

### Dropped item

- **Ctrl+Y redo already works.** The owner verified the report obsolete: `Ctrl+Y` has been wired as a redo shortcut since phase 2 alongside `Ctrl+Shift+Z`, and an automated test confirmed undo 1→0 / redo 0→1. The item is dropped with no code change.

### Scale-mode dots lag

- The T15.3 no-lag pattern is the normative fix: during a drag, dots and handles are computed from the drag-preview state, not the unchanged document, and handles refresh after every document/selection/tool event.
- The Scale tool's bounding-box handles emit from the document's selection bounds, so they stay at the original geometry while the preview scales — the same bug class T15.3 fixed for vertex dots.
- Characterize first which dots lag and when (during drag, at commit, after undo/redo); fix following the established pattern.

### Texture properties auto-apply

- The numeric texture-property editor applies **live per keystroke** (owner decision). Every `input` event whose value parses validly applies immediately with live visual feedback.
- Invalid intermediate states while typing (`-`, empty input, a `0` scale typed on the way to `0.5`) simply do not apply — no error spam.
- Undo coalescing uses the existing `CommandBus` `mergeKey` mechanism: continuous editing of one field collapses into a single undo step; switching fields starts a new step.
- Each apply still copies the complete five-value property set (X/Y offset, rotation, X/Y scale) to every target face — the T3.5 semantics are unchanged. Texture name, surface flags, contents and value remain untouched.
- The explicit **Apply button is removed**; the panel indicates that changes apply immediately.

### Face stepping

- When a single face is selected/focused, texture-mode face stepping cycles **face-to-face forever**: with a 6-face brush, previous from face 1 goes to face 6 and next from face 6 goes to face 1.
- The current cycle mathematically wraps but includes the whole-brush position, so stepping stops at the brush between faces — that mid-cycle brush stop is removed.
- When the whole brush or nothing is focused, stepping enters the face cycle at the first/last face as today; the brush-wide focus remains reachable by clicking the brush.
- Tab and the ◀ ▶ buttons share `stepTextureFocus` and therefore share the fixed behavior.

### Texture preview

- The Properties texture preview is currently full panel width and too large. It becomes a fixed small size and gains a **show/hide toggle**, persisted in settings across sessions.
- The setting round-trips through `main.ts` initial settings like every other persisted value (T3.9 lesson).

### `.qle` import

- **Import only** (owner decision). No export.
- The object tree becomes nested Joole groups; object transforms (Position, Euler Orientation, Scale) compose down the tree and are **baked into world geometry** because Joole has no local transforms by architecture.
- `Office.qle` (`ext/examples/`) is Quake-1-flavored content; texture names and parameters import as-is — wal resolution is the user's data concern, not an import error.
- Open format questions (texture scale `0.00` semantics, Euler rotation order/axes, comment tolerance) are verified against the Qoole source in `ext/qoole/` during implementation and recorded in the spec with a date.

## 2. Explicitly out of scope

- `.qle` export.
- Phase 4 entity semantics, entity clipboard operations, Action Quake 2 dynamic entities.
- Phase 5 items, including playtest renderer leak artifacts.
- Changing undo/redo shortcut wiring (the Ctrl+Y item is dropped).
- A version bump/release decision.

## 3. Branch and process

1. Preserve the owner's current `TODO.md` edit. Create `phase-3-5` from clean `main`.
2. **Commit 0 / T35.0** is documentation-only: clarified checkable Phase-3.5 TODO entries, `docs/50-build7.md`, the `AGENTS.md` documentation-table row, and the owner-approved decisions in `docs/00-spec.md` dated `29.11.2026`.
3. Every following commit is one feature/fix (`T35.<n>`), with tests in the same commit.
4. Follow test-first for `core/` and `app/`: write failing tests before implementation. UI/render changes get focused unit or e2e coverage where practical.
5. Update documentation in the same commit as behavior: spec for normative behavior, manual for user-facing workflows, and `docs/50-build7.md` status.
6. Do not squash the PR.
7. Before opening the PR, run the full verification matrix in section 7.

## 4. Work-package order

| WP    | Commit feature                                                 | Depends on  |
| ----- | -------------------------------------------------------------- | ----------- |
| T35.0 | Phase-3.5 scope and build-7 work order                         | –           |
| T35.1 | Scale-mode dots lag fix — done                                 | T35.0       |
| T35.2 | Texture properties auto-apply live per keystroke — done        | T35.0       |
| T35.3 | Face-to-face stepping wrap — done                              | T35.0       |
| T35.4 | Texture preview size and persisted toggle — done               | T35.0       |
| T35.5 | `.qle` import — done                                           | T35.0       |
| T35.6 | Final integration, documentation sweep and verification — done | T35.1–T35.5 |

Rationale: the small fixes are independent and land first for quick verification; `.qle` is the largest and most research-dependent, so it comes last before the final sweep.

```mermaid
flowchart LR
  T350[T35.0 scope/docs] --> T351[T35.1 scale dots lag]
  T350 --> T352[T35.2 auto-apply]
  T350 --> T353[T35.3 face stepping]
  T350 --> T354[T35.4 preview toggle]
  T350 --> T355[T35.5 .qle import]
  T351 --> T356[T35.6 final]
  T352 --> T356
  T353 --> T356
  T354 --> T356
  T355 --> T356
```

## 5. Detailed work packages

### T35.0 – Phase-3.5 scope and build-7 work order

**Goal:** make the repository documentation match the approved scope before code changes.

**Changes:**

- Commit the owner's Phase-3.5 TODO list in clarified checkable form without losing the Phase 4/5/99 edits; the Ctrl+Y redo item is dropped with a note.
- Create `docs/50-build7.md` from this plan.
- Add `docs/50-build7.md` to the documentation table in `AGENTS.md`.
- Update `docs/00-spec.md` decisions dated `29.11.2026` with the scope decisions in section 1.

**Done when:** the scope is unambiguous and implementation can proceed package by package without further product decisions.

---

### T35.1 – Scale-mode dots lag

**TODO item:** the bug where dots lag behind (fixed in phase 1.5) is back in scaling mode.

**Design:**

- Write failing characterization tests first, mirroring T15.3: during a scale drag, emitted handle positions reflect the drag-preview bounds — the dragged handle tracks the snapped cursor target, anchored handles stay at the original positions; after commit and after undo/redo, handles match the document exactly with no one-step lag.
- Check the same class in the Select-tool compatibility corner-drag and in rotate mode; fix whatever exhibits the lag, note the rest in the commit message.
- Implementation expectation: the scale drag branch emits `handles` recomputed from the in-progress drag state rather than the document; `EditorApp.handleDots()` and the shell refresh from T15.3 already exist — verify they fire for scale.
- E2E: drag a scale handle and assert handle positions mid-drag and after undo.

**Done when:** handles track the drag state continuously and no characterization test or E2E test shows a lag step.

---

### T35.2 – Texture properties auto-apply

**TODO item:** changing the texture dimensions (offsets, rotation, scale) should auto-apply changes.

**Design:**

- The numeric inputs apply on every `input` event whose value parses validly: finite numbers, non-zero scales. Invalid intermediates do not apply and produce no error output.
- Each apply writes the complete five-value property set to all target faces (T3.5 semantics unchanged) as a command whose `mergeKey` incorporates the field and the target set, so continuous editing of one field collapses to a single undo step; switching fields starts a new step. Alternating edits produce alternating steps — documented behavior.
- The Apply button is removed; the panel shows a hint that changes apply immediately.
- Careful with focus: applying must not steal focus or reset the caret in the field being edited (Solid re-render behavior — verify, since the inputs' values derive from the document).
- Unit tests: keystroke sequences produce the expected document states and the expected number of undo steps (continuous typing in one field = one undo step). E2E: type into a field, the document updates without any further action; one undo restores the original.

**Done when:** the Apply button is gone, edits apply live with correct undo coalescing, and the manual describes the immediate-apply workflow.

---

### T35.3 – Face-to-face stepping wrap

**TODO item:** with a single face selected, changing faces in Texture mode should continue forever (6 faces: previous from 1 → 6, next from 6 → 1).

**Design:**

- When the step starts from a single-face focus, the whole-brush position is skipped in both directions.
- When nothing or the whole brush is focused, stepping enters the face cycle at the first/last face as today.
- The whole-brush focus remains reachable by clicking the brush itself.
- Update the manual's T15.6-era stepping description.
- Unit tests on `stepTextureFocus` for all entry points and both directions; E2E not strictly required if unit coverage is complete.

**Done when:** face-to-face cycling never stops at the brush mid-cycle and all step entries behave as specified.

---

### T35.4 – Texture preview size and persisted toggle

**TODO item:** the texture preview in Properties is too big — it should be smaller and togglable (show/hide), and the toggle should be remembered.

**Design:**

- Fixed small preview (64×64 CSS px) instead of full panel width.
- A show/hide toggle on the texture preview's section; state persisted in settings as a validated boolean, wired through `main.ts` initial settings like every other persisted value (T3.9 lesson: settings must round-trip).
- E2E: toggle hides the preview, reload keeps it hidden; toggle again shows it.

**Done when:** the preview is small, the toggle persists across reloads, and the manual/design-system docs mention it where relevant.

---

### T35.5 – `.qle` import

**TODO item:** Qoole's `.qle` format should be supported; example files are in `ext/examples/`.

**Format analysis first:** read the Qoole source in `ext/qoole/` for the exact grammar and record verified details with a date in the spec:

- the meaning of texture scale `0.00` values;
- the orientation Euler order and axes;
- whether brush texture axes follow Q1 or Q2 conventions;
- object-tree semantics: child lists possibly continued over several lines, leaf objects referencing `Brush: N` or `Entity: N`;
- comment and whitespace tolerance.

**Design:**

- `core/formats/qle.ts`: parser producing brushes, entities and the object tree; error-tolerant for comments/whitespace; returns a result type — never throws for foreseeable errors.
- Import conversion: compose object transforms down the tree (Position + Euler orientation + Scale) and bake them into world-space brush planes and entity origins/angles; the object tree becomes nested Joole groups; leaf objects without children or transform collapse cleanly.
- Texture names, offsets, rotations and scales import as-is.
- UI: the Open path accepts `.qle` alongside `.map` and `.joole.json`; the log reports brushes/entities/groups imported.
- Tests: unit tests of the parser and transform baking on a reduced fixture derived from `Office.qle` plus a synthetic transformed hierarchy (the full 44 KB example stays in `ext/` — check licence/size suitability before copying any of it into `tests/`); E2E import of a small fixture `.qle`.

**Out of scope:** export; Quake-1-specific entity semantics (entities import as generic key-values).

**Done when:** a `.qle` file opens into a correct world-space document with nested groups mirroring the object tree, verified against the fixture and the manual documents the support.

---

### T35.6 – Final integration, documentation sweep and verification

**Goal:** finish the branch as a coherent whole.

**Changes:**

- Tick the TODO.md Phase-3.5 entries (dropped item noted as dropped).
- Manual updates for every behavior change: auto-apply workflow, face cycling, preview toggle, `.qle` in the file-format documentation.
- Spec decisions complete and dated.
- Full `pnpm check` plus chromium E2E; regenerate browser snapshots if visuals intentionally changed.

**Done when:** everything is green, the docs match the implementation, and the branch is ready for one unsquashed PR.

## 6. Risks

- **Auto-apply focus/caret:** live application re-renders panel inputs whose values derive from the document. If Solid re-creates or resets the input, typing becomes unusable. Mitigation: verify the input keeps focus/caret in E2E; if not, keep the draft-in-input pattern with immediate application but no value feedback into the edited field.
- **`.qle` semantics:** the format is undocumented outside the Qoole source. Mitigation: the source in `ext/qoole/` is authoritative; uncertain details get characterized against `Office.qle` and recorded rather than guessed.
- **Undo coalescing edge cases:** alternating field edits produce interleaved undo steps. Accepted and documented — not worth a redesign.

## 7. Verification matrix before the PR

1. `pnpm check` fully green (format, lint, typecheck, unit tests, build).
2. Chromium E2E green; firefox/webkit verified where environment permits (full parallel runs are flaky in software rendering — CI is the authoritative gate).
3. Manual smoke: paint a brush, scale-drag with visible handle tracking, type texture offsets and watch them apply live, step faces in a full circle both directions, toggle the preview and reload, import `Office.qle` or a fixture.
