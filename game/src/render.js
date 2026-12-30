// Rich top-down 2D Canvas renderer for Granite & Gold: Curling Club.
// Procedural offscreen ice, wood, and speckled granite textures cached once at boot —
// zero external assets, crisp DPR scaling, smooth camera follow/zoom, shadows, broom animation,
// predicted curl dots, end-of-end measurement rings, and cohesive heritage club HUD.
import {
  FONT_DISPLAY,
  FONT_MONO,
  FONT_UI,
  MATCH,
  PALETTE,
  POWER_ZONES,
  SHEET,
  STONE,
  TEAM_CRIMSON,
  TEAM_GOLD,
  TEAM_NAMES,
  VIEW,
} from './config.js';
import { createRandom } from './random.js';
import { PHASE_AIM, PHASE_END, PHASE_OVER, PHASE_SETTLE, PHASE_SLIDE, distanceToButton, predictPath } from './world.js';

export const SCREEN_TITLE = 'title';
export const SCREEN_PLAY = 'play';
export const SCREEN_PAUSED = 'paused';
export const SCREEN_OVER = 'over';
export const SCREEN_BRACKET = 'bracket';
export const SCREEN_RECORDS = 'records';

// Scale world units so 1 foot ~= 22 world units (12-ft house diameter = 264 -> R = 132)
const PX_PER_FOOT = 22;

function formatFeetInches(worldDist) {
  const feet = worldDist / PX_PER_FOOT;
  const wholeFeet = Math.floor(feet);
  const inches = Math.round((feet - wholeFeet) * 12);
  if (inches === 12) return `${wholeFeet + 1}' 0"`;
  return `${wholeFeet}' ${inches}"`;
}

function roundRectPath(ctx, x, y, w, h, r) {
  const radius = Math.min(r, w * 0.5, h * 0.5);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

/** Generate cached offscreen speckled granite stone sprite (drawn centered at size/2). */
function buildStoneSprite(team, seed) {
  const size = 96;
  const half = size / 2;
  const r = 34; // Drawn at 2x resolution for crispness at zoomed views
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const rng = createRandom(seed);

  const isRed = team === TEAM_CRIMSON;
  const body = isRed ? PALETTE.crimsonBody : PALETTE.goldBody;
  const rim = isRed ? PALETTE.crimsonRim : PALETTE.goldRim;
  const dark = isRed ? PALETTE.crimsonDark : PALETTE.goldDark;
  const top = isRed ? PALETTE.crimsonTop : PALETTE.goldTop;
  const topHi = isRed ? PALETTE.crimsonTopHi : PALETTE.goldTopHi;
  const topLo = isRed ? PALETTE.crimsonTopLo : PALETTE.goldTopLo;

  // Outer granite running band base
  const bodyGrad = ctx.createRadialGradient(half - 8, half - 10, 6, half, half, r);
  bodyGrad.addColorStop(0, rim);
  bodyGrad.addColorStop(0.75, body);
  bodyGrad.addColorStop(1, dark);
  ctx.fillStyle = bodyGrad;
  ctx.beginPath();
  ctx.arc(half, half, r, 0, Math.PI * 2);
  ctx.fill();

  // Natural granite crystal speckles clipped to outer stone
  ctx.save();
  ctx.beginPath();
  ctx.arc(half, half, r - 0.8, 0, Math.PI * 2);
  ctx.clip();
  for (let i = 0; i < 240; i += 1) {
    const a = rng() * Math.PI * 2;
    const d = Math.sqrt(rng()) * (r - 1);
    const sx = half + Math.cos(a) * d;
    const sy = half + Math.sin(a) * d;
    const dotR = 0.7 + rng() * 1.6;
    const bright = rng();
    if (bright > 0.65) ctx.fillStyle = 'rgba(235, 232, 224, 0.30)';
    else if (bright > 0.3) ctx.fillStyle = 'rgba(130, 128, 124, 0.32)';
    else ctx.fillStyle = 'rgba(24, 24, 28, 0.42)';
    ctx.beginPath();
    ctx.arc(sx, sy, dotR, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();

  // Thin chamfered metallic striking ring around middle shoulder
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.28)';
  ctx.lineWidth = 2.0;
  ctx.beginPath();
  ctx.arc(half, half, r - 1.5, Math.PI * 1.05, Math.PI * 1.9);
  ctx.stroke();

  ctx.strokeStyle = isRed ? 'rgba(245, 160, 170, 0.32)' : 'rgba(255, 230, 155, 0.36)';
  ctx.lineWidth = 2.2;
  ctx.beginPath();
  ctx.arc(half, half, r * 0.72, 0, Math.PI * 2);
  ctx.stroke();

  // Glossy colored top shoulder cap
  const capR = r * 0.69;
  const capGrad = ctx.createRadialGradient(half - 7, half - 9, 2, half, half, capR);
  capGrad.addColorStop(0, topHi);
  capGrad.addColorStop(0.55, top);
  capGrad.addColorStop(1, topLo);
  ctx.fillStyle = capGrad;
  ctx.beginPath();
  ctx.arc(half, half, capR, 0, Math.PI * 2);
  ctx.fill();

  // Inner brass/silver bezel ring
  ctx.strokeStyle = isRed ? 'rgba(255, 220, 220, 0.45)' : 'rgba(255, 244, 196, 0.58)';
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.arc(half, half, capR - 1.5, 0, Math.PI * 2);
  ctx.stroke();

  // Subtle top studio specular arc
  ctx.fillStyle = 'rgba(255, 255, 255, 0.26)';
  ctx.beginPath();
  ctx.ellipse(half - 5, half - 10, capR * 0.52, capR * 0.26, -0.45, 0, Math.PI * 2);
  ctx.fill();

  // Crisp outer edge outline
  ctx.strokeStyle = 'rgba(18, 16, 15, 0.65)';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.arc(half, half, r, 0, Math.PI * 2);
  ctx.stroke();

  return canvas;
}

/** Generate subtle procedural pebbled ice canvas with delicate directional scratches. */
function buildIceTexture() {
  const w = SHEET.iceRight - SHEET.iceLeft;
  const h = SHEET.halfWidth * 2;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  const rng = createRandom(20261228);

  // Glacial base gradient (brighter center lane, subtly cooler toward sideboards)
  const iceGrad = ctx.createLinearGradient(0, 0, 0, h);
  iceGrad.addColorStop(0, '#d6e7f1');
  iceGrad.addColorStop(0.10, '#e8f3f9');
  iceGrad.addColorStop(0.50, '#f3f9fc');
  iceGrad.addColorStop(0.90, '#e8f3f9');
  iceGrad.addColorStop(1, '#d6e7f1');
  ctx.fillStyle = iceGrad;
  ctx.fillRect(0, 0, w, h);

  // Subtle longitudinal overhead rink lighting bands
  const lightGrad = ctx.createLinearGradient(0, 0, w, 0);
  lightGrad.addColorStop(0, 'rgba(255,255,255,0.0)');
  lightGrad.addColorStop(0.18, 'rgba(255,255,255,0.18)');
  lightGrad.addColorStop(0.52, 'rgba(255,255,255,0.04)');
  lightGrad.addColorStop(0.84, 'rgba(255,255,255,0.22)');
  lightGrad.addColorStop(1, 'rgba(255,255,255,0.0)');
  ctx.fillStyle = lightGrad;
  ctx.fillRect(0, 0, w, h);

  // Pebble micro-stipple
  for (let i = 0; i < 3800; i += 1) {
    const px = rng() * w;
    const py = rng() * h;
    const rad = 0.5 + rng() * 1.1;
    ctx.fillStyle = rng() > 0.45 ? 'rgba(255, 255, 255, 0.36)' : 'rgba(150, 185, 208, 0.14)';
    ctx.fillRect(px, py, rad, rad);
  }

  // Fine directional skate / stone scrape scratches
  for (let i = 0; i < 240; i += 1) {
    const sx = rng() * w;
    const sy = 8 + rng() * (h - 16);
    const len = 35 + rng() * 180;
    const drift = (rng() - 0.5) * 14;
    ctx.strokeStyle = rng() > 0.5 ? 'rgba(255, 255, 255, 0.42)' : 'rgba(155, 188, 210, 0.16)';
    ctx.lineWidth = 0.5 + rng() * 0.9;
    ctx.beginPath();
    ctx.moveTo(sx, sy);
    ctx.quadraticCurveTo(sx + len * 0.5, sy + drift * 0.45, sx + len, sy + drift);
    ctx.stroke();
  }

  // Extra subtle sweeping arc wear in the hog-to-tee corridor
  for (let i = 0; i < 48; i += 1) {
    const sx = w * 0.60 + rng() * w * 0.32;
    const sy = h * 0.25 + rng() * h * 0.50;
    const len = 45 + rng() * 90;
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.28)';
    ctx.lineWidth = 2.0 + rng() * 2.5;
    ctx.beginPath();
    ctx.moveTo(sx, sy);
    ctx.quadraticCurveTo(sx + len * 0.5, sy + (rng() - 0.5) * 18, sx + len, sy + (rng() - 0.5) * 28);
    ctx.stroke();
  }

  return canvas;
}

/** Generate subtle repeating wood grain texture for club apron and sideboards. */
function buildWoodTexture() {
  const w = 256;
  const h = 128;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  const rng = createRandom(7731);

  ctx.fillStyle = PALETTE.woodMid;
  ctx.fillRect(0, 0, w, h);

  for (let i = 0; i < 95; i += 1) {
    const y = rng() * h;
    ctx.strokeStyle = rng() > 0.5 ? 'rgba(34, 18, 10, 0.28)' : 'rgba(155, 102, 62, 0.16)';
    ctx.lineWidth = 1 + rng() * 2.5;
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.bezierCurveTo(w * 0.33, y + (rng() - 0.5) * 8, w * 0.66, y + (rng() - 0.5) * 8, w, y);
    ctx.stroke();
  }
  return canvas;
}

export function createRenderer(canvas) {
  const ctx = canvas.getContext('2d');
  const view = { scale: 1, x: 0, y: 0, width: 1280, height: 720 };

  const iceTex = buildIceTexture();
  const woodTex = buildWoodTexture();
  const woodPattern = ctx.createPattern(woodTex, 'repeat');
  const redSprite = buildStoneSprite(TEAM_CRIMSON, 101);
  const goldSprite = buildStoneSprite(TEAM_GOLD, 202);
  const snow = Array.from({ length: 72 }, (_, i) => ({
    x: (i * 193 + 37) % VIEW.width,
    y: (i * 127 + 19) % VIEW.height,
    speed: 10 + (i % 9) * 2.8,
    size: 0.8 + (i % 4) * 0.45,
    phase: i * 0.71,
  }));

  function resize() {
    const dpr = window.devicePixelRatio || 1;
    const width = Math.max(1, Math.round(window.innerWidth * dpr));
    const height = Math.max(1, Math.round(window.innerHeight * dpr));
    canvas.width = width;
    canvas.height = height;
    view.width = width;
    view.height = height;
    view.scale = Math.min(width / VIEW.width, height / VIEW.height);
    view.x = (width - VIEW.width * view.scale) * 0.5;
    view.y = (height - VIEW.height * view.scale) * 0.5;
  }

  function canvasToView(cx, cy) {
    return {
      x: (cx - view.x) / view.scale,
      y: (cy - view.y) / view.scale,
    };
  }

  function viewToWorld(vx, vy, cam) {
    const centerScreenY = VIEW.height * 0.50;
    const centerScreenX = VIEW.width * 0.50;
    return {
      x: (vx - centerScreenX) / cam.zoom + cam.x,
      y: (vy - centerScreenY) / cam.zoom + cam.y,
    };
  }

  /** Button rects in logical 1280x720 view coordinates (shared with hit-testing in main.js). */
  function getButtons(screen, state) {
    const list = [];
    if (screen === SCREEN_TITLE) {
      list.push({ id: 'start', x: 334, y: 472, w: 184, h: 54, label: 'QUICK MATCH' });
      list.push({ id: 'tournament', x: 548, y: 472, w: 184, h: 54, label: 'TOURNAMENT' });
      list.push({ id: 'records', x: 762, y: 472, w: 184, h: 54, label: 'CLUB RECORDS' });
      list.push({ id: 'help', x: 1070, y: 523, w: 116, h: 32, label: 'HELP  (H)' });
      if (state.tutorialOpen) {
        list.push({ id: 'tutorialSkip', x: 514, y: 526, w: 148, h: 42, label: 'SKIP' });
        list.push({ id: 'tutorialNext', x: 686, y: 526, w: 148, h: 42, label: state.tutorialStep >= 4 ? 'GOT IT' : 'NEXT' });
      }
      return list;
    }
    if (screen === SCREEN_BRACKET) {
      if (state.tournamentStatus === 'advance') {
        list.push({ id: 'tournamentContinue', x: VIEW.width / 2 - 150, y: 526, w: 300, h: 52, label: 'CONTINUE TO NEXT ROUND' });
      }
      list.push({ id: 'title', x: VIEW.width / 2 - 150, y: 588, w: 300, h: 42, label: 'BACK TO CLUBHOUSE' });
      return list;
    }
    if (screen === SCREEN_RECORDS) {
      list.push({ id: 'title', x: VIEW.width / 2 - 140, y: 574, w: 280, h: 48, label: 'BACK TO CLUBHOUSE' });
      return list;
    }
    if (screen === SCREEN_PAUSED) {
      list.push({ id: 'resume', x: VIEW.width / 2 - 130, y: 318, w: 260, h: 48, label: 'RESUME' });
      list.push({ id: 'restart', x: VIEW.width / 2 - 130, y: 378, w: 260, h: 46, label: 'RESTART MATCH' });
      list.push({ id: 'mute', x: VIEW.width / 2 - 130, y: 436, w: 260, h: 44, label: 'SOUND' });
      if (state.tutorialOpen) {
        list.push({ id: 'tutorialSkip', x: 514, y: 526, w: 148, h: 42, label: 'SKIP' });
        list.push({ id: 'tutorialNext', x: 686, y: 526, w: 148, h: 42, label: 'NEXT' });
      }
      return list;
    }
    if (screen === SCREEN_OVER || state.phase === PHASE_OVER) {
      list.push({
        id: 'restart',
        x: VIEW.width / 2 - 140,
        y: 506,
        w: 280,
        h: 54,
        label: state.tournamentStatus ? 'TOURNAMENT BRACKET (R)' : 'PLAY AGAIN (R)',
      });
      if (state.tutorialOpen) {
        list.push({ id: 'tutorialSkip', x: 514, y: 526, w: 148, h: 42, label: 'SKIP' });
        list.push({ id: 'tutorialNext', x: 686, y: 526, w: 148, h: 42, label: 'NEXT' });
      }
      return list;
    }
    // HUD top-right utility buttons
    list.push({ id: 'mute', x: VIEW.width - 110, y: 20, w: 42, h: 42, label: 'Mute' });
    list.push({ id: 'pause', x: VIEW.width - 60, y: 20, w: 42, h: 42, label: 'Pause' });

    if (state.phase === PHASE_END) {
      list.push({ id: 'nextEnd', x: 56, y: 516, w: 224, h: 50, label: 'NEXT END' });
      if (state.tutorialOpen) {
        list.push({ id: 'tutorialSkip', x: 514, y: 526, w: 148, h: 42, label: 'SKIP' });
        list.push({ id: 'tutorialNext', x: 686, y: 526, w: 148, h: 42, label: 'NEXT' });
      }
      return list;
    }
    // Bottom dock curl toggle buttons during active play
    if (state.phase === PHASE_AIM && state.turn === TEAM_CRIMSON) {
      list.push({ id: 'curlLeft', x: 26, y: VIEW.height - 68, w: 124, h: 46, label: 'CCW' });
      list.push({ id: 'curlRight', x: 158, y: VIEW.height - 68, w: 124, h: 46, label: 'CW' });
    }
    list.push({ id: 'help', x: 1120, y: 76, w: 92, h: 28, label: 'HELP (H)' });
    if (state.tutorialOpen) {
      list.push({ id: 'tutorialSkip', x: 514, y: 526, w: 148, h: 42, label: 'SKIP' });
      list.push({ id: 'tutorialNext', x: 686, y: 526, w: 148, h: 42, label: state.tutorialStep >= 4 ? 'GOT IT' : 'NEXT' });
    }
    return list;
  }

  function drawHammerIcon(x, y, size, color) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(-0.45);
    // Handle
    ctx.fillStyle = color;
    roundRectPath(ctx, -size * 0.08, -size * 0.12, size * 0.16, size * 0.68, 2);
    ctx.fill();
    // Hammer head
    roundRectPath(ctx, -size * 0.36, -size * 0.42, size * 0.72, size * 0.32, 3);
    ctx.fill();
    ctx.restore();
  }

  function drawClubSurround() {
    // Rich dark clubhouse timber & warm vignette covering full viewport
    const bg = ctx.createRadialGradient(VIEW.width * 0.5, VIEW.height * 0.48, 120, VIEW.width * 0.5, VIEW.height * 0.5, 860);
    bg.addColorStop(0, '#2c2019');
    bg.addColorStop(0.65, '#1d1410');
    bg.addColorStop(1, '#110b08');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, VIEW.width, VIEW.height);

    // Subtle diagonal ambient planks behind the sheet
    ctx.strokeStyle = 'rgba(212, 168, 79, 0.045)';
    ctx.lineWidth = 1;
    for (let y = 76; y < VIEW.height; y += 28) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(VIEW.width, y);
      ctx.stroke();
    }
  }

  function drawSheet(state) {
    const iceL = SHEET.iceLeft;
    const iceR = SHEET.iceRight;
    const iceW = iceR - iceL;
    const iceT = -SHEET.halfWidth;
    const iceH = SHEET.halfWidth * 2;
    const rw = SHEET.railWidth;

    // Outer drop shadow beneath the entire rink bed
    ctx.save();
    ctx.fillStyle = 'rgba(0, 0, 0, 0.55)';
    roundRectPath(ctx, iceL - rw - 8, iceT - rw + 4, iceW + rw * 2 + 16, iceH + rw * 2 + 16, 16);
    ctx.fill();

    // Raised mahogany sideboards / rink frame
    ctx.fillStyle = woodPattern || PALETTE.woodMid;
    roundRectPath(ctx, iceL - rw, iceT - rw, iceW + rw * 2, iceH + rw * 2, 12);
    ctx.fill();

    // Beveled inner & outer brass trim lines
    ctx.strokeStyle = PALETTE.brass;
    ctx.lineWidth = 2.5;
    roundRectPath(ctx, iceL - rw + 3, iceT - rw + 3, iceW + rw * 2 - 6, iceH + rw * 2 - 6, 10);
    ctx.stroke();

    ctx.strokeStyle = PALETTE.brassDark;
    ctx.lineWidth = 2;
    ctx.strokeRect(iceL - 2, iceT - 2, iceW + 4, iceH + 4);

    // Engraved brass corner plates
    const corners = [
      [iceL - rw + 6, iceT - rw + 6],
      [iceR + rw - 18, iceT - rw + 6],
      [iceL - rw + 6, iceT + iceH + rw - 18],
      [iceR + rw - 18, iceT + iceH + rw - 18],
    ];
    for (const [cx, cy] of corners) {
      ctx.fillStyle = PALETTE.brass;
      roundRectPath(ctx, cx, cy, 12, 12, 2);
      ctx.fill();
      ctx.fillStyle = PALETTE.woodDeep;
      ctx.beginPath();
      ctx.arc(cx + 6, cy + 6, 1.8, 0, Math.PI * 2);
      ctx.fill();
    }

    // Distance plaques on upper & lower wood sideboards
    const markers = [
      { x: SHEET.hackX, label: 'HACK' },
      { x: SHEET.nearHogX, label: 'HOG' },
      { x: SHEET.farHogX, label: 'HOG LINE' },
      { x: SHEET.teeX, label: 'TEE' },
      { x: SHEET.backX, label: 'BACK' },
    ];
    ctx.font = `700 9.5px ${FONT_UI}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (const m of markers) {
      for (const side of [-1, 1]) {
        const my = side * (SHEET.halfWidth + rw * 0.5);
        ctx.fillStyle = 'rgba(20, 12, 8, 0.52)';
        roundRectPath(ctx, m.x - 28, my - 7.5, 56, 15, 3);
        ctx.fill();
        ctx.strokeStyle = 'rgba(212, 168, 79, 0.45)';
        ctx.lineWidth = 0.8;
        ctx.stroke();
        ctx.fillStyle = PALETTE.brassLight;
        ctx.fillText(m.label, m.x, my + 0.5);
      }
    }

    // Ice base texture
    ctx.save();
    ctx.beginPath();
    ctx.rect(iceL, iceT, iceW, iceH);
    ctx.clip();
    ctx.drawImage(iceTex, iceL, iceT);

    // Painted sheet watermark / club crest beneath center ice
    ctx.save();
    ctx.globalAlpha = 0.14;
    ctx.fillStyle = '#294c6a';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `700 34px ${FONT_DISPLAY}`;
    ctx.fillText('GRANITE & GOLD', 630, -24);
    ctx.font = `600 13px ${FONT_UI}`;
    ctx.fillText('CURLING CLUB  ·  SHEET II', 630, 14);
    ctx.strokeStyle = '#294c6a';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(495, -2);
    ctx.lineTo(765, -2);
    ctx.stroke();
    ctx.restore();

    // Subtle decorative far-end & near-end blue tint bands
    ctx.fillStyle = 'rgba(33, 88, 141, 0.05)';
    ctx.fillRect(iceL, iceT, SHEET.nearHogX - iceL, iceH);
    ctx.fillRect(SHEET.backX, iceT, iceR - SHEET.backX, iceH);

    // House concentric rings (12-ft blue, 8-ft white, 4-ft red, white button)
    const hx = SHEET.teeX;
    const rings = [
      { r: SHEET.houseR12, fill: PALETTE.iceHouseBlue, ring: 'rgba(18, 49, 80, 0.35)' },
      { r: SHEET.houseR8, fill: PALETTE.iceHouseWhite, ring: 'rgba(150, 175, 195, 0.32)' },
      { r: SHEET.houseR4, fill: PALETTE.iceHouseRed, ring: 'rgba(115, 22, 32, 0.35)' },
      { r: SHEET.houseButton, fill: PALETTE.iceHouseWhite, ring: 'rgba(165, 128, 42, 0.55)' },
    ];
    for (const ring of rings) {
      ctx.fillStyle = ring.fill;
      ctx.beginPath();
      ctx.arc(hx, 0, ring.r, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = ring.ring;
      ctx.lineWidth = 1.4;
      ctx.stroke();
    }

    // Subtle glassy light gloss across the painted house
    ctx.fillStyle = 'rgba(255, 255, 255, 0.14)';
    ctx.beginPath();
    ctx.ellipse(hx - 24, -44, 108, 36, -0.35, 0, Math.PI * 2);
    ctx.fill();

    // Thin center line running end to end
    ctx.strokeStyle = PALETTE.iceLineThin;
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.moveTo(SHEET.hackX - 24, 0);
    ctx.lineTo(SHEET.backX + 18, 0);
    ctx.stroke();

    // Tee line, near tee line, and back lines
    const thinLines = [SHEET.nearBackX, SHEET.nearTeeX, SHEET.teeX, SHEET.backX];
    for (const lx of thinLines) {
      ctx.strokeStyle = lx === SHEET.teeX ? 'rgba(52, 76, 98, 0.62)' : 'rgba(65, 92, 118, 0.42)';
      ctx.lineWidth = lx === SHEET.teeX ? 2.2 : 1.8;
      ctx.beginPath();
      ctx.moveTo(lx, iceT);
      ctx.lineTo(lx, iceT + iceH);
      ctx.stroke();
    }

    // Hog lines (bold crimson stripes)
    for (const hxLine of [SHEET.nearHogX, SHEET.farHogX]) {
      ctx.fillStyle = PALETTE.iceHogRed;
      ctx.fillRect(hxLine - 4.5, iceT, 9, iceH);
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.42)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(hxLine - 1, iceT);
      ctx.lineTo(hxLine - 1, iceT + iceH);
      ctx.stroke();
    }

    // Brass pin right at the button center
    ctx.fillStyle = PALETTE.icePin;
    ctx.beginPath();
    ctx.arc(hx, 0, 3.8, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255, 245, 210, 0.9)';
    ctx.lineWidth = 1;
    ctx.stroke();

    // Free Guard Zone subtle tick lines along edges
    ctx.strokeStyle = 'rgba(33, 88, 141, 0.28)';
    ctx.setLineDash([6, 6]);
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(SHEET.farHogX + 5, -SHEET.halfWidth + 14);
    ctx.lineTo(SHEET.teeX - SHEET.houseR12, -SHEET.halfWidth + 14);
    ctx.moveTo(SHEET.farHogX + 5, SHEET.halfWidth - 14);
    ctx.lineTo(SHEET.teeX - SHEET.houseR12, SHEET.halfWidth - 14);
    ctx.stroke();
    ctx.setLineDash([]);

    // Delivery hack (twin rubber footholds mounted into ice)
    drawHack(SHEET.hackX);

    // Subtle soft curved ice sheen trail behind the active stone
    drawTrail(state);

    // Subtle inner shadow cast by the raised wood sideboards onto the ice
    const shTop = ctx.createLinearGradient(0, iceT, 0, iceT + 20);
    shTop.addColorStop(0, 'rgba(20, 34, 48, 0.34)');
    shTop.addColorStop(1, 'rgba(20, 34, 48, 0)');
    ctx.fillStyle = shTop;
    ctx.fillRect(iceL, iceT, iceW, 20);

    const shBot = ctx.createLinearGradient(0, iceT + iceH, 0, iceT + iceH - 16);
    shBot.addColorStop(0, 'rgba(20, 34, 48, 0.24)');
    shBot.addColorStop(1, 'rgba(20, 34, 48, 0)');
    ctx.fillStyle = shBot;
    ctx.fillRect(iceL, iceT + iceH - 16, iceW, 16);

    const shLeft = ctx.createLinearGradient(iceL, 0, iceL + 18, 0);
    shLeft.addColorStop(0, 'rgba(20, 34, 48, 0.28)');
    shLeft.addColorStop(1, 'rgba(20, 34, 48, 0)');
    ctx.fillStyle = shLeft;
    ctx.fillRect(iceL, iceT, 18, iceH);

    const shRight = ctx.createLinearGradient(iceR, 0, iceR - 18, 0);
    shRight.addColorStop(0, 'rgba(20, 34, 48, 0.26)');
    shRight.addColorStop(1, 'rgba(20, 34, 48, 0)');
    ctx.fillStyle = shRight;
    ctx.fillRect(iceR - 18, iceT, 18, iceH);

    ctx.restore();
    ctx.restore();
  }

  function drawHack(hx) {
    ctx.save();
    // Recessed brushed steel anchor plate
    ctx.fillStyle = '#333b42';
    roundRectPath(ctx, hx - 12, -26, 22, 52, 4);
    ctx.fill();
    ctx.strokeStyle = 'rgba(220, 232, 240, 0.5)';
    ctx.lineWidth = 1;
    ctx.stroke();
    // Two angled dark rubber foot blocks
    for (const dy of [-13, 13]) {
      ctx.fillStyle = '#181c20';
      roundRectPath(ctx, hx - 7, dy - 7, 13, 14, 2.5);
      ctx.fill();
      ctx.strokeStyle = '#535f69';
      ctx.lineWidth = 1;
      ctx.stroke();
      // Grip ridges
      ctx.fillStyle = '#39424a';
      ctx.fillRect(hx - 4, dy - 4, 2, 8);
      ctx.fillRect(hx, dy - 4, 2, 8);
    }
    ctx.restore();
  }

  function drawTrail(state) {
    const trail = state.trail;
    for (let i = 0; i < trail.length; i += 1) {
      const t = trail[i];
      if (!t.active) continue;
      const alpha = Math.max(0, Math.min(1, t.life / (t.swept ? 1.85 : 1.15)));
      if (t.swept) {
        // Polished ice brush track (wider crisp shimmering frost lane)
        ctx.fillStyle = `rgba(255, 255, 255, ${0.32 * alpha})`;
        ctx.beginPath();
        ctx.ellipse(t.x, t.y, 14.5, 9.5, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = `rgba(142, 212, 248, ${0.20 * alpha})`;
        ctx.beginPath();
        ctx.ellipse(t.x, t.y, 19, 12, 0, 0, Math.PI * 2);
        ctx.fill();
      } else {
        ctx.fillStyle = `rgba(180, 215, 238, ${0.17 * alpha})`;
        ctx.beginPath();
        ctx.ellipse(t.x, t.y, 8, 5, 0, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  function drawStone(s, highlight = false, alpha = 1) {
    const sprite = s.team === TEAM_CRIMSON ? redSprite : goldSprite;
    const r = STONE.radius;
    const drawSize = (96 / 34) * r;
    const half = drawSize * 0.5;
    const isRed = s.team === TEAM_CRIMSON;

    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.translate(s.x, s.y);

    // Subtle soft contact shadow offset toward bottom-right
    ctx.fillStyle = 'rgba(18, 32, 46, 0.34)';
    ctx.beginPath();
    ctx.ellipse(3.2, 4.4, r * 1.04, r * 0.96, 0.15, 0, Math.PI * 2);
    ctx.fill();

    // Subtle glow ring for counting stones or currently active stone
    if (highlight) {
      ctx.strokeStyle = isRed ? 'rgba(232, 74, 88, 0.9)' : 'rgba(242, 199, 78, 0.95)';
      ctx.lineWidth = 3.2;
      ctx.beginPath();
      ctx.arc(0, 0, r + 5, 0, Math.PI * 2);
      ctx.stroke();
    } else if (s.isCurrent && alpha > 0.9) {
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.55)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(0, 0, r + 3.2, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Rotate granite sprite + handle smoothly with spin angle
    ctx.rotate(s.angle);
    ctx.drawImage(sprite, -half, -half, drawSize, drawSize);

    // Sculpted gooseneck curling handle
    ctx.fillStyle = 'rgba(20, 12, 12, 0.35)';
    roundRectPath(ctx, -r * 0.17 + 1.5, -r * 0.55 + 2, r * 0.34, r * 1.1, r * 0.16);
    ctx.fill();

    ctx.fillStyle = isRed ? PALETTE.crimsonHandle : PALETTE.goldHandle;
    roundRectPath(ctx, -r * 0.17, -r * 0.56, r * 0.34, r * 1.08, r * 0.16);
    ctx.fill();
    ctx.strokeStyle = isRed ? '#6c101b' : '#734e0a';
    ctx.lineWidth = 1.2;
    ctx.stroke();

    // Top handle ridge highlight
    ctx.fillStyle = 'rgba(255, 255, 255, 0.52)';
    roundRectPath(ctx, -r * 0.08, -r * 0.44, r * 0.12, r * 0.72, r * 0.06);
    ctx.fill();

    // Brass center bolt cap
    ctx.fillStyle = PALETTE.brassLight;
    ctx.beginPath();
    ctx.arc(0, 0, 2.8, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = PALETTE.brassDark;
    ctx.lineWidth = 0.8;
    ctx.stroke();

    ctx.restore();
  }

  /** Draw the animated curling broom hovering just ahead of the sliding stone when sweeping. */
  function drawBroom(state) {
    const s = state.stones[state.activeStoneId];
    if (!s || !s.active || s.removing || !state.sweepingNow) return;
    const speed = Math.hypot(s.vx, s.vy);
    if (speed < 12) return;
    const ux = s.vx / speed;
    const uy = s.vy / speed;
    const px = -uy;
    const py = ux;

    const headDist = STONE.radius + 17;
    const osc = Math.sin(state.broomPhase) * 18;
    const bx = s.x + ux * headDist + px * osc;
    const by = s.y + uy * headDist + py * osc;
    const angle = Math.atan2(uy, ux);
    const isRed = s.team === TEAM_CRIMSON;

    ctx.save();
    ctx.translate(bx, by);
    ctx.rotate(angle);

    // Broom head shadow on ice
    ctx.fillStyle = 'rgba(20, 35, 52, 0.25)';
    roundRectPath(ctx, -6, -19, 14, 38, 4);
    ctx.fill();

    // Bristle pad glowing softly where friction heats the pebble
    ctx.fillStyle = 'rgba(255, 255, 255, 0.65)';
    ctx.beginPath();
    ctx.ellipse(-2, 0, 7, 17, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = isRed ? '#b62434' : '#c9931f';
    roundRectPath(ctx, -6.5, -17.5, 11, 35, 3.5);
    ctx.fill();
    ctx.strokeStyle = PALETTE.brassLight;
    ctx.lineWidth = 1.1;
    ctx.stroke();

    // Center pivot joint
    ctx.fillStyle = '#25292e';
    ctx.beginPath();
    ctx.arc(0, 0, 4.2, 0, Math.PI * 2);
    ctx.fill();

    // Long carbon-fiber / hardwood broom shaft angled gracefully back-sideways
    const shaftSide = isRed ? -1 : 1;
    const handleX = -22;
    const handleY = shaftSide * 58;
    ctx.strokeStyle = 'rgba(18, 30, 44, 0.22)';
    ctx.lineWidth = 6.5;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(2, 3);
    ctx.lineTo(handleX + 3, handleY + 4);
    ctx.stroke();

    ctx.strokeStyle = '#1e2227';
    ctx.lineWidth = 5.2;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(handleX, handleY);
    ctx.stroke();
    ctx.strokeStyle = isRed ? PALETTE.crimsonHandle : PALETTE.goldHandle;
    ctx.lineWidth = 2.1;
    ctx.beginPath();
    ctx.moveTo(handleX * 0.28, handleY * 0.28);
    ctx.lineTo(handleX * 0.85, handleY * 0.85);
    ctx.stroke();

    ctx.restore();

    // Compact sweep arc badge floating near the broom
    if (state.turn === TEAM_CRIMSON) {
      ctx.save();
      ctx.translate(s.x, s.y - STONE.radius - 18);
      ctx.fillStyle = 'rgba(18, 13, 11, 0.78)';
      roundRectPath(ctx, -30, -10, 60, 20, 10);
      ctx.fill();
      ctx.strokeStyle = PALETTE.brass;
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.fillStyle = '#7ce0ff';
      ctx.font = `700 10px ${FONT_UI}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('SWEEP!', 0, 0.5);
      ctx.restore();
    }
  }

  /** Draw ghost stone in hack + tangent line + dotted curl path prediction. */
  function drawAimPreview(state, screen) {
    if (state.phase !== PHASE_AIM) return;
    if (screen !== SCREEN_PLAY && screen !== SCREEN_TITLE) return;
    const showFullAim = screen === SCREEN_PLAY && state.turn === TEAM_CRIMSON;
    const showAiAim = screen === SCREEN_PLAY && state.turn === TEAM_GOLD;
    if (!showFullAim && !showAiAim) return;

    const previewStone = {
      team: state.turn,
      x: SHEET.releaseX,
      y: 0,
      angle: 0,
      isCurrent: false,
    };

    const pred = predictPath(state.aimAngle, state.power, state.aimSpin, state.stones, 0, 340, 6);
    const shortOfHog = !pred.hitStone && !pred.outOfPlay && pred.endX + STONE.radius < SHEET.farHogX;

    // 1. Subtle straight aim tangent line
    ctx.save();
    ctx.strokeStyle = showFullAim ? 'rgba(255, 255, 255, 0.42)' : 'rgba(240, 199, 102, 0.30)';
    ctx.lineWidth = 1.6;
    ctx.setLineDash([6, 8]);
    ctx.beginPath();
    ctx.moveTo(SHEET.releaseX, 0);
    ctx.lineTo(SHEET.releaseX + Math.cos(state.aimAngle) * 280, Math.sin(state.aimAngle) * 280);
    ctx.stroke();
    ctx.setLineDash([]);

    // 2. Curved prediction dots (computed from real physics!)
    const pts = pred.points;
    for (let i = 1; i < pts.length; i += 1) {
      const t = i / Math.max(1, pts.length - 1);
      const radius = 3.9 - t * 1.4;
      const dotColor = shortOfHog
        ? `rgba(220, 74, 62, ${0.85 - t * 0.35})`
        : showFullAim
          ? `rgba(182, 28, 44, ${0.82 - t * 0.30})`
          : `rgba(212, 160, 42, ${0.72 - t * 0.28})`;
      ctx.fillStyle = dotColor;
      ctx.beginPath();
      ctx.arc(pts[i].x, pts[i].y, radius, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = `rgba(255, 255, 255, ${0.78 - t * 0.35})`;
      ctx.lineWidth = 0.9;
      ctx.stroke();
    }

    // 3. Ghost resting position ring OR collision target ring
    if (pred.hitStone) {
      const hs = pred.hitStone;
      ctx.strokeStyle = '#ffdf78';
      ctx.lineWidth = 2.6;
      ctx.setLineDash([5, 4]);
      ctx.beginPath();
      ctx.arc(hs.x, hs.y, STONE.radius + 5, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
      // Ghost impact ring
      ctx.strokeStyle = 'rgba(182, 28, 44, 0.75)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(pred.hitX, pred.hitY, STONE.radius, 0, Math.PI * 2);
      ctx.stroke();
    } else if (!pred.outOfPlay) {
      ctx.strokeStyle = shortOfHog ? 'rgba(224, 72, 62, 0.85)' : (showFullAim ? 'rgba(170, 26, 40, 0.78)' : 'rgba(202, 146, 26, 0.72)');
      ctx.fillStyle = shortOfHog ? 'rgba(224, 72, 62, 0.14)' : (showFullAim ? 'rgba(180, 32, 48, 0.12)' : 'rgba(222, 166, 38, 0.12)');
      ctx.lineWidth = 2;
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.arc(pred.endX, pred.endY, STONE.radius, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.setLineDash([]);
      if (shortOfHog && showFullAim) {
        ctx.fillStyle = '#c92e2e';
        ctx.font = `700 11px ${FONT_UI}`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'bottom';
        ctx.fillText('SHORT (HOG)', pred.endX, pred.endY - STONE.radius - 5);
      }
    }

    // 4. Curl direction curved indicator right beside the stone at the hack
    const spinDir = state.aimSpin;
    ctx.strokeStyle = showFullAim ? PALETTE.brassDark : 'rgba(140, 98, 20, 0.75)';
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    if (spinDir > 0) {
      // CW (curls downward / right from thrower's view)
      ctx.arc(SHEET.releaseX, 0, STONE.radius + 9, -0.55, 0.75);
    } else {
      // CCW (curls upward / left from thrower's view)
      ctx.arc(SHEET.releaseX, 0, STONE.radius + 9, -0.75, 0.55);
    }
    ctx.stroke();
    ctx.restore();

    // Draw the ready stone sitting in front of the hack
    drawStone(previewStone, showFullAim && state.charging, 0.96);
  }

  function drawParticles(state) {
    const parts = state.particles;
    for (let i = 0; i < parts.length; i += 1) {
      const p = parts[i];
      if (!p.active) continue;
      const a = Math.max(0, p.life / p.maxLife);
      ctx.save();
      ctx.globalAlpha = a;
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.size * (p.kind === 0 ? (1.2 - a * 0.4) : 1), 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }

  /** Draw distance measurement lines & badges for scoring stones at end-of-end summary. */
  function drawScoringHighlights(state) {
    if ((state.phase !== PHASE_END && state.phase !== PHASE_OVER) || !state.lastEndResult) return;
    const res = state.lastEndResult;
    if (res.team === -1 || res.scoringStones.length === 0) return;

    const accent = res.team === TEAM_CRIMSON ? '#ff7c88' : '#ffd86b';
    ctx.save();
    for (let i = 0; i < res.scoringStones.length; i += 1) {
      const st = res.scoringStones[i];
      // Dashed measurement radius line from button pin to stone
      ctx.strokeStyle = accent;
      ctx.lineWidth = 1.6;
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.moveTo(SHEET.teeX, 0);
      ctx.lineTo(st.x, st.y);
      ctx.stroke();
      ctx.setLineDash([]);

      // Rank pill floating above each counting stone
      ctx.fillStyle = 'rgba(18, 13, 11, 0.88)';
      ctx.beginPath();
      ctx.arc(st.x, st.y - STONE.radius - 11, 9, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = accent;
      ctx.lineWidth = 1.3;
      ctx.stroke();
      ctx.fillStyle = accent;
      ctx.font = `700 10px ${FONT_UI}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(String(i + 1), st.x, st.y - STONE.radius - 10.5);
    }
    ctx.restore();
  }

  function drawHud(state, muted, hoverId, opts = {}) {
    // Top Clubhouse Scoreboard Bar
    ctx.save();
    ctx.fillStyle = PALETTE.hudBg;
    roundRectPath(ctx, 16, 12, VIEW.width - 140, 58, 12);
    ctx.fill();
    ctx.strokeStyle = PALETTE.panelBorder;
    ctx.lineWidth = 1.4;
    ctx.stroke();

    // Left: Crimson (Player) badge, hammer, stone pips, score
    const redActive = state.turn === TEAM_CRIMSON && state.phase !== PHASE_END && state.phase !== PHASE_OVER;
    if (redActive) {
      ctx.fillStyle = 'rgba(180, 38, 54, 0.24)';
      roundRectPath(ctx, 22, 18, 344, 46, 8);
      ctx.fill();
      ctx.strokeStyle = 'rgba(232, 88, 102, 0.72)';
      ctx.lineWidth = 1.2;
      ctx.stroke();
    }
    ctx.fillStyle = PALETTE.crimsonTopHi;
    ctx.beginPath();
    ctx.arc(44, 41, 13, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = PALETTE.crimsonHandle;
    ctx.lineWidth = 2;
    ctx.stroke();

    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = PALETTE.textLight;
    ctx.font = `700 15px ${FONT_UI}`;
    ctx.fillText('CRIMSON  (YOU)', 66, 32);

    // Remaining stone pips for Crimson
    for (let i = 0; i < MATCH.stonesPerTeam; i += 1) {
      const lit = i < state.stonesLeft[TEAM_CRIMSON];
      ctx.fillStyle = lit ? PALETTE.crimsonHandle : 'rgba(255, 255, 255, 0.14)';
      ctx.beginPath();
      ctx.arc(70 + i * 13, 50, 4.2, 0, Math.PI * 2);
      ctx.fill();
    }
    if (state.hammer === TEAM_CRIMSON) {
      drawHammerIcon(214, 34, 16, PALETTE.brassLight);
      ctx.fillStyle = PALETTE.brassLight;
      ctx.font = `700 10px ${FONT_UI}`;
      ctx.fillText('HAMMER', 226, 34);
    }

    // Crimson total score box
    ctx.fillStyle = 'rgba(156, 29, 43, 0.55)';
    roundRectPath(ctx, 306, 22, 52, 38, 7);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'center';
    ctx.font = `700 24px ${FONT_DISPLAY}`;
    ctx.fillText(String(state.scores[TEAM_CRIMSON]), 332, 42);

    // Center: End counter + 4-end mini box score grid
    const gridX = 398;
    ctx.textAlign = 'left';
    ctx.fillStyle = PALETTE.brassLight;
    ctx.font = `700 11px ${FONT_UI}`;
    ctx.fillText(`END ${state.end} / ${state.totalEnds}`, gridX, 27);
    ctx.fillStyle = PALETTE.textMuted;
    ctx.font = `600 10px ${FONT_UI}`;
    const turnTag = state.phase === PHASE_END
      ? 'END COMPLETE'
      : state.phase === PHASE_OVER
        ? 'MATCH FINAL'
        : state.turn === TEAM_CRIMSON ? 'YOUR SHOT' : 'AI SHOT';
    ctx.fillText(turnTag, gridX, 49);

    // End-by-end scoreboard cells (E1..E4)
    const tableX = 508;
    ctx.font = `700 10px ${FONT_MONO}`;
    ctx.textAlign = 'center';
    for (let e = 1; e <= state.totalEnds; e += 1) {
      const cx = tableX + (e - 1) * 44;
      const isCur = e === state.end && state.phase !== PHASE_OVER;
      ctx.fillStyle = isCur ? 'rgba(212, 168, 79, 0.22)' : 'rgba(255, 255, 255, 0.05)';
      roundRectPath(ctx, cx, 19, 38, 44, 5);
      ctx.fill();
      if (isCur) {
        ctx.strokeStyle = PALETTE.brass;
        ctx.lineWidth = 1;
        ctx.stroke();
      }
      ctx.fillStyle = isCur ? PALETTE.brassLight : PALETTE.textMuted;
      ctx.fillText(`E${e}`, cx + 19, 28);
      const hist = state.endHistory.find((h) => h.end === e);
      ctx.fillStyle = hist ? PALETTE.crimsonHandle : 'rgba(255,255,255,0.25)';
      ctx.fillText(hist ? String(hist.crimson) : '·', cx + 19, 41);
      ctx.fillStyle = hist ? PALETTE.goldHandle : 'rgba(255,255,255,0.25)';
      ctx.fillText(hist ? String(hist.gold) : '·', cx + 19, 54);
    }

    // Small R/G label beside grid
    ctx.font = `700 9px ${FONT_UI}`;
    ctx.textAlign = 'right';
    ctx.fillStyle = PALETTE.crimsonHandle;
    ctx.fillText('R', tableX - 5, 41);
    ctx.fillStyle = PALETTE.goldHandle;
    ctx.fillText('G', tableX - 5, 54);

    // Right: Gold (AI) score, pips, hammer, badge
    const goldActive = state.turn === TEAM_GOLD && state.phase !== PHASE_END && state.phase !== PHASE_OVER;
    if (goldActive) {
      ctx.fillStyle = 'rgba(196, 141, 31, 0.24)';
      roundRectPath(ctx, 774, 18, 360, 46, 8);
      ctx.fill();
      ctx.strokeStyle = 'rgba(240, 199, 102, 0.72)';
      ctx.lineWidth = 1.2;
      ctx.stroke();
    }
    ctx.fillStyle = 'rgba(166, 118, 22, 0.62)';
    roundRectPath(ctx, 782, 22, 52, 38, 7);
    ctx.fill();
    ctx.fillStyle = '#fff5d4';
    ctx.textAlign = 'center';
    ctx.font = `700 24px ${FONT_DISPLAY}`;
    ctx.fillText(String(state.scores[TEAM_GOLD]), 808, 42);

    ctx.textAlign = 'right';
    ctx.fillStyle = PALETTE.textLight;
    ctx.font = `700 15px ${FONT_UI}`;
    ctx.fillStyle = opts.opponent?.color || PALETTE.textLight;
    ctx.fillText(opts.opponent ? opts.opponent.name : 'GOLD  (AI)', 1084, 32);

    for (let i = 0; i < MATCH.stonesPerTeam; i += 1) {
      const lit = i < state.stonesLeft[TEAM_GOLD];
      ctx.fillStyle = lit ? PALETTE.goldHandle : 'rgba(255, 255, 255, 0.14)';
      ctx.beginPath();
      ctx.arc(1078 - i * 13, 50, 4.2, 0, Math.PI * 2);
      ctx.fill();
    }
    if (state.hammer === TEAM_GOLD) {
      drawHammerIcon(956, 34, 16, PALETTE.brassLight);
      ctx.textAlign = 'right';
      ctx.fillStyle = PALETTE.brassLight;
      ctx.font = `700 10px ${FONT_UI}`;
      ctx.fillText('HAMMER', 944, 34);
    }

    ctx.fillStyle = PALETTE.goldTopHi;
    ctx.beginPath();
    ctx.arc(1108, 41, 13, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = PALETTE.goldHandle;
    ctx.lineWidth = 2;
    ctx.stroke();

    // Mute (M) & Pause (P) icon buttons on top right
    drawIconButton(VIEW.width - 110, 20, 42, 42, 'mute', muted, hoverId === 'mute');
    drawIconButton(VIEW.width - 60, 20, 42, 42, 'pause', false, hoverId === 'pause');
    drawButton({ x: 1120, y: 76, w: 92, h: 28, label: 'HELP (H)' }, hoverId === 'help', false);

    // Transient status / event banner below HUD
    if (state.noticeTimer > 0 && state.noticeText) {
      const alpha = Math.min(1, state.noticeTimer * 2.2);
      ctx.save();
      ctx.globalAlpha = alpha;
      const bgCol = state.noticeKind === 'good'
        ? 'rgba(24, 62, 40, 0.90)'
        : state.noticeKind === 'warn'
          ? 'rgba(98, 32, 26, 0.92)'
          : 'rgba(28, 21, 17, 0.88)';
      const borderCol = state.noticeKind === 'good'
        ? PALETTE.textGood
        : state.noticeKind === 'warn'
          ? PALETTE.textBad
          : PALETTE.panelBorder;
      ctx.font = `700 14px ${FONT_UI}`;
      const tw = ctx.measureText(state.noticeText).width;
      const bw = Math.max(240, tw + 44);
      roundRectPath(ctx, VIEW.width / 2 - bw / 2, 82, bw, 32, 16);
      ctx.fillStyle = bgCol;
      ctx.fill();
      ctx.strokeStyle = borderCol;
      ctx.lineWidth = 1.2;
      ctx.stroke();
      ctx.fillStyle = PALETTE.textLight;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(state.noticeText, VIEW.width / 2, 98.5);
      ctx.restore();
    }

    // Bottom Control Dock (hidden during End/Over summary screens)
    if (state.phase === PHASE_AIM || state.phase === PHASE_SLIDE || state.phase === PHASE_SETTLE) {
      drawBottomDock(state, hoverId);
    }

    ctx.restore();
  }

  function drawIconButton(x, y, w, h, kind, muted, hovered) {
    ctx.save();
    ctx.fillStyle = hovered ? 'rgba(64, 46, 33, 0.95)' : PALETTE.hudBg;
    roundRectPath(ctx, x, y, w, h, 10);
    ctx.fill();
    ctx.strokeStyle = hovered ? PALETTE.brassLight : PALETTE.panelBorder;
    ctx.lineWidth = 1.3;
    ctx.stroke();

    const cx = x + w * 0.5;
    const cy = y + h * 0.5;
    ctx.strokeStyle = PALETTE.textLight;
    ctx.fillStyle = PALETTE.textLight;
    ctx.lineWidth = 2;
    if (kind === 'pause') {
      ctx.fillRect(cx - 6, cy - 8, 4.2, 16);
      ctx.fillRect(cx + 2, cy - 8, 4.2, 16);
    } else {
      // Speaker icon
      ctx.beginPath();
      ctx.moveTo(cx - 8, cy - 4);
      ctx.lineTo(cx - 4, cy - 4);
      ctx.lineTo(cx + 1, cy - 9);
      ctx.lineTo(cx + 1, cy + 9);
      ctx.lineTo(cx - 4, cy + 4);
      ctx.lineTo(cx - 8, cy + 4);
      ctx.closePath();
      ctx.fill();
      if (muted) {
        ctx.strokeStyle = PALETTE.textBad;
        ctx.lineWidth = 2.2;
        ctx.beginPath();
        ctx.moveTo(cx + 5, cy - 5);
        ctx.lineTo(cx + 11, cy + 5);
        ctx.moveTo(cx + 11, cy - 5);
        ctx.lineTo(cx + 5, cy + 5);
        ctx.stroke();
      } else {
        ctx.strokeStyle = PALETTE.brassLight;
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.arc(cx + 2, cy, 5.5, -0.7, 0.7);
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(cx + 2, cy, 9.5, -0.65, 0.65);
        ctx.stroke();
      }
    }
    ctx.restore();
  }

  function drawBottomDock(state, hoverId) {
    ctx.save();
    ctx.fillStyle = PALETTE.hudBg;
    roundRectPath(ctx, 16, VIEW.height - 80, VIEW.width - 32, 66, 12);
    ctx.fill();
    ctx.strokeStyle = PALETTE.panelBorder;
    ctx.lineWidth = 1.3;
    ctx.stroke();

    // Left: Curl Direction Buttons (CCW / CW)
    const isPlayerAim = state.phase === PHASE_AIM && state.turn === TEAM_CRIMSON;
    const ccwActive = state.aimSpin < 0;
    const cwActive = state.aimSpin > 0;

    drawCurlButton(26, VIEW.height - 68, 124, 46, '↺ CCW', 'A / ←  Left', ccwActive, hoverId === 'curlLeft', isPlayerAim);
    drawCurlButton(158, VIEW.height - 68, 124, 46, '↻ CW', 'D / →  Right', cwActive, hoverId === 'curlRight', isPlayerAim);

    // Center: Power Meter OR Live Sweep Meter
    const barX = 312;
    const barY = VIEW.height - 54;
    const barW = 636;
    const barH = 22;

    if (state.phase === PHASE_SLIDE) {
      // Sweep Gauge
      ctx.fillStyle = PALETTE.textLight;
      ctx.font = `700 12px ${FONT_UI}`;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(
        state.turn === TEAM_CRIMSON
          ? 'SWEEP!  Hold Mouse · Tap S · Move Mouse Side-to-Side'
          : 'AI STONE SLIDING  ·  Gold Team Sweeping',
        barX,
        barY - 11
      );
      ctx.fillStyle = '#89d4ff';
      ctx.textAlign = 'right';
      ctx.font = `700 12px ${FONT_MONO}`;
      ctx.fillText(`${Math.round(state.sweepAmount * 100)}%`, barX + barW, barY - 11);

      ctx.fillStyle = 'rgba(0, 0, 0, 0.45)';
      roundRectPath(ctx, barX, barY, barW, barH, 11);
      ctx.fill();
      if (state.sweepAmount > 0.01) {
        const fillW = Math.max(10, barW * state.sweepAmount);
        const sg = ctx.createLinearGradient(barX, 0, barX + barW, 0);
        sg.addColorStop(0, '#3699cc');
        sg.addColorStop(0.6, '#7ce0ff');
        sg.addColorStop(1, '#ffffff');
        ctx.fillStyle = sg;
        roundRectPath(ctx, barX, barY, fillW, barH, 11);
        ctx.fill();
      }
      ctx.strokeStyle = PALETTE.brass;
      ctx.lineWidth = 1.2;
      roundRectPath(ctx, barX, barY, barW, barH, 11);
      ctx.stroke();
    } else {
      // Power Meter with labeled curling weight zones
      ctx.fillStyle = state.turn === TEAM_CRIMSON ? PALETTE.textLight : PALETTE.brassLight;
      ctx.font = `700 12px ${FONT_UI}`;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(
        state.turn === TEAM_CRIMSON
          ? (state.charging ? 'RELEASE TO DELIVER!' : 'POWER  ·  Hold Space or Mouse to Charge & Release')
          : 'GOLD (AI) PREPARING SHOT...',
        barX,
        barY - 11
      );
      ctx.fillStyle = PALETTE.brassLight;
      ctx.textAlign = 'right';
      ctx.font = `700 12px ${FONT_MONO}`;
      ctx.fillText(`${Math.round(state.power * 100)}%`, barX + barW, barY - 11);

      ctx.fillStyle = 'rgba(0, 0, 0, 0.48)';
      roundRectPath(ctx, barX, barY, barW, barH, 11);
      ctx.fill();

      // Subtle ideal draw sweet-spot zone band
      const drawStart = barX + barW * 0.41;
      const drawW = barW * 0.14;
      ctx.fillStyle = 'rgba(107, 211, 143, 0.22)';
      ctx.fillRect(drawStart, barY + 1, drawW, barH - 2);

      // Filled power bar
      const fillW = Math.max(12, barW * state.power);
      const pg = ctx.createLinearGradient(barX, 0, barX + barW, 0);
      pg.addColorStop(0, '#5a99c6');
      pg.addColorStop(0.45, '#5cc987');
      pg.addColorStop(0.68, '#e8b94d');
      pg.addColorStop(1, '#d94545');
      ctx.fillStyle = pg;
      roundRectPath(ctx, barX, barY, fillW, barH, 11);
      ctx.fill();

      // Zone tick lines & labels
      ctx.font = `700 9.5px ${FONT_UI}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';
      for (const z of POWER_ZONES) {
        const zx = barX + barW * z.at;
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.55)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(zx, barY);
        ctx.lineTo(zx, barY + barH);
        ctx.stroke();
        ctx.fillStyle = z.label === 'DRAW' ? PALETTE.textGood : PALETTE.textMuted;
        ctx.fillText(z.label, zx, barY + barH + 4);
      }

      // Crisp needle marker
      const nx = barX + barW * state.power;
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.moveTo(nx, barY - 3);
      ctx.lineTo(nx + 5, barY + 3);
      ctx.lineTo(nx + 5, barY + barH - 2);
      ctx.lineTo(nx, barY + barH + 3);
      ctx.lineTo(nx - 5, barY + barH - 2);
      ctx.lineTo(nx - 5, barY + 3);
      ctx.closePath();
      ctx.fill();

      ctx.strokeStyle = PALETTE.brass;
      ctx.lineWidth = 1.2;
      roundRectPath(ctx, barX, barY, barW, barH, 11);
      ctx.stroke();
    }

    // Right: Concise shortcut reference
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = PALETTE.textMuted;
    ctx.font = `600 11px ${FONT_UI}`;
    ctx.fillText('Mouse / Q·E: Aim   ·   A·D / ←·→: Curl', VIEW.width - 34, VIEW.height - 56);
    ctx.fillText('Space: Throw   ·   S: Sweep   ·   P: Pause   ·   M: Mute', VIEW.width - 34, VIEW.height - 36);

    ctx.restore();
  }

  function drawCurlButton(x, y, w, h, title, sub, active, hovered, enabled) {
    ctx.save();
    ctx.globalAlpha = enabled ? 1 : 0.6;
    ctx.fillStyle = active
      ? 'rgba(180, 42, 58, 0.44)'
      : hovered
        ? 'rgba(72, 52, 38, 0.88)'
        : 'rgba(255, 255, 255, 0.06)';
    roundRectPath(ctx, x, y, w, h, 8);
    ctx.fill();
    ctx.strokeStyle = active ? PALETTE.brassLight : hovered ? PALETTE.brass : 'rgba(212, 168, 79, 0.32)';
    ctx.lineWidth = active ? 1.8 : 1;
    ctx.stroke();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = active ? '#ffffff' : PALETTE.textLight;
    ctx.font = `700 13.5px ${FONT_UI}`;
    ctx.fillText(title, x + w * 0.5, y + 17);
    ctx.fillStyle = active ? PALETTE.brassLight : PALETTE.textMuted;
    ctx.font = `600 9.5px ${FONT_UI}`;
    ctx.fillText(sub, x + w * 0.5, y + 34);
    ctx.restore();
  }

  function drawButton(btn, hovered, primary = true) {
    ctx.save();
    const grad = ctx.createLinearGradient(btn.x, btn.y, btn.x, btn.y + btn.h);
    if (primary) {
      grad.addColorStop(0, hovered ? '#e8bd63' : '#d8aa4c');
      grad.addColorStop(1, hovered ? '#b88224' : '#9c6e1b');
    } else {
      grad.addColorStop(0, hovered ? 'rgba(84, 62, 46, 0.95)' : 'rgba(54, 40, 31, 0.92)');
      grad.addColorStop(1, hovered ? 'rgba(58, 42, 30, 0.95)' : 'rgba(34, 24, 19, 0.92)');
    }
    ctx.fillStyle = grad;
    roundRectPath(ctx, btn.x, btn.y, btn.w, btn.h, 10);
    ctx.fill();
    ctx.strokeStyle = primary ? '#fff0bd' : PALETTE.panelBorder;
    ctx.lineWidth = primary ? 1.8 : 1.2;
    ctx.stroke();

    ctx.fillStyle = primary ? '#1f150c' : PALETTE.textLight;
    ctx.font = `700 17px ${FONT_UI}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(btn.label, btn.x + btn.w * 0.5, btn.y + btn.h * 0.5 + 0.5);
    ctx.restore();
  }

  function drawTitlePanel(hoverId, opts = {}) {
    ctx.save();
    // Subtle dark scrim behind panel only so gleaming curling sheet shows cleanly around it
    ctx.fillStyle = 'rgba(12, 8, 6, 0.32)';
    ctx.fillRect(0, 0, VIEW.width, VIEW.height);

    const pw = 660;
    const ph = 452;
    const px = (VIEW.width - pw) * 0.5;
    const py = 148;

    ctx.fillStyle = 'rgba(20, 14, 11, 0.91)';
    roundRectPath(ctx, px, py, pw, ph, 18);
    ctx.fill();
    ctx.strokeStyle = PALETTE.brass;
    ctx.lineWidth = 2.4;
    ctx.stroke();
    ctx.strokeStyle = 'rgba(240, 206, 127, 0.30)';
    ctx.lineWidth = 1;
    roundRectPath(ctx, px + 8, py + 8, pw - 16, ph - 16, 13);
    ctx.stroke();

    // Decorative mini crimson & gold stones flanking the crest header
    ctx.save();
    ctx.drawImage(redSprite, px + 68, py + 44, 62, 62);
    ctx.drawImage(goldSprite, px + pw - 130, py + 44, 62, 62);
    ctx.restore();

    ctx.textAlign = 'center';
    ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = PALETTE.brassLight;
    ctx.font = `700 12px ${FONT_UI}`;
    ctx.fillText('EST. 1894  ·  4 ENDS  ·  8 STONES PER TEAM', VIEW.width * 0.5, py + 52);

    ctx.fillStyle = PALETTE.textLight;
    ctx.font = `700 50px ${FONT_DISPLAY}`;
    ctx.fillText('Granite & Gold', VIEW.width * 0.5, py + 104);

    ctx.fillStyle = PALETTE.brass;
    ctx.font = `600 18px ${FONT_DISPLAY}`;
    ctx.fillText('—  C U R L I N G   C L U B  —', VIEW.width * 0.5, py + 134);

    // Compact controls card inside panel
    ctx.fillStyle = 'rgba(255, 255, 255, 0.05)';
    roundRectPath(ctx, px + 46, py + 162, pw - 92, 132, 10);
    ctx.fill();
    ctx.strokeStyle = 'rgba(212, 168, 79, 0.25)';
    ctx.lineWidth = 1;
    ctx.stroke();

    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    const rows = [
      ['AIM & CURL', 'Move mouse (or Q / E) to aim  ·  A / D or ← / → for CCW / CW curl'],
      ['DELIVER', 'Hold Space or Left Mouse to charge power bar, release to throw'],
      ['SWEEP', 'Hold Mouse, tap S, or swipe side-to-side to carry farther & straighter'],
      ['RULES', 'Closest team to the button scores each counting stone · P Pause · M Mute'],
    ];
    for (let i = 0; i < rows.length; i += 1) {
      const ry = py + 186 + i * 28;
      ctx.fillStyle = PALETTE.brassLight;
      ctx.font = `700 11.5px ${FONT_UI}`;
      ctx.fillText(rows[i][0], px + 68, ry);
      ctx.fillStyle = PALETTE.textLight;
      ctx.font = `400 12.5px ${FONT_UI}`;
      ctx.fillText(rows[i][1], px + 164, ry);
    }

    // Three clear modes keep the existing quick match one click away.
    drawButton({ x: 334, y: 472, w: 184, h: 54, label: 'QUICK MATCH' }, hoverId === 'start', true);
    const resumeCup = opts.tournament && ['active', 'advance'].includes(opts.tournament.status);
    drawButton({ x: 548, y: 472, w: 184, h: 54, label: resumeCup ? 'RESUME CUP' : 'TOURNAMENT' }, hoverId === 'tournament', false);
    drawButton({ x: 762, y: 472, w: 184, h: 54, label: 'CLUB RECORDS' }, hoverId === 'records', false);
    drawButton({ x: 1070, y: 523, w: 116, h: 32, label: 'HELP  (H)' }, hoverId === 'help', false);

    ctx.textAlign = 'center';
    ctx.fillStyle = PALETTE.textMuted;
    ctx.font = `500 12px ${FONT_UI}`;
    ctx.fillText('4-end quick match · 3-round club championship · Records: L · Help: H', VIEW.width * 0.5, py + ph - 18);
    if (opts.tutorialOpen) drawTutorialOverlay(opts.tutorialStep, hoverId, SCREEN_TITLE);

    ctx.restore();
  }

  function drawRecordsPanel(records, hoverId) {
    const r = records || {};
    ctx.save();
    ctx.fillStyle = 'rgba(10, 7, 6, 0.60)';
    ctx.fillRect(0, 0, VIEW.width, VIEW.height);
    const px = 362;
    const py = 120;
    const pw = 556;
    const ph = 492;
    ctx.fillStyle = PALETTE.panelBg;
    roundRectPath(ctx, px, py, pw, ph, 18);
    ctx.fill();
    ctx.strokeStyle = PALETTE.brass;
    ctx.lineWidth = 2.2;
    ctx.stroke();
    ctx.textAlign = 'center';
    ctx.fillStyle = PALETTE.brassLight;
    ctx.font = `700 13px ${FONT_UI}`;
    ctx.fillText('GRANITE & GOLD · CLUB ARCHIVE', VIEW.width / 2, py + 40);
    ctx.fillStyle = PALETTE.textLight;
    ctx.font = `700 38px ${FONT_DISPLAY}`;
    ctx.fillText('Club Records', VIEW.width / 2, py + 90);
    const rows = [
      ['Matches won', r.matchesWon || 0],
      ['Matches lost', r.matchesLost || 0],
      ['Ends won', r.endsWon || 0],
      ['Points scored', r.totalPoints || 0],
      ['Best end score', r.bestEndScore || 0],
      ['Takeouts made', r.takeoutsMade || 0],
      ['Tournament titles', r.tournamentTitles || 0],
      ['Best tournament round', ['—', 'Quarterfinal', 'Semifinal', 'Final'][r.bestTournamentRound || 0] || 'Final'],
    ];
    for (let i = 0; i < rows.length; i += 1) {
      const y = py + 133 + i * 38;
      ctx.fillStyle = i % 2 ? 'rgba(255,255,255,0.035)' : 'rgba(212,168,79,0.075)';
      roundRectPath(ctx, px + 54, y - 15, pw - 108, 30, 6);
      ctx.fill();
      ctx.textAlign = 'left';
      ctx.fillStyle = PALETTE.textMuted;
      ctx.font = `600 14px ${FONT_UI}`;
      ctx.fillText(rows[i][0], px + 76, y + 1);
      ctx.textAlign = 'right';
      ctx.fillStyle = PALETTE.textLight;
      ctx.font = `700 14px ${FONT_UI}`;
      ctx.fillText(String(rows[i][1]), px + pw - 76, y + 1);
    }
    drawButton({ x: VIEW.width / 2 - 140, y: 574, w: 280, h: 48, label: 'BACK TO CLUBHOUSE' }, hoverId === 'title', true);
    ctx.restore();
  }

  function drawBracketPanel(opts, hoverId) {
    const tournament = opts.tournament || { round: 0, status: 'active', wins: 0 };
    const names = opts.opponents || [];
    ctx.save();
    ctx.fillStyle = 'rgba(10, 7, 6, 0.62)';
    ctx.fillRect(0, 0, VIEW.width, VIEW.height);
    const px = 310;
    const py = 116;
    const pw = 660;
    const ph = 520;
    ctx.fillStyle = PALETTE.panelBg;
    roundRectPath(ctx, px, py, pw, ph, 18);
    ctx.fill();
    ctx.strokeStyle = PALETTE.brass;
    ctx.lineWidth = 2.2;
    ctx.stroke();
    const title = tournament.status === 'champion' ? 'Club Champion!' : tournament.status === 'eliminated' ? 'Tournament Over' : 'Club Championship';
    ctx.textAlign = 'center';
    ctx.fillStyle = tournament.status === 'champion' ? PALETTE.brassLight : PALETTE.textLight;
    ctx.font = `700 38px ${FONT_DISPLAY}`;
    ctx.fillText(title, VIEW.width / 2, py + 60);
    const rounds = ['Quarterfinal', 'Semifinal', 'Final'];
    const rows = names.slice(0, 3).map((opponent, i) => {
      let result = 'LOCKED';
      if (tournament.status === 'champion' || i < tournament.round) result = 'WON';
      else if (tournament.status === 'eliminated' && i === tournament.round) result = 'LOST';
      else if (tournament.status === 'advance' && i === tournament.round) result = 'WON';
      else if (tournament.status === 'advance' && i === tournament.round + 1) result = 'UP NEXT';
      else if (tournament.status === 'active' && i === tournament.round) result = 'UP NEXT';
      return { y: py + 145 + i * 90, name: opponent.name, result };
    });
    for (let i = 0; i < rows.length; i += 1) {
      const row = rows[i];
      const active = tournament.round === i && tournament.status !== 'champion' && tournament.status !== 'eliminated';
      ctx.fillStyle = active ? 'rgba(212,168,79,0.18)' : 'rgba(255,255,255,0.045)';
      roundRectPath(ctx, px + 82, row.y - 28, pw - 164, 64, 10);
      ctx.fill();
      ctx.strokeStyle = active ? PALETTE.brass : 'rgba(255,255,255,0.10)';
      ctx.lineWidth = active ? 1.5 : 1;
      ctx.stroke();
      ctx.textAlign = 'left';
      ctx.fillStyle = PALETTE.brassLight;
      ctx.font = `700 11px ${FONT_UI}`;
      ctx.fillText(`ROUND ${i + 1} · ${rounds[i].toUpperCase()}`, px + 104, row.y - 7);
      ctx.fillStyle = PALETTE.textLight;
      ctx.font = `600 16px ${FONT_UI}`;
      ctx.fillText(row.name, px + 104, row.y + 16);
      ctx.textAlign = 'right';
      ctx.fillStyle = row.result === 'WON' ? PALETTE.textGood : row.result === 'LOST' ? PALETTE.textBad : PALETTE.textMuted;
      ctx.font = `700 11px ${FONT_UI}`;
      ctx.fillText(row.result, px + pw - 104, row.y + 6);
    }
    const message = tournament.status === 'champion'
      ? 'Three wins. The championship trophy is yours.'
      : tournament.status === 'eliminated'
        ? 'A tough draw ends this championship run. Your best round is saved.'
        : tournament.status === 'advance'
          ? 'Round complete — you earned a place in the next match.'
          : `Next up: ${rounds[tournament.round] || 'Quarterfinal'} · four ends against a stronger club rival.`;
    ctx.textAlign = 'center';
    ctx.fillStyle = PALETTE.textMuted;
    ctx.font = `500 13px ${FONT_UI}`;
    ctx.fillText(message, VIEW.width / 2, py + 408);
    if (tournament.status === 'advance') {
      drawButton({ x: VIEW.width / 2 - 150, y: 526, w: 300, h: 52, label: 'CONTINUE TO NEXT ROUND' }, hoverId === 'tournamentContinue', true);
    }
    drawButton({ x: VIEW.width / 2 - 150, y: 588, w: 300, h: 42, label: 'BACK TO CLUBHOUSE' }, hoverId === 'title', false);
    ctx.restore();
  }

  function drawSnow(time) {
    ctx.save();
    for (const flake of snow) {
      const y = (flake.y + time * flake.speed) % VIEW.height;
      const x = flake.x + Math.sin(time * 0.34 + flake.phase) * 13;
      const sparkle = (Math.sin(time * 2.2 + flake.phase) + 1) * 0.5;
      ctx.globalAlpha = 0.22 + sparkle * 0.42;
      ctx.fillStyle = '#dff6ff';
      ctx.beginPath();
      ctx.arc(x, y, flake.size * (0.75 + sparkle * 0.3), 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  function drawTutorialOverlay(stepIndex, hoverId, screen) {
    const steps = [
      { title: '1 / 5 · AIM', text: 'Move the mouse over the sheet. Q / W or ↑ and E make fine adjustments.', rect: [390, 105, 480, 485] },
      { title: '2 / 5 · CURL', text: 'Choose CCW to curl left or CW to curl right before delivery.', rect: [20, 640, 270, 66] },
      { title: '3 / 5 · POWER', text: 'Hold Space or the mouse, then release in a power zone: Draw, Guard, Hit.', rect: [300, 625, 660, 82] },
      { title: '4 / 5 · SWEEP', text: 'While your stone slides, hold the mouse, tap S, or swipe side-to-side.', rect: [300, 625, 660, 82] },
      {
        title: '5 / 5 · SCORING',
        text: 'The closest stone in the house scores; each additional closer stone adds a point.',
        rect: screen === SCREEN_TITLE ? [356, 310, 568, 122] : [16, 12, 1128, 58],
      },
    ];
    const step = steps[Math.max(0, Math.min(steps.length - 1, stepIndex))];
    ctx.save();
    ctx.fillStyle = 'rgba(7, 11, 16, 0.62)';
    ctx.fillRect(0, 0, VIEW.width, VIEW.height);
    ctx.strokeStyle = '#ffe08a';
    ctx.lineWidth = 3;
    ctx.shadowColor = '#ffe08a';
    ctx.shadowBlur = 16;
    roundRectPath(ctx, step.rect[0], step.rect[1], step.rect[2], step.rect[3], 12);
    ctx.stroke();
    ctx.shadowBlur = 0;
    const px = 382;
    const py = 246;
    const pw = 516;
    const ph = 214;
    ctx.fillStyle = PALETTE.panelBg;
    roundRectPath(ctx, px, py, pw, ph, 16);
    ctx.fill();
    ctx.strokeStyle = PALETTE.brass;
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.textAlign = 'center';
    ctx.fillStyle = PALETTE.brassLight;
    ctx.font = `700 14px ${FONT_UI}`;
    ctx.fillText('CURLING QUICK LESSON', VIEW.width / 2, py + 36);
    ctx.fillStyle = PALETTE.textLight;
    ctx.font = `700 30px ${FONT_DISPLAY}`;
    ctx.fillText(step.title, VIEW.width / 2, py + 82);
    ctx.fillStyle = PALETTE.textMuted;
    ctx.font = `500 14px ${FONT_UI}`;
    ctx.fillText(step.text, VIEW.width / 2, py + 120, pw - 58);
    drawButton({ x: 514, y: 526, w: 148, h: 42, label: 'SKIP' }, hoverId === 'tutorialSkip', false);
    drawButton({ x: 686, y: 526, w: 148, h: 42, label: stepIndex >= 4 ? 'GOT IT' : 'NEXT' }, hoverId === 'tutorialNext', true);
    ctx.restore();
  }

  function drawPausedPanel(muted, hoverId) {
    ctx.save();
    ctx.fillStyle = 'rgba(10, 7, 6, 0.55)';
    ctx.fillRect(0, 0, VIEW.width, VIEW.height);

    const pw = 380;
    const ph = 300;
    const px = (VIEW.width - pw) * 0.5;
    const py = 216;
    ctx.fillStyle = PALETTE.panelBg;
    roundRectPath(ctx, px, py, pw, ph, 16);
    ctx.fill();
    ctx.strokeStyle = PALETTE.brass;
    ctx.lineWidth = 2;
    ctx.stroke();

    ctx.textAlign = 'center';
    ctx.fillStyle = PALETTE.textLight;
    ctx.font = `700 38px ${FONT_DISPLAY}`;
    ctx.fillText('Paused', VIEW.width * 0.5, py + 66);

    drawButton({ x: VIEW.width / 2 - 130, y: 318, w: 260, h: 48, label: 'RESUME  (P)' }, hoverId === 'resume', true);
    drawButton({ x: VIEW.width / 2 - 130, y: 378, w: 260, h: 46, label: 'RESTART MATCH  (R)' }, hoverId === 'restart', false);
    drawButton({ x: VIEW.width / 2 - 130, y: 436, w: 260, h: 44, label: muted ? 'SOUND: OFF  (M)' : 'SOUND: ON  (M)' }, hoverId === 'mute', false);

    ctx.restore();
  }

  /** Offset left-hand card for end-of-end scoring so the packed house & measurement lines remain completely visible! */
  function drawEndPanel(state, hoverId) {
    const res = state.lastEndResult;
    if (!res) return;
    ctx.save();

    const px = 28;
    const py = 128;
    const pw = 282;
    const ph = 460;

    ctx.fillStyle = 'rgba(20, 14, 11, 0.92)';
    roundRectPath(ctx, px, py, pw, ph, 15);
    ctx.fill();
    ctx.strokeStyle = PALETTE.brass;
    ctx.lineWidth = 2;
    ctx.stroke();

    ctx.textAlign = 'center';
    ctx.fillStyle = PALETTE.brassLight;
    ctx.font = `700 11.5px ${FONT_UI}`;
    ctx.fillText(`END ${state.end} OF ${state.totalEnds}  ·  COMPLETE`, px + pw * 0.5, py + 32);

    if (res.team === -1) {
      ctx.fillStyle = PALETTE.textLight;
      ctx.font = `700 28px ${FONT_DISPLAY}`;
      ctx.fillText('Blank End', px + pw * 0.5, py + 72);
      ctx.fillStyle = PALETTE.textMuted;
      ctx.font = `500 13px ${FONT_UI}`;
      ctx.fillText('No stones in the house — 0 pts', px + pw * 0.5, py + 100);
    } else {
      const col = res.team === TEAM_CRIMSON ? PALETTE.crimsonHandle : PALETTE.goldHandle;
      ctx.fillStyle = col;
      ctx.font = `700 30px ${FONT_DISPLAY}`;
      ctx.fillText(`${TEAM_NAMES[res.team]} Scores!`, px + pw * 0.5, py + 72);
      ctx.fillStyle = '#ffffff';
      ctx.font = `700 22px ${FONT_UI}`;
      ctx.fillText(`+${res.points} ${res.points === 1 ? 'Point' : 'Points'}`, px + pw * 0.5, py + 102);
    }

    // Score snapshot
    ctx.fillStyle = 'rgba(255,255,255,0.06)';
    roundRectPath(ctx, px + 20, py + 124, pw - 40, 56, 8);
    ctx.fill();
    ctx.font = `700 12px ${FONT_UI}`;
    ctx.fillStyle = PALETTE.crimsonHandle;
    ctx.fillText('CRIMSON', px + 80, py + 144);
    ctx.fillStyle = PALETTE.goldHandle;
    ctx.fillText('GOLD', px + pw - 80, py + 144);
    ctx.font = `700 24px ${FONT_DISPLAY}`;
    ctx.fillStyle = '#fff';
    ctx.fillText(String(state.scores[TEAM_CRIMSON]), px + 80, py + 168);
    ctx.fillText(String(state.scores[TEAM_GOLD]), px + pw - 80, py + 168);

    // Closest stones list
    ctx.textAlign = 'left';
    ctx.fillStyle = PALETTE.brassLight;
    ctx.font = `700 10.5px ${FONT_UI}`;
    ctx.fillText('CLOSEST STONES IN HOUSE', px + 24, py + 206);

    const maxRows = Math.min(5, res.ranked.length);
    for (let i = 0; i < maxRows; i += 1) {
      const st = res.ranked[i];
      const ry = py + 230 + i * 24;
      const counts = i < res.points && res.team !== -1;
      ctx.fillStyle = counts ? 'rgba(212, 168, 79, 0.16)' : 'rgba(255, 255, 255, 0.03)';
      roundRectPath(ctx, px + 20, ry - 10, pw - 40, 21, 5);
      ctx.fill();
      ctx.fillStyle = st.team === TEAM_CRIMSON ? PALETTE.crimsonHandle : PALETTE.goldHandle;
      ctx.beginPath();
      ctx.arc(px + 33, ry, 5, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = counts ? '#fff' : PALETTE.textMuted;
      ctx.font = `600 11.5px ${FONT_UI}`;
      ctx.fillText(`${i + 1}. ${TEAM_NAMES[st.team]}${counts ? '  ★' : ''}`, px + 46, ry + 4);
      ctx.textAlign = 'right';
      ctx.font = `600 11px ${FONT_MONO}`;
      ctx.fillText(formatFeetInches(st.dist), px + pw - 28, ry + 4);
      ctx.textAlign = 'left';
    }

    if (res.ranked.length === 0) {
      ctx.fillStyle = PALETTE.textMuted;
      ctx.font = `500 12px ${FONT_UI}`;
      ctx.fillText('House empty.', px + 24, py + 234);
    }

    ctx.textAlign = 'center';
    ctx.fillStyle = PALETTE.textMuted;
    ctx.font = `600 11.5px ${FONT_UI}`;
    ctx.fillText(`Next Hammer: ${TEAM_NAMES[res.nextHammer]}`, px + pw * 0.5, py + 368);

    drawButton({ x: 56, y: 516, w: 224, h: 50, label: 'NEXT END  (SPACE)' }, hoverId === 'nextEnd', true);
    ctx.restore();
  }

  function drawMatchOverPanel(state, hoverId, opts = {}) {
    ctx.save();
    ctx.fillStyle = 'rgba(10, 7, 6, 0.52)';
    ctx.fillRect(0, 0, VIEW.width, VIEW.height);

    const pw = 560;
    const ph = 420;
    const px = (VIEW.width - pw) * 0.5;
    const py = 162;

    ctx.fillStyle = 'rgba(22, 16, 12, 0.94)';
    roundRectPath(ctx, px, py, pw, ph, 18);
    ctx.fill();
    ctx.strokeStyle = PALETTE.brass;
    ctx.lineWidth = 2.4;
    ctx.stroke();

    const rScore = state.scores[TEAM_CRIMSON];
    const gScore = state.scores[TEAM_GOLD];
    const winner = rScore > gScore ? 'Crimson Wins!' : gScore > rScore ? 'Gold Wins!' : 'Match Tied!';
    const winnerColor = rScore > gScore ? PALETTE.crimsonHandle : gScore > rScore ? PALETTE.goldHandle : PALETTE.brassLight;

    ctx.textAlign = 'center';
    ctx.fillStyle = PALETTE.brassLight;
    ctx.font = `700 12px ${FONT_UI}`;
    const tournamentResult = opts.mode === 'tournament'
      ? (opts.tournament?.status === 'champion' ? 'CHAMPIONSHIP FINAL · TROPHY WON'
        : opts.tournament?.status === 'eliminated' ? `${opts.opponent?.title || 'TOURNAMENT'} · ELIMINATED`
          : `${opts.opponent?.title || 'TOURNAMENT'} · ROUND WON`)
      : 'FINAL RESULT  ·  4 ENDS COMPLETE';
    ctx.fillText(tournamentResult, VIEW.width * 0.5, py + 44);

    ctx.fillStyle = winnerColor;
    ctx.font = `700 44px ${FONT_DISPLAY}`;
    const resultTitle = opts.mode === 'tournament'
      ? (opts.tournament?.status === 'champion' ? 'Cup Champion!' : opts.tournament?.status === 'eliminated' ? 'Eliminated' : 'Round Won!')
      : winner;
    ctx.fillText(resultTitle, VIEW.width * 0.5, py + 96);

    ctx.fillStyle = '#ffffff';
    ctx.font = `700 28px ${FONT_DISPLAY}`;
    ctx.fillText(`${rScore}  —  ${gScore}`, VIEW.width * 0.5, py + 136);
    if (opts.tournament?.status === 'champion') {
      ctx.save();
      ctx.translate(px + 48, py + 96);
      ctx.fillStyle = PALETTE.brassLight;
      ctx.strokeStyle = PALETTE.brass;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(-20, -8);
      ctx.lineTo(-16, 11);
      ctx.quadraticCurveTo(0, 22, 16, 11);
      ctx.lineTo(20, -8);
      ctx.lineTo(11, -3);
      ctx.lineTo(0, -11);
      ctx.lineTo(-11, -3);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.fillRect(-3, 18, 6, 12);
      ctx.fillRect(-14, 30, 28, 4);
      ctx.restore();
    }

    // Full box score table
    const tx = px + 60;
    const ty = py + 166;
    const tw = pw - 120;
    ctx.fillStyle = 'rgba(255, 255, 255, 0.06)';
    roundRectPath(ctx, tx, ty, tw, 92, 10);
    ctx.fill();
    ctx.strokeStyle = 'rgba(212, 168, 79, 0.30)';
    ctx.lineWidth = 1;
    ctx.stroke();

    const cols = ['TEAM', 'E1', 'E2', 'E3', 'E4', 'TOT'];
    const colXs = [tx + 60, tx + 150, tx + 210, tx + 270, tx + 330, tx + 398];
    ctx.font = `700 11px ${FONT_MONO}`;
    ctx.fillStyle = PALETTE.brassLight;
    for (let i = 0; i < cols.length; i += 1) ctx.fillText(cols[i], colXs[i], ty + 24);

    const rows = [
      { label: 'CRIMSON', key: 'crimson', color: PALETTE.crimsonHandle, total: rScore },
      { label: 'GOLD', key: 'gold', color: PALETTE.goldHandle, total: gScore },
    ];
    for (let r = 0; r < rows.length; r += 1) {
      const ry = ty + 50 + r * 26;
      ctx.fillStyle = rows[r].color;
      ctx.font = `700 12.5px ${FONT_UI}`;
      ctx.fillText(rows[r].label, colXs[0], ry);
      ctx.font = `600 13px ${FONT_MONO}`;
      ctx.fillStyle = PALETTE.textLight;
      for (let e = 1; e <= MATCH.totalEnds; e += 1) {
        const h = state.endHistory.find((item) => item.end === e);
        ctx.fillText(h ? String(h[rows[r].key]) : '0', colXs[e], ry);
      }
      ctx.fillStyle = rows[r].color;
      ctx.font = `700 14px ${FONT_MONO}`;
      ctx.fillText(String(rows[r].total), colXs[5], ry);
    }

    // Match stats line
    ctx.fillStyle = PALETTE.textMuted;
    ctx.font = `500 12.5px ${FONT_UI}`;
    ctx.fillText(
      `Your Takeouts: ${state.matchStats.takeouts[TEAM_CRIMSON]}   ·   Button Draws: ${state.matchStats.buttonDraws[TEAM_CRIMSON]}   ·   AI Takeouts: ${state.matchStats.takeouts[TEAM_GOLD]}`,
      VIEW.width * 0.5,
      py + 294
    );

    drawButton({
      x: VIEW.width / 2 - 140,
      y: 506,
      w: 280,
      h: 54,
      label: opts.mode === 'tournament' ? 'TOURNAMENT BRACKET  (R)' : 'PLAY AGAIN  (R)',
    }, hoverId === 'restart', true);
    ctx.restore();
  }

  function draw(state, screen, opts = {}) {
    const muted = !!opts.muted;
    const hoverId = opts.hoverId ?? null;

    // Fill physical canvas edges seamlessly with dark club wood tone
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = PALETTE.floorDark;
    ctx.fillRect(0, 0, view.width, view.height);

    ctx.setTransform(view.scale, 0, 0, view.scale, view.x, view.y);
    drawClubSurround();
    // Camera transform for world curling sheet
    ctx.save();
    const shakeX = state.shakeTimer > 0 ? Math.sin(state.elapsed * 95) * state.shakeMag * (state.shakeTimer / 0.16) : 0;
    const shakeY = state.shakeTimer > 0 ? Math.cos(state.elapsed * 112) * state.shakeMag * (state.shakeTimer / 0.16) : 0;
    ctx.translate(VIEW.width * 0.5 + shakeX, VIEW.height * 0.5 + shakeY);
    ctx.scale(state.cam.zoom, state.cam.zoom);
    ctx.translate(-state.cam.x, -state.cam.y);

    drawSheet(state);
    drawAimPreview(state, screen);

    // Draw all active & fading stones, highlighting counting stones during end/match-over
    const scoringIds = new Set();
    if ((state.phase === PHASE_END || state.phase === PHASE_OVER) && state.lastEndResult) {
      for (const st of state.lastEndResult.scoringStones) scoringIds.add(st.id);
    }
    for (let i = 0; i < state.stones.length; i += 1) {
      const s = state.stones[i];
      if (!s.active) continue;
      const alpha = s.removing ? Math.max(0, s.removeTimer / STONE.removeFade) : 1;
      drawStone(s, scoringIds.has(s.id), alpha);
    }

    drawScoringHighlights(state);
    drawBroom(state);
    drawParticles(state);
    ctx.restore();
    if (screen === SCREEN_TITLE || screen === SCREEN_BRACKET || screen === SCREEN_RECORDS) drawSnow(opts.time || 0);

    // Overlays & HUD
    if (screen === SCREEN_TITLE) {
      drawTitlePanel(hoverId, opts);
      if (opts.fadeAlpha > 0) drawFade(opts.fadeAlpha);
      return;
    }
    if (screen === SCREEN_BRACKET) {
      drawBracketPanel(opts, hoverId);
      if (opts.fadeAlpha > 0) drawFade(opts.fadeAlpha);
      return;
    }
    if (screen === SCREEN_RECORDS) {
      drawRecordsPanel(opts.records, hoverId);
      if (opts.fadeAlpha > 0) drawFade(opts.fadeAlpha);
      return;
    }

    drawHud(state, muted, hoverId, opts);

    if (screen === SCREEN_PAUSED) {
      drawPausedPanel(muted, hoverId);
    } else if (state.phase === PHASE_END) {
      drawEndPanel(state, hoverId);
    } else if (state.phase === PHASE_OVER || screen === SCREEN_OVER) {
      drawMatchOverPanel(state, hoverId, opts);
    }
    if (opts.tutorialOpen) drawTutorialOverlay(opts.tutorialStep, hoverId, screen);
    if (opts.fadeAlpha > 0) drawFade(opts.fadeAlpha);
  }

  function drawFade(alpha) {
    ctx.save();
    ctx.fillStyle = `rgba(8, 7, 6, ${Math.max(0, Math.min(1, alpha))})`;
    ctx.fillRect(0, 0, VIEW.width, VIEW.height);
    ctx.restore();
  }

  resize();
  window.addEventListener('resize', resize);

  return {
    draw,
    resize,
    canvasToView,
    viewToWorld,
    getButtons,
    distanceToButton,
  };
}
