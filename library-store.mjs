let connection;

function database() {
  connection ??= new Promise((resolve, reject) => {
    const request = indexedDB.open("personal-knowledge-library", 1);
    request.onupgradeneeded = () => {
      const db = request.result;
      db.createObjectStore("modules", { keyPath: "id" });
      db.createObjectStore("entries", { keyPath: "id" }).createIndex("module", "module");
      db.createObjectStore("snapshots", { keyPath: "id" }).createIndex("entry", "entry");
    };
    request.onsuccess = () => {
      const db = request.result;
      db.onversionchange = () => { db.close(); connection = null; };
      resolve(db);
    };
    request.onerror = () => { connection = null; reject(request.error); };
  });
  return connection;
}

async function transaction(names, mode, action) {
  const db = await database();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(names, mode);
    let result;
    let error;
    const store = name => tx.objectStore(name);
    const finish = value => { result = value; };
    const abort = message => { error = new Error(message); tx.abort(); };
    tx.oncomplete = () => resolve(result);
    tx.onabort = () => reject(error ?? tx.error ?? new Error("保存操作已取消。"));
    try { action(store, finish, abort); }
    catch (failure) { error = failure; tx.abort(); }
  });
}

export function records(name) {
  return transaction([name], "readonly", (store, finish) => {
    const request = store(name).getAll();
    request.onsuccess = () => finish(request.result);
  });
}

export function saveModule(module) {
  return transaction(["modules"], "readwrite", store => store("modules").put(module));
}

export function deleteModule(id) {
  return transaction(["modules", "entries"], "readwrite", (store, finish, abort) => {
    const request = store("entries").index("module").count(id);
    request.onsuccess = () => {
      if (request.result) abort("请先把这个模块里的内容移动到其他模块。");
      else store("modules").delete(id);
    };
  });
}

export function saveEntries(entries) {
  if (!entries.length) return Promise.resolve();
  return transaction(["entries", "modules"], "readwrite", (store, finish, abort) => {
    const module = entries[0].module;
    const putEntries = () => entries.forEach(entry => store("entries").put(entry));
    if (!module) putEntries();
    else {
      const request = store("modules").get(module);
      request.onsuccess = () => request.result ? putEntries() : abort("这个模块已删除，请重新选择。");
    }
  });
}

export function deleteEntry(id) {
  return transaction(["entries", "snapshots"], "readwrite", store => {
    const snapshots = store("snapshots");
    const request = snapshots.index("entry").openCursor(id);
    request.onsuccess = () => {
      const cursor = request.result;
      if (cursor) { cursor.delete(); cursor.continue(); }
    };
    store("entries").delete(id);
  });
}

export function entrySnapshots(id) {
  return transaction(["snapshots"], "readonly", (store, finish) => {
    const request = store("snapshots").index("entry").getAll(id);
    request.onsuccess = () => finish(request.result);
  });
}

export function saveSnapshot(snapshot) {
  return transaction(["entries", "snapshots"], "readwrite", (store, finish, abort) => {
    const request = store("entries").get(snapshot.entry);
    request.onsuccess = () => {
      if (request.result?.kind === "link") store("snapshots").put(snapshot);
      else abort("原链接已删除，无法保存快照。");
    };
  });
}

export function changeAnnotations(id, change) {
  return transaction(["snapshots"], "readwrite", (store, finish, abort) => {
    const snapshots = store("snapshots");
    const request = snapshots.get(id);
    request.onsuccess = () => {
      const snapshot = request.result;
      if (!snapshot) return abort("这张快照已删除。");
      snapshot.marks = change(snapshot.marks);
      snapshots.put(snapshot);
      finish(snapshot);
    };
  });
}

export function deleteSnapshot(id) {
  return transaction(["snapshots"], "readwrite", store => store("snapshots").delete(id));
}

export function librarySnapshot() {
  const names = ["modules", "entries", "snapshots"];
  return transaction(names, "readonly", (store, finish) => {
    const data = {};
    for (const name of names) {
      const request = store(name).getAll();
      request.onsuccess = () => {
        data[name] = request.result;
        if (Object.keys(data).length === names.length) finish(data);
      };
    }
  });
}

export function restoreLibrary(data) {
  const names = ["modules", "entries", "snapshots"];
  return transaction(names, "readwrite", store => {
    for (const name of names) {
      const table = store(name);
      table.clear();
      for (const record of data[name]) table.put(record);
    }
  });
}
