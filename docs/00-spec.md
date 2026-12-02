# Joole – Technical specification

Nov 24, 2026 · @Niko Hujanen

## Background and goals

We are building a browser-based, brush-based map editor for Quake 2 in TypeScript and WebGL2. The functional model is Qoole 99 (v0.99, GPL), whose [source code](https://github.com/demoth/qoole) is about 150 C++ files on top of MFC. The editor is released under GNU GPL v2.0 or later (`GPL-2.0-or-later`). Qoole's code is licensed "GPL v2 or later", so it may be used directly. Primarily, however, we adopt Qoole's proven solutions: the object tree, the CSG operations, the game-specific abstraction and the 2D/3D view split.

Goals:

1. **A full Q2 level round trip in the browser.** Open a `.map`, edit it, save the `.map` and test it with the compiler. The aim is that every Q2 map source id has released (base1–base3 in `base100.zip`, and the CTF and match map packs) opens and saves without loss. The game itself ships only compiled `.bsp` files; opening them is supported as explicitly lossy recovery, not as lossless source reconstruction.
2. **No installation.** The user builds an ordered list of game-data sources — a game folder, pak files, texture directories — and textures and entities are read from there. Nothing is sent to a server, and in production a Content-Security-Policy enforces that the application makes no external requests.
3. **A Qoole-level workflow.** This includes the four-view layout, creating and editing brushes, CSG subtract, hollowing, clipping with a plane, entity properties, a texture browser and prefabs.
4. **A modern foundation.** This includes unlimited undo, autosave to browser storage and a unit-tested geometry core that does not depend on the UI.

## Scope

V1 supports Quake 2 only. Qoole's `Game` abstraction (Quake, Hexen II, Half-Life, Sin, Heretic II) is left out, but game-specific things are still isolated in one module (`game/q2`). That way, adding a new game later requires no changes to the core.

| In v1                                                                                                                              | Not in v1                                                                                                                                        |
| ---------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| Reading and writing Q2 `.map` (id's original format)                                                                               | The Valve 220 texture format, Quake 3 patches and curves                                                                                         |
| An own JSON project format as the primary save format                                                                              | Importing Qoole `.qle` files (a later phase)                                                                                                     |
| `.wal` textures from `pak` and `pkz` packages and loose directories, including Q2 mod game directories                             | `.wad` textures, Qoole's cross-game map conversion                                                                                               |
| Brushes, entities, groups, prefabs                                                                                                 | Terrain tools, a model editor                                                                                                                    |
| CSG: subtract, intersect, convex merge, hollow, plane clip, mirror                                                                 | Opening non-Q2 BSP variants or lossless BSP decompilation                                                                                        |
| Entity properties based on a definition file, md2 models as wireframes (other point entities as boxes)                             | Lighting preview equivalent to qrad3 output; an approximate per-vertex preview without shadows or bounced light is in scope (T6.18–T6.20, D2/D6) |
| Running the compiler and displaying the leak file (`.pts`)                                                                         | Multi-user editing (real-time collaborative editing)                                                                                             |
| Chromium browsers with full file support, Firefox and Safari with load/download-based files; the latest two major versions of each | Mobile and touch use                                                                                                                             |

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
  main.ts         start-up: creates the layer objects and wires them together. A static boot screen in `index.html` (`boot.css`, `platform/bootScreen.ts`) reports the start-up stages and shows failures with a reload button, so the page never stays black (T6.1)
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

| Format              | Direction    | Structure                                                                                                                                                                                      | Notes                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| ------------------- | ------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `.map`              | read + write | Text: entities `{ "key" "value" … { brush } }`, a brush face `( x y z ) ( x y z ) ( x y z ) texture xoff yoff rot xscale yscale [contents flags value]`                                        | The last three fields are optional. If they are missing, qbsp3 takes the defaults from the `.wal` header. The editor writes them if they were in the file that was read (`attribsInFile`), if they differ from the texture's defaults, or if the texture cannot be found, in which case the defaults are unknown. qbsp3 reads the plane points and the `xoff`, `yoff` and `rot` values as integers (`atoi`) but the scale as a float (`bsp/qbsp3/map.c`), see below. `//` comments are allowed. |
| `.bsp`              | read         | Quake 2 `IBSP` version 38: entities, planes, vertices, nodes, texinfo, faces, leafs, leafbrushes, edges, surfedges, models, brushes and brushsides. Visibility and lighting lumps are ignored. | Imported as lossy forensic recovery. Convex collision brushes are reconstructed from the brush/brushside lumps, compiler bevel planes are removed conservatively, model ownership is inferred through leafbrush traversal, and qbsp3 texinfo is inverted to compile-effective `.map` texture parameters. Original grouping, CSG order, per-face contents, origin-brush shapes and exact source formatting cannot be recovered. Non-IBSP38 files are rejected.                                   |
| `.pak`              | read         | Header `PACK`, directory offset (int32), directory length (int32). An entry is 64 bytes: name (56 bytes), position (int32), length (int32).                                                    | Uncompressed, so files are read directly with `Blob.slice` without loading the whole pak into memory. Files are looked up in the same order as in the game engine (see Mods below).                                                                                                                                                                                                                                                                                                             |
| `.pkz`              | read         | A ZIP archive (a q2pro extension). The central directory is read from the end of the file, and files are uncompressed (stored) or deflate-compressed.                                          | Parsing the directory and headers is pure core code. Deflate decompression is done in the platform layer with the browser's `DecompressionStream('deflate-raw')` API, and the decompression function is passed to the parser as a parameter, because the core does not use browser APIs. The file is read in chunks with `Blob.slice`, like `.pak`. ZIP64 and encrypted archives are not supported.                                                                                             |
| `.wal`              | read         | A 100-byte header: name (32), width, height, 4 mip offsets, next name in the animation chain (32), flags, contents, value. Then 8-bit indexed pixels.                                          | The editor uses only mip 0 and lets WebGL generate the mipmaps. The header's flags, contents and value are the face defaults.                                                                                                                                                                                                                                                                                                                                                                   |
| `pics/colormap.pcx` | read         | The last 768 bytes of the PCX are a 256-colour RGB palette.                                                                                                                                    | The palette converts `.wal` textures to RGBA8. Index 255 is not transparent in Q2, so no alpha channel is used.                                                                                                                                                                                                                                                                                                                                                                                 |
| `.md2`              | read         | Header `IDP2`, version 8, frames and GL commands                                                                                                                                               | Optional. Shown as a wireframe preview of point entities (frame 0, see md2 preview below). Qoole showed md2 models as wireframes (`Quake2::LoadModel`).                                                                                                                                                                                                                                                                                                                                         |
| entity definitions  | read         | Radiant's `/*QUAKED class (r g b) (min) (max) FLAG1 FLAG2 … description */` blocks. The Q2 definitions are generated from the game code (see Entity definitions below).                        | The properties panel, colours, box sizes and spawnflag checkboxes come from here. Qoole's equivalent is its own typed format (`EntList`: VEC, INT, STR, FLAGDEF, COLOR …), so the editor's internal model supports the same types.                                                                                                                                                                                                                                                              |
| qrad3 light model   | n/a          | Light entity keys, falloff and cone formulas for the Lit preview                                                                                                                               | Verified against `tools/qrad3/qrad3src/lightmap.c` 02.12.2026: point and spot use the linear falloff `(intensity − dist) · dot`, surfaces `intensity / dist² · dot · dot2`, the spot cone is `_cone` degrees as a cosine (default 10), `light`/`_light` defaults to 300, `_color` normalizes to a max channel of 1, angles use the quake convention (−1 up, −2 down). The preview omits occlusion, bounce and styles (D6).                                                                      |
| `.wal`              | write        | Imported textures                                                                                                                                                                              | mip construction verified against `qdata/images.c` `Cmd_Mip`/`AveragePixels` 02.12.2026: sizes are multiples of 16, every mip level is built from mip 0 by averaging the palette colours of the block in RGB and re-quantising, and index 255 is transparent (the tools map a stray opaque 255 to 1).                                                                                                                                                                                           |
| `.pcx` / `.tga`     | read         | Full images for texture import                                                                                                                                                                 | Verified against `ref_gl/gl_image.c` 02.12.2026: pcx is manufacturer 0x0a / version 5 / encoding 1 / 8-bit with the 0x0c+768 palette trailer; tga is the 18-byte header with types 1–3 and 9–11, BGR byte order, bit 5 of the attributes marking the top-left origin. The engine reads only true-colour tga; the decoder also accepts colour-mapped and greyscale because the import quantises anyway. PNG is decoded by the browser's own codecs.                                              |
| `.lin`              | read         | Lines of the form `x y z`                                                                                                                                                                      | qbsp3's leak path, shown as a line in every view (compare Qoole's `LoadLeakFile`). Verified against `leakfile.c` 25.11.2026: qbsp3 writes the pointfile as `<map>.lin`, not `.pts` (the Q1 convention); the line format is identical.                                                                                                                                                                                                                                                           |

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

**Sources and layers (rewritten for T4.2).** Game data is an ordered list of sources — at most one game folder, plus pack files and directories — whose list order is the priority order, highest first (owner decision D3, 01.12.2026). Inside a game folder's `baseq2` or any directory-like layer, q2pro's rules hold within the layer: packages sorted so that `.pak` and `.pkz` files whose names start with `pak` come first in numerical order and the rest alphabetically, the lookup running in reverse so the package sorted last is searched first, and loose files after the packages (`ext/q2pro/src/common/files.c`, `pakcmp`; verified 24.11.2026). The composition into one flat list is the editor's own rule, not the engine's. Stock data is everything resolving from a game folder's `baseq2` plus separately added packs named `pak0`–`pak9` (owner decision D9). Mod directories found next to `baseq2` are offered as optional sources (D7); loading mod entity definitions is a Phase X matter. The texture browser shows each texture's source name.

### 09.12.2026 — Vertex insertion is impossible in the plane-first model (T5.49)

The T5.49 work order asked for adding a vertex on an edge or face after
Qoole's model. Investigated in depth: Qoole implements insertion on its mesh
polygons (`ext/qoole/source/Objects/Geometry.cpp`, `GPolygon::AddVertex`), but
a joole brush is a half-space intersection whose corner graph is derived from
plane triples. A vertex inserted exactly on an edge or face changes no plane,
so the representation cannot remember it, and dragging it cannot produce the
local fold a mesh editor creates: reconstruction yields only coplanar no-ops,
contradictory half-spaces or planes that shave the solid globally rather than
locally. Verified experimentally — every meaningful drag direction of an
inserted vertex was rejected or degenerate. The insertion requirement is
therefore impossible without a mesh-based brush representation and is removed
from the phase-5 scope. Vertex removal (dropping the planes that degenerate
without the vertex) and vertex snapping are representationally sound and are
implemented instead.

### 08.12.2026 — CONTENTS_MONSTER and CONTENTS_DEADMONSTER stay out of the brush UI (T5.33)

Verified in the sources: `common/qfiles.h` marks `CONTENTS_MONSTER` as
"should never be on a brush, only in game", and qbsp3 (`map.c`) has no
handling for either flag on brushes — the game engine sets them at
runtime on monster entities (`g_ai.c`, `g_weapon.c` trace masks). They
are therefore not brush contents a mapper can meaningfully paint, and
the contents checkbox list deliberately does not offer them.
