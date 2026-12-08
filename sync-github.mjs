import { blobSha, fromBase64, referencedChunks, toBase64, validateManifest } from "./sync-data.mjs?v=document-reader-1";

const pagesRepo = "lllighty/xd-s_knowledge-base";
const decoder = new TextDecoder("utf-8", { fatal:true });
const manifestPath = "library-sync.json";

export class CloudError extends Error {
  constructor(message, status, code) { super(message); this.status = status; this.code = code; }
}

export function repositoryName(value) {
  const name = value.trim();
  if (!/^[a-z\d](?:[a-z\d-]{0,37}[a-z\d])?\/[a-z\d._-]{1,100}$/i.test(name)) return "";
  const [,repo] = name.split("/");
  return repo === "." || repo === ".." ? "" : name;
}

export function github(name, token) {
  let selected = repositoryName(name);
  if (!selected) throw new Error("私有资料仓库名称无效。");
  const base = "https://api.github.com/repos/" + selected.split("/").map(encodeURIComponent).join("/");
  async function request(path, method = "GET", data) {
    const response = await fetch(base + path, {
      method,
      headers:{
        Authorization:"Bearer " + token,
        Accept:"application/vnd.github+json",
        "X-GitHub-Api-Version":"2022-11-28",
        ...(data === undefined ? {} : {"Content-Type":"application/json"})
      },
      body:data === undefined ? undefined : JSON.stringify(data),
      credentials:"omit", redirect:"error", cache:"no-store",
      signal:AbortSignal.timeout(60_000)
    });
    if (!response.ok) {
      if (response.status === 401) throw new CloudError("令牌无效或已过期，请重新连接。", 401);
      if (response.status === 404) throw new CloudError("令牌无法访问所选仓库。请核对仓库名称，以及令牌的仓库授权范围。", 404);
      if (response.status === 403 || response.status === 429) throw new CloudError("GitHub 暂时拒绝此操作。请检查 Contents 读写权限，或稍后重试。", response.status);
      throw new CloudError("GitHub 同步请求失败（HTTP " + response.status + "）。", response.status);
    }
    return response.json();
  }

  async function readBlob(sha) {
    const result = await request("/git/blobs/" + sha);
    if (result.encoding !== "base64" || result.sha !== sha) throw new Error("无法读取云端文件。");
    return fromBase64(result.content);
  }

  async function head() {
    const repo = await request("");
    if (repo.full_name?.toLowerCase() !== selected.toLowerCase() || !Number.isSafeInteger(repo.id)) {
      throw new CloudError("GitHub 返回的仓库与输入名称不一致。请检查仓库名称。", null, "repository");
    }
    if (repo.full_name.toLowerCase() === pagesRepo || repo.has_pages) {
      throw new CloudError("这个仓库用于发布 GitHub Pages。请选择单独的私有资料仓库。", null, "repository");
    }
    if (repo.private !== true || (repo.visibility && repo.visibility !== "private")) {
      throw new CloudError("这个仓库不是私有仓库。请选择私有资料仓库。", null, "repository");
    }
    selected = repo.full_name;
    const branch = repo.default_branch.split("/").map(encodeURIComponent).join("/");
    let ref;
    try { ref = await request("/git/ref/heads/" + branch); }
    catch (error) {
      if (error.status === 409) throw new CloudError("仓库尚未初始化。请先在 GitHub 为它创建 README，再连接。", 409, "repository");
      throw error;
    }
    const commit = await request("/git/commits/" + ref.object.sha);
    const tree = await request("/git/trees/" + commit.tree.sha);
    if (tree.truncated) throw new Error("云端目录过大，无法读取。");
    const source = tree.tree.find(item => item.path === manifestPath);
    let manifest = null;
    if (source) {
      if (source.type !== "blob") throw new Error("云端资料目录无效。");
      const bytes = await readBlob(source.sha);
      if (await blobSha(bytes) !== source.sha) throw new Error("云端资料未通过校验。");
      manifest = validateManifest(JSON.parse(decoder.decode(bytes)));
    }
    return { id:repo.id, repo:repo.full_name, branch, commit:ref.object.sha, tree:commit.tree.sha, sha:source?.sha ?? null, manifest };
  }

  async function writeBlob(bytes, sha) {
    const blob = await request("/git/blobs", "POST", { content:toBase64(bytes), encoding:"base64" });
    if (blob.sha !== sha) throw new Error("上传文件未通过校验。");
  }

  async function upload(local, remote, onProgress) {
    const oldHashes = remote.manifest ? referencedChunks(remote.manifest) : new Set();
    const needed = [...local.chunks].filter(([sha]) => !oldHashes.has(sha));
    const entries = [];
    let index = 0;
    for (const [sha, chunk] of needed) {
      onProgress("正在上传附件 " + (++index) + " / " + needed.length + "…");
      await writeBlob(new Uint8Array(await chunk.arrayBuffer()), sha);
      entries.push({ path:"objects/" + sha, mode:"100644", type:"blob", sha });
    }
    for (const sha of oldHashes) {
      if (!local.chunks.has(sha)) entries.push({ path:"objects/" + sha, mode:"100644", type:"blob", sha:null });
    }
    onProgress("正在保存云端资料…");
    await writeBlob(local.bytes, local.sha);
    entries.push({ path:manifestPath, mode:"100644", type:"blob", sha:local.sha });
    const tree = await request("/git/trees", "POST", { base_tree:remote.tree, tree:entries });
    const commit = await request("/git/commits", "POST", { message:"Sync 小灯的知识库 library", tree:tree.sha, parents:[remote.commit] });
    try {
      await request("/git/refs/heads/" + remote.branch, "PATCH", { sha:commit.sha, force:false });
    } catch (error) {
      if (error.status === 409 || error.status === 422) throw new CloudError("云端在上传期间已更新，请重新同步。", error.status);
      throw error;
    }
  }
  return { get repo() { return selected; }, head, readBlob, upload };
}
