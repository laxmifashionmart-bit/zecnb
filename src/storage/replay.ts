import { record, replay, type RecordData } from "../replay/model";
const prefix = "zecnb:replay:1:";
const active = prefix + "current";
const memory = new Map<string, string>();
export function save(r: RecordData, prior?: number) {
  replay(r);
  const key = prefix + r.id;
  if (prior !== undefined && load(r.id)?.events.length !== prior)
    throw Error("Another tab changed this replay. Reload to continue.");
  const body = JSON.stringify(r);
  try {
    localStorage.setItem(key, body);
    localStorage.setItem(active, r.id);
    return true;
  } catch {
    memory.set(key, body);
    memory.set(active, r.id);
    return false;
  }
}
function read(k: string) {
  try {
    return memory.get(k) ?? localStorage.getItem(k);
  } catch {
    return memory.get(k);
  }
}
export function load(id?: string) {
  const key = id ?? read(active);
  if (!key) return;
  try {
    const data = record.parse(JSON.parse(read(prefix + key) || ""));
    replay(data);
    if (data.id === key) return data;
  } catch {}
}
export function history() {
  let keys = [...memory.keys()];
  try {
    keys = keys.concat(Object.keys(localStorage));
  } catch {}
  return [...new Set(keys)]
    .filter((k) => k.startsWith(prefix) && k !== active)
    .map((k) => load(k.slice(prefix.length)))
    .filter((r): r is RecordData => !!r)
    .sort((a, b) => b.created - a.created);
}
export function remove(id: string) {
  memory.delete(prefix + id);
  try {
    localStorage.removeItem(prefix + id);
  } catch {}
}
export function download(obj: unknown, name: string) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(
    new Blob([JSON.stringify(obj, null, 2)], { type: "application/json" }),
  );
  a.download = name + ".json";
  // WebKit may resolve a blob download after the click handler returns.
  a.hidden = true;
  document.body.appendChild(a);
  try {
    a.click();
  } finally {
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 60_000);
  }
}
