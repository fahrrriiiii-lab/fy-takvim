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

// Shows the notification when it arrives while the site isn't open/focused.
messaging.onBackgroundMessage(function(payload){
  var title = (payload.notification && payload.notification.title) || "İkimizin Günlüğü";
  var body = (payload.notification && payload.notification.body) || "Bugünü yazma zamanı geldi.";
  self.registration.showNotification(title, {
    body: body,
    icon: "photos/p01.jpg",
    tag: "gunluk-hatirlatma"
  });
});
