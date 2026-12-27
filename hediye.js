/* Yılbaşı hediyesi: 1–7 Ocak 2027 arasında Yağmur'a bir kez gösterilir.
   Önizleme: ?hediye=onizle */
(function(){
  var MESSAGE = "Yeni yılın kutlu olsun Yağmur. İyi ki varsın, iyi ki biziz. 🤍";
  var SIGN = "— Fahri";
  var FROM = new Date(2027,0,1).getTime(), TO = new Date(2027,0,8).getTime();
  var preview = location.search.indexOf("hediye=onizle") !== -1, shown = false;

  function show(){
    if (shown) return;
    shown = true;
    var st = document.createElement("style");
    st.textContent = [
      ".hd{position:fixed;top:0;left:0;right:0;height:100vh;height:100lvh;z-index:200;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:34px;padding:0 28px;box-sizing:border-box;background:rgba(8,8,10,.96);color:#f4f2ee;text-align:center;animation:hdIn .5s ease both}",
      "@keyframes hdIn{from{opacity:0}}",
      ".hd-box{position:relative;width:170px;height:150px;border:0;background:none;padding:0;cursor:pointer}",
      ".hd-base,.hd-lid{position:absolute;left:10px;width:150px;background:var(--accent,#e2835d);border-radius:12px}",
      ".hd-base{bottom:0;height:104px;left:18px;width:134px}",
      ".hd-lid{top:14px;height:36px;box-shadow:0 8px 16px rgba(0,0,0,.35);transition:transform .7s cubic-bezier(.16,1,.3,1),opacity .7s ease}",
      ".hd-base::after,.hd-lid::after{content:'';position:absolute;top:0;bottom:0;left:50%;width:22px;margin-left:-11px;background:#f4eee2}",
      ".hd.open .hd-lid{transform:translate(-40px,-90px) rotate(-28deg);opacity:0}",
      ".hd-text{font-family:Fraunces,Georgia,serif;font-size:1.5rem;line-height:1.45;max-width:320px;margin:0;opacity:0;transform:translateY(16px);transition:opacity .8s ease .25s,transform .8s cubic-bezier(.16,1,.3,1) .25s}",
      ".hd-text small{display:block;margin-top:14px;font-size:1rem;opacity:.65}",
      ".hd.open .hd-text{opacity:1;transform:none}",
      ".hd-hint{margin:0;font-size:.9rem;opacity:.6}.hd.open .hd-hint{visibility:hidden}",
      ".hd-x{border:1px solid rgba(255,255,255,.25);background:none;color:inherit;border-radius:999px;padding:12px 26px;font:inherit;cursor:pointer;visibility:hidden}",
      ".hd.open .hd-x{visibility:visible}"
    ].join("");
    document.head.appendChild(st);
    var el = document.createElement("div");
    el.className = "hd"; el.setAttribute("role","dialog"); el.setAttribute("aria-label","Yılbaşı hediyesi");
    el.innerHTML = '<button class="hd-box" type="button" aria-label="Hediyeyi aç"><span class="hd-base"></span><span class="hd-lid"></span></button>'+
      '<p class="hd-hint">Açmak için hediyeye dokun</p><p class="hd-text" aria-live="polite"></p><button class="hd-x" type="button">Kapat</button>';
    var p = el.querySelector(".hd-text"), sm = document.createElement("small");
    p.textContent = MESSAGE; sm.textContent = SIGN; p.appendChild(sm);
    el.querySelector(".hd-box").addEventListener("click", function(){
      el.classList.add("open");
      if (!preview) try{ localStorage.setItem("fy_gift_2027","1"); }catch(e){}
    });
    el.querySelector(".hd-x").addEventListener("click", function(){ el.remove(); shown = false; });
    document.body.appendChild(el);
  }

  /* günlük açıldığında: Yağmur, tarih geldiyse ve daha açmadıysa */
  window.fyGift = function(role){
    var now = Date.now(), seen = false;
    try{ seen = localStorage.getItem("fy_gift_2027") === "1"; }catch(e){}
    var asked = location.search.indexOf("hediye=1") !== -1;
    if (role === "yagmur" && now >= FROM && now < TO && (!seen || asked)) show();
  };
  if (navigator.serviceWorker) navigator.serviceWorker.addEventListener("message", function(e){
    if (e.data && e.data.fyGift && Date.now() >= FROM) show();
  });
  if (preview) Promise.resolve(window.fyIntroDone).then(show);
})();
