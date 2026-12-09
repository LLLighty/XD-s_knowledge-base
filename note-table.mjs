import { offerContextActions } from "./mark-menu.mjs?v=table-context-1";

function layout(table) {
  const rows = Array.from(table.rows);
  const grid = rows.map(() => []);
  const cells = new Map();
  for (const [r,row] of rows.entries()) {
    let c = 0;
    for (const cell of row.cells) {
      const remaining = row.parentElement.rows.length - row.sectionRowIndex;
      const h = Math.min(cell.rowSpan || remaining,remaining);
      const w = cell.colSpan;
      while (Array.from({length:w},(_,offset) => grid[r][c+offset]).some(Boolean)) c++;
      const box = {cell,r,c,h,w};
      cells.set(cell,box);
      for (let y=r;y<r+h;y++) for (let x=c;x<c+w;x++) grid[y][x] = box;
      c += w;
    }
  }
  return {rows,grid,cells,width:Math.max(0,...grid.map(row => row.length))};
}

function blank(row, before = null) {
  const cell = row.ownerDocument.createElement(row.parentElement.localName === "thead" ? "th" : "td");
  cell.append(row.ownerDocument.createElement("br"));
  row.insertBefore(cell,before);
  return cell;
}

function boundary(grid, row, col) {
  return grid[row]?.slice(col).find(box => box && box.r === row && box.c >= col)?.cell ?? null;
}

function textTable(text) {
  const rows = [[]];
  let value = "";
  let quoted = false;
  for (let i=0;i<text.length;i++) {
    const p = text[i];
    if (p === '"' && quoted && text[i+1] === '"') { value += '"'; i++; }
    else if (p === '"' && (!value || quoted)) quoted = !quoted;
    else if (!quoted && p === "\t") { rows.at(-1).push(value); value = ""; }
    else if (!quoted && (p === "\n" || p === "\r")) {
      rows.at(-1).push(value);
      rows.push([]);
      value = "";
      if (p === "\r" && text[i+1] === "\n") i++;
    } else value += p;
  }
  if (value || rows.at(-1).length || rows.length === 1) rows.at(-1).push(value);
  if (!rows.at(-1).length) rows.pop();
  return rows;
}

function quote(text) {
  return /["\r\n\t]/.test(text) ? '"' + text.replaceAll('"','""') + '"' : text;
}

export function connectNoteTable({root,tools,changed,report,clean,afterPaste,extraContextActions}) {
  let active = null;
  let anchor = null;
  let end = null;
  let press;
  let suppressClick = false;
  let extendOnClick = false;
  let clipboard = null;
  let closeMenu;
  const action = name => tools.querySelector('[data-table-action="'+name+'"]');
  const hint = tools.querySelector(".note-table-status");
  const getCell = target => {
    const cell = target?.closest?.("td,th");
    return cell && root.contains(cell) ? cell : null;
  };
  const tableOf = cell => cell?.closest("table");
  const doc = () => root.ownerDocument;

  function setCaret(cell) {
    if (!cell) return;
    const range = doc().createRange();
    range.selectNodeContents(cell);
    range.collapse(true);
    root.focus({preventScroll:true});
    doc().getSelection().removeAllRanges();
    doc().getSelection().addRange(range);
  }

  function bounds(model) {
    const a = model.cells.get(anchor);
    const b = model.cells.get(end);
    if (!a || !b) return null;
    const rect = {top:Math.min(a.r,b.r),left:Math.min(a.c,b.c),bottom:Math.max(a.r+a.h,b.r+b.h),right:Math.max(a.c+a.w,b.c+b.w)};
    let extended;
    do {
      extended = false;
      for (const box of model.cells.values()) {
        if (box.r >= rect.bottom || box.c >= rect.right || box.r+box.h <= rect.top || box.c+box.w <= rect.left) continue;
        if (box.r < rect.top || box.c < rect.left || box.r+box.h > rect.bottom || box.c+box.w > rect.right) {
          rect.top = Math.min(rect.top,box.r);
          rect.left = Math.min(rect.left,box.c);
          rect.bottom = Math.max(rect.bottom,box.r+box.h);
          rect.right = Math.max(rect.right,box.c+box.w);
          extended = true;
        }
      }
    } while (extended);
    return rect;
  }

  function paint() {
    for (const cell of root.querySelectorAll("[data-table-selected]")) cell.removeAttribute("data-table-selected");
    if (!root.contains(active)) active = null;
    const table = tableOf(active);
    if (!press?.dragging && !press?.held) tools.hidden = !table;
    if (!table) return;
    const model = layout(table);
    const rect = bounds(model);
    action("select").setAttribute("aria-pressed",String(Boolean(rect)));
    action("copy").disabled = !rect;
    action("paste").disabled = false;
    if (!rect) {
      hint.textContent = "双击选中文字 · 从格内拖动选区域";
      return;
    }
    for (let r=rect.top;r<rect.bottom;r++) for (let c=rect.left;c<rect.right;c++) {
      model.grid[r]?.[c]?.cell.setAttribute("data-table-selected","");
    }
    hint.textContent = "已选 " + (rect.bottom-rect.top) + " 行 × " + (rect.right-rect.left) + " 列 · Delete 清空" + (extendOnClick ? " · 点击另一角调整范围" : "");
  }

  function keep(cell) {
    if (press) return;
    if (active === cell || (anchor && (!cell || tableOf(anchor) === tableOf(cell)))) return;
    if (anchor && tableOf(anchor) !== tableOf(cell)) anchor = end = null;
    active = cell;
    paint();
  }

  function reset() {
    endPress();
    dismissMenu();
    suppressClick = false;
    active = anchor = end = null;
    extendOnClick = false;
    paint();
  }

  function select(cell,clickToExtend = true) {
    active = anchor = end = cell;
    extendOnClick = clickToExtend;
    doc().getSelection()?.removeAllRanges();
    paint();
  }

  function finish(table,row,col) {
    const model = table.isConnected ? layout(table) : null;
    if (model && model.width) {
      const line = model.grid[Math.min(row,model.rows.length-1)];
      active = (line?.[Math.min(col,line.length-1)] ?? line?.find(Boolean))?.cell ?? null;
    } else {
      const p = doc().createElement("p");
      p.append(doc().createElement("br"));
      table.replaceWith(p);
      active = null;
      setCaret(p);
    }
    anchor = end = null;
    if (active) setCaret(active);
    paint();
    changed();
  }

  function clearCell(cell) {
    cell.replaceChildren(doc().createElement("br"));
  }

  function clearSelection() {
    const table = tableOf(active);
    if (!table) return false;
    const model = layout(table);
    const rect = bounds(model);
    if (!rect) return false;
    const cells = new Set();
    for (let r=rect.top;r<rect.bottom;r++) for (let c=rect.left;c<rect.right;c++) {
      const box = model.grid[r]?.[c];
      if (box) cells.add(box.cell);
    }
    for (const cell of cells) clearCell(cell);
    setCaret(active);
    changed();
    report("已清空 " + cells.size + " 个单元格。");
    return true;
  }

  function structural(name) {
    const table = tableOf(active);
    if (!table) return;
    const model = layout(table);
    const box = model.cells.get(active);
    if (!box) return;
    const {r,c,cell} = box;
    if (name === "add-row") {
      const after = r+box.h;
      const row = cell.parentElement;
      const newRow = row.parentElement.insertRow(row.sectionRowIndex+box.h);
      const crossing = Array.from(model.cells.values()).filter(item => item.r < after && item.r+item.h > after);
      for (const item of crossing) item.cell.rowSpan = item.h+1;
      for (let x=0;x<model.width;x++) if (!crossing.some(item => x >= item.c && x < item.c+item.w)) blank(newRow);
    } else if (name === "add-column") {
      const after = c+box.w;
      const extended = new Set();
      for (const [y,row] of model.rows.entries()) {
        const previous = model.grid[y][after-1];
        if (previous && previous.c+previous.w > after) {
          if (!extended.has(previous)) previous.cell.colSpan = previous.w+1;
          extended.add(previous);
        } else blank(row,boundary(model.grid,y,after));
      }
    } else if (name === "delete-row") {
      for (const item of model.cells.values()) {
        if (item.r > r || item.r+item.h <= r || item.h < 2) continue;
        if (item.r === r) model.rows[r+1].insertBefore(item.cell,boundary(model.grid,r+1,item.c));
        item.cell.rowSpan = item.h-1;
      }
      model.rows[r].remove();
    } else if (name === "delete-column") {
      for (const item of model.cells.values()) {
        if (item.c > c || item.c+item.w <= c) continue;
        if (item.w > 1) item.cell.colSpan = item.w-1;
        else item.cell.remove();
      }
    } else if (name === "delete-cell") {
      const safe = model.grid[r].every(item => !item || item.r === r && item.h === 1 && item.w === 1);
      if (!safe) {
        report("这行含有合并单元格，可用「清空格」保留表格结构。");
        return;
      }
      const row = cell.parentElement;
      cell.remove();
      blank(row);
    } else {
      clearCell(cell);
    }
    finish(table,r,c);
  }

  function copiedBlock() {
    const table = tableOf(active);
    if (!table) return null;
    const model = layout(table);
    const rect = bounds(model);
    if (!rect) return null;
    const html = doc().createElement("table");
    const plain = [];
    for (let r=rect.top;r<rect.bottom;r++) {
      const row = html.insertRow();
      const values = [];
      for (let c=rect.left;c<rect.right;c++) {
        const box = model.grid[r]?.[c];
        const origin = box?.r === r && box.c === c;
        values.push(quote(origin ? box.cell.innerText : ""));
        if (box && !origin) continue;
        const cell = doc().createElement(box?.cell.localName ?? "td");
        if (origin) {
          cell.rowSpan = box.h;
          cell.colSpan = box.w;
          cell.append(...Array.from(box.cell.childNodes,node => node.cloneNode(true)));
        }
        row.append(cell);
      }
      plain.push(values.join("\t"));
    }
    return {html:html.outerHTML,text:plain.join("\n")};
  }

  function copy(event) {
    const data = copiedBlock();
    if (!data || !event.clipboardData) return;
    event.preventDefault();
    event.clipboardData.setData("text/plain",data.text);
    event.clipboardData.setData("text/html",data.html);
    clipboard = data;
    report("已复制所选表格区域。");
  }

  async function copyButton() {
    const data = copiedBlock();
    if (!data) return;
    clipboard = data;
    try {
      const win = doc().defaultView;
      await win.navigator.clipboard.write([new win.ClipboardItem({
        "text/plain":new Blob([data.text],{type:"text/plain"}),
        "text/html":new Blob([data.html],{type:"text/html"})
      })]);
      report("已复制所选表格区域。");
    } catch {
      report("已复制到笔记剪贴板，可点「粘贴区域」继续编辑。");
    }
  }

  function readBlock(data, explicit) {
    const html = data.html ? clean(data.html) : null;
    const table = html?.querySelector("table");
    if (table) {
      const model = layout(table);
      return model.rows.map((_,r) => Array.from({length:model.width},(_,c) => {
        const box = model.grid[r][c];
        return box?.r === r && box.c === c ? {html:box.cell.innerHTML} : {text:""};
      }));
    }
    if (!data.text || (!explicit && !data.text.includes("\t"))) return null;
    return textTable(data.text).map(row => row.map(text => ({text})));
  }

  function pasteBlock(data, explicit = false) {
    const table = tableOf(active);
    if (!table) return false;
    const incoming = readBlock(data,explicit);
    if (!incoming?.length) return false;
    const width = Math.max(...incoming.map(row => row.length));
    let model = layout(table);
    const rect = bounds(model);
    const start = model.cells.get(active);
    const r = rect?.top ?? start?.r, c = rect?.left ?? start?.c;
    if (r === undefined || c === undefined || width < 1) return false;
    for (let y=r;y<r+incoming.length;y++) for (let x=c;x<c+width;x++) {
      const cell = model.grid[y]?.[x];
      if (cell && (cell.w > 1 || cell.h > 1)) {
        report("粘贴区域包含合并单元格，请选择其他起始格。");
        return true;
      }
    }
    while (table.rows.length < r+incoming.length) table.insertRow();
    model = layout(table);
    for (const [y,row] of model.rows.entries()) {
      for (let x=0;x<Math.max(model.width,c+width);x++) {
        if (!model.grid[y][x]) blank(row,boundary(model.grid,y,x));
      }
    }
    model = layout(table);
    for (const [dy,line] of incoming.entries()) for (let dx=0;dx<width;dx++) {
      const cell = model.grid[r+dy][c+dx].cell;
      const value = line[dx];
      if (value?.html !== undefined) cell.innerHTML = value.html;
      else {
        const lines = (value?.text ?? "").split(/\r\n|\r|\n/);
        cell.replaceChildren();
        for (const [index,line] of lines.entries()) {
          if (index) cell.append(doc().createElement("br"));
          if (line) cell.append(doc().createTextNode(line));
        }
      }
      if (!cell.childNodes.length) cell.append(doc().createElement("br"));
    }
    finish(table,r,c);
    afterPaste();
    report("已粘贴 " + incoming.length + " 行 × " + width + " 列。");
    return true;
  }

  async function pasteButton() {
    // Keep a local copy for browsers that do not grant programmatic clipboard access.
    const target = active;
    const destination = anchor;
    let data;
    try {
      const items = await doc().defaultView.navigator.clipboard.read();
      for (const item of items) {
        const html = item.types.includes("text/html") ? await (await item.getType("text/html")).text() : "";
        const text = item.types.includes("text/plain") ? await (await item.getType("text/plain")).text() : "";
        if (html || text) { data = {html,text}; break; }
      }
    } catch { data = clipboard; }
    if (target !== active || destination !== anchor || !root.contains(target)) return;
    if (!data || !pasteBlock(data,true)) report("请选中起始单元格，再按 Ctrl+V 粘贴表格区域。");
  }

  tools.addEventListener("mousedown",event => { if (event.target.closest("button")) event.preventDefault(); });
  function runAction(name) {
    if (!name || !active) return;
    if (name === "select") {
      if (anchor) { anchor = end = null; setCaret(active); paint(); }
      else select(active);
    } else if (name === "copy") {
      if (!anchor) select(active);
      void copyButton();
    }
    else if (name === "paste") void pasteButton();
    else structural(name);
  }
  tools.addEventListener("click",event => runAction(event.target.closest("button")?.dataset.tableAction));
  function endPress(event) {
    if (!press || (event && event.pointerId !== press.id)) return;
    clearTimeout(press.timer);
    const {dragging,held} = press;
    press = undefined;
    root.classList.remove("note-table-dragging");
    if (event?.type === "pointerup" && (dragging || held)) setCaret(active);
    if (dragging || held) paint();
  }

  root.addEventListener("pointerdown",event => {
    const cell = getCell(event.target);
    if (!event.isPrimary || event.button !== 0) return;
    endPress();
    suppressClick = false;
    if (!cell) return;
    const state = {id:event.pointerId,x:event.clientX,y:event.clientY,cell,held:false,dragging:false};
    if (event.pointerType === "touch") state.timer = setTimeout(() => {
      state.held = true;
      suppressClick = true;
      select(cell);
    },450);
    press = state;
  });
  root.addEventListener("pointermove",event => {
    if (press?.id !== event.pointerId) return;
    if (!press.dragging && Math.hypot(event.clientX-press.x,event.clientY-press.y)<=8) return;
    clearTimeout(press.timer);
    if (!press.held && event.pointerType === "touch") return;
    const cell = getCell(doc().elementFromPoint(event.clientX,event.clientY));
    if (!cell || tableOf(cell) !== tableOf(press.cell)) return;
    if (!press.held && cell === press.cell) {
      if (anchor) { anchor = end = null; paint(); }
      press.dragging = false;
      suppressClick = false;
      root.classList.remove("note-table-dragging");
      return;
    }
    if (!press.dragging) {
      press.dragging = true;
      suppressClick = true;
      root.classList.add("note-table-dragging");
      active = anchor = press.cell;
      extendOnClick = false;
    }
    if (cell !== end) { end = cell; paint(); }
  });
  for (const event of ["pointerup","pointercancel","pointerleave"]) root.addEventListener(event,endPress);

  function dismissMenu() {
    closeMenu?.();
    closeMenu = undefined;
  }

  function selectedText(cell) {
    const selection = doc().getSelection();
    if (!selection?.rangeCount || selection.isCollapsed) return null;
    const range = selection.getRangeAt(0);
    return cell.contains(range.commonAncestorContainer) ? range.cloneRange() : null;
  }

  function deleteSelectedText(cell,range) {
    if (!root.contains(cell) || range.collapsed || !cell.contains(range.commonAncestorContainer)) return;
    root.focus({preventScroll:true});
    const selection = doc().getSelection();
    selection.removeAllRanges();
    selection.addRange(range);
    if (!doc().execCommand("delete")) {
      range.deleteContents();
      changed();
    }
  }

  root.addEventListener("contextmenu",event => {
    const cell = getCell(event.target);
    if (!cell) return;
    if (press?.held) { event.preventDefault(); return; }
    dismissMenu();
    if (!cell.hasAttribute("data-table-selected")) anchor = end = null;
    active = cell;
    paint();
    const actions = Array.from(tools.querySelectorAll("[data-table-action]"),button => ({
      label:button.textContent,
      destructive:button.dataset.tableAction.startsWith("delete-") || button.dataset.tableAction === "clear-cell",
      action:() => runAction(button.dataset.tableAction)
    }));
    if (anchor) actions.unshift({label:"清空选中单元格",destructive:true,action:clearSelection});
    else {
      const range = selectedText(cell);
      if (range) actions.unshift({label:"删除选中文字",destructive:true,action:() => deleteSelectedText(cell,range)});
    }
    closeMenu = offerContextActions(event,[...actions,...extraContextActions(event.target)],"编辑表格");
  });
  root.addEventListener("click",event => {
    const cell = getCell(event.target);
    if (suppressClick) {
      suppressClick = false;
      event.preventDefault();
      return;
    }
    if (anchor && extendOnClick && event.detail < 2 && cell && tableOf(cell) === tableOf(anchor)) {
      event.preventDefault();
      doc().getSelection()?.removeAllRanges();
      end = cell;
      paint();
    } else if (anchor) {
      anchor = end = null;
      active = cell;
      paint();
    } else keep(cell);
  });
  root.addEventListener("keydown",event => {
    if (!anchor || event.isComposing) return;
    if (event.key === "Delete" && !event.ctrlKey && !event.metaKey && !event.altKey && !event.shiftKey && clearSelection()) {
      event.preventDefault();
      return;
    }
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "c") {
      event.preventDefault();
      void copyButton();
      return;
    }
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      anchor = end = null;
      setCaret(active);
      paint();
      return;
    }
    const steps = {ArrowUp:[-1,0],ArrowDown:[1,0],ArrowLeft:[0,-1],ArrowRight:[0,1]};
    if (!event.shiftKey || !steps[event.key]) return;
    const model = layout(tableOf(anchor));
    const box = model.cells.get(end);
    if (!box) return;
    const [dy,dx] = steps[event.key];
    const next = model.grid[box.r + (dy > 0 ? box.h : dy)]?.[box.c+(dx > 0 ? box.w : dx)]?.cell;
    if (next) { event.preventDefault(); end = next; paint(); }
  });
  root.addEventListener("copy",copy);

  return {keep,reset,dismissMenu,hasSelection:() => Boolean(anchor),
    paste(event) {
      const clip = event.clipboardData;
      return Boolean(clip && pasteBlock({html:clip.getData("text/html"),text:clip.getData("text/plain")},Boolean(anchor)));
    }};
}
