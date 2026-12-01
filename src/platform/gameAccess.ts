import type { Inflate } from '@core/types/index';
import { blobByteSource } from './blobByteSource';
import type { GameFileEntry } from './gameFiles';
import { groupGameFiles, normalizePickedEntries } from './gameFiles';
import { VirtualFileSystem } from './vfs';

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
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

export async function saveGameDirectoryHandle(handle: FileSystemDirectoryHandle): Promise<void> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, 'readwrite');
    tx.objectStore(STORE).put(handle, KEY);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

/** The stored handle, or null. Permission is re-requested when needed. */
export async function loadGameDirectoryHandle(): Promise<FileSystemDirectoryHandle | null> {
  const db = await openDb();
  const handle = await new Promise<FileSystemDirectoryHandle | undefined>((resolve, reject) => {
    const request = db.transaction(STORE).objectStore(STORE).get(KEY);
    request.onsuccess = () => resolve(request.result as FileSystemDirectoryHandle | undefined);
    request.onerror = () => reject(request.error);
  });
  if (!handle) {
    return null;
  }
  const state = await handle.queryPermission({ mode: 'read' });
  if (state === 'granted') {
    return handle;
  }
  const requested = await handle.requestPermission({ mode: 'read' });
  return requested === 'granted' ? handle : null;
}

/** True when the File System Access API is available (Chromium). */
export function hasDirectoryPicker(): boolean {
  return 'showDirectoryPicker' in window;
}

export async function pickGameDirectory(): Promise<FileSystemDirectoryHandle | null> {
  try {
    const handle = await window.showDirectoryPicker({ mode: 'read' });
    await saveGameDirectoryHandle(handle);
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

/** Groups the entries and opens the virtual filesystem over them. */
export async function openGameVfs(
  entries: GameFileEntry[],
  modDir: string | null,
  inflate: Inflate,
): Promise<VirtualFileSystem> {
  const groups = groupGameFiles(normalizePickedEntries(entries), modDir);
  const base = groups.get('baseq2');
  if (!base) {
    throw new Error('no baseq2 directory found in the picked files');
  }
  const inputs = [...groups.values()];
  return VirtualFileSystem.open(inputs, inflate);
}
