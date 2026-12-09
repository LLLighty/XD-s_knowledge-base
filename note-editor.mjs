import { allowedImages, webUrl } from "./library-core.mjs";
import { cleanNote, clearImageUrls, imageBlock, mountImages, noteText, plainNote, taskBlock } from "./note-document.mjs?v=notebook-1";

import { highlightInk, isTextHighlight, offerMarkRemoval } from "./mark-menu.mjs?v=table-context-1";
import { diagramBlock } from "./note-diagram.mjs";
import { connectNoteTable } from "./note-table.mjs?v=table-delete-selection-1";
import { connectDiagramEditor } from "./note-diagram-editor.mjs";

const byId = id => document.getElementById(id);

export function connectNoteEditor({
  isActive = () => byId("entry-dialog").open,
  onChange = () => {}
} = {}) {
  const panel = byId("note-editor");
  const root = byId("note-content");
  const format = byId("note-format");
  const tableTools = byId("note-table-tools");
  const toolbar = panel.querySelector(".note-toolbar");
  const linkDialog = byId("note-link-dialog");
  const imageInput = byId("note-image-file");
  const messageNode = byId("note-editor-status");
  const linkText = byId("note-link-text");
  const linkUrl = byId("note-link-url");
  const linkError = byId("note-link-error");
  const linkForm = byId("note-link-form");
  let selectionDocument = null;
  const imageUrls = [];
  let assets = [];
  let caret = null;
  let generation = 0;

  const diagrams = connectDiagramEditor(root.ownerDocument,(diagram,figure) => {
    if (!isActive()) return;
    if (figure && root.contains(figure)) {
      if (diagram) figure.replaceWith(diagramBlock(root.ownerDocument,diagram,true));
      else figure.remove();
      changed();
    } else if (diagram) {
      insert(diagramBlock(root.ownerDocument,diagram,true),"<p><br></p>");
    }
  });

  const tables = connectNoteTable({
    root,tools:tableTools,changed,report:message,
    clean:html => cleanNote(html,assets,true),
    extraContextActions(target) {
      const remove = highlightRemoval(target);
      return remove ? [{label:"删除高亮",action:remove,destructive:true}] : [];
    },
    afterPaste:() => mountImages(root,assets,imageUrls)
  });

  function message(text) { messageNode.textContent = text; }

  function currentRange() {
    const selection = root.ownerDocument.getSelection();
    return selection?.rangeCount && root.contains(selection.getRangeAt(0).commonAncestorContainer)
      ? selection.getRangeAt(0) : null;
  }

  function ancestor(range, selector) {
    const item = range?.startContainer;
    const element = item?.nodeType === Node.ELEMENT_NODE ? item : item?.parentElement;
    const match = element?.closest(selector);
    return match && root.contains(match) ? match : null;
  }

  function track() {
    const range = currentRange();
    if (range) {
      caret = range.cloneRange();
      const block = ancestor(range,"h2,h3,h4,blockquote,pre");
      format.value = block?.localName ?? "p";
      tables.keep(ancestor(range,"td,th"));
      toolbar.querySelectorAll("[data-note-command]").forEach(button => {
        const command = button.dataset.noteCommand;
        if (command === "undo" || command === "redo") return;
        button.setAttribute("aria-pressed",String(root.ownerDocument.queryCommandState(command)));
      });
    }
    root.classList.toggle("is-empty", !root.textContent.trim() && !root.querySelector("figure,table,hr,[data-note-task]"));
  }

  function changed() {
    track();
    onChange();
  }

  function focusRange() {
    const saved = caret;
    root.focus({preventScroll:true});
    const range = saved && root.contains(saved.commonAncestorContainer) ? saved : root.ownerDocument.createRange();
    if (range !== saved) { range.selectNodeContents(root); range.collapse(false); }
    const selection = root.ownerDocument.getSelection();
    selection.removeAllRanges();
    selection.addRange(range);
  }

  function command(name, value = null) {
    focusRange();
    root.ownerDocument.execCommand(name,false,value);
    changed();
  }

  function insert(element, after = "") {
    command("insertHTML",element.outerHTML + after);
  }

  function tableBlock() {
    const table = document.createElement("table");
    const body = table.createTBody();
    for (let row = 0; row < 3; row++) {
      const tr = body.insertRow();
      for (let col = 0; col < 3; col++) {
        const cell = tr.insertCell();
        cell.append(document.createElement("br"));
      }
    }
    return table;
  }

  function block(action) {
    if (action === "task") {
      const task = taskBlock();
      task.lastElementChild.append(document.createElement("br"));
      insert(task,"<p><br></p>");
    } else if (action === "table") {
      insert(tableBlock(),"<p><br></p>");
    } else if (action === "image") {
      imageInput.click();
    } else if (action === "link") {
      linkText.value = caret?.toString() ?? "";
      linkUrl.value = "";
      linkError.textContent = "";
      linkDialog.showModal();
      linkUrl.focus();
    } else if (action === "highlight") {
      if (caret && !caret.collapsed) command("hiliteColor",highlightInk);
      else message("请先选中文字。");
    } else if (action === "diagram") {
      diagrams.open();
    } else if (action === "rule") {
      insert(document.createElement("hr"),"<p><br></p>");
    }
  }

  panel.addEventListener("mousedown",event => {
    if (event.target.closest("[data-note-command],[data-note-insert],[data-note-edit-diagram],.note-task-marker")) event.preventDefault();
  });
  panel.addEventListener("click",event => {
    const tool = event.target.closest("button");
    if (tool?.dataset.noteCommand) command(tool.dataset.noteCommand);
    if (tool?.dataset.noteInsert) block(tool.dataset.noteInsert);
    if (tool?.hasAttribute("data-note-edit-diagram")) diagrams.open(tool.closest("figure"));
    if (tool?.classList.contains("note-task-marker")) {
      const task = tool.closest("[data-note-task]");
      const checked = task.dataset.noteTask !== "1";
      task.dataset.noteTask = checked ? "1" : "0";
      tool.textContent = checked ? "☑" : "☐";
      tool.setAttribute("aria-pressed",String(checked));
      changed();
    }
  });
  function highlightRemoval(target) {
    let mark = target;
    while (mark && mark !== root && !isTextHighlight(mark)) mark = mark.parentElement;
    if (!mark || mark === root) return;
    return () => {
      mark.replaceWith(...mark.childNodes);
      changed();
    };
  }
  root.addEventListener("contextmenu",event => {
    if (event.defaultPrevented) return;
    const remove = highlightRemoval(event.target);
    if (remove) offerMarkRemoval(event,remove,"删除高亮");
  });
  function selectionChange() {
    if (!panel.hidden && isActive()) track();
  }
  function followDocument() {
    tables.dismissMenu();
    selectionDocument?.removeEventListener("selectionchange",selectionChange);
    selectionDocument = root.ownerDocument;
    diagrams.followDocument(selectionDocument);
    caret = null;
    selectionDocument.addEventListener("selectionchange",selectionChange);
  }
  followDocument();
  root.addEventListener("input",changed);
  linkDialog.querySelector(".note-link-close").addEventListener("click",() => linkDialog.close());
  format.addEventListener("change",() => command("formatBlock",format.value));
  root.addEventListener("paste",event => {
    event.preventDefault();
    if (tables.paste(event)) return;
    const clipboard = event.clipboardData;
    const image = [...(clipboard?.files ?? [])].find(file => allowedImages.has(file.type));
    if (image) { void addImage(image); return; }
    const html = clipboard?.getData("text/html");
    const clean = html ? cleanNote(html,assets,true) : plainNote(clipboard?.getData("text/plain") ?? "");
    command("insertHTML",clean.innerHTML);
    mountImages(root,assets,imageUrls);
  });
  root.addEventListener("drop",event => {
    event.preventDefault();
    const image = [...(event.dataTransfer?.files ?? [])].find(file => allowedImages.has(file.type));
    if (image) void addImage(image);
  });
  root.addEventListener("keydown",event => {
    if (event.key !== "Tab") return;
    const cell = ancestor(currentRange(),"td,th");
    if (!cell) return;
    const cells = [...cell.closest("table").querySelectorAll("th,td")];
    const next = cells[cells.indexOf(cell)+(event.shiftKey ? -1 : 1)];
    if (!next) return;
    event.preventDefault();
    const range = root.ownerDocument.createRange();
    range.selectNodeContents(next);
    range.collapse(true);
    caret = range;
    focusRange();
  });
  linkForm.addEventListener("submit",event => {
    event.preventDefault();
    const url = webUrl(linkUrl.value);
    if (!url) { linkError.textContent = "请输入 HTTP 或 HTTPS 地址。"; return; }
    const link = document.createElement("a");
    link.href = url.href;
    link.target = "_blank";
    link.rel = "noopener noreferrer";
    link.textContent = linkText.value.trim() || url.hostname;
    linkDialog.close();
    insert(link,"&nbsp;");
  });
  imageInput.addEventListener("change",event => {
    const file = event.target.files[0];
    event.target.value = "";
    if (file) void addImage(file);
  });

  async function addImage(file) {
    if (!allowedImages.has(file.type) || !file.size) { message("支持 PNG、JPG、WebP、GIF 和 AVIF 图片。"); return; }
    const request = generation;
    const point = caret?.cloneRange();
    const bitmap = await createImageBitmap(file).catch(() => null);
    bitmap?.close();
    if (request !== generation || !isActive()) return;
    if (!bitmap) { message("无法读取这张图片。"); return; }
    const image = { id:crypto.randomUUID(), name:file.name || "笔记图片", file };
    assets.push(image);
    if (point && root.contains(point.commonAncestorContainer)) caret = point;
    insert(imageBlock(image.id,image.name),"<p><br></p>");
    mountImages(root,assets,imageUrls);
    message("");
  }

  function reset() {
    diagrams.close();
    tables.reset();
    generation++;
    caret = null;
    assets = [];
    clearImageUrls(imageUrls);
    root.replaceChildren();
    message("");
  }

  function open(entry) {
    reset();
    assets = [...(entry?.noteImages ?? [])];
    const doc = typeof entry?.noteHtml === "string" ? cleanNote(entry.noteHtml,assets,true) : plainNote(entry?.body);
    root.replaceChildren(...doc.childNodes);
    mountImages(root,assets,imageUrls);
    format.value = "p";
    tableTools.hidden = true;
    track();
  }

  function value() {
    const doc = cleanNote(root.innerHTML,assets,false,false);
    const imageIds = new Set([...doc.querySelectorAll("figure[data-note-image]")].map(figure => figure.dataset.noteImage));
    const text = noteText(doc);
    return { body:text, noteHtml:doc.innerHTML, noteImages:assets.filter(image => imageIds.has(image.id)) };
  }

  return { open, reset, value, followDocument };
}
