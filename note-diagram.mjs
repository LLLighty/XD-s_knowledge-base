export const diagramKinds = { mind:"思维导图", tree:"分支树", flow:"流程图" };
export const diagramShapes = { process:"步骤", decision:"判断", terminal:"起点 / 终点" };
export const diagramLimit = 32;
const edgeLimit = 60;
const namespace = "http://www.w3.org/2000/svg";

const text = (value, size) => typeof value === "string" ? value.replace(/\s+/g," ").trim().slice(0,size) : "";
const known = (dictionary, value) => Object.hasOwn(dictionary, value);

export function readDiagram(source) {
  try {
    const data = typeof source === "string" && source.length <= 30000 ? JSON.parse(source) : source;
    if (!data || !known(diagramKinds,data.kind) || !Array.isArray(data.nodes)) return null;
    const nodes = [];
    const ids = new Set();
    for (const item of data.nodes.slice(0,diagramLimit)) {
      if (typeof item?.id !== "string" || !/^n[1-9]\d{0,6}$/.test(item.id) || ids.has(item.id)) continue;
      ids.add(item.id);
      nodes.push({id:item.id,label:text(item.label,72) || "未命名节点",parent:item.parent,
        shape:known(diagramShapes,item.shape) ? item.shape : "process"});
    }
    if (!nodes.length) return null;
    const byId = new Map(nodes.map(node => [node.id,node]));
    const root = nodes[0];
    root.parent = "";
    for (const node of nodes.slice(1)) {
      let ancestor = node.parent;
      const visited = new Set([node.id]);
      while (ancestor && ancestor !== root.id && !visited.has(ancestor)) {
        visited.add(ancestor);
        ancestor = byId.get(ancestor)?.parent;
      }
      if (ancestor !== root.id) node.parent = root.id;
    }
    const edges = [];
    const seen = new Set();
    for (const item of (Array.isArray(data.edges) ? data.edges : []).slice(0,edgeLimit)) {
      if (!ids.has(item?.from) || !ids.has(item?.to) || item.from === item.to) continue;
      const key = item.from + ":" + item.to;
      if (seen.has(key)) continue;
      seen.add(key);
      edges.push({from:item.from,to:item.to,label:text(item.label,24)});
    }
    return {kind:data.kind,title:text(data.title,80),nodes,edges};
  } catch {
    return null;
  }
}

export function diagramText(diagram) {
  return [diagram.title,...diagram.nodes.map(node => node.label),
    ...(diagram.kind === "flow" ? diagram.edges.map(edge => edge.label) : [])].filter(Boolean).join("\n");
}

function element(doc, tag, className, value) {
  const item = doc.createElement(tag);
  if (className) item.className = className;
  if (value) item.textContent = value;
  return item;
}

const boxWidth = 152;
const boxHeight = 60;
const gap = 24;

function hierarchy(diagram, horizontal) {
  const nodes = diagram.nodes;
  const children = new Map(nodes.map(node => [node.id,[]]));
  for (const node of nodes.slice(1)) children.get(node.parent).push(node);
  const boxes = new Map();
  const links = [];
  const cross = horizontal ? boxHeight + gap : boxWidth + gap;
  const along = horizontal ? boxWidth + 72 : boxHeight + 48;
  let slots = 0;

  function place(node, depth, side) {
    const branches = children.get(node.id);
    const centers = branches.map(child => place(child, depth+1, side));
    const center = centers.length ? (centers[0] + centers.at(-1)) / 2 : slots++ * cross;
    boxes.set(node.id, horizontal ? {x:depth * along * side,y:center} : {x:center,y:depth * along});
    for (const child of branches) links.push({from:node.id,to:child.id,direction:side});
    return center;
  }

  const root = nodes[0];
  if (horizontal) {
    const branches = children.get(root.id);
    let height = 0;
    for (const side of [1,-1]) {
      slots = 0;
      const group = branches.filter((_,index) => (index % 2 === 0 ? 1 : -1) === side);
      for (const child of group) {
        place(child,1,side);
        links.push({from:root.id,to:child.id,direction:side});
      }
      height = Math.max(height, (slots-1) * cross);
    }
    boxes.set(root.id,{x:0,y:height/2});
  } else {
    place(root,0,1);
  }

  const minX = Math.min(...Array.from(boxes.values(), box => box.x));
  const minY = Math.min(...Array.from(boxes.values(), box => box.y));
  for (const box of boxes.values()) {
    box.x += gap - minX;
    box.y += gap - minY;
  }

  return {boxes,links:links.map(link => {
    const from = boxes.get(link.from);
    const to = boxes.get(link.to);
    if (horizontal) {
      const right = link.direction > 0;
      const x1 = from.x + (right ? boxWidth : 0);
      const x2 = to.x + (right ? 0 : boxWidth);
      const y1 = from.y + boxHeight/2;
      const y2 = to.y + boxHeight/2;
      const mid = (x1+x2)/2;
      return {path:`M ${x1} ${y1} C ${mid} ${y1}, ${mid} ${y2}, ${x2} ${y2}`};
    }
    const x1 = from.x + boxWidth/2;
    const x2 = to.x + boxWidth/2;
    const y1 = from.y + boxHeight;
    const y2 = to.y;
    const mid = (y1+y2)/2;
    return {path:`M ${x1} ${y1} V ${mid} H ${x2} V ${y2}`};
  })};
}

function flowLayout(diagram) {
  const boxes = new Map(diagram.nodes.map((node,index) =>
    [node.id,{x:gap,y:gap + index * (boxHeight + 52),index}]));
  const lanes = [];
  const links = diagram.edges.map(edge => {
    const from = boxes.get(edge.from);
    const to = boxes.get(edge.to);
    const center = from.x + boxWidth/2;
    if (to.index === from.index + 1) {
      return {path:`M ${center} ${from.y+boxHeight} V ${to.y-4}`,
        label:edge.label,x:center+12,y:(from.y+boxHeight+to.y)/2};
    }
    const low = Math.min(from.index,to.index);
    const high = Math.max(from.index,to.index);
    let lane = lanes.findIndex(segments => segments.every(([a,b]) => high < a || low > b));
    if (lane < 0) { lane = lanes.length; lanes.push([]); }
    lanes[lane].push([low,high]);
    const right = from.x + boxWidth;
    const x = right + 54 + 24 * lane;
    const y1 = from.y + boxHeight/2;
    const y2 = to.y + boxHeight/2;
    return {path:`M ${right} ${y1} H ${x} V ${y2} H ${right+4}`,label:edge.label,x:x+8,y:y2-15};
  });
  return {boxes,links};
}

let markerSequence = 0;
export function diagramCanvas(doc, diagram, onSelect, selectedId) {
  const scroller = element(doc,"div","note-diagram-scroll");
  scroller.tabIndex = 0;
  scroller.setAttribute("role","group");
  scroller.setAttribute("aria-label", diagram.title || diagramKinds[diagram.kind]);
  const canvas = element(doc,"div","note-diagram-canvas");
  const isFlow = diagram.kind === "flow";
  const {boxes,links} = isFlow ? flowLayout(diagram) : hierarchy(diagram,diagram.kind === "mind");
  const width = Math.max(...Array.from(boxes.values(), box => box.x + boxWidth + gap),
    ...links.map(link => link.x ? link.x + (link.label ? 166 : gap) : 0));
  const height = Math.max(...Array.from(boxes.values(), box => box.y + boxHeight + gap));
  canvas.style.width = width + "px";
  canvas.style.height = height + "px";
  const svg = doc.createElementNS(namespace,"svg");
  svg.setAttribute("viewBox",`0 0 ${width} ${height}`);
  svg.setAttribute("aria-hidden","true");
  const markerId = "note-arrow-" + ++markerSequence;
  if (isFlow) {
    const defs = doc.createElementNS(namespace,"defs");
    const marker = doc.createElementNS(namespace,"marker");
    for (const [key,value] of Object.entries({id:markerId,orient:"auto",markerWidth:7,markerHeight:7,refX:6,refY:3.5}))
      marker.setAttribute(key,value);
    const arrow = doc.createElementNS(namespace,"path");
    arrow.setAttribute("d","M 0 0 L 7 3.5 L 0 7 Z");
    arrow.setAttribute("fill","#537d6b");
    marker.append(arrow);
    defs.append(marker);
    svg.append(defs);
  }
  for (const link of links) {
    const path = doc.createElementNS(namespace,"path");
    path.setAttribute("d",link.path);
    path.setAttribute("fill","none");
    path.setAttribute("stroke","#709887");
    path.setAttribute("stroke-width","2");
    if (isFlow) path.setAttribute("marker-end",`url(#${markerId})`);
    svg.append(path);
    if (link.label) {
      const label = element(doc,"span","note-diagram-edge",link.label);
      label.style.left = link.x + "px";
      label.style.top = link.y + "px";
      canvas.append(label);
    }
  }
  canvas.prepend(svg);
  for (const [index,node] of diagram.nodes.entries()) {
    const box = boxes.get(node.id);
    const tile = element(doc,onSelect ? "button" : "div","note-diagram-node",node.label);
    tile.style.left = box.x + "px";
    tile.style.top = box.y + "px";
    tile.style.width = boxWidth + "px";
    tile.style.height = boxHeight + "px";
    tile.dataset.shape = isFlow ? node.shape : index ? "process" : "root";
    if (onSelect) {
      tile.type = "button";
      tile.dataset.diagramNode = node.id;
      tile.setAttribute("aria-pressed",String(selectedId === node.id));
      tile.addEventListener("click",() => onSelect(node.id));
    }
    canvas.append(tile);
  }
  scroller.append(canvas);
  return scroller;
}

export function diagramBlock(doc, diagram, editable = false, render = true) {
  const figure = element(doc,"figure","note-diagram");
  figure.dataset.noteDiagram = JSON.stringify(diagram);
  figure.contentEditable = "false";
  if (!render) return figure;
  const caption = element(doc,"figcaption","note-diagram-caption",diagram.title || diagramKinds[diagram.kind]);
  if (editable) {
    const edit = element(doc,"button","secondary","编辑图示");
    edit.type = "button";
    edit.dataset.noteEditDiagram = "";
    caption.append(edit);
  }
  figure.append(caption,diagramCanvas(doc,diagram));
  return figure;
}
