import { allowedImages, cleanTags, isDocumentType, noteFromFile, wordDocumentType } from "./library-core.mjs?v=document-reader-1";

const attachmentTypes = new Map(Object.entries({
  pdf:"application/pdf",docx:wordDocumentType,png:"image/png",jpg:"image/jpeg",jpeg:"image/jpeg",webp:"image/webp",gif:"image/gif",avif:"image/avif"
}));

function classify(file) {
  const extension = file.name.split(".").at(-1)?.toLowerCase();
  if (["md","markdown","txt"].includes(extension)) return {kind:"note",text:"笔记"};
  const type = attachmentTypes.get(extension) ?? file.type;
  if (!file.size) return {text:"空文件"};
  if (isDocumentType(type)) return {kind:"media",type,text:type === wordDocumentType ? "Word" : "PDF"};
  if (allowedImages.has(type)) return {kind:"media",type,text:"图片"};
  return {text:"不支持的格式"};
}

function node(tag,text,className) {
  const item = document.createElement(tag);
  if (text) item.textContent = text;
  if (className) item.className = className;
  return item;
}

const selectedOption = (field, value) => Array.from(field.options).some(option => option.value === value) ? value : "";

export function connectBatchEntry({data,defaults,save,updated}) {
  const dialog = document.getElementById("batch-entry-dialog");
  const form = dialog.querySelector("form");
  const field = id => document.getElementById("batch-"+id);
  const fileInput = field("files");
  const drop = field("drop");
  const list = field("queue");
  const status = field("status");
  const error = field("error");
  const submit = form.querySelector('[type="submit"]');
  const switches = [...form.querySelectorAll("[data-batch-mode]")];
  let mode = "files";
  let busy = false;
  let files = [];

  function populate(target, items, placeholder, preferred) {
    target.replaceChildren(new Option(placeholder,""),...items.map(item => new Option(item.name,item.id)));
    target.value = selectedOption(target,preferred);
  }

  function updateTabs(tab = "") {
    const module = data().modules.find(item => item.id === field("module").value);
    populate(field("tab"),module?.tabs ?? [],"未分类",tab);
    field("tab").disabled = busy || !module;
  }

  function updateSections(section = "") {
    const book = data().entries.find(item => item.documentNotebook && item.id === field("notebook").value);
    populate(field("section"),book?.notebookSections ?? [],"未分区",section);
    field("section").disabled = busy || !book;
  }

  function renderQueue() {
    list.replaceChildren(...files.map((file,index) => {
      const info = classify(file);
      const item = node("li","","batch-queue-row");
      const remove = node("button","移除","subtle");
      remove.type = "button";
      remove.disabled = busy;
      remove.setAttribute("aria-label","移除 " + file.name);
      remove.addEventListener("click",() => { files.splice(index,1); status.textContent = ""; renderQueue(); });
      item.append(node("span",file.name),node("small",info.text,info.kind ? "" : "batch-skipped"),remove);
      return item;
    }));
    list.hidden = !files.length;
    const supported = files.filter(file => classify(file).kind).length;
    field("summary").textContent = files.length ? `已选 ${files.length} 个文件，${supported} 个可导入。` : "";
  }

  function addFiles(picked) {
    if (busy || mode !== "files") return;
    const key = file => JSON.stringify([file.name,file.size,file.lastModified,file.type]);
    const seen = new Set(files.map(key));
    for (const file of picked) {
      const identity = key(file);
      if (!seen.has(identity)) {
        files.push(file);
        seen.add(identity);
      }
    }
    error.textContent = "";
    status.textContent = "";
    renderQueue();
  }

  function setMode(next) {
    mode = next;
    for (const control of switches) control.setAttribute("aria-pressed",String(control.dataset.batchMode === mode));
    field("file-panel").hidden = mode !== "files";
    field("title-panel").hidden = mode !== "titles";
    submit.textContent = mode === "files" ? "导入文件" : "创建笔记";
    status.textContent = "";
    error.textContent = "";
  }

  function setBusy(value) {
    busy = value;
    for (const control of form.querySelectorAll("input, select, textarea, button")) control.disabled = value;
    if (!value) {
      field("tab").disabled = !field("module").value;
      field("section").disabled = !field("notebook").value;
    }
    renderQueue();
  }

  function open(initialMode = "files") {
    if (busy || dialog.open) return;
    form.reset();
    files = [];
    const current = defaults();
    const info = data();
    populate(field("module"),info.modules,"未分类",current.module);
    updateTabs(current.tab);
    populate(field("notebook"),info.entries.filter(item => item.documentNotebook),"不归入笔记本",current.notebook);
    updateSections(current.section);
    setMode(initialMode);
    renderQueue();
    dialog.showModal();
  }

  field("module").addEventListener("change",() => updateTabs());
  field("notebook").addEventListener("change",() => updateSections());
  fileInput.addEventListener("change",() => {
    addFiles(fileInput.files);
    fileInput.value = "";
  });
  for (const event of ["dragenter","dragover","drop"]) {
    drop.addEventListener(event,ev => {
      ev.preventDefault();
      if (event === "drop") addFiles(ev.dataTransfer.files);
    });
  }
  for (const control of switches) control.addEventListener("click",() => setMode(control.dataset.batchMode));
  dialog.addEventListener("cancel",event => { if (busy) event.preventDefault(); });
  field("close").addEventListener("click",() => { if (!busy) dialog.close(); });

  form.addEventListener("submit",async event => {
    event.preventDefault();
    if (busy) return;
    error.textContent = "";
    status.textContent = "";
    const titles = field("titles").value.split(/\r?\n/).map(line => line.trim()).filter(Boolean);
    const pending = [...files];
    const attachments = mode === "files";
    if (attachments && !pending.some(file => classify(file).kind)) {
      error.textContent = "请选择可导入的文件。";
      return;
    }
    if (!attachments && !titles.length) {
      error.textContent = "请输入至少一个笔记标题，每行一个。";
      field("titles").focus();
      return;
    }
    if (!attachments && titles.some(title => title.length > 180)) {
      error.textContent = "每个笔记标题最多 180 个字符。";
      field("titles").focus();
      return;
    }
    const module = field("module").value;
    const tab = field("tab").value;
    const notebook = field("notebook").value;
    const section = field("section").value;
    const tags = cleanTags(field("tags").value);
    const common = {module,tab,tags,url:"",...(notebook ? {notebookParent:notebook,notebookSection:section} : {})};
    const started = Date.now();
    let position = 0;
    const create = data => ({id:crypto.randomUUID(),updated:started-position++,...common,...data});
    setBusy(true);
    status.textContent = attachments ? "正在读取文件…" : "正在创建笔记…";
    const entries = [];
    const remaining = [];
    try {
      if (attachments) {
        for (const file of pending) {
          const info = classify(file);
          if (!info.kind) { remaining.push(file); continue; }
          if (info.kind === "note") {
            try { entries.push(create({kind:"note",...noteFromFile(file.name,await file.text())})); }
            catch { remaining.push(file); }
          } else {
            const attachment = file.type === info.type ? file : file.slice(0,file.size,info.type);
            entries.push(create({kind:"media",name:file.name.slice(0,180),body:"",file:attachment,fileName:file.name,documentRevision:crypto.randomUUID(),documentMarks:[]}));
          }
        }
      } else entries.push(...titles.map(name => create({kind:"note",name,body:""})));
      if (!entries.length) throw new Error("没有可保存的项目，请检查文件后重试。");
      await save(entries);
      if (attachments) files = remaining;
      else field("titles").value = "";
      const notes = entries.filter(item => item.kind === "note").length;
      const added = [notes ? notes + " 条笔记" : "",entries.length > notes ? (entries.length-notes) + " 个附件" : ""].filter(Boolean);
      status.textContent = (attachments ? "已导入 " : "已创建 ") + added.join("、") + "。" +
        (remaining.length ? remaining.length + " 个文件未导入，已保留在列表中。" : "");
      try { await updated(); }
      catch { error.textContent = "资料已保存，暂时无法刷新列表。关闭后重新打开知识库即可查看。"; }
    } catch (failure) {
      status.textContent = "";
      error.textContent = failure.message || "批量保存失败，请重试。";
    } finally {
      setBusy(false);
    }
  });

  return {open};
}
