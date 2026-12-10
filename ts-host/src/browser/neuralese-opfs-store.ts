import {verifyNativeDerivativeGradientOrigin} from '../native/native-derivative-origin.js';
import { verifyNativeStateDerivation } from '../native/native-state-derivation.js';
/**
 * The browser runtime's native artifact archive: content-addressed positional/hybrid states and named tensors in the
 * origin-private file system (OPFS), one safetensors file per artifact ID. The archive keeps artifacts across page
 * reloads and backs native restore when the serving model loses them (a server restart).
 *
 * Metadata of every artifact is read from the files' headers when the store opens and kept in memory, so `peek`, `meta`
 * and `has` need no I/O. A native state is stored as its wire, the bytes as received (`putNativeStateWire`), and read
 * back as views of those bytes: payloads are read on demand, verified against their ID when read from OPFS (an
 * artifact whose bytes do not hash to its name is removed and reported as `neuralese-block-integrity`), and kept
 * resident within a byte budget, least recently used first out. Native artifacts move between the store and `.nz` files by ID (`importNz`, `exportNz`).
 *
 * The directory is per origin: tabs of one origin share it. Writes are safe to share (equal IDs are equal bytes; a
 * file is replaced only when its write closes); an artifact another tab wrote is found on a lookup miss. Pins are this
 * store object's own, and `collect` deletes files for the whole origin: collect only with every runtime's references.
 */
import { nativeArtifactDependencyClosure, importNativeArtifactBundle, decodeNativeTensorArtifact, encodeNativeTensorArtifact, nativeTensorArtifactBlockMeta, type NativeTensorArtifact, MemoryNeuraleseStore, decodeNativeState, encodeNativeStateWire, nativeStateView, nativeStateBlockMeta, type NativeStateArtifact, type NeuraleseBlockMeta,
  type NeuraleseStore } from '../native/neuralese-store.js';
import { decodeNz, encodeNz, NZ_FORMAT, NzFileError, type NzHeader } from '../native/nz-file.js';

type Writable = { write(data: Uint8Array): Promise<void>; close(): Promise<void>; abort(): Promise<void> };
type OpfsFileHandle = { getFile(): Promise<Blob>; createWritable(): Promise<Writable> };
export type OpfsDirectoryHandle = {
  getDirectoryHandle(name: string, options?: { create?: boolean }): Promise<OpfsDirectoryHandle>;
  getFileHandle(name: string, options?: { create?: boolean }): Promise<OpfsFileHandle>;
  removeEntry(name: string): Promise<void>;
  keys(): AsyncIterable<string>;
};
/** `navigator.storage`, or a stand-in with its `getDirectory`. */
export type OpfsStorage = { getDirectory(): Promise<OpfsDirectoryHandle> };

export type OpfsNeuraleseStoreOptions = {
  /** Defaults to `navigator.storage`. */
  storage?: OpfsStorage;
  /** Directory under the OPFS root (default `natlang-native-artifacts`). */
  directory?: string;
  /** Payload bytes kept in memory after a put or get (default 64 MiB); older payloads are read from OPFS again. */
  residentBytes?: number;
};

const DIRECTORY = 'natlang-native-artifacts';
const ID = /^(?:nzs1|nnt1)_[a-z2-7]{52}$/;

/** Whether this browser offers OPFS (`navigator.storage.getDirectory`). */
export function opfsAvailable(storage: unknown = globalThis.navigator?.storage): boolean {
  return typeof (storage as OpfsStorage | undefined)?.getDirectory === 'function';
}

async function bytesOf(blob: Blob, start?: number, end?: number): Promise<Uint8Array> {
  return new Uint8Array(await (start === undefined ? blob : blob.slice(start, end)).arrayBuffer());
}

/** A block file's metadata from its safetensors header alone, without reading the payload. */
async function readMeta(file: Blob): Promise<NeuraleseBlockMeta> {
  if (file.size < 8) throw new Error('not a safetensors body');
  const size = Number(new DataView((await bytesOf(file, 0, 8)).buffer).getBigUint64(0, true));
  if (8 + size > file.size) throw new Error('header length exceeds the file');
  const header = JSON.parse(new TextDecoder().decode(await bytesOf(file, 8, 8 + size))) as Record<string, any>;
  const native = JSON.parse(String(header.__metadata__?.['natlang.native_state'] ?? 'null'));
  if(native?.id)return nativeStateBlockMeta({id:native.id,metadata:native,tensors:header as never});
  const named=JSON.parse(String(header.__metadata__?.['natlang.native_tensor_artifact']??'null'));
  if(!named?.id)throw new Error('no native artifact metadata');
  return nativeTensorArtifactBlockMeta({id:named.id,metadata:named});
}

export class OpfsNeuraleseStore implements NeuraleseStore {
  private readonly index = new Map<string, NeuraleseBlockMeta>();
  /** Resident payloads, least recently used first (Map order). */
  private readonly resident = new Map<string, Uint8Array>();
  private residentSize = 0;
  private readonly pins = new Map<string, number>();
  /** One write at a time per block ID. */
  private readonly writes = new Map<string, Promise<unknown>>();

  private constructor(private readonly directory: OpfsDirectoryHandle, readonly residentBytes: number,
    /** Files at open that were not readable native artifacts (left in place, not indexed). */
    readonly unreadable: readonly string[]) {}

  /** Open (creating) the archive and index the metadata of every block it holds. */
  static async open(options: OpfsNeuraleseStoreOptions = {}): Promise<OpfsNeuraleseStore> {
    const storage = options.storage ?? (globalThis.navigator?.storage as unknown as OpfsStorage | undefined);
    if (!opfsAvailable(storage)) throw new Error('OpfsNeuraleseStore: this browser offers no origin-private file system');
    const directory = await (await storage!.getDirectory()).getDirectoryHandle(options.directory ?? DIRECTORY, { create: true });
    const entries: [string, NeuraleseBlockMeta][] = [], unreadable: string[] = [];
    for await (const name of directory.keys()) {
      if (!ID.test(name)) continue; // swap files of unfinished writes and anything else
      try {
        const meta = await readMeta(await (await directory.getFileHandle(name)).getFile());
        if (meta.id !== name) throw new Error(`names block ${meta.id}`);
        entries.push([name, meta]);
      } catch { unreadable.push(name); }
    }
    const store = new OpfsNeuraleseStore(directory, options.residentBytes ?? 64 * 2 ** 20, unreadable);
    for (const [id, meta] of entries) store.index.set(id, meta);
    return store;
  }

  private remember(id: string, data: Uint8Array): void {
    const old = this.resident.get(id);
    if (old) { this.resident.delete(id); this.residentSize -= old.length; }
    if (data.length > this.residentBytes) return;
    this.resident.set(id, data);
    this.residentSize += data.length;
    for (const [oldest, bytes] of this.resident) {
      if (this.residentSize <= this.residentBytes) break;
      this.resident.delete(oldest); this.residentSize -= bytes.length;
    }
  }

  private forget(id: string): void {
    this.index.delete(id);
    const old = this.resident.get(id);
    if (old) { this.resident.delete(id); this.residentSize -= old.length; }
  }

  private serialized<T>(id: string, run: () => Promise<T>): Promise<T> {
    const next = (this.writes.get(id) ?? Promise.resolve()).catch(() => undefined).then(run);
    this.writes.set(id, next);
    void next.finally(() => { if (this.writes.get(id) === next) this.writes.delete(id); }).catch(() => undefined);
    return next;
  }

  private async writeWire(id: string, wire: Uint8Array): Promise<void> {
    const writable = await (await this.directory.getFileHandle(id, { create: true })).createWritable();
    try {
      await writable.write(wire);
      await writable.close();
    } catch (error) {
      await writable.abort().catch(() => undefined);
      throw error;
    }
  }

  /** Metadata of a native artifact on file that is not indexed (another tab wrote it), indexed from now on. */
  private async discover(id: string): Promise<NeuraleseBlockMeta | undefined> {
    if (!ID.test(id)) return undefined;
    let file: Blob;
    try { file = await (await this.directory.getFileHandle(id)).getFile(); } catch { return undefined; }
    try {
      const meta = await readMeta(file);
      if (meta.id !== id) return undefined;
      this.index.set(id, meta);
      return meta;
    } catch { return undefined; }
  }

  private async writeNativeArtifact<T extends {id:string}>(artifact:T,wire:Uint8Array,meta:NeuraleseBlockMeta,
      read:()=>Promise<T|undefined>):Promise<T>{
    return this.serialized(artifact.id,async()=>{
      if(await this.has(artifact.id)){const found=await read();if(found)return found;}
      await this.writeWire(artifact.id,wire);this.index.set(artifact.id,meta);this.remember(artifact.id,wire);
      return artifact.id.startsWith('nzs1_')?nativeStateView(artifact as unknown as NativeStateArtifact) as unknown as T:structuredClone(artifact);
    });
  }
  private async readNativeArtifact<T extends {id:string}>(id:string,decode:(wire:Uint8Array,resident:boolean)=>T):Promise<[T,Uint8Array]|undefined>{
    if(!(await this.has(id)))return undefined;
    let wire=this.resident.get(id);const resident=wire!==undefined;
    if(!wire)try{wire=await bytesOf(await(await this.directory.getFileHandle(id)).getFile());}
    catch{this.forget(id);return undefined;}
    try{
      const artifact=decode(wire,resident);if(artifact.id!==id)throw new Error('content address differs');
      this.remember(id,wire);return [artifact,wire];
    }catch(error){this.forget(id);await this.directory.removeEntry(id).catch(()=>undefined);
      throw new NzFileError('neuralese-block-integrity',`native artifact ${id}: ${String(error)}`);}
  }
  private readNativeState(id:string){
    // Resident bytes were verified when they entered; a file is read and verified anew.
    return /^nzs1_[a-z2-7]{52}$/.test(id)?this.readNativeArtifact(id,(wire,resident)=>decodeNativeState(wire,resident?id:undefined)):undefined;
  }
  async putNativeState(input:Omit<NativeStateArtifact,'id'>):Promise<NativeStateArtifact>{
    const {id,wire}=encodeNativeStateWire(input);
    return this.putNativeStateWire(wire,id);
  }
  async putNativeStateWire(wire:Uint8Array,verifiedId?:string):Promise<NativeStateArtifact>{
    const artifact=decodeNativeState(wire,verifiedId);
    if(artifact.metadata.derivation)await verifyNativeStateDerivation(this,artifact);
    return this.writeNativeArtifact(artifact,wire,nativeStateBlockMeta(artifact),()=>this.getNativeState(artifact.id));
  }
  async getNativeState(id:string):Promise<NativeStateArtifact|undefined>{
    return (await this.readNativeState(id))?.[0];
  }
  /** The stored file's bytes as they are. */
  async getNativeStateWire(id:string):Promise<Uint8Array|undefined>{
    return (await this.readNativeState(id))?.[1];
  }
  async putNativeTensorArtifact(input:Omit<NativeTensorArtifact,'id'>):Promise<NativeTensorArtifact>{
    await verifyNativeDerivativeGradientOrigin(this,input);
    const wire=encodeNativeTensorArtifact(input),artifact=decodeNativeTensorArtifact(wire);
    return this.writeNativeArtifact(artifact,wire,nativeTensorArtifactBlockMeta(artifact),()=>this.getNativeTensorArtifact(artifact.id));
  }
  async getNativeTensorArtifact(id:string):Promise<NativeTensorArtifact|undefined>{
    return /^nnt1_[a-z2-7]{52}$/.test(id)?(await this.readNativeArtifact(id,(wire,resident)=>decodeNativeTensorArtifact(wire,resident?id:undefined)))?.[0]:undefined;
  }
  async hasNativeTensorArtifact(id:string):Promise<boolean>{return /^nnt1_[a-z2-7]{52}$/.test(id)&&await this.has(id);}

  async hasNativeState(id: string): Promise<boolean> {
    return /^nzs1_[a-z2-7]{52}$/.test(id) && await this.has(id);
  }

  async meta(id: string): Promise<NeuraleseBlockMeta | undefined> {
    const meta = this.index.get(id) ?? await this.discover(id);
    return meta && { ...meta };
  }

  async has(id: string): Promise<boolean> { return (await this.meta(id)) !== undefined; }

  peek(id: string): NeuraleseBlockMeta | undefined {
    const meta = this.index.get(id);
    return meta && { ...meta };
  }

  async pin(id: string): Promise<void> {
    if (!(await this.has(id))) throw new Error(`neuralese-unknown-native-artifact: ${id}`);
    this.pins.set(id, (this.pins.get(id) ?? 0) + 1);
  }

  async unpin(id: string): Promise<void> {
    const count = (this.pins.get(id) ?? 0) - 1;
    if (count > 0) this.pins.set(id, count); else this.pins.delete(id);
  }

  async collect(referenced: ReadonlySet<string>): Promise<string[]> {
    const keep=await nativeArtifactDependencyClosure(this,[...referenced,...this.pins.keys()]);
    const removed: string[] = [];
    for (const id of [...this.index.keys()]) {
      if (keep.has(id)) continue;
      await this.serialized(id, async () => {
        await this.directory.removeEntry(id).catch(() => undefined);
        this.forget(id);
      });
      removed.push(id);
    }
    return removed;
  }

  /** IDs of the native artifacts this store holds (as indexed). */
  ids(): string[] { return [...this.index.keys()]; }
  get size(): number { return this.index.size; }
  /** Payload bytes currently held in memory. */
  get residentInUse(): number { return this.residentSize; }

  /** Import the full native-artifact dependency closure from an archive. */
  async importNz(bytes: Uint8Array): Promise<string[]> {
    const { nativeStates, nativeTensors } = decodeNz(bytes);
    await importNativeArtifactBundle(this,nativeStates,nativeTensors);
    return [...nativeStates.keys(),...nativeTensors.keys()];
  }

  /**
   * A typed `.nz` file holding the native artifact dependency closure for `ids`.
   */
  async exportNz(ids: Iterable<string>, options: { dialect?: string; exports?: NzHeader['exports'];
    provenance?: Record<string, unknown> } = {}): Promise<Uint8Array> {
    const data = new Map<string, Uint8Array>();
    const nativeHeaders: Record<string, { bytes: number }> = {},namedHeaders: Record<string,{bytes:number}>={};
    let nativeDialect: string | undefined;
    for (const id of await nativeArtifactDependencyClosure(this,ids)) {
      if(id.startsWith('nnt1_')){
        const artifact=await this.getNativeTensorArtifact(id);if(!artifact)throw new NzFileError('neuralese-unknown-block',`native tensor ${id} is not in the browser store`);
        const wire=encodeNativeTensorArtifact(artifact);namedHeaders[id]={bytes:wire.length};data.set(id,wire);
        nativeDialect??=nativeTensorArtifactBlockMeta(artifact).dialect;continue;
      }
      if (id.startsWith('nzs1_')) {
        const found = await this.readNativeState(id);
        if (!found) throw new NzFileError('neuralese-unknown-block', `native state ${id} is not in the browser store`);
        const [artifact, wire] = found;   // the stored bytes as they are
        nativeHeaders[id] = { bytes: wire.length };
        data.set(id, wire);
        nativeDialect ??= nativeStateBlockMeta(artifact).dialect;
        continue;
      }
      throw new NzFileError('neuralese-unknown-block', `cannot export unknown native artifact ${id}`);
    }
    const dialect = options.dialect ?? nativeDialect;
    if (!dialect) throw new NzFileError('neuralese-file-format', 'an empty .nz export needs a dialect');
    return encodeNz({ format: NZ_FORMAT, dialect, exports: options.exports ?? {},
      ...(Object.keys(nativeHeaders).length ? { native_states: nativeHeaders } : {}),
      ...(Object.keys(namedHeaders).length ? {native_tensors:namedHeaders}:{}),
      ...(options.provenance ? { provenance: options.provenance } : {}) }, data);
  }
}

/**
 * The browser runtime's native artifact archive: an `OpfsNeuraleseStore` when this browser offers OPFS (artifacts
 * outlive page reloads and server restarts), else a `MemoryNeuraleseStore` (artifacts live as long as the page).
 */
export async function openBrowserNeuraleseStore(options: Omit<OpfsNeuraleseStoreOptions, 'storage'> & { storage?: OpfsStorage | null } = {}):
    Promise<NeuraleseStore> {
  const storage = options.storage === undefined ? globalThis.navigator?.storage as unknown as OpfsStorage | undefined : options.storage;
  if (!storage || !opfsAvailable(storage)) return new MemoryNeuraleseStore();
  try { return await OpfsNeuraleseStore.open({ ...options, storage }); }
  catch { return new MemoryNeuraleseStore(); } // OPFS refused (a private window, blocked site data)
}
