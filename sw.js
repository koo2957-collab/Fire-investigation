// 오프라인용 캐시 — 앱 파일과 기준표를 미리 받아 둔다. 파일을 바꾸면 VERSION을 올린다.
const VERSION = "v0.13.3";
const CACHE = `fire-damage-${VERSION}`;
const FILES = [
  "./", "index.html", "manifest.webmanifest", "icons/icon.svg", "icons/icon-192.png", "icons/icon-512.png", "icons/maskable-512.png", "icons/apple-touch-icon.png", "css/app.css",
  "src/app.js", "src/engine.js", "src/forms.js", "src/data.js", "src/store.js", "src/report.js", "src/api.js", "src/lookup.js", "src/photo.js", "src/vehicle.js", "src/vehicleModels.js", "src/flow.js",
  "data/rules.json", "data/lossRate.json", "data/householdGoods.json", "data/facilityRatio.json",
  "data/businessFacility.json", "data/furnitureUnitCost.json", "data/structure.json", "data/usefulLifeBusiness.json",
  "data/meta.json", "data/buildingUnitCost.json", "data/facilityUnitCost.json", "data/inventoryTurnover.json",
  "data/priceMachinery.json", "data/priceTools.json", "data/priceGoods.json", "data/vehiclePrice.json",
];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES)).then(() => self.skipWaiting()));
});
self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
// 캐시 우선, 없으면 네트워크
self.addEventListener("fetch", (e) => {
  if (e.request.method !== "GET" || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(caches.match(e.request, { ignoreSearch: true }).then((hit) => hit || fetch(e.request)));
});
