const margin = 8;
const minWidth = 350;
const minHeight = 370;
const clamp = (value,min,max) => Math.min(Math.max(value,min),max);

export function connectAssistantResize(dialog) {
  const origin = dialog.ownerDocument;
  const view = origin.defaultView;
  let drag;

  function setBounds(left,top,width,height) {
    dialog.style.setProperty("--ai-left",left+"px");
    dialog.style.setProperty("--ai-top",top+"px");
    dialog.style.setProperty("--ai-width",width+"px");
    dialog.style.setProperty("--ai-height",height+"px");
    dialog.classList.add("ai-resized");
  }

  function resize(rect,corner,dx,dy) {
    const west = corner.endsWith("w");
    const north = corner.startsWith("n");
    const maxWidth = west ? rect.right-margin : view.innerWidth-margin-rect.left;
    const maxHeight = north ? rect.bottom-margin : view.innerHeight-margin-rect.top;
    const width = clamp(rect.width+(west ? -dx : dx),Math.min(minWidth,maxWidth),maxWidth);
    const height = clamp(rect.height+(north ? -dy : dy),Math.min(minHeight,maxHeight),maxHeight);
    setBounds(west ? rect.right-width : rect.left,north ? rect.bottom-height : rect.top,width,height);
  }

  for (const corner of ["nw","ne","sw","se"]) {
    const grip = origin.createElement("button");
    grip.type = "button";
    grip.className = "ai-resize-grip ai-resize-"+corner;
    grip.dataset.corner = corner;
    grip.tabIndex = corner === "se" ? 0 : -1;
    grip.setAttribute("aria-label",corner === "se" ? "调整助手窗口大小，使用方向键缩放" : "拖动调整助手窗口大小");

    grip.addEventListener("pointerdown",event => {
      if (!event.isPrimary || event.button !== 0 || drag) return;
      event.preventDefault();
      drag = {id:event.pointerId,rect:dialog.getBoundingClientRect(),x:event.clientX,y:event.clientY};
      grip.setPointerCapture(event.pointerId);
      dialog.classList.add("ai-resizing");
    });
    grip.addEventListener("pointermove",event => {
      if (event.pointerId !== drag?.id) return;
      resize(drag.rect,corner,event.clientX-drag.x,event.clientY-drag.y);
    });
    for (const type of ["pointerup","pointercancel","lostpointercapture"]) {
      grip.addEventListener(type,event => {
        if (event.pointerId !== drag?.id) return;
        drag = null;
        dialog.classList.remove("ai-resizing");
      });
    }
    grip.addEventListener("keydown",event => {
      const direction = {ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,-1],ArrowDown:[0,1]}[event.key];
      if (!direction) return;
      event.preventDefault();
      const step = event.shiftKey ? 48 : 16;
      resize(dialog.getBoundingClientRect(),corner,direction[0]*step,direction[1]*step);
    });
    dialog.append(grip);
  }
}
