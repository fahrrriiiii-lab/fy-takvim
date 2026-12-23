// Telegram botuna gönderilen fotoğrafları kolaja ekler.
//   node scripts/telegram-photos.js fetch    -> yeni mesajları işler
//   node scripts/telegram-photos.js confirm  -> kayıt GitHub'a gittikten sonra onaylar ve cevap yazar
// Gizli değerler: TELEGRAM_BOT_TOKEN, TELEGRAM_CHAT_IDS (virgülle ayrılmış).
// Depo herkese açık olduğu için anahtar, adres ve sohbet numarası log'a yazılmaz.
const fs = require("fs");
const { execFileSync } = require("child_process");

const TOKEN = process.env.TELEGRAM_BOT_TOKEN;
const ALLOWED = (process.env.TELEGRAM_CHAT_IDS || "").split(",").map(s => s.trim()).filter(Boolean);
const LIST = "photos/list.json";
const STATE = (process.env.RUNNER_TEMP || "/tmp") + "/telegram-state.json";

async function api(method, body) {
  const r = await fetch(`https://api.telegram.org/bot${TOKEN}/${method}`, {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body || {})
  });
  const j = await r.json();
  if (!j.ok) throw new Error(`Telegram ${method}: ${j.description}`);
  return j.result;
}

// Açıklamadaki tarih (14.02.2026 ya da 2026-02-14); yoksa null
function captionDate(text) {
  let m = /\b(\d{1,2})[./](\d{1,2})[./](\d{4})\b/.exec(text || "");
  let y, mo, d;
  if (m) [, d, mo, y] = m;
  else if ((m = /\b(\d{4})-(\d{2})-(\d{2})\b/.exec(text || ""))) [, y, mo, d] = m;
  else return null;
  const t = new Date(Date.UTC(+y, mo - 1, +d));
  return t.getUTCMonth() === mo - 1 && t.getUTCDate() === +d ? t.toISOString().slice(0, 10) : null;
}
const ammanDay = unix => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Amman" }).format(new Date(unix * 1000));

async function fetchNew() {
  const updates = await api("getUpdates", { timeout: 0, allowed_updates: ["message"] });
  const list = JSON.parse(fs.readFileSync(LIST, "utf8"));
  const replies = new Map();   // chat -> {added, removed, notes:Set}
  const reply = chat => replies.get(chat) || replies.set(chat, { added: [], removed: 0, notes: new Set() }).get(chat);
  let last = null, changed = false;

  for (const u of updates) {
    last = u.update_id;
    const m = u.message;
    if (!m) continue;
    const chat = String(m.chat.id);
    if (!ALLOWED.includes(chat)) {
      reply(chat).notes.add(`Henüz izinli değilsin. Sohbet numaran: ${chat}\nBunu GitHub'da TELEGRAM_CHAT_IDS alanına ekle, sonra fotoğrafı yeniden gönder.`);
      continue;
    }
    // yanlış fotoğrafı silmek için: fotoğrafa yanıt olarak /sil
    if ((m.text || "").trim().toLowerCase() === "/sil") {
      const src = m.reply_to_message;
      const id = src && ((src.photo && src.photo.at(-1).file_unique_id) || (src.document && src.document.file_unique_id));
      const i = list.findIndex(p => id && p.id === id);
      if (i < 0) { reply(chat).notes.add("Silmek için eklediğin fotoğrafa yanıt olarak /sil yaz."); continue; }
      fs.rmSync("photos/" + list[i].file, { force: true });
      list.splice(i, 1); changed = true; reply(chat).removed++;
      continue;
    }
    const doc = m.document && /^image\//.test(m.document.mime_type || "") ? m.document : null;
    const file = m.photo ? m.photo.at(-1) : doc;
    if (!file) { reply(chat).notes.add("Fotoğraf gönder; açıklamaya tarihi yazabilirsin (örnek: 14.02.2026)."); continue; }
    if (list.some(p => p.id === file.file_unique_id)) continue;

    try {
      const info = await api("getFile", { file_id: file.file_id });
      const res = await fetch(`https://api.telegram.org/file/bot${TOKEN}/${info.file_path}`);
      if (!res.ok) throw new Error("indirilemedi");
      const tmp = STATE + ".img";
      fs.writeFileSync(tmp, Buffer.from(await res.arrayBuffer()));
      // dosya olarak gönderilirse çekim tarihi korunur
      let exif = "";
      try { exif = execFileSync("identify", ["-format", "%[EXIF:DateTimeOriginal]", tmp + "[0]"], { stdio: ["ignore", "pipe", "ignore"] }).toString(); } catch (e) {}
      const e = /^(\d{4}):(\d{2}):(\d{2})/.exec(exif);
      const date = captionDate(m.caption) || (e ? `${e[1]}-${e[2]}-${e[3]}` : ammanDay(m.forward_date || m.date));
      const name = `t-${date}-${file.file_unique_id.replace(/[^A-Za-z0-9_-]/g, "")}.jpg`;
      execFileSync("convert", [tmp + "[0]", "-auto-orient", "-resize", "1200x1200>", "-strip", "-quality", "80", "jpg:photos/" + name]);
      list.push({ file: name, date, id: file.file_unique_id });
      changed = true; reply(chat).added.push(date);
    } catch (err) {
      console.log("Bir fotoğraf eklenemedi.");
      reply(chat).notes.add("Bir fotoğraf eklenemedi (20 MB'tan büyük ya da desteklenmeyen biçim olabilir).");
    }
  }

  if (changed) fs.writeFileSync(LIST, "[\n" + list.map(p => JSON.stringify(p)).join(",\n") + "\n]\n");
  fs.writeFileSync(STATE, JSON.stringify({
    last, total: list.length,
    replies: [...replies].map(([chat, r]) => [chat, { added: r.added, removed: r.removed, notes: [...r.notes] }])
  }));
  console.log(`${updates.length} mesaj, ${list.length} fotoğraf.`);
}

async function confirm() {
  const s = JSON.parse(fs.readFileSync(STATE, "utf8"));
  if (s.last === null) return;
  await api("getUpdates", { offset: s.last + 1, limit: 1, timeout: 0 });
  for (const [chat, r] of s.replies) {
    const lines = [...r.notes];
    if (r.added.length) lines.push(`${r.added.length} fotoğraf eklendi (${[...new Set(r.added)].sort().join(", ")}).`);
    if (r.removed) lines.push(`${r.removed} fotoğraf silindi.`);
    if (r.added.length || r.removed) lines.push(`Kolajda toplam ${s.total} fotoğraf var. Site birkaç dakikada güncellenir.`);
    if (lines.length) await api("sendMessage", { chat_id: chat, text: lines.join("\n") }).catch(() => console.log("Cevap gönderilemedi."));
  }
}

if (!TOKEN) console.log("TELEGRAM_BOT_TOKEN tanımlı değil, atlanıyor.");
else (process.argv[2] === "confirm" ? confirm() : fetchNew()).catch(e => {
  console.error(String(e.message).split(TOKEN).join("***"));
  process.exit(1);
});
