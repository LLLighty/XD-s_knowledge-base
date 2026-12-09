import * as storage from "./library-store.mjs?v=picture-notes-1";
import { allowedImages, cleanTags, webUrl, matches, noteFromFile, orderedModules, toRectangle, isDocumentType, wordDocumentType } from "./library-core.mjs?v=document-reader-1";
import { installModuleOrdering } from "./module-order.mjs";
import { connectNotePin } from "./lesson-note-pin.mjs?v=pin-styles-1";
import { connectNoteEditor } from "./note-editor.mjs?v=table-delete-selection-1";
import { mountNoteEditor } from "./note-editor-markup.mjs?v=table-edit-1";
import { activeCourse, studyProgress, studyProgressChanged } from "./study-progress.mjs?v=active-textbook-1";
import { isAutomaticTitle, readLinkTitle } from "./link-title.mjs";
import { createDocumentReader } from "./document-reader.mjs?v=picture-notes-1";
import { cleanNote, clearImageUrls, noteText, renderNote } from "./note-document.mjs?v=notebook-1";
import { offerContextAction, offerMarkRemoval } from "./mark-menu.mjs?v=settings-menu-1";
import { appearanceName, coverTitle, displayEmoji, saveCoverTitle, showsStudyProgress, validateEmoji } from "./site-icons.mjs?v=appearance-1";
import { connectEmojiField } from "./emoji-picker.mjs";
import { connectNoteOutline } from "./note-outline.mjs";
import { connectLibraryAI } from "./library-ai.mjs?v=plain-chat-1";
import { connectCover, coverAssetId } from "./site-cover.mjs";
import { connectBatchEntry } from "./batch-entry.mjs";

const legacyLesson = location.hash.match(/^#lesson-\d{1,2}$/);
if (legacyLesson) location.replace("./snow/?course=standard" + legacyLesson[0]);

const entryForm = document.getElementById("entry-form");
const el = id => document.getElementById(id) ?? entryForm.querySelector("#" + id);
const create = (tag, text, className) => {
  const node = document.createElement(tag);
  if (text) node.textContent = text;
  if (className) node.className = className;
  return node;
};
const button = (text, className, click) => {
  const node = create("button", text, className);
  node.type = "button";
  node.addEventListener("click", click);
  return node;
};
const say = (text, id = "status") => { el(id).textContent = text; };
const timestamp = () => Date.now();
const uid = () => crypto.randomUUID();
const date = new Intl.DateTimeFormat("zh-CN", { year:"numeric", month:"short", day:"numeric" });
mountNoteEditor(el("note-editor-mount"));
const noteEditor = connectNoteEditor();
const noteViewUrls = [];
const documentReader = createDocumentReader(
  () => refresh().catch(() => {}),
  async id => { await refresh(); await viewEntry(id,false); }
);
const filter = { module:"", tab:null, kind:"all", tag:"", query:"" };
const notebooks = {visible:false,id:"",section:null,page:0,scope:""};
const notebookPageSize = 12;
let editingNotebook = false;
const getNotebook = id => all.entries.find(item => item.id === id && item.documentNotebook);
const all = { modules:[], entries:[] };
let editingModule = null;
let editingTab = null;
let tabParent = null;
let orderingBusy = false;
let mediaUrl = null;
const thumbnailUrls = [];
const entryLabels = { note:"笔记", link:"链接", media:"附件" };
let editingEntry = null;
let entryKind = "note";
const entryDialog = el("entry-dialog");
const entryPin = connectNotePin({
  panel:entryForm,
  button:el("entry-pin"),
  placeholder:el("entry-pin-placeholder"),
  returnButton:el("entry-pin-return"),
  status:el("entry-pin-status"),
  linkDialog:el("note-link-dialog"),
  windowTitle:"小灯的知识库 · 笔记",
  windowClass:"floating-library-note",
  windowSize:{width:500,height:680},
  canPin:() => entryDialog.open && entryKind === "note",
  onMove(pinned) {
    entryDialog.classList.toggle("entry-is-pinned",pinned);
    el("entry-close").setAttribute("aria-label", pinned ? "收回笔记" : "关闭");
    noteEditor.followDocument();
    el(pinned ? "entry-name" : "entry-pin").focus();
  }
});

el("entry-close").addEventListener("click", () => {
  if (entryPin.isPinned()) entryPin.close();
  else entryDialog.close();
});
entryDialog.addEventListener("cancel", event => {
  if (!entryPin.isPinned()) return;
  event.preventDefault();
  entryPin.close();
});
let titleLookup;
const checkedLinkTitles = new Map();
let activeEntry = null;
let activeSnapshot = null;
let previewUrl;
let drawing = false;
let gesture = null;
let editingMark = null;
let newRectangle = null;
let captureBusy = false;
let importBusy = false;
let storageReady = false;

function findModule(id) { return all.modules.find(item => item.id === id); }

const renderNoteOutline = connectNoteOutline(el("detail-dialog"));
const libraryAI = connectLibraryAI({
  data:() => ({...all,current:activeEntry}),
  openSource(source) {
    if (source.kind === "module") {
      if (el("detail-dialog").open) el("detail-dialog").close();
      navigate(source.id);
    } else return viewEntry(source.id);
  }
});

const homeCover = connectCover({
  save:asset => storage.saveEntries([asset]),
  remove:() => storage.deleteEntry(coverAssetId),
  readTitle:coverTitle,saveTitle:saveCoverTitle
});

async function refresh() {
  const [modules,entries] = await Promise.all([storage.records("modules"),storage.records("entries")]);
  homeCover.render(entries.find(item => item.id === coverAssetId));
  all.modules = modules;
  all.entries = entries.filter(item => item.id !== coverAssetId);
  all.modules = orderedModules(all.modules);
  all.entries.sort((a,b) => b.updated - a.updated);
  const selected = findModule(filter.module);
  if (!selected) { filter.module = ""; filter.tab = null; }
  if (filter.tab && !selected?.tabs?.some(tab => tab.id === filter.tab)) filter.tab = null;
  render();
}

function tagButton(tag, global = false) {
  const key = tag.toLocaleLowerCase();
  const node = button("#" + tag, "tag", () => {
    if (global) {
      if (!notebooks.visible) filter.module = "";
      filter.tab = null;
      filter.kind = "all";
      filter.query = "";
      el("search").value = "";
      el("detail-dialog").close();
    }
    filter.tag = filter.tag === key && !global ? "" : key;
    render();
  });
  node.setAttribute("aria-pressed", String(key === filter.tag));
  return node;
}

function navigate(module) {
  notebooks.visible = false;
  filter.module = module;
  filter.tab = null;
  filter.tag = "";
  filter.kind = "all";
  render();
}

function moduleList() {
  return all.modules.map(item => {
    const row = create("div", "", "module-row");
    row.dataset.moduleId = item.id;
    const node = button("", "nav-item", () => navigate(item.id));
    const glyph = create("span", displayEmoji(item.emoji,"▱"));
    glyph.setAttribute("aria-hidden", "true");
    node.append(glyph, document.createTextNode(item.name));
    row.addEventListener("contextmenu",event => offerContextAction(event,"编辑名称和图标",() => showModule(item)));
    if (item.id === filter.module) node.setAttribute("aria-current", "page");
    const grip = create("button", "⠿", "module-grip");
    grip.type = "button";
    grip.title = "长按拖动，或使用上下方向键";
    grip.setAttribute("aria-label", "调整 " + item.name + " 的位置");
    grip.setAttribute("aria-keyshortcuts", "ArrowUp ArrowDown");
    row.append(node,grip);
    return row;
  });
}

async function saveModuleOrder(ids, focusId) {
  if (orderingBusy) return;
  orderingBusy = true;
  try {
    await storage.setModuleOrder(ids);
    await refresh();
    if (focusId) {
      const row = [...el("module-list").children].find(node => node.dataset.moduleId === focusId);
      row?.querySelector(".module-grip").focus({preventScroll:true});
    }
    say("模块顺序已保存。");
  } catch (error) {
    await refresh().catch(() => {});
    say(error.message || "无法保存模块顺序。");
  } finally { orderingBusy = false; }
}

function renderModuleTabs(module) {
  el("module-tabs").hidden = !module;
  if (!module) return;
  const tabButton = (label, id) => {
    const node = button(label, "module-tab", () => {
      filter.tab = id;
      filter.tag = "";
      render();
    });
    node.setAttribute("aria-pressed", String(filter.tab === id));
    return node;
  };
  const tabs = module.tabs ?? [];
  el("tab-list").replaceChildren(tabButton("全部", null), ...tabs.map(tab => tabButton(tab.name,tab.id)), tabButton("未分类", ""));
  el("edit-tab").hidden = !filter.tab;
}

function renderStudyProgress() {
  const course = activeCourse();
  const title = course === "minna" ? "大家的日语初级进度" : "标日初级进度";
  const {done,total,percent} = studyProgress(course);
  el("study-progress-title").textContent = title;
  el("study-progress-count").textContent = "已完成 " + done + " / " + total + " 课";
  el("study-progress-percent").textContent = percent + "%";
  el("study-progress-continue").href = "./snow/?course=" + course;
  const bar = el("study-progress-bar");
  bar.max = total;
  bar.value = done;
}

const batchEntry = connectBatchEntry({
  data:() => all,
  defaults() {
    const book = notebooks.visible ? getNotebook(notebooks.id) : null;
    return {module:book?.module ?? filter.module,tab:book?.tab ?? filter.tab,
      notebook:book?.id,section:book ? notebooks.section : null};
  },
  save:storage.saveEntries,
  updated:refresh
});

function renderNotebooks(book) {
  el("notebook-controls").hidden = !notebooks.visible;
  if (!notebooks.visible) return;
  const picker = el("notebook-picker");
  picker.replaceChildren(new Option("所有模块笔记",""),...all.entries.filter(item => item.documentNotebook).map(item => new Option(item.name,item.id)));
  picker.value = book?.id ?? "";
  const bar = el("notebook-sections");
  const sections = book ? [[null,"所有分区"],["","未分区"],...(book.notebookSections ?? []).map(section => [section.id,section.name])] : [];
  bar.replaceChildren(...sections.map(([id,name]) => {
    const choice = button(name,"secondary",() => { notebooks.section = id; filter.tag = ""; render(); });
    choice.setAttribute("aria-pressed",String(notebooks.section === id));
    return choice;
  }));
  el("notebook-section-form").hidden = !book;
  el("add-notebook-page").hidden = !book;
}

function render() {
  const notebookMode = notebooks.visible;
  const book = notebookMode ? getNotebook(notebooks.id) : null;
  if (notebookMode && !book) {
    notebooks.id = "";
    notebooks.section = null;
  }
  const module = notebookMode ? null : findModule(filter.module);
  const name = notebookMode ? book?.name ?? appearanceName("notebooks") : module?.name ?? appearanceName("all");
  for (const [id,current] of [["all",!module && !notebookMode],["notebooks",notebookMode]]) {
    if (current) el(id).setAttribute("aria-current","page");
    else el(id).removeAttribute("aria-current");
  }
  renderNotebooks(book);
  el("module-list").replaceChildren(...moduleList());
  renderModuleTabs(module);
  el("home-cover").hidden = Boolean(module) || notebookMode;
  el("study-progress-grid").hidden = Boolean(module) || notebookMode || !showsStudyProgress();
  renderStudyProgress();
  el("trail").textContent = document.title + " / " + name;
  el("view-title").textContent = name;
  el("view-description").textContent = module ? module.description : "";
  el("view-description").hidden = !el("view-description").textContent;
  el("manage-module").hidden = !module;
  el("add-link").hidden = notebookMode;
  el("import-media").hidden = notebookMode;
  el("add-note").hidden = notebookMode && Boolean(book);
  el("import-notes").hidden = notebookMode && Boolean(book);
  document.querySelector(".filters .segmented").hidden = notebookMode;
  for (const kind of document.querySelectorAll("[data-kind]")) {
    kind.setAttribute("aria-pressed", String(filter.kind === kind.dataset.kind));
  }
  const criteria = notebookMode ? {...filter,module:"",tab:null,kind:book ? "all" : "note"} : filter;
  const inScope = all.entries.filter(item => matches(item, {...criteria,tag:""}) && (!book ||
    ((item.id === book.id || item.notebookParent === book.id) &&
      (notebooks.section === null || (item.notebookSection ?? "") === notebooks.section))));

  const tags = new Map();
  for (const entry of inScope) {
    for (const tag of entry.tags) tags.set(tag.toLocaleLowerCase(), tag);
  }
  if (filter.tag && !tags.has(filter.tag)) tags.set(filter.tag, filter.tag);
  const buttons = [...tags.values()].sort((a,b) => a.localeCompare(b, "zh-CN")).map(tag => tagButton(tag));
  if (filter.tag) buttons.unshift(button("清除标签", "subtle", () => { filter.tag = ""; render(); }));
  el("tags").replaceChildren(...buttons);
  el("tags").hidden = !buttons.length;
  const entries = inScope.filter(item => matches(item,criteria));
  const scope = JSON.stringify([notebooks.id,notebooks.section,filter.query,filter.tag]);
  if (notebooks.scope !== scope) {
    notebooks.page = 0;
    notebooks.scope = scope;
  }
  const pages = Math.max(1,Math.ceil(entries.length/notebookPageSize));
  notebooks.page = Math.min(pages-1,notebooks.page);
  el("notebook-pager").hidden = !notebookMode || pages < 2;
  el("notebook-prev").disabled = notebooks.page === 0;
  el("notebook-next").disabled = notebooks.page >= pages-1;
  el("notebook-page-count").textContent = (notebooks.page+1) + " / " + pages;
  el("result-count").textContent = entries.length + (notebookMode && !book ? " 条笔记" : " 条内容");
  const list = el("items");
  list.replaceChildren();
  thumbnailUrls.splice(0).forEach(url => URL.revokeObjectURL(url));
  if (entries.length) {
    const visible = notebookMode ? entries.slice(notebooks.page*notebookPageSize,(notebooks.page+1)*notebookPageSize) : entries;
    list.append(...visible.map(card));
  } else {
    const searching = filter.query.trim() || filter.tag || filter.kind !== "all";
    const empty = create("div", "", "empty");
    const icon = create("span", searching ? "⌕" : "▤");
    icon.setAttribute("aria-hidden", "true");
    empty.append(icon, create("h2", searching ? "没有匹配的内容" : "这里还没有内容"));
    empty.append(create("p", searching ? "试试其他关键词或清除筛选。" : "写笔记、添加网页链接，或上传图片、PDF 和 Word。"));
    const actions = create("div", "", "button-row");
    if (searching) actions.append(button("清除筛选", "secondary", () => {
      filter.tag = ""; filter.kind = "all"; filter.query = ""; el("search").value = ""; render();
    }));
    else {
      actions.append(button(book ? "新建分页" : "新建笔记","primary",() => showNotebookPage()));
      if (!notebookMode) actions.append(button("添加链接","secondary",() => showEditor("link")));
    }
    empty.append(actions);
    list.append(empty);
  }
}

function card(item) {
  const article = create("article", "", "entry");
  const meta = create("p", "", "metadata");
  const module = findModule(item.module);
  const tab = module?.tabs?.find(tab => tab.id === item.tab);
  meta.append(create("span", item.documentNotebook ? "笔记本" : entryLabels[item.kind], "type " + item.kind));
  meta.append([module?.name ?? "未分类", tab?.name].filter(Boolean).join(" / "));
  const title = button(item.name, "open-entry", () => {
    if (notebooks.visible && item.documentNotebook && notebooks.id !== item.id) openNotebook(item.id);
    else void viewEntry(item.id);
  });
  const excerpt = item.body.trim() || (item.url ? webUrl(item.url)?.hostname : item.fileName);
  article.append(meta);
  if (item.kind === "media" && allowedImages.has(item.file?.type)) {
    const image = create("img", "", "entry-thumbnail");
    image.alt = "";
    image.loading = "lazy";
    image.src = URL.createObjectURL(item.file);
    thumbnailUrls.push(image.src);
    article.append(image);
  }
  article.append(title);
  if (excerpt) article.append(create("p", excerpt, "excerpt"));
  if (item.tags.length) {
    const tags = create("div", "", "tag-row");
    tags.append(...item.tags.map(tag => tagButton(tag)));
    article.append(tags);
  }
  return article;
}

function formError(form, message = "") {
  form.querySelector(".error").textContent = message;
}

async function formSave(form, work) {
  const submit = form.querySelector('[type="submit"]');
  if (submit.disabled) return;
  formError(form);
  submit.disabled = true;
  try { await work(); }
  catch (error) { formError(form, error.message || "保存失败。"); }
  finally { submit.disabled = false; }
}

const updateModuleIcon = connectEmojiField(el("module-icon"),{label:"模块",fallback:"▱"});

function showModule(module) {
  if (!storageReady) return;
  editingModule = module ?? null;
  el("module-title").textContent = module ? "编辑模块" : "新建模块";
  el("module-name").value = module?.name ?? "";
  el("module-description").value = module?.description ?? "";
  el("module-icon").value = displayEmoji(module?.emoji,"");
  updateModuleIcon();
  el("remove-module").hidden = !module || all.entries.some(item => item.module === module.id);
  formError(el("module-form"));
  el("module-dialog").showModal();
}

function showTab(tab = null) {
  const module = findModule(filter.module);
  if (!module) return;
  tabParent = module.id;
  editingTab = tab;
  el("tab-title").textContent = tab ? "编辑页签" : "新建页签";
  el("tab-name").value = tab?.name ?? "";
  el("remove-tab").hidden = !tab || all.entries.some(item => item.module === module.id && item.tab === tab.id);
  formError(el("tab-form"));
  el("tab-dialog").showModal();
}

function setEntryTabs(selected = "") {
  const module = findModule(el("entry-module").value);
  const tabs = module?.tabs ?? [];
  el("entry-tab-field").hidden = !module;
  el("entry-tab").replaceChildren(new Option("未分类",""), ...tabs.map(tab => new Option(tab.name,tab.id)));
  el("entry-tab").value = tabs.some(tab => tab.id === selected) ? selected : "";
}

function openNotebook(id = "") {
  notebooks.visible = true;
  notebooks.id = id;
  notebooks.section = null;
  notebooks.page = 0;
  filter.module = "";
  filter.tab = null;
  filter.tag = "";
  filter.query = "";
  filter.kind = "all";
  el("search").value = "";
  render();
}

function showNotebookPage() {
  const book = notebooks.visible ? getNotebook(notebooks.id) : null;
  showEditor("note",null,{parent:book?.id,section:notebooks.section,module:book?.module,tab:book?.tab});
}

function setNotebookSections(section = "") {
  const picker = el("entry-notebook-section");
  const book = getNotebook(el("entry-notebook").value);
  const sections = book?.notebookSections ?? [];
  picker.replaceChildren(new Option("未分区",""),...sections.map(item => new Option(item.name,item.id)));
  picker.value = sections.some(item => item.id === section) ? section : "";
  picker.disabled = !book;
}

function showEditor(kind, item, config = {}) {
  if (!storageReady) return;
  titleLookup?.abort();
  el("entry-status").hidden = true;
  editingEntry = item ?? null;
  entryKind = kind;
  const isLink = kind === "link";
  const isMedia = kind === "media";
  el("entry-title").textContent = (item ? "编辑" : isMedia ? "上传" : isLink ? "添加" : "新建") + entryLabels[kind];
  el("entry-file-field").hidden = !isMedia;
  el("entry-file").required = isMedia && !item;
  el("entry-file").value = "";
  el("entry-file-name").textContent = item?.fileName ?? "";
  el("link-field").hidden = !isLink;
  el("entry-url").required = isLink;
  el("entry-url").value = item?.url ?? "";
  el("entry-name").required = kind === "note";
  const existingUrl = isLink && item ? webUrl(item.url) : null;
  el("entry-name").value = existingUrl && isAutomaticTitle(item, existingUrl) ? "" : item?.name ?? "";
  el("entry-name").placeholder = isMedia ? "留空时使用文件名" : isLink ? "留空时尝试读取原网页标题" : "输入笔记标题";
  el("entry-tags").value = item?.tags.join("，") ?? "";
  const isNote = kind === "note";
  editingNotebook = isNote && Boolean(config.root || item?.documentNotebook);
  if (editingNotebook) el("entry-title").textContent = item ? "编辑笔记本" : "新建笔记本";
  else if (isNote && config.parent) el("entry-title").textContent = "新建分页";
  el("entry-notebook-fields").hidden = (!isNote && !isMedia) || editingNotebook;
  const picker = el("entry-notebook");
  picker.replaceChildren(new Option("未归入笔记本",""),...all.entries.filter(note => note.documentNotebook).map(note => new Option(note.name,note.id)));
  picker.value = getNotebook(item?.notebookParent ?? config.parent) ? item?.notebookParent ?? config.parent : "";
  setNotebookSections(item?.notebookSection ?? config.section);
  el("entry-pin").hidden = !isNote;
  el("entry-pin-status").textContent = "";
  entryDialog.classList.toggle("document-dialog",isNote);
  el("entry-plain-field").hidden = isNote;
  el("entry-body").value = isNote ? "" : item?.body ?? "";
  el("note-editor").hidden = !isNote;
  if (isNote) noteEditor.open(item);
  el("entry-module").replaceChildren(new Option("未分类", ""), ...all.modules.map(module => new Option(module.name, module.id)));
  el("entry-module").value = item?.module ?? config.module ?? filter.module;
  setEntryTabs(item ? item.tab : config.tab ?? filter.tab);
  formError(el("entry-form"));
  el("entry-dialog").showModal();
}

async function confirmDelete(title, description) {
  const dialog = el("confirm-dialog");
  if (dialog.open) return false;
  dialog.returnValue = "cancel";
  el("confirm-title").textContent = title;
  el("confirm-message").textContent = description;
  const close = new Promise(resolve => dialog.addEventListener("close", () => resolve(dialog.returnValue === "delete"), { once:true }));
  dialog.showModal();
  return close;
}

async function repairLinkTitle(item) {
  const url = webUrl(item.url);
  if (!url || item.name !== url.hostname || !isAutomaticTitle(item, url) ||
      checkedLinkTitles.get(item.id) === url.href) return;
  checkedLinkTitles.set(item.id, url.href);
  const name = await readLinkTitle(url);
  if (!name) return;
  const updated = await storage.updateLinkTitle(item, name);
  if (!updated) return;
  await refresh();
  if (activeEntry === item) {
    activeEntry = updated;
    el("detail-title").textContent = updated.name;
  }
}

async function viewEntry(id, repairTitle = true) {
  const item = all.entries.find(entry => entry.id === id);
  if (!item) return;
  if (activeEntry?.id !== item.id) el("detail-dialog").scrollTop = 0;
  activeEntry = item;
  const module = findModule(item.module);
  const tab = module?.tabs?.find(tab => tab.id === item.tab);
  el("detail-meta").textContent = [module?.name ?? "未分类", tab?.name, date.format(item.updated)].filter(Boolean).join(" · ");
  el("detail-title").textContent = item.name;
  el("detail-tags").replaceChildren(...item.tags.map(tag => tagButton(tag, true)));
  const isNote = item.kind === "note";
  el("ask-entry-ai").hidden = !isNote;
  el("detail-dialog").classList.toggle("document-dialog",isNote);
  const text = el("detail-text");
  text.classList.toggle("note-prose",isNote);
  if (isNote) {
    renderNote(text,item,noteViewUrls);
    for (const figure of text.querySelectorAll("figure[data-note-image]")) {
      const imageId = figure.dataset.noteImage;
      const picture = figure.querySelector("img");
      const name = picture?.alt || "笔记配图";
      const tools = create("div","","note-image-tools");
      const edit = button("批注图片","secondary",() => void openNotePicture(item.id,imageId));
      edit.setAttribute("aria-label","批注图片 · " + name);
      tools.append(edit);
      figure.append(tools);
    }
  }
  else { clearImageUrls(noteViewUrls); text.textContent = item.body; }
  text.hidden = !item.body && !item.noteHtml;
  renderNoteOutline(isNote ? text : null);
  showEntryMedia(item);
  const isLink = item.kind === "link";
  const link = el("visit-url");
  link.hidden = !isLink;
  if (isLink) link.href = item.url;
  else link.removeAttribute("href");
  el("snapshots").hidden = !isLink;
  el("snapshot-list").replaceChildren();
  say("", "capture-status");
  if (!el("detail-dialog").open) el("detail-dialog").showModal();
  if (isLink) {
    if (repairTitle) void repairLinkTitle(item).catch(() => {});
    try { await renderSnapshots(id); }
    catch { say("无法读取快照。", "capture-status"); }
  }
}

function showEntryMedia(item) {
  if (mediaUrl) URL.revokeObjectURL(mediaUrl);
  mediaUrl = null;
  const open = el("open-document-reader");
  open.hidden = !isDocumentType(item?.file?.type) && !allowedImages.has(item?.file?.type);
  open.textContent = allowedImages.has(item?.file?.type) ? "批注图片" : "阅读与批注";
  const image = el("detail-image");
  const download = el("detail-download");
  image.removeAttribute("src");
  image.hidden = true;
  download.removeAttribute("href");
  el("detail-media").hidden = !item?.file;
  if (!item?.file) return;
  mediaUrl = URL.createObjectURL(item.file);
  download.href = mediaUrl;
  download.download = item.fileName;
  download.textContent = "下载 " + item.fileName;
  if (allowedImages.has(item.file.type)) {
    image.src = mediaUrl;
    image.alt = item.name;
    image.hidden = false;
  }
}

async function renderSnapshots(id) {
  const items = await storage.entrySnapshots(id);
  if (activeEntry?.id !== id || !el("detail-dialog").open) return;
  const rows = items.sort((a,b) => b.created - a.created).map(snapshot => {
    const node = button("", "snapshot-row", () => viewSnapshot(snapshot));
    node.append(create("span", snapshot.name), create("small", date.format(snapshot.created) + " · " + snapshot.marks.length + " 条批注"));
    return node;
  });
  el("snapshot-list").replaceChildren(...rows);
}

async function addSnapshot(file, entry, name) {
  const accepted = ["image/png", "image/jpeg", "image/webp", "image/gif", "image/avif"];
  if (!accepted.includes(file.type)) throw new Error("请使用 PNG、JPG、WebP、GIF 或 AVIF 截图。");
  const probe = await createImageBitmap(file).catch(() => null);
  if (!probe) throw new Error("无法读取这张截图。");
  if (file.type === "image/gif") {
    try {
      const canvas = document.createElement("canvas");
      canvas.width = probe.width;
      canvas.height = probe.height;
      canvas.getContext("2d").drawImage(probe, 0, 0);
      file = await new Promise(resolve => canvas.toBlob(resolve, "image/png"));
      if (!file) throw new Error("无法保存这张截图。");
    } finally { probe.close(); }
  } else probe.close();
  const snapshot = {
    id:uid(), entry:entry.id, url:entry.url, name, created:timestamp(), file, marks:[]
  };
  await storage.saveSnapshot(snapshot);
  await renderSnapshots(entry.id);
  if (activeEntry?.id === entry.id && el("detail-dialog").open && !el("snapshot-dialog").open) viewSnapshot(snapshot);
}

async function captureTab() {
  if (captureBusy || activeEntry?.kind !== "link") return;
  const entry = activeEntry;
  if (!navigator.mediaDevices?.getDisplayMedia) {
    say("当前浏览器不支持截取标签页，可以上传或粘贴截图。", "capture-status");
    return;
  }
  let stream;
  let video;
  captureBusy = true;
  el("capture").disabled = true;
  try {
    stream = await navigator.mediaDevices.getDisplayMedia({ video:true, audio:false });
    video = create("video");
    video.muted = true;
    video.playsInline = true;
    video.srcObject = stream;
    let timer;
    try {
      await Promise.race([
        video.play(),
        new Promise((_, reject) => { timer = setTimeout(() => reject(new Error("截取超时")), 8000); })
      ]);
    } finally { clearTimeout(timer); }
    if (!video.videoWidth || !video.videoHeight) throw new Error("空白画面");
    const ratio = Math.min(1, 3840 / Math.max(video.videoWidth, video.videoHeight));
    const canvas = create("canvas");
    canvas.width = Math.round(video.videoWidth * ratio);
    canvas.height = Math.round(video.videoHeight * ratio);
    canvas.getContext("2d").drawImage(video, 0, 0, canvas.width, canvas.height);
    stream.getTracks().forEach(track => track.stop());
    const blob = await new Promise(resolve => canvas.toBlob(resolve, "image/png"));
    if (!blob) throw new Error("截图编码失败");
    await addSnapshot(blob, entry, "网页截图 " + new Date().toLocaleString("zh-CN"));
  } catch (error) {
    if (activeEntry?.id === entry.id) say(error.name === "NotAllowedError" ? "未获得截取权限。可以在独立浏览器打开网站，或上传截图。" : "截取失败。可以手动截屏后上传或粘贴。", "capture-status");
  } finally {
    stream?.getTracks().forEach(track => track.stop());
    if (video) { video.pause(); video.srcObject = null; }
    captureBusy = false;
    el("capture").disabled = false;
  }
}

function viewSnapshot(snapshot) {
  activeSnapshot = snapshot;
  el("snapshot-name").textContent = snapshot.name;
  const source = webUrl(snapshot.url);
  if (source) {
    const link = create("a", source.hostname, "source");
    link.href = source.href;
    link.target = "_blank";
    link.rel = "noopener";
    const label = el("snapshot-name").previousElementSibling;
    label.replaceChildren(document.createTextNode("网页快照 · "), link);
  }
  if (previewUrl) URL.revokeObjectURL(previewUrl);
  previewUrl = URL.createObjectURL(snapshot.file);
  el("image").src = previewUrl;
  say("", "snapshot-status");
  setDrawing(false);
  renderAnnotations();
  el("snapshot-dialog").showModal();
  el("snapshot-dialog").scrollTop = 0;
}

function setDrawing(value) {
  gesture = null;
  drawing = value;
  el("snapshot-image").classList.toggle("drawing", value);
  el("mark-mode").setAttribute("aria-pressed", String(value));
  el("mark-mode").textContent = value ? "退出圈选" : "圈选并写批注";
  el("mark-instructions").textContent = value ? "在截图上拖动，框住需要标注的位置。" : "选择「圈选并写批注」，然后在图上拖出一个框。";
  renderRectangles();
}

function rectangle(rect, mark, number) {
  const node = mark ? button("", "rectangle", () => openAnnotation(mark)) : create("div", "", "rectangle");
  if (mark) {
    node.dataset.mark = mark.id;
    node.addEventListener("contextmenu",event => offerMarkRemoval(event,snapshotRemoval(mark.id)));
    node.setAttribute("aria-label", "编辑第 " + number + " 条批注");
    node.append(create("span", String(number)));
  }
  const [x1,y1,x2,y2] = rect;
  Object.assign(node.style, { left:x1*100+"%", top:y1*100+"%", width:(x2-x1)*100+"%", height:(y2-y1)*100+"%" });
  return node;
}

function renderRectangles(draft) {
  const marks = activeSnapshot?.marks ?? [];
  const nodes = marks.flatMap((mark,index) => mark.rect ? [rectangle(mark.rect, mark, index+1)] : []);
  if (draft) nodes.push(rectangle(draft));
  el("marks").replaceChildren(...nodes);
}

function snapshotRemoval(id) {
  const snapshotId = activeSnapshot?.id;
  const entryId = activeSnapshot?.entry;
  return () => {
    if (!snapshotId) return;
    void storage.changeAnnotations(snapshotId,marks => marks.filter(mark => mark.id !== id)).then(async updated => {
      if (activeSnapshot?.id === snapshotId) {
        activeSnapshot = updated;
        renderAnnotations();
      }
      await renderSnapshots(entryId);
    }).catch(() => say("无法删除标记。","snapshot-status"));
  };
}

function renderAnnotations() {
  renderRectangles();
  const marks = activeSnapshot?.marks ?? [];
  el("annotation-list").replaceChildren(...marks.map((mark,index) => {
    const row = button("", "annotation-row", () => openAnnotation(mark));
    row.addEventListener("contextmenu",event => offerMarkRemoval(event,snapshotRemoval(mark.id)));
    row.append(create("strong", mark.rect ? "标记 " + (index + 1) : "整图批注"), create("span", mark.text));
    return row;
  }));
}

function openAnnotation(mark = null, rect = null) {
  editingMark = mark;
  newRectangle = rect;
  el("annotation-title").textContent = mark ? "编辑批注" : rect ? "为圈选区域写批注" : "写整图批注";
  el("annotation-text").value = mark?.text ?? "";
  el("delete-annotation").hidden = !mark;
  formError(el("annotation-form"));
  el("annotation-dialog").showModal();
}

function point(event) {
  const bounds = el("snapshot-image").getBoundingClientRect();
  const clamp = n => Math.max(0, Math.min(1, n));
  return [clamp((event.clientX-bounds.left)/bounds.width), clamp((event.clientY-bounds.top)/bounds.height)];
}

async function importNotes(files, module, tab) {
  if (!files.length || importBusy) return;
  importBusy = true;
  el("import-notes").disabled = true;
  try {
    const accepted = files.filter(file => /\.(md|markdown|txt)$/i.test(file.name));
    if (!accepted.length) throw new Error("请选择 .md、.markdown 或 .txt 文件。");
    const entries = await Promise.all(accepted.map(async file => ({
      ...noteFromFile(file.name, await file.text()), id:uid(), kind:"note", module, tab, tags:[], updated:timestamp(), url:""
    })));
    await storage.saveEntries(entries);
    await refresh();
    say("已导入 " + entries.length + " 条笔记。" + (accepted.length < files.length ? "已跳过其他格式的文件。" : ""));
  } catch (error) { say(error.message || "导入失败。"); }
  finally { el("import-notes").disabled = false; importBusy = false; }
}

for (const close of document.querySelectorAll(".close")) {
  close.addEventListener("click", () => close.closest("dialog").close());
}
for (const kind of document.querySelectorAll("[data-kind]")) {
  kind.addEventListener("click", () => { filter.kind = kind.dataset.kind; render(); });
}
el("all").addEventListener("click", () => navigate(""));
el("notebooks").addEventListener("click", () => openNotebook());
el("notebook-picker").addEventListener("change", event => openNotebook(event.target.value));
el("notebook-prev").addEventListener("click", () => { notebooks.page--; render(); });
el("notebook-next").addEventListener("click", () => { notebooks.page++; render(); });
el("add-notebook").addEventListener("click", () => showEditor("note",null,{root:true}));
el("add-notebook-page").addEventListener("click",showNotebookPage);
el("entry-notebook").addEventListener("change", () => setNotebookSections());
el("notebook-section-form").addEventListener("submit",event => {
  event.preventDefault();
  if (!storageReady) return;
  const form = event.currentTarget;
  const name = form.elements.section.value.trim();
  const book = getNotebook(notebooks.id);
  if (!book || !name) return;
  const section = {id:uid(),name};
  void storage.updateNotebook(book.id,item => {
    const previous = item.notebookSections ?? [];
    if (previous.some(part => part.name.toLocaleLowerCase() === name.toLocaleLowerCase())) throw new Error("已有同名分区。");
    return {...item,notebookSections:[...previous,section],updated:timestamp()};
  }).then(async () => {
    form.reset();
    if (notebooks.id === book.id) notebooks.section = section.id;
    filter.tag = "";
    await refresh();
  }).catch(error => say(error.message));
});
el("search").addEventListener("input", event => { filter.query = event.target.value; render(); });
el("add-module").addEventListener("click", () => showModule());
el("manage-module").addEventListener("click", () => showModule(findModule(filter.module)));
el("add-note").addEventListener("click",showNotebookPage);
el("batch-entry").addEventListener("click",() => { if (storageReady) batchEntry.open(); });
el("add-link").addEventListener("click", () => showEditor("link"));
el("import-media").addEventListener("click", () => showEditor("media"));
el("entry-module").addEventListener("change", () => setEntryTabs());
el("add-tab").addEventListener("click", () => showTab());
el("edit-tab").addEventListener("click", () => {
  const tab = findModule(filter.module)?.tabs?.find(item => item.id === filter.tab);
  if (tab) showTab(tab);
});
installModuleOrdering(el("module-list"), () => all.modules.map(item => item.id), saveModuleOrder);
el("import-notes").addEventListener("click", () => { if (storageReady) el("note-files").click(); });
el("note-files").addEventListener("change", event => {
  const files = [...event.target.files];
  event.target.value = "";
  void importNotes(files, filter.module, filter.tab ?? "");
});

el("module-form").addEventListener("submit", event => {
  event.preventDefault();
  void formSave(event.currentTarget, async () => {
    const name = el("module-name").value.trim();
    if (!name) throw new Error("请输入模块名称。");
    if (all.modules.some(item => item.id !== editingModule?.id && item.name.toLocaleLowerCase() === name.toLocaleLowerCase())) throw new Error("已有同名模块。");
    const id = editingModule?.id ?? uid();
    const emoji = validateEmoji(el("module-icon").value);
    await storage.saveModule({ id, name, emoji, description:el("module-description").value.trim() });
    el("module-dialog").close();
    if (filter.module !== id) filter.tab = null;
    notebooks.visible = false;
    filter.module = id;
    filter.tag = ""; filter.kind = "all"; filter.query = ""; el("search").value = "";
    await refresh();
  });
});
el("remove-module").addEventListener("click", async () => {
  const id = editingModule?.id;
  if (!id || !await confirmDelete("删除模块", "删除这个空模块？")) return;
  try {
    await storage.deleteModule(id);
    el("module-dialog").close();
    navigate("");
    await refresh();
  } catch (error) { formError(el("module-form"), error.message); }
});

el("tab-form").addEventListener("submit", event => {
  event.preventDefault();
  void formSave(event.currentTarget, async () => {
    const name = el("tab-name").value.trim();
    if (!name) throw new Error("请输入页签名称。");
    if (["全部","未分类"].includes(name)) throw new Error("请使用与默认页签不同的名称。");
    const id = editingTab?.id ?? uid();
    await storage.saveTab(tabParent,{id,name},Boolean(editingTab));
    el("tab-dialog").close();
    filter.tab = id;
    filter.kind = "all";
    filter.tag = "";
    await refresh();
  });
});

el("remove-tab").addEventListener("click", async () => {
  if (!editingTab || !await confirmDelete("删除页签","删除这个空页签？")) return;
  try {
    await storage.deleteTab(tabParent,editingTab.id);
    el("tab-dialog").close();
    filter.tab = null;
    await refresh();
  } catch (error) { formError(el("tab-form"),error.message); }
});

entryForm.addEventListener("keydown", event => {
  if (entryKind !== "note" || !(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== "s") return;
  event.preventDefault();
  entryForm.requestSubmit();
});
entryForm.addEventListener("submit", event => {
  event.preventDefault();
  void formSave(event.currentTarget, async () => {
    const url = entryKind === "link" ? webUrl(el("entry-url").value) : null;
    if (entryKind === "link" && !url) throw new Error("请输入有效的 HTTP 或 HTTPS 链接。");
    const selected = el("entry-file").files[0];
    const fileName = selected?.name ?? editingEntry?.fileName;
    let attachment = {};
    if (entryKind === "media") {
      let file = selected ?? editingEntry?.file;
      if (!file?.size) throw new Error("请选择图片、PDF 或 Word（.docx）文件。");
      if (/\.docx$/i.test(fileName) && file.type !== wordDocumentType) file = file.slice(0,file.size,wordDocumentType);
      if (!file.type && /\.pdf$/i.test(fileName)) file = file.slice(0,file.size,"application/pdf");
      if (!allowedImages.has(file.type) && !isDocumentType(file.type)) throw new Error("支持 PNG、JPG、WebP、GIF、AVIF、PDF 和 Word（.docx）。");
      const currentAttachment = editingEntry ? await storage.getEntry(editingEntry.id) : null;
      if (selected && currentAttachment?.documentMarks?.length && !window.confirm("替换文件会清除原文件的批注。确定替换？")) return;
      attachment = {
        file,fileName,
        documentRevision:selected ? uid() : currentAttachment?.documentRevision,
        documentMarks:selected ? [] : currentAttachment?.documentMarks ?? []
      };
    }
    const typedName = el("entry-name").value.trim();
    const id = editingEntry?.id ?? uid();
    const current = editingEntry;
    const content = entryKind === "note" ? noteEditor.value() : { body:el("entry-body").value };
    const entry = {
      id, kind:entryKind, url:url?.href ?? "", module:el("entry-module").value,
      tab:el("entry-tab").value, tags:cleanTags(el("entry-tags").value),
      updated:timestamp(), ...content, ...attachment
    };
    if (entryKind === "note" && editingNotebook) entry.documentNotebook = true;
    else if ((entryKind === "note" || entryKind === "media") && el("entry-notebook").value) {
      entry.notebookParent = el("entry-notebook").value;
      entry.notebookSection = el("entry-notebook-section").value;
    }
    let fetchedName;
    if (url) {
      entry.linkTitleMode = typedName ? "custom" : "automatic";
      if (!typedName) {
        if (current?.url === url.href && current.name !== url.hostname && isAutomaticTitle(current, url)) {
          fetchedName = current.name;
        } else {
          const lookup = new AbortController();
          titleLookup = lookup;
          const status = el("entry-status");
          status.textContent = "正在读取网页标题…";
          status.hidden = false;
          try { fetchedName = await readLinkTitle(url, lookup.signal); }
          finally {
            if (titleLookup === lookup) {
              titleLookup = undefined;
              status.hidden = true;
            }
          }
          if (lookup.signal.aborted || !el("entry-dialog").open) return;
        }
      }
    }
    entry.name = (typedName || fetchedName || url?.hostname || fileName || "").slice(0,180);
    if (!entry.name) throw new Error("请输入标题。");
    await storage.saveEntries([entry]);
    entryPin.close();
    entryDialog.close();
    await refresh();
    if (entry.documentNotebook && !current && notebooks.visible) openNotebook(id);
    await viewEntry(id, false);
    if (url && !typedName && !fetchedName) {
      say("未能读取原网页标题，已用域名保存。可编辑标题或稍后重试。", "capture-status");
    }
  });
});
async function openNotePicture(id,imageId,markId) {
  try {
    const latest = await storage.getEntry(id);
    const image = latest?.noteImages?.find(asset => asset.id === imageId);
    if (image?.file) await documentReader.open(latest,markId,image);
    else say("找不到原图片，请打开包含图片的笔记。");
  } catch {
    say("无法打开图片批注。");
  }
}

el("open-document-reader").addEventListener("click", async () => {
  const id = activeEntry?.id;
  if (!id) return;
  try {
    const latest = await storage.getEntry(id);
    if (activeEntry?.id === id && (isDocumentType(latest?.file?.type) || allowedImages.has(latest?.file?.type))) await documentReader.open(latest);
  } catch {
    say("无法读取文件，请重新打开附件。");
  }
});
el("ask-entry-ai").addEventListener("click",() => { if (activeEntry?.kind === "note") libraryAI.open("note"); });
el("edit-entry").addEventListener("click", () => { if (activeEntry) showEditor(activeEntry.kind, activeEntry); });
el("delete-entry").addEventListener("click", async () => {
  const item = activeEntry;
  if (!item || !await confirmDelete("删除内容", item.documentNotebook ? "将删除笔记本和首页。其他分页会保留在原模块中。" : item.kind === "link" ? "链接、所有快照及批注都会删除。" : "将删除这条" + entryLabels[item.kind] + "。")) return;
  try {
    await storage.deleteEntry(item.id);
    el("detail-dialog").close();
    await refresh();
    say("已删除内容。");
  } catch (error) { say(error.message); }
});
entryDialog.addEventListener("close", () => {
  if (entryDialog.open) return;
  entryPin.close();
  titleLookup?.abort();
  noteEditor.reset();
});
el("detail-dialog").addEventListener("close", () => {
  activeEntry = null;
  renderNoteOutline(null);
  showEntryMedia(null);
  clearImageUrls(noteViewUrls);
});

el("detail-text").addEventListener("contextmenu",event => {
  const mark = event.target.closest("mark");
  const item = activeEntry;
  if (!mark || item?.kind !== "note") return;
  const index = [...el("detail-text").querySelectorAll("mark")].indexOf(mark);
  if (index < 0) return;
  offerMarkRemoval(event,() => {
    void storage.updateNoteContent(item.id,item.noteHtml,previous => {
      const clean = cleanNote(previous.noteHtml,previous.noteImages ?? [],false,false);
      const highlight = clean.querySelectorAll("mark")[index];
      if (!highlight) throw new Error("高亮位置已变化，请重新打开笔记。");
      highlight.replaceWith(...highlight.childNodes);
      return {...previous,body:noteText(clean),noteHtml:clean.innerHTML,updated:timestamp()};
    }).then(async () => {
      await refresh();
      if (activeEntry?.id === item.id) await viewEntry(item.id,false);
    }).catch(error => say(error.message));
  },"删除高亮");
});

el("capture").addEventListener("click", captureTab);
el("upload-snapshot").addEventListener("click", () => el("snapshot-file").click());
el("snapshot-file").addEventListener("change", async event => {
  const file = event.target.files[0];
  event.target.value = "";
  if (!file || !activeEntry) return;
  try { await addSnapshot(file, activeEntry, file.name); }
  catch (error) { say(error.message || "无法保存快照。", "capture-status"); }
});
el("detail-dialog").addEventListener("paste", async event => {
  if (activeEntry?.kind !== "link" || el("entry-dialog").open || el("snapshot-dialog").open) return;
  const file = [...(event.clipboardData?.files ?? [])].find(item => item.type.startsWith("image/"));
  if (!file) return;
  event.preventDefault();
  try { await addSnapshot(file, activeEntry, "粘贴截图 " + new Date().toLocaleString("zh-CN")); }
  catch (error) { say(error.message || "无法保存快照。", "capture-status"); }
});
el("snapshot-dialog").addEventListener("close", () => {
  if (previewUrl) URL.revokeObjectURL(previewUrl);
  previewUrl = null;
  activeSnapshot = null;
  el("image").removeAttribute("src");
  setDrawing(false);
});
el("mark-mode").addEventListener("click", () => setDrawing(!drawing));
el("whole-note").addEventListener("click", () => { setDrawing(false); openAnnotation(); });
el("delete-snapshot").addEventListener("click", async () => {
  const snapshot = activeSnapshot;
  if (!snapshot || !await confirmDelete("删除快照", "这张快照及其批注将被删除。")) return;
  try {
    await storage.deleteSnapshot(snapshot.id);
    el("snapshot-dialog").close();
    await renderSnapshots(snapshot.entry);
  } catch (error) { say(error.message, "snapshot-status"); }
});

const surface = el("snapshot-image");
surface.addEventListener("pointerdown", event => {
  if (!drawing || gesture || event.button !== 0 || !el("image").naturalWidth) return;
  gesture = { id:event.pointerId, start:point(event) };
  surface.setPointerCapture(event.pointerId);
});
surface.addEventListener("pointermove", event => {
  if (gesture?.id === event.pointerId) renderRectangles(toRectangle(gesture.start, point(event)));
});
surface.addEventListener("pointerup", event => {
  if (gesture?.id !== event.pointerId) return;
  const rect = toRectangle(gesture.start, point(event));
  const bounds = surface.getBoundingClientRect();
  gesture = null;
  if ((rect[2]-rect[0])*bounds.width < 5 || (rect[3]-rect[1])*bounds.height < 5) return renderRectangles();
  setDrawing(false);
  openAnnotation(null, rect);
});
surface.addEventListener("lostpointercapture", () => { if (gesture) { gesture = null; renderRectangles(); } });

el("annotation-form").addEventListener("submit", event => {
  event.preventDefault();
  void formSave(event.currentTarget, async () => {
    const text = el("annotation-text").value.trim();
    if (!text) throw new Error("请输入批注内容。");
    const mark = { id:editingMark?.id ?? uid(), text, rect:editingMark?.rect ?? newRectangle };
    const previous = editingMark;
    activeSnapshot = await storage.changeAnnotations(activeSnapshot.id, marks => previous ? marks.map(old => old.id === mark.id ? mark : old) : [...marks, mark]);
    el("annotation-dialog").close();
    renderAnnotations();
    await renderSnapshots(activeSnapshot.entry);
  });
});
el("delete-annotation").addEventListener("click", async () => {
  const mark = editingMark;
  if (!mark || !await confirmDelete("删除批注", "删除这条批注及其圈选标记？")) return;
  try {
    activeSnapshot = await storage.changeAnnotations(activeSnapshot.id, marks => marks.filter(item => item.id !== mark.id));
    el("annotation-dialog").close();
    renderAnnotations();
    await renderSnapshots(activeSnapshot.entry);
  } catch (error) { formError(el("annotation-form"), error.message); }
});

window.addEventListener("storage", event => { if (studyProgressChanged(event)) renderStudyProgress(); });
window.addEventListener("pageshow", renderStudyProgress);
window.addEventListener("library-appearance-changed", () => { if (storageReady) render(); });
window.addEventListener("library-sync-restored", () => void refresh().catch(() => say("无法刷新本地资料。")));

if (!legacyLesson) {
  renderStudyProgress();
  refresh().then(async () => {
    storageReady = true;
    const params = new URLSearchParams(location.search);
    const attachment = all.entries.find(item => item.id === params.get("attachment"));
    if (isDocumentType(attachment?.file?.type) || allowedImages.has(attachment?.file?.type)) await documentReader.open(attachment,params.get("mark"));
    else if (params.has("note") && params.has("image")) await openNotePicture(params.get("note"),params.get("image"),params.get("mark"));
  }).catch(() => say("浏览器存储不可用，无法读取或保存资料。"));
}
