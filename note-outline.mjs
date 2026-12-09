export function connectNoteOutline(dialog) {
  const navigation = dialog.querySelector("#note-outline");
  const disclosure = navigation.querySelector("details");
  const list = navigation.querySelector("ul");
  const mobile = window.matchMedia("(max-width: 740px)");
  let targets = [];
  let active = -1;
  let jumpPosition;

  function highlight(index) {
    if (index === active) return;
    active = index;
    for (const [i,item] of Array.from(list.children).entries()) {
      const button = item.firstElementChild;
      if (i === index) button.setAttribute("aria-current","location");
      else button.removeAttribute("aria-current");
    }
  }

  function topOffset() {
    return 14 + (mobile.matches ? disclosure.querySelector("summary").offsetHeight + 10 : 0);
  }

  function followScroll() {
    if (!targets.length || !dialog.open) return;
    if (jumpPosition !== undefined && Math.abs(dialog.scrollTop-jumpPosition) < 2) {
      jumpPosition = undefined;
      return;
    }
    jumpPosition = undefined;
    const threshold = dialog.getBoundingClientRect().top + topOffset() + 5;
    let closest = 0;
    for (const [index,target] of targets.entries()) {
      if (target.getBoundingClientRect().top > threshold) break;
      closest = index;
    }
    if (dialog.scrollTop > 0 && dialog.scrollTop+dialog.clientHeight >= dialog.scrollHeight-2) closest = targets.length-1;
    highlight(closest);
  }

  function jump(index) {
    const target = targets[index];
    if (!target) return;
    if (mobile.matches) disclosure.open = false;
    const position = dialog.scrollTop + target.getBoundingClientRect().top - dialog.getBoundingClientRect().top - topOffset();
    jumpPosition = Math.max(0,Math.min(dialog.scrollHeight-dialog.clientHeight,position));
    dialog.scrollTo({top:jumpPosition,behavior:"instant"});
    target.focus({preventScroll:true});
    highlight(index);
  }

  dialog.addEventListener("scroll",followScroll,{passive:true});
  mobile.addEventListener("change",() => { if (!navigation.hidden) disclosure.open = !mobile.matches; });

  return function render(body) {
    targets = body ? [...body.querySelectorAll("h2,h3,h4")].filter(item =>
      item.textContent.trim() && !item.closest("figure,table,[data-note-task]")) : [];
    navigation.hidden = !targets.length;
    dialog.classList.toggle("has-note-outline",Boolean(targets.length));
    disclosure.open = !mobile.matches;
    active = -1;
    jumpPosition = undefined;
    list.replaceChildren(...targets.map((heading,index) => {
      heading.tabIndex = -1;
      const item = document.createElement("li");
      item.dataset.level = String(Number(heading.localName[1])-2);
      const control = document.createElement("button");
      control.type = "button";
      control.textContent = heading.textContent.replace(/\s+/g," ").trim();
      control.addEventListener("click",() => jump(index));
      item.append(control);
      return item;
    }));
    if (targets.length) highlight(0);
  };
}
