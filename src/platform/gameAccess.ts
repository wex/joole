import { blobByteSource } from './blobByteSource';
import type { GameFileEntry } from './gameFiles';

/**
 * The Chromium path: the user picks their game folder once, the handle is
 * kept in IndexedDB and permission is requested again on the next start.
 * Firefox and Safari use the webkitdirectory fallback instead.
 */

const DB_NAME = 'joole';
const STORE = 'handles';
const KEY = 'game-directory';

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    // Version 2: the game-data-blobs store of T4.7 joins the handles store.
    const request = indexedDB.open(DB_NAME, 2);
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains(STORE)) {
        request.result.createObjectStore(STORE);
      }
      if (!request.result.objectStoreNames.contains('game-data-blobs')) {
        request.result.createObjectStore('game-data-blobs');
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

/** True when the File System Access API is available (Chromium). */
export function hasDirectoryPicker(): boolean {
  return 'showDirectoryPicker' in window;
}

export async function pickGameDirectory(): Promise<FileSystemDirectoryHandle | null> {
  try {
    const handle = await window.showDirectoryPicker({ mode: 'read' });
    return handle;
  } catch {
    // the user cancelled the picker
    return null;
  }
}

/**
 * Reads the game files of a picked directory tree, recursively (T4.1).
 *
 * When the picked root contains a `baseq2` directory it is a Quake 2
 * installation folder, and only that directory is walked: everything else at
 * the root — the engine binaries, mod directories, documentation — cannot be
 * `baseq2` game data. Mod directories next to it become separately added
 * sources instead. Without a `baseq2` child the root may be a game directory
 * itself, so the whole tree is walked. File contents stay unread; the byte
 * sources slice the blob lazily when a file is actually read.
 */
export async function collectFromHandle(
  root: FileSystemDirectoryHandle,
  prefix = '',
): Promise<GameFileEntry[]> {
  if (prefix === '') {
    const top: [string, FileSystemDirectoryHandle | FileSystemFileHandle][] = [];
    for await (const [name, child] of root.entries()) {
      top.push([name, child]);
    }
    const base = top.find(
      ([name, child]) => child.kind === 'directory' && name.toLowerCase() === 'baseq2',
    );
    if (base) {
      return collectFromHandle(base[1] as FileSystemDirectoryHandle, base[0]);
    }
  }
  const out: GameFileEntry[] = [];
  for await (const [name, child] of root.entries()) {
    const path = prefix ? `${prefix}/${name}` : name;
    if (child.kind === 'directory') {
      out.push(...(await collectFromHandle(child, path)));
    } else {
      const file = await child.getFile();
      out.push({ path, source: blobByteSource(file) });
    }
  }
  return out;
}

/** The fallback path: files of an input element with webkitdirectory. */
export function entriesFromFileList(files: FileList): GameFileEntry[] {
  const out: GameFileEntry[] = [];
  for (const file of files) {
    // webkitRelativePath starts with the picked directory's own name
    const relative = (file.webkitRelativePath || file.name).split('/').slice(1).join('/');
    if (relative) {
      out.push({ path: relative, source: blobByteSource(file) });
    }
  }
  return out;
}

/** The single-pak fallback: a picked pak0.pak as the only content. */
export function entriesFromSinglePak(file: File): GameFileEntry[] {
  return [{ path: `baseq2/${file.name}`, source: blobByteSource(file) }];
}

/** Saves a source's file or directory handle under its source id (T4.5). */
export async function saveSourceHandle(id: string, handle: FileSystemHandle): Promise<void> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, 'readwrite');
    tx.objectStore(STORE).put(handle, `source:${id}`);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function loadSourceHandle(id: string): Promise<FileSystemHandle | null> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const request = db.transaction(STORE).objectStore(STORE).get(`source:${id}`);
    request.onsuccess = () => resolve((request.result as FileSystemHandle | undefined) ?? null);
    request.onerror = () => reject(request.error);
  });
}

export async function deleteSourceHandle(id: string): Promise<void> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, 'readwrite');
    tx.objectStore(STORE).delete(`source:${id}`);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

/**
 * Reads the legacy single game-directory handle without touching
 * permissions, for the T4.5 migration; returns null when absent.
 */
export async function loadLegacyGameDirectoryHandle(): Promise<FileSystemDirectoryHandle | null> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const request = db.transaction(STORE).objectStore(STORE).get(KEY);
    request.onsuccess = () =>
      resolve((request.result as FileSystemDirectoryHandle | undefined) ?? null);
    request.onerror = () => reject(request.error);
  });
}

export async function deleteLegacyGameDirectoryHandle(): Promise<void> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, 'readwrite');
    tx.objectStore(STORE).delete(KEY);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

/** True when showOpenFilePicker is available (Chromium). */
export function hasFilePicker(): boolean {
  return 'showOpenFilePicker' in window;
}

export interface PickedFile {
  readonly name: string;
  readonly file: File;
  readonly handle: FileSystemFileHandle;
}

/** Multi-select pak picking with handles, for linked pack sources (T4.6). */
export async function pickPakFiles(): Promise<PickedFile[] | null> {
  try {
    const handles = await window.showOpenFilePicker({
      multiple: true,
      types: [
        { description: 'Quake 2 packs', accept: { 'application/octet-stream': ['.pak', '.pkz'] } },
      ],
    });
    const out: PickedFile[] = [];
    for (const handle of handles) {
      out.push({ name: handle.name, file: await handle.getFile(), handle });
    }
    return out;
  } catch {
    return null;
  }
}

/** Picks any directory for a linked directory source (T4.6). */
export async function pickDirectory(): Promise<FileSystemDirectoryHandle | null> {
  try {
    return await window.showDirectoryPicker({ mode: 'read' });
  } catch {
    return null;
  }
}

/** Queries a handle's read permission without prompting (T4.6). */
export async function queryReadPermission(
  handle: FileSystemHandle,
): Promise<'granted' | 'prompt' | 'denied'> {
  return (handle as FileSystemDirectoryHandle).queryPermission({ mode: 'read' });
}

export async function requestReadPermission(handle: FileSystemHandle): Promise<boolean> {
  return (
    (await (handle as FileSystemDirectoryHandle).requestPermission({ mode: 'read' })) === 'granted'
  );
}
