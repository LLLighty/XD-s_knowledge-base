import { askModel, prepareConnection, providers, readModels } from "./library-ai-api.mjs?v=plain-chat-1";
import { instructions, promptWithSources, selectSources } from "./library-ai-skills.mjs";
import { connectNotePin } from "./lesson-note-pin.mjs?v=assistant-window-1";
import { connectAssistantResize } from "./library-ai-resize.mjs";

const markup = `
  <div class="dialog-header ai-header">
    <div><h2 id="ai-heading">知识库助手</h2><p id="ai-connection-state" class="help"></p></div>
    <div class="ai-header-actions">
      <button type="button" class="subtle" data-ai="reset">清空对话</button>
      <button type="button" class="icon ai-pin" data-ai="pin" aria-label="置顶助手" aria-pressed="false" title="置顶助手"><svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M15.5 3.5l5 5-2.1 1.2-2.4 4.9.4 2.5-1 1-3.8-3.8L6 19l1-2.6 3.4-3.4-3.8-3.8 1-1 2.5.4 4.9-2.4z"/></svg></button>
      <button type="button" class="icon" data-ai="close" aria-label="关闭 AI 对话">×</button>
    </div>
  </div>
  <div class="ai-top-controls">
    <label>模型连接<select data-ai="connection" aria-label="模型连接"></select></label>
    <button type="button" class="secondary" data-ai="connect" aria-expanded="false" aria-controls="ai-config">连接设置</button>
  </div>
  <form id="ai-config" class="ai-config" data-ai="config" hidden>
    <div class="ai-config-fields">
      <label>服务<select name="provider"></select></label>
      <label>模型<select name="model" required></select></label>
    </div>
    <label class="ai-proxy" data-ai="proxy-choice"><input name="proxy" type="checkbox"> 使用自己的代理地址</label>
    <label data-ai="custom-address">API 基础地址<input name="base" type="url" autocomplete="off" placeholder="https://你的服务地址/v1"></label>
    <label>API 令牌<input name="token" type="password" autocomplete="new-password" spellcheck="false" required></label>
    <div class="ai-model-tools"><button type="button" class="secondary" data-ai="read-models">读取可用模型</button><p class="help" data-ai="model-status" role="status"></p></div>
    <p class="help" data-ai="destination"></p>
    <p class="help">令牌只保留在当前页面，刷新后需重新填写。请求直接发往所选服务，可能产生 API 费用。</p>
    <div class="button-row"><button type="submit" class="primary">添加连接</button><button type="button" class="secondary" data-ai="disconnect" disabled>移除当前连接</button></div>
  </form>
  <div class="ai-conversation" data-ai="conversation">
    <section class="ai-example" data-ai="example" aria-label="示例对话"></section>
    <div class="ai-transcript" role="log" aria-label="对话记录" aria-live="polite" aria-relevant="additions text"></div>
  </div>
  <section class="ai-review" data-ai="review" hidden>
    <h3>确认发送资料</h3>
    <p class="help" data-ai="review-hint"></p>
    <div class="ai-source-preview" data-ai="preview"></div>
    <div class="button-row"><button type="button" class="primary" data-ai="approve">确认发送</button><button type="button" class="secondary" data-ai="cancel-review">取消</button></div>
  </section>
  <p class="help ai-status" data-ai="status" role="status"></p>
  <form data-ai="composer" class="ai-composer">
    <div class="ai-composer-tools"><label>回答范围<select name="skill">
      <option value="general">通用对话</option>
      <option value="website">网页使用帮助</option>
      <option value="search">搜索知识库</option>
      <option value="note">总结当前笔记</option>
    </select></label><span class="help ai-keyboard-hint" id="ai-keyboard-hint">Enter 发送 · Shift + Enter 换行</span></div>
    <div class="ai-compose-row">
      <textarea name="question" aria-label="消息" aria-describedby="ai-keyboard-hint" rows="2" maxlength="5000" placeholder="输入消息…" required></textarea>
      <button type="submit" class="primary">发送</button><button type="button" class="secondary" data-ai="stop" hidden>停止</button>
    </div>
  </form>`;

function node(tag,text,className) {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (text) element.textContent = text;
  return element;
}

export function connectLibraryAI({data,openSource}) {
  const trigger = node("button","","ai-bubble");
  trigger.id = "library-ai-bubble";
  trigger.type = "button";
  trigger.innerHTML = '<svg aria-hidden="true" viewBox="0 0 24 24" width="21" height="21" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M20.5 11.5a7.5 7.5 0 0 1-7.5 7.5h-2.5L6 22v-3.7A7.5 7.5 0 0 1 10 4h3a7.5 7.5 0 0 1 7.5 7.5Z"/><path d="M9.5 11.5h.1m3.1 0h.1m3.1 0h.1" stroke-linecap="round"/></svg><span>AI 助手</span>';
  trigger.setAttribute("aria-label","打开知识库 AI 助手");
  trigger.setAttribute("aria-haspopup","dialog");
  const dialog = node("dialog");
  dialog.id = "library-ai-dialog";
  dialog.setAttribute("aria-labelledby","ai-heading");
  dialog.innerHTML = markup;
  document.body.append(trigger,dialog);
  const get = key => dialog.querySelector('[data-ai="'+key+'"]');
  const config = get("config");
  const composer = get("composer");
  const picker = get("connection");
  const conversation = get("conversation");
  const transcript = dialog.querySelector(".ai-transcript");
  const message = composer.elements.question;
  const skill = composer.elements.skill;
  const connections = new Map();
  let active = "";
  let pending = null;
  let request = null;
  let lookup;
  let debounce;

  connectAssistantResize(dialog);
  const pin = connectNotePin({
    panel:dialog,button:get("pin"),status:get("status"),
    itemName:"助手",windowTitle:"知识库助手",windowClass:"floating-library-ai",
    windowSize() {
      const {width,height} = dialog.getBoundingClientRect();
      return {width:Math.round(width),height:Math.round(height)};
    },
    canPin:() => dialog.open,
    beforeMove:() => dialog.close(),
    onMove(pinned) {
      if (pinned) dialog.show();
      else if (!dialog.open) dialog.showModal();
      get("pin").focus({preventScroll:true});
    }
  });

  function closeAssistant() {
    pin.close();
    dialog.close();
  }

  for (const [id,provider] of Object.entries(providers)) config.elements.provider.add(new Option(provider.name,id));
  function configurationHint() {
    const preset = providers[config.elements.provider.value];
    const custom = !preset.base || config.elements.proxy.checked;
    get("proxy-choice").hidden = !preset.base;
    get("custom-address").hidden = !custom;
    config.elements.base.required = custom;
    get("destination").textContent = custom ? "填写你信任的兼容接口地址。令牌与请求将发到此地址。" : "请求地址 " + preset.base;
  }
  function presetModels() {
    const id = config.elements.provider.value;
    const example = id === "custom" ? "" : providers[id].example;
    return example ? [{id:example,name:"常用模型"}] : [];
  }

  function populateModels(items,preferred = "") {
    const field = config.elements.model;
    field.replaceChildren(new Option(items.length ? "请选择模型" : "填令牌后读取模型",""),...items.map(item =>
      new Option(item.name && item.name !== item.id ? item.name + " · " + item.id : item.id,item.id)));
    field.value = items.some(item=>item.id === preferred) ? preferred : "";
  }

  function stopLookup() {
    clearTimeout(debounce);
    if (lookup) {
      lookup.abort();
      get("model-status").textContent = "已取消读取模型列表。";
    }
    lookup = undefined;
    get("read-models").textContent = "读取可用模型";
  }

  const serviceOptions = () => ({
    provider:config.elements.provider.value,
    base:get("custom-address").hidden ? "" : config.elements.base.value.trim(),
    token:config.elements.token.value.trim()
  });

  function onServiceEdited() {
    stopLookup();
    configurationHint();
    populateModels(presetModels());
    get("model-status").textContent = "填写令牌后可读取账号模型列表。";
  }

  async function loadModels(explicit = false) {
    stopLookup();
    const options = serviceOptions();
    const status = get("model-status");
    if (!options.token || (!get("custom-address").hidden && !options.base)) {
      if (explicit) status.textContent = "请先填写令牌和所需的 API 地址。";
      return;
    }
    const controller = new AbortController();
    lookup = controller;
    const timer = setTimeout(() => controller.abort(new Error("读取模型列表超时，请重试。")),16000);
    const preferred = config.elements.model.value;
    get("read-models").textContent = "重新读取";
    status.textContent = "正在读取模型列表…";
    try {
      const models = await readModels(options,controller.signal);
      if (lookup !== controller) return;
      populateModels(models,preferred);
      status.textContent = models.length ? `已读取 ${models.length} 个模型，请在下拉列表选择。` : "服务未返回可用于文字对话的模型。";
    } catch (error) {
      if (lookup !== controller) return;
      const fallback = presetModels();
      populateModels(fallback,preferred);
      const detail = controller.signal.reason?.message || error.message || "暂时无法读取模型。";
      status.textContent = detail + (fallback.length ? " 可尝试下拉框里的常用模型。" : "");
    } finally {
      clearTimeout(timer);
      if (lookup === controller) {
        lookup = undefined;
        get("read-models").textContent = "重新读取";
      }
    }
  }

  config.elements.token.addEventListener("input",() => {
    stopLookup();
    populateModels(presetModels());
    get("model-status").textContent = "";
    if (config.elements.token.value.trim()) debounce = setTimeout(() => void loadModels(),700);
  });
  const endpointEdited = () => {
    const hadToken = Boolean(config.elements.token.value);
    config.elements.token.value = "";
    onServiceEdited();
    if (hadToken) get("model-status").textContent = "服务地址已更改，请重新填写该服务的令牌。";
  };
  config.elements.base.addEventListener("input",endpointEdited);
  get("read-models").addEventListener("click",() => void loadModels(true));

  function setConfig(show) {
    config.hidden = !show;
    if (!show) stopLookup();
    dialog.classList.toggle("ai-show-config",show);
    get("connect").setAttribute("aria-expanded",String(show));
  }
  function tell(text = "") { get("status").textContent = text; }
  function hideReview() {
    pending = null;
    get("review").hidden = true;
    get("preview").replaceChildren();
    composer.querySelector('[type=submit]').disabled = Boolean(request);
  }

  function updateConnections() {
    picker.replaceChildren(new Option(connections.size ? "选择连接" : "尚未添加连接",""),
      ...Array.from(connections,([id,connection])=>new Option(providers[connection.provider].name+" · "+connection.model,id)));
    picker.value = active;
    const connection = connections.get(active);
    dialog.querySelector("#ai-connection-state").textContent = connection ? new URL(connection.base).host : "连接模型后开始对话";
    picker.disabled = Boolean(request) || !connections.size;
    get("disconnect").disabled = Boolean(request) || !connection;
    const sendButton = composer.querySelector('[type=submit]');
    sendButton.disabled = Boolean(request || pending);
    sendButton.textContent = connection ? "发送" : "连接模型";
    sendButton.formNoValidate = !connection;
    sendButton.hidden = Boolean(request);
    get("stop").hidden = !request;
    get("reset").disabled = Boolean(request) || !connection?.history.length;
    config.querySelector('[type=submit]').disabled = Boolean(request);
    drawTranscript();
  }

  function sourceButton(item,index) {
    const control = node("button",`[${index+1}] ${item.title}`,"secondary ai-source-link");
    control.type = "button";
    control.addEventListener("click",() => {
      closeAssistant();
      void openSource(item);
    });
    return control;
  }

  function chatMessage(role,text) {
    const user = role === "user";
    const item = node("article","","ai-turn ai-turn-"+role);
    item.append(node("div",user ? "你" : "助手","ai-sender"),
      node("div",text,"ai-message ai-"+role));
    return item;
  }

  function drawExample() {
    const actions = node("div","","ai-starters");
    const prompts = [
      ["website","怎么给 PDF 添加批注？","PDF 批注"],
      ["search","找一下包含「日语」的资料。","搜索资料"],
      ["note","请总结这条笔记的重点。","总结当前笔记"]
    ];
    for (const [mode,question,label] of prompts) {
      const button = node("button",label,"secondary");
      button.type = "button";
      button.addEventListener("click",() => {
        skill.value = mode;
        skill.dispatchEvent(new Event("change"));
        message.value = question;
        message.focus({preventScroll:true});
      });
      actions.append(button);
    }
    get("example").append(node("p","示例对话","ai-example-label"),
      chatMessage("user",prompts[0][1]),
      chatMessage("assistant","在 PDF 附件里点「阅读与批注」，用工具栏添加高亮、圈画或标签笔记。"),
      actions);
  }

  function drawTranscript() {
    const history = connections.get(active)?.history ?? [];
    const elements = history.flatMap(turn => {
      const user = chatMessage("user",turn.question);
      const assistant = chatMessage("assistant",turn.answer);
      if (turn.sources.length) {
        const links = node("div","","ai-sources");
        links.append(...turn.sources.map(sourceButton));
        assistant.querySelector(".ai-message").append(links);
      }
      return [user,assistant];
    });
    if (request) elements.push(chatMessage("user",request.question),
      chatMessage("assistant","正在回复…"));
    get("example").hidden = elements.length > 0;
    transcript.replaceChildren(...elements);
    conversation.scrollTop = 0;
    const latest = elements.at(-1);
    if (latest) {
      const top = latest.getBoundingClientRect().top - conversation.getBoundingClientRect().top;
      conversation.scrollTop = Math.min(conversation.scrollHeight - conversation.clientHeight, Math.max(0,top-15));
    }
  }

  function review(question,sources) {
    pending = {question,sources,mode:skill.value,connection:active};
    const connection = connections.get(active);
    get("review-hint").textContent = `将把以下 ${sources.length} 条资料的摘录，连同问题发给 ${new URL(connection.base).host}。`;
    get("preview").replaceChildren(...sources.map((source,index) => {
      const item = node("details");
      item.open = index === 0;
      item.append(node("summary",`[${index+1}] ${source.title}`),
        node("p",[source.module,source.tab,...(source.tags ?? []).map(tag=>"#"+tag)].filter(Boolean).join(" · "),"help"),
        node("p",source.text || "无正文摘录。","ai-preview-text"));
      return item;
    }));
    get("review").hidden = false;
    composer.querySelector('[type=submit]').disabled = true;
    get("approve").focus({preventScroll:true});
  }

  async function send(question,sources,mode) {
    const connection = connections.get(active);
    if (!connection || request) return;
    hideReview();
    const abort = new AbortController();
    const timer = setTimeout(() => abort.abort(new Error("请求超时，请稍后重试。")),75_000);
    // Keep general chat isolated from turns answered using knowledge base instructions or excerpts.
    const scope = sources.length ? "sources" : mode;
    const history = connection.history.filter(turn => turn.scope === scope).slice(-5).flatMap(turn => [
      {role:"user",content:turn.question},
      {role:"assistant",content:turn.answer.slice(0,2200)}
    ]);
    request = {abort,question};
    message.value = "";
    tell();
    updateConnections();
    message.focus({preventScroll:true});
    try {
      const answer = await askModel(connection,mode === "general" ? undefined : instructions,[...history,{role:"user",content:promptWithSources(question,sources)}],abort.signal);
      connection.history.push({question,answer,scope,sources:sources.map(({id,kind,title})=>({id,kind,title}))});
      tell("");
    } catch (failure) {
      if (!message.value) message.value = question;
      tell(failure.name === "AbortError" ? "已停止请求。" : failure.message || "请求失败，请稍后重试。");
    } finally {
      clearTimeout(timer);
      request = null;
      updateConnections();
    }
  }

  function open(mode) {
    if (mode) {
      skill.value = mode;
      skill.dispatchEvent(new Event("change"));
    }
    if (mode === "note" && !message.value) message.value = "请总结这条笔记的重点。";
    if (!dialog.open) {
      dialog.showModal();
      drawTranscript();
    }
    if (pin.isPinned()) dialog.ownerDocument.defaultView.focus();
    if (mode || connections.has(active)) message.focus({preventScroll:true});
    else get("connect").focus({preventScroll:true});
  }

  trigger.addEventListener("click",() => open());
  get("close").addEventListener("click",closeAssistant);
  get("connect").addEventListener("click",() => {
    setConfig(config.hidden);
    if (!config.hidden) config.elements.provider.focus({preventScroll:true});
  });
  get("stop").addEventListener("click",() => request?.abort.abort());
  get("cancel-review").addEventListener("click",() => { hideReview(); message.focus(); });
  get("approve").addEventListener("click",() => {
    if (pending?.connection === active) void send(pending.question,pending.sources,pending.mode);
  });
  get("reset").addEventListener("click",() => {
    if (request || !connections.has(active)) return;
    connections.get(active).history = [];
    hideReview();
    tell("");
    updateConnections();
  });
  config.elements.provider.addEventListener("change",() => {
    config.elements.proxy.checked = false;
    config.elements.base.value = "";
    endpointEdited();
  });
  config.elements.proxy.addEventListener("change",endpointEdited);
  picker.addEventListener("change",() => {
    if (request) return;
    active = picker.value;
    hideReview();
    message.value = "";
    tell("");
    updateConnections();
  });
  get("disconnect").addEventListener("click",() => {
    if (request) return;
    connections.delete(active);
    active = connections.keys().next().value ?? "";
    hideReview();
    message.value = "";
    tell("当前连接已移除。");
    if (!active) setConfig(true);
    updateConnections();
  });
  config.addEventListener("submit",event => {
    event.preventDefault();
    if (request) return;
    try {
      const connection = prepareConnection({
        ...serviceOptions(),model:config.elements.model.value
      });
      config.elements.token.value = "";
      active = crypto.randomUUID();
      connections.set(active,{...connection,history:[]});
      hideReview();
      setConfig(false);
      updateConnections();
      tell("已添加连接。发送第一条消息时验证令牌和模型。");
      message.focus();
    } catch (error) { tell(error.message); }
  });
  message.addEventListener("input",() => { hideReview(); tell(); });
  message.addEventListener("keydown",event => {
    if (event.key !== "Enter" || event.shiftKey || event.isComposing || event.keyCode === 229) return;
    event.preventDefault();
    if (request || pending || !message.value.trim()) return;
    composer.requestSubmit();
  });
  skill.addEventListener("change",() => {
    hideReview();
    const phrases = {general:"输入消息…",website:"例如：怎么给 PDF 添加批注？",search:"输入关键词，例如：战斗系统或日语语法",note:"例如：总结当前笔记的重点"};
    message.placeholder = phrases[skill.value];
  });
  dialog.addEventListener("close",() => {
    if (dialog.open) return;
    hideReview();
    stopLookup();
  });
  composer.addEventListener("submit",event => {
    event.preventDefault();
    if (request || pending) return;
    if (!connections.has(active)) {
      setConfig(true);
      config.elements.provider.focus({preventScroll:true});
      return;
    }
    const question = message.value.trim();
    if (!question) return;
    const mode = skill.value;
    const needsSources = mode === "search" || mode === "note";
    const sources = needsSources ? selectSources(mode,question,data()) : [];
    if (needsSources && !sources.length) {
      tell(skill.value === "note" ? "请先打开一条笔记，再点笔记里的「问 AI」。" : "没有匹配的资料，请试试更具体的关键词。");
      return;
    }
    if (sources.length) review(question,sources);
    else void send(question,[],mode);
  });

  drawExample();
  onServiceEdited();
  updateConnections();
  return {open};
}
