const CACHE_NAME = "tk-super-admin-v2";
const STATIC_ASSETS = ["/manifest.json", "/icon-192.png", "/icon-512.png"];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(STATIC_ASSETS)).catch(() => undefined)
  );
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
    )
  );
  self.clients.claim();
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith("/api/")) return;

  if (STATIC_ASSETS.includes(url.pathname)) {
    event.respondWith(
      caches.match(request).then((cached) => cached || fetch(request))
    );
  }
});

self.addEventListener("push", (event) => {
  let payload = {
    title: "TK Super Admin OS",
    body: "New command center alert received.",
    excerpt: "",
    priority: "normal",
    category: "update",
    sender: "TK Vault",
    deepLink: "/comms",
    url: "/comms",
    logId: null,
    tag: "tk-vault-alert",
  };

  if (event.data) {
    try {
      const parsed = event.data.json();
      payload = { ...payload, ...parsed };
    } catch {
      payload.body = event.data.text();
    }
  }

  const priority = String(payload.priority || "normal").toLowerCase();
  const isUrgent = priority === "urgent";
  const prefix = isUrgent ? "[URGENT] " : priority === "high" ? "[HIGH] " : "";
  const fullBody = [
    payload.sender ? `From ${payload.sender}: ` : "",
    payload.excerpt || payload.body,
  ]
    .join("")
    .slice(0, 260);
  const targetUrl = payload.deepLink || payload.url || "/comms";

  event.waitUntil(
    Promise.all([
      self.registration.showNotification(`${prefix}${payload.title}`, {
        body: fullBody,
        icon: "/icon-192.png",
        badge: "/icon-192.png",
        tag: payload.tag || "tk-vault-alert",
        requireInteraction: isUrgent,
        data: {
          url: targetUrl,
          deepLink: targetUrl,
          priority,
          category: payload.category,
          sender: payload.sender,
          excerpt: payload.excerpt || payload.body,
          logId: payload.logId || null,
        },
        vibrate: isUrgent ? [220, 90, 220, 90, 220] : [140, 60, 140],
      }),
      self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((clients) => {
        clients.forEach((client) => {
          client.postMessage({ type: "TK_PUSH_ALERT", payload });
        });
      }),
    ])
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const notifData = event.notification.data || {};
  const targetUrl = notifData.deepLink || notifData.url || "/comms";
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((clients) => {
      for (const client of clients) {
        if ("focus" in client) {
          client.navigate(targetUrl);
          return client.focus();
        }
      }
      if (self.clients.openWindow) {
        return self.clients.openWindow(targetUrl);
      }
    })
  );
});
