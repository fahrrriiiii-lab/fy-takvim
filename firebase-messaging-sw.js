/* Firebase Cloud Messaging background service worker.
   Must live at the site root so its scope covers the whole site. */
importScripts("https://www.gstatic.com/firebasejs/10.12.2/firebase-app-compat.js");
importScripts("https://www.gstatic.com/firebasejs/10.12.2/firebase-messaging-compat.js");

firebase.initializeApp({
  apiKey: "AIzaSyCHDipDpMkfP85h-PsKudDFeEd3EjeXud4",
  authDomain: "fy-takvim.firebaseapp.com",
  projectId: "fy-takvim",
  storageBucket: "fy-takvim.firebasestorage.app",
  messagingSenderId: "705191354081",
  appId: "1:705191354081:web:7b1d61dc32f66fd48161a0"
});

var messaging = firebase.messaging();
var DEFAULT_URL = "https://fahrrriiiii-lab.github.io/fy-takvim/";

// Shows the notification when it arrives while the site isn't open/focused.
// The reminder script sends a `data` payload (not `notification`), so this
// handler is what actually displays it — and it is also the only place that
// can decide what a tap does.
messaging.onBackgroundMessage(function(payload){
  var d = payload.data || {};
  var n = payload.notification || {};
  var title = d.title || n.title || "İkimizin Günlüğü";
  var body = d.body || n.body || "Bugünü yazma zamanı geldi.";
  return self.registration.showNotification(title, {
    body: body,
    icon: "icons/icon-192.png",
    badge: "icons/icon-192.png",
    tag: "gunluk-hatirlatma",
    renotify: true,
    data: { url: d.url || DEFAULT_URL }
  });
});

// Tapping the notification opens (or focuses) the diary.
self.addEventListener("notificationclick", function(event){
  event.notification.close();
  var url = (event.notification.data && event.notification.data.url) || DEFAULT_URL;
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then(function(list){
      if (url.indexOf("hediye") !== -1){
        // açık pencere varsa hediyeyi orada göster, yoksa yeni aç
        for (var j = 0; j < list.length; j++){
          if (list[j].url.indexOf("fy-takvim") !== -1){
            list[j].postMessage({ fyGift: true });
            return list[j].focus();
          }
        }
        return self.clients.openWindow(url);
      }
      for (var i = 0; i < list.length; i++){
        if (list[i].url.indexOf("fy-takvim") !== -1 && "focus" in list[i]) return list[i].focus();
      }
      return self.clients.openWindow(url);
    })
  );
});
