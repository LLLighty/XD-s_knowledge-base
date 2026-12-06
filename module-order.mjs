import { moveModule } from "./library-core.mjs";

export function installModuleOrdering(list, ids, save) {
  let press = null;
  let ignoreClick = false;

  function clear() {
    if (!press) return;
    clearTimeout(press.timer);
    press.row.classList.remove("sorting");
    list.classList.remove("reordering");
    for (const row of list.querySelectorAll("[data-drop]")) delete row.dataset.drop;
    const id = press.id;
    press = null;
    if (list.hasPointerCapture(id)) list.releasePointerCapture(id);
  }

  list.addEventListener("pointerdown", event => {
    if (!event.isPrimary || event.button !== 0) return;
    const row = event.target.closest("[data-module-id]");
    if (!row) return;
    clear();
    ignoreClick = false;
    // Keep vertical touch scrolling available on the module label. The grip accepts touch dragging.
    if (event.pointerType === "touch" && !event.target.closest(".module-grip")) return;
    const order = ids();
    const from = order.indexOf(row.dataset.moduleId);
    if (from === -1) return;
    press = { id:event.pointerId, x:event.clientX, y:event.clientY, row, order, from, to:from, active:false };
    const current = press;
    current.timer = setTimeout(() => {
      if (press !== current) return;
      current.active = true;
      ignoreClick = true;
      list.setPointerCapture(current.id);
      row.classList.add("sorting");
      list.classList.add("reordering");
    }, 350);
  });

  list.addEventListener("pointermove", event => {
    if (press?.id !== event.pointerId) return;
    if (!press.active) {
      if (Math.hypot(event.clientX-press.x,event.clientY-press.y) > 8) clear();
      return;
    }
    if (event.cancelable) event.preventDefault();
    const rows = [...list.querySelectorAll("[data-module-id]")];
    let target = rows[0];
    let distance = Infinity;
    for (const row of rows) {
      const box = row.getBoundingClientRect();
      const next = Math.abs(event.clientY - (box.top + box.height / 2));
      if (next < distance) { distance = next; target = row; }
      delete row.dataset.drop;
    }
    if (!target) return;
    press.to = press.order.indexOf(target.dataset.moduleId);
    if (press.to !== press.from && press.to >= 0) target.dataset.drop = press.to < press.from ? "before" : "after";
  });

  list.addEventListener("pointerup", event => {
    if (press?.id !== event.pointerId) return;
    const { active, order, from, to } = press;
    clear();
    if (active && from !== to) void save(moveModule(order,from,to));
  });
  list.addEventListener("pointercancel", clear);
  list.addEventListener("lostpointercapture", clear);
  list.addEventListener("pointerout", event => {
    if (press && !press.active && !list.contains(event.relatedTarget)) clear();
  });
  list.addEventListener("contextmenu", event => {
    if (event.target.closest(".module-grip") || press?.active) event.preventDefault();
  });
  list.addEventListener("click", event => {
    if (!ignoreClick || event.detail === 0) return;
    ignoreClick = false;
    event.preventDefault();
    event.stopPropagation();
  }, true);
  list.addEventListener("keydown", event => {
    const grip = event.target.closest(".module-grip");
    if (!grip || !["ArrowUp","ArrowDown"].includes(event.key)) return;
    event.preventDefault();
    const id = grip.closest("[data-module-id]").dataset.moduleId;
    const order = ids();
    const from = order.indexOf(id);
    const next = moveModule(order, from, from + (event.key === "ArrowUp" ? -1 : 1));
    if (next !== order) void save(next,id);
  });
}
