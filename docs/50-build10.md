# Build 10 work order — phase 3.9 UI fixes and the v2.0 release

**Status:** planned; T39.0 is complete and implementation has not started.  
**Base:** `main` at `3f0a6d8`, plus the owner's Phase-3.9 `TODO.md` edit.  
**Branch:** `phase-3-9` when implementation starts.  
**Integration:** one pull request; keep the work packages as small commits in the branch and merge according to the repository rules.  
**Version:** bump to `2.0.0` only in T39.4, after the fixes and documentation sweep.  
**Commit prefix/package numbering:** `T39.<n>`. The prefix is not `T3.9`, because `T3.9` already denotes the build-6 toolbar-scale package.

## 1. Scope and release decisions

### In scope

1. Fix the toolbar-scale layout bug: the scaled toolbar must participate in the shell layout instead of overlapping the UI below it.
2. Fix the yellow-highlight layering bug reported against selected entity geometry.
3. Sweep the user-facing and release documentation for the large amount of functionality shipped after v1.0.
4. Close the production-smoke coverage gap before launch: the smoke test comment claims compile-chain coverage, but the current test only checks boot and headers.
5. Prepare and execute the v2.0.0 release: version bump, release notes, verification, deployment, tag and GitHub release.

### Explicitly out of scope

- Phase 4 entity semantics, entity clipboard operations and Action Quake 2 dynamic entity sets.
- Phase 5 Reality items, including the separate playtest-renderer leak artifact investigation.
- New editor features or unrelated renderer/toolbar refactors.
- Repairing Cloudflare Workers Builds for non-`main` branches. That is still desirable, but it is an operational preview issue and not a v2.0.0 production blocker.
- A custom domain decision.
- Committing or downloading Quake 2 game data.

### Release interpretation

- v2.0.0 is the next release after v1.5.0 and covers TODO phases 2, 3, 3.5, 3.75, 3.8 and 3.9.
- `package.json` remains the version source of truth; the top bar already displays it through the existing vite injection.
- `RELEASES.md` currently stops at v1.0.0 even though `v1.5.0` is tagged. Backfill the v1.5.0 entry as a documentation correction, then write the v2.0.0 entry, so the release history is complete.
- Preferred launch order: merge the release PR → let Cloudflare deploy `main` → run the production smoke suite → only then tag `v2.0.0` and publish the GitHub release. If production verification fails, do not tag; roll back or roll forward first.

## 2. Work-package order

| WP    | Contents                                                           | Depends on |
| ----- | ------------------------------------------------------------------ | ---------- |
| T39.0 | Phase-3.9 scope and build-10 work order — done                     | –          |
| T39.1 | Toolbar-scale shell layout fix — done                              | T39.0      |
| T39.2 | Yellow-highlight layering fix — done                               | T39.0      |
| T39.3 | v2.0 documentation sweep and release-notes draft — done            | T39.1–2    |
| T39.4 | Version bump, production-smoke coverage and release-candidate gate | T39.3      |
| T39.5 | v2.0.0 launch and post-deployment verification                     | T39.4      |

```mermaid
flowchart LR
  T390[T39.0 scope/docs] --> T391[T39.1 toolbar layout]
  T390 --> T392[T39.2 highlight layering]
  T391 --> T393[T39.3 documentation]
  T392 --> T393
  T393 --> T394[T39.4 release candidate]
  T394 --> T395[T39.5 launch]
```

T39.1 and T39.2 are independent and may be implemented in either order. T39.3 comes after both because screenshots and behavioral text must describe the fixed UI. T39.4 is the last commit before review/merge; T39.5 happens on `main` after deployment.

## 3. Detailed work packages

### T39.0 – Phase-3.9 scope and build-10 work order — DONE

**Goal:** turn the owner's two-line Phase-3.9 TODO edit into an executable, bounded release plan.

**Changes:**

- Clarify the Phase-3.9 entries in `TODO.md` without dropping the owner's wording or intent.
- Create this work order.
- Add the work order to the documentation table in `AGENTS.md`.
- Record the phase-3.9/v2.0 scope decisions in `docs/00-spec.md` dated `01.12.2026`.

**Tests:** documentation-only; run Prettier over the touched markdown files.

**Done when:** the scope, ordering, release sequence and explicit exclusions are unambiguous.

---

### T39.1 – Toolbar-scale shell layout fix — DONE

**TODO item:** _Toolbar size does not rescale the UI - components below toolbar stay behind toolbar._

**Analysis and leads:**

- `src/ui/Toolbar.tsx` currently applies the setting as `style={{ zoom: props.scale }}` on the toolbar root.
- `src/ui/EditorShell.module.css` still lays out the shell as `grid-template-rows: var(--size-toolbar) minmax(0, 1fr)`. That row does not know about `toolbarScale`, so even where `zoom` visually scales the toolbar, the grid row remains the 1× height and the main UI can slide underneath it.
- The T3.9 design already required the layout grid's toolbar row to use the scaled height and horizontal overflow to scroll rather than clip. This is therefore a bug fix against existing approved behavior, not a new design decision.
- The compile menu and compile status use hard-coded `top: 40px`/`42px` positions in `EditorShell.module.css`. Check and fix their anchoring as part of the same bug; at 2×–3× they must not open inside or underneath the scaled toolbar.
- Do not mutate global design tokens: other panels must keep their normal control sizes. Prefer toolbar-scoped CSS variables/calculations so layout remains deterministic across browsers. If `zoom` remains part of the implementation, verify it in Chromium, Firefox and WebKit rather than assuming consistent layout semantics.

**Design constraints:**

- 1× remains pixel-identical to the current layout.
- The shell's first row, toolbar content height, controls, badges, text, icons and spacing all scale consistently through the full 1×–3× range.
- Horizontal overflow is scrollable and all controls remain reachable at 3× on a narrow window.
- File/Edit menus, the compile menu/status and tooltips are not clipped or anchored to stale 1× coordinates.
- The viewport/canvas starts below the actual scaled toolbar bottom in every theme and browser.
- The setting remains immediate and persisted.

**Tests written first:**

- Extend `tests/e2e/toolbarScale.spec.ts` beyond the implementation-detail assertion on `style.zoom`:
  - measure the toolbar's bounding-box height at 1×, 2× and 3×;
  - assert the main/viewport content top is at or below the toolbar bottom, with no overlap;
  - assert the compile menu opens below the scaled toolbar rather than at a hard-coded 1× offset;
  - assert horizontal scrolling keeps the rightmost controls reachable at 3× in a narrow viewport;
  - keep the existing persistence-across-reload coverage.
- Run the test in Chromium, Firefox and WebKit because this bug is layout-engine-dependent.
- Add or update screenshot coverage only if the visual baseline intentionally changes.

**Documentation:** update the manual and design-system toolbar notes only where the implementation-visible behavior changes. The normative spec already states the required behavior; amend it only if the implementation forces a real design change.

**Done when:** no component below the toolbar is overlapped at any supported scale, large toolbars remain usable through horizontal scrolling, and the cross-browser E2E regression passes.

---

### T39.2 – Yellow-highlight layering fix — DONE

**TODO item:** _When rendering yellow highlight for selected entities, the highlight is drawn behind the selection color (red)._

**Analysis and leads:**

- The documented yellow scene highlight is the texture tool's `vp-face` focus highlight. `docs/00-spec.md` says it must stand out from the red selected brush.
- Yellow can also be an entity definition/class colour. The first implementation step is therefore a reproduction matrix, not a guess:
  1. a texture-focused face on a selected ordinary brush (existing control case);
  2. a texture-focused face on geometry belonging to a selected brush entity;
  3. a selected point entity whose definition colour is yellow.
- Cases 1–2 are covered by the existing face-highlight rule: yellow must win where it overlaps the red selection outline. If case 3 is the owner-visible report, it conflicts with the 28.11.2026 rule that selected entities use `vp-select` red; do not change that rule silently — either confirm that the report is really about `vp-face`, or record a new dated spec decision before implementing different class-color behavior.
- `GeometryCache.setFaceHighlight` currently writes face-outline segments into the shared `lines` `GpuStore` under `__overlayFaces` and marks them with `STATE_FACE`. They ride the same selected-line pass as the red selection. Their relative order depends on buffer allocation/update order, so the yellow overlay can lose even though the shader gives it the right color.
- A robust fix needs deterministic ordering: for example a dedicated face-highlight line store/draw after the ordinary selected-line pass, or an explicit third pass. Preserve depth behavior in the textured 3D view and the existing 0.05-unit lift. If the renderer contract changes, update the spec's _Texture-tool face highlight_ decision in the same commit.

**Tests written first:**

- Reproduce the owner-visible case in a focused E2E or renderer-harness test before changing the renderer.
- Pixel/sample assertions must cover overlap ordering in:
  - orthographic views;
  - the wireframe 3D mode;
  - the textured 3D mode;
  - selected entity geometry, once the reproduction matrix identifies the exact entity case.
- Regression controls: unselected entity class colours remain unchanged, ordinary selected brushes remain red, and the translucent 3D face fill remains yellow.
- Review affected screenshot baselines manually; recapture only intentional visual changes and state the reason in the commit message.

**Documentation:** update the spec and manual only if the reproduction reveals a semantic change beyond repairing the documented yellow-face ordering.

**Done when:** the yellow highlight has deterministic topmost ordering over red selection outlines wherever the approved highlight semantics say it should win, in every view and render mode.

---

### T39.3 – v2.0 documentation sweep and release-notes draft — DONE

**Goal:** make the public documentation match the product being released.

**Known stale documentation to fix:**

- `manual/README.md` still says view picking selects brushes but not point entities, and that point entities cannot be dragged. That predates the Phase-2/3 entity selection and movement work.
- `manual/README.md` still lists Save, Undo and Redo toolbar icons as disabled placeholders, although they were wired in Phase 2.
- `RELEASES.md` has no v1.5.0 entry even though `v1.5.0` is tagged.
- Re-check the rest of the manual's _Current UI gaps_ section rather than assuming every remaining line is still true.

**Changes:**

- Audit `manual/README.md` against phases 2, 3, 3.5, 3.75, 3.8 and 3.9. Remove stale limitations, correct shortcuts/panel behavior, and retake screenshots only where the fixed UI intentionally changed.
- Audit `README.md`, `docs/00-spec.md`, `docs/10-stack.md` and `AGENTS.md` for release-relevant contradictions. Do not rewrite stable architecture documentation just because it is old. Make `RELEASES.md` discoverable from the README if that link is still absent.
- Backfill a concise v1.5.0 entry in `RELEASES.md` from builds 2–4 (`T1`, `T15`, `T16`).
- Draft the v2.0.0 entry in `RELEASES.md`, organized for users rather than by implementation package. Cover at least:
  - entity selection/movement and complete entity properties;
  - Rotate/Scale tools and texture-property editing;
  - layouts, settings, toolbar scaling and visual polish;
  - compile matrix/cancellation and lighting fixes;
  - qoole `.qle` import;
  - phase-3.75 parity features such as bookmarks, plane mirror, depth clipping, animated textures, rebindable fly keys, prefab starter library and orbit navigation;
  - lossy BSP38 recovery;
  - the two Phase-3.9 fixes.
- Audit `THIRD_PARTY_NOTICES.md` and dependency/license documentation for anything introduced since v1.0.0. No new dependency is expected in this build.
- Leave the v2.0.0 release date blank or clearly provisional until T39.4 sets the intended release date.

**Tests:** documentation-only, but run the formatting check. If screenshots are retaken, inspect every changed image.

**Done when:** a new user reading the README/manual/release notes would not encounter known false statements about the v2.0.0 feature set.

---

### T39.4 – Version bump, production-smoke coverage and release-candidate gate

**Goal:** produce a release candidate that is actually the v2.0.0 build.

**Changes:**

- Bump `package.json` `version` from `1.5.0` to `2.0.0`. The top bar picks it up through the existing vite define; no parallel version constant may be introduced.
- Close the production-smoke compile gap in `tests/e2e-production/smoke.spec.ts`:
  - either add a small real compile using the repository's synthetic game fixture, or replace the incorrect comment with a manual verification procedure;
  - prefer the automated compile because boot/header checks do not prove that the wasm assets, workers, COOP/COEP isolation and CSP work together in production.
- Finalize the v2.0.0 release notes with the intended release date; correct the date in the same PR if the merge slips.
- Review every diff since the previous release branch state for documentation or test gaps. Do not use this as an excuse for scope creep.

**Release-candidate verification matrix:**

1. `pnpm check` — format, lint, typecheck, unit tests and production build.
2. `pnpm test:coverage` — confirm the `core/` threshold remains at least 90%.
3. Full `pnpm e2e` in Chromium, Firefox and WebKit. CI is authoritative; do not parallel-overload local Firefox on WSL.
4. `pnpm bench` because T39.2 touches renderer line/highlight ordering; compare against the spec's performance notes and investigate any unexpected regression.
5. Run `pnpm measure` on the reference hardware if it is available. If it is not available for the release window, record that substitution explicitly rather than presenting a development-machine number as a reference measurement.
6. With a legal local Quake 2 installation, compile a small map through BSP+VIS+lighting and load it in q2pro. This is the manual engine smoke test; game data remains local-only.
7. Manual screenshot-baseline review for every intentional visual diff.
8. Local production-preview verification through the existing E2E preview server, including the offline compile test.
9. Confirm whether the PR has a usable Cloudflare preview. If the known Workers Builds non-`main` failure still prevents one, record that as an accepted operational limitation and rely on CI plus local production preview; do not treat it as a production blocker.
10. Confirm no `ext/` path, game data, build output or secret is staged.

**Done when:** the exact commit proposed for merge is green across the matrix above and is labelled v2.0.0 in the built application.

---

### T39.5 – v2.0.0 launch and post-deployment verification

**Goal:** publish the verified build without tagging a broken deployment.

**Sequence:**

1. Merge the release PR to `main` after green CI and review.
2. Wait for Cloudflare Workers Builds to deploy `main` to production.
3. Run `pnpm e2e:production` against `https://joole.niko-hujanen.workers.dev`.
4. Verify in the live app that the top bar reports `v2.0.0` and record the build hash. If Cloudflare produced the `dev` fallback because git metadata is unavailable to Workers Builds, treat that as a release-infrastructure finding: fix it, or consciously accept it and update the spec rather than silently ignoring the mismatch.
5. Verify the PWA update path manually from the previous production version: an existing client should receive the update prompt rather than requiring a hard refresh or cache clearing.
6. If any production check fails, do not tag or announce the release. Roll back through Cloudflare if necessary or roll forward with a new PR.
7. Only after production passes, create and push the release tag. Prefer an annotated tag, matching v1.0.0 practice: `git tag -a v2.0.0 -m "Joole 2.0.0" <merge-commit>` followed by `git push origin v2.0.0`.
8. Publish the GitHub release using the finalized v2.0.0 section of `RELEASES.md`.
9. Set the intended release date in `RELEASES.md` in the release PR and correct it there if the merge slips. Use a post-launch documentation-only PR only for an unavoidable date mismatch.
10. Record the launch result in this work order in the same kind of small documentation-only update.

**Done when:** production runs the v2.0.0 build and passes the production smoke suite, the tag and GitHub release exist, and the release notes are public and accurate.

## 4. Verification notes and operational caveats

- Kill stale `vite preview` processes before local E2E runs; the preview server serves `dist/`, so rebuild after source changes.
- Local screenshot captures on WSLg do not necessarily pixel-match CI's software rasterization. Treat CI as authoritative and inspect every intentional baseline change.
- The WebKit navigation wedge (and the rarer Firefox variant) is a known upstream browser defect; CI's one retry exists for that reason. Real failures repeat.
- Settings persistence is debounced. E2E tests that reload after changing the toolbar setting must wait for the save first.
- Preserve the sensitive `EditorShell` effect ordering: reactive effects belong after signal/element declarations and before the JSX return.
- Do not bypass layer rules to fix the renderer ordering. Injected app/render callbacks stay in their existing direction.
- Do not commit `ext/`, game data, `dist/`, coverage output or Playwright reports.
- Cold typechecking before the PR is worthwhile because incremental `.tsbuild/` state can mask errors CI sees.
