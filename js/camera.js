/**
 * Ultra-Smooth Spring-Damped 3D Camera Controller (WebGL Perspective + Cinematic Flying)
 * - Frame-rate independent exponential damping on drag (yaw/pitch) & wheel zoom
 * - C2 Quintic smootherstep + Quaternion SLERP cinematic camera flight with outward arc
 * - Natural human-eye Perspective FOV on Earth surface (zero fisheye distortion!)
 * - Dedicated poses including Earth->Sun tracking, Earth->Moon telescope tracking,
 *   Earth->Wide Sky, Sun->Earth, Earth<->Polaris shuttle, North/South Pole, Elliptical 3D, and Transparent Dome
 */

window.CameraSystem = (function () {
  const A = window.Astronomy;

  const PRESETS = {
    earth_south: {
      id: 'earth_south',
      isSurface: true,
      nameKo: '지구 → 남쪽 하늘',
      dirBadge: '동(좌) → 남(위) → 서(우)',
    },
    earth_polaris: {
      id: 'earth_polaris',
      isSurface: true,
      nameKo: '지구 → 북극성 (북쪽 하늘)',
      dirBadge: '북극성 중심 반시계 ↺',
    },
    earth_east: {
      id: 'earth_east',
      isSurface: true,
      nameKo: '지구 → 동쪽 하늘',
      dirBadge: '오른쪽 위로 비스듬히 상승 ↗',
    },
    earth_west: {
      id: 'earth_west',
      isSurface: true,
      nameKo: '지구 → 서쪽 하늘',
      dirBadge: '오른쪽 아래로 비스듬히 하강 ↘',
    },
    earth_sun: {
      id: 'earth_sun',
      isSurface: true,
      nameKo: '지구 → 태양 자동 추적',
      dirBadge: '태양 일주·연주 실시간 추적 ☀',
    },
    earth_moon: {
      id: 'earth_moon',
      isSurface: true,
      nameKo: '지구 → 달 망원경 추적',
      dirBadge: '달 위상·일주 실시간 추적 🌙 (휠로 확대)',
    },
    earth_sky: {
      id: 'earth_sky',
      isSurface: true,
      nameKo: '지구 → 동·남·서 광각 하늘',
      dirBadge: '동(일출) → 남(남중) → 서(일몰) 한눈에 보기 🌌',
    },
    polaris_earth: {
      id: 'polaris_earth',
      isSurface: false,
      nameKo: '북극성 시점 → 지구 자전',
      dirBadge: '반시계 방향 자전 ↺ (서→동)',
    },
    south_pole_earth: {
      id: 'south_pole_earth',
      isSurface: false,
      nameKo: '우주 남극 → 지구 자전',
      dirBadge: '시계 방향 자전 ↻ (같은 회전!)',
    },
    sun_earth: {
      id: 'sun_earth',
      isSurface: false,
      nameKo: '태양 시점 → 지구 바라보기',
      dirBadge: '자전축 23.4° 기울기 · 황도 12궁 배경 🔥',
    },
    space_north: {
      id: 'space_north',
      isSurface: false,
      nameKo: '태양계 북극 → 공전 조망',
      dirBadge: '반시계 방향 공전 ↺',
    },
    space_south: {
      id: 'space_south',
      isSurface: false,
      nameKo: '태양계 남극 → 공전 조망',
      dirBadge: '시계 방향 공전 ↻',
    },
    space_elliptical_3d: {
      id: 'space_elliptical_3d',
      isSurface: false,
      nameKo: '우주 전체 · 타원 공전 3D',
      dirBadge: '근일점(겨울·빠름) ↔ 원일점(여름·느림)',
    },
    moon_orbit_top: {
      id: 'moon_orbit_top',
      isSurface: false,
      nameKo: '우주 북극 → 지구·달 공전',
      dirBadge: '달 반시계 공전 ↺ (29.5일 주기)',
    },
    observer_dome: {
      id: 'observer_dome',
      isSurface: false,
      isDome: true,
      nameKo: '북극성 정면 3D 투명 천구',
      dirBadge: '앞=북(북극성) · 오른손=동 · 왼손=서',
    },
    eclipse_space: {
      id: 'eclipse_space',
      isSurface: false,
      nameKo: '우주 3D 일식·월식 그림자 원뿔',
      dirBadge: '본그림자·반그림자 · 5.1° 백도 기울기 비교',
    },
    eclipse_solar_sky: {
      id: 'eclipse_solar_sky',
      isSurface: true,
      nameKo: '지구 망원경 → 개기일식',
      dirBadge: '달이 태양을 가리는 일식 관측 🌑',
    },
    eclipse_lunar_sky: {
      id: 'eclipse_lunar_sky',
      isSurface: true,
      nameKo: '지구 망원경 → 개기월식',
      dirBadge: '지구 본그림자 속 블러드문 관측 🩸',
    },
  };

  // Build orthonormal right-handed basis (right, up, forward) where right = forward x upHint
  function makeBasis(forward, upHint) {
    const f = A.vNorm(forward);
    let r = A.vCross(f, upHint);
    if (A.vLen(r) < 1e-5) {
      const alt = Math.abs(f[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0];
      r = A.vCross(f, alt);
    }
    r = A.vNorm(r);
    const u = A.vNorm(A.vCross(r, f));
    return { right: r, up: u, forward: f };
  }

  function basisToQuat(basis) {
    const r = basis.right;
    const u = basis.up;
    const b = [-basis.forward[0], -basis.forward[1], -basis.forward[2]];
    const m00 = r[0], m01 = u[0], m02 = b[0];
    const m10 = r[1], m11 = u[1], m12 = b[1];
    const m20 = r[2], m21 = u[2], m22 = b[2];

    const trace = m00 + m11 + m22;
    let x, y, z, w;
    if (trace > 0) {
      const s = 0.5 / Math.sqrt(trace + 1.0);
      w = 0.25 / s;
      x = (m21 - m12) * s;
      y = (m02 - m20) * s;
      z = (m10 - m01) * s;
    } else if (m00 > m11 && m00 > m22) {
      const s = 2.0 * Math.sqrt(1.0 + m00 - m11 - m22);
      w = (m21 - m12) / s;
      x = 0.25 * s;
      y = (m01 + m10) / s;
      z = (m02 + m20) / s;
    } else if (m11 > m22) {
      const s = 2.0 * Math.sqrt(1.0 + m11 - m00 - m22);
      w = (m02 - m20) / s;
      x = (m01 + m10) / s;
      y = 0.25 * s;
      z = (m12 + m21) / s;
    } else {
      const s = 2.0 * Math.sqrt(1.0 + m22 - m00 - m11);
      w = (m10 - m01) / s;
      x = (m02 + m20) / s;
      y = (m12 + m21) / s;
      z = 0.25 * s;
    }
    const len = Math.hypot(x, y, z, w) || 1;
    return [x / len, y / len, z / len, w / len];
  }

  function quatSlerp(q1, q2, t) {
    let x1 = q1[0], y1 = q1[1], z1 = q1[2], w1 = q1[3];
    let x2 = q2[0], y2 = q2[1], z2 = q2[2], w2 = q2[3];
    let dot = x1 * x2 + y1 * y2 + z1 * z2 + w1 * w2;
    if (dot < 0) {
      dot = -dot;
      x2 = -x2; y2 = -y2; z2 = -z2; w2 = -w2;
    }
    if (dot > 0.9995) {
      const rx = x1 + (x2 - x1) * t;
      const ry = y1 + (y2 - y1) * t;
      const rz = z1 + (z2 - z1) * t;
      const rw = w1 + (w2 - w1) * t;
      const l = Math.hypot(rx, ry, rz, rw) || 1;
      return [rx / l, ry / l, rz / l, rw / l];
    }
    const theta0 = Math.acos(Math.max(-1, Math.min(1, dot)));
    const sin0 = Math.sin(theta0);
    const s1 = Math.sin((1 - t) * theta0) / sin0;
    const s2 = Math.sin(t * theta0) / sin0;
    return [
      s1 * x1 + s2 * x2,
      s1 * y1 + s2 * y2,
      s1 * z1 + s2 * z2,
      s1 * w1 + s2 * w2,
    ];
  }

  function quatToBasis(q) {
    const [x, y, z, w] = q;
    const xx = x * x, yy = y * y, zz = z * z;
    const xy = x * y, xz = x * z, yz = y * z;
    const wx = w * x, wy = w * y, wz = w * z;

    return {
      right: A.vNorm([1 - 2 * (yy + zz), 2 * (xy + wz), 2 * (xz - wy)]),
      up: A.vNorm([2 * (xy - wz), 1 - 2 * (xx + zz), 2 * (yz + wx)]),
      forward: A.vNorm([-(2 * (xz + wy)), -(2 * (yz - wx)), -(1 - 2 * (xx + yy))]),
    };
  }

  // C2 Quintic smootherstep (zero velocity & zero acceleration at endpoints)
  function smootherstep(t) {
    const x = Math.max(0, Math.min(1, t));
    return x * x * x * (x * (x * 6 - 15) + 10);
  }

  function localAzAltToWorldDir(obs, azRad, altRad) {
    // azRad = 0 -> North, +PI/2 -> East, PI -> South, -PI/2 -> West
    const cosA = Math.cos(altRad);
    const sinA = Math.sin(altRad);
    const cosZ = Math.cos(azRad);
    const sinZ = Math.sin(azRad);
    return A.vNorm([
      cosA * (cosZ * obs.north[0] + sinZ * obs.east[0]) + sinA * obs.zenith[0],
      cosA * (cosZ * obs.north[1] + sinZ * obs.east[1]) + sinA * obs.zenith[1],
      cosA * (cosZ * obs.north[2] + sinZ * obs.east[2]) + sinA * obs.zenith[2],
    ]);
  }

  const MIN_SURFACE_FOV = 2.0;
  const MAX_SURFACE_FOV = 134;

  const SURFACE_BASE_FOV = {
    earth_polaris: 66,
    earth_south: 92,
    earth_east: 72,
    earth_west: 72,
    earth_sun: 66,
    earth_moon: 50,
    earth_sky: 112,
    eclipse_solar_sky: 22,
    eclipse_lunar_sky: 20,
  };

  const SPACE_ZOOM_BOUNDS = {
    observer_dome:       { min: 0.18, max: 8.0 },
    polaris_earth:       { min: 0.08, max: 5.0 },
    south_pole_earth:    { min: 0.08, max: 4.6 },
    sun_earth:           { min: 0.22, max: 12.0 },
    space_north:         { min: 0.18, max: 14.0 },
    space_south:         { min: 0.18, max: 13.0 },
    space_elliptical_3d: { min: 0.18, max: 10.0 },
    eclipse_space:       { min: 0.10, max: 7.5 },
    moon_orbit_top:      { min: 0.10, max: 8.0 },
  };

  function getZoomBounds(presetId) {
    const preset = PRESETS[presetId];
    if (preset && preset.isSurface) {
      const baseFov = SURFACE_BASE_FOV[presetId] || 66;
      return {
        min: baseFov / MAX_SURFACE_FOV,
        max: baseFov / MIN_SURFACE_FOV,
      };
    }
    return SPACE_ZOOM_BOUNDS[presetId] || { min: 0.15, max: 10.0 };
  }

  function computePresetPose(presetId, state, opts) {
    const yaw = opts.yaw || 0;
    const pitch = opts.pitch || 0;
    const zoom = opts.zoom || 1;

    const earthPos = state.bodies.earth.pos;
    const sunPos = state.bodies.sun.pos;
    const obs = state.observer;
    const preset = PRESETS[presetId] || PRESETS.earth_south;

    // === 1. EARTH SURFACE (1st-person True 3D Perspective Sky) VIEWS ===
    if (preset.isSurface) {
      let baseAz = 0;   // 0=North, +PI/2=East, PI=South, -PI/2=West
      let baseAlt = 28 * A.DEG;
      let baseFov = SURFACE_BASE_FOV[presetId] || 66;

      if (presetId === 'earth_polaris') {
        baseAz = 0;
        if (state.latDeg >= 70) baseAlt = Math.min(72, state.latDeg * 0.80) * A.DEG;
        else if (state.latDeg >= 0) baseAlt = Math.max(14, (state.latDeg - 4)) * A.DEG;
        else baseAlt = 14 * A.DEG;
      } else if (presetId === 'earth_south') {
        baseAz = Math.PI;
        baseAlt = state.latDeg <= -60
          ? Math.min(70, Math.abs(state.latDeg) * 0.78) * A.DEG
          : 32 * A.DEG;
      } else if (presetId === 'earth_east') {
        baseAz = Math.PI * 0.5;
        baseAlt = 22 * A.DEG;
      } else if (presetId === 'earth_west') {
        baseAz = -Math.PI * 0.5;
        baseAlt = 22 * A.DEG;
      } else if (presetId === 'earth_sun' || presetId === 'eclipse_solar_sky') {
        const sDir = state.realSunDir;
        const sN = A.vDot(sDir, obs.north);
        const sE = A.vDot(sDir, obs.east);
        const sZ = Math.max(-0.96, Math.min(0.96, A.vDot(sDir, obs.zenith)));
        baseAz = Math.atan2(sE, sN);
        baseAlt = Math.asin(sZ);
      } else if (presetId === 'earth_moon' || presetId === 'eclipse_lunar_sky') {
        const mDir = state.bodies.moon.dir;
        const mN = A.vDot(mDir, obs.north);
        const mE = A.vDot(mDir, obs.east);
        const mZ = Math.max(-0.96, Math.min(0.96, A.vDot(mDir, obs.zenith)));
        baseAz = Math.atan2(mE, mN);
        baseAlt = Math.asin(mZ);
      } else if (presetId === 'earth_sky') {
        baseAz = Math.PI;
        baseAlt = 34 * A.DEG;
      }

      const finalAz = baseAz - yaw;
      const finalAlt = Math.max(-28 * A.DEG, Math.min(86 * A.DEG, baseAlt + pitch));
      const dir = localAzAltToWorldDir(obs, finalAz, finalAlt);
      const basis = makeBasis(dir, obs.zenith);

      // Stand right on the observer's location on Earth's surface!
      const pos = A.vAdd(obs.worldPos, A.vScale(obs.zenith, 0.25));

      return {
        pos,
        basis,
        fov: Math.max(MIN_SURFACE_FOV, Math.min(MAX_SURFACE_FOV, baseFov / zoom)),
        zoom,
        lookAz: finalAz,
        lookAlt: finalAlt,
        surfaceBlend: 1,
        isSurface: true,
        isDome: false,
        focusPos: earthPos,
        focusName: 'earth',
        presetId,
      };
    }

    // === 2. TRANSPARENT CELESTIAL DOME (Mode 5 Right Panel) ===
    // Local dome coordinate system: +Y = North (Polaris), +X = East, +Z = Zenith
    if (presetId === 'observer_dome') {
      const dist = 3.55 / zoom;
      const baseElev = 27 * A.DEG;
      const elev = Math.max(6 * A.DEG, Math.min(82 * A.DEG, baseElev + pitch));
      const az = -Math.PI * 0.5 - yaw;
      const pos = [
        dist * Math.cos(elev) * Math.cos(az),
        dist * Math.cos(elev) * Math.sin(az),
        dist * Math.sin(elev) + 0.12,
      ];
      const target = [0, 0.04, 0.22];
      const basis = makeBasis(A.vSub(target, pos), [0, 0, 1]);
      return {
        pos,
        basis,
        fov: 44,
        zoom,
        surfaceBlend: 0,
        isSurface: false,
        isDome: true,
        focusPos: target,
        focusName: 'dome',
        presetId,
      };
    }

    // === 3. SPACE 3D VIEWS ===
    const toSun = A.vNorm(A.vSub(sunPos, earthPos));

    // North Pole view of rotating Earth (Sunlight from BOTTOM -> 06h=LEFT, 12h=BOTTOM, 18h=RIGHT, 00h=TOP)
    if (presetId === 'polaris_earth') {
      const focusPos = earthPos;
      const dist = 52 / zoom;
      const sunEq = A.vNorm(A.vSub(toSun, A.vScale(A.E_Z, A.vDot(toSun, A.E_Z))));
      const upBase = A.vScale(sunEq, -1);
      const tilt = Math.max(0.04, Math.min(1.42, 10 * A.DEG + pitch));
      let rel = A.vAdd(
        A.vScale(A.E_Z, dist * Math.cos(tilt)),
        A.vScale(sunEq, dist * Math.sin(tilt))
      );
      rel = A.rotateAxis(rel, A.E_Z, -yaw);
      const pos = A.vAdd(focusPos, rel);
      const upRot = A.rotateAxis(upBase, A.E_Z, -yaw);
      const basis = makeBasis(A.vSub(focusPos, pos), upRot);
      return {
        pos, basis, fov: 44, zoom, surfaceBlend: 0, isSurface: false, isDome: false,
        focusPos, focusName: 'earth', presetId,
      };
    }

    // South Pole view of rotating Earth (Exact same rotation looks CLOCKWISE!)
    if (presetId === 'south_pole_earth') {
      const focusPos = earthPos;
      const dist = 48 / zoom;
      const sunEq = A.vNorm(A.vSub(toSun, A.vScale(A.E_Z, A.vDot(toSun, A.E_Z))));
      const upBase = A.vScale(sunEq, -1);
      const tilt = Math.max(0.04, Math.min(1.42, 10 * A.DEG + pitch));
      let rel = A.vAdd(
        A.vScale(A.E_Z, -dist * Math.cos(tilt)),
        A.vScale(sunEq, dist * Math.sin(tilt))
      );
      rel = A.rotateAxis(rel, A.E_Z, yaw);
      const pos = A.vAdd(focusPos, rel);
      const upRot = A.rotateAxis(upBase, A.E_Z, yaw);
      const basis = makeBasis(A.vSub(focusPos, pos), upRot);
      return {
        pos, basis, fov: 44, zoom, surfaceBlend: 0, isSurface: false, isDome: false,
        focusPos, focusName: 'earth', presetId,
      };
    }

    // Sun -> Earth View (Stand just outside Sun looking straight at Earth & background Zodiac!)
    if (presetId === 'sun_earth') {
      const sunToEarth = A.vNorm(A.vSub(earthPos, sunPos));
      const worldUp = [0, 0, 1];
      const right = A.vNorm(A.vCross(sunToEarth, worldUp));
      const distToEarth = A.vLen(A.vSub(earthPos, sunPos));
      const minDist = 11.5;
      const maxDist = Math.max(24, distToEarth - 20);
      const desiredDist = 56 / zoom;
      const camDistFromEarth = Math.max(minDist, Math.min(maxDist, desiredDist));
      // Smoothly continue zooming via FOV once camera distance reaches Earth surface or Sun edge
      const fovRatio = desiredDist / camDistFromEarth;
      const dynFov = Math.max(10, Math.min(98, 42 * fovRatio));
      const basePos = A.vSub(earthPos, A.vScale(sunToEarth, camDistFromEarth));
      const offScale = Math.min(1.15, camDistFromEarth / 56);
      const sideOff = Math.sin(-yaw) * 26 * offScale;
      const upOff = Math.sin(pitch) * 24 * offScale;
      const pos = A.vAdd(
        A.vAdd(basePos, A.vScale(right, sideOff)),
        A.vScale(worldUp, upOff + 3.0 * offScale)
      );
      const basis = makeBasis(A.vSub(earthPos, pos), worldUp);
      return {
        pos, basis, fov: dynFov, zoom, surfaceBlend: 0, isSurface: false, isDome: false,
        focusPos: earthPos, focusName: 'sun_earth', presetId,
      };
    }

    // Solar System North Ecliptic Pole (+Z)
    if (presetId === 'space_north') {
      const focusPos = sunPos;
      const dist = 420 / zoom;
      const tiltRad = Math.max(0.05, Math.min(Math.PI * 0.48, 16 * A.DEG + pitch));
      const az = -Math.PI * 0.5 - yaw;
      const pos = [
        dist * Math.sin(tiltRad) * Math.cos(az),
        dist * Math.sin(tiltRad) * Math.sin(az),
        dist * Math.cos(tiltRad),
      ];
      const basis = makeBasis(A.vSub(focusPos, pos), [0, 0, 1]);
      return {
        pos, basis, fov: 48, zoom, surfaceBlend: 0, isSurface: false, isDome: false,
        focusPos, focusName: 'sun', presetId,
      };
    }

    // Solar System South Ecliptic Pole (-Z) -> Orbit looks CLOCKWISE!
    if (presetId === 'space_south') {
      const focusPos = sunPos;
      const dist = 390 / zoom;
      const tiltRad = Math.max(0.05, Math.min(Math.PI * 0.48, 16 * A.DEG + pitch));
      const az = -Math.PI * 0.5 + yaw;
      const pos = [
        dist * Math.sin(tiltRad) * Math.cos(az),
        dist * Math.sin(tiltRad) * Math.sin(az),
        -dist * Math.cos(tiltRad),
      ];
      const basis = makeBasis(A.vSub(focusPos, pos), [0, 0, -1]);
      return {
        pos, basis, fov: 48, zoom, surfaceBlend: 0, isSurface: false, isDome: false,
        focusPos, focusName: 'sun', presetId,
      };
    }

    // Mode 3 & Space Overview: Elliptical Orbit & 23.5° Tilt 3D Showcase
    if (presetId === 'space_elliptical_3d') {
      const focusPos = [0, 10, 0];
      const dist = 335 / zoom;
      const tiltRad = Math.max(0.06, Math.min(Math.PI * 0.47, 42 * A.DEG + pitch));
      const az = (-20 * A.DEG) - yaw;
      const rel = [
        dist * Math.sin(tiltRad) * Math.cos(az),
        dist * Math.sin(tiltRad) * Math.sin(az),
        dist * Math.cos(tiltRad),
      ];
      const pos = A.vAdd(focusPos, rel);
      const basis = makeBasis(A.vSub(focusPos, pos), [0, 0, 1]);
      return {
        pos, basis, fov: 46, zoom, surfaceBlend: 0, isSurface: false, isDome: false,
        focusPos, focusName: 'sun', presetId,
      };
    }

    // Mode 6: Eclipse Space Side-Oblique View (Sunlight from RIGHT, +Z UP so 5.1° vertical tilt & shadow cones read clearly!)
    if (presetId === 'eclipse_space') {
      const focusPos = earthPos;
      const dist = 86 / zoom;
      const perpSun = A.vNorm(A.vCross([0, 0, 1], toSun));
      const elev = Math.max(-1.25, Math.min(1.25, 16 * A.DEG + pitch));
      let rel = A.vAdd(
        A.vScale(perpSun, -dist * Math.cos(elev)),
        [0, 0, dist * Math.sin(elev)]
      );
      rel = A.rotateAxis(rel, [0, 0, 1], -yaw);
      const pos = A.vAdd(focusPos, rel);
      const basis = makeBasis(A.vSub(focusPos, pos), [0, 0, 1]);
      return {
        pos, basis, fov: 44, zoom, surfaceBlend: 0, isSurface: false, isDome: false,
        focusPos, focusName: 'eclipse_sys', presetId,
      };
    }

    // Mode 4: Moon Orbit View centered on Earth, Sunlight cleanly from RIGHT (+screenX)!
    const focusPos = earthPos;
    const dist = 94 / zoom;
    const perpSun = A.vNorm(A.vCross([0, 0, 1], toSun));
    const tiltRad = Math.max(0.02, Math.min(1.35, 11 * A.DEG + pitch));
    let rel = A.vAdd(
      [0, 0, dist * Math.cos(tiltRad)],
      A.vScale(perpSun, -dist * Math.sin(tiltRad))
    );
    rel = A.rotateAxis(rel, [0, 0, 1], -yaw);
    const upRot = A.rotateAxis(perpSun, [0, 0, 1], -yaw);
    const pos = A.vAdd(focusPos, rel);
    const basis = makeBasis(A.vSub(focusPos, pos), upRot);
    return {
      pos, basis, fov: 46, zoom, surfaceBlend: 0, isSurface: false, isDome: false,
      focusPos, focusName: 'moon_sys', presetId: 'moon_orbit_top',
    };
  }

  // Create a spring-damped camera controller
  function createCameraController(initialPresetId) {
    return {
      presetId: initialPresetId || 'earth_south',

      yaw: 0,
      pitch: 0,
      zoom: 1,
      targetYaw: 0,
      targetPitch: 0,
      targetZoom: 1,

      transitioning: false,
      transStartMs: 0,
      transDurationMs: 1250,
      fromPresetId: null,
      fromYaw: 0,
      fromPitch: 0,
      fromZoom: 1,

      lastPose: null,

      snapTo(newPresetId) {
        this.presetId = newPresetId;
        this.yaw = 0; this.pitch = 0; this.zoom = 1;
        this.targetYaw = 0; this.targetPitch = 0; this.targetZoom = 1;
        this.transitioning = false;
        this.fromPresetId = null;
      },

      flyTo(newPresetId, nowMs, durationMs) {
        if (newPresetId === this.presetId && !this.transitioning) {
          this.targetYaw = 0;
          this.targetPitch = 0;
          this.targetZoom = 1;
          return;
        }
        const curIsDome = PRESETS[this.presetId] && PRESETS[this.presetId].isDome;
        const nxtIsDome = PRESETS[newPresetId] && PRESETS[newPresetId].isDome;
        if (curIsDome !== nxtIsDome) {
          this.snapTo(newPresetId);
          return;
        }

        const curSurf = PRESETS[this.presetId] && PRESETS[this.presetId].isSurface;
        const nxtSurf = PRESETS[newPresetId] && PRESETS[newPresetId].isSurface;

        this.fromPresetId = this.presetId;
        this.fromYaw = this.yaw;
        this.fromPitch = this.pitch;
        this.fromZoom = this.zoom;

        this.presetId = newPresetId;
        this.yaw = 0; this.pitch = 0; this.zoom = 1;
        this.targetYaw = 0; this.targetPitch = 0; this.targetZoom = 1;
        this.transitioning = true;
        this.transStartMs = nowMs;
        this.transDurationMs = durationMs || ((curSurf && nxtSurf) ? 880 : 1420);
      },

      resetView() {
        this.targetYaw = 0;
        this.targetPitch = 0;
        this.targetZoom = 1;
      },

      stepDamping(dt) {
        const kRot = 1 - Math.exp(-14 * dt);
        const kZoom = 1 - Math.exp(-12 * dt);
        this.yaw += (this.targetYaw - this.yaw) * kRot;
        this.pitch += (this.targetPitch - this.pitch) * kRot;
        const logCur = Math.log(Math.max(1e-4, this.zoom));
        const logTgt = Math.log(Math.max(1e-4, this.targetZoom));
        this.zoom = Math.exp(logCur + (logTgt - logCur) * kZoom);
      },

      evaluate(state, nowMs) {
        const targetPose = computePresetPose(this.presetId, state, {
          yaw: this.yaw,
          pitch: this.pitch,
          zoom: this.zoom,
        });

        if (!this.transitioning || !this.fromPresetId) {
          this.lastPose = targetPose;
          return targetPose;
        }

        const rawT = (nowMs - this.transStartMs) / this.transDurationMs;
        if (rawT >= 1) {
          this.transitioning = false;
          this.lastPose = targetPose;
          return targetPose;
        }

        const u = smootherstep(rawT);
        const fromPose = computePresetPose(this.fromPresetId, state, {
          yaw: this.fromYaw,
          pitch: this.fromPitch,
          zoom: this.fromZoom,
        });

        // Smooth curved flight path (never clips through Earth or Sun!)
        let pos = A.vLerp(fromPose.pos, targetPose.pos, u);
        const chord = A.vSub(targetPose.pos, fromPose.pos);
        const dist = A.vLen(chord);
        if (dist > 3) {
          const arcBell = Math.sin(Math.PI * u);
          const dir = A.vScale(chord, 1 / dist);
          let side = A.vCross(dir, A.E_Z);
          if (A.vLen(side) < 0.15) side = A.vCross(dir, [1, 0, 0]);
          side = A.vNorm(side);
          const isPoleFlip =
            (this.fromPresetId === 'polaris_earth' && this.presetId === 'south_pole_earth') ||
            (this.fromPresetId === 'south_pole_earth' && this.presetId === 'polaris_earth') ||
            (this.fromPresetId === 'space_north' && this.presetId === 'space_south') ||
            (this.fromPresetId === 'space_south' && this.presetId === 'space_north');
          const surfaceSwitch = fromPose.isSurface !== targetPose.isSurface;
          const arcMag = isPoleFlip ? dist * 0.56 : (surfaceSwitch ? Math.min(42, dist * 0.28) : Math.min(75, dist * 0.22));
          pos = A.vAdd(pos, A.vScale(side, arcBell * arcMag * (surfaceSwitch ? 0.45 : 1.0)));
          if (!isPoleFlip) {
            pos = A.vAdd(pos, A.vScale(A.E_Z, arcBell * arcMag * (surfaceSwitch ? 0.55 : 0.24)));
          }
        }

        const qA = basisToQuat(fromPose.basis);
        const qB = basisToQuat(targetPose.basis);
        const basis = quatToBasis(quatSlerp(qA, qB, u));

        const fov = fromPose.fov + (targetPose.fov - fromPose.fov) * u;
        const zoomInterp = (fromPose.zoom || 1) + ((targetPose.zoom || 1) - (fromPose.zoom || 1)) * u;
        const surfaceBlend = fromPose.surfaceBlend + (targetPose.surfaceBlend - fromPose.surfaceBlend) * u;

        const pose = {
          pos,
          basis,
          fov,
          zoom: zoomInterp,
          lookAz: targetPose.lookAz,
          lookAlt: targetPose.lookAlt,
          surfaceBlend,
          isSurface: surfaceBlend > 0.5,
          isDome: false,
          focusPos: A.vLerp(fromPose.focusPos, targetPose.focusPos, u),
          focusName: u < 0.5 ? fromPose.focusName : targetPose.focusName,
          presetId: this.presetId,
          transitionProgress: u,
        };
        this.lastPose = pose;
        return pose;
      },
    };
  }

  return {
    PRESETS,
    getZoomBounds,
    makeBasis,
    smootherstep,
    createCameraController,
  };
})();
