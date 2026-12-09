import { askModel, prepareConnection, providers, readModels } from "./library-ai-api.mjs?v=model-picker-1";
import { instructions, promptWithSources, selectSources } from "./library-ai-skills.mjs";

const markup = `
  <div class="dialog-header ai-header">
    <div><h2 id="ai-heading">知识库助手</h2><p id="ai-connection-state" class="help"></p></div>
    <button type="button" class="icon" data-ai="close" aria-label="关闭 AI 对话">×</button>
  </div>
  <div class="ai-top-controls">
    <label>模型连接<select data-ai="connection" aria-label="模型连接"></select></label>
    <button type="button" class="secondary" data-ai="connect" aria-expanded="true">连接设置</button>
  </div>
  <form class="ai-config" data-ai="config">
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
  <div class="ai-transcript" role="log" aria-label="对话记录" aria-live="polite"></div>
  <section class="ai-review" data-ai="review" hidden>
    <h3>确认发送资料</h3>
    <p class="help" data-ai="review-hint"></p>
    <div class="ai-source-preview" data-ai="preview"></div>
    <div class="button-row"><button type="button" class="primary" data-ai="approve">确认发送</button><button type="button" class="secondary" data-ai="cancel-review">取消</button></div>
  </section>
  <p class="help ai-status" data-ai="status" role="status"></p>
  <form data-ai="composer" class="ai-composer">
    <label>技能<select name="skill">
      <option value="website">网页使用帮助 / 通用聊天</option>
      <option value="search">搜索知识库</option>
      <option value="note">总结当前笔记</option>
    </select></label>
    <label>消息<textarea name="question" rows="2" maxlength="5000" placeholder="例如：怎么给 PDF 添加批注？" required></textarea></label>
    <div class="button-row"><button type="submit" class="primary">发送</button><button type="button" class="secondary" data-ai="stop" hidden>停止</button><button type="button" class="subtle" data-ai="reset">清空对话</button></div>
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
  const transcript = dialog.querySelector(".ai-transcript");
  const message = composer.elements.question;
  const skill = composer.elements.skill;
  const connections = new Map();
  let active = "";
  let pending = null;
  let request = null;
  let lookup;
  let debounce;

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
    get("connect").setAttribute("aria-expanded",String(show));
  }
  function tell(text = "") { get("status").textContent = text; }
  function hideReview() {
    pending = null;
    get("review").hidden = true;
    get("preview").replaceChildren();
  }

  function updateConnections() {
    picker.replaceChildren(new Option(connections.size ? "选择连接" : "尚未添加连接",""),
      ...Array.from(connections,([id,connection])=>new Option(providers[connection.provider].name+" · "+connection.model,id)));
    picker.value = active;
    const connection = connections.get(active);
    dialog.querySelector("#ai-connection-state").textContent = connection ? new URL(connection.base).host : "添加模型服务的 API 令牌即可开始。";
    picker.disabled = Boolean(request) || !connections.size;
    get("disconnect").disabled = Boolean(request) || !connection;
    composer.querySelector('[type=submit]').disabled = Boolean(request) || !connection;
    get("stop").hidden = !request;
    get("reset").disabled = Boolean(request) || !connection?.history.length;
    config.querySelector('[type=submit]').disabled = Boolean(request);
    drawTranscript();
  }

  function sourceButton(item,index) {
    const control = node("button",`[${index+1}] ${item.title}`,"secondary ai-source-link");
    control.type = "button";
    control.addEventListener("click",() => {
      dialog.close();
      void openSource(item);
    });
    return control;
  }

  function drawTranscript() {
    const history = connections.get(active)?.history ?? [];
    const elements = history.flatMap(turn => {
      const user = node("article",turn.question,"ai-message ai-user");
      user.setAttribute("aria-label","你");
      const assistant = node("article",turn.answer,"ai-message ai-assistant");
      assistant.setAttribute("aria-label","助手");
      if (turn.sources.length) {
        const links = node("div","","ai-sources");
        links.append(...turn.sources.map(sourceButton));
        assistant.append(links);
      }
      return [user,assistant];
    });
    if (request) elements.push(node("article",request.question,"ai-message ai-user"));
    if (!elements.length) elements.push(node("p","可以问网页怎么用，也可以先选择「搜索知识库」或「总结当前笔记」。","help"));
    transcript.replaceChildren(...elements);
    transcript.scrollTop = transcript.scrollHeight;
  }

  function review(question,sources) {
    pending = {question,sources,connection:active};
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
    get("approve").focus({preventScroll:true});
  }

  async function send(question,sources) {
    const connection = connections.get(active);
    if (!connection || request) return;
    hideReview();
    const abort = new AbortController();
    const timer = setTimeout(() => abort.abort(new Error("请求超时，请稍后重试。")),75_000);
    // General chat never replays answers derived from separately authorized notes.
    const usesSources = sources.length > 0;
    const history = connection.history.filter(turn => Boolean(turn.sources.length) === usesSources).slice(-5).flatMap(turn => [
      {role:"user",content:turn.question},
      {role:"assistant",content:turn.answer.slice(0,2200)}
    ]);
    request = {abort,question};
    message.value = "";
    tell("正在等待模型回复…");
    updateConnections();
    try {
      const answer = await askModel(connection,instructions,[...history,{role:"user",content:promptWithSources(question,sources)}],abort.signal);
      connection.history.push({question,answer,sources:sources.map(({id,kind,title})=>({id,kind,title}))});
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
    if (mode) skill.value = mode;
    if (mode === "note" && !message.value) message.value = "请总结这条笔记的重点。";
    if (!dialog.open) dialog.showModal();
    if (connections.has(active)) message.focus();
    else config.elements.provider.focus();
  }

  trigger.addEventListener("click",() => open());
  get("close").addEventListener("click",() => dialog.close());
  get("connect").addEventListener("click",() => setConfig(config.hidden));
  get("stop").addEventListener("click",() => request?.abort.abort());
  get("cancel-review").addEventListener("click",() => { hideReview(); message.focus(); });
  get("approve").addEventListener("click",() => {
    if (pending?.connection === active) void send(pending.question,pending.sources);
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
  message.addEventListener("input",hideReview);
  skill.addEventListener("change",() => {
    hideReview();
    const phrases = {website:"例如：怎么给 PDF 添加批注？",search:"输入关键词，例如：战斗系统或日语语法",note:"例如：总结当前笔记的重点"};
    message.placeholder = phrases[skill.value];
  });
  dialog.addEventListener("close",() => { hideReview(); stopLookup(); });
  composer.addEventListener("submit",event => {
    event.preventDefault();
    if (request || !connections.has(active)) return;
    const question = message.value.trim();
    if (!question) return;
    const sources = selectSources(skill.value,question,data());
    if (skill.value !== "website" && !sources.length) {
      tell(skill.value === "note" ? "请先打开一条笔记，再点笔记里的「问 AI」。" : "没有匹配的资料，请试试更具体的关键词。");
      return;
    }
    if (sources.length) review(question,sources);
    else void send(question,[]);
  });

  onServiceEdited();
  updateConnections();
  return {open};
}
