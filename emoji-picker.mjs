const groups = [
  {name:"常用",items:[
    ["⭐","星星"],["✨","闪光"],["💡","灵感"],["📌","图钉"],["❤️","爱心"],["✅","完成"],
    ["🎯","目标"],["🔖","书签"],["🗂️","分类"],["🧭","指南针"],["🔍","搜索"],["🏮","灯笼"],
    ["🧩","拼图"],["🛠️","工具"],["👀","观察"],["💬","对话"]
  ]},
  {name:"学习",items:[
    ["📚","一摞书"],["📓","笔记本"],["📔","封面笔记本"],["📖","打开的书"],["✏️","铅笔"],["📝","笔记"],
    ["🧠","头脑"],["🎓","学士帽"],["🧪","试管"],["🔬","显微镜"],["🌐","地球网络"],["🗺️","地图"],
    ["🎧","耳机"],["🗣️","说话"],["🇯🇵","日本旗帜"],["🧮","算盘"]
  ]},
  {name:"工作",items:[
    ["🎮","游戏手柄"],["🕹️","摇杆"],["💻","电脑"],["🧑‍💻","电脑工作者"],["⌨️","键盘"],["📈","上升图表"],
    ["📊","柱状图"],["📋","剪贴板"],["💼","公文包"],["📅","日历"],["🗃️","卡片盒"],["📁","文件夹"],
    ["⚙️","齿轮"],["📐","三角尺"],["🎨","调色盘"],["📎","回形针"]
  ]},
  {name:"自然",items:[
    ["❄️","雪花"],["☀️","太阳"],["🌙","月亮"],["☁️","云朵"],["🌈","彩虹"],["⚡","闪电"],
    ["🔥","火焰"],["🌊","海浪"],["⛰️","山峰"],["🏔️","雪山"],["🌲","松树"],["🌿","绿叶"],
    ["🍀","四叶草"],["🌸","樱花"],["🐈","猫"],["🦉","猫头鹰"]
  ]},
  {name:"物件",items:[
    ["🏠","房子"],["🏛️","建筑"],["🚀","火箭"],["🔑","钥匙"],["🔔","铃铛"],["🕯️","蜡烛"],
    ["🎥","摄像机"],["📷","相机"],["🖼️","画框"],["🎵","音符"],["🎁","礼物"],["☕","咖啡"],
    ["🍵","茶"],["🪄","魔杖"],["🛡️","盾牌"],["💎","宝石"]
  ]}
];

const catalog = new Map(groups.flatMap(group => group.items));
let palette;

function button(text,className) {
  const control = document.createElement("button");
  control.type = "button";
  control.className = className;
  control.textContent = text;
  return control;
}

function createPalette() {
  const dialog = document.createElement("dialog");
  dialog.id = "emoji-picker";
  dialog.setAttribute("aria-labelledby","emoji-picker-title");
  dialog.innerHTML = `
    <div class="dialog-header">
      <h2 id="emoji-picker-title">选择图标</h2>
      <button type="button" class="icon" data-emoji-close aria-label="关闭">×</button>
    </div>
    <div class="emoji-categories" role="group" aria-label="Emoji 分类"></div>
    <div class="emoji-grid" aria-label="可选图标"></div>
    <div class="dialog-footer"><button type="button" class="secondary" data-emoji-default>使用默认图标</button></div>
  `;
  document.body.append(dialog);
  const title = dialog.querySelector("h2");
  const categories = dialog.querySelector(".emoji-categories");
  const grid = dialog.querySelector(".emoji-grid");
  let current = "";
  let choose;
  const tabs = groups.map((group,index) => {
    const control = button(group.name,"secondary");
    control.addEventListener("click",() => show(index));
    categories.append(control);
    return control;
  });

  function select(value) {
    choose?.(value);
    dialog.close();
  }

  function show(index) {
    for (const [i,tab] of tabs.entries()) tab.setAttribute("aria-pressed",String(i === index));
    grid.replaceChildren(...groups[index].items.map(([emoji,name]) => {
      const control = button(emoji,"emoji-choice");
      control.dataset.emoji = emoji;
      control.title = name;
      control.setAttribute("aria-label",name + " " + emoji);
      control.setAttribute("aria-pressed",String(emoji === current));
      control.addEventListener("click",() => select(emoji));
      return control;
    }));
  }

  dialog.querySelector("[data-emoji-close]").addEventListener("click",() => dialog.close());
  dialog.querySelector("[data-emoji-default]").addEventListener("click",() => select(""));
  dialog.addEventListener("close",() => { if (!dialog.open) choose = null; });
  return {
    open(label,value,onSelect) {
      if (dialog.open) return;
      title.textContent = "选择" + label + "图标";
      current = value;
      choose = onSelect;
      const index = Math.max(0,groups.findIndex(group => group.items.some(([emoji]) => emoji === current)));
      show(index);
      dialog.showModal();
      (grid.querySelector('[aria-pressed="true"]') ?? tabs[index]).focus();
    }
  };
}

export function connectEmojiField(input,{label,fallback}) {
  const trigger = button("","emoji-trigger secondary");
  trigger.id = input.id ? input.id + "-picker" : "emoji-trigger-" + input.dataset.iconField;
  trigger.setAttribute("aria-haspopup","dialog");
  const glyph = document.createElement("span");
  glyph.className = "emoji-trigger-glyph";
  glyph.setAttribute("aria-hidden","true");
  const caption = document.createElement("span");
  trigger.append(glyph,caption);
  input.after(trigger);

  function refresh() {
    const value = input.value;
    glyph.textContent = value || fallback;
    caption.textContent = value ? catalog.get(value) ?? "已选图标" : "选择 Emoji";
    trigger.setAttribute("aria-label",label + "图标：" + (value ? caption.textContent + " " + value : "使用默认"));
  }

  trigger.addEventListener("click",() => {
    palette ??= createPalette();
    palette.open(label,input.value,value => {
      input.value = value;
      input.dispatchEvent(new Event("input",{bubbles:true}));
    });
  });
  input.addEventListener("input",refresh);
  refresh();
  return refresh;
}
