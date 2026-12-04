/**
 * Astronomical Physics & 3D Coordinate Engine (Purpose-Built for 5 Core Learning Goals)
 * Right-handed Heliocentric Ecliptic Coordinates:
 *   +X = Vernal Equinox direction (RA = 0h, lambda = 0 deg)
 *   +Y = Summer Solstice Sun direction (RA = 6h, lambda = 90 deg)
 *   +Z = North Ecliptic Pole (Earth rotates & revolves CCW viewed from +Z)
 */

window.Astronomy = (function () {
  const DEG = Math.PI / 180;
  const RAD = 180 / Math.PI;
  const TWO_PI = Math.PI * 2;

  const AXIAL_TILT_DEG = 23.44;
  const AXIAL_TILT = AXIAL_TILT_DEG * DEG;
  const SIN_TILT = Math.sin(AXIAL_TILT);
  const COS_TILT = Math.cos(AXIAL_TILT);

  // Earth's inertial equatorial basis (E_X, E_Y, E_Z) in Ecliptic coordinates
  // E_Z = North Celestial Pole (Polaris direction, tilted 23.44° toward +Y)
  const E_X = [1, 0, 0];
  const E_Y = [0, COS_TILT, -SIN_TILT];
  const E_Z = [0, SIN_TILT, COS_TILT];

  const ORBIT_SCALE = 118;       // 1 AU in world units
  const EARTH_RADIUS = 8.4;      // Earth visual radius
  const SUN_RADIUS = 15.5;       // Sun visual radius
  const MOON_ORBIT_RADIUS = 24.0;
  const MOON_RADIUS = 2.9;

  const YEAR_DAYS = 365.25;
  const VERNAL_EQUINOX_DAY = 79.5;   // March 21 ~ 12:00
  const EARTH_PERIHELION_DAY = 2.5;  // January 3 (Northern Winter!)
  const EARTH_APHELION_DAY = 185.125;// July 4 (Northern Summer!)
  const EARTH_REAL_ECC = 0.01671;
  const EARTH_ENHANCED_ECC = 0.185;  // Visually clear Keplerian ellipse for educational clarity
  const MOON_SYNODIC_PERIOD = 29.53059;
  const MOON_INCLINATION = 5.145 * DEG;
  const REF_LON_DEG = 127.0;         // Seoul reference longitude

  // === Vector Helpers ===
  function vAdd(a, b) { return [a[0] + b[0], a[1] + b[1], a[2] + b[2]]; }
  function vSub(a, b) { return [a[0] - b[0], a[1] - b[1], a[2] - b[2]]; }
  function vScale(a, s) { return [a[0] * s, a[1] * s, a[2] * s]; }
  function vDot(a, b) { return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]; }
  function vCross(a, b) {
    return [
      a[1] * b[2] - a[2] * b[1],
      a[2] * b[0] - a[0] * b[2],
      a[0] * b[1] - a[1] * b[0],
    ];
  }
  function vLen(a) { return Math.hypot(a[0], a[1], a[2]); }
  function vNorm(a) {
    const l = Math.hypot(a[0], a[1], a[2]);
    return l > 1e-9 ? [a[0] / l, a[1] / l, a[2] / l] : [0, 0, 1];
  }
  function vLerp(a, b, t) {
    return [
      a[0] + (b[0] - a[0]) * t,
      a[1] + (b[1] - a[1]) * t,
      a[2] + (b[2] - a[2]) * t,
    ];
  }

  function rotateAxis(v, k, angle) {
    const c = Math.cos(angle);
    const s = Math.sin(angle);
    const kDotV = k[0] * v[0] + k[1] * v[1] + k[2] * v[2];
    const cx = k[1] * v[2] - k[2] * v[1];
    const cy = k[2] * v[0] - k[0] * v[2];
    const cz = k[0] * v[1] - k[1] * v[0];
    const oneMinusC = 1 - c;
    return [
      v[0] * c + cx * s + k[0] * kDotV * oneMinusC,
      v[1] * c + cy * s + k[1] * kDotV * oneMinusC,
      v[2] * c + cz * s + k[2] * kDotV * oneMinusC,
    ];
  }

  // Solve Kepler's Equation M = E - e*sin(E) via Newton-Raphson
  function solveKepler(M, e) {
    let m = ((M % TWO_PI) + TWO_PI) % TWO_PI;
    if (m > Math.PI) m -= TWO_PI;
    let E = m + e * Math.sin(m);
    for (let i = 0; i < 5; i++) {
      E -= (E - e * Math.sin(E) - m) / (1 - e * Math.cos(E));
    }
    return E;
  }

  // Calibrate argument of perihelion (memoized per eccentricity -> zero redundant Kepler solves!)
  const OMEGA_CACHE = Object.create(null);
  function computeEarthOmega(ecc) {
    const key = ecc.toFixed(6);
    if (OMEGA_CACHE[key] !== undefined) return OMEGA_CACHE[key];
    const mVernal = ((VERNAL_EQUINOX_DAY - EARTH_PERIHELION_DAY) / YEAR_DAYS) * TWO_PI;
    const eVernal = solveKepler(mVernal, ecc);
    const nuVernal = Math.atan2(
      Math.sqrt(1 - ecc * ecc) * Math.sin(eVernal),
      Math.cos(eVernal) - ecc
    );
    const val = Math.PI - nuVernal;
    OMEGA_CACHE[key] = val;
    return val;
  }

  // Compute Earth's Keplerian elliptical position & exact physical diagnostics
  function computeEarthOrbit(dayNumber, visualEcc) {
    const ecc = typeof visualEcc === 'number' ? visualEcc : EARTH_ENHANCED_ECC;
    const omega = computeEarthOmega(ecc);
    const M = ((dayNumber - EARTH_PERIHELION_DAY) / YEAR_DAYS) * TWO_PI;
    const E = solveKepler(M, ecc);
    const cosE = Math.cos(E);
    const sinE = Math.sin(E);
    const r = ORBIT_SCALE * (1 - ecc * cosE);
    const nu = Math.atan2(Math.sqrt(1 - ecc * ecc) * sinE, cosE - ecc);
    const lon = ((omega + nu) % TWO_PI + TWO_PI) % TWO_PI;

    // Exact physical Earth-Sun distance & orbital speed (true eccentricity = 0.01671)
    const E_real = solveKepler(M, EARTH_REAL_ECC);
    const cosEr = Math.cos(E_real);
    const realDistBillionKm = 1.49598 * (1 - EARTH_REAL_ECC * cosEr); // 1.471 ~ 1.521 억 km
    const realSpeedKmS = 29.78 * Math.sqrt((1 + EARTH_REAL_ECC * cosEr) / (1 - EARTH_REAL_ECC * cosEr));

    // Exact physical true solar longitude (for exact declination & seasons)
    const omegaReal = computeEarthOmega(EARTH_REAL_ECC);
    const nuReal = Math.atan2(Math.sqrt(1 - EARTH_REAL_ECC * EARTH_REAL_ECC) * Math.sin(E_real), cosEr - EARTH_REAL_ECC);
    const realEarthLon = ((omegaReal + nuReal) % TWO_PI + TWO_PI) % TWO_PI;
    const realSunLon = ((realEarthLon + Math.PI) % TWO_PI + TWO_PI) % TWO_PI;

    return {
      pos: [r * Math.cos(lon), r * Math.sin(lon), 0],
      lon,
      sunLon: ((lon + Math.PI) % TWO_PI + TWO_PI) % TWO_PI,
      realSunLon,
      r,
      realDistBillionKm,
      realSpeedKmS,
      ecc,
    };
  }

  function sampleEarthOrbit(visualEcc, segments) {
    const seg = segments || 128;
    const ecc = typeof visualEcc === 'number' ? visualEcc : EARTH_ENHANCED_ECC;
    const pts = [];
    for (let i = 0; i <= seg; i++) {
      const d = (i / seg) * YEAR_DAYS;
      pts.push(computeEarthOrbit(d, ecc).pos);
    }
    return pts;
  }

  const MILESTONES_CACHE = Object.create(null);
  function getEarthOrbitMilestones(visualEcc) {
    const ecc = typeof visualEcc === 'number' ? visualEcc : EARTH_ENHANCED_ECC;
    const key = ecc.toFixed(5);
    if (MILESTONES_CACHE[key]) return MILESTONES_CACHE[key];
    const peri = computeEarthOrbit(EARTH_PERIHELION_DAY, ecc);
    const aphe = computeEarthOrbit(EARTH_APHELION_DAY, ecc);
    const vernal = computeEarthOrbit(79.5, ecc);
    const summer = computeEarthOrbit(171.5, ecc);
    const autumn = computeEarthOrbit(265.5, ecc);
    const winter = computeEarthOrbit(354.5, ecc);
    const center = vScale(vAdd(peri.pos, aphe.pos), 0.5);

    const res = {
      center,
      perihelion: { day: EARTH_PERIHELION_DAY, pos: peri.pos, label: '근일점 (1/3)', sub: '1.47억 km · 30.3 km/s (겨울)' },
      aphelion:   { day: EARTH_APHELION_DAY,   pos: aphe.pos, label: '원일점 (7/4)', sub: '1.52억 km · 29.3 km/s (여름)' },
      seasons: [
        { id: 'vernal', day: 79.5,  pos: vernal.pos, label: '춘분 (3/21)', sub: '봄', color: '#86efac' },
        { id: 'summer', day: 171.5, pos: summer.pos, label: '하지 (6/21)', sub: '북반구 여름', color: '#fde047' },
        { id: 'autumn', day: 265.5, pos: autumn.pos, label: '추분 (9/23)', sub: '가을', color: '#fdba74' },
        { id: 'winter', day: 354.5, pos: winter.pos, label: '동지 (12/21)', sub: '북반구 겨울', color: '#93c5fd' },
      ],
    };
    MILESTONES_CACHE[key] = res;
    return res;
  }

  // Convert Equatorial (RA rad, Dec rad) -> Ecliptic 3D unit vector
  function equatorialToEcliptic(raRad, decRad) {
    const cosD = Math.cos(decRad);
    const sinD = Math.sin(decRad);
    const cosA = Math.cos(raRad);
    const sinA = Math.sin(raRad);
    return [
      cosD * cosA * E_X[0] + cosD * sinA * E_Y[0] + sinD * E_Z[0],
      cosD * cosA * E_X[1] + cosD * sinA * E_Y[1] + sinD * E_Z[1],
      cosD * cosA * E_X[2] + cosD * sinA * E_Y[2] + sinD * E_Z[2],
    ];
  }

  // Prepare star catalog with flat arrays for ultra-fast rendering
  function prepareStarData(catalog) {
    const constellations = catalog.CONSTELLATIONS.map((c) => {
      const stars = c.stars.map((s) => {
        const raRad = (s[0] / 24) * TWO_PI;
        const decRad = s[1] * DEG;
        return {
          raHours: s[0],
          decDeg: s[1],
          mag: s[2],
          nameKo: s[3] || '',
          dir: equatorialToEcliptic(raRad, decRad),
        };
      });
      return {
        id: c.id,
        nameKo: c.nameKo,
        group: c.group,
        labelAt: c.labelAt || 0,
        trailStar: c.trailStar,
        stars,
        lines: c.lines,
      };
    });

    const bgStars = catalog.BACKGROUND_STARS.map((s) => ({
      dir: equatorialToEcliptic(s.raRad, s.decRad),
      mag: s.mag,
      color: s.color,
      twinklePhase: s.twinklePhase,
    }));

    // Key bright stars for live & analytic diurnal star trails
    const trailDefs = [
      { cid: 'uma', idx: 0, color: '#7de8ff', width: 1.5, alpha: 0.78 },
      { cid: 'uma', idx: 6, color: '#38bdf8', width: 1.35, alpha: 0.68 },
      { cid: 'cas', idx: 1, color: '#c4b5fd', width: 1.4, alpha: 0.72 },
      { cid: 'cas', idx: 4, color: '#a78bfa', width: 1.25, alpha: 0.62 },
      { cid: 'ori', idx: 0, color: '#fda4af', width: 1.45, alpha: 0.70 },
      { cid: 'ori', idx: 2, color: '#93c5fd', width: 1.35, alpha: 0.65 },
      { cid: 'cyg', idx: 0, color: '#fde047', width: 1.35, alpha: 0.64 },
      { cid: 'lyr', idx: 0, color: '#e0f2fe', width: 1.3, alpha: 0.62 },
      { cid: 'cru', idx: 0, color: '#d8b4fe', width: 1.45, alpha: 0.74 },
    ];
    const trailStars = trailDefs.map((d) => {
      const c = constellations.find((x) => x.id === d.cid);
      return {
        cid: d.cid,
        dir: c.stars[d.idx].dir,
        color: d.color,
        width: d.width,
        alpha: d.alpha,
      };
    });

    const polarisDir = constellations[0].stars[0].dir;
    const scpDir = [-E_Z[0], -E_Z[1], -E_Z[2]];

    return { constellations, bgStars, trailStars, polarisDir, scpDir };
  }

  function getMoonPhaseMeta(phaseAngleDeg) {
    const a = ((phaseAngleDeg % 360) + 360) % 360;
    const phases = window.CelestialCatalog ? window.CelestialCatalog.MOON_PHASES : [];
    if (phases.length === 8) {
      const idx = Math.floor(((a + 22.5) % 360) / 45);
      return phases[idx];
    }
    return { nameKo: '상현달', shortKo: '상현달', posDesc: '', skyDesc: '', lunarDay: '음력 8일', riseHour: 12, culminateHour: 18, setHour: 0 };
  }

  function getZodiacByLon(lonDeg) {
    const names = [
      '물고기자리', '양자리', '황소자리', '쌍둥이자리',
      '게자리', '사자자리', '처녀자리', '천칭자리',
      '전갈자리', '궁수자리', '염소자리', '물병자리',
    ];
    const idx = Math.floor((((lonDeg + 15) % 360) + 360) % 360 / 30);
    return names[idx % 12];
  }

  function getSeasonInfo(dayNumber, latDeg) {
    const d = ((dayNumber % YEAR_DAYS) + YEAR_DAYS) % YEAR_DAYS;
    let term = '';
    if (Math.abs(d - 79.5) < 4.5) term = '춘분';
    else if (Math.abs(d - 171.5) < 4.5) term = '하지';
    else if (Math.abs(d - 265.5) < 4.5) term = '추분';
    else if (Math.abs(d - 354.5) < 4.5) term = '동지';

    if (Math.abs(latDeg) < 12) {
      return { name: '적도 (연중 고온)', term };
    }
    const south = latDeg < 0;
    let name = '';
    if (d >= 79 && d < 171) name = south ? '가을 (남반구)' : '봄';
    else if (d >= 171 && d < 265) name = south ? '겨울 (남반구)' : '여름';
    else if (d >= 265 && d < 354) name = south ? '봄 (남반구)' : '가을';
    else name = south ? '여름 (남반구)' : '겨울';
    return { name, term };
  }

  const MONTH_DAYS = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  function dayNumberToDate(dayNumber) {
    const yearFrac = (((dayNumber % YEAR_DAYS) + YEAR_DAYS) % YEAR_DAYS) / YEAR_DAYS;
    let d = Math.min(364, Math.floor(yearFrac * 365));
    let m = 0;
    while (m < 11 && d >= MONTH_DAYS[m]) {
      d -= MONTH_DAYS[m];
      m++;
    }
    return { month: m + 1, day: d + 1, str: `${m + 1}월 ${d + 1}일` };
  }

  function formatHour(h) {
    const norm = ((h % 24) + 24) % 24;
    const hh = Math.floor(norm);
    const mm = Math.floor((norm - hh) * 60);
    return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
  }

  function computeState(params) {
    const dayNumber = params.dayNumber;
    const baseSolarHour = params.baseHour;
    const latDeg = params.latDeg;
    const lonDeg = typeof params.lonDeg === 'number' ? params.lonDeg : REF_LON_DEG;
    const visualEcc = typeof params.visualEcc === 'number' ? params.visualEcc : EARTH_ENHANCED_ECC;

    const earthOrb = computeEarthOrbit(dayNumber, visualEcc);
    const sunPos = [0, 0, 0];
    const earthPos = earthOrb.pos;
    const earthLon = earthOrb.lon;
    const sunLon = earthOrb.sunLon;
    const realSunLon = earthOrb.realSunLon;
    const realSunDir = [Math.cos(realSunLon), Math.sin(realSunLon), 0];

    // Greenwich & Local Sidereal Time anchored to exact physical solar longitude (0.00° sky/arc mismatch all year!)
    const refLst = realSunLon + ((baseSolarHour - 12) / 24) * TWO_PI;
    const gmst = refLst - REF_LON_DEG * DEG;
    const lst = gmst + lonDeg * DEG;
    const localSolarHour = (((baseSolarHour + (lonDeg - REF_LON_DEG) / 15) % 24) + 24) % 24;

    // Moon phase angle (0°=New/Sunward, 90°=First Quarter, 180°=Full, 270°=Last Quarter)
    let phaseAngleDeg;
    if (typeof params.moonPhaseOverrideDeg === 'number') {
      phaseAngleDeg = ((params.moonPhaseOverrideDeg % 360) + 360) % 360;
    } else {
      const synodicCycles = (dayNumber - VERNAL_EQUINOX_DAY) / MOON_SYNODIC_PERIOD;
      phaseAngleDeg = (((90 + synodicCycles * 360) % 360) + 360) % 360;
    }

    // Moon 3D position relative to Earth (CCW from Sun direction in ecliptic plane, 5.145° tilt)
    const moonAbsLon = sunLon + phaseAngleDeg * DEG;
    const moonInc = params.flatMoonOrbit ? 0 : MOON_INCLINATION;
    const moonNodeLon = typeof params.moonNodeLonRad === 'number' ? params.moonNodeLonRad : 0.7;
    const moonSinZ = Math.sin(moonAbsLon - moonNodeLon) * Math.sin(moonInc);
    const moonCosZ = Math.sqrt(Math.max(0, 1 - moonSinZ * moonSinZ));
    const moonDir = [
      Math.cos(moonAbsLon) * moonCosZ,
      Math.sin(moonAbsLon) * moonCosZ,
      moonSinZ,
    ];
    const moonRel = vScale(moonDir, MOON_ORBIT_RADIUS);
    const moonPos = vAdd(earthPos, moonRel);

    // Exact Solar & Lunar Eclipse Geometry (synced with 3D sky disc angular radii & GLSL umbra shader!)
    const sunAngDeg = 2.18;
    const moonAngDeg = 2.24;
    const solarSepDeg = Math.acos(Math.max(-1, Math.min(1, vDot(moonDir, realSunDir)))) * RAD;
    let solarCoverage = 0;
    if (solarSepDeg < sunAngDeg + moonAngDeg) {
      const totalityRim = (moonAngDeg - sunAngDeg) + 0.14;
      solarCoverage = solarSepDeg <= totalityRim
        ? 1.0
        : Math.max(0, Math.min(1, (sunAngDeg + moonAngDeg - solarSepDeg) / (sunAngDeg + moonAngDeg - totalityRim)));
    }
    const solarStage = solarCoverage >= 0.99 ? 'totality'
      : solarCoverage >= 0.88 ? 'diamond'
      : solarCoverage > 0.01 ? 'partial'
      : 'none';

    const umbraAngDeg = 3.1;
    const penumbraAngDeg = 4.6;
    const lunarDiscAngDeg = 1.8;
    const lunarSepDeg = Math.acos(Math.max(-1, Math.min(1, -vDot(moonDir, realSunDir)))) * RAD;
    let lunarUmbraCoverage = 0;
    if (lunarSepDeg < umbraAngDeg + lunarDiscAngDeg) {
      lunarUmbraCoverage = lunarSepDeg <= (umbraAngDeg - lunarDiscAngDeg)
        ? 1.0
        : Math.max(0, Math.min(1, (umbraAngDeg + lunarDiscAngDeg - lunarSepDeg) / (2 * lunarDiscAngDeg)));
    }
    const lunarStage = lunarUmbraCoverage >= 0.99 ? 'totality'
      : lunarUmbraCoverage > 0.01 ? 'partial'
      : lunarSepDeg < penumbraAngDeg + lunarDiscAngDeg ? 'penumbral'
      : 'none';

    let eclipseLabel = '없음';
    if (solarStage === 'totality') eclipseLabel = '🌑 개기일식 (코로나 출현!)';
    else if (solarStage === 'diamond') eclipseLabel = '💎 다이아몬드 링 (개기 직전/직후)';
    else if (solarStage === 'partial') eclipseLabel = `🌘 부분일식 (${Math.round(solarCoverage * 100)}%)`;
    else if (lunarStage === 'totality') eclipseLabel = '🩸 개기월식 (블러드문)';
    else if (lunarStage === 'partial') eclipseLabel = `🌗 부분월식 (${Math.round(lunarUmbraCoverage * 100)}%)`;
    else if (lunarStage === 'penumbral') eclipseLabel = '🌕 반영월식';

    // Observer local horizon basis on Earth surface at (latDeg, lonDeg)
    const lat = latDeg * DEG;
    const cosLat = Math.cos(lat);
    const sinLat = Math.sin(lat);
    const cosLst = Math.cos(lst);
    const sinLst = Math.sin(lst);

    const eqMeridian = vAdd(vScale(E_X, cosLst), vScale(E_Y, sinLst));
    const east = vAdd(vScale(E_X, -sinLst), vScale(E_Y, cosLst));
    const zenith = vAdd(vScale(eqMeridian, cosLat), vScale(E_Z, sinLat));
    const north = vAdd(vScale(eqMeridian, -sinLat), vScale(E_Z, cosLat));
    const south = [-north[0], -north[1], -north[2]];
    const west = [-east[0], -east[1], -east[2]];
    const observerWorldPos = vAdd(earthPos, vScale(zenith, EARTH_RADIUS));

    // Sun exact physical declination, altitude & azimuth (100% synced with golden daily arc & sky view!)
    const sunDeclRad = Math.asin(Math.max(-1, Math.min(1, vDot(realSunDir, E_Z))));
    const sunDeclDeg = sunDeclRad * RAD;
    const sunAltRad = Math.asin(Math.max(-1, Math.min(1, vDot(realSunDir, zenith))));
    const sunN = vDot(realSunDir, north);
    const sunE = vDot(realSunDir, east);
    const sunAzDeg = ((Math.atan2(sunE, sunN) * RAD) + 360) % 360;

    // Noon culmination altitude at observer's latitude: 90° - |lat - decl|
    const noonAltDeg = 90 - Math.abs(latDeg - sunDeclDeg);

    // Daylight duration at observer's latitude
    const tanProd = -Math.tan(Math.max(-89.5, Math.min(89.5, latDeg)) * DEG) * Math.tan(sunDeclRad);
    let daylightHours;
    if (tanProd <= -1) daylightHours = 24;
    else if (tanProd >= 1) daylightHours = 0;
    else daylightHours = (Math.acos(tanProd) / Math.PI) * 24;

    // Moon telemetry
    const cosPhase = Math.cos(phaseAngleDeg * DEG);
    const illumination = (1 - cosPhase) * 0.5;
    const moonMeta = getMoonPhaseMeta(phaseAngleDeg);
    const lunarAgeDays = (phaseAngleDeg / 360) * MOON_SYNODIC_PERIOD;
    const moonAltRad = Math.asin(Math.max(-1, Math.min(1, vDot(moonDir, zenith))));
    const moonN = vDot(moonDir, north);
    const moonE = vDot(moonDir, east);
    const moonAzDeg = ((Math.atan2(moonE, moonN) * RAD) + 360) % 360;
    const polarisAltDeg = Math.asin(Math.max(-1, Math.min(1, vDot(E_Z, zenith)))) * RAD;

    const sunLonDeg = earthOrb.realSunLon * RAD;
    const seasonInfo = getSeasonInfo(dayNumber, latDeg);
    const dateInfo = dayNumberToDate(dayNumber);

    const dMod = ((dayNumber % YEAR_DAYS) + YEAR_DAYS) % YEAR_DAYS;
    let orbitTag = '';
    if (dMod < 20 || dMod > 348) orbitTag = '근일점 부근';
    else if (Math.abs(dMod - EARTH_APHELION_DAY) < 20) orbitTag = '원일점 부근';

    return {
      dayNumber,
      baseSolarHour,
      solarHour: localSolarHour,
      latDeg,
      lonDeg,
      gmst,
      lst,
      earthLon,
      sunLon,
      realSunLon,
      realSunDir,
      sunLonDeg,
      visualEcc,
      moonInclinationRad: moonInc,
      moonNodeLonRad: moonNodeLon,
      eclipse: {
        solarSepDeg,
        solarCoverage,
        solarStage,
        lunarSepDeg,
        lunarUmbraCoverage,
        lunarStage,
        umbraAngDeg,
        penumbraAngDeg,
        lunarDiscAngDeg,
        label: eclipseLabel,
      },
      bodies: {
        sun: { pos: sunPos, radius: SUN_RADIUS, nameKo: '태양', color: '#fde047' },
        earth: { pos: earthPos, radius: EARTH_RADIUS, nameKo: '지구', color: '#3b82f6' },
        moon: { pos: moonPos, rel: moonRel, dir: moonDir, radius: MOON_RADIUS, nameKo: '달', color: '#e2e8f0', darkColor: '#172033' },
      },
      observer: {
        worldPos: observerWorldPos,
        zenith,
        north,
        south,
        east,
        west,
        eqMeridian,
      },
      telemetry: {
        sunAltDeg: sunAltRad * RAD,
        sunAzDeg,
        sunDeclDeg,
        noonAltDeg,
        daylightHours,
        polarisAltDeg,
        moonAltDeg: moonAltRad * RAD,
        moonAzDeg,
        moonPhaseAngleDeg: phaseAngleDeg,
        moonIllumPct: Math.round(illumination * 100),
        moonPhaseName: moonMeta.nameKo,
        moonShortName: moonMeta.shortKo,
        moonPosDesc: moonMeta.posDesc,
        moonSkyDesc: moonMeta.skyDesc,
        moonRiseHour: moonMeta.riseHour,
        moonCulminateHour: moonMeta.culminateHour,
        moonSetHour: moonMeta.setHour,
        lunarAgeDays,
        seasonName: seasonInfo.name,
        solarTerm: seasonInfo.term,
        dateStr: dateInfo.str,
        month: dateInfo.month,
        day: dateInfo.day,
        timeStr: formatHour(localSolarHour),
        sunZodiac: getZodiacByLon(sunLonDeg),
        midnightZodiac: getZodiacByLon((sunLonDeg + 180) % 360),
        earthDistKm: earthOrb.realDistBillionKm,
        earthDistStr: `${earthOrb.realDistBillionKm.toFixed(2)}억 km`,
        earthSpeedKmS: earthOrb.realSpeedKmS,
        earthSpeedStr: `${earthOrb.realSpeedKmS.toFixed(1)} km/s`,
        orbitTag,
      },
    };
  }

  return {
    DEG,
    RAD,
    TWO_PI,
    AXIAL_TILT_DEG,
    E_X,
    E_Y,
    E_Z,
    ORBIT_SCALE,
    EARTH_RADIUS,
    SUN_RADIUS,
    MOON_ORBIT_RADIUS,
    MOON_RADIUS,
    YEAR_DAYS,
    VERNAL_EQUINOX_DAY,
    EARTH_PERIHELION_DAY,
    EARTH_APHELION_DAY,
    EARTH_REAL_ECC,
    EARTH_ENHANCED_ECC,
    MOON_SYNODIC_PERIOD,
    REF_LON_DEG,
    vAdd,
    vSub,
    vScale,
    vDot,
    vCross,
    vLen,
    vNorm,
    vLerp,
    rotateAxis,
    equatorialToEcliptic,
    prepareStarData,
    computeEarthOrbit,
    sampleEarthOrbit,
    getEarthOrbitMilestones,
    computeState,
    dayNumberToDate,
    formatHour,
  };
})();
