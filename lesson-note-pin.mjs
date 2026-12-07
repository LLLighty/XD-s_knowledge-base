export function connectNotePin({
  panel, button, placeholder, returnButton, status, linkDialog, onMove,
  windowTitle = "雪間日本語 · 本课笔记",
  windowClass = "floating-lesson-note",
  windowSize = {width:420,height:590},
  canPin = () => true
}) {
  const origin = panel.ownerDocument;
  const sourceWindow = origin.defaultView;
  let floating = null;
  let opening = false;

  const supported = () => typeof sourceWindow.documentPictureInPicture?.requestWindow === "function";
  if (!supported()) button.title = "置顶需要支持文档画中画的桌面浏览器";

  function render(pinned) {
    const label = pinned ? "取消置顶，收回笔记" : "置顶笔记";
    button.setAttribute("aria-label",label);
    button.setAttribute("aria-pressed",String(pinned));
    button.title = label;
    placeholder.hidden = !pinned;
  }

  function restore(target) {
    if (floating !== target) return;
    floating = null;
    if (linkDialog.open) linkDialog.close();
    placeholder.before(panel);
    origin.body.append(linkDialog);
    render(false);
    onMove(false);
  }

  function close() {
    const target = floating;
    if (!target) return;
    restore(target);
    target.close();
  }

  async function toggle() {
    status.textContent = "";
    if (opening) return;
    if (floating) { close(); return; }
    if (!canPin()) return;
    if (!supported()) {
      status.textContent = "当前浏览器无法将笔记置顶。请在桌面版 Chrome 或 Edge 的独立标签页打开。";
      return;
    }
    opening = true;
    button.disabled = true;
    try {
      const target = await sourceWindow.documentPictureInPicture.requestWindow(windowSize);
      if (!canPin()) { target.close(); return; }
      floating = target;
      target.addEventListener("pagehide",() => restore(target),{once:true});
      const doc = target.document;
      doc.title = windowTitle;
      doc.documentElement.lang = origin.documentElement.lang || "zh-CN";
      for (const stylesheet of origin.querySelectorAll('link[rel="stylesheet"], style')) {
        const clone = stylesheet.cloneNode(true);
        if (stylesheet.localName === "link") clone.href = stylesheet.href;
        doc.head.append(clone);
      }
      doc.body.classList.add(windowClass);
      doc.body.append(panel,linkDialog);
      render(true);
      onMove(true);
    } catch {
      close();
      status.textContent = "无法开启置顶小窗。请在桌面版 Chrome 或 Edge 的独立标签页重试。";
    } finally {
      opening = false;
      button.disabled = false;
    }
  }

  button.addEventListener("click",() => void toggle());
  returnButton.addEventListener("click",close);
  return { close, isPinned:() => Boolean(floating) };
}
