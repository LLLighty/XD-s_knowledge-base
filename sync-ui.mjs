import { pack, restoreSnapshot, snapshot, syncDirection, unpack } from "./sync-data.mjs?v=emoji-icons-1";
import { github, repositoryName } from "./sync-github.mjs?v=emoji-icons-1";

const $ = id => document.getElementById(id);
const dialog = $("sync-dialog");
const tokenField = $("sync-token");
const repoField = $("sync-repo");
const autoField = $("sync-auto");
const defaultRepo = "LLLighty/covered-snow-data";
const repoPreference = "covered-snow-cloud-repository";
const autoPreference = "covered-snow-hourly-sync";
const oldBaselineKey = "covered-snow-sync:LLLighty/covered-snow-data:v1";
const hour = 60 * 60 * 1000;
const retry = 5 * 60 * 1000;
const date = new Intl.DateTimeFormat("zh-CN",{month:"short",day:"numeric",hour:"2-digit",minute:"2-digit"});
let client = null;
let busy = false;
let conflict = null;
let timer;
let nextAt = 0;
let lastSuccess = 0;

repoField.value = localStorage.getItem(repoPreference) || defaultRepo;
autoField.checked = localStorage.getItem(autoPreference) !== "off";

function message(text) {
  $("sync-message").textContent = text;
}

function update() {
  $("sync-connect").hidden = Boolean(client);
  $("sync-connected").hidden = !client;
  $("sync-conflict").hidden = !conflict;
  $("sync-repo-name").textContent = client?.repo ?? "";
  for (const button of dialog.querySelectorAll("button:not(.close)")) button.disabled = busy;
  tokenField.disabled = busy;
  repoField.disabled = busy;
  autoField.disabled = busy;
  $("sync-last").textContent = lastSuccess ? "最近成功检查 " + date.format(lastSuccess) : "";
  $("sync-schedule").textContent = conflict ? "版本冲突已暂停自动同步。" :
    !autoField.checked ? "每小时自动同步已关闭。" :
    busy ? "正在同步…" : nextAt ? "下次自动同步 " + date.format(nextAt) : "";
}

function schedule(delay = hour) {
  clearTimeout(timer);
  nextAt = client && autoField.checked && !conflict ? Date.now() + delay : 0;
  if (nextAt) timer = setTimeout(checkSchedule,delay);
}

function checkSchedule() {
  if (!nextAt || busy || conflict) return;
  const remaining = nextAt - Date.now();
  if (remaining > 0) {
    clearTimeout(timer);
    timer = setTimeout(checkSchedule,remaining);
  } else void sync({automatic:true});
}

function hasOpenEditor() {
  return Boolean(document.querySelector("#cover-dialog[open], #theme-dialog[open], #icon-dialog[open], #batch-entry-dialog[open], #document-reader[open], #entry-dialog[open], #module-dialog[open], #tab-dialog[open], #snapshot-dialog[open], #annotation-dialog[open], #confirm-dialog[open]"));
}

function confirmed(choice) {
  return window.confirm(choice === "upload"
    ? "将用这台电脑的资料替换云端版本。确定继续？"
    : "将用云端版本替换这台电脑的资料。确定继续？");
}

async function sync({forced, automatic = false} = {}) {
  if (busy || !client || (automatic && (!autoField.checked || conflict))) return;
  clearTimeout(timer);
  nextAt = 0;
  busy = true;
  const priorConflict = conflict;
  let delay = hour;
  update();
  message("正在检查本机与云端版本…");

  async function run() {
    if (automatic && !navigator.onLine) {
      delay = retry;
      message("当前离线。网络恢复后将重试自动同步。");
      return;
    }
    const remote = await client.head();
    localStorage.setItem(repoPreference,remote.repo);
    repoField.value = remote.repo;
    const before = await snapshot();
    const local = await pack(before);
    const baselineKey = "covered-snow-sync:repo:" + remote.id + ":v1";
    const legacy = localStorage.getItem(oldBaselineKey);
    const baseline = localStorage.getItem(baselineKey) ||
      (remote.repo.toLowerCase() === defaultRepo.toLowerCase() || remote.sha === legacy ? legacy : null);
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
    conflict = null;
    if (direction === "upload") {
      await client.upload(local, remote, message);
      localStorage.setItem(baselineKey, local.sha);
      message("已将这台电脑的资料同步到云端。");
    } else if (direction === "download") {
      if (!remote.manifest) {
        message("云端没有可恢复的资料。这台电脑的内容已保留。");
        return;
      }
      if (automatic && hasOpenEditor()) {
        delay = retry;
        message("云端有更新，等当前编辑结束后再同步。");
        return;
      }
      let count = 0;
      const data = await unpack(remote.manifest, sha => {
        message("正在读取云端附件 " + (++count) + "…");
        return client.readBlob(sha);
      });
      const current = await pack(await snapshot());
      if (current.sha !== local.sha || (automatic && hasOpenEditor())) {
        delay = retry;
        message("同步期间检测到编辑，已保留本机资料。");
        return;
      }
      await restoreSnapshot(data, before);
      localStorage.setItem(baselineKey, remote.sha);
      window.dispatchEvent(new Event("library-sync-restored"));
      message("已恢复云端资料。若另有打开的日语学习页面，请刷新后查看。");
    } else {
      if (remote.sha) localStorage.setItem(baselineKey, remote.sha);
      message(remote.sha ? "本机与云端资料一致。" : "已连接。保存内容后会自动同步，也可以点击「立即同步」。");
    }
    lastSuccess = Date.now();
  }

  try {
    if (navigator.locks) {
      await navigator.locks.request("covered-snow-cloud-sync",{ifAvailable:true},async lock => {
        if (lock) await run();
        else {
          delay = retry;
          message("另一个标签页正在同步，稍后可重试。");
        }
      });
    } else await run();
  } catch (error) {
    if ([401,404].includes(error.status) || error.code === "repository") {
      client = null;
      conflict = null;
      lastSuccess = 0;
    } else if (error.status === 409 || error.status === 422) conflict = null;
    if (error.name === "TimeoutError" || error instanceof TypeError) {
      delay = retry;
      message("连接 GitHub 超时或网络不可用。本机资料已保留。");
    } else message(error.message || "同步失败，请重试。");
  } finally {
    busy = false;
    schedule(delay);
    update();
  }
}

$("sync-open").addEventListener("click", () => {
  update();
  dialog.showModal();
});

$("sync-connect").addEventListener("submit", event => {
  event.preventDefault();
  if (busy) return;
  const repo = repositoryName(repoField.value);
  if (!repo) {
    message("请按「用户名/仓库名」填写私有资料仓库。");
    repoField.focus();
    return;
  }
  const token = tokenField.value.trim();
  tokenField.value = "";
  if (!/^github_pat_[A-Za-z0-9_]+$/.test(token)) {
    message("请填写以 github_pat_ 开头的细粒度访问令牌。");
    tokenField.focus();
    return;
  }
  client = github(repo,token);
  lastSuccess = 0;
  void sync();
});

autoField.addEventListener("change", () => {
  localStorage.setItem(autoPreference,autoField.checked ? "on" : "off");
  schedule();
  update();
});
document.addEventListener("visibilitychange", () => { if (!document.hidden) checkSchedule(); });
window.addEventListener("online", () => {
  if (nextAt && !busy && !conflict) void sync({automatic:true});
});
$("sync-run").addEventListener("click", () => void sync());
$("sync-disconnect").addEventListener("click", () => {
  if (busy) return;
  client = null;
  conflict = null;
  lastSuccess = 0;
  schedule();
  message("已断开云端连接。本机资料仍可使用。");
  update();
});
$("sync-upload").addEventListener("click", () => { if (confirmed("upload")) void sync({forced:"upload"}); });
$("sync-download").addEventListener("click", () => { if (confirmed("download")) void sync({forced:"download"}); });
if (new URLSearchParams(location.search).get("sync") === "1" && !location.hash.startsWith("#lesson-")) {
  update();
  dialog.showModal();
}
