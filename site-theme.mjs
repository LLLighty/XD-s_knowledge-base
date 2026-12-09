export const defaultTheme = [157,36,25];
const tokens = /#[0-9a-f]{3,8}\b|(?:rgba?|hsla?)\([^()]+\)/gi;
const sheets = new WeakMap();
const applied = new WeakMap();
let current;

export function validTheme(value) {
  return Array.isArray(value) && value.length === 3 && value.every(Number.isFinite) &&
    value[0] >= 0 && value[0] <= 360 && value[1] >= 0 && value[1] <= 100 && value[2] >= 0 && value[2] <= 100;
}

function rgbHsl(r,g,b) {
  [r,g,b] = [r/255,g/255,b/255];
  const max = Math.max(r,g,b), min = Math.min(r,g,b);
  const l = (max+min)/2, span = max-min;
  if (!span) return [0,0,l*100];
  const h = 60*(max===r ? ((g-b)/span+6)%6 : max===g ? (b-r)/span+2 : (r-g)/span+4);
  return [h,100*span/(1-Math.abs(2*l-1)),l*100];
}

function parse(token) {
  if (token[0] === "#") {
    if (![4,5,7,9].includes(token.length)) return null;
    const hex = token.slice(1);
    const pairs = hex.length <= 4 ? Array.from(hex,digit=>digit+digit) : hex.match(/../g);
    const channels = pairs.map(pair=>parseInt(pair,16));
    return [...rgbHsl(...channels), (channels[3] ?? 255)/255];
  }
  const values = token.slice(token.indexOf("(")+1,-1).trim().split(/[\s,\/]+/);
  if (values.length < 3 || values.length > 4 || values.some(value => !/^-?(?:\d+(?:\.\d*)?|\.\d+)(?:%|deg)?$/.test(value))) return null;
  const alpha = values[3] ? parseFloat(values[3])/(values[3].endsWith("%") ? 100 : 1) : 1;
  if (token.toLowerCase().startsWith("hsl")) return [...values.slice(0,3).map(parseFloat),alpha];
  return [...rgbHsl(...values.slice(0,3).map(value => parseFloat(value)*(value.endsWith("%") ? 2.55 : 1))),alpha];
}

function tint(token,theme) {
  const color = parse(token);
  if (!color || color[1] < .1) return token;
  const [h,s,l,a] = color;
  const hue = ((h+theme[0]-defaultTheme[0])%360+360)%360;
  const saturation = Math.max(0,Math.min(100,s*theme[1]/defaultTheme[1]));
  const change = (theme[2]-defaultTheme[2]) * Math.min(l/50,(100-l)/50) * .63;
  const lightness = Math.max(0,Math.min(100,l+change));
  return `hsl(${hue.toFixed(1)} ${saturation.toFixed(1)}% ${lightness.toFixed(1)}% / ${a.toFixed(3)})`;
}

function entries(sheet) {
  if (sheets.has(sheet)) return sheets.get(sheet);
  const properties = [];
  function visit(rules) {
    for (const rule of rules) {
      if (rule.cssRules) visit(rule.cssRules);
      const style = rule.style;
      if (!style) continue;
      for (const key of Array.from(style)) {
        const value = style.getPropertyValue(key);
        if (!/url\s*\(/i.test(value) && value.search(tokens) !== -1) {
          properties.push({style,key,value,priority:style.getPropertyPriority(key)});
        }
      }
    }
  }
  try { visit(sheet.cssRules); } catch { return []; }
  sheets.set(sheet,properties);
  return properties;
}

export function applyTheme(value) {
  current = validTheme(value) ? value : null;
  const customized = current && current.some((part,index) => part !== defaultTheme[index]);
  const stamp = customized ? current.join(",") : "default";
  for (const sheet of document.styleSheets) {
    if (applied.get(sheet) === stamp) continue;
    const properties = entries(sheet);
    if (!properties.length) continue;
    applied.set(sheet,stamp);
    for (const {style,key,value,priority} of properties) {
      const next = customized ? value.replace(tokens,token=>tint(token,current)) : value;
      if (style.getPropertyValue(key) !== next) style.setProperty(key,next,priority);
    }
  }
}

document.addEventListener("load",event => {
  if (current && event.target.rel === "stylesheet") applyTheme(current);
},true);

export function connectTheme({read,save}) {
  const dialog = document.getElementById("theme-dialog");
  if (!dialog) return;
  const form = dialog.querySelector("form");
  const fields = [...form.querySelectorAll("input[type=range]")];
  const error = form.querySelector(".error");
  const output = form.querySelector(".theme-swatch");
  const value = () => fields.map(field => Number(field.value));
  const update = () => {
    const points = value();
    fields.forEach((field,index) => {
      form.querySelector('output[for="'+field.id+'"]').textContent = points[index] + (index === 0 ? "°" : "%");
    });
    output.style.background = `hsl(${points[0]} ${points[1]}% ${points[2]}%)`;
    applyTheme(points);
  };
  const fill = theme => {
    fields.forEach((field,index) => { field.value = theme[index]; });
    update();
  };
  document.getElementById("theme-settings").addEventListener("click",() => {
    document.getElementById("settings-dialog").close();
    error.textContent = "";
    dialog.showModal();
    fill(read() ?? defaultTheme);
  });
  form.addEventListener("input",update);
  form.querySelector("[data-theme-reset]").addEventListener("click",() => fill(defaultTheme));
  form.addEventListener("submit",event => {
    event.preventDefault();
    const points = value();
    try {
      save(points.every((part,index)=>part===defaultTheme[index]) ? null : points);
      dialog.close();
    } catch { error.textContent = "无法保存主题，请检查浏览器存储权限。"; }
  });
  dialog.addEventListener("close",() => applyTheme(read()));
}
