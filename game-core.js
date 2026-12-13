/* =====================================================================
   İKİMİZİN RESTORANI — iki kişilik restoran oyunu
   Fahri & Yağmur. PlateUp!'tan ilham alan, kendine ait görselleri ve
   içerikleri olan üstten bakışlı bir restoran simülasyonu.

   Bu dosya oyunun veri katmanı + mantığıdır; çizim ve arayüz game.js'te.
   Kalıcı veri: Firestore (mevcut projenin zaten kullandığı altyapı).
   ===================================================================== */
(function (global) {
  "use strict";

  /* ---------------- sabitler ---------------- */

  var PASSWORDS = { "fahri728": "fahri", "yağmur728": "yagmur" };
  var NAMES = { fahri: "Fahri", yagmur: "Yağmur" };
  var COLORS = { fahri: "#e2835d", yagmur: "#8fb3a1" };

  // Günlük ORTAK oyun süresi: kişi başına değil, ikisi toplam 90 dakika.
  var DAILY_MS = 90 * 60 * 1000;
  // Bir oyuncu sekmesini kapatıp yenilediğinde süre hemen durmasın diye
  // kalp atışı bu aralıkla yenilenir; iki kalp atışından uzun süre ses
  // çıkmazsa o oyuncu "yok" sayılır (ani bağlantı kopmasına karşı).
  var HEARTBEAT_MS = 20000;
  var STALE_MS = 50000;

  var TILE = 32;              // bir karenin piksel boyu (dünya koordinatı)
  var RESTAURANT_ID = "restaurant";

  /* ---------------- tarifler ve menü ---------------- */

  // steps: hazırlanış sırası. "prep" tezgâhta, "cook" ocak/fırında yapılır.
  var RECIPES = {
    hamburger: {
      name: "Hamburger", cost: 35, price: 100, unlockDay: 1, cookTime: 6,
      steps: ["ekmek", "köfte", "pişir", "birleştir", "tabak"],
      // hangi istasyonda ne yapılır
      stations: { ekmek: "prep", köfte: "prep", "pişir": "cook", "birleştir": "prep", "tabak": "prep" },
    },
    cheeseburger: {
      name: "Cheeseburger", cost: 42, price: 125, unlockDay: 3, cookTime: 7,
      steps: ["ekmek", "köfte", "peynir", "pişir", "birleştir", "tabak"],
      stations: { ekmek: "prep", köfte: "prep", "peynir": "prep", "pişir": "cook", "birleştir": "prep", "tabak": "prep" },
    },
    patates: {
      name: "Patates kızartması", cost: 12, price: 55, unlockDay: 1, cookTime: 5,
      steps: ["doğra", "kızart", "tabak"],
      stations: { "doğra": "prep", "kızart": "cook", "tabak": "prep" },
    },
    pizza: {
      name: "Pizza", cost: 40, price: 130, unlockDay: 5, cookTime: 9,
      steps: ["hamur", "sos", "malzeme", "fırınla", "tabak"],
      stations: { hamur: "prep", sos: "prep", malzeme: "prep", "fırınla": "oven", "tabak": "prep" },
    },
    sandvic: {
      name: "Sandviç", cost: 18, price: 70, unlockDay: 2, cookTime: 4,
      steps: ["ekmek", "doldur", "tabak"],
      stations: { ekmek: "prep", "doldur": "prep", "tabak": "prep" },
    },
    salata: {
      name: "Salata", cost: 14, price: 60, unlockDay: 2, cookTime: 3,
      steps: ["yıka", "doğra", "tabak"],
      stations: { "yıka": "sink", "doğra": "prep", "tabak": "prep" },
    },
    makarna: {
      name: "Makarna", cost: 22, price: 85, unlockDay: 6, cookTime: 8,
      steps: ["haşla", "sos", "tabak"],
      stations: { "haşla": "cook", "sos": "prep", "tabak": "prep" },
    },
    corba: {
      name: "Çorba", cost: 10, price: 45, unlockDay: 4, cookTime: 6,
      steps: ["hazırla", "kaynat", "tabak"],
      stations: { "hazırla": "prep", "kaynat": "cook", "tabak": "prep" },
    },
    kahve: {
      name: "Kahve", cost: 8, price: 40, unlockDay: 1, cookTime: 4,
      steps: ["demle", "servis"],
      stations: { "demle": "coffee", "servis": "prep" },
    },
    limonata: {
      name: "Limonata", cost: 6, price: 35, unlockDay: 2, cookTime: 2,
      steps: ["sık", "servis"],
      stations: { "sık": "drink", "servis": "prep" },
    },
  };

  var FOOD_IDS = Object.keys(RECIPES);

  /* ---------------- ekipmanlar ---------------- */

  // kind: prep | cook | oven | sink | fridge | coffee | drink | serve | table | chair
  // levels: geliştirme basamakları (isim + hız çarpanı + maliyet)
  var EQUIPMENT = {
    prep: {
      name: "Hazırlık tezgâhı", w: 1, h: 1, price: 150, tint: "#b08968",
      levels: [
        { name: "Tezgâh", speed: 1, cost: 0 },
        { name: "Gelişmiş tezgâh", speed: 1.35, cost: 300 },
        { name: "Profesyonel tezgâh", speed: 1.8, cost: 750 },
        { name: "Endüstriyel tezgâh", speed: 2.5, cost: 1600 },
      ],
    },
    cook: {
      name: "Ocak", w: 1, h: 1, price: 400, tint: "#8d99ae",
      levels: [
        { name: "Ocak", speed: 1, slots: 1, cost: 0 },
        { name: "Gelişmiş ocak", speed: 1.4, slots: 1, cost: 700 },
        { name: "Profesyonel ocak", speed: 1.9, slots: 2, cost: 1700 },
        { name: "Endüstriyel ocak", speed: 2.6, slots: 3, cost: 3600 },
      ],
    },
    oven: {
      name: "Fırın", w: 2, h: 1, price: 900, tint: "#7f8c8d",
      levels: [
        { name: "Fırın", speed: 1, slots: 1, cost: 0 },
        { name: "Gelişmiş fırın", speed: 1.4, slots: 1, cost: 1300 },
        { name: "Profesyonel fırın", speed: 1.9, slots: 2, cost: 2600 },
        { name: "Endüstriyel fırın", speed: 2.5, slots: 3, cost: 5000 },
      ],
    },
    sink: {
      name: "Lavabo", w: 1, h: 1, price: 200, tint: "#6c9bd1",
      levels: [
        { name: "Lavabo", speed: 1, cost: 0 },
        { name: "Gelişmiş lavabo", speed: 1.5, cost: 400 },
        { name: "Profesyonel lavabo", speed: 2, cost: 900 },
        { name: "Endüstriyel lavabo", speed: 2.8, cost: 1800 },
      ],
    },
    fridge: {
      name: "Buzdolabı", w: 1, h: 1, price: 500, tint: "#9ec1cf",
      levels: [
        { name: "Buzdolabı", speed: 1, cost: 0 },
        { name: "Gelişmiş buzdolabı", speed: 1.4, cost: 800 },
        { name: "Derin dondurucu", speed: 1.9, cost: 1600 },
        { name: "Endüstriyel soğutma", speed: 2.5, cost: 3000 },
      ],
    },
    coffee: {
      name: "Kahve makinesi", w: 1, h: 1, price: 350, tint: "#a47148",
      levels: [
        { name: "Kahve makinesi", speed: 1, cost: 0 },
        { name: "Gelişmiş kahve makinesi", speed: 1.4, cost: 600 },
        { name: "Profesyonel kahve makinesi", speed: 1.9, cost: 1300 },
        { name: "Endüstriyel kahve makinesi", speed: 2.5, cost: 2500 },
      ],
    },
    drink: {
      name: "İçecek makinesi", w: 1, h: 1, price: 300, tint: "#c9a227",
      levels: [
        { name: "İçecek makinesi", speed: 1, cost: 0 },
        { name: "Gelişmiş içecek makinesi", speed: 1.4, cost: 550 },
        { name: "Profesyonel içecek makinesi", speed: 1.9, cost: 1200 },
        { name: "Endüstriyel içecek makinesi", speed: 2.5, cost: 2300 },
      ],
    },
    serve: {
      name: "Servis alanı", w: 1, h: 1, price: 250, tint: "#c8b6a6",
      levels: [
        { name: "Servis alanı", speed: 1, cost: 0 },
        { name: "Gelişmiş servis alanı", speed: 1.4, cost: 450 },
        { name: "Profesyonel servis alanı", speed: 1.9, cost: 1000 },
        { name: "Endüstriyel servis alanı", speed: 2.5, cost: 2000 },
      ],
    },
    conveyor: {
      name: "Konveyör bant", w: 2, h: 1, price: 1200, tint: "#95a5a6",
      levels: [
        { name: "Konveyör", speed: 1, cost: 0 },
        { name: "Hızlı konveyör", speed: 1.5, cost: 1500 },
        { name: "Otomatik konveyör", speed: 2, cost: 3000 },
        { name: "Endüstriyel konveyör", speed: 2.8, cost: 5500 },
      ],
    },
    table: {
      name: "Masa", w: 2, h: 2, price: 300, tint: "#a67c52",
      levels: [{ name: "Masa", speed: 1, cost: 0 }],
      seats: 2,
    },
    chair: {
      name: "Sandalye", w: 1, h: 1, price: 80, tint: "#8a6d4f",
      levels: [{ name: "Sandalye", speed: 1, cost: 0 }],
    },
    decor: {
      name: "Dekorasyon", w: 1, h: 1, price: 120, tint: "#7fb069",
      levels: [
        { name: "Saksı", speed: 1, cost: 0 },
        { name: "Bitki", speed: 1, cost: 150 },
        { name: "Tablo", speed: 1, cost: 300 },
        { name: "Şık dekor", speed: 1, cost: 600 },
      ],
    },
  };

  var EQUIP_IDS = Object.keys(EQUIPMENT);

  /* ---------------- müşteri türleri ---------------- */

  var CUSTOMERS = {
    normal: { name: "Normal", patience: 45, tipChance: 0.25, tipMul: 1, weight: 40, color: "#e6d3a3" },
    aceleci: { name: "Aceleci", patience: 22, tipChance: 0.4, tipMul: 1.2, weight: 20, color: "#f2a65a" },
    zengin: { name: "Zengin", patience: 50, tipChance: 0.7, tipMul: 2.4, weight: 12, color: "#e5c07b" },
    aile: { name: "Kalabalık aile", patience: 55, tipChance: 0.3, tipMul: 1.6, weight: 12, color: "#a3c9a8" },
    sabirsiz: { name: "Sabırsız", patience: 14, tipChance: 0.1, tipMul: 0.6, weight: 10, color: "#e06c75" },
    sadik: { name: "Sadık", patience: 60, tipChance: 0.5, tipMul: 1.4, weight: 6, color: "#61afef" },
  };
  var CUSTOMER_IDS = Object.keys(CUSTOMERS);

  /* ---------------- yardımcılar ---------------- */

  function nowMs() { return Date.now(); }

  function isoDay(d) {
    var dt = d ? new Date(d) : new Date();
    return (
      dt.getFullYear() + "-" +
      String(dt.getMonth() + 1).padStart(2, "0") + "-" +
      String(dt.getDate()).padStart(2, "0")
    );
  }

  // Süre her gün Türkiye saatiyle 00:00'da yenilenir.
  function nextResetMs() {
    var now = new Date();
    var tr = new Date(now.toLocaleString("en-US", { timeZone: "Europe/Istanbul" }));
    var resetTr = new Date(tr.getFullYear(), tr.getMonth(), tr.getDate() + 1, 0, 0, 0, 0);
    var diff = resetTr.getTime() - tr.getTime();
    return now.getTime() + diff;
  }

  function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }

  function uid(prefix) {
    return (prefix || "x") + "-" + Math.random().toString(36).slice(2, 9) + "-" + nowMs().toString(36);
  }

  function pickWeighted(table) {
    var total = 0, k;
    for (k in table) total += table[k].weight;
    var r = Math.random() * total;
    for (k in table) {
      r -= table[k].weight;
      if (r <= 0) return k;
    }
    return Object.keys(table)[0];
  }

  /* ---------------- başlangıç restoranı ---------------- */

  // 2 masa, 4 sandalye, 1 ocak, 1 hazırlık tezgâhı, 1 lavabo, 1 buzdolabı,
  // 1 servis alanı. Izgara 18x12 kare; mutfak solda, salon sağda.
  function newRestaurant() {
    var items = [];
    var add = function (kind, level, x, y, rot) {
      items.push({
        id: uid("e"), kind: kind, level: level || 0,
        x: x, y: y, rot: rot || 0,
      });
    };
    // mutfak duvarı boyunca
    add("fridge", 0, 2, 3);
    add("prep", 0, 4, 3);
    add("cook", 0, 6, 3);
    add("sink", 0, 8, 3);
    add("serve", 0, 10, 3);
    // salon
    add("table", 0, 5, 7);
    add("table", 0, 9, 7);
    // masaların sandalyeleri
    add("chair", 0, 5, 6);
    add("chair", 0, 6, 9);
    add("chair", 0, 9, 6);
    add("chair", 0, 10, 9);

    return {
      id: RESTAURANT_ID,
      w: 18,
      h: 12,
      items: items,
      money: 1500,          // başlangıç sermayesi (ilk geliştirmeler için)
      day: 1,
      popularity: 50,
      unlockedFoods: ["hamburger", "patates", "kahve"],
      menu: defaultMenu(),
      decorations: 0,
      lastReport: null,
      history: [],
      savedAt: nowMs(),
    };
  }

  function defaultMenu() {
    var menu = {};
    FOOD_IDS.forEach(function (id) {
      menu[id] = RECIPES[id].price;
    });
    return menu;
  }

  /* ---------------- ızgara ve yerleştirme ---------------- */

  function equipSize(kind) {
    var d = EQUIPMENT[kind];
    return { w: d.w, h: d.h };
  }

  // Bir eşyanın kapladığı kareler (rot 90/270 ise w/h yer değiştirir)
  function footprint(item) {
    var size = equipSize(item.kind);
    var rot = ((item.rot || 0) % 360 + 360) % 360;
    var w = rot === 90 || rot === 270 ? size.h : size.w;
    var h = rot === 90 || rot === 270 ? size.w : size.h;
    return { x: item.x, y: item.y, w: w, h: h };
  }

  function cellsOf(item) {
    var f = footprint(item), out = [];
    for (var y = f.y; y < f.y + f.h; y++) {
      for (var x = f.x; x < f.x + f.w; x++) out.push(x + "," + y);
    }
    return out;
  }

  // Yerleştirilebilir mi? restoran sınırı içinde, duvar bandı hariç,
  // başka bir eşyayla çakışmıyor ve ignoreId kendi kendine takılmıyor.
  function canPlace(rest, item, ignoreId) {
    var f = footprint(item);
    if (f.x < 1 || f.y < 1) return false;
    if (f.x + f.w > rest.w - 1 || f.y + f.h > rest.h - 1) return false;
    var taken = {};
    rest.items.forEach(function (other) {
      if (other.id === ignoreId) return;
      cellsOf(other).forEach(function (c) { taken[c] = true; });
    });
    return cellsOf(item).every(function (c) { return !taken[c]; });
  }

  // Boş kare var mı (yeni eşya satın alındığında nereye konacağını bulmak için)
  function findFreeSpot(rest, kind) {
    var size = equipSize(kind);
    for (var y = 1; y <= rest.h - 1 - size.h; y++) {
      for (var x = 1; x <= rest.w - 1 - size.w; x++) {
        var probe = { kind: kind, x: x, y: y, rot: 0 };
        if (canPlace(rest, probe, null)) return { x: x, y: y };
      }
    }
    return null;
  }

  /* ---------------- ekonomi ---------------- */

  function unlockedRecipes(rest) {
    var out = {};
    FOOD_IDS.forEach(function (id) {
      if (rest.unlockedFoods.indexOf(id) !== -1) out[id] = RECIPES[id];
    });
    return out;
  }

  // Fiyat sınırları: bir yemeğin taban fiyatının %60'ı ile %200'ü arasında
  function priceBounds(foodId) {
    var base = RECIPES[foodId].price;
    return { min: Math.round(base * 0.6), max: Math.round(base * 2) };
  }

  function setPrice(rest, foodId, price) {
    if (!RECIPES[foodId]) return false;
    var b = priceBounds(foodId);
    rest.menu[foodId] = clamp(Math.round(price), b.min, b.max);
    return true;
  }

  // Bir yemeğin fiyatı taban fiyata göre ne kadar yüksekse memnuniyet o
  // kadar düşer. 1.0 taban, 2.0 en yüksek.
  function pricePenalty(rest, foodId) {
    var base = RECIPES[foodId].price;
    var price = rest.menu[foodId] || base;
    var ratio = price / base;
    return clamp((ratio - 1) * 0.35, 0, 0.45); // en fazla %45 memnuniyet kaybı
  }

  function profitOf(rest, foodId) {
    var r = RECIPES[foodId];
    var price = rest.menu[foodId] || r.price;
    return price - r.cost;
  }

  /* ---------------- ekipman satın alma / geliştirme ---------------- */

  function equipmentPrice(kind, level) {
    var d = EQUIPMENT[kind];
    if (!d) return Infinity;
    if (level === 0) return d.price;
    var lv = d.levels[level];
    return lv ? lv.cost : Infinity;
  }

  function upgradeCost(kind, level) {
    var d = EQUIPMENT[kind];
    if (!d) return Infinity;
    var next = d.levels[level + 1];
    return next ? next.cost : Infinity;
  }

  function maxLevel(kind) {
    var d = EQUIPMENT[kind];
    return d ? d.levels.length - 1 : 0;
  }

  function buyEquipment(rest, kind) {
    if (!EQUIPMENT[kind]) return { ok: false, reason: "Bilinmeyen ekipman." };
    var price = equipmentPrice(kind, 0);
    if (rest.money < price) return { ok: false, reason: "Yeterli para yok." };
    var spot = findFreeSpot(rest, kind);
    if (!spot) return { ok: false, reason: "Boş yer yok — önce restoranı büyüt." };
    var item = { id: uid("e"), kind: kind, level: 0, x: spot.x, y: spot.y, rot: 0 };
    rest.items.push(item);
    rest.money -= price;
    return { ok: true, item: item };
  }

  function upgradeEquipment(rest, itemId) {
    var item = rest.items.filter(function (i) { return i.id === itemId; })[0];
    if (!item) return { ok: false, reason: "Eşya bulunamadı." };
    if (item.level >= maxLevel(item.kind)) return { ok: false, reason: "Bu ekipman en üst seviyede." };
    var cost = upgradeCost(item.kind, item.level);
    if (rest.money < cost) return { ok: false, reason: "Yeterli para yok." };
    item.level += 1;
    rest.money -= cost;
    return { ok: true, item: item, cost: cost };
  }

  function sellEquipment(rest, itemId) {
    var idx = -1;
    rest.items.forEach(function (i, k) { if (i.id === itemId) idx = k; });
    if (idx < 0) return { ok: false, reason: "Eşya bulunamadı." };
    var item = rest.items[idx];
    var d = EQUIPMENT[item.kind];
    // satışta ana fiyatın yarısı geri gelir (geliştirmeler dahil)
    var paid = d.price;
    for (var l = 1; l <= item.level; l++) paid += d.levels[l].cost;
    var refund = Math.round(paid * 0.5);
    rest.items.splice(idx, 1);
    rest.money += refund;
    return { ok: true, refund: refund };
  }

  function moveEquipment(rest, itemId, x, y) {
    var item = rest.items.filter(function (i) { return i.id === itemId; })[0];
    if (!item) return { ok: false, reason: "Eşya bulunamadı." };
    var probe = { kind: item.kind, x: x, y: y, rot: item.rot };
    if (!canPlace(rest, probe, item.id)) return { ok: false, reason: "Orası dolu ya da dışarıda." };
    item.x = x; item.y = y;
    return { ok: true };
  }

  function rotateEquipment(rest, itemId) {
    var item = rest.items.filter(function (i) { return i.id === itemId; })[0];
    if (!item) return { ok: false, reason: "Eşya bulunamadı." };
    var probe = { kind: item.kind, x: item.x, y: item.y, rot: (item.rot + 90) % 360 };
    if (!canPlace(rest, probe, item.id)) return { ok: false, reason: "Döndürmek için yer yok." };
    item.rot = probe.rot;
    return { ok: true };
  }

  // Restoranı büyütme: bir kare genişletme maliyeti gün ve büyüklükle artar.
  function expandCost(rest) {
    return 800 + (rest.w - 18) * 400 + (rest.day - 1) * 60;
  }

  function expandRestaurant(rest) {
    var cost = expandCost(rest);
    if (rest.money < cost) return { ok: false, reason: "Yeterli para yok." };
    rest.money -= cost;
    if (rest.w <= rest.h) rest.w += 2; else rest.h += 2;
    return { ok: true, cost: cost, w: rest.w, h: rest.h };
  }

  function newRoomCost(rest) { return 2500 + (rest.day - 1) * 150; }

  /* ---------------- gün / müşteri akışı ---------------- */

  // Günün müşteri sayısı: popülerlik + gün sayısı. Sonsuz artan, ama
  // yumuşak: her gün bir öncekinden biraz daha kalabalık.
  function customersForDay(rest) {
    var base = 6 + Math.floor(rest.day * 1.6);
    var popFactor = 0.6 + (rest.popularity / 100) * 1.2; // 0.6 .. 1.8
    return Math.max(3, Math.round(base * popFactor));
  }

  function dayDurationMs(rest) {
    // gün uzunluğu müşteri sayısıyla birlikte artar, ama sınırlı
    return clamp(60000 + customersForDay(rest) * 3500, 70000, 240000);
  }

  function newDay(rest) {
    rest.day += 1;
    // yeni tarifler açılır
    FOOD_IDS.forEach(function (id) {
      var r = RECIPES[id];
      if (rest.unlockedFoods.indexOf(id) === -1 && r.unlockDay <= rest.day) {
        rest.unlockedFoods.push(id);
      }
    });
    rest.savedAt = nowMs();
    return rest;
  }

  function emptyStats() {
    return {
      customers: 0, served: 0, sold: 0, revenue: 0, cost: 0, tips: 0,
      happy: 0, left: 0, dayStart: nowMs(),
    };
  }

  function closeDay(rest, stats) {
    // Para hiçbir koşulda NaN/eksik olmasın (oyun kilitlenmesin).
    if (typeof rest.money !== "number" || !isFinite(rest.money)) rest.money = 1500;
    var grossRevenue = stats.revenue;
    var net = grossRevenue + stats.tips - stats.cost;
    // Para servis sırasında kasaya girmişti; gün sonunda yalnızca malzeme
    // gideri düşülür (çift sayılmasın).
    rest.money += -Math.max(0, stats.cost - (stats.paidCost || 0));
    var popDelta = 0;
    if (stats.customers > 0) {
      var happyRatio = stats.happy / stats.customers;
      var leftRatio = stats.left / stats.customers;
      popDelta = Math.round((happyRatio - leftRatio) * 10);
      rest.popularity = clamp(rest.popularity + popDelta, 0, 100);
    }
    var report = {
      day: rest.day,
      customers: stats.customers,
      served: stats.served,
      sold: stats.sold,
      revenue: grossRevenue,
      cost: stats.cost,
      tips: stats.tips,
      net: net,
      happy: stats.happy,
      left: stats.left,
      popDelta: popDelta,
      popularity: rest.popularity,
    };
    rest.lastReport = report;
    rest.history = (rest.history || []).concat([report]).slice(-30);
    rest.savedAt = nowMs();
    return report;
  }

  /* ---------------- günlük ortak süre ---------------- */

  // Süre yalnızca oyuncuların kalp atışlarından hesaplanır; tarayıcıdaki bir
  // sayaç bunu sıfırlayamaz. Durum Firestore'da "game/session" belgesinde
  // tutulur: { used, lastTick, who: { fahri: ts, yagmur: ts } }
  function computeSession(session, now) {
    var s = session || {};
    var used = s.used || 0;
    var last = s.lastTick || now;
    var who = s.who || {};
    var active = false;
    Object.keys(who).forEach(function (r) {
      if (now - (who[r] || 0) < STALE_MS) active = true;
    });
    if (active && last) used += Math.max(0, now - last);
    used = Math.min(used, DAILY_MS);
    return { used: used, remaining: Math.max(0, DAILY_MS - used), active: active };
  }

  function formatClock(ms) {
    var total = Math.max(0, Math.floor(ms / 1000));
    var h = Math.floor(total / 3600);
    var m = Math.floor((total % 3600) / 60);
    var s = total % 60;
    return String(h).padStart(2, "0") + ":" + String(m).padStart(2, "0") + ":" + String(s).padStart(2, "0");
  }

  function timeState(remainingMs) {
    if (remainingMs <= 10 * 60 * 1000) return "critical";
    if (remainingMs <= 30 * 60 * 1000) return "warning";
    return "normal";
  }

  global.FY_GAME = {
    PASSWORDS: PASSWORDS, NAMES: NAMES, COLORS: COLORS,
    DAILY_MS: DAILY_MS, HEARTBEAT_MS: HEARTBEAT_MS, STALE_MS: STALE_MS,
    TILE: TILE, RESTAURANT_ID: RESTAURANT_ID,
    RECIPES: RECIPES, FOOD_IDS: FOOD_IDS,
    EQUIPMENT: EQUIPMENT, EQUIP_IDS: EQUIP_IDS,
    CUSTOMERS: CUSTOMERS, CUSTOMER_IDS: CUSTOMER_IDS,
    nowMs: nowMs, isoDay: isoDay, nextResetMs: nextResetMs,
    clamp: clamp, uid: uid, pickWeighted: pickWeighted,
    newRestaurant: newRestaurant, defaultMenu: defaultMenu,
    equipSize: equipSize, footprint: footprint, cellsOf: cellsOf,
    canPlace: canPlace, findFreeSpot: findFreeSpot,
    unlockedRecipes: unlockedRecipes, priceBounds: priceBounds,
    setPrice: setPrice, pricePenalty: pricePenalty, profitOf: profitOf,
    equipmentPrice: equipmentPrice, upgradeCost: upgradeCost, maxLevel: maxLevel,
    buyEquipment: buyEquipment, upgradeEquipment: upgradeEquipment,
    sellEquipment: sellEquipment, moveEquipment: moveEquipment, rotateEquipment: rotateEquipment,
    expandCost: expandCost, expandRestaurant: expandRestaurant, newRoomCost: newRoomCost,
    customersForDay: customersForDay, dayDurationMs: dayDurationMs, newDay: newDay,
    emptyStats: emptyStats, closeDay: closeDay,
    computeSession: computeSession, formatClock: formatClock, timeState: timeState,
  };
})(typeof window !== "undefined" ? window : globalThis);
