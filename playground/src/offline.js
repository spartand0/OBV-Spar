// Only precache public app files under this project's scope. Never store user programs.
const key = 'obv-spar-BUILD_HASH'
const assets = ASSET_LIST
const urls = assets.map((file) => new URL(file, self.registration.scope).href)
self.addEventListener('install', (event) =>
  event.waitUntil(
    caches
      .open(key)
      .then((c) =>
        c.addAll(urls.map((u) => new Request(u, { cache: 'reload' }))),
      ),
  ),
)
self.addEventListener('activate', (event) =>
  event.waitUntil(
    (async () => {
      for (const id of await caches.keys())
        if (id.startsWith('obv-spar-') && id !== key) await caches.delete(id)
      await clients.claim()
    })(),
  ),
)
self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return
  const url = new URL(event.request.url)
  url.search = ''
  url.hash = ''
  const path =
    url.href === self.registration.scope
      ? self.registration.scope + 'index.html'
      : url.href
  if (!urls.includes(path)) return
  event.respondWith(
    caches
      .open(key)
      .then(async (c) => (await c.match(path)) || fetch(event.request)),
  )
})
