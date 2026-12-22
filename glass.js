/* Giriş ekranı: renksiz, ağır akan duvar kağıdı yalnızca butonların arkasında
   görünür ve camda gerçekten bükülür (cam mercek). WebGL yoksa CSS cam kalır. */
(function(){
  var screen = document.getElementById("passwordScreen");
  if (!screen) return;
  var cv = document.createElement("canvas");
  cv.id = "glassWall"; cv.setAttribute("aria-hidden", "true");
  var gl = cv.getContext("webgl", { antialias:false, alpha:false });
  if (!gl) return;
  var VS = "attribute vec2 a;void main(){gl_Position=vec4(a,0.,1.);}";
  var FS = [
    "precision highp float;",
    "uniform vec2 res;uniform float t,dpr,lit;uniform vec3 base;uniform vec4 r[3];",
    "float wall(vec2 p){",
    "  vec2 q=p/dpr/170.;",
    "  q+=.55*vec2(sin(q.y*1.7+t*.21),cos(q.x*1.4-t*.17));",
    "  q+=.30*vec2(sin(q.y*3.1-t*.13),cos(q.x*2.7+t*.19));",
    "  float w=sin((q.x+q.y)*4.2);",
    "  return pow(.5+.5*w,3.);",
    "}",
    "vec3 paint(vec2 p){",
    "  float v=wall(p);",
    "  vec2 c=(p-res*vec2(.5,.62))/res.y;",
    "  float near=exp(-dot(c,c)*7.);",
    "  return mix(base, vec3(lit>.5?0.:1.), .03+v*(.10+.22*near));",
    "}",
    "float box(vec2 p,vec2 h){vec2 d=abs(p)-h+h.y;return length(max(d,0.))+min(max(d.x,d.y),0.)-h.y;}",
    "void main(){",
    "  vec2 p=vec2(gl_FragCoord.x,res.y-gl_FragCoord.y);",
    "  vec3 col=base;",
    "  for(int i=0;i<3;i++){",
    "    vec2 h=r[i].zw; if(h.x<1.) continue;",
    "    vec2 o=p-r[i].xy; float d=box(o,h);",
    "    if(d>0.){ col*=1.-.30*exp(-d/(7.*dpr)); continue; }",
    "    vec2 e=vec2(1.,0.);",
    "    vec2 n=normalize(vec2(box(o+e.xy,h)-box(o-e.xy,h), box(o+e.yx,h)-box(o-e.yx,h))+1e-5);",
    "    float k=clamp(1.+d/(h.y*.9),0.,1.);",
    "    vec2 s=r[i].xy+o*.86-n*k*k*k*h.y*1.5;",
    "    col=paint(s)*1.12+.025;",
    "    float l=dot(n,normalize(vec2(-.6,-.8)));",
    "    float rim=smoothstep(-2.2*dpr,0.,d);",
    "    col+=rim*(.10+.55*pow(abs(l),3.));",
    "    col+=k*k*.07;",
    "  }",
    "  gl_FragColor=vec4(col,1.);",
    "}"
  ].join("\n");
  function sh(type, src){ var s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); return s; }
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
  ["res","t","dpr","lit","base","r"].forEach(function(n){ U[n] = gl.getUniformLocation(pr, n); });

  screen.insertBefore(cv, screen.firstChild);
  screen.classList.add("has-wall");
  var btns = [".gate-submit", ".gate-games", ".gate-theme"].map(function(s){ return screen.querySelector(s); });
  var rects = new Float32Array(12), still = window.matchMedia && window.matchMedia("(prefers-reduced-motion:reduce)").matches;
  var base = [0,0,0], lit = 0, checked = -1000, last = -1000;

  function readColor(){
    var m = (getComputedStyle(document.body).backgroundColor.match(/[\d.]+/g) || [9,9,11]).map(Number);
    base = [m[0]/255, m[1]/255, m[2]/255];
    lit = (base[0]+base[1]+base[2])/3 > .5 ? 1 : 0;
  }
  function draw(now){
    requestAnimationFrame(draw);
    if (now - last < 32 || !screen.offsetWidth) return;
    last = now;
    if (now - checked > 400){ checked = now; readColor(); }
    var dpr = Math.min(2, window.devicePixelRatio || 1);
    var box = cv.getBoundingClientRect();
    var W = Math.round(box.width*dpr), H = Math.round(box.height*dpr);
    if (cv.width !== W || cv.height !== H){ cv.width = W; cv.height = H; gl.viewport(0,0,W,H); }
    btns.forEach(function(b, i){
      var q = b ? b.getBoundingClientRect() : { left:0, top:0, width:0, height:0 };
      rects.set([(q.left - box.left + q.width/2)*dpr, (q.top - box.top + q.height/2)*dpr, q.width*dpr/2, q.height*dpr/2], i*4);
    });
    gl.uniform2f(U.res, W, H);
    gl.uniform1f(U.t, still ? 0 : now/1000);
    gl.uniform1f(U.dpr, dpr);
    gl.uniform1f(U.lit, lit);
    gl.uniform3f(U.base, base[0], base[1], base[2]);
    gl.uniform4fv(U.r, rects);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
  requestAnimationFrame(draw);
})();
