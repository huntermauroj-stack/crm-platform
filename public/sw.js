// Rapport phone app: everything comes live from your PC. This only shows a friendly page when the PC can't be reached.
const OFFLINE = `<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><meta name="theme-color" content="#070e11"><title>Rapport</title></head>
<body style="margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;background:#000;color:#cbd5d9;font:16px system-ui,sans-serif;text-align:center;padding:24px">
<div style="max-width:320px"><div style="font-size:22px;font-weight:700;color:#fff;margin-bottom:10px">Can't reach your PC</div>
<p style="margin:0 0 18px;line-height:1.5">Make sure your PC is on with Rapport running, and Tailscale is turned on here on your phone.</p>
<button onclick="location.reload()" style="border:0;border-radius:999px;background:#ff791b;color:#030d11;font:600 16px system-ui;padding:12px 26px">Try again</button></div></body></html>`;

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));
self.addEventListener("fetch", (e) => {
  if (e.request.mode !== "navigate") return;
  e.respondWith(fetch(e.request).catch(() => new Response(OFFLINE, { headers: { "content-type": "text/html; charset=utf-8" } })));
});
