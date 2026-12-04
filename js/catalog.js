/**
 * Celestial Catalog: Accurate J2000 stars, constellations (Polaris, Circumpolar,
 * 12 Zodiac, Seasonal & Southern bright constellations), procedural Milky Way
 * background stars, observer presets, Zodiac ring, and 8 Moon phases.
 */

window.CelestialCatalog = (function () {
  // Constellations: each star is [id, raHours, decDeg, mag, nameKo (optional)]
  // lines: pairs of star indices within that constellation
  const CONSTELLATIONS = [
    // === Circumpolar / North ===
    {
      id: 'umi',
      nameKo: '작은곰자리',
      group: 'north',
      labelAt: 0,
      stars: [
        [2.530, 89.264, 1.98, '북극성'], // 0 Polaris
        [17.537, 86.586, 4.35], // 1 Yildun
        [16.766, 82.037, 4.21], // 2 Epsilon UMi
        [15.734, 77.794, 4.29], // 3 Zeta UMi
        [14.845, 74.156, 2.07], // 4 Kochab
        [15.345, 71.834, 3.00], // 5 Pherkad
        [16.292, 75.755, 4.95], // 6 Eta UMi
      ],
      lines: [[0,1],[1,2],[2,3],[3,4],[4,5],[5,6],[6,3]],
    },
    {
      id: 'uma',
      nameKo: '북두칠성 (큰곰자리)',
      group: 'north',
      labelAt: 3,
      trailStar: 0,
      stars: [
        [11.062, 61.751, 1.79, '두베'], // 0 Dubhe (pointer to Polaris)
        [11.031, 56.382, 2.37], // 1 Merak
        [11.897, 53.695, 2.44], // 2 Phecda
        [12.257, 57.033, 3.31], // 3 Megrez
        [12.900, 55.960, 1.77], // 4 Alioth
        [13.399, 54.925, 2.23], // 5 Mizar
        [13.792, 49.313, 1.86, '알카이드'], // 6 Alkaid
      ],
      lines: [[0,1],[1,2],[2,3],[3,0],[3,4],[4,5],[5,6]],
    },
    {
      id: 'cas',
      nameKo: '카시오페이아자리',
      group: 'north',
      labelAt: 2,
      trailStar: 1,
      stars: [
        [0.153, 59.150, 2.28], // 0 Caph
        [0.675, 56.537, 2.24], // 1 Schedar
        [0.945, 60.717, 2.15], // 2 Gamma Cas
        [1.430, 60.235, 2.66], // 3 Ruchbah
        [1.907, 63.670, 3.35], // 4 Segin
      ],
      lines: [[0,1],[1,2],[2,3],[3,4]],
    },

    // === 12 Zodiac Constellations (황도 12궁) ===
    {
      id: 'ari',
      nameKo: '양자리',
      group: 'zodiac',
      zodiacLon: 30,
      labelAt: 0,
      stars: [
        [2.120, 23.462, 2.01], // 0 Hamal
        [1.911, 20.808, 2.64], // 1 Sheratan
        [1.892, 19.294, 3.88], // 2 Mesarthim
        [2.833, 27.260, 3.63], // 3 41 Ari
      ],
      lines: [[2,1],[1,0],[0,3]],
    },
    {
      id: 'tau',
      nameKo: '황소자리',
      group: 'zodiac',
      zodiacLon: 60,
      labelAt: 0,
      trailStar: 0,
      stars: [
        [4.599, 16.509, 0.87, '알데바란'], // 0 Aldebaran
        [5.438, 28.607, 1.65], // 1 Elnath
        [5.627, 21.143, 2.97], // 2 Zeta Tau
        [4.477, 19.180, 3.53], // 3 Epsilon Tau
        [4.330, 15.628, 3.65], // 4 Gamma Tau
        [3.791, 24.105, 2.85, '플레이아데스'], // 5 Alcyone (Pleiades)
        [4.011, 12.490, 3.47], // 6 Lambda Tau
      ],
      lines: [[1,3],[3,4],[4,0],[0,2],[4,6]],
    },
    {
      id: 'gem',
      nameKo: '쌍둥이자리',
      group: 'zodiac',
      zodiacLon: 90,
      labelAt: 1,
      stars: [
        [7.577, 31.888, 1.58], // 0 Castor
        [7.755, 28.026, 1.16, '폴룩스'], // 1 Pollux
        [6.629, 16.399, 1.93], // 2 Alhena
        [6.383, 22.514, 2.87], // 3 Mu Gem
        [6.732, 25.131, 3.06], // 4 Mebsuta
        [7.335, 21.982, 3.50], // 5 Wasat
        [7.069, 20.570, 3.79], // 6 Mekbuda
      ],
      lines: [[0,4],[4,3],[0,1],[1,5],[5,2],[5,6]],
    },
    {
      id: 'cnc',
      nameKo: '게자리',
      group: 'zodiac',
      zodiacLon: 120,
      labelAt: 1,
      stars: [
        [8.745, 28.760, 4.03], // 0 Iota Cnc
        [8.721, 21.469, 4.66], // 1 Gamma Cnc
        [8.745, 18.154, 3.94], // 2 Delta Cnc
        [8.975, 11.858, 4.26], // 3 Acubens
        [8.275, 9.186, 3.53], // 4 Al Tarf
      ],
      lines: [[0,1],[1,2],[2,3],[2,4]],
    },
    {
      id: 'leo',
      nameKo: '사자자리',
      group: 'zodiac',
      zodiacLon: 150,
      labelAt: 0,
      trailStar: 0,
      stars: [
        [10.140, 11.967, 1.36, '레굴루스'], // 0 Regulus
        [10.122, 16.763, 3.48], // 1 Eta Leo
        [10.333, 19.842, 2.01], // 2 Algieba
        [10.278, 23.417, 3.44], // 3 Adhafera
        [9.879, 26.007, 3.88], // 4 Rasalas
        [9.764, 23.774, 2.97], // 5 Epsilon Leo
        [11.235, 20.524, 2.56], // 6 Zosma
        [11.237, 15.430, 3.33], // 7 Chertan
        [11.818, 14.572, 2.14, '데네볼라'], // 8 Denebola
      ],
      lines: [[0,1],[1,2],[2,3],[3,4],[4,5],[2,6],[6,8],[8,7],[7,0],[6,7]],
    },
    {
      id: 'vir',
      nameKo: '처녀자리',
      group: 'zodiac',
      zodiacLon: 180,
      labelAt: 0,
      stars: [
        [13.420, -11.161, 0.98, '스피카'], // 0 Spica
        [12.694, -1.450, 2.74], // 1 Porrima
        [12.927, 3.397, 3.38], // 2 Auva
        [13.036, 10.959, 2.85], // 3 Vindemiatrix
        [13.578, -0.596, 3.38], // 4 Heze
        [11.845, 1.765, 3.60], // 5 Zavijava
        [12.332, -0.667, 3.89], // 6 Zaniah
        [14.267, -10.274, 4.08], // 7 Kappa Vir
      ],
      lines: [[5,6],[6,1],[1,2],[2,3],[2,4],[4,0],[1,0],[0,7]],
    },
    {
      id: 'lib',
      nameKo: '천칭자리',
      group: 'zodiac',
      zodiacLon: 210,
      labelAt: 0,
      stars: [
        [14.848, -16.042, 2.75], // 0 Zubenelgenubi
        [15.283, -9.383, 2.61], // 1 Zubeneschamali
        [15.592, -14.790, 3.91], // 2 Gamma Lib
        [15.068, -25.282, 3.29], // 3 Brachium
      ],
      lines: [[0,1],[1,2],[2,0],[0,3]],
    },
    {
      id: 'sco',
      nameKo: '전갈자리',
      group: 'zodiac',
      zodiacLon: 240,
      labelAt: 0,
      trailStar: 0,
      stars: [
        [16.490, -26.432, 1.06, '안타레스'], // 0 Antares
        [16.091, -19.805, 2.56], // 1 Graffias
        [16.006, -22.622, 2.29], // 2 Dschubba
        [15.981, -26.114, 2.89], // 3 Pi Sco
        [16.598, -28.216, 2.82], // 4 Tau Sco
        [16.836, -34.293, 2.29], // 5 Epsilon Sco
        [17.203, -43.239, 3.33], // 6 Eta Sco
        [17.622, -42.998, 1.86], // 7 Sargas
        [17.708, -39.030, 2.41], // 8 Kappa Sco
        [17.560, -37.104, 1.62], // 9 Shaula
      ],
      lines: [[1,2],[2,3],[2,0],[0,4],[4,5],[5,6],[6,7],[7,8],[8,9]],
    },
    {
      id: 'sgr',
      nameKo: '궁수자리',
      group: 'zodiac',
      zodiacLon: 270,
      labelAt: 2,
      stars: [
        [18.403, -34.385, 1.79], // 0 Kaus Australis
        [18.350, -29.828, 2.70], // 1 Kaus Media
        [18.466, -25.422, 2.82], // 2 Kaus Borealis
        [18.921, -26.297, 2.05, '눈키'], // 3 Nunki
        [19.043, -29.880, 2.60], // 4 Ascella
        [18.761, -26.991, 3.17], // 5 Phi Sgr
        [18.097, -30.424, 2.98], // 6 Alnasl
      ],
      lines: [[6,1],[1,0],[0,4],[4,3],[3,5],[5,2],[2,1],[1,5],[5,4]],
    },
    {
      id: 'cap',
      nameKo: '염소자리',
      group: 'zodiac',
      zodiacLon: 300,
      labelAt: 2,
      stars: [
        [20.294, -12.508, 3.58], // 0 Algedi
        [20.350, -14.781, 3.05], // 1 Dabih
        [20.768, -25.271, 3.73], // 2 Psi Cap
        [21.444, -22.411, 3.74], // 3 Zeta Cap
        [21.784, -16.127, 2.85], // 4 Deneb Algedi
        [21.668, -16.662, 3.68], // 5 Nashira
      ],
      lines: [[0,1],[1,2],[2,3],[3,4],[4,5],[5,1]],
    },
    {
      id: 'aqr',
      nameKo: '물병자리',
      group: 'zodiac',
      zodiacLon: 330,
      labelAt: 0,
      stars: [
        [22.096, -0.320, 2.95], // 0 Sadalmelik
        [21.526, -5.571, 2.90], // 1 Sadalsuud
        [22.361, -1.387, 3.84], // 2 Sadachbia
        [22.481, -0.020, 3.65], // 3 Zeta Aqr
        [22.911, -15.821, 3.28], // 4 Skat
        [20.795, -9.496, 3.78], // 5 Albali
      ],
      lines: [[5,1],[1,0],[0,2],[2,3],[3,4]],
    },
    {
      id: 'psc',
      nameKo: '물고기자리',
      group: 'zodiac',
      zodiacLon: 0,
      labelAt: 0,
      stars: [
        [2.034, 2.764, 3.82], // 0 Alrescha
        [1.525, 15.346, 3.62], // 1 Eta Psc
        [1.158, 21.474, 4.44], // 2 Tau Psc
        [23.988, 6.863, 4.13], // 3 Omega Psc
        [23.286, 3.282, 3.70], // 4 Gamma Psc
        [23.666, 5.626, 4.28], // 5 Iota Psc
      ],
      lines: [[2,1],[1,0],[0,3],[3,5],[5,4],[4,3]],
    },

    // === Famous Seasonal Constellations ===
    {
      id: 'ori',
      nameKo: '오리온자리',
      group: 'seasonal',
      labelAt: 4,
      trailStar: 0,
      stars: [
        [5.919, 7.407, 0.45, '베텔게우스'], // 0 Betelgeuse
        [5.419, 6.350, 1.64], // 1 Bellatrix
        [5.242, -8.202, 0.18, '리겔'], // 2 Rigel
        [5.796, -9.670, 2.07], // 3 Saiph
        [5.603, -1.202, 1.69], // 4 Alnilam (center belt)
        [5.533, -0.299, 2.25], // 5 Mintaka
        [5.679, -1.943, 1.74], // 6 Alnitak
      ],
      lines: [[0,1],[1,5],[5,4],[4,6],[6,0],[5,2],[6,3],[2,3]],
    },
    {
      id: 'cma',
      nameKo: '큰개자리',
      group: 'seasonal',
      labelAt: 0,
      stars: [
        [6.752, -16.716, -1.46, '시리우스'], // 0 Sirius
        [6.378, -17.956, 1.98], // 1 Mirzam
        [6.977, -28.972, 1.50], // 2 Adhara
        [7.140, -26.393, 1.83], // 3 Wezen
        [7.402, -29.303, 2.45], // 4 Aludra
      ],
      lines: [[1,0],[0,3],[3,2],[3,4]],
    },
    {
      id: 'cyg',
      nameKo: '백조자리',
      group: 'seasonal',
      labelAt: 0,
      trailStar: 0,
      stars: [
        [20.691, 45.280, 1.25, '데네브'], // 0 Deneb
        [20.370, 40.257, 2.23], // 1 Sadr
        [19.512, 27.960, 3.05], // 2 Albireo
        [19.749, 45.131, 2.86], // 3 Fawaris
        [20.770, 33.970, 2.48], // 4 Gienah
      ],
      lines: [[0,1],[1,2],[3,1],[1,4]],
    },
    {
      id: 'lyr',
      nameKo: '거문고자리',
      group: 'seasonal',
      labelAt: 0,
      stars: [
        [18.616, 38.784, 0.03, '직녀성(베가)'], // 0 Vega
        [18.835, 33.363, 3.52], // 1 Sheliak
        [18.982, 32.690, 3.25], // 2 Sulafat
        [18.908, 36.899, 4.30], // 3 Delta Lyr
        [18.746, 37.605, 4.34], // 4 Zeta Lyr
      ],
      lines: [[0,4],[4,1],[1,2],[2,3],[3,4]],
    },
    {
      id: 'aql',
      nameKo: '독수리자리',
      group: 'seasonal',
      labelAt: 0,
      stars: [
        [19.846, 8.868, 0.76, '견우성(알타이르)'], // 0 Altair
        [19.771, 10.613, 2.72], // 1 Tarazed
        [19.922, 6.407, 3.71], // 2 Alshain
        [19.090, 13.863, 2.99], // 3 Zeta Aql
        [19.425, 3.115, 3.36], // 4 Delta Aql
      ],
      lines: [[3,1],[1,0],[0,2],[0,4]],
    },
    {
      id: 'peg',
      nameKo: '페가수스자리',
      group: 'seasonal',
      labelAt: 0,
      stars: [
        [23.079, 15.205, 2.49], // 0 Markab
        [23.063, 28.083, 2.44], // 1 Scheat
        [0.220, 15.184, 2.83], // 2 Algenib
        [0.140, 29.091, 2.07], // 3 Alpheratz (shared with And)
        [21.736, 9.875, 2.38], // 4 Enif
      ],
      lines: [[0,1],[1,3],[3,2],[2,0],[0,4]],
    },

    // === Southern Hemisphere / South Pole ===
    {
      id: 'cru',
      nameKo: '남십자자리',
      group: 'south',
      labelAt: 0,
      trailStar: 0,
      stars: [
        [12.443, -63.099, 0.77, '아크룩스'], // 0 Acrux
        [12.519, -57.113, 1.63], // 1 Gacrux
        [12.795, -59.689, 1.25], // 2 Mimosa
        [12.252, -58.749, 2.80], // 3 Imai
      ],
      lines: [[0,1],[2,3]],
    },
    {
      id: 'cen',
      nameKo: '센타우루스자리',
      group: 'south',
      labelAt: 0,
      stars: [
        [14.660, -60.834, -0.01, '알파 센타우리'], // 0 Alpha Cen
        [14.064, -60.373, 0.61], // 1 Hadar
        [14.111, -36.370, 2.06], // 2 Menkent
        [13.665, -53.466, 2.30], // 3 Epsilon Cen
      ],
      lines: [[0,1],[1,3],[3,2]],
    },
    {
      id: 'car',
      nameKo: '용골자리',
      group: 'south',
      labelAt: 0,
      stars: [
        [6.399, -52.696, -0.72, '카노푸스'], // 0 Canopus
        [9.220, -69.717, 1.68], // 1 Miaplacidus
        [8.375, -59.509, 1.86], // 2 Avior
        [9.285, -59.275, 2.25], // 3 Aspidiske
      ],
      lines: [[0,2],[2,3],[3,1]],
    },
  ];

  // Deterministic pseudo-random generator for reproducible starfield
  function mulberry32(seed) {
    let a = seed >>> 0;
    return function () {
      a |= 0;
      a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  // Generate ~480 realistic background stars with mild Milky Way band concentration
  function buildBackgroundStars() {
    const rng = mulberry32(20261204);
    const stars = [];
    const palette = ['#cfe2ff', '#e4eeff', '#ffffff', '#fff6df', '#ffe2b8', '#ffd1a3'];

    for (let i = 0; i < 480; i++) {
      let ra, dec;
      if (i < 160) {
        // Milky way band approximation (inclined ~62° to celestial equator, ascending node RA~18.8h)
        const galLon = rng() * Math.PI * 2;
        const galLat = (rng() - 0.5) * 0.32 + (rng() - 0.5) * 0.18;
        // Convert approximate galactic to equatorial
        const sinDec = Math.sin(galLat) * 0.456 + Math.cos(galLat) * 0.890 * Math.sin(galLon);
        dec = Math.asin(Math.max(-1, Math.min(1, sinDec)));
        const y = Math.cos(galLat) * Math.cos(galLon);
        const x = Math.cos(galLat) * Math.sin(galLon) * 0.456 - Math.sin(galLat) * 0.890;
        ra = Math.atan2(y, x) + 4.93;
      } else {
        ra = rng() * Math.PI * 2;
        dec = Math.asin(2 * rng() - 1);
      }
      const mag = 2.8 + Math.pow(rng(), 0.7) * 3.0;
      const color = palette[Math.floor(rng() * palette.length)];
      stars.push({
        raRad: ((ra % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2),
        decRad: dec,
        mag,
        color,
        twinklePhase: rng() * Math.PI * 2,
      });
    }
    return stars;
  }

  // Observer location presets
  const OBSERVER_PRESETS = [
    { id: 'seoul',   nameKo: '서울',      lat: 37.5,  lon: 127.0, desc: '북위 37.5° · 동경 127° (중위도 북반구)' },
    { id: 'north',   nameKo: '정북 (북극)', lat: 90.0,  lon: 127.0, desc: '북위 90° (북극성이 천정 바로 위)' },
    { id: 'equator', nameKo: '적도',      lat: 0.0,   lon: 127.0, desc: '위도 0° (별이 동쪽에서 수직으로 떠서 서쪽으로 짐)' },
    { id: 'south',   nameKo: '정남 (남극)', lat: -90.0, lon: 127.0, desc: '남위 90° (남반구 별들이 시계 방향으로 수평 회전)' },
  ];

  // Zodiac 12 labels along ecliptic every 30°
  const ZODIAC_RING = [
    { lon: 0,   name: '물고기자리', season: '춘분점 (3월)' },
    { lon: 30,  name: '양자리',     season: '' },
    { lon: 60,  name: '황소자리',   season: '' },
    { lon: 90,  name: '쌍둥이자리', season: '하지점 (6월)' },
    { lon: 120, name: '게자리',     season: '' },
    { lon: 150, name: '사자자리',   season: '' },
    { lon: 180, name: '처녀자리',   season: '추분점 (9월)' },
    { lon: 210, name: '천칭자리',   season: '' },
    { lon: 240, name: '전갈자리',   season: '' },
    { lon: 270, name: '궁수자리',   season: '동지점 (12월)' },
    { lon: 300, name: '염소자리',   season: '' },
    { lon: 330, name: '물병자리',   season: '' },
  ];

  // 8 Standard Moon Phases (Counterclockwise from Sun direction)
  const MOON_PHASES = [
    {
      id: 'new',
      angleDeg: 0,
      lunarDay: '음력 1일',
      nameKo: '삭 (신월)',
      shortKo: '삭',
      posDesc: '태양과 같은 방향 (지구와 태양 사이)',
      skyDesc: '낮에 태양과 함께 떠서 보이지 않음 (남중 12시)',
      riseHour: 6,
      culminateHour: 12,
      setHour: 18,
    },
    {
      id: 'waxing_crescent',
      angleDeg: 45,
      lunarDay: '음력 3~4일',
      nameKo: '초승달',
      shortKo: '초승달',
      posDesc: '태양에서 반시계 45° (오른쪽이 얇게 빛남)',
      skyDesc: '해 진 직후 초저녁 서쪽 하늘에서 관측 (남중 15시)',
      riseHour: 9,
      culminateHour: 15,
      setHour: 21,
    },
    {
      id: 'first_quarter',
      angleDeg: 90,
      lunarDay: '음력 7~8일',
      nameKo: '상현달',
      shortKo: '상현달',
      posDesc: '태양-지구-달 직각 90° (오른쪽 반달)',
      skyDesc: '초저녁(18시) 남쪽 하늘 남중 → 자정에 서쪽으로 짐',
      riseHour: 12,
      culminateHour: 18,
      setHour: 0,
    },
    {
      id: 'waxing_gibbous',
      angleDeg: 135,
      lunarDay: '음력 11일',
      nameKo: '상현망간',
      shortKo: '차오르는 달',
      posDesc: '태양에서 반시계 135° (오른쪽 볼록달)',
      skyDesc: '밤 21시경 남쪽 하늘에서 밝게 관측',
      riseHour: 15,
      culminateHour: 21,
      setHour: 3,
    },
    {
      id: 'full',
      angleDeg: 180,
      lunarDay: '음력 15일',
      nameKo: '보름달 (망)',
      shortKo: '보름달',
      posDesc: '태양의 정반대편 180° (지구 그림자 바깥)',
      skyDesc: '해 질 때 동쪽에서 떠서 자정(00시) 남쪽 남중 → 새벽 서쪽 짐',
      riseHour: 18,
      culminateHour: 0,
      setHour: 6,
    },
    {
      id: 'waning_gibbous',
      angleDeg: 225,
      lunarDay: '음력 19일',
      nameKo: '하현망간',
      shortKo: '기우는 달',
      posDesc: '태양에서 반시계 225° (왼쪽 볼록달)',
      skyDesc: '새벽 3시경 남쪽 하늘에서 관측',
      riseHour: 21,
      culminateHour: 3,
      setHour: 9,
    },
    {
      id: 'last_quarter',
      angleDeg: 270,
      lunarDay: '음력 22~23일',
      nameKo: '하현달',
      shortKo: '하현달',
      posDesc: '태양-지구-달 직각 270° (왼쪽 반달)',
      skyDesc: '자정에 동쪽에서 떠서 새벽(06시) 남쪽 하늘 남중',
      riseHour: 0,
      culminateHour: 6,
      setHour: 12,
    },
    {
      id: 'waning_crescent',
      angleDeg: 315,
      lunarDay: '음력 26~27일',
      nameKo: '그믐달',
      shortKo: '그믐달',
      posDesc: '태양에서 반시계 315° (왼쪽이 얇게 빛남)',
      skyDesc: '해 뜨기 직전 새벽 동쪽 하늘에서 관측 (남중 09시)',
      riseHour: 3,
      culminateHour: 9,
      setHour: 15,
    },
  ];

  return {
    CONSTELLATIONS,
    BACKGROUND_STARS: buildBackgroundStars(),
    OBSERVER_PRESETS,
    ZODIAC_RING,
    MOON_PHASES,
  };
})();
