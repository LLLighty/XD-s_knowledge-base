import { mountNoteEditor } from "./note-editor-markup.mjs?v=table-edit-1";
import { connectNoteEditor } from "./note-editor.mjs?v=table-delete-selection-1";
import { connectNotePin } from "./lesson-note-pin.mjs?v=pin-styles-1";
import { getEntry, saveLessonNote } from "./library-store.mjs?v=picture-notes-1";

const get = id => document.getElementById(id);

export function connectLessonNotes(course = "standard") {
  const minna = course === "minna";
  const namePrefix = minna ? "大家的日语" : "雪間日本語";
  mountNoteEditor(get("note-editor-mount"));
  const card = get("lesson-notes");
  const title = get("lesson-notes-title");
  const panel = get("note-editor");
  const button = get("lesson-note-save");
  const status = get("lesson-note-status");
  const pending = new Map();
  let visible = false;
  let inPage = false;
  let selected = 0;
  let active = null;
  let dirty = false;
  let timer;
  let sequence = 0;
  let queue = Promise.resolve();

  function report(text) { status.textContent = text; }

  const editor = connectNoteEditor({
    isActive: () => visible && Boolean(active),
    onChange: () => {
      if (!active || !visible) return;
      dirty = true;
      button.disabled = false;
      report("有未保存的修改");
      clearTimeout(timer);
      timer = setTimeout(flush,550);
    }
  });

  function flush() {
    clearTimeout(timer);
    if (!active) return queue;
    const current = active;
    let change = pending.get(current.number);
    if (dirty) {
      change = { content:editor.value(), running:false };
      pending.set(current.number,change);
      dirty = false;
    }
    if (!change || change.running) return queue;
    change.running = true;
    button.disabled = true;
    report("正在保存…");
    queue = queue.then(async () => {
      if (pending.get(current.number) !== change) return;
      try {
        await saveLessonNote(current.id,current.name,change.content);
        if (pending.get(current.number) === change) pending.delete(current.number);
        if (active === current && !dirty && !pending.has(current.number)) report("已保存");
      } catch {
        if (active === current && pending.get(current.number) === change) {
          report("保存失败，笔记仍在此页，请重试。");
          button.disabled = false;
        }
      } finally { change.running = false; }
    });
    return queue;
  }

  async function select(number, show) {
    selected = number;
    inPage = show;
    visible = show || pin.isPinned();
    if (active?.number === number) return;
    const request = ++sequence;
    const saved = flush();
    active = null;
    panel.hidden = true;
    button.disabled = true;
    editor.reset();
    if (!visible) return;
    report("正在读取笔记…");
    const id = (minna ? "minna-lesson-note-" : "snow-lesson-note-") + number;
    const name = namePrefix + (number ? " · 第 " + number + " 课笔记" : " · 入门单元笔记");
    try {
      await saved;
      if (request !== sequence || !visible) return;
      const record = await getEntry(id);
      if (request !== sequence || !visible) return;
      const draft = pending.get(number);
      active = { number,id,name };
      title.textContent = number ? "第 " + number + " 课笔记" : "入门单元笔记";
      panel.hidden = false;
      editor.open(draft?.content ?? record);
      button.disabled = !draft;
      report(draft ? "有尚未保存的修改" : record ? "已保存" : "编辑后自动保存");
    } catch {
      if (request === sequence) report("无法读取笔记，请刷新后重试。");
    }
  }

  const pin = connectNotePin({
    panel:card,
    button:get("lesson-note-pin"),
    placeholder:get("lesson-pin-placeholder"),
    returnButton:get("lesson-note-return"),
    status:get("lesson-pin-status"),
    linkDialog:get("note-link-dialog"),
    onMove(pinned) {
      editor.followDocument();
      void select(selected,inPage);
      if (!pinned) void flush();
    }
  });

  button.addEventListener("click", () => void flush());
  card.addEventListener("keydown", event => {
    if (visible && active && (event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "s") {
      event.preventDefault();
      void flush();
    }
  });
  document.addEventListener("click", event => {
    const link = event.target.closest(".snow-actions a, .course-switch a");
    if (!link || event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey || !(dirty || pending.size)) return;
    event.preventDefault();
    void flush().then(() => {
      if (!dirty && !pending.size) location.assign(link.href);
      else report("还有未保存的课程笔记，请检查后重试。");
    });
  });
  window.addEventListener("beforeunload", event => {
    if (!dirty && !pending.size) return;
    void flush();
    event.preventDefault();
    event.returnValue = "";
  });
  window.addEventListener("pagehide", () => { if (dirty) void flush(); });
  return {select};
}
