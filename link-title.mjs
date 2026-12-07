export function isAutomaticTitle(entry, url) {
  return entry?.kind === "link" &&
    (entry.linkTitleMode === "automatic" || (!entry.linkTitleMode && entry.name === url.hostname));
}

function normalizeTitle(value, url) {
  if (typeof value !== "string") return "";
  const title = value.replace(/\s+/g, " ").trim()
    .replace(/_哔哩哔哩_bilibili$/i, "").trim();
  const plain = title.toLowerCase();
  if (!title || plain === url.hostname.toLowerCase() || plain === url.href.toLowerCase() ||
      /^(?:bv[0-9a-z]{10}|av\d+|just a moment[.!…]*|access denied|request blocked|出错啦[!！]?(?:\s*-\s*bilibili\.com)?|external player.*)$/i.test(title)) return "";
  return title.slice(0, 180);
}

async function read(url, signal, decode, timeout = 5500) {
  const request = new AbortController();
  const cancel = () => request.abort();
  if (signal?.aborted) return "";
  signal?.addEventListener("abort", cancel, { once:true });
  const timer = setTimeout(cancel, timeout);
  try {
    const response = await fetch(url, { signal:request.signal, credentials:"omit", referrerPolicy:"no-referrer" });
    return response.ok ? await decode(response) : "";
  } catch {
    return "";
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", cancel);
  }
}

function publicUrl(url) {
  return !url.port && /^(?:[a-z0-9-]+\.)+[a-z][a-z0-9-]+$/i.test(url.hostname) &&
    !/\.(?:localhost|local|internal|test|invalid|example|onion|lan|home|corp|intranet)$/i.test(url.hostname);
}

// Bilibili's public video endpoint returns a callback but does not allow CORS.
function readBilibiliTitle(videoId, url, signal) {
  if (signal?.aborted) return Promise.resolve("");
  const api = new URL("https://api.bilibili.com/x/web-interface/view");
  api.searchParams.set(videoId.startsWith("BV") ? "bvid" : "aid", videoId.startsWith("BV") ? videoId : videoId.slice(2));
  api.searchParams.set("jsonp", "jsonp");
  api.searchParams.set("callback", "receiveVideo");
  return new Promise(resolve => {
    const frame = document.createElement("iframe");
    frame.hidden = true;
    frame.title = "B 站标题读取";
    frame.setAttribute("sandbox", "allow-scripts");
    frame.referrerPolicy = "no-referrer";
    const finish = title => {
      clearTimeout(timer);
      window.removeEventListener("message", receive);
      signal?.removeEventListener("abort", cancel);
      frame.remove();
      resolve(title);
    };
    const cancel = () => finish("");
    const receive = event => {
      if (event.source !== frame.contentWindow || event.origin !== "null" ||
          event.data?.type !== "bilibili-link-title") return;
      finish(normalizeTitle(event.data.title, url));
    };
    const timer = setTimeout(cancel, 4500);
    window.addEventListener("message", receive);
    signal?.addEventListener("abort", cancel, { once:true });
    frame.srcdoc = `<!doctype html><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline' https://api.bilibili.com">
<script>
function sendTitle(title) { parent.postMessage({type:"bilibili-link-title", title}, "*"); }
function receiveVideo(payload) { sendTitle(payload?.code === 0 ? payload.data?.title : ""); }
const source = document.createElement("script");
source.src = ${JSON.stringify(api.href)};
source.referrerPolicy = "no-referrer";
source.onerror = () => sendTitle("");
document.head.append(source);
</script>`;
    document.body.append(frame);
  });
}

export async function readLinkTitle(url, signal) {
  const directUrl = new URL(url);
  directUrl.hash = "";
  const isBilibili = /^(?:(?:www|m)\.)?bilibili\.com$/i.test(url.hostname);
  const video = isBilibili && url.pathname.match(/^\/video\/(BV[A-Za-z0-9]{10}|av\d+)(?:\/|$)/);
  const title = video ? await readBilibiliTitle(video[1], url, signal) : await read(directUrl, signal, async response => {
    if (!response.headers.get("content-type")?.includes("text/html")) return "";
    const template = document.createElement("template");
    template.innerHTML = await response.text();
    return normalizeTitle(template.content.querySelector('meta[property="og:title"]')?.content, url) ||
      normalizeTitle(template.content.querySelector("title")?.textContent, url);
  }, 2500);
  if (title || signal?.aborted || !publicUrl(url) || (url.search && !video)) return title;

  const publicPage = video ? new URL("/video/" + video[1] + "/", "https://www.bilibili.com/") : directUrl;
  const metadata = new URL("https://api.microlink.io/");
  metadata.searchParams.set("url", publicPage.href);
  return read(metadata, signal, async response => {
    const payload = await response.json();
    return payload.status === "success" ? normalizeTitle(payload.data?.title, url) : "";
  });
}
