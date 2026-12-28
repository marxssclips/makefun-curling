// Every tuning number, dimension, and colour for Granite & Gold: Curling Club.
// Pure constants with no DOM dependencies so Node tests and the browser share the same truth.

export const VIEW = {
  width: 1280,
  height: 720,
};

/** Fixed simulation step in seconds (60 Hz). */
export const STEP = 1 / 60;

/** Match format: 4 ends, 8 stones per team per end (16 stones per end total). */
export const MATCH = {
  totalEnds: 4,
  stonesPerTeam: 8,
};

export const TEAM_CRIMSON = 0; // Player (red/crimson granite)
export const TEAM_GOLD = 1;    // AI opponent (gold/amber granite)

export const TEAM_NAMES = ['Crimson', 'Gold'];

/**
 * Top-down curling sheet geometry in world units (left = delivery hack, right = house).
 * Centerline runs along y = 0 for exact symmetry.
 */
export const SHEET = {
  iceLeft: 44,
  iceRight: 1368,
  halfWidth: 164,
  railWidth: 26,
  nearBackX: 66,
  hackX: 108,
  releaseX: 156,
  nearTeeX: 186,
  nearHogX: 344,
  farHogX: 916,
  teeX: 1168,
  backX: 1300,
  houseR12: 132,
  houseR8: 90,
  houseR4: 50,
  houseButton: 18,
  hogRuleEpsilon: 0,
};

export const STONE = {
  radius: 17,
  restitution: 0.91,
  contactFriction: 0.08,
  spinTransfer: 0.22,
  maxAimAngle: 0.24,      // radians (~13.8 deg) left/right from centerline
  initialSpin: 1,         // +1 = CW (In-Turn, curls +y / right), -1 = CCW (Out-Turn, curls -y / left)
  spinVisualRate: 4.8,    // rad/s visual handle rotation at unit spin
  spinDecay: 0.14,        // slow handle spin decay per second
  stopSpeed: 2.8,
  // Base sliding friction deceleration (px/s^2)
  frictionDecel: 115.5,
  // Slight high-speed drag polish
  dragQuad: 0.000018,
  // Lateral curl magnitude (px/s^2 multiplier) — increases as stone slows
  curlBase: 8.8,
  curlSlowFactor: 4.4,
  curlSpeedRef: 185,
  // Sweeping effects (applied when active on the moving thrown stone)
  sweepFrictionMult: 0.72, // ~28% less friction -> carries significantly further
  sweepCurlMult: 0.54,     // ~46% less curl -> holds a straighter line
  sweepDecay: 2.6,         // sweep intensity decay per second
  sweepPulse: 0.62,        // burst added by pressing S or crosswise swipe
  sweepHoldRate: 3.4,      // sweep fill rate while holding mouse / S
  // Out-of-play fade duration (seconds)
  removeFade: 0.55,
  // Max stones kept in the pool per end
  poolSize: 16,
};

/**
 * Smooth nonlinear power [0..1] -> launch speed (px/s) curve so Guard, Draw,
 * Back-House, and Takeout each get a comfortable, intuitive zone on the meter.
 * With frictionDecel = 118, D = v^2 / (2 * 118):
 *   p = 0.00 -> 395 px/s (~661 px, short of hog line)
 *   p = 0.18 -> 428 px/s (~776 px, just past far hog)
 *   p = 0.31 -> 454 px/s (~873 px, guard zone)
 *   p = 0.48 -> 490 px/s (~1017 px, dead-center button!)
 *   p = 0.62 -> 524 px/s (~1163 px, back line)
 *   p = 0.80 -> 662 px/s (firm takeout)
 *   p = 1.00 -> 835 px/s (heavy peel)
 */
export function powerToSpeed(power) {
  const p = Math.max(0, Math.min(1, power));
  if (p <= 0.62) {
    return 395 + (p / 0.62) * 129;
  }
  const t = (p - 0.62) / 0.38;
  return 524 + (t * 0.75 + t * t * 0.25) * 311;
}

/** Inverse of powerToSpeed for AI targeting. */
export function speedToPower(speed) {
  if (speed <= 395) return 0;
  if (speed <= 524) return ((speed - 395) / 129) * 0.62;
  if (speed >= 835) return 1;
  // Binary search in [0.62, 1]
  let lo = 0.62;
  let hi = 1;
  for (let i = 0; i < 14; i += 1) {
    const mid = (lo + hi) * 0.5;
    if (powerToSpeed(mid) < speed) lo = mid;
    else hi = mid;
  }
  return (lo + hi) * 0.5;
}

/** Labeled power meter zones displayed on the HUD bar. */
export const POWER_ZONES = [
  { label: 'HOG', at: 0.18 },
  { label: 'GUARD', at: 0.31 },
  { label: 'DRAW', at: 0.48 },
  { label: 'BACK', at: 0.62 },
  { label: 'HIT', at: 0.84 },
];

/** Visual palette: warm heritage curling club wood & brass paired with crisp glacial ice. */
export const PALETTE = {
  // Clubhouse surround & woodwork
  floorDark: '#17110e',
  floorMid: '#241a15',
  woodDeep: '#3d2418',
  woodMid: '#5a3623',
  woodHighlight: '#7c4e32',
  brass: '#d4a84f',
  brassLight: '#f0ce7f',
  brassDark: '#8b6826',

  // Ice surface & markings
  iceBase: '#eaf3f8',
  iceEdge: '#d4e4ee',
  iceGlint: '#f7fcff',
  iceLineThin: 'rgba(65, 92, 118, 0.42)',
  iceHogRed: '#b9343e',
  iceHouseBlue: '#21588d',
  iceHouseBlueHi: '#2f6da8',
  iceHouseWhite: '#f5fafd',
  iceHouseRed: '#b82f3c',
  iceHouseRedHi: '#cf4250',
  icePin: '#c99c3b',

  // Team stones
  crimsonBody: '#4a4d54',
  crimsonRim: '#686b73',
  crimsonDark: '#2a2c31',
  crimsonTop: '#9c1d2b',
  crimsonTopHi: '#d43f4f',
  crimsonTopLo: '#670f19',
  crimsonHandle: '#e85866',

  goldBody: '#4f4a43',
  goldRim: '#716a5e',
  goldDark: '#2c2924',
  goldTop: '#c48d1f',
  goldTopHi: '#f1c75c',
  goldTopLo: '#7e550d',
  goldHandle: '#ffe290',

  // UI panels & text
  panelBg: 'rgba(22, 16, 13, 0.90)',
  panelGlass: 'rgba(28, 21, 17, 0.84)',
  panelBorder: 'rgba(212, 168, 79, 0.58)',
  hudBg: 'rgba(18, 13, 11, 0.88)',
  textLight: '#f6f0e4',
  textMuted: '#bfb29d',
  textAccent: '#f0c766',
  textGood: '#6bd38f',
  textBad: '#f07167',
};

export const FONT_DISPLAY = 'Georgia, "Palatino Linotype", "Book Antiqua", Palatino, serif';
export const FONT_UI = 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
export const FONT_MONO = '"SFMono-Regular", Consolas, "Liberation Mono", monospace';
