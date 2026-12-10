/* ==========================================================================
   fx3d.js — 3D layer for the portfolio
   - WebGL scene (Three.js): morphing orb behind the hero photo, particle
     galaxy, floating geometric shapes, scroll + mouse driven camera
   - Interactive 3D skills globe (pure DOM / CSS 3D)
   - Depth tilt with glare on cards, magnetic buttons, cursor glow
   Falls back gracefully: without WebGL the original 2D canvas keeps running,
   and with "prefers-reduced-motion" animations are toned down.
   ========================================================================== */
import * as THREE from 'three';

const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const finePointer = window.matchMedia('(hover: hover) and (pointer: fine)').matches;
const isSmall = window.innerWidth < 768;
const ACCENT = new THREE.Color('#e8a87c');

/* Shared pointer state (normalized -1..1) */
const pointer = { x: 0, y: 0, sx: 0, sy: 0 };
window.addEventListener('pointermove', (e) => {
  pointer.x = (e.clientX / window.innerWidth) * 2 - 1;
  pointer.y = -((e.clientY / window.innerHeight) * 2 - 1);
}, { passive: true });

/* ------------------------------------------------------------------------ */
/* 1. WebGL scene                                                           */
/* ------------------------------------------------------------------------ */
function initScene() {
  const canvas = document.createElement('canvas');
  canvas.id = 'webgl-bg';
  canvas.setAttribute('aria-hidden', 'true');

  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({ canvas, antialias: !isSmall, alpha: true, powerPreference: 'high-performance' });
  } catch (err) {
    return false; // no WebGL: keep the 2D constellation
  }
  document.body.prepend(canvas);
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, isSmall ? 1.5 : 1.75));
  // keep CSS size at 100vw/100vh (updateStyle=false) so the canvas can never widen the page
  renderer.setSize(window.innerWidth, window.innerHeight, false);
  renderer.setClearColor(0x000000, 0);

  const scene = new THREE.Scene();
  scene.fog = new THREE.FogExp2(0x090a0d, 0.035);
  const camera = new THREE.PerspectiveCamera(50, window.innerWidth / window.innerHeight, 0.1, 200);
  camera.position.set(0, 0, 10);

  /* Lights for the floating shapes */
  scene.add(new THREE.AmbientLight(0xffffff, 0.35));
  const keyLight = new THREE.PointLight(ACCENT, 60, 40);
  keyLight.position.set(4, 3, 6);
  scene.add(keyLight);
  const rim = new THREE.DirectionalLight(0x8fa8ff, 0.6);
  rim.position.set(-5, -2, 3);
  scene.add(rim);

  /* ---- 1a. Morphing orb (noise displaced sphere with fresnel glow) ---- */
  const noiseGLSL = /* glsl */`
    vec3 mod289(vec3 x){return x-floor(x*(1.0/289.0))*289.0;}
    vec4 mod289(vec4 x){return x-floor(x*(1.0/289.0))*289.0;}
    vec4 permute(vec4 x){return mod289(((x*34.0)+1.0)*x);}
    vec4 taylorInvSqrt(vec4 r){return 1.79284291400159-0.85373472095314*r;}
    float snoise(vec3 v){
      const vec2 C=vec2(1.0/6.0,1.0/3.0); const vec4 D=vec4(0.0,0.5,1.0,2.0);
      vec3 i=floor(v+dot(v,C.yyy)); vec3 x0=v-i+dot(i,C.xxx);
      vec3 g=step(x0.yzx,x0.xyz); vec3 l=1.0-g; vec3 i1=min(g.xyz,l.zxy); vec3 i2=max(g.xyz,l.zxy);
      vec3 x1=x0-i1+C.xxx; vec3 x2=x0-i2+C.yyy; vec3 x3=x0-D.yyy;
      i=mod289(i);
      vec4 p=permute(permute(permute(i.z+vec4(0.0,i1.z,i2.z,1.0))+i.y+vec4(0.0,i1.y,i2.y,1.0))+i.x+vec4(0.0,i1.x,i2.x,1.0));
      float n_=0.142857142857; vec3 ns=n_*D.wyz-D.xzx;
      vec4 j=p-49.0*floor(p*ns.z*ns.z); vec4 x_=floor(j*ns.z); vec4 y_=floor(j-7.0*x_);
      vec4 x=x_*ns.x+ns.yyyy; vec4 y=y_*ns.x+ns.yyyy; vec4 h=1.0-abs(x)-abs(y);
      vec4 b0=vec4(x.xy,y.xy); vec4 b1=vec4(x.zw,y.zw);
      vec4 s0=floor(b0)*2.0+1.0; vec4 s1=floor(b1)*2.0+1.0; vec4 sh=-step(h,vec4(0.0));
      vec4 a0=b0.xzyw+s0.xzyw*sh.xxyy; vec4 a1=b1.xzyw+s1.xzyw*sh.zzww;
      vec3 p0=vec3(a0.xy,h.x); vec3 p1=vec3(a0.zw,h.y); vec3 p2=vec3(a1.xy,h.z); vec3 p3=vec3(a1.zw,h.w);
      vec4 norm=taylorInvSqrt(vec4(dot(p0,p0),dot(p1,p1),dot(p2,p2),dot(p3,p3)));
      p0*=norm.x; p1*=norm.y; p2*=norm.z; p3*=norm.w;
      vec4 m=max(0.6-vec4(dot(x0,x0),dot(x1,x1),dot(x2,x2),dot(x3,x3)),0.0); m=m*m;
      return 42.0*dot(m*m,vec4(dot(p0,x0),dot(p1,x1),dot(p2,x2),dot(p3,x3)));
    }`;

  const orbUniforms = {
    uTime: { value: 0 },
    uColor: { value: ACCENT.clone() },
    uDeep: { value: new THREE.Color('#1a1210') },
    uIntensity: { value: 0.16 },
  };
  const orbMat = new THREE.ShaderMaterial({
    uniforms: orbUniforms,
    transparent: true,
    vertexShader: /* glsl */`
      uniform float uTime; uniform float uIntensity;
      varying vec3 vNormal; varying vec3 vView; varying float vNoise;
      ${noiseGLSL}
      void main(){
        float n = snoise(normal * 1.6 + vec3(uTime * 0.25));
        n += 0.5 * snoise(normal * 3.2 - vec3(uTime * 0.18));
        vNoise = n;
        vec3 pos = position + normal * n * uIntensity;
        vec4 mv = modelViewMatrix * vec4(pos, 1.0);
        vView = normalize(-mv.xyz);
        vNormal = normalize(normalMatrix * normal);
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */`
      uniform vec3 uColor; uniform vec3 uDeep;
      varying vec3 vNormal; varying vec3 vView; varying float vNoise;
      void main(){
        float fres = pow(1.0 - max(dot(normalize(vNormal), normalize(vView)), 0.0), 2.2);
        vec3 col = mix(uDeep, uColor, smoothstep(-0.4, 1.2, vNoise) * 0.22);
        col += uColor * fres * 0.9;
        float alpha = 0.18 + fres * 0.7;
        gl_FragColor = vec4(col, alpha);
      }`,
  });

  const orbGroup = new THREE.Group();
  const orb = new THREE.Mesh(new THREE.IcosahedronGeometry(1, isSmall ? 32 : 64), orbMat);
  orbGroup.add(orb);

  const shell = new THREE.LineSegments(
    new THREE.WireframeGeometry(new THREE.IcosahedronGeometry(1.32, 1)),
    new THREE.LineBasicMaterial({ color: ACCENT, transparent: true, opacity: 0.14 })
  );
  orbGroup.add(shell);

  const rings = [];
  [[1.5, 0.005, 1.25, 0.3], [1.68, 0.004, -0.7, 1.1]].forEach(([r, t, rx, ry]) => {
    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(r, t, 8, 160),
      new THREE.MeshBasicMaterial({ color: ACCENT, transparent: true, opacity: 0.4 })
    );
    ring.rotation.set(rx, ry, 0);
    // small satellite on each ring
    const sat = new THREE.Mesh(new THREE.SphereGeometry(0.035, 16, 16), new THREE.MeshBasicMaterial({ color: 0xffffff }));
    sat.position.x = r;
    ring.add(sat);
    rings.push(ring);
    orbGroup.add(ring);
  });
  orbGroup.renderOrder = -1;
  scene.add(orbGroup);

  /* ---- 1b. Particle galaxy ---- */
  const starCount = isSmall ? 2200 : 5500;
  const starGeo = new THREE.BufferGeometry();
  const pos = new Float32Array(starCount * 3);
  const col = new Float32Array(starCount * 3);
  const palette = [ACCENT, new THREE.Color('#ffffff'), new THREE.Color('#f6cfa9'), new THREE.Color('#8fa8ff')];
  const branches = 4;
  for (let i = 0; i < starCount; i++) {
    const radius = Math.pow(Math.random(), 1.6) * 22 + 1;
    const branch = ((i % branches) / branches) * Math.PI * 2;
    const spin = radius * 0.28;
    const spread = () => Math.pow(Math.random(), 3) * (Math.random() < 0.5 ? 1 : -1) * 2.2;
    pos[i * 3] = Math.cos(branch + spin) * radius + spread();
    pos[i * 3 + 1] = spread() * 0.7;
    pos[i * 3 + 2] = Math.sin(branch + spin) * radius + spread();
    const c = palette[Math.random() < 0.55 ? 0 : Math.floor(Math.random() * palette.length)];
    col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b;
  }
  starGeo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  starGeo.setAttribute('color', new THREE.BufferAttribute(col, 3));

  // soft round sprite generated on a canvas (no external texture needed)
  const sprite = (() => {
    const c = document.createElement('canvas');
    c.width = c.height = 64;
    const g = c.getContext('2d');
    const grd = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    grd.addColorStop(0, 'rgba(255,255,255,1)');
    grd.addColorStop(0.25, 'rgba(255,255,255,0.6)');
    grd.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = grd;
    g.fillRect(0, 0, 64, 64);
    return new THREE.CanvasTexture(c);
  })();

  const galaxy = new THREE.Points(starGeo, new THREE.PointsMaterial({
    size: 0.09, map: sprite, vertexColors: true, transparent: true, opacity: 0.85,
    depthWrite: false, blending: THREE.AdditiveBlending, sizeAttenuation: true,
  }));
  galaxy.position.set(0, -4, -18);
  galaxy.rotation.x = 0.55;
  scene.add(galaxy);

  /* ---- 1c. Floating shapes spread along the page ---- */
  const shapes = [];
  const geoms = [
    new THREE.OctahedronGeometry(0.5),
    new THREE.TorusGeometry(0.42, 0.14, 16, 48),
    new THREE.TetrahedronGeometry(0.55),
    new THREE.IcosahedronGeometry(0.48, 0),
    new THREE.TorusKnotGeometry(0.35, 0.11, 96, 12),
    new THREE.BoxGeometry(0.6, 0.6, 0.6),
  ];
  const solidMat = new THREE.MeshStandardMaterial({ color: 0x1b1d24, metalness: 0.85, roughness: 0.25, emissive: ACCENT, emissiveIntensity: 0.06 });
  const wireMat = new THREE.MeshBasicMaterial({ color: ACCENT, wireframe: true, transparent: true, opacity: 0.35 });
  const shapeCount = isSmall ? 10 : 18;
  const WORLD_PER_PX = 0.012; // how far the camera travels per scrolled pixel
  for (let i = 0; i < shapeCount; i++) {
    const m = new THREE.Mesh(geoms[i % geoms.length], i % 3 === 0 ? wireMat : solidMat);
    const side = i % 2 === 0 ? 1 : -1;
    m.userData = {
      baseX: side * (4.2 + Math.random() * 3.5),
      baseY: -(i / shapeCount) * 70 + (Math.random() - 0.5) * 3,
      z: -2 - Math.random() * 6,
      speed: 0.2 + Math.random() * 0.5,
      phase: Math.random() * Math.PI * 2,
    };
    m.scale.setScalar(0.7 + Math.random() * 0.8);
    m.position.set(m.userData.baseX, m.userData.baseY, m.userData.z);
    shapes.push(m);
    scene.add(m);
  }

  /* ---- Anchor the orb behind the hero photo ---- */
  const heroPhoto = document.querySelector('.hero-image-wrap');
  const tmp = new THREE.Vector3();
  function placeOrb() {
    if (!heroPhoto) { orbGroup.position.set(3, 0, 0); return; }
    const r = heroPhoto.getBoundingClientRect();
    const cx = ((r.left + r.width / 2) / window.innerWidth) * 2 - 1;
    const cy = -(((r.top + r.height / 2) / window.innerHeight) * 2 - 1);
    // unproject onto the z = 0 plane
    tmp.set(cx, cy, 0.5).unproject(camera).sub(camera.position).normalize();
    const dist = -camera.position.z / tmp.z;
    orbGroup.position.copy(camera.position).add(tmp.multiplyScalar(dist));
    // size: world height visible at z=0 → match ~1.25x the photo radius
    const worldH = 2 * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * camera.position.z;
    const photoRadiusWorld = (r.height / 2 / window.innerHeight) * worldH;
    orbGroup.scale.setScalar(Math.max(photoRadiusWorld * 1.18, 0.6));
    orbGroup.visible = r.bottom > -200; // skip drawing once far above the viewport
  }

  /* ---- Resize ---- */
  window.addEventListener('resize', () => {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight, false);
  });

  /* ---- Loop ---- */
  const clock = new THREE.Clock();
  let running = true;
  document.addEventListener('visibilitychange', () => {
    running = !document.hidden;
    if (running) { clock.getDelta(); requestAnimationFrame(tick); }
  });

  function tick() {
    if (!running) return;
    const dt = Math.min(clock.getDelta(), 0.05);
    const t = clock.elapsedTime;
    const speed = reduceMotion ? 0.15 : 1;

    pointer.sx += (pointer.x - pointer.sx) * 0.05;
    pointer.sy += (pointer.y - pointer.sy) * 0.05;

    // camera travels down with the page and leans toward the pointer
    const scrollY = window.scrollY;
    camera.position.x = pointer.sx * 0.6;
    camera.position.y = -scrollY * WORLD_PER_PX * 0.35 + pointer.sy * 0.4;
    camera.lookAt(0, camera.position.y - pointer.sy * 0.2, 0);

    orbUniforms.uTime.value = t * speed;
    orb.rotation.y += dt * 0.15 * speed;
    shell.rotation.y -= dt * 0.12 * speed;
    shell.rotation.x += dt * 0.05 * speed;
    rings[0].rotation.z += dt * 0.6 * speed;
    rings[1].rotation.z -= dt * 0.45 * speed;
    orbGroup.rotation.x = pointer.sy * 0.35;
    orbGroup.rotation.y = pointer.sx * 0.5;
    placeOrb();

    galaxy.rotation.y += dt * 0.025 * speed;
    galaxy.position.y = -4 - scrollY * WORLD_PER_PX * 0.12;

    shapes.forEach((m) => {
      const u = m.userData;
      // shapes move faster than the camera → depth parallax
      m.position.y = u.baseY + scrollY * WORLD_PER_PX * 0.55 + Math.sin(t * u.speed + u.phase) * 0.35;
      m.rotation.x += dt * u.speed * 0.6 * speed;
      m.rotation.y += dt * u.speed * 0.8 * speed;
    });

    keyLight.position.x = 4 + pointer.sx * 3;
    keyLight.position.y = camera.position.y + 3 + pointer.sy * 2;

    renderer.render(scene, camera);
    requestAnimationFrame(tick);
  }
  requestAnimationFrame(tick);
  return true;
}

/* ------------------------------------------------------------------------ */
/* 2. 3D skills globe                                                       */
/* ------------------------------------------------------------------------ */
function initSkillsGlobe() {
  const section = document.querySelector('#skills');
  const grid = section && section.querySelector('.skills-smooth');
  if (!grid) return;

  const names = [...new Set([...grid.querySelectorAll('.skill-bubble')].map((b) => b.textContent.trim()))];
  const extra = ['HTML5', 'CSS3', 'PHP 8', 'Java', 'C', 'Unity', 'scikit-learn', 'REST APIs', 'JWT', 'Zod'];
  extra.forEach((n) => { if (!names.includes(n)) names.push(n); });

  const wrap = document.createElement('div');
  wrap.className = 'globe-wrap reveal';
  wrap.innerHTML = `
    <div class="globe-stage" role="img" aria-label="Interactive 3D cloud of technologies: ${names.join(', ')}">
      <div class="globe-core"></div>
      <div class="globe" aria-hidden="true"></div>
    </div>
    <p class="globe-hint"><i class="fas fa-hand-pointer"></i> Drag to spin</p>`;
  grid.parentNode.insertBefore(wrap, grid);

  const stage = wrap.querySelector('.globe-stage');
  const globe = wrap.querySelector('.globe');
  const tags = names.map((name, i) => {
    const el = document.createElement('span');
    el.className = 'globe-tag' + (i % 4 === 0 ? ' hot' : '');
    el.textContent = name;
    globe.appendChild(el);
    // Fibonacci sphere distribution
    const phi = Math.acos(1 - (2 * (i + 0.5)) / names.length);
    const theta = Math.PI * (1 + Math.sqrt(5)) * i;
    return { el, x: Math.cos(theta) * Math.sin(phi), y: Math.sin(theta) * Math.sin(phi), z: Math.cos(phi) };
  });

  let radius = 0;
  const measure = () => { radius = stage.clientWidth * 0.42; };
  measure();
  window.addEventListener('resize', measure);

  let rotX = 0.4, rotY = 0, velX = 0.0015, velY = reduceMotion ? 0.0006 : 0.004;
  let dragging = false, lastX = 0, lastY = 0;
  stage.addEventListener('pointerdown', (e) => { dragging = true; lastX = e.clientX; lastY = e.clientY; stage.setPointerCapture(e.pointerId); stage.classList.add('grabbing'); });
  stage.addEventListener('pointermove', (e) => {
    if (dragging) {
      velY = (e.clientX - lastX) * 0.0025;
      velX = (e.clientY - lastY) * 0.0025;
      lastX = e.clientX; lastY = e.clientY;
    }
  });
  const stop = () => { dragging = false; stage.classList.remove('grabbing'); };
  stage.addEventListener('pointerup', stop);
  stage.addEventListener('pointercancel', stop);

  let visible = false;
  new IntersectionObserver(([en]) => { visible = en.isIntersecting; if (visible) requestAnimationFrame(loop); }).observe(stage);

  function loop() {
    if (!visible) return;
    rotX += velX; rotY += velY;
    if (!dragging) {
      velX += (0.0008 - velX) * 0.02;
      velY += ((reduceMotion ? 0.0006 : 0.003) - velY) * 0.02;
    }
    const cx = Math.cos(rotX), sx = Math.sin(rotX), cy = Math.cos(rotY), sy = Math.sin(rotY);
    tags.forEach((t) => {
      // rotate around Y then X
      const x1 = t.x * cy + t.z * sy;
      const z1 = -t.x * sy + t.z * cy;
      const y2 = t.y * cx - z1 * sx;
      const z2 = t.y * sx + z1 * cx;
      const depth = (z2 + 1) / 2; // 0 back → 1 front
      t.el.style.transform = `translate(-50%, -50%) translate3d(${x1 * radius}px, ${y2 * radius}px, ${z2 * radius}px) scale(${0.6 + depth * 0.6})`;
      t.el.style.opacity = (0.25 + depth * 0.75).toFixed(3);
      t.el.style.zIndex = Math.round(depth * 100);
      t.el.style.filter = depth < 0.35 ? `blur(${((0.35 - depth) * 4).toFixed(2)}px)` : 'none';
    });
    requestAnimationFrame(loop);
  }

  // let the existing reveal observer pick up the new element
  requestAnimationFrame(() => {
    const io = new IntersectionObserver((entries, obs) => {
      entries.forEach((en) => { if (en.isIntersecting) { en.target.classList.add('active'); obs.unobserve(en.target); } });
    }, { threshold: 0.05 });
    io.observe(wrap);
  });
}

/* ------------------------------------------------------------------------ */
/* 3. Depth tilt with glare, magnetic buttons, cursor glow                  */
/* ------------------------------------------------------------------------ */
function initTilt() {
  if (!finePointer || reduceMotion) return;
  const targets = document.querySelectorAll('.tilt-card, .stat-card, .skill-box, .edu-card, .cert-card, .contact-pane, .hero-image-inner');
  targets.forEach((card) => {
    const isHero = card.classList.contains('hero-image-inner');
    const max = isHero ? 14 : card.classList.contains('tilt-card') ? 7 : 10;
    card.classList.add('fx-tilt');
    const glare = document.createElement('span');
    glare.className = 'fx-glare';
    card.appendChild(glare);

    let raf = null, tx = 0, ty = 0, cx = 0, cy = 0, hovering = false;
    const render = () => {
      cx += (tx - cx) * 0.12;
      cy += (ty - cy) * 0.12;
      const lift = hovering ? (isHero ? 0 : -6) : 0;
      card.style.transform = `perspective(1100px) rotateX(${(-cy * max).toFixed(2)}deg) rotateY(${(cx * max).toFixed(2)}deg) translate3d(0, ${lift}px, 0)`;
      glare.style.background = `radial-gradient(circle at ${50 + cx * 50}% ${50 + cy * 50}%, rgba(255,255,255,0.16), rgba(232,168,124,0.06) 35%, transparent 65%)`;
      if (Math.abs(tx - cx) > 0.001 || Math.abs(ty - cy) > 0.001 || hovering) raf = requestAnimationFrame(render);
      else { raf = null; if (!hovering) card.style.transform = ''; }
    };
    const kick = () => { if (!raf) raf = requestAnimationFrame(render); };

    card.addEventListener('pointerenter', () => { hovering = true; card.classList.add('fx-hover'); kick(); });
    card.addEventListener('pointermove', (e) => {
      const r = card.getBoundingClientRect();
      tx = ((e.clientX - r.left) / r.width - 0.5) * 2;
      ty = ((e.clientY - r.top) / r.height - 0.5) * 2;
      kick();
    });
    card.addEventListener('pointerleave', () => { hovering = false; tx = 0; ty = 0; card.classList.remove('fx-hover'); kick(); });
  });
}

function initMagnetic() {
  if (!finePointer || reduceMotion) return;
  document.querySelectorAll('.btn, .contact-pill-link, .nav-logo').forEach((el) => {
    el.classList.add('fx-magnetic');
    el.addEventListener('pointermove', (e) => {
      const r = el.getBoundingClientRect();
      const x = e.clientX - r.left - r.width / 2;
      const y = e.clientY - r.top - r.height / 2;
      el.style.transform = `translate(${x * 0.25}px, ${y * 0.35}px)`;
    });
    el.addEventListener('pointerleave', () => { el.style.transform = ''; });
  });
}

function initCursorGlow() {
  if (!finePointer || reduceMotion) return;
  const glow = document.createElement('div');
  glow.className = 'fx-cursor-glow';
  glow.setAttribute('aria-hidden', 'true');
  document.body.appendChild(glow);
  let x = window.innerWidth / 2, y = window.innerHeight / 2, gx = x, gy = y;
  window.addEventListener('pointermove', (e) => { x = e.clientX; y = e.clientY; glow.classList.add('on'); }, { passive: true });
  document.addEventListener('pointerleave', () => glow.classList.remove('on'));
  (function follow() {
    gx += (x - gx) * 0.15;
    gy += (y - gy) * 0.15;
    glow.style.transform = `translate3d(${gx}px, ${gy}px, 0) translate(-50%, -50%)`;
    requestAnimationFrame(follow);
  })();
}

/* ------------------------------------------------------------------------ */
/* 4. Hero title: 3D letter-by-letter entrance                              */
/* ------------------------------------------------------------------------ */
function initHeroTitle() {
  const title = document.querySelector('.hero-title');
  if (!title || reduceMotion) return;
  // wrap only plain text nodes (keep the typewriter span intact)
  let idx = 0;
  [...title.childNodes].forEach((node) => {
    if (node.nodeType !== Node.TEXT_NODE || !node.textContent.trim()) return;
    const frag = document.createDocumentFragment();
    node.textContent.split(/(\s+)/).forEach((word) => {
      if (!word) return;
      if (/^\s+$/.test(word)) { frag.appendChild(document.createTextNode(' ')); return; }
      const w = document.createElement('span');
      w.className = 'fx-word';
      [...word].forEach((ch) => {
        const s = document.createElement('span');
        s.className = 'fx-char';
        s.textContent = ch;
        s.style.animationDelay = `${0.25 + idx++ * 0.035}s`;
        w.appendChild(s);
      });
      frag.appendChild(w);
    });
    node.replaceWith(frag);
  });
  title.classList.add('fx-title-ready');
}

/* ------------------------------------------------------------------------ */
/* 5. Projects carousel: arrows, counter, dots, swipe hint                  */
/* ------------------------------------------------------------------------ */
function initProjectCarousel() {
  const stack = document.querySelector('.project-stack');
  if (!stack) return;
  const cards = [...stack.querySelectorAll('.project-row')];
  if (cards.length < 2) return;

  const shell = document.createElement('div');
  shell.className = 'carousel-shell';
  stack.parentNode.insertBefore(shell, stack);
  shell.appendChild(stack);

  const bar = document.createElement('div');
  bar.className = 'carousel-bar';
  bar.innerHTML = `
    <button type="button" class="carousel-btn" data-dir="-1" aria-label="Previous project"><i class="fas fa-arrow-left"></i></button>
    <div class="carousel-info">
      <span class="carousel-count" aria-live="polite"><b>1</b> / ${cards.length}</span>
      <div class="carousel-dots">${cards.map((_, i) => `<button type="button" class="carousel-dot" aria-label="Go to project ${i + 1}"></button>`).join('')}</div>
      <span class="carousel-swipe"><i class="fas fa-hand-point-up"></i> Swipe to see more projects</span>
    </div>
    <button type="button" class="carousel-btn" data-dir="1" aria-label="Next project"><i class="fas fa-arrow-right"></i></button>`;
  shell.after(bar);

  const count = bar.querySelector('.carousel-count b');
  const dots = [...bar.querySelectorAll('.carousel-dot')];
  const [prevBtn, nextBtn] = bar.querySelectorAll('.carousel-btn');
  let current = 0;

  const goTo = (i) => {
    i = Math.max(0, Math.min(cards.length - 1, i));
    const card = cards[i];
    const left = card.offsetLeft - stack.offsetLeft - (stack.clientWidth - card.offsetWidth) / 2 * (window.innerWidth <= 768 ? 1 : 0);
    stack.scrollTo({ left, behavior: reduceMotion ? 'auto' : 'smooth' });
  };

  const update = () => {
    const center = stack.scrollLeft + stack.clientWidth / 2;
    let best = 0, bestDist = Infinity;
    cards.forEach((c, i) => {
      const mid = c.offsetLeft - stack.offsetLeft + c.offsetWidth / 2;
      const d = Math.abs(mid - center);
      if (d < bestDist) { bestDist = d; best = i; }
    });
    // at the extremes, snap the indicator to first / last
    if (stack.scrollLeft < 8) best = 0;
    if (stack.scrollLeft + stack.clientWidth >= stack.scrollWidth - 8) best = cards.length - 1;
    current = best;
    count.textContent = best + 1;
    dots.forEach((d, i) => d.classList.toggle('active', i === best));
    prevBtn.disabled = stack.scrollLeft < 8;
    nextBtn.disabled = stack.scrollLeft + stack.clientWidth >= stack.scrollWidth - 8;
    shell.classList.toggle('at-start', prevBtn.disabled);
    shell.classList.toggle('at-end', nextBtn.disabled);
  };

  prevBtn.addEventListener('click', () => goTo(current - 1));
  nextBtn.addEventListener('click', () => goTo(current + 1));
  dots.forEach((d, i) => d.addEventListener('click', () => goTo(i)));
  let ticking = false, nudging = false;
  stack.addEventListener('scroll', () => {
    if (!ticking) { ticking = true; requestAnimationFrame(() => { update(); ticking = false; }); }
    if (!nudging) bar.classList.add('used');
    cards.forEach((c) => c.classList.add('active')); // reveal cards that slide in sideways
  }, { passive: true });
  window.addEventListener('resize', update);
  update();

  // one-time "peek" nudge on touch screens the first time the carousel shows up
  if (!reduceMotion && window.matchMedia('(max-width: 768px)').matches) {
    const io = new IntersectionObserver(([en], obs) => {
      if (!en.isIntersecting) return;
      obs.disconnect();
      setTimeout(() => {
        if (bar.classList.contains('used')) return;
        nudging = true;
        stack.style.scrollSnapType = 'none';
        stack.scrollTo({ left: 110, behavior: 'smooth' });
        setTimeout(() => stack.scrollTo({ left: 0, behavior: 'smooth' }), 650);
        setTimeout(() => { stack.style.scrollSnapType = ''; nudging = false; }, 1400);
      }, 600);
    }, { threshold: 0.5 });
    io.observe(stack);
  }
}

/* ------------------------------------------------------------------------ */
/* Boot                                                                     */
/* ------------------------------------------------------------------------ */
let webglOK = false;
try { webglOK = initScene(); } catch (err) { console.warn('[fx3d] WebGL scene disabled:', err); }
if (webglOK) {
  window.__fx3dReady = true;
  document.documentElement.classList.add('webgl-on');
}
initHeroTitle();
initSkillsGlobe();
initProjectCarousel();
initTilt();
initMagnetic();
initCursorGlow();
