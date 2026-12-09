const panel = `
  <section id="note-editor" hidden aria-label="笔记正文">
    <div class="note-toolbar" aria-label="正文工具">
      <label class="note-format-label"><span class="sr-only">段落样式</span><select id="note-format">
        <option value="p">正文</option><option value="h2">一级标题</option><option value="h3">二级标题</option><option value="h4">三级标题</option><option value="blockquote">引用</option><option value="pre">代码块</option>
      </select></label>
      <div class="note-tools" aria-label="文字样式">
        <button type="button" data-note-command="bold" aria-label="加粗" title="加粗 Ctrl+B"><b>B</b></button>
        <button type="button" data-note-command="italic" aria-label="斜体" title="斜体 Ctrl+I"><i>I</i></button>
        <button type="button" data-note-command="underline" aria-label="下划线" title="下划线 Ctrl+U"><u>U</u></button>
        <button type="button" data-note-command="strikeThrough" aria-label="删除线" title="删除线"><s>S</s></button>
      </div>
      <div class="note-tools" aria-label="插入内容">
        <button type="button" data-note-command="insertUnorderedList">项目列表</button>
        <button type="button" data-note-command="insertOrderedList">编号列表</button>
        <button type="button" data-note-insert="task">待办</button>
        <button type="button" data-note-insert="table">表格</button>
        <button type="button" data-note-insert="highlight">高亮</button>
        <button type="button" data-note-insert="image">图片</button>
        <button type="button" data-note-insert="link">链接</button>
        <button type="button" data-note-insert="diagram">图示</button>
        <button type="button" data-note-insert="rule">分隔线</button>
      </div>
      <div class="note-tools" aria-label="历史记录">
        <button type="button" data-note-command="undo" title="撤销 Ctrl+Z">撤销</button>
        <button type="button" data-note-command="redo">重做</button>
      </div>
    </div>
    <div class="note-table-tools" id="note-table-tools" aria-label="表格编辑" hidden>
      <div class="note-table-buttons">
        <button type="button" class="secondary" data-table-action="select" aria-pressed="false">选区域</button>
        <button type="button" class="secondary" data-table-action="copy" disabled>复制区域</button>
        <button type="button" class="secondary" data-table-action="paste">粘贴区域</button>
        <button type="button" class="secondary" data-table-action="add-row" title="在当前单元格下方新增一行">增加一行</button>
        <button type="button" class="secondary" data-table-action="add-column" title="在当前单元格右侧新增一列">增加一列</button>
        <button type="button" class="subtle" data-table-action="delete-row">删除行</button>
        <button type="button" class="subtle" data-table-action="delete-column">删除列</button>
        <button type="button" class="subtle" data-table-action="delete-cell" title="删除当前格，同行后续内容左移">删除格</button>
        <button type="button" class="subtle" data-table-action="clear-cell">清空格</button>
      </div>
      <p class="note-table-status" role="status"></p>
    </div>
    <div id="note-content" class="note-prose note-content" contenteditable="true" role="textbox" aria-label="笔记正文" aria-multiline="true" data-placeholder="开始写笔记，或用工具栏插入内容"></div>
    <p id="note-editor-status" class="help" role="status"></p>
    <input id="note-image-file" type="file" accept="image/png,image/jpeg,image/webp,image/gif,image/avif" hidden>
  </section>
`;

const linkDialog = `
<dialog id="note-link-dialog">
<form id="note-link-form">
  <div class="dialog-header"><h2>插入链接</h2><button type="button" class="icon note-link-close" aria-label="关闭">×</button></div>
  <label>链接文字<input id="note-link-text"></label>
  <label>网页地址<input id="note-link-url" type="url" placeholder="https://" required></label>
  <div class="dialog-footer"><button type="submit" class="primary">插入链接</button></div>
  <p id="note-link-error" class="error" role="alert"></p>
</form>
</dialog>
`;

export function mountNoteEditor(container) {
  container.insertAdjacentHTML("beforeend", panel);
  if (!document.getElementById("note-link-dialog")) document.body.insertAdjacentHTML("beforeend", linkDialog);
}
