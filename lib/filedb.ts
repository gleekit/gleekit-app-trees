/* 

A library for working with files in dropbox. Will be part of gleekit.
For now this just goes straight to dropbox. Will add caching later.

Use like so:

const db = getDb({});

export const db = adapter.file<Data>({
  path: "junk/main.json",
  default: () => ({ locations: [] }),
});


Or for multiple files:

export const dbx = {
  day: db.fileSet<Date, DayData>({
    path: (key) => `${toISODate(key)}.json`,
    default: () => ({ entries: {} }),
  }),
  targets: db.file<UserTargets>({
    path: "targets.json",
    default: () => ({ targets: [] }),
  })
}


*/
import { getJsonDbx, getRawDbx, putJsonDbx, gleekit } from "gleekit";

interface FileOptions<Shape> {
  path: string;
  default: () => Shape;
  parse?: (raw: string) => Shape;
  serialise?: (raw: Shape) => string;
}

interface FileSetOptions<Key, Shape> {
  path: (key: Key) => string;
  default: (key?: Key) => Shape;
  parse?: (raw: string) => Shape;
  serialise?: (raw: Shape) => string;
}
const parseJson = (raw) => JSON.parse(raw);
const serialiseJson = (raw) => JSON.stringify(raw);

interface FileDbOptions {
  dbName?: string;
}
class FileSet<Key, Shape> {
  db: FileDb;
  path: (key: Key) => string;
  parse: (raw: string) => Shape;
  default: (key?: Key) => Shape;
  serialise: (raw: Shape) => string;
  constructor(db: FileDb, opts: FileSetOptions<Key, Shape>) {
    this.db = db;
    this.path = opts.path;
    this.parse = opts.parse || parseJson;
    this.serialise = opts.serialise || serialiseJson;
    this.default = opts.default;
  }
  async get(key: Key): Promise<Shape> {
    // What happens on 409?
    const raw = await getRawDbx(this.path(key));
    return raw.ok ? raw.json() : this.default();
  }
  put(key: Key, value: Shape) {
    return this.db.put(this.path(key), value);
  }
}

const REV_HEADER = "x-file-rev";

/**
 * Thrown by File.put when the file was changed elsewhere since we read it.
 */
export class ConflictError extends Error {
  constructor(path: string) {
    super(`${path} was changed elsewhere`);
  }
}

// TODO: sort this mess, its' half JSON half not.
export class File<Shape> {
  db: FileDb;
  path: string;
  parse: (raw: string) => Shape;
  default: () => Shape;
  serialise: (raw: Shape) => string;
  /**
   * Dropbox revision we last read or wrote, "new" if the file didn't exist, or null if
   * the server doesn't report revisions (e.g. dev server), in which case puts overwrite.
   */
  rev: string | null = null;
  _pendingPut: Promise<unknown> = Promise.resolve();
  constructor(db: FileDb, opts: FileOptions<Shape>) {
    this.db = db;
    this.path = opts.path;
    this.parse = opts.parse || parseJson;
    this.serialise = opts.serialise || serialiseJson;
    this.default = opts.default;
  }
  async get(): Promise<Shape> {
    const raw = await getRawDbx(this.path);
    if (raw.status === 404) {
      this.rev = "new";
      return this.default();
    }
    if (!raw.ok) {
      // Don't fall back to the default here, as saving it would wipe the real file.
      throw new Error(`Failed to load ${this.path}: ${raw.status}`);
    }
    this.rev = raw.headers.get(REV_HEADER);
    return raw.json();
  }
  /**
   * Returns true if the file has been changed elsewhere since we last read or wrote it.
   */
  async isStale(): Promise<boolean> {
    if (this.rev === null) return false;
    const raw = await getRawDbx(this.path);
    if (raw.status === 404) return this.rev !== "new";
    if (!raw.ok) return false;
    const rev = raw.headers.get(REV_HEADER);
    return rev !== null && rev !== this.rev;
  }
  /**
   * Saves the value, rejecting with ConflictError if the file was changed elsewhere.
   * Puts are queued so a put never uses the revision a previous put is about to replace.
   */
  put(value: Shape) {
    const result = this._pendingPut.then(() => this._put(value));
    this._pendingPut = result.catch(() => {});
    return result;
  }
  async _put(value: Shape) {
    const headers: Record<string, string> = {
      "x-file-upload-path": this.path,
      "Content-Type": "application/octet-stream",
    };
    if (this.rev) headers[REV_HEADER] = this.rev;
    const res = await fetch("/api/dbx/upload", {
      method: "POST",
      credentials: "include",
      headers,
      body: new Blob([JSON.stringify(value, null, 2)], { type: "text/plain" }),
    });
    if (res.status === 401) {
      window.location.href = `/login?returnTo=${encodeURIComponent(
        window.location.pathname + window.location.search + window.location.hash
      )}`;
      throw new Error("Logged out");
    }
    if (res.status === 409) throw new ConflictError(this.path);
    if (!res.ok) throw new Error(`Failed to save ${this.path}: ${res.status}`);
    const rev = res.headers.get(REV_HEADER);
    if (rev) this.rev = rev;
    return res;
  }
}

class Delayer {
  delay: number;
  queue: Record<string, any>;
  timeout: any;
  constructor() {
    this.queue = {};
    this.delay = 3000;
  }
  flush() {
    // could something be added while it it doing this?
    for (const path in this.queue) {
      putJsonDbx(path, this.queue[path]);
      delete this.queue[path];
    }
  }
  push(path: string, value: any) {
    this.queue[path] = value;
    if (this.timeout) {
      clearTimeout(this.timeout);
    }
    this.timeout = setTimeout(() => this.flush(), this.delay);
  }
}

class FileDb {
  delayer: Delayer;
  // pass dbAdapter, apiAdapter, uiAdapter
  constructor(options: FileDbOptions) {
    this.delayer = new Delayer();
  }
  fileSet<Key, Shape>(opts: FileSetOptions<Key, Shape>) {
    return new FileSet(this, opts);
  }
  file<Shape>(opts: FileOptions<Shape>) {
    return new File(this, opts);
  }
  /**
   * Gets a file from IndexedDb, else from Dropbox.
   */
  get() {}
  /**
   * Puts a file to IndexedDb, and adds operation to batch.
   */
  put(path, value) {
    this.delayer.push(path, value);
  }
  /**
   * Deletes a file from IndexedDb, and adds operation to batch.
   */
  delete() {}
  /**
   * Synchronises local changes to Dropbox.
   */
  flush() {}
}

export const getDb = (options: FileDbOptions) => new FileDb(options);
