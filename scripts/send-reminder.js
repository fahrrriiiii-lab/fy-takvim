// Sends the 23:00 / 23:30 (Asia/Amman) "write today's note" push reminders.
// Runs inside GitHub Actions — reads the Firebase service account from the
// FIREBASE_SERVICE_ACCOUNT secret, never from a file in this repo.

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

function ammanDateStr() {
  const fmt = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Amman",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  });
  const p = {};
  fmt.formatToParts(new Date()).forEach((x) => (p[x.type] = x.value));
  return `${p.year}-${p.month}-${p.day}`;
}

async function getFirestoreDoc(accessToken, path) {
  const url = `https://firestore.googleapis.com/v1/projects/${PROJECT_ID}/databases/(default)/documents/${path}`;
  const res = await fetch(url, { headers: { Authorization: "Bearer " + accessToken } });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`Firestore okuma hatası (${path}): ${res.status}`);
  return res.json();
}

function fieldStr(doc, name) {
  return doc && doc.fields && doc.fields[name] && doc.fields[name].stringValue;
}

async function sendPush(accessToken, token, title, body) {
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
        notification: { title, body },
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
  const raw = process.env.FIREBASE_SERVICE_ACCOUNT;
  if (!raw) throw new Error("FIREBASE_SERVICE_ACCOUNT secret bulunamadı.");
  const sa = JSON.parse(raw);

  const schedule = process.env.SCHEDULE || "";
  const isSecondReminder = schedule.trim() === "30 20 * * *";
  const title = isSecondReminder ? "Hatırlatma ⏰" : "Günlük zamanı 🌙";
  const body = isSecondReminder
    ? "Henüz günlüğünü yazmadın, unutma!"
    : "Bugün nasıl geçti? Yazma vakti geldi.";

  const accessToken = await getAccessToken(sa);
  const today = ammanDateStr();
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
    await sendPush(accessToken, deviceToken, title, body);
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
