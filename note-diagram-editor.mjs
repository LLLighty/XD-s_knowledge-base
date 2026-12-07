import {diagramCanvas,diagramKinds,diagramLimit,diagramShapes,readDiagram} from "./note-diagram.mjs";

const markup = `
<form class="note-diagram-form">
  <div class="dialog-header">
    <h2 id="note-diagram-heading">插入图示</h2>
    <button type="button" class="icon" data-action="close" aria-label="关闭">×</button>
  </div>
  <div class="note-diagram-config">
    <label>图示类型<select name="kind">
      <option value="mind">思维导图</option><option value="tree">分支树</option><option value="flow">流程图</option>
    </select></label>
    <label>图示标题<input name="title" maxlength="80" placeholder="选填"></label>
  </div>
  <div class="note-diagram-layout">
    <div class="note-diagram-preview" aria-label="图示预览"></div>
    <div class="note-diagram-controls">
      <label>当前节点<select name="selected"></select></label>
      <label>节点文字<textarea name="label" rows="2" maxlength="72"></textarea></label>
      <label data-hierarchical>上级节点<select name="parent"></select></label>
      <label data-flow>节点类型<select name="shape">
        <option value="process">步骤</option><option value="decision">判断</option><option value="terminal">起点 / 终点</option>
      </select></label>
      <div class="note-diagram-actions">
        <button class="secondary" type="button" data-action="add">添加子节点</button>
        <button class="secondary" type="button" data-action="sibling" data-hierarchical>添加同级</button>
        <button class="secondary" type="button" data-action="remove">删除节点</button>
      </div>
      <div class="note-diagram-links" data-flow>
        <h3>从当前节点连出</h3>
        <div class="note-diagram-edge-list"></div>
        <label>连接到<select name="target"></select></label>
        <button class="secondary" type="button" data-action="edge">添加连线</button>
      </div>
    </div>
  </div>
  <div class="dialog-footer">
    <button type="button" class="subtle danger" data-action="delete" hidden>移除图示</button>
    <button type="button" class="secondary" data-action="close">取消</button>
    <button type="submit" class="primary">插入图示</button>
  </div>
</form>`;

function seed(kind) {
  if (kind === "flow") return {kind,title:"",nodes:[
    {id:"n1",label:"开始",shape:"terminal"}, {id:"n2",label:"处理步骤",shape:"process"},
    {id:"n3",label:"完成",shape:"terminal"}
  ],edges:[{from:"n1",to:"n2",label:""},{from:"n2",to:"n3",label:""}]};
  return {kind,title:"",nodes:[
    {id:"n1",label:kind === "tree" ? "根节点" : "中心主题",parent:""},
    {id:"n2",label:"分支一",parent:"n1"}, {id:"n3",label:"分支二",parent:"n1"}
  ],edges:[]};
}

export function connectDiagramEditor(origin, update) {
  const dialog = origin.createElement("dialog");
  dialog.id = "note-diagram-dialog";
  dialog.setAttribute("aria-labelledby","note-diagram-heading");
  dialog.innerHTML = markup;
  origin.body.append(dialog);
  const form = dialog.firstElementChild;
  const field = name => form.elements.namedItem(name);
  const action = name => form.querySelector(`[data-action="${name}"]`);
  const preview = form.querySelector(".note-diagram-preview");
  const edgeList = form.querySelector(".note-diagram-edge-list");
  let state, selected, original;
  let pristine, sequence;

  const current = () => state.nodes.find(node => node.id === selected);
  const root = () => state.nodes[0];
  const flow = () => state.kind === "flow";
  const title = node => node.label.trim() || "未命名节点";
  function options(control, nodes, value, placeholder = "") {
    const doc = dialog.ownerDocument;
    control.replaceChildren(...(placeholder ? [{id:"",label:placeholder},...nodes] : nodes).map(node => {
      const option = doc.createElement("option");
      option.value = node.id;
      option.textContent = title(node);
      return option;
    }));
    control.value = value;
  }

  function isWithin(node, parent) {
    const byId = new Map(state.nodes.map(item => [item.id,item]));
    for (let item = node; item; item = byId.get(item.parent)) if (item.id === parent) return true;
    return false;
  }

  function showPreview(center = false) {
    const prior = preview.firstElementChild;
    const canvas = diagramCanvas(dialog.ownerDocument,readDiagram(state),id => {
      select(id);
      preview.querySelector(`[data-diagram-node="${id}"]`)?.focus({preventScroll:true});
    },selected);
    preview.replaceChildren(canvas);
    canvas.scrollLeft = center && state.kind === "mind" ? (canvas.scrollWidth - canvas.clientWidth) / 2 : prior?.scrollLeft ?? 0;
    canvas.scrollTop = prior?.scrollTop ?? 0;
    const tile = preview.querySelector(`[data-diagram-node="${selected}"]`);
    if (center && tile) {
      const left = tile.offsetLeft;
      if (left < canvas.scrollLeft || left + tile.offsetWidth > canvas.scrollLeft + canvas.clientWidth) {
        canvas.scrollLeft = left - (canvas.clientWidth-tile.offsetWidth)/2;
      }
      const top = tile.offsetTop;
      if (top < canvas.scrollTop || top + tile.offsetHeight > canvas.scrollTop + canvas.clientHeight) {
        canvas.scrollTop = top - (canvas.clientHeight-tile.offsetHeight)/2;
      }
    }
  }

  function showEdges() {
    const doc = dialog.ownerDocument;
    const links = state.edges.filter(edge => edge.from === selected);
    edgeList.replaceChildren(...links.map(edge => {
      const row = doc.createElement("div");
      row.className = "note-diagram-edge-row";
      const label = doc.createElement("label");
      label.textContent = "→ " + title(state.nodes.find(node => node.id === edge.to));
      const input = doc.createElement("input");
      input.value = edge.label;
      input.placeholder = "连线说明（选填）";
      input.maxLength = 24;
      input.addEventListener("input",() => { edge.label = input.value; pristine = false; });
      input.addEventListener("change",() => showPreview());
      label.append(input);
      const remove = doc.createElement("button");
      remove.type = "button";
      remove.className = "subtle";
      remove.textContent = "移除";
      remove.setAttribute("aria-label","移除到 " + title(state.nodes.find(node => node.id === edge.to)) + " 的连线");
      remove.addEventListener("click",() => {
        state.edges = state.edges.filter(item => item !== edge);
        pristine = false;
        refresh();
        field("target").focus();
      });
      row.append(label,remove);
      return row;
    }));
    const targets = state.nodes.filter(node => node.id !== selected && !links.some(edge => edge.to === node.id));
    options(field("target"),targets,"","选择目标节点");
    field("target").disabled = !targets.length || state.edges.length >= 60;
    action("edge").disabled = true;
  }

  function refresh(center = false) {
    const node = current();
    const isFlow = flow();
    const isRoot = node === root();
    for (const part of form.querySelectorAll("[data-flow]")) part.hidden = !isFlow;
    for (const part of form.querySelectorAll("[data-hierarchical]")) part.hidden = isFlow;
    field("kind").value = state.kind;
    field("title").value = state.title;
    options(field("selected"),state.nodes,selected);
    field("label").value = node.label;
    field("shape").value = node.shape ?? "process";
    if (!isFlow) {
      options(field("parent"),state.nodes.filter(item => !isWithin(item,node.id)),node.parent);
      field("parent").disabled = isRoot;
    } else showEdges();
    action("add").textContent = isFlow ? "添加下一步" : "添加子节点";
    action("add").disabled = state.nodes.length >= diagramLimit;
    action("sibling").disabled = isRoot || action("add").disabled;
    action("remove").disabled = isFlow ? state.nodes.length === 1 : isRoot;
    showPreview(center);
  }

  function select(id) {
    selected = id;
    refresh(true);
  }

  function add(sibling) {
    if (state.nodes.length >= diagramLimit) return;
    const from = current();
    const id = "n" + ++sequence;
    const index = flow() ? state.nodes.indexOf(from)+1 : state.nodes.length;
    state.nodes.splice(index,0,{
      id,label:flow() ? "新步骤" : "新分支",parent:sibling ? from.parent : from.id,shape:"process"
    });
    if (flow() && state.edges.length < 60) state.edges.push({from:from.id,to:id,label:""});
    pristine = false;
    select(id);
    field("label").focus();
    field("label").select();
  }

  function remove() {
    const node = current();
    if (action("remove").disabled) return;
    if (!flow()) for (const child of state.nodes) if (child.parent === node.id) child.parent = node.parent;
    state.nodes = state.nodes.filter(item => item !== node);
    state.edges = state.edges.filter(edge => edge.from !== node.id && edge.to !== node.id);
    pristine = false;
    select(flow() ? root().id : node.parent);
  }

  field("kind").addEventListener("change",() => {
    const kind = field("kind").value;
    if (pristine) {
      state = seed(kind);
      selected = root().id;
      sequence = state.nodes.length;
    } else {
      if (!flow() && kind === "flow" && !state.edges.length) {
        state.edges = state.nodes.slice(1).map(node => ({from:node.parent,to:node.id,label:""}));
      }
      state.kind = kind;
      state = readDiagram(state);
    }
    refresh(true);
  });
  field("selected").addEventListener("change",() => select(field("selected").value));
  field("title").addEventListener("input",() => { state.title = field("title").value; pristine = false; });
  field("label").addEventListener("input",() => {
    current().label = field("label").value;
    pristine = false;
    field("selected").selectedOptions[0].textContent = title(current());
    const tile = preview.querySelector(`[data-diagram-node="${selected}"]`);
    if (tile) tile.textContent = title(current());
  });
  field("label").addEventListener("change",() => {
    if (flow()) showEdges();
  });
  field("shape").addEventListener("change",() => {
    current().shape = field("shape").value;
    pristine = false;
    showPreview();
  });
  field("parent").addEventListener("change",() => {
    current().parent = field("parent").value;
    pristine = false;
    showPreview(true);
  });
  field("target").addEventListener("change",() => {
    action("edge").disabled = !field("target").value;
  });
  action("add").addEventListener("click",() => add(false));
  action("sibling").addEventListener("click",() => add(true));
  action("remove").addEventListener("click",remove);
  action("edge").addEventListener("click",() => {
    const target = field("target").value;
    if (!target || field("target").disabled) return;
    state.edges.push({from:selected,to:target,label:""});
    pristine = false;
    refresh();
    edgeList.lastElementChild?.querySelector("input")?.focus();
  });
  for (const close of form.querySelectorAll('[data-action="close"]')) close.addEventListener("click",() => dialog.close());
  action("delete").addEventListener("click",() => {
    dialog.close();
    update(null,original);
  });
  form.addEventListener("submit",event => {
    event.preventDefault();
    const diagram = readDiagram(state);
    if (!diagram) return;
    dialog.close();
    update(diagram,original);
  });

  function open(figure) {
    const existing = readDiagram(figure?.dataset.noteDiagram);
    original = existing ? figure : null;
    state = existing ?? seed("mind");
    pristine = !existing;
    sequence = Math.max(...state.nodes.map(node => Number(node.id.slice(1))));
    selected = root().id;
    const label = existing ? "更新图示" : "插入图示";
    form.querySelector("h2").textContent = label;
    form.querySelector('[type="submit"]').textContent = label;
    action("delete").hidden = !existing;
    dialog.showModal();
    refresh(true);
    field("kind").focus();
  }

  function followDocument(doc) {
    if (dialog.ownerDocument === doc) return;
    const wasOpen = dialog.open;
    if (wasOpen) dialog.close();
    doc.body.append(dialog);
    if (wasOpen) dialog.showModal();
  }

  return {open,followDocument,close:() => { if (dialog.open) dialog.close(); }};
}
