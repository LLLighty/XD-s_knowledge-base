import { librarySnapshot, restoreLibrary } from "./library-store.mjs";
import { readBookSnapshot, restoreBookSnapshot } from "./pdf.mjs?v=two-textbooks-1";
import { allowedImages, isDocumentType } from "./library-core.mjs?v=document-reader-1";

const encoder = new TextEncoder();
const chunksSize = 4 * 1024 * 1024;
const prefsKey = /^covered-snow:(?:appearance-icons$|marks:|start:|answer-|completed-|minna-(?:answer-|completed-))/;

export function toBase64(bytes) {
  let text = "";
  for (let i = 0; i < bytes.length; i += 8192) text += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return btoa(text);
}

export function fromBase64(value) {
  return Uint8Array.from(atob(value), char => char.charCodeAt(0));
}

export async function blobSha(bytes) {
  const header = encoder.encode("blob " + bytes.length + "\0");
  const git = new Uint8Array(header.length + bytes.length);
  git.set(header);
  git.set(bytes, header.length);
  const hash = new Uint8Array(await crypto.subtle.digest("SHA-1", git));
  return Array.from(hash, b => b.toString(16).padStart(2, "0")).join("");
}

function readPrefs() {
  const selected = [];
  for (let i = 0; i < localStorage.length; i++) {
    const key = localStorage.key(i);
    if (prefsKey.test(key)) selected.push([key, localStorage.getItem(key)]);
  }
  return selected.sort(([a], [b]) => a.localeCompare(b));
}

export async function snapshot() {
  const [library, books] = await Promise.all([librarySnapshot(), readBookSnapshot()]);
  return { library, books, prefs:readPrefs() };
}

export async function pack(data) {
  const chunks = new Map();
  async function encode(file) {
    const hashes = [];
    for (let offset = 0; offset < file.size; offset += chunksSize) {
      const part = file.slice(offset, offset + chunksSize);
      const sha = await blobSha(new Uint8Array(await part.arrayBuffer()));
      chunks.set(sha, part);
      hashes.push(sha);
    }
    return { type:file.type, size:file.size, hashes };
  }

  async function encodeRecord({file,...record}) {
    return {...record,file:await encode(file)};
  }
  const images = await Promise.all(data.library.snapshots.map(encodeRecord));
  const entries = await Promise.all(data.library.entries.map(async item => {
    if (item.kind === "media") return encodeRecord(item);
    if (item.kind === "note" && item.noteImages) return {...item,noteImages:await Promise.all(item.noteImages.map(encodeRecord))};
    return item;
  }));
  const books = await Promise.all(data.books.map(async item => {
    if (!item) return null;
    const {bytes,...record} = item;
    return {...record, file:await encode(new Blob([bytes], { type:"application/pdf" }))};
  }));
  const manifest = { version:1, library:{modules:data.library.modules,entries,snapshots:images},books,prefs:data.prefs };
  const bytes = encoder.encode(JSON.stringify(manifest));
  if (bytes.length > 32 * 1024 * 1024) throw new Error("知识库文字记录超过同步容量。");
  const empty = !data.library.modules.length && !data.library.entries.length && !images.length && !books.some(Boolean) && !data.prefs.length;
  return { manifest, bytes, sha:await blobSha(bytes), chunks, empty };
}

export function referencedChunks(manifest) {
  const files = [
    ...manifest.library.snapshots.map(item => item.file),
    ...manifest.library.entries.filter(item => item.kind === "media").map(item => item.file),
    ...manifest.library.entries.flatMap(item => (item.noteImages ?? []).map(image => image.file)),
    ...manifest.books.filter(Boolean).map(item => item.file)
  ];
  const hashes = new Set();
  for (const file of files) {
    if (!Number.isSafeInteger(file.size) || file.size < 0 || typeof file.type !== "string" ||
        !Array.isArray(file.hashes) || file.hashes.length !== Math.ceil(file.size / chunksSize)) throw new Error("云端附件目录无效。");
    for (const sha of file.hashes) {
      if (typeof sha !== "string" || !/^[a-f0-9]{40}$/.test(sha)) throw new Error("云端附件识别码无效。");
      hashes.add(sha);
    }
  }
  return hashes;
}

export function validateManifest(data) {
  if (data?.version !== 1 || !data.library || !Array.isArray(data.books) || ![2,4].includes(data.books.length) ||
      !Array.isArray(data.prefs) || !["modules","entries","snapshots"].every(name => Array.isArray(data.library[name]))) {
    throw new Error("云端资料版本无法读取。");
  }
  const id = item => item && typeof item.id === "string";
  const modules = new Map(data.library.modules.map(item => [item?.id,item]));
  const validTabs = tabs => Array.isArray(tabs) && tabs.every(tab => id(tab) && typeof tab.name === "string") &&
    new Set(tabs.map(tab => tab.id)).size === tabs.length;
  const linkIds = new Set(data.library.entries.filter(item => item?.kind === "link").map(item => item.id));
  const validNoteImages = list => Array.isArray(list) &&
    list.every(image => id(image) && typeof image.name === "string" && allowedImages.has(image.file?.type)) &&
    new Set(list.map(image => image.id)).size === list.length;
  const webUrl = value => {
    try { return typeof value === "string" && ["https:","http:"].includes(new URL(value).protocol); }
    catch { return false; }
  };
  if (!data.library.modules.every(item => id(item) && typeof item.name === "string" && typeof item.description === "string" &&
          (item.position === undefined || Number.isSafeInteger(item.position) && item.position >= 0) &&
          (item.tabs === undefined || validTabs(item.tabs))) ||
      !data.library.entries.every(item => id(item) && typeof item.name === "string" && typeof item.body === "string" &&
          Number.isFinite(item.updated) && Array.isArray(item.tags) && item.tags.every(tag => typeof tag === "string") &&
          typeof item.module === "string" && (!item.module || modules.has(item.module)) &&
          (item.tab === undefined || item.tab === "" || typeof item.tab === "string" && modules.get(item.module)?.tabs?.some(tab => tab.id === item.tab)) &&
          (item.kind !== "note" ? item.noteImages === undefined : item.noteImages === undefined || validNoteImages(item.noteImages)) &&
          (item.kind !== "note" || item.noteHtml === undefined || typeof item.noteHtml === "string") &&
          (item.kind === "note" || item.kind === "link" && webUrl(item.url) ||
           item.kind === "media" && typeof item.fileName === "string" &&
             (isDocumentType(item.file?.type) || allowedImages.has(item.file?.type)))) ||
      !data.library.snapshots.every(item => id(item) && typeof item.name === "string" && webUrl(item.url) &&
          linkIds.has(item.entry) && Number.isFinite(item.created) && Array.isArray(item.marks)) ||
      !data.books.every(book => book === null || id(book) && typeof book.name === "string" && book.starts && book.file?.type === "application/pdf") ||
      !data.prefs.every(pair => Array.isArray(pair) && pair.length === 2 && typeof pair[0] === "string" && prefsKey.test(pair[0]) &&
          typeof pair[1] === "string" && (() => { try { JSON.parse(pair[1]); return true; } catch { return false; } })())) {
    throw new Error("云端资料内容无效。");
  }
  for (const values of Object.values(data.library)) {
    if (new Set(values.map(item => item.id)).size !== values.length) throw new Error("云端资料包含重复项目。");
  }
  referencedChunks(data);
  return data;
}

export async function unpack(manifest, fetchChunk) {
  const cache = new Map();
  async function decode(file) {
    const pieces = [];
    for (const hash of file.hashes) {
      if (!cache.has(hash)) {
        const bytes = await fetchChunk(hash);
        if (await blobSha(bytes) !== hash) throw new Error("附件校验失败，已保留本地资料。");
        cache.set(hash, new Blob([bytes]));
      }
      pieces.push(cache.get(hash));
    }
    const blob = new Blob(pieces, {type:file.type});
    if (blob.size !== file.size) throw new Error("云端附件长度不符。");
    return blob;
  }

  const library = {...manifest.library, entries:[], snapshots:[]};
  async function decodeRecord({file,...record}) {
    return {...record,file:await decode(file)};
  }
  for (const item of manifest.library.snapshots) library.snapshots.push(await decodeRecord(item));
  for (const item of manifest.library.entries) {
    if (item.kind === "media") library.entries.push(await decodeRecord(item));
    else if (item.kind === "note" && item.noteImages) {
      const images = [];
      for (const image of item.noteImages) images.push(await decodeRecord(image));
      library.entries.push({...item,noteImages:images});
    } else library.entries.push(item);
  }
  const books = [];
  for (const book of manifest.books) {
    if (!book) { books.push(null); continue; }
    const {file,...record} = book;
    books.push({...record, bytes:await (await decode(file)).arrayBuffer()});
  }
  return { library, books, prefs:manifest.prefs };
}

function restorePrefs(next) {
  const previous = readPrefs();
  const clear = () => readPrefs().forEach(([key]) => localStorage.removeItem(key));
  try {
    clear();
    for (const [key, value] of next) localStorage.setItem(key, value);
  } catch (error) {
    clear();
    for (const [key, value] of previous) localStorage.setItem(key, value);
    throw error;
  }
}

export async function restoreSnapshot(data, previous) {
  // Each IndexedDB update is transactional. Roll back completed updates if a different store rejects the import.
  await restoreBookSnapshot(data.books);
  try {
    restorePrefs(data.prefs);
    try {
      await restoreLibrary(data.library);
    } catch (error) {
      restorePrefs(previous.prefs);
      throw error;
    }
  } catch (error) {
    await restoreBookSnapshot(previous.books);
    throw error;
  }
}

export function syncDirection(local, remoteSha, baseline) {
  if (local.sha === remoteSha) return "same";
  if (!remoteSha) return baseline ? "conflict" : local.empty ? "same" : "upload";
  if (!baseline) return local.empty ? "download" : "conflict";
  if (remoteSha === baseline) return "upload";
  if (local.sha === baseline) return "download";
  return "conflict";
}
