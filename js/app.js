/**
 * Ultra-Smooth 60-120fps Application Controller
 * Combines:
 *  - Independent Earth Rotation, Earth Revolution, Moon Orbit & Solar-Time Lock controls
 *  - Real-time accumulated star/Sun/Moon trails + seasonal Sun path comparison
 *  - 5 Purpose-Built Astronomy Learning Modes with 1-panel & 2-panel WebGL 3D viewports
 *  - Smooth C2 Quintic tweens, critically-damped camera drag/zoom & cinematic flying ("시점 무빙")
 */

(function () {
  const A = window.Astronomy;
  const Catalog = window.CelestialCatalog;
  const CamSys = window.CameraSystem;
  const Renderer = window.CelestialRenderer;

  const starData = A.prepareStarData(Catalog);

  // === Application State ===
  const app = {
    mission: 'diurnal_annual', // 'diurnal_annual' | 'viewpoint_dir' | 'elliptical_seasons' | 'moon_phases' | 'polaris_east_west'
    playing: true,
    direction: 1,

    // Independent motion controls + Master Playback Speed multiplier
    rotationOn: true,
    revolutionOn: false,
    moonOrbitOn: true,
    lockSolarTime: false,
    playbackSpeed: 1.0,   // Master speed multiplier (0.1x ~ 5.0x) scaling rotation, revolution & Moon!
    baseRotSpeed: 2.0,    // Base rotation speed at 1.0x (hours/sec)
    baseRevSpeed: 15,     // Base revolution speed at 1.0x (days/sec)

    // Core continuous astronomical coordinates
    dayNumber: 171.5,     // June 21 (Summer Solstice)
    baseHour: 21.0,       // 21:00 at Seoul 127°E
    latDeg: 37.5,         // Observer latitude (Seoul)
    lonDeg: 127.0,
    moonPhaseDeg: 180.0,  // Continuous 0..360° (180° = Full Moon)

    // Mode-specific sub-states
    mode1Preset: 'diurnal',         // 'diurnal' | 'both' | 'annual_stars' | 'annual_sun' | 'custom'
    mode1Sky: 'earth_polaris',      // 'earth_polaris' | 'earth_east' | 'earth_south' | 'earth_west' | 'earth_sun' | 'earth_moon' | 'earth_sky'
    mode1Split: true,               // true = 2-panel split (Sky + Space), false = full-screen wide sky view
    mode2View: 'earth_polaris',     // any surface or space preset
    obsPresetId: 'seoul',
    mode3EccEnhanced: true,
    mode4RightView: '2d_panel',     // '2d_panel' | 'earth_moon'
    mode5RightView: 'observer_dome',// 'observer_dome' | 'earth_polaris'
    mode6Type: 'solar',             // 'solar' | 'lunar'
    mode6TiltOn: false,             // false = aligned 0° (eclipse happens!), true = real 5.145° tilt (misses shadow!)

    options: {
      showMoon: true,
      showConstellations: true,
      showTrails: true,
      showSunPath: true,
      showGuides: true,
      xraySky: true,
    },

    cameras: [
      CamSys.createCameraController('earth_polaris'),
      CamSys.createCameraController('polaris_earth'),
    ],

    tweens: {
      dayNumber: null,
      baseHour: null,
      moonPhaseDeg: null,
      latDeg: null,
      lonDeg: null,
    },
  };

  // === DOM References ===
  const webglCanvas = document.getElementById('webglCanvas');
  const overlayCanvas = document.getElementById('overlayCanvas');
  const splitDivider = document.getElementById('splitDivider');
  const subToolbar = document.getElementById('subToolbar');
  const panelLabel0 = document.getElementById('panelLabel0');
  const panelLabel1 = document.getElementById('panelLabel1');
  const camToast = document.getElementById('camToast');

  const btnClearTrails = document.getElementById('btnClearTrails');
  const btnResetCam = document.getElementById('btnResetCam');
  const btnToggleUI = document.getElementById('btnToggleUI');
  const btnPlayPause = document.getElementById('btnPlayPause');
  const btnReverse = document.getElementById('btnReverse');

  const wrapSliderRotSpeed = document.getElementById('wrapSliderRotSpeed');
  const wrapSliderRevSpeed = document.getElementById('wrapSliderRevSpeed');
  const wrapSliderSpeed = document.getElementById('wrapSliderSpeed');
  const wrapSliderDay = document.getElementById('wrapSliderDay');
  const wrapSliderHour = document.getElementById('wrapSliderHour');
  const wrapSliderMoon = document.getElementById('wrapSliderMoon');
  const observerDockRow = document.getElementById('observerDockRow');

  const sliderRotSpeed = document.getElementById('sliderRotSpeed');
  const valRotSpeed = document.getElementById('valRotSpeed');
  const sliderRevSpeed = document.getElementById('sliderRevSpeed');
  const valRevSpeed = document.getElementById('valRevSpeed');
  const sliderSpeed = document.getElementById('sliderSpeed');
  const valSpeed = document.getElementById('valSpeed');
  const sliderDay = document.getElementById('sliderDay');
  const valDay = document.getElementById('valDay');
  const sliderHour = document.getElementById('sliderHour');
  const valHour = document.getElementById('valHour');
  const sliderMoon = document.getElementById('sliderMoon');
  const valMoon = document.getElementById('valMoon');
  const sliderLat = document.getElementById('sliderLat');
  const valLat = document.getElementById('valLat');
  const sliderLon = document.getElementById('sliderLon');
  const valLon = document.getElementById('valLon');

  const hudDate = document.getElementById('hudDate');
  const hudTime = document.getElementById('hudTime');
  const hudOrbit = document.getElementById('hudOrbit');
  const hudSun = document.getElementById('hudSun');
  const hudMoon = document.getElementById('hudMoon');
  const insightText = document.getElementById('insightText');

  // Initialize Three.js WebGL + 2D Overlay Hybrid Renderer
  Renderer.init(webglCanvas, overlayCanvas, starData);

  // === Toast Notification ===
  let toastTimer = null;
  function showToast(msg) {
    if (!camToast) return;
    camToast.textContent = msg;
    camToast.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => camToast.classList.remove('show'), 2100);
  }

  // === Smooth Quintic Tween Helpers ===
  function startTween(prop, toVal, durationMs, wrapMod) {
    let fromVal = app[prop];
    let target = toVal;
    if (wrapMod) {
      fromVal = ((fromVal % wrapMod) + wrapMod) % wrapMod;
      target = ((target % wrapMod) + wrapMod) % wrapMod;
      let delta = target - fromVal;
      if (delta > wrapMod * 0.5) delta -= wrapMod;
      if (delta < -wrapMod * 0.5) delta += wrapMod;
      target = fromVal + delta;
    }
    app.tweens[prop] = {
      startMs: performance.now(),
      durationMs: durationMs || 820,
      from: fromVal,
      to: target,
      wrapMod: wrapMod || 0,
    };
  }

  function stepTweens(nowMs) {
    const keys = ['dayNumber', 'baseHour', 'moonPhaseDeg', 'latDeg', 'lonDeg'];
    for (let i = 0; i < keys.length; i++) {
      const k = keys[i];
      const tw = app.tweens[k];
      if (!tw) continue;
      const rawT = (nowMs - tw.startMs) / tw.durationMs;
      if (rawT >= 1) {
        let v = tw.to;
        if (tw.wrapMod) v = ((v % tw.wrapMod) + tw.wrapMod) % tw.wrapMod;
        app[k] = v;
        app.tweens[k] = null;
      } else {
        const u = CamSys.smootherstep(rawT);
        let v = tw.from + (tw.to - tw.from) * u;
        if (tw.wrapMod) v = ((v % tw.wrapMod) + tw.wrapMod) % tw.wrapMod;
        app[k] = v;
      }
    }
  }

  function setPlaying(shouldPlay) {
    app.playing = shouldPlay;
    btnPlayPause.textContent = app.playing ? '⏸ 일시정지' : '▶ 재생';
    btnPlayPause.classList.toggle('paused', !app.playing);
  }

  function localToBaseHour(localH) {
    return (((localH - (app.lonDeg - A.REF_LON_DEG) / 15) % 24) + 24) % 24;
  }

  // === Layout Helpers ===
  function isTwoPanelMission() {
    return (
      (app.mission === 'diurnal_annual' && app.mode1Split) ||
      app.mission === 'moon_phases' ||
      app.mission === 'polaris_east_west' ||
      app.mission === 'eclipses'
    );
  }

  function getViewports() {
    const w = window.innerWidth;
    const h = window.innerHeight;
    if (!isTwoPanelMission()) {
      return [{ x: 0, y: 0, w, h }];
    }
    const half = Math.floor(w * 0.5);
    return [
      { x: 0, y: 0, w: half, h },
      { x: half, y: 0, w: w - half, h },
    ];
  }

  const safeBounds = { top: 108, bottom: window.innerHeight - 148 };

  function getEffectiveRotSpeed() {
    return app.baseRotSpeed * app.playbackSpeed;
  }

  function getEffectiveRevSpeed() {
    return app.baseRevSpeed * app.playbackSpeed;
  }

  function getEffectiveMoonDegPerSec() {
    return 24 * app.playbackSpeed;
  }

  function syncSpeedSlidersVisibility() {
    const isMoonMode = app.mission === 'moon_phases';
    const isEclipseMode = app.mission === 'eclipses';
    const isEllipseMode = app.mission === 'elliptical_seasons';
    const isPolarisMode = app.mission === 'polaris_east_west';

    // Master playback speed slider is ALWAYS visible across all 6 modes!
    wrapSliderSpeed.classList.remove('hidden');
    wrapSliderRotSpeed.classList.toggle('hidden', isMoonMode || isEclipseMode || isEllipseMode || (!app.rotationOn && !isPolarisMode));
    wrapSliderRevSpeed.classList.toggle('hidden', isMoonMode || isEclipseMode || isPolarisMode || (!app.revolutionOn && !isEllipseMode));

    const effRot = getEffectiveRotSpeed();
    const effRev = getEffectiveRevSpeed();

    sliderSpeed.value = app.playbackSpeed.toFixed(1);
    if (isMoonMode) {
      const daysEq = (getEffectiveMoonDegPerSec() / 360) * A.MOON_SYNODIC_PERIOD;
      valSpeed.textContent = `${app.playbackSpeed.toFixed(1)}× (달 ${daysEq.toFixed(1)}일/초)`;
    } else if (isEclipseMode) {
      valSpeed.textContent = `${app.playbackSpeed.toFixed(1)}× (식 진행)`;
    } else {
      valSpeed.textContent = `${app.playbackSpeed.toFixed(1)}×`;
    }

    sliderRotSpeed.value = Math.max(0.1, Math.min(20, effRot)).toFixed(1);
    valRotSpeed.textContent = `${effRot.toFixed(1)}시간/초`;

    sliderRevSpeed.value = Math.max(1, Math.min(120, Math.round(effRev)));
    valRevSpeed.textContent = `${effRev >= 10 ? Math.round(effRev) : effRev.toFixed(1)}일/초`;
  }

  function layoutOverlayChrome() {
    const topBar = document.querySelector('.top-bar');
    const topBarBottom = topBar ? topBar.getBoundingClientRect().bottom : 54;
    subToolbar.style.top = `${Math.round(topBarBottom + 6)}px`;

    const subRect = subToolbar.getBoundingClientRect();
    const topBottom = Math.max(topBarBottom, subRect.bottom) + 8;
    if (camToast) camToast.style.top = `${Math.round(topBottom + 2)}px`;

    const bottomStack = document.querySelector('.bottom-stack');
    const isCollapsed = document.body.classList.contains('ui-collapsed');
    const botTop = (!isCollapsed && bottomStack)
      ? bottomStack.getBoundingClientRect().top - 8
      : window.innerHeight - 16;

    safeBounds.top = topBottom;
    safeBounds.bottom = Math.max(topBottom + 220, botTop);

    const twoPanel = isTwoPanelMission();
    splitDivider.classList.toggle('hidden', !twoPanel);
    panelLabel0.classList.toggle('hidden', !twoPanel);
    panelLabel1.classList.toggle('hidden', !twoPanel);

    if (twoPanel) {
      panelLabel0.style.top = `${Math.round(topBottom)}px`;
      panelLabel0.style.left = '14px';
      panelLabel1.style.top = `${Math.round(topBottom)}px`;
      panelLabel1.style.left = `${Math.floor(window.innerWidth * 0.5) + 14}px`;

      if (app.mission === 'diurnal_annual') {
        const skyPreset = CamSys.PRESETS[app.mode1Sky];
        panelLabel0.textContent = `좌 · ${skyPreset ? skyPreset.nameKo : '지구 하늘 관측'}`;
        panelLabel1.textContent = app.revolutionOn
          ? '우 · 우주에서 본 타원 공전 · 자전 ↺'
          : '우 · 우주 북극에서 본 지구 자전 ↺';
      } else if (app.mission === 'moon_phases') {
        panelLabel0.textContent = '좌 · 우주 3D 태양빛 · 지구 · 달 공전 위치';
        panelLabel1.textContent = app.mode4RightView === 'earth_moon'
          ? '우 · 지구 3D 망원경 달 추적 (휠로 확대!)'
          : '우 · 지구(북반구)에서 올려다본 달의 위상';
      } else if (app.mission === 'polaris_east_west') {
        panelLabel0.textContent = '좌 · 북극성 위에서 본 3D 지구 자전 (서→동 ↺)';
        panelLabel1.textContent = app.mode5RightView === 'observer_dome'
          ? '우 · 북극성 정면 3D 투명 천구 (동→남→서)'
          : '우 · 1인칭 북극성 시점 (오른쪽 동 / 왼쪽 서)';
      } else if (app.mission === 'eclipses') {
        panelLabel0.textContent = app.mode6Type === 'solar'
          ? '좌 · 우주 3D 개기일식 (태양 → 달 → 지구 그림자)'
          : '좌 · 우주 3D 개기월식 (태양 → 지구 본그림자 → 달)';
        panelLabel1.textContent = app.mode6Type === 'solar'
          ? '우 · 지구 망원경 3D 일식 관측 (휠로 확대)'
          : '우 · 지구 망원경 3D 월식 · 블러드문 (휠로 확대)';
      }
    }

    wrapSliderDay.classList.toggle('hidden', app.mission === 'moon_phases' || app.mission === 'eclipses');
    wrapSliderHour.classList.toggle('hidden', app.mission === 'elliptical_seasons' || app.mission === 'eclipses' || (app.mission === 'moon_phases' && app.mode4RightView === '2d_panel'));
    wrapSliderMoon.classList.toggle('hidden', app.mission !== 'moon_phases' && app.mission !== 'eclipses');
    observerDockRow.classList.toggle('hidden', (app.mission === 'moon_phases' && app.mode4RightView === '2d_panel') || app.mission === 'eclipses');
    syncSpeedSlidersVisibility();
  }

  function resizeAll() {
    Renderer.resize(window.innerWidth, window.innerHeight);
    layoutOverlayChrome();
  }

  // === Build Contextual Sub-Toolbar for Active Mission ===
  function buildSubToolbar() {
    let html = '';

    if (app.mission === 'diurnal_annual') {
      html = `
        <div class="sub-group">
          <span class="sub-label">프리셋:</span>
          <button class="sub-btn ${app.mode1Preset === 'diurnal' ? 'active' : ''}" data-act="m1_preset" data-val="diurnal">🔄 일주운동</button>
          <button class="sub-btn gold ${app.mode1Preset === 'both' ? 'active' : ''}" data-act="m1_preset" data-val="both">🌍 자전+공전</button>
          <button class="sub-btn ${app.mode1Preset === 'annual_stars' ? 'active' : ''}" data-act="m1_preset" data-val="annual_stars">🌌 연주(밤)</button>
          <button class="sub-btn ${app.mode1Preset === 'annual_sun' ? 'active' : ''}" data-act="m1_preset" data-val="annual_sun">☀️ 연주(태양)</button>
        </div>
        <div class="sub-sep"></div>
        <div class="sub-group">
          <button class="sub-btn motion-toggle ${app.rotationOn ? 'on' : ''}" data-act="toggle_rot" title="지구 자전 (서→동) 개별 제어">자전 ${app.rotationOn ? 'ON' : 'OFF'}</button>
          <button class="sub-btn motion-toggle ${app.revolutionOn ? 'on' : ''}" data-act="toggle_rev" title="지구 공전 (서→동) 개별 제어">공전 ${app.revolutionOn ? 'ON' : 'OFF'}</button>
          <button class="sub-btn motion-toggle ${app.moonOrbitOn ? 'on' : ''}" data-act="toggle_moon" title="달 공전 (29.5일) 개별 제어">달공전 ${app.moonOrbitOn ? 'ON' : 'OFF'}</button>
          <button class="sub-btn ${app.lockSolarTime ? 'active' : ''}" data-act="toggle_lock" title="매일 같은 시각 고정 (연주운동 타임랩스)">${app.lockSolarTime ? '🔒 시각고정' : '🔓 시각자유'}</button>
        </div>
        <div class="sub-sep"></div>
        <div class="sub-group">
          <button class="sub-btn ${app.mode1Sky === 'earth_polaris' ? 'active' : ''}" data-act="m1_sky" data-val="earth_polaris">🧭 북극성</button>
          <button class="sub-btn ${app.mode1Sky === 'earth_east' ? 'active' : ''}" data-act="m1_sky" data-val="earth_east" title="동쪽 지평선 일출 관측">동 ↗</button>
          <button class="sub-btn ${app.mode1Sky === 'earth_south' ? 'active' : ''}" data-act="m1_sky" data-val="earth_south" title="남쪽 하늘 (동→남→서 태양 이동)">남쪽(동→서)</button>
          <button class="sub-btn ${app.mode1Sky === 'earth_west' ? 'active' : ''}" data-act="m1_sky" data-val="earth_west" title="서쪽 지평선 일몰 관측">서 ↘</button>
          <button class="sub-btn ${app.mode1Sky === 'earth_sun' ? 'active' : ''}" data-act="m1_sky" data-val="earth_sun">☀️ 태양추적</button>
          <button class="sub-btn ${app.mode1Sky === 'earth_moon' ? 'active' : ''}" data-act="m1_sky" data-val="earth_moon">🌙 달추적</button>
          <button class="sub-btn ${app.mode1Sky === 'earth_sky' ? 'active' : ''}" data-act="m1_sky" data-val="earth_sky" title="동(일출)→남(남중)→서(일몰) 초광각 전체 하늘">🌌 동→서 광각</button>
        </div>
        <div class="sub-sep"></div>
        <div class="sub-group">
          <button class="sub-btn ${app.mode1Split ? 'active' : ''}" data-act="toggle_m1_split" title="좌·우 화면분할 켜기/끄기 (끄면 지구 하늘을 넓은 전체화면으로 봅니다)">${app.mode1Split ? '◫ 화면분할 ON' : '⬜ 전체화면'}</button>
        </div>
      `;
    } else if (app.mission === 'viewpoint_dir') {
      const views = [
        { id: 'earth_polaris',      lbl: '🧭 지구→북극성' },
        { id: 'polaris_earth',      lbl: '⭐ 북극→지구 ↺' },
        { id: 'south_pole_earth',   lbl: '남극→지구 ↻' },
        { id: 'earth_south',        lbl: '남쪽하늘' },
        { id: 'earth_east',         lbl: '동쪽 ↗' },
        { id: 'earth_west',         lbl: '서쪽 ↘' },
        { id: 'earth_sun',          lbl: '☀️ 태양추적' },
        { id: 'earth_moon',         lbl: '🌙 달추적' },
        { id: 'earth_sky',          lbl: '🌌 전천' },
        { id: 'sun_earth',          lbl: '🔥 태양→지구' },
        { id: 'space_elliptical_3d',lbl: '🪐 우주전체' },
      ];
      html = `
        <div class="sub-group">
          <button class="sub-btn shuttle" data-act="shuttle_polaris" title="지구 표면과 북극성 우주 시점 사이를 카메라가 3D 비행하며 왕복합니다">🚀 지구↔북극성 무빙</button>
        </div>
        <div class="sub-sep"></div>
        <div class="sub-group">
          ${views.map((v) => `<button class="sub-btn ${app.mode2View === v.id ? 'active' : ''}" data-act="m2_view" data-val="${v.id}">${v.lbl}</button>`).join('')}
        </div>
        <div class="sub-sep"></div>
        <div class="sub-group">
          <button class="sub-btn motion-toggle ${app.rotationOn ? 'on' : ''}" data-act="toggle_rot">자전 ${app.rotationOn ? 'ON' : 'OFF'}</button>
          <button class="sub-btn motion-toggle ${app.revolutionOn ? 'on' : ''}" data-act="toggle_rev">공전 ${app.revolutionOn ? 'ON' : 'OFF'}</button>
        </div>
      `;
    } else if (app.mission === 'elliptical_seasons') {
      const stops = [
        { day: 2.5,   lbl: '근일점 1/3 (겨울·빠름)' },
        { day: 79.5,  lbl: '춘분 3/21' },
        { day: 171.5, lbl: '하지 6/21 (여름)' },
        { day: 185.1, lbl: '원일점 7/4 (여름·느림)' },
        { day: 265.5, lbl: '추분 9/23' },
        { day: 354.5, lbl: '동지 12/21 (겨울)' },
      ];
      html = `
        <div class="sub-group">
          <span class="sub-label">궤도 위치:</span>
          ${stops.map((s) => `<button class="sub-btn gold" data-act="m3_day" data-val="${s.day}">${s.lbl}</button>`).join('')}
        </div>
        <div class="sub-sep"></div>
        <div class="sub-group">
          <button class="sub-btn ${app.mode3EccEnhanced ? 'active' : ''}" data-act="m3_ecc" data-val="enhanced">타원 강조</button>
          <button class="sub-btn ${!app.mode3EccEnhanced ? 'active' : ''}" data-act="m3_ecc" data-val="real">실제 비율</button>
        </div>
      `;
    } else if (app.mission === 'moon_phases') {
      html = `
        <div class="sub-group">
          <span class="sub-label">위상 선택:</span>
          ${Catalog.MOON_PHASES.map((p) => `<button class="sub-btn gold" data-act="m4_phase" data-val="${p.angleDeg}">${p.shortKo}</button>`).join('')}
        </div>
        <div class="sub-sep"></div>
        <div class="sub-group">
          <button class="sub-btn ${app.mode4RightView === '2d_panel' ? 'active' : ''}" data-act="m4_rview" data-val="2d_panel">2D 위상·고도</button>
          <button class="sub-btn ${app.mode4RightView === 'earth_moon' ? 'active' : ''}" data-act="m4_rview" data-val="earth_moon">🔭 3D 달 망원경 추적</button>
        </div>
      `;
    } else if (app.mission === 'polaris_east_west') {
      html = `
        <div class="sub-group">
          <span class="sub-label">시각 이동:</span>
          <button class="sub-btn gold" data-act="m5_hour" data-val="6">06시 일출 (동)</button>
          <button class="sub-btn gold" data-act="m5_hour" data-val="12">12시 정오 (남)</button>
          <button class="sub-btn gold" data-act="m5_hour" data-val="18">18시 일몰 (서)</button>
          <button class="sub-btn gold" data-act="m5_hour" data-val="0">00시 자정</button>
        </div>
        <div class="sub-sep"></div>
        <div class="sub-group">
          <span class="sub-label">계절:</span>
          <button class="sub-btn" data-act="m5_day" data-val="79.5">춘분</button>
          <button class="sub-btn" data-act="m5_day" data-val="171.5">하지</button>
          <button class="sub-btn" data-act="m5_day" data-val="354.5">동지</button>
        </div>
        <div class="sub-sep"></div>
        <div class="sub-group">
          <button class="sub-btn ${app.mode5RightView === 'observer_dome' ? 'active' : ''}" data-act="m5_view" data-val="observer_dome">3D 투명 천구</button>
          <button class="sub-btn ${app.mode5RightView === 'earth_polaris' ? 'active' : ''}" data-act="m5_view" data-val="earth_polaris">1인칭 북극성</button>
        </div>
      `;
    } else if (app.mission === 'eclipses') {
      const stages = app.mode6Type === 'solar'
        ? [
            { phase: 357.6, lbl: '부분일식 진입' },
            { phase: 359.35, lbl: '💎 다이아몬드 링' },
            { phase: 0.0, lbl: '🌑 개기일식 절정' },
            { phase: 2.4, lbl: '부분일식 종료' },
          ]
        : [
            { phase: 176.2, lbl: '부분월식 진입' },
            { phase: 180.0, lbl: '🩸 개기월식 (블러드문)' },
            { phase: 183.8, lbl: '부분월식 종료' },
          ];
      html = `
        <div class="sub-group">
          <button class="sub-btn gold ${app.mode6Type === 'solar' ? 'active' : ''}" data-act="m6_type" data-val="solar">🌑 개기일식 (태양-달-지구)</button>
          <button class="sub-btn gold ${app.mode6Type === 'lunar' ? 'active' : ''}" data-act="m6_type" data-val="lunar">🩸 개기월식 (태양-지구-달)</button>
        </div>
        <div class="sub-sep"></div>
        <div class="sub-group">
          <span class="sub-label">단계:</span>
          ${stages.map((s) => `<button class="sub-btn" data-act="m6_stage" data-val="${s.phase}">${s.lbl}</button>`).join('')}
        </div>
        <div class="sub-sep"></div>
        <div class="sub-group">
          <button class="sub-btn ${!app.mode6TiltOn ? 'active' : ''}" data-act="m6_tilt" data-val="flat" title="황도와 백도가 만나는 교점에 위치 (일식·월식 발생!)">📐 0° 정렬 (식 발생)</button>
          <button class="sub-btn ${app.mode6TiltOn ? 'active' : ''}" data-act="m6_tilt" data-val="tilted" title="실제 달 궤도 5.1° 기울기 때문에 매달 식이 일어나지 않음을 비교합니다">📐 5.1° 백도 기울기 (어긋남)</button>
        </div>
      `;
    }

    subToolbar.innerHTML = html;
    requestAnimationFrame(layoutOverlayChrome);
  }

  // Handle clicks inside dynamic sub-toolbar
  subToolbar.addEventListener('click', (e) => {
    const btn = e.target.closest('.sub-btn');
    if (!btn) return;
    const act = btn.dataset.act;
    const val = btn.dataset.val;
    const now = performance.now();

    if (act === 'm1_preset') {
      app.mode1Preset = val;
      Renderer.clearTrails();
      if (val === 'diurnal') {
        app.rotationOn = true;
        app.revolutionOn = false;
        app.lockSolarTime = false;
        app.baseRotSpeed = 2.0;
        app.cameras[1].flyTo('polaris_earth', now, 1100);
        showToast('🔄 일주운동 모드: 지구 자전 ON · 공전 OFF');
      } else if (val === 'both') {
        app.rotationOn = true;
        app.revolutionOn = true;
        app.moonOrbitOn = true;
        app.lockSolarTime = false;
        app.baseRotSpeed = 3.0;
        app.baseRevSpeed = 12;
        app.cameras[1].flyTo('space_north', now, 1100);
        showToast('🌍 자전 + 공전 동시 체험: 별과 태양의 움직임을 함께 보세요');
      } else if (val === 'annual_stars') {
        app.rotationOn = false;
        app.revolutionOn = true;
        app.lockSolarTime = true;
        app.baseRevSpeed = 22;
        startTween('baseHour', localToBaseHour(21.0), 700, 24);
        app.cameras[1].flyTo('space_north', now, 1100);
        showToast('🌌 연주운동 (밤): 매일 밤 21시 고정 · 별자리 회전 관찰');
      } else if (val === 'annual_sun') {
        app.rotationOn = false;
        app.revolutionOn = true;
        app.lockSolarTime = true;
        app.baseRevSpeed = 22;
        app.mode1Sky = 'earth_sun';
        startTween('baseHour', localToBaseHour(12.0), 700, 24);
        app.cameras[0].flyTo('earth_sun', now, 950);
        app.cameras[1].flyTo('space_north', now, 1100);
        showToast('☀️ 연주운동 (태양): 매일 낮 12시 태양 고도·황도 12궁 이동');
      }
      setPlaying(true);
      buildSubToolbar();
      updateInsight();
    } else if (act === 'toggle_rot') {
      app.rotationOn = !app.rotationOn;
      if (app.rotationOn) app.lockSolarTime = false;
      app.mode1Preset = 'custom';
      buildSubToolbar();
      updateInsight();
    } else if (act === 'toggle_rev') {
      app.revolutionOn = !app.revolutionOn;
      app.mode1Preset = 'custom';
      if (app.mission === 'diurnal_annual') {
        app.cameras[1].flyTo(app.revolutionOn ? 'space_north' : 'polaris_earth', now, 1100);
      }
      buildSubToolbar();
      updateInsight();
    } else if (act === 'toggle_moon') {
      app.moonOrbitOn = !app.moonOrbitOn;
      buildSubToolbar();
    } else if (act === 'toggle_lock') {
      app.lockSolarTime = !app.lockSolarTime;
      if (app.lockSolarTime) {
        app.rotationOn = false;
        app.revolutionOn = true;
        if (app.mission === 'diurnal_annual') app.cameras[1].flyTo('space_north', now, 1100);
      } else {
        app.rotationOn = true;
      }
      Renderer.clearTrails();
      app.mode1Preset = 'custom';
      buildSubToolbar();
      updateInsight();
    } else if (act === 'm1_sky') {
      app.mode1Sky = val;
      app.cameras[0].flyTo(val, now, 950);
      const p = CamSys.PRESETS[val];
      if (p) showToast(`시점 무빙: ${p.nameKo}`);
      buildSubToolbar();
      updateInsight();
    } else if (act === 'toggle_m1_split') {
      app.mode1Split = !app.mode1Split;
      activeVpIdx = 0;
      showToast(app.mode1Split
        ? '◫ 화면분할 ON: 좌(지구 하늘) · 우(우주 3D) 동시 비교'
        : '⬜ 전체화면: 화면분할 해제 · 동→남→서 하늘을 넓게 봅니다');
      buildSubToolbar();
      layoutOverlayChrome();
    } else if (act === 'shuttle_polaris') {
      const next = app.mode2View === 'polaris_earth' ? 'earth_polaris' : 'polaris_earth';
      app.mode2View = next;
      app.cameras[0].flyTo(next, now, 1450);
      showToast(next === 'polaris_earth' ? '🚀 우주 비행: 지구 → 북극성 시점' : '🚀 지구 착륙: 북극성 → 한국 관측자');
      buildSubToolbar();
      updateInsight();
    } else if (act === 'm2_view') {
      app.mode2View = val;
      app.cameras[0].flyTo(val, now);
      const p = CamSys.PRESETS[val];
      if (p) showToast(`시점 무빙: ${p.nameKo}`);
      buildSubToolbar();
      updateInsight();
    } else if (act === 'm3_day') {
      setPlaying(false);
      Renderer.clearTrails();
      startTween('dayNumber', parseFloat(val), 950, A.YEAR_DAYS);
      updateInsight();
    } else if (act === 'm3_ecc') {
      app.mode3EccEnhanced = (val === 'enhanced');
      buildSubToolbar();
      updateInsight();
    } else if (act === 'm4_phase') {
      setPlaying(false);
      const targetPhase = parseFloat(val);
      startTween('moonPhaseDeg', targetPhase, 820, 360);
      if (app.mode4RightView === 'earth_moon') {
        const culminateLocal = (12 + targetPhase / 15) % 24;
        startTween('baseHour', localToBaseHour(culminateLocal), 820, 24);
      }
      updateInsight();
    } else if (act === 'm4_rview') {
      app.mode4RightView = val;
      Renderer.clearTrails();
      if (val === 'earth_moon') {
        app.baseHour = localToBaseHour((12 + app.moonPhaseDeg / 15) % 24);
        app.cameras[1].snapTo('earth_moon');
        showToast('🔭 3D 달 망원경 추적: 마우스 휠로 달 크레이터와 위상을 확대해 보세요!');
      }
      buildSubToolbar();
      updateInsight();
    } else if (act === 'm5_hour') {
      setPlaying(false);
      startTween('baseHour', localToBaseHour(parseFloat(val)), 880, 24);
      updateInsight();
    } else if (act === 'm5_day') {
      Renderer.clearTrails();
      startTween('dayNumber', parseFloat(val), 820, A.YEAR_DAYS);
      updateInsight();
    } else if (act === 'm5_view') {
      app.mode5RightView = val;
      app.cameras[1].snapTo(val);
      buildSubToolbar();
      updateInsight();
    } else if (act === 'm6_type') {
      setupEclipseMode(val);
      buildSubToolbar();
      updateInsight();
    } else if (act === 'm6_stage') {
      setPlaying(false);
      startTween('moonPhaseDeg', parseFloat(val), 780, 360);
      updateInsight();
    } else if (act === 'm6_tilt') {
      app.mode6TiltOn = (val === 'tilted');
      showToast(app.mode6TiltOn
        ? '📐 백도 5.1° 기울기 ON: 달이 그림자를 비껴가 매달 식이 일어나지 않습니다!'
        : '📐 교점 0° 정렬: 태양-지구-달이 일직선에 놓여 개기일식·월식이 발생합니다!');
      buildSubToolbar();
      updateInsight();
    }
  });

  function setupEclipseMode(type) {
    app.mode6Type = type;
    app.options.showMoon = true;
    app.dayNumber = 171.5; // Summer Solstice -> high Noon Sun & clean view
    Renderer.clearTrails();
    app.cameras[0].snapTo('eclipse_space');
    if (type === 'solar') {
      app.options.xraySky = false; // Show dramatic daytime sky darkening into stars at totality!
      app.baseHour = localToBaseHour(12.0);
      app.moonPhaseDeg = 354.8; // Approach New Moon (0°) smoothly
      app.cameras[1].snapTo('eclipse_solar_sky');
      showToast('🌑 개기일식 시작: 달이 태양을 가리면서 낮 하늘이 어두워지고 코로나가 빛납니다!');
    } else {
      app.options.xraySky = true;
      app.baseHour = localToBaseHour(0.0);
      app.moonPhaseDeg = 173.8; // Approach Full Moon (180°) smoothly
      app.cameras[1].snapTo('eclipse_lunar_sky');
      showToast('🩸 개기월식 시작: 보름달이 지구 본그림자에 들어가며 붉은 블러드문으로 변합니다!');
    }
    syncToggleButtonsUI();
    setPlaying(true);
  }

  // === Switch Between the 5 Learning Missions ===
  function selectMission(missionId) {
    app.mission = missionId;
    document.querySelectorAll('.mission-btn').forEach((b) => {
      b.classList.toggle('active', b.dataset.mission === missionId);
    });

    app.tweens.dayNumber = null;
    app.tweens.baseHour = null;
    app.tweens.moonPhaseDeg = null;
    app.tweens.latDeg = null;
    app.tweens.lonDeg = null;
    Renderer.clearTrails();

    if (missionId === 'diurnal_annual') {
      app.cameras[0].snapTo(app.mode1Sky);
      app.cameras[1].snapTo(app.revolutionOn ? 'space_north' : 'polaris_earth');
      setPlaying(true);
    } else if (missionId === 'viewpoint_dir') {
      app.rotationOn = true;
      app.lockSolarTime = false;
      app.cameras[0].snapTo(app.mode2View);
      setPlaying(true);
    } else if (missionId === 'elliptical_seasons') {
      app.rotationOn = false;
      app.revolutionOn = true;
      app.lockSolarTime = true;
      app.baseHour = 12.0;
      app.baseRevSpeed = 24;
      app.cameras[0].snapTo('space_elliptical_3d');
      setPlaying(true);
    } else if (missionId === 'moon_phases') {
      app.options.showMoon = true;
      app.baseHour = 19.0;
      app.cameras[0].snapTo('moon_orbit_top');
      if (app.mode4RightView === 'earth_moon') app.cameras[1].snapTo('earth_moon');
      setPlaying(true);
    } else if (missionId === 'polaris_east_west') {
      app.rotationOn = true;
      app.revolutionOn = false;
      app.lockSolarTime = false;
      app.baseRotSpeed = 1.6;
      app.dayNumber = 79.5;
      app.baseHour = 6.0;
      app.cameras[0].snapTo('polaris_earth');
      app.cameras[1].snapTo(app.mode5RightView);
      setPlaying(true);
    } else if (missionId === 'eclipses') {
      setupEclipseMode(app.mode6Type);
    }

    syncToggleButtonsUI();
    syncObserverButtonsUI();
    buildSubToolbar();
    updateInsight();
  }

  function updateInsight() {
    if (app.mission === 'diurnal_annual') {
      if (app.lockSolarTime && app.revolutionOn) {
        insightText.textContent = '💡 [① 연주운동 타임랩스] 매일 같은 시각으로 고정하고 지구 공전만 진행 중입니다. 밤하늘 별자리와 태양의 고도·황도 12궁 위치가 1년 주기로 변하며 실시간 궤적이 그려집니다!';
      } else if (app.rotationOn && app.revolutionOn) {
        insightText.textContent = '💡 [① 자전+공전 동시 체험] 자전 속도와 공전 속도를 아래 슬라이더로 독립 조절해 보세요. 별자리와 태양이 함께 일주하면서 서서히 계절과 별자리가 달라집니다.';
      } else if (app.rotationOn) {
        insightText.textContent = '💡 [① 일주운동] 지구가 서→동(반시계)으로 자전하여 북극성 주위 별들이 반시계로 원운동하고, 태양·달·별이 동→남→서로 이동합니다. 3D 돔 위 계절별 태양 점선 호와 실시간 궤적을 비교해 보세요!';
      } else {
        insightText.textContent = '💡 [① 정지 상태] 상단에서 "자전 ON" 또는 "공전 ON"을 켜거나 아래 슬라이더로 시각과 날짜를 직접 움직여 보세요.';
      }
      return;
    }
    if (app.mission === 'viewpoint_dir') {
      const v = app.mode2View;
      if (v === 'earth_polaris') {
        insightText.textContent = '💡 [② 지구 → 북극성] 3D 원근 하늘에서 북극성(고도=위도)은 제자리에 있고 북두칠성·카시오페이아가 반시계 원운동을 합니다. "🚀 지구↔북극성 무빙"으로 우주로 날아올라 원인을 확인해 보세요!';
      } else if (v === 'polaris_earth') {
        insightText.textContent = '💡 [② 북극성 → 지구 ↺] 북극 위에서 보면 지구가 반시계로 자전합니다. 옆의 "남극→지구 ↻"를 누르면 3D 비행으로 회전 방향이 시계 방향으로 뒤집히는 모습을 볼 수 있습니다!';
      } else if (v === 'south_pole_earth') {
        insightText.textContent = '💡 [② 남극 → 지구 ↻] 똑같은 지구 자전이지만 남극 아래에서 올려다보면 시계(↻) 방향으로 보입니다. 관측 시점에 따라 겉보기 회전 방향이 반대가 됩니다!';
      } else if (v === 'earth_sun') {
        insightText.textContent = '💡 [② 지구 → 태양 추적] 카메라가 태양을 자동 추적합니다. 동→남→서 일주운동과 하지·춘추분·동지 3D 경로 호의 고도 차이를 생생하게 확인해 보세요!';
      } else if (v === 'earth_moon') {
        insightText.textContent = '💡 [② 지구 → 달 추적] GLSL 셰이더로 구현된 실제 태양광 위상의 3D 달을 추적합니다. 마우스 휠을 앞으로 굴리면 망원경처럼 달의 바다와 크레이터를 크게 확대할 수 있습니다!';
      } else if (v === 'sun_earth') {
        insightText.textContent = '💡 [② 태양 → 지구] 태양 앞에서 지구를 바라보는 시점입니다! 23.4° 기울어진 자전축, 한국(빨간 표시)의 낮·밤 통과, 지구 뒤로 스쳐가는 황도 12궁을 한눈에 볼 수 있습니다.';
      } else if (v === 'space_elliptical_3d') {
        insightText.textContent = '💡 [② 우주 전체] 태양계 전체의 타원 공전, 달의 공전 궤도, 23.4° 기울어진 지구 자전축이 항상 북극성(★)을 향하는 모습을 자유롭게 드래그·줌하며 관찰하세요.';
      } else {
        const p = CamSys.PRESETS[v];
        insightText.textContent = `💡 [② ${p ? p.nameKo : '시점 무빙'}] ${p ? p.dirBadge : ''} — 화면을 드래그해 360° 둘러보고, 휠로 줌인/줌아웃하거나 다른 시점 버튼으로 3D 비행해 보세요!`;
      }
      return;
    }
    if (app.mission === 'elliptical_seasons') {
      insightText.textContent = '💡 [③ 케플러 타원 공전과 사계절] 지구는 근일점(1/3·겨울)에서 태양에 가장 가깝고 빠릅니다(30.3 km/s)! 계절 변화의 핵심 원인은 23.4° 기울어진 자전축에 따른 햇빛 입사각과 낮 길이 차이입니다.';
      return;
    }
    if (app.mission === 'moon_phases') {
      insightText.textContent = '💡 [④ 달의 위상과 위치] 좌측 3D 우주에서는 늘 태양 쪽 절반만 밝게 빛납니다. 우측에서 "🔭 3D 달 망원경 추적"을 켜면 지구 하늘에서 실제 3D 달이 뜨고 지며 위상이 변하는 모습을 확대해 볼 수 있습니다!';
      return;
    }
    if (app.mission === 'polaris_east_west') {
      insightText.textContent = '💡 [⑤ 북극성과 동→서 태양] 정면으로 북극성(북 N)을 바라보면 오른손=동(E), 왼손=서(W), 등 뒤=남(S)입니다. 지구가 서→동으로 자전하며 오른손(동쪽)이 먼저 햇빛에 들어가 해가 동→남→서로 움직입니다!';
      return;
    }
    if (app.mode6TiltOn) {
      insightText.textContent = '💡 [⑥ 왜 매달 일식·월식이 안 일어날까?] 달의 공전 궤도(백도)가 지구 공전 궤도(황도)보다 약 5.1° 기울어져 있어, 대부분의 삭·망에는 달이 그림자 위나 아래로 비껴 지나갑니다. "0° 정렬" 버튼과 비교해 보세요!';
    } else if (app.mode6Type === 'solar') {
      insightText.textContent = '💡 [⑥ 개기일식 (태양-달-지구)] 삭(0°) 위치의 달이 태양을 정확히 가리며 달의 본그림자가 지구 표면에 맺힙니다! 개기 직전·직후의 다이아몬드 링과, 대낮에 하늘이 어두워지며 별과 태양 코로나가 드러나는 모습을 관찰하세요.';
    } else {
      insightText.textContent = '💡 [⑥ 개기월식 · 블러드문 (태양-지구-달)] 망(180°) 위치의 보름달이 지구의 둥근 본그림자(Umbra)로 들어가며 부분월식을 거쳐 붉은 블러드문으로 변합니다! 지구 대기를 통과한 붉은 빛(레일리 산란)이 달에 닿기 때문입니다.';
    }
  }

  function syncToggleButtonsUI() {
    document.querySelectorAll('.toggle-chip').forEach((b) => {
      b.classList.toggle('active', !!app.options[b.dataset.opt]);
    });
  }

  function syncObserverButtonsUI() {
    document.querySelectorAll('.obs-btn').forEach((b) => {
      b.classList.toggle('active', b.dataset.obs === app.obsPresetId);
    });
  }

  function moveObserverPreset(presetId) {
    const p = Catalog.OBSERVER_PRESETS.find((x) => x.id === presetId);
    if (!p) return;
    app.obsPresetId = presetId;
    syncObserverButtonsUI();
    Renderer.clearTrails();
    startTween('latDeg', p.lat, 850);
    startTween('lonDeg', p.lon, 850);
    const now = performance.now();
    if (presetId === 'south' && app.cameras[0].presetId === 'earth_polaris') {
      if (app.mission === 'diurnal_annual') app.mode1Sky = 'earth_south';
      if (app.mission === 'viewpoint_dir') app.mode2View = 'earth_south';
      app.cameras[0].flyTo('earth_south', now, 1000);
      buildSubToolbar();
    } else if (presetId === 'north' && app.cameras[0].presetId === 'earth_south' && app.mission === 'viewpoint_dir') {
      app.mode2View = 'earth_polaris';
      app.cameras[0].flyTo('earth_polaris', now, 1000);
      buildSubToolbar();
    }
    updateInsight();
  }

  // === Static UI Event Bindings ===
  document.querySelectorAll('.mission-btn').forEach((btn) => {
    btn.addEventListener('click', () => selectMission(btn.dataset.mission));
  });

  document.querySelectorAll('.obs-btn').forEach((btn) => {
    btn.addEventListener('click', () => moveObserverPreset(btn.dataset.obs));
  });

  sliderLat.addEventListener('input', () => {
    app.tweens.latDeg = null;
    app.latDeg = parseFloat(sliderLat.value);
    app.obsPresetId = 'custom';
    Renderer.clearTrails();
    syncObserverButtonsUI();
  });

  sliderLon.addEventListener('input', () => {
    app.tweens.lonDeg = null;
    app.lonDeg = parseFloat(sliderLon.value);
    app.obsPresetId = 'custom';
    syncObserverButtonsUI();
  });

  btnClearTrails.addEventListener('click', () => {
    Renderer.clearTrails();
    showToast('✨ 누적된 별·태양·달 궤적을 지웠습니다');
  });

  btnResetCam.addEventListener('click', () => {
    app.cameras[0].resetView();
    app.cameras[1].resetView();
  });

  btnToggleUI.addEventListener('click', () => {
    document.body.classList.toggle('ui-collapsed');
    btnToggleUI.textContent = document.body.classList.contains('ui-collapsed') ? '패널 펼치기' : '패널 접기';
    layoutOverlayChrome();
  });

  btnPlayPause.addEventListener('click', () => setPlaying(!app.playing));

  btnReverse.addEventListener('click', () => {
    app.direction *= -1;
    btnReverse.textContent = app.direction > 0 ? '▶ 정방향' : '◀ 역방향';
    btnReverse.classList.toggle('reversed', app.direction < 0);
  });

  sliderSpeed.addEventListener('input', () => {
    app.playbackSpeed = parseFloat(sliderSpeed.value);
    syncSpeedSlidersVisibility();
  });

  sliderRotSpeed.addEventListener('input', () => {
    const desiredRot = parseFloat(sliderRotSpeed.value);
    app.baseRotSpeed = desiredRot / Math.max(0.1, app.playbackSpeed);
    syncSpeedSlidersVisibility();
  });

  sliderRevSpeed.addEventListener('input', () => {
    const desiredRev = parseFloat(sliderRevSpeed.value);
    app.baseRevSpeed = desiredRev / Math.max(0.1, app.playbackSpeed);
    syncSpeedSlidersVisibility();
  });

  sliderDay.addEventListener('input', () => {
    app.tweens.dayNumber = null;
    app.dayNumber = parseFloat(sliderDay.value);
  });

  sliderHour.addEventListener('input', () => {
    app.tweens.baseHour = null;
    const desiredLocal = parseFloat(sliderHour.value);
    app.baseHour = localToBaseHour(desiredLocal);
  });

  sliderMoon.addEventListener('input', () => {
    app.tweens.moonPhaseDeg = null;
    app.moonPhaseDeg = parseFloat(sliderMoon.value);
  });

  document.querySelectorAll('.toggle-chip').forEach((btn) => {
    btn.addEventListener('click', () => {
      const opt = btn.dataset.opt;
      app.options[opt] = !app.options[opt];
      btn.classList.toggle('active', app.options[opt]);
      if (opt === 'showTrails' && !app.options.showTrails) Renderer.clearTrails();
      if (opt === 'showMoon' && !app.options.showMoon) Renderer.clearMoonTrail();
    });
  });

  // === Silky Spring-Damped Pointer Drag, Pinch & Wheel Zoom ===
  let dragState = null;
  let activeVpIdx = 0;
  const activePointers = new Map();
  let pinchState = null;

  function hitTestViewport(clientX, clientY) {
    const vps = getViewports();
    for (let i = 0; i < vps.length; i++) {
      const v = vps[i];
      if (clientX >= v.x && clientX <= v.x + v.w && clientY >= v.y && clientY <= v.y + v.h) return i;
    }
    return 0;
  }

  function applyZoomFactor(vpIdx, factor) {
    if (app.mission === 'moon_phases' && vpIdx === 1 && app.mode4RightView === '2d_panel') return;
    const cam = app.cameras[vpIdx];
    if (!cam) return;
    const bounds = CamSys.getZoomBounds(cam.presetId);
    cam.targetZoom = Math.max(bounds.min, Math.min(bounds.max, cam.targetZoom * factor));
  }

  webglCanvas.addEventListener('pointerdown', (e) => {
    const vpIdx = hitTestViewport(e.clientX, e.clientY);
    activeVpIdx = vpIdx;
    if (app.mission === 'moon_phases' && vpIdx === 1 && app.mode4RightView === '2d_panel') return;

    activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    webglCanvas.setPointerCapture(e.pointerId);

    if (activePointers.size === 2) {
      const pts = Array.from(activePointers.values());
      const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
      const midX = (pts[0].x + pts[1].x) * 0.5;
      const midY = (pts[0].y + pts[1].y) * 0.5;
      const pVp = hitTestViewport(midX, midY);
      activeVpIdx = pVp;
      pinchState = {
        vpIdx: pVp,
        lastDist: Math.max(1, dist),
      };
      dragState = null;
      return;
    }

    if (activePointers.size === 1) {
      dragState = {
        vpIdx,
        pointerId: e.pointerId,
        lastX: e.clientX,
        lastY: e.clientY,
      };
    }
  });

  webglCanvas.addEventListener('pointermove', (e) => {
    if (activePointers.has(e.pointerId)) {
      activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    }

    if (pinchState && activePointers.size >= 2) {
      const pts = Array.from(activePointers.values());
      const dist = Math.max(1, Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y));
      const ratio = dist / pinchState.lastDist;
      pinchState.lastDist = dist;
      applyZoomFactor(pinchState.vpIdx, ratio);
      return;
    }

    if (!dragState || e.pointerId !== dragState.pointerId) return;
    const dx = e.clientX - dragState.lastX;
    const dy = e.clientY - dragState.lastY;
    dragState.lastX = e.clientX;
    dragState.lastY = e.clientY;

    const cam = app.cameras[dragState.vpIdx];
    const preset = CamSys.PRESETS[cam.presetId];
    const sens = preset && preset.isSurface
      ? 0.0044 / Math.max(0.65, cam.zoom)
      : 0.0056;
    cam.targetYaw += dx * sens;
    cam.targetPitch = Math.max(-1.35, Math.min(1.35, cam.targetPitch + dy * sens));
  });

  function endPointer(e) {
    activePointers.delete(e.pointerId);
    try { webglCanvas.releasePointerCapture(e.pointerId); } catch (_) {}
    if (activePointers.size < 2) pinchState = null;
    if (dragState && dragState.pointerId === e.pointerId) {
      dragState = null;
    }
  }

  webglCanvas.addEventListener('pointerup', endPointer);
  webglCanvas.addEventListener('pointercancel', endPointer);

  webglCanvas.addEventListener('dblclick', (e) => {
    const vpIdx = hitTestViewport(e.clientX, e.clientY);
    activeVpIdx = vpIdx;
    app.cameras[vpIdx].resetView();
  });

  webglCanvas.addEventListener('wheel', (e) => {
    e.preventDefault();
    const vpIdx = hitTestViewport(e.clientX, e.clientY);
    activeVpIdx = vpIdx;
    const rawDy = e.deltaMode === 1 ? e.deltaY * 33 : (e.deltaMode === 2 ? e.deltaY * 300 : e.deltaY);
    const scaledDy = rawDy * (e.ctrlKey ? 2.5 : 1.0);
    const clampedDy = Math.max(-200, Math.min(200, scaledDy));
    const factor = Math.pow(1.00175, -clampedDy);
    applyZoomFactor(vpIdx, factor);
  }, { passive: false });

  window.addEventListener('keydown', (e) => {
    if (e.target.tagName === 'INPUT') return;
    if (e.code === 'Space') {
      e.preventDefault();
      setPlaying(!app.playing);
    } else if (e.key === '+' || e.key === '=') {
      e.preventDefault();
      const vpIdx = isTwoPanelMission() ? Math.min(activeVpIdx, 1) : 0;
      applyZoomFactor(vpIdx, 1.25);
    } else if (e.key === '-' || e.key === '_') {
      e.preventDefault();
      const vpIdx = isTwoPanelMission() ? Math.min(activeVpIdx, 1) : 0;
      applyZoomFactor(vpIdx, 0.8);
    } else if (e.key === 'h' || e.key === 'H') {
      btnToggleUI.click();
    } else if (e.key === 'r' || e.key === 'R') {
      app.cameras[0].resetView();
      app.cameras[1].resetView();
    } else if (e.key === 'c' || e.key === 'C') {
      btnClearTrails.click();
    } else if (e.key >= '1' && e.key <= '6') {
      const list = ['diurnal_annual', 'viewpoint_dir', 'elliptical_seasons', 'moon_phases', 'polaris_east_west', 'eclipses'];
      selectMission(list[parseInt(e.key, 10) - 1]);
    }
  });

  window.addEventListener('resize', resizeAll);

  // === Throttled 10Hz Diffed HUD Updater ===
  const lastHud = {};
  function setIfChanged(el, key, txt) {
    if (lastHud[key] !== txt) {
      lastHud[key] = txt;
      el.textContent = txt;
    }
  }

  function getLatName(latDeg) {
    if (Math.abs(latDeg - 37.5) < 1) return '서울';
    if (latDeg >= 88) return '북극점';
    if (latDeg <= -88) return '남극점';
    if (Math.abs(latDeg) < 2) return '적도';
    return '관측점';
  }

  function updateHUD(state) {
    const t = state.telemetry;
    const term = t.solarTerm ? ` (${t.solarTerm})` : '';
    setIfChanged(hudDate, 'date', `${t.dateStr}${term} · ${t.seasonName}`);

    const latStr = state.latDeg >= 0 ? `${state.latDeg.toFixed(1)}°N` : `${Math.abs(state.latDeg).toFixed(1)}°S`;
    const lonStr = state.lonDeg >= 0 ? `${Math.round(state.lonDeg)}°E` : `${Math.round(Math.abs(state.lonDeg))}°W`;
    const dayIcon = t.sunAltDeg > 2 ? '☀' : (t.sunAltDeg > -10 ? '🌅' : '🌙');
    setIfChanged(hudTime, 'time', `${t.timeStr} ${dayIcon} · ${getLatName(state.latDeg)} (${latStr}, ${lonStr})`);

    const tag = t.orbitTag ? ` (${t.orbitTag})` : '';
    setIfChanged(hudOrbit, 'orbit', `${t.earthDistStr}${tag} · ${t.earthSpeedStr}`);
    setIfChanged(hudSun, 'sun', `고도 ${t.sunAltDeg >= 0 ? '+' : ''}${t.sunAltDeg.toFixed(1)}° · 남중 ${t.noonAltDeg.toFixed(1)}° · 낮 ${t.daylightHours.toFixed(1)}h`);
    const ecActive = state.eclipse && (state.eclipse.solarStage !== 'none' || state.eclipse.lunarStage !== 'none');
    setIfChanged(hudMoon, 'moon', ecActive ? state.eclipse.label : `${t.moonShortName} (${t.moonIllumPct}%)`);

    if (document.activeElement !== sliderDay) {
      const yearFrac = (((state.dayNumber % A.YEAR_DAYS) + A.YEAR_DAYS) % A.YEAR_DAYS) / A.YEAR_DAYS;
      sliderDay.value = (yearFrac * 365).toFixed(1);
    }
    setIfChanged(valDay, 'vDay', t.dateStr);

    if (document.activeElement !== sliderHour) {
      sliderHour.value = (((state.solarHour % 24) + 24) % 24).toFixed(2);
    }
    setIfChanged(valHour, 'vHour', t.timeStr);

    if (document.activeElement !== sliderMoon) {
      sliderMoon.value = t.moonPhaseAngleDeg.toFixed(1);
    }
    setIfChanged(valMoon, 'vMoon', `${Math.round(t.moonPhaseAngleDeg)}° (${t.moonShortName})`);

    if (document.activeElement !== sliderLat) {
      sliderLat.value = state.latDeg.toFixed(1);
    }
    setIfChanged(valLat, 'vLat', latStr);

    if (document.activeElement !== sliderLon) {
      sliderLon.value = Math.round(state.lonDeg);
    }
    setIfChanged(valLon, 'vLon', lonStr);
  }

  // === Main Silky-Smooth 60-120fps Animation Loop ===
  let lastFrameMs = performance.now();
  let smoothDt = 1 / 60;
  let lastHudMs = -1000;

  function frame(nowMs) {
    const rawDt = Math.min(0.04, Math.max(0.001, (nowMs - lastFrameMs) / 1000));
    lastFrameMs = nowMs;
    smoothDt = smoothDt * 0.78 + rawDt * 0.22;

    // 1. Step smooth quintic tweens
    stepTweens(nowMs);

    // 2. Advance astronomical simulation with master playbackSpeed scaling Rotation, Revolution & Moon!
    if (app.playing) {
      const dir = app.direction;
      if (app.mission === 'eclipses') {
        const degRate = (app.mode6Type === 'solar' ? 1.25 : 1.4) * app.playbackSpeed * smoothDt * dir;
        app.moonPhaseDeg = (((app.moonPhaseDeg + degRate) % 360) + 360) % 360;
        // Loop gently across the active eclipse window so users can watch the full cycle continuously!
        if (app.mode6Type === 'solar') {
          const signed = app.moonPhaseDeg > 180 ? app.moonPhaseDeg - 360 : app.moonPhaseDeg;
          if (dir > 0 && signed > 6.5) app.moonPhaseDeg = 353.8;
          else if (dir < 0 && signed < -6.5) app.moonPhaseDeg = 6.2;
        } else {
          if (dir > 0 && app.moonPhaseDeg > 187.5) app.moonPhaseDeg = 172.8;
          else if (dir < 0 && app.moonPhaseDeg < 172.5) app.moonPhaseDeg = 187.2;
        }
      } else if (app.mission === 'moon_phases') {
        const moonDegPerSec = getEffectiveMoonDegPerSec();
        app.moonPhaseDeg = (((app.moonPhaseDeg + moonDegPerSec * smoothDt * dir) % 360) + 360) % 360;
        if (app.mode4RightView === 'earth_moon') {
          // Keep Moon high near southern culmination so all 8 phases stay cleanly above the 3D horizon!
          app.baseHour = localToBaseHour((12 + app.moonPhaseDeg / 15) % 24);
        } else {
          app.baseHour = (((app.baseHour + 1.8 * app.playbackSpeed * smoothDt * dir) % 24) + 24) % 24;
        }
      } else {
        const effRot = getEffectiveRotSpeed();
        const effRev = getEffectiveRevSpeed();
        let elapsedMoonDays = 0;
        if (app.lockSolarTime) {
          if (app.revolutionOn) {
            const dDays = effRev * smoothDt * dir;
            app.dayNumber += dDays;
            elapsedMoonDays = dDays;
          }
        } else {
          if (app.revolutionOn) {
            const dDays = effRev * smoothDt * dir;
            app.dayNumber += dDays;
            elapsedMoonDays = dDays;
          }
          if (app.rotationOn) {
            const dHours = effRot * smoothDt * dir;
            app.baseHour = (((app.baseHour + dHours) % 24) + 24) % 24;
            if (!app.revolutionOn) elapsedMoonDays = dHours / 24;
          }
        }
        if (app.moonOrbitOn) {
          const moonStepDays = elapsedMoonDays !== 0 ? elapsedMoonDays : (2.2 * app.playbackSpeed * smoothDt * dir);
          const dMoonDeg = (moonStepDays / A.MOON_SYNODIC_PERIOD) * 360;
          app.moonPhaseDeg = (((app.moonPhaseDeg + dMoonDeg) % 360) + 360) % 360;
        }
      }
    }

    // 3. Step critically-damped camera drag & zoom springs
    app.cameras[0].stepDamping(smoothDt);
    app.cameras[1].stepDamping(smoothDt);

    // 4. Compute exact celestial state (Keplerian enhanced ellipse ONLY in Mode 3 when enhanced is ON)
    const visualEcc = (app.mission === 'elliptical_seasons' && app.mode3EccEnhanced)
      ? A.EARTH_ENHANCED_ECC
      : A.EARTH_REAL_ECC;

    const eclipseFlat = app.mission === 'moon_phases' || (app.mission === 'eclipses' && !app.mode6TiltOn);
    // When Mode 6 tilt comparison is ON, place orbital node 90° from Sun so New/Full Moon sits at max ±5.145° tilt!
    const approxSunLon = A.computeEarthOrbit(app.dayNumber, visualEcc).realSunLon;
    const moonNodeLonRad = (app.mission === 'eclipses' && app.mode6TiltOn)
      ? (approxSunLon - Math.PI * 0.5)
      : undefined;

    const state = A.computeState({
      dayNumber: app.dayNumber,
      baseHour: app.baseHour,
      latDeg: app.latDeg,
      lonDeg: app.lonDeg,
      visualEcc,
      moonPhaseOverrideDeg: app.moonPhaseDeg,
      flatMoonOrbit: eclipseFlat,
      moonNodeLonRad,
    });

    // 5. Record real-time live trails in observer local frame
    if (app.playing) {
      Renderer.recordTrails(state, app.options.showTrails, app.options.showMoon);
    }

    // 6. Evaluate camera poses & render WebGL + 2D Overlay viewports
    Renderer.beginFrame();
    const vps = getViewports();
    const pose0 = app.cameras[0].evaluate(state, nowMs);
    const needsPose1 = isTwoPanelMission() && !(app.mission === 'moon_phases' && app.mode4RightView === '2d_panel');
    const pose1 = needsPose1 ? app.cameras[1].evaluate(state, nowMs) : null;

    const baseOpts = {
      ...app.options,
      safeTop: safeBounds.top,
      safeBottom: safeBounds.bottom,
    };

    if (app.mission === 'diurnal_annual') {
      const optL = {
        ...baseOpts,
      };
      const optR = {
        ...baseOpts,
        showDirectionArrows: true,
        highlightEllipse: false,
      };
      Renderer.renderSceneViewport(vps[0], pose0, state, starData, optL, null, nowMs);
      if (app.mode1Split && vps[1] && pose1) {
        Renderer.renderSceneViewport(vps[1], pose1, state, starData, optR, pose0, nowMs);
      }
    } else if (app.mission === 'viewpoint_dir') {
      const preset = CamSys.PRESETS[app.mode2View];
      let banner = preset ? `관측 시점: ${preset.nameKo}  |  ${preset.dirBadge}` : '';
      if (app.latDeg >= 85 && preset && preset.isSurface) {
        banner = '북극점(90°N) 관측  |  북극성이 천정(90°), 별들이 수평 반시계 회전 ↺';
      } else if (app.latDeg <= -85 && preset && preset.isSurface) {
        banner = '남극점(-90°S) 관측  |  천구의 남극이 천정(90°), 별들이 수평 시계 회전 ↻';
      } else if (Math.abs(app.latDeg) <= 3 && preset && preset.isSurface) {
        banner = '적도(0°) 관측  |  별과 태양이 동쪽에서 수직(90°)으로 떠서 서쪽으로 짐';
      }
      const opt = {
        ...baseOpts,
        showDirectionArrows: true,
        directionBannerText: banner,
      };
      Renderer.renderSceneViewport(vps[0], pose0, state, starData, opt, null, nowMs);
    } else if (app.mission === 'elliptical_seasons') {
      const opt = {
        ...baseOpts,
        highlightEllipse: true,
        showSeasonsInset: true,
        earthScaleMult: 1.45,
      };
      Renderer.renderSceneViewport(vps[0], pose0, state, starData, opt, null, nowMs);
    } else if (app.mission === 'moon_phases') {
      Renderer.renderSceneViewport(vps[0], pose0, state, starData, baseOpts, null, nowMs);
      if (app.mode4RightView === 'earth_moon') {
        Renderer.renderSceneViewport(vps[1], pose1, state, starData, baseOpts, null, nowMs);
      } else {
        Renderer.renderMoonPhasePanel(vps[1], state, nowMs, safeBounds.top, safeBounds.bottom);
      }
    } else if (app.mission === 'polaris_east_west') {
      const optL = {
        ...baseOpts,
        showDirectionArrows: true,
        showObserverCompass: true,
        mode5SpaceOverlay: true,
        hideEarthLabel: true,
      };
      const optR = {
        ...baseOpts,
      };
      Renderer.renderSceneViewport(vps[0], pose0, state, starData, optL, null, nowMs);
      Renderer.renderSceneViewport(vps[1], pose1, state, starData, optR, null, nowMs);
    } else if (app.mission === 'eclipses') {
      const optL = {
        ...baseOpts,
        showEclipseCones: true,
        hideEarthLabel: false,
      };
      const optR = {
        ...baseOpts,
        showSunPath: false,
        showTrails: false,
      };
      Renderer.renderSceneViewport(vps[0], pose0, state, starData, optL, null, nowMs);
      Renderer.renderSceneViewport(vps[1], pose1, state, starData, optR, null, nowMs);
    }

    // 7. Diffed 10Hz HUD update
    if (nowMs - lastHudMs >= 100) {
      lastHudMs = nowMs;
      updateHUD(state);
    }

    requestAnimationFrame(frame);
  }

  // === Initialize ===
  resizeAll();
  selectMission('diurnal_annual');
  requestAnimationFrame(frame);
})();
