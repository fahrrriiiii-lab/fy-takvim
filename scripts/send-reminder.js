// Sends the 23:00 / 23:30 (Asia/Amman) "write today's note" push reminders.
// Runs inside GitHub Actions on a frequent (every-10-min) schedule, and only
// actually sends once per day per window — GitHub's own daily-exact-time
// cron schedule is not reliable (it can be delayed or silently skipped,
// especially right on the hour/half-hour), so this checks the clock itself
// instead of depending on firing at exactly 20:00/20:30 UTC.
// Reads the Firebase service account from the FIREBASE_SERVICE_ACCOUNT
// secret, never from a file in this repo.

const crypto = require("crypto");

const PROJECT_ID = "fy-takvim";

function b64url(input) {
  return Buffer.from(input).toString("base64url");
}

async function getAccessToken(sa) {
  const now = Math.floor(Date.now() / 1000);
  const header = { alg: "RS256", typ: "JWT" };
  const claims = {
    iss: sa.client_email,
    scope:
      "https://www.googleapis.com/auth/datastore https://www.googleapis.com/auth/firebase.messaging",
    aud: sa.token_uri,
    iat: now,
    exp: now + 3600,
  };
  const toSign = b64url(JSON.stringify(header)) + "." + b64url(JSON.stringify(claims));
  const signer = crypto.createSign("RSA-SHA256");
  signer.update(toSign);
  signer.end();
  const signature = signer.sign(sa.private_key).toString("base64url");
  const jwt = toSign + "." + signature;

  const res = await fetch(sa.token_uri, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body:
      "grant_type=urn:ietf:params:oauth:grant-type:jwt-bearer&assertion=" +
      encodeURIComponent(jwt),
  });
  const data = await res.json();
  if (!data.access_token) throw new Error("OAuth token alınamadı: " + JSON.stringify(data));
  return data.access_token;
}

function ammanParts() {
  const fmt = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Amman",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
  const p = {};
  fmt.formatToParts(new Date()).forEach((x) => (p[x.type] = x.value));
  return p;
}

async function getFirestoreDoc(accessToken, path) {
  const url = `https://firestore.googleapis.com/v1/projects/${PROJECT_ID}/databases/(default)/documents/${path}`;
  const res = await fetch(url, { headers: { Authorization: "Bearer " + accessToken } });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`Firestore okuma hatası (${path}): ${res.status}`);
  return res.json();
}

async function markSent(accessToken, path, fieldName) {
  const url =
    `https://firestore.googleapis.com/v1/projects/${PROJECT_ID}/databases/(default)/documents/${path}` +
    `?updateMask.fieldPaths=${fieldName}`;
  const res = await fetch(url, {
    method: "PATCH",
    headers: {
      Authorization: "Bearer " + accessToken,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ fields: { [fieldName]: { booleanValue: true } } }),
  });
  if (!res.ok) {
    console.log("İşaretleme başarısız:", await res.text());
  }
}

function fieldStr(doc, name) {
  return doc && doc.fields && doc.fields[name] && doc.fields[name].stringValue;
}
function fieldBool(doc, name) {
  return !!(doc && doc.fields && doc.fields[name] && doc.fields[name].booleanValue);
}

async function sendPush(accessToken, token, body) {
  const url = `https://fcm.googleapis.com/v1/projects/${PROJECT_ID}/messages:send`;
  const res = await fetch(url, {
    method: "POST",
    headers: {
      Authorization: "Bearer " + accessToken,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      message: {
        token,
        // SADECE `data` gönderiliyor. `notification` bloğu da olursa FCM
        // bildirimi kendisi gösterir VE service worker'daki
        // onBackgroundMessage bir tane daha gösterir -> çift bildirim.
        // Artık gösterimi yalnızca firebase-messaging-sw.js yapıyor.
        data: { title: "İkimizin Günlüğü", body, url: "https://fahrrriiiii-lab.github.io/fy-takvim/" },
        webpush: { fcm_options: { link: "https://fahrrriiiii-lab.github.io/fy-takvim/" } },
      },
    }),
  });
  const data = await res.json();
  if (!res.ok) {
    console.log("Gönderim başarısız:", JSON.stringify(data));
  } else {
    console.log("Gönderildi:", data.name);
  }
}

async function main() {
  const FORCE = String(process.env.FORCE || "").trim() === "true";
  const MESSAGE = String(process.env.MESSAGE || "").trim();
  const TARGET = String(process.env.TARGET || "both").trim() || "both";
  const MANUAL = FORCE || MESSAGE.length > 0;

  const p = ammanParts();
  const hour = parseInt(p.hour, 10);
  const minute = parseInt(p.minute, 10);
  const today = `${p.year}-${p.month}-${p.day}`;

  // Two reminders: 23:00-23:29 ("yazma vakti") and 23:30-23:59 ("henüz
  // yazmadın").
  //
  // Why the windows are this wide: GitHub Actions never starts a job at the
  // minute it was queued. In this repo's own run history a tick queued at
  // 08:08 UTC only executed at 11:09 Amman time — three hours late. With the
  // old 10-minute windows a delayed tick always landed outside them, printed
  // "Pencere dışı" and exited, which is exactly why no reminder ever
  // arrived. The windows now cover the whole hour; each still sends at most
  // once per day (sentFirst / sentSecond below), so a wide window can only
  // make a reminder late, never duplicate it. 23:30 stays the boundary, so
  // the second reminder is still the "you haven't written yet" one.
  const inFirstWindow = hour === 23 && minute < 30;
  const inSecondWindow = hour === 23 && minute >= 30;
  if (!MANUAL && !inFirstWindow && !inSecondWindow) {
    console.log(`Pencere dışı (${p.hour}:${p.minute} Amman), çıkılıyor.`);
    return;
  }

  const raw = process.env.FIREBASE_SERVICE_ACCOUNT;
  if (!raw) throw new Error("FIREBASE_SERVICE_ACCOUNT secret bulunamadı.");
  const sa = JSON.parse(raw);
  const accessToken = await getAccessToken(sa);

  // A manual run (the "force" checkbox, or a custom message typed into the
  // workflow's "Run workflow" form) ignores the window, the daily dedupe
  // flag and the "already written" check entirely — it should always
  // actually send, to whichever of the two people you pick.
  if (MANUAL) {
    const body = MESSAGE.length > 0 ? MESSAGE : "Test bildirimi ✅ — bildirimler çalışıyor.";
    const roles = TARGET === "fahri" ? ["fahri"] : TARGET === "yagmur" ? ["yagmur"] : ["fahri", "yagmur"];
    console.log(`Manuel gönderim: "${body}" -> ${roles.join(", ")}`);
    for (const role of roles) {
      const tokenDoc = await getFirestoreDoc(accessToken, `tokens/${role}`);
      const deviceToken = fieldStr(tokenDoc, "token");
      if (!deviceToken) {
        console.log(role + " için kayıtlı cihaz yok, atlanıyor.");
        continue;
      }
      await sendPush(accessToken, deviceToken, body);
    }
    return;
  }

  const remindersPath = `reminders/${today}`;
  const remindersDoc = await getFirestoreDoc(accessToken, remindersPath);
  const sentField = inFirstWindow ? "sentFirst" : "sentSecond";
  if (fieldBool(remindersDoc, sentField)) {
    console.log("Bu pencere için bugün zaten gönderildi, atlanıyor.");
    return;
  }
  // Aynı pencereyi iki ayrı tetikleme aynı anda yakalarsa (10 dakikada bir
  // çalışan iş + GitHub'ın kendi zamanlayıcısı), ikisi de "gönderilmedi"
  // görüp iki kez gönderiyordu. Göndermeden ÖNCE işaretle; sonra tekrar
  // okuyup gerçekten bizim işaretimiz mi diye bak.
  await markSent(accessToken, remindersPath, sentField);
  const after = await getFirestoreDoc(accessToken, remindersPath);
  if (!fieldBool(after, sentField)) {
    console.log("İşaretleme tutmadı, çift gönderimi önlemek için çıkılıyor.");
    return;
  }

  const body = inFirstWindow
    ? "Bugün nasıl geçti? Yazma vakti geldi."
    : "Henüz günlüğünü yazmadın, unutma!";

  const entryDoc = await getFirestoreDoc(accessToken, `entries/${today}`);
  const alreadyWritten = (role) => {
    if (!entryDoc || !entryDoc.fields) return false;
    const notes = entryDoc.fields.notes && entryDoc.fields.notes.mapValue && entryDoc.fields.notes.mapValue.fields;
    return !!(notes && notes[role]);
  };

  for (const role of ["fahri", "yagmur"]) {
    if (alreadyWritten(role)) {
      console.log(role + " zaten yazmış, atlanıyor.");
      continue;
    }
    const tokenDoc = await getFirestoreDoc(accessToken, `tokens/${role}`);
    const deviceToken = fieldStr(tokenDoc, "token");
    if (!deviceToken) {
      console.log(role + " için kayıtlı cihaz yok, atlanıyor.");
      continue;
    }
    await sendPush(accessToken, deviceToken, body);
  }

  await markSent(accessToken, remindersPath, sentField);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
