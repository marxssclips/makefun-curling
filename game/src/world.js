// Pure curling rules, physics simulation, collision engine, sweeping mechanics, scoring,
// and trajectory prediction. Zero DOM/Canvas dependencies so Node can verify everything directly.
import { MATCH, SHEET, STEP, STONE, TEAM_CRIMSON, TEAM_GOLD, TEAM_NAMES, powerToSpeed } from './config.js';

// Game phases inside a live match
export const PHASE_AIM = 'aim';         // Current team aiming / charging power
export const PHASE_SLIDE = 'slide';     // Stones are in motion (player may sweep own stone)
export const PHASE_SETTLE = 'settle';   // Brief pause after stones stop before next turn / end summary
export const PHASE_END = 'end';         // End-of-end scoring summary
export const PHASE_OVER = 'over';       // Full 4-end match finished

// Bit flags / event types emitted per step for audio and status announcements
export const EVT_RELEASE = 1;
export const EVT_COLLIDE = 2;
export const EVT_OUT = 4;
export const EVT_HOG = 8;
export const EVT_STOP = 16;
export const EVT_END_DONE = 32;
export const EVT_MATCH_DONE = 64;

const MAX_PARTICLES = 180;
const MAX_TRAIL = 140;

/** Distance from a stone center to the button pin at (teeX, 0). */
export function distanceToButton(x, y) {
  const dx = x - SHEET.teeX;
  const dy = y;
  return Math.hypot(dx, dy);
}

/** Whether a stone at (x, y) lies in or touching the 12-foot house rings. */
export function isInHouse(x, y) {
  return distanceToButton(x, y) <= SHEET.houseR12 + STONE.radius;
}

/**
 * Compute standard curling end scoring:
 * Only the team with the single stone closest to the button scores.
 * They earn 1 point for each of their in-house stones closer to the button
 * than the opponent's closest in-house stone.
 */
export function computeEndScore(stones) {
  const inHouse = [];
  for (let i = 0; i < stones.length; i += 1) {
    const s = stones[i];
    if (!s.active || s.removing) continue;
    const dist = distanceToButton(s.x, s.y);
    if (dist <= SHEET.houseR12 + STONE.radius) {
      inHouse.push({ id: s.id, team: s.team, dist, x: s.x, y: s.y });
    }
  }
  inHouse.sort((a, b) => a.dist - b.dist);

  if (inHouse.length === 0) {
    return { team: -1, points: 0, scoringStones: [], ranked: [] };
  }
  const winnerTeam = inHouse[0].team;
  let points = 0;
  const scoringStones = [];
  for (let i = 0; i < inHouse.length; i += 1) {
    if (inHouse[i].team === winnerTeam) {
      points += 1;
      scoringStones.push(inHouse[i]);
    } else {
      break;
    }
  }
  return { team: winnerTeam, points, scoringStones, ranked: inHouse };
}

/**
 * Advance a single free stone's velocity & position with curling friction and lateral curl.
 * Shared by both live physics and aim prediction so the dotted path matches reality!
 */
export function integrateFreeStone(s, dt, sweepAmount) {
  const speed = Math.hypot(s.vx, s.vy);
  if (speed <= STONE.stopSpeed) {
    s.vx = 0;
    s.vy = 0;
    return false;
  }
  const ux = s.vx / speed;
  const uy = s.vy / speed;

  const sweepClamped = Math.max(0, Math.min(1, sweepAmount));
  const fricMult = 1 - (1 - STONE.sweepFrictionMult) * sweepClamped;
  const curlMult = 1 - (1 - STONE.sweepCurlMult) * sweepClamped;

  // Friction deceleration (Coulomb base + gentle quadratic drag)
  const decel = (STONE.frictionDecel + STONE.dragQuad * speed * speed) * fricMult;
  let nextSpeed = speed - decel * dt;
  if (nextSpeed <= STONE.stopSpeed) {
    s.vx = 0;
    s.vy = 0;
    return false;
  }

  // Lateral curl increases as the stone slows down (asymmetric pebble drag).
  // Perpendicular to (+x, 0) pointing downward (+y, curler's right) is (-uy, ux).
  // spin > 0 = Clockwise (In-Turn, curls right/+y); spin < 0 = CCW (Out-Turn, curls left/-y).
  const slowBoost = 1 + STONE.curlSlowFactor * Math.exp(-speed / STONE.curlSpeedRef);
  const fadeAtStop = Math.min(1, speed / 26);
  const curlAccel = s.spin * STONE.curlBase * slowBoost * curlMult * fadeAtStop;
  const px = -uy;
  const py = ux;

  // Apply longitudinal friction and perpendicular curl, then preserve exact target speed
  let nvx = ux * nextSpeed + px * curlAccel * dt;
  let nvy = uy * nextSpeed + py * curlAccel * dt;
  const nLen = Math.hypot(nvx, nvy);
  if (nLen > 0.0001) {
    nvx = (nvx / nLen) * nextSpeed;
    nvy = (nvy / nLen) * nextSpeed;
  }

  s.vx = nvx;
  s.vy = nvy;
  s.x += s.vx * dt;
  s.y += s.vy * dt;
  s.angle += s.omega * dt;
  s.omega *= Math.max(0, 1 - STONE.spinDecay * dt);
  return true;
}

/**
 * Predict a shot's trajectory (and first potential collision point with existing stones).
 * Used for both the player's dotted curl preview AND the AI's strategic shot solver.
 */
export function predictPath(aimAngle, power, spin, stones, sweepAmount = 0, maxSteps = 340, sampleEvery = 5) {
  const speed = powerToSpeed(power);
  const sim = {
    x: SHEET.releaseX,
    y: 0,
    vx: Math.cos(aimAngle) * speed,
    vy: Math.sin(aimAngle) * speed,
    spin,
    angle: 0,
    omega: spin * STONE.spinVisualRate,
  };

  const points = [];
  let hitStone = null;
  let hitX = 0;
  let hitY = 0;
  let outOfPlay = false;

  const r2 = (STONE.radius * 2) ** 2;
  for (let step = 0; step < maxSteps; step += 1) {
    const moving = integrateFreeStone(sim, STEP, sweepAmount);
    if (sim.y - STONE.radius < -SHEET.halfWidth || sim.y + STONE.radius > SHEET.halfWidth || sim.x - STONE.radius > SHEET.backX) {
      outOfPlay = true;
      points.push({ x: sim.x, y: sim.y });
      break;
    }

    // Check first collision with any resting stone
    if (stones) {
      for (let i = 0; i < stones.length; i += 1) {
        const other = stones[i];
        if (!other.active || other.removing) continue;
        const dx = sim.x - other.x;
        const dy = sim.y - other.y;
        if (dx * dx + dy * dy <= r2) {
          hitStone = other;
          hitX = sim.x;
          hitY = sim.y;
          points.push({ x: sim.x, y: sim.y });
          return { points, endX: sim.x, endY: sim.y, hitStone, hitX, hitY, outOfPlay, steps: step };
        }
      }
    }

    if (step % sampleEvery === 0) {
      points.push({ x: sim.x, y: sim.y });
    }
    if (!moving) {
      points.push({ x: sim.x, y: sim.y });
      break;
    }
  }

  return { points, endX: sim.x, endY: sim.y, hitStone, hitX, hitY, outOfPlay, steps: maxSteps };
}

/**
 * Full physics rollout of a shot including multi-stone collisions.
 * Lightweight clone used by AI to evaluate guards, draws, tap-backs, and takeouts realistically.
 */
export function simulateRollout(aimAngle, power, spin, stones, sweepAmount = 0) {
  const clones = [];
  for (let i = 0; i < stones.length; i += 1) {
    const s = stones[i];
    if (!s.active || s.removing) continue;
    clones.push({
      id: s.id,
      team: s.team,
      active: true,
      removing: false,
      x: s.x,
      y: s.y,
      vx: 0,
      vy: 0,
      spin: 0,
      angle: 0,
      omega: 0,
      isThrown: false,
      crossedHog: true,
      hitAnother: false,
    });
  }
  const speed = powerToSpeed(power);
  const thrown = {
    id: 999,
    team: TEAM_GOLD,
    active: true,
    removing: false,
    x: SHEET.releaseX,
    y: 0,
    vx: Math.cos(aimAngle) * speed,
    vy: Math.sin(aimAngle) * speed,
    spin,
    angle: 0,
    omega: spin * STONE.spinVisualRate,
    isThrown: true,
    crossedHog: false,
    hitAnother: false,
  };
  clones.push(thrown);

  const minDist = STONE.radius * 2;
  let collisions = 0;
  for (let step = 0; step < 520; step += 1) {
    let anyMoving = false;
    for (let i = 0; i < clones.length; i += 1) {
      const s = clones[i];
      if (!s.active) continue;
      const sweep = s.isThrown && s.x >= SHEET.nearHogX ? sweepAmount : 0;
      if (integrateFreeStone(s, STEP, sweep)) anyMoving = true;
      if (s.isThrown && s.x + STONE.radius >= SHEET.farHogX) s.crossedHog = true;
      if (s.y - STONE.radius < -SHEET.halfWidth || s.y + STONE.radius > SHEET.halfWidth || s.x - STONE.radius > SHEET.backX) {
        s.active = false;
      }
    }
    for (let i = 0; i < clones.length; i += 1) {
      const a = clones[i];
      if (!a.active) continue;
      for (let j = i + 1; j < clones.length; j += 1) {
        const b = clones[j];
        if (!b.active) continue;
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const d = Math.hypot(dx, dy);
        if (d < minDist && d > 0.0001) {
          resolveStonePair(a, b, dx, dy, d);
          a.hitAnother = true;
          b.hitAnother = true;
          collisions += 1;
          anyMoving = true;
        }
      }
    }
    if (!anyMoving) break;
  }
  if (thrown.active && !thrown.crossedHog && !thrown.hitAnother) {
    thrown.active = false;
  }
  return { stones: clones, thrown, collisions };
}

function resolveStonePair(a, b, dx, dy, dist) {
  const nx = dx / dist;
  const ny = dy / dist;
  const overlap = STONE.radius * 2 - dist;
  if (overlap > 0) {
    const push = overlap * 0.505;
    a.x -= nx * push;
    a.y -= ny * push;
    b.x += nx * push;
    b.y += ny * push;
  }

  const rvx = b.vx - a.vx;
  const rvy = b.vy - a.vy;
  const relNormal = rvx * nx + rvy * ny;
  if (relNormal >= 0) return 0;

  const impulse = -(1 + STONE.restitution) * relNormal * 0.5;
  a.vx -= impulse * nx;
  a.vy -= impulse * ny;
  b.vx += impulse * nx;
  b.vy += impulse * ny;

  // Tangential contact friction & gentle spin transfer
  const tx = -ny;
  const ty = nx;
  const relTangent = rvx * tx + rvy * ty;
  const jT = Math.max(-impulse * STONE.contactFriction, Math.min(impulse * STONE.contactFriction, -relTangent * 0.5));
  a.vx -= jT * tx;
  a.vy -= jT * ty;
  b.vx += jT * tx;
  b.vy += jT * ty;

  const avgOmega = (a.omega - b.omega) * STONE.spinTransfer * 0.5;
  a.omega -= avgOmega;
  b.omega += avgOmega;

  return Math.abs(relNormal);
}

export function createWorld(random) {
  const stones = [];
  const particles = [];
  const trail = [];

  for (let i = 0; i < STONE.poolSize; i += 1) {
    stones.push({
      id: i,
      active: false,
      removing: false,
      removeTimer: 0,
      removeReason: '',
      team: TEAM_CRIMSON,
      x: 0,
      y: 0,
      vx: 0,
      vy: 0,
      spin: 0,
      angle: 0,
      omega: 0,
      crossedHog: false,
      hitAnother: false,
      isCurrent: false,
      seed: 0,
    });
  }

  for (let i = 0; i < MAX_PARTICLES; i += 1) {
    particles.push({
      active: false,
      x: 0,
      y: 0,
      vx: 0,
      vy: 0,
      life: 0,
      maxLife: 1,
      size: 2,
      kind: 0, // 0 = frost/sweep, 1 = ice chip spark, 2 = celebrate glint
      color: '#ffffff',
    });
  }

  for (let i = 0; i < MAX_TRAIL; i += 1) {
    trail.push({ active: false, x: 0, y: 0, life: 0, swept: false });
  }

  const state = {
    stones,
    particles,
    trail,
    phase: PHASE_AIM,
    end: 1,
    totalEnds: MATCH.totalEnds,
    stonesLeft: [MATCH.stonesPerTeam, MATCH.stonesPerTeam],
    hammer: TEAM_GOLD,       // Gold holds hammer in End 1 so Player (Crimson) throws first immediately!
    turn: TEAM_CRIMSON,
    scores: [0, 0],
    endHistory: [],          // [{ end, team, points, crimson, gold }]
    lastEndResult: null,     // { team, points, scoringStones, ranked, nextHammer }
    matchStats: {
      takeouts: [0, 0],
      sweeps: 0,
      guardsRemoved: 0,
      buttonDraws: [0, 0],
    },
    // Aiming controls (live)
    aimAngle: 0,
    aimSpin: STONE.initialSpin,
    power: 0.48,
    charging: false,
    chargeDir: 1,
    chargeTime: 0,
    // Current thrown stone tracking
    activeStoneId: -1,
    sweepAmount: 0,
    broomPhase: 0,
    sweepingNow: false,
    // Timers & feedback
    settleTimer: 0,
    noticeText: '',
    noticeTimer: 0,
    noticeKind: 'info', // 'info' | 'warn' | 'good'
    shakeTimer: 0,
    shakeMag: 0,
    lastCollisionSpeed: 0,
    trailSpawnTimer: 0,
    sweepFxTimer: 0,
    elapsed: 0,
    // Camera target (smoothly interpolated by renderer)
    cam: { x: 700, y: 0, zoom: 0.88 },
    // Snapshot for shot mode or deterministic end visuals
    deliveryProgress: 0,
  };

  function clearEffects() {
    for (let i = 0; i < particles.length; i += 1) particles[i].active = false;
    for (let i = 0; i < trail.length; i += 1) trail[i].active = false;
  }

  function clearStones() {
    for (let i = 0; i < stones.length; i += 1) {
      const s = stones[i];
      s.active = false;
      s.removing = false;
      s.removeTimer = 0;
      s.removeReason = '';
      s.vx = 0;
      s.vy = 0;
      s.isCurrent = false;
    }
    state.activeStoneId = -1;
  }

  function resetAim() {
    state.aimAngle = -0.045 * state.aimSpin;
    state.power = 0.48;
    state.charging = false;
    state.chargeDir = 1;
    state.chargeTime = 0;
    state.sweepAmount = 0;
    state.sweepingNow = false;
  }

  function startEnd(endNum, hammerTeam) {
    clearStones();
    clearEffects();
    state.end = endNum;
    state.hammer = hammerTeam;
    state.turn = hammerTeam === TEAM_CRIMSON ? TEAM_GOLD : TEAM_CRIMSON;
    state.stonesLeft[0] = MATCH.stonesPerTeam;
    state.stonesLeft[1] = MATCH.stonesPerTeam;
    state.phase = PHASE_AIM;
    state.settleTimer = 0;
    state.lastEndResult = null;
    state.noticeText = `End ${endNum} — ${TEAM_NAMES[state.hammer]} holds the Hammer`;
    state.noticeTimer = 2.6;
    state.noticeKind = 'info';
    resetAim();
  }

  function resetMatch() {
    state.scores[0] = 0;
    state.scores[1] = 0;
    state.endHistory = [];
    state.matchStats.takeouts[0] = 0;
    state.matchStats.takeouts[1] = 0;
    state.matchStats.sweeps = 0;
    state.matchStats.guardsRemoved = 0;
    state.matchStats.buttonDraws[0] = 0;
    state.matchStats.buttonDraws[1] = 0;
    state.elapsed = 0;
    state.shakeTimer = 0;
    state.shakeMag = 0;
    state.lastCollisionSpeed = 0;
    // Gold holds hammer in End 1 so player gets to throw first immediately.
    startEnd(1, TEAM_GOLD);
  }

  function spawnParticle(x, y, vx, vy, maxLife, size, kind, color) {
    for (let i = 0; i < particles.length; i += 1) {
      const p = particles[i];
      if (!p.active) {
        p.active = true;
        p.x = x;
        p.y = y;
        p.vx = vx;
        p.vy = vy;
        p.life = maxLife;
        p.maxLife = maxLife;
        p.size = size;
        p.kind = kind;
        p.color = color;
        return p;
      }
    }
    return null;
  }

  function spawnTrailPoint(x, y, swept) {
    for (let i = 0; i < trail.length; i += 1) {
      const t = trail[i];
      if (!t.active) {
        t.active = true;
        t.x = x;
        t.y = y;
        t.life = swept ? 1.85 : 1.15;
        t.swept = swept;
        return;
      }
    }
  }

  function setNotice(text, kind = 'info', duration = 2.0) {
    state.noticeText = text;
    state.noticeKind = kind;
    state.noticeTimer = duration;
  }

  function getActiveStone() {
    if (state.activeStoneId < 0) return null;
    const s = stones[state.activeStoneId];
    return s && s.active ? s : null;
  }

  function freeStoneSlot() {
    for (let i = 0; i < stones.length; i += 1) {
      if (!stones[i].active && !stones[i].removing) return stones[i];
    }
    // Fallback: overwrite an inactive slot
    for (let i = 0; i < stones.length; i += 1) {
      if (!stones[i].active) return stones[i];
    }
    return null;
  }

  /** Place a static stone on the ice (used by showcase / title scene or tests). */
  function placeStone(team, x, y, angle = 0) {
    const s = freeStoneSlot();
    if (!s) return null;
    s.active = true;
    s.removing = false;
    s.removeTimer = 0;
    s.removeReason = '';
    s.team = team;
    s.x = x;
    s.y = y;
    s.vx = 0;
    s.vy = 0;
    s.spin = 0;
    s.angle = angle;
    s.omega = 0;
    s.crossedHog = true;
    s.hitAnother = false;
    s.isCurrent = false;
    s.seed = Math.floor(random() * 10000);
    return s;
  }

  /** Deliver the current team's next stone from the hack. */
  function deliverStone(aimAngle, power, spin) {
    if (state.phase !== PHASE_AIM) return false;
    const team = state.turn;
    if (state.stonesLeft[team] <= 0) return false;
    const s = freeStoneSlot();
    if (!s) return false;

    for (let i = 0; i < stones.length; i += 1) stones[i].isCurrent = false;

    const clampedAngle = Math.max(-STONE.maxAimAngle, Math.min(STONE.maxAimAngle, aimAngle));
    const clampedPower = Math.max(0.05, Math.min(1, power));
    const sDir = spin >= 0 ? 1 : -1;
    const speed = powerToSpeed(clampedPower);

    s.active = true;
    s.removing = false;
    s.removeTimer = 0;
    s.removeReason = '';
    s.team = team;
    s.x = SHEET.releaseX;
    s.y = 0;
    s.vx = Math.cos(clampedAngle) * speed;
    s.vy = Math.sin(clampedAngle) * speed;
    s.spin = sDir;
    s.angle = (random() - 0.5) * 0.4;
    s.omega = sDir * STONE.spinVisualRate * (0.78 + clampedPower * 0.42);
    s.crossedHog = false;
    s.hitAnother = false;
    s.isCurrent = true;
    s.seed = Math.floor(random() * 10000);

    state.stonesLeft[team] -= 1;
    state.activeStoneId = s.id;
    state.aimAngle = clampedAngle;
    state.aimSpin = sDir;
    state.power = clampedPower;
    state.charging = false;
    state.sweepAmount = 0;
    state.sweepingNow = false;
    state.phase = PHASE_SLIDE;
    state.trailSpawnTimer = 0;

    // Small frost puff at release
    for (let i = 0; i < 10; i += 1) {
      const spread = (random() - 0.5) * 1.1;
      const spd = 25 + random() * 65;
      spawnParticle(
        s.x - 10,
        s.y + (random() - 0.5) * 16,
        Math.cos(clampedAngle + spread) * spd,
        Math.sin(clampedAngle + spread) * spd,
        0.35 + random() * 0.25,
        2 + random() * 2.5,
        0,
        'rgba(240, 250, 255, 0.85)'
      );
    }

    return true;
  }

  function addSweepImpulse(amount) {
    if (state.phase !== PHASE_SLIDE) return;
    state.sweepAmount = Math.min(1, state.sweepAmount + amount);
    if (state.turn === TEAM_CRIMSON) state.matchStats.sweeps += amount * 0.5;
  }

  function updateSweepFx(s, dt) {
    const active = state.sweepAmount > 0.14 && s && s.active && !s.removing;
    state.sweepingNow = active;
    if (!active) return;
    const speed = Math.hypot(s.vx, s.vy);
    if (speed < 12) return;
    state.broomPhase += dt * (11 + state.sweepAmount * 9);
    const ux = s.vx / speed;
    const uy = s.vy / speed;
    const px = -uy;
    const py = ux;
    const broomOffset = STONE.radius + 17;
    const lateral = Math.sin(state.broomPhase) * 17;
    const bx = s.x + ux * broomOffset + px * lateral;
    const by = s.y + uy * broomOffset + py * lateral;

    state.sweepFxTimer -= dt;
    if (state.sweepFxTimer <= 0) {
      state.sweepFxTimer = 0.022;
      const count = 2 + Math.floor(state.sweepAmount * 2);
      for (let i = 0; i < count; i += 1) {
        const perpSpd = (random() - 0.5) * 55 + Math.cos(state.broomPhase) * 32;
        const backSpd = -12 - random() * 28;
        spawnParticle(
          bx + (random() - 0.5) * 12,
          by + (random() - 0.5) * 10,
          ux * backSpd + px * perpSpd,
          uy * backSpd + py * perpSpd,
          0.32 + random() * 0.32,
          2.2 + random() * 3.0,
          0,
          random() > 0.35 ? 'rgba(255, 255, 255, 0.92)' : 'rgba(186, 224, 245, 0.85)'
        );
      }
    }
  }

  function finishEnd() {
    const result = computeEndScore(stones);
    let nextHammer = state.hammer;
    if (result.team !== -1) {
      state.scores[result.team] += result.points;
      nextHammer = result.team === TEAM_CRIMSON ? TEAM_GOLD : TEAM_CRIMSON;
    }
    state.lastEndResult = { ...result, nextHammer };
    state.endHistory.push({
      end: state.end,
      team: result.team,
      points: result.points,
      crimson: result.team === TEAM_CRIMSON ? result.points : 0,
      gold: result.team === TEAM_GOLD ? result.points : 0,
    });
    if (result.team === -1) {
      setNotice('Blank end — Hammer stays with ' + TEAM_NAMES[nextHammer], 'info', 4.0);
    } else {
      setNotice(`${TEAM_NAMES[result.team]} scores ${result.points}!`, 'good', 4.0);
      // Celebratory gold/ice sparkles over scoring stones
      for (let i = 0; i < result.scoringStones.length; i += 1) {
        const st = result.scoringStones[i];
        for (let k = 0; k < 8; k += 1) {
          const ang = (k / 8) * Math.PI * 2 + random() * 0.3;
          const spd = 25 + random() * 55;
          spawnParticle(
            st.x,
            st.y,
            Math.cos(ang) * spd,
            Math.sin(ang) * spd,
            0.7 + random() * 0.5,
            2.5 + random() * 2,
            2,
            result.team === TEAM_CRIMSON ? '#ff8b96' : '#ffe07d'
          );
        }
      }
    }

    if (state.end >= state.totalEnds) {
      state.phase = PHASE_OVER;
      return EVT_END_DONE | EVT_MATCH_DONE;
    }
    state.phase = PHASE_END;
    return EVT_END_DONE;
  }

  function advanceAfterEnd() {
    if (state.phase === PHASE_END && state.end < state.totalEnds) {
      startEnd(state.end + 1, state.lastEndResult ? state.lastEndResult.nextHammer : state.hammer);
    }
  }

  function computeCameraTarget() {
    if (state.phase === PHASE_AIM) {
      // Wide view showing hack, full flight path, and house.
      return { x: 706, y: 0, zoom: 0.885 };
    }
    if (state.phase === PHASE_SLIDE) {
      const s = getActiveStone();
      if (s && !s.removing) {
        const progress = Math.max(0, Math.min(1, (s.x - SHEET.releaseX) / (SHEET.teeX - SHEET.releaseX)));
        state.deliveryProgress = progress;
        const focusX = Math.max(660, Math.min(1105, s.x * 0.62 + SHEET.teeX * 0.38));
        const focusY = Math.max(-44, Math.min(44, s.y * 0.42));
        const zoom = 0.89 + progress * 0.54;
        return { x: focusX, y: focusY, zoom };
      }
      return { x: 1090, y: 0, zoom: 1.38 };
    }
    if (state.phase === PHASE_SETTLE) {
      return { x: 1075, y: 0, zoom: 1.30 };
    }
    // End summary & match over: heroic tight framing on the house & button
    return { x: 1078, y: 0, zoom: 1.38 };
  }

  function stepParticles(dt) {
    for (let i = 0; i < particles.length; i += 1) {
      const p = particles[i];
      if (!p.active) continue;
      p.life -= dt;
      if (p.life <= 0) {
        p.active = false;
        continue;
      }
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vx *= 0.94;
      p.vy *= 0.94;
    }
    for (let i = 0; i < trail.length; i += 1) {
      const t = trail[i];
      if (!t.active) continue;
      t.life -= dt;
      if (t.life <= 0) t.active = false;
    }
  }

  /**
   * Advance the simulation by one fixed step (dt = STEP).
   * `sweepInput` is { hold: bool, pulse: number } for the player's sweeping controls.
   */
  function step(dt, sweepInput = null) {
    let events = 0;
    state.elapsed += dt;
    if (state.noticeTimer > 0) state.noticeTimer = Math.max(0, state.noticeTimer - dt);
    if (state.shakeTimer > 0) state.shakeTimer = Math.max(0, state.shakeTimer - dt);

    stepParticles(dt);

    // Animate removing stones fading out
    for (let i = 0; i < stones.length; i += 1) {
      const s = stones[i];
      if (s.removing) {
        s.removeTimer -= dt;
        s.x += s.vx * dt * 0.4;
        s.y += s.vy * dt * 0.4;
        if (s.removeTimer <= 0) {
          s.active = false;
          s.removing = false;
        }
      }
    }

    // Power meter charging (oscillates smoothly so players can dial exact weight)
    if (state.phase === PHASE_AIM && state.charging) {
      state.chargeTime += dt;
      const rate = 0.72;
      state.power += state.chargeDir * rate * dt;
      if (state.power >= 1) {
        state.power = 1;
        state.chargeDir = -1;
      } else if (state.power <= 0.10) {
        state.power = 0.10;
        state.chargeDir = 1;
      }
    }

    if (state.phase === PHASE_SLIDE) {
      const activeStone = getActiveStone();

      // Update sweep level for player's own stone (or AI-controlled sweepAmount directly)
      if (sweepInput) {
        if (sweepInput.pulse > 0) addSweepImpulse(sweepInput.pulse);
        if (sweepInput.hold && activeStone && activeStone.x > SHEET.releaseX + 45) {
          state.sweepAmount = Math.min(1, state.sweepAmount + STONE.sweepHoldRate * dt);
          if (state.turn === TEAM_CRIMSON) state.matchStats.sweeps += dt;
        }
      }
      state.sweepAmount = Math.max(0, state.sweepAmount - STONE.sweepDecay * dt);

      updateSweepFx(activeStone, dt);

      let anyMoving = false;
      for (let i = 0; i < stones.length; i += 1) {
        const s = stones[i];
        if (!s.active || s.removing) continue;

        const isSweptStone = s.id === state.activeStoneId && state.sweepAmount > 0.08 && !s.hitAnother;
        const moving = integrateFreeStone(s, dt, isSweptStone ? state.sweepAmount : 0);
        if (moving) anyMoving = true;

        // Track hog line clearance
        if (s.id === state.activeStoneId && s.x + STONE.radius >= SHEET.farHogX) {
          s.crossedHog = true;
        }

        // Check side boards & back line (out of play)
        if (
          s.y - STONE.radius < -SHEET.halfWidth ||
          s.y + STONE.radius > SHEET.halfWidth ||
          s.x - STONE.radius > SHEET.backX
        ) {
          s.removing = true;
          s.removeTimer = STONE.removeFade;
          s.removeReason = 'out';
          events |= EVT_OUT;
          if (s.id !== state.activeStoneId && s.team !== state.turn) {
            state.matchStats.takeouts[state.turn] += 1;
            setNotice(`Takeout! ${TEAM_NAMES[s.team]} stone cleared!`, 'good', 2.0);
          } else if (s.id === state.activeStoneId) {
            setNotice('Out of play — stone removed', 'warn', 1.8);
          }
          // Subtle board-hit puff
          const py = Math.max(-SHEET.halfWidth + 4, Math.min(SHEET.halfWidth - 4, s.y));
          for (let k = 0; k < 6; k += 1) {
            spawnParticle(
              Math.min(SHEET.backX + 10, s.x),
              py,
              (random() - 0.5) * 60,
              (random() - 0.5) * 60,
              0.35 + random() * 0.2,
              2.5 + random() * 2,
              1,
              'rgba(235, 246, 255, 0.8)'
            );
          }
        }
      }

      // Leave curved ice trail behind the moving thrown stone
      if (activeStone && activeStone.active && !activeStone.removing && Math.hypot(activeStone.vx, activeStone.vy) > 15) {
        state.trailSpawnTimer -= dt;
        if (state.trailSpawnTimer <= 0) {
          state.trailSpawnTimer = 0.032;
          spawnTrailPoint(activeStone.x, activeStone.y, state.sweepingNow);
        }
      }

      // Stone-stone elastic collisions
      const minDist = STONE.radius * 2;
      let maxHitSpeed = 0;
      for (let i = 0; i < stones.length; i += 1) {
        const a = stones[i];
        if (!a.active || a.removing) continue;
        for (let j = i + 1; j < stones.length; j += 1) {
          const b = stones[j];
          if (!b.active || b.removing) continue;
          const dx = b.x - a.x;
          const dy = b.y - a.y;
          const d = Math.hypot(dx, dy);
          if (d < minDist && d > 0.0001) {
            const impact = resolveStonePair(a, b, dx, dy, d);
            a.hitAnother = true;
            b.hitAnother = true;
            if (impact > 4) {
              maxHitSpeed = Math.max(maxHitSpeed, impact);
              anyMoving = true;
              const cx = (a.x + b.x) * 0.5;
              const cy = (a.y + b.y) * 0.5;
              const chipCount = Math.min(18, 4 + Math.floor(impact / 42));
              for (let k = 0; k < chipCount; k += 1) {
                const ang = random() * Math.PI * 2;
                const spd = 45 + random() * Math.min(220, impact * 0.55);
                spawnParticle(
                  cx,
                  cy,
                  Math.cos(ang) * spd,
                  Math.sin(ang) * spd,
                  0.22 + random() * 0.30,
                  1.8 + random() * 2.8,
                  1,
                  random() > 0.4 ? '#ffffff' : '#bce6ff'
                );
              }
            }
          }
        }
      }
      if (maxHitSpeed > 4) {
        events |= EVT_COLLIDE;
        state.lastCollisionSpeed = maxHitSpeed;
        state.shakeMag = Math.min(7.5, maxHitSpeed / 92);
        state.shakeTimer = 0.16;
      }

      // Check if all stones have come to rest
      if (!anyMoving) {
        events |= EVT_STOP;
        state.sweepAmount = 0;
        state.sweepingNow = false;

        // Simplified hog-line rule: thrown stone not crossing far hog line is removed unless it hit another stone
        const thrown = getActiveStone();
        if (thrown && thrown.active && !thrown.removing) {
          if (!thrown.crossedHog && !thrown.hitAnother) {
            thrown.removing = true;
            thrown.removeTimer = STONE.removeFade;
            thrown.removeReason = 'hog';
            events |= EVT_HOG;
            setNotice('Short of hog line — stone removed!', 'warn', 2.2);
          } else if (distanceToButton(thrown.x, thrown.y) <= SHEET.houseButton + 12) {
            state.matchStats.buttonDraws[thrown.team] += 1;
            setNotice(`Right on the button!`, 'good', 1.6);
          }
        }

        state.phase = PHASE_SETTLE;
        state.settleTimer = 1.05;
      }
    } else if (state.phase === PHASE_SETTLE) {
      state.settleTimer -= dt;
      if (state.settleTimer <= 0) {
        // Wait for any fade-out animations to complete visually
        if (state.stonesLeft[0] === 0 && state.stonesLeft[1] === 0) {
          events |= finishEnd();
        } else {
          state.turn = state.turn === TEAM_CRIMSON ? TEAM_GOLD : TEAM_CRIMSON;
          state.phase = PHASE_AIM;
          resetAim();
        }
      }
    }

    // Smoothly interpolate camera toward target
    const target = computeCameraTarget();
    const camLerp = 1 - Math.exp(-3.4 * dt);
    state.cam.x += (target.x - state.cam.x) * camLerp;
    state.cam.y += (target.y - state.cam.y) * camLerp;
    state.cam.zoom += (target.zoom - state.cam.zoom) * camLerp;

    return events;
  }

  /** Snap camera immediately to current phase target (for shot mode or reset). */
  function snapCamera(override = null) {
    const target = override ?? computeCameraTarget();
    state.cam.x = target.x;
    state.cam.y = target.y;
    state.cam.zoom = target.zoom;
  }

  resetMatch();

  return {
    state,
    resetMatch,
    startEnd,
    advanceAfterEnd,
    deliverStone,
    placeStone,
    addSweepImpulse,
    getActiveStone,
    step,
    snapCamera,
    setNotice,
    spawnParticle,
    spawnTrailPoint,
    clearEffects,
  };
}
