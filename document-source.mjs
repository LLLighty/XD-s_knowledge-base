import { openPdf, pdfEngine } from "./pdf.mjs?v=two-textbooks-1";
import { cleanNote, imageBlock, mountImages, clearImageUrls } from "./note-document.mjs?v=notebook-1";

const readerWidth = 760;
let mammothPromise;

function mammoth() {
  mammothPromise ??= new Promise((resolve,reject) => {
    const script = document.createElement("script");
    script.src = new URL("./vendor/mammoth/mammoth.browser.min.js",import.meta.url);
    script.onload = () => window.mammoth ? resolve(window.mammoth) : reject(new Error("无法读取 Word 文档。"));
    script.onerror = () => { script.remove(); mammothPromise = null; reject(new Error("无法加载 Word 阅读工具。")); };
    document.head.append(script);
  });
  return mammothPromise;
}

async function wordSource(file) {
  const engine = await mammoth();
  const images = [];
  const result = await engine.convertToHtml({arrayBuffer:await file.arrayBuffer()},{
    externalFileAccess:false,
    convertImage:engine.images.imgElement(async image => {
      if (!/^image\/(png|jpeg|gif|webp|bmp)$/i.test(image.contentType)) return {};
      const base64 = await image.read("base64");
      if (base64.length > 12_000_000) return {};
      const id = "word-image-" + images.length;
      const bytes = Uint8Array.from(atob(base64),char => char.charCodeAt(0));
      images.push({id,name:"Word 配图",file:new Blob([bytes],{type:image.contentType})});
      return {src:id};
    })
  });
  const template = document.createElement("template");
  template.innerHTML = result.value;
  const safeIds = new Set(images.map(image => image.id));
  for (const img of template.content.querySelectorAll("img")) {
    const id = img.getAttribute("src");
    if (safeIds.has(id)) img.replaceWith(imageBlock(id,"Word 配图"));
    else img.remove();
  }
  const content = cleanNote(template.innerHTML,images);
  const sections = [];
  let section;
  let blocks = 0;
  for (const block of [...content.childNodes]) {
    if (!section || blocks >= 15) {
      section = document.createElement("article");
      section.className = "document-word note-prose";
      sections.push(section);
      blocks = 0;
    }
    section.append(block);
    blocks++;
  }
  if (!sections.length) throw new Error("Word 文档没有可阅读的内容。");
  const urls = [];
  for (const part of sections) mountImages(part,images,urls);
  return { count:sections.length, unit:"段", destroy:() => clearImageUrls(urls), async render(page) {
    const node = sections[page-1];
    await Promise.all([...node.querySelectorAll("img")].map(img => img.decode().catch(() => {})));
    return node;
  }};
}

async function pdfSource(file) {
  const pdf = await openPdf(await file.arrayBuffer());
  const { TextLayer } = await pdfEngine();
  return {count:pdf.numPages,unit:"页",destroy:() => pdf.destroy(),async render(number) {
    const page = await pdf.getPage(number);
    const size = page.getViewport({scale:1});
    const viewport = page.getViewport({scale:readerWidth/size.width});
    const wrapper = document.createElement("div");
    wrapper.className = "document-pdf";
    wrapper.style.width = viewport.width + "px";
    wrapper.style.height = viewport.height + "px";
    wrapper.style.setProperty("--scale-factor",viewport.scale);
    const canvas = document.createElement("canvas");
    const ratio = Math.min(window.devicePixelRatio || 1,2);
    canvas.width = Math.ceil(viewport.width*ratio);
    canvas.height = Math.ceil(viewport.height*ratio);
    canvas.style.width = viewport.width + "px";
    canvas.style.height = viewport.height + "px";
    const text = document.createElement("div");
    text.className = "document-pdf-text";
    wrapper.append(canvas,text);
    const layer = new TextLayer({container:text,viewport,textContentSource:page.streamTextContent()});
    await Promise.all([
      page.render({canvasContext:canvas.getContext("2d"),viewport,transform:[ratio,0,0,ratio,0,0]}).promise,
      layer.render().catch(() => { text.replaceChildren(); })
    ]);
    return wrapper;
  }};
}

export async function openPicture(file) {
  const url = URL.createObjectURL(file);
  const picture = document.createElement("img");
  picture.className = "document-picture";
  picture.alt = "批注图片";
  picture.draggable = false;
  picture.src = url;
  try {
    await picture.decode();
    if (!picture.naturalWidth) throw new Error("无法读取这张图片。");
    picture.width = Math.min(readerWidth,picture.naturalWidth);
  } catch (error) {
    URL.revokeObjectURL(url);
    throw error;
  }
  return {count:1,unit:"张",picture,destroy:() => URL.revokeObjectURL(url),render:async () => picture};
}

export function openDocument(file) {
  return file.type === "application/pdf" ? pdfSource(file) : wordSource(file);
}
