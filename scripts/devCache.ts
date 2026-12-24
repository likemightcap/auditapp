import type { Plugin } from 'vite'

// The offline worker answers from its cache first. That suits released files, whose names change with their
// contents. A development server reuses the same addresses, so an old worker would keep running old code.
// The page itself always comes from the server, so it can clear that worker before the app starts.
const script = `if ('serviceWorker' in navigator) navigator.serviceWorker.getRegistrations().then(async (found) => {
  if (!found.length) return
  await Promise.all(found.map((item) => item.unregister()))
  for (const key of await caches.keys()) if (/^audit-app-v\\d+$/.test(key)) await caches.delete(key)
  if (navigator.serviceWorker.controller) location.reload()
})`

export function devCache(): Plugin {
  return {
    name: 'home-audit-dev-cache',
    apply: 'serve',
    transformIndexHtml: () => [{ tag: 'script', children: script, injectTo: 'head-prepend' }],
  }
}
