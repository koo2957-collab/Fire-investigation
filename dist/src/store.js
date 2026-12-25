// 사건·사진 저장 — 기기 안 IndexedDB (서버로 보내지 않음)
const DB = "fire-damage", STORE = "cases", PHOTOS = "photos";
let dbp;
function db() {
  if (!dbp) {
    dbp = new Promise((res, rej) => {
      const r = indexedDB.open(DB, 2);
      r.onupgradeneeded = () => {
        const d = r.result;
        if (!d.objectStoreNames.contains(STORE)) d.createObjectStore(STORE, { keyPath: "id" });
        if (!d.objectStoreNames.contains(PHOTOS)) d.createObjectStore(PHOTOS, { keyPath: "id" }).createIndex("caseId", "caseId");
      };
      r.onsuccess = () => res(r.result);
      r.onerror = () => rej(r.error);
    });
  }
  return dbp;
}
async function tx(mode, fn, name = STORE) {
  const d = await db();
  return new Promise((res, rej) => {
    const t = d.transaction(name, mode);
    const req = fn(t.objectStore(name));
    t.oncomplete = () => res(req?.result);
    t.onerror = () => rej(t.error);
  });
}
export const allCases = async () => ((await tx("readonly", (s) => s.getAll())) ?? []).sort((a, b) => (b.updatedAt ?? "").localeCompare(a.updatedAt ?? ""));
export const getCase = (id) => tx("readonly", (s) => s.get(id));
export const putCase = (c) => tx("readwrite", (s) => s.put({ ...c, updatedAt: new Date().toISOString() }));
export const deleteCase = async (id) => { await tx("readwrite", (s) => s.delete(id)); await deletePhotos((p) => p.caseId === id, id); };

// 사진: { id, caseId, itemId, blob(JPEG), w, h, takenAt } — 기기에만 둔다(백업 파일에도 넣지 않음)
export const putPhoto = (p) => tx("readwrite", (s) => s.put(p), PHOTOS);
export const getPhoto = (id) => tx("readonly", (s) => s.get(id), PHOTOS);
export const casePhotos = async (caseId) => (await tx("readonly", (s) => s.index("caseId").getAll(caseId), PHOTOS)) ?? [];
export const deletePhoto = (id) => tx("readwrite", (s) => s.delete(id), PHOTOS);
export async function deletePhotos(match, caseId) {
  for (const p of await casePhotos(caseId)) if (match(p)) await deletePhoto(p.id);
}

// 휴대폰 저장 공간이 모자랄 때 브라우저가 사건을 지우지 않도록 보관을 요청한다. true=보관됨, false=아직, null=확인 불가
export async function keepData() {
  try { const s = navigator.storage; if (!s?.persisted) return null; return (await s.persisted()) || (await s.persist()); } catch { return null; }
}

export const newId = () => (crypto.randomUUID ? crypto.randomUUID() : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`);
