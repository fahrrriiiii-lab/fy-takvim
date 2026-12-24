/* Cam butonlar: temanın renklerinde, ağır akan duvar kağıdı yalnızca butonların İÇİNDE
   görünür ve cam mercek gibi bükülür. Ekranın arkasına hiçbir şey çizilmez.
   Tek bir gizli WebGL tuvali çizer, her butonun kendi küçük tuvaline kopyalar.
   WebGL yoksa butonlar CSS camı olarak kalır. */
(function(){
  var SEL = ".btn,.gate-submit,.gate-games,.gate-theme,.gate-btn,.back,.cal-nav-btn,.cal-grid-back,.pc-btn,.pc-back-btn,.sheet-close,.icon-btn,.yg-btn";
  var src = document.createElement("canvas");
  var gl = src.getContext("webgl", { antialias:false, alpha:true, premultipliedAlpha:true });
  if (!gl) return;
  var VS = "attribute vec2 a;void main(){gl_Position=vec4(a,0.,1.);}";
  var FS = [
    "precision highp float;",
    "uniform vec2 size,at;uniform float t,dpr,lit,rad,vh;uniform vec3 base,c1;",
    "float wall(vec2 p){",
    "  vec2 q=p/dpr/120.;",
    "  q+=.55*vec2(sin(q.y*1.7+t*.45),cos(q.x*1.4-t*.37));",
    "  q+=.30*vec2(sin(q.y*3.1-t*.29),cos(q.x*2.7+t*.41));",
    "  return pow(.5+.5*sin((q.x+q.y)*4.2),3.);",
    "}",
    "vec3 paint(vec2 p){",
    "  vec3 tint=mix(c1, vec3(1.), .25*wall(p));",
    "  return mix(base, tint, .20+wall(p)*.55);",
    "}",
    "float box(vec2 p,vec2 h){vec2 d=abs(p)-h+rad;return length(max(d,0.))+min(max(d.x,d.y),0.)-rad;}",
    "void main(){",
    "  vec2 h=size*.5;",
    "  vec2 o=vec2(gl_FragCoord.x,vh-gl_FragCoord.y)-h;",
    "  float d=box(o,h);",
    "  vec2 e=vec2(1.,0.);",
    "  vec2 n=normalize(vec2(box(o+e.xy,h)-box(o-e.xy,h), box(o+e.yx,h)-box(o-e.yx,h))+1e-5);",
    "  float k=clamp(1.+d/(h.y*.9),0.,1.);",
    "  vec3 col=paint(at+o*.86-n*k*k*k*h.y*1.5);",
    "  float l=dot(n,normalize(vec2(-.6,-.8)));",
    "  col+=smoothstep(-2.*dpr,0.,d)*(.08+.45*pow(abs(l),3.));",
    "  col+=k*k*.05;",
    "  float alpha=clamp(.5-d,0.,1.);",
    "  gl_FragColor=vec4(col*alpha,alpha);",
    "}"
  ].join("\n");
  function sh(type, code){ var s = gl.createShader(type); gl.shaderSource(s, code); gl.compileShader(s); return s; }
  var pr = gl.createProgram();
  gl.attachShader(pr, sh(gl.VERTEX_SHADER, VS));
  gl.attachShader(pr, sh(gl.FRAGMENT_SHADER, FS));
  gl.linkProgram(pr);
  if (!gl.getProgramParameter(pr, gl.LINK_STATUS)) return;
  gl.useProgram(pr);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1,-1, 3,-1, -1,3]), gl.STATIC_DRAW);
  var a = gl.getAttribLocation(pr, "a");
  gl.enableVertexAttribArray(a);
  gl.vertexAttribPointer(a, 2, gl.FLOAT, false, 0, 0);
  var U = {};
  ["size","at","t","dpr","lit","rad","vh","base","c1"].forEach(function(n){ U[n] = gl.getUniformLocation(pr, n); });

  var style = document.createElement("style");
  style.textContent = "canvas.lg-wall{position:absolute;left:0;top:0;width:100%;height:100%;z-index:-1;pointer-events:none;border-radius:inherit;margin:0}" +
    "html body .has-lg.has-lg{isolation:isolate;background:transparent;-webkit-backdrop-filter:none;backdrop-filter:none;text-shadow:0 1px 3px rgba(0,0,0,.55)}";
  document.head.appendChild(style);

  var still = window.matchMedia && window.matchMedia("(prefers-reduced-motion:reduce)").matches;
  var base = [0,0,0], lit = 0, checked = -1000, last = -1000;
  var c1 = [.89,.51,.36];   // temanın ana rengi
  function hex(v, old){
    v = v.trim().replace("#", "");
    if (v.length === 3) v = v.replace(/./g, "$&$&");
    return /^[0-9a-f]{6}$/i.test(v) ? [0,2,4].map(function(i){ return parseInt(v.substr(i,2),16)/255; }) : old;
  }
  function readColor(){
    var root = getComputedStyle(document.documentElement);
    c1 = hex(root.getPropertyValue("--accent"), c1);
    var m = (getComputedStyle(document.body).backgroundColor.match(/[\d.]+/g) || [9,9,11]).map(Number);
    base = [m[0]/255, m[1]/255, m[2]/255];
    lit = (base[0]+base[1]+base[2])/3 > .5 ? 1 : 0;
  }
  function draw(now){
    requestAnimationFrame(draw);
    if (now - last < 48 || document.hidden) return;   // ~20 kare yeter
    // kartlar sürüklenirken ya da büyürken çizme, takılmasın
    var stage = document.querySelector(".cal-stage");
    if (stage && /\b(dragging|sliding|zooming)\b/.test(stage.className)) return;
    if (document.querySelector(".cal-grid-view.pinching, .cal-grid-view.zoom-away, .cal-stage.zoom-wait")) return;
    last = now;
    if (now - checked > 150){ checked = now; readColor(); }
    var dpr = Math.min(2, window.devicePixelRatio || 1);
    var list = document.querySelectorAll(SEL);
    for (var i = 0; i < list.length; i++){
      var b = list[i], w = b.offsetWidth, h = b.offsetHeight;
      if (!w || !h) continue;
      var r = b.getBoundingClientRect();
      if (r.right < 0 || r.left > innerWidth || r.bottom < 0 || r.top > innerHeight) continue;
      var cv = b.lgCanvas;
      if (!cv || cv.parentNode !== b){      // yazısı değişen buton tuvalini yeniden alır
        cv = b.lgCanvas = document.createElement("canvas");
        cv.className = "lg-wall"; cv.setAttribute("aria-hidden", "true");
        if (getComputedStyle(b).position === "static") b.style.position = "relative";
        b.appendChild(cv);
        b.classList.add("has-lg");
      }
      var W = Math.round(w*dpr), H = Math.round(h*dpr);
      if (cv.width !== W || cv.height !== H){ cv.width = W; cv.height = H; }
      if (src.width < W || src.height < H){ src.width = Math.max(src.width, W); src.height = Math.max(src.height, H); }
      var rad = parseFloat(getComputedStyle(b).borderTopLeftRadius) || 0;
      gl.viewport(0, src.height - H, W, H);
      gl.uniform2f(U.size, W, H);
      gl.uniform2f(U.at, (r.left + r.width/2)*dpr, (r.top + r.height/2)*dpr);
      gl.uniform1f(U.t, still ? 0 : now/1000);
      gl.uniform1f(U.dpr, dpr);
      gl.uniform1f(U.lit, lit);
      gl.uniform1f(U.rad, Math.min(rad*dpr, W/2, H/2));
      gl.uniform1f(U.vh, src.height);
      gl.uniform3f(U.base, base[0], base[1], base[2]);
      gl.uniform3f(U.c1, c1[0], c1[1], c1[2]);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      var x = cv.getContext("2d");
      x.clearRect(0, 0, W, H);
      x.drawImage(src, 0, 0, W, H, 0, 0, W, H);
    }
  }
  requestAnimationFrame(draw);
})();
