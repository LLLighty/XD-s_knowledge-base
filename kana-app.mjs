import { kana, rows } from "./kana-data.mjs";

const byId = new Map(kana.map((entry) => [entry.id, entry]));
const scripts = { hiragana: "平假名", katakana: "片假名" };
const rowLabels = ["あ", "か", "さ", "た", "な", "は", "ま", "や", "ら", "わ", "ん"];
const byElementId = (id) => document.getElementById(id);
const chart = byElementId("chart");
const detail = byElementId("detail");
const sounds = byElementId("sounds");
const answers = byElementId("answers");
const feedback = byElementId("game-feedback");
const audioStatus = byElementId("audio-status");
const audio = new Audio();
let playback = 0;
let script = "hiragana";
let selectedKana = "a";
let mode = "hiragana";
let round = [];
let selectedSound;
let mistakes = 0;
const matched = new Set();

function glyph(entry, type) {
  return type === "hiragana" ? entry.h : entry.k;
}

function create(tag, className, label) {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (label) element.textContent = label;
  return element;
}

function button(className, label, action) {
  const element = create("button", className, label);
  element.type = "button";
  element.addEventListener("click", action);
  return element;
}

function setPressed(data, value) {
  for (const control of document.querySelectorAll("[data-" + data + "]")) {
    control.setAttribute("aria-pressed", String(control.dataset[data] === value));
  }
}

async function play(entry, type, part = "kana") {
  const request = ++playback;
  const example = entry[type];
  const text = part === "kana" ? (entry.id === "wo" ? "お" : entry.h) : example[part === "word" ? 0 : 2];
  const filename = part === "kana" ? (entry.id === "wo" ? "o" : entry.id) : entry.id + "-" + type + "-" + part;
  audioStatus.textContent = "";
  audio.pause();
  window.speechSynthesis?.cancel();
  const unavailable = () => {
    if (request === playback) audioStatus.textContent = "暂时无法播放日语发音，请检查声音设置后重试。";
  };
  try {
    audio.src = new URL("./kana-audio/" + filename + ".mp3", import.meta.url);
    await audio.play();
  } catch {
    if (request !== playback) return;
    const voice = window.speechSynthesis?.getVoices().find((item) => /^ja(?:-|$)/i.test(item.lang));
    if (!voice) {
      unavailable();
      return;
    }
    const utterance = new SpeechSynthesisUtterance(text.replaceAll(" ", ""));
    utterance.lang = "ja-JP";
    utterance.voice = voice;
    utterance.rate = 0.86;
    utterance.onerror = unavailable;
    window.speechSynthesis.speak(utterance);
  }
}

function renderChart() {
  byElementId("chart-caption").textContent = scripts[script] + "表";
  chart.replaceChildren(...rows.map((row, index) => {
    const tr = create("tr");
    const label = rowLabels[index];
    const th = create("th", "", (script === "hiragana" ? label : String.fromCharCode(label.charCodeAt(0) + 0x60)));
    th.scope = "row";
    tr.append(th);
    for (const id of row) {
      const td = create("td");
      if (id) {
        const entry = byId.get(id);
        const control = button("", "", () => {
          selectedKana = id;
          setPressed("kana", id);
          renderDetail();
          play(entry, script);
        });
        control.dataset.kana = id;
        const character = create("span", "kana-glyph", glyph(entry, script));
        character.lang = "ja";
        control.append(character, create("small", "", entry.id));
        control.setAttribute("aria-label", glyph(entry, script) + " " + entry.id + "，播放发音");
        td.append(control);
      }
      tr.append(td);
    }
    return tr;
  }));
  setPressed("kana", selectedKana);
}

function renderDetail() {
  const entry = byId.get(selectedKana);
  const [word, wordZh, sentence, sentenceZh] = entry[script];
  const head = create("div", "kana-detail-head");
  const label = create("div");
  const character = create("h2", "", glyph(entry, script));
  character.lang = "ja";
  label.append(character, create("p", "", entry.id === "wo" ? "wo · 作助词时读 o" : entry.id));
  head.append(label, button("kana-button", "🔊 假名发音", () => play(entry, script)));

  const examples = [
    ["例词", word, wordZh, "word"],
    ["例句", sentence, sentenceZh, "sentence"],
  ].map(([title, japanese, translation, part]) => {
    const section = create("div", "kana-example");
    const heading = create("div", "kana-example-head");
    const listen = button("kana-button", "🔊 播放", () => play(entry, script, part));
    listen.setAttribute("aria-label", "播放" + title);
    heading.append(create("h3", "", title), listen);
    const text = create("p", "kana-japanese", japanese);
    text.lang = "ja";
    section.append(heading, text, create("p", "kana-translation", translation));
    return section;
  });
  detail.replaceChildren(head, ...examples);
}

function shuffle(items) {
  const shuffled = [...items];
  for (let index = shuffled.length - 1; index > 0; index--) {
    const other = Math.floor(Math.random() * (index + 1));
    [shuffled[index], shuffled[other]] = [shuffled[other], shuffled[index]];
  }
  return shuffled;
}

function announce(text, result = "") {
  feedback.textContent = text;
  feedback.dataset.result = result;
}

function newRound() {
  matched.clear();
  selectedSound = undefined;
  mistakes = 0;
  const sameSoundO = Math.random() < 0.5 ? "o" : "wo";
  const order = Math.random() < 0.5 ? ["hiragana", "katakana"] : ["katakana", "hiragana"];
  round = shuffle(kana.filter((entry) => entry.id !== sameSoundO)).slice(0, 6).map((entry, index) => ({
    entry,
    type: mode === "mixed" ? order[index % order.length] : mode,
    index,
  }));
  sounds.replaceChildren(...round.map((item) => {
    const control = button("kana-tile", "🔊 " + (item.index + 1), () => {
      selectedSound = item.index;
      updateRound();
      announce("正在配对声音 " + (item.index + 1));
      play(item.entry, item.type);
    });
    control.setAttribute("aria-label", "播放声音 " + (item.index + 1));
    return control;
  }));
  answers.replaceChildren(...shuffle(round).map((item) => {
    const control = button("kana-tile", "", () => match(item));
    const letter = create("span", "kana-glyph", glyph(item.entry, item.type));
    letter.lang = "ja";
    control.dataset.index = item.index;
    control.append(letter);
    return control;
  }));
  updateRound();
  announce("选择一个声音开始。");
}

function updateRound() {
  for (const [index, control] of Array.from(sounds.children).entries()) {
    const complete = matched.has(index);
    control.disabled = complete;
    control.setAttribute("aria-pressed", String(selectedSound === index));
    control.toggleAttribute("data-match", complete);
    control.textContent = (complete ? "✓ " : "🔊 ") + (index + 1);
    control.setAttribute("aria-label", (complete ? "已配对的声音 " : "播放声音 ") + (index + 1));
  }
  for (const control of answers.children) {
    control.disabled = matched.has(Number(control.dataset.index));
    control.toggleAttribute("data-match", control.disabled);
  }
  byElementId("game-progress").value = matched.size;
  byElementId("game-count").textContent = matched.size + " / " + round.length;
}

function match(item) {
  if (selectedSound === undefined) {
    announce("先选左边的一个声音。");
    sounds.querySelector("button:not(:disabled)")?.focus();
    return;
  }
  if (selectedSound !== item.index) {
    mistakes++;
    announce("还差一点，再听一次试试。", "wrong");
    return;
  }
  matched.add(item.index);
  selectedSound = undefined;
  updateRound();
  if (matched.size === round.length) {
    announce(mistakes ? "本轮完成！6 组都配对成功。" : "本轮全对！6 组一次配对成功。");
    byElementId("new-round").focus();
  } else {
    announce("配对成功，继续选下一个声音。");
    sounds.querySelector("button:not(:disabled)")?.focus();
  }
}

for (const control of document.querySelectorAll("[data-view]")) {
  control.addEventListener("click", () => {
    const view = control.dataset.view;
    setPressed("view", view);
    byElementId("study").hidden = view !== "study";
    byElementId("game").hidden = view !== "game";
    if (view === "game" && !round.length) newRound();
  });
}
for (const control of document.querySelectorAll("[data-script]")) {
  control.addEventListener("click", () => {
    script = control.dataset.script;
    setPressed("script", script);
    renderChart();
    renderDetail();
  });
}
for (const control of document.querySelectorAll("[data-mode]")) {
  control.addEventListener("click", () => {
    if (mode === control.dataset.mode) return;
    mode = control.dataset.mode;
    setPressed("mode", mode);
    newRound();
  });
}
byElementId("new-round").addEventListener("click", newRound);
renderChart();
renderDetail();
