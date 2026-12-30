// Strategic curling AI for Team Gold. Uses the real physics rollout engine (predictPath &
// simulateRollout) to evaluate draws, guards, come-arounds, and takeouts, then delivers with
// natural human-like variance and adaptive sweeping.
import { MATCH, SHEET, STONE, TEAM_CRIMSON, TEAM_GOLD, speedToPower } from './config.js';
import { computeEndScore, distanceToButton, predictPath, simulateRollout } from './world.js';

/** Aim an angle (accounting for curl) so a stone launched at `power` with `spin` passes near (tx, ty). */
function solveAimForPoint(tx, ty, power, spin, stones) {
  let lo = -STONE.maxAimAngle;
  let hi = STONE.maxAimAngle;
  let bestAngle = Math.atan2(ty, tx - SHEET.releaseX);

  for (let iter = 0; iter < 9; iter += 1) {
    const mid = (lo + hi) * 0.5;
    const pred = predictPath(mid, power, spin, null, 0, 320, 4);
    // Find y at x closest to tx
    let closestY = pred.endY;
    let bestDx = Infinity;
    for (let i = 0; i < pred.points.length; i += 1) {
      const p = pred.points[i];
      const dx = Math.abs(p.x - tx);
      if (dx < bestDx) {
        bestDx = dx;
        closestY = p.y;
      }
    }
    bestAngle = mid;
    if (closestY < ty) lo = mid;
    else hi = mid;
  }

  // Quick check whether the chosen angle actually reaches near target without unintended blocker
  const check = stones ? predictPath(bestAngle, power, spin, stones, 0, 320, 6) : null;
  return { angle: bestAngle, blocked: check && check.hitStone !== null };
}

/** Score a simulated post-shot board state from Team Gold's perspective. */
function evaluateBoard(simResult, priorScore, shotsThrownInEnd, aiHasHammer, context) {
  const { stones, thrown } = simResult;
  if (!thrown.active) {
    // Throwing away a stone without clearing an enemy is bad
    const post = computeEndScore(stones);
    const priorVal = priorScore.team === TEAM_GOLD ? priorScore.points : -priorScore.points;
    const postVal = post.team === TEAM_GOLD ? post.points : -post.points;
    if (postVal <= priorVal) return -55;
  }

  const post = computeEndScore(stones);
  let score = 0;

  // 1. Primary objective: expected end points swing, weighted by match situation.
  const lateEnd = shotsThrownInEnd >= 11;
  const peelPlan = context.ahead && lateEnd;
  const drawPlan = context.behind && lateEnd;
  if (post.team === TEAM_GOLD) score += 26 + post.points * (context.protectHammer ? 25 : 20);
  else if (post.team === TEAM_CRIMSON) score -= 24 + post.points * 20;
  else score += aiHasHammer ? 4 : -4;
  if (context.mustScore && post.team === TEAM_GOLD) score += 14 + post.points * 8;
  if (peelPlan && post.team !== TEAM_CRIMSON) score += 5;
  if (drawPlan && post.team === TEAM_GOLD) score += 9 + post.points * 3;

  // 2. Positional closeness to the button (encourages great draws even when behind)
  let bestGold = 999;
  let bestRed = 999;
  let guardsNearCenter = 0;
  for (let i = 0; i < stones.length; i += 1) {
    const s = stones[i];
    if (!s.active) continue;
    const d = distanceToButton(s.x, s.y);
    if (s.team === TEAM_GOLD) {
      if (d < bestGold) bestGold = d;
      if (d <= SHEET.houseR4 + 10) score += 10;
      else if (d <= SHEET.houseR8 + 8) score += 5;
      else if (d <= SHEET.houseR12 + STONE.radius) score += 2;
      // Early protective center/wing guards when holding button or leading
      if (s.x > SHEET.farHogX + 35 && s.x < SHEET.teeX - SHEET.houseR12 - 4 && Math.abs(s.y) < 70) {
        guardsNearCenter += 1;
      }
    } else {
      if (d < bestRed) bestRed = d;
      if (d <= SHEET.houseR4 + 10) score -= 9;
      else if (d <= SHEET.houseR8 + 8) score -= 4;
    }
  }

  // A close stone beside the opponent's shot rock is valuable freeze pressure.
  if (thrown.active && context.freezeTarget) {
    const gap = Math.hypot(thrown.x - context.freezeTarget.x, thrown.y - context.freezeTarget.y);
    if (gap < STONE.radius * 2.8) score += (STONE.radius * 2.8 - gap) * 0.34;
  }
  // Reward removing a guard only when the AI is protecting a lead late.
  if (peelPlan && context.guards.length) {
    for (const guard of context.guards) {
      if (!stones.some((s) => s.active && s.id === guard.id)) score += 8;
    }
  }

  if (bestGold < 400) score += (400 - bestGold) * 0.095;
  if (bestRed < 400) score -= (400 - bestRed) * 0.075;

  // Reward putting up a useful guard early in the end (first 6 stones)
  if (shotsThrownInEnd <= 5 && guardsNearCenter > 0) {
    score += aiHasHammer ? 7 : 12;
  }
  // Slightly prefer keeping thrown stone active in play as a backing/guard
  if (thrown.active && distanceToButton(thrown.x, thrown.y) < 260) {
    score += 4;
  }
  return score;
}

export function createAI(random) {
  function chooseShot(state, difficulty = 1) {
    const stones = state.stones;
    const prior = computeEndScore(stones);
    const totalPerEnd = MATCH.stonesPerTeam * 2;
    const thrownSoFar = totalPerEnd - (state.stonesLeft[0] + state.stonesLeft[1]);
    const aiHasHammer = state.hammer === TEAM_GOLD;
    const behind = prior.team === TEAM_CRIMSON;
    const matchBehind = state.scores[TEAM_GOLD] < state.scores[TEAM_CRIMSON];
    const matchAhead = state.scores[TEAM_GOLD] > state.scores[TEAM_CRIMSON];
    const finalEnd = state.end >= state.totalEnds;
    const context = {
      behind: behind || (finalEnd && matchBehind),
      ahead: (prior.team === TEAM_GOLD && !(finalEnd && matchBehind)) || (finalEnd && matchAhead),
      freezeTarget: null,
      guards: [],
      mustScore: finalEnd && matchBehind && aiHasHammer && state.stonesLeft[TEAM_GOLD] === 1,
      protectHammer: finalEnd && !matchBehind && aiHasHammer && state.stonesLeft[TEAM_GOLD] === 1,
    };
    const redStones = stones.filter((s) => s.active && !s.removing && s.team === TEAM_CRIMSON);
    for (const s of redStones) {
      const d = distanceToButton(s.x, s.y);
      if (d < SHEET.houseR8 + STONE.radius && (!context.freezeTarget
        || d < distanceToButton(context.freezeTarget.x, context.freezeTarget.y))) context.freezeTarget = s;
    }
    context.guards = redStones.filter((s) => s.x < SHEET.teeX - SHEET.houseR12 && Math.abs(s.y) < SHEET.houseR12);

    const candidates = [];

    // 1. Draws to button and strategic spots around the 4-foot & 8-foot rings
    const drawTargets = [
      { tx: SHEET.teeX, ty: 0, p: 0.48 },
      { tx: SHEET.teeX - 30, ty: 0, p: 0.46 },
      { tx: SHEET.teeX + 20, ty: 0, p: 0.50 },
      { tx: SHEET.teeX - 18, ty: -38, p: 0.47 },
      { tx: SHEET.teeX - 18, ty: 38, p: 0.47 },
      { tx: SHEET.teeX - 58, ty: -24, p: 0.43 },
      { tx: SHEET.teeX - 58, ty: 24, p: 0.43 },
    ];
    for (const t of drawTargets) {
      for (const spin of [1, -1]) {
        const solved = solveAimForPoint(t.tx, t.ty, t.p, spin, null);
        candidates.push({ angle: solved.angle, power: t.p, spin, label: 'Draw' });
      }
    }
    if (context.behind && difficulty >= 1.05) {
      for (const guard of stones) {
        if (!guard.active || guard.removing || guard.team !== TEAM_CRIMSON
          || guard.x < SHEET.farHogX || guard.x >= SHEET.teeX - SHEET.houseR12) continue;
        const tx = Math.min(SHEET.teeX + 26, guard.x + 42);
        const power = 0.48;
        for (const spin of [-1, 1]) {
          const solved = solveAimForPoint(tx, guard.y, power, spin, null);
          candidates.push({ angle: solved.angle, power, spin, label: 'Draw Behind Guard' });
        }
      }
    }

    // Freeze shots: approach a threatening stone at gentle weight instead of always drawing
    // directly to the button. The rollout decides whether the result is actually useful.
    if (context.freezeTarget && difficulty >= 1.25) {
      for (const offset of [-STONE.radius * 1.55, STONE.radius * 1.55]) {
        const tx = context.freezeTarget.x - STONE.radius * 1.25;
        const ty = context.freezeTarget.y + offset;
        for (const spin of [-1, 1]) {
          const power = 0.35;
          const solved = solveAimForPoint(tx, ty, power, spin, null);
          candidates.push({ angle: solved.angle, power, spin, label: 'Freeze' });
        }
      }
    }

    // 2. Guards (center guard & slight corner guards) early in the end
    if (thrownSoFar <= 8 && !context.behind) {
      const guardTargets = [
        { tx: SHEET.teeX - SHEET.houseR12 - 42, ty: 0, p: 0.34 },
        { tx: SHEET.teeX - SHEET.houseR12 - 34, ty: -42, p: 0.35 },
        { tx: SHEET.teeX - SHEET.houseR12 - 34, ty: 42, p: 0.35 },
      ];
      for (const t of guardTargets) {
        const spin = t.ty >= 0 ? 1 : -1;
        const solved = solveAimForPoint(t.tx, t.ty, t.p, spin, null);
        candidates.push({ angle: solved.angle, power: t.p, spin, label: 'Guard' });
      }
    }

    // Peel central guards late while protecting a lead; this removes clutter and reduces
    // the opponent's draw routes. Candidate evaluation requires the guard to actually leave.
    if (context.ahead && thrownSoFar >= 10) {
      for (const guard of context.guards.slice(0, 3)) {
        for (const p of [0.83, 0.94]) {
          const spin = guard.y >= 0 ? 1 : -1;
          const solved = solveAimForPoint(guard.x, guard.y, p, spin, null);
          candidates.push({ angle: solved.angle, power: p, spin, label: 'Peel' });
        }
      }
    }

    // Explicit double-takeout lines through neighboring enemy stones. Physics rollout
    // remains the final arbiter, so incidental misses are naturally penalized.
    if (difficulty >= 1.3) {
      for (let i = 0; i < redStones.length; i += 1) {
        for (let j = i + 1; j < redStones.length; j += 1) {
          const a = redStones[i];
          const b = redStones[j];
          const separation = Math.hypot(a.x - b.x, a.y - b.y);
          if (separation > STONE.radius * 4 || Math.abs(a.y - b.y) < 1) continue;
          const tx = (a.x + b.x) * 0.5;
          const ty = (a.y + b.y) * 0.5;
          const power = 0.82;
          const spin = a.y + b.y >= 0 ? 1 : -1;
          const solved = solveAimForPoint(tx, ty, power, spin, null);
          candidates.push({ angle: solved.angle, power, spin, label: 'Double Takeout' });
        }
      }
    }

    // 3. Takeouts on threatening Crimson stones (especially when behind or late in end)
    const redTargets = [];
    for (let i = 0; i < stones.length; i += 1) {
      const s = stones[i];
      if (!s.active || s.removing || s.team !== TEAM_CRIMSON) continue;
      const d = distanceToButton(s.x, s.y);
      if (d <= SHEET.houseR12 + STONE.radius + 14) {
        redTargets.push({ x: s.x, y: s.y, d });
      }
    }
    redTargets.sort((a, b) => a.d - b.d);
    const maxTargets = Math.min(3, redTargets.length);
    for (let i = 0; i < maxTargets; i += 1) {
      const rt = redTargets[i];
      const hitPowers = context.mustScore || context.behind || thrownSoFar >= 10 ? [0.78, 0.90] : [0.74];
      for (const p of hitPowers) {
        for (const spin of [1, -1]) {
          const solved = solveAimForPoint(rt.x, rt.y, p, spin, null);
          candidates.push({ angle: solved.angle, power: p, spin, label: 'Takeout' });
        }
      }
    }

    // Evaluate every candidate with the real physics rollout
    let best = candidates[0];
    let bestScore = -Infinity;
    for (let i = 0; i < candidates.length; i += 1) {
      const c = candidates[i];
      const res = simulateRollout(c.angle, c.power, c.spin, stones, 0);
      const val = evaluateBoard(res, prior, thrownSoFar, aiHasHammer, context)
        + (random() - 0.5) * (4.4 / Math.max(0.7, difficulty));
      if (val > bestScore) {
        bestScore = val;
        best = c;
      }
    }

    // Small human-like delivery imperfection (keeps matches lively & fair!)
    const variance = 1 / Math.max(0.65, difficulty);
    const jitterAngle = (random() - 0.5) * 0.011 * variance;
    const jitterPower = (random() - 0.5) * 0.026 * variance;
    const finalAngle = Math.max(-STONE.maxAimAngle, Math.min(STONE.maxAimAngle, best.angle + jitterAngle));
    const finalPower = Math.max(0.24, Math.min(0.96, best.power + jitterPower));

    return {
      angle: finalAngle,
      power: finalPower,
      spin: best.spin,
      label: best.label,
      intendedTargetX: best.label === 'Guard' ? SHEET.teeX - SHEET.houseR12 - 36 : SHEET.teeX,
    };
  }

  /**
   * Subtle adaptive sweeping during Gold's slide: if the stone is slowing down noticeably
   * short of the tee line without hitting anything, Gold sweeps lightly to drag it in.
   */
  function shouldSweep(state, activeStone, intendedTargetX) {
    if (!activeStone || !activeStone.active || activeStone.hitAnother) return false;
    if (activeStone.x < SHEET.nearHogX + 60 || activeStone.x > intendedTargetX - 28) return false;
    const speed = Math.hypot(activeStone.vx, activeStone.vy);
    const distLeft = intendedTargetX - activeStone.x;
    if (distLeft <= 0) return false;
    // Expected remaining unswept stopping distance = v^2 / (2 * a)
    const expectedStop = (speed * speed) / (2 * STONE.frictionDecel);
    return expectedStop < distLeft * 0.92;
  }

  return { chooseShot, shouldSweep, speedToPower };
}
