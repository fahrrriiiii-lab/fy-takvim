// Yılbaşı bildirimi: 1 Ocak 2027 00:00 (Amman / Türkiye, UTC+3), yalnızca Yağmur'a.
// cron-job.org her 10 dakikada bir tetikliyor; 23:45'ten sonra gelen ilk tetikleme
// gece yarısına kadar bekleyip tam saatinde gönderir. Bir kez gönderilir.
//   node scripts/newyear-push.js --dry-run [--now=ISO]   (anahtar gerekmez)
//   TEST=fahri  -> hemen Fahri'ye deneme bildirimi (işaret koymaz)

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

const MIDNIGHT = Date.parse("2027-01-01T00:00:00+03:00");
const EARLY = 15 * 60 * 1000;        // en erken 23:45'te beklemeye başla
const LATE = 9 * 60 * 60 * 1000;     // kaçarsa sabah 09:00'a kadar yine gönder
const TITLE = "Mutlu yıllar 🎉";
const BODY = "Yeni yılımız kutlu olsun. Fahri'den sana bir hediye var bildirime tıkla😉🎉.";
const URL_ = "https://fahrrriiiii-lab.github.io/fy-takvim/?hediye=1";

async function send(accessToken, role) {
  const doc = await getFirestoreDoc(accessToken, `tokens/${role}`);
  const token = fieldStr(doc, "token");
  if (!token) { console.log(role + " için kayıtlı cihaz yok."); return false; }
  const res = await fetch(`https://fcm.googleapis.com/v1/projects/${PROJECT_ID}/messages:send`, {
    method: "POST",
    headers: { Authorization: "Bearer " + accessToken, "Content-Type": "application/json" },
    body: JSON.stringify({ message: {
      token,
      data: { title: TITLE, body: BODY, url: URL_ },
      webpush: { headers: { Urgency: "high" }, fcm_options: { link: URL_ } },
    } }),
  });
  const data = await res.json();
  console.log(res.ok ? "Gönderildi: " + data.name : "Gönderim başarısız: " + JSON.stringify(data));
  return res.ok;
}

async function unmark(accessToken, path) {
  await fetch(`https://firestore.googleapis.com/v1/projects/${PROJECT_ID}/databases/(default)/documents/${path}?updateMask.fieldPaths=sent`, {
    method: "PATCH",
    headers: { Authorization: "Bearer " + accessToken, "Content-Type": "application/json" },
    body: JSON.stringify({ fields: { sent: { booleanValue: false } } }),
  });
}

async function main() {
  const DRY = process.argv.includes("--dry-run");
  const nowArg = (process.argv.find((a) => a.startsWith("--now=")) || "").slice(6);
  const now = DRY && nowArg ? Date.parse(nowArg) : Date.now();
  const test = String(process.env.TEST || "").trim();
  const isTest = test === "fahri" || test === "yagmur";

  if (!isTest && (now < MIDNIGHT - EARLY || now > MIDNIGHT + LATE)) {
    console.log("Yılbaşı penceresi dışında, çıkılıyor.");
    return;
  }
  if (DRY) {
    console.log(`[dry-run] ${Math.max(0, MIDNIGHT - now) / 1000} sn bekleyip Yağmur'a: ${BODY}`);
    return;
  }
  const raw = process.env.FIREBASE_SERVICE_ACCOUNT;
  if (!raw) throw new Error("FIREBASE_SERVICE_ACCOUNT secret bulunamadı.");
  if (!isTest) await new Promise((r) => setTimeout(r, Math.max(0, MIDNIGHT - Date.now())));
  const accessToken = await getAccessToken(JSON.parse(raw));
  if (isTest) { await send(accessToken, test); return; }

  const path = "reminders/newyear-2027";
  if (fieldBool(await getFirestoreDoc(accessToken, path), "sent")) { console.log("Zaten gönderildi."); return; }
  await markSent(accessToken, path, "sent");
  if (!(await send(accessToken, "yagmur"))) await unmark(accessToken, path); // sonraki tetikleme tekrar dener
}

main().catch((e) => { console.error(e); process.exit(1); });
