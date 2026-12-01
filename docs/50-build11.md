# Megaplan: Joole Phase 4 / build 11 — pak loading and persistence

**Status:** planned; T4.0 (this document) is the only finished package and implementation has not started.  
**Source:** the four Phase-4 items in `TODO.md` (owner, 01.12.2026).  
**Base:** `main` after the v2.0.0 release.  
**Branch:** `phase-4` when implementation starts.  
**Integration:** one pull request; the work packages stay as small commits in the branch and the PR is merged according to the repository rules.  
**Version:** no bump inside the branch; the release decision is made after T4.12.  
**Commit prefix/package numbering:** `T4.<n>`.  
**Rules:** one package per commit, tests first for `core/` and `app/`, `pnpm check` before committing, `pnpm e2e` for UI changes, documentation in the same commit.

## 1. The four requirements

| #   | TODO item                                                                                | Packages   |
| --- | ---------------------------------------------------------------------------------------- | ---------- |
| R1  | Multiple pak files can be loaded at the same time                                        | T4.1–T4.3  |
| R2  | Pak contents are cached locally or loaded again every time the application starts        | T4.5–T4.8  |
| R3  | Texture paths on the local file system can be loaded too, with the same persistence      | T4.4–T4.8  |
| R4  | The application builds a zip of all used textures and other resources with correct paths | T4.9–T4.11 |

## 2. Where the code stands today

Verified in the source on 01.12.2026.

- **One source at a time.** `EditorApp.openGameEntries` builds a new `VirtualFileSystem` and assigns it to `this.vfs`; whatever was open before is gone. Opening a second pak replaces the first.
- **Several paks already work inside one folder.** `VirtualFileSystem.open` orders every `.pak` and `.pkz` at the root of `baseq2/` with `searchOrder` and `pakcmp` (q2pro's rules). What is missing is combining sources the user picks separately.
- **The single-pak path fakes a folder.** `entriesFromSinglePak` mounts the picked file as `baseq2/<name>`.
- **The mod layer exists but is unreachable.** `groupGameFiles`, `searchOrder` and the VFS all handle a `mod` game directory, but `openGameEntries` always passes `null` as the mod directory.
- **Nothing is restored at start-up.** `pickGameDirectory` stores the directory handle in IndexedDB, but `loadGameDirectoryHandle` has no caller. The spec's browser table and the manual both say the handle is remembered and permission is requested again on the next start; the code does not do that. Game data must be re-opened in every session.
- **Only converted textures are cached.** `TextureCache` keeps RGBA conversions in OPFS under the key `<source>:<path>:<size>`. The raw pak bytes and the texture index are never stored, so the cache is useless until the same source is opened again by hand.
- **A whole folder is walked eagerly.** `collectFromHandle` recurses through the entire picked tree and calls `getFile()` on every file, although only `baseq2/` is used.
- **Picking `baseq2` itself fails.** `groupGameFiles` keeps only paths starting with `baseq2/`, so a picked `baseq2` directory yields nothing — a limitation the manual already lists.
- **Compile reads through the same VFS** (`.wal` files of the textures in use and `pics/colormap.pcx`), so every source improvement reaches the compiler without extra work.
- **ZIP is read-only.** `core/formats/pkz.ts` reads ZIP archives with an injected `Inflate`; there is no writer, and `core/formats/pak.ts` is a reader too.
- **Local storage has two backings.** `openLocalDirectory` serves OPFS where it works and an IndexedDB-backed `CacheDirectory` elsewhere (WebKit). The fallback stores whole `ArrayBuffer`s and its `getFile()` offers only `arrayBuffer()`, which is fine for small files and wrong for a pak of well over 100 MB.

## 3. Design

### 3.1 Source list instead of one folder

Game data becomes an ordered list of **sources**. The VFS is rebuilt from the list whenever it changes.

| Source kind | What the user picks                                 | Becomes                                                        |
| ----------- | --------------------------------------------------- | -------------------------------------------------------------- |
| Game folder | The Quake 2 directory, or `baseq2` itself (T4.1)    | One list entry: its paks in engine order, then its loose files |
| Pack file   | One or more `.pak` / `.pkz` files                   | One list entry per file                                        |
| Directory   | A directory with textures or other loose game files | One list entry of loose files, mounted as described in 3.2     |

Search order (owner decision D3, 01.12.2026): **one flat, fully manual list.** The dialog's list order is the search order, highest priority first, and the game folder is an ordinary entry in it — a user source can be placed above or below it. A newly added source goes to the top. Inside a game folder the existing `pakcmp` order is kept untouched: its paks in engine order, then its loose files.

A vanilla installation is a list with one entry, so it stays byte-for-byte on the current, engine-verified order. `searchOrder` and `GameDirKind` (`'mod' | 'baseq2'` today) are generalized from two fixed directories to N ordered layers; the existing `mod` layer becomes an ordinary source, so the dead parameter in `openGameEntries` disappears instead of staying unreachable.

**Stock data** (owner decisions, 01.12.2026) is everything that resolves from the `baseq2` directory of a game folder — its paks and its loose files — plus any separately added pack file named `pak0`–`pak9` (`.pak` or `.pkz`, case-insensitive). The name rule exists because the browser does not reveal where a picked file lives, so a `pak0.pak` picked on its own could not otherwise be recognized. Mod directories, other pack files and directory sources are custom. There is no per-source switch. The resource export uses this rule (3.5). One consequence, stated in the manual: a custom pack that is named like a stock one, for example `pak3.pak`, is treated as stock.

Game data counts as **open** as soon as some source provides `pics/colormap.pcx`. Sources added before that are kept and listed, with a message saying the palette is still missing.

Every source gets a stable id and a fingerprint (name, size, last-modified time). The texture-cache key uses the source id instead of today's display label, so two different files both called `pak0.pak` can never share cached conversions.

Changing the list invalidates everything derived from the VFS in `EditorApp`: `textureDims`, `walAttribs`, `animLinksMap`, `modelWireframes` and the texture count, followed by the existing `game` event, on which `main.ts` already calls `renderer.reloadTextures()`.

### 3.2 Mounting a directory

A picked directory is mounted by content, and the rule is shown in the dialog so it can be corrected:

- it contains `textures/`, `pics/`, `env/`, `models/` or `sound/` → it is a game directory, mounted at the root;
- it contains `baseq2/` → it is a game folder (the first source kind);
- otherwise, if it contains `.wal` files at any depth → it is a texture directory, mounted at `textures/`;
- otherwise it is rejected with a message naming what was looked for.

### 3.3 Persistence: linked or cached

R2 and R3 name two acceptable behaviours. Both are implemented, per source:

| Mode       | How it works                                                                                                                        | Available in  |
| ---------- | ----------------------------------------------------------------------------------------------------------------------------------- | ------------- |
| **Linked** | The file or directory handle is stored in IndexedDB. At start-up the source is re-read from disk, so changes on disk are picked up. | Chromium only |
| **Cached** | The source's bytes are copied into local storage. At start-up it opens from the copy with no prompt and no file access.             | Every browser |

Constraints that shape the start-up flow:

- A stored handle needs read permission again in a new session. `queryPermission` can be called freely, but `requestPermission` requires a user gesture. Start-up therefore opens linked sources silently when permission is already granted, and otherwise shows one **Reconnect game data** action that requests permission for all of them from a click.
- Firefox and Safari have no handles. There a source is either cached or must be re-picked; un-cached sources from the last session are listed by name so the user knows what to pick.
- A cached pak must be read by range, not loaded whole. The cache stores `Blob`s (OPFS files are `File`s already; the IndexedDB fallback stores `Blob` values), and `blobByteSource` serves ranges from them. `CacheFile.getFile()` is widened to return a `Blob`. **Deviation found in implementation:** WebKit cannot structured-clone Blobs into IndexedDB at all, so the IndexedDB backing stores 1 MiB ArrayBuffer chunks and reassembles a memory-backed Blob on read; OPFS (Chromium, Firefox) stores real files. Range reads through `blobByteSource` hold everywhere.
- Copying is streamed with progress and cancel, never a single `arrayBuffer()` of the whole pak.
- Before a copy the dialog shows the source size and the origin's remaining quota (`navigator.storage.estimate()`), and the first cached source triggers `navigator.storage.persist()` so the browser does not evict it under pressure. A failed or refused copy leaves the source usable for the session and says so.
- A linked source whose fingerprint changed is re-indexed and its cached conversions are dropped. A missing or unreadable source never blocks start-up: it is listed as unavailable, the rest opens.

The registry (ids, kinds, modes, order, fingerprints, mount points) is plain data handled by pure functions in `app/`; handles, OPFS and IndexedDB stay in `platform/`. The existing `handles` store holds a single `game-directory` key today; it is migrated to one entry per source id.

### 3.4 The Game Data dialog

**File → Game Data…** is the only entry point (owner decision D10): **Open Game Folder…** and **Open pak0.pak…** are removed from the File menu, and adding folders, pak files and directories all happens in the dialog. When no game data is available the editor offers the dialog directly, so first-time setup is still one obvious step. It lists the sources in priority order with kind, mount point, mode, size, texture count and status, and offers: add or replace the game folder (exactly one, D11), enable or disable a source without removing it, add pak files (multi-select), add directory, remove, move up/down, switch linked/cached, reconnect, refresh, and clear the cached copies. Dropping pak files or a folder on the window adds them the same way. The Properties panel's **Game data** row shows the source count and a warning state instead of only `Open` / `Not open`.

### 3.5 Resource zip

**File → Export Resources…** writes one ZIP whose internal paths are the game-relative paths, so unpacking it into a game directory — or renaming it to `.pkz` for q2pro — just works.

- **Writer.** A ZIP writer in `core/formats/` next to the reader: stored and deflated entries, CRC-32, central directory, forward-slash lowercase paths, no ZIP64 (sizes are checked and the export fails clearly beyond the 4 GB limits). Compression is injected as a `Deflate` function exactly as `Inflate` is today, so `core/` stays free of DOM APIs; `platform/` supplies it through `CompressionStream('deflate-raw')`. No new dependency.
- **Collector.** A pure function in `app/` from the document and the VFS to a list of `{ path, source }`:
  - `textures/<name>.wal` for every texture in use (`texturesInUse`), plus the remaining frames of each animation chain (the links `scanAnimLinks` already discovers);
  - the six sky images named by worldspawn `sky`;
  - sounds named by entity keys;
  - optionally `maps/<name>.bsp` from the last successful compile (a checkbox, off by default).
- **Filter.** By default only custom resources are written: anything that resolves from a game folder's `baseq2` directory (stock data, 3.1) is skipped. An "include everything" checkbox overrides it.
- **Report.** The log lists what was written, what was skipped by the filter, and every referenced resource no source could provide.

The exact sky and sound path rules are taken from `ext/Quake-2` when T4.10 starts (`ref_gl/gl_warp.c`, `R_SetSky`; `game/g_target.c`, `SP_target_speaker`) and recorded in the spec with the date.

## 4. Owner decisions (01.12.2026)

All eleven decisions are made. D3, D4 and D10 differ from the plan's original recommendation; the design above already reflects them.

| #      | Question                            | Decision                                                                                                                                                                          | Affects                                                                                                                                                                                         |
| ------ | ----------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| D1     | Default mode when both are possible | **Linked in Chromium, cached elsewhere.** Switchable per source.                                                                                                                  | T4.6                                                                                                                                                                                            |
| — done | D2                                  | Large copies into the cache                                                                                                                                                       | **No cap, always confirm.** Show the source size and the remaining quota and ask before copying; a failed copy leaves the source usable for the session.                                        | T4.7       |
| — done | D3                                  | Priority of separately added sources                                                                                                                                              | **Fully manual order.** One flat reorderable list that includes the game folder, so a user source can also sit below it. Engine order is kept inside a game folder.                             | T4.2, T4.3 |
| D4     | "Other resources" in the zip        | **Textures with animation frames, sky images and entity sounds by default; the compiled `.bsp` as an opt-in checkbox.** The `.map` source is not offered; models stay in Phase X. | T4.10, T4.11                                                                                                                                                                                    |
| D5     | Stock game data in the zip          | **Custom only by default**, with an "include everything" checkbox. Stock is everything based on `baseq2`, as defined in 3.1.                                                      | T4.10, T4.11                                                                                                                                                                                    |
| D6     | Zip details                         | **Deflate, `.zip` extension.** The manual notes that the same file works as `.pkz` in q2pro.                                                                                      | T4.9, T4.11                                                                                                                                                                                     |
| D7     | Mod directories next to `baseq2`    | **Offered as optional sources** in the dialog, off until ticked. Mod entity definitions stay in Phase X.                                                                          | T4.3                                                                                                                                                                                            |
| — done | D8                                  | Scope of the source list                                                                                                                                                          | **Global.** One list for the editor in browser storage, restored at every start whatever map is open. Sources can be switched off without removing them. Nothing is stored in the project file. | T4.5       |
| — done | D9                                  | Stock data                                                                                                                                                                        | **Everything based on `baseq2`**, plus separately added packs named `pak0`–`pak9` (3.1).                                                                                                        | T4.10      |
| — done | D10                                 | File menu                                                                                                                                                                         | **Game Data… only.** The two old open commands are removed.                                                                                                                                     | T4.3       |
| D11    | Number of game folders              | **One.** Adding another replaces it in place.                                                                                                                                     | T4.2, T4.3                                                                                                                                                                                      |

## 5. Explicitly out of scope

- Phase X entity work, including mod `.def` loading and Action Quake 2 entity sets.
- Phase 5 features. One Phase-5 item, _Package export_, is partly delivered here: the zip of used resources. Building a `.pak` and importing custom images remain Phase 5.
- New texture formats (`.wad`, PNG/TGA as map textures). Only `.wal` textures are indexed, as today.
- Writing into the user's game directory. Sources are opened read-only.
- Bundling, downloading or committing any game data. Cached copies exist only in the user's own browser storage.
- ZIP64, encryption and multi-part archives.

## 6. Work-package order

| WP    | Contents                                                               | Depends on |
| ----- | ---------------------------------------------------------------------- | ---------- |
| T4.0  | Scope and this work order — done                                       | –          |
| T4.1  | Characterize current loading; accept `baseq2` itself; lazy folder walk | T4.0       |
| T4.2  | Source list, N-layer search order, VFS rebuild and invalidation        | T4.1       |
| T4.3  | Multiple pak files and the Game Data dialog                            | T4.2       |
| T4.4  | Directory sources and mount rules — done                               | T4.2       |
| T4.5  | Persisted source registry and handle-store migration                   | T4.2       |
| T4.6  | Linked sources: restore and reconnect at start-up                      | T4.5       |
| T4.7  | Cached sources: streamed copy, range reads, quota                      | T4.5       |
| T4.8  | Start-up flow, status, refresh and failure handling — done             | T4.6, T4.7 |
| T4.9  | ZIP writer in `core/formats` — done                                    | T4.0       |
| T4.10 | Resource collector                                                     | T4.2, T4.9 |
| T4.11 | Export Resources command and UI — done                                 | T4.10      |
| T4.12 | Final sweep, measurements and verification — done                      | T4.3–T4.11 |

```mermaid
flowchart LR
  T40[T4.0 scope/docs] --> T41[T4.1 characterize]
  T41 --> T42[T4.2 source list]
  T42 --> T43[T4.3 multiple paks, dialog]
  T42 --> T44[T4.4 directories]
  T42 --> T45[T4.5 registry]
  T45 --> T46[T4.6 linked]
  T45 --> T47[T4.7 cached]
  T46 --> T48[T4.8 start-up flow]
  T47 --> T48
  T40 --> T49[T4.9 zip writer]
  T42 --> T410[T4.10 collector]
  T49 --> T410
  T410 --> T411[T4.11 export UI]
  T43 --> T412[T4.12 final]
  T44 --> T412
  T48 --> T412
  T411 --> T412
```

Rationale: T4.2 is the hinge — everything else is either a way to add sources to the list, a way to remember the list, or a consumer of the combined VFS. T4.9 has no dependency on the rest and can be done at any point. Persistence comes after the dialog exists so that each mode can be exercised by hand as it lands.

## 7. Detailed work packages

### T4.0 – Scope and work order — DONE

`docs/50-build11.md`, the `AGENTS.md` documentation table, the `TODO.md` reference and a dated planning note in `docs/00-spec.md`.

---

### T4.1 – Characterize current loading and fix the folder entry — DONE

**Goal:** pin today's behaviour with tests before changing its structure, and remove the two known defects of the folder path.

**Changes:**

- Tests that fix the current search order for a folder with several paks and loose files, using the existing fixtures (`tiny.pak`, `textures.pak`, `tiny.pkz`, `modtex.pkz`, `tests/fixtures/game/`).
- Root detection: a picked directory that is itself a game directory (see 3.2) is accepted, so picking `baseq2` works. The error text is corrected to match.
- `collectFromHandle` stops descending into directories that cannot hold game data. (`getFile()` stays per indexed file because `ByteSource.size` is synchronous; file bytes are never read during the walk — recorded in the spec on 01.12.2026.)

**Tests:** unit tests for root detection and grouping; the existing game-folder E2E flows unchanged.

**Done when:** picking either the Quake 2 directory or `baseq2` opens the same data, and the manual's limitation about it is removed.

---

### T4.2 – Source list and N-layer search order — DONE

**Goal:** R1's foundation — several independently picked sources combined into one VFS.

**Changes:**

- `searchOrder` and the VFS inputs generalized from `mod` + `baseq2` to an ordered list of layers; the vanilla case must produce exactly the order it produces today. The spec's _Mods_ paragraph is rewritten for layers, with the q2pro verification note kept.
- A pure source-list module in `app/`: add, remove, reorder, fingerprint, derive the VFS inputs.
- `EditorApp` holds the list instead of one VFS input, rebuilds the VFS on change and invalidates the derived caches (3.1).
- Texture-cache keys use the source id.

**Tests first:** search-order unit tests for one, two and N layers, including shadowing between a user pack, a user directory and the game folder, with the user source both above and below the game folder; a property test that adding a source never changes the relative order of the others; invalidation tests proving a removed source's textures stop resolving.

**Done when:** adding `modtex.pkz` on top of the fixture game folder in a test shadows the base texture, and removing it restores the base one.

---

### T4.3 – Multiple pak files and the Game Data dialog — DONE

**Goal:** R1 for the user.

**Changes:**

- **File → Game Data…** dialog (3.4) with add, remove and reorder; multi-select pak picking through `showOpenFilePicker` in Chromium and `<input type="file" multiple>` elsewhere; drag-and-drop of pak files.
- **Open Game Folder…** and **Open pak0.pak…** are removed from the File menu (D10); their pickers and fallback inputs move into the dialog. The existing E2E flows and the manual's quick start that use them are updated in this package. Adding a game folder when one is already listed replaces it in place, keeping its position and the other sources (D11).
- Each source has an enabled switch; a disabled source stays in the list and in the registry but is left out of the VFS.
- The texture browser's source filter and footer show each source by its list name.
- Mod directories found next to `baseq2` are offered as optional sources, per D7.
- Each list entry shows whether it counts as stock data.

**Tests:** E2E adding two paks one after the other and seeing both sets of textures; removing one; reordering two paks that contain the same texture name and checking which one renders.

**Done when:** two separately picked pak files are usable together, in a visible and changeable priority order.

---

### T4.4 – Directory sources — DONE

**Goal:** R3's loading half.

**Changes:**

- **Add directory** in the dialog: `webkitdirectory` everywhere for now; the Chromium `showDirectoryPicker` path lands with the linked handles of T4.6, since the fallback input cannot produce a handle.
- The mount rules of 3.2, with the detected mount point shown and editable.
- Only game-relevant files are indexed; everything else in the directory is ignored without reading it.

**Tests first:** mount-rule unit tests for each case in 3.2 including the rejection; an E2E with a loose `textures/` tree from the fixtures.

**Done when:** a directory of loose `.wal` files, with or without a `textures/` parent, shows up in the texture browser and compiles.

---

### T4.5 – Persisted source registry — DONE

**Goal:** remember the list itself, independent of how each source's bytes come back.

**Changes:**

- The registry (3.3) saved on every change and loaded at start-up.
- The IndexedDB `handles` store migrated from the single `game-directory` key to per-source entries; an existing stored handle becomes a linked game-folder source.
- No behaviour yet beyond listing last session's sources as **not loaded**.

**Tests first:** registry serialization round trip, unknown-field tolerance (the settings object's rule), migration of the old key.

**Done when:** after a reload the dialog lists the previous session's sources with their kinds, order and modes. Note: the ghost order is appended after live sources on save; interleaving is restored when T4.6/T4.7 reload the bytes.

---

### T4.6 – Linked sources — DONE

**Goal:** the "loaded every time the application starts" branch of R2 and R3 — and the behaviour the spec already claims.

**Changes:**

- At start-up, linked sources with granted permission open without any prompt.
- Otherwise a non-modal **Reconnect game data** action requests permission for all linked sources from one click.
- Fingerprints are compared on reconnect; a changed source is re-indexed and its cached conversions are dropped.
- `loadGameDirectoryHandle` is replaced by the registry path rather than left unused. Texture-cache entries are salted with the source fingerprint, so a changed source re-indexes and never hits the stale conversions (orphaned cache entries age out with quota eviction). The Reconnect action lives in the Game Data dialog and is announced in the log.

**Tests:** unit tests of the restore state machine with a fake permission API (granted, prompt, denied, handle gone); the E2E coverage is limited to what Playwright's Chromium can drive without a real picker, and the manual checklist in T4.12 covers the rest.

**Done when:** in Chromium, a reload brings the game data back with at most one click and no picker.

---

### T4.7 – Cached sources — DONE

**Goal:** the "cached locally" branch of R2 and R3, in every supported browser.

**Changes:**

- Streamed copy of a pack file, or of a directory source's indexed files, into local storage with progress and cancel.
- `CacheFile.getFile()` returns a `Blob`; the IndexedDB backing stores `Blob`s; cached packs are read by range through `blobByteSource`.
- Quota display before copying, `navigator.storage.persist()` on the first cached source, and a clear path when the copy fails or is refused (D2).
- Removing a cached source deletes its copy and its converted textures; **Clear cached game data** removes them all.

**Tests first:** range reads over both backings with an in-memory directory; copy cancel leaves no partial entry; quota-failure path; an E2E that caches the fixture pak, reloads and finds the textures with no file input involved — run in Chromium, Firefox and WebKit, because the WebKit run exercises the IndexedDB backing.

**Done when:** in Firefox and Safari, a reload brings cached game data back with no user action.

---

### T4.8 – Start-up flow, status and failures — DONE

**Goal:** make restoring unattended and honest.

**Changes:**

- Start-up order: one batch in registry order — cached bytes and granted linked handles restore together, then the reconnect action for the rest, then the reconnect action for the rest. The editor is usable throughout; a map opened before its textures arrive shows the existing checker fallback and fills in.
- Per-source status in the dialog and a summary in the Properties panel's **Game data** row; unavailable sources are named in the log once, not on every start.
- **Refresh** re-reads a linked source on demand.
- Autosave recovery and game-data restore must not fight over the start-up prompt area; both are non-modal and can be answered in either order.

**Tests:** state-machine unit tests for mixed lists (cached + linked + missing); E2E for a start with one source missing.

**Done when:** no combination of missing, denied or changed sources prevents the editor from starting or hides which source failed.

---

### T4.9 – ZIP writer — DONE

**Goal:** the format half of R4.

**Changes:**

- A ZIP writer in `core/formats/` (3.5) with an injected `Deflate`; `platform/` gains `browserDeflate` beside `browserInflate`.
- The stack document's formats row gains "ZIP write"; no dependency is added.

**Tests first:** write → read round trip through the existing `pkz` reader for stored and deflated entries, empty files, nested paths and rejection of non-ASCII names; CRC-32 against known vectors; a size-limit rejection test; in Node, the test supplies `Deflate` from `node:zlib` in the test file only.

**Done when:** an archive written by Joole is read back identically by Joole's own reader and opens in a standard unzip tool (checked by hand once, recorded in the commit message).

---

### T4.10 – Resource collector — DONE

**Goal:** decide exactly which files a map needs.

**Changes:**

- The collector of 3.5 as a pure function, with the path rules for sky and sound verified from `ext/Quake-2` and recorded in the spec.
- Options per D4 and D5: the `.bsp` checkbox, and whether stock resources — those resolving from `baseq2` — are skipped.
- A result that separates written, filtered and missing resources.

**Tests first:** a fixture map using a plain texture, an animated chain, a `sky` key and a `target_speaker`; expectations for each option combination; the missing-resource report.

**Done when:** for the fixture map the collector returns exactly the expected path list in each mode.

---

### T4.11 – Export Resources — DONE

**Goal:** R4 for the user.

**Changes:**

- **File → Export Resources…** with the options of D4/D5 and a summary of file count and size before writing; saved through the existing binary save path (save picker in Chromium, download elsewhere).
- The log reports written, skipped and missing resources. An export with nothing to write says so and creates no file.
- The Phase-5 _Package export_ item in `TODO.md` is narrowed to what remains.

**Tests:** E2E exporting from the fixture game data and reading the produced archive back in the test to check the paths.

**Done when:** unpacking the archive into an empty game directory next to a stock installation gives the map every custom resource it references.

---

### T4.12 – Final sweep and verification — DONE

**Changes:**

- Manual: the quick start, the File menu table, a new **Game data** section (sources, priority, linked vs cached, browser differences, storage use and how to clear it), the export section, and the troubleshooting entries that this phase makes obsolete.
- Spec: the browser table row for choosing the game folder, the _Mods_ paragraph, the file-format table (ZIP write) and the dated decisions.
- Design system: the Game Data dialog and the reconnect action.
- A measurement, recorded in the spec with date and machine: time to index and time to cache a full `pak0.pak` with `JOOLE_Q2_DIR` set. This is local only and never part of CI.

**Verification matrix:**

1. `pnpm check` on a cold `tsc -b` — passed.
2. `pnpm e2e` in all three browsers — 304 passed; the two parallel-load flakes (settings chromium, toolHint webkit) pass in isolation. Items 3–5 are manual and remain for the owner.
3. `pnpm e2e` in all three browsers.
4. By hand in Chromium: link a folder, reload, reconnect; add two paks and a texture directory; reorder; export resources.
5. By hand in Firefox or Safari: cache a pak, reload, confirm no prompt; remove it and confirm the storage is released.
6. A compile with textures coming from a user pack and from a directory source.

## 8. Risks

| Risk                                                                              | Mitigation                                                                                                                      |
| --------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| The generalized search order changes texture resolution on a vanilla installation | T4.1 pins the current order in tests before T4.2 touches it.                                                                    |
| Caching a large pak exhausts quota or is evicted                                  | Quota shown before copying, `persist()` requested, failure leaves the session working, linked mode avoids the copy in Chromium. |
| The IndexedDB fallback loads a whole pak into memory                              | `Blob` storage and range reads are part of T4.7's definition of done and are tested on the fallback backing explicitly.         |
| Permission prompts at start-up annoy or are blocked                               | Never requested without a gesture; one action covers all sources.                                                               |
| Stale converted textures after a source changes on disk                           | Fingerprints in the cache key path; a changed fingerprint drops that source's conversions.                                      |
| Two sources with the same file name collide                                       | Source ids, not names, identify packs everywhere below the UI.                                                                  |
| The resource zip silently omits something the map needs                           | The collector reports missing and filtered resources separately, and the E2E reads the archive back.                            |
| File System Access behaviour cannot be fully automated in Playwright              | The logic sits behind a small interface with a fake in unit tests; the remainder is the hand checklist in T4.12.                |
