# Build 9 work order: BSP import

Build 9 adds standard Quake 2 `IBSP` version-38 recovery through **File → Open Map…**. The work-package prefix is `TBSP` so it is not confused with the TODO Phase-4 entity backlog.

## Scope decision

BSP import is explicitly lossy forensic recovery, not lossless decompilation. The supported input is only standard Q2 BSP38. The target is editable high fidelity: convex brush volumes, entities, brush entities, brush-level contents, surface flags/values and compile-effective texture alignment. Original grouping, CSG order, comments, per-face contents distinctions, origin-brush shapes and exact source formatting are unrecoverable.

## Packages

- [x] **TBSP.0 — scope and work order.** Reverse the earlier spec exclusion, record the owner-approved recovery scope and create this build order.
- [x] **TBSP.1 — BSP38 parser.** Pure typed parser in `src/core/formats/bsp.ts` with magic/version, lump bounds/alignment and structural reference validation.
- [x] **TBSP.2 — brush reconstruction.** Convex brush recovery from brush/brushside planes, conservative redundant-bevel removal, stable plane-point generation and validation.
- [x] **TBSP.3 — texture inversion.** Inverse qbsp3 texture-axis recovery with integer compile-effective offsets/rotations, scale recovery and entity-origin compensation.
- [x] **TBSP.4 — model/entity recovery.** Leafbrush tree ownership, brush entity children, generated model-key removal, point entities and origin-space conversion.
- [x] **TBSP.5 — areaportal recovery.** qbsp3 one-based style-order rewiring for unambiguous `func_areaportal` brushes; generated style removal.
- [x] **TBSP.6 — app/UI integration.** Binary routing in `openMapFile`, `.bsp` picker/fallback acceptance, transactional document replacement, concise recovery diagnostics and extension-aware export naming.
- [x] **TBSP.7 — correctness tests.** Parser negative tests, qbsp3 compile → import → export/recompile tests, texture inversion, brush entity, origin entity, areaportal tests and browser open-flow E2E coverage.
- [x] **TBSP.8 — bounds and performance hardening.** Input-size/count/complexity limits, child-reference validation, duplicate model-ownership protection, generated zero-origin cleanup and texture matrix-equivalence coverage.

## Deliberately deferred

- Visible-face overlap matching as a repair layer for rare incorrect direct brushside texinfo references. Direct brushside texinfo is authoritative in this implementation.
- Worker isolation/progress UI. The implementation is bounded and pure core first. A 01.12.2026 Node measurement on the WSL2 development machine imported a qbsp3-generated 1,000-box BSP in about 51 ms after warm-up, so speculative worker complexity was not justified in Build 9.
- Non-Q2 BSP variants, BSP merging into the current document, advanced decompiler options, texture extraction, byte-exact recompilation and source-exact recovery.
- Optional vanilla/id-source corpus gates. Controlled compiler-oracle fixtures are the committed correctness corpus; game data remains local-only.

## Verification

The committed tests compile self-made fixtures with the real qbsp3 WASM oracle, import the resulting BSP, validate editable geometry, export `.map` and compile again. Covered cases include uv rotation/scale/offset parity, brush entities, origin-pivot entities, areaportal rewiring, malformed inputs and invalid-input transactional behavior in the app layer.
