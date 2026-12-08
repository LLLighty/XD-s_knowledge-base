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
  return transaction(["modules"], "readwrite", store => {
    const table = store("modules");
    const lookup = table.get(module.id);
    lookup.onsuccess = () => table.put({...lookup.result,...module});
  });
}

export function setModuleOrder(ids) {
  return transaction(["modules"], "readwrite", (store, finish, abort) => {
    const table = store("modules");
    const lookup = table.getAll();
    lookup.onsuccess = () => {
      const modules = new Map(lookup.result.map(module => [module.id,module]));
      if (ids.length !== modules.size || new Set(ids).size !== ids.length || ids.some(id => !modules.has(id))) {
        return abort("模块列表已变化。刷新列表后请重试。");
      }
      ids.forEach((id,position) => table.put({...modules.get(id),position}));
    };
  });
}

export function saveTab(moduleId, tab, editing = false) {
  return transaction(["modules"], "readwrite", (store, finish, abort) => {
    const table = store("modules");
    const lookup = table.get(moduleId);
    lookup.onsuccess = () => {
      const module = lookup.result;
      if (!module) return abort("模块已删除。");
      const tabs = module.tabs ?? [];
      if (tabs.some(item => item.id !== tab.id && item.name.toLocaleLowerCase() === tab.name.toLocaleLowerCase())) return abort("已有同名页签。");
      if (editing && !tabs.some(item => item.id === tab.id)) return abort("页签已删除。");
      table.put({...module,tabs:editing ? tabs.map(item => item.id === tab.id ? tab : item) : [...tabs,tab]});
    };
  });
}

export function deleteTab(moduleId, tabId) {
  return transaction(["modules","entries"], "readwrite", (store, finish, abort) => {
    const entries = store("entries").index("module").getAll(moduleId);
    entries.onsuccess = () => {
      if (entries.result.some(item => item.tab === tabId)) return abort("请先把该页签里的内容移到其他页签。");
      const modules = store("modules");
      const lookup = modules.get(moduleId);
      lookup.onsuccess = () => {
        const module = lookup.result;
        if (module) modules.put({...module,tabs:(module.tabs ?? []).filter(item => item.id !== tabId)});
      };
    };
  });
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
    const groups = new Map();
    const table = store("entries");
    for (const entry of entries) {
      if (!groups.has(entry.module)) groups.set(entry.module, []);
      groups.get(entry.module).push(entry);
    }
    const put = item => {
      if (item.kind === "note" && item.noteImages?.length) {
        const previous = table.get(item.id);
        previous.onsuccess = () => putNotebookFields(withImageMarks(item,previous.result));
        return;
      }
      putNotebookFields(item);
    };
    const putNotebookFields = item => {
      if (item.documentNotebook) {
        const lookup = table.get(item.id);
        lookup.onsuccess = () => table.put({...item,notebookSections:lookup.result?.notebookSections ?? item.notebookSections ?? []});
      } else if (item.notebookParent) {
        const root = table.get(item.notebookParent);
        root.onsuccess = () => {
          if (!root.result?.documentNotebook) return abort("所选笔记本已删除，请重新选择。");
          if (item.notebookSection && !(root.result.notebookSections ?? []).some(section => section.id === item.notebookSection)) {
            return abort("所选笔记本分区不存在，请重新选择。");
          }
          table.put(item);
        };
      } else table.put(item);
    };
    for (const [id, items] of groups) {
      if (!id) {
        if (items.some(item => item.tab)) return abort("请先选择所属模块。");
        items.forEach(put);
        continue;
      }
      const request = store("modules").get(id);
      request.onsuccess = () => {
        const module = request.result;
        if (!module) return abort("这个模块已删除，请重新选择。");
        const tabs = new Set((module.tabs ?? []).map(tab => tab.id));
        if (items.some(item => item.tab && !tabs.has(item.tab))) return abort("这个页签已删除，请重新选择。");
        items.forEach(put);
      };
    }
  });
}

export function updateLinkTitle(previous, name) {
  return transaction(["entries"], "readwrite", (store, finish) => {
    const table = store("entries");
    const lookup = table.get(previous.id);
    lookup.onsuccess = () => {
      const entry = lookup.result;
      if (!entry || entry.kind !== "link" || entry.url !== previous.url || entry.name !== previous.name ||
          entry.linkTitleMode !== previous.linkTitleMode) return;
      const updated = {...entry, name, linkTitleMode:"automatic"};
      table.put(updated);
      finish(updated);
    };
  });
}

function withImageMarks(item, previous) {
  if (!item.noteImages?.length || !previous?.noteImages?.length) return item;
  const oldImages = new Map(previous.noteImages.map(image => [image.id,image]));
  return {...item,noteImages:item.noteImages.map(image => {
    const stored = oldImages.get(image.id);
    return stored?.documentMarks ? {...image,documentMarks:stored.documentMarks} : image;
  })};
}

function updateEntry(id, change) {
  return transaction(["entries"], "readwrite", (store, finish, abort) => {
    const table = store("entries");
    const lookup = table.get(id);
    lookup.onsuccess = () => {
      try {
        const item = change(lookup.result);
        table.put(item);
        finish(item);
      } catch (error) {
        abort(error.message);
      }
    };
  });
}

export function updateDocumentEntry(id, revision, change) {
  return updateEntry(id,item => {
    if (item?.kind !== "media" || item.documentRevision !== revision) throw new Error("原文件已删除或替换，请重新打开附件。");
    return change(item);
  });
}

export function updateNoteContent(id, prior, change) {
  return updateEntry(id,item => {
    if (item?.kind !== "note" || item.noteHtml !== prior) throw new Error("笔记已更新，请重新打开后再修改。");
    return change(item);
  });
}

export function updatePicture(id, imageId, change) {
  return updateEntry(id,item => {
    if (item?.kind !== "note" || !item.noteImages?.some(image => image.id === imageId)) {
      throw new Error("原图片已移除，请重新打开笔记。");
    }
    return {...item,noteImages:item.noteImages.map(image => image.id === imageId ? change(image) : image),updated:Date.now()};
  });
}

export function appendNoteExcerpt(id, change) {
  return updateEntry(id,item => {
    if (item?.kind !== "note") throw new Error("目标笔记已删除，请重新选择。");
    return change(item);
  });
}

export function updateNotebook(id, change) {
  return updateEntry(id,item => {
    if (item?.kind !== "note" || !item.documentNotebook) throw new Error("笔记本已删除，请另选一个。");
    return change(item);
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
    const entries = store("entries");
    const lookup = entries.get(id);
    lookup.onsuccess = () => {
      entries.delete(id);
      if (!lookup.result?.documentNotebook) return;
      const pages = entries.openCursor();
      pages.onsuccess = () => {
        const page = pages.result;
        if (!page) return;
        if (page.value.notebookParent === id) {
          const {notebookParent,notebookSection,...note} = page.value;
          page.update(note);
        }
        page.continue();
      };
    };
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

export function getEntry(id) {
  return transaction(["entries"],"readonly",(store,finish) => {
    const request = store("entries").get(id);
    request.onsuccess = () => finish(request.result);
  });
}

export function saveLessonNote(id, name, content) {
  return transaction(["entries"],"readwrite",(store,finish,abort) => {
    const table = store("entries");
    const request = table.get(id);
    request.onsuccess = () => {
      const previous = request.result;
      if (previous && previous.kind !== "note") return abort("同名记录不是笔记，请刷新后重试。");
      const defaults = {id,name,kind:"note",module:"",tab:"",tags:[],url:""};
      const updated = withImageMarks({...(previous ?? defaults),...content,updated:Date.now()},previous);
      table.put(updated);
      finish(updated);
    };
  });
}
