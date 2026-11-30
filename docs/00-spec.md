# Joole – Technical specification

Nov 24, 2026 · @Niko Hujanen

## Background and goals

We are building a browser-based, brush-based map editor for Quake 2 in TypeScript and WebGL2. The functional model is Qoole 99 (v0.99, GPL), whose [source code](https://github.com/demoth/qoole) is about 150 C++ files on top of MFC. The editor is released under GNU GPL v2.0 or later (`GPL-2.0-or-later`). Qoole's code is licensed "GPL v2 or later", so it may be used directly. Primarily, however, we adopt Qoole's proven solutions: the object tree, the CSG operations, the game-specific abstraction and the 2D/3D view split.

Goals:

1. **A full Q2 level round trip in the browser.** Open a `.map`, edit it, save the `.map` and test it with the compiler. The aim is that every Q2 map source id has released (base1–base3 in `base100.zip`, and the CTF and match map packs) opens and saves without loss. The game itself ships only compiled `.bsp` files, and decompiling is out of scope.
2. **No installation.** The user selects their game folder or `baseq2/pak0.pak`, and textures and entities are read from there. Nothing is sent to a server, and in production a Content-Security-Policy enforces that the application makes no external requests.
3. **A Qoole-level workflow.** This includes the four-view layout, creating and editing brushes, CSG subtract, hollowing, clipping with a plane, entity properties, a texture browser and prefabs.
4. **A modern foundation.** This includes unlimited undo, autosave to browser storage and a unit-tested geometry core that does not depend on the UI.

## Scope

V1 supports Quake 2 only. Qoole's `Game` abstraction (Quake, Hexen II, Half-Life, Sin, Heretic II) is left out, but game-specific things are still isolated in one module (`game/q2`). That way, adding a new game later requires no changes to the core.

| In v1                                                                                                                              | Not in v1                                                |
| ---------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------- |
| Reading and writing Q2 `.map` (id's original format)                                                                               | The Valve 220 texture format, Quake 3 patches and curves |
| An own JSON project format as the primary save format                                                                              | Importing Qoole `.qle` files (a later phase)             |
| `.wal` textures from `pak` and `pkz` packages and loose directories, including Q2 mod game directories                             | `.wad` textures, Qoole's cross-game map conversion       |
| Brushes, entities, groups, prefabs                                                                                                 | Terrain tools, a model editor                            |
| CSG: subtract, intersect, hollow, plane clip, mirror                                                                               | Opening a BSP file for editing (decompiling)             |
| Entity properties based on a definition file, md2 models as wireframes (other point entities as boxes)                             | Lighting preview (equivalent to qrad3 output)            |
| Running the compiler and displaying the leak file (`.pts`)                                                                         | Multi-user editing (real-time collaborative editing)     |
| Chromium browsers with full file support, Firefox and Safari with load/download-based files; the latest two major versions of each | Mobile and touch use                                     |

Qoole's Windows-specific features, such as the Glide, DirectX and MGL renderers and MFC's docking windows, are replaced by WebGL2 and the browser's own panel layout.

## Architecture

The application is divided into four layers. A layer may depend only on layers below it and on the core. The core has no browser dependencies, so geometry, formats and commands can be tested in Node. The boxes also show which Qoole module each part corresponds to.

```mermaid
flowchart TB
  subgraph UI["UI · ui/"]
    panels["Panels<br/>tree, properties, textures, log<br/><i>Qoole: QProp*, QTrView, QTexView</i>"]
    views["Views<br/>input, cameras<br/><i>Qoole: QView, QVFrame</i>"]
  end
  subgraph APP["Application · app/"]
    bus["CommandBus and undo<br/>all changes as Patch objects<br/><i>Qoole: OpManager, QooleOp</i>"]
    sel["Selection and scope<br/>selection, entering a group<br/><i>Qoole: Selector, OpScopeChange</i>"]
    tools["Tool logic<br/>tool modes, drag → command"]
  end
  subgraph PLATFORM["Platform (browser) · render/, platform/, workers/"]
    gl["WebGL2 renderer<br/>4 views, 1 canvas<br/><i>Qoole: QDraw*, View</i>"]
    files["Files<br/>FS Access, OPFS, IDB<br/><i>Qoole: LFile</i>"]
    workers["Workers<br/>textures, qbsp3 (WASM)<br/><i>Qoole: QCompile</i>"]
  end
  subgraph CORE["Core · core/ (no DOM or WebGL dependencies)"]
    types["Shared types<br/>core/types"]
    geom["Geometry<br/>planes, CSG, picking<br/><i>Qoole: Geometry.cpp</i>"]
    doc["Document model<br/>node tree, immutable<br/><i>Qoole: Objects, Entity</i>"]
    formats["Formats<br/>map pak wal pcx md2<br/><i>Qoole: MapIO, Texture</i>"]
  end
  game["game/q2<br/>palette, flags, paths, profiles,<br/>entity defaults<br/><i>Qoole: Quake2.cpp</i>"]

  UI -->|calls| APP
  APP -->|changes via commands| CORE
  PLATFORM -->|reads model and formats| CORE
  game --> CORE
  UI -.->|uses| PLATFORM
  APP -.->|uses| PLATFORM
```

_Figure 1. Layered architecture: four layers and the game module. The dashed arrows, `core/types` and the Tool logic box are refinements to the original diagram made on 24.11.2026._

Game-specific data (the palette, surface flags, directory paths, compile profiles and the default texture `e2u1/mine10_1`, as in Qoole) lives in the `game/q2` module. It corresponds to the `Quake2` implementation of Qoole's `Game` class, but v1 has no other games.

**Technologies:** TypeScript (`strict`), Vite, raw WebGL2 without a 3D library (the rendering is narrow and fully controlled), Solid 2 for the panels, Vitest and Playwright for tests, and Emscripten for the Q2 tools. The math is our own code: float64 in the core, and `Float32Array` only in GPU buffers. Versions, purposes and constraints are described in [10-stack.md](10-stack.md).

```text
src/
  main.ts         start-up: creates the layer objects and wires them together
  core/types/     shared data model types (type declarations only)
  core/geom/      planes, windings, CSG, picking, BVH
  core/doc/       document model, commands, patches
  core/formats/   map, pak, pkz, wal, pcx, md2, def, pts, project
  game/q2/        Q2 constants and defaults
  app/            CommandBus and undo, selection and scope, settings, tool logic
  render/         WebGL2, shaders, view drawing
  platform/       files, OPFS, IndexedDB, worker clients
  ui/             panels, view input and cameras
workers/          texture conversion, qbsp3/qvis3/qrad3.wasm
tools/            C source of the Q2 compilers and their Emscripten build
tests/            E2E tests and test data
```

### Layer order and dependency rules

The diagram draws the platform below the core because the platform is closer to the browser than the core is. In terms of dependencies, the order from top to bottom is **UI → application → platform → core**, and the game module sits above the core but below the other layers. The "and on the core" part of the rule means that every layer may use the core directly.

| Layer       | Directories                        | May import                                          | May not import             |
| ----------- | ---------------------------------- | --------------------------------------------------- | -------------------------- |
| UI          | `ui/`                              | `app/`, `render/`, `platform/`, `game/q2/`, `core/` | `workers/` (messages only) |
| Application | `app/`                             | `render/`, `platform/`, `game/q2/`, `core/`         | `ui/`, `workers/`          |
| Platform    | `render/`, `platform/`, `workers/` | `game/q2/`, `core/` (internal limits below)         | `app/`, `ui/`              |
| Game module | `game/q2/`                         | `core/`                                             | everything else            |
| Core        | `core/`                            | only `core/` (internal order below)                 | everything else            |

- **Within the platform**, `render/` may import `platform/` (for example the texture cache in OPFS), but not the other way round. `workers/` is a bundle of its own: it may import `core/` and `game/q2/` modules (for example the `wal` and `pcx` parsers and the palette), but not `app/`, `ui/`, `render/` or `platform/`. Other layers do not import worker code. They start the worker (`new Worker(new URL(…))`) and talk to it with messages through the worker clients in `platform/`.
- **The core's internal order** is `core/types` ← `core/geom` ← `core/doc` ← `core/formats`. Without it there would be a cycle: commands (`core/doc`) run CSG (`core/geom`), and CSG uses the document model's types (`Plane`, `Face`, `FaceTexture`). That is why the data model types live in the `core/types` module, which contains type declarations only and is imported with `import type`. `core/formats` is at the top because the parsers produce a `MapDocument`.
- **Within a layer**, imports are free (for example between `ui/` panels and views), except for the platform and core limits listed above.
- **Start-up:** `src/main.ts` is the Vite entry and the only file that may import every layer. It creates the CommandBus, the renderer and the file services, and wires them together.
- **Patches to the renderer:** the renderer's interface accepts only core types (`MapDocument`, `Patch`, camera data). The application reports changes as a subscription, and `main.ts` (or a UI view) subscribes the renderer. So `render/` does not import `app/`.
- **Tools are split in two.** The tool modes' state machine and logic, that is, which command a drag or click produces and what the preview shows, live in `app/` and can be tested in Node. The `ui/` views convert pointer and key events into world coordinates, handle the cameras and pass the events to the active tool.
- **Enforcement:** the rules are enforced by ESLint's path-based import restriction. In addition, `core/` and `game/q2/` are compiled as a tsconfig project without the `DOM` library and without global `@types` packages, because DOM and WebGL types are global and do not come from imports. The tools and their settings are described in [10-stack.md](10-stack.md).

## Data model

The document is a tree whose nodes are groups, entities or brushes. The solution is the same as in Qoole, where one `Object` class can contain children, a brush (`Geometry`) or an entity (`Entity`). In the browser version, the node kinds are separated into type-safe shapes. Each node has a persistent id that undo, selection and the render cache use. The types below live in the `core/types` module.

```typescript
type Id = string; // nanoid, stays the same across saves
type Vec3 = [number, number, number]; // float64, Q2 coordinates (Z up)

interface Plane {
  n: Vec3;
  d: number;
} // n·p = d, normal points outwards

interface FaceTexture {
  name: string; // e.g. "e1u1/floor1_3" without the .wal extension
  offset: [number, number]; // xoff yoff
  rotation: number; // degrees
  scale: [number, number]; // xscale yscale
  contents: number; // CONTENTS_* bit field
  flags: number; // SURF_* bit field
  value: number; // e.g. light intensity
  attribsInFile: boolean; // contents flags value were present in the .map that was read
}

interface Face {
  points: [Vec3, Vec3, Vec3]; // define the plane as in .map
  tex: FaceTexture;
}

interface BrushNode {
  kind: 'brush';
  id: Id;
  faces: Face[];
}
interface EntityNode {
  kind: 'entity';
  id: Id;
  props: [string, string][];
  children: Id[];
}
interface GroupNode {
  kind: 'group';
  id: Id;
  name: string;
  props: [string, string][];
  children: Id[];
  locked?: boolean;
  hidden?: boolean;
} // props: other keys of the func_group
type MapNode = BrushNode | EntityNode | GroupNode;

interface MapDocument {
  nodes: Map<Id, MapNode>;
  parent: Map<Id, Id>;
  worldspawn: Id; // always present, root node
}
```

Design decisions:

- **A brush's truth is its set of planes, not its vertices.** The stored data is three points per face, as in the `.map` file. Polygons, vertices and edges are a derived cache, computed by clipping a large cube with the planes. Qoole stores a B-rep model (vertices, edges, polygons and planes) and maintains its integrity separately (`IntegrityCheck`). The plane model removes that source of errors, and lossless saving comes for free.
- **Properties as an ordered list.** Entity key–value pairs are kept in their original order, including unknown keys. Opening and saving a file then changes nothing.
- **No local transform matrices.** In Qoole every node has its own `TransSpace`, and coordinates are converted to absolute only when saving (`TransObj2Abs`). In the browser version all coordinates are world coordinates, which simplifies CSG and picking. Moving a group is a command that moves every child.
- **Groups in `.map` files as `func_group` entities.** Q2's `.map` format has no groups, but qbsp3 moves the brushes of a `func_group` entity into worldspawn (`bsp/qbsp3/map.c`), and the game code treats the class like `info_null`. Other editors recognise the same convention. Each group is written as its own `func_group` entity containing the group's direct brushes. The editor's data is stored in keys that start with an underscore, which the game ignores (`g_spawn.c`): `_joole_id`, `_joole_name`, `_joole_parent` (the parent of a nested group), `_joole_locked` and `_joole_hidden`. Entities that belong to a group get the key `_joole_group`. When reading, the keys are turned back into the tree structure. A `func_group` without these keys (for example from another editor) is imported as a group, and its other keys are kept in the `GroupNode.props` list. The primary save format is still the own JSON project format, which keeps all editor data (see File formats).
- **Brush entities** (`func_door` etc.) are `EntityNode`s with brushes as children. Point entities have no children, and their position is in the `origin` property.

## File formats

The editor reads the binary and text formats listed below plus its own project format, and it writes `.map` and project files. All parsers are pure TypeScript functions (an `ArrayBuffer` or `string` in, a data structure out), so they can be tested in Node without a browser. The binary formats are little-endian.

| Format              | Direction    | Structure                                                                                                                                                               | Notes                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| ------------------- | ------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `.map`              | read + write | Text: entities `{ "key" "value" … { brush } }`, a brush face `( x y z ) ( x y z ) ( x y z ) texture xoff yoff rot xscale yscale [contents flags value]`                 | The last three fields are optional. If they are missing, qbsp3 takes the defaults from the `.wal` header. The editor writes them if they were in the file that was read (`attribsInFile`), if they differ from the texture's defaults, or if the texture cannot be found, in which case the defaults are unknown. qbsp3 reads the plane points and the `xoff`, `yoff` and `rot` values as integers (`atoi`) but the scale as a float (`bsp/qbsp3/map.c`), see below. `//` comments are allowed. |
| `.pak`              | read         | Header `PACK`, directory offset (int32), directory length (int32). An entry is 64 bytes: name (56 bytes), position (int32), length (int32).                             | Uncompressed, so files are read directly with `Blob.slice` without loading the whole pak into memory. Files are looked up in the same order as in the game engine (see Mods below).                                                                                                                                                                                                                                                                                                             |
| `.pkz`              | read         | A ZIP archive (a q2pro extension). The central directory is read from the end of the file, and files are uncompressed (stored) or deflate-compressed.                   | Parsing the directory and headers is pure core code. Deflate decompression is done in the platform layer with the browser's `DecompressionStream('deflate-raw')` API, and the decompression function is passed to the parser as a parameter, because the core does not use browser APIs. The file is read in chunks with `Blob.slice`, like `.pak`. ZIP64 and encrypted archives are not supported.                                                                                             |
| `.wal`              | read         | A 100-byte header: name (32), width, height, 4 mip offsets, next name in the animation chain (32), flags, contents, value. Then 8-bit indexed pixels.                   | The editor uses only mip 0 and lets WebGL generate the mipmaps. The header's flags, contents and value are the face defaults.                                                                                                                                                                                                                                                                                                                                                                   |
| `pics/colormap.pcx` | read         | The last 768 bytes of the PCX are a 256-colour RGB palette.                                                                                                             | The palette converts `.wal` textures to RGBA8. Index 255 is not transparent in Q2, so no alpha channel is used.                                                                                                                                                                                                                                                                                                                                                                                 |
| `.md2`              | read         | Header `IDP2`, version 8, frames and GL commands                                                                                                                        | Optional. Shown as a wireframe preview of point entities (frame 0, see md2 preview below). Qoole showed md2 models as wireframes (`Quake2::LoadModel`).                                                                                                                                                                                                                                                                                                                                         |
| entity definitions  | read         | Radiant's `/*QUAKED class (r g b) (min) (max) FLAG1 FLAG2 … description */` blocks. The Q2 definitions are generated from the game code (see Entity definitions below). | The properties panel, colours, box sizes and spawnflag checkboxes come from here. Qoole's equivalent is its own typed format (`EntList`: VEC, INT, STR, FLAGDEF, COLOR …), so the editor's internal model supports the same types.                                                                                                                                                                                                                                                              |
| `.lin`              | read         | Lines of the form `x y z`                                                                                                                                               | qbsp3's leak path, shown as a line in every view (compare Qoole's `LoadLeakFile`). Verified against `leakfile.c` 25.11.2026: qbsp3 writes the pointfile as `<map>.lin`, not `.pts` (the Q1 convention); the line format is identical.                                                                                                                                                                                                                                                           |

The `.map` writer turns numbers into text like this: integers without decimals, and other numbers with at most six decimals and no trailing zeros. The writer's output form is called _canonical_. A grid-aligned brush therefore produces the same lines as the original file, if the file was already in canonical form.

**Integer plane points.** The original qbsp3 reads plane points with `atoi`, so decimals are truncated, and the compiled brush may differ from the editor's brush or break. The data model and the project file keep points at float64 precision. Export to a `.map` file and compilation, however, convert every face whose points are not integers into three integer points that define the plane closest to the original. The converted brush is checked (valid and convex). If the conversion breaks the brush or moves its vertices by more than the `POINT_EPS` tolerance, the brush is flagged and the user sees a warning before the export. The clipboard and prefabs keep full precision (at most six decimals), because other editors accept decimals. In addition, Joole's WASM qbsp3 gets a documented fix that reads the points as floats (`atof`). The export does not rely on it, though, so that maps also compile with the original tools.

**Texture offset and rotation.** qbsp3 truncates the decimals of the `xoff`, `yoff` and `rot` values. The values that were read are kept as they are, so that saving is lossless, but rendering and the texture tools use the truncated value, so that the editor shows the same as the game. A warning is shown for faces whose values have decimals. The editor's own operations, including texture lock, always produce integers, and their rounding error counts towards texture lock's 0.5-texel error limit.

**Round-trip criterion** (read → write → read): the data structure must be identical for every test map. The text must be the same line by line, apart from comments and whitespace, when the file is already in canonical form and its plane points are integers (as in every map that compiles correctly with the original qbsp3). Other files are normalised on the first save, after which the round trip produces the same text.

**Own project format (`.joole.json`).** The project is the primary save format, and `.map` is an export format for the compiler and other editors. Ctrl+S saves the project. The `.map` is written separately with the _Export_ command and automatically before compiling. The project stores everything that a `.map` file loses:

```json
{
  "format": "joole-project",
  "version": 1,
  "game": { "baseDir": "baseq2", "modDir": "mymod" },
  "document": {
    "worldspawn": "w0",
    "nodes": [
      { "kind": "entity", "id": "w0", "props": [["classname", "worldspawn"]], "children": ["g1"] },
      {
        "kind": "group",
        "id": "g1",
        "name": "Entrance",
        "props": [],
        "children": ["b1"],
        "locked": false,
        "hidden": false
      },
      {
        "kind": "brush",
        "id": "b1",
        "faces": [
          {
            "points": [
              [0, 0, 0],
              [0, 64, 0],
              [64, 0, 0]
            ],
            "tex": {
              "name": "e1u1/floor1_3",
              "offset": [0, 0],
              "rotation": 0,
              "scale": [1, 1],
              "contents": 0,
              "flags": 0,
              "value": 0,
              "attribsInFile": false
            }
          }
        ]
      }
    ]
  },
  "editor": { "grid": 8, "textureLock": true, "cameras": {}, "compileProfile": "normal" }
}
```

- The nodes are a flat list, and the tree structure comes from the `children` fields. The format corresponds directly to the data model's `MapDocument`.
- Numbers are stored with JavaScript's default conversion, which keeps a float64 value exactly, so opening and saving changes nothing.
- `version` increases with every incompatible change. The reader runs migration functions from the old version to the newest, and there is a test file for every version.
- Textures are not embedded in the project. They are referenced by name from the game directory.
- The `.map` export writes groups as `func_group` entities (see Data model), so a `.map` can also be imported without losing the groups.

**Mods.** The game settings specify `baseq2` and an optional mod directory (for example `rogue`, `xatrix` or one's own). Files are looked up in q2pro's order (`ext/q2pro/src/common/files.c`, `add_game_dir` and `pakcmp`). It is a superset of vanilla Q2's order: first the mod's packages, then the mod's loose files, then `baseq2`'s packages and finally `baseq2`'s loose files. Within a directory, packages are sorted so that `.pak` and `.pkz` files whose names start with `pak` come first in numerical order, and the rest follow in alphabetical order (case-insensitive). The lookup runs in reverse order, so the package sorted last is searched first. Vanilla Q2 (`ext/Quake-2/qcommon/files.c`, `FS_AddGameDirectory`) reads only the files `pak0` to `pak9` and searches the highest number first, so the result is the same on vanilla installations. The orders were verified on 24.11.2026. The texture browser shows the mod's textures as a root folder of their own and marks which source each texture comes from.

**Entity definitions.** Vanilla Q2's definition file `q2.def` is generated with a script from id's GPL-licensed game code (`ext/Quake-2/game/*.c`, 148 `/*QUAKED*/` blocks). The approach is the same as in id's QuakeEd, which read the definitions directly from the game's source code (`ext/Quake-2-Tools/qe4/eclass.c`, `Eclass_InitForSourceDirectory`). The generated file is committed to the `game/q2/` directory with provenance notes, and q2pro's game code (`ext/q2pro/src/game`) is used for comparison. For a mod, the user can load their own `.def` file or select the mod's `.c` source files, from which the blocks are extracted with the same parser. A mod's definitions override vanilla classes with the same name.

**md2 preview.** QUAKED blocks do not contain a model path. That is why `game/q2` contains a class-to-model table for the vanilla classes, compiled from the spawn functions in the game code (`gi.modelindex("models/…")`). The model is shown as a wireframe of frame 0, as in Qoole, and other classes are shown as a box of the size given in the definition.

## Geometry core

The geometry core (`core/geom`) is a dependency-free TypeScript library that computes at float64 precision and is never called directly from the UI, always through commands. In Qoole, the equivalent functionality is in `Geometry.cpp` (about 2,800 lines). The principles of the algorithms are taken from there, but the implementation is based on the plane model.

The tolerances are constants in one place: `PLANE_EPS = 1e-4` (classifying a point against a plane) and `POINT_EPS = 1e-3` (merging vertices). A brush is valid when its volume is greater than 0, it has at least four faces and no face is redundant. The winding order of real `.map` files matches the outward-normal convention: the brushes of id's released map sources validate under it (verified with `JOOLE_MAPS_DIR` on 24.11.2026). A plane that duplicates another within `PLANE_EPS` counts as redundant, because clipping never empties it but it still corrupts the volume sum (verified against the implementation on 24.11.2026). Every operation returns either valid brushes or an error, never broken geometry.

| Operation                     | Qoole equivalent                                    | Algorithm                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| ----------------------------- | --------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Building polygons             | `ConstructEdgeList`, `ConstructPlaneList`           | For each plane, a large square (winding) is created and clipped by all the other planes. A face that ends up empty is redundant and is removed.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| New brush                     | prefabs, `MakeSegment`                              | A box is dragged in a 2D view, and its height comes from another view or from a default. The primitives are box, wedge, n-sided cylinder, cone and an approximate sphere.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| CSG subtract                  | `CSGSubtract`                                       | Each plane of the cutter splits the target in two: the part outside the plane becomes a new brush, and the part inside continues to the next plane. Finally, the part left inside is discarded. New faces get the cutter's texture. The selected brushes are the cutters, and the operation is applied to every overlapping non-selected brush in the current scope (verified in Qoole `OpCSGSubtract` on 25.11.2026).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| CSG intersect                 | `CSGIntersect`                                      | The selected brushes are replaced by one brush containing their common volume. The brushes' plane sets are merged, duplicate planes are kept once, and redundant faces are removed (selection behaviour verified in Qoole `OpCSGIntersect` on 25.11.2026).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| Hollow                        | `HollowInward`, `HollowOutBrush`                    | Each face becomes a shell of thickness d (8 units by default, as in Qoole), either inwards or outwards. The implementation is a subtraction: a copy moved inwards is subtracted from the original.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| Plane clip                    | `PlaneClip`                                         | The plane is given in a 2D view by two points and the view's depth axis. Modes: keep the front side, the back side, or both as separate brushes.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| Mirror and flip               | `OpPlaneMirror`, `OpPlaneFlip`                      | The points are mirrored, and the point order of each face is reversed so that the normal still points outwards. Flip acts in place across the axis plane through the selection center; Mirror duplicates the selection and flips the copies, which become the new selection (source-verified in `QooleOp.cpp` on 25.11.2026). Rotate 90° is an exact quarter turn about Z through the selection center, keeping integer plane points integral.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| Vertex, edge and face editing | `MoveVertex`, `MoveEdge`, `MoveFace`, `BreakPlanes` | A derived vertex is moved, and the planes of the touching faces are recomputed. If a face is no longer planar, it is split into triangles, as in Qoole's `BreakPlanes`. Finally, convexity is checked. If the result is not valid, the move is rejected and the view shows it as a dashed `vp-invalid` line (orange, because red is reserved for selection). In the plane-first model the operation is one unified `moveVertices`: a face none of whose vertices move is unchanged, a fully moving face translates its plane, a partly moving triangle is recomputed through the moved points, and a larger face keeps its plane for the unmoved bulk plus one triangular plane per moving vertex, extracted sequentially in the order the positions were given until the residual loop becomes a triangle (source-verified against `Geometry::BreakPlanes` on 25.11.2026). Half-space intersections are convex by construction, so validation reduces to the standard brush validity check. |
| Move, rotate, scale           | `OpSelectionMove`, `Rotate`, `Scale`                | A 4×4 matrix is applied to all face points. With texture lock on, the texture parameters are recomputed (see Textures).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |

In the 2D views, a point's position snaps to the grid (1, 2, 4 … 256 units, 8 by default). Grid-aligned brushes are written as integer points, which avoids qbsp3's precision problems. After a rotation, the plane points are rounded to the grid only if the user chooses the _Snap to grid_ command, because automatic rounding can make a brush non-convex.

The approximate sphere primitive is a convex ring-and-pole construction whose equatorial vertex count is half the requested face count. Following Qoole's prefab menu, sphere detail is not a free numeric field: the UI offers exactly 14, 18, 20 and 26 sides, and the number is the exact triangular-face count. The vertices are rounded to integer points like the other primitives. Until the multi-view height workflow arrives, a brush drawn in a 2D view receives a depth of at least 64 units perpendicular to that view: the smallest multiple of the grid that reaches 64, placed so that both depth faces lie on grid lines (26.11.2026). Every bound of a painted brush is a grid multiple at any grid size, and the in-plane drag already snapped to the grid in v1.0. While painting, the ghost box is drawn in every orthographic view with its extents labelled, the active view's title bar shows the full size, and a small `vp-handle` cross marks the snapped point under the cursor. The snap cursor, the paint box and the clip line depend on hover pointer events reaching the tools; browsers report `button` as -1 on every `pointermove`, so tools must key their drag state off their own mode, not the event's button (root cause of the invisible v1.0 paint preview, verified in Chromium on 26.11.2026).

Editing feedback uses the same incremental GPU cache as document edits: selected brush corners carry small cross handles, brush-tool drags show a red wireframe ghost, and only patch-affected brush ranges are rebuilt. The drag-bandwidth benchmark remains a hardware reference measurement for P5.6; SwiftShader numbers are not meaningful for the 8 ms target.

Clipboard editing serialises the selected brushes in clipboard mode (full float precision). Pasted brushes always receive fresh nanoids; duplicate offsets the copy by one grid step in X and Y. The interoperability check is at the format level in this phase: the emitted text is canonical Q2 `.map`, and the automated round trip parses it back without loss.

Project saving is implemented as versioned `joole-project` JSON with exact JSON float round trips and a migration chain entry point. Ctrl+S uses the File System Access save picker in Chromium and the download path elsewhere or when the picker is unavailable; the editor settings (grid size, panel layout, thumbnail size, theme) and recent-file metadata are persisted in OPFS as one merge-safe object — a partial update never overwrites the other keys. Exporting `.map` remains a separate writer path with integer-point warnings.

Autosave writes the current project to OPFS every 30 seconds once a command has made it dirty, and again on `pagehide`. The dirty flag is cleared only by an explicit project save/download. On start-up, a dirty autosave produces a recovery prompt; accepting loads it as `recovered.joole.json`, and discarding clears the recovery metadata.

The qbsp3 oracle is built with Emscripten without `DOUBLEVEC_T`: the upstream makefile defines it for native double-precision experiments, but the wasm build crashed while parsing with that ABI-altering typedef. The browser/editor geometry core remains float64 independently of the oracle. The committed wasm output was rebuilt twice on 25.11.2026 and was bit-for-bit deterministic.

## Rendering with WebGL2

All four views are drawn into one WebGL2 context and one `<canvas>` element using `gl.scissor` and `gl.viewport`. Textures and buffers are then shared between the views, and four browser contexts are not used up. Qoole's `QDraw` abstraction (OpenGL, Glide, DirectX, MGL, software rendering) is replaced by a single renderer.

**Geometry cache.** Each brush's polygons are computed once after a change (a dirty flag keyed by the brush id). The polygons are fan-triangulated and collected into VBOs separated by texture. A change updates only that brush's share (`bufferSubData` and a free-range list). Vertex format: position (3×f32), UV (2×f32), normal (3×i8), brush index (u32) for picking and selection highlighting. The UV is stored in texels and divided by the bound texture's size in the shader, so a texture that finishes loading needs no geometry rebuild. The brush index also addresses a per-node state texture (selected, point entity) that the shaders read.

**2D views (top, front, side).** Orthographic projection on the XY, XZ and YZ axes. The screen axes follow the Radiant convention: Top looks down with +X right and +Y up, Front looks along +Y with +X right and +Z up, and Side looks along −X with +Y right and +Z up, so no view is mirrored. The grid is drawn procedurally in a fragment shader as a view-sized quad, and grid lines fade out when their spacing is under 4 pixels. Brushes are drawn as wireframes from the edge lists, entities in the colour from the definition file and selected objects in red. Until the entity definitions (phase 4), a point entity is a 16-unit box around its `origin` in `vp-entity`. Line width is done with instanced quads, because `gl.lineWidth` is limited to one pixel on most platforms.

**3D view.** A perspective camera and a fly camera (WASD and mouse look). Fly mode is active only while the pointer is locked (middle-click in the view, 26.11.2026), so WASD does not clash with the tool shortcuts (for example S = select). The right mouse button does nothing in the 3D view; the mouse wheel moves the camera forward and backward. Modes: wireframe, flat colour and textured. In textured mode, a face's brightness depends on its normal so that shapes stand out without lighting. `SURF_TRANS33` and `SURF_TRANS66` faces are drawn transparent and last, `SURF_SKY` in a sky colour, and `SURF_NODRAW`, clip and hint dimmed or hidden depending on a setting. Distant brushes are culled by the view frustum using the brushes' bounding boxes.

**Textures.** A `.wal` is converted to RGBA8 with the palette in a Web Worker and uploaded as a separate `WebGLTexture` (`REPEAT`, mipmaps, `NEAREST_MIPMAP_LINEAR` for an authentic Q2 feel). Textures are loaded lazily: only when they are needed in a view or in the texture browser. Until then, a checker pattern is used. Converted textures are cached in OPFS.

**Picking.** Picking is done on the CPU. A ray is intersected with the half-spaces of the brush's planes (the same principle as Qoole's `HitGeometry`). Brushes are fetched from a dynamic BVH that is updated with the changes. In the 2D views, a hit means the nearest edge within 4 pixels or the brush that contains the point. Repeated clicks at the same spot cycle through overlapping brushes (Qoole's `Selector`). CPU picking is chosen over a GPU id buffer because the same code also serves vertex and face editing and the tests.

**Frame loop.** Drawing happens only when something changes (the document, a camera or the pointer), not continuously in a `requestAnimationFrame` loop. That way a laptop's battery does not drain while the editor is open.

## Textures and surface properties

UV coordinates are computed exactly as in qbsp3, so that the editor's view and the game show the same thing. The port was verified against `textures.c` on 24.11.2026: `rotate`, `shift` and `scale` are `vec_t` floats in `brush_texture_t` (rotation is divided by 180 in floating point, not integer arithmetic), and the base axis vectors of the ceiling are the same as the floor's. The base axis closest to the face normal is chosen from a table of six axes (floor, ceiling and four walls). The axes are then rotated by the `rotation` angle, divided by the `scale` values and shifted by the `offset` values. Finally, the result is divided by the texture's width and height. The function `texAxes(plane, tex)` is in the core, and both the renderer and texture lock use it.

**Texture lock.** On move and rotate, the old texture axes are transformed with the same matrix, and new `offset`, `rotation` and `scale` values are solved from them (compare Qoole's `FaceTex::Transform` and `lockTex`). Quake's parameter form cannot represent shear. If the solution's error exceeds 0.5 texels, the face is flagged and the user sees a warning. The implementation transforms the qbsp3 axes with the inverse transpose of the matrix, solves rotation in the new base frame as `atan2(σ·u2, u1)` with the sign coupling σ of the base vectors, applies the handedness correction of Qoole's `DeriveCoordSys` as a negative t scale when needed, anchors the offsets at the face centroid and quantises rotation and offsets to integers (verified against `FaceTex::Transform` and `DeriveCoordSys` on 25.11.2026). A move with lock on is exact when the new offset is an integer (for example a grid-aligned move with scale 1 or 0.5). Otherwise the offset is rounded to qbsp3's integer form, and the error is shown with the same warning (see Texture offset and rotation).

**UV parity verification (25.11.2026).** P3.11 proved the gate's "textures look the same in the editor and in the game" in both its halves. The automated half compiles `tests/fixtures/uvparity.map` with the qbsp3 wasm oracle, parses the texinfo lump of the `.bsp` and compares its `vecs` with `texAxes` for every source face in both directions; the fixture exercises rotation quadrants, non-uniform and fractional scales, negative offsets, a sloped prism plane and decimal offsets and rotations, so the `atoi` truncation rule decides the match. The manual half compiled `tests/fixtures/parity-room.map` and compared it face by face between the editor's 3D view and q2pro: the rotated floor and ceiling, the stretched and flipped walls and the offset pillar all matched, and parity is proven.**Texture tools** (Qoole's `OpTextureApply`, `ApplyFace`, `FaceManip`, `BrushManip`):

- setting the texture for a whole brush or the selected faces, and picking a texture from a face with an eyedropper. Clicking a texture in the texture browser sets it as the current texture and applies it immediately: to the picked faces in the texture tool, or to every face of the selected brushes including the brushes inside a selected group or brush entity. Clicking the active texture again adds no undo step (26.11.2026).
- shifting and rotating with the arrow keys by the grid step, fit to face, justify to an edge, reset to defaults
- texture browser: a folder tree (`textures/e1u1` …), search by name, an in-use filter, previews and sizes

**Surface properties** are edited in a per-face panel as checkboxes. The values are constants from Q2's `qfiles.h`. The panel shows whether a value differs from the `.wal` texture's default (Qoole's `OpModSurfaceAttrib` and `OpModContentAttrib`).

| Group         | Flags (hexadecimal value)                                                                                                                                                                                                                                         |
| ------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Surface flags | LIGHT 0x1, SLICK 0x2, SKY 0x4, WARP 0x8, TRANS33 0x10, TRANS66 0x20, FLOWING 0x40, NODRAW 0x80, HINT 0x100, SKIP 0x200                                                                                                                                            |
| Contents      | SOLID 0x1, WINDOW 0x2, AUX 0x4, LAVA 0x8, SLIME 0x10, WATER 0x20, MIST 0x40, AREAPORTAL 0x8000, PLAYERCLIP 0x10000, MONSTERCLIP 0x20000, CURRENT\_0…CURRENT\_DOWN 0x40000–0x800000, ORIGIN 0x1000000, DETAIL 0x8000000, TRANSLUCENT 0x10000000, LADDER 0x20000000 |
| Value         | an integer; with the LIGHT flag, the light intensity                                                                                                                                                                                                              |

The values were verified on 24.11.2026 against Quake-2-Tools' `common/qfiles.h`, and they match it. Only `CONTENTS_MONSTER` (0x2000000) and `CONTENTS_DEADMONSTER` (0x4000000) are missing from the table. They are runtime values of the game and are not set on brushes, so the editor does not show them.

## Editor features and UI

The default layout has four views in a 2×2 grid (3D, top, front, side), a dock on the right with collapsible Properties and Textures sections — the texture list has a thumbnail-size slider — and a bottom panel with the Tree, Prefabs and Log tabs. The top of the properties panel shows the selection's texture (or "Multiple textures"). The panel borders can be moved, and a single view can be maximised to fill the workspace with F1–F4 (3D, Top, Front, Side); the same key restores the grid. Settings → Layout can rearrange this fixed set in bounded ways: right-section and bottom-tab order/visibility, whole right/bottom dock visibility and the quad/maximized viewport arrangement. A visible dock must keep at least one visible section/tab. There is no free docking or floating-window model. Qoole's MFC docking (`Interface2/`) is replaced by CSS Grid. The panels are Solid 2 components. The views are one canvas that the UI library does not render. The UI's look, components, colours, and language and voice are defined in the design system ([design-system/README.md](design-system/README.md)), and the UI text is in English.

**Tool modes** (one at a time, shortcut in parentheses):

| Mode                                                   | Behaviour                                                                                                                                                                                           | Qoole equivalent                            |
| ------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------- |
| Select (S)                                             | click, Shift adds to the selection, box drag, move by dragging, handles for scaling, Ctrl+drag rotates                                                                                              | `OpSelect*`, `OpSelectionMove/Rotate/Scale` |
| Brush (B)                                              | dragging in a 2D view creates the chosen primitive                                                                                                                                                  | prefabs, `QPrefbVw`                         |
| Entity (E)                                             | a click creates an entity of the chosen class. A brush class (`func_*`, `trigger_*`) turns the selected brushes into an entity                                                                      | `QEntSel`                                   |
| Clip (C)                                               | two points in a 2D view, Enter clips, Tab switches the side to keep                                                                                                                                 | `OpPlaneClip` (scissors icon)               |
| Vertex and edge (V, pressing again switches), face (F) | handles for the derived elements, dragging snaps to the grid                                                                                                                                        | `MoveVertex`, `MoveEdge`, `MoveFace`        |
| Texture (T)                                            | selecting a face in the 3D view, setting and adjusting its texture; the picked faces are highlighted in every view, and the Properties panel steps through the brush and its faces with ◀ ▶ buttons | `QPropSrf`, `QPropTex`                      |

**Entity picking and movement.** Point entities are pickable in the orthographic and perspective views by their visible helper representation — md2 wireframe bounds first, then the definition bounding box, then the symmetric 8-unit fallback, shared by picking, marquee selection, framing and the renderer's fallback box so hit volume and visuals cannot drift (repaired in T3.1; the T2.2 implementation had kept a fixed ±8 cube). Repeated plain clicks cycle overlapping brush/entity hits in 3D exactly as in 2D (28.11.2026). Moving a point entity rewrites its `origin` key in the same undoable command as any brush motion in a mixed selection; rotation and scale transform the origin as a position. Brush-first picking is preserved for brush entities: the first click picks the child brush, a repeated plain click escalates to the containing brush entity, and dragging the entity moves all child brushes together (27.11.2026).

**2D overlap cycling.** Orthographic hits at the same position form an ordered candidate list. Near-edge candidates remain ahead of interior-only candidates so edges stay easy to select; inside each group the closest brush to the viewer comes first, followed by planar edge distance and a stable id tie-breaker. A repeated plain click advances through the whole list. If the pointer is pressed on an already selected object and the gesture becomes a move/rotate/scale drag, the drag keeps that object rather than advancing the cycle (27.11.2026).

**Commands in menus and as shortcuts:** cut, copy, paste and duplicate (as `.map` text on the clipboard, so transfer to another editor works). Also CSG subtract, CSG intersect, hollow inwards and outwards, mirror X/Y/Z, rotate 90°, group and ungroup, hide and show, lock, and grid size \[ and \]. The views have a right-click context menu with Add Brush, Add Entity and Apply Entity → category → class.

**Keyboard shortcut map (defined in P2.5):** tool keys are S, B, E, C, R, V, F and T as above (R rotate added in T3.3, X scale — done in T3.4); grid size is \[ and \]; N steps to the next leak point. Tab in the texture tool steps the face focus forward and Shift+Tab backward, in the Properties ◀ ▶ order (27.11.2026). Space frames the selection in the hovered view so it fills about half of it (the last 2D view when the pointer is over 3D; 27.11.2026). Every colour token is configurable per theme in Settings → Colors, stored as sparse overrides applied as inline custom properties; users may choose unreadable colours and Reset colours — clearing both themes — is the way back (27.11.2026). The bottom panel starts collapsed for everyone, shows only its tab strip, expands when a tab is clicked and never opens by itself; new log errors are counted on the Log tab (27.11.2026). The texture tool's focused face is outlined and filled in the new `vp-face` yellow rather than selection red, the one exception to the red-only selection rule (27.11.2026). The highlight fill and outlines float 0.05 units above the face along its outward normal and the fill is drawn double-sided, because brush windings are clockwise viewed from outside and a coplanar fill otherwise loses the depth test or is culled — the T1.3 highlight never rendered at all before this fix. Delete and Backspace delete the selection (26.11.2026). Platform-convention command shortcuts use Ctrl on Windows/Linux and Cmd on macOS: Ctrl/Cmd+Z undo, Ctrl/Cmd+Shift+Z and Ctrl/Cmd+Y redo, Ctrl/Cmd+S save, Ctrl/Cmd+X cut, Ctrl/Cmd+C copy, Ctrl/Cmd+V paste, Ctrl/Cmd+D duplicate, Ctrl/Cmd+H hide and Ctrl/Cmd+L lock. Plain tool keys do not fire while 3D fly mode owns WASD: in pointer-lock mode W, A, S and D are checked before every shortcut, so S moves the camera backwards instead of choosing the Select tool (27.11.2026). Text-entry controls are never intercepted.

**Tree view and entering a group.** The side panel's tree shows worldspawn, entities and groups, and nodes can be moved by dragging (Qoole's `QTrView` and `OpTreeViewDragMove`). Double-clicking enters a group, so that selection and new brushes are limited to it and the rest of the map is dimmed. This is Qoole's _scope_ concept (`OpScopeChange`).

**Entity panel.** A class picker in two steps, a category and then a class, as in Qoole. The categories come from the class-name prefix (in vanilla Q2: `ammo_`, `func_`, `info_`, `item_`, `key_`, `light`, `misc_`, `monster_`, `path_`, `point_`, `target_`, `trigger_`, `turret_`, `weapon_`; classes without a prefix, such as `worldspawn` and `viewthing`, go under Misc), and classes are listed by their definition names (for example `func_door_secret`). Choosing a brush class turns the selected brushes into that entity. `worldspawn` can be selected in the tree and edited with the same key table, but its class is fixed and the class selectors are hidden. Below it is a form based on the definition file: `spawnflags` as checkboxes, `_color` as a colour picker, `angle` as a compass and `target`/`targetname` as a drop-down of the names that exist in the map. Every documented key is shown as a row even when absent; an absent row is only a virtual placeholder and is not written back until edited, so opening and saving a sparse map cannot backfill it. Numeric defaults stated in QUAKED key documentation are extracted as panel hints, while only a smaller implementation-verified table is physically inserted at entity creation or reclassification — release 3.21 proves some QUAKED prose stale (`func_button` wait 3 rather than 1, and plat acceleration uses scaled key units). Compiler-verified light keys (`light`, `_color`, `style`, `_cone`, target/angle targeting) are part of the metadata because qrad3 reads them although the QUAKED block mentions them only in prose. Below the form is a raw key–value table for editing unknown keys. `target` links between entities are drawn as lines in the 2D views.

**Prefabs.** The selection can be saved as a prefab (a `.map` snippet in OPFS) and dragged from the prefab browser into a view (Qoole's `QPrefMgr`).

## Commands, undo/redo and file handling

All document changes go through a single `CommandBus`, and no UI code changes the document directly. Qoole has about 30 `Operation` subclasses and an `OpManager`, and most of them store the old objects and swap them back on undo (`OpObjModification::SwapObjs`). The browser version generalises the same model into a single mechanism.

```typescript
interface Patch {
  // the effect of one command
  before: Map<Id, MapNode | null>; // null = the node did not exist
  after: Map<Id, MapNode | null>; // null = the node was removed
  parentBefore: Map<Id, Id | null>;
  parentAfter: Map<Id, Id | null>;
}
interface Command {
  label: string;
  mergeKey?: string;
  run(doc: Readonly<MapDocument>): Patch;
}
```

- **Undo** applies the `before` state and **redo** the `after` state. Nodes are immutable objects, so a snapshot is cheap: unchanged nodes are not copied.
- **Merging:** commands produced during the same drag that share a `mergeKey` are merged into one undo step.
- **History** is unlimited, but memory use is capped (256 MB estimated by default). The oldest steps are dropped, but the newest step is always kept, even if it alone exceeds the limit, so the last operation can always be undone.
- **Memory estimate:** each step on the undo and redo stacks is charged for the node versions in its patch that are not in the current document (unchanged nodes shared with the document cost nothing). The bytes come from a fixed structural formula: a per-node overhead, plus per face (points, texture name, numeric fields) for brushes, plus the key and value string lengths for entities and groups. The constants are defined in one place and calibrated once against a Chrome heap snapshot. The estimate is deterministic and testable in Node; it is approximate by design.
- **Selection** is not part of the document or the undo history, but undo restores the selection from before the command (compare Qoole's `OpSelectNewObjs`).
- Patches also go to the renderer, the BVH and the tree view as change notifications, so only the changed parts are recomputed.

**File handling in the browser:**

| Need                     | Chromium (Chrome, Edge)                                                                                                                 | Firefox, Safari                                            |
| ------------------------ | --------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------- |
| Choosing the game folder | File System Access API: `showDirectoryPicker()`, the handle is stored in IndexedDB, and permission is requested again on the next start | `<input type=file webkitdirectory>` or a single `pak0.pak` |
| Opening a map            | `showOpenFilePicker()`, and the file handle is remembered                                                                               | `<input type=file>` or drag and drop                       |
| Saving                   | Writing directly to the same file (`createWritable`)                                                                                    | Download (`<a download>`)                                  |
| Autosave                 | OPFS every 30 seconds and before the page closes                                                                                        | OPFS                                                       |
| Settings, recent files   | IndexedDB                                                                                                                               | IndexedDB                                                  |

Autosave records whether the document has unsaved changes since the last save or download. If OPFS holds an autosave with this flag set at start-up, the user is asked whether to restore it. This works the same way in every browser, including download-based saving, where no file timestamp is available. The application is a PWA and also works offline.

## Compiling and testing in the game

In v1, compiling is done in the browser with qbsp3, qvis3 and qrad3 compiled to WebAssembly. As a fallback, the `.map` is exported for compiling on the user's own machine. Qoole ran the same three programs as external processes with the parameter `%file%` and started the game with `+map %file%` (`Quake2::Quake2`, `QCompile`). A browser has no external processes, so:

1. **WASM compilation.** The tools' C code is compiled with Emscripten, and each tool runs in its own Web Worker. Input and output pass through Emscripten's in-memory filesystem: the `.map` goes in, and `.bsp`, `.lin` and `.prt` come out. The textures' `.wal` headers are given to the tools from the pak. Stdout is streamed to the log pane in real time. qvis3 and qrad3 can take minutes on large maps, so the user chooses a profile: _fast_ (qbsp3, qvis3 `-fast`, no qrad3), _normal_ or _final_ (qrad3 `-extra`). Verified 25.11.2026: the threaded builds use Emscripten pthreads (`threads.c` gained a modern POSIX section; the WIN32 and OSF1 sections predate it). The pool is preallocated (`PTHREAD_POOL_SIZE=8`); exceeding it deadlocks the nested workers, so the worker caps `-threads` at 8. The modules are served as static assets from `public/wasm/` because a pthread module spawns its workers from its own `import.meta.url`, which bundling breaks. `worker-src 'self'` in the CSP covers them; no `blob:` exception is needed.
2. **Threads.** qvis3 and qrad3 are multithreaded. WASM threads require `SharedArrayBuffer`, which in turn requires the COOP and COEP headers. The hosting must send them, and without them a single-threaded build is used.
3. **Leaks.** If qbsp3 finds a leak, the `.lin` pointfile is loaded automatically and the path is shown in every view. The _Next leak point_ command (N) moves the camera along the path.
4. **Testing in the game.** The finished `.bsp` is saved to the game folder's `baseq2/maps/` directory (Chromium) or downloaded. The game cannot be started from the browser, so the editor shows the command `+map <name>` to copy. The reference engine for in-game testing is q2pro (`ext/q2pro`). The compilers are id's original tools, so the BSP stays in the original format and within its limits, even though q2pro itself has higher limits. Embedding a browser-based Q2 port as a preview is a v2 matter.

The tools are compiled from id's original Quake-2-Tools source code (`ext/Quake-2-Tools`). Its file headers give the licence as "GPL v2 or later", which is compatible with Joole's `GPL-2.0-or-later` licence (verified on 24.11.2026). Only the changes Emscripten compilation requires and necessary bug fixes are made to the code (for example reading plane points with `atof`, see Integer plane points), and they are recorded in the README of the `tools/` directory. A single-threaded qbsp3 build for Node is made as early as phase 2, for tests and CI.

## Performance, testing and quality

The targets are sized so that a large Q2 map works on an integrated GPU. They are starting assumptions that will be checked with the first prototype.

| Metric                                          | Target           | Measured with                    | Where                                           |
| ----------------------------------------------- | ---------------- | -------------------------------- | ----------------------------------------------- |
| 3D view frame rate, 20,000 brushes, textures on | ≥ 60 fps         | Chrome on the reference hardware | Manual, at each phase gate                      |
| Opening a `.map`, 5,000 brushes, views ready    | < 2 s            | A Playwright performance test    | CI (loose threshold) and the reference hardware |
| Latency of editing a single brush (drag)        | < 8 ms per frame | The Performance timeline         | Manual, at each phase gate                      |
| CSG subtract, 1 cutter and 50 targets           | < 50 ms          | A Vitest benchmark               | CI (loose threshold) and the reference hardware |
| Memory use without textures, 20,000 brushes     | < 300 MB         | Chrome's memory profiler         | Manual, at each phase gate                      |

**Reference hardware:** the development machine run natively on Windows — AMD Ryzen 7 7800X3D, NVIDIA RTX 4080 Super, 16+ GB RAM, the current Chrome (redefined on 26.11.2026, see the decisions: the owner has no integrated-GPU machine, and the original definition was an Iris Xe / Radeon 680M-class laptop). Passing on this hardware is far easier than on the integrated GPUs the targets were sized for, so a pass is necessary but not sufficient evidence for them; at these scene sizes the binding constraint is CPU-side work and draw-call count rather than GPU fill, which the measurement does cover, and the residual integrated-GPU risk is accepted explicitly. Every recorded result names the exact model, the Chrome version and the date. CI runs only the CPU-bound metrics (map opening and, once CSG exists in P3.1, the CSG benchmark), with thresholds of twice the target, to catch regressions; the CI runners render with SwiftShader, so GPU-bound numbers there are meaningless. The GPU-bound metrics (frame rate, drag latency, memory) are measured by hand on the reference hardware at each phase gate.

**P1.12 preliminary baseline (25.11.2026):** the development-machine measurements below are not reference-hardware results. The environment was an AMD Ryzen 7 7800X3D (16 logical CPUs, 15 GiB available to WSL2), WSL2 kernel 5.15.167.4, Playwright Chromium 159.0.8154.6, headless SwiftShader rendering, production preview build. The generated maps were non-overlapping 96³ boxes on a 128-unit cubic lattice.

| Measurement                                                          |                                                                          P1.12 preliminary result | Interpretation                                                                                                  |
| -------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------: | --------------------------------------------------------------------------------------------------------------- |
| Opening the generated 5,000-brush map, views idle                    |                                                               median 261 ms; five runs 229–342 ms | Passes the 2 s target in this environment; CI regression threshold is 4 s                                       |
| Memory after opening the generated 20,000-brush map without textures | 52,180,952 bytes of live JS heap after forced GC, a 50,142,148-byte increase over the empty shell | Within the 300 MB target by this measurement method; the reference-memory measurement remains manual            |
| 3D frame rate, generated 20,000 textured brushes                     |                                                                   7.0 fps in headless SwiftShader | Not a hardware measurement and not evidence for or against the 60 fps target, per the CI/SwiftShader rule above |
| Drag latency                                                         |                                                                         not measurable in phase 1 | Editing does not exist before phase 2; the final target remains measured in P5.6                                |
| CSG subtract                                                         |                                                                         not measurable in phase 1 | CSG does not exist before P3.1, whose benchmark is the phase-3 measurement                                      |

The texture conversion proxy measured on the same machine was 72 ms for 512 synthetic 256×256 textures, single-threaded in Node. No valid measurement shows a target clearly at risk. The GPU frame rate still needs reference-hardware measurement, and P5.6 already contains the profiling/culling work package, so P1.12 adds no new mitigation WP.

**P2.3 picking benchmark (25.11.2026):** measured in Node with Vitest on the same Ryzen 7 7800X3D/WSL2 development machine, using 20,000 valid 96³ box brushes on a 128-unit lattice. Building the initial BVH, including brush analysis and wireframe caches, took about 0.8–1.0 s in this non-reference environment. The steady-state picking measurements were a mean of 3.45 ms for batches of 100 ray picks (about 35 µs per pick) and 44.4 ms for batches of 1,000 2D picks (about 44 µs per pick). Incremental patch updates do not rebuild the whole tree.

**P3.1 CSG subtract benchmark (25.11.2026):** measured in Node with Vitest on the same Ryzen 7 7800X3D/WSL2 development machine. Subtracting one 80³ cutter from 50 separated 64³ box targets had a mean of 7.12 ms per batch (minimum 6.18 ms, maximum 10.89 ms, 141 samples), passing the 50 ms target. Vitest warned that module-runner export getters add overhead, so the production-core cost is expected to be lower than this conservative measurement.

**P5.6 measurements (26.11.2026):** same development machine as the preliminary baselines (Ryzen 7 7800X3D, WSL2, headless SwiftShader, production preview build); harness committed as `tests/measure/p56measure.spec.ts` so the reference hardware can re-run it unchanged.

| Measurement                                        |                                                      P5.6 result |   Target | Interpretation                                                                                                                                                                                                                                          |
| -------------------------------------------------- | ---------------------------------------------------------------: | -------: | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| CSG subtract, 1 cutter and 50 targets (Node bench) |                                                      mean 7.2 ms |  < 50 ms | **Met**, matching the P3.1 measurement                                                                                                                                                                                                                  |
| Opening the generated 5,000-brush map              |       ~0.8–1.5 s in Chromium (2539 ms in software-WebGL Firefox) |    < 2 s | **Met** in the reference browser; Firefox's software-WebGL first frame is not the target path, so CI uses the 2× threshold there                                                                                                                        |
| Memory, 20,000 brushes without textures            | 182 MB CDP `JSHeapUsedSize` delta after forced GC (184 MB total) | < 300 MB | **Met** with margin by this method; the figure is conservative — `JSHeapUsedSize` counts allocated-but-not-yet-collected memory, unlike the P1.12 live-heap figure of 52 MB                                                                             |
| Drag input-to-frame latency, 5,000-brush map       |                       median 29 ms, p90 148 ms under SwiftShader |   < 8 ms | GPU-bound on this host: the frame cost is software rasterization of the full scene, not input or document work. Not evidence for or against the target per the CI/SwiftShader rule; reference-hardware verification remains part of the Gate 5 sign-off |
| 3D orbit frame rate, 20,000 brushes                |                                        6.0 fps under SwiftShader | ≥ 60 fps | Same SwiftShader caveat as the P1.12 baseline; reference-hardware verification remains manual                                                                                                                                                           |

No valid measurement shows a CPU-bound target at risk.

**Gate 5 reference-hardware measurement (26.11.2026):** the development machine run natively on Windows — AMD Ryzen 7 7800X3D, NVIDIA RTX 4080 Super, Chrome for Testing 159.0.8154.6 (the Playwright-pinned build), production preview build, headed Chromium on real hardware GL (`ANGLE D3D11`, verified by the harness refusing to measure on SwiftShader). The generated maps are the same lattice fixtures as the development-machine runs.

| Measurement                                  | Gate 5 result                                   |   Target | Interpretation                                                                                                                                                 |
| -------------------------------------------- | ----------------------------------------------- | -------: | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 3D orbit frame rate, 20,000 textured brushes | 208.7 fps                                       | ≥ 60 fps | **Met** with 3.5× headroom — about 4.8 ms per frame, and not vsync-capped at 60, so the margin is real                                                         |
| Drag input-to-frame latency, 5,000-brush map | median 5.83 ms, p90 6.09 ms (12/12 samples)     |   < 8 ms | **Met** — the SwiftShader numbers from the development-machine runs were software rasterization cost, as suspected; on hardware GL the pipeline is input-bound |
| Memory, 20,000 brushes without textures      | 181 MB CDP `JSHeapUsedSize` delta, 185 MB total | < 300 MB | **Met**, consistent with the earlier development-machine runs                                                                                                  |

**Gate T1 opening re-measurement (27.11.2026):** after the T1.7 3D overlay pass and the T1.8 instanced handle pass, the generated 5,000-brush map opens in 738 ms in headless Chromium (SwiftShader) on the same WSL2 development machine — consistent with the pre-build-2 baseline of ~0.8–1.5 s, so the new passes cost nothing measurable on the opening path. The measurement is the better of two fresh-page openings, because the parallel test suite saturates every core with software-GL rendering and inflates single wall-clock measurements several-fold; the end-to-end budget test therefore applies the spec's loose 2× CI threshold everywhere, and the strict 2 s verification stays with the serial harness on reference hardware. The reference-hardware re-measurement of the GPU-bound targets after T1.7/T1.8 remains Gate T1 owner work — the harness refuses to measure under SwiftShader, and this machine cannot use the host GPU.

All performance targets are met on the reference hardware. The integrated-GPU caveat of the reference-hardware decision stands: these numbers are necessary but not sufficient evidence for Iris Xe-class machines, and the residual risk is accepted as recorded there. The harness is run on the reference hardware with plain `pnpm measure` — the real GPU is the default; `JOOLE_MEASURE_SOFTWARE_GL=1` recreates the comparable development-machine numbers. On the WSL2 development machine Chromium cannot use the host GPU at all (verified 26.11.2026: every ANGLE/GL flag combination falls back to SwiftShader or loses WebGL2), so the reference-hardware pass cannot be taken there.

**Testing:**

- **Unit tests (Vitest)** for the geometry core and the parsers, with a target of at least 90 % line coverage in the `core/` folder. Every CSG operation gets property-based tests (fast-check): for random convex brushes, the result must be valid, and in subtraction the sum of the volumes must match within tolerance.
- **Round-trip tests:** every `.map` in the test data is read, written and read again. The criterion is described in the File formats section: the data structure is always identical, and the text is identical when the file is in canonical form.
- **Test data:** only small self-made maps and synthetic `.pak`, `.pkz`, `.wal` and `.pcx` files are added to the repository (`tests/fixtures/`), and CI runs the tests with them. id's data (`pak0.pak`, textures and id's released map sources) is not committed. Tests that use it read the path of a Q2 installation from the environment variable `JOOLE_Q2_DIR` and the directory of id's map sources from `JOOLE_MAPS_DIR`, and they are skipped if the variable is not set.
- **Compiler test:** CI writes the test maps and runs the WASM version of qbsp3 in Node. The test fails if the compiler warns about invalid brushes.
- **E2E (Playwright)** for the main workflows: open, create a brush, subtract, undo, save. Plus screenshot comparison tests for the views (pixel comparison with SwiftShader software rendering).

**Code quality:** TypeScript's `strict` mode, ESLint and Prettier. `core/` must not import any DOM or WebGL types. The rule is enforced by ESLint's import restriction and by the core's own tsconfig project without the `DOM` library. The other layer boundaries are described in the _Layer order and dependency rules_ section.

## Implementation phases and decisions

The implementation proceeds in five phases. Each phase ends with a usable version, and the next phase starts only when the previous one's acceptance criterion is met. The detailed work breakdown is in [PLAN.md](../PLAN.md).

1. **Reader and viewer.** Pak, pkz, wal and palette parsers, the search order of mod directories, the `.map` reader and writer, building polygons, the four views and the cameras. _Done when_ id's released Q2 map sources open with their textures and the round-trip test passes.
2. **Brush editing.** CommandBus and undo, selection, move, rotate and scale, new brush, grid, saving the JSON project, `.map` export, autosave, and a single-threaded qbsp3.wasm for Node for the compiler test. _Done when_ a simple room can be built from scratch and saved, and qbsp3 accepts it without warnings.
3. **CSG and textures.** Subtract, intersect, hollow, plane clip, mirror, vertex, edge and face editing, texture tools and lock, and surface flags. _Done when_ the property-based CSG tests pass and textures look the same in the editor and in the game.
4. **Entities and structure.** The definition file parser, the entity panel, brush entities, the tree view, groups and entering a group, prefabs, md2 preview and `target` lines. _Done when_ a working single-player level (player start, door, button, enemy) can be made from start to finish.
5. **Compilation and polish.** WASM tools in the browser (qbsp3, qvis3 and qrad3 in workers, threads), the leak path, compile profiles, PWA, the performance targets and Firefox/Safari support. _Done when_ the targets in the performance table are met and a map compiles to a playable BSP file without leaving the browser.

**Decisions 27.11.2026:**

- **Version and build in the top bar (27.11.2026):** the toolbar shows the application version in muted text before the theme toggle, with the exact build hash in its tooltip. The version source of truth is the `version` field of `package.json` and the build is the git short hash; both are injected at build time with vite's `define`, and the hash falls back to `dev` where git is unavailable (T16.1).
- **Framing groups (27.11.2026):** Space framing resolves groups and brush entities to their member brushes, nested groups included, so selecting a group frames its contents. Point entities without brush children have no bounds and do not frame (T16.2).
- **The collapsed bottom panel (27.11.2026):** while collapsed, the panel occupies exactly its tab strip at the window's bottom edge with no gap; the splitter's grid track collapses with it because the splitter itself is absent from the DOM (T16.3).
- **Persisted panel sizes (27.11.2026):** the right dock's width, the bottom panel's height, the dock split and the collapsed states are applied from the persisted settings on startup through reactive effects, not only during drags (T16.4).

**Decisions 26.11.2026:**

- **The tool overlay (26.11.2026):** a user-initiated tool change — the toolbar, the shortcuts, V's vertex/edge toggle, the context menu's Add Brush — shows a translucent chip at the bottom centre of the views for 2.5 s with the tool's icon, name, shortcut and a one-line description. It appears and disappears without a fade, because the design system allows animation only when menus open. The overlay hides while fly mode owns the keyboard, the Settings dialog can turn it off, and the one tool-metadata table in `app/toolInfo.ts` feeds both the overlay and the toolbar titles (T1.16).
- **The settings dialog (26.11.2026):** File → Settings… (`Ctrl+,`) opens a modal dialog whose changes apply immediately — there is no OK/Cancel step — and persist through the merge-safe settings object. Reset to Defaults restores every setting. The dialog holds the theme, the 3D wheel step, the mouse-look sensitivity, the start-up grid size (the last-used grid is its default), the thumbnail size, the tool overlay switch and the CSG grouping switch; panel sizes persist without appearing in it (T1.15).
- **CSG grouping (26.11.2026):** Hollow and Subtract put their fragments into one new group — `hollow` or `subtract` — when a target splits into two or more brushes, merged into the operation's undo step. No group is created inside a brush entity or inside an existing group, because repeated cuts on the same wall must not build nested chains; the fragments stay in the existing group instead. Hollow selects the new group; Subtract selects the fragments, or the groups in group-pick mode. The `.map` export writes the groups as `func_group`, which qbsp3 folds into worldspawn, so compiles are unchanged (T1.14).
- **Group-pick mode (26.11.2026):** G toggles a session-scoped group-pick mode in which view clicks and box selection resolve to the outermost group below the scope; locked or hidden groups are unselectable. Ctrl+G groups the selection and Shift+G dissolves every selected group in one undo step. The mode resolves to groups only, not brush entities, and is shown by a `Group` chip in the view titles plus dashed group bounding boxes in every view, the hovered group's box in the selection colour (T1.13).
- **The right dock (26.11.2026):** the right panel is a dock of two collapsible sections, Properties and Textures, and the texture thumbnails are sized by a slider from 32 to 128 px. The bottom panel keeps the Tree, Prefabs and Log tabs. The dock layout, the thumbnail size, the grid size and the theme persist as one merge-safe settings object, so a partial update never overwrites the other keys (T1.12). In phase 2 the persisted layout object also carries bounded arrangement state: right-section and bottom-tab order/visibility, dock visibility, active bottom tab and the quad/maximized viewport. Corrupt arrangement entries are repaired field by field, unknown settings keys survive, and a visible dock is never left with zero visible panels.
- **Vertex, edge and face snapping (26.11.2026):** drags snap the grabbed point — the vertex, the edge endpoint or the face vertex nearest the cursor — to absolute grid positions rather than moving by grid-sized steps, so an element that starts off the grid joins it with the first step. 'The grabbed point snaps' is the rule because it is the easiest to predict when dragging by a dot. During the drag the snapped target shows as the T1.2 cursor cross and the edited brush's size box follows the T1.2 measurement overlay; a rejected step keeps the last valid size next to the dashed invalid preview.

- **Resize snapping (26.11.2026):** the Select tool's corner resize snaps the dragged corner to the grid on the view axes. The target is computed from the original corner every step and the command scales from the current corner to the target, so float error does not build up. The corner can neither cross the anchor nor come closer than one grid step — mirroring stays its own command. When the anchor is off the grid, the moved faces still land on the grid while the anchored faces keep their positions.

- **Typed brush size (27.11.2026):** in the Brush tool, a click without extent in a 2D view opens an inline field at the snapped click point; the size is typed as width, height and depth of the view (three positive numbers separated by spaces or commas; Top → x, y, z; Front → x, z, y; Side → y, z, x). Enter creates the current primitive centred on the clicked point on the view's two axes and on the drag-painting working plane along the depth, in one undo step, selected. Typed sizes are exact and not snapped, so faces may land off the grid (owner decision). In the Select tool, Enter opens the same field in the hovered 2D view (the last 2D view when the pointer is over 3D), prefilled with the selected brushes' bounding-box size, and resizes the selection about its centre with the resize drag's transform command; an axis on which the selection is flat keeps its size. Space, Enter and Tab act on the views only when the focus is on the page, in the views, or on a control focused by the mouse; a keyboard-focused control keeps them.
- **Handle dots (26.11.2026):** vertex, edge and face handles are screen-space square dots, not world-space crosses — 14 CSS px idle and 18 px hovered or dragged by default (27.11.2026: doubled from 7/9 px, and the idle size is the persisted **Handle size** setting, `handleSize`, 7–28 px, with the hovered size at 9/7 of it), in `vp-handle` yellow, turning `vp-select` red on hover and while dragged, with a 1 device px `vp-bg` border so they stand out over wireframes. They are drawn after everything else in every view, the textured 3D view included, without depth testing. Every hit target is the dot: the vertex itself, the edge midpoint or the face centroid, so edges are no longer picked by segment distance. The pick radius is half the idle dot size. During a drag the dots are computed from the brush the step produces, and they are refreshed after every document, selection and tool change, so they never lag the geometry (27.11.2026). In edge mode the hovered edge is additionally highlighted as a `vp-select` segment. The dots are drawn in 3D for orientation, but picking and dragging stay 2D; 3D handle dragging is out of scope.

- **Delete (26.11.2026):** Delete and Backspace delete the whole selection in one undoable step with no confirmation, for every node kind — brushes, point entities, groups and brush entities with their subtrees. Faces picked in the texture tool are not nodes and are not affected. Worldspawn is never deleted. The Edit menu has a Delete item showing the Del shortcut.

- **Editing highlight and the 3D overlay pass (26.11.2026):** while a drag edits brushes, the tools report the edited ids in `ToolOutput.editing`, and the renderer marks them with the state bit `STATE_EDITING` (32), which the line and face shaders treat exactly like `STATE_SELECTED` — the edited brushes are drawn in `vp-select` in every view without pretending to change the selection. In the textured 3D view the line pass no longer draws only point entities: pass 0 keeps the entity boxes and pass 1 draws every selected line — selected and editing outlines, the paint ghost, the clip line, handles and the snapped cursor — depth-tested, so walls in front still hide them. This is one extra instanced draw of the existing line buffer, not a new geometry path.

- **Face navigation (26.11.2026):** in the texture tool the Properties panel shows a ◀ ▶ row that steps through the anchor brush and each of its faces in document face order, wrapping at both ends. The anchor is the face picks' brush or the single selected brush; faces with an empty derived polygon are skipped. Stepping to the brush clears the face picks, so the texture targets become the whole brush. There is no keyboard shortcut yet.

- **Texture-tool face highlight (26.11.2026, reworked 27.11.2026):** the picked faces are drawn as a translucent `vp-face` yellow fill at 35 % opacity in the 3D view (depth-tested, not writing depth, double-sided) and as `vp-face` polygon outlines in every view, because the per-node selection state cannot mark a single face — and because the focused face must stand out from its red selected brush, the one exception to the red-only selection rule. The fill and outlines are lifted 0.05 units above the face along its outward normal: brush windings are clockwise viewed from outside, so a coplanar fill is backface-culled from the side it was picked on and loses the depth test to the face itself — the T1.3 highlight never rendered before this fix. The lines ride the selected-line pass through a dedicated `STATE_FACE` (128) bit and a `uFaceColor` uniform. The polygons are recomputed by the app on document and tool events; the renderer receives core types only.

- **Face picks belong to the texture tool:** leaving the texture tool clears the face selection, so the texture operations outside the tool always target whole brushes. The face selection is not part of the document or the undo history, so clearing it loses no data. Texture targets expand groups and brush entities: a selected `func_door` or group is textured as a whole.

- **`style-src` allows `'unsafe-inline'`:** WebKit is the only engine that enforces `style-src` against runtime style-attribute writes, and it blocked the editor's dynamic geometry (virtual scrolling positions, splitter sizes, tree indentation). Replacing continuous per-element geometry with static classes is not feasible, and style-attribute injection carries no script-execution or network vector, so the relaxation is scoped to styles only; `script-src` stays strict. The violations were observed on WebKit 27.2 in CI.
- **CI runs on `ubuntu-24.04`, not `ubuntu-latest`:** the `ubuntu-latest` image rolled to 26.04, which Playwright's browsers are not built for — Firefox (an ubuntu-24.04 build) could not create WebGL contexts there and every test failed at boot. The pinned image matches the documented development environment.
- **Input coordinates convert through the backing-store ratio, never `window.devicePixelRatio` (26.11.2026):** the canvas backing store is sized from `devicePixelContentBoxSize`, and the two ratios are independent quantities that genuinely disagree in practice — Chromium's deviceScaleFactor emulation reports a devicePixelRatio of 1.5 while rasterising the canvas 1:1, which made brush picking hit the wrong world position for every input. `Renderer.backingRatio()` (backing width over CSS width) is the single conversion factor for picking, pan/zoom deltas, line widths and the test API's view rectangles, so the input maths always matches what is actually on screen. The renderer adapts to whatever backing the browser gives it: crisp where device pixels are real, merely correct where they are not. The regression coverage is `tests/e2e/hidpi.spec.ts` at deviceScaleFactor 1.5.

- **Reference hardware redefined to the development machine (26.11.2026):** the owner has no Iris Xe / 680M-class laptop — the only available hardware is the 7800X3D + RTX 4080 Super desktop — so the Gate 5 measurement cannot follow the original definition. The targets keep their values (60 fps, 8 ms), but verification on much stronger hardware is weak evidence for integrated GPUs. The residual risk is accepted because the scene sizes in question are bounded by CPU-side work and draw calls (per-texture VBOs), not GPU fill; a mid-range integrated GPU rasterizes 20,000 flat-shaded textured brushes comfortably, and any CPU bottleneck would already show on the reference machine. If user reports ever show otherwise, the mitigation is the render pipeline work already scoped in the risks table.

- **Local storage probes OPFS and falls back to IndexedDB:** autosave, settings, recent files, prefabs and the texture cache are specified as OPFS, but OPFS is not usable everywhere — in WebKit `navigator.storage.getDirectory()` itself rejects (`UnknownError`), making prefab saving and autosave silent no-ops. `openLocalDirectory()` now probes OPFS with a real write/read/delete cycle at start-up and, when it fails, serves the same `CacheDirectory` interface from IndexedDB (verified persisting across reloads). Feature detection is deliberately behavioural rather than a browser check, so private modes and future engine regressions take the same path. Verified against WebKit 27.2 in the local E2E run: the prefab and autosave-recovery tests pass there. CI runs the E2E suite under `xvfb-run` because Firefox cannot create a WebGL context on Linux without an X display, even in headless mode (reproduced locally by unsetting `DISPLAY`); this is a test-environment detail, not an application requirement.

**Decisions 24.11.2026:**

- **Licence:** GNU General Public License v2.0 or later (`GPL-2.0-or-later`), the same as all source projects. Code from Qoole, q2pro, Q2 and the Q2 tools may be used.
- **Project format:** the own JSON format (`"format": "joole-project"`, extension `.joole.json`) is the primary save format, and `.map` is the export format.
- **Mods:** Q2 mod textures and game directories are supported in v1. Packages are looked up with q2pro's rules, and `.pkz` zips are also supported.
- **`.map` writing:** the round-trip criterion is a lossless data structure and canonical text. The presence of the optional surface fields is remembered. Texture offset and rotation are shown the way qbsp3 interprets them, and the editor's own values are integers.
- **Plane points in `.map` export:** always integers. The converted brush is checked, with a warning when needed. The clipboard and prefabs keep full precision, and Joole's qbsp3 reads points as floats as a safety net.
- **Groups in `.map` files:** as `func_group` entities with `_joole_*` keys, not as comments.
- **Compilers:** id's original Quake-2-Tools. A single-threaded qbsp3.wasm for Node is made as early as phase 2.
- **Entity definitions:** generated from id's GPL game code. The md2 model paths are in a table in `game/q2`.
- **Test data:** only self-made or synthetic data in the repository. id's data is read locally through the `JOOLE_Q2_DIR` (game installation) and `JOOLE_MAPS_DIR` (id's released map sources) environment variables.
- **Vanilla map corpus:** the `.map` sources id has released (base1–base3 in `base100.zip`, the CTF and match map packs), used locally and never committed.
- **In-game test engine:** q2pro.
- **Browser baseline:** the latest two major versions of Chrome/Edge, Firefox and Safari.
- **Content-Security-Policy:** a strict CSP in production enforces the no-external-requests rule.
- **Shortcuts:** WASD works only in fly mode. V switches between vertex and edge editing.
- **Autosave recovery:** based on an unsaved-changes flag, not on timestamps.
- [x] **Qoole `.qle` import** — implemented in T35.5 (see the decisions of 29.11.2026).
- **Technology stack:** the UI library is Solid 2, the language TypeScript 7 (native `tsc`), the development environment Node 26 LTS and the package manager pnpm. The reasoning and versions are in [10-stack.md](10-stack.md).
- **TypeScript project references:** TS 7.0 does not allow `--noEmit` in referenced composite projects (TS6310), so type checking emits declaration files only into the ignored `.tsbuild/` cache. The details are in [10-stack.md](10-stack.md).
- **Layered architecture:** the layer order, dependency rules, the `core/types` module, `src/main.ts` and the split of tools between the `app/` and `ui/` layers were refined (see Architecture).
- **Documentation language:** all project documentation is written in English.
- **Undo memory limit:** a structural estimate of the node versions held only by the history, and the newest step is always kept.
- **Performance reference:** a defined integrated-GPU laptop class. CPU-bound metrics also run in CI with 2× thresholds, and GPU-bound metrics are measured by hand at the phase gates.
- **UI details from the design system:** rejected moves are shown as a dashed `vp-invalid` line instead of red, F1–F4 maximise a view, N steps to the next leak point, entity classes are picked by category, and the views have a context menu. The properties panel shows the selection's texture. The design system and the UI are named Joole.

- **2D view axes (P1.10):** the Radiant convention described under Rendering with WebGL2. id's own `qe4` has only the XY view, and Qoole's orientations are buried in its object transforms, so the widely known Radiant layout was chosen.

**Decisions 25.11.2026:**

- **Performance baseline ordering:** P1.12 measures the map-open path and records preliminary memory/rendering numbers. The CSG benchmark is not moved earlier than P3.1, because implementing CSG only to measure it would violate the phase order. Drag latency likewise remains a later measurement because brush editing does not exist in phase 1. Reference-hardware GPU measurements remain phase-gate checks, with the final target pass in P5.6.
- **Undo history memory calibration:** the initial structural constants are 72 bytes per node, 185 bytes per brush face before the texture-name charge, 16 bytes per entity/group property entry, and 16 bytes plus 1 byte per character per string. They were calibrated on 25.11.2026 with Playwright Chromium 159.0.8154.6 CDP forced-GC heap measurements of 20,000 realistically shaped six-face brush objects (about 1,332 bytes per node). Entity strings are often shared or interned, so the formula is deliberately conservative for entity-heavy histories; it is an estimate, not an exact heap profiler.
- **Selection redo behaviour:** undo restores the selection captured immediately before the command. Redo does not rewrite the user's current selection; it only restores the metadata needed for a later undo. This avoids surprising selection changes when the user has selected something else while the command was undone.
- **View framing during editing:** opening or replacing a document frames the views on its bounds, but ordinary editing commands do not reframe or rezoom the cameras. Continuous reframing makes drag endpoints view-dependent and is disruptive while constructing geometry; the user can pan, zoom or use a later explicit frame command instead.
- **Overlapping selected-object priority:** when a Select-tool drag begins where several brushes overlap in a 2D projection and one hit is already selected, the selected hit is used. This lets the user move the current selection in dense projections. Repeated clicks still use the overlap cycler when no already-selected object is hit.
- **Surface-attribute compile path (verified against qbsp3's `map.c` on 25.11.2026):** when a face line carries contents/flags/value, qbsp3 uses them; otherwise it falls back to the `.wal`'s defaults (`textureref`). The compiled `.bsp` texinfo (lump 5) carries the resulting flags and value, so the surface panel's edits are verified end to end in the E2E by parsing texinfo. The panel's "differs from wal default" indicator compares the face state with the wal header's flags/contents/value, read asynchronously when the texture's wal is available. In headless E2E the File System Access save picker cannot be driven, so export tests delete `window.showSaveFilePicker` with an init script and exercise the download fallback, like the existing export tests.
- **Firefox verification (25.11.2026):** the full E2E suite passes on the current Firefox. Headless Firefox needs `webgl.force-enabled` for software WebGL, and the project sets it in `firefoxUserPrefs`; this is a test-harness detail, not an application requirement. The current Firefox supports nested workers, so the compilers run threaded exactly as in Chromium (`threads: 8` in the compile log); older browsers without nested workers use the single-threaded build. Firefox's `select` keeps focus after programmatic selection, so keyboard shortcuts typed into form controls are consumed as native text editing — application shortcuts ignore form controls by design, which the entity panel E2E now exercises deliberately.
- **Texture-tool interaction:** the T tool picks faces in the 3D view only. A plain click selects the face (clicking it again or empty space clears the face selection), Shift-click toggles a face in a multi-selection, and Ctrl-click is the eyedropper, which copies the face's texture name into the current texture without changing the selection. Texture operations target the picked faces, or every face of the selected brushes when no faces are picked. Qoole's open-source release does not implement these operations beyond the opcode names (`FaceManip`, `BrushManip` are not in the released source), so the details follow Radiant-era editor conventions: the arrow keys shift the texture by the grid step in the arrow direction (the texture visually follows the arrow), Shift+Left/Right rotates by the grid step in degrees, and shifting and rotation stay in qbsp3's integral form. Fit scales the texture so that it covers the face exactly once in both dimensions with rotation reset to zero, and justify aligns the chosen texture edge with the face's edge in texture space. Fit and justify need real texel dimensions: they use the converted texture's size once the renderer has loaded it and the wal-default 64×64 before that.

**Decisions 27.11.2026 (phase 2 scope):**

- **BSP import remains out of scope.** Test-only readers of BSP lumps may be used to verify compiler output, but the product does not decompile or open BSP files for editing.
- **qrad3 input semantics (verified against `qrad3src/lightmap.c`, `patches.c` and `qrad3.c` on 27.11.2026).** Entity intensity reads `light`, then `_light`, then the default 300. `_color` is normalized by scaling its largest component to 1 before intensity is applied. `light_spot`, or any light with `target`, becomes a spotlight; `_cone` is a degree angle defaulting to 10, target aiming wins over `angle`, and angle `-1`/`-2` mean down/up. Surface emission uses texinfo `SURF_LIGHT` and `value`, colored by texture reflectivity derived from the `.wal` pixels and `pics/colormap.pcx`. Controlled wasm fixtures compare the lighting lump byte-for-byte where exact equality is meaningful.

- **Compile options are a matrix.** qbsp3 always runs; VIS is Off/Fast/Full and lighting is Off/Normal/Final independently. Lighting without VIS is allowed, but verified qrad3 behavior is weaker than full radiosity: it prints “No vis information, direct lighting only.”, disables radiosity bounces and forces a small ambient term. A qbsp-only compile is the quick plain-BSP playtesting path. Compile state exposes the active tool rather than a fake percentage, with persistent cancellation.
- **Compile feedback is stage-based.** The UI shows a spinner and the active tool/stage plus cancellation; it does not present a false percentage because the original tools emit no machine-readable progress.
- **Panel layouts are bounded named arrangements.** Users can save, apply, rename, overwrite and delete arrangements of the existing panels. A snapshot covers panel visibility/order, right/bottom dock visibility, collapsed state, panel sizes and split, active bottom tab and viewport maximized state; it deliberately excludes theme, grid, tool and mouse preferences. Names are trimmed, unique case-insensitively, limited to 40 characters, and at most 32 presets are stored. Manual arrangement changes clear the active-layout association. Free docking and floating windows remain out of scope.
- **2D overlap cycling is closest-first.** “Topmost” means closest to the orthographic viewer along the hidden axis. Edge candidates remain grouped before interior candidates for usability, and both groups order candidates by that closeness.
- **Entity-default fidelity.** Entity panels show all documented keys as virtual rows. Verified creation defaults are inserted only when creating or reclassifying an entity; opening an existing map never backfills keys, preserving round-trip fidelity.

**Decisions 28.11.2026 (phase 3 scope):**

- **Rotate and Scale are first-class tool modes (28.11.2026).** Rotate uses hotkey R, Scale uses plain X (Ctrl+X remains cut). Both are toolbar buttons fed by the single tool-metadata table, and both manipulate the selection in the orthographic views only; the 3D view selects but offers no manipulator. The Select tool's hidden gestures (Ctrl+drag rotate, corner-drag scale) remain as compatibility aliases sharing the same implementation (T3.3, T3.4).
- **Rotate interaction (28.11.2026):** dragging rotates the selection around its bounding-box centre in the active view plane, snapped to 15-degree steps following Qoole's `rotSnapVal` default; holding Alt disables snapping for that drag event. The raw drag angle accumulates and the snapped absolute angle's delta is applied, so repeated small movements do not drift. Point-entity origins rotate as positions; entity `angle` keys are not edited (T3.3).
- **Scale interaction (28.11.2026):** bounding-box handles — corners scaling the two in-plane axes from the opposite corner, edge centres scaling one axis from the opposite edge — with grid-snapped target positions computed from the original drag state. Zero or negative scaling is prevented; the minimum extent is one grid step. Point-entity origins scale as positions; helper sizes do not scale (T3.4).
- **Scaling has an inverted texture-lock exception (28.11.2026, owner decision):** when Texture lock is ON, scaling leaves texture parameters unchanged so the texture keeps its fixed world scale; when OFF, scaling solves texture parameters with the inverse-transpose texture-lock machinery so the texture stretches and shrinks with the geometry. This is deliberately asymmetric with move/rotate, where lock ON keeps textures stuck to the surface. Non-uniform scaling is a quantization approximation in qbsp3's texture form and uses the existing warning path (T3.4).
- **Numeric texture properties (28.11.2026, the explicit Apply superseded 29.11.2026):** a Properties-panel editor holds X/Y offset, rotation and X/Y scale with an explicit Apply action. Apply copies the complete five-value property set to every target face — texture name, surface flags, contents and value are untouched. Targets follow the existing texture-target rule: picked faces first, otherwise every face of selected brushes, with groups and brush entities expanding to all descendant brushes. Offsets and rotation remain integer-producing; scales are finite non-zero floats (T3.5).
- **Entity definition colors are sanitized for display only (28.11.2026):** QUAKED parsing stays faithful, but the render callback remaps red-range colors (saturation >= 0.2, hue within 30 degrees of pure red) by rotating the hue +150 degrees while preserving saturation and lightness. Red remains reserved for selection; mod definitions get the same treatment (T3.2).
- **Entity hit volumes match the visible representation (28.11.2026):** the T2.2 design is repaired — md2 wireframe bounds first, then the definition bounding box, then the symmetric 8-unit fallback — for picking in 2D and 3D, marquee selection, framing bounds and the renderer's fallback box alike. Repeated plain clicks cycle overlapping hits in 3D exactly as in 2D, and 2D edge-first ordering includes entity candidates after edge candidates rather than suppressing them (T3.1).
- **Toolbar hotkey badges and size (28.11.2026):** tool buttons show small accent-colored key badges (never red), at minimum the tool keys and the direct Save/Undo/Redo commands. A persisted `toolbarScale` setting in [1, 3] (default 1, the current size) scales the whole toolbar — row height, buttons, icons, badges, text, controls and spacing — with horizontal overflow scrolling rather than clipping at large scales (T3.8, T3.9).
- **Clip tool keeps its model and gains feedback (28.11.2026):** two grid-snapped points define the plane, Tab cycles front/back/both, Enter applies, Escape cancels. The preview draws a direction arrow (double-headed for both) and a persistent viewport guide explains the current step in arrow-side language rather than internal front/back terms (T3.6).
- **Fly-mode vertical movement (28.11.2026):** in pointer-lock fly mode Space moves the camera up and Ctrl down in world Z, continuous while held, normalized with the other axes; outside fly mode Space keeps its frame-selection meaning (T3.7).

**Decisions 30.11.2026 (phase 3.75 scope):**

- **Movement constraints are transient (30.11.2026, owner decision):** axis-constrained dragging engages by holding Shift during a drag and locking to the dominant axis — no modal lock modes like qoole's Edit-menu locks.
- **Animated textures behind a setting, default on (30.11.2026, owner decision):** wal animation chains cycle in the 3D view. The draw-on-change frame loop is kept: a low-frequency ticker invalidates views only when an animated texture is visible, and the setting disables the ticker entirely.
- **Orbit navigation is additional (30.11.2026, owner decision):** the 3D camera gains orbit-around-focus movement alongside the free camera and fly mode; nothing existing is rebound.
- **The prefab library is original content (30.11.2026, owner decision):** a starter library is built in Joole itself because the qoole CD prefabs have unclear redistribution licensing. No qoole content ships.
- **Qoole's Set Mark alignment pivot dropped (30.11.2026):** align-to-grid snaps the selection bbox center or edges to the nearest grid line; the custom mark pivot is the 5% case and is not ported.
- **View depth keys diverge from qoole (30.11.2026):** qoole used `[`/`]` for view depth but Joole uses them for grid size; depth adjusts with `,`/`.`.
- **Fly-key rebinding is fly-only (30.11.2026):** the six fly movement keys are rebindable in settings; a general keybinding system is out of scope.
- **Hollow thickness is a plain setting (30.11.2026):** qoole's ask-every-time prompt is not ported; the configured thickness applies.

**Implementation verifications 30.11.2026 (phase 3.75):**

- **Q2 texture animation rate is 2 fps (30.11.2026, `ext/Quake-2/ref_gl/gl_rsurf.c`):** brush entities and the world animate texture chains with `ent.frame = (int)(r_newrefdef.time*2)` and `R_TextureAnimation` steps frame % numframes links from each face's own texinfo entry point — so faces using different chain members are phase-shifted by design, and Joole's per-entry resolution matches. The chain is circular in valid content; partially discovered chains animate within their known links.
- **Orbit is a gesture, not a camera mode (30.11.2026):** right-drag in the 3D view — deliberately unused since T1.4 — orbits around the selection centre or the content bounds at the current distance, floored at 32 units. No mode switch or focus-point state exists.
- **Plane-mirror entity yaw (30.11.2026):** for vertical planes the `angle` key reflects across the plane's horizontal trace direction φ as θ′ = 2φ − θ, the exact 2D reflection. Non-vertical planes leave angles unchanged — Quake cannot represent mirrored models, so facing is the only meaningful approximation, matching qoole's conservative entity handling.

**Decisions 29.11.2026 (phase 3.5 scope):**

- **Ctrl+Y redo item dropped (29.11.2026):** the phase-3.5 TODO item was verified obsolete — Ctrl+Y has worked as a redo shortcut alongside Ctrl+Shift+Z since phase 2. No code change.
- **Texture properties apply live per keystroke (29.11.2026, owner decision):** the numeric editor applies every valid input immediately and the explicit Apply button is removed. Invalid intermediate states while typing do not apply. Undo coalescing uses the `mergeKey` mechanism so continuous editing of one field collapses into one undo step; each apply still copies the complete five-value property set to all target faces (T35.2).
- **Face stepping skips the whole-brush position mid-cycle (29.11.2026, owner decision):** when stepping starts from a single-face focus, the cycle is face-to-face forever in both directions; entering from the brush or nothing enters at the first/last face as before, and the brush-wide focus remains reachable by clicking the brush (T35.3).
- **Scale handles follow the drag-preview state (29.11.2026):** the T15.3 no-lag pattern applies to scale mode — during a drag, bbox handles are computed from the in-progress drag state rather than the unchanged document, and they refresh after every document/selection/tool event (T35.1).
- **Texture preview size and toggle (29.11.2026):** the Properties texture preview is a fixed small size (64x64 CSS px) with a show/hide toggle persisted in settings (T35.4).
- **`.qle` import only (29.11.2026, owner decision):** Qoole's `.qle` files are imported but never exported. The object tree becomes nested groups; object transforms (Position, Euler orientation, Scale) compose down the tree and are baked into world geometry because no local transform matrices are used. Texture names and parameters import as-is; missing wal resolution is the user's data concern, not an import error (T35.5).

- **`.qle` format characterized from the Qoole source (29.11.2026, `ext/qoole/source`):** the file is a `// QOOLE` header with `// Brushes/Entities/Objects` counts, then the blocks in order. Brush faces are plane-point triples with integer offsets, float rotation/scales, optional trailing surface-attribute integers and an optional `QLE_TexLock` marker. A texture scale of `0` is qoole's unset value and means unscaled (`FaceTex` applies only nonzero scales) — it imports as `1.0`. Object transforms compose as T x Rz(-yaw) x Rx(pitch) x Ry(roll) x S, multiplied parent x child down the tree (`Math3D.cpp`); the same baking qoole itself applies in its own `.map` export (`MapIO::WriteMap`) is applied on import. Entities keep their stored keys verbatim, including `origin` — the exact pivot adjustment qoole applies on export needs game-specific wireframe bbox data (`Need2AdjPos`) that does not exist for arbitrary content, so the stored origin wins when present and an entity without one is placed at its transformed object pivot. This is exact for unmanipulated entities and an approximation for objects moved in qoole after a `.map` import; brushes, the substance of the map, are always exact.

**To be refined later:**

- [ ] **Performance-panel measurement of the texture pipeline (P1.9):** the 512-texture batch conversion was verified as a single-threaded Node measurement in the unit tests (24.11.2026), well within budget. The browser Performance-panel measurement needs a larger real game-data corpus and is made at Gate 1 when `JOOLE_Q2_DIR` is configured. The E2E test of a texture arriving in the renderer through the worker was added with P1.10 (25.11.2026). The E2E test of the game-data fallback path (P1.8) was added with P1.11 (25.11.2026).
