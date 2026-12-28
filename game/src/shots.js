// Deterministic screenshot scenes for ?shot=start|play|end&seed=N.
// Stages each scene through the real curling world & physics engine so every screenshot
// is an authentic, synchronous single-frame render of Granite & Gold: Curling Club.
import { MATCH, SHEET, STEP, TEAM_CRIMSON, TEAM_GOLD } from './config.js';
import { PHASE_AIM, PHASE_END, PHASE_SLIDE, computeEndScore } from './world.js';
import { SCREEN_PLAY, SCREEN_TITLE } from './render.js';

export function stageShot(name, world, random) {
  world.resetMatch();

  // ---- START SCENE: Showcase title view with crisp sheet & placed stones ----
  if (name !== 'play' && name !== 'end') {
    world.placeStone(TEAM_CRIMSON, SHEET.teeX - 16, -20, 0.6);
    world.placeStone(TEAM_GOLD, SHEET.teeX + 18, 34, -1.1);
    world.placeStone(TEAM_CRIMSON, SHEET.teeX - 72, 46, 2.1);
    world.placeStone(TEAM_GOLD, SHEET.teeX - 154, -14, -0.4);
    world.placeStone(TEAM_CRIMSON, SHEET.farHogX + 54, -68, 1.3);
    world.placeStone(TEAM_GOLD, SHEET.teeX + 56, -78, 0.9);
    world.snapCamera({ x: 706, y: 0, zoom: 0.885 });
    return { screen: SCREEN_TITLE, muted: false };
  }

  // ---- PLAY SCENE: Mid-delivery End 2 with active sweep broom, trail, stones & HUD ----
  if (name === 'play') {
    // Seed a realistic completed End 1 into the match scoreboard
    world.state.scores[TEAM_CRIMSON] = 2;
    world.state.scores[TEAM_GOLD] = 0;
    world.state.endHistory.push({ end: 1, team: TEAM_CRIMSON, points: 2, crimson: 2, gold: 0 });
    world.startEnd(2, TEAM_GOLD);

    // Place a tactical mid-end cluster using realistic positions (6 stones left per side)
    world.placeStone(TEAM_GOLD, SHEET.teeX - 14, -12, 0.9);
    world.placeStone(TEAM_CRIMSON, SHEET.teeX + 26, 34, -0.7);
    world.placeStone(TEAM_GOLD, SHEET.teeX - 58, 42, 1.8);
    world.placeStone(TEAM_CRIMSON, SHEET.teeX - 102, -46, -1.4);
    world.placeStone(TEAM_GOLD, SHEET.farHogX + 86, 18, 0.5);
    world.placeStone(TEAM_CRIMSON, SHEET.teeX + 58, -62, 2.3);
    world.state.stonesLeft[TEAM_CRIMSON] = MATCH.stonesPerTeam - 3;
    world.state.stonesLeft[TEAM_GOLD] = MATCH.stonesPerTeam - 3;
    world.state.turn = TEAM_CRIMSON;
    world.state.phase = PHASE_AIM;
    world.state.noticeTimer = 0;

    // Deliver a live Crimson curving draw right past the guard and actively sweep it!
    world.deliverStone(-0.044, 0.48, 1);
    let steps = 0;
    while (steps < 138 && world.state.phase === PHASE_SLIDE) {
      const s = world.getActiveStone();
      const sweepNow = s && s.x > SHEET.nearHogX + 120;
      world.step(STEP, sweepNow ? { hold: true, pulse: steps % 8 === 0 ? 0.35 : 0 } : null);
      steps += 1;
    }
    world.state.noticeText = 'Crimson sweeping — curling around the guard!';
    world.state.noticeKind = 'info';
    world.state.noticeTimer = 2.0;
    world.snapCamera({ x: 968, y: -2, zoom: 1.24 });
    return { screen: SCREEN_PLAY, muted: false };
  }

  // ---- END SCENE: Completed end with stones clustered in house + scoring summary panel ----
  world.state.scores[TEAM_CRIMSON] = 1;
  world.state.scores[TEAM_GOLD] = 0;
  world.state.endHistory.push({ end: 1, team: TEAM_CRIMSON, points: 1, crimson: 1, gold: 0 });
  world.startEnd(2, TEAM_GOLD);

  // Place a dramatic realistic End 2 finish where several stones crowd the 4-ft & 8-ft rings
  world.placeStone(TEAM_CRIMSON, SHEET.teeX - 10, -14, 0.5);
  world.placeStone(TEAM_CRIMSON, SHEET.teeX + 26, 28, -1.2);
  world.placeStone(TEAM_GOLD, SHEET.teeX - 42, 48, 2.0);
  world.placeStone(TEAM_CRIMSON, SHEET.teeX + 60, -44, -0.6);
  world.placeStone(TEAM_GOLD, SHEET.teeX - 78, -32, 1.1);
  world.placeStone(TEAM_GOLD, SHEET.teeX + 34, 86, 0.2);
  world.placeStone(TEAM_CRIMSON, SHEET.teeX - 108, 66, -1.7);
  world.placeStone(TEAM_GOLD, SHEET.farHogX + 78, -16, 1.5);

  world.state.stonesLeft[TEAM_CRIMSON] = 0;
  world.state.stonesLeft[TEAM_GOLD] = 0;

  // Score the end through the real scoring function
  const result = computeEndScore(world.state.stones);
  if (result.team !== -1) {
    world.state.scores[result.team] += result.points;
  }
  const nextHammer = result.team === TEAM_CRIMSON ? TEAM_GOLD : result.team === TEAM_GOLD ? TEAM_CRIMSON : world.state.hammer;
  world.state.lastEndResult = { ...result, nextHammer };
  world.state.endHistory.push({
    end: 2,
    team: result.team,
    points: result.points,
    crimson: result.team === TEAM_CRIMSON ? result.points : 0,
    gold: result.team === TEAM_GOLD ? result.points : 0,
  });
  world.state.phase = PHASE_END;
  world.state.noticeTimer = 0;
  // Slightly step sparkle particles once so celebratory dots appear subtly
  for (let i = 0; i < result.scoringStones.length; i += 1) {
    const st = result.scoringStones[i];
    for (let k = 0; k < 6; k += 1) {
      const ang = (k / 6) * Math.PI * 2 + random() * 0.2;
      world.spawnParticle(
        st.x + Math.cos(ang) * 20,
        st.y + Math.sin(ang) * 20,
        Math.cos(ang) * 18,
        Math.sin(ang) * 18,
        0.5,
        2.4,
        2,
        result.team === TEAM_CRIMSON ? '#ff8b96' : '#ffe07d'
      );
    }
  }
  // Position camera slightly right of tee so the left-side summary panel frames the house cleanly
  world.snapCamera({ x: 1035, y: 0, zoom: 1.44 });
  return { screen: SCREEN_PLAY, muted: false };
}
