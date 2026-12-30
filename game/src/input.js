// Unified keyboard, mouse, and touch input for Granite & Gold: Curling Club.
// Keeps UI clicks separate from stone-throwing holds, supports crosswise mouse sweeping,
// and cleanly releases all held states on window blur.

export const ACT_CONFIRM = 1;
export const ACT_PAUSE = 2;
export const ACT_MUTE = 4;
export const ACT_RESTART = 8;
export const ACT_CURL_LEFT = 16;
export const ACT_CURL_RIGHT = 32;
export const ACT_SWEEP_TAP = 64;
export const ACT_HELP = 128;
export const ACT_RECORDS = 256;

const KEY_CURL_LEFT = new Set(['KeyA', 'ArrowLeft']);
const KEY_CURL_RIGHT = new Set(['KeyD', 'ArrowRight']);
const KEY_AIM_UP = new Set(['KeyQ', 'KeyW', 'ArrowUp']);
const KEY_AIM_DOWN = new Set(['KeyE']);
const KEY_SWEEP = new Set(['KeyS', 'ArrowDown']);
const KEY_CONFIRM = new Set(['Space', 'Enter']);
const KEY_PAUSE = new Set(['KeyP', 'Escape']);
const KEY_MUTE = new Set(['KeyM']);
const KEY_RESTART = new Set(['KeyR']);

export function createInput(canvas, viewTransform) {
  let actions = 0;
  let spaceHeld = false;
  let pointerDown = false;
  let pointerStartedCharge = false;
  let sweepKeyHeld = false;
  let aimUpHeld = false;
  let aimDownHeld = false;

  let pointerX = 640;
  let pointerY = 360;
  let pointerInside = false;
  let pointerMoved = false;
  let lastSweepX = 0;
  let lastSweepY = 0;
  let swipeAccum = 0;

  let pendingPointerDown = null; // { x, y } for UI hit-testing in main loop
  let pendingPointerUp = false;

  function toViewCoords(clientX, clientY) {
    const rect = canvas.getBoundingClientRect();
    const dpr = window.devicePixelRatio || 1;
    const cx = (clientX - rect.left) * dpr;
    const cy = (clientY - rect.top) * dpr;
    return viewTransform.canvasToView(cx, cy);
  }

  window.addEventListener('keydown', (e) => {
    if (KEY_CURL_LEFT.has(e.code)) {
      if (!e.repeat) actions |= ACT_CURL_LEFT;
    } else if (KEY_CURL_RIGHT.has(e.code)) {
      if (!e.repeat) actions |= ACT_CURL_RIGHT;
    } else if (KEY_AIM_UP.has(e.code)) {
      aimUpHeld = true;
    } else if (KEY_AIM_DOWN.has(e.code)) {
      aimDownHeld = true;
    } else if (KEY_SWEEP.has(e.code)) {
      sweepKeyHeld = true;
      if (!e.repeat) actions |= ACT_SWEEP_TAP;
    } else if (KEY_CONFIRM.has(e.code)) {
      if (e.code === 'Space') spaceHeld = true;
      if (!e.repeat) actions |= ACT_CONFIRM;
    } else if (KEY_PAUSE.has(e.code)) {
      if (!e.repeat) actions |= ACT_PAUSE;
    } else if (KEY_MUTE.has(e.code)) {
      if (!e.repeat) actions |= ACT_MUTE;
    } else if (KEY_RESTART.has(e.code)) {
      if (!e.repeat) actions |= ACT_RESTART;
    } else if (e.code === 'KeyH') {
      if (!e.repeat) actions |= ACT_HELP;
    } else if (e.code === 'KeyL') {
      if (!e.repeat) actions |= ACT_RECORDS;
    } else {
      return;
    }
    e.preventDefault();
  });

  window.addEventListener('keyup', (e) => {
    if (KEY_AIM_UP.has(e.code)) aimUpHeld = false;
    else if (KEY_AIM_DOWN.has(e.code)) aimDownHeld = false;
    else if (KEY_SWEEP.has(e.code)) sweepKeyHeld = false;
    else if (e.code === 'Space') spaceHeld = false;
  });

  window.addEventListener('blur', () => {
    spaceHeld = false;
    pointerDown = false;
    pointerStartedCharge = false;
    sweepKeyHeld = false;
    aimUpHeld = false;
    aimDownHeld = false;
    swipeAccum = 0;
  });

  canvas.addEventListener('pointermove', (e) => {
    const pt = toViewCoords(e.clientX, e.clientY);
    if (pointerInside) {
      const dy = Math.abs(pt.y - lastSweepY);
      const dx = Math.abs(pt.x - lastSweepX);
      // Side-to-side sweeping motion adds brush energy
      const energy = (dy * 1.15 + dx * 0.35) / 88;
      if (energy > 0.015) swipeAccum = Math.min(1.0, swipeAccum + energy);
    }
    lastSweepX = pt.x;
    lastSweepY = pt.y;
    pointerX = pt.x;
    pointerY = pt.y;
    pointerInside = true;
    pointerMoved = true;
  });

  canvas.addEventListener('pointerleave', () => {
    pointerInside = false;
  });

  canvas.addEventListener('pointerdown', (e) => {
    if (e.button !== undefined && e.button !== 0) return;
    const pt = toViewCoords(e.clientX, e.clientY);
    pointerX = pt.x;
    pointerY = pt.y;
    lastSweepX = pt.x;
    lastSweepY = pt.y;
    pointerInside = true;
    pointerDown = true;
    pendingPointerDown = { x: pt.x, y: pt.y };
    e.preventDefault();
  });

  window.addEventListener('pointerup', () => {
    if (pointerDown) {
      pointerDown = false;
      pendingPointerUp = true;
    }
  });

  return {
    takeActions() {
      const taken = actions;
      actions = 0;
      return taken;
    },
    takePointerDown() {
      const p = pendingPointerDown;
      pendingPointerDown = null;
      return p;
    },
    takePointerUp() {
      const u = pendingPointerUp;
      pendingPointerUp = false;
      return u;
    },
    takeSwipePulse() {
      const s = swipeAccum;
      swipeAccum = 0;
      return s;
    },
    consumePointerMoved() {
      const m = pointerMoved;
      pointerMoved = false;
      return m;
    },
    getPointer() {
      return { x: pointerX, y: pointerY, inside: pointerInside };
    },
    isSpaceHeld() {
      return spaceHeld;
    },
    isPointerDown() {
      return pointerDown;
    },
    setPointerCharge(active) {
      pointerStartedCharge = active;
    },
    isPointerCharge() {
      return pointerStartedCharge;
    },
    isSweepHeld() {
      return sweepKeyHeld;
    },
    aimKeyDir() {
      return (aimDownHeld ? 1 : 0) - (aimUpHeld ? 1 : 0);
    },
  };
}
