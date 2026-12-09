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
  return offerContextActions(event,[{label,action,destructive}]);
}

export function offerContextActions(event,actions,label = "操作") {
  event.preventDefault();
  const target = event.target;
  const doc = target.ownerDocument;
  menus.get(doc)?.();
  const menu = doc.createElement("div");
  menu.className = "mark-context-menu" + (actions.every(item => item.destructive) ? "" : " context-action-menu");
  if (actions.length > 1) { menu.setAttribute("role","menu"); menu.setAttribute("aria-label",label); }
  const controls = actions.map(item => {
    const button = doc.createElement("button");
    button.type = "button";
    button.textContent = item.label;
    if (actions.length > 1) button.setAttribute("role","menuitem");
    if (item.destructive) button.setAttribute("data-destructive","");
    button.addEventListener("click",() => { dismiss(); item.action(); });
    return button;
  });
  menu.append(...controls);
  const container = target.closest("dialog") ?? doc.body;
  container.append(menu);
  const origin = {x:event.clientX || target.getBoundingClientRect().left,y:event.clientY || target.getBoundingClientRect().bottom};
  menu.style.left = Math.max(4,Math.min(origin.x,doc.documentElement.clientWidth-menu.offsetWidth-8))+"px";
  menu.style.top = Math.max(4,Math.min(origin.y,doc.documentElement.clientHeight-menu.offsetHeight-8))+"px";
  const outside = event => { if (!menu.contains(event.target)) dismiss(); };
  const keyboard = event => {
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      dismiss(true);
      return;
    }
    if (!menu.contains(doc.activeElement)) return;
    if (event.key === "Tab") { dismiss(); return; }
    const current = controls.indexOf(doc.activeElement);
    const last = controls.length-1;
    const next = {ArrowDown:(current+1)%controls.length,ArrowUp:(current+last)%controls.length,Home:0,End:last}[event.key];
    if (next === undefined) return;
    event.preventDefault();
    controls[next].focus();
  };
  function dismiss(refocus = false) {
    if (!menu.isConnected) return;
    const focused = menu.contains(doc.activeElement);
    menu.remove();
    doc.removeEventListener("pointerdown",outside,true);
    doc.removeEventListener("keydown",keyboard,true);
    container.removeEventListener("close",dismiss);
    menus.delete(doc);
    if (refocus && focused && target.isConnected) {
      (target.closest("[contenteditable=true]") ?? target).focus?.({preventScroll:true});
    }
  }
  doc.addEventListener("pointerdown",outside,true);
  doc.addEventListener("keydown",keyboard,true);
  container.addEventListener("close",dismiss,{once:true});
  menus.set(doc,dismiss);
  controls[0].focus({preventScroll:true});
  return dismiss;
}
