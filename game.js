/* =====================================================================
   İKİMİZİN RESTORANI — oyun motoru, arayüz ve çizim
   game-core.js'teki veri/mantık katmanının üzerine kurulur.
   ===================================================================== */
(function () {
  "use strict";

  var G = window.FY_GAME;
  var TILE = G.TILE;

  /* ================= Firebase ================= */

  var firebaseConfig = {
    apiKey: "AIzaSyCHDipDpMkfP85h-PsKudDFeEd3EjeXud4",
    authDomain: "fy-takvim.firebaseapp.com",
    projectId: "fy-takvim",
    storageBucket: "fy-takvim.firebasestorage.app",
    messagingSenderId: "705191354081",
    appId: "1:705191354081:web:7b1d61dc32f66fd48161a0"
  };
  var VAPID_KEY = "BGpf-1K3vQilsl_HcMfor2yqC2aC7KLOgI9R8xI1fyLmhJ7zScxupuLeAXcWKWVVb4B1EsfwBc6d365OJv1Lb64";
  var db = null, messaging = null;
  try {
    firebase.initializeApp(firebaseConfig);
    db = firebase.firestore();
    // İki oyuncu farklı cihazlardan aynı anda yazıyor; uzun yoklama
    // (long polling) bazı mobil ağlarda websocket'ten daha güvenilir.
    try { db.settings({ experimentalForceLongPolling: true }); } catch (e) {}
  } catch (e) { db = null; }

  var $ = function (id) { return document.getElementById(id); };

  // Sayfadaki tüm zamanlayıcılar burada toplanır: sayfadan çıkarken hepsi
  // tek çağrıyla durur (arkada süre işlemeye devam etmesin).
  var timers = [];
  function every(fn, ms) {
    var id = setInterval(fn, ms);
    timers.push(id);
    return id;
  }
  function stopAllTimers() {
    timers.forEach(function (id) { clearInterval(id); clearTimeout(id); });
    timers = [];
  }
  var state = {
    role: null,
    restaurant: null,
    stats: G.emptyStats(),
    session: null,
    remaining: G.DAILY_MS,
    serverOffset: 0,        // sunucu saati - yerel saat (yerel saatle oynanmasın)
    myOrientationReady: false,
    otherRole: null,
    otherReady: false,
    gameOver: false,
    lastSavedAt: 0,
    myHand: null,           // sadece kendi elimiz (başkasının eli bizi etkilemez)
    busyUntil: 0,
    busyLabel: "",
    dayRunning: false,
    dayEndsAt: 0,
    readySent: false,
  };

  /* ================= saat ================= */

  function serverNow() { return Date.now() + state.serverOffset; }

  // Sunucu saatini öğrenmek için var olan bir belgeyi okumak yeterli:
  // belgenin writeTime'ı sunucunun saati. Böylece yeni bir yazma kuralı
  // gerekmiyor ve cihaz saati değiştirilerek süre uzatılamıyor.
  function syncClock() {
    if (!db) return Promise.resolve();
    var t0 = Date.now();
    return db.collection("game").doc("session").get({ source: "server" })
      .then(function (snap) {
        var t = snap._document && snap._document.version && snap._document.version.timestamp;
        if (t && t.seconds) {
          var serverMs = t.seconds * 1000 + Math.round((t.nanoseconds || 0) / 1e6);
          state.serverOffset = serverMs - Math.round((t0 + Date.now()) / 2);
        }
      })
      .catch(function () { /* çevrimdışı: yerel saatle devam */ });
  }
  /* ================= giriş ================= */

  var pwInput = $("pwInput"), pwError = $("pwError");

  function tryLogin() {
    var val = (pwInput.value || "").trim();
    var role = G.PASSWORDS[val];
    if (!role) { pwError.textContent = "Şifre yanlış, tekrar dene."; return; }
    pwError.textContent = "";
    state.role = role;
    try { localStorage.setItem("fyGameRole", role); } catch (e) {}
    enterLobby();
  }

  $("pwGo").addEventListener("click", tryLogin);
  pwInput.addEventListener("keydown", function (e) { if (e.key === "Enter") tryLogin(); });
  $("pwEye").addEventListener("click", function () {
    var shown = pwInput.type === "text";
    var v = pwInput.value, s = pwInput.selectionStart, e2 = pwInput.selectionEnd;
    pwInput.type = shown ? "password" : "text";
    pwInput.value = v;
    try { pwInput.setSelectionRange(s, e2); } catch (e) {}
    this.classList.toggle("on", !shown);
    this.setAttribute("aria-label", shown ? "Şifreyi göster" : "Şifreyi gizle");
    pwInput.focus();
  });

  /* ================= bekleme odası ================= */

  var unsubLobby = null, unsubRestaurant = null;
  var unsubPlayers = null, unsubTime = null;

  function enterLobby() {
    $("gate").hidden = true;
    $("lobby").hidden = false;
    state.otherRole = state.role === "fahri" ? "yagmur" : "fahri";
    // Süre tükendiyse hiç bekletme.
    renderSoloButton();
    syncClock();
    joinPresence();
    listenLobby();
    startLobbyTimer();
    ensureNotificationToken();
    // Karşı taraf yoksa çağrıyı tetikle (gerçek cihaz bildirimi Actions ile gider)
    // Karşı taraf gelene kadar belirli aralıklarla çağrı iste (spam değil:
    // CALL_COOLDOWN sınırı var, en fazla 4 kez).
    var tries = 0;
    var retry = every(function () {
      tries++;
      if (state.otherReady || tries > 4) { clearInterval(retry); return; }
      requestGameCall();
    }, 45000);
    requestGameCall();
  }

  // Diğer oyuncu bugünkü ortak süreyi tükettiyse (ya da hiç gelmeyecekse)
  // tek başına oynanabilir. Aksi hâlde onun yerine oynamış oluruz: süre ortak.
  // Diğer oyuncu gelmeden tek başına oynama düğmesi. Düğme her zaman
  // görünür (önbellekteki eski sayfada bile), yalnızca ortak süre bittiyse
  // veya diğer oyuncu buradaysa tıklanamaz duruma gelir.
  function renderSoloButton() {
    var btn = $("soloBtn");
    if (!btn) return;
    var r = G.computeSession(state.session, serverNow());
    btn.style.display = "block";
    btn.hidden = false;
    btn.removeAttribute("hidden");
    if (state.otherReady) {
      btn.disabled = true;
      btn.textContent = G.NAMES[state.otherRole] + " burada — birlikte oynayın";
    } else if (r.remaining <= 0) {
      btn.disabled = true;
      btn.textContent = "Bugünkü süre doldu";
    } else {
      btn.disabled = false;
      btn.textContent = "Tek başıma oynayayım";
    }
  }

  $("soloBtn").addEventListener("click", function () {
    state.solo = true;
    startSolo();
  });

  // Tek oyunculu mod: diğer oyuncu gelmeden oyunu açar. Süre yine ortak
  // havuzdan düşer; ikiniz toplam 90 dakika.
  function startSolo() {
    if (state.otherReady) { toast(G.NAMES[state.otherRole] + " geldi — birlikte oynayın."); return; }
    state.solo = true;
    state.myOrientationReady = true;
    // Tek başına oynarken kimseyi beklemiyoruz: doğrudan başla.
    startGame();
  }

  function joinPresence() {
    if (!db) return;
    var ref = db.collection("game").doc("session");
    ref.get().then(function (snap) {
      var d = snap.data() || {};
      var who = d.who || {};
      who[state.role] = serverNow();
      var base = d.used;
      var update = {
        who: who,
        lastTick: d.lastTick || serverNow(),
        used: typeof base === "number" ? base : 0,
        day: G.isoDay(),
      };
      ref.set(update, { merge: true });
      state.session = update;
      startHeartbeat();
    });
  }
  var hbTimer = null;
  function startHeartbeat() {
    if (hbTimer) clearInterval(hbTimer);
    hbTimer = every(function () {
      if (!db) return;
      // d.who haritası olduğu gibi yazılır: merge iç içe haritayı
      // birleştirmez, değiştirir — diğer oyuncunun kalbi silinmesin.
      db.collection("game").doc("session").get().then(function (snap) {
        var d = snap.data() || {};
        var who = d.who || {};
        who[state.role] = serverNow();
        db.collection("game").doc("session").set({ who: who, lastTick: serverNow() }, { merge: true });
      });
    }, G.HEARTBEAT_MS);
  }
  function listenLobby() {
    if (!db) return;
    if (unsubLobby) unsubLobby();
    unsubLobby = db.collection("game").doc("session").onSnapshot(function (snap) {
      // Belge ilk açılışta henüz yok olabilir: boş kabul et, hata değil.
      var d = (snap.exists && snap.data()) || {};
      var who = d.who || {};
      var me = who[state.role] || 0;
      var other = who[state.otherRole] || 0;
      var now = serverNow();
      state.otherReady = now - other < G.STALE_MS;
      state.session = {
        used: d.day && d.day !== G.isoDay() ? 0 : (d.used || 0),
        lastTick: d.lastTick || now,
        who: who,
      };
      renderLobby(now);
      if (state.otherReady && state.myOrientationReady) checkBothReady();
    }, function () { /* ağ hatası: bir sonraki kalp atışında yeniden denenir */ });
  }

  function renderLobby(now) {
    var othersHere = state.otherReady;
    var box = $("lobbyPlayers");
    box.innerHTML = "";
    [state.role, state.otherRole].forEach(function (r) {
      var here = r === state.role ? true : othersHere;
      var el = document.createElement("div");
      el.className = "player " + (here ? "here" : "waiting");
      el.innerHTML =
        '<span class="dot"></span><span class="nm">' + G.NAMES[r] + (r === state.role ? " (sen)" : "") + "</span>" +
        '<span class="st">' + (here ? "burada" : "bekleniyor…") + "</span>";
      box.appendChild(el);
    });
    $("waitingAnim").hidden = othersHere;
    $("lobbyMsg").textContent = othersHere
      ? G.NAMES[state.otherRole] + " de burada — birlikte oynayalım."
      : G.NAMES[state.otherRole] + " bekleniyor… Ona bildirim gönderdik. Gelmezse tek başına oynayabilirsin.";
    if (othersHere) goReady();
    renderSoloButton();
  }

  function startLobbyTimer() {
    every(function () {
      var r = G.computeSession(state.session, serverNow());
      var el = $("lobbyTimerVal");
      el.textContent = G.formatClock(r.remaining);
      $("lobbyTimer").className = "timer-box " + G.timeState(r.remaining);
      renderSoloButton();
    }, 500);
  }

  /* ================= bildirim ================= */

  function ensureNotificationToken() {
    try {
      if (!db || typeof Notification === "undefined") return;
      if (Notification.permission === "default") return; // düğmeye basınca istenir
      if (Notification.permission !== "granted") return;
      registerToken();
    } catch (e) { /* bildirim desteklenmiyorsa oyunu engelleme */ }
  }

  // Cihaz belirteci günlükteki tokens/{rol} belgesinin İÇİNDEKİ gameToken
  // alanına yazılır. Böylece günlüğün kendi bildirim belirteci ezilmez;
  // oyun çağrısı bu alanı kullanır (scripts/game-push.js).
  function registerToken() {
    if (!db || typeof Notification === "undefined" || !navigator.serviceWorker) return;
    navigator.serviceWorker.register("firebase-messaging-sw.js").then(function (reg) {
      return navigator.serviceWorker.ready.then(function () {
        messaging = firebase.messaging();
        try { messaging.onMessage(function () { /* sayfa açıkken sessiz */ }); } catch (e) {}
        return messaging.getToken({ vapidKey: VAPID_KEY, serviceWorkerRegistration: reg });
      });
    }).then(function (token) {
      if (!token) return;
      db.collection("tokens").doc(state.role).set(
        { gameToken: token, gameTokenAt: new Date().toISOString() }, { merge: true }
      );
      try { localStorage.setItem("fyGameToken", token); } catch (e) {}
    }).catch(function () {});
  }

  $("notifyBtn").addEventListener("click", function () {
    if (typeof Notification === "undefined") { toast("Bu tarayıcı bildirim desteklemiyor."); return; }
    Notification.requestPermission().then(function (p) {
      if (p === "granted") { registerToken(); toast("Bildirimler açıldı."); }
      else toast("Bildirim izni verilmedi — yalnızca site içinde haber verebiliriz.");
    });
  });

  $("callBtn").addEventListener("click", function () { requestGameCall(true); });

  // Çağrı isteği Firestore'daki game/call belgesine yazılır:
  //   { caller, target, at, handled:false }
  // Depodaki GitHub Actions iş akışı (game-call.yml) bu belgeyi görüp
  // gerçek cihaz bildirimini gönderir ve handled:true yapar. Servis hesabı
  // tarayıcıda hiç tutulmaz. Belge yazılamazsa "gönderdim" denmez.
  var CALL_COOLDOWN = 60000;
  var lastCallAt = 0;

  function requestGameCall(manual) {
    if (!db || !state.otherRole) return;
    if (state.otherReady) { if (manual) toast(G.NAMES[state.otherRole] + " zaten burada."); return; }
    var now = Date.now();
    if (now - lastCallAt < CALL_COOLDOWN) {
      if (manual) toast("Bildirimi biraz önce gönderdik — birkaç dakika bekle.");
      return;
    }
    lastCallAt = now;
    db.collection("game").doc("call").set({
      caller: state.role,
      target: state.otherRole,
      at: now,
      handled: false,
      day: G.isoDay(),
    }).then(function () {
      if (manual) toast(G.NAMES[state.otherRole] + "'a çağrı gönderildi.");
    }).catch(function () {
      if (manual) toast("Çağrı gönderilemedi — bağlantını kontrol et.");
    });
  }

  $("leaveBtn").addEventListener("click", leaveLobby);

  function leaveLobby() {
    if (db) {
      db.collection("game").doc("session").get().then(function (snap) {
        var d = snap.data() || {};
        var who = d.who || {};
        who[state.role] = 0;
        db.collection("game").doc("session").set({ who: who }, { merge: true });
      });
    }
    if (hbTimer) clearInterval(hbTimer);
    if (unsubLobby) unsubLobby();
    $("lobby").hidden = true;
    $("gate").hidden = false;
    pwInput.value = "";
  }

  /* ================= hazırlık (yatay) ================= */

  function goReady() {
    $("lobby").hidden = true;
    $("lobby").style.display = "none";
    if (document.body && document.body.classList) document.body.classList.add("in-game");
    $("ready").hidden = false;
    renderReady();
    // İki oyuncu da burada: ikisi de hazır olduğunda (ya da "Yine de başla"
    // ile) restoran açılır.
    checkOrientation();
    window.addEventListener("orientationchange", renderReady);
    window.addEventListener("resize", renderReady);
  }



  // Oyun yatayda en iyi görünür ve hazırlık ekranında yatay çevirme
  // istenir; ama ekran yönü oyunu ASLA kilitlemez: dikey ekranda da başlar,
  // sadece "yatay çevir" uyarısı gösterilir.
  function isPhone() {
    try {
      var ua = navigator.userAgent || "";
      if (/Android|iPhone|iPad|iPod|Mobile|Windows Phone/i.test(ua)) return true;
      if (window.matchMedia && window.matchMedia("(pointer:coarse)").matches &&
          Math.min(window.innerWidth, window.innerHeight) < 900) return true;
    } catch (e) {}
    return false;
  }

  function isLandscape() {
    return true;
  }

  function checkOrientation() {
    // Ekran yönü oyunu kilitlemez; hazır olma yalnızca "sayfa açık ve oyunda"
    // demektir. Hazırlık ekranı yatay çevirmeyi önerir.
    if (!state.myOrientationReady) {
      state.myOrientationReady = true;
      if (db) setReadyFlag(state.role, true);
      renderReady();
    }
    checkBothReady();
  }

  function setReadyFlag(role, val) {
    db.collection("game").doc("session").get().then(function (snap) {
      var d = snap.data() || {};
      var ready = d.ready || {};
      ready[role] = val;
      db.collection("game").doc("session").set({ ready: ready }, { merge: true });
    });
  }

  function checkBothReady() {
    if ($("ready").hidden || !state.myOrientationReady) return;
    if (state.solo || state.otherReady) startGame();
  }

  // Hazırlık ekranındaki "yine de başla": dikey ekranda bile oyuna girilir.
  var forceBtn = document.getElementById("forceStart");
  if (forceBtn) forceBtn.addEventListener("click", function () {
    // Ekran yönü ne olursa olsun oyunu aç.
    state.myOrientationReady = true;
    startGame();
  });

  function renderReady() {
    var land = isPhone() && window.innerWidth >= window.innerHeight * 0.98;
    $("phoneIcon").hidden = land;
    $("readyTitle").textContent = land ? "Hazırsın" : "Telefonu yatay çevir";
    $("readyText").textContent = land
      ? (state.solo ? "Restoran açılıyor…"
        : state.otherReady ? G.NAMES[state.otherRole] + " de hazır olunca restoran açılacak."
        : G.NAMES[state.otherRole] + " bekleniyor…")
      : "Oyun yatay ekranda en iyi görünüyor. Yatay çevirince otomatik devam eder — ya da \"Yine de başla\" ile şimdi gir.";
    var box = $("readyPlayers");
    box.innerHTML = "";
    [{ r: state.role, ok: true }, { r: state.otherRole, ok: state.otherReady }].forEach(function (p) {
      var el = document.createElement("div");
      el.className = "player " + (p.ok ? "here" : "waiting");
      el.innerHTML = '<span class="dot"></span><span class="nm">' + G.NAMES[p.r] + "</span>" +
        '<span class="st">' + (p.ok ? '<span class="ok">hazır</span>' : "bekleniyor…") + "</span>";
      box.appendChild(el);
    });
  }

  $("readyLeave").addEventListener("click", function () {
    state.myOrientationReady = false;
    state.solo = false;
    if (db) setReadyFlag(state.role, false);
    $("ready").hidden = true;
    $("lobby").hidden = false;
    renderLobby(serverNow());
  });

  /* ================= oyun başlangıcı ================= */

  var gameStarted = false;

  function startGame() {
    // Katmanlar: yalnızca oyun görünsün (bekleme odası arkada kalmasın).
    $("lobby").hidden = true;
    $("lobby").style.display = "none";
    $("ready").hidden = true;
    $("ready").style.display = "none";
    $("game").hidden = false;
    $("game").style.display = "";
    if (document.body && document.body.classList) document.body.classList.add("in-game");
    // Yeni oturum: yarım kalmış tabak ve iş yok sayılır.
    state.myHand = null;
    state.busyUntil = 0;
    state.busyLabel = "";
    // Aynı sayfada bir kez çalıştırılır: anlık görüntü dinleyicileri
    // yeniden kurulup çift müşteri üretmesin.
    if (gameStarted) return;
    gameStarted = true;
    $("ready").hidden = true;
    $("game").hidden = false;
    // Ekran her durumda açılsın: veri/saat istekleri yavaş kalsa ya da hata
    // verse bile oyun boş ekranda kilitli kalmasın.
    var boot = Promise.race([
      syncClock().then(function () { return loadRestaurant(); }),
      new Promise(function (res) { setTimeout(res, 6000); }),
    ]);
    boot.then(function () {
      if (!state.restaurant) state.restaurant = G.newRestaurant();
      return null;
    }).then(function () {
      listenRestaurant();   // tekrar çağrı güvenli (önceki abonelik kapanır)
      listenTime();
      startPositions();
      listenPlayers();
      // Yarım kalmış tabak (eski oturumdan) elinde kalmasın
      pushMe();
      startTicker();
      resize();          // önce tahtayı ekrana oturt, sonra çizmeye başla
      startLoop();
      updateHud();       // para/popülerlik doğru değerle görünsün
      startDay();
      if (!hudTimer) hudTimer = every(updateHud, 500);
      updateHud();
      updateHand();
      toast("Restoran açıldı. İyi mesailer!");
    }).catch(function () {
      // bir şey ters gittiyse en azından oyun açılsın
      if (!state.restaurant) state.restaurant = G.newRestaurant();
      try { resize(); startLoop(); startDay(); } catch (e) {}
    });
  }

  // Eski kayıtlarda para alanı eksik/bozuk olabilir: eksikse başlangıç
  // sermayesi verilir ki oyun kilitlenmesin (mağaza "Para: 0" demesin).
  function normalizeRestaurant(rest) {
    if (!rest || typeof rest !== "object") rest = G.newRestaurant();
    if (!Array.isArray(rest.items)) rest.items = G.newRestaurant().items;
    if (typeof rest.money !== "number" || !isFinite(rest.money)) rest.money = 1500;
    if (typeof rest.day !== "number" || rest.day < 1) rest.day = 1;
    if (typeof rest.popularity !== "number" || !isFinite(rest.popularity)) rest.popularity = 50;
    if (!Array.isArray(rest.unlockedFoods) || !rest.unlockedFoods.length) rest.unlockedFoods = ["hamburger", "patates", "kahve"];
    if (!rest.menu || typeof rest.menu !== "object") rest.menu = G.defaultMenu();
    if (!rest.w || !rest.h) { rest.w = 18; rest.h = 12; }
    return rest;
  }

  function loadRestaurant() {
    if (!db) {
      state.restaurant = G.newRestaurant();
      return Promise.resolve();
    }
    // Dinleyici EN BAŞTAN kurulur: ilk okuma gecikse/hatalasa bile
    // kayıtlı restoran (para, gün, eşyalar) kendiliğinden gelir.
    listenRestaurant();
    return db.collection("game").doc(G.RESTAURANT_ID).get().then(function (snap) {
      var d = snap.exists ? snap.data() : null;
      if (d && Array.isArray(d.items) && d.w && d.h) {
        state.restaurant = normalizeRestaurant(d);
      } else {
        state.restaurant = G.newRestaurant();
        return saveRestaurant(true);
      }
    }).catch(function () {
      // hata olsa da dinleyici gelirse oyun dolu gelir
      state.restaurant = state.restaurant || G.newRestaurant();
    });
  }

  var saveTimer = null;
  function saveRestaurant(immediate) {
    if (!db || !state.restaurant) return Promise.resolve();
    if (saveTimer) { clearTimeout(saveTimer); saveTimer = null; }
    var doSave = function () {
      var rest = normalizeRestaurant(state.restaurant);
      rest.savedAt = serverNow();
      state.lastSavedAt = Date.now();
      // Yalnızca dolu alanlar yazılır: eksik bir belge kaydı ezmesin.
      var doc = {
        w: rest.w, h: rest.h,
        items: rest.items,
        money: rest.money,
        day: rest.day,
        popularity: rest.popularity,
        unlockedFoods: rest.unlockedFoods,
        menu: rest.menu,
        savedAt: rest.savedAt,
      };
      return db.collection("game").doc(G.RESTAURANT_ID).set(doc, { merge: true });
    };
    if (immediate) return doSave();
    saveTimer = setTimeout(doSave, 800);
    return Promise.resolve();
  }

  function listenRestaurant() {
    if (!db) return;
    if (unsubRestaurant) unsubRestaurant();
    unsubRestaurant = db.collection("game").doc(G.RESTAURANT_ID).onSnapshot(function (snap) {
      if (!snap.exists) return;
      var d = snap.data();
      if (!d || !d.items) return;
      // kendi yazdığımız son hâli geri almayalım
      if (Date.now() - state.lastSavedAt < 1200) return;
      var incoming = normalizeRestaurant(d);
      // Sunucuda para/popülerlik yok ya da bozuksa yereldeki değeri koru ve
      // düzeltilmiş hâli sunucuya yaz: oyun asla 0 parada kilitlenmesin.
      var cur = state.restaurant || {};
      var needsFix = false;
      if (typeof d.money !== "number" || !isFinite(d.money)) { incoming.money = cur.money || 1500; needsFix = true; }
      if (typeof d.popularity !== "number" || !isFinite(d.popularity)) { incoming.popularity = cur.popularity || 50; needsFix = true; }
      state.restaurant = incoming;
      if (needsFix) saveRestaurant(true);
    });
  }

  $("saveBtn").addEventListener("click", function () {
    saveRestaurant(true).then(function () { toast("Kaydedildi."); });
  });

  /* ================= oyuncular ve hareket ================= */

  // Konum ve el kalıcıdır (Firestore game/players). İş istasyonu ve müşteri
  // durumu oyunu açık olan tarayıcıda tutulur: her kare yazmak gerekmiyor,
  // oyun da yeniden başlatıldığında yarım kalmış bir tabak sorun olmuyor.
  var players = {
    fahri: { x: 4, y: 5, hand: null, face: 1, busyUntil: 0, busyLabel: "" },
    yagmur: { x: 8, y: 5, hand: null, face: 1, busyUntil: 0, busyLabel: "" },
  };
  var me = null;

  function startPositions() {
    // başlangıç: mutfağın önünde yan yana
    players[state.role].x = 4.5; players[state.role].y = 5;
    players[state.otherRole].x = 7.5; players[state.otherRole].y = 5;
  }

  function listenPlayers() {
    if (!db) return;
    if (unsubPlayers) unsubPlayers();
    unsubPlayers = db.collection("game").doc("players").onSnapshot(function (snap) {
      var d = snap.data() || {};
      Object.keys(players).forEach(function (r) {
        var p = d[r];
        if (!p) return;
        if (typeof p.x === "number") players[r].x = p.x;
        if (typeof p.y === "number") players[r].y = p.y;
        // El yalnızca karşı oyuncu için ağdan okunur; kendi elimiz yereldir.
        if (r !== state.role) players[r].hand = p.hand || null;
      });
      updateHand();
    });
  }

  var lastPush = 0, pushQueued = false;
  function pushMe() {
    if (!db) return;
    var now = Date.now();
    if (now - lastPush < 200) {
      if (!pushQueued) {
        pushQueued = true;
        setTimeout(function () { pushQueued = false; pushMe(); }, 220);
      }
      return;
    }
    lastPush = now;
    var upd = {};
    var p = players[state.role];
    upd[state.role] = { x: Math.round(p.x * 100) / 100, y: Math.round(p.y * 100) / 100, hand: state.myHand };
    db.collection("game").doc("players").set(upd, { merge: true });
  }

  /* ================= iş istasyonları ================= */

  // İstasyon durumu: aynı anda kaç tabak işlenebilir + süre. Ocak/fırın
  // seviyesi "slots" verirse birden çok tabak paralel pişer.
  var stations = {};

  function stationKey(item) { return item.id; }

  function stationState(item) {
    var k = stationKey(item);
    if (!stations[k]) stations[k] = { slots: [], used: 0 };
    return stations[k];
  }

  function slotCount(item) {
    var d = G.EQUIPMENT[item.kind];
    var lv = d && d.levels[item.level || 0];
    return (lv && lv.slots) || 1;
  }

  function stationSpeed(item) {
    var d = G.EQUIPMENT[item.kind];
    var lv = d && d.levels[item.level || 0];
    return (lv && lv.speed) || 1;
  }

  // En yakın eşya (masa/sandalye dahil): dokununca bilgi verir.
  function nearestAny(maxTiles) {
    var p = players[state.role];
    var px = p.x * TILE, py = p.y * TILE;
    var best = null, bestD = (maxTiles || 1.5) * TILE;
    state.restaurant.items.forEach(function (it) {
      var f = G.footprint(it);
      var x0 = f.x * TILE, y0 = f.y * TILE;
      var x1 = (f.x + f.w) * TILE, y1 = (f.y + f.h) * TILE;
      var dx = Math.max(x0 - px, 0, px - x1);
      var dy = Math.max(y0 - py, 0, py - y1);
      var dist = Math.hypot(dx, dy);
      if (dist < bestD) { bestD = dist; best = it; }
    });
    return best;
  }

  function nearestStationOfKind(kind) {
    var list = state.restaurant.items.filter(function (it) { return it.kind === kind; });
    if (!list.length) return null;
    var p = players[state.role];
    var best = null, bestD = Infinity;
    list.forEach(function (it) {
      var f = G.footprint(it);
      var dx = (f.x + f.w / 2) - p.x, dy = (f.y + f.h / 2) - p.y;
      var d = Math.hypot(dx, dy);
      if (d < bestD) { bestD = d; best = it; }
    });
    return best;
  }

  // En yakın istasyon: eşyanın kapladığı dikdörtgenin KENARINA olan uzaklık
  // ölçülür (merkeze değil), böylece 2×1'lik fırının yanında durmak yeter.
  function nearestStation() {
    var p = players[state.role];
    var px = p.x * TILE, py = p.y * TILE;
    var best = null, bestD = 1.5 * TILE;
    state.restaurant.items.forEach(function (it) {
      var d = G.EQUIPMENT[it.kind];
      if (!d || it.kind === "table" || it.kind === "chair" || it.kind === "decor") return;
      var f = G.footprint(it);
      var x0 = f.x * TILE, y0 = f.y * TILE;
      var x1 = (f.x + f.w) * TILE, y1 = (f.y + f.h) * TILE;
      var dx = Math.max(x0 - px, 0, px - x1);
      var dy = Math.max(y0 - py, 0, py - y1);
      var dist = Math.hypot(dx, dy);
      if (dist < bestD) { bestD = dist; best = it; }
    });
    return best;
  }

  function nearestCustomer(maxTiles) {
    var p = players[state.role];
    var px = p.x * TILE, py = p.y * TILE;
    var best = null, bestD = (maxTiles || 2) * TILE;
    customers.forEach(function (c) {
      // c.x/c.y her zaman kare cinsinden tutulur.
      var cx = c.x * TILE, cy = c.y * TILE;
      var dist = Math.hypot(cx - px, cy - py);
      if (dist < bestD) { bestD = dist; best = c; }
    });
    return best;
  }

  function stationLabel(kind) {
    var d = G.EQUIPMENT[kind];
    return d ? d.name.toLowerCase() : kind;
  }

  /* ================= etkileşim ================= */

  function interact() {
    var p = players[state.role];
    if (state.busyUntil > Date.now()) { toast(state.busyLabel || "Biraz bekle…"); return; }
    state.busyLabel = "";
    p.hand = state.myHand;   // elin tek kaynağı state.myHand

    // 1) elinde tabak varsa ve yakında sipariş vermiş müşteri varsa: servis
    var near = nearestCustomer(2.6);
    var foodNear = customers.filter(function (c) {
      return (c.state === "waitingFood" || c.state === "ordering") &&
        Math.hypot(c.x - p.x, c.y - p.y) < 3.0;
    })[0];
    if (p.hand && p.hand.plated) {
      var target = (near && near.state === "waitingFood") ? near : foodNear;
      if (target && target.state === "waitingFood") { serveCustomer(target, p); return; }
      if (target && target.state === "ordering") {
        // siparişi al ve hemen servis et (elinde yemek varsa beklemesin)
        target.state = "waitingFood";
        target.waited = 0;
        if (target.food === p.hand.food) { serveCustomer(target, p); return; }
        toast("Bu müşteri " + G.RECIPES[target.food].name + " istedi. Elindeki: " + G.RECIPES[p.hand.food].name + ".");
        return;
      }
    }

    // 2) sipariş al: yakındaki müşteri bekliyorsa
    if (foodNear && foodNear.state === "ordering" && !p.hand) {
      foodNear.state = "waitingFood";
      foodNear.waited = 0;
      toast(G.NAMES[state.role] + " siparişi aldı: " + G.RECIPES[foodNear.food].name);
      return;
    }

    // Tabak hazırsa: müşteriye götür (istasyon arama).
    if (p.hand && p.hand.plated) {
      toast("Tabak hazır — bir masadaki müşteriye götür (Etkileşim).");
      return;
    }

    // Elinde tabak varsa: sıradaki adımın istasyonu (yakında olmasa bile).
    if (p.hand && G.RECIPES[p.hand.food]) {
      var rcp = G.RECIPES[p.hand.food];
      var stp = rcp.steps[Math.min(p.hand.step, rcp.steps.length - 1)];
      var needKind = rcp.stations[stp];
      if (!p.hand.plated && needKind) {
        var stHere = nearestStation();
        if (!stHere || stHere.kind !== needKind) {
          var tgt = nearestStationOfKind(needKind);
          if (tgt) {
            var tf2 = G.footprint(tgt);
            players[state.role].x = tf2.x + tf2.w / 2;
            players[state.role].y = tf2.y + tf2.h + 0.5;
            pushMe();
            toast(stp + " için " + stationLabel(needKind) + " — oraya geçtin, tekrar Etkileşim.");
            return;
          }
          toast("Bu adım için gereken istasyon yok — mağazadan alabilirsin.");
          return;
        }
      }
    }

    var st = nearestStation();
    if (!st) {
      if (near && near.state === "waitingFood") { toast("Yemeği mutfakta hazırla, sonra buraya getir."); return; }
      if (!p.hand) {
        // Elinde tabak yok: yakında sipariş bekleyen müşteri varsa sipariş al.
        var waiting = customers.filter(function (c) {
          return c.state === "ordering" && Math.hypot(c.x - p.x, c.y - p.y) < 3.2;
        })[0];
        if (waiting) {
          waiting.state = "waitingFood";
          waiting.waited = 0;
          toast(G.RECIPES[waiting.food].name + " siparişi alındı — hazırlayıp getir.");
          return;
        }
        openQuickCook();
        return;
      }
      toast("Yakında kullanılabilir bir istasyon yok.");
      return;
    }

    // eli boş: bu istasyonda bitmiş tabak varsa onu al
    if (!p.hand) {
      var donePlate = stationState(st).slots.filter(function (sl) { return sl.done; })[0];
      if (donePlate) {
        stationState(st).slots = stationState(st).slots.filter(function (sl) { return sl !== donePlate; });
        state.myHand = donePlate.hand;
        p.hand = state.myHand;
        pushMe(); updateHand();
        toast(G.RECIPES[state.myHand.food].name + " elinde.");
        return;
      }
    }

    if (p.hand) {
      // elinde tabak var: bu istasyonda sıradaki adımı yap
      var recipe = G.RECIPES[p.hand.food];
      var step = recipe.steps[p.hand.step];
      var need = recipe.stations[step];
      if (!step || !need) {
        // Tarif adımı tanınmadı (bozuk/eski kayıt): tabağı tabakla ve bitir.
        p.hand.plated = true;
        state.myHand = p.hand;
        updateHand(); pushMe();
        toast(G.RECIPES[p.hand.food].name + " hazır! Müşteriye götür.");
        return;
      }
      if (need !== st.kind) {
        // Doğru istasyona kendiliğinden yürü: oyuncu istasyon aramak zorunda
        // kalmasın.
        var target = nearestStationOfKind(need);
        if (target) {
          var tf = G.footprint(target);
          players[state.role].x = tf.x + tf.w / 2;
          players[state.role].y = tf.y + tf.h + 0.4;
          pushMe();
          toast(step + " için " + stationLabel(need) + " — oraya geçtin, tekrar Etkileşim.");
        } else {
          toast("Bu adım için gereken istasyon yok — mağazadan alabilirsin.");
        }
        return;
      }
      // İstasyon doluysa bile çalışabilir: eski tabaklar temizlenir.
      var busy = stationState(st).slots.length;
      if (slotCount(st) <= busy) stationState(st).slots = stationState(st).slots.slice(busy - slotCount(st) + 1);
      startStep(p, st, recipe, step);
      return;
    }

    // eli boş: yeni sipariş mi, hazır tabak alma mı?
    var readyPlate = stationState(st).slots.filter(function (s) { return s.done; })[0];
    if (readyPlate) {
      state.myHand = readyPlate.hand; p.hand = state.myHand;
      stationState(st).slots = stationState(st).slots.filter(function (s) { return s !== readyPlate; });
      pushMe(); updateHand();
      toast(G.RECIPES[p.hand.food].name + " elinde.");
      return;
    }
    if (st.kind === "serve" || st.kind === "prep" || st.kind === "fridge") {
      openQuickCook();
    } else {
      toast("Önce bir yemek hazırlamaya başla (hazırlık tezgâhı).");
    }
  }

  function startStep(p, st, recipe, step) {
    var dur = Math.max(900, Math.min(3000, (recipe.cookTime * 450) / stationSpeed(st)));
    var slot = { hand: state.myHand, done: false, endsAt: Date.now() + dur, label: step };
    stationState(st).slots.push(slot);
    state.busyUntil = Date.now() + dur;
    state.busyLabel = step + "…";
    p.busyUntil = state.busyUntil;
    p.busyLabel = state.busyLabel;
    // tabak istasyonda: oyuncunun elinden çık (tek kaynak state.myHand)
    state.myHand = null;
    p.hand = null;
    pushMe(); updateHand();
    toast(step + "…");
    setTimeout(function () {
      slot.done = true;
      state.busyUntil = 0;
      state.busyLabel = "";
      p.busyUntil = 0;
      p.busyLabel = "";
      // İş bitince tabak kendiliğinden eline döner (oyuncu beklemek zorunda
      // kalmaz, tabak istasyonda kaybolmaz).
      if (!state.myHand && !slot.taken) {
        slot.taken = true;
        stationState(st).slots = stationState(st).slots.filter(function (x) { return x !== slot; });
        state.myHand = slot.hand;
        if (state.myHand) state.myHand.step = Math.min(state.myHand.step + 1, G.RECIPES[state.myHand.food].steps.length);
        p.hand = state.myHand;
        pushMe();
        if (state.myHand && state.myHand.step >= G.RECIPES[state.myHand.food].steps.length) {
          state.myHand.plated = true;
          toast(G.RECIPES[state.myHand.food].name + " hazır! Müşteriye götür.");
        } else if (state.myHand) {
          toast(slot.label + " tamam · sıradaki: " + G.RECIPES[state.myHand.food].steps[state.myHand.step]);
        }
      }
      updateHand();
    }, dur);
  }

  function serveCustomer(c, p) {
    p.hand = state.myHand;
    if (c.food !== p.hand.food) {
      toast("Bu müşteri " + G.RECIPES[c.food].name + " istedi.");
      return;
    }
    c.state = "eating";
    c.waited = 0;
    state.myHand = null; p.hand = null;
    state.stats.served++;
    pushMe(); updateHand();
    toast("Servis edildi: " + G.RECIPES[c.food].name);
  }

  function updateHand() {
    var el = $("handInfo");
    if (!el) return;
    if (state.busyUntil > Date.now() && state.busyLabel) { el.textContent = state.busyLabel; return; }
    var hand = state.myHand;
    if (!hand || !G.RECIPES[hand.food]) { el.textContent = "Elinde bir şey yok"; return; }
    var r = G.RECIPES[hand.food];
    var step = r.steps[Math.min(hand.step, r.steps.length - 1)];
    el.textContent = r.name + (hand.plated ? " · tabakta" : " · sıradaki: " + step);
  }

  $("actBtn").addEventListener("click", interact);

  function openQuickCook() {
    var rest = state.restaurant;
    var foods = Object.keys(G.unlockedRecipes(rest));
    var box = $("menuBox");
    box.innerHTML = "<h3>Ne hazırlayalım?</h3><p class='muted'>Yemeği seç, sonra istasyonlarda adım adım hazırla. Sıra: " +
      foods.map(function (f) { return G.RECIPES[f].name; }).join(" · ") + "</p>";
    foods.forEach(function (f) {
      var b = document.createElement("button");
      b.className = "ghost-btn";
      var stepsTxt = G.RECIPES[f].steps.map(function (st) {
        return st + " (" + stationLabel(G.RECIPES[f].stations[st]) + ")";
      }).join(" → ");
      b.textContent = G.RECIPES[f].name + " · " + (rest.menu[f] || G.RECIPES[f].price) + " ₺ — " + stepsTxt;
      b.addEventListener("click", function () {
        state.myHand = { food: f, step: 0, plated: false };
        players[state.role].hand = state.myHand;
        pushMe();
        updateHand();
        $("menuModal").hidden = true;
        pushMe();
        toast(G.RECIPES[f].name + " hazırlığı başladı.");
      });
      box.appendChild(b);
    });
    var close = document.createElement("button");
    close.className = "ghost-btn";
    close.textContent = "Vazgeç";
    close.addEventListener("click", function () { $("menuModal").hidden = true; });
    box.appendChild(close);
    $("menuModal").hidden = false;
  }

  /* ================= müşteri yapay zekâsı ================= */

  var customers = [];
  var customerSeq = 0;

  function spawnCustomer() {
    var rest = state.restaurant;
    var tables = rest.items.filter(function (i) { return i.kind === "table"; });
    if (!tables.length) return;
    var free = tables.filter(function (t) {
      return !customers.some(function (c) { return c.tableId === t.id && c.state !== "left"; });
    });
    if (!free.length) return;
    var table = free[Math.floor(Math.random() * free.length)];
    var typeId = G.pickWeighted(G.CUSTOMERS);
    var type = G.CUSTOMERS[typeId];
    var foods = Object.keys(G.unlockedRecipes(rest));
    var food = foods[Math.floor(Math.random() * foods.length)];
    customers.push({
      id: "c" + (++customerSeq),
      typeId: typeId,
      tableId: table.id,
      food: food,
      state: "toTable",   // toTable → ordering → waitingFood → eating → paying → left
      patience: type.patience,
      waited: 0,
      satisfaction: 1,
      tip: 0,
      // Kare cinsinden konum (çizimde TILE ile çarpılır).
      x: table.x + 0.5,
      y: table.y + 0.5,
      walk: 0,
    });
    state.stats.customers++;
  }

  function updateCustomers(dt) {
    var rest = state.restaurant;
    customers.forEach(function (c) {
      if (c.state === "left") return;
      if (c.state === "toTable") {
        // kapıdan masaya yürüme (görsel): kısa bir gecikme
        c.walk += dt;
        if (c.walk > 1.2) { c.state = "ordering"; c.waited = 0; }
        return;
      }
      if (c.state === "ordering") {
        // siparişi bir oyuncunun alması gerekiyor; alınmazsa gider
        c.waited += dt;
        if (c.waited > c.patience) {
          c.state = "left"; c.satisfaction = 0; state.stats.left++;
        }
        return;
      }
      if (c.state === "waitingFood") {
        c.waited += dt;
        if (c.waited > c.patience) {
          c.state = "left"; c.satisfaction = 0; state.stats.left++;
        }
        return;
      }
      if (c.state === "eating") {
        c.waited += dt;
        if (c.waited > 6) payCustomer(c, rest);
        return;
      }
      if (c.state === "paying") {
        c.waited += dt;
        if (c.waited > 2) c.state = "left";
      }
    });
    customers = customers.filter(function (c) { return c.state !== "left"; });
  }

  function payCustomer(c, rest) {
    var price = rest.menu[c.food] || G.RECIPES[c.food].price;
    var penalty = G.pricePenalty(rest, c.food);
    var type = G.CUSTOMERS[c.typeId];
    var speedBonus = G.clamp(1 - (c.waited / Math.max(1, c.patience)) * 0.5, 0.3, 1);
    c.satisfaction = G.clamp(1 - penalty - (c.waited / (c.patience * 2)), 0, 1);
    var tipChance = type.tipChance * c.satisfaction;
    c.tip = Math.random() < tipChance ? Math.round(price * 0.12 * type.tipMul * c.satisfaction) : 0;
    state.stats.revenue += price;
    state.stats.tips += c.tip;
    state.stats.cost += G.RECIPES[c.food].cost;
    state.stats.sold++;
    // Para anında kasaya girer (gün sonunu beklemez), kaydedilir.
    rest.money = (typeof rest.money === "number" ? rest.money : 1500) + price + c.tip - G.RECIPES[c.food].cost;
    state.stats.paidCost = (state.stats.paidCost || 0) + G.RECIPES[c.food].cost;
    toast("+" + price + (c.tip ? " ₺ + " + c.tip + " ₺ bahşiş" : " ₺"));
    saveRestaurant();
    updateHud();
    if (c.satisfaction > 0.5) state.stats.happy++;
    c.state = "paying";
    c.waited = 0;
    void speedBonus;
  }

  /* ================= etkileşim ================= */





  $("actBtn").addEventListener("click", interact);


  /* ================= müşteri yapay zekâsı ================= */

  var customerSeq = 0;



  /* ================= etkileşim ================= */





  $("actBtn").addEventListener("click", interact);


  /* ================= mağaza / menü / rapor ================= */

  $("shopBtn").addEventListener("click", openShop);
  $("menuBtn").addEventListener("click", openMenuEditor);

  // Eşya seçimi (taşı / döndür / sat) — oyuncunun yakınındaki eşyalar listelenir.
  $("editBtn").addEventListener("click", openEditPanel);

  function openEditPanel() {
    var rest = state.restaurant;
    var p = players[state.role];
    var box = $("menuBox");
    box.innerHTML = "<h3>Eşyalar</h3><p class='muted'>Yakınındaki eşyayı seç: R döndür · G sat · ok tuşları taşı.</p>";
    var near = rest.items.filter(function (it) {
      var f = G.footprint(it);
      var dx = Math.max(f.x - p.x, 0, p.x - (f.x + f.w));
      var dy = Math.max(f.y - p.y, 0, p.y - (f.y + f.h));
      return Math.hypot(dx, dy) < 2.2;
    });
    if (!near.length) {
      var warn = document.createElement("p");
      warn.className = "muted";
      warn.textContent = "Yakınında eşya yok. Tahtaya dokunarak bir eşyanın yanına yürü.";
      box.appendChild(warn);
    }
    near.forEach(function (it) {
      var d = G.EQUIPMENT[it.kind];
      var b = document.createElement("button");
      b.className = "ghost-btn";
      b.textContent = d.name + (it.level ? " · sv" + it.level : "");
      b.addEventListener("click", function () {
        selectedItem = it;
        $("menuModal").hidden = true;
        toast(d.name + " seçildi · R döndür · G sat · ok tuşları taşı");
      });
      box.appendChild(b);
    });
    var close = document.createElement("button");
    close.className = "ghost-btn";
    close.textContent = "Kapat";
    close.addEventListener("click", function () { $("menuModal").hidden = true; });
    box.appendChild(close);
    $("menuModal").hidden = false;
  }

  function openShop() {
    var rest = state.restaurant;
    var box = $("shopBox");
    box.innerHTML = "<h3>Mağaza</h3><p class='muted'>Para: " + Math.round(rest.money) + " ₺</p>";
    var grid = document.createElement("div");
    grid.className = "shop-grid";
    G.EQUIP_IDS.forEach(function (kind) {
      var d = G.EQUIPMENT[kind];
      var price = G.equipmentPrice(kind, 0);
      var el = document.createElement("div");
      el.className = "shop-item";
      el.innerHTML = '<div class="t">' + d.name + '</div><div class="d">' + d.w + "×" + d.h + " kare · " + price + " ₺</div>";
      var b = document.createElement("button");
      b.textContent = "Satın al";
      b.disabled = rest.money < price;
      b.addEventListener("click", function () {
        var res = G.buyEquipment(rest, kind);
        if (!res.ok) { toast(res.reason); return; }
        saveRestaurant(true);
        openShop();
        toast(d.name + " alındı.");
      });
      el.appendChild(b);
      grid.appendChild(el);
    });
    box.appendChild(grid);

    var exp = document.createElement("button");
    exp.className = "ghost-btn";
    exp.textContent = "Restoranı büyüt · " + G.expandCost(rest) + " ₺";
    exp.addEventListener("click", function () {
      var res = G.expandRestaurant(rest);
      if (!res.ok) { toast(res.reason); return; }
      saveRestaurant(true);
      openShop();
      toast("Restoran büyüdü: " + res.w + "×" + res.h);
    });
    box.appendChild(exp);

    var close = document.createElement("button");
    close.className = "ghost-btn";
    close.textContent = "Kapat";
    close.addEventListener("click", function () { $("shopModal").hidden = true; });
    box.appendChild(close);
    $("shopModal").hidden = false;
  }

  function openMenuEditor() {
    var rest = state.restaurant;
    var box = $("menuBox");
    box.innerHTML = "<h3>Menü ve fiyatlar</h3><p class='muted'>Fiyatı yükseltirsen kâr artar, müşteri memnuniyeti düşer.</p>";
    Object.keys(G.unlockedRecipes(rest)).forEach(function (f) {
      var r = G.RECIPES[f];
      var b = G.priceBounds(f);
      var row = document.createElement("div");
      row.className = "menu-row";
      row.innerHTML = '<span class="nm">' + r.name + '</span>';
      var input = document.createElement("input");
      input.type = "range";
      input.min = b.min; input.max = b.max; input.step = 5;
      input.value = rest.menu[f] || r.price;
      var pr = document.createElement("span");
      pr.className = "pr";
      pr.textContent = input.value + " ₺";
      input.addEventListener("input", function () {
        pr.textContent = input.value + " ₺";
        G.setPrice(rest, f, Number(input.value));
        saveRestaurant();
      });
      row.appendChild(input);
      row.appendChild(pr);
      box.appendChild(row);
    });
    var close = document.createElement("button");
    close.className = "ghost-btn";
    close.textContent = "Kapat";
    close.addEventListener("click", function () { $("menuModal").hidden = true; });
    box.appendChild(close);
    $("menuModal").hidden = false;
  }

  function showReport(report) {
    var box = $("reportBox");
    var rows = [
      ["Gün", report.day],
      ["Toplam müşteri", report.customers],
      ["Servis edilen", report.served],
      ["Satılan yemek", report.sold],
      ["Gelir", report.revenue + " ₺"],
      ["Malzeme gideri", "-" + report.cost + " ₺"],
      ["Bahşişler", "+" + report.tips + " ₺"],
      ["Net kazanç", report.net + " ₺"],
      ["Memnun müşteri", report.happy],
      ["Ayrılan müşteri", report.left],
      ["Popülerlik", report.popularity + " (" + (report.popDelta >= 0 ? "+" : "") + report.popDelta + ")"],
    ];
    if (report.support) rows.push(["Destek sermayesi", "+" + report.support + " ₺"]);
    box.innerHTML = "<h3>Gün sonu raporu</h3><p class='muted'>Gün " + report.day + " tamamlandı.</p>";
    var wrap = document.createElement("div");
    wrap.className = "report-rows";
    rows.forEach(function (r) {
      var el = document.createElement("div");
      el.className = "r";
      el.innerHTML = "<span>" + r[0] + "</span><b>" + r[1] + "</b>";
      wrap.appendChild(el);
    });
    box.appendChild(wrap);
    var next = document.createElement("button");
    next.className = "gate-submit";
    next.textContent = "Yeni güne başla";
    next.addEventListener("click", function () {
      $("reportModal").hidden = true;
      G.newDay(state.restaurant);
      state.stats = G.emptyStats();
      saveRestaurant(true);
      startDay();
    });
    box.appendChild(next);
    $("reportModal").hidden = false;
  }

  /* ================= gün döngüsü ================= */

  function startDay() {
    var rest = state.restaurant;
    // zaten açık bir gün varsa ikinci kez başlatma (çift müşteri üretmesin)
    if (state.dayRunning) return;
    state.dayRunning = true;
    state.dayEndsAt = Date.now() + G.dayDurationMs(rest);
    state.stats = G.emptyStats();
    state.myHand = null;
    state.busyUntil = 0;
    state.busyLabel = "";
    customers = [];
    state.dayTotal = G.customersForDay(rest);
    if (spawnTimer) clearInterval(spawnTimer);
    spawnTimer = every(function () {
      if (!state.dayRunning) return;
      if (state.stats.customers >= state.dayTotal) return;
      spawnCustomer();
    }, 3000);
    updateHud();
    toast("Gün " + rest.day + " başladı — " + state.dayTotal + " müşteri bekleniyor.");
  }

  var spawnTimer = null;

  // Gün ne zaman biter: süre dolduğunda VEYA bütün müşteriler gelip
  // işi bittiğinde. Müşteriler bitene kadar kısa bir ek süre verilir.
  function dayFinished() {
    if (!state.dayRunning) return false;
    var allCame = state.stats.customers >= state.dayTotal;
    var noneWaiting = customers.length === 0;
    if (allCame && noneWaiting) return true;
    // Müşteri hâlâ masadaysa (sipariş bekliyor/yiyor) kısa bir ek süre ver:
    // oyun bir anda kapanıp tabak yarım kalmasın.
    if (allCame) return Date.now() >= state.dayEndsAt + 20000;
    return Date.now() >= state.dayEndsAt;
  }

  // Para bittiyse oyun kilitlenmesin: yeni güne küçük bir destek sermayesi.
  var SUPPORT_MONEY = 400;

  function endDay() {
    state.dayRunning = false;
    if (spawnTimer) { clearInterval(spawnTimer); spawnTimer = null; }
    var report = G.closeDay(state.restaurant, state.stats);
    // İflas koruması: kasada 100 ₺'den az kaldıysa yeni güne destek.
    if (state.restaurant.money < 100) {
      state.restaurant.money += SUPPORT_MONEY;
      report.support = SUPPORT_MONEY;
      toast("Kasa boştu — yeni güne " + SUPPORT_MONEY + " ₺ destek sermayesi eklendi.");
    }
    saveRestaurant(true);
    updateHud();
    showReport(report);
  }

  /* ================= 3B kuşbakışı çizim ================= */

  var canvas = $("board"), ctx = canvas.getContext("2d");
  var world = $("world");
  // Izgara düz değil, izometrik (2:1) yansıtılır; eşyaların yüksekliği var,
  // duvarlar ve gölgeler hacim verir. Mantık katmanı hâlâ kare ızgarada.

  var ISO_X = 1.15, ISO_Y = 0.58;   // izometrik oran (2:1'e yakın)
  var WALL_H = 34;                  // duvar yüksekliği (px)
  var H_ITEM = 22;                  // eşya yüksekliği (px)
  var H_TABLE = 15, H_CHAIR = 11, H_DECOR = 8;

  function isoPoint(tx, ty) {
    return { x: (tx - ty) * ISO_X * TILE, y: (tx + ty) * ISO_Y * TILE };
  }

  // Dünya sınırları: izometrik dönüşümden sonra
  function worldBounds(rest) {
    var a = isoPoint(0, 0), b = isoPoint(rest.w, 0), c = isoPoint(0, rest.h), d = isoPoint(rest.w, rest.h);
    var minX = Math.min(a.x, b.x, c.x, d.x), maxX = Math.max(a.x, b.x, c.x, d.x);
    var minY = Math.min(a.y, b.y, c.y, d.y), maxY = Math.max(a.y, b.y, c.y, d.y);
    return { minX: minX, maxX: maxX, minY: minY - WALL_H - 40, maxY: maxY + 40,
             w: maxX - minX, h: (maxY + 40) - (minY - WALL_H - 40) };
  }

  function resize() {
    var rest = state.restaurant;
    if (!rest) return;
    var b = worldBounds(rest);
    var pad = 40;
    canvas.width = Math.ceil(b.w + pad * 2);
    canvas.height = Math.ceil(b.h + pad * 2);
    canvas.style.width = canvas.width + "px";
    canvas.style.height = canvas.height + "px";
    state.originX = pad - b.minX;
    state.originY = pad - b.minY;
    var vw = window.innerWidth, vh = window.innerHeight;
    // Tuval en az ekran kadar olsun: aksi hâlde tarayıcı tuvali kırpar.
    if (canvas.width < vw) {
      state.originX += (vw - canvas.width) / 2;
      canvas.width = Math.ceil(vw);
      canvas.style.width = canvas.width + "px";
    }
    if (canvas.height < vh) {
      state.originY += (vh - canvas.height) / 2;
      canvas.height = Math.ceil(vh);
      canvas.style.height = canvas.height + "px";
    }
    // Ölçek: tuval zaten ekran boyutunda olduğu için 1 (gerekirse küçült).
    camScale = Math.min(1, vw / canvas.width, vh / canvas.height);
    var tx = Math.max(0, (vw - canvas.width * camScale) / 2);
    var ty = Math.max(0, (vh - canvas.height * camScale) / 2);
    world.style.transform = "translate(" + tx + "px," + ty + "px) scale(" + camScale + ")";
    state.scale = camScale;
  }
  window.addEventListener("resize", function () {
    if (!state.restaurant) return;
    resize();
    try { draw(); } catch (e) {}
  });

  function isoXY(tx, ty) {
    var p = isoPoint(tx, ty);
    return { x: p.x + state.originX, y: p.y + state.originY };
  }

  function shade(hex, amt) {
    var h = String(hex || "#888888").replace("#", "");
    if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
    var r = parseInt(h.slice(0, 2), 16), g = parseInt(h.slice(2, 4), 16), b = parseInt(h.slice(4, 6), 16);
    if (isNaN(r) || isNaN(g) || isNaN(b)) { r = g = b = 136; }
    r = G.clamp(Math.round(r + amt), 0, 255);
    g = G.clamp(Math.round(g + amt), 0, 255);
    b = G.clamp(Math.round(b + amt), 0, 255);
    return "rgb(" + r + "," + g + "," + b + ")";
  }

  function tilePath(tx, ty, inset) {
    inset = inset || 0;
    var p0 = isoXY(tx + inset, ty + inset);
    var p1 = isoXY(tx + 1 - inset, ty + inset);
    var p2 = isoXY(tx + 1 - inset, ty + 1 - inset);
    var p3 = isoXY(tx + inset, ty + 1 - inset);
    ctx.beginPath();
    ctx.moveTo(p0.x, p0.y);
    ctx.lineTo(p1.x, p1.y);
    ctx.lineTo(p2.x, p2.y);
    ctx.lineTo(p3.x, p3.y);
    ctx.closePath();
  }

  // Yüksekliği olan blok: gölge + iki yan yüz + üst yüz
  function isoBox(tx, ty, tw, th, height, topColor, sideA, sideB) {
    var top = [isoXY(tx, ty), isoXY(tx + tw, ty), isoXY(tx + tw, ty + th), isoXY(tx, ty + th)];

    ctx.fillStyle = "rgba(0,0,0,.28)";
    var s0 = isoXY(tx + 0.1, ty + 0.12), s1 = isoXY(tx + tw + 0.1, ty + 0.12);
    var s2 = isoXY(tx + tw + 0.1, ty + th + 0.12), s3 = isoXY(tx + 0.1, ty + th + 0.12);
    ctx.beginPath();
    ctx.moveTo(s0.x, s0.y); ctx.lineTo(s1.x, s1.y); ctx.lineTo(s2.x, s2.y); ctx.lineTo(s3.x, s3.y);
    ctx.closePath(); ctx.fill();

    ctx.fillStyle = sideA;
    ctx.beginPath();
    ctx.moveTo(top[3].x, top[3].y);
    ctx.lineTo(top[2].x, top[2].y);
    ctx.lineTo(top[2].x, top[2].y - height);
    ctx.lineTo(top[3].x, top[3].y - height);
    ctx.closePath(); ctx.fill();

    ctx.fillStyle = sideB;
    ctx.beginPath();
    ctx.moveTo(top[1].x, top[1].y);
    ctx.lineTo(top[2].x, top[2].y);
    ctx.lineTo(top[2].x, top[2].y - height);
    ctx.lineTo(top[1].x, top[1].y - height);
    ctx.closePath(); ctx.fill();

    ctx.fillStyle = topColor;
    ctx.beginPath();
    ctx.moveTo(top[0].x, top[0].y - height);
    ctx.lineTo(top[1].x, top[1].y - height);
    ctx.lineTo(top[2].x, top[2].y - height);
    ctx.lineTo(top[3].x, top[3].y - height);
    ctx.closePath(); ctx.fill();
    ctx.strokeStyle = "rgba(0,0,0,.22)";
    ctx.lineWidth = 1;
    ctx.stroke();
    return top;
  }

  function itemHeight(kind) {
    if (kind === "table") return H_TABLE;
    if (kind === "chair") return H_CHAIR;
    if (kind === "decor") return H_DECOR;
    return H_ITEM;
  }

  var drawCount = 0;
  function draw() {
    var rest = state.restaurant;
    if (!rest || !ctx) return;
    drawCount++;
    if (drawCount === 2) {
      debugLog("tuval " + canvas.width + "x" + canvas.height + " css " + canvas.style.width + "x" + canvas.style.height +
        " ekran " + window.innerWidth + "x" + window.innerHeight);
      debugLog("transform " + (world && world.style ? world.style.transform : "?"));
      debugLog("oyun gizli mi: " + (document.getElementById("game") ? document.getElementById("game").hidden : "?"));
    }
    if (!rest) return;
    ctx.clearRect(0, 0, canvas.width, canvas.height);

    var bg = ctx.createLinearGradient(0, 0, 0, canvas.height);
    bg.addColorStop(0, "#151318");
    bg.addColorStop(1, "#0c0a0e");
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    // zemin: damalı taşlar
    for (var y = 0; y < rest.h; y++) {
      for (var x = 0; x < rest.w; x++) {
        tilePath(x, y, 0);
        var inner = !(x === 0 || y === 0 || x === rest.w - 1 || y === rest.h - 1);
        ctx.fillStyle = inner ? ((x + y) % 2 ? "#3a3340" : "#463d4b") : "#2a2430";
        ctx.fill();
        ctx.strokeStyle = "rgba(0,0,0,.14)";
        ctx.lineWidth = 1;
        ctx.stroke();
      }
    }

    // duvarlar: arkadaki iki kenar
    for (var i = 0; i < rest.w; i++) isoBox(i, 0, 1, 1, WALL_H, "#544a5f", "#3b3444", "#312b39");
    for (var j = 0; j < rest.h; j++) isoBox(rest.w - 1, j, 1, 1, WALL_H, "#544a5f", "#3b3444", "#312b39");

    // çizim sırası: uzaktan yakına
    var drawn = [];
    rest.items.forEach(function (it) { drawn.push({ kind: "item", it: it }); });
    customers.forEach(function (c) { drawn.push({ kind: "cust", c: c }); });
    Object.keys(players).forEach(function (r) { drawn.push({ kind: "player", r: r }); });

    function depthOf(o) {
      if (o.kind === "item") { var f = G.footprint(o.it); return f.x + f.y + f.w + f.h; }
      if (o.kind === "cust") return (o.c.x / TILE) + (o.c.y / TILE) + 2;
      var p = players[o.r];
      return p.x + p.y + 2;
    }
    drawn.sort(function (a, b) { return depthOf(a) - depthOf(b); });

    drawn.forEach(function (o) {
      if (o.kind === "item") drawItem(o.it);
      else if (o.kind === "cust") drawCustomer(o.c);
      else drawPlayer(o.r);
    });

    if (selectedItem) {
      var sf = G.footprint(selectedItem);
      ctx.strokeStyle = "#e2835d";
      ctx.lineWidth = 2;
      ctx.setLineDash([5, 4]);
      tilePath(sf.x, sf.y, 0);
      ctx.stroke();
      ctx.setLineDash([]);
    }
  }

  function drawItem(it) {
    var d = G.EQUIPMENT[it.kind];
    if (!d) return;
    var f = G.footprint(it);
    var h = itemHeight(it.kind);
    var base = d.tint;
    var top = shade(base, 20);
    var left = shade(base, -38);
    var right = shade(base, -16);
    if (it.kind === "table") { top = "#bb8d5e"; left = "#7a5636"; right = "#906842"; }
    if (it.kind === "chair") { top = "#8d7052"; left = "#5d4833"; right = "#6d553d"; }
    if (it.kind === "cook") { top = "#e2735f"; left = "#8e3f34"; right = "#a94b3c"; }
    if (it.kind === "oven") { top = "#d9a44b"; left = "#8a6222"; right = "#a3762c"; }

    isoBox(f.x, f.y, f.w, f.h, h, top, left, right);

    var c = isoXY(f.x + f.w / 2, f.y + f.h / 2);
    var cy = c.y - h;
    if (it.kind === "cook") {
      ctx.fillStyle = "rgba(20,16,14,.55)";
      ctx.beginPath();
      ctx.ellipse(c.x, cy, f.w * TILE * 0.26, f.h * TILE * 0.15, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "rgba(255,150,80,.8)";
      ctx.beginPath();
      ctx.ellipse(c.x, cy, f.w * TILE * 0.13, f.h * TILE * 0.07, 0, 0, Math.PI * 2);
      ctx.fill();
    } else if (it.kind === "sink") {
      ctx.fillStyle = "rgba(200,235,255,.35)";
      ctx.beginPath();
      ctx.ellipse(c.x, cy, f.w * TILE * 0.22, f.h * TILE * 0.12, 0, 0, Math.PI * 2);
      ctx.fill();
    } else if (it.kind === "prep" || it.kind === "table") {
      ctx.fillStyle = "rgba(255,255,255,.10)";
      ctx.beginPath();
      ctx.ellipse(c.x, cy, f.w * TILE * 0.22, f.h * TILE * 0.12, 0, 0, Math.PI * 2);
      ctx.fill();
    }

    var slots = stationState(it).slots || [];
    slots.forEach(function (sl, idx) {
      var off = (idx - (slots.length - 1) / 2) * 0.28;
      var sp = isoXY(f.x + f.w / 2 + off, f.y + f.h / 2 + off);
      var sy = sp.y - h - 4;
      ctx.fillStyle = sl.done ? "#f4efe6" : "rgba(244,239,230,.45)";
      ctx.beginPath();
      ctx.ellipse(sp.x, sy, 7, 4, 0, 0, Math.PI * 2);
      ctx.fill();
      if (sl.done) {
        ctx.strokeStyle = "rgba(99,203,134,.9)";
        ctx.lineWidth = 1.4;
        ctx.stroke();
      }
    });

    var lp = isoXY(f.x + f.w / 2, f.y + f.h + 0.22);
    ctx.font = "600 9px Inter,sans-serif";
    ctx.textAlign = "center";
    ctx.fillStyle = "rgba(0,0,0,.55)";
    var tw = ctx.measureText(d.name).width;
    roundRect(lp.x - tw / 2 - 4, lp.y - 9, tw + 8, 13, 4);
    ctx.fill();
    ctx.fillStyle = "#efe6e0";
    ctx.fillText(d.name, lp.x, lp.y);

    if (it.level > 0) {
      var bp = isoXY(f.x + f.w * 0.8, f.y + f.h * 0.2);
      ctx.fillStyle = "rgba(0,0,0,.6)";
      ctx.beginPath();
      ctx.arc(bp.x, bp.y - h, 7, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "#f2c25f";
      ctx.font = "700 8px Inter,sans-serif";
      ctx.textAlign = "center";
      ctx.fillText(String(it.level), bp.x, bp.y - h + 3);
    }
  }

  function drawChar(tx, ty, color, letter, ring) {
    var p = isoXY(tx, ty);
    var bob = Math.sin(Date.now() / 260) * 1.2;
    ctx.fillStyle = "rgba(0,0,0,.38)";
    ctx.beginPath();
    ctx.ellipse(p.x, p.y + 2, 10, 5.5, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = shade(color, -32);
    ctx.beginPath();
    ctx.ellipse(p.x, p.y - 7 + bob, 9, 7, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(p.x, p.y - 15 + bob, 7.5, 0, Math.PI * 2);
    ctx.fill();
    if (ring) {
      ctx.strokeStyle = ring;
      ctx.lineWidth = 1.6;
      ctx.stroke();
    }
    ctx.fillStyle = "#15110e";
    ctx.font = "700 8px Inter,sans-serif";
    ctx.textAlign = "center";
    ctx.fillText(letter, p.x, p.y - 12 + bob);
  }

  function drawPlayer(r) {
    var p = players[r];
    drawChar(p.x + 0.5, p.y + 0.5, G.COLORS[r], G.NAMES[r][0], r === state.role ? "rgba(255,255,255,.85)" : null);
    if (p.hand) {
      var hp = isoXY(p.x + 0.5, p.y + 0.5);
      ctx.fillStyle = "#f4efe6";
      ctx.beginPath();
      ctx.ellipse(hp.x + 8, hp.y - 16, 5, 3, 0, 0, Math.PI * 2);
      ctx.fill();
      if (p.hand.plated) {
        ctx.strokeStyle = "rgba(99,203,134,.9)";
        ctx.lineWidth = 1.2;
        ctx.stroke();
      }
    }
  }

  function drawCustomer(c) {
    var tx = c.x / TILE, ty = c.y / TILE;
    drawChar(tx, ty, G.CUSTOMERS[c.typeId].color, "•", null);
    var p = isoXY(tx, ty);
    if (c.state === "ordering" || c.state === "waitingFood") {
      var pct = G.clamp(1 - c.waited / Math.max(1, c.patience), 0, 1);
      ctx.fillStyle = "rgba(0,0,0,.6)";
      ctx.fillRect(p.x - 11, p.y - 32, 22, 4);
      ctx.fillStyle = pct > 0.5 ? "#63cb86" : pct > 0.25 ? "#f2c25f" : "#e0776b";
      ctx.fillRect(p.x - 11, p.y - 32, 22 * pct, 4);
      ctx.fillStyle = "#f2c25f";
      ctx.font = "700 11px Inter,sans-serif";
      ctx.textAlign = "center";
      ctx.fillText(c.state === "ordering" ? "?" : "!", p.x, p.y - 36);
    }
  }

  function roundRect(x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  /* ================= eşya düzenleme (taşı / döndür / sat) ================= */

  var selectedItem = null;

  function itemAt(tx, ty) {
    var found = null;
    state.restaurant.items.forEach(function (it) {
      if (found) return;
      var f = G.footprint(it);
      if (tx >= f.x && tx < f.x + f.w && ty >= f.y && ty < f.y + f.h) found = it;
    });
    return found;
  }

  function toggleSelect(tx, ty) {
    var it = itemAt(tx, ty);
    selectedItem = it && it !== selectedItem ? it : null;
    if (selectedItem) {
      var d = G.EQUIPMENT[selectedItem.kind];
      toast(d.name + " seçildi · R döndür · G sat · tekrar dokun bırak");
    }
  }

  function rotateSelected() {
    if (!selectedItem) return;
    var r = G.rotateEquipment(state.restaurant, selectedItem.id);
    if (!r.ok) { toast(r.reason); return; }
    saveRestaurant(true);
  }

  function sellSelected() {
    if (!selectedItem) return;
    var d = G.EQUIPMENT[selectedItem.kind];
    var r = G.sellEquipment(state.restaurant, selectedItem.id);
    if (!r.ok) { toast(r.reason); return; }
    selectedItem = null;
    saveRestaurant(true);
    toast(d.name + " satıldı (+" + r.refund + " ₺).");
  }

  // seçili eşyayı bir kare sağa/sola/yukarı/aşağı taşı
  function nudgeSelected(dx, dy) {
    if (!selectedItem) return;
    var r = G.moveEquipment(state.restaurant, selectedItem.id, selectedItem.x + dx, selectedItem.y + dy);
    if (!r.ok) return;
    saveRestaurant();
  }

  var keys = {};
  document.addEventListener("keydown", function (e) { keys[e.key.toLowerCase()] = true; if (e.key === " ") { e.preventDefault(); interact(); } });
  document.addEventListener("keyup", function (e) { keys[e.key.toLowerCase()] = false; });

  function startLoop() {
    resize();
    function frame(t) {
      requestAnimationFrame(frame);   // önce sıradaki kareyi kur: hata olsa da döngü sürsün
      var dt = lastT ? Math.min(0.1, (t - lastT) / 1000) : 0;
      lastT = t;
      try { step(dt); } catch (e) {}
      try { draw(); if (!drawOkLogged) { drawOkLogged = true; debugLog("çizim tamam"); } } catch (e) {
        if (!drawErrorLogged) {
          drawErrorLogged = true;
          console.error("çizim hatası", e);
          // Hata görünür olsun: sessizce boş tahta kalmasın.
          debugLog("ÇİZİM HATASI: " + (e && e.message));
          if (window.__drawError) window.__drawError(e && e.message);
        }
      }
    }
    requestAnimationFrame(frame);
    // Emniyet: kare döngüsü bir sebeple durursa saniyede bir yeniden çiz.
    every(function () { try { draw(); } catch (e) {} }, 1000);
  }
  var drawErrorLogged = false;
  var drawOkLogged = false;

  // Ekranda her zaman ne olduğunu yazan küçük günlük (hata ayıklama için).
  var debugLines = [];
  function debugLog(msg) {
    debugLines.push(new Date().toLocaleTimeString("tr-TR") + "  " + msg);
    if (debugLines.length > 8) debugLines.shift();
    try {
      var el = document.getElementById("debugBox");
      if (el) el.textContent = debugLines.join("\n");
    } catch (e) {}
  }
  window.__drawError = function (msg) {
    try {
      var d = document.createElement("div");
      d.style.cssText = "position:fixed;left:8px;bottom:8px;z-index:99;background:#7a1f1f;color:#fff;font:12px monospace;padding:6px 8px;border-radius:6px;max-width:60vw";
      d.textContent = "Çizim hatası: " + msg;
      document.body.appendChild(d);
    } catch (e) {}
  };

  function len0(a, b) { return Math.hypot(a, b); }

  function step(dt) {
    if (!state.dayRunning || state.gameOver) return;
    var speed = 5.0;
    var p = players[state.role];
    var mx = 0, my = 0;
    if (keys["arrowleft"] || keys["a"]) mx -= 1;
    if (keys["arrowright"] || keys["d"]) mx += 1;
    if (keys["arrowup"] || keys["w"]) my -= 1;
    if (keys["arrowdown"] || keys["s"]) my += 1;
    mx += joyVec.x; my += joyVec.y;
    if (len0(mx, my) < 0.15 && walkTarget) {
      var tx = walkTarget.x - p.x, ty = walkTarget.y - p.y;
      var td = Math.hypot(tx, ty);
      if (td > 0.25) { mx = tx / td; my = ty / td; }
    }
    var len = Math.hypot(mx, my);
    if (len > 0.15) {
      mx /= len; my /= len;
      var nx = G.clamp(p.x + mx * speed * dt, 1, state.restaurant.w - 2);
      var ny = G.clamp(p.y + my * speed * dt, 1, state.restaurant.h - 2);
      p.x = nx; p.y = ny;
      pushMe();
    }
    if (state.dayRunning) {
      updateCustomers(dt);
      if (dayFinished()) endDay();
    }
  }

  /* ================= dokunarak yürü ================= */

  // Canvas'a dokunulan yer oyuncunun gitmek istediği nokta olur; oyuncu
  // oraya doğru yürür. Telefonda joystick'e ek ikinci bir yol.
  var walkTarget = null;
  (function setupTapWalk() {
    var cv = $("board");
    // Ekrandaki noktayı izometrik düzlemden kare ızgaraya çevirir.
    function toWorld(e) {
      var t = e.changedTouches ? e.changedTouches[0] : e;
      var r = cv.getBoundingClientRect();
      var sx = (t.clientX - r.left) / state.scale - state.originX;
      var sy = (t.clientY - r.top) / state.scale - state.originY;
      // x = (tx - ty) * ISO_X * TILE ,  y = (tx + ty) * ISO_Y * TILE
      var a = sx / (ISO_X * TILE);    // tx - ty
      var b = sy / (ISO_Y * TILE);    // tx + ty
      var tx = (a + b) / 2;
      var ty = (b - a) / 2;
      return { x: tx, y: ty };
    }
    cv.addEventListener("pointerdown", function (e) {
      if (!state.restaurant) return;
      var w = toWorld(e);
      walkTarget = w;
      // Eşyanın üstüne dokunulduysa aynı zamanda seç (döndür / sat için)
      // Yürümek için dokunmak seçimi bozmaz; el de korunur.
      var hit = itemAt(w.x, w.y);
      if (hit && e.shiftKey) toggleSelect(w.x, w.y);
      cv.setPointerCapture && cv.setPointerCapture(e.pointerId);
    });
    cv.addEventListener("pointerup", function () { walkTarget = null; });
    cv.addEventListener("pointercancel", function () { walkTarget = null; });
  })();

  /* ================= joystick ================= */

  var joyVec = { x: 0, y: 0 };
  (function setupJoy() {
    var joy = $("joy"), knob = $("joyKnob");
    var active = false, id = null, cx = 0, cy = 0, R = 44;
    function down(e) {
      active = true;
      var t = e.changedTouches ? e.changedTouches[0] : e;
      id = t.identifier;
      var r = joy.getBoundingClientRect();
      cx = r.left + r.width / 2; cy = r.top + r.height / 2;
      R = Math.max(28, r.width / 2);
      move(e);
    }
    function move(e) {
      if (!active) return;
      var t = e.changedTouches ? e.changedTouches[0] : e;
      var dx = t.clientX - cx, dy = t.clientY - cy;
      var d = Math.hypot(dx, dy);
      if (d > R) { dx = dx / d * R; dy = dy / d * R; d = R; }
      knob.style.transform = "translate(calc(-50% + " + dx + "px), calc(-50% + " + dy + "px))";
      joyVec.x = dx / R; joyVec.y = dy / R;
      e.preventDefault();
    }
    function up() {
      active = false; joyVec.x = 0; joyVec.y = 0;
      knob.style.transform = "translate(-50%,-50%)";
    }
    joy.addEventListener("touchstart", down, { passive: false });
    joy.addEventListener("touchmove", move, { passive: false });
    joy.addEventListener("touchend", up);
    joy.addEventListener("touchcancel", up);
    joy.addEventListener("mousedown", down);
    window.addEventListener("mousemove", function (e) { if (active) move(e); });
    window.addEventListener("mouseup", up);
  })();

  /* ================= HUD + süre ================= */


  // Süre sayacı: sunucudaki "used" değeri + o an kim oyundaysa geçen süre.
  // Geçen süreyi oyunda olan tarayıcı yazar; iki tarayıcı birden oynuyorsa
  // yalnızca "fahri" yazar (çift saymasın).
  var tickTimer = null;
  function startTicker() {
    if (!db) return;
    if (tickTimer) clearInterval(tickTimer);
    tickTimer = every(function () {
      if (state.role !== "yagmur") return;
      var ref = db.collection("game").doc("session");
      ref.get({ source: "server" }).then(function (snap) {
        var d = snap.data() || {};
        var now = serverNow();
        var who = d.who || {};
        var last = d.lastTick || now;
        var today = G.isoDay();
        // yeni gün: ortak süre yeniden dolar
        var used = d.day && d.day !== today ? 0 : (d.used || 0);
        var active = Object.keys(who).some(function (r) { return now - (who[r] || 0) < G.STALE_MS; });
        if (active && (!d.day || d.day === today)) used += Math.max(0, now - last);
        used = Math.min(used, G.DAILY_MS);
        ref.set({ used: used, lastTick: now, day: today }, { merge: true });
      }).catch(function () {});
    }, 5000);
  }

  var unsubTime = null;
  function listenTime() {
    if (!db) return;
    unsubTime = db.collection("game").doc("session").onSnapshot(function (snap) {
      var d = (snap.exists && snap.data()) || {};
      state.session = { used: d.used || 0, lastTick: d.lastTick || serverNow(), who: d.who || {} };
    });
  }

  var hudTimer = null;

  function updateHud() {
    var rest = state.restaurant;
    if (!rest) return;
    $("hudDay").textContent = rest.day;
    // Görünen değer her zaman geçerli olsun: eksik/bozuksa onarılır.
    if (typeof rest.money !== "number" || !isFinite(rest.money)) rest.money = 1500;
    if (typeof rest.popularity !== "number" || !isFinite(rest.popularity)) rest.popularity = 50;
    $("hudMoney").textContent = Math.round(rest.money);
    $("hudPop").textContent = Math.round(rest.popularity);
    // Kendi kendini onaran kayıt: para/popülerlik boş ya da hatalıysa
    // düzeltilmiş değer sunucuya yazılır (oyun asla 0 parada kilitlenmesin).
    if (typeof rest.money !== "number" || !isFinite(rest.money) ||
        typeof rest.popularity !== "number" || !isFinite(rest.popularity)) {
      saveRestaurant();
    }

    var r = G.computeSession(state.session, serverNow());
    // Sunucu saati henüz gelmediyse (belge yok) süre "dolu" varsayılır;
    // ekranda boş/0 görünmesin.
    if (!r || typeof r.remaining !== "number" || !isFinite(r.remaining)) r = { remaining: G.DAILY_MS };
    state.remaining = r.remaining;
    $("hudTimerVal").textContent = G.formatClock(r.remaining);
    $("hudTimer").className = "hud-pill hud-timer " + G.timeState(r.remaining);

    if (r.remaining <= 0 && !state.gameOver) {
      state.gameOver = true;
      saveRestaurant(true);
      showOver();
    }
  }

  function showOver() {
    var box = $("overBox");
    box.innerHTML =
      "<h3 class='big-title'>Bugünkü restoran mesaimiz tamamlandı!</h3>" +
      "<p class='muted'>Yarın yeni müşteriler ve yeni maceralar bizi bekliyor.</p>" +
      "<p class='muted'>Süre yenilenmesi: " + new Date(G.nextResetMs()).toLocaleString("tr-TR", { hour: "2-digit", minute: "2-digit", day: "numeric", month: "long" }) + "</p>";
    var b = document.createElement("button");
    b.className = "gate-submit";
    b.textContent = "Günlüğe dön";
    b.addEventListener("click", function () { location.href = "index.html"; });
    box.appendChild(b);
    $("overModal").hidden = false;
    state.dayRunning = false;
    if (spawnTimer) clearInterval(spawnTimer);
  }

  /* ================= toast ================= */

  var toastTimer = null;
  function toast(msg) {
    var el = $("toast");
    el.textContent = msg;
    el.classList.add("on");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.classList.remove("on"); }, 2200);
  }

  /* ================= sayfadan çıkış ================= */

  // Sekme kapanır / sayfadan çıkılır: oyuncu "yok" sayılsın ve süre
  // işlemeye devam etmesin (kalan süre boşa harcanmasın).
  window.addEventListener("pagehide", function () {
    stopAllTimers();
    if (db && state.role) {
      db.collection("game").doc("session").get().then(function (snap) {
        var d = snap.data() || {};
        var who = d.who || {};
        who[state.role] = 0;
        db.collection("game").doc("session").set({ who: who, lastTick: serverNow() }, { merge: true });
      }).catch(function () {});
    }
  });

  /* ================= açılış ================= */

  // Kayıtlı oturum varsa doğrudan bekleme odasına gir (şifre yine sorulmaz,
  // çünkü şifre yalnızca ilk girişte kontrol edilir).
  try {
    var saved = localStorage.getItem("fyGameRole");
    if (saved && G.PASSWORDS && Object.keys(G.PASSWORDS).some(function (k) { return G.PASSWORDS[k] === saved; })) {
      state.role = saved;
      enterLobby();
    }
  } catch (e) {}
})();
