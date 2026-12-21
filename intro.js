/* Açılış: tamamen kodla çizilen, karakterlerden oluşan bir göz.
   Sonunda karakterler kenarlardan içeri kısılır, "fy." kalır ve göz harflerin
   içinde oynamaya devam eder. window.fyIntroDone bitince çözülür (true =
   "fy." gösterildi). Dokununca geçilir. Video/resim dosyası yok. */
(function(){
  var done;
  window.fyIntroDone = new Promise(function(r){ done = r; });
  if ((window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches) ||
      location.hash === "#fytest"){ done(false); return; }

  var T_SHRINK = 3.8, D_SHRINK = 1.7, T_END = 7.6;   // saniye
  var BG = [4,4,6];
  var SETS = [" ", ".·:", ":;-~", "+=il!", "rcvxzj", "nuoaesyJ", "XYUCLQ0O", "ZmwqpdbkhMW", "#8&%B@$"];
  var CHARS = SETS.join("");

  var box = document.createElement("div");
  box.setAttribute("aria-hidden","true");
  box.style.cssText = "position:fixed;inset:0;z-index:9500;background:rgb("+BG+");transition:opacity .45s ease;touch-action:none";
  var cv = document.createElement("canvas");
  cv.style.cssText = "display:block;width:100%;height:100%";
  box.appendChild(cv);

  var g, img, px, W, H, VW, VH, CW, CH, cols, rows, masks, rnd, start = null, raf, over = false;
  var keep = null, order = null, fit = null;

  function hash(x, y){ var n = Math.sin(x*127.1 + y*311.7) * 43758.5453; return n - Math.floor(n); }
  function noise(x, y){
    var xi = Math.floor(x), yi = Math.floor(y), xf = x-xi, yf = y-yi;
    var u = xf*xf*(3-2*xf), v = yf*yf*(3-2*yf);
    var a = hash(xi,yi), b = hash(xi+1,yi), c = hash(xi,yi+1), d = hash(xi+1,yi+1);
    return a + (b-a)*u + (c-a)*v + (a-b-c+d)*u*v;
  }
  function clamp(v){ return v < 0 ? 0 : v > 1 ? 1 : v; }
  function smooth(a, b, v){ var t = clamp((v-a)/(b-a)); return t*t*(3-2*t); }
  function mix(a, b, t){ return a + (b-a)*t; }

  function setup(){
    VW = box.clientWidth; VH = box.clientHeight;
    var dpr = Math.min(window.devicePixelRatio || 1, 2);
    CW = Math.round(5*dpr); CH = Math.round(7.5*dpr);
    cols = Math.ceil(VW*dpr / CW); rows = Math.ceil(VH*dpr / CH);
    W = cols*CW; H = rows*CH;
    cv.width = W; cv.height = H;
    g = cv.getContext("2d"); img = g.createImageData(W, H); px = new Uint32Array(img.data.buffer);

    var c = document.createElement("canvas"); c.width = CW; c.height = CH;
    var x = c.getContext("2d", { willReadFrequently:true });
    x.font = "bold " + Math.round(CH*1.02) + "px Menlo,Consolas,monospace";
    x.textAlign = "center"; x.textBaseline = "middle"; x.fillStyle = "#fff";
    masks = CHARS.split("").map(function(ch){
      x.clearRect(0,0,CW,CH); x.fillText(ch, CW/2, CH/2 + 1);
      var d = x.getImageData(0,0,CW,CH).data, m = new Uint8Array(CW*CH);
      for (var p = 0; p < CW*CH; p++) m[p] = d[p*4+3];
      return m;
    });
    rnd = new Float32Array(cols*rows);
    for (var i = 0; i < rnd.length; i++) rnd[i] = Math.random();
  }

  // "fy." harflerinin kapladığı hücreler ve kenardan içeri sönme sırası
  function buildMask(){
    var c = document.createElement("canvas"); c.width = cols*5; c.height = Math.round(rows*7.5);
    var x = c.getContext("2d", { willReadFrequently:true });
    var size = 200, font = function(s){ return "700 " + s + "px Fraunces,Georgia,serif"; };
    x.font = font(size);
    size = size * Math.min(c.width*0.84 / x.measureText("fy.").width, c.height*0.4/size);
    x.font = font(size); x.textAlign = "center"; x.textBaseline = "alphabetic";
    var mt = x.measureText("fy."), asc = mt.actualBoundingBoxAscent || size*.75, dsc = mt.actualBoundingBoxDescent || size*.22;
    var base = c.height/2 + (asc - dsc)/2;
    x.fillStyle = x.strokeStyle = "#fff"; x.lineJoin = "round"; x.lineWidth = size*0.028;
    x.fillText("fy.", c.width/2, base); x.strokeText("fy.", c.width/2, base);
    var d = x.getImageData(0,0,c.width,c.height).data;
    keep = new Float32Array(cols*rows); order = new Float32Array(cols*rows);
    for (var j = 0; j < rows; j++) for (var i = 0; i < cols; i++){
      var sum = 0;
      for (var s = 0; s < 4; s++){
        var sx = Math.min(c.width-1, Math.floor((i + (s%2 ? .72 : .28))*5));
        var sy = Math.min(c.height-1, Math.floor((j + (s>1 ? .72 : .28))*7.5));
        sum += d[(sy*c.width+sx)*4+3];
      }
      var k = j*cols+i;
      keep[k] = sum/1020;
      var edge = Math.min(Math.min(i, cols-1-i)/(cols/2), Math.min(j, rows-1-j)/(rows/2));
      order[k] = edge*0.82 + rnd[k]*0.18;   // 0: kenar, 1: orta
    }
    // harfler küçükken de göz seçilebilsin diye gözü yazıya sığdır
    var cy = (base - asc + base + dsc)/2 / c.height * VH;
    fit = { cy: cy, scale: VW*0.47 };
  }

  var col = [0,0,0];
  // (x,y): göz genişliğinin yarısı = 1 birim
  function eye(x, y, t, open, gx, gy, pup){
    var ax = Math.min(1, Math.abs(x/1.08)), arch = Math.pow(1 - ax*ax, 0.85);
    var up = -0.56*arch*open + 0.04*x, low = 0.40*arch*open + 0.05*x + 0.03;
    var r, gg, b, n = noise(x*7+3, y*7);
    if (Math.abs(x) < 1.08 && y > up && y < low){
      var dx = x-gx, dy = y-gy, d = Math.sqrt(dx*dx+dy*dy), R = 0.47;
      if (d < R){
        var a = Math.atan2(dy, dx), q = d/R;
        var fib = noise(a*11 + noise(q*3, a*2)*2, q*3.2)*0.65 + noise(a*29, q*7 - t*.15)*0.35;
        var warm = 1 - smooth(.35, .95, q);
        var li = (0.34 + fib*0.95) * (0.75 + warm*0.55);
        r = 205*li; gg = mix(96, 150, warm*fib)*li; b = mix(40, 52, fib)*li;
        var rim = smooth(.80, 1, q); r *= 1-rim*.75; gg *= 1-rim*.75; b *= 1-rim*.7;
        var p = smooth(pup-.022, pup+.022, d + (noise(a*17, 0)-.5)*.02);
        r = mix(6, r, p); gg = mix(5, gg, p); b = mix(6, b, p);
      } else {
        var sh = 1 - 0.62*smooth(.45, 1.08, Math.abs(x));
        var vein = noise(x*9, y*22) > .72 ? .82 : 1;
        r = (178 + n*40)*sh; gg = (176 + n*38)*sh*vein; b = (180 + n*36)*sh*vein;
        var ring = smooth(R, R+.07, d); r *= .35+.65*ring; gg *= .35+.65*ring; b *= .35+.65*ring;
      }
      var lid = 0.3 + 0.7*smooth(0, .2, y-up);         // üst kapağın gölgesi
      r *= lid; gg *= lid; b *= lid;
      var wet = smooth(.05, 0, low-y); r += 60*wet; gg += 36*wet; b += 30*wet;
      var h1 = Math.hypot(x-gx+.15, (y-gy+.14)*1.2), h2 = Math.hypot(x-gx-.17, y-gy-.13);
      var hl = smooth(.085, .03, h1) + smooth(.04, .012, h2)*.7;
      if (hl > 0){ r = mix(r, 255, clamp(hl)); gg = mix(gg, 250, clamp(hl)); b = mix(b, 242, clamp(hl)); }
    } else {
      var far = smooth(.35, 1.9, Math.hypot(x*.72, y*.9));
      var tone = (0.52 + n*0.28 + noise(x*2.2, y*2.2)*0.3) * (1 - far*0.72);
      r = 176*tone; gg = 98*tone; b = 66*tone;
      var crease = Math.abs(y - (-0.78*Math.pow(1-ax*ax*.75, .9) - .03));
      if (Math.abs(x) < 1.15){ var cr = 1 - .6*smooth(.1, 0, crease); r *= cr; gg *= cr; b *= cr; }
      var brow = Math.abs(y + 1.14 - .2*x*x + .08*x);
      if (brow < .17 && Math.abs(x) < 1.35){
        var hair = smooth(.17, .02, brow) * (noise(x*24 + y*30, y*9) > .38 ? 1 : .35);
        r = mix(r, 34, hair); gg = mix(gg, 20, hair); b = mix(b, 16, hair);
      }
      if (Math.abs(x) < 1.15){
        var du = up - y, dl = y - low, lash = 0;
        // kirpikler: dışa doğru kıvrılan ince teller
        if (du >= -.01 && du < .25*(.45+arch*.55)) lash = noise((x - du*x*1.1)*27, 1.7) > .52 || du < .055 ? 1 - du*2.6 : 0;
        if (dl >= -.01 && dl < .11) lash = Math.max(lash, noise((x + dl*x)*31, 9.2) > .6 || dl < .025 ? .75 - dl*4 : 0);
        if (lash > 0){ r = mix(r, 14, clamp(lash)); gg = mix(gg, 9, clamp(lash)); b = mix(b, 9, clamp(lash)); }
      }
    }
    col[0] = r; col[1] = gg; col[2] = b;
  }

  function frame(t){
    if (t > T_SHRINK - .2 && !keep) buildMask();
    var s = keep ? smooth(T_SHRINK, T_SHRINK + D_SHRINK, t) : 0;
    var open = smooth(.15, 1.25, t);
    var blink = Math.abs(t - 2.9); if (blink < .16) open *= blink/.16;
    var blink2 = Math.abs(t - 6.6); if (blink2 < .14) open *= .15 + .85*blink2/.14;
    var gx = .13*smooth(1.3,1.6,t) - .24*smooth(2.2,2.5,t) + .11*smooth(3.4,3.8,t) + .07*smooth(5.6,5.9,t) - .07*smooth(6.9,7.2,t);
    var gy = -.02 - .04*smooth(2.2,2.5,t) + .04*smooth(3.4,3.8,t);
    var pup = .185 - .035*smooth(.6,2.2,t) + .05*smooth(4.6,6.6,t) + .006*Math.sin(t*5);
    var scale = VW*0.56 * (1 + .12*smooth(0, T_SHRINK, t)), cy = VH*0.5;
    if (fit){ scale = mix(scale, fit.scale, s); cy = mix(cy, fit.cy, s); }
    var tick = Math.floor(t*9), gain = 1 + .5*s;
    var bg = (255<<24 | BG[2]<<16 | BG[1]<<8 | BG[0]) >>> 0;
    px.fill(bg);

    for (var j = 0; j < rows; j++){
      var y = ((j+.5)/rows*VH - cy) / scale;
      for (var i = 0; i < cols; i++){
        var k = j*cols+i, alpha = 1;
        if (s > 0){
          // kenardan içeri doğru: harf dışındaki karakterler sırayla söner
          var gone = smooth(order[k]*.8, order[k]*.8 + .2, s);
          alpha = mix(1 - gone, 1, keep[k]);
          if (alpha < .06) continue;
        }
        var x = ((i+.5)/cols*VW - VW/2) / scale;
        eye(x, y, t, open, gx, gy, pup);
        var inLetter = s ? s*keep[k] : 0;
        var r = col[0]*gain + 46*inLetter, gr = col[1]*gain + 30*inLetter, b = col[2]*gain + 24*inLetter;
        var lum = clamp((r*.3 + gr*.55 + b*.15)/215);
        var set = SETS[Math.round(lum*(SETS.length-1))];
        if (inLetter > .5 && set === " ") set = SETS[3];
        var pick = rnd[k] + (rnd[(k+7)%rnd.length] > .9 ? tick*.37 : 0);
        var ch = set.charAt(Math.floor(pick*set.length) % set.length);
        var m = masks[CHARS.indexOf(ch)];
        // harflerin parlaklığı + karakter arkasında hafif renk (netlik için)
        var fr = Math.min(255, r*1.22 + 6), fg = Math.min(255, gr*1.22 + 6), fb = Math.min(255, b*1.22 + 7);
        var u = .2 + .16*inLetter;
        var br = BG[0] + (r-BG[0])*u, bgc = BG[1] + (gr-BG[1])*u, bb = BG[2] + (b-BG[2])*u;
        var o = j*CH*W + i*CW;
        for (var yy = 0; yy < CH; yy++){
          for (var xx = 0; xx < CW; xx++){
            var a = m[yy*CW+xx]/255;
            var R = br + (fr-br)*a, G = bgc + (fg-bgc)*a, B = bb + (fb-bb)*a;
            if (alpha < 1){ R = BG[0]+(R-BG[0])*alpha; G = BG[1]+(G-BG[1])*alpha; B = BG[2]+(B-BG[2])*alpha; }
            px[o + yy*W + xx] = (255<<24 | B<<16 | G<<8 | R) >>> 0;
          }
        }
      }
    }
    g.putImageData(img, 0, 0);
  }

  function finish(shown){
    if (over) return; over = true;
    cancelAnimationFrame(raf); clearTimeout(guard);
    box.style.opacity = "0"; done(!!shown);
    setTimeout(function(){ box.remove(); }, 480);
  }
  function loop(now){
    if (over) return;
    try{
      if (start === null) start = now;
      var t = (now - start)/1000;
      frame(t);
      if (t >= T_END){ finish(true); return; }
    }catch(e){ if (window.console) console.error(e); finish(false); return; }
    raf = requestAnimationFrame(loop);
  }

  box.addEventListener("click", function(){ finish(false); });
  document.body.appendChild(box);
  var guard = setTimeout(function(){ finish(false); }, 14000);
  try{
    setup();
    if (document.fonts && document.fonts.load) document.fonts.load("700 100px Fraunces").catch(function(){});
    raf = requestAnimationFrame(loop);
  }catch(e){ finish(false); }
})();
