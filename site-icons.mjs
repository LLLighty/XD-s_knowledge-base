const settingsKey = "covered-snow:appearance-icons";
const defaults = {site:"▦",all:"▤",notebooks:"▥"};
const pictograph = String.raw`\p{Extended_Pictographic}\uFE0F?\p{Emoji_Modifier}?`;
const sequence = new RegExp(String.raw`^(?:\p{Regional_Indicator}{2}|[#*0-9]\uFE0F?\u20E3|${pictograph}(?:\u200D${pictograph})*(?:[\u{E0020}-\u{E007E}]+\u{E007F})?)$`,"u");

export function validateEmoji(input) {
  const value = input.trim();
  if (!value || (value.length <= 32 && sequence.test(value))) return value;
  throw new Error("请只输入一个 Emoji，例如 📚、🧑‍💻 或 🇯🇵。");
}

export function displayEmoji(value, fallback) {
  try { return typeof value === "string" ? validateEmoji(value) || fallback : fallback; }
  catch { return fallback; }
}

function readIcons() {
  try {
    const data = JSON.parse(localStorage.getItem(settingsKey) ?? "{}");
    return Object.fromEntries(Object.keys(defaults).map(key => [key,displayEmoji(data?.[key],"")]));
  } catch {
    return {site:"",all:"",notebooks:""};
  }
}

function setFavicon(emoji) {
  let icon = document.getElementById("site-favicon");
  if (icon?.dataset.emoji === emoji) return;
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 96;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  ctx.font = '70px "Segoe UI Emoji","Apple Color Emoji","Noto Color Emoji",sans-serif';
  ctx.fillStyle = "#203d31";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(emoji,48,51,90);
  icon ??= document.createElement("link");
  icon.id = "site-favicon";
  icon.rel = "icon";
  icon.type = "image/png";
  icon.dataset.emoji = emoji;
  icon.href = canvas.toDataURL("image/png");
  document.head.append(icon);
}

function apply() {
  const values = readIcons();
  for (const label of document.querySelectorAll("[data-site-icon]")) {
    const key = label.dataset.siteIcon;
    label.textContent = values[key] || defaults[key];
  }
  setFavicon(values.site || defaults.site);
}

function connectSettings() {
  const dialog = document.getElementById("icon-dialog");
  if (!dialog) return;
  const form = dialog.querySelector("form");
  const fields = [...form.querySelectorAll("input[data-icon-field]")];
  const error = form.querySelector(".error");
  const setPreview = field => {
    const key = field.dataset.iconField;
    form.querySelector('[data-icon-preview="' + key + '"]').textContent = displayEmoji(field.value,defaults[key]);
  };
  document.getElementById("icon-settings").addEventListener("click",() => {
    const values = readIcons();
    for (const field of fields) {
      field.value = values[field.dataset.iconField];
      setPreview(field);
    }
    error.textContent = "";
    dialog.showModal();
  });
  for (const field of fields) field.addEventListener("input",() => { error.textContent = ""; setPreview(field); });
  document.getElementById("icon-reset").addEventListener("click",() => {
    for (const field of fields) {
      field.value = "";
      setPreview(field);
    }
    error.textContent = "";
  });
  form.addEventListener("submit",event => {
    event.preventDefault();
    const values = {};
    for (const field of fields) {
      try { values[field.dataset.iconField] = validateEmoji(field.value); }
      catch (failure) { error.textContent = failure.message; field.focus(); return; }
    }
    try {
      if (Object.values(values).some(Boolean)) localStorage.setItem(settingsKey,JSON.stringify(values));
      else localStorage.removeItem(settingsKey);
      apply();
      dialog.close();
    } catch {
      error.textContent = "无法保存图标设置，请检查浏览器存储权限。";
    }
  });
}

apply();
connectSettings();
window.addEventListener("library-sync-restored",apply);
window.addEventListener("storage",event => { if (event.key === settingsKey || event.key === null) apply(); });
