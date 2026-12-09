import { allowedImages } from "./library-core.mjs";
import { offerContextAction } from "./mark-menu.mjs?v=settings-menu-1";

export const coverAssetId = "site-cover-background-v1";
const resetCrop = {zoom:100,x:0,y:0};

function safeCrop(raw) {
  const limit = (value,min,max,fallback) => Number.isFinite(value) ? Math.max(min,Math.min(max,value)) : fallback;
  return {zoom:limit(raw?.zoom,100,300,100),x:limit(raw?.x,-100,100,0),y:limit(raw?.y,-100,100,0)};
}

function dimensions(image,canvas,crop) {
  const scale = Math.max(canvas.width/image.width,canvas.height/image.height)*crop.zoom/100;
  const width = image.width*scale, height = image.height*scale;
  return {width,height,left:(canvas.width-width)*(1-crop.x/100)/2,top:(canvas.height-height)*(1-crop.y/100)/2};
}

function draw(image,canvas,crop) {
  const {width,height,left,top} = dimensions(image,canvas,crop);
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0,0,canvas.width,canvas.height);
  ctx.drawImage(image,left,top,width,height);
}

export function connectCover({save,remove,readTitle,saveTitle}) {
  const cover = document.getElementById("home-cover");
  const photo = cover.querySelector(".cover-photo");
  const defaultUrl = photo.src;
  const dialog = document.getElementById("cover-dialog");
  const form = dialog.querySelector("form");
  const canvas = form.querySelector("canvas");
  const error = form.querySelector(".error");
  const input = form.elements.picture;
  let asset = null;
  let url;
  let key;
  let rendered = 0;
  let loading = 0;
  let bitmap;
  let blob;
  let dirty = false;
  let defaultSelected = true;
  let drag;
  let busy = false;
  let pending = false;
  let baselineTitle;

  function render(next) {
    asset = next;
    if (key === (next?.updated ?? null)) return;
    key = next?.updated ?? null;
    const revision = ++rendered;
    if (!next?.file) {
      if (url) URL.revokeObjectURL(url);
      url = null;
      photo.src = defaultUrl;
      cover.classList.remove("has-custom-background");
      return;
    }
    void (async () => {
      let image;
      try {
        image = await createImageBitmap(next.file);
        const crop = document.createElement("canvas");
        crop.width = 1440;
        crop.height = 400;
        draw(image,crop,safeCrop(next.coverCrop));
        const result = await new Promise(resolve => crop.toBlob(resolve,"image/jpeg",.9));
        if (revision !== rendered || !result) return;
        const old = url;
        url = URL.createObjectURL(result);
        photo.src = url;
        cover.classList.add("has-custom-background");
        if (old) URL.revokeObjectURL(old);
      } catch {
        if (revision === rendered) { photo.src = defaultUrl; cover.classList.remove("has-custom-background"); }
      } finally { image?.close(); }
    })();
  }

  function controls() {
    return {zoom:Number(form.elements.zoom.value),x:Number(form.elements.x.value),y:Number(form.elements.y.value)};
  }

  function preview() {
    const crop = controls();
    form.querySelector('output[for="cover-zoom"]').textContent = crop.zoom + "%";
    if (bitmap) draw(bitmap,canvas,crop);
    else canvas.getContext("2d").clearRect(0,0,canvas.width,canvas.height);
  }

  async function load(file,crop,selectedDefault) {
    const request = ++loading;
    pending = true;
    error.textContent = "";
    try {
      const data = file ?? await fetch(defaultUrl).then(response => {
        if (!response.ok) throw new Error("无法加载默认图片。");
        return response.blob();
      });
      const image = await createImageBitmap(data);
      if (request !== loading || !dialog.open) { image.close(); return false; }
      bitmap?.close();
      bitmap = image;
      blob = data;
      defaultSelected = selectedDefault;
      for (const [field,value] of Object.entries(crop)) form.elements[field].value = value;
      preview();
      return true;
    } catch {
      if (request === loading) error.textContent = "无法读取这张图片，请选择其他图片。";
      return false;
    } finally { if (request === loading) pending = false; }
  }

  function open() {
    if (dialog.open) return;
    dirty = false;
    baselineTitle = readTitle();
    form.elements.title.value = baselineTitle;
    input.value = "";
    error.textContent = "";
    dialog.showModal();
    void load(asset?.file,safeCrop(asset?.coverCrop),!asset?.file);
  }

  cover.addEventListener("contextmenu",event => offerContextAction(event,"编辑封面文字与背景",open));
  document.getElementById("cover-settings").addEventListener("click",() => {
    document.getElementById("settings-dialog").close();
    open();
  });
  input.addEventListener("change",async () => {
    const file = input.files[0];
    if (!file) return;
    if (!allowedImages.has(file.type)) { error.textContent = "请选择 PNG、JPG、WebP、GIF 或 AVIF 图片。"; return; }
    if (await load(file,resetCrop,false)) dirty = true;
  });
  form.querySelector("[data-cover-default]").addEventListener("click",async () => {
    input.value = "";
    if (await load(null,resetCrop,true)) dirty = Boolean(asset);
  });
  for (const field of ["zoom","x","y"]) form.elements[field].addEventListener("input",() => {
    dirty = true;
    defaultSelected = false;
    preview();
  });
  canvas.addEventListener("pointerdown",event => {
    if (!bitmap || event.button !== 0) return;
    canvas.setPointerCapture(event.pointerId);
    drag = {id:event.pointerId,x:event.clientX,y:event.clientY,crop:controls()};
  });
  canvas.addEventListener("pointermove",event => {
    if (event.pointerId !== drag?.id || !bitmap) return;
    const box = canvas.getBoundingClientRect();
    const size = dimensions(bitmap,canvas,drag.crop);
    if (size.width > canvas.width+.1) form.elements.x.value = Math.max(-100,Math.min(100,drag.crop.x+(event.clientX-drag.x)*canvas.width/box.width/(size.width-canvas.width)*200));
    if (size.height > canvas.height+.1) form.elements.y.value = Math.max(-100,Math.min(100,drag.crop.y+(event.clientY-drag.y)*canvas.height/box.height/(size.height-canvas.height)*200));
    dirty = true;
    defaultSelected = false;
    preview();
  });
  canvas.addEventListener("lostpointercapture",() => { drag = null; });
  dialog.addEventListener("cancel",event => { if (busy) event.preventDefault(); });
  dialog.addEventListener("close",() => {
    if (dialog.open) return;
    loading++;
    pending = false;
    bitmap?.close();
    bitmap = blob = null;
    preview();
  });
  form.addEventListener("submit",async event => {
    event.preventDefault();
    if (busy) return;
    const title = form.elements.title.value.trim();
    if (pending) { error.textContent = "图片正在读取，请稍后再应用。"; return; }
    busy = true;
    for (const control of form.querySelectorAll("button,input")) control.disabled = true;
    error.textContent = "";
    try {
      if (dirty && defaultSelected) { await remove(); render(null); }
      else if (dirty && blob) {
        const next = {id:coverAssetId,name:"首页封面背景",kind:"media",module:"",tab:"",body:"",tags:[],url:"",
          fileName:"首页封面",file:blob,coverCrop:controls(),updated:Date.now()};
        await save(next);
        render(next);
      }
      if (title !== baselineTitle) saveTitle(title);
      dialog.close();
    } catch (failure) {
      error.textContent = failure.message || "无法保存封面，请重试。";
    } finally {
      busy = false;
      for (const control of form.querySelectorAll("button,input")) control.disabled = false;
    }
  });
  return {render};
}
