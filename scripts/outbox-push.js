// Yönetim sayfasından (admin.html) sıraya alınan bildirimleri gönderir.
// outbox/{id} = { to, title, body, sendAt, createdAt, status }
const crypto = require("crypto");
const PROJECT_ID = "fy-takvim";
const BASE = `https://firestore.googleapis.com/v1/projects/${PROJECT_ID}/databases/(default)/documents`;
const APP_URL = "https://fahrrriiiii-lab.github.io/fy-takvim/";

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

async function call(token, url, method, body) {
  const res = await fetch(url, {
    method,
    headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
    body: body && JSON.stringify(body),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(res.status + " " + JSON.stringify(data));
  return data;
}

async function setStatus(token, name, status, note) {
  await call(token, `https://firestore.googleapis.com/v1/${name}?updateMask.fieldPaths=status&updateMask.fieldPaths=note`, "PATCH",
    { fields: { status: { stringValue: status }, note: { stringValue: note } } });
}

async function deviceToken(token, role) {
  const res = await fetch(`${BASE}/tokens/${role}`, { headers: { Authorization: "Bearer " + token } });
  if (!res.ok) return null;
  const doc = await res.json();
  return doc.fields && doc.fields.token && doc.fields.token.stringValue;
}

async function main() {
  const raw = process.env.FIREBASE_SERVICE_ACCOUNT;
  if (!raw) throw new Error("FIREBASE_SERVICE_ACCOUNT secret bulunamadı.");
  const token = await getAccessToken(JSON.parse(raw));

  const rows = await call(token, BASE + ":runQuery", "POST", {
    structuredQuery: {
      from: [{ collectionId: "outbox" }],
      where: { fieldFilter: { field: { fieldPath: "status" }, op: "EQUAL", value: { stringValue: "pending" } } },
      limit: 100,
    },
  });
  const due = rows
    .map((r) => r.document)
    .filter((d) => d && Number(d.fields.sendAt && (d.fields.sendAt.integerValue || d.fields.sendAt.doubleValue)) <= Date.now())
    .slice(0, 10);
  console.log("Gönderilecek:", due.length);

  for (const doc of due) {
    const str = (k) => (doc.fields[k] && doc.fields[k].stringValue) || "";
    const title = str("title").slice(0, 80);
    const body = str("body").slice(0, 300);
    const roles = str("to") === "both" ? ["yagmur", "fahri"] : ["yagmur", "fahri"].filter((r) => r === str("to"));
    // Önce işaretle: ikinci bir tetikleme aynı mesajı tekrar göndermesin.
    await setStatus(token, doc.name, "sending", "");
    const missed = [];
    let sent = 0;
    for (const role of roles) {
      try {
        const device = await deviceToken(token, role);
        if (!device) throw new Error("cihaz yok");
        await call(token, `https://fcm.googleapis.com/v1/projects/${PROJECT_ID}/messages:send`, "POST", {
          message: {
            token: device,
            // yalnızca data: bildirimi service worker gösterir (çift bildirim olmaz)
            data: { title, body, url: APP_URL },
            webpush: { headers: { Urgency: "high" }, fcm_options: { link: APP_URL } },
          },
        });
        sent++;
      } catch (e) {
        console.log(role, "gönderilemedi:", e.message);
        missed.push(role === "yagmur" ? "Yağmur" : "Fahri");
      }
    }
    await setStatus(token, doc.name, sent ? "sent" : "failed", missed.length ? missed.join(", ") + " alamadı" : "");
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
