import * as storage from "./library-store.mjs";
import { cleanTags, webUrl, matches, noteFromFile, toRectangle } from "./library-core.mjs";

const legacyLesson = location.hash.match(/^#lesson-\d{1,2}$/);
if (legacyLesson) location.replace("./snow/" + legacyLesson[0]);

const el = id => document.getElementById(id);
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
const filter = { module:"", kind:"all", tag:"", query:"" };
const all = { modules:[], entries:[] };
let editingModule = null;
let editingEntry = null;
let entryKind = "note";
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

async function refresh() {
  [all.modules, all.entries] = await Promise.all([storage.records("modules"), storage.records("entries")]);
  all.modules.sort((a,b) => a.name.localeCompare(b.name, "zh-CN"));
  all.entries.sort((a,b) => b.updated - a.updated);
  if (filter.module && !findModule(filter.module)) filter.module = "";
  render();
}

function tagButton(tag, global = false) {
  const key = tag.toLocaleLowerCase();
  const node = button("#" + tag, "tag", () => {
    if (global) {
      filter.module = "";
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
  filter.module = module;
  filter.tag = "";
  filter.kind = "all";
  render();
}

function render() {
  const module = findModule(filter.module);
  const name = module?.name ?? "全部内容";
  el("all").toggleAttribute("aria-current", !module);
  if (!module) el("all").setAttribute("aria-current", "page");
  el("module-list").replaceChildren(...all.modules.map(item => {
    const node = button("", "nav-item", () => navigate(item.id));
    const glyph = create("span", "▱");
    glyph.setAttribute("aria-hidden", "true");
    node.append(glyph, document.createTextNode(item.name));
    if (item.id === filter.module) node.setAttribute("aria-current", "page");
    return node;
  }));
  el("trail").textContent = "覆雪 / " + name;
  el("view-title").textContent = name;
  el("view-description").textContent = module ? module.description : "记录笔记、收藏网页，把相关内容放进同一个模块。";
  el("view-description").hidden = !el("view-description").textContent;
  el("manage-module").hidden = !module;
  for (const kind of document.querySelectorAll("[data-kind]")) {
    kind.setAttribute("aria-pressed", String(filter.kind === kind.dataset.kind));
  }
  const inScope = all.entries.filter(item => matches(item, { ...filter, tag:"" }));
  const tags = new Map();
  for (const entry of inScope) {
    for (const tag of entry.tags) tags.set(tag.toLocaleLowerCase(), tag);
  }
  if (filter.tag && !tags.has(filter.tag)) tags.set(filter.tag, filter.tag);
  const buttons = [...tags.values()].sort((a,b) => a.localeCompare(b, "zh-CN")).map(tag => tagButton(tag));
  if (filter.tag) buttons.unshift(button("清除标签", "subtle", () => { filter.tag = ""; render(); }));
  el("tags").replaceChildren(...buttons);
  el("tags").hidden = !buttons.length;
  const entries = inScope.filter(item => matches(item, filter));
  el("result-count").textContent = entries.length + " 条内容";
  const list = el("items");
  list.replaceChildren();
  if (entries.length) {
    list.append(...entries.map(card));
  } else {
    const searching = filter.query.trim() || filter.tag || filter.kind !== "all";
    const empty = create("div", "", "empty");
    const icon = create("span", searching ? "⌕" : "▤");
    icon.setAttribute("aria-hidden", "true");
    empty.append(icon, create("h2", searching ? "没有匹配的内容" : "这里还没有内容"));
    empty.append(create("p", searching ? "试试其他关键词或清除筛选。" : "写一条笔记，或把常看的网页加到这里。"));
    const actions = create("div", "", "button-row");
    if (searching) actions.append(button("清除筛选", "secondary", () => {
      filter.tag = ""; filter.kind = "all"; filter.query = ""; el("search").value = ""; render();
    }));
    else actions.append(button("新建笔记", "primary", () => showEditor("note")), button("添加链接", "secondary", () => showEditor("link")));
    empty.append(actions);
    list.append(empty);
  }
}

function card(item) {
  const article = create("article", "", "entry");
  const meta = create("p", "", "metadata");
  meta.append(create("span", item.kind === "link" ? "链接" : "笔记", "type " + item.kind));
  meta.append(findModule(item.module)?.name ?? "未分类");
  const title = button(item.name, "open-entry", () => void viewEntry(item.id));
  const excerpt = item.body.trim() || (item.url ? webUrl(item.url)?.hostname : "");
  article.append(meta, title);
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

function showModule(module) {
  if (!storageReady) return;
  editingModule = module ?? null;
  el("module-title").textContent = module ? "编辑模块" : "新建模块";
  el("module-name").value = module?.name ?? "";
  el("module-description").value = module?.description ?? "";
  el("remove-module").hidden = !module || all.entries.some(item => item.module === module.id);
  formError(el("module-form"));
  el("module-dialog").showModal();
}

function showEditor(kind, item) {
  if (!storageReady) return;
  editingEntry = item ?? null;
  entryKind = kind;
  const isLink = kind === "link";
  el("entry-title").textContent = (item ? "编辑" : isLink ? "添加" : "新建") + (isLink ? "链接" : "笔记");
  el("link-field").hidden = !isLink;
  el("entry-url").required = isLink;
  el("entry-url").value = item?.url ?? "";
  el("entry-name").required = !isLink;
  el("entry-name").value = item?.name ?? "";
  el("entry-name").placeholder = isLink ? "留空时使用网页域名" : "输入笔记标题";
  el("entry-tags").value = item?.tags.join("，") ?? "";
  el("entry-body").value = item?.body ?? "";
  el("body-label").textContent = isLink ? "备注" : "正文";
  el("entry-module").replaceChildren(new Option("未分类", ""), ...all.modules.map(module => new Option(module.name, module.id)));
  el("entry-module").value = item?.module ?? filter.module;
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

async function viewEntry(id) {
  const item = all.entries.find(entry => entry.id === id);
  if (!item) return;
  activeEntry = item;
  el("detail-meta").textContent = (findModule(item.module)?.name ?? "未分类") + " · " + date.format(item.updated);
  el("detail-title").textContent = item.name;
  el("detail-tags").replaceChildren(...item.tags.map(tag => tagButton(tag, true)));
  el("detail-text").textContent = item.body;
  el("detail-text").hidden = !item.body;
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
    try { await renderSnapshots(id); }
    catch { say("无法读取快照。", "capture-status"); }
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

function renderAnnotations() {
  renderRectangles();
  const marks = activeSnapshot?.marks ?? [];
  el("annotation-list").replaceChildren(...marks.map((mark,index) => {
    const row = button("", "annotation-row", () => openAnnotation(mark));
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

async function importNotes(files, module) {
  if (!files.length || importBusy) return;
  importBusy = true;
  el("import-notes").disabled = true;
  try {
    const accepted = files.filter(file => /\.(md|markdown|txt)$/i.test(file.name));
    if (!accepted.length) throw new Error("请选择 .md、.markdown 或 .txt 文件。");
    const entries = await Promise.all(accepted.map(async file => ({
      ...noteFromFile(file.name, await file.text()), id:uid(), kind:"note", module, tags:[], updated:timestamp(), url:""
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
el("search").addEventListener("input", event => { filter.query = event.target.value; render(); });
el("add-module").addEventListener("click", () => showModule());
el("manage-module").addEventListener("click", () => showModule(findModule(filter.module)));
el("add-note").addEventListener("click", () => showEditor("note"));
el("add-link").addEventListener("click", () => showEditor("link"));
el("import-notes").addEventListener("click", () => { if (storageReady) el("note-files").click(); });
el("note-files").addEventListener("change", event => {
  const files = [...event.target.files];
  event.target.value = "";
  void importNotes(files, filter.module);
});

el("module-form").addEventListener("submit", event => {
  event.preventDefault();
  void formSave(event.currentTarget, async () => {
    const name = el("module-name").value.trim();
    if (!name) throw new Error("请输入模块名称。");
    if (all.modules.some(item => item.id !== editingModule?.id && item.name.toLocaleLowerCase() === name.toLocaleLowerCase())) throw new Error("已有同名模块。");
    const id = editingModule?.id ?? uid();
    await storage.saveModule({ id, name, description:el("module-description").value.trim() });
    el("module-dialog").close();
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

el("entry-form").addEventListener("submit", event => {
  event.preventDefault();
  void formSave(event.currentTarget, async () => {
    const url = entryKind === "link" ? webUrl(el("entry-url").value) : null;
    if (entryKind === "link" && !url) throw new Error("请输入有效的 HTTP 或 HTTPS 链接。");
    const name = el("entry-name").value.trim() || url?.hostname;
    if (!name) throw new Error("请输入笔记标题。");
    const id = editingEntry?.id ?? uid();
    await storage.saveEntries([{
      id, kind:entryKind, name, url:url?.href ?? "", module:el("entry-module").value,
      body:el("entry-body").value, tags:cleanTags(el("entry-tags").value), updated:timestamp()
    }]);
    el("entry-dialog").close();
    await refresh();
    await viewEntry(id);
  });
});
el("edit-entry").addEventListener("click", () => { if (activeEntry) showEditor(activeEntry.kind, activeEntry); });
el("delete-entry").addEventListener("click", async () => {
  const item = activeEntry;
  if (!item || !await confirmDelete("删除内容", item.kind === "link" ? "链接、所有快照及批注都会删除。" : "这条笔记将被删除。")) return;
  try {
    await storage.deleteEntry(item.id);
    el("detail-dialog").close();
    await refresh();
    say("已删除内容。");
  } catch (error) { say(error.message); }
});
el("detail-dialog").addEventListener("close", () => { activeEntry = null; });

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

window.addEventListener("library-sync-restored", () => void refresh().catch(() => say("无法刷新本地资料。")));

if (!legacyLesson) {
  refresh().then(() => { storageReady = true; }).catch(() => say("浏览器存储不可用，无法读取或保存资料。"));
}
