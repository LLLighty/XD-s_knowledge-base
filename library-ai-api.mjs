export const providers = {
  openai:{name:"OpenAI",base:"https://api.openai.com/v1",example:"gpt-5-mini",protocol:"responses"},
  anthropic:{name:"Anthropic Claude",base:"https://api.anthropic.com/v1",example:"claude-sonnet-4-6",protocol:"anthropic"},
  gemini:{name:"Google Gemini",base:"https://generativelanguage.googleapis.com/v1beta",example:"gemini-2.5-flash",protocol:"gemini"},
  deepseek:{name:"DeepSeek",base:"https://api.deepseek.com",example:"deepseek-flash",protocol:"chat"},
  openrouter:{name:"OpenRouter",base:"https://openrouter.ai/api/v1",example:"openai/gpt-5-mini",protocol:"chat"},
  custom:{name:"自定义 OpenAI 兼容接口",base:"",example:"服务商提供的模型 ID",protocol:"chat"}
};

function prepareService({provider,base,token}) {
  const preset = Object.hasOwn(providers,provider) ? providers[provider] : null;
  if (!preset) throw new Error("请选择模型服务。");
  if (!token || /[\s\u0000-\u001f]/.test(token)) throw new Error("请填写完整的 API 令牌。");
  let url;
  try { url = new URL(base || preset.base); } catch { throw new Error("请填写有效的 API 基础地址。"); }
  const loopback = url.protocol === "http:" && ["localhost","127.0.0.1","[::1]"].includes(url.hostname);
  if ((!loopback && url.protocol !== "https:") || url.username || url.password || url.search || url.hash) {
    throw new Error("请使用 HTTPS 基础地址，或本机回环地址。地址中不要带令牌或查询参数。");
  }
  const address = url.href.replace(/\/+$/,"");
  return {provider,protocol:preset.protocol,base:address,token};
}

function cleanId(value,protocol) {
  if (typeof value !== "string" || value.length > 150 || /[\s\u0000-\u001f]/.test(value)) return "";
  if (protocol !== "gemini") return value;
  const id = value.replace(/^models\//,"");
  return /^[a-z0-9._-]+$/i.test(id) ? id : "";
}

export function prepareConnection(options) {
  const service = prepareService(options);
  const model = cleanId(options.model,service.protocol);
  if (!model) throw new Error("请从列表中选择模型。");
  return {...service,model};
}

function authorization(protocol,token) {
  if (protocol === "anthropic") return {
    "x-api-key":token,
    "anthropic-version":"2023-06-01",
    "anthropic-dangerous-direct-browser-access":"true"
  };
  if (protocol === "gemini") return {"x-goog-api-key":token};
  return {Authorization:"Bearer " + token};
}

export async function readModels(options,signal) {
  const {base,protocol,provider,token} = prepareService(options);
  const root = base.replace(/\/chat\/completions$/,"");
  const accountPath = provider === "openrouter" && root === providers.openrouter.base;
  const url = new URL(root + (accountPath ? "/models/user" : "/models"));
  const nextKey = protocol === "anthropic" ? "after_id" : protocol === "gemini" ? "pageToken" : "";
  if (protocol === "anthropic") url.searchParams.set("limit","100");
  if (protocol === "gemini") url.searchParams.set("pageSize","100");
  const found = new Map();
  const cursors = new Set();
  for (;;) {
    let response;
    try {
      response = await fetch(url,{
        headers:authorization(protocol,token),credentials:"omit",redirect:"error",referrerPolicy:"no-referrer",cache:"no-store",signal
      });
    } catch (error) {
      if (signal.aborted) throw error;
      throw new Error("模型列表接口不可达，或未允许网页跨域读取。");
    }
    if (response.status === 401 || response.status === 403) throw new Error("无法读取模型，请检查令牌权限。");
    if (!response.ok) throw new Error("模型列表读取失败（HTTP " + response.status + "）。");
    const result = await response.json();
    const rows = protocol === "gemini" ? result?.models : result?.data;
    if (!Array.isArray(rows)) throw new Error("接口没有返回可识别的模型列表。");
    for (const row of rows) {
      const id = cleanId(protocol === "gemini" ? row?.name : row?.id,protocol);
      if (!id || found.has(id)) continue;
      if (protocol === "gemini" && !row.supportedGenerationMethods?.includes("generateContent")) continue;
      const modes = row.architecture?.output_modalities ?? row.output_modalities;
      if (Array.isArray(modes) && !modes.includes("text")) continue;
      if (provider === "openai" && /embedding|moderation|realtime|whisper|transcribe|tts|dall-e|image|audio|sora/i.test(id)) continue;
      const name = (protocol === "gemini" ? row.displayName : row.display_name ?? row.name);
      found.set(id,{id,name:typeof name === "string" ? name.trim().slice(0,120) : ""});
    }
    const cursor = protocol === "gemini" ? result.nextPageToken :
      protocol === "anthropic" && result.has_more ? result.last_id : "";
    if (!nextKey || typeof cursor !== "string" || !cursor || cursors.has(cursor)) break;
    cursors.add(cursor);
    url.searchParams.set(nextKey,cursor);
  }
  return [...found.values()];
}

function makeRequest(connection,system,messages) {
  const {protocol,model,base,token} = connection;
  const headers = {"Content-Type":"application/json",...authorization(protocol,token)};
  const systemField = key => system ? {[key]:system} : {};
  if (protocol === "responses") {
    return {url:base+"/responses",headers,body:{model,...systemField("instructions"),input:messages,store:false,max_output_tokens:1600}};
  }
  if (protocol === "anthropic") {
    return {url:base+"/messages",headers,body:{model,...systemField("system"),messages,max_tokens:1600}};
  }
  if (protocol === "gemini") {
    return {url:base+"/models/"+encodeURIComponent(model)+":generateContent",headers,body:{
      ...(system && {systemInstruction:{parts:[{text:system}]}}),
      contents:messages.map(item=>({role:item.role === "assistant" ? "model" : "user",parts:[{text:item.content}]})),
      generationConfig:{maxOutputTokens:1800}
    }};
  }
  const path = base.endsWith("/chat/completions") ? base : base+"/chat/completions";
  const chat = system ? [{role:"system",content:system},...messages] : messages;
  return {url:path,headers,body:{model,messages:chat,stream:false}};
}

function responseText(protocol,data) {
  if (protocol === "responses") return data.output?.flatMap(item=>item.type === "message" && Array.isArray(item.content) ? item.content : [])
    .filter(item=>item.type === "output_text" || item.type === "refusal").map(item=>item.text ?? item.refusal).filter(Boolean).join("\n") ?? "";
  if (protocol === "anthropic") return data.content?.filter(item=>item.type === "text").map(item=>item.text).join("\n") ?? "";
  if (protocol === "gemini") return data.candidates?.[0]?.content?.parts?.filter(part=>!part.thought).map(part=>part.text).filter(Boolean).join("\n") ?? "";
  const body = data.choices?.[0]?.message?.content;
  return typeof body === "string" ? body : Array.isArray(body) ? body.map(item=>item.text).filter(Boolean).join("\n") : "";
}

export async function askModel(connection,system,messages,signal) {
  const request = makeRequest(connection,system,messages);
  let response;
  try {
    response = await fetch(request.url,{
      method:"POST",headers:request.headers,body:JSON.stringify(request.body),
      credentials:"omit",redirect:"error",referrerPolicy:"no-referrer",cache:"no-store",signal
    });
  } catch (failure) {
    if (signal.aborted) throw signal.reason ?? failure;
    throw new Error("服务暂时不可达，或该接口未允许网页直接访问（CORS）。请核对地址，或使用你自己的兼容代理。");
  }
  if (!response.ok) {
    if (response.status === 401 || response.status === 403) throw new Error("模型服务拒绝授权，请检查令牌、模型权限和账户状态。");
    if (response.status === 404) throw new Error("未找到接口或模型，请核对 API 地址和模型 ID。");
    if (response.status === 429) throw new Error("模型服务限流或额度不足，请检查账户额度后重试。");
    throw new Error("模型服务请求失败（HTTP " + response.status + "）。请检查模型和接口配置。");
  }
  const payload = await response.json();
  const result = responseText(connection.protocol,payload);
  if (!result.trim()) throw new Error("模型没有返回可读文字。请换个问题或检查模型配置。");
  return result.trim();
}
