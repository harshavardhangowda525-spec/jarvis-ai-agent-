const cache = "infinity-static-3";
self.addEventListener("install", (e) =>
  e.waitUntil(
    caches
      .open(cache)
      .then((c) => c.addAll(["/offline.html", "/192.png", "/512.png"])),
  ),
);
self.addEventListener("fetch", (e) => {
  if (
    e.request.mode === "navigate" &&
    !new URL(e.request.url).pathname.startsWith("/api/")
  )
    e.respondWith(fetch(e.request).catch(() => caches.match("/offline.html")));
});
self.addEventListener("push", (e) => {
  const p = e.data.json();
  e.waitUntil(
    self.registration.showNotification(p.title, {
      icon: "/192.png",
      body: "Open Infinity CRM to review this record",
      data: p.lead,
      tag: p.id,
    }),
  );
});
self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  e.waitUntil(
    clients.openWindow("/?lead=" + encodeURIComponent(e.notification.data)),
  );
});

