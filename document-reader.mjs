import { offerMarkRemoval } from "./mark-menu.mjs";
import { openDocument, openPicture } from "./document-source.mjs?v=picture-notes-1";
import { allowedImages, cleanTags } from "./library-core.mjs";
import { cleanNote, imageBlock, noteText, plainNote } from "./note-document.mjs?v=notebook-1";
import * as storage from "./library-store.mjs?v=picture-notes-1";

const svgNS = "http://www.w3.org/2000/svg";
const inks = {yellow:"#f5c741",pink:"#ec7299",green:"#51a97d",blue:"#347fd1"};
const typeName = {highlight:"高亮",circle:"圈画",pen:"画笔",note:"标签笔记"};

const markup = `
<div class="document-workstation">
  <header class="document-heading"><h2 id="document-title"></h2><button class="icon" type="button" data-do="close" aria-label="关闭">×</button></header>
  <div class="document-tools" aria-label="批注工具">
    <div class="button-row">
      <button type="button" class="secondary" data-tool="select">选择文字</button>
      <button type="button" class="secondary" data-tool="highlight">荧光笔</button>
      <button type="button" class="secondary" data-tool="circle">圈画</button>
      <button type="button" class="secondary" data-tool="pen">画笔</button>
      <button type="button" class="secondary" data-tool="note">标签笔记</button>
      <select aria-label="标注颜色" id="document-color"><option value="yellow">黄色</option><option value="pink">粉色</option><option value="green">绿色</option><option value="blue">蓝色</option></select>
    </div>
    <div class="button-row document-pages">
      <button type="button" class="secondary" data-do="prev" aria-label="上一页或段">‹</button>
      <span id="document-page"></span>
      <button type="button" class="secondary" data-do="next" aria-label="下一页或段">›</button>
    </div>
  </div>
  <div class="document-layout">
    <div class="document-scroll" tabindex="0" aria-label="文档页面"><div class="document-sheet"><div class="document-content"></div><svg class="document-ink" viewBox="0 0 1000 1000" preserveAspectRatio="none" aria-hidden="true"></svg></div></div>
    <aside class="document-sidebar">
      <p id="document-status" class="help" role="status"></p>
      <div class="button-row document-selection-actions">
        <button type="button" class="secondary" data-do="selection">高亮所选文字</button>
        <button type="button" class="secondary" data-do="comment">给选中文字写笔记</button>
      </div>
      <h3>批注</h3>
      <label>筛选批注<input id="document-filter" placeholder="按标签、文字或笔记筛选"></label>
      <div class="document-marks"></div>
      <form class="document-mark-form" hidden>
        <label>笔记<textarea name="comment" rows="3" maxlength="3000" placeholder="记录想法"></textarea></label>
        <label>标签<input name="tags" maxlength="240" placeholder="用逗号分隔"></label>
        <div class="button-row"><button type="submit" class="primary">保存批注</button><button type="button" class="secondary" data-do="cancel">取消</button><button type="button" class="subtle danger" data-do="remove">删除批注</button></div>
      </form>
      <section class="document-notebooks">
        <h3 id="document-destination-title">笔记本</h3>
        <label><span id="document-destination-label">选择笔记本</span><select id="document-notebook"></select></label>
        <label><span id="document-notebook-name-label">新笔记本名称</span><input id="document-notebook-name" maxlength="100" placeholder="例如：资料阅读"></label>
        <div class="button-row"><button type="button" class="secondary" data-do="create">创建笔记本</button><button type="button" class="secondary" data-do="clip">把当前批注加入</button><button type="button" class="secondary" data-do="open-notebook">打开笔记本</button></div>
      </section>
    </aside>
  </div>
</div>`;

const clamp = value => Math.min(1,Math.max(0,value));
const boxFrom = (a,b) => [Math.min(a[0],b[0]),Math.min(a[1],b[1]),Math.abs(a[0]-b[0]),Math.abs(a[1]-b[1])];
const valid = point => Array.isArray(point) && point.every(value => Number.isFinite(value) && value >= 0 && value <= 1);

export function documentMarks(entry) {
  return Array.isArray(entry?.documentMarks) ? entry.documentMarks.filter(mark =>
    mark && Object.hasOwn(typeName,mark.type) && typeof mark.id === "string" && Number.isSafeInteger(mark.page) &&
    Array.isArray(mark.tags) && mark.tags.every(tag => typeof tag === "string") &&
    typeof mark.text === "string" && typeof mark.quote === "string" &&
    (mark.type === "pen" ? Array.isArray(mark.points) && mark.points.every(point => point?.length === 2 && valid(point)) :
      Array.isArray(mark.boxes) && mark.boxes.every(box => box?.length === 4 && valid(box)))) : [];
}

function element(tag,text,className) {
  const node = document.createElement(tag);
  if (text) node.textContent = text;
  if (className) node.className = className;
  return node;
}

function inkNode(tag,attrs) {
  const node = document.createElementNS(svgNS,tag);
  for (const [key,value] of Object.entries(attrs)) node.setAttribute(key,value);
  return node;
}

async function copyMarkedPicture(picture, ink, file) {
  if (!ink.childElementCount) return file;
  const scale = Math.min(1,1800/Math.max(picture.naturalWidth,picture.naturalHeight));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1,Math.round(picture.naturalWidth*scale));
  canvas.height = Math.max(1,Math.round(picture.naturalHeight*scale));
  const ctx = canvas.getContext("2d");
  ctx.drawImage(picture,0,0,canvas.width,canvas.height);
  ink.setAttribute("width",canvas.width);
  ink.setAttribute("height",canvas.height);
  const data = new XMLSerializer().serializeToString(ink);
  const url = URL.createObjectURL(new Blob([data],{type:"image/svg+xml;charset=utf-8"}));
  try {
    const overlay = new Image();
    overlay.src = url;
    await overlay.decode();
    ctx.globalCompositeOperation = "multiply";
    ctx.drawImage(overlay,0,0,canvas.width,canvas.height);
    return await new Promise((resolve,reject) => canvas.toBlob(blob => {
      if (blob) resolve(blob);
      else reject(new Error("无法生成带批注的图片。"));
    },"image/png"));
  } finally {
    URL.revokeObjectURL(url);
  }
}

export function createDocumentReader(onUpdate, onOpenNote) {
  const dialog = element("dialog");
  dialog.id = "document-reader";
  dialog.setAttribute("aria-labelledby","document-title");
  dialog.innerHTML = markup;
  document.body.append(dialog);
  const $ = selector => dialog.querySelector(selector);
  const action = key => $("[data-do="+key+"]");
  const sheet = $(".document-sheet");
  const view = $(".document-content");
  const ink = $(".document-ink");
  const scroller = $(".document-scroll");
  const form = $(".document-mark-form");
  const filter = $("#document-filter");
  const color = $("#document-color");
  const notebook = $("#document-notebook");
  let entry, inlineImage, pictureMode, source, page, marks, selected, tool, draft, selection, gesture;
  let generation = 0;
  let rendering = 0;
  let busy = false;

  function report(message) { $("#document-status").textContent = message; }

  function setTool(next) {
    tool = next;
    sheet.dataset.tool = next;
    for (const button of dialog.querySelectorAll("[data-tool]")) button.setAttribute("aria-pressed",String(button.dataset.tool === next));
    report(({select:"可选择正文文字，再使用侧栏高亮或写笔记。",highlight:"拖出一条荧光标注。",circle:"拖出要圈选的区域。",pen:"按住拖动即可画线。",note:"点击需要写笔记的位置。" })[next]);
  }

  function paint() {
    const elements = document.createDocumentFragment();
    const shown = [...marks.filter(mark => mark.page === page), ...(draft && !marks.some(mark => mark.id === draft.id) && draft.page === page ? [draft] : [])];
    for (const mark of shown) {
      const active = mark.id === selected;
      const base = {stroke:inks[mark.color] ?? inks.yellow,"stroke-width":active ? 3 : 2,"vector-effect":"non-scaling-stroke"};
      if (mark.type === "pen") {
        elements.append(inkNode("polyline",{...base,fill:"none","stroke-linecap":"round","stroke-linejoin":"round",
          points:mark.points.map(([x,y]) => `${x*1000},${y*1000}`).join(" ")}));
        continue;
      }
      for (const [x,y,w,h] of mark.boxes) {
        if (mark.type === "circle") elements.append(inkNode("ellipse",{...base,fill:"none",cx:(x+w/2)*1000,cy:(y+h/2)*1000,rx:w*500,ry:h*500}));
        else elements.append(inkNode("rect",{...base,x:x*1000,y:y*1000,width:w*1000,height:h*1000,
          fill:base.stroke,"fill-opacity":mark.type === "note" ? 0.65 : 0.32,stroke:mark.type === "highlight" && !active ? "none" : base.stroke}));
      }
    }
    ink.replaceChildren(elements);
  }

  function list() {
    const search = filter.value.trim().toLowerCase();
    const items = marks.filter(mark => [mark.text,mark.quote,...mark.tags].join(" ").toLowerCase().includes(search));
    $(".document-marks").replaceChildren(...items.map(mark => {
      const button = element("button","","document-mark-item");
      button.type = "button";
      button.setAttribute("aria-pressed",String(mark.id === selected));
      button.append(element("strong",`第 ${mark.page} ${source?.unit ?? "页"} · ${typeName[mark.type]}`),
        element("span",mark.text || mark.quote || "无备注"),
        element("small",mark.tags.map(tag => "#"+tag).join(" ")));
      button.addEventListener("click",() => void choose(mark));
      button.addEventListener("contextmenu",event => offerMarkRemoval(event,() => removeMark(mark.id)));
      return button;
    }));
    if (!items.length) $(".document-marks").append(element("p",search ? "没有匹配的批注。" : "还没有批注。","help"));
    action("clip").disabled = busy || !source || !notebook.value || (!pictureMode && !marks.some(mark => mark.id === selected));
    action("open-notebook").disabled = busy || !notebook.value;
  }

  function edit(mark) {
    selected = mark.id;
    draft = null;
    form.hidden = false;
    form.elements.comment.value = mark.text;
    form.elements.tags.value = mark.tags.join("，");
    paint();
    list();
  }

  async function choose(mark) {
    if (page !== mark.page) await showPage(mark.page);
    if (!dialog.open) return;
    edit(mark);
    const coordinate = mark.type === "pen" ? mark.points[0] : mark.boxes[0];
    if (coordinate) scroller.scrollTop = Math.max(0,sheet.offsetTop + coordinate[1]*sheet.clientHeight-120);
  }

  async function reloadNotebooks(preferred = notebook.value) {
    const notes = (await storage.records("entries")).filter(item => item.kind === "note" && (pictureMode || item.documentNotebook));
    notebook.replaceChildren(new Option(pictureMode ? "选择笔记或笔记本" : "选择笔记本",""),
      ...notes.sort((a,b) => b.updated-a.updated).map(note => new Option((pictureMode && note.documentNotebook ? "笔记本 · " : "") + note.name,note.id)));
    notebook.value = notes.some(note => note.id === preferred) ? preferred : pictureMode ? "" : notes[0]?.id ?? "";
    list();
  }

  async function showPage(next) {
    if (!source || next < 1 || next > source.count) return;
    const request = ++rendering;
    page = next;
    selected = null;
    draft = null;
    selection = null;
    gesture = null;
    form.hidden = true;
    sheet.hidden = true;
    action("prev").disabled = page <= 1;
    action("next").disabled = page >= source.count;
    $("#document-page").textContent = `${page} / ${source.count} ${source.unit}`;
    try {
      const node = await source.render(page);
      if (request !== rendering || !dialog.open) return;
      view.replaceChildren(node);
      sheet.hidden = false;
      scroller.scrollTop = 0;
      paint();
      list();
    } catch {
      if (request === rendering) report("无法显示这一页，可以尝试翻页或下载原文件。");
    }
  }

  async function run(work) {
    if (busy || !entry) return;
    busy = true;
    const current = generation;
    try { await work(); }
    catch (error) { if (current === generation) report(error.message || "无法保存，请重试。"); }
    finally {
      busy = false;
      if (current === generation) list();
    }
  }

  async function saveChanges(change) {
    const current = generation;
    const imageId = inlineImage?.id;
    const update = record => ({...record,documentMarks:change(documentMarks(record))});
    const saved = imageId ? await storage.updatePicture(entry.id,imageId,update) :
      await storage.updateDocumentEntry(entry.id,entry.documentRevision,record => ({...update(record),updated:Date.now()}));
    if (current !== generation) return false;
    entry = saved;
    inlineImage = imageId ? saved.noteImages.find(image => image.id === imageId) : null;
    marks = documentMarks(inlineImage ?? saved);
    return true;
  }

  function saveMark(type,data,quote = "") {
    const mark = {id:crypto.randomUUID(),type,page,color:color.value,text:"",tags:[],quote,...data};
    void run(async () => {
      if (!await saveChanges(previous => [...previous,mark])) return;
      edit(mark);
      report("批注已保存。可添加备注和标签。");
      if (type === "note") form.elements.comment.focus();
    });
  }

  function point(event) {
    const rect = sheet.getBoundingClientRect();
    return [clamp((event.clientX-rect.x)/rect.width),clamp((event.clientY-rect.y)/rect.height)];
  }

  sheet.addEventListener("contextmenu",event => {
    if (!source || busy) return;
    const [x,y] = point(event);
    const bounds = sheet.getBoundingClientRect();
    const near = mark => {
      if (mark.type === "pen") {
        return mark.points.some(([px,py],index) => {
          const [qx,qy] = mark.points[index-1] ?? [px,py];
          const dx = (qx-px)*bounds.width, dy = (qy-py)*bounds.height;
          const vx = (x-px)*bounds.width, vy = (y-py)*bounds.height;
          const t = clamp((vx*dx+vy*dy)/(dx*dx+dy*dy || 1));
          return Math.hypot(vx-t*dx,vy-t*dy) < 8;
        });
      }
      return mark.boxes.some(([left,top,w,h]) => x >= left && x <= left+w && y >= top && y <= top+h);
    };
    const hit = marks.findLast(mark => mark.page === page && near(mark));
    if (hit) offerMarkRemoval(event,() => removeMark(hit.id));
  });
  sheet.addEventListener("pointerdown",event => {
    if (event.button !== 0 || tool === "select" || busy || !source) return;
    event.preventDefault();
    const p = point(event);
    if (tool === "note") {
      saveMark("note",{boxes:[[clamp(p[0]-.008),clamp(p[1]-.006),.016,.012]]});
      return;
    }
    gesture = {id:event.pointerId,first:p,points:[p]};
    sheet.setPointerCapture(event.pointerId);
  });
  sheet.addEventListener("pointermove",event => {
    if (gesture?.id !== event.pointerId) return;
    const p = point(event);
    const last = gesture.points.at(-1);
    if (tool === "pen" && gesture.points.length < 256 && Math.hypot(p[0]-last[0],p[1]-last[1]) > .001) gesture.points.push(p);
    draft = {id:"draft",page,type:tool,color:color.value,points:gesture.points,boxes:[boxFrom(gesture.first,p)]};
    paint();
  });
  sheet.addEventListener("pointerup",event => {
    if (gesture?.id !== event.pointerId) return;
    const end = point(event);
    const points = gesture.points;
    const boxes = [boxFrom(gesture.first,end)];
    gesture = null;
    draft = null;
    paint();
    if (tool === "pen" ? points.length > 1 : boxes[0][2] > .003 && boxes[0][3] > .002) saveMark(tool,tool === "pen" ? {points} : {boxes});
  });
  sheet.addEventListener("pointercancel",() => { gesture=null; draft=null; paint(); });
  document.addEventListener("selectionchange",() => {
    if (!dialog.open || tool !== "select") return;
    const chosen = document.getSelection();
    if (!chosen?.rangeCount || chosen.isCollapsed) return;
    const range = chosen.getRangeAt(0);
    if (!view.contains(range.commonAncestorContainer)) return;
    const base = sheet.getBoundingClientRect();
    const boxes = [...range.getClientRects()].filter(rect => rect.width > 0 && rect.height > 0).slice(0,120).map(rect =>
      boxFrom([clamp((rect.left-base.left)/base.width),clamp((rect.top-base.top)/base.height)],
        [clamp((rect.right-base.left)/base.width),clamp((rect.bottom-base.top)/base.height)]));
    if (boxes.length) selection = {page,boxes,quote:chosen.toString().trim().slice(0,3000)};
  });

  for (const button of dialog.querySelectorAll("[data-tool]")) button.addEventListener("click",() => setTool(button.dataset.tool));
  for (const [name,type] of [["selection","highlight"],["comment","note"]]) {
    action(name).addEventListener("click",() => {
      if (selection?.page !== page) return report("请先用「选择文字」选中正文。扫描版 PDF 可直接用荧光笔框选。");
      saveMark(type,{boxes:selection.boxes},selection.quote);
      selection = null;
      document.getSelection()?.removeAllRanges();
    });
  }
  action("prev").addEventListener("click",() => void showPage(page-1));
  action("next").addEventListener("click",() => void showPage(page+1));
  action("close").addEventListener("click",() => dialog.close());
  action("cancel").addEventListener("click",() => { form.hidden=true; selected=null; paint(); list(); });
  filter.addEventListener("input",list);
  notebook.addEventListener("change",list);
  form.addEventListener("submit",event => {
    event.preventDefault();
    const id = selected;
    const text = form.elements.comment.value.trim();
    const tags = cleanTags(form.elements.tags.value);
    void run(async () => {
      if (!await saveChanges(previous => previous.map(mark => mark.id === id ? {...mark,text,tags} : mark))) return;
      if (marks.some(mark => mark.id === id)) edit(marks.find(mark => mark.id === id));
      report("批注和标签已保存。");
    });
  });
  function removeMark(id) {
    void run(async () => {
      if (!await saveChanges(previous => previous.filter(mark => mark.id !== id))) return;
      form.hidden = true;
      selected = null;
      paint();
      report("已删除批注。");
    });
  }
  action("remove").addEventListener("click",() => removeMark(selected));
  action("create").addEventListener("click",() => {
    const field = $("#document-notebook-name");
    const name = field.value.trim();
    if (!name) { field.focus(); return report(pictureMode ? "请填写新笔记名称。" : "请填写笔记本名称。"); }
    const id = crypto.randomUUID();
    const current = generation;
    void run(async () => {
      await storage.saveEntries([{id,name,kind:"note",module:entry.module,tab:entry.tab ?? "",tags:[],body:"",url:"",...(!pictureMode ? {documentNotebook:true} : {}),updated:Date.now()}]);
      if (current !== generation) return;
      field.value = "";
      await reloadNotebooks(id);
      report(pictureMode ? "已创建笔记。可以把图片添加到这条笔记。" : "已创建笔记本，也可以在知识库中打开编辑。");
    });
  });
  action("open-notebook").addEventListener("click",() => {
    const id = notebook.value;
    if (!id) return;
    dialog.close();
    void onOpenNote(id);
  });
  action("clip").addEventListener("click",() => {
    const mark = marks.find(item => item.id === selected);
    const id = notebook.value;
    if (!id || !source || (!mark && !pictureMode)) return;
    const current = generation;
    const picture = source.picture;
    const overlay = picture ? ink.cloneNode(true) : null;
    const original = inlineImage ?? entry;
    const imageName = inlineImage?.name ?? entry.fileName ?? entry.name;
    const label = picture ? imageName : entry.name + " · 第 " + mark.page + " " + source.unit;
    const url = new URL("./",location.href);
    if (inlineImage) {
      url.searchParams.set("note",entry.id);
      url.searchParams.set("image",inlineImage.id);
    } else url.searchParams.set("attachment",entry.id);
    if (mark) url.searchParams.set("mark",mark.id);
    const heading = element("h3",label);
    const link = element("a",picture ? "打开原图与批注" : "打开原文批注");
    link.href = url.href;
    const notes = picture ? marks : [mark];
    const tagList = [...new Set(notes.flatMap(item => item.tags))];
    void run(async () => {
      const image = picture ? {id:crypto.randomUUID(),name:imageName,file:await copyMarkedPicture(picture,overlay,original.file)} : null;
      await storage.appendNoteExcerpt(id,previous => {
        const assets = previous.noteImages ?? [];
        const container = cleanNote(previous.noteHtml ?? plainNote(previous.body).innerHTML,assets,false,false);
        container.append(heading,element("p"));
        container.lastElementChild.append(link);
        if (image) container.append(imageBlock(image.id,image.name));
        for (const note of notes) {
          if (note.quote) container.append(element("blockquote",note.quote));
          if (note.text) container.append(...plainNote(note.text).children);
        }
        if (tagList.length) container.append(element("p",tagList.map(tag => "#"+tag).join(" ")));
        return {...previous,body:noteText(container),noteHtml:container.innerHTML,
          ...(image ? {noteImages:[...assets,image]} : {}),
          tags:[...new Set([...previous.tags,...tagList])].slice(0,40),updated:Date.now()};
      });
      if (current === generation) report(picture ? "图片、标记和备注已加入笔记。" : "已将批注加入笔记本。");
    });
  });

  dialog.addEventListener("close",() => {
    if (dialog.open) return;
    generation++;
    rendering++;
    if (source) void Promise.resolve(source.destroy()).catch(() => {});
    source = null;
    entry = null;
    inlineImage = null;
    view.replaceChildren();
    void onUpdate();
  });

  async function open(item, markId, image = null) {
    const current = ++generation;
    entry = item;
    inlineImage = image;
    const file = image?.file ?? item.file;
    pictureMode = Boolean(image) || allowedImages.has(file.type);
    marks = documentMarks(image ?? item);
    $(".document-pages").hidden = pictureMode;
    $(".document-selection-actions").hidden = pictureMode;
    dialog.querySelector('[data-tool="select"]').hidden = pictureMode;
    $("#document-destination-title").textContent = pictureMode ? "添加到笔记" : "笔记本";
    $("#document-destination-label").textContent = pictureMode ? "选择笔记或笔记本" : "选择笔记本";
    action("clip").textContent = pictureMode ? "添加图片到笔记" : "把当前批注加入";
    action("create").textContent = pictureMode ? "新建笔记" : "创建笔记本";
    $("#document-notebook-name-label").textContent = pictureMode ? "新笔记名称" : "新笔记本名称";
    action("open-notebook").textContent = pictureMode ? "打开笔记" : "打开笔记本";
    selected = null;
    draft = null;
    gesture = null;
    selection = null;
    source = null;
    filter.value = "";
    notebook.replaceChildren();
    form.hidden = true;
    sheet.hidden = true;
    action("prev").disabled = true;
    action("next").disabled = true;
    $("#document-page").textContent = "";
    $("#document-title").textContent = image ? item.name + " · 图片批注" : item.name;
    if (!dialog.open) dialog.showModal();
    setTool(pictureMode ? "circle" : "select");
    report(pictureMode ? "正在读取图片…" : "正在读取文档…");
    list();
    try {
      const resolved = await (pictureMode ? openPicture(file) : openDocument(file));
      if (current !== generation || !dialog.open) { await resolved.destroy(); return; }
      source = resolved;
      const mark = marks.find(item => item.id === markId && item.page <= source.count);
      await showPage(mark?.page ?? 1);
      if (current !== generation) return;
      if (mark) await choose(mark);
      await reloadNotebooks();
      if (current === generation && !sheet.hidden) setTool(pictureMode ? "circle" : "select");
    } catch (error) {
      if (current === generation) report(error.message || "暂时无法读取文档。");
    }
  }
  return {open};
}
