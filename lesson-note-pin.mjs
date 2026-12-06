export function connectNotePin({ panel, button, placeholder, returnButton, status, linkDialog, onMove }) {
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
    if (!supported()) {
      status.textContent = "当前浏览器无法将笔记置顶。请在桌面版 Chrome 或 Edge 的独立标签页打开。";
      return;
    }
    opening = true;
    button.disabled = true;
    try {
      const target = await sourceWindow.documentPictureInPicture.requestWindow({width:420,height:590});
      floating = target;
      target.addEventListener("pagehide",() => restore(target),{once:true});
      const doc = target.document;
      doc.title = "雪間日本語 · 本课笔记";
      doc.documentElement.lang = origin.documentElement.lang || "zh-CN";
      for (const stylesheet of origin.querySelectorAll('link[rel="stylesheet"], style')) {
        const clone = stylesheet.cloneNode(true);
        if (stylesheet.localName === "link") clone.href = stylesheet.href;
        doc.head.append(clone);
      }
      doc.body.classList.add("floating-lesson-note");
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
  return { isPinned:() => Boolean(floating) };
}
