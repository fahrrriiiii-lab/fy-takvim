/* Yılbaşı hediyesi: 1 Ocak 2027 00:00'dan sonra Yağmur'un ilk girişinde yilbasi.html
   tam ekran açılır; 7 kutu da açılınca uygulama normal şekilde devam eder.
   Deneme: adrese ?hediye=1 ekle (ya da yilbasi.html'i doğrudan aç). */
(function(){
  var START = Date.parse("2027-01-01T00:00:00+03:00");
  var END   = Date.parse("2027-02-01T00:00:00+03:00");
  var KEY = "fy_yilbasi_2027";
  var test = /[?&]hediye=1/.test(location.search);
  var frame = null, skipped = false;

  function due(role){
    if (frame || skipped) return false;
    if (test) return true;
    var now = Date.now(), done = null;
    try{ done = localStorage.getItem(KEY); }catch(e){}
    return role === "yagmur" && now >= START && now < END && !done;
  }

  function show(next){
    frame = document.createElement("iframe");
    frame.src = "yilbasi.html";
    frame.title = "Yeni yıl hediyen";
    frame.style.cssText = "position:fixed;inset:0;width:100%;height:100%;border:0;z-index:2147483647;background:#04060a";
    var timer;
    function close(done){
      clearTimeout(timer);
      removeEventListener("message", onMsg);
      if (done && !test){ try{ localStorage.setItem(KEY, "1"); }catch(e){} }
      skipped = true;
      frame.remove(); frame = null;
      if (next) next();
    }
    function onMsg(e){
      if (!frame || e.source !== frame.contentWindow) return;
      if (e.data === "fy-hediye-hazir") clearTimeout(timer);
      else if (e.data === "fy-hediye-bitti") close(true);
    }
    addEventListener("message", onMsg);
    // Animasyon yüklenemezse (internet yoksa) uygulama kilitli kalmasın; sonraki açılışta yine denenir.
    timer = setTimeout(function(){ close(false); }, 20000);
    document.body.appendChild(frame);
  }

  window.fyYilbasi = { due: due, show: show };

  // Uygulama 00:00'da zaten açıksa / arka plandan bildirimle dönülürse.
  function resume(){
    if (document.visibilityState === "visible" && window.__fyRole && due(window.__fyRole)) show();
  }
  document.addEventListener("visibilitychange", resume);
  addEventListener("focus", resume);
  setInterval(resume, 5000);
})();
