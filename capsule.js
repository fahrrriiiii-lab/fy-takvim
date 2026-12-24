/* Zaman kapsülü: fahri → Yağmur, yağmur → Fahri. Mesaj 3 ay sonra açılır.
   Veriler yalnızca "capsules" koleksiyonunda; günlük kayıtlarına dokunmaz. */
(function(){
  var MONTHS_AHEAD = 3, MAX = 2000;
  var NAMES = { fahri:"Fahri", yagmur:"Yağmur" };
  var DATIVE = { fahri:"Fahri'ye", yagmur:"Yağmur'a" };
  var AYLAR = ["Ocak","Şubat","Mart","Nisan","Mayıs","Haziran","Temmuz","Ağustos","Eylül","Ekim","Kasım","Aralık"];

  var css = [
    ".kp{position:fixed;top:0;left:0;right:0;bottom:0;height:100vh;height:100lvh;z-index:120;overflow:hidden;touch-action:none;color:var(--fg,#f5f4f1);font-family:inherit}",
    ".kp[hidden]{display:none}",
    ".kp-shade{position:absolute;inset:0;background:rgba(6,6,9,.9);opacity:0;transition:opacity .4s ease}",
    ".kp.on .kp-shade{opacity:1}",
    ".kp-x{position:absolute;right:16px;top:calc(env(safe-area-inset-top,0px) + 12px);z-index:6;width:38px;height:38px;border-radius:50%;border:1px solid rgba(255,255,255,.18);background:rgba(255,255,255,.08);color:#fff;font-size:20px;line-height:1;cursor:pointer}",
    ".kp-title{position:absolute;left:20px;right:20px;top:14vh;text-align:center;z-index:2;transition:opacity .3s ease}",
    ".kp-title b{display:block;font-family:Fraunces,Georgia,serif;font-weight:500;font-size:1.5rem}",
    ".kp-title span{display:block;margin-top:.45rem;font-size:.85rem;opacity:.65}",
    ".kp-pod{position:absolute;left:50%;top:56vh;width:150px;height:290px;margin:-145px 0 0 -75px;transform-origin:50% 50%;transition:transform .62s cubic-bezier(.22,.9,.25,1),opacity .4s ease}",
    // kapsül yatay durur; açılırken dikilir ki kapağı yukarı kalksın
    ".kp-turn{position:absolute;inset:0;transform:rotate(98deg);transition:transform .6s cubic-bezier(.45,.05,.2,1)}",
    ".kp.up .kp-turn{transform:rotate(0deg)}",
    ".kp-body,.kp-lid{position:absolute;left:0;top:0;width:150px;height:290px;overflow:visible;pointer-events:none}",
    ".kp-body{z-index:3;filter:drop-shadow(0 18px 18px rgba(0,0,0,.7))}",
    ".kp-lid{z-index:4;transform-origin:6px 66px;transition:transform .55s cubic-bezier(.3,1.25,.45,1)}",
    ".kp.open .kp-lid{transform:translate(-30px,-88px) rotate(-36deg)}",
    ".kp-slip{position:absolute;left:35px;width:80px;height:110px;top:96px;border-radius:6px;background:#f4eee2;box-shadow:0 6px 16px rgba(0,0,0,.4);z-index:2;opacity:0;transition:transform .5s cubic-bezier(.22,.9,.3,1),opacity .15s ease}",
    ".kp-slip::before{content:'';position:absolute;left:12px;right:12px;top:18px;height:46px;background:repeating-linear-gradient(180deg,rgba(60,50,40,.35) 0 2px,transparent 2px 12px)}",
    ".kp.peek .kp-slip{opacity:1;transform:translateY(-104px)}",
    ".kp-count{position:absolute;left:12px;right:12px;bottom:calc(44vh + 112px);text-align:center;opacity:0;transform:translateY(8px);transition:opacity .4s ease,transform .4s ease;pointer-events:none}",
    ".kp-count b{display:block;font-family:Fraunces,Georgia,serif;font-weight:500;font-size:1.7rem;white-space:nowrap}",
    ".kp-count span{display:block;font-size:.78rem;opacity:.6;margin-top:.25rem}",
    ".kp.sealed .kp-count{opacity:1;transform:none}",
    ".kp-paper{position:absolute;left:18px;right:18px;max-width:420px;margin:0 auto;top:calc(env(safe-area-inset-top,0px) + 62px);height:min(430px,50vh);display:flex;flex-direction:column;box-sizing:border-box;padding:18px 18px 14px;border-radius:14px;background:#f4eee2;color:#2b241d;box-shadow:0 30px 60px -20px #000;z-index:5;opacity:0;pointer-events:none;transform:translateY(36vh) scale(.2);transition:transform .5s cubic-bezier(.22,.9,.25,1),opacity .3s ease}",
    ".kp.paper .kp-paper{opacity:1;pointer-events:auto;transform:none}",
    ".kp.paper .kp-slip{opacity:0}.kp.paper .kp-title{opacity:0}.kp.paper .kp-pod{opacity:.25}",
    ".kp-head{font-family:Fraunces,Georgia,serif;font-size:1.1rem;margin:0 0 4px}",
    ".kp-sub{font-size:.74rem;opacity:.6;margin:0 0 10px}",
    ".kp-text{flex:1 1 auto;min-height:0;width:100%;box-sizing:border-box;border:0;outline:0;resize:none;background:repeating-linear-gradient(180deg,transparent 0 29px,rgba(80,60,40,.18) 29px 30px);background-attachment:local;color:inherit;font:16px/30px Fraunces,Georgia,serif;padding:0;overflow-y:auto;touch-action:pan-y;-webkit-user-select:text;user-select:text;white-space:pre-wrap;overflow-wrap:anywhere}",
    ".kp-btn{margin-top:10px;flex:0 0 auto;border:0;border-radius:999px;padding:13px;background:#2b241d;color:#f4eee2;font:600 .85rem inherit;letter-spacing:.04em;cursor:pointer}",
    ".kp-btn[disabled]{opacity:.4}",
    ".kp-err{font-size:.75rem;color:#a3261b;margin:6px 0 0;min-height:1em}",
    ".kp-links{position:absolute;left:20px;right:20px;top:calc(56vh + 160px);display:flex;flex-direction:column;align-items:center;gap:10px;font-size:.8rem;text-align:center;z-index:2}",
    ".kp-links span{opacity:.6}",
    ".kp-links button{border:1px solid rgba(255,255,255,.2);background:rgba(255,255,255,.07);color:inherit;border-radius:999px;padding:10px 16px;font:inherit;cursor:pointer}",
    ".kp.paper .kp-links{opacity:0;pointer-events:none}",
    "@media (prefers-reduced-motion:reduce){.kp *{transition:none!important}}"
  ].join("\n");

  var root, el = {}, list = [], me = null, origin = null, run = 0, pending = null;

  /* parlak çelik kapsül: üstteki uç (kapak + flanş + cıvatalar) sökülüp kalkar */
  function grad(id, stops){
    return '<linearGradient id="'+id+'" x1="0" y1="0" x2="1" y2="0">'+stops.map(function(c){
      return '<stop offset="'+c[0]+'" stop-color="'+c[1]+'"/>';
    }).join("")+'</linearGradient>';
  }
  function bolts(y, dir){
    return [12, 30, 63, 87, 120, 138].map(function(x, i){
      var h = (i === 2 || i === 3) ? 8 : 11, top = dir < 0 ? y - h : y;
      return '<rect x="'+(x-5)+'" y="'+top+'" width="10" height="'+h+'" rx="'+(dir<0?4:4)+'" fill="url(#kpBolt)" stroke="#2c2d31" stroke-width=".8"/>'+
             '<rect x="'+(x-6.5)+'" y="'+(dir<0 ? y-4 : y)+'" width="13" height="4" rx="1" fill="url(#kpBolt)" stroke="#2c2d31" stroke-width=".6"/>';
    }).join("");
  }
  function flange(y){
    return '<rect x="2" y="'+y+'" width="146" height="14" rx="7" fill="url(#kpRim)" stroke="#27282c" stroke-width="1"/>'+
           '<rect x="8" y="'+(y+3)+'" width="134" height="2" rx="1" fill="#fff" opacity=".55"/>';
  }
  var BODY_SVG =
    '<svg class="kp-body" viewBox="0 0 150 290" aria-hidden="true"><defs>'+
      grad("kpMetal", [[0,"#3d3e43"],[.1,"#d9dbde"],[.2,"#fbfcfd"],[.34,"#8c8e93"],[.55,"#38393e"],[.7,"#77797f"],[.86,"#e7e9ec"],[1,"#54555a"]])+
      grad("kpRim",   [[0,"#55565b"],[.16,"#ffffff"],[.4,"#85878c"],[.62,"#404146"],[.84,"#e4e6e9"],[1,"#5a5b60"]])+
      grad("kpBolt",  [[0,"#2f3034"],[.35,"#f1f2f4"],[.65,"#7b7d82"],[1,"#2f3034"]])+
    '</defs>'+
      '<rect x="24" y="66" width="102" height="168" fill="url(#kpMetal)"/>'+
      '<ellipse cx="75" cy="66" rx="51" ry="8" fill="#0c0c0f" stroke="#c9cbcf" stroke-width="2"/>'+
      '<path d="M30 246 H120 V264 L108 282 H42 L30 264 Z" fill="url(#kpMetal)" stroke="#2c2d31" stroke-width="1"/>'+
      bolts(246, 1) + flange(232) +
      '<text transform="translate(82 150) rotate(-90)" text-anchor="middle" font-family="\'Snell Roundhand\',\'Apple Chancery\',\'Dancing Script\',cursive" font-size="25" font-weight="700" fill="#c9a055" stroke="#6b4f1e" stroke-width=".4">Time capsule</text>'+
    '</svg>';
  var LID_SVG =
    '<svg class="kp-lid" viewBox="0 0 150 290" aria-hidden="true">'+
      '<path d="M42 6 H108 L120 24 V54 H30 V24 Z" fill="url(#kpMetal)" stroke="#2c2d31" stroke-width="1"/>'+
      '<path d="M42 6 H108 L120 24 H30 Z" fill="#fff" opacity=".18"/>'+
      bolts(54, -1) + flange(52) +
    '</svg>';

  function wait(ms){ return new Promise(function(r){ setTimeout(r, ms); }); }
  function other(r){ return r === "fahri" ? "yagmur" : "fahri"; }
  function enc(t){ return btoa(unescape(encodeURIComponent(t))); }
  function dec(t){ try{ return decodeURIComponent(escape(atob(t))); }catch(e){ return ""; } }
  function fmt(ms){ var d = new Date(ms); return d.getDate()+" "+AYLAR[d.getMonth()]+" "+d.getFullYear(); }
  function monthsLater(ms){
    var d = new Date(ms), day = d.getDate();
    d.setDate(1); d.setMonth(d.getMonth() + MONTHS_AHEAD);
    d.setDate(Math.min(day, new Date(d.getFullYear(), d.getMonth()+1, 0).getDate()));
    return d.getTime();
  }
  function left(ms){
    var m = Math.max(1, Math.ceil((ms - Date.now())/60000));
    var g = Math.floor(m/1440), s = Math.floor(m%1440/60), dk = m%60;
    return g ? g+" gün "+s+" saat" : (s ? s+" saat "+dk+" dk" : dk+" dakika");
  }

  function load(){
    if (typeof firestoreDb === "undefined" || !firestoreDb) return Promise.reject(new Error("db"));
    return withTimeout(firestoreDb.collection("capsules").get(), 8000).then(function(q){
      var out = [];
      q.forEach(function(d){ var x = d.data(); x.id = d.id; out.push(x); });
      // boş önbellek "hiç kapsül yok" sayılmasın: yoksa ikinci bir kapsül yazılabilir
      if (!out.length && q.metadata && q.metadata.fromCache) throw new Error("offline");
      out.sort(function(a,b){ return b.createdAt - a.createdAt; });
      list = out; return out;
    });
  }
  function mine(){ return list.filter(function(c){ return c.from === me && c.openAt > Date.now(); })[0]; }
  function incoming(){ return list.filter(function(c){ return c.to === me; }); }
  function unread(){ return incoming().filter(function(c){ return c.openAt <= Date.now() && !c.openedAt; }); }

  function badge(){
    var b = document.getElementById("tabCapsule");
    if (b) b.classList.toggle("has-new", unread().length > 0);
  }

  function build(){
    if (root) return;
    var st = document.createElement("style"); st.textContent = css; document.head.appendChild(st);
    root = document.createElement("div"); root.className = "kp"; root.hidden = true;
    root.setAttribute("role", "dialog"); root.setAttribute("aria-label", "Zaman kapsülü");
    root.innerHTML =
      '<div class="kp-shade"></div><button class="kp-x" type="button" aria-label="Kapat">×</button>'+
      '<div class="kp-title"><b></b><span></span></div>'+
      '<div class="kp-pod"><div class="kp-turn">'+LID_SVG+'<div class="kp-slip"></div>'+BODY_SVG+'</div></div>'+
      '<div class="kp-count"><b></b><span></span></div>'+
      '<div class="kp-links"></div>'+
      '<div class="kp-paper"><p class="kp-head"></p><p class="kp-sub"></p><textarea class="kp-text" maxlength="'+MAX+'" aria-label="Mesajın"></textarea><p class="kp-err" role="status"></p><button class="kp-btn" type="button"></button></div>';
    document.body.appendChild(root);
    ["x","pod","links","head","sub","text","err","btn"].forEach(function(k){ el[k] = root.querySelector(".kp-"+k); });
    el.title = root.querySelector(".kp-title b"); el.titleSub = root.querySelector(".kp-title span");
    el.cnt = root.querySelector(".kp-count b"); el.cntSub = root.querySelector(".kp-count span");
    el.x.addEventListener("click", close);
    el.btn.addEventListener("click", function(){ if (el.action) el.action(); });
    el.text.addEventListener("input", function(){
      try{ localStorage.setItem("fy_capsule_draft_"+me, el.text.value); }catch(e){}
      armed(false);
    });
  }

  function podFrom(){
    if (!origin) return "translateY(45vh) scale(.1)";
    var r = origin.getBoundingClientRect(), p = root.getBoundingClientRect();
    var dx = r.left + r.width/2 - p.width/2, dy = r.top + r.height/2 - (el.pod.offsetTop + el.pod.offsetHeight/2);
    return "translate("+dx+"px,"+dy+"px) scale(.1)";
  }

  function title(a, b){ el.title.textContent = a; el.titleSub.textContent = b || ""; }

  function open(role, btn){
    if (!role) return;
    me = role; origin = btn || null;
    build();
    var id = ++run;
    root.className = "kp"; root.hidden = false;
    el.links.innerHTML = ""; el.text.value = ""; el.err.textContent = ""; el.action = null;
    title("Zaman kapsülü", "yükleniyor…");
    el.pod.style.transition = "none";
    el.pod.style.transform = podFrom();
    void root.offsetWidth;
    el.pod.style.transition = "";
    el.pod.style.transform = "none";
    root.classList.add("on");
    Promise.all([load(), wait(640)]).then(function(){
      if (id !== run) return;
      badge(); route(id);
    }).catch(function(){
      if (id !== run) return;
      title("Zaman kapsülü", "Bağlanılamadı. İnterneti kontrol edip tekrar dene.");
    });
  }

  function route(id){
    var u = unread();
    if (u.length) return ready(u[u.length-1]);
    if (mine()) return sealed(mine());
    compose(id);
  }

  /* gelen kutusuyla ilgili küçük satırlar */
  function links(){
    el.links.innerHTML = "";
    var them = NAMES[other(me)];
    var way = incoming().filter(function(c){ return c.openAt > Date.now(); }).pop();
    if (way){
      var s = document.createElement("span");
      s.textContent = them+" sana bir kapsül bıraktı · açılmasına "+left(way.openAt);
      el.links.appendChild(s);
    }
    var old = incoming().filter(function(c){ return c.openedAt; })[0];
    if (old){
      var b = document.createElement("button");
      b.type = "button"; b.textContent = them+" ne yazmıştı?";
      b.addEventListener("click", function(){ read(old, ++run); });
      el.links.appendChild(b);
    }
  }

  function sealed(c){
    title("", "");
    root.classList.remove("up","open","peek","paper");
    el.cnt.textContent = left(c.openAt);
    el.cntSub.textContent = DATIVE[c.to]+" "+fmt(c.openAt)+" günü açılacak";
    root.classList.add("sealed");
    links();
  }

  function ready(c){
    title("Sana bir kapsül var", NAMES[c.from]+" bunu "+fmt(c.createdAt)+" günü yazdı");
    el.links.innerHTML = "";
    var b = document.createElement("button");
    b.type = "button"; b.textContent = "Kapsülü aç";
    b.addEventListener("click", function(){ read(c, ++run); });
    el.links.appendChild(b);
  }

  // sırayla: dikil → kapak kalksın → kâğıt çıksın → büyüsün
  function step(id, list){
    return list.reduce(function(chain, s){
      return chain.then(function(){
        if (id !== run) return;
        root.classList[s[0]](s[1]);
        return wait(s[2]);
      });
    }, Promise.resolve());
  }
  function unroll(id){
    root.classList.remove("sealed");
    return step(id, [["add","up",600],["add","open",430],["add","peek",520],["add","paper",0]]);
  }
  function rollBack(id){
    return step(id, [["remove","paper",480],["remove","peek",520],["remove","open",520],["remove","up",620]]);
  }

  function read(c, id){
    el.links.innerHTML = "";
    el.head.textContent = NAMES[c.from]+"'"+(c.from === "fahri" ? "den" : "dan");
    el.sub.textContent = fmt(c.createdAt)+" günü yazıldı";
    el.text.value = dec(c.body); el.text.readOnly = true; el.text.scrollTop = 0;
    el.err.textContent = "";
    el.btn.textContent = "Kapsüle geri koy"; el.btn.disabled = false;
    el.action = function(){
      el.action = null;
      var n = ++run;
      rollBack(n).then(function(){ if (n === run) route(n); });
    };
    unroll(id);
    if (!c.openedAt){
      c.openedAt = Date.now();
      firestoreDb.collection("capsules").doc(c.id).set({ openedAt:c.openedAt }, { merge:true }).catch(function(){});
      badge();
    }
  }

  var sure = false;
  function armed(v){
    sure = v;
    if (!el.text.readOnly) el.btn.textContent = v ? "Emin misin? Sonradan değiştiremezsin" : "Kapsüle koy ve mühürle";
  }

  function compose(id){
    title("Kapsülün boş", DATIVE[other(me)]+" "+MONTHS_AHEAD+" ay sonrasına bir şey yaz");
    links();
    el.head.textContent = "Sevgili "+NAMES[other(me)]+",";
    el.sub.textContent = fmt(monthsLater(Date.now()))+" günü açılacak";
    el.text.readOnly = false; el.err.textContent = ""; el.btn.disabled = false;
    try{ el.text.value = localStorage.getItem("fy_capsule_draft_"+me) || ""; }catch(e){}
    armed(false);
    el.action = function(){ send(id); };
    // boş kapsüle dokunmadan önce başlık bir an görünsün, sonra kapak açılır
    wait(700).then(function(){ if (id === run) unroll(id); });
  }

  function send(id){
    var text = el.text.value.trim();
    if (!text){ el.err.textContent = "Önce bir şeyler yaz."; return; }
    if (!sure){ armed(true); return; }
    el.btn.disabled = true; el.btn.textContent = "Mühürleniyor…"; el.err.textContent = "";
    var now = Date.now();
    // aynı belge kimliği: tekrar denemek ikinci bir kapsül oluşturmaz
    if (!pending) pending = firestoreDb.collection("capsules").doc();
    var c = { from:me, to:other(me), body:enc(text), createdAt:now, openAt:monthsLater(now) };
    withTimeout(pending.set(c), 10000).then(function(){
      c.id = pending.id; pending = null; list.unshift(c);
      try{ localStorage.removeItem("fy_capsule_draft_"+c.from); }catch(e){}
      if (id !== run) return;
      el.text.blur(); el.action = null;
      rollBack(id).then(function(){ if (id === run) sealed(c); });
    }).catch(function(){
      if (id !== run) return;
      el.btn.disabled = false; armed(false);
      el.err.textContent = "Gönderilemedi. İnterneti kontrol edip tekrar dene (yazın duruyor).";
    });
  }

  function close(){
    var id = ++run;
    el.text.blur();
    el.links.innerHTML = "";
    root.classList.remove("paper","peek","open","up","sealed");
    title("", "");
    el.pod.style.transform = podFrom();
    setTimeout(function(){ if (id === run) root.classList.remove("on"); }, 160);
    setTimeout(function(){ if (id === run) root.hidden = true; }, 620);
  }

  window.fyCapsule = {
    open: open,
    refresh: function(role){ me = role; load().then(badge).catch(function(){}); }
  };
})();
