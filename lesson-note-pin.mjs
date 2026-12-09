const fallbackStyles = `
:where(:root){color-scheme:light;--ink:#20332b;--muted:#56685d;--line:#d9e3da}
:where(body){box-sizing:border-box;margin:0;padding:12px;background:#f8fbf8;color:var(--ink);font:16px/1.55 system-ui,"Microsoft YaHei",sans-serif}
:where([hidden]){display:none!important}
:where(.dialog-header,.lesson-notes-title,.note-toolbar,.note-tools,.entry-header-actions,.dialog-footer){display:flex;align-items:center;flex-wrap:wrap;gap:7px}
:where(.dialog-header,.lesson-notes-title){justify-content:space-between}
:where(label){display:block;margin-top:8px}
:where(input:not([type=checkbox],[type=radio]),select,textarea){box-sizing:border-box;display:block;width:100%;max-width:100%}
:where(.note-content){overflow:auto;overflow-wrap:anywhere;min-height:170px;padding:12px;border:1px solid var(--line);background:#fff}
:where(.note-prose figure){margin:12px 0}
:where(.note-prose img){display:block;max-width:100%;max-height:62vh;object-fit:contain;margin:auto}
:where(.note-diagram-scroll){overflow:auto;max-width:100%}
`;

function copyStyles(origin, target) {
  const styles = target.createDocumentFragment();
  let needsFallback = false;
  for (const source of origin.querySelectorAll('link[rel="stylesheet"], style')) {
    if (source.disabled || source.sheet?.disabled) continue;
    let css = "";
    try {
      css = Array.from(source.sheet?.cssRules ?? [],rule => rule.cssText).join("\n");
    } catch {
      // A cross-origin stylesheet can still be loaded as a link.
    }
    if (source.localName === "link" && css && !/url\s*\(|@import\b/i.test(css)) {
      // Reuse parsed rules so the floating document does not need to request these files again.
      const style = target.createElement("style");
      style.media = source.media;
      style.textContent = css;
      styles.append(style);
    } else {
      const clone = source.cloneNode(true);
      if (source.localName === "link") {
        clone.href = source.href;
        needsFallback = true;
      }
      styles.append(clone);
    }
  }
  if (needsFallback || !styles.childNodes.length) {
    const fallback = target.createElement("style");
    fallback.textContent = fallbackStyles;
    styles.prepend(fallback);
  }
  target.head.append(styles);
}

export function connectNotePin({
  panel, button, placeholder, returnButton, status, linkDialog, onMove,
  beforeMove = () => {},
  itemName = "笔记",
  windowTitle = "雪間日本語 · 本课笔记",
  windowClass = "floating-lesson-note",
  windowSize = {width:420,height:590},
  canPin = () => true
}) {
  const origin = panel.ownerDocument;
  const sourceWindow = origin.defaultView;
  const parent = panel.parentNode;
  const anchor = panel.nextSibling;
  let floating = null;
  let opening = false;

  const supported = () => typeof sourceWindow.documentPictureInPicture?.requestWindow === "function";
  if (!supported()) button.title = "置顶需要支持文档画中画的桌面浏览器";

  function render(pinned) {
    const label = (pinned ? "取消置顶，收回" : "置顶") + itemName;
    button.setAttribute("aria-label",label);
    button.setAttribute("aria-pressed",String(pinned));
    button.title = label;
    if (placeholder) placeholder.hidden = !pinned;
  }

  function restore(target) {
    if (floating !== target) return;
    floating = null;
    if (panel.ownerDocument !== origin) beforeMove();
    if (linkDialog?.open) linkDialog.close();
    if (placeholder) placeholder.before(panel);
    else parent.insertBefore(panel,anchor);
    if (linkDialog) origin.body.append(linkDialog);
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
      status.textContent = "当前浏览器无法将" + itemName + "置顶。请在桌面版 Chrome 或 Edge 的独立标签页打开。";
      return;
    }
    opening = true;
    button.disabled = true;
    try {
      const size = typeof windowSize === "function" ? windowSize() : windowSize;
      const target = await sourceWindow.documentPictureInPicture.requestWindow(size);
      if (!canPin()) { target.close(); return; }
      floating = target;
      target.addEventListener("pagehide",() => restore(target),{once:true});
      const doc = target.document;
      doc.title = windowTitle;
      doc.documentElement.lang = origin.documentElement.lang || "zh-CN";
      copyStyles(origin,doc);
      doc.body.classList.add(windowClass);
      beforeMove();
      doc.body.append(panel);
      if (linkDialog) doc.body.append(linkDialog);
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
  returnButton?.addEventListener("click",close);
  return { close, isPinned:() => Boolean(floating) };
}
