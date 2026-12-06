import { pack, restoreSnapshot, snapshot, syncDirection, unpack } from "./sync-data.mjs?v=study-workspace-1";
import { github } from "./sync-github.mjs";

const $ = id => document.getElementById(id);
const dialog = $("sync-dialog");
const tokenField = $("sync-token");
const baselineKey = "covered-snow-sync:LLLighty/covered-snow-data:v1";
let client = null;
let busy = false;
let conflict = null;

function message(text) {
  $("sync-message").textContent = text;
}

function update() {
  $("sync-connect").hidden = Boolean(client);
  $("sync-connected").hidden = !client;
  $("sync-conflict").hidden = !conflict;
  for (const button of dialog.querySelectorAll("button:not(.close)")) button.disabled = busy;
  tokenField.disabled = busy;
}

function confirmed(choice) {
  return window.confirm(choice === "upload"
    ? "将用这台电脑的资料替换云端版本。确定继续？"
    : "将用云端版本替换这台电脑的资料。确定继续？");
}

async function sync(forced) {
  if (busy || !client) return;
  busy = true;
  const priorConflict = conflict;
  if (!forced) conflict = null;
  update();
  message("正在检查本机与云端版本…");
  try {
    const [before, remote] = await Promise.all([snapshot(), client.head()]);
    const local = await pack(before);
    const baseline = localStorage.getItem(baselineKey);
    let direction = syncDirection(local, remote.sha, baseline);
    if (forced) {
      if (priorConflict?.local !== local.sha || priorConflict?.remote !== remote.sha) {
        conflict = null;
        message("资料已在其他页面或电脑上发生变化。请再点一次「立即同步」。");
        return;
      }
      direction = forced;
    }
    if (direction === "conflict") {
      conflict = { local:local.sha, remote:remote.sha };
      message("这台电脑和云端都有尚未合并的修改。");
      return;
    }
    if (direction === "upload") {
      await client.upload(local, remote, message);
      localStorage.setItem(baselineKey, local.sha);
      message("已将这台电脑的资料同步到云端。");
    } else if (direction === "download") {
      let count = 0;
      if (!remote.manifest) {
        message("云端没有可恢复的资料。这台电脑的内容已保留。");
        return;
      }
      const data = await unpack(remote.manifest, sha => {
        message("正在读取云端附件 " + (++count) + "…");
        return client.readBlob(sha);
      });
      if ((await pack(await snapshot())).sha !== local.sha) {
        conflict = null;
        message("这台电脑上的资料在同步时发生了变化，已保留修改。请再点一次「立即同步」。");
        return;
      }
      await restoreSnapshot(data, before);
      localStorage.setItem(baselineKey, remote.sha);
      window.dispatchEvent(new Event("library-sync-restored"));
      message("已恢复云端资料。若另有打开的日语学习页面，请刷新后查看。");
    } else {
      if (remote.sha) localStorage.setItem(baselineKey, remote.sha);
      message(remote.sha ? "本机与云端资料一致。" : "已连接。创建或导入内容后，可点击「立即同步」。");
    }
    conflict = null;
  } catch (error) {
    if (error.status === 401 || error.status === 404) {
      client = null;
      conflict = null;
    } else if (error.status === 409 || error.status === 422) conflict = null;
    message(error.name === "TimeoutError" || error instanceof TypeError
      ? "连接 GitHub 超时或网络不可用。资料已保留，可稍后重试。"
      : error.message || "同步失败，请重试。");
  } finally {
    busy = false;
    update();
  }
}

$("sync-open").addEventListener("click", () => {
  update();
  dialog.showModal();
});
$("sync-connect").addEventListener("submit", event => {
  event.preventDefault();
  const token = tokenField.value.trim();
  tokenField.value = "";
  if (!/^github_pat_[A-Za-z0-9_]+$/.test(token)) {
    message("请填写以 github_pat_ 开头的细粒度访问令牌。");
    tokenField.focus();
    return;
  }
  client = github(token);
  void sync();
});
$("sync-run").addEventListener("click", () => void sync());
$("sync-disconnect").addEventListener("click", () => {
  client = null;
  conflict = null;
  message("已断开云端连接。本机资料仍可使用。");
  update();
});
$("sync-upload").addEventListener("click", () => { if (confirmed("upload")) void sync("upload"); });
$("sync-download").addEventListener("click", () => { if (confirmed("download")) void sync("download"); });
if (new URLSearchParams(location.search).get("sync") === "1" && !location.hash.startsWith("#lesson-")) {
  update();
  dialog.showModal();
}
