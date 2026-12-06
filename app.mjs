import { volumes, units, lessons, volumeOf, mediaFor, afeiLessonMedia, parseBilibili } from "./course.mjs?v=afei-parts-2";
import { getBook, putBook, openPdf, findLessonPages, makeDemo, colors, exportMarkedPdf } from "./pdf.mjs";
import { connectLessonNotes } from "./lesson-notes.mjs?v=study-workspace-1";
import { completedDate, completionChanged, toggleLessonCompleted } from "./study-progress.mjs?v=study-workspace-1";

const el = id => document.getElementById(id);
const nodes = (selector, root = document) => [...root.querySelectorAll(selector)];
const create = (tag, value, className) => {
  const node = document.createElement(tag);
  if (value) node.textContent = value;
  if (className) node.className = className;
  return node;
};
const key = name => "covered-snow:" + name;

function read(name, fallback) {
  try { return JSON.parse(localStorage.getItem(key(name))) ?? fallback; }
  catch { return fallback; }
}

function write(name, value) {
  try {
    localStorage.setItem(key(name), JSON.stringify(value));
    return true;
  } catch { return false; }
}

const message = value => { el("message").textContent = value; };
const books = [null, null];
const lessonNotes = connectLessonNotes();
const openUnits = new Set();
let lesson = 1;
let tab = "book";
let book = null;
let demo = null;
let page = 1;
let pageView = null;
let renderTask;
let viewRequest = 0;
let currentImport = 0;
let importing = false;
let drag = null;
let color = "yellow";
let editedLesson;
let exporting = false;

function lessonUrl(number) {
  return "#lesson-" + number;
}

function chooseLesson(number, scroll = false) {
  if (number < 0 || number > lessons.length) return;
  if (location.hash !== lessonUrl(number)) location.hash = lessonUrl(number);
  if (scroll && matchMedia("(max-width: 650px)").matches) el("lesson").scrollIntoView({ block: "start" });
}

function loadRoute() {
  const match = location.hash.match(/^#lesson-(\d{1,2})$/);
  const number = match ? Number(match[1]) : read("last-lesson", 1);
  lesson = Number.isInteger(number) && number >= 0 && number <= lessons.length ? number : 1;
  write("last-lesson", lesson);
  if (lesson) openUnits.add(Math.floor((lesson - 1) / 4));
  renderDirectory();
  renderHeading();
  selectTab(tab);
}

function renderDirectory() {
  const volume = volumeOf(lesson);
  for (const button of nodes("[data-volume]")) {
    button.setAttribute("aria-pressed", Number(button.dataset.volume) === volume);
  }
  const nav = el("units");
  nav.replaceChildren();
  const lessonLink = (number, label) => {
    const link = create("a", "", "lesson-link");
    link.href = lessonUrl(number);
    if (number === lesson) link.setAttribute("aria-current", "page");
    if (number) link.append(create("small", String(number).padStart(2, "0")));
    const title = create("span", label);
    if (number) title.lang = "ja";
    link.append(title);
    const completed = completedDate(number);
    if (number && completed) {
      const mark = create("span", "✓", "lesson-check");
      mark.setAttribute("aria-label","已完成");
      mark.title = "完成于 " + completed;
      link.append(mark);
    }
    link.addEventListener("click", event => {
      if (event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return;
      event.preventDefault();
      chooseLesson(number, true);
    });
    return link;
  };
  if (!volume) nav.append(lessonLink(0, "入门单元 · 日语发音"));
  for (let unit = volume * 6; unit < (volume + 1) * 6; unit++) {
    const section = create("details");
    section.open = openUnits.has(unit);
    section.addEventListener("toggle", () => {
      if (section.open) openUnits.add(unit);
      else openUnits.delete(unit);
    });
    const summary = create("summary");
    summary.append(create("span", "第 " + (unit + 1) + " 单元 · " + units[unit], "unit-title"));
    const links = create("div", "", "unit-links");
    for (let index = unit * 4; index < unit * 4 + 4; index++) links.append(lessonLink(index + 1, lessons[index]));
    section.append(summary, links);
    nav.append(section);
  }
}

function renderHeading() {
  const volume = volumes[volumeOf(lesson)];
  const unit = lesson ? "第 " + Math.ceil(lesson / 4) + " 单元" : "入门单元";
  el("crumb").textContent = [volume, unit, lesson ? "第 " + lesson + " 课" : ""].filter(Boolean).join(" · ");
  el("lesson-title").textContent = lesson ? lessons[lesson - 1] : "日本語の発音";
  el("previous-lesson").disabled = lesson === 0;
  el("next-lesson").disabled = lesson === lessons.length;
  renderCompletion();
}

function renderCompletion() {
  el("lesson-completion").hidden = lesson === 0;
  const date = completedDate(lesson);
  const button = el("lesson-complete");
  button.textContent = date ? "取消完成" : "标记完成";
  button.setAttribute("aria-pressed",String(Boolean(date)));
  const status = el("lesson-completion-status");
  status.replaceChildren();
  if (date) {
    const time = create("time", date);
    time.dateTime = date;
    status.append(document.createTextNode("完成于 "),time);
  } else status.textContent = "尚未完成";
}

function selectTab(value) {
  tab = value;
  for (const button of nodes("[data-tab]")) {
    button.setAttribute("aria-pressed", button.dataset.tab === tab);
  }
  el("book").hidden = tab !== "book";
  el("video-workspace").hidden = tab === "book";
  void lessonNotes.select(lesson,tab !== "book");
  message("");
  if (tab === "book") {
    el("media").replaceChildren();
    showBook();
  } else {
    invalidatePage();
    renderMedia();
  }
}

function videoLink(item) {
  return "https://www.bilibili.com/video/" + item.bvid + "/?p=" + item.page;
}

function renderMedia() {
  const titles = { vocabulary: "单词", grammar: "语法", shadow: "视频跟读", listen: "同步练习音频", answer: "同步练习答案讲解" };
  const heading = (lesson ? "第 " + lesson + " 课" : "入门单元") + " · " + titles[tab];
  const panel = el("media");
  panel.replaceChildren(create("h3", heading));
  let item;
  if (tab === "vocabulary" || tab === "grammar") {
    item = afeiLessonMedia(tab, lesson);
  } else if (lesson) {
    item = (tab === "answer" && read("answer-" + lesson, null)) || mediaFor(tab, lesson);
  } else if (tab === "shadow") {
    item = { bvid: "BV1os411S7La", page: 1, author: "日语发音入门 · 第 1 部分" };
  }
  const actions = create("div", "", "actions");
  if (item) {
    if (item.author) panel.append(create("p", item.author));
    const video = create("iframe");
    const open = externalLink("在 B 站打开", videoLink(item));
    function playPart(part) {
      const params = new URLSearchParams({ bvid: item.bvid, page: part.page, p: part.page, autoplay: "0", danmaku: "0" });
      if (part.cid) params.set("cid", part.cid);
      video.title = part.label ? heading + " · " + part.label : heading;
      video.src = "https://player.bilibili.com/player.html?" + params;
      open.href = videoLink({ bvid: item.bvid, page: part.page });
    }
    playPart(item);
    video.allow = "autoplay; fullscreen; picture-in-picture";
    video.allowFullscreen = true;
    video.referrerPolicy = "strict-origin-when-cross-origin";
    panel.append(video);
    actions.append(open);
    if (item.supplement) {
      const parts = create("div", "", "grammar-parts");
      parts.setAttribute("aria-label", "语法视频分集");
      const choices = [
        { page: item.page, cid: item.cid, label: "本课语法" },
        item.supplement
      ];
      for (const part of choices) {
        const button = create("button", part.label, "secondary");
        button.type = "button";
        button.setAttribute("aria-pressed", String(part.page === item.page));
        button.addEventListener("click", () => {
          if (button.getAttribute("aria-pressed") === "true") return;
          nodes("button", parts).forEach(choice => choice.setAttribute("aria-pressed", String(choice === button)));
          playPart(part);
        });
        parts.append(button);
      }
      panel.insertBefore(parts, video);
    }
    if (!lesson) actions.append(externalLink("在 B 站看第 2 部分", videoLink({ ...item, page: 2 })));
  } else if (lesson && tab === "answer") {
    panel.append(create("p", "这节课暂缺对应的答案视频。可以粘贴 B 站视频链接，保存后在这里播放。"));
    const query = "新标日 第二版 初级 同步练习 第" + lesson + "课 答案讲解";
    actions.append(externalLink("在 B 站查找", "https://search.bilibili.com/all?keyword=" + encodeURIComponent(query)));
  } else {
    panel.append(create("p", lesson ? "本课暂无对应视频。" : (tab === "vocabulary" || tab === "grammar" ? "逐课单词和语法视频从第 1 课开始。" : "逐课同步练习从第 1 课开始。")));
  }
  if (tab === "answer" && lesson) {
    const edit = create("button", item ? "更换答案视频" : "添加答案视频", "secondary");
    edit.addEventListener("click", () => editLink(lesson));
    actions.append(edit);
  }
  panel.append(actions);
}

function externalLink(label, url) {
  const link = create("a", label, "secondary");
  link.href = url;
  link.target = "_blank";
  link.rel = "noopener";
  return link;
}

function editLink(number) {
  editedLesson = number;
  const item = read("answer-" + number, null);
  el("link-value").value = item ? videoLink(item) : "";
  el("link-error").textContent = "";
  el("remove-link").hidden = !item;
  el("link-dialog").showModal();
}

function askImport(volume) {
  if (importing) return;
  currentImport = volume;
  el("file-input").click();
}

function renderLibrary() {
  const list = el("library-list");
  list.replaceChildren();
  volumes.forEach((name, volume) => {
    const title = create("div");
    title.append(create("strong", name), create("span", books[volume]?.name ?? "待导入"));
    const button = create("button", books[volume] ? "更换 PDF" : "导入 PDF", "secondary");
    button.disabled = importing;
    button.addEventListener("click", () => askImport(volume));
    const row = create("div", "", "library-row");
    row.append(title, button);
    list.append(row);
  });
}

async function importBook(file, volume) {
  importing = true;
  renderLibrary();
  el("import-current").disabled = true;
  if (el("library").open) el("library").close();
  message("正在读取 " + file.name + "…");
  let doc;
  try {
    const bytes = await file.arrayBuffer();
    const hash = await crypto.subtle.digest("SHA-256", bytes);
    const id = [...new Uint8Array(hash)].map(value => value.toString(16).padStart(2, "0")).join("");
    doc = await openPdf(bytes);
    const starts = await findLessonPages(doc, volume, lessons).catch(() => ({}));
    const record = { bytes, name: file.name, id, starts };
    await putBook(volume, record);
    const old = books[volume];
    books[volume] = { ...record, doc };
    doc = null;
    if (volume === volumeOf(lesson) && tab === "book") {
      demo = null;
      showBook();
    }
    if (old?.doc) void old.doc.destroy();
    message(volumes[volume] + "已导入，匹配 " + Object.keys(starts).length + " 个课程书签。");
  } catch (error) {
    message(error.name === "PasswordException" ? "此 PDF 需要密码，请导入已解锁的版本。" : "导入失败。请检查 PDF 是否可打开，以及当前浏览器是否还有存储空间。");
    console.error(error);
  } finally {
    if (doc) void doc.destroy();
    importing = false;
    renderLibrary();
    el("import-current").disabled = false;
  }
}

function markKey(record, number) {
  return "marks:" + record.id + ":" + number;
}

function pageMarks(record = book, number = page) {
  return read(markKey(record, number), []);
}

function startPage(record) {
  return read("start:" + record.id + ":" + lesson, record.starts[lesson] ?? 1);
}

function invalidatePage() {
  viewRequest++;
  renderTask?.cancel();
  renderTask = null;
  pageView = null;
  drag = null;
  el("marks").replaceChildren();
}

async function showBook() {
  invalidatePage();
  const request = viewRequest;
  const record = demo ?? books[volumeOf(lesson)];
  book = record;
  el("no-book").hidden = Boolean(record);
  el("reader").hidden = true;
  el("empty-title").textContent = "导入" + volumes[volumeOf(lesson)];
  if (!record) return;
  try {
    if (!record.doc) {
      record.opening ??= openPdf(record.bytes).catch(error => {
        record.opening = null;
        throw error;
      });
      record.doc = await record.opening;
    }
    if (request !== viewRequest) return;
    el("reader").hidden = false;
    const resume = read("read:" + record.id + ":" + lesson, startPage(record));
    await goPage(resume);
  } catch (error) {
    if (request !== viewRequest) return;
    el("no-book").hidden = false;
    message("这份 PDF 打不开。请重新导入文件后再试。");
    console.error(error);
  }
}

async function goPage(number) {
  if (!book?.doc) return;
  invalidatePage();
  const request = viewRequest;
  const current = book;
  page = Math.min(current.doc.numPages, Math.max(1, Math.trunc(number || 1)));
  const currentPage = page;
  const currentLesson = lesson;
  el("page-no").value = page;
  el("page-no").max = current.doc.numPages;
  el("page-total").textContent = "/ " + current.doc.numPages;
  el("prev-page").disabled = page <= 1;
  el("next-page").disabled = page >= current.doc.numPages;
  el("pin").hidden = current === demo;
  el("download").disabled = true;
  el("undo").disabled = true;
  el("saved").textContent = "";
  updateReaderNote();
  try {
    const sourcePage = await current.doc.getPage(currentPage);
    if (request !== viewRequest) return;
    const natural = sourcePage.getViewport({ scale: 1 });
    const scale = Math.min(2, 1800 / Math.max(natural.width, natural.height));
    const viewport = sourcePage.getViewport({ scale });
    const canvas = document.createElement("canvas");
    canvas.width = Math.ceil(viewport.width);
    canvas.height = Math.ceil(viewport.height);
    const task = sourcePage.render({ canvasContext: canvas.getContext("2d", { alpha: false }), viewport });
    renderTask = task;
    await task.promise;
    if (request !== viewRequest) return;
    renderTask = null;
    canvas.id = "pdf";
    el("pdf").replaceWith(canvas);
    el("paper-scroll").scrollTop = 0;
    pageView = viewport;
    write("read:" + current.id + ":" + currentLesson, currentPage);
    el("download").disabled = exporting;
    drawMarks();
  } catch (error) {
    if (request === viewRequest) {
      message("这一页无法显示，请尝试跳到其他页。");
      console.error(error);
    }
  }
}

function updateReaderNote() {
  const anchored = read("start:" + book.id + ":" + lesson, book.starts[lesson]);
  el("reader-note").textContent = book === demo ? "标注试用 · 示例 PDF" :
    anchored ? "本课首页 · PDF 第 " + anchored + " 页" : "本课尚未定位。翻到课文页后，点击「设为本课首页」。";
}

function drawMarks(draft) {
  const layer = el("marks");
  const marks = pageView ? pageMarks() : [];
  layer.replaceChildren();
  for (const { rect, color: tone } of draft ? [...marks, draft] : marks) {
    const block = create("div", "", "mark " + tone);
    const [left, top, right, bottom] = rect;
    Object.assign(block.style, { left: left * 100 + "%", top: top * 100 + "%", width: (right - left) * 100 + "%", height: (bottom - top) * 100 + "%" });
    layer.append(block);
  }
  el("undo").disabled = !marks.length;
  el("saved").textContent = marks.length ? "本页已保存 " + marks.length + " 处标注" : "本页暂无标注";
}

function pointerPoint(event) {
  const rect = el("paper").getBoundingClientRect();
  const clamp = value => Math.max(0, Math.min(1, value));
  return [clamp((event.clientX - rect.left) / rect.width), clamp((event.clientY - rect.top) / rect.height)];
}

function draftMark(end) {
  const { start, tone } = drag;
  return {
    color: tone,
    rect: [Math.min(start[0], end[0]), Math.min(start[1], end[1]), Math.max(start[0], end[0]), Math.max(start[1], end[1])]
  };
}

function finishMark(event) {
  if (drag?.pointer !== event.pointerId || !pageView) return;
  const mark = draftMark(pointerPoint(event));
  drag = null;
  const [x1, y1, x2, y2] = mark.rect;
  const bounds = el("paper").getBoundingClientRect();
  if ((x2 - x1) * bounds.width >= 3 && (y2 - y1) * bounds.height >= 3) {
    mark.pdf = [
      ...pageView.convertToPdfPoint(x1 * pageView.width, y1 * pageView.height),
      ...pageView.convertToPdfPoint(x2 * pageView.width, y2 * pageView.height)
    ];
    if (!write(markKey(book, page), [...pageMarks(), mark])) message("浏览器存储空间不足，无法保存这次标注。");
  }
  drawMarks();
}

function setColor(tone) {
  color = tone;
  for (const button of nodes("[data-color]")) button.setAttribute("aria-pressed", button.dataset.color === tone);
}

async function download() {
  if (!book || exporting) return;
  const record = book;
  exporting = true;
  el("download").disabled = true;
  message("正在生成标注版 PDF…");
  try {
    const bytes = await exportMarkedPdf(record, number => pageMarks(record, number));
    const url = URL.createObjectURL(new Blob([bytes], { type: "application/pdf" }));
    const link = create("a");
    link.href = url;
    link.download = record.name.replace(/\.pdf$/i, "") + "-标注版.pdf";
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
    message("标注版 PDF 已生成。");
  } catch (error) {
    message("导出失败。请确认 PDF 没有加密或编辑限制。");
    console.error(error);
  } finally {
    exporting = false;
    el("download").disabled = !pageView;
  }
}

el("lesson-complete").addEventListener("click", () => {
  try {
    toggleLessonCompleted(lesson);
    renderCompletion();
    renderDirectory();
  } catch { message("无法保存课程完成记录。"); }
});
window.addEventListener("storage",event => {
  if (completionChanged(event)) { renderCompletion(); renderDirectory(); }
});
window.addEventListener("hashchange", () => {
  demo = null;
  loadRoute();
});
for (const button of nodes("[data-volume]")) {
  button.addEventListener("click", () => {
    const volume = Number(button.dataset.volume);
    if (volume !== volumeOf(lesson)) chooseLesson(volume * 24 + 1);
  });
}
for (const button of nodes("[data-tab]")) button.addEventListener("click", () => selectTab(button.dataset.tab));
for (const button of nodes("[data-color]")) {
  if (colors[button.dataset.color]) button.addEventListener("click", () => setColor(button.dataset.color));
}
el("previous-lesson").addEventListener("click", () => chooseLesson(lesson - 1));
el("next-lesson").addEventListener("click", () => chooseLesson(lesson + 1));
el("manage").addEventListener("click", () => {
  renderLibrary();
  el("library").showModal();
});
el("import-current").addEventListener("click", () => askImport(volumeOf(lesson)));
el("file-input").addEventListener("change", event => {
  const file = event.target.files[0];
  event.target.value = "";
  if (file) void importBook(file, currentImport);
});
el("demo").addEventListener("click", async () => {
  const number = lesson;
  el("demo").disabled = true;
  try {
    const bytes = await makeDemo();
    if (number === lesson && tab === "book" && !books[volumeOf(lesson)]) {
      demo = { bytes, id: "demo-v1", name: "雪間日本語 - 标注示例.pdf", starts: {} };
      showBook();
    }
  } catch (error) {
    message("无法打开示例 PDF。");
    console.error(error);
  } finally { el("demo").disabled = false; }
});
el("page-no").addEventListener("change", event => goPage(Number(event.target.value)));
el("page-no").addEventListener("keydown", event => {
  if (event.key === "Enter") event.target.blur();
});
el("prev-page").addEventListener("click", () => goPage(page - 1));
el("next-page").addEventListener("click", () => goPage(page + 1));
el("pin").addEventListener("click", () => {
  if (write("start:" + book.id + ":" + lesson, page)) {
    updateReaderNote();
    message("已将 PDF 第 " + page + " 页设为本课首页。");
  } else message("无法保存页码。");
});
el("undo").addEventListener("click", () => {
  if (!write(markKey(book, page), pageMarks().slice(0, -1))) message("无法保存撤销结果。");
  drawMarks();
});
el("download").addEventListener("click", download);
el("paper").addEventListener("pointerdown", event => {
  if (!pageView || drag || event.button !== 0) return;
  drag = { start: pointerPoint(event), tone: color, pointer: event.pointerId };
  el("paper").setPointerCapture(event.pointerId);
});
el("paper").addEventListener("pointermove", event => {
  if (drag?.pointer === event.pointerId) drawMarks(draftMark(pointerPoint(event)));
});
el("paper").addEventListener("pointerup", finishMark);
el("paper").addEventListener("lostpointercapture", () => {
  if (drag) {
    drag = null;
    drawMarks();
  }
});
el("link-form").addEventListener("submit", event => {
  event.preventDefault();
  const item = parseBilibili(el("link-value").value);
  if (!item) {
    el("link-error").textContent = "请输入完整的 B 站 BV 视频链接。分 P 可以在网址里用 ?p= 指定。";
    return;
  }
  if (!write("answer-" + editedLesson, item)) {
    el("link-error").textContent = "无法保存链接。请检查浏览器存储设置。";
    return;
  }
  el("link-dialog").close();
  renderMedia();
});
el("remove-link").addEventListener("click", () => {
  if (write("answer-" + editedLesson, null)) {
    el("link-dialog").close();
    renderMedia();
  } else el("link-error").textContent = "无法移除链接。";
});

setColor(color);
loadRoute();
Promise.all([getBook(0), getBook(1)]).then(records => {
  records.forEach((record, volume) => { if (record && !books[volume]) books[volume] = record; });
  renderLibrary();
  if (tab === "book" && !book && books[volumeOf(lesson)]) showBook();
}).catch(() => message("当前浏览器无法读取课本存储。"));

