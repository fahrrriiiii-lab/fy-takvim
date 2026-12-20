// Sends the "come play" push when one of the two opens the games room
// and the other one is not there yet.
//
// The game page does not hold any service account key: when one of the two
// opens the waiting room it writes a call request to Firestore
// (`game/call` = { caller, target, at, handled:false }). The scheduled
// workflow (game-call.yml) runs this script, which sends the real device
// notification and then marks the request as handled.
//
// Two ways to run it:
//   1. Inside GitHub Actions, which is how the real device notification is
//      sent, because the service account key lives in the
//      FIREBASE_SERVICE_ACCOUNT secret and never in the browser.
//   2. Locally as `node scripts/game-push.js --dry-run --caller=fahri`,
//      which needs no secret: it prints what would be sent, so the whole
//      path can be checked before pushing.
//
// Nothing here touches the diary reminders: this script only reads the
// "game" collection.

const crypto = require("crypto");

const PROJECT_ID = "fy-takvim";
// Dosya adı "oyunlar.html" — "game.html" diye bir sayfa hiç var olmadı,
// eski link 404 veriyordu ve bildirime dokunan kişi hiçbir yere gidemiyordu.
const GAME_URL = "https://fahrrriiiii-lab.github.io/fy-takvim/oyunlar.html";

const NAMES = { fahri: "Fahri", yagmur: "Yağmur" };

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

function fieldStr(doc, name) {
  return doc && doc.fields && doc.fields[name] && doc.fields[name].stringValue;
}

function callBody(caller) {
  return `${NAMES[caller] || "Eşin"} seni oyuna çağırıyor! Oyun odasına gel.`;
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
        notification: { title: "Oyun çağrısı", body },
        data: { title: "Oyun çağrısı", body, url: GAME_URL, kind: "game-call" },
        webpush: { fcm_options: { link: GAME_URL } },
      },
    }),
  });
  const data = await res.json();
  if (!res.ok) {
    console.log("Gönderim başarısız:", JSON.stringify(data));
    return false;
  }
  console.log("Gönderildi:", data.name);
  return true;
}

async function markHandled(accessToken, handledBy) {
  const url = `https://firestore.googleapis.com/v1/projects/${PROJECT_ID}/databases/(default)/documents/game/call?updateMask.fieldPaths=handled&updateMask.fieldPaths=handledAt&updateMask.fieldPaths=handledBy`;
  await fetch(url, {
    method: "PATCH",
    headers: { Authorization: "Bearer " + accessToken, "Content-Type": "application/json" },
    body: JSON.stringify({
      fields: {
        handled: { booleanValue: true },
        handledAt: { integerValue: String(Date.now()) },
        handledBy: { stringValue: handledBy },
      },
    }),
  });
}

async function main() {
  const DRY = process.argv.includes("--dry-run");
  const callerArg = (process.argv.find((a) => a.startsWith("--caller=")) || "").split("=")[1];
  const targetArg = (process.argv.find((a) => a.startsWith("--target=")) || "").split("=")[1];

  // GitHub Actions passes the payload of the repository_dispatch through this
  // environment variable; a local --dry-run can name the caller directly.
  let caller = callerArg;
  if (!caller && process.env.GAME_EVENT) {
    try {
      caller = JSON.parse(process.env.GAME_EVENT).client_payload?.caller;
    } catch (e) {
      /* fall through to the Firestore check below */
    }
  }
  const target = targetArg || (caller === "fahri" ? "yagmur" : caller === "yagmur" ? "fahri" : null);

  if (DRY) {
    const who = caller || "fahri";
    console.log(`[dry-run] ${NAMES[who]} -> ${NAMES[who === "fahri" ? "yagmur" : "fahri"]}`);
    console.log(`[dry-run] başlık: Oyun çağrısı`);
    console.log(`[dry-run] gövde: ${callBody(who)}`);
    console.log(`[dry-run] link: ${GAME_URL}`);
    console.log("[dry-run] Hiçbir şey gönderilmedi (servis hesabı gerekmiyor).");
    return;
  }

  const raw = process.env.FIREBASE_SERVICE_ACCOUNT;
  if (!raw) throw new Error("FIREBASE_SERVICE_ACCOUNT secret bulunamadı.");
  const accessToken = await getAccessToken(JSON.parse(raw));

  // --caller verilmişse doğrudan gönder (elle test); yoksa Firestore'daki
  // işlenmemiş çağrı isteğini oku.
  if (!caller) {
    const callDoc = await getFirestoreDoc(accessToken, "game/call");
    if (!callDoc || !callDoc.fields) {
      console.log("İşlenmemiş çağrı isteği yok.");
      return;
    }
    const handled = callDoc.fields.handled && callDoc.fields.handled.booleanValue;
    if (handled) {
      console.log("Son çağrı isteği zaten işlendi.");
      return;
    }
    caller = fieldStr(callDoc, "caller");
    const at = Number(callDoc.fields.at && callDoc.fields.at.integerValue || 0);
    // 15 dakikadan eski istekler bayat: bildirim gönderme, işaretle geç
    if (!caller || !at || Date.now() - at > 15 * 60 * 1000) {
      console.log("Çağrı isteği bayat, atlanıyor.");
      await markHandled(accessToken, "stale");
      return;
    }
    const targetFromDoc = fieldStr(callDoc, "target");
    if (!targetFromDoc) throw new Error("Çağrı isteğinde hedef yok.");
    await deliver(accessToken, caller, targetFromDoc);
    await markHandled(accessToken, caller);
    return;
  }

  if (!target) throw new Error("Çağıran oyuncu belirlenemedi (caller).");
  await deliver(accessToken, caller, target);
}

async function deliver(accessToken, caller, target) {
  const tokenDoc = await getFirestoreDoc(accessToken, `tokens/${target}`);
  // Oyun belirteci gameToken alanında durur: günlüğün kendi token'ı ezilmez.
  const deviceToken = fieldStr(tokenDoc, "gameToken") || fieldStr(tokenDoc, "token");
  if (!deviceToken) {
    console.log(target + " için kayıtlı cihaz yok, bildirim gönderilemedi.");
    return;
  }
  await sendPush(accessToken, deviceToken, callBody(caller));
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
