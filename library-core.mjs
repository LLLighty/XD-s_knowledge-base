export function cleanTags(text) {
  const tags = new Map();
  for (const piece of text.split(/[,，;；、\n]/)) {
    const tag = piece.trim().replace(/^#+/, "").trim().slice(0, 45);
    if (tag && !tags.has(tag.toLocaleLowerCase())) tags.set(tag.toLocaleLowerCase(), tag);
  }
  return [...tags.values()].slice(0, 40);
}

export function webUrl(text) {
  try {
    const url = new URL(text.trim());
    return ["https:", "http:"].includes(url.protocol) && !url.username && !url.password ? url : null;
  } catch { return null; }
}

export function matches(entry, { module, kind, tag, query }) {
  if (module && entry.module !== module) return false;
  if (kind !== "all" && entry.kind !== kind) return false;
  if (tag && !entry.tags.some(value => value.toLocaleLowerCase() === tag)) return false;
  const content = [entry.name, entry.body, entry.url, ...entry.tags].join(" ").toLocaleLowerCase();
  return query.trim().toLocaleLowerCase().split(/\s+/).every(word => content.includes(word));
}

export function noteFromFile(name, content) {
  const body = content.replace(/^\uFEFF/, "");
  const heading = body.match(/^\s*#\s+(.+)$/m)?.[1]?.trim();
  return { name: (heading || name.replace(/\.(?:markdown|md|txt)$/i, "") || "导入的笔记").slice(0, 180), body };
}

export function toRectangle(first, last) {
  return [Math.min(first[0], last[0]), Math.min(first[1], last[1]), Math.max(first[0], last[0]), Math.max(first[1], last[1])];
}
