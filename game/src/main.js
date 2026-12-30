// Boot, fixed-timestep loop, AI turn state machine, UI button interaction,
// accessibility announcements, and synchronous ?shot=start|play|end renderer.
import { SHEET, STEP, STONE, TEAM_CRIMSON, TEAM_GOLD, TEAM_NAMES } from './config.js';
import { createRandom } from './random.js';
import { createAI } from './ai.js';
import { createAudio } from './audio.js';
import {
  EVT_COLLIDE,
  EVT_END_DONE,
  EVT_HOG,
  EVT_MATCH_DONE,
  EVT_OUT,
  EVT_STOP,
  PHASE_AIM,
  PHASE_END,
  PHASE_OVER,
  PHASE_SLIDE,
  createWorld,
} from './world.js';
import {
  ACT_CONFIRM,
  ACT_CURL_LEFT,
  ACT_CURL_RIGHT,
  ACT_HELP,
  ACT_MUTE,
  ACT_PAUSE,
  ACT_RESTART,
  ACT_RECORDS,
  ACT_SWEEP_TAP,
  createInput,
} from './input.js';
import {
  SCREEN_BRACKET,
  SCREEN_OVER,
  SCREEN_PAUSED,
  SCREEN_PLAY,
  SCREEN_RECORDS,
  SCREEN_TITLE,
  createRenderer,
} from './render.js';
import { stageShot } from './shots.js';
import {
  emptyRecords,
  loadRecords,
  loadTournament,
  saveRecords,
  saveTournament,
  TUTORIAL_KEY,
} from './club.js';

const MAX_FRAME = 0.25;
const OPPONENTS = [
  { name: 'Mara MacLeod', title: 'QUARTERFINAL · THE STONEWALL', color: '#e8a884', difficulty: 0.82 },
  { name: 'Theo Frost', title: 'SEMIFINAL · THE TACTICIAN', color: '#98d6f1', difficulty: 1.18 },
  { name: 'Avery North', title: 'FINAL · THE SKIP', color: '#d8b8ff', difficulty: 1.52 },
];

const params = new URLSearchParams(window.location.search);
const shotName = params.get('shot');
const seedParam = Number.parseInt(params.get('seed') ?? '', 10);
const seed = Number.isInteger(seedParam) ? seedParam : Math.floor(Math.random() * 4294967296);

const canvas = document.getElementById('game');
const statusEl = document.getElementById('status');
const random = createRandom(seed);
const world = createWorld(random);
const ai = createAI(random);
const renderer = createRenderer(canvas);
const audio = createAudio();

function announce(msg) {
  if (statusEl) statusEl.textContent = msg;
}

/** Synchronous single-frame render for automated screenshots (no rAF loop dependency). */
function runShot(name) {
  const scene = stageShot(name, world, random);
  renderer.resize();
  renderer.draw(world.state, scene.screen, { muted: scene.muted, hoverId: null });
  window.__shotReady = true;
}

function hitTestButton(buttons, pt) {
  for (let i = 0; i < buttons.length; i += 1) {
    const b = buttons[i];
    if (pt.x >= b.x && pt.x <= b.x + b.w && pt.y >= b.y && pt.y <= b.y + b.h) {
      return b.id;
    }
  }
  return null;
}

function runGame() {
  const input = createInput(canvas, { canvasToView: renderer.canvasToView });
  let screen = SCREEN_TITLE;
  let accumulator = 0;
  let last = performance.now();
  let hoverId = null;
  let spaceChargeActive = false;
  let gameMode = 'quick';
  let transitionTimer = 0;
  let records = emptyRecords();
  let tournament = null;
  let tutorialOpen = false;
  let tutorialStep = 0;
  let storage = null;
  try {
    storage = window.localStorage;
    records = loadRecords(storage);
    tournament = loadTournament(storage);
    tutorialOpen = storage.getItem(TUTORIAL_KEY) !== 'done';
  } catch {
    announce('Local club records are unavailable in this browser session.');
  }
  world.state.tournamentStatus = tournament?.status || '';
  world.state.tutorialOpen = false;
  world.state.tutorialStep = 0;

  // AI turn orchestration state
  let aiPlan = null;       // { angle, power, spin, label, intendedTargetX }
  let aiTimer = 0;
  let aiPhase = 'idle';    // 'idle' | 'aim' | 'charge'

  // Seed showcase stones behind the live title screen
  stageShot('start', world, random);
  screen = SCREEN_TITLE;
  if (!shotName && tutorialOpen) world.state.tutorialOpen = true;

  function setScreen(next) {
    screen = next;
    transitionTimer = 0.26;
  }

  function persistTournament() {
    if (!storage || !tournament) return;
    try {
      saveTournament(storage, tournament);
      world.state.tournamentStatus = tournament.status;
    } catch {
      announce('Unable to save tournament progress in local storage.');
    }
  }

  function persistRecords() {
    if (!storage) return;
    try {
      saveRecords(storage, records);
    } catch {
      announce('Unable to save club records in local storage.');
    }
  }

  function closeTutorial() {
    tutorialOpen = false;
    world.state.tutorialOpen = false;
    if (storage) {
      try {
        storage.setItem(TUTORIAL_KEY, 'done');
      } catch {
        announce('Tutorial closed, but this browser could not remember it.');
      }
    }
  }

  function clearCharge() {
    world.state.charging = false;
    spaceChargeActive = false;
    input.setPointerCharge(false);
  }

  function startMatch(mode = 'quick') {
    audio.unlock();
    audio.playClick(660);
    gameMode = mode;
    if (mode === 'tournament') {
      if (!tournament || tournament.status === 'champion' || tournament.status === 'eliminated') {
        tournament = { round: 0, status: 'active', wins: 0, opponent: OPPONENTS[0].name };
      } else if (tournament.status === 'advance') {
        tournament.round += 1;
        tournament.status = 'active';
      }
      tournament.opponent = OPPONENTS[tournament.round].name;
      persistTournament();
    }
    world.resetMatch();
    world.state.tournamentStatus = mode === 'tournament' ? tournament?.status || '' : '';
    world.snapCamera();
    aiPlan = null;
    aiPhase = 'idle';
    clearCharge();
    setScreen(SCREEN_PLAY);
    accumulator = 0;
    announce(mode === 'tournament'
      ? `${OPPONENTS[tournament.round].title}: playing against ${OPPONENTS[tournament.round].name}.`
      : 'Granite & Gold quick match started. End 1 of 4. Your turn.');
  }

  function handleButtonClick(btnId) {
    audio.unlock();
    if (btnId === 'start') {
      startMatch('quick');
      return true;
    }
    if (btnId === 'restart') {
      if (screen === SCREEN_OVER && gameMode === 'tournament') setScreen(SCREEN_BRACKET);
      else startMatch(gameMode);
      return true;
    }
    if (btnId === 'tournament') {
      startMatch('tournament');
      return true;
    }
    if (btnId === 'records') {
      setScreen(SCREEN_RECORDS);
      return true;
    }
    if (btnId === 'title') {
      setScreen(SCREEN_TITLE);
      return true;
    }
    if (btnId === 'tournamentContinue') {
      if (tournament?.status === 'advance') {
        startMatch('tournament');
      }
      return true;
    }
    if (btnId === 'tutorialSkip' || btnId === 'tutorialNext') {
      if (btnId === 'tutorialNext' && tutorialStep < 4) {
        tutorialStep += 1;
        world.state.tutorialStep = tutorialStep;
      } else {
        closeTutorial();
      }
      audio.playClick(620);
      return true;
    }
    if (btnId === 'help') {
      tutorialOpen = true;
      tutorialStep = 0;
      world.state.tutorialOpen = true;
      world.state.tutorialStep = 0;
      return true;
    }
    if (btnId === 'resume') {
      audio.playClick(600);
      setScreen(SCREEN_PLAY);
      announce('Resumed.');
      return true;
    }
    if (btnId === 'pause') {
      audio.playClick(520);
      if (screen === SCREEN_PLAY) {
        clearCharge();
        setScreen(SCREEN_PAUSED);
        announce('Paused.');
      } else if (screen === SCREEN_PAUSED) {
        setScreen(SCREEN_PLAY);
        announce('Resumed.');
      }
      return true;
    }
    if (btnId === 'mute') {
      const m = audio.toggleMute();
      if (!m) audio.playClick(700);
      announce(m ? 'Sound muted.' : 'Sound unmuted.');
      return true;
    }
    if (btnId === 'nextEnd') {
      audio.playClick(680);
      world.advanceAfterEnd();
      aiPlan = null;
      aiPhase = 'idle';
      announce(`End ${world.state.end} started. ${TEAM_NAMES[world.state.hammer]} holds Hammer.`);
      return true;
    }
    if (btnId === 'curlLeft') {
      if (world.state.phase === PHASE_AIM && world.state.turn === TEAM_CRIMSON) {
        world.state.aimSpin = -1;
        audio.playClick(540);
      }
      return true;
    }
    if (btnId === 'curlRight') {
      if (world.state.phase === PHASE_AIM && world.state.turn === TEAM_CRIMSON) {
        world.state.aimSpin = 1;
        audio.playClick(640);
      }
      return true;
    }
    return false;
  }

  function deliverPlayerStone() {
    if (world.state.phase !== PHASE_AIM || world.state.turn !== TEAM_CRIMSON) return;
    const pwr = world.state.power;
    if (world.deliverStone(world.state.aimAngle, pwr, world.state.aimSpin)) {
      audio.playRelease(pwr);
      announce(`Delivered stone at ${Math.round(pwr * 100)}% power.`);
    }
    world.state.charging = false;
    spaceChargeActive = false;
    input.setPointerCharge(false);
  }

  function updateAimFromPointer() {
    if (screen !== SCREEN_PLAY || world.state.phase !== PHASE_AIM || world.state.turn !== TEAM_CRIMSON) return;
    if (world.state.charging) return;
    const ptr = input.getPointer();
    if (!ptr.inside) return;
    // Ignore pointer hovering inside the top HUD or bottom dock
    if (ptr.y < 76 || ptr.y > 638) return;
    const wp = renderer.viewToWorld(ptr.x, ptr.y, world.state.cam);
    if (wp.x > SHEET.releaseX + 20) {
      const ang = Math.atan2(wp.y, wp.x - SHEET.releaseX);
      world.state.aimAngle = Math.max(-STONE.maxAimAngle, Math.min(STONE.maxAimAngle, ang));
    }
  }

  function handleActions() {
    const acts = input.takeActions();
    const ptrDown = input.takePointerDown();
    const ptrUp = input.takePointerUp();
    const ptr = input.getPointer();
    if (acts & ACT_HELP) {
      if (tutorialOpen) closeTutorial();
      else if (screen !== SCREEN_RECORDS && screen !== SCREEN_BRACKET) {
        tutorialOpen = true;
        tutorialStep = 0;
        world.state.tutorialOpen = true;
        world.state.tutorialStep = 0;
      }
    }
    if ((acts & ACT_RECORDS) && screen === SCREEN_TITLE && !tutorialOpen) {
      setScreen(SCREEN_RECORDS);
      return;
    }
    const buttons = renderer.getButtons(screen, world.state);
    hoverId = hitTestButton(buttons, ptr);

    if (tutorialOpen) {
      if (ptrDown) {
        const tutorialButtons = buttons.filter((button) => button.id === 'tutorialNext' || button.id === 'tutorialSkip');
        const tutorialButton = hitTestButton(tutorialButtons, ptrDown);
        if (tutorialButton === 'tutorialNext' || tutorialButton === 'tutorialSkip') handleButtonClick(tutorialButton);
      } else if (acts & ACT_CONFIRM) {
        handleButtonClick('tutorialNext');
      }
      canvas.style.cursor = hoverId ? 'pointer' : 'default';
      return;
    }

    if (acts & ACT_MUTE) {
      audio.unlock();
      const m = audio.toggleMute();
      if (!m) audio.playClick(700);
      announce(m ? 'Sound muted.' : 'Sound unmuted.');
    }

    if (acts & ACT_PAUSE) {
      if (screen === SCREEN_PLAY && world.state.phase !== PHASE_OVER) {
        audio.playClick(520);
        clearCharge();
        setScreen(SCREEN_PAUSED);
        announce('Paused.');
        return;
      }
      if (screen === SCREEN_PAUSED) {
        audio.playClick(600);
        setScreen(SCREEN_PLAY);
        announce('Resumed.');
        return;
      }
    }

    if (acts & ACT_RESTART && (screen === SCREEN_OVER || screen === SCREEN_PAUSED || world.state.phase === PHASE_OVER)) {
      if (screen === SCREEN_OVER && gameMode === 'tournament') setScreen(SCREEN_BRACKET);
      else startMatch(gameMode);
      return;
    }

    // Handle pointer clicks on UI buttons first so they never trigger stone charging
    if (ptrDown) {
      audio.unlock();
      const clickedBtn = hitTestButton(buttons, ptrDown);
      if (clickedBtn) {
        handleButtonClick(clickedBtn);
        return;
      }
      if (screen === SCREEN_PLAY && world.state.phase === PHASE_AIM && world.state.turn === TEAM_CRIMSON) {
        // Click inside curling sheet / power bar area starts charging
        if (ptrDown.y >= 74 && ptrDown.y <= 708) {
          world.state.charging = true;
          world.state.chargeDir = 1;
          world.state.power = 0.14;
          input.setPointerCharge(true);
        }
      }
    }

    // Release pointer-charged stone
    if (ptrUp && input.isPointerCharge()) {
      if (screen === SCREEN_PLAY && world.state.phase === PHASE_AIM && world.state.turn === TEAM_CRIMSON && world.state.charging) {
        deliverPlayerStone();
      } else {
        input.setPointerCharge(false);
        world.state.charging = false;
      }
    }

    // Keyboard confirms (Space / Enter)
    if (acts & ACT_CONFIRM) {
      audio.unlock();
      if (screen === SCREEN_TITLE || screen === SCREEN_OVER || world.state.phase === PHASE_OVER) {
        if (screen === SCREEN_TITLE && tournament && ['active', 'advance'].includes(tournament.status)) {
          startMatch('tournament');
        } else if (screen === SCREEN_OVER && gameMode === 'tournament') {
          setScreen(SCREEN_BRACKET);
        } else {
          startMatch('quick');
        }
        return;
      }
      if (screen === SCREEN_PAUSED) {
        setScreen(SCREEN_PLAY);
        announce('Resumed.');
        return;
      }
      if (world.state.phase === PHASE_END) {
        handleButtonClick('nextEnd');
        return;
      }
      if (screen === SCREEN_PLAY && world.state.phase === PHASE_AIM && world.state.turn === TEAM_CRIMSON && !world.state.charging) {
        world.state.charging = true;
        world.state.chargeDir = 1;
        world.state.power = 0.14;
        spaceChargeActive = true;
      }
    }

    // Release Space-charged stone
    if (spaceChargeActive && !input.isSpaceHeld()) {
      deliverPlayerStone();
    }

    // Curl direction toggles (A/D or Left/Right arrow keys)
    if (screen === SCREEN_PLAY && world.state.phase === PHASE_AIM && world.state.turn === TEAM_CRIMSON) {
      if (acts & ACT_CURL_LEFT) {
        world.state.aimSpin = -1;
        audio.playClick(540);
      } else if (acts & ACT_CURL_RIGHT) {
        world.state.aimSpin = 1;
        audio.playClick(640);
      }
    }

    // One-shot sweep burst when player taps S
    if (acts & ACT_SWEEP_TAP && screen === SCREEN_PLAY && world.state.phase === PHASE_SLIDE && world.state.turn === TEAM_CRIMSON) {
      world.addSweepImpulse(STONE.sweepPulse);
    }

    if (input.consumePointerMoved()) {
      updateAimFromPointer();
    }

    // Update cursor affordance
    canvas.style.cursor = hoverId ? 'pointer' : (screen === SCREEN_PLAY && world.state.phase === PHASE_AIM && world.state.turn === TEAM_CRIMSON ? 'crosshair' : 'default');
  }

  function stepAI(dt) {
    if (world.state.phase !== PHASE_AIM || world.state.turn !== TEAM_GOLD) {
      aiPhase = 'idle';
      return;
    }
    if (aiPhase === 'idle') {
      const opponent = gameMode === 'tournament' ? OPPONENTS[tournament?.round || 0] : null;
      aiPlan = ai.chooseShot(world.state, opponent?.difficulty || 1);
      world.state.aimSpin = aiPlan.spin;
      world.state.charging = false;
      aiTimer = 0.72;
      aiPhase = 'aim';
      world.setNotice(`${opponent ? opponent.name : 'Gold (AI)'} lining up a ${aiPlan.label}...`, 'info', 1.2);
    } else if (aiPhase === 'aim') {
      // Smoothly swing AI aim line into place
      const lerp = 1 - Math.exp(-7 * dt);
      world.state.aimAngle += (aiPlan.angle - world.state.aimAngle) * lerp;
      world.state.power += (aiPlan.power - world.state.power) * lerp;
      aiTimer -= dt;
      if (aiTimer <= 0) {
        aiPhase = 'charge';
        aiTimer = 0.48;
      }
    } else if (aiPhase === 'charge') {
      aiTimer -= dt;
      if (aiTimer <= 0) {
        if (world.deliverStone(aiPlan.angle, aiPlan.power, aiPlan.spin)) {
          audio.playRelease(aiPlan.power);
          announce(`${gameMode === 'tournament' && tournament ? OPPONENTS[tournament.round].name : 'Gold'} delivered a ${aiPlan.label}.`);
        }
        aiPhase = 'idle';
      }
    }
  }

  function stepSimulation(dt) {
    if (screen !== SCREEN_PLAY) {
      audio.updateLoops(0, 0, 0);
      return;
    }

    // Fine keyboard aiming (Q/E or W/Up)
    if (world.state.phase === PHASE_AIM && world.state.turn === TEAM_CRIMSON) {
      const aimDir = input.aimKeyDir();
      if (aimDir !== 0) {
        world.state.aimAngle = Math.max(-STONE.maxAimAngle, Math.min(STONE.maxAimAngle, world.state.aimAngle + aimDir * 0.24 * dt));
      }
    }

    stepAI(dt);

    // Prepare sweep input for current step
    let sweepInput = null;
    if (world.state.phase === PHASE_SLIDE) {
      if (world.state.turn === TEAM_CRIMSON) {
        const swipe = input.takeSwipePulse();
        sweepInput = {
          hold: input.isPointerDown() || input.isSweepHeld(),
          pulse: swipe * 0.65,
        };
      } else if (aiPlan) {
        const active = world.getActiveStone();
        sweepInput = {
          hold: ai.shouldSweep(world.state, active, aiPlan.intendedTargetX),
          pulse: 0,
        };
      }
    } else {
      input.takeSwipePulse();
    }

    const events = world.step(dt, sweepInput);

    // Update continuous WebAudio loops
    let maxSpd = 0;
    for (let i = 0; i < world.state.stones.length; i += 1) {
      const s = world.state.stones[i];
      if (s.active && !s.removing) {
        const spd = Math.hypot(s.vx, s.vy);
        if (spd > maxSpd) maxSpd = spd;
      }
    }
    audio.updateLoops(maxSpd, world.state.sweepAmount, world.state.broomPhase);

    if (events & EVT_COLLIDE) {
      audio.playCollide(world.state.lastCollisionSpeed);
    }
    if ((events & EVT_OUT) || (events & EVT_HOG)) {
      audio.playOut();
      if (events & EVT_OUT && world.state.noticeText.startsWith('Takeout!')) audio.playCrowdCheer(0.7);
    }
    if (events & EVT_END_DONE) {
      const res = world.state.lastEndResult;
      if (res) {
        audio.playScoreChime(res.points, res.team === TEAM_CRIMSON);
        if (res.points > 0) audio.playCrowdCheer(Math.min(1, 0.45 + res.points * 0.13));
        if (res.team === -1) announce(`End ${world.state.end} complete. Blank end.`);
        else announce(`End ${world.state.end} complete. ${TEAM_NAMES[res.team]} scores ${res.points}.`);
      }
    }
    if (events & EVT_MATCH_DONE) {
      setScreen(SCREEN_OVER);
      const won = world.state.scores[TEAM_CRIMSON] > world.state.scores[TEAM_GOLD];
      records.matchesWon += won ? 1 : 0;
      records.matchesLost += won ? 0 : 1;
      records.endsWon += world.state.endHistory.filter((end) => end.team === TEAM_CRIMSON).length;
      records.totalPoints += world.state.scores[TEAM_CRIMSON];
      records.bestEndScore = Math.max(
        records.bestEndScore,
        ...world.state.endHistory.map((end) => end.crimson)
      );
      records.takeoutsMade += world.state.matchStats.takeouts[TEAM_CRIMSON];
      if (gameMode === 'tournament' && tournament) {
        records.bestTournamentRound = Math.max(records.bestTournamentRound, tournament.round + 1);
        if (won) {
          tournament.wins += 1;
          if (tournament.round === 2) {
            tournament.status = 'champion';
            records.tournamentTitles += 1;
          } else {
            tournament.status = 'advance';
          }
        } else {
          tournament.status = 'eliminated';
        }
        persistTournament();
      }
      persistRecords();
      audio.playMatchFanfare(won);
      announce(gameMode === 'tournament'
        ? (tournament?.status === 'champion' ? 'Tournament champion! The cup is yours.'
          : tournament?.status === 'advance' ? 'Round won. Advance to the next tournament match.'
            : `${OPPONENTS[tournament?.round || 0].name} eliminated you from the tournament.`)
        : `Match complete. Crimson ${world.state.scores[TEAM_CRIMSON]}, Gold ${world.state.scores[TEAM_GOLD]}.`);
    }
    void EVT_STOP;
  }

  function frame(now) {
    requestAnimationFrame(frame);
    const dt = Math.min((now - last) / 1000, MAX_FRAME);
    last = now;
    accumulator += dt;
    handleActions();

    if (screen === SCREEN_PLAY) {
      while (accumulator >= STEP) {
        stepSimulation(STEP);
        accumulator -= STEP;
      }
    } else {
      accumulator = 0;
      audio.updateLoops(0, 0, 0);
    }

    if (transitionTimer > 0) transitionTimer = Math.max(0, transitionTimer - dt);
    const fadeAlpha = transitionTimer > 0
      ? 1 - Math.abs(transitionTimer - 0.13) / 0.13
      : 0;
    const opponent = gameMode === 'tournament' && tournament ? OPPONENTS[tournament.round] : null;
    renderer.draw(world.state, screen, {
      muted: audio.isMuted(),
      hoverId,
      time: now / 1000,
      mode: gameMode,
      opponent,
      tournament,
      opponents: OPPONENTS,
      records,
      tutorialOpen,
      tutorialStep,
      fadeAlpha,
    });
  }

  document.addEventListener('visibilitychange', () => {
    if (document.hidden && screen === SCREEN_PLAY && world.state.phase !== PHASE_OVER) {
      clearCharge();
      setScreen(SCREEN_PAUSED);
      audio.updateLoops(0, 0, 0);
      announce('Paused.');
    }
  });

  announce('Granite & Gold: Curling Club. Choose Quick Match or Tournament; press H for help and L for records.');
  requestAnimationFrame(frame);
}

if (shotName) runShot(shotName);
else runGame();
