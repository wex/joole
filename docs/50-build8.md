# Build 8 work order — phase 3.75 Qoole parity gaps

**Status:** in progress on the `phase-3-75` branch.
**Source:** the qoole source + installer gap analysis of 30.11.2026, scoped in `TODO.md` phase 3.75.
**Commit prefix/package numbering:** `T375.<n>`.
**Rules:** one package per commit, tests first for `core/`/`app/`, `pnpm check` before committing, documentation in the same commit.

## Decisions (owner, 30.11.2026)

- Movement constraints are a transient modifier during drags, not qoole's modal locks.
- Animated textures are implemented behind a setting, default on.
- Orbit navigation is implemented alongside the free camera.
- The prefab library is built from scratch — no qoole CD content.

## Packages

| WP      | Contents                                                | Depends on |
| ------- | ------------------------------------------------------- | ---------- |
| T375.0  | Scope and work order docs                               | –          |
| T375.1  | Stale fly-mode manual caveat fix                        | T375.0     |
| T375.2  | Configurable hollow wall thickness                      | T375.0     |
| T375.3  | Configurable rotation snap                              | T375.0     |
| T375.4  | Shift-drag axis constraint                              | T375.0     |
| T375.5  | Align selection to grid                                 | T375.0     |
| T375.6  | Texture bookmarks                                       | T375.0     |
| T375.7  | Entity display toggle                                   | T375.0     |
| T375.8  | View depth clipping                                     | T375.0     |
| T375.9  | Plane mirror mode                                       | T375.0     |
| T375.10 | Fly speed setting + rebindable fly keys                 | T375.0     |
| T375.11 | Animated textures                                       | T375.0     |
| T375.12 | Orbit navigation                                        | T375.0     |
| T375.13 | Prefab starter library                                  | T375.0     |
| T375.14 | Final integration, documentation sweep and verification | T375.1–13  |

## Risks

- Shift-drag constraint vs Shift-click multi-select — engage only past the drag threshold.
- Animated textures vs the draw-on-change frame loop — dirty only when visible, low frequency.
- Orbit vs existing 3D mouse bindings — characterize first, no regressions.
- View depth vs brush painting feedback — the depth plane is the painting plane.
- Cold `tsc -b` typecheck before pushing — the incremental cache masks errors CI sees.
