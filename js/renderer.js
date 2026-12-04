/**
 * Hybrid Three.js WebGL 3D + Crisp 2D Overlay Renderer
 * Combines:
 *  - Real hardware-accelerated Three.js 3D celestial bodies (Earth globe with Korea highlight,
 *    rotating Sun with corona, GLSL shader Moon with exact parallel-Sun phases & tidal locking,
 *    2,600-star celestial sphere, accurate constellations + Zodiac, 3D local horizon dome with
 *    seasonal Sun arcs, real-time accumulated live trails, and Keplerian elliptical orbit)
 *  - Multi-viewport Scissor rendering for 2-panel cause+effect comparison modes
 *  - Crisp 2D Canvas overlay for non-overlapping labels, 23.5° seasonal incidence inset card,
 *    parallel sun rays, and textbook 2D Moon phase panel
 */

window.CelestialRenderer = (function () {
  const A = window.Astronomy;
  const Catalog = window.CelestialCatalog;

  const SKY_RADIUS = 3200;
  const SKY_SCALE = SKY_RADIUS / 920;
  const DOME_RADIUS = 30;
  const MOON_SURFACE_DIST = 46;
  const SUN_SURFACE_DIST = 118;
  const MAX_TRAIL_PTS = 200;

  let webglRenderer = null;
  let overlayCtx = null;
  let canvasW = window.innerWidth;
  let canvasH = window.innerHeight;
  let initialized = false;

  // Main WebGL 3D Scene & Camera
  let scene = null;
  let camera = null;
  let sunLight = null;
  let ambientLight = null;

  // Main Scene Groups & Meshes
  let sunGroup, sunMesh, sunCorona, eclipseCoronaSprite, diamondRingSprite;
  let orbitGuidesGroup, orbitLine, orbitTrailLine, orbitTrailArr, sunEarthLine, majorAxisLine;
  let orbitMilestonesGroup, spaceZodiacGroup;
  let earthOrbitGroup, earthTiltGroup, earthSpinGroup, earthMesh, earthMat, earthAtmoMesh;
  let earthAxisGroup, earthRotArcGroup;
  let earthShadowGroup, earthUmbraCone, earthPenumbraCone, earthEclipseSpot;
  let spaceAvatarGroup, avatarCompassGroup, avatarViewCone;
  let moonOrbitRingGroup, moonOrbit8Group, moonOrbitTrailLine, moonOrbitTrailArr;
  let eclipseOrbitRefGroup, eclipseTiltedRingLine, eclipseTiltedRingArr;
  let moonGroup, moonMesh, moonShaderMat, moonHalo, moonShadowGroup;
  let celestialGroup, celestialGuidesGroup, constellationsGroup, polarisSprite, polarisCore, scpMarker;
  let surfaceDomeGroup, groundMat, daySkyMat, horizonLinesGroup, sunPathGroup;
  let sunPathTodayLine, sunPathSummerLine, sunPathEquinoxLine, sunPathWinterLine;
  let trailsGroup;
  let crossSightGroup, crossSightLine, crossSightCone;

  // Mode 5 Dedicated 3D WebGL Transparent Celestial Dome Scene
  let domeScene = null;
  let domeCamera = null;
  let domePolarisSprite, domePolarisCore, domePolarisLine;
  let domeConstGroup, domeSunMesh, domeSunCorona, domeSunRayLine;
  let domeSunDayLine, domeSunNightLine, domeCircumpolarLine;

  // Live Trail Buffers
  let trackedTrailStars = [];
  let sunTrail = null;
  let moonTrail = null;

  // Caches
  let lastOrbitEccKey = '';
  let lastOrbitTrailDay = null;
  let lastOrbitTrailEcc = null;
  let lastMoonSysPhase = null;
  let lastMoonSysEarthLon = null;
  let lastSunPathLat = null;
  let lastSunPathDec = null;
  let lastDomeLat = null;
  let lastDomeDec = null;
  let lastDomePolarisLat = null;
  let moonTex2DSprite = null;
  let starGlow2DSprite = null;
  let earthOcean2DSprite = null;

  // Reusable Scratch Objects (Zero per-frame GC churn; safe if THREE CDN fails)
  const HAS_THREE = typeof window !== 'undefined' && typeof window.THREE !== 'undefined';
  const _m4 = HAS_THREE ? new THREE.Matrix4() : null;
  const _vR = HAS_THREE ? new THREE.Vector3() : null;
  const _vU = HAS_THREE ? new THREE.Vector3() : null;
  const _vB = HAS_THREE ? new THREE.Vector3() : null;
  const _vTmp1 = HAS_THREE ? new THREE.Vector3() : null;
  const _vTmp2 = HAS_THREE ? new THREE.Vector3() : null;
  const _vTmp3 = HAS_THREE ? new THREE.Vector3() : null;
  const _vProj = HAS_THREE ? new THREE.Vector3() : null;
  const _camDir = HAS_THREE ? new THREE.Vector3() : null;
  const _qTmp = HAS_THREE ? new THREE.Quaternion() : null;
  const VEC_UP_Y = HAS_THREE ? new THREE.Vector3(0, 1, 0) : null;
  const VEC_NEG_Y = HAS_THREE ? new THREE.Vector3(0, -1, 0) : null;

  const FONT_MAIN = '11.5px "Pretendard", "Malgun Gothic", sans-serif';
  const FONT_BOLD = 'bold 12px "Pretendard", "Malgun Gothic", sans-serif';
  const FONT_SMALL = '10.5px "Pretendard", "Malgun Gothic", sans-serif';
  const FONT_SUB = '10px "Pretendard", "Malgun Gothic", sans-serif';

  function clamp(v, lo, hi) { return v < lo ? lo : v > hi ? hi : v; }
  function smoothstep(e0, e1, x) {
    const t = clamp((x - e0) / (e1 - e0), 0, 1);
    return t * t * (3 - 2 * t);
  }
  function inVp(p, vp, m) {
    const pad = m || 0;
    return p.x >= vp.x - pad && p.x <= vp.x + vp.w + pad && p.y >= vp.y - pad && p.y <= vp.y + vp.h + pad;
  }

  // =========================================================================
  // 1. PROCEDURAL TEXTURES (SUN, EARTH GLOBE WITH KOREA, MOON, GLOWS)
  // =========================================================================
  function createGlowCanvas(size, stops) {
    const c = document.createElement('canvas');
    c.width = size; c.height = size;
    const g = c.getContext('2d');
    const h = size * 0.5;
    const grad = g.createRadialGradient(h, h, 0, h, h, h);
    for (let i = 0; i < stops.length; i++) grad.addColorStop(stops[i][0], stops[i][1]);
    g.fillStyle = grad;
    g.fillRect(0, 0, size, size);
    return c;
  }

  function createGlowTexture(innerColor, midColor, outerColor) {
    const c = createGlowCanvas(256, [
      [0, innerColor],
      [0.28, midColor],
      [0.62, outerColor],
      [1, 'rgba(0,0,0,0)'],
    ]);
    const tex = new THREE.CanvasTexture(c);
    tex.needsUpdate = true;
    return tex;
  }

  // Pearly-white Solar Eclipse Corona with asymmetric equatorial plasma streamers
  function createEclipseCoronaTexture() {
    const S = 512;
    const h = S * 0.5;
    const c = document.createElement('canvas');
    c.width = S; c.height = S;
    const ctx = c.getContext('2d');

    // Inner brilliant pearly ring
    const g0 = ctx.createRadialGradient(h, h, S * 0.08, h, h, S * 0.48);
    g0.addColorStop(0.0, 'rgba(255, 255, 255, 1.0)');
    g0.addColorStop(0.16, 'rgba(240, 248, 255, 0.92)');
    g0.addColorStop(0.32, 'rgba(195, 222, 255, 0.45)');
    g0.addColorStop(0.62, 'rgba(130, 175, 235, 0.12)');
    g0.addColorStop(1.0, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = g0;
    ctx.fillRect(0, 0, S, S);

    // Delicate radial coronal streamers (stronger along equatorial wings)
    ctx.save();
    ctx.translate(h, h);
    for (let i = 0; i < 42; i++) {
      const ang = (i / 42) * A.TWO_PI + (i % 3) * 0.04;
      const eqBoost = 0.55 + 0.65 * Math.pow(Math.abs(Math.cos(ang)), 1.6);
      const len = S * (0.28 + eqBoost * 0.19);
      const w = 4 + (i % 4) * 3.5;
      ctx.save();
      ctx.rotate(ang);
      const sg = ctx.createLinearGradient(0, 0, len, 0);
      sg.addColorStop(0.0, 'rgba(255, 255, 255, 0.42)');
      sg.addColorStop(0.35, 'rgba(210, 234, 255, 0.22)');
      sg.addColorStop(1.0, 'rgba(140, 185, 255, 0)');
      ctx.fillStyle = sg;
      ctx.beginPath();
      ctx.moveTo(S * 0.09, -w);
      ctx.lineTo(len, 0);
      ctx.lineTo(S * 0.09, w);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }
    ctx.restore();

    const tex = new THREE.CanvasTexture(c);
    tex.needsUpdate = true;
    return tex;
  }

  // Dark circular lunar umbra/penumbra shadow spot projected onto Earth during Solar Eclipse
  function createShadowSpotTexture() {
    const c = createGlowCanvas(128, [
      [0.0, 'rgba(2, 4, 12, 0.96)'],
      [0.32, 'rgba(4, 8, 22, 0.85)'],
      [0.62, 'rgba(12, 18, 36, 0.36)'],
      [1.0, 'rgba(0, 0, 0, 0)'],
    ]);
    const tex = new THREE.CanvasTexture(c);
    tex.needsUpdate = true;
    return tex;
  }

  function createSunTexture() {
    const c = document.createElement('canvas');
    c.width = 512; c.height = 256;
    const ctx = c.getContext('2d');
    const g = ctx.createLinearGradient(0, 0, 0, 256);
    g.addColorStop(0, '#ffae33');
    g.addColorStop(0.5, '#ffe47a');
    g.addColorStop(1, '#ff9824');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 512, 256);
    for (let i = 0; i < 620; i++) {
      const x = Math.random() * 512;
      const y = Math.random() * 256;
      const r = 3 + Math.random() * 14;
      ctx.fillStyle = Math.random() > 0.45 ? 'rgba(255, 248, 205, 0.3)' : 'rgba(220, 85, 10, 0.22)';
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
    }
    return new THREE.CanvasTexture(c);
  }

  function createEarthTexture() {
    // Equirectangular texture where u = (lon + 180) / 360:
    // lon = 0° -> u = 0.5 (Three.js SphereGeometry local +X = E_X)
    // lon = +90°E -> u = 0.75 (local -Z = +E_Y)
    // lon = +127°E (Seoul) -> u = 0.8528
    const W = 1024, H = 512;
    const c = document.createElement('canvas');
    c.width = W; c.height = H;
    const ctx = c.getContext('2d');

    const og = ctx.createLinearGradient(0, 0, 0, H);
    og.addColorStop(0, '#133a66');
    og.addColorStop(0.5, '#0f4c85');
    og.addColorStop(1, '#12365e');
    ctx.fillStyle = og;
    ctx.fillRect(0, 0, W, H);

    for (let i = 0; i < 160; i++) {
      ctx.fillStyle = 'rgba(56, 145, 220, 0.08)';
      ctx.beginPath();
      ctx.ellipse(Math.random() * W, Math.random() * H, 20 + Math.random() * 56, 8 + Math.random() * 20, 0, 0, Math.PI * 2);
      ctx.fill();
    }

    function lonLatToXY(lon, lat) {
      let nLon = ((lon + 180) % 360 + 360) % 360;
      const x = (nLon / 360) * W;
      const y = ((90 - lat) / 180) * H;
      return [x, y];
    }

    function drawPoly(coords, fill, stroke) {
      for (const offset of [-W, 0, W]) {
        ctx.beginPath();
        for (let i = 0; i < coords.length; i++) {
          const [x, y] = lonLatToXY(coords[i][0], coords[i][1]);
          if (i === 0) ctx.moveTo(x + offset, y);
          else ctx.lineTo(x + offset, y);
        }
        ctx.closePath();
        ctx.fillStyle = fill;
        ctx.fill();
        ctx.strokeStyle = stroke;
        ctx.lineWidth = 1.2;
        ctx.stroke();
      }
    }

    // Eurasia
    drawPoly([
      [-10, 36], [-9, 44], [2, 51], [10, 56], [28, 66], [42, 68], [70, 72], [105, 74],
      [140, 70], [170, 65], [160, 55], [142, 50], [135, 43], [130, 41], [124, 39],
      [121, 31], [115, 22], [105, 10], [98, 16], [90, 22], [78, 8], [68, 24], [55, 25],
      [42, 14], [35, 30], [26, 37], [12, 41], [0, 38],
    ], '#2c8257', '#55c289');

    // Korean Peninsula (Highlighted!)
    drawPoly([
      [124.5, 40.5], [129.8, 42.2], [129.5, 35.1], [126.2, 34.4], [125.5, 37.8],
    ], '#ff6b7a', '#ffd4da');

    // Japan
    drawPoly([[130, 31], [135, 34], [141, 38], [145, 44], [141, 43], [136, 36], [131, 33]], '#3b9b6a', '#6ee7b7');

    // Africa
    drawPoly([
      [-17, 15], [-6, 35], [10, 37], [32, 31], [42, 12], [51, 11], [41, -3],
      [35, -25], [20, -35], [12, -16], [9, 4], [-8, 5],
    ], '#4d8a4b', '#86c67c');

    // Australia
    drawPoly([
      [114, -22], [130, -12], [143, -12], [153, -28], [147, -38], [135, -34], [115, -34],
    ], '#a67b46', '#d8b076');

    // North America
    drawPoly([
      [-165, 65], [-135, 68], [-95, 70], [-65, 58], [-55, 47], [-75, 35], [-82, 25],
      [-97, 22], [-105, 18], [-116, 32], [-125, 48], [-145, 60],
    ], '#358859', '#67cc90');

    // South America
    drawPoly([
      [-80, 9], [-62, 10], [-35, -6], [-40, -22], [-58, -38], [-69, -54],
      [-74, -42], [-72, -18], [-81, -4],
    ], '#348a52', '#68cf8b');

    // Greenland
    drawPoly([[-52, 60], [-42, 60], [-20, 74], [-35, 82], [-62, 78]], '#cbe4f5', '#ffffff');

    // Polar Ice Caps
    ctx.fillStyle = 'rgba(230, 245, 255, 0.85)';
    ctx.fillRect(0, 0, W, 22);
    ctx.fillRect(0, H - 28, W, 28);

    // Subtle Lat/Lon Grid
    ctx.strokeStyle = 'rgba(140, 210, 255, 0.16)';
    ctx.lineWidth = 1;
    for (let lat = -60; lat <= 60; lat += 30) {
      const y = ((90 - lat) / 180) * H;
      ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W, y); ctx.stroke();
    }
    ctx.strokeStyle = 'rgba(110, 225, 255, 0.45)';
    ctx.lineWidth = 1.6;
    ctx.beginPath(); ctx.moveTo(0, H / 2); ctx.lineTo(W, H / 2); ctx.stroke();

    ctx.strokeStyle = 'rgba(140, 210, 255, 0.12)';
    ctx.lineWidth = 1;
    for (let i = 0; i < 12; i++) {
      const x = (i / 12) * W;
      ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, H); ctx.stroke();
    }

    const tex = new THREE.CanvasTexture(c);
    tex.anisotropy = 8;
    tex.needsUpdate = true;
    return tex;
  }

  function createMoonTexture3D() {
    const W = 512, H = 256;
    const c = document.createElement('canvas');
    c.width = W; c.height = H;
    const ctx = c.getContext('2d');

    ctx.fillStyle = '#cccfd8';
    ctx.fillRect(0, 0, W, H);

    for (let i = 0; i < 650; i++) {
      const x = Math.random() * W;
      const y = Math.random() * H;
      const r = 2 + Math.random() * 11;
      ctx.fillStyle = Math.random() > 0.5 ? 'rgba(245,248,255,0.16)' : 'rgba(95,102,118,0.14)';
      ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
    }

    // Iconic lunar maria centered around u = 0.5 (near-side facing Earth)
    const maria = [
      [0.44, 0.37, 36, 26],
      [0.54, 0.40, 26, 22],
      [0.58, 0.50, 28, 22],
      [0.64, 0.44, 15, 13],
      [0.37, 0.48, 30, 34],
      [0.48, 0.57, 22, 16],
      [0.61, 0.58, 18, 14],
    ];
    for (let i = 0; i < maria.length; i++) {
      const [ux, uy, rx, ry] = maria[i];
      const cx = ux * W, cy = uy * H;
      const g = ctx.createRadialGradient(cx, cy, rx * 0.15, cx, cy, Math.max(rx, ry));
      g.addColorStop(0, 'rgba(68, 76, 92, 0.74)');
      g.addColorStop(0.7, 'rgba(88, 95, 112, 0.48)');
      g.addColorStop(1, 'rgba(120, 126, 140, 0)');
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.ellipse(cx, cy, rx, ry, 0.2, 0, Math.PI * 2); ctx.fill();
    }

    for (let i = 0; i < 160; i++) {
      const x = Math.random() * W;
      const y = 18 + Math.random() * (H - 36);
      const r = 1.6 + Math.pow(Math.random(), 2.2) * 10;
      ctx.fillStyle = 'rgba(70, 75, 88, 0.34)';
      ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = 'rgba(245, 248, 255, 0.42)';
      ctx.lineWidth = 0.9;
      ctx.beginPath(); ctx.arc(x - r * 0.12, y - r * 0.12, r * 1.05, 0, Math.PI * 2); ctx.stroke();
    }

    // Tycho bright ray crater
    const tx = W * 0.48, ty = H * 0.74;
    const tg = ctx.createRadialGradient(tx, ty, 1, tx, ty, 24);
    tg.addColorStop(0, 'rgba(255,255,255,0.85)');
    tg.addColorStop(0.35, 'rgba(235,240,250,0.28)');
    tg.addColorStop(1, 'rgba(235,240,250,0)');
    ctx.fillStyle = tg;
    ctx.beginPath(); ctx.arc(tx, ty, 24, 0, Math.PI * 2); ctx.fill();

    const tex = new THREE.CanvasTexture(c);
    tex.anisotropy = 8;
    tex.needsUpdate = true;
    return tex;
  }

  function createMoon2DSprite(size) {
    const c = document.createElement('canvas');
    c.width = size; c.height = size;
    const g = c.getContext('2d');
    const h = size * 0.5;
    const r = h - 2;
    g.save();
    g.beginPath(); g.arc(h, h, r, 0, A.TWO_PI); g.clip();

    const base = g.createRadialGradient(h * 0.88, h * 0.85, r * 0.05, h, h, r);
    base.addColorStop(0, '#f8fafc');
    base.addColorStop(0.55, '#e2e8f0');
    base.addColorStop(0.86, '#cbd5e1');
    base.addColorStop(1, '#94a3b8');
    g.fillStyle = base;
    g.fillRect(0, 0, size, size);

    const maria = [
      { x: -0.34, y: -0.10, rx: 0.28, ry: 0.36, rot: -0.25, a: 0.28 },
      { x: -0.18, y: -0.32, rx: 0.22, ry: 0.19, rot: 0.1, a: 0.30 },
      { x: 0.14, y: -0.28, rx: 0.18, ry: 0.16, rot: -0.1, a: 0.26 },
      { x: 0.26, y: -0.04, rx: 0.20, ry: 0.16, rot: 0.2, a: 0.28 },
      { x: 0.42, y: 0.14, rx: 0.13, ry: 0.15, rot: -0.15, a: 0.25 },
      { x: 0.54, y: -0.14, rx: 0.10, ry: 0.08, rot: 0.1, a: 0.30 },
      { x: -0.12, y: 0.12, rx: 0.17, ry: 0.13, rot: 0.15, a: 0.22 },
      { x: 0.16, y: 0.16, rx: 0.12, ry: 0.10, rot: 0.0, a: 0.22 },
    ];
    for (let i = 0; i < maria.length; i++) {
      const m = maria[i];
      g.save();
      g.translate(h + m.x * r, h + m.y * r);
      g.rotate(m.rot);
      g.fillStyle = `rgba(71, 85, 105, ${m.a})`;
      g.beginPath(); g.ellipse(0, 0, m.rx * r, m.ry * r, 0, 0, A.TWO_PI); g.fill();
      g.restore();
    }

    const craters = [
      { x: -0.12, y: 0.62, cr: 0.055, bright: true },
      { x: -0.26, y: -0.08, cr: 0.048, bright: true },
      { x: -0.52, y: -0.02, cr: 0.032, bright: true },
      { x: 0.04, y: 0.34, cr: 0.04, bright: false },
      { x: 0.34, y: 0.42, cr: 0.035, bright: false },
      { x: -0.36, y: 0.36, cr: 0.042, bright: false },
    ];
    for (let i = 0; i < craters.length; i++) {
      const cr = craters[i];
      const cx = h + cr.x * r, cy = h + cr.y * r, rad = cr.cr * r;
      if (cr.bright) {
        const halo = g.createRadialGradient(cx, cy, rad * 0.2, cx, cy, rad * 3.4);
        halo.addColorStop(0, 'rgba(255,255,255,0.34)');
        halo.addColorStop(1, 'rgba(255,255,255,0)');
        g.fillStyle = halo;
        g.beginPath(); g.arc(cx, cy, rad * 3.4, 0, A.TWO_PI); g.fill();
      }
      g.fillStyle = 'rgba(100,116,139,0.25)';
      g.beginPath(); g.arc(cx, cy, rad, 0, A.TWO_PI); g.fill();
    }
    g.restore();
    return c;
  }

  function createEarthOcean2DSprite(size) {
    const c = document.createElement('canvas');
    c.width = size; c.height = size;
    const g = c.getContext('2d');
    const h = size * 0.5;
    const grad = g.createRadialGradient(h * 0.72, h * 0.72, h * 0.08, h, h, h);
    grad.addColorStop(0, '#2b6ef2');
    grad.addColorStop(0.68, '#1d4ed8');
    grad.addColorStop(1, '#0c2357');
    g.fillStyle = grad;
    g.beginPath(); g.arc(h, h, h, 0, A.TWO_PI); g.fill();
    return c;
  }

  // Shared 3D Arrow Mesh Builder (used by Observer Avatar & Transparent Dome)
  function createArrowGroup(dirVec, len, color, shaftR, headR, headH, offsetPos) {
    const g = new THREE.Group();
    const mat = new THREE.MeshBasicMaterial({ color });
    const cyl = new THREE.Mesh(new THREE.CylinderGeometry(shaftR, shaftR, len, 8), mat);
    cyl.position.y = len * 0.5;
    const tip = new THREE.Mesh(new THREE.ConeGeometry(headR, headH, 10), mat);
    tip.position.y = len + headH * 0.46;
    g.add(cyl, tip);
    if (offsetPos) g.position.set(offsetPos[0], offsetPos[1], offsetPos[2]);
    g.quaternion.setFromUnitVectors(VEC_UP_Y, dirVec.clone().normalize());
    return g;
  }

  // =========================================================================
  // 2. THREE.JS SCENE CONSTRUCTION
  // =========================================================================
  function init(webglCanvas, overlayCanvas, starData) {
    if (initialized) return;
    overlayCtx = overlayCanvas.getContext('2d');
    if (!HAS_THREE) {
      if (overlayCtx) {
        overlayCtx.fillStyle = '#040814';
        overlayCtx.fillRect(0, 0, overlayCanvas.width || window.innerWidth, overlayCanvas.height || window.innerHeight);
        overlayCtx.fillStyle = '#fca5a5';
        overlayCtx.font = 'bold 16px sans-serif';
        overlayCtx.textAlign = 'center';
        overlayCtx.fillText('Three.js WebGL 라이브러리를 불러오지 못했습니다. 네트워크 연결을 확인해 주세요.', window.innerWidth * 0.5, window.innerHeight * 0.5);
      }
      return;
    }
    initialized = true;
    moonTex2DSprite = createMoon2DSprite(256);
    earthOcean2DSprite = createEarthOcean2DSprite(128);
    starGlow2DSprite = createGlowCanvas(64, [
      [0, 'rgba(235, 246, 255, 0.9)'],
      [0.35, 'rgba(180, 214, 255, 0.26)'],
      [1, 'rgba(180, 214, 255, 0)'],
    ]);

    webglRenderer = new THREE.WebGLRenderer({
      canvas: webglCanvas,
      antialias: true,
      powerPreference: 'high-performance',
    });
    webglRenderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    webglRenderer.toneMapping = THREE.ACESFilmicToneMapping;
    webglRenderer.toneMappingExposure = 1.12;
    webglRenderer.setClearColor(0x030714, 1);

    scene = new THREE.Scene();
    camera = new THREE.PerspectiveCamera(64, 1, 0.15, 10000);

    sunLight = new THREE.PointLight(0xfff6e2, 2.7, 0, 0);
    sunLight.position.set(0, 0, 0);
    scene.add(sunLight);

    ambientLight = new THREE.AmbientLight(0x3a5480, 0.62);
    scene.add(ambientLight);

    const sunGlowTex = createGlowTexture('rgba(255,252,216,1)', 'rgba(255,180,55,0.68)', 'rgba(255,100,20,0.12)');
    const starGlowTex = createGlowTexture('rgba(255,255,255,1)', 'rgba(190,225,255,0.5)', 'rgba(100,170,255,0.06)');
    const polarisGlowTex = createGlowTexture('rgba(230,252,255,1)', 'rgba(90,210,255,0.78)', 'rgba(56,189,248,0.14)');
    const moonGlowTex = createGlowTexture('rgba(235,244,255,0.85)', 'rgba(180,205,245,0.34)', 'rgba(120,155,215,0.04)');

    // --- A. SUN ---
    sunGroup = new THREE.Group();
    scene.add(sunGroup);
    sunMesh = new THREE.Mesh(
      new THREE.SphereGeometry(A.SUN_RADIUS, 48, 32),
      new THREE.MeshBasicMaterial({ map: createSunTexture() })
    );
    // Align Sun poles with +Z (Ecliptic North)
    sunMesh.rotation.x = Math.PI / 2;
    sunGroup.add(sunMesh);

    sunCorona = new THREE.Sprite(new THREE.SpriteMaterial({
      map: sunGlowTex,
      blending: THREE.AdditiveBlending,
      transparent: true,
      depthWrite: false,
    }));
    sunCorona.scale.set(A.SUN_RADIUS * 5.2, A.SUN_RADIUS * 5.2, 1);
    sunGroup.add(sunCorona);

    // Total Solar Eclipse pearly corona streamers & diamond-ring flare
    eclipseCoronaSprite = new THREE.Sprite(new THREE.SpriteMaterial({
      map: createEclipseCoronaTexture(),
      blending: THREE.AdditiveBlending,
      transparent: true,
      opacity: 0.0,
      depthWrite: false,
    }));
    eclipseCoronaSprite.scale.set(A.SUN_RADIUS * 4.4, A.SUN_RADIUS * 4.4, 1);
    sunGroup.add(eclipseCoronaSprite);

    diamondRingSprite = new THREE.Sprite(new THREE.SpriteMaterial({
      map: createGlowTexture('rgba(255,255,255,1)', 'rgba(220,242,255,0.88)', 'rgba(120,195,255,0.22)'),
      blending: THREE.AdditiveBlending,
      transparent: true,
      opacity: 0.0,
      depthWrite: false,
    }));
    diamondRingSprite.scale.set(8.5, 8.5, 1);
    sunGroup.add(diamondRingSprite);

    // --- B. KEPLERIAN ELLIPTICAL ORBIT GUIDES & SPACE ZODIAC ---
    orbitGuidesGroup = new THREE.Group();
    scene.add(orbitGuidesGroup);

    orbitLine = new THREE.Line(
      new THREE.BufferGeometry(),
      new THREE.LineBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.58 })
    );
    orbitGuidesGroup.add(orbitLine);

    orbitMilestonesGroup = new THREE.Group();
    orbitGuidesGroup.add(orbitMilestonesGroup);

    // Glowing trailing orbital ribbon behind Earth
    const ORBIT_TRAIL_SEGS = 40;
    orbitTrailArr = new Float32Array((ORBIT_TRAIL_SEGS + 1) * 3);
    const orbitTrailGeo = new THREE.BufferGeometry();
    orbitTrailGeo.setAttribute('position', new THREE.BufferAttribute(orbitTrailArr, 3));
    orbitTrailLine = new THREE.Line(
      orbitTrailGeo,
      new THREE.LineBasicMaterial({ color: 0x7dd3fc, transparent: true, opacity: 0.88 })
    );
    orbitTrailLine.frustumCulled = false;
    orbitGuidesGroup.add(orbitTrailLine);

    // Live Sun <-> Earth dashed beam
    const seGeo = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3(1, 0, 0)]);
    sunEarthLine = new THREE.Line(seGeo, new THREE.LineDashedMaterial({
      color: 0xfde047, dashSize: 3.5, gapSize: 2.5, transparent: true, opacity: 0.6,
    }));
    sunEarthLine.frustumCulled = false;
    orbitGuidesGroup.add(sunEarthLine);

    // Major axis (Perihelion <-> Aphelion)
    majorAxisLine = new THREE.Line(
      new THREE.BufferGeometry(),
      new THREE.LineDashedMaterial({ color: 0x94a3b8, dashSize: 4, gapSize: 4, transparent: true, opacity: 0.35 })
    );
    orbitGuidesGroup.add(majorAxisLine);

    // Space Zodiac Reference Ring
    spaceZodiacGroup = new THREE.Group();
    scene.add(spaceZodiacGroup);
    {
      const R = 198;
      const pts = [];
      for (let i = 0; i <= 120; i++) {
        const a = (i / 120) * A.TWO_PI;
        pts.push(new THREE.Vector3(Math.cos(a) * R, Math.sin(a) * R, 0));
      }
      const line = new THREE.Line(
        new THREE.BufferGeometry().setFromPoints(pts),
        new THREE.LineDashedMaterial({ color: 0xfbbf24, dashSize: 4, gapSize: 5, transparent: true, opacity: 0.25 })
      );
      line.computeLineDistances();
      spaceZodiacGroup.add(line);
    }

    // --- C. EARTH GLOBE, 23.44° TILT, ROTATION AXIS & OBSERVER AVATAR ---
    earthOrbitGroup = new THREE.Group();
    scene.add(earthOrbitGroup);

    earthTiltGroup = new THREE.Group();
    // Local +X = E_X, Local +Y = E_Z (North Pole!), Local +Z = -E_Y (Right-handed!)
    const tiltM = new THREE.Matrix4().makeBasis(
      new THREE.Vector3(A.E_X[0], A.E_X[1], A.E_X[2]),
      new THREE.Vector3(A.E_Z[0], A.E_Z[1], A.E_Z[2]),
      new THREE.Vector3(-A.E_Y[0], -A.E_Y[1], -A.E_Y[2])
    );
    earthTiltGroup.quaternion.setFromRotationMatrix(tiltM);
    earthOrbitGroup.add(earthTiltGroup);

    earthSpinGroup = new THREE.Group();
    earthTiltGroup.add(earthSpinGroup);

    earthMat = new THREE.MeshPhongMaterial({
      map: createEarthTexture(),
      specular: new THREE.Color(0x285a88),
      shininess: 18,
      transparent: true,
      opacity: 1,
    });
    earthMesh = new THREE.Mesh(new THREE.SphereGeometry(A.EARTH_RADIUS, 64, 48), earthMat);
    earthSpinGroup.add(earthMesh);

    earthAtmoMesh = new THREE.Mesh(
      new THREE.SphereGeometry(A.EARTH_RADIUS * 1.07, 48, 32),
      new THREE.MeshBasicMaterial({
        color: 0x4cc9ff,
        transparent: true,
        opacity: 0.18,
        side: THREE.BackSide,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    earthSpinGroup.add(earthAtmoMesh);

    // Earth Rotation Axis Rod & Polaris Dashed Beam
    earthAxisGroup = new THREE.Group();
    earthTiltGroup.add(earthAxisGroup);
    {
      const R = A.EARTH_RADIUS;
      const rod = new THREE.Mesh(
        new THREE.CylinderGeometry(0.16, 0.16, R * 3.1, 12),
        new THREE.MeshBasicMaterial({ color: 0x7dd3fc, transparent: true, opacity: 0.88 })
      );
      earthAxisGroup.add(rod);

      const npCone = new THREE.Mesh(
        new THREE.ConeGeometry(0.68, 2.0, 12),
        new THREE.MeshBasicMaterial({ color: 0xfde047 })
      );
      npCone.position.set(0, R * 1.62, 0);
      earthAxisGroup.add(npCone);

      const beam = new THREE.Line(
        new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(0, R * 1.7, 0), new THREE.Vector3(0, 180, 0)]),
        new THREE.LineDashedMaterial({ color: 0xfde047, dashSize: 4, gapSize: 3, transparent: true, opacity: 0.34 })
      );
      beam.computeLineDistances();
      earthAxisGroup.add(beam);

      // Equator ring around Earth
      const eqPts = [];
      for (let i = 0; i <= 72; i++) {
        const a = (i / 72) * A.TWO_PI;
        eqPts.push(new THREE.Vector3(Math.cos(a) * (R + 0.18), 0, Math.sin(a) * (R + 0.18)));
      }
      earthAxisGroup.add(new THREE.Line(
        new THREE.BufferGeometry().setFromPoints(eqPts),
        new THREE.LineBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.4 })
      ));

      // Counterclockwise rotation direction arcs around North & South poles
      earthRotArcGroup = new THREE.Group();
      earthAxisGroup.add(earthRotArcGroup);
      const rotMat = new THREE.LineBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.92 });
      const headMat = new THREE.MeshBasicMaterial({ color: 0x38bdf8 });
      for (let k = 0; k < 2; k++) {
        const startA = k * Math.PI;
        const arcR = R * 1.28;
        const pts = [];
        for (let i = 0; i <= 24; i++) {
          const a = startA + (i / 24) * Math.PI * 0.72;
          pts.push(new THREE.Vector3(Math.cos(a) * arcR, R * 0.55, -Math.sin(a) * arcR));
        }
        earthRotArcGroup.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), rotMat));
        const endA = startA + Math.PI * 0.72;
        const head = new THREE.Mesh(new THREE.ConeGeometry(0.55, 1.5, 10), headMat);
        head.position.set(Math.cos(endA) * arcR, R * 0.55, -Math.sin(endA) * arcR);
        head.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(-Math.sin(endA), 0, -Math.cos(endA)));
        earthRotArcGroup.add(head);
      }
    }

    // Space-View Observer Avatar (red pin + tangent horizon disc + gaze cone + Mode 5 N/E/W compass arrows)
    spaceAvatarGroup = new THREE.Group();
    scene.add(spaceAvatarGroup);
    {
      const disk = new THREE.Mesh(
        new THREE.CircleGeometry(2.8, 32),
        new THREE.MeshBasicMaterial({ color: 0xff6b7a, transparent: true, opacity: 0.24, side: THREE.DoubleSide, depthWrite: false })
      );
      disk.rotation.x = -Math.PI / 2;
      disk.position.y = 0.08;
      spaceAvatarGroup.add(disk);

      const ringPts = [];
      for (let i = 0; i <= 48; i++) {
        const a = (i / 48) * A.TWO_PI;
        ringPts.push(new THREE.Vector3(Math.cos(a) * 2.8, 0.1, Math.sin(a) * 2.8));
      }
      spaceAvatarGroup.add(new THREE.Line(
        new THREE.BufferGeometry().setFromPoints(ringPts),
        new THREE.LineBasicMaterial({ color: 0xff7b8b, transparent: true, opacity: 0.9 })
      ));

      const body = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.34, 1.35, 10), new THREE.MeshBasicMaterial({ color: 0xff5c73 }));
      body.position.y = 0.68;
      spaceAvatarGroup.add(body);
      const head = new THREE.Mesh(new THREE.SphereGeometry(0.38, 12, 12), new THREE.MeshBasicMaterial({ color: 0xffd1d8 }));
      head.position.y = 1.55;
      spaceAvatarGroup.add(head);

      // View sight cone (apex at observer, opens along gaze direction)
      avatarViewCone = new THREE.Mesh(
        new THREE.ConeGeometry(2.2, 6.4, 16, 1, true),
        new THREE.MeshBasicMaterial({ color: 0x67e8f9, transparent: true, opacity: 0.18, side: THREE.DoubleSide, depthWrite: false })
      );
      avatarViewCone.geometry.translate(0, -3.2, 0);
      avatarViewCone.position.set(0, 1.4, 0);
      avatarViewCone.rotation.order = 'YXZ';
      avatarViewCone.rotation.set(Math.PI / 2, 0, 0);
      spaceAvatarGroup.add(avatarViewCone);

      // Mode 5 bold N / E / W local compass arrows right on observer
      avatarCompassGroup = new THREE.Group();
      spaceAvatarGroup.add(avatarCompassGroup);
      avatarCompassGroup.add(
        createArrowGroup(new THREE.Vector3(0, 0, -1), 5.6, 0x38bdf8, 0.16, 0.48, 1.2, [0, 0.3, 0]), // North (Front)
        createArrowGroup(new THREE.Vector3(1, 0, 0), 4.8, 0xfbbf24, 0.16, 0.48, 1.2, [0, 0.3, 0]),  // East (Right hand)
        createArrowGroup(new THREE.Vector3(-1, 0, 0), 4.8, 0xc084fc, 0.16, 0.48, 1.2, [0, 0.3, 0])  // West (Left hand)
      );
    }

    // Cross-Viewport Sightline (Mode 1 right panel)
    crossSightGroup = new THREE.Group();
    scene.add(crossSightGroup);
    {
      crossSightLine = new THREE.Line(
        new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3(1, 0, 0)]),
        new THREE.LineDashedMaterial({ color: 0x38bdf8, dashSize: 4, gapSize: 3, transparent: true, opacity: 0.85 })
      );
      crossSightLine.frustumCulled = false;
      crossSightGroup.add(crossSightLine);

      const coneGeo = new THREE.ConeGeometry(16, 48, 20, 1, true);
      coneGeo.translate(0, -24, 0);
      crossSightCone = new THREE.Mesh(
        coneGeo,
        new THREE.MeshBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.11, side: THREE.DoubleSide, depthWrite: false })
      );
      crossSightGroup.add(crossSightCone);
    }

    // --- D. THE MOON (GLSL EXACT PHASE SHADER + TILTED ORBIT + 8 STATIONS) ---
    moonOrbitRingGroup = new THREE.Group();
    earthOrbitGroup.add(moonOrbitRingGroup);
    {
      const R = A.MOON_ORBIT_RADIUS;
      const mPts = [];
      for (let i = 0; i <= 96; i++) {
        const a = (i / 96) * A.TWO_PI;
        const sinZ = Math.sin(5.145 * A.DEG) * Math.sin(a - 0.7);
        const cosZ = Math.sqrt(Math.max(0, 1 - sinZ * sinZ));
        mPts.push(new THREE.Vector3(Math.cos(a) * cosZ * R, Math.sin(a) * cosZ * R, sinZ * R));
      }
      moonOrbitRingGroup.add(new THREE.Line(
        new THREE.BufferGeometry().setFromPoints(mPts),
        new THREE.LineBasicMaterial({ color: 0xcbd5f5, transparent: true, opacity: 0.45 })
      ));

      // Counterclockwise lunar orbit arrows
      const mArrowMat = new THREE.MeshBasicMaterial({ color: 0xdbeafe, transparent: true, opacity: 0.78 });
      for (let i = 0; i < 4; i++) {
        const a = (i / 4) * A.TWO_PI + 0.45;
        const p0 = new THREE.Vector3(Math.cos(a) * R, Math.sin(a) * R, 0);
        const tang = new THREE.Vector3(-Math.sin(a), Math.cos(a), 0).normalize();
        const cone = new THREE.Mesh(new THREE.ConeGeometry(0.55, 1.5, 8), mArrowMat);
        cone.position.copy(p0);
        cone.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), tang);
        moonOrbitRingGroup.add(cone);
      }

      // Moon orbital trail arc (for Mode 4)
      const M_TRAIL_SEGS = 28;
      moonOrbitTrailArr = new Float32Array((M_TRAIL_SEGS + 1) * 3);
      const mtGeo = new THREE.BufferGeometry();
      mtGeo.setAttribute('position', new THREE.BufferAttribute(moonOrbitTrailArr, 3));
      moonOrbitTrailLine = new THREE.Line(
        mtGeo,
        new THREE.LineBasicMaterial({ color: 0x7de8ff, transparent: true, opacity: 0.85 })
      );
      moonOrbitTrailLine.frustumCulled = false;
      moonOrbitRingGroup.add(moonOrbitTrailLine);

      moonOrbit8Group = new THREE.Group();
      moonOrbitRingGroup.add(moonOrbit8Group);
      for (let i = 0; i < 8; i++) {
        const dot = new THREE.Mesh(
          new THREE.SphereGeometry(0.7, 12, 12),
          new THREE.MeshBasicMaterial({ color: 0x94a3b8 })
        );
        moonOrbit8Group.add(dot);
      }
    }

    // --- C2. 3D EARTH SHADOW CONES (UMBRA + PENUMBRA) & SOLAR ECLIPSE SPOT ON EARTH ---
    earthShadowGroup = new THREE.Group();
    earthOrbitGroup.add(earthShadowGroup);
    {
      const coneLen = 54;
      const umbraGeo = new THREE.CylinderGeometry(A.EARTH_RADIUS * 0.22, A.EARTH_RADIUS * 0.86, coneLen, 36, 1, true);
      umbraGeo.translate(0, coneLen * 0.5, 0);
      earthUmbraCone = new THREE.Mesh(umbraGeo, new THREE.MeshBasicMaterial({
        color: 0x2b0a0e,
        transparent: true,
        opacity: 0.44,
        side: THREE.DoubleSide,
        depthWrite: false,
      }));
      earthShadowGroup.add(earthUmbraCone);

      const penGeo = new THREE.CylinderGeometry(A.EARTH_RADIUS * 1.38, A.EARTH_RADIUS * 0.88, coneLen, 36, 1, true);
      penGeo.translate(0, coneLen * 0.5, 0);
      earthPenumbraCone = new THREE.Mesh(penGeo, new THREE.MeshBasicMaterial({
        color: 0x334155,
        transparent: true,
        opacity: 0.15,
        side: THREE.DoubleSide,
        depthWrite: false,
      }));
      earthShadowGroup.add(earthPenumbraCone);

      // Dark lunar shadow spot cast onto Earth's sunlit surface during Solar Eclipse
      earthEclipseSpot = new THREE.Mesh(
        new THREE.PlaneGeometry(A.EARTH_RADIUS * 0.92, A.EARTH_RADIUS * 0.92),
        new THREE.MeshBasicMaterial({
          map: createShadowSpotTexture(),
          transparent: true,
          opacity: 0.0,
          depthWrite: false,
          polygonOffset: true,
          polygonOffsetFactor: -2,
        })
      );
      earthOrbitGroup.add(earthEclipseSpot);
    }

    // Mode 6 Eclipse Reference Planes (Ecliptic 0° dashed ring + dynamic tilted lunar orbit ring)
    eclipseOrbitRefGroup = new THREE.Group();
    earthOrbitGroup.add(eclipseOrbitRefGroup);
    {
      const R = A.MOON_ORBIT_RADIUS;
      const ePts = [];
      for (let i = 0; i <= 96; i++) {
        const a = (i / 96) * A.TWO_PI;
        ePts.push(new THREE.Vector3(Math.cos(a) * R, Math.sin(a) * R, 0));
      }
      const eclRef = new THREE.Line(
        new THREE.BufferGeometry().setFromPoints(ePts),
        new THREE.LineDashedMaterial({ color: 0xf59e0b, dashSize: 2.2, gapSize: 2.0, transparent: true, opacity: 0.45 })
      );
      eclRef.computeLineDistances();
      eclipseOrbitRefGroup.add(eclRef);

      eclipseTiltedRingArr = new Float32Array(97 * 3);
      const trGeo = new THREE.BufferGeometry();
      trGeo.setAttribute('position', new THREE.BufferAttribute(eclipseTiltedRingArr, 3));
      eclipseTiltedRingLine = new THREE.Line(
        trGeo,
        new THREE.LineBasicMaterial({ color: 0x7dd3fc, transparent: true, opacity: 0.85 })
      );
      eclipseTiltedRingLine.frustumCulled = false;
      eclipseOrbitRefGroup.add(eclipseTiltedRingLine);
    }

    moonGroup = new THREE.Group();
    scene.add(moonGroup);

    // Moon's 3D Umbra & Penumbra shadow cones (reaching Earth during Solar Eclipse!)
    moonShadowGroup = new THREE.Group();
    moonGroup.add(moonShadowGroup);
    {
      const mConeLen = A.MOON_ORBIT_RADIUS - A.EARTH_RADIUS * 0.82;
      const mUmbGeo = new THREE.CylinderGeometry(0.32, A.MOON_RADIUS * 0.92, mConeLen, 28, 1, true);
      mUmbGeo.translate(0, mConeLen * 0.5, 0);
      moonShadowGroup.add(new THREE.Mesh(mUmbGeo, new THREE.MeshBasicMaterial({
        color: 0x050814,
        transparent: true,
        opacity: 0.62,
        side: THREE.DoubleSide,
        depthWrite: false,
      })));

      const mPenGeo = new THREE.CylinderGeometry(A.MOON_RADIUS * 1.85, A.MOON_RADIUS * 0.94, mConeLen, 28, 1, true);
      mPenGeo.translate(0, mConeLen * 0.5, 0);
      moonShadowGroup.add(new THREE.Mesh(mPenGeo, new THREE.MeshBasicMaterial({
        color: 0x475569,
        transparent: true,
        opacity: 0.16,
        side: THREE.DoubleSide,
        depthWrite: false,
      })));
    }

    moonShaderMat = new THREE.ShaderMaterial({
      uniforms: {
        uMap: { value: createMoonTexture3D() },
        uSunDir: { value: new THREE.Vector3(1, 0, 0) },
        uMoonDir: { value: new THREE.Vector3(-1, 0, 0) },
        uMoonAngSin: { value: Math.sin(1.8 * A.DEG) },
        uUmbraRad: { value: 3.1 * A.DEG },
        uPenumbraRad: { value: 4.6 * A.DEG },
        uEclipseOn: { value: 0.0 },
      },
      vertexShader: `
        varying vec2 vUv;
        varying vec3 vWorldNormal;
        void main() {
          vUv = uv;
          vWorldNormal = normalize(mat3(modelMatrix) * normal);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        uniform sampler2D uMap;
        uniform vec3 uSunDir;
        uniform vec3 uMoonDir;
        uniform float uMoonAngSin;
        uniform float uUmbraRad;
        uniform float uPenumbraRad;
        uniform float uEclipseOn;
        varying vec2 vUv;
        varying vec3 vWorldNormal;
        void main() {
          vec3 texCol = texture2D(uMap, vUv).rgb;
          vec3 n = normalize(vWorldNormal);
          vec3 sDir = normalize(uSunDir);
          float ndl = dot(n, sDir);
          float sunlit = smoothstep(-0.035, 0.06, ndl) * (0.40 + 0.72 * pow(max(ndl, 0.0), 0.54));
          vec3 earthshine = vec3(0.065, 0.085, 0.13);
          vec3 directLight = vec3(1.06, 1.04, 0.99) * sunlit;

          // Curved Earth Umbra/Penumbra shadow + Blood Moon Rayleigh copper-red glow!
          if (uEclipseOn > 0.5) {
            vec3 fragDir = normalize(uMoonDir + n * uMoonAngSin);
            float ang = acos(clamp(dot(fragDir, -sDir), -1.0, 1.0));
            float penFactor = smoothstep(uUmbraRad, uPenumbraRad, ang);
            float umbFactor = smoothstep(uUmbraRad - 0.0045, uUmbraRad + 0.0045, ang);
            float directMask = mix(0.0, mix(0.42, 1.0, penFactor), umbFactor);

            float inUmbra = 1.0 - umbFactor;
            float coreDark = mix(0.48, 1.0, smoothstep(0.0, uUmbraRad, ang));
            vec3 bloodColor = vec3(0.82, 0.21, 0.07) * coreDark * (0.35 + 0.65 * max(ndl, 0.0));
            directLight = directLight * directMask + bloodColor * inUmbra;
          }

          vec3 finalCol = texCol * (earthshine + directLight);
          gl_FragColor = vec4(finalCol, 1.0);
        }
      `,
    });

    moonMesh = new THREE.Mesh(new THREE.SphereGeometry(A.MOON_RADIUS, 48, 36), moonShaderMat);
    moonGroup.add(moonMesh);

    moonHalo = new THREE.Sprite(new THREE.SpriteMaterial({
      map: moonGlowTex,
      blending: THREE.AdditiveBlending,
      transparent: true,
      opacity: 0.45,
      depthWrite: false,
    }));
    moonHalo.scale.set(11, 11, 1);
    moonGroup.add(moonHalo);

    // --- E. CELESTIAL SPHERE: 2,600 STARS, POLARIS, ALL CONSTELLATIONS & ZODIAC ---
    celestialGroup = new THREE.Group();
    scene.add(celestialGroup);

    celestialGuidesGroup = new THREE.Group();
    celestialGroup.add(celestialGuidesGroup);
    {
      // Celestial Equator
      const eqPts = [];
      for (let i = 0; i <= 180; i++) {
        const d = A.equatorialToEcliptic((i / 180) * A.TWO_PI, 0);
        eqPts.push(new THREE.Vector3(d[0] * SKY_RADIUS * 0.99, d[1] * SKY_RADIUS * 0.99, d[2] * SKY_RADIUS * 0.99));
      }
      celestialGuidesGroup.add(new THREE.Line(
        new THREE.BufferGeometry().setFromPoints(eqPts),
        new THREE.LineBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.30 })
      ));

      // Ecliptic (황도)
      const eclPts = [];
      for (let i = 0; i <= 180; i++) {
        const a = (i / 180) * A.TWO_PI;
        eclPts.push(new THREE.Vector3(Math.cos(a) * SKY_RADIUS * 0.99, Math.sin(a) * SKY_RADIUS * 0.99, 0));
      }
      celestialGuidesGroup.add(new THREE.Line(
        new THREE.BufferGeometry().setFromPoints(eclPts),
        new THREE.LineBasicMaterial({ color: 0xf59e0b, transparent: true, opacity: 0.42 })
      ));

      // Circumpolar reference circles around Polaris (Dec +60°, +75°)
      [60, 75].forEach((decDeg) => {
        const pts = [];
        for (let i = 0; i <= 96; i++) {
          const d = A.equatorialToEcliptic((i / 96) * A.TWO_PI, decDeg * A.DEG);
          pts.push(new THREE.Vector3(d[0] * SKY_RADIUS * 0.99, d[1] * SKY_RADIUS * 0.99, d[2] * SKY_RADIUS * 0.99));
        }
        celestialGuidesGroup.add(new THREE.Line(
          new THREE.BufferGeometry().setFromPoints(pts),
          new THREE.LineBasicMaterial({ color: 0xfde047, transparent: true, opacity: 0.14 })
        ));
      });
    }

    // Background Starfield (Catalog Milky Way + 2,200 uniform stars)
    {
      const extraCount = 2200;
      const total = starData.bgStars.length + extraCount;
      const positions = new Float32Array(total * 3);
      const colors = new Float32Array(total * 3);
      const palette = [
        new THREE.Color(0xcbe5ff),
        new THREE.Color(0xffffff),
        new THREE.Color(0xfff1d0),
        new THREE.Color(0xffd2a1),
        new THREE.Color(0x9ec5ff),
      ];

      for (let i = 0; i < starData.bgStars.length; i++) {
        const s = starData.bgStars[i];
        const r = SKY_RADIUS * 0.995;
        positions[i * 3] = s.dir[0] * r;
        positions[i * 3 + 1] = s.dir[1] * r;
        positions[i * 3 + 2] = s.dir[2] * r;
        const col = new THREE.Color(s.color);
        const br = clamp(1.15 - (s.mag - 2.5) * 0.18, 0.38, 1.0);
        colors[i * 3] = col.r * br;
        colors[i * 3 + 1] = col.g * br;
        colors[i * 3 + 2] = col.b * br;
      }

      for (let j = 0; j < extraCount; j++) {
        const idx = starData.bgStars.length + j;
        const u = Math.random();
        const v = Math.random();
        const theta = 2 * Math.PI * u;
        const phi = Math.acos(2 * v - 1);
        const r = SKY_RADIUS * (0.98 + Math.random() * 0.04);
        positions[idx * 3] = r * Math.sin(phi) * Math.cos(theta);
        positions[idx * 3 + 1] = r * Math.sin(phi) * Math.sin(theta);
        positions[idx * 3 + 2] = r * Math.cos(phi);
        const col = palette[Math.floor(Math.random() * palette.length)];
        const br = 0.36 + Math.pow(Math.random(), 2.3) * 0.62;
        colors[idx * 3] = col.r * br;
        colors[idx * 3 + 1] = col.g * br;
        colors[idx * 3 + 2] = col.b * br;
      }

      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
      geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
      const mat = new THREE.PointsMaterial({
        size: 2.5,
        sizeAttenuation: false,
        vertexColors: true,
        transparent: true,
        opacity: 0.9,
      });
      celestialGroup.add(new THREE.Points(geo, mat));
    }

    // POLARIS right at North Celestial Pole (E_Z)
    const polarisPos = new THREE.Vector3(A.E_Z[0], A.E_Z[1], A.E_Z[2]).multiplyScalar(SKY_RADIUS * 0.98);
    polarisSprite = new THREE.Sprite(new THREE.SpriteMaterial({
      map: polarisGlowTex,
      blending: THREE.AdditiveBlending,
      transparent: true,
      depthWrite: false,
    }));
    polarisSprite.position.copy(polarisPos);
    polarisSprite.scale.set(74 * SKY_SCALE, 74 * SKY_SCALE, 1);
    celestialGroup.add(polarisSprite);

    polarisCore = new THREE.Mesh(
      new THREE.SphereGeometry(5.5 * SKY_SCALE, 16, 16),
      new THREE.MeshBasicMaterial({ color: 0xe6fbff })
    );
    polarisCore.position.copy(polarisPos);
    celestialGroup.add(polarisCore);

    // South Celestial Pole marker
    scpMarker = new THREE.Mesh(
      new THREE.SphereGeometry(4.2 * SKY_SCALE, 12, 12),
      new THREE.MeshBasicMaterial({ color: 0xc4b5fd })
    );
    scpMarker.position.set(-A.E_Z[0], -A.E_Z[1], -A.E_Z[2]).multiplyScalar(SKY_RADIUS * 0.98);
    celestialGroup.add(scpMarker);

    // Accurate Constellations from CelestialCatalog (pooled shared materials -> minimal WebGL state switches!)
    constellationsGroup = new THREE.Group();
    celestialGroup.add(constellationsGroup);

    const groupLineMats = {
      north: new THREE.LineBasicMaterial({ color: 0x67d8ff, transparent: true, opacity: 0.68 }),
      south: new THREE.LineBasicMaterial({ color: 0xc4b5fd, transparent: true, opacity: 0.68 }),
      zodiac: new THREE.LineBasicMaterial({ color: 0xfbbf24, transparent: true, opacity: 0.48 }),
      seasonal: new THREE.LineBasicMaterial({ color: 0x93c5fd, transparent: true, opacity: 0.48 }),
    };
    const starSpriteMats = {
      bright: new THREE.SpriteMaterial({ map: starGlowTex, color: 0xfff5d6, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false }),
      zodiac: new THREE.SpriteMaterial({ map: starGlowTex, color: 0xfef3c7, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false }),
      normal: new THREE.SpriteMaterial({ map: starGlowTex, color: 0xdbf0ff, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false }),
    };

    for (let ci = 0; ci < starData.constellations.length; ci++) {
      const c = starData.constellations[ci];
      const vecs = c.stars.map((s) => new THREE.Vector3(s.dir[0], s.dir[1], s.dir[2]).multiplyScalar(SKY_RADIUS * 0.985));

      const linePts = [];
      for (let l = 0; l < c.lines.length; l++) {
        linePts.push(vecs[c.lines[l][0]], vecs[c.lines[l][1]]);
      }
      constellationsGroup.add(new THREE.LineSegments(
        new THREE.BufferGeometry().setFromPoints(linePts),
        groupLineMats[c.group] || groupLineMats.seasonal
      ));

      for (let si = 0; si < c.stars.length; si++) {
        const s = c.stars[si];
        if (c.id === 'umi' && si === 0) continue; // Polaris handled separately
        const mat = s.mag < 1.0 ? starSpriteMats.bright : (c.group === 'zodiac' ? starSpriteMats.zodiac : starSpriteMats.normal);
        const sp = new THREE.Sprite(mat);
        sp.position.copy(vecs[si]);
        const sc = clamp((4.8 - s.mag) * 7.2, 13, 36) * SKY_SCALE;
        sp.scale.set(sc, sc, 1);
        constellationsGroup.add(sp);
      }
    }

    // --- F. EARTH SURFACE LOCAL PLANETARIUM DOME (3D Z-BUFFER DEPTH!) ---
    // Local basis: +X = East, +Y = Zenith (Up), +Z = South (-Z = North)
    surfaceDomeGroup = new THREE.Group();
    scene.add(surfaceDomeGroup);

    groundMat = new THREE.MeshBasicMaterial({
      color: 0x061122,
      transparent: true,
      opacity: 0.78,
      side: THREE.BackSide,
      depthWrite: true,
    });
    const groundHemisphere = new THREE.Mesh(
      new THREE.SphereGeometry(DOME_RADIUS, 48, 24, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2),
      groundMat
    );
    surfaceDomeGroup.add(groundHemisphere);

    daySkyMat = new THREE.MeshBasicMaterial({
      color: 0x1e64b8,
      transparent: true,
      opacity: 0.0,
      side: THREE.BackSide,
      depthWrite: false,
    });
    const daySkyDome = new THREE.Mesh(
      new THREE.SphereGeometry(DOME_RADIUS * 0.99, 40, 20, 0, Math.PI * 2, 0, Math.PI / 2),
      daySkyMat
    );
    surfaceDomeGroup.add(daySkyDome);

    horizonLinesGroup = new THREE.Group();
    surfaceDomeGroup.add(horizonLinesGroup);
    {
      const R = DOME_RADIUS * 0.985;
      // Main Horizon Ring
      const hPts = [];
      for (let i = 0; i <= 144; i++) {
        const a = (i / 144) * A.TWO_PI;
        hPts.push(new THREE.Vector3(Math.cos(a) * R, 0.02, Math.sin(a) * R));
      }
      horizonLinesGroup.add(new THREE.Line(
        new THREE.BufferGeometry().setFromPoints(hPts),
        new THREE.LineBasicMaterial({ color: 0x67d4ff, transparent: true, opacity: 0.88 })
      ));

      // Compass ticks every 15°
      const tickPts = [];
      for (let deg = 0; deg < 360; deg += 15) {
        const a = deg * A.DEG;
        const len = deg % 90 === 0 ? 1.8 : (deg % 45 === 0 ? 1.1 : 0.52);
        tickPts.push(new THREE.Vector3(Math.sin(a) * R, 0, -Math.cos(a) * R));
        tickPts.push(new THREE.Vector3(Math.sin(a) * R, len, -Math.cos(a) * R));
      }
      horizonLinesGroup.add(new THREE.LineSegments(
        new THREE.BufferGeometry().setFromPoints(tickPts),
        new THREE.LineBasicMaterial({ color: 0x7dd3fc, transparent: true, opacity: 0.56 })
      ));

      // Altitude rings (30°, 60°)
      [30, 60].forEach((alt) => {
        const rad = Math.cos(alt * A.DEG) * R;
        const y = Math.sin(alt * A.DEG) * R;
        const pts = [];
        for (let i = 0; i <= 96; i++) {
          const a = (i / 96) * A.TWO_PI;
          pts.push(new THREE.Vector3(Math.cos(a) * rad, y, Math.sin(a) * rad));
        }
        horizonLinesGroup.add(new THREE.Line(
          new THREE.BufferGeometry().setFromPoints(pts),
          new THREE.LineBasicMaterial({ color: 0x60a5fa, transparent: true, opacity: 0.16 })
        ));
      });

      // Meridian arc (North -> Zenith -> South)
      const merPts = [];
      for (let i = 0; i <= 60; i++) {
        const a = (i / 60) * Math.PI;
        merPts.push(new THREE.Vector3(0, Math.sin(a) * R, -Math.cos(a) * R));
      }
      horizonLinesGroup.add(new THREE.Line(
        new THREE.BufferGeometry().setFromPoints(merPts),
        new THREE.LineBasicMaterial({ color: 0xfde047, transparent: true, opacity: 0.24 })
      ));

      // Ground radial spokes for 3D spatial depth feel
      const gSpokes = [];
      for (let i = 0; i < 16; i++) {
        const a = (i / 16) * A.TWO_PI;
        gSpokes.push(new THREE.Vector3(0, -0.08, 0));
        gSpokes.push(new THREE.Vector3(Math.cos(a) * R * 0.98, -0.08, Math.sin(a) * R * 0.98));
      }
      horizonLinesGroup.add(new THREE.LineSegments(
        new THREE.BufferGeometry().setFromPoints(gSpokes),
        new THREE.LineBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.11 })
      ));
    }

    // Seasonal Sun Diurnal Path Arcs on the Local Dome (Today + Summer + Equinox + Winter)
    sunPathGroup = new THREE.Group();
    surfaceDomeGroup.add(sunPathGroup);

    sunPathTodayLine = new THREE.Line(
      new THREE.BufferGeometry(),
      new THREE.LineBasicMaterial({ color: 0xffd15c, transparent: true, opacity: 0.92 })
    );
    sunPathSummerLine = new THREE.Line(
      new THREE.BufferGeometry(),
      new THREE.LineDashedMaterial({ color: 0xff7b54, dashSize: 1.0, gapSize: 0.7, transparent: true, opacity: 0.44 })
    );
    sunPathEquinoxLine = new THREE.Line(
      new THREE.BufferGeometry(),
      new THREE.LineDashedMaterial({ color: 0x6ee7b7, dashSize: 1.0, gapSize: 0.7, transparent: true, opacity: 0.34 })
    );
    sunPathWinterLine = new THREE.Line(
      new THREE.BufferGeometry(),
      new THREE.LineDashedMaterial({ color: 0x7dd3fc, dashSize: 1.0, gapSize: 0.7, transparent: true, opacity: 0.44 })
    );
    sunPathGroup.add(sunPathTodayLine, sunPathSummerLine, sunPathEquinoxLine, sunPathWinterLine);

    // --- G. REAL-TIME ACCUMULATED LIVE TRAILS (IN OBSERVER LOCAL FRAME) ---
    trailsGroup = new THREE.Group();
    surfaceDomeGroup.add(trailsGroup);

    trackedTrailStars = starData.trailStars.map((ts) => {
      const arr = new Float32Array(MAX_TRAIL_PTS * 3);
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(arr, 3));
      geo.setDrawRange(0, 0);
      const line = new THREE.Line(geo, new THREE.LineBasicMaterial({
        color: new THREE.Color(ts.color),
        transparent: true,
        opacity: ts.alpha || 0.72,
      }));
      line.frustumCulled = false;
      trailsGroup.add(line);
      return { dir: ts.dir, history: [], arr, line };
    });

    function createSingleTrail(hexColor, opacity) {
      const arr = new Float32Array(MAX_TRAIL_PTS * 3);
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(arr, 3));
      geo.setDrawRange(0, 0);
      const line = new THREE.Line(geo, new THREE.LineBasicMaterial({
        color: hexColor,
        transparent: true,
        opacity,
      }));
      line.frustumCulled = false;
      trailsGroup.add(line);
      return { history: [], arr, line };
    }
    sunTrail = createSingleTrail(0xffc44d, 0.92);
    moonTrail = createSingleTrail(0xdbeafe, 0.82);

    // --- H. DEDICATED MODE 5 TRANSPARENT 3D CELESTIAL DOME SCENE ---
    initDomeScene(sunGlowTex, polarisGlowTex, starGlowTex);
  }

  function initDomeScene(sunGlowTex, polarisGlowTex, starGlowTex) {
    domeScene = new THREE.Scene();
    domeCamera = new THREE.PerspectiveCamera(44, 1, 0.05, 100);

    // Local dome coords: +X = East, +Y = North (Polaris), +Z = Zenith
    const R = 1.0;

    // Ground horizon disc
    const groundDisc = new THREE.Mesh(
      new THREE.CircleGeometry(R, 72),
      new THREE.MeshBasicMaterial({ color: 0x0d1d38, transparent: true, opacity: 0.78, side: THREE.DoubleSide })
    );
    domeScene.add(groundDisc);

    // Horizon rim ring
    const rimPts = [];
    for (let i = 0; i <= 96; i++) {
      const a = (i / 96) * A.TWO_PI;
      rimPts.push(new THREE.Vector3(Math.cos(a) * R, Math.sin(a) * R, 0.002));
    }
    domeScene.add(new THREE.Line(
      new THREE.BufferGeometry().setFromPoints(rimPts),
      new THREE.LineBasicMaterial({ color: 0x67d4ff, transparent: true, opacity: 0.88 })
    ));

    // Translucent glass celestial hemisphere
    const glassDome = new THREE.Mesh(
      new THREE.SphereGeometry(R, 48, 24, 0, Math.PI * 2, 0, Math.PI / 2),
      new THREE.MeshBasicMaterial({
        color: 0x38bdf8,
        transparent: true,
        opacity: 0.07,
        side: THREE.DoubleSide,
        depthWrite: false,
      })
    );
    glassDome.rotation.x = Math.PI / 2; // Align sphere pole +Y -> +Z (Zenith)
    domeScene.add(glassDome);

    // Ground crosshairs & Dome ribs (Meridian N-Z-S & Prime Vertical E-Z-W)
    const crossMat = new THREE.LineBasicMaterial({ color: 0x94a3b8, transparent: true, opacity: 0.28 });
    domeScene.add(
      new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(0, -R, 0.003), new THREE.Vector3(0, R, 0.003)]), crossMat),
      new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(-R, 0, 0.003), new THREE.Vector3(R, 0, 0.003)]), crossMat)
    );

    const merPts = [], pvPts = [];
    for (let i = 0; i <= 48; i++) {
      const a = (i / 48) * Math.PI;
      merPts.push(new THREE.Vector3(0, Math.cos(a) * R, Math.sin(a) * R));
      pvPts.push(new THREE.Vector3(Math.cos(a) * R, 0, Math.sin(a) * R));
    }
    const ribMat = new THREE.LineDashedMaterial({ color: 0x94a3b8, dashSize: 0.04, gapSize: 0.04, transparent: true, opacity: 0.3 });
    const lMer = new THREE.Line(new THREE.BufferGeometry().setFromPoints(merPts), ribMat);
    const lPv = new THREE.Line(new THREE.BufferGeometry().setFromPoints(pvPts), ribMat);
    lMer.computeLineDistances(); lPv.computeLineDistances();
    domeScene.add(lMer, lPv);

    // Observer figurine at center facing North (+Y) with Right=East (+X), Left=West (-X)
    const body = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.03, 0.14, 10), new THREE.MeshBasicMaterial({ color: 0xf8fafc }));
    body.rotation.x = Math.PI / 2;
    body.position.set(0, 0, 0.07);
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.036, 12, 12), new THREE.MeshBasicMaterial({ color: 0xfde047 }));
    head.position.set(0, 0, 0.17);
    domeScene.add(body, head);

    domeScene.add(
      createArrowGroup(new THREE.Vector3(0, 1, 0), 0.36, 0x38bdf8, 0.011, 0.034, 0.085, [0, 0, 0.03]),  // North
      createArrowGroup(new THREE.Vector3(1, 0, 0), 0.32, 0xfbbf24, 0.011, 0.034, 0.085, [0, 0, 0.03]),  // East
      createArrowGroup(new THREE.Vector3(-1, 0, 0), 0.32, 0xc084fc, 0.011, 0.034, 0.085, [0, 0, 0.03])  // West
    );

    // Polaris on the Dome + Sightline
    domePolarisCore = new THREE.Mesh(new THREE.SphereGeometry(0.03, 14, 14), new THREE.MeshBasicMaterial({ color: 0xe0faff }));
    domePolarisSprite = new THREE.Sprite(new THREE.SpriteMaterial({
      map: polarisGlowTex, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false,
    }));
    domePolarisSprite.scale.set(0.28, 0.28, 1);
    domeScene.add(domePolarisCore, domePolarisSprite);

    domePolarisLine = new THREE.Line(
      new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(0, 0, 0.05), new THREE.Vector3(0, 1, 0)]),
      new THREE.LineDashedMaterial({ color: 0x38bdf8, dashSize: 0.05, gapSize: 0.04, transparent: true, opacity: 0.65 })
    );
    domeScene.add(domePolarisLine);

    domeCircumpolarLine = new THREE.Line(
      new THREE.BufferGeometry(),
      new THREE.LineBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.36 })
    );
    domeScene.add(domeCircumpolarLine);

    // Dynamic Big Dipper & Cassiopeia projected on dome (reusable pooled line & sprites -> zero GC!)
    domeConstGroup = new THREE.Group();
    domeConstGroup.userData.starMat = new THREE.SpriteMaterial({
      map: starGlowTex,
      color: 0xdbf0ff,
      blending: THREE.AdditiveBlending,
      transparent: true,
      depthWrite: false,
    });
    domeConstGroup.userData.lineMat = new THREE.LineBasicMaterial({
      color: 0x7de8ff,
      transparent: true,
      opacity: 0.65,
    });
    domeConstGroup.userData.sprites = [];
    for (let i = 0; i < 16; i++) {
      const sp = new THREE.Sprite(domeConstGroup.userData.starMat);
      sp.scale.set(0.08, 0.08, 1);
      sp.visible = false;
      domeConstGroup.add(sp);
      domeConstGroup.userData.sprites.push(sp);
    }
    const domeLineArr = new Float32Array(32 * 3);
    const domeLineGeo = new THREE.BufferGeometry();
    domeLineGeo.setAttribute('position', new THREE.BufferAttribute(domeLineArr, 3));
    domeLineGeo.setDrawRange(0, 0);
    const domeLines = new THREE.LineSegments(domeLineGeo, domeConstGroup.userData.lineMat);
    domeLines.frustumCulled = false;
    domeConstGroup.add(domeLines);
    domeConstGroup.userData.lines = domeLines;
    domeConstGroup.userData.lineArr = domeLineArr;
    domeScene.add(domeConstGroup);

    // Sun daytime & nighttime diurnal arcs on dome
    domeSunDayLine = new THREE.Line(
      new THREE.BufferGeometry(),
      new THREE.LineBasicMaterial({ color: 0xfde047, transparent: true, opacity: 0.94 })
    );
    domeSunNightLine = new THREE.Line(
      new THREE.BufferGeometry(),
      new THREE.LineDashedMaterial({ color: 0xfbbf24, dashSize: 0.04, gapSize: 0.05, transparent: true, opacity: 0.25 })
    );
    domeScene.add(domeSunDayLine, domeSunNightLine);

    // Live Glowing 3D Sun on Dome
    domeSunMesh = new THREE.Mesh(new THREE.SphereGeometry(0.055, 20, 16), new THREE.MeshBasicMaterial({ color: 0xfef08a }));
    domeSunCorona = new THREE.Sprite(new THREE.SpriteMaterial({
      map: sunGlowTex, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false,
    }));
    domeSunCorona.scale.set(0.38, 0.38, 1);
    domeSunRayLine = new THREE.Line(
      new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(0, 0, 0.04), new THREE.Vector3(0, 0, 1)]),
      new THREE.LineDashedMaterial({ color: 0xfde047, dashSize: 0.04, gapSize: 0.04, transparent: true, opacity: 0.5 })
    );
    domeScene.add(domeSunMesh, domeSunCorona, domeSunRayLine);
  }

  // =========================================================================
  // 3. DYNAMIC GEOMETRY UPDATERS (ELLIPSE, SUN PATHS, TRAILS)
  // =========================================================================
  function rebuildEllipticalOrbit(ecc) {
    const key = ecc.toFixed(4);
    if (key === lastOrbitEccKey) return;
    lastOrbitEccKey = key;

    const pts = A.sampleEarthOrbit(ecc, 144).map((p) => new THREE.Vector3(p[0], p[1], p[2]));
    orbitLine.geometry.dispose();
    orbitLine.geometry = new THREE.BufferGeometry().setFromPoints(pts);

    while (orbitMilestonesGroup.children.length > 0) {
      const ch = orbitMilestonesGroup.children.pop();
      if (ch.geometry && !ch.userData.sharedGeo) ch.geometry.dispose();
      if (ch.material && !ch.userData.sharedMat) ch.material.dispose();
    }

    // Counterclockwise revolution chevrons around ellipse (shared geometry & material!)
    const arrowGeo = new THREE.ConeGeometry(1.4, 4.0, 8);
    const arrowMat = new THREE.MeshBasicMaterial({ color: 0x5eead4, transparent: true, opacity: 0.72 });
    for (let i = 0; i < 8; i++) {
      const d = (i / 8) * A.YEAR_DAYS + 18;
      const p0 = A.computeEarthOrbit(d, ecc).pos;
      const p1 = A.computeEarthOrbit(d + 2, ecc).pos;
      const tang = _vTmp1.set(p1[0] - p0[0], p1[1] - p0[1], p1[2] - p0[2]).normalize();
      const cone = new THREE.Mesh(arrowGeo, arrowMat);
      cone.userData.sharedGeo = i > 0;
      cone.userData.sharedMat = i > 0;
      cone.position.set(p0[0], p0[1], p0[2]);
      cone.quaternion.setFromUnitVectors(VEC_UP_Y, tang);
      orbitMilestonesGroup.add(cone);
    }

    const ms = A.getEarthOrbitMilestones(ecc);
    // Major axis line
    majorAxisLine.geometry.dispose();
    majorAxisLine.geometry = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(...ms.perihelion.pos),
      new THREE.Vector3(...ms.aphelion.pos),
    ]);
    majorAxisLine.computeLineDistances();

    // Perihelion & Aphelion spheres
    const periDot = new THREE.Mesh(new THREE.SphereGeometry(2.1, 14, 14), new THREE.MeshBasicMaterial({ color: 0x60a5fa }));
    periDot.position.set(...ms.perihelion.pos);
    const apheDot = new THREE.Mesh(new THREE.SphereGeometry(2.1, 14, 14), new THREE.MeshBasicMaterial({ color: 0xfbbf24 }));
    apheDot.position.set(...ms.aphelion.pos);
    orbitMilestonesGroup.add(periDot, apheDot);

    // 4 Seasonal Node spheres + radial spokes
    ms.seasons.forEach((s) => {
      const col = new THREE.Color(s.color);
      const dot = new THREE.Mesh(new THREE.SphereGeometry(1.75, 12, 12), new THREE.MeshBasicMaterial({ color: col }));
      dot.position.set(...s.pos);
      orbitMilestonesGroup.add(dot);
      const spoke = new THREE.Line(
        new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(0, 0, 0), new THREE.Vector3(...s.pos)]),
        new THREE.LineBasicMaterial({ color: col, transparent: true, opacity: 0.14 })
      );
      orbitMilestonesGroup.add(spoke);
    });
  }

  function buildDiurnalArcGeo(declDeg, latDeg, radius) {
    const dec = declDeg * A.DEG;
    const lat = latDeg * A.DEG;
    const sinD = Math.sin(dec), cosD = Math.cos(dec);
    const sinL = Math.sin(lat), cosL = Math.cos(lat);
    const pts = [];
    for (let i = 0; i <= 120; i++) {
      const H = (i / 120) * A.TWO_PI;
      const x = -cosD * Math.sin(H) * radius;                           // East
      const y = (sinL * sinD + cosL * cosD * Math.cos(H)) * radius;     // Zenith
      const z = (sinL * cosD * Math.cos(H) - cosL * sinD) * radius;     // South
      pts.push(new THREE.Vector3(x, y, z));
    }
    return new THREE.BufferGeometry().setFromPoints(pts);
  }

  function updateSunPaths(latDeg, sunDeclDeg, force) {
    if (!force && lastSunPathLat === latDeg && Math.abs((lastSunPathDec ?? 999) - sunDeclDeg) < 0.08) return;
    lastSunPathLat = latDeg;
    lastSunPathDec = sunDeclDeg;

    const r = DOME_RADIUS * 0.96;
    sunPathTodayLine.geometry.dispose();
    sunPathTodayLine.geometry = buildDiurnalArcGeo(sunDeclDeg, latDeg, r);

    sunPathSummerLine.geometry.dispose();
    sunPathSummerLine.geometry = buildDiurnalArcGeo(+A.AXIAL_TILT_DEG, latDeg, r);
    sunPathSummerLine.computeLineDistances();

    sunPathEquinoxLine.geometry.dispose();
    sunPathEquinoxLine.geometry = buildDiurnalArcGeo(0, latDeg, r);
    sunPathEquinoxLine.computeLineDistances();

    sunPathWinterLine.geometry.dispose();
    sunPathWinterLine.geometry = buildDiurnalArcGeo(-A.AXIAL_TILT_DEG, latDeg, r);
    sunPathWinterLine.computeLineDistances();
  }

  function clearMoonTrail() {
    if (!initialized) return;
    moonTrail.history = [];
    moonTrail.line.geometry.setDrawRange(0, 0);
  }

  function clearTrails() {
    if (!initialized) return;
    for (let i = 0; i < trackedTrailStars.length; i++) {
      trackedTrailStars[i].history = [];
      trackedTrailStars[i].line.geometry.setDrawRange(0, 0);
    }
    sunTrail.history = [];
    sunTrail.line.geometry.setDrawRange(0, 0);
    clearMoonTrail();
  }

  function pushTrailPoint(trailObj, x, y, z) {
    const h = trailObj.history;
    if (h.length > 0) {
      const last = h[h.length - 1];
      const dx = x - last[0], dy = y - last[1], dz = z - last[2];
      const d2 = dx * dx + dy * dy + dz * dz;
      if (d2 < 0.10) return;
      if (d2 > 140) {
        // Large discontinuity (jump/scrub) -> start fresh
        h.length = 0;
      }
    }
    h.push([x, y, z]);
    if (h.length > MAX_TRAIL_PTS) h.shift();
    for (let i = 0; i < h.length; i++) {
      trailObj.arr[i * 3] = h[i][0];
      trailObj.arr[i * 3 + 1] = h[i][1];
      trailObj.arr[i * 3 + 2] = h[i][2];
    }
    trailObj.line.geometry.attributes.position.needsUpdate = true;
    trailObj.line.geometry.setDrawRange(0, h.length);
  }

  function recordTrails(state, showTrails, showMoon) {
    if (!initialized || !showTrails) return;
    const obs = state.observer;
    const r = DOME_RADIUS * 0.94;

    for (let i = 0; i < trackedTrailStars.length; i++) {
      const ts = trackedTrailStars[i];
      const d = ts.dir;
      const lx = A.vDot(d, obs.east) * r;
      const ly = A.vDot(d, obs.zenith) * r;
      const lz = A.vDot(d, obs.south) * r;
      pushTrailPoint(ts, lx, ly, lz);
    }

    const sd = state.realSunDir;
    pushTrailPoint(sunTrail, A.vDot(sd, obs.east) * r * 0.98, A.vDot(sd, obs.zenith) * r * 0.98, A.vDot(sd, obs.south) * r * 0.98);

    if (showMoon !== false) {
      const md = state.bodies.moon.dir;
      pushTrailPoint(moonTrail, A.vDot(md, obs.east) * r * 0.97, A.vDot(md, obs.zenith) * r * 0.97, A.vDot(md, obs.south) * r * 0.97);
    }
  }

  // =========================================================================
  // 4. RESIZE & FRAME LIFECYCLE
  // =========================================================================
  function resize(w, h) {
    canvasW = w;
    canvasH = h;
    if (!initialized) return;
    webglRenderer.setSize(w, h, false);
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const ov = overlayCtx.canvas;
    ov.width = Math.floor(w * dpr);
    ov.height = Math.floor(h * dpr);
    overlayCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  function beginFrame() {
    if (!initialized) return;
    webglRenderer.setScissorTest(false);
    webglRenderer.setViewport(0, 0, canvasW, canvasH);
    webglRenderer.clear();
    webglRenderer.setScissorTest(true);
    overlayCtx.clearRect(0, 0, canvasW, canvasH);
  }

  // Apply Camera Pose + Safe-Area Vertical Centering to a Three.js PerspectiveCamera
  function applyPoseToCamera(cam, vp, pose, safeTop, safeBottom) {
    cam.position.set(pose.pos[0], pose.pos[1], pose.pos[2]);
    _vR.set(pose.basis.right[0], pose.basis.right[1], pose.basis.right[2]);
    _vU.set(pose.basis.up[0], pose.basis.up[1], pose.basis.up[2]);
    _vB.set(-pose.basis.forward[0], -pose.basis.forward[1], -pose.basis.forward[2]);
    _m4.makeBasis(_vR, _vU, _vB);
    cam.quaternion.setFromRotationMatrix(_m4);

    cam.fov = pose.fov;
    cam.aspect = vp.w / Math.max(1, vp.h);

    const sTop = typeof safeTop === 'number' ? safeTop : 96;
    const sBot = typeof safeBottom === 'number' ? safeBottom : vp.h - 140;
    const safeMidY = (sTop + sBot) * 0.5;
    const offsetY = (vp.h * 0.5) - safeMidY;
    if (Math.abs(offsetY) > 1) {
      cam.setViewOffset(vp.w, vp.h, 0, offsetY, vp.w, vp.h);
    } else {
      cam.clearViewOffset();
    }
    cam.updateMatrixWorld(true);
  }

  // Project 3D world point to 2D overlay pixel coordinates inside `vp`
  function projectToOverlay(cam, vp, wx, wy, wz) {
    _vTmp1.set(wx, wy, wz);
    cam.getWorldDirection(_camDir);
    if (_vTmp2.copy(_vTmp1).sub(cam.position).dot(_camDir) <= 0.1) return null;
    _vProj.copy(_vTmp1).project(cam);
    if (_vProj.z > 1 || _vProj.x < -1.08 || _vProj.x > 1.08 || _vProj.y < -1.08 || _vProj.y > 1.08) return null;
    return {
      x: vp.x + (_vProj.x * 0.5 + 0.5) * vp.w,
      y: vp.y + (-_vProj.y * 0.5 + 0.5) * vp.h,
    };
  }

  // =========================================================================
  // 5. 2D OVERLAY DRAWING HELPERS
  // =========================================================================
  function roundRect(ctx, x, y, w, h, r) {
    const rad = Math.max(0, Math.min(r, w * 0.5, h * 0.5));
    ctx.beginPath();
    ctx.moveTo(x + rad, y);
    ctx.lineTo(x + w - rad, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + rad);
    ctx.lineTo(x + w, y + h - rad);
    ctx.quadraticCurveTo(x + w, y + h, x + w - rad, y + h);
    ctx.lineTo(x + rad, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - rad);
    ctx.lineTo(x, y + rad);
    ctx.quadraticCurveTo(x, y, x + rad, y);
    ctx.closePath();
  }

  function drawArrowHead(ctx, x1, y1, x2, y2, size, color) {
    const ang = Math.atan2(y2 - y1, x2 - x1);
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(x2, y2);
    ctx.lineTo(x2 - size * Math.cos(ang - 0.44), y2 - size * Math.sin(ang - 0.44));
    ctx.lineTo(x2 - size * Math.cos(ang + 0.44), y2 - size * Math.sin(ang + 0.44));
    ctx.closePath();
    ctx.fill();
  }

  function drawPillBadge(ctx, cx, cy, text, bgColor, borderColor, textColor, font) {
    ctx.save();
    ctx.font = font || FONT_BOLD;
    const tw = ctx.measureText(text).width;
    const padX = 9;
    const h = 21;
    roundRect(ctx, cx - tw * 0.5 - padX, cy - h * 0.5, tw + padX * 2, h, 999);
    ctx.fillStyle = bgColor;
    ctx.fill();
    if (borderColor) {
      ctx.strokeStyle = borderColor;
      ctx.lineWidth = 1.1;
      ctx.stroke();
    }
    ctx.fillStyle = textColor;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, cx, cy + 0.5);
    ctx.restore();
  }

  function drawParallelSunRays(ctx, vp, direction, nowMs, safeTop, safeBottom) {
    ctx.save();
    const sTop = typeof safeTop === 'number' ? safeTop : vp.y + 92;
    const sBot = typeof safeBottom === 'number' ? safeBottom : vp.y + vp.h - 138;
    const pulse = 0.74 + 0.22 * Math.sin(nowMs * 0.0028);
    ctx.strokeStyle = `rgba(253, 224, 71, ${(0.38 * pulse).toFixed(3)})`;
    ctx.lineWidth = 1.8;

    if (direction === 'from_right') {
      const count = 7;
      const startX = vp.x + vp.w - 10;
      const endX = vp.x + vp.w - Math.min(72, vp.w * 0.12);
      const spanH = Math.max(160, sBot - sTop - 40);
      for (let i = 0; i < count; i++) {
        const y = sTop + 20 + (i / (count - 1)) * spanH;
        ctx.beginPath(); ctx.moveTo(startX, y); ctx.lineTo(endX, y); ctx.stroke();
        drawArrowHead(ctx, startX, y, endX, y, 7, `rgba(253, 224, 71, ${(0.78 * pulse).toFixed(3)})`);
      }
      drawPillBadge(ctx, vp.x + vp.w - 50, sTop + 24, '☀ 태양빛', 'rgba(120, 53, 15, 0.90)', 'rgba(253, 224, 71, 0.75)', '#fef08a', FONT_SMALL);
    } else if (direction === 'from_bottom') {
      const count = 7;
      const startY = sBot - 4;
      const endY = sBot - 48;
      for (let i = 0; i < count; i++) {
        const x = vp.x + vp.w * (0.14 + (i / (count - 1)) * 0.72);
        ctx.beginPath(); ctx.moveTo(x, startY); ctx.lineTo(x, endY); ctx.stroke();
        drawArrowHead(ctx, x, startY, x, endY, 7, `rgba(253, 224, 71, ${(0.78 * pulse).toFixed(3)})`);
      }
      drawPillBadge(ctx, vp.x + vp.w * 0.5, sBot - 16, '☀ 태양빛 방향 (남쪽)', 'rgba(120, 53, 15, 0.92)', 'rgba(253, 224, 71, 0.75)', '#fef08a', FONT_SMALL);
    }
    ctx.restore();
  }

  // === MODE 3 INSET: 23.5° Axial Tilt & Solar Incidence Angle Visualizer ===
  function drawSeasonsInsetCard(ctx, vp, state, safeTop) {
    if (vp.w < 540 || vp.h < 340) return;
    const cardW = Math.min(282, vp.w * 0.30);
    const cardH = 278;
    const x = vp.x + vp.w - cardW - 16;
    const y = (typeof safeTop === 'number' ? safeTop : vp.y + 96) + 6;
    const t = state.telemetry;
    const declRad = t.sunDeclDeg * A.DEG;
    const latRad = state.latDeg * A.DEG;

    ctx.save();
    roundRect(ctx, x, y, cardW, cardH, 14);
    ctx.fillStyle = 'rgba(9, 16, 33, 0.90)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.28)';
    ctx.lineWidth = 1.1;
    ctx.stroke();

    ctx.font = FONT_BOLD;
    ctx.fillStyle = '#fde68a';
    ctx.textAlign = 'left'; ctx.textBaseline = 'top';
    ctx.fillText('☀ 23.5° 자전축과 태양빛 입사각', x + 13, y + 11);

    ctx.font = FONT_SUB;
    ctx.fillStyle = '#94a3b8';
    const tiltState = t.sunDeclDeg > 6
      ? '북반구가 태양 쪽으로 기울어짐 (여름)'
      : t.sunDeclDeg < -6
        ? '북반구가 태양 반대쪽으로 기울어짐 (겨울)'
        : '자전축이 태양에 수직 (춘분·추분)';
    ctx.fillText(tiltState, x + 13, y + 29);

    const gx = x + cardW * 0.44;
    const gy = y + 114;
    const gr = 36;
    const rayStartX = x + cardW - 14;
    for (let i = -2; i <= 2; i++) {
      const ry = gy + i * 13;
      ctx.strokeStyle = 'rgba(253, 224, 71, 0.45)';
      ctx.lineWidth = 1.3;
      ctx.beginPath(); ctx.moveTo(rayStartX, ry); ctx.lineTo(gx + gr + 4, ry); ctx.stroke();
      drawArrowHead(ctx, rayStartX, ry, gx + gr + 4, ry, 5.5, 'rgba(253, 224, 71, 0.85)');
    }

    ctx.save();
    ctx.beginPath(); ctx.arc(gx, gy, gr, 0, A.TWO_PI); ctx.clip();
    if (earthOcean2DSprite) ctx.drawImage(earthOcean2DSprite, gx - gr, gy - gr, gr * 2, gr * 2);
    ctx.fillStyle = 'rgba(3, 8, 22, 0.72)';
    ctx.fillRect(gx - gr - 1, gy - gr - 1, gr + 1, gr * 2 + 2);
    ctx.restore();

    ctx.strokeStyle = 'rgba(147, 197, 253, 0.55)';
    ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.arc(gx, gy, gr, 0, A.TWO_PI); ctx.stroke();

    const axX = Math.sin(declRad), axY = -Math.cos(declRad), axLen = gr * 1.32;
    ctx.strokeStyle = '#38bdf8'; ctx.lineWidth = 2.0;
    ctx.beginPath();
    ctx.moveTo(gx - axX * axLen, gy - axY * axLen);
    ctx.lineTo(gx + axX * axLen, gy + axY * axLen);
    ctx.stroke();

    ctx.font = FONT_SUB; ctx.fillStyle = '#7de8ff';
    ctx.textAlign = 'center'; ctx.textBaseline = 'bottom';
    ctx.fillText('N', gx + axX * (axLen + 3), gy + axY * (axLen + 3));

    const eqX = Math.cos(declRad), eqY = Math.sin(declRad);
    ctx.strokeStyle = 'rgba(226, 232, 240, 0.45)'; ctx.lineWidth = 1;
    ctx.setLineDash([3, 3]);
    ctx.beginPath(); ctx.moveTo(gx - eqX * gr, gy - eqY * gr); ctx.lineTo(gx + eqX * gr, gy + eqY * gr); ctx.stroke();
    ctx.setLineDash([]);

    const ox = gx + (Math.cos(latRad) * eqX + Math.sin(latRad) * axX) * gr;
    const oy = gy + (Math.cos(latRad) * eqY + Math.sin(latRad) * axY) * gr;
    ctx.fillStyle = '#fbbf24';
    ctx.beginPath(); ctx.arc(ox, oy, 4.0, 0, A.TWO_PI); ctx.fill();
    ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 1.2; ctx.stroke();

    ctx.strokeStyle = '#fde047'; ctx.lineWidth = 2.2;
    ctx.beginPath(); ctx.moveTo(rayStartX, oy); ctx.lineTo(ox + 3, oy); ctx.stroke();

    const mY = y + 174;
    const barW = cardW - 26;
    const energyPct = Math.round(Math.max(0, Math.sin(t.noonAltDeg * A.DEG)) * 100);

    function drawMetricRow(rowY, label, valText, frac, color) {
      ctx.font = FONT_SUB; ctx.fillStyle = '#cbd5e1';
      ctx.textAlign = 'left'; ctx.textBaseline = 'top';
      ctx.fillText(label, x + 13, rowY);
      ctx.fillStyle = '#f8fafc'; ctx.font = FONT_BOLD; ctx.textAlign = 'right';
      ctx.fillText(valText, x + cardW - 13, rowY - 1);
      roundRect(ctx, x + 13, rowY + 15, barW, 6, 3);
      ctx.fillStyle = 'rgba(148, 163, 184, 0.18)'; ctx.fill();
      roundRect(ctx, x + 13, rowY + 15, Math.max(4, barW * clamp(frac, 0, 1)), 6, 3);
      ctx.fillStyle = color; ctx.fill();
    }

    drawMetricRow(mY, '태양 남중고도', `${t.noonAltDeg.toFixed(1)}°`, t.noonAltDeg / 90, '#fde047');
    drawMetricRow(mY + 32, '낮의 길이', `${t.daylightHours.toFixed(1)}시간`, t.daylightHours / 24, '#38bdf8');
    drawMetricRow(mY + 64, '햇빛 집중도 (에너지)', `${energyPct}%`, energyPct / 100, '#fb923c');
    ctx.restore();
  }

  // === MODE 4 RIGHT (2D TEXTBOOK PANEL): Large Earth-View Moon Phase & Southern Sky Arc ===
  function drawEarthViewMoonDisc(ctx, cx, cy, r, phaseAngleDeg) {
    const a = ((phaseAngleDeg % 360) + 360) % 360;
    const cosP = Math.cos(a * A.DEG);
    const waxing = a <= 180;

    ctx.save();
    ctx.translate(cx, cy);
    ctx.beginPath(); ctx.arc(0, 0, r, 0, A.TWO_PI); ctx.clip();
    if (moonTex2DSprite) ctx.drawImage(moonTex2DSprite, -r, -r, r * 2, r * 2);
    else { ctx.fillStyle = '#e2e8f0'; ctx.fillRect(-r, -r, r * 2, r * 2); }

    ctx.fillStyle = 'rgba(6, 11, 24, 0.90)';
    const termRx = Math.abs(cosP) * (r + 1);
    ctx.beginPath();
    if (waxing) {
      ctx.arc(0, 0, r + 1, Math.PI * 0.5, Math.PI * 1.5);
      ctx.ellipse(0, 0, termRx, r + 1, 0, Math.PI * 1.5, Math.PI * 0.5, cosP < 0);
    } else {
      ctx.arc(0, 0, r + 1, -Math.PI * 0.5, Math.PI * 0.5);
      ctx.ellipse(0, 0, termRx, r + 1, 0, Math.PI * 0.5, Math.PI * 1.5, cosP < 0);
    }
    ctx.closePath();
    ctx.fill();
    ctx.restore();

    ctx.strokeStyle = 'rgba(226, 232, 240, 0.34)';
    ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.arc(cx, cy, r, 0, A.TWO_PI); ctx.stroke();
  }

  function renderMoonPhasePanel(vp, state, nowMs, safeTop, safeBottom) {
    const ctx = overlayCtx;
    ctx.save();
    ctx.beginPath(); ctx.rect(vp.x, vp.y, vp.w, vp.h); ctx.clip();

    const bg = ctx.createLinearGradient(0, vp.y, 0, vp.y + vp.h);
    bg.addColorStop(0, '#040817');
    bg.addColorStop(0.65, '#071128');
    bg.addColorStop(1, '#0b1834');
    ctx.fillStyle = bg;
    ctx.fillRect(vp.x, vp.y, vp.w, vp.h);

    ctx.fillStyle = '#e2ecff';
    for (let i = 0; i < 42; i++) {
      const sx = vp.x + ((i * 97 + 23) % 100) * 0.01 * vp.w;
      const sy = vp.y + ((i * 53 + 11) % 72) * 0.01 * vp.h;
      ctx.globalAlpha = 0.25 + 0.35 * Math.sin(nowMs * 0.002 + i * 1.7);
      ctx.fillRect(sx, sy, i % 3 === 0 ? 2 : 1.3, i % 3 === 0 ? 2 : 1.3);
    }
    ctx.globalAlpha = 1;

    const t = state.telemetry;
    const phaseDeg = t.moonPhaseAngleDeg;
    const cx = vp.x + vp.w * 0.5;
    const topSafe = (typeof safeTop === 'number' ? safeTop : vp.y + 108) + 28;
    const botSafe = (typeof safeBottom === 'number' ? safeBottom : vp.y + vp.h - 148) - 8;
    const availH = Math.max(260, botSafe - topSafe);

    const moonR = clamp(Math.min(vp.w * 0.18, availH * 0.19), 44, 86);
    const moonCy = topSafe + moonR + 10;

    if (starGlow2DSprite) {
      const gs = moonR * 3.4;
      ctx.globalAlpha = 0.15 + (t.moonIllumPct / 100) * 0.45;
      ctx.drawImage(starGlow2DSprite, cx - gs * 0.5, moonCy - gs * 0.5, gs, gs);
      ctx.globalAlpha = 1;
    }

    drawEarthViewMoonDisc(ctx, cx, moonCy, moonR, phaseDeg);

    ctx.font = FONT_SUB;
    ctx.fillStyle = 'rgba(148, 163, 184, 0.72)';
    ctx.textAlign = 'right'; ctx.textBaseline = 'middle';
    ctx.fillText('← 동쪽 가장자리', cx - moonR - 12, moonCy);
    ctx.textAlign = 'left';
    ctx.fillText('서쪽 가장자리 →', cx + moonR + 12, moonCy);

    const infoY = moonCy + moonR + 18;
    ctx.font = 'bold 19px "Pretendard", "Malgun Gothic", sans-serif';
    ctx.fillStyle = '#f8fafc';
    ctx.textAlign = 'center'; ctx.textBaseline = 'top';
    ctx.fillText(t.moonPhaseName, cx, infoY);

    ctx.font = FONT_BOLD;
    ctx.fillStyle = '#7de8ff';
    ctx.fillText(
      `밝은 면 ${t.moonIllumPct}%  ·  태양-지구-달 각도 ${Math.round(phaseDeg)}°  ·  음력 약 ${Math.max(1, Math.round(t.lunarAgeDays + 1))}일`,
      cx, infoY + 25
    );

    ctx.font = FONT_MAIN; ctx.fillStyle = '#fde68a';
    ctx.fillText(`위치: ${t.moonPosDesc}`, cx, infoY + 46);
    ctx.fillStyle = '#cbd5e1';
    ctx.fillText(`관측: ${t.moonSkyDesc}`, cx, infoY + 65);

    const arcTopLimit = infoY + 104;
    const arcY = botSafe - 22;
    const arcR = clamp(Math.min(vp.w * 0.30, arcY - arcTopLimit, 126), 54, 126);
    if (arcY - arcR >= infoY + 86) {
      ctx.strokeStyle = 'rgba(100, 210, 255, 0.58)'; ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.moveTo(cx - arcR - 18, arcY); ctx.lineTo(cx + arcR + 18, arcY); ctx.stroke();

      ctx.strokeStyle = 'rgba(148, 163, 184, 0.30)'; ctx.lineWidth = 1.3;
      ctx.setLineDash([4, 4]);
      ctx.beginPath(); ctx.arc(cx, arcY, arcR, Math.PI, 0); ctx.stroke();
      ctx.setLineDash([]);

      ctx.font = FONT_BOLD; ctx.textBaseline = 'top'; ctx.textAlign = 'center';
      ctx.fillStyle = '#fbbf24'; ctx.fillText(`동 E (${String(t.moonRiseHour).padStart(2, '0')}시 뜸)`, cx - arcR, arcY + 6);
      ctx.fillStyle = '#f87171'; ctx.fillText(`남 S (${String(t.moonCulminateHour).padStart(2, '0')}시 남중)`, cx, arcY - arcR - 16);
      ctx.fillStyle = '#c084fc'; ctx.fillText(`서 W (${String(t.moonSetHour).padStart(2, '0')}시 짐)`, cx + arcR, arcY + 6);

      const hDiff = (((state.solarHour - t.moonCulminateHour + 12) % 24) + 24) % 24 - 12;
      const skyAng = Math.PI * 0.5 - (hDiff / 6) * (Math.PI * 0.5);
      const mx = cx + Math.cos(skyAng) * arcR;
      const my = arcY - Math.sin(skyAng) * arcR;
      if (Math.sin(skyAng) >= -0.02) {
        drawEarthViewMoonDisc(ctx, mx, my, 13, phaseDeg);
        ctx.font = FONT_SUB; ctx.fillStyle = '#fef08a'; ctx.textBaseline = 'bottom';
        ctx.fillText(`현재 ${t.timeStr} 하늘 위치`, mx, my - 16);
      } else {
        ctx.globalAlpha = 0.55;
        drawEarthViewMoonDisc(ctx, cx, arcY - arcR, 11, phaseDeg);
        ctx.globalAlpha = 1;
        ctx.font = FONT_SUB; ctx.fillStyle = '#94a3b8'; ctx.textBaseline = 'bottom';
        ctx.fillText(`현재(${t.timeStr}) 지평선 아래 · 남중 시각 ${String(t.moonCulminateHour).padStart(2, '0')}:00`, cx, arcY - 10);
      }
    }
    ctx.restore();
  }

  // =========================================================================
  // 6. MODE 5 RIGHT: 3D WEBGL TRANSPARENT CELESTIAL DOME RENDERER
  // =========================================================================
  function renderObserverDomeViewport(vp, pose, state, starData, options, nowMs) {
    const R = 1.0;
    const obs = state.observer;
    const latRad = state.latDeg * A.DEG;
    const declRad = state.telemetry.sunDeclDeg * A.DEG;
    const sinD = Math.sin(declRad), cosD = Math.cos(declRad);
    const sinL = Math.sin(latRad), cosL = Math.cos(latRad);

    function sunDomeAtHour(h) {
      const H = ((h - 12) / 24) * A.TWO_PI;
      return [
        -cosD * Math.sin(H) * R,
        (cosL * sinD - sinL * cosD * Math.cos(H)) * R,
        (sinL * sinD + cosL * cosD * Math.cos(H)) * R,
      ];
    }

    function worldDirToDome(d) {
      return [A.vDot(d, obs.east), A.vDot(d, obs.north), A.vDot(d, obs.zenith)];
    }

    // Update Polaris on dome (in-place buffer update -> zero per-frame GPU allocation!)
    const polX = 0, polY = Math.cos(latRad) * R, polZ = Math.sin(latRad) * R;
    domePolarisCore.position.set(polX, polY, polZ);
    domePolarisSprite.position.set(polX, polY, polZ);
    domePolarisSprite.material.opacity = state.latDeg >= 0 ? 0.95 : 0.35;

    if (lastDomePolarisLat !== state.latDeg) {
      lastDomePolarisLat = state.latDeg;
      const pAttr = domePolarisLine.geometry.attributes.position;
      pAttr.setXYZ(0, 0, 0, 0.05);
      pAttr.setXYZ(1, polX, polY, polZ);
      pAttr.needsUpdate = true;
      domePolarisLine.computeLineDistances();
    }

    // Update Sun Day/Night arcs when lat or decl changed
    if (lastDomeLat !== state.latDeg || Math.abs((lastDomeDec ?? 999) - state.telemetry.sunDeclDeg) > 0.08) {
      lastDomeLat = state.latDeg;
      lastDomeDec = state.telemetry.sunDeclDeg;
      const dayPts = [], nightPts = [];
      for (let i = 0; i <= 96; i++) {
        const pt = sunDomeAtHour((i / 96) * 24);
        const v = new THREE.Vector3(pt[0], pt[1], pt[2]);
        if (pt[2] >= -0.01) dayPts.push(v);
        else nightPts.push(v);
      }
      domeSunDayLine.geometry.dispose();
      domeSunDayLine.geometry = new THREE.BufferGeometry().setFromPoints(dayPts.length >= 2 ? dayPts : [new THREE.Vector3(), new THREE.Vector3()]);
      domeSunNightLine.geometry.dispose();
      domeSunNightLine.geometry = new THREE.BufferGeometry().setFromPoints(nightPts.length >= 2 ? nightPts : [new THREE.Vector3(), new THREE.Vector3()]);
      domeSunNightLine.computeLineDistances();

      // Circumpolar ring around Polaris
      const polDir = worldDirToDome(A.E_Z);
      const sampleDir = worldDirToDome(starData.constellations[1].stars[0].dir);
      const cPts = [];
      for (let i = 0; i <= 54; i++) {
        const d = A.rotateAxis(sampleDir, polDir, (i / 54) * A.TWO_PI);
        if (d[2] >= 0) cPts.push(new THREE.Vector3(d[0], d[1], d[2]));
      }
      domeCircumpolarLine.geometry.dispose();
      domeCircumpolarLine.geometry = new THREE.BufferGeometry().setFromPoints(cPts.length >= 2 ? cPts : [new THREE.Vector3(), new THREE.Vector3()]);
    }

    // Update Big Dipper & Cassiopeia live on dome (zero allocation!)
    const dSprites = domeConstGroup.userData.sprites;
    const dLineArr = domeConstGroup.userData.lineArr;
    let spIdx = 0;
    let lVertIdx = 0;
    for (let ci = 1; ci <= 2; ci++) {
      const c = starData.constellations[ci];
      const domePts = c.stars.map((s) => worldDirToDome(s.dir));
      for (let l = 0; l < c.lines.length; l++) {
        const d1 = domePts[c.lines[l][0]], d2 = domePts[c.lines[l][1]];
        if (d1[2] > 0 && d2[2] > 0 && lVertIdx + 2 <= 32) {
          dLineArr[lVertIdx * 3] = d1[0]; dLineArr[lVertIdx * 3 + 1] = d1[1]; dLineArr[lVertIdx * 3 + 2] = d1[2];
          lVertIdx++;
          dLineArr[lVertIdx * 3] = d2[0]; dLineArr[lVertIdx * 3 + 1] = d2[1]; dLineArr[lVertIdx * 3 + 2] = d2[2];
          lVertIdx++;
        }
      }
      for (let si = 0; si < domePts.length; si++) {
        const d = domePts[si];
        if (d[2] <= 0 || spIdx >= dSprites.length) continue;
        const sp = dSprites[spIdx++];
        sp.position.set(d[0], d[1], d[2]);
        sp.visible = true;
      }
    }
    for (let i = spIdx; i < dSprites.length; i++) dSprites[i].visible = false;
    domeConstGroup.userData.lines.geometry.attributes.position.needsUpdate = true;
    domeConstGroup.userData.lines.geometry.setDrawRange(0, lVertIdx);

    // Update Live Sun on Dome
    const curSun = sunDomeAtHour(state.solarHour);
    const isDay = curSun[2] >= 0;
    domeSunMesh.position.set(curSun[0], curSun[1], curSun[2]);
    domeSunCorona.position.copy(domeSunMesh.position);
    domeSunMesh.scale.setScalar(isDay ? 1.0 : 0.6);
    domeSunCorona.scale.setScalar(isDay ? 0.42 : 0.18);
    domeSunCorona.material.opacity = isDay ? 0.95 : 0.32;
    domeSunRayLine.visible = isDay;
    if (isDay) {
      const rAttr = domeSunRayLine.geometry.attributes.position;
      rAttr.setXYZ(0, 0, 0, 0.05);
      rAttr.setXYZ(1, curSun[0], curSun[1], curSun[2]);
      rAttr.needsUpdate = true;
      domeSunRayLine.computeLineDistances();
    }

    // Render 3D WebGL Dome
    const glY = canvasH - (vp.y + vp.h);
    webglRenderer.setViewport(vp.x, glY, vp.w, vp.h);
    webglRenderer.setScissor(vp.x, glY, vp.w, vp.h);
    applyPoseToCamera(domeCamera, vp, pose, options.safeTop, options.safeBottom);
    webglRenderer.render(domeScene, domeCamera);

    // 2D Overlay Labels for Dome
    const ctx = overlayCtx;
    ctx.save();
    ctx.beginPath(); ctx.rect(vp.x, vp.y, vp.w, vp.h); ctx.clip();

    const pPol = projectToOverlay(domeCamera, vp, polX, polY, polZ);
    if (pPol) {
      const polVis = state.latDeg >= 0;
      const lbl = polVis
        ? `★ 북극성 (정면 북쪽 · 고도 ${state.latDeg.toFixed(0)}°)`
        : `★ 북극성 (지평선 아래 ${state.latDeg.toFixed(0)}° · 남반구)`;
      drawPillBadge(ctx, pPol.x, pPol.y - 18, lbl, 'rgba(8, 25, 48, 0.9)', polVis ? 'rgba(56, 189, 248, 0.75)' : 'rgba(148, 163, 184, 0.5)', polVis ? '#7de8ff' : '#cbd5e1', FONT_SMALL);
    }

    const pSun = projectToOverlay(domeCamera, vp, curSun[0], curSun[1], curSun[2]);
    if (pSun) {
      drawPillBadge(
        ctx, pSun.x, pSun.y - 20,
        isDay ? `☀ 태양 (고도 ${state.telemetry.sunAltDeg.toFixed(0)}°)` : '태양 (밤 · 지평선 아래)',
        'rgba(15, 23, 42, 0.88)', isDay ? 'rgba(253, 224, 71, 0.72)' : 'rgba(148, 163, 184, 0.45)',
        isDay ? '#fef08a' : '#94a3b8', FONT_SMALL
      );
    }

    // Directional arrowheads along daytime Sun arc
    const arrowHours = [8.5, 12.0, 15.5];
    for (let i = 0; i < arrowHours.length; i++) {
      const p1 = sunDomeAtHour(arrowHours[i] - 0.35);
      const p2 = sunDomeAtHour(arrowHours[i] + 0.35);
      if (p2[2] > 0.05) {
        const s1 = projectToOverlay(domeCamera, vp, p1[0], p1[1], p1[2]);
        const s2 = projectToOverlay(domeCamera, vp, p2[0], p2[1], p2[2]);
        if (s1 && s2) drawArrowHead(ctx, s1.x, s1.y, s2.x, s2.y, 9, '#fde047');
      }
    }

    const cards = [
      { pos: [0, R * 1.13, 0], text: '북 N (정면 · 북극성)', bg: 'rgba(8, 30, 56, 0.9)', col: '#7de8ff', bd: '#38bdf8' },
      { pos: [R * 1.15, 0, 0], text: '동 E (오른손 · 일출)', bg: 'rgba(69, 32, 8, 0.9)', col: '#fde68a', bd: '#fbbf24' },
      { pos: [-R * 1.15, 0, 0], text: '서 W (왼손 · 일몰)', bg: 'rgba(46, 16, 68, 0.9)', col: '#e9d5ff', bd: '#c084fc' },
      { pos: [0, -R * 1.13, 0], text: '남 S (등 뒤 · 남중)', bg: 'rgba(65, 16, 22, 0.9)', col: '#fecaca', bd: '#f87171' },
    ];
    for (let i = 0; i < cards.length; i++) {
      const c = cards[i];
      const sp = projectToOverlay(domeCamera, vp, c.pos[0], c.pos[1], c.pos[2]);
      if (sp && inVp(sp, vp, 60)) {
        drawPillBadge(ctx, sp.x, sp.y, c.text, c.bg, c.bd, c.col, FONT_SMALL);
      }
    }
    ctx.restore();
  }

  // =========================================================================
  // 7. MAIN 3D WEBGL SCENE VIEWPORT RENDERER
  // =========================================================================
  function renderSceneViewport(vp, pose, state, starData, options, otherPose, nowMs) {
    if (!initialized) return;

    if (pose.isDome) {
      renderObserverDomeViewport(vp, pose, state, starData, options, nowMs);
      return;
    }

    const sb = pose.surfaceBlend;
    const earthPos = state.bodies.earth.pos;
    const obs = state.observer;
    const ecc = state.visualEcc;
    const earthScale = options.earthScaleMult || 1.0;

    // 1. Update World Transforms for this viewport
    rebuildEllipticalOrbit(ecc);

    earthOrbitGroup.position.set(earthPos[0], earthPos[1], earthPos[2]);
    earthSpinGroup.rotation.y = state.gmst;
    earthSpinGroup.scale.setScalar(earthScale);
    earthAxisGroup.scale.setScalar(earthScale);
    earthRotArcGroup.rotation.y = state.lst;

    const ec = state.eclipse;
    const solarCov = ec ? ec.solarCoverage : 0;
    const lunarCov = ec ? ec.lunarUmbraCoverage : 0;
    const isMoonSys = pose.focusName === 'moon_sys';
    const isEclipseSys = pose.focusName === 'eclipse_sys';

    // Sun position blends smoothly: Space [0,0,0] -> Surface obsWorldPos + realSunDir * 118 (0.00° arc mismatch!)
    const sunSpace = _vTmp1.set(0, 0, 0);
    const sunSurf = _vTmp2.set(
      obs.worldPos[0] + state.realSunDir[0] * SUN_SURFACE_DIST,
      obs.worldPos[1] + state.realSunDir[1] * SUN_SURFACE_DIST,
      obs.worldPos[2] + state.realSunDir[2] * SUN_SURFACE_DIST
    );
    sunGroup.position.lerpVectors(sunSpace, sunSurf, sb);
    sunMesh.rotation.y = nowMs * 0.00014;
    const isEclipseSolarView = pose.presetId === 'eclipse_solar_sky' || solarCov > 0.01;
    const wideFovBoost = (!isEclipseSolarView && sb > 0.5)
      ? clamp((pose.fov - 62) / 70, 0, 1)
      : 0;
    const surfSunBase = isEclipseSolarView ? 0.29 : (0.36 + wideFovBoost * 0.14);
    const sunScale = THREE.MathUtils.lerp(1.0, surfSunBase, sb);
    sunMesh.scale.setScalar(sunScale);

    // During Solar Eclipse totality on Earth surface, dim yellow glare & bloom pearly corona + diamond ring!
    const eclipseBloom = sb * smoothstep(0.68, 0.99, solarCov);
    const horizonGlow = (!isEclipseSolarView && sb > 0.5)
      ? (1 - smoothstep(0, 16, Math.abs(state.telemetry.sunAltDeg - 2)))
      : 0;
    sunCorona.material.opacity = 1.0 - eclipseBloom * 0.78;
    if (horizonGlow > 0.05) {
      sunCorona.material.color.setRGB(1.0, 1.0 - horizonGlow * 0.34, 1.0 - horizonGlow * 0.62);
    } else {
      sunCorona.material.color.setHex(0xffffff);
    }
    const coronaMult = 5.2 + wideFovBoost * 1.4 + horizonGlow * 1.6;
    sunCorona.scale.set(A.SUN_RADIUS * coronaMult * sunScale, A.SUN_RADIUS * coronaMult * sunScale, 1);

    eclipseCoronaSprite.visible = eclipseBloom > 0.01;
    eclipseCoronaSprite.material.opacity = eclipseBloom * 0.98;
    const coronaScale = A.SUN_RADIUS * sunScale * (4.2 + eclipseBloom * 2.4);
    eclipseCoronaSprite.scale.set(coronaScale, coronaScale, 1);

    // Diamond Ring glint right before & after totality (coverage 0.86 ~ 0.992)
    const diamondFlash = sb * (solarCov > 0.86 && solarCov < 0.992
      ? Math.sin(((solarCov - 0.86) / 0.132) * Math.PI)
      : 0);
    diamondRingSprite.visible = diamondFlash > 0.02;
    if (diamondRingSprite.visible) {
      // Place glint on Sun limb opposite the Moon's offset from Sun
      const offX = state.realSunDir[0] - state.bodies.moon.dir[0];
      const offY = state.realSunDir[1] - state.bodies.moon.dir[1];
      const offZ = state.realSunDir[2] - state.bodies.moon.dir[2];
      const offLen = Math.hypot(offX, offY, offZ) || 1;
      const limbR = A.SUN_RADIUS * sunScale * 1.04;
      diamondRingSprite.position.set((offX / offLen) * limbR, (offY / offLen) * limbR, (offZ / offLen) * limbR);
      diamondRingSprite.material.opacity = diamondFlash * 0.96;
      const dSc = 5.5 + diamondFlash * 6.5;
      diamondRingSprite.scale.set(dSc, dSc, 1);
    }

    // Celestial sphere blends center: Space [0,0,0] -> Surface obsWorldPos (0.00° Polaris parallax!)
    celestialGroup.position.set(obs.worldPos[0] * sb, obs.worldPos[1] * sb, obs.worldPos[2] * sb);

    // Polaris subtle pulse
    const pulse = 1 + Math.sin(nowMs * 0.0034) * 0.08;
    polarisSprite.scale.set(74 * SKY_SCALE * pulse, 74 * SKY_SCALE * pulse, 1);

    // Observer local basis quaternion: +X = East, +Y = Zenith, +Z = South (-Z = North)
    _vR.set(obs.east[0], obs.east[1], obs.east[2]);
    _vU.set(obs.zenith[0], obs.zenith[1], obs.zenith[2]);
    _vB.set(obs.south[0], obs.south[1], obs.south[2]);
    _m4.makeBasis(_vR, _vU, _vB);
    _qTmp.setFromRotationMatrix(_m4);

    // Local Planetarium Horizon Dome
    surfaceDomeGroup.position.set(obs.worldPos[0], obs.worldPos[1], obs.worldPos[2]);
    surfaceDomeGroup.quaternion.copy(_qTmp);
    surfaceDomeGroup.visible = sb > 0.02;
    surfaceDomeGroup.scale.setScalar(THREE.MathUtils.lerp(0.18, 1.0, sb));
    groundMat.opacity = sb * (options.xraySky ? 0.68 : 0.94);

    // Space Observer Avatar on Earth Globe
    const avatarDist = A.EARTH_RADIUS * earthScale;
    spaceAvatarGroup.position.set(
      earthPos[0] + obs.zenith[0] * avatarDist,
      earthPos[1] + obs.zenith[1] * avatarDist,
      earthPos[2] + obs.zenith[2] * avatarDist
    );
    spaceAvatarGroup.quaternion.copy(_qTmp);
    spaceAvatarGroup.scale.setScalar(earthScale * 0.92);
    avatarCompassGroup.visible = !!options.showObserverCompass;
    avatarViewCone.visible = !options.showObserverCompass;
    if (otherPose && otherPose.isSurface && typeof otherPose.lookAz === 'number') {
      avatarViewCone.rotation.set(Math.PI / 2 + (otherPose.lookAlt || 0), -(otherPose.lookAz || 0), 0);
    }

    // Moon position & exact GLSL parallel-Sun phase + tidal lock + Blood Moon umbra shader
    const mDir = state.bodies.moon.dir;
    // In Mode 6 eclipse_space, visually amplify the 5.1° vertical Z-tilt (2.4x) so missing Earth's shadow cone is unmistakable!
    const spaceTiltMult = (isEclipseSys && state.moonInclinationRad > 0.01) ? 2.4 : 1.0;
    const moonSpace = _vTmp1.set(
      earthPos[0] + mDir[0] * A.MOON_ORBIT_RADIUS,
      earthPos[1] + mDir[1] * A.MOON_ORBIT_RADIUS,
      earthPos[2] + mDir[2] * A.MOON_ORBIT_RADIUS * spaceTiltMult
    );
    const moonSurf = _vTmp2.set(
      obs.worldPos[0] + mDir[0] * MOON_SURFACE_DIST,
      obs.worldPos[1] + mDir[1] * MOON_SURFACE_DIST,
      obs.worldPos[2] + mDir[2] * MOON_SURFACE_DIST
    );
    moonGroup.position.lerpVectors(moonSpace, moonSurf, sb);

    // Tidally lock Moon's near-side (+X = u=0.5 maria) toward Earth (-mDir), +Y toward Ecliptic North
    const mx = _vTmp1.set(-mDir[0], -mDir[1], -mDir[2]).normalize();
    const mUpHint = _vTmp3.set(0, 0, 1);
    const mz = _vTmp2.crossVectors(mx, mUpHint).normalize();
    const my = _vU.crossVectors(mz, mx).normalize();
    _m4.makeBasis(mx, my, mz);
    moonMesh.quaternion.setFromRotationMatrix(_m4);

    // Exact parallel Sun illumination & Lunar Eclipse Umbra/Penumbra shader uniforms
    const toSunSpace = _vTmp1.set(-earthPos[0], -earthPos[1], -earthPos[2]).normalize();
    const toSunSurf = _vTmp2.set(state.realSunDir[0], state.realSunDir[1], state.realSunDir[2]);
    moonShaderMat.uniforms.uSunDir.value.lerpVectors(toSunSpace, toSunSurf, sb).normalize();
    moonShaderMat.uniforms.uMoonDir.value.set(mDir[0], mDir[1], mDir[2]).normalize();
    const antiSunDot = -moonShaderMat.uniforms.uMoonDir.value.dot(moonShaderMat.uniforms.uSunDir.value);
    moonShaderMat.uniforms.uEclipseOn.value = antiSunDot > 0.94 ? 1.0 : 0.0;

    const moonScale = isMoonSys ? 1.55 : (isEclipseSys ? 1.15 : THREE.MathUtils.lerp(1.0, 0.62, sb));
    moonMesh.scale.setScalar(moonScale);
    const phaseFrac = state.telemetry.moonIllumPct / 100;
    // Tint halo copper-red during Blood Moon totality, hide halo during Solar Eclipse so dark disc stays crisp!
    moonHalo.material.opacity = (1 - solarCov) * (0.08 + phaseFrac * 0.44 * (1 - lunarCov * 0.55));
    moonHalo.material.color.setHex(lunarCov > 0.5 ? 0xd94826 : 0xffffff);
    moonHalo.scale.setScalar(10.2 * moonScale);

    // Visibility blending between Surface Mode and Space Mode
    const globeVis = 1 - smoothstep(0.42, 0.92, sb);
    earthMesh.visible = globeVis > 0.01;
    earthMat.opacity = globeVis;
    earthAtmoMesh.visible = globeVis > 0.05;
    spaceAvatarGroup.visible = globeVis > 0.05 && !isMoonSys && !isEclipseSys;
    earthAxisGroup.visible = options.showGuides && globeVis > 0.05 && !isEclipseSys;
    earthRotArcGroup.visible = !!options.showDirectionArrows || (globeVis > 0.2 && pose.focusName === 'earth');

    // 3D Eclipse Shadow Cones (Earth Umbra/Penumbra + Moon Umbra/Penumbra + Shadow Spot on Earth!)
    const showShadowCones = globeVis > 0.1 && (isEclipseSys || !!options.showEclipseCones);
    earthShadowGroup.visible = showShadowCones;
    if (showShadowCones) {
      const awaySun = _vTmp1.set(earthPos[0], earthPos[1], earthPos[2]).normalize();
      earthShadowGroup.quaternion.setFromUnitVectors(VEC_UP_Y, awaySun);
      earthShadowGroup.scale.setScalar(earthScale);
    }

    const showMoonCone = showShadowCones && options.showMoon !== false && (A.vDot(mDir, state.realSunDir) > 0.4);
    moonShadowGroup.visible = showMoonCone;
    if (showMoonCone) {
      const awaySun = _vTmp1.set(earthPos[0], earthPos[1], earthPos[2]).normalize();
      moonShadowGroup.quaternion.setFromUnitVectors(VEC_UP_Y, awaySun);
    }

    const showEarthSpot = globeVis > 0.1 && options.showMoon !== false && solarCov > 0.04;
    earthEclipseSpot.visible = showEarthSpot;
    if (showEarthSpot) {
      const toSunN = _vTmp1.set(-earthPos[0], -earthPos[1], -earthPos[2]).normalize();
      const spotR = A.EARTH_RADIUS * earthScale + 0.18;
      // Offset spot slightly in Z/perp according to Moon's angular offset from Sun
      const perpX = mDir[0] - toSunN.x;
      const perpY = mDir[1] - toSunN.y;
      const perpZ = mDir[2] - toSunN.z;
      const spotDir = _vTmp2.set(toSunN.x + perpX * 2.2, toSunN.y + perpY * 2.2, toSunN.z + perpZ * 2.2).normalize();
      earthEclipseSpot.position.copy(spotDir).multiplyScalar(spotR);
      earthEclipseSpot.lookAt(earthPos[0] + spotDir.x * 50, earthPos[1] + spotDir.y * 50, earthPos[2] + spotDir.z * 50);
      earthEclipseSpot.material.opacity = clamp(solarCov * 0.95, 0, 0.95);
      earthEclipseSpot.scale.setScalar(earthScale * (0.65 + solarCov * 0.45));
    }

    // Mode 6 Ecliptic (0°) vs Tilted Lunar Orbit Reference Ring
    eclipseOrbitRefGroup.visible = isEclipseSys && globeVis > 0.1 && options.showMoon !== false;
    if (eclipseOrbitRefGroup.visible) {
      const R = A.MOON_ORBIT_RADIUS;
      const inc = state.moonInclinationRad;
      const node = state.moonNodeLonRad;
      for (let i = 0; i <= 96; i++) {
        const a = (i / 96) * A.TWO_PI;
        const sinZ = Math.sin(a - node) * Math.sin(inc);
        const cosZ = Math.sqrt(Math.max(0, 1 - sinZ * sinZ));
        eclipseTiltedRingArr[i * 3] = Math.cos(a) * cosZ * R;
        eclipseTiltedRingArr[i * 3 + 1] = Math.sin(a) * cosZ * R;
        eclipseTiltedRingArr[i * 3 + 2] = sinZ * R * spaceTiltMult;
      }
      eclipseTiltedRingLine.geometry.attributes.position.needsUpdate = true;
    }

    const showOrbitGuides = options.showGuides && globeVis > 0.05 && pose.focusName === 'sun';
    orbitGuidesGroup.visible = showOrbitGuides;
    spaceZodiacGroup.visible = showOrbitGuides;

    if (showOrbitGuides) {
      // Update Earth trailing ribbon along ellipse (cached when paused!)
      orbitTrailLine.visible = !!options.showTrails;
      if (options.showTrails && (lastOrbitTrailEcc !== ecc || lastOrbitTrailDay === null || Math.abs(state.dayNumber - lastOrbitTrailDay) > 0.02)) {
        lastOrbitTrailDay = state.dayNumber;
        lastOrbitTrailEcc = ecc;
        const segs = 40;
        const trailDays = 56;
        for (let i = 0; i <= segs; i++) {
          const d = state.dayNumber - (1 - i / segs) * trailDays;
          const pt = A.computeEarthOrbit(d, ecc).pos;
          orbitTrailArr[i * 3] = pt[0];
          orbitTrailArr[i * 3 + 1] = pt[1];
          orbitTrailArr[i * 3 + 2] = pt[2];
        }
        orbitTrailLine.geometry.attributes.position.needsUpdate = true;
      }

      // Live Sun <-> Earth dashed beam
      const sePos = sunEarthLine.geometry.attributes.position;
      sePos.setXYZ(0, 0, 0, 0);
      sePos.setXYZ(1, earthPos[0], earthPos[1], earthPos[2]);
      sePos.needsUpdate = true;
      sunEarthLine.computeLineDistances();
    }

    const showMoon = options.showMoon !== false;
    moonGroup.visible = showMoon;

    // Moon orbit ring & Mode 4 stations (flatten ring in flatMoonOrbit Mode 4; Mode 6 uses eclipseOrbitRefGroup!)
    moonOrbitRingGroup.visible = showMoon && !isEclipseSys && globeVis > 0.05 && (isMoonSys || (options.showGuides && pose.focusName !== 'sun_earth'));
    moonOrbitRingGroup.scale.z = isMoonSys ? 0.001 : 1.0;
    moonOrbit8Group.visible = showMoon && isMoonSys;
    moonOrbitTrailLine.visible = showMoon && isMoonSys && !!options.showTrails;
    if (isMoonSys) {
      const activeAng = state.telemetry.moonPhaseAngleDeg;
      if (lastMoonSysPhase === null || Math.abs(activeAng - lastMoonSysPhase) > 0.02 || Math.abs(state.earthLon - (lastMoonSysEarthLon || 0)) > 1e-4) {
        lastMoonSysPhase = activeAng;
        lastMoonSysEarthLon = state.earthLon;
        const toSun = A.vNorm(A.vSub(state.bodies.sun.pos, earthPos));
        const perpSun = A.vNorm(A.vCross([0, 0, 1], toSun));
        const mR = A.MOON_ORBIT_RADIUS;
        for (let i = 0; i < 8; i++) {
          const ph = Catalog.MOON_PHASES[i];
          const rad = ph.angleDeg * A.DEG;
          const dot = moonOrbit8Group.children[i];
          dot.position.set(
            toSun[0] * Math.cos(rad) * mR + perpSun[0] * Math.sin(rad) * mR,
            toSun[1] * Math.cos(rad) * mR + perpSun[1] * Math.sin(rad) * mR,
            toSun[2] * Math.cos(rad) * mR + perpSun[2] * Math.sin(rad) * mR
          );
          let diff = Math.abs(activeAng - ph.angleDeg);
          if (diff > 180) diff = 360 - diff;
          dot.material.color.setHex(diff < 18 ? 0xfde047 : 0x94a3b8);
          dot.scale.setScalar(diff < 18 ? 1.5 : 0.9);
        }
        if (options.showTrails) {
          const mSegs = 28;
          const phaseRad = activeAng * A.DEG;
          const trailArc = 58 * A.DEG;
          for (let i = 0; i <= mSegs; i++) {
            const a = phaseRad - (1 - i / mSegs) * trailArc;
            moonOrbitTrailArr[i * 3] = toSun[0] * Math.cos(a) * mR + perpSun[0] * Math.sin(a) * mR;
            moonOrbitTrailArr[i * 3 + 1] = toSun[1] * Math.cos(a) * mR + perpSun[1] * Math.sin(a) * mR;
            moonOrbitTrailArr[i * 3 + 2] = toSun[2] * Math.cos(a) * mR + perpSun[2] * Math.sin(a) * mR;
          }
          moonOrbitTrailLine.geometry.attributes.position.needsUpdate = true;
        }
      }
    }

    // Cross-Viewport Sightline (Mode 1 right panel)
    const showCross = !!(otherPose && sb < 0.35 && otherPose.surfaceBlend > 0.5 && !isMoonSys);
    crossSightGroup.visible = showCross;
    if (showCross) {
      const fDir = otherPose.basis.forward;
      const rayLen = pose.focusName === 'sun' ? 185 : 54;
      const cPos = crossSightLine.geometry.attributes.position;
      cPos.setXYZ(0, earthPos[0], earthPos[1], earthPos[2]);
      cPos.setXYZ(1, earthPos[0] + fDir[0] * rayLen, earthPos[1] + fDir[1] * rayLen, earthPos[2] + fDir[2] * rayLen);
      cPos.needsUpdate = true;
      crossSightLine.computeLineDistances();

      crossSightCone.position.set(earthPos[0], earthPos[1], earthPos[2]);
      crossSightCone.scale.setScalar(pose.focusName === 'sun' ? 2.4 : 0.72);
      _vTmp1.set(fDir[0], fDir[1], fDir[2]).normalize();
      crossSightCone.quaternion.setFromUnitVectors(VEC_NEG_Y, _vTmp1);
    }

    // Display toggles
    constellationsGroup.visible = !!options.showConstellations;
    celestialGuidesGroup.visible = !!options.showGuides && (sb > 0.15 || pose.focusName === 'sun_earth');
    sunPathGroup.visible = !!options.showSunPath && sb > 0.15;
    trailsGroup.visible = !!options.showTrails && sb > 0.15;
    moonTrail.line.visible = showMoon;
    updateSunPaths(state.latDeg, state.telemetry.sunDeclDeg, false);

    // Daytime atmospheric sky dome (plummets to eerie twilight/night during Total Solar Eclipse -> stars appear!)
    const sunAltDeg = state.telemetry.sunAltDeg;
    if (sb > 0.18) {
      const eclipseDarken = 1.0 - smoothstep(0.45, 1.0, solarCov) * 0.96;
      const dayFactor = clamp((sunAltDeg + 6) / 28, 0, 1) * eclipseDarken;
      const twilightBand = (1 - smoothstep(0, 11, Math.abs(sunAltDeg - 1.5))) * eclipseDarken;
      if (options.xraySky) {
        daySkyMat.opacity = Math.max(dayFactor * 0.24, twilightBand * 0.22) * sb;
        daySkyMat.color.setHex(twilightBand > 0.45 && sunAltDeg < 8 ? 0x6b3a4a : 0x1b56a8);
      } else {
        daySkyMat.opacity = Math.max(dayFactor * 0.86, twilightBand * 0.56) * sb;
        daySkyMat.color.setHex(
          solarCov > 0.7
            ? 0x162447
            : (twilightBand > 0.45 && sunAltDeg < 9 ? 0x8a4538 : (sunAltDeg < 6 ? 0x162447 : 0x2a7de1))
        );
      }
    } else {
      daySkyMat.opacity = 0;
    }

    // 2. Render 3D WebGL Scene in this viewport
    const glY = canvasH - (vp.y + vp.h);
    webglRenderer.setViewport(vp.x, glY, vp.w, vp.h);
    webglRenderer.setScissor(vp.x, glY, vp.w, vp.h);
    applyPoseToCamera(camera, vp, pose, options.safeTop, options.safeBottom);
    webglRenderer.render(scene, camera);

    // 3. Render Crisp 2D Overlay Labels & Diagrams for this viewport
    drawViewportOverlay(vp, pose, state, starData, options, nowMs);
  }

  // =========================================================================
  // 8. 2D PROJECTED LABELS & MISSION OVERLAYS
  // =========================================================================
  function drawViewportOverlay(vp, pose, state, starData, options, nowMs) {
    const ctx = overlayCtx;
    const sb = pose.surfaceBlend;
    const earthPos = state.bodies.earth.pos;
    const obs = state.observer;
    const t = state.telemetry;
    const sTop = typeof options.safeTop === 'number' ? options.safeTop : vp.y + 98;
    const sBot = typeof options.safeBottom === 'number' ? options.safeBottom : vp.y + vp.h - 140;

    ctx.save();
    ctx.beginPath(); ctx.rect(vp.x, vp.y, vp.w, vp.h); ctx.clip();

    // A. Polaris Label (+ South Celestial Pole if in Southern Hemisphere)
    {
      const px = celestialGroup.position.x + polarisCore.position.x;
      const py = celestialGroup.position.y + polarisCore.position.y;
      const pz = celestialGroup.position.z + polarisCore.position.z;
      const pPol = projectToOverlay(camera, vp, px, py, pz);
      if (pPol && inVp(pPol, vp, 40) && pose.focusName !== 'moon_sys' && pose.focusName !== 'eclipse_sys') {
        const lbl = sb > 0.5
          ? `★ 북극성 (고도 ${t.polarisAltDeg >= 0 ? t.polarisAltDeg.toFixed(1) + '°' : '지평선 아래'})`
          : '★ 북극성';
        drawPillBadge(ctx, pPol.x, pPol.y - 18, lbl, 'rgba(10, 26, 48, 0.84)', 'rgba(125, 232, 255, 0.65)', '#fff3b0', FONT_SMALL);
      }

      if (sb > 0.45 && state.latDeg <= 15) {
        const sx = celestialGroup.position.x + scpMarker.position.x;
        const sy = celestialGroup.position.y + scpMarker.position.y;
        const sz = celestialGroup.position.z + scpMarker.position.z;
        const pScp = projectToOverlay(camera, vp, sx, sy, sz);
        if (pScp && inVp(pScp, vp, 30)) {
          drawPillBadge(ctx, pScp.x, pScp.y - 16, `천구의 남극 (고도 ${(-state.latDeg).toFixed(1)}°)`, 'rgba(30, 14, 52, 0.84)', 'rgba(196, 181, 253, 0.65)', '#e9d5ff', FONT_SMALL);
        }
      }
    }

    // B. Constellation Labels (skip below-horizon clutter on Earth surface!)
    if (options.showConstellations && pose.focusName !== 'moon_sys' && pose.focusName !== 'eclipse_sys') {
      const baseAlpha = sb > 0.35 ? 0.90 : 0.42;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'bottom';
      for (let ci = 0; ci < starData.constellations.length; ci++) {
        const c = starData.constellations[ci];
        if (c.id === 'umi') continue;
        const anchor = c.stars[c.labelAt || 0];
        let horizFade = 1.0;
        if (sb > 0.5) {
          const altDot = A.vDot(anchor.dir, obs.zenith);
          if (altDot < -0.02) continue;
          horizFade = smoothstep(-0.02, 0.08, altDot);
        }
        const wx = celestialGroup.position.x + anchor.dir[0] * SKY_RADIUS * 0.985;
        const wy = celestialGroup.position.y + anchor.dir[1] * SKY_RADIUS * 0.985;
        const wz = celestialGroup.position.z + anchor.dir[2] * SKY_RADIUS * 0.985;
        const pLbl = projectToOverlay(camera, vp, wx, wy, wz);
        if (!pLbl || !inVp(pLbl, vp, -10)) continue;
        if (pLbl.y < sTop + 14 || pLbl.y > sBot - 14) continue;

        const alpha = (baseAlpha * horizFade).toFixed(2);
        ctx.font = (c.group === 'north' || c.group === 'south') ? FONT_BOLD : FONT_SMALL;
        ctx.fillStyle = c.group === 'north'
          ? `rgba(125, 232, 255, ${alpha})`
          : c.group === 'south'
            ? `rgba(216, 180, 254, ${alpha})`
            : c.group === 'zodiac'
              ? `rgba(253, 224, 71, ${(baseAlpha * horizFade * 0.92).toFixed(2)})`
              : `rgba(199, 210, 254, ${alpha})`;
        ctx.fillText(c.nameKo, pLbl.x, pLbl.y - 10);
      }
    }

    // C. Sun Label
    const hideEclipseOverlapLabels = pose.presetId === 'eclipse_solar_sky' || pose.presetId === 'eclipse_lunar_sky';
    if (pose.presetId !== 'sun_earth' && pose.focusName !== 'moon_sys' && pose.focusName !== 'eclipse_sys' && !hideEclipseOverlapLabels) {
      const pSun = projectToOverlay(camera, vp, sunGroup.position.x, sunGroup.position.y, sunGroup.position.z);
      if (pSun && inVp(pSun, vp, 40)) {
        let lbl = '☀ 태양';
        let sunAlpha = 1.0;
        if (sb > 0.5) {
          const sa = t.sunAltDeg;
          if (sa >= -3 && sa <= 9 && state.solarHour < 12) lbl = '🌅 태양 (동쪽 일출)';
          else if (sa >= -3 && sa <= 9 && state.solarHour >= 12) lbl = '🌇 태양 (서쪽 일몰)';
          else if (sa < -3) { lbl = `☀ 태양 (${sa.toFixed(0)}° · 지평선 아래)`; sunAlpha = options.xraySky ? 0.65 : 0.35; }
          else lbl = `☀ 태양 (+${sa.toFixed(0)}°)`;
        } else if (pose.focusName === 'sun') {
          lbl = '☀ 태양 (타원 초점)';
        }
        ctx.globalAlpha = sunAlpha;
        drawPillBadge(ctx, pSun.x, pSun.y - 22, lbl, 'rgba(38, 22, 6, 0.84)', 'rgba(253, 224, 71, 0.65)', '#fef08a', FONT_SMALL);
        ctx.globalAlpha = 1;
      }
    }

    // D. Moon Label
    if (options.showMoon !== false && !hideEclipseOverlapLabels) {
      const pMoon = projectToOverlay(camera, vp, moonGroup.position.x, moonGroup.position.y, moonGroup.position.z);
      if (pMoon && inVp(pMoon, vp, 40) && (sb > 0.45 || pose.focusName === 'moon_sys' || pose.focusName === 'eclipse_sys' || pose.focusName === 'earth')) {
        const belowSurf = sb > 0.5 && t.moonAltDeg < -2;
        const mLbl = sb > 0.5
          ? (belowSurf ? `🌙 달 (${t.moonShortName} · 지평선 아래)` : `🌙 달 · ${t.moonShortName} (${t.moonIllumPct}%)`)
          : `🌙 달 (${t.moonShortName})`;
        ctx.globalAlpha = belowSurf ? (options.xraySky ? 0.62 : 0.35) : 1.0;
        drawPillBadge(ctx, pMoon.x, pMoon.y + 20, mLbl, 'rgba(15, 23, 46, 0.86)', 'rgba(186, 214, 255, 0.55)', '#e2ecff', FONT_SMALL);
        ctx.globalAlpha = 1;
      }
    }

    // D2. Mode 6 Eclipse Space Overlay (Parallel Sun Rays + Umbra/Penumbra Labels)
    if (pose.focusName === 'eclipse_sys') {
      drawParallelSunRays(ctx, vp, 'from_right', nowMs, sTop, sBot);
      const awaySun = A.vNorm(earthPos);
      const pUmb = projectToOverlay(camera, vp, earthPos[0] + awaySun[0] * 34, earthPos[1] + awaySun[1] * 34, earthPos[2] + 3.2);
      if (pUmb && inVp(pUmb, vp, 40)) {
        drawPillBadge(ctx, pUmb.x, pUmb.y, '지구 본그림자 (Umbra)', 'rgba(60, 12, 18, 0.88)', 'rgba(248, 113, 113, 0.7)', '#fecaca', FONT_SUB);
      }
      const pPen = projectToOverlay(camera, vp, earthPos[0] + awaySun[0] * 36, earthPos[1] + awaySun[1] * 36, earthPos[2] - 11.5);
      if (pPen && inVp(pPen, vp, 40)) {
        drawPillBadge(ctx, pPen.x, pPen.y, '지구 반그림자 (Penumbra)', 'rgba(15, 23, 42, 0.86)', 'rgba(148, 163, 184, 0.55)', '#cbd5e1', FONT_SUB);
      }
      if (state.eclipse && state.eclipse.solarCoverage > 0.08) {
        const toSun = A.vScale(awaySun, -1);
        const pSpot = projectToOverlay(camera, vp, earthPos[0] + toSun[0] * 14, earthPos[1] + toSun[1] * 14, earthPos[2] - 5.5);
        if (pSpot && inVp(pSpot, vp, 50)) {
          drawPillBadge(ctx, pSpot.x, pSpot.y, '🌑 달 본그림자 → 지구 표면 투영', 'rgba(30, 14, 52, 0.9)', 'rgba(192, 132, 252, 0.72)', '#f3e8ff', FONT_SUB);
        }
      }
      if (state.moonInclinationRad > 0.01) {
        drawPillBadge(ctx, vp.x + vp.w * 0.5, sBot - 18, '📐 백도 5.1° 기울기 ON: 달이 그림자 위/아래로 비껴가 식이 일어나지 않음', 'rgba(30, 41, 59, 0.92)', 'rgba(251, 191, 36, 0.72)', '#fde68a', FONT_SMALL);
      }
    }

    // D3. Live Eclipse Stage Banner on Telescope View (or whenever an eclipse happens on Earth Sky!)
    if (sb > 0.5 && state.eclipse && (hideEclipseOverlapLabels || state.eclipse.solarStage !== 'none' || state.eclipse.lunarStage !== 'none')) {
      const ec = state.eclipse;
      const isSolar = ec.solarStage !== 'none';
      const isLunar = ec.lunarStage !== 'none';
      let badgeTxt = ec.label;
      let bg = 'rgba(15, 23, 42, 0.88)';
      let bd = 'rgba(148, 163, 184, 0.55)';
      let fg = '#e2e8f0';
      if (isSolar) {
        bg = ec.solarStage === 'totality' ? 'rgba(15, 10, 35, 0.94)' : 'rgba(55, 28, 8, 0.92)';
        bd = ec.solarStage === 'totality' ? '#e0f2fe' : '#fbbf24';
        fg = ec.solarStage === 'totality' ? '#ffffff' : '#fef08a';
      } else if (isLunar) {
        bg = ec.lunarStage === 'totality' ? 'rgba(68, 12, 12, 0.94)' : 'rgba(30, 18, 42, 0.90)';
        bd = ec.lunarStage === 'totality' ? '#f87171' : '#c084fc';
        fg = ec.lunarStage === 'totality' ? '#fecaca' : '#e9d5ff';
      } else if (pose.presetId === 'eclipse_solar_sky') {
        badgeTxt = state.moonInclinationRad > 0.01 ? '☀ 일식 불발 (달이 백도 5.1° 위로 비껴감)' : `☀ 태양 (달 이각 ${ec.solarSepDeg.toFixed(1)}°)`;
      } else if (pose.presetId === 'eclipse_lunar_sky') {
        badgeTxt = state.moonInclinationRad > 0.01 ? '🌕 월식 불발 (달이 지구 그림자 밖으로 비껴감)' : `🌕 보름달 (그림자 이각 ${ec.lunarSepDeg.toFixed(1)}°)`;
      }
      drawPillBadge(ctx, vp.x + vp.w * 0.5, sBot - 18, badgeTxt, bg, bd, fg, FONT_BOLD);
    }

    // E. Space-Mode Labels (Earth, Observer, Seasons, Perihelion/Aphelion, Space Zodiac)
    if (sb < 0.4) {
      const pE = projectToOverlay(camera, vp, earthPos[0], earthPos[1], earthPos[2]);
      if (pE && inVp(pE, vp, 40) && !options.hideEarthLabel && pose.focusName !== 'moon_sys') {
        drawPillBadge(ctx, pE.x, pE.y + 26, '🌍 지구', 'rgba(10, 26, 48, 0.84)', 'rgba(96, 205, 255, 0.55)', '#8ee3ff', FONT_SMALL);
      }

      if (spaceAvatarGroup.visible) {
        const pObs = projectToOverlay(
          camera, vp,
          spaceAvatarGroup.position.x + obs.zenith[0] * 2.5,
          spaceAvatarGroup.position.y + obs.zenith[1] * 2.5,
          spaceAvatarGroup.position.z + obs.zenith[2] * 2.5
        );
        if (pObs && inVp(pObs, vp, 40)) {
          if (options.showObserverCompass) {
            const pN = projectToOverlay(camera, vp, spaceAvatarGroup.position.x + obs.north[0] * 7.2, spaceAvatarGroup.position.y + obs.north[1] * 7.2, spaceAvatarGroup.position.z + obs.north[2] * 7.2);
            const pEast = projectToOverlay(camera, vp, spaceAvatarGroup.position.x + obs.east[0] * 6.5, spaceAvatarGroup.position.y + obs.east[1] * 6.5, spaceAvatarGroup.position.z + obs.east[2] * 6.5);
            const pWest = projectToOverlay(camera, vp, spaceAvatarGroup.position.x + obs.west[0] * 6.5, spaceAvatarGroup.position.y + obs.west[1] * 6.5, spaceAvatarGroup.position.z + obs.west[2] * 6.5);
            ctx.font = FONT_BOLD; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
            if (pN) { ctx.fillStyle = '#7de8ff'; ctx.fillText('앞:북(N)', pN.x, pN.y - 8); }
            if (pEast) { ctx.fillStyle = '#fde68a'; ctx.fillText('오른손:동(E)', pEast.x, pEast.y); }
            if (pWest) { ctx.fillStyle = '#e9d5ff'; ctx.fillText('왼손:서(W)', pWest.x, pWest.y); }
          } else if (pose.focusName === 'earth' || pose.focusName === 'sun_earth') {
            drawPillBadge(ctx, pObs.x, pObs.y - 12, '📍 관측자', 'rgba(65, 16, 28, 0.85)', 'rgba(255, 118, 138, 0.65)', '#ffc0ca', FONT_SUB);
          }
        }
      }

      // North / South Pole axis labels
      if (earthAxisGroup.visible && (pose.focusName === 'earth' || pose.focusName === 'sun_earth' || options.highlightEllipse)) {
        const eR = A.EARTH_RADIUS * (options.earthScaleMult || 1.0);
        const nTip = A.vAdd(earthPos, A.vScale(A.E_Z, eR * 1.9));
        const pNT = projectToOverlay(camera, vp, nTip[0], nTip[1], nTip[2]);
        if (pNT && inVp(pNT, vp, 30)) {
          ctx.font = FONT_BOLD; ctx.fillStyle = '#7de8ff'; ctx.textAlign = 'center'; ctx.textBaseline = 'bottom';
          ctx.fillText('N (자전축 23.4°)', pNT.x, pNT.y - 4);
        }
      }

      // Elliptical Orbit Milestones & Distance Badge (Space Sun Views)
      if (orbitGuidesGroup.visible && options.showGuides) {
        const ms = A.getEarthOrbitMilestones(state.visualEcc);

        // Live Sun <-> Earth distance & speed pill
        const mid = A.vScale(earthPos, 0.52);
        const pMid = projectToOverlay(camera, vp, mid[0], mid[1], mid[2]);
        if (pMid && inVp(pMid, vp, 40)) {
          drawPillBadge(ctx, pMid.x, pMid.y - 12, `${t.earthDistStr} · ${t.earthSpeedStr}`, 'rgba(15, 23, 42, 0.88)', 'rgba(253, 224, 71, 0.55)', '#fef08a', FONT_SMALL);
        }

        // Geometric center cross (+)
        const pCen = projectToOverlay(camera, vp, ms.center[0], ms.center[1], ms.center[2]);
        if (pCen && inVp(pCen, vp, 30) && options.highlightEllipse) {
          ctx.strokeStyle = 'rgba(148, 163, 184, 0.78)'; ctx.lineWidth = 1.3;
          ctx.beginPath();
          ctx.moveTo(pCen.x - 5, pCen.y); ctx.lineTo(pCen.x + 5, pCen.y);
          ctx.moveTo(pCen.x, pCen.y - 5); ctx.lineTo(pCen.x, pCen.y + 5);
          ctx.stroke();
          ctx.font = FONT_SUB; ctx.fillStyle = '#cbd5e1'; ctx.textAlign = 'center'; ctx.textBaseline = 'top';
          ctx.fillText('타원 중심', pCen.x, pCen.y + 6);
        }

        // Perihelion & Aphelion badges (prominent in Mode 3)
        if (options.highlightEllipse) {
          const aps = [
            { pt: ms.perihelion, color: '#60a5fa', bg: 'rgba(30, 58, 138, 0.90)' },
            { pt: ms.aphelion, color: '#fbbf24', bg: 'rgba(120, 53, 15, 0.90)' },
          ];
          for (let i = 0; i < aps.length; i++) {
            const pA = projectToOverlay(camera, vp, aps[i].pt.pos[0] * 0.78, aps[i].pt.pos[1] * 0.78, aps[i].pt.pos[2]);
            if (pA && inVp(pA, vp, 50)) {
              drawPillBadge(ctx, pA.x, pA.y, aps[i].pt.label, aps[i].bg, aps[i].color, '#f8fafc', FONT_SMALL);
              ctx.font = FONT_SUB; ctx.fillStyle = 'rgba(226, 232, 240, 0.88)';
              ctx.textAlign = 'center'; ctx.textBaseline = 'top';
              ctx.fillText(aps[i].pt.sub, pA.x, pA.y + 13);
            }
          }
        }

        // 4 Seasonal Labels
        for (let i = 0; i < ms.seasons.length; i++) {
          const s = ms.seasons[i];
          const pOut = projectToOverlay(camera, vp, s.pos[0] * 1.24, s.pos[1] * 1.24, s.pos[2]);
          if (pOut && inVp(pOut, vp, 60)) {
            ctx.font = FONT_BOLD; ctx.fillStyle = s.color; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
            ctx.fillText(options.highlightEllipse ? `${s.label} · ${s.sub}` : s.label, pOut.x, pOut.y);
          }
        }

        // Outer Space Zodiac labels
        ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        for (let i = 0; i < Catalog.ZODIAC_RING.length; i++) {
          const z = Catalog.ZODIAC_RING[i];
          const rad = z.lon * A.DEG;
          const pZ = projectToOverlay(camera, vp, 214 * Math.cos(rad), 214 * Math.sin(rad), 0);
          if (pZ && inVp(pZ, vp, 30) && pZ.y > sTop + 12 && pZ.y < sBot - 12) {
            ctx.font = FONT_SMALL;
            ctx.fillStyle = z.season ? 'rgba(253, 224, 71, 0.90)' : 'rgba(203, 213, 225, 0.52)';
            ctx.fillText(z.name, pZ.x, pZ.y);
          }
        }
      }

      // Mode 4 Left Panel: Parallel Sun Rays + 8 Phase Station Labels + Earth Clock
      if (pose.focusName === 'moon_sys') {
        drawParallelSunRays(ctx, vp, 'from_right', nowMs, sTop, sBot);
        const toSun = A.vNorm(A.vSub(state.bodies.sun.pos, earthPos));
        const perpSun = A.vNorm(A.vCross([0, 0, 1], toSun));
        const R = A.MOON_ORBIT_RADIUS;
        const activeAng = t.moonPhaseAngleDeg;

        if (options.showMoon !== false) {
          for (let i = 0; i < Catalog.MOON_PHASES.length; i++) {
            const ph = Catalog.MOON_PHASES[i];
            const rad = ph.angleDeg * A.DEG;
            const lx = earthPos[0] + (toSun[0] * Math.cos(rad) + perpSun[0] * Math.sin(rad)) * R * 1.26;
            const ly = earthPos[1] + (toSun[1] * Math.cos(rad) + perpSun[1] * Math.sin(rad)) * R * 1.26;
            const lz = earthPos[2] + (toSun[2] * Math.cos(rad) + perpSun[2] * Math.sin(rad)) * R * 1.26;
            const sl = projectToOverlay(camera, vp, lx, ly, lz);
            if (!sl || !inVp(sl, vp, 40)) continue;
            let diff = Math.abs(activeAng - ph.angleDeg);
            if (diff > 180) diff = 360 - diff;
            const isNear = diff < 18;
            ctx.font = isNear ? FONT_BOLD : FONT_SUB;
            ctx.fillStyle = isNear ? '#fef08a' : 'rgba(203, 213, 225, 0.74)';
            ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
            ctx.fillText(ph.shortKo, sl.x, sl.y);
          }
        }

        const timeR = A.EARTH_RADIUS * 1.68;
        const clocks = [
          { ang: 0, lbl: '12시(정오)', col: '#fde68a' },
          { ang: Math.PI * 0.5, lbl: '18시(초저녁)', col: '#fdba74' },
          { ang: Math.PI, lbl: '00시(자정)', col: '#93c5fd' },
          { ang: Math.PI * 1.5, lbl: '06시(새벽)', col: '#86efac' },
        ];
        for (let i = 0; i < clocks.length; i++) {
          const cp = clocks[i];
          const spt = projectToOverlay(
            camera, vp,
            earthPos[0] + (toSun[0] * Math.cos(cp.ang) + perpSun[0] * Math.sin(cp.ang)) * timeR,
            earthPos[1] + (toSun[1] * Math.cos(cp.ang) + perpSun[1] * Math.sin(cp.ang)) * timeR,
            earthPos[2]
          );
          if (spt && inVp(spt, vp, 30)) {
            ctx.font = FONT_SUB; ctx.fillStyle = cp.col; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
            ctx.fillText(cp.lbl, spt.x, spt.y);
          }
        }
      }

      // Mode 5 Left Panel: Parallel Sun Rays from Bottom + Solar Clock + Live Phase Pill
      if (options.mode5SpaceOverlay) {
        drawParallelSunRays(ctx, vp, 'from_bottom', nowMs, sTop, sBot);
        const toSun = A.vNorm(A.vSub(state.bodies.sun.pos, earthPos));
        const sunEq = A.vNorm(A.vSub(toSun, A.vScale(A.E_Z, A.vDot(toSun, A.E_Z))));
        const rightVec = A.vNorm(A.vCross(A.E_Z, sunEq));
        const R = A.EARTH_RADIUS * 1.65;
        const marks = [
          { v: A.vScale(rightVec, -R), label: '06시 일출 (동→)', col: '#fde68a', bg: 'rgba(69, 32, 8, 0.88)' },
          { v: A.vScale(sunEq, R), label: '12시 정오 (남중)', col: '#fef08a', bg: 'rgba(69, 32, 8, 0.88)' },
          { v: A.vScale(rightVec, R), label: '18시 일몰 (←서)', col: '#e9d5ff', bg: 'rgba(46, 16, 68, 0.88)' },
          { v: A.vScale(sunEq, -R), label: '00시 자정 (밤)', col: '#93c5fd', bg: 'rgba(15, 23, 42, 0.88)' },
        ];
        for (let i = 0; i < marks.length; i++) {
          const m = marks[i];
          const sp = projectToOverlay(camera, vp, earthPos[0] + m.v[0], earthPos[1] + m.v[1], earthPos[2] + m.v[2]);
          if (sp && inVp(sp, vp, 50)) {
            drawPillBadge(ctx, sp.x, sp.y, m.label, m.bg, m.col, m.col, FONT_SMALL);
          }
        }
        const h = state.solarHour;
        let statusTxt = '🌙 밤 · 지구 그림자 속 (북극성 주위 별 반시계 일주)';
        let statusCol = '#93c5fd';
        if (h >= 4.5 && h < 8.5) {
          statusTxt = '🌅 일출! 오른손(동쪽)이 태양빛으로 진입 → 동에서 뜸';
          statusCol = '#fde68a';
        } else if (h >= 8.5 && h < 15.5) {
          statusTxt = '☀ 낮(남중)! 등 뒤(남쪽 하늘) 높이 태양이 동→서 이동';
          statusCol = '#fef08a';
        } else if (h >= 15.5 && h < 19.5) {
          statusTxt = '🌇 일몰! 왼손(서쪽)을 향해 그림자로 진입 → 서로 짐';
          statusCol = '#e9d5ff';
        }
        drawPillBadge(ctx, vp.x + vp.w * 0.5, sTop + 42, statusTxt, 'rgba(9, 16, 33, 0.94)', statusCol, statusCol, FONT_SMALL);
      }
    }

    // F. Surface-Mode Horizon Cardinal Badges (N / E / S / W)
    if (sb > 0.6) {
      const isNP = state.latDeg >= 89.5;
      const isSP = state.latDeg <= -89.5;
      const rH = DOME_RADIUS * 0.94;
      const cards = isNP
        ? [
            { local: [0, 1.4, -rH], txt: '남 S', col: '#ff9c8a', bd: 'rgba(255,140,120,0.75)' },
            { local: [rH, 1.4, 0], txt: '남 S', col: '#ff9c8a', bd: 'rgba(255,140,120,0.75)' },
            { local: [0, 1.4, rH], txt: '남 S', col: '#ff9c8a', bd: 'rgba(255,140,120,0.75)' },
            { local: [-rH, 1.4, 0], txt: '남 S', col: '#ff9c8a', bd: 'rgba(255,140,120,0.75)' },
          ]
        : isSP
          ? [
              { local: [0, 1.4, -rH], txt: '북 N', col: '#ffdf7e', bd: 'rgba(255,215,100,0.75)' },
              { local: [rH, 1.4, 0], txt: '북 N', col: '#ffdf7e', bd: 'rgba(255,215,100,0.75)' },
              { local: [0, 1.4, rH], txt: '북 N', col: '#ffdf7e', bd: 'rgba(255,215,100,0.75)' },
              { local: [-rH, 1.4, 0], txt: '북 N', col: '#ffdf7e', bd: 'rgba(255,215,100,0.75)' },
            ]
          : [
              { local: [0, 1.5, -rH], txt: '북 N', col: '#ffdf7e', bd: 'rgba(255,215,100,0.85)' },
              { local: [rH, 1.5, 0], txt: '동 E', col: '#7de8ff', bd: 'rgba(100,210,255,0.75)' },
              { local: [0, 1.5, rH], txt: '남 S', col: '#ff9c8a', bd: 'rgba(255,140,120,0.78)' },
              { local: [-rH, 1.5, 0], txt: '서 W', col: '#d8b4fe', bd: 'rgba(196,155,253,0.75)' },
            ];
      for (let i = 0; i < cards.length; i++) {
        const c = cards[i];
        _vTmp1.set(c.local[0], c.local[1], c.local[2]);
        surfaceDomeGroup.localToWorld(_vTmp1);
        const sp = projectToOverlay(camera, vp, _vTmp1.x, _vTmp1.y, _vTmp1.z);
        if (sp && inVp(sp, vp, 24)) {
          const clampedY = Math.min(sp.y, sBot - 16);
          drawPillBadge(ctx, sp.x, clampedY, c.txt, 'rgba(8, 16, 36, 0.86)', c.bd, c.col, FONT_BOLD);
        }
      }

      // Sunrise & Sunset Horizon Crossing Markers for Today's Sun Path
      if (options.showSunPath && !isNP && !isSP && !hideEclipseOverlapLabels) {
        const latR = state.latDeg * A.DEG;
        const decR = state.telemetry.sunDeclDeg * A.DEG;
        const cosL = Math.cos(latR);
        const sinD = Math.sin(decR);
        if (Math.abs(cosL) > 0.05) {
          const zNorm = -sinD / cosL;
          if (Math.abs(zNorm) < 0.995) {
            const xNorm = Math.sqrt(Math.max(0, 1 - zNorm * zNorm));
            const rSun = DOME_RADIUS * 0.96;
            const rsPts = [
              { local: [xNorm * rSun, 0.35, zNorm * rSun], txt: '🌅 일출', bg: 'rgba(54, 24, 6, 0.84)', bd: 'rgba(251, 191, 36, 0.72)', fg: '#fde68a' },
              { local: [-xNorm * rSun, 0.35, zNorm * rSun], txt: '🌇 일몰', bg: 'rgba(46, 16, 46, 0.84)', bd: 'rgba(244, 114, 182, 0.70)', fg: '#fbcfe8' },
            ];
            for (let i = 0; i < rsPts.length; i++) {
              const m = rsPts[i];
              _vTmp1.set(m.local[0], m.local[1], m.local[2]);
              surfaceDomeGroup.localToWorld(_vTmp1);
              const sp = projectToOverlay(camera, vp, _vTmp1.x, _vTmp1.y, _vTmp1.z);
              if (sp && inVp(sp, vp, 16) && sp.y >= sTop + 16 && sp.y <= sBot - 14) {
                ctx.beginPath();
                ctx.arc(sp.x, sp.y, 4.2, 0, A.TWO_PI);
                ctx.fillStyle = m.fg;
                ctx.fill();
                drawPillBadge(ctx, sp.x, sp.y - 16, m.txt, m.bg, m.bd, m.fg, FONT_SUB);
              }
            }
          }
        }
      }
    }

    // G. Mode 3 Seasonal Sunlight Angle Inset Card
    if (options.showSeasonsInset) {
      drawSeasonsInsetCard(ctx, vp, state, sTop);
    }

    // H. Floating Direction / Speed Comparison Banner
    if (options.directionBannerText) {
      const topPad = vp.w < 900 ? 40 : 18;
      drawPillBadge(
        ctx,
        vp.x + vp.w * 0.5,
        sTop + topPad,
        options.directionBannerText,
        'rgba(9, 17, 36, 0.92)',
        'rgba(56, 189, 248, 0.78)',
        '#7de8ff',
        FONT_SMALL
      );
    }

    ctx.restore();
  }

  return {
    init,
    resize,
    beginFrame,
    recordTrails,
    clearTrails,
    clearMoonTrail,
    renderSceneViewport,
    renderMoonPhasePanel,
  };
})();
