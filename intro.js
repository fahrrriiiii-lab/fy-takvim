/* Açılış: göz sahnesi karakterlerle (kara kalem) çizilir, kenarlardan küçülür,
   sonra index.html'deki "fy." yazısı başlar. window.fyIntroDone bitince çözülür.
   Dokununca geçilir. */
(function(){
  var done;
  window.fyIntroDone = new Promise(function(r){ done = r; });
  var still = window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (still || location.hash === "#fytest"){ done(); return; }

  var BG = [5,8,11], FG = [178,178,188];
  var RAMP = " .,:;irsXA253hMHGS#9B&@";

  var box = document.createElement("div");
  box.setAttribute("aria-hidden","true");
  box.style.cssText = "position:fixed;inset:0;z-index:9500;display:grid;place-items:center;background:rgb("+BG+");transition:opacity .35s ease";
  var cv = document.createElement("canvas");
  cv.style.cssText = "width:min(100vw,520px,82vh);height:auto;transition:transform .95s cubic-bezier(.7,0,.25,1),clip-path .95s cubic-bezier(.7,0,.25,1),opacity .95s ease-in";
  cv.style.clipPath = "inset(0% 0% 0% 0%)";
  box.appendChild(cv);

  var v = document.createElement("video");
  v.muted = true; v.defaultMuted = true; v.playsInline = true;
  v.setAttribute("playsinline",""); v.setAttribute("muted",""); v.preload = "auto";
  [["goz.mp4","video/mp4"],["goz.webm","video/webm"]].forEach(function(s){
    var el = document.createElement("source"); el.src = s[0]; el.type = s[1]; v.appendChild(el);
  });

  var W = 750, CW = 5, CH = 7, cols = W / CW, rows, H;
  var small = document.createElement("canvas"), sg, g, out, px, masks;
  var closing = false, over = false, raf = 0, guard;

  function glyphs(){
    var c = document.createElement("canvas"); c.width = CW; c.height = CH;
    var x = c.getContext("2d", { willReadFrequently:true });
    x.font = "bold 8px Menlo,Consolas,monospace"; x.textAlign = "center"; x.textBaseline = "middle";
    return RAMP.split("").map(function(ch, i){
      x.clearRect(0,0,CW,CH); x.fillStyle = "#fff"; x.fillText(ch, CW/2, CH/2);
      var d = x.getImageData(0,0,CW,CH).data, level = i / (RAMP.length-1);
      var m = new Uint32Array(CW*CH);
      for (var p = 0; p < CW*CH; p++){
        // harfin kendisi + altında hafif ton dolgusu (referanstaki dikey doku)
        var k = Math.min(1, d[p*4+3]/255*0.85*(0.35+level) + level*0.38);
        var r = BG[0]+(FG[0]-BG[0])*k, gg = BG[1]+(FG[1]-BG[1])*k, b = BG[2]+(FG[2]-BG[2])*k;
        m[p] = (255<<24 | b<<16 | gg<<8 | r) >>> 0;
      }
      return m;
    });
  }

  function setup(){
    rows = Math.round(cols * (v.videoHeight / v.videoWidth) * CW / CH);
    H = rows * CH;
    cv.width = W; cv.height = H; small.width = cols; small.height = rows;
    g = cv.getContext("2d"); sg = small.getContext("2d", { willReadFrequently:true });
    out = g.createImageData(W, H); px = new Uint32Array(out.data.buffer);
    masks = glyphs();
  }

  function paint(){
    sg.drawImage(v, 0, 0, cols, rows);
    var d = sg.getImageData(0,0,cols,rows).data, top = RAMP.length - 1;
    for (var y = 0; y < rows; y++){
      for (var x = 0; x < cols; x++){
        var i = (y*cols + x)*4;
        var light = (54*d[i] + 183*d[i+1] + 19*d[i+2]) >> 8;
        var m = masks[Math.round(Math.min(1, light/125) * top)];
        var o = y*CH*W + x*CW;
        for (var r = 0; r < CH; r++) for (var c = 0; c < CW; c++) px[o + r*W + c] = m[r*CW + c];
      }
    }
    g.putImageData(out, 0, 0);
  }

  function finish(){
    if (over) return; over = true;
    clearTimeout(guard); cancelAnimationFrame(raf); v.pause();
    box.style.opacity = "0"; done();
    setTimeout(function(){ box.remove(); }, 380);
  }
  function shrink(){
    if (closing) return; closing = true;
    cv.style.clipPath = "inset(46% 46% 46% 46%)";
    cv.style.transform = "scale(.35)";
    cv.style.opacity = "0";
    setTimeout(finish, 900);
  }
  function loop(){
    if (over) return;
    if (v.readyState >= 2){
      paint();
      if (v.currentTime > 6.1 || v.ended) shrink();
    }
    raf = requestAnimationFrame(loop);
  }

  box.addEventListener("click", finish);
  document.body.appendChild(box);
  // video 3 sn içinde başlamazsa (düşük güç modu, yavaş ağ) siteyi bekletme
  guard = setTimeout(finish, 3000);
  v.addEventListener("playing", function(){
    clearTimeout(guard); guard = setTimeout(finish, 10000);
    if (!masks){ setup(); loop(); }
  });
  var p = v.play(); if (p && p.catch) p.catch(finish);
})();
