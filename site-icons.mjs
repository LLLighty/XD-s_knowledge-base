import { offerContextAction } from "./mark-menu.mjs?v=settings-menu-1";

import { applyTheme, connectTheme, validTheme } from "./site-theme.mjs";
import { connectEmojiField } from "./emoji-picker.mjs";

const settingsKey = "covered-snow:appearance-icons";
const defaults = {site:"▦",all:"▤",notebooks:"▥"};
const defaultNames = {site:"XD’s knowledge base",all:"全部内容",notebooks:"笔记本"};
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

function readAppearance() {
  try { return JSON.parse(localStorage.getItem(settingsKey) ?? "{}") ?? {}; }
  catch { return {}; }
}

function writeAppearance(values) {
  if (values.hideStudyProgress === true || validTheme(values.theme) || Boolean(values.coverTitle) ||
      Object.keys(defaults).some(key => displayEmoji(values[key],"") || savedName(values,key))) {
    localStorage.setItem(settingsKey,JSON.stringify(values));
  } else {
    localStorage.removeItem(settingsKey);
  }
}

export function coverTitle() {
  const value = readAppearance().coverTitle;
  return typeof value === "string" ? value.slice(0,90) : "";
}

export function saveCoverTitle(title) {
  writeAppearance({...readAppearance(),coverTitle:title.trim().slice(0,90)});
  apply();
}

export function showsStudyProgress() {
  return readAppearance().hideStudyProgress !== true;
}

function savedName(data,key) {
  const input = data[key+"Name"];
  return typeof input === "string" ? input.trim().slice(0,60) : "";
}

export function appearanceName(key) {
  return savedName(readAppearance(),key) || defaultNames[key];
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
  const values = readAppearance();
  for (const label of document.querySelectorAll("[data-site-icon]")) {
    const key = label.dataset.siteIcon;
    label.textContent = displayEmoji(values[key],defaults[key]);
  }
  for (const label of document.querySelectorAll("[data-appearance-name]")) {
    const key = label.dataset.appearanceName;
    label.textContent = key === "cover" ? coverTitle() || savedName(values,"site") || defaultNames.site : savedName(values,key) || defaultNames[key];
  }
  const name = savedName(values,"site") || defaultNames.site;
  if (document.getElementById("site-title")) document.title = name;
  const wordmark = document.querySelector(".wordmark");
  if (wordmark) wordmark.title = name;
  setFavicon(displayEmoji(values.site,defaults.site));
  applyTheme(values.theme);
  const progress = document.getElementById("show-study-progress");
  if (progress) progress.checked = values.hideStudyProgress !== true;
  window.dispatchEvent(new Event("library-appearance-changed"));
}

function connectSettings() {
  const dialog = document.getElementById("icon-dialog");
  if (!dialog) return;
  const form = dialog.querySelector("form");
  const fields = [...form.querySelectorAll("input[data-icon-field]")];
  const names = [...form.querySelectorAll("input[data-name-field]")];
  const rows = [...form.querySelectorAll("[data-appearance-row]")];
  const error = form.querySelector(".error");
  const pickerRefresh = new Map(fields.map(field => {
    const key = field.dataset.iconField;
    return [field,connectEmojiField(field,{label:key === "site" ? "网站" : defaultNames[key],fallback:defaults[key]})];
  }));
  let scope = "";
  function open(key = "") {
    scope = key;
    const values = readAppearance();
    for (const row of rows) row.hidden = Boolean(key && row.dataset.appearanceRow !== key);
    for (const field of fields) {
      field.value = displayEmoji(values[field.dataset.iconField],"");
      pickerRefresh.get(field)();
    }
    for (const field of names) field.value = savedName(values,field.dataset.nameField);
    document.getElementById("icon-dialog-title").textContent = key === "site" ? "编辑网站名称和图标" : key ? "编辑入口名称和图标" : "图标设置";
    error.textContent = "";
    dialog.showModal();
    names.find(field => !key || field.dataset.nameField === key)?.focus();
  }
  const settings = document.getElementById("settings-dialog");
  const progress = document.getElementById("show-study-progress");
  const settingsError = document.getElementById("settings-error");
  progress.addEventListener("change",() => {
    try {
      writeAppearance({...readAppearance(),hideStudyProgress:!progress.checked});
      settingsError.textContent = "";
      apply();
    } catch {
      progress.checked = showsStudyProgress();
      settingsError.textContent = "无法保存，请检查浏览器存储权限。";
    }
  });
  document.getElementById("open-settings").addEventListener("click",() => settings.showModal());
  document.getElementById("icon-settings").addEventListener("click",() => {
    settings.close();
    open();
  });
  for (const target of document.querySelectorAll("[data-appearance-edit]")) {
    target.addEventListener("contextmenu",event => offerContextAction(event,"编辑名称和图标",() => open(target.dataset.appearanceEdit)));
  }
  for (const field of fields) field.addEventListener("input",() => { error.textContent = ""; });
  for (const field of names) field.addEventListener("input",() => { error.textContent = ""; });
  document.getElementById("icon-reset").addEventListener("click",() => {
    for (const field of fields) {
      if (scope && field.dataset.iconField !== scope) continue;
      field.value = "";
      pickerRefresh.get(field)();
    }
    for (const field of names) if (!scope || field.dataset.nameField === scope) field.value = "";
    error.textContent = "";
  });
  form.addEventListener("submit",event => {
    event.preventDefault();
    const values = {...readAppearance()};
    for (const field of names) {
      if (!scope || field.dataset.nameField === scope) values[field.dataset.nameField+"Name"] = field.value.trim().slice(0,60);
    }
    for (const field of fields) {
      if (scope && field.dataset.iconField !== scope) continue;
      try { values[field.dataset.iconField] = validateEmoji(field.value); }
      catch (failure) { error.textContent = failure.message; field.focus(); return; }
    }
    try {
      writeAppearance(values);
      apply();
      dialog.close();
    } catch {
      error.textContent = "无法保存图标设置，请检查浏览器存储权限。";
    }
  });
}

apply();
connectSettings();
connectTheme({
  read:() => { const theme = readAppearance().theme; return validTheme(theme) ? theme : null; },
  save:theme => { writeAppearance({...readAppearance(),theme}); apply(); }
});
window.addEventListener("library-sync-restored",apply);
window.addEventListener("storage",event => { if (event.key === settingsKey || event.key === null) apply(); });
