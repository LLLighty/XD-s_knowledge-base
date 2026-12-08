export const highlightInk = "#ffe778";

export function isTextHighlight(element) {
  return element?.localName === "mark" ||
    (element?.localName === "span" && element.style.backgroundColor === "rgb(255, 231, 120)");
}

const menus = new WeakMap();

export function offerMarkRemoval(event, remove, label = "删除标记") {
  offerContextAction(event,label,remove,true);
}

export function offerContextAction(event, label, action, destructive = false) {
  event.preventDefault();
  const target = event.target;
  const doc = target.ownerDocument;
  menus.get(doc)?.();
  const menu = doc.createElement("div");
  menu.className = "mark-context-menu" + (destructive ? "" : " context-action-menu");
  const control = doc.createElement("button");
  control.type = "button";
  control.textContent = label;
  menu.append(control);
  const container = target.closest("dialog") ?? doc.body;
  container.append(menu);
  const origin = {x:event.clientX || target.getBoundingClientRect().left,y:event.clientY || target.getBoundingClientRect().bottom};
  menu.style.left = Math.max(4,Math.min(origin.x,doc.documentElement.clientWidth-menu.offsetWidth-8))+"px";
  menu.style.top = Math.max(4,Math.min(origin.y,doc.documentElement.clientHeight-menu.offsetHeight-8))+"px";
  const outside = event => { if (!menu.contains(event.target)) dismiss(); };
  const keyboard = event => {
    if (event.key !== "Escape") return;
    event.preventDefault();
    event.stopPropagation();
    dismiss(true);
  };
  function dismiss(refocus = false) {
    const focused = menu.contains(doc.activeElement);
    menu.remove();
    doc.removeEventListener("pointerdown",outside,true);
    doc.removeEventListener("keydown",keyboard,true);
    container.removeEventListener("close",dismiss);
    menus.delete(doc);
    if (refocus && focused && target.isConnected && typeof target.focus === "function") target.focus({preventScroll:true});
  }
  control.addEventListener("click",() => { dismiss(); action(); });
  doc.addEventListener("pointerdown",outside,true);
  doc.addEventListener("keydown",keyboard,true);
  container.addEventListener("close",dismiss,{once:true});
  menus.set(doc,dismiss);
  control.focus({preventScroll:true});
}
