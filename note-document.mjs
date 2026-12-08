import { isTextHighlight } from "./mark-menu.mjs";
import { webUrl } from "./library-core.mjs";
import { diagramBlock, diagramText, readDiagram } from "./note-diagram.mjs";

const safeTags = new Set(["p","br","div","strong","em","u","s","sup","sub","h2","h3","h4","ul","ol","li","blockquote","pre","code","hr","a","table","thead","tbody","tfoot","tr","th","td","span","figcaption","mark"]);
const aliases = { b:"strong", i:"em", strike:"s", h1:"h2", h5:"h4", h6:"h4", section:"div", article:"div" };
const ignored = new Set(["script","style","iframe","object","embed","svg","math","img","audio","video","textarea","input","button","template","link","meta"]);

function node(tag, text) {
  const element = document.createElement(tag);
  if (text) element.textContent = text;
  return element;
}

export function taskBlock(checked = false, editable = true) {
  const task = node("div");
  task.dataset.noteTask = checked ? "1" : "0";
  const mark = node("button",checked ? "☑" : "☐");
  mark.type = "button";
  mark.className = "note-task-marker";
  mark.contentEditable = "false";
  mark.setAttribute("aria-label","切换待办状态");
  mark.setAttribute("aria-pressed",String(checked));
  mark.disabled = !editable;
  const text = node("span");
  text.dataset.noteTaskText = "";
  task.append(mark,text);
  return task;
}

export function imageBlock(id, label) {
  const figure = node("figure");
  figure.dataset.noteImage = id;
  const box = node("div");
  box.className = "note-image-box";
  box.contentEditable = "false";
  const img = node("img");
  img.alt = label || "笔记配图";
  img.draggable = false;
  box.append(img);
  const caption = node("figcaption");
  figure.append(box,caption);
  return figure;
}

export function cleanNote(html, images = [], editable = false, renderDiagrams = true) {
  const template = document.createElement("template");
  template.innerHTML = html;
  const allowed = new Map(images.map(image => [image.id,image]));
  function copy(source, parent, inlineOnly = false) {
    if (source.nodeType === Node.TEXT_NODE) { parent.append(document.createTextNode(source.data)); return; }
    if (source.nodeType !== Node.ELEMENT_NODE) return;
    const raw = source.localName;
    if (ignored.has(raw)) return;
    const children = (from,to,inline = inlineOnly) => { for (const child of from.childNodes) copy(child,to,inline); };
    if (!inlineOnly && raw === "figure" && source.hasAttribute("data-note-diagram")) {
      const diagram = readDiagram(source.dataset.noteDiagram);
      if (diagram) parent.append(diagramBlock(document,diagram,editable,renderDiagrams));
      return;
    }
    if (!inlineOnly && raw === "figure" && allowed.has(source.dataset.noteImage)) {
      const image = allowed.get(source.dataset.noteImage);
      const figure = imageBlock(image.id,image.name);
      const caption = [...source.children].find(item => item.localName === "figcaption");
      if (caption) children(caption,figure.lastElementChild,true);
      parent.append(figure);
      return;
    }
    if (!inlineOnly && raw === "div" && source.dataset.noteTask !== undefined) {
      const task = taskBlock(source.dataset.noteTask === "1",editable);
      const text = [...source.children].find(item => item.hasAttribute("data-note-task-text"));
      children(text ?? source,task.lastElementChild,true);
      parent.append(task);
      return;
    }
    const tag = isTextHighlight(source) ? "mark" : aliases[raw] ?? raw;
    const inlineTags = ["br","strong","em","u","s","sup","sub","code","a","span","mark"];
    if (!safeTags.has(tag) || inlineOnly && !inlineTags.includes(tag)) { children(source,parent); return; }
    const link = tag === "a" ? webUrl(source.getAttribute("href") ?? "") : null;
    if (tag === "a" && !link) { children(source,parent); return; }
    const output = node(tag);
    if (link) {
      output.href = link.href;
      output.target = "_blank";
      output.rel = "noopener noreferrer";
    }
    if (tag === "td" || tag === "th") {
      for (const attribute of ["colspan","rowspan"]) {
        const value = Number(source.getAttribute(attribute));
        if (Number.isInteger(value) && value > 1 && value <= 20) output.setAttribute(attribute,String(value));
      }
    }
    if (tag === "ol") {
      const start = Number(source.getAttribute("start"));
      if (Number.isSafeInteger(start) && source.hasAttribute("start")) output.start = start;
    }
    children(source,output);
    parent.append(output);
  }
  const output = document.createElement("div");
  for (const child of template.content.childNodes) copy(child,output);
  return output;
}

export function plainNote(text) {
  const root = node("div");
  for (const line of (text ?? "").split(/\r?\n/)) {
    const p = node("p",line);
    if (!line) p.append(node("br"));
    root.append(p);
  }
  return root;
}

export function mountImages(root, images, urls) {
  const data = new Map(images.map(image => [image.id,image]));
  for (const figure of root.querySelectorAll("figure[data-note-image]")) {
    const item = data.get(figure.dataset.noteImage);
    const img = figure.querySelector("img");
    if (!item?.file || !img || img.hasAttribute("src")) continue;
    const url = URL.createObjectURL(item.file);
    urls.push(url);
    img.src = url;
  }
}

export function clearImageUrls(urls) {
  urls.splice(0).forEach(url => URL.revokeObjectURL(url));
}

export function renderNote(target, entry, urls) {
  clearImageUrls(urls);
  if (typeof entry.noteHtml === "string") {
    const clean = cleanNote(entry.noteHtml,entry.noteImages);
    target.replaceChildren(...clean.childNodes);
    mountImages(target,entry.noteImages ?? [],urls);
  } else {
    target.replaceChildren(...plainNote(entry.body).childNodes);
  }
}

export function noteText(root) {
  const blocks = new Set(["p","div","li","h2","h3","h4","pre","blockquote","tr","figure","figcaption","br","hr"]);
  function read(element) {
    if (element.nodeType === Node.TEXT_NODE) return element.data;
    if (element.nodeType !== Node.ELEMENT_NODE || element.localName === "button") return "";
    if (element.hasAttribute("data-note-diagram")) {
      const diagram = readDiagram(element.dataset.noteDiagram);
      return diagram ? diagramText(diagram) + "\n" : "";
    }
    const text = Array.from(element.childNodes,read).join("");
    if (blocks.has(element.localName)) return text + "\n";
    if (element.localName === "td" || element.localName === "th") return text + "\t";
    return text;
  }
  return read(root).trim();
}
