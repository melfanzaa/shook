import Matter from 'matter-js';
import { isDusty } from './store.js';
import { VESSELS, G, W, T, E, O, setGlassDark } from './vessels.js';

const { Engine, Bodies, Body, Composite, Events } = Matter;

/*
 * Everything here is in "jar units": the jar body is ~236 units wide.
 * Physics runs in the jar's own frame, so the glass walls never move.
 * When the jar is dragged, shaken or tilted, we turn that into an
 * inertial push plus a rotated gravity vector on the papers.
 *
 * A "slip" is a paper outside the physics world: the sheet you see
 * folding before it drops in, or rising and unfolding when revealed.
 */

export const SHAPE = {
  hw: 118, // outer half width of the body
  nw: 76, // outer half width of the neck
  bottom: 150,
  shoulderY: -66,
  neckY: -122,
  lipTop: -142,
  r: 40, // bottom corner radius
  glass: 6, // wall thickness
  base: 16, // thick glass base
};

const STEP_MS = 1000 / 120;
const GRAVITY = 1.5; // in Matter gravity units (1 = 1000 units/s²)
const G_UNITS = 1000;
// One sticky-note colour per platform.
const PLATFORM_COLORS = {
  X: '#FFE27A',
  Threads: '#FFB3C1',
  Instagram: '#FFC48A',
  TikTok: '#A9D8F5',
};
const colorFor = (platform) => PLATFORM_COLORS[platform] ?? PLATFORM_COLORS.X;
// A dusty note: its colour mixed 45% toward a dull paper grey.
function dusted(hex) {
  const n = parseInt(hex.slice(1), 16);
  const mix = (c, g) => Math.round(c + (g - c) * 0.45);
  const r = mix(n >> 16, 0xd8), g = mix((n >> 8) & 255, 0xd5), b = mix(n & 255, 0xcd);
  return `#${((1 << 24) | (r << 16) | (g << 8) | b).toString(16).slice(1)}`;
}
const paperColor = (idea) => (isDusty(idea) ? dusted(colorFor(idea.platform)) : colorFor(idea.platform));
const INK = '#2B2B2B';
const HAND = '"Shantell Sans", "Comic Sans MS", cursive';
const PAPER_RADIUS = 0.8; // sticky notes have near-square corners
const MAX_LINES = 6;
const LINE_GAP = 11;
const PRESENT_Y = -58; // where a sheet sits when shown in front of the jar
const CORK_LIFT = 50;

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const lerp = (a, b, t) => a + (b - a) * t;
const ease = {
  linear: (t) => t,
  out: (t) => 1 - Math.pow(1 - t, 3),
  in: (t) => t * t * t,
  inOut: (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2),
};

function cubic(p0, p1, p2, p3, t) {
  const u = 1 - t;
  const a = u * u * u, b = 3 * u * u * t, c = 3 * u * t * t, d = t * t * t;
  return { x: a * p0.x + b * p1.x + c * p2.x + d * p3.x, y: a * p0.y + b * p1.y + c * p2.y + d * p3.y };
}

// Closed jar outline, traversed: top (L→R), right side down, bottom (R→L), left side up.
function outline({ hw, nw, bottom, r, top, shoulderY, neckY }) {
  const pts = [{ x: -nw, y: top }, { x: nw, y: top }];
  if (top < neckY) pts.push({ x: nw, y: neckY });
  const N = 14;
  for (let i = 1; i <= N; i++) {
    pts.push(cubic({ x: nw, y: neckY }, { x: nw, y: neckY + 22 }, { x: hw, y: shoulderY - 34 }, { x: hw, y: shoulderY }, i / N));
  }
  pts.push({ x: hw, y: bottom - r });
  for (let i = 1; i <= 10; i++) {
    const a = (i / 10) * (Math.PI / 2);
    pts.push({ x: hw - r + r * Math.cos(a), y: bottom - r + r * Math.sin(a) });
  }
  pts.push({ x: -hw + r, y: bottom });
  for (let i = 1; i <= 10; i++) {
    const a = Math.PI / 2 + (i / 10) * (Math.PI / 2);
    pts.push({ x: -hw + r + r * Math.cos(a), y: bottom - r + r * Math.sin(a) });
  }
  pts.push({ x: -hw, y: shoulderY });
  for (let i = 1; i <= N; i++) {
    pts.push(cubic({ x: -hw, y: shoulderY }, { x: -hw, y: shoulderY - 34 }, { x: -nw, y: neckY + 22 }, { x: -nw, y: neckY }, i / N));
  }
  return pts;
}

function toPath(pts) {
  const p = new Path2D();
  pts.forEach((pt, i) => (i ? p.lineTo(pt.x, pt.y) : p.moveTo(pt.x, pt.y)));
  p.closePath();
  return p;
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function wrapText(ctx, text, maxW, maxLines) {
  const lines = [];
  let line = '';
  for (const word of text.split(/\s+/)) {
    const test = line ? `${line} ${word}` : word;
    if (ctx.measureText(test).width <= maxW || !line) line = test;
    else {
      lines.push(line);
      line = word;
    }
  }
  if (line) lines.push(line);
  if (lines.length > maxLines) {
    lines.length = maxLines;
    let last = lines[maxLines - 1];
    while (last.length && ctx.measureText(`${last}…`).width > maxW) last = last.slice(0, -1);
    lines[maxLines - 1] = `${last.trimEnd()}…`;
  }
  return lines;
}

const S = SHAPE;
const OUTER = outline({ ...S, top: S.lipTop });
const INNER = outline({
  hw: S.hw - S.glass,
  nw: S.nw - S.glass,
  bottom: S.bottom - S.base,
  r: S.r - S.glass,
  top: S.neckY,
  shoulderY: S.shoulderY,
  neckY: S.neckY,
});

// The glass jar is the one with a cork; jar.js draws it itself.
const JAR = {
  id: 'jar',
  name: 'Glass jar',
  tab: 'Jar',
  hw: S.hw,
  lipTop: S.lipTop,
  entryY: S.neckY + 16,
  lid: true,
  outer: OUTER,
  inner: INNER,
  spawnX: 80,
};
export const CONTAINERS = [JAR, ...VESSELS];
const byId = (id) => CONTAINERS.find((v) => v.id === id) ?? JAR;

export class JarScene {
  constructor(
    canvas,
    { reducedMotion = false, onCollide = () => {}, onEvent = () => {}, onRevealTap = () => {}, onShaken = () => {} } = {}
  ) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.reduced = reducedMotion;
    this.onCollide = onCollide;
    this.onEvent = onEvent;
    this.onRevealTap = onRevealTap;
    this.onShaken = onShaken;
    // How hard the jar has been shaken since it last sat still.
    this.agitation = 0;
    this.calmFor = 0;

    this.v = JAR;
    this.outerPath = toPath(OUTER);
    this.innerPath = toPath(INNER);

    // Jar pose, relative to its resting spot.
    this.jar = { x: 0, y: 0, vx: 0, vy: 0, a: 0, va: 0 };
    this.cork = { y: 0, a: 0 };
    this.drag = null;
    this.shakeStart = -1;
    this.motion = { x: 0, y: 0 }; // phone linear acceleration, m/s², screen axes

    // Timeline. timeScale = 0.1 replays everything (physics included) at a tenth of the speed.
    this.timeScale = 1;
    this.clock = 0;
    this.simTime = 0;
    this.tasks = [];
    this.slip = null; // the sheet being animated outside the physics world
    this.revealed = null; // the sheet currently shown in front of the jar
    this.focus = ''; // a platform: only its notes come out; the rest fade back
    this.busy = false;

    this.engine = Engine.create({ enableSleeping: false });
    this.engine.positionIterations = 10;
    this.engine.velocityIterations = 8;
    this.engine.gravity.scale = 0.001;
    this.engine.gravity.y = GRAVITY;
    this.buildWalls();
    this.papers = [];

    Events.on(this.engine, 'collisionStart', (e) => this.handleCollisions(e));

    this.corkPattern = this.makeCorkPattern();
    this.grain = this.makeGrain();
    this.resize();
    this.bindPointer();

    this.acc = 0;
    this.last = performance.now();
    this.running = true;
    this.loop = this.loop.bind(this);
    requestAnimationFrame(this.loop);
  }

  /* ---------- setup ---------- */

  buildWalls() {
    const T = 60;
    const walls = [];
    const inner = this.v.inner;
    for (let i = 0; i < inner.length; i++) {
      const a = inner[i];
      const b = inner[(i + 1) % inner.length];
      const dx = b.x - a.x, dy = b.y - a.y;
      const len = Math.hypot(dx, dy);
      if (len < 0.01) continue;
      const nx = dy / len, ny = -dx / len; // outward for this traversal
      walls.push(
        Bodies.rectangle((a.x + b.x) / 2 + (nx * T) / 2, (a.y + b.y) / 2 + (ny * T) / 2, len + 4, T, {
          isStatic: true,
          angle: Math.atan2(dy, dx),
          friction: 0.25,
          restitution: 0.15,
          label: 'glass',
        })
      );
    }
    Composite.add(this.engine.world, walls);
    this.walls = walls;
  }

  // Another container: new walls, and the notes poured back in and settled.
  setVessel(id) {
    const v = byId(id);
    if (v === this.v) return;
    this.v = v;
    if (v === JAR) {
      this.outerPath = toPath(OUTER);
      this.innerPath = toPath(INNER);
    } else {
      this.outerPath = v.outerPath;
      this.innerPath = v.innerPath;
    }
    Composite.remove(this.engine.world, this.walls);
    this.buildWalls();
    this.cork = { y: 0, a: 0 };
    const kept = this.papers.map((b) => b.paper);
    for (const b of this.papers) Composite.remove(this.engine.world, b);
    this.papers = [];
    for (const p of kept) this.pour(p);
    for (let i = 0; i < 360; i++) this.physicsStep(true);
  }

  // A note body at a random spot inside the container.
  pour(p) {
    const body = this.addPaperBody(
      (Math.random() - 0.5) * 2 * this.v.spawnX,
      -40 + Math.random() * 150,
      p.w,
      p.h,
      Math.random() * Math.PI,
      p
    );
    Object.assign(body.paper, { fold: p.fold, flip: p.flip, ink: p.ink });
    return body;
  }

  // One body per open idea. Bodies whose idea is gone are removed.
  setIdeas(ideas, { settle = false } = {}) {
    const keep = new Set(ideas.map((i) => i.id));
    for (const b of [...this.papers]) {
      if (!keep.has(b.paper.id)) this.removePaper(b.paper.id);
    }
    const have = new Set(this.papers.map((b) => b.paper.id));
    for (const idea of ideas) {
      if (have.has(idea.id)) continue;
      const w = 54 + Math.random() * 12;
      const h = 20 + Math.random() * 5;
      this.addPaperBody((Math.random() - 0.5) * 2 * this.v.spawnX, -40 + Math.random() * 150, w, h, Math.random() * Math.PI, {
        ...idea,
        color: paperColor(idea),
      });
    }
    if (settle) for (let i = 0; i < 360; i++) this.physicsStep(true);
  }

  removePaper(id) {
    const i = this.papers.findIndex((b) => b.paper.id === id);
    if (i < 0) return;
    Composite.remove(this.engine.world, this.papers[i]);
    this.papers.splice(i, 1);
  }

  addPaperBody(x, y, w, h, angle, info) {
    const body = Bodies.rectangle(x, y, w, h, {
      angle,
      chamfer: { radius: 3 },
      friction: 0.4,
      frictionStatic: 0.7,
      frictionAir: 0.018,
      restitution: 0.18,
      density: 0.0011,
      slop: 0.02,
      label: 'paper',
    });
    body.paper = {
      id: info.id,
      w,
      h,
      color: info.color,
      text: info.text,
      platform: info.platform,
      pillar: info.pillar ?? null,
      fold: 0.3 + Math.random() * 0.12,
      flip: Math.random() < 0.5,
      ink: Math.random(),
    };
    this.makePaperSprite(body.paper);
    this.papers.push(body);
    Composite.add(this.engine.world, body);
    return body;
  }

  // Shadows on the wall: soft ink on the light wall, deeper black on the dark one.
  sh(a) {
    return this.dark ? `rgba(0,0,0,${Math.min(1, a * 2.2)})` : `rgba(31,36,33,${a})`;
  }

  setDark(dark) {
    this.dark = dark;
    setGlassDark(dark);
  }

  /* Keepsakes: small things that gather on the shelf as you post. They only
     ever arrive, never leave. `fresh` plays the newest one's arrival. */
  setKeepsakes(n, fresh = false) {
    this.keepN = n;
    this.keepFresh = fresh && n > 0 ? { level: n, at: this.clock } : null;
  }

  // How much a keepsake has arrived: 0 → 1, with a soft drop.
  keepIn(level) {
    const f = this.keepFresh;
    if (!f || f.level !== level) return 1;
    return clamp((this.clock - f.at) / (this.reduced ? 250 : 700), 0, 1);
  }

  setReducedMotion(v) {
    this.reduced = v;
  }

  /* ---------- timeline ---------- */

  tween(dur, fn, e = ease.out) {
    return new Promise((res) => {
      if (dur <= 0) {
        fn(1);
        res();
        return;
      }
      fn(0);
      this.tasks.push({ start: this.clock, dur, fn, e, res });
    });
  }

  wait(ms) {
    return this.tween(ms, () => {});
  }

  runTasks() {
    for (const task of [...this.tasks]) {
      const t = clamp((this.clock - task.start) / task.dur, 0, 1);
      task.fn(task.e(t));
      if (t >= 1) {
        this.tasks.splice(this.tasks.indexOf(task), 1);
        task.res();
      }
    }
  }

  emit(name) {
    this.onEvent(name);
  }

  /* ---------- input ---------- */

  bindPointer() {
    const c = this.canvas;
    c.addEventListener('pointerdown', (e) => {
      if (this.revealed && !this.busy) {
        this.onRevealTap();
        return;
      }
      if (this.busy) return;
      const local = this.toJarLocal(e.clientX, e.clientY);
      const inside =
        Math.abs(local.x) < this.v.hw + 18 && local.y > Math.min(this.v.lipTop, -60) - 44 && local.y < S.bottom + 18;
      if (!inside) return;
      // Stops the browser from starting a text selection while the jar is held.
      e.preventDefault();
      c.setPointerCapture(e.pointerId);
      c.classList.add('grabbing');
      const p = this.toStage(e.clientX, e.clientY);
      this.drag = {
        id: e.pointerId,
        gx: p.x - this.jar.x,
        gy: p.y - this.jar.y,
        tx: this.jar.x,
        ty: this.jar.y,
        sx: e.clientX,
        sy: e.clientY,
        moved: 0,
      };
      this.shakeStart = -1;
    });
    c.addEventListener('pointermove', (e) => {
      if (!this.drag || e.pointerId !== this.drag.id) return;
      const p = this.toStage(e.clientX, e.clientY);
      const rx = p.x - this.drag.gx;
      const ry = p.y - this.drag.gy;
      // Rubber band: free near the middle, harder to pull far out.
      const RX = this.reduced ? 36 : 140;
      const RY = this.reduced ? 22 : 80;
      this.drag.tx = RX * Math.tanh(rx / RX);
      this.drag.ty = RY * Math.tanh(ry / RY);
      this.drag.moved = Math.max(this.drag.moved, Math.hypot(e.clientX - this.drag.sx, e.clientY - this.drag.sy));
    });
    const end = (e) => {
      if (!this.drag || e.pointerId !== this.drag.id) return;
      // A plain tap gives the jar a small knock.
      if (this.drag.moved < 4) this.jar.vy -= this.reduced ? 30 : 110;
      this.drag = null;
      c.classList.remove('grabbing');
    };
    c.addEventListener('pointerup', end);
    c.addEventListener('pointercancel', end);
  }

  // Screen point → jar units relative to the jar's resting spot.
  toStage(clientX, clientY) {
    const r = this.canvas.getBoundingClientRect();
    return { x: (clientX - r.left - this.cx) / this.scale, y: (clientY - r.top - this.cy) / this.scale };
  }

  toJarLocal(clientX, clientY) {
    const p = this.toStage(clientX, clientY);
    const dx = p.x - this.jar.x, dy = p.y - this.jar.y;
    const c = Math.cos(-this.jar.a), s = Math.sin(-this.jar.a);
    return { x: dx * c - dy * s, y: dx * s + dy * c };
  }

  shake() {
    if (this.busy || this.revealed) return;
    this.drag = null;
    this.shakeStart = this.simTime;
  }

  setMotion(x, y) {
    if (this.busy || this.revealed) return;
    this.motion.x = x;
    this.motion.y = y;
  }

  /* ---------- paper in: fold, lift the cork, drop ---------- */

  presentScale(W, H) {
    const byWidth = (this.w / this.scale - 32) / W;
    const byHeight = (this.h / this.scale - 60) / H;
    return clamp(Math.min(byWidth, byHeight), 1.2, 2.3);
  }

  makeSlip({ id, text = '', platform = '', pillar = null, color = colorFor(platform), W, H }) {
    W = W ?? 116 + Math.random() * 8;
    H = H ?? 44 + Math.random() * 4;
    const ctx = this.ctx;
    ctx.save();
    ctx.font = `300 8.5px ${HAND}`;
    // The sheet grows to fit the idea, so nothing is cut off.
    const lines = wrapText(ctx, text, W - 18, MAX_LINES);
    ctx.restore();
    H = Math.max(H, 31 + (lines.length - 1) * LINE_GAP);
    return { id, x: 0, y: PRESENT_Y, a: 0, s: 1, sx: 1, f1: 0, f2: 0, alpha: 1, lift: 1, front: true, W, H, text, platform, pillar, color, lines };
  }

  // Adds a new idea: it appears as a flat sheet, folds twice and drops in.
  async drop(idea) {
    if (this.busy || this.revealed) return false;
    this.busy = true;
    const slip = this.makeSlip(idea);
    const R = this.presentScale(slip.W, slip.H);
    slip.s = R;
    this.slip = slip;

    if (this.reduced) {
      await this.tween(200, (t) => (slip.alpha = t));
      await this.wait(400);
      await this.foldAway(slip);
      this.busy = false;
      return true;
    }

    // Enter: opacity, a small rise and 0.98 → 1 scale.
    await this.tween(320, (t) => {
      slip.alpha = t;
      slip.y = PRESENT_Y + 12 * (1 - t);
      slip.s = R * lerp(0.98, 1, t);
    });
    await this.wait(260);
    await this.foldAway(slip);
    this.busy = false;
    return true;
  }

  // Shared by drop() and putBack(): fold the presented sheet, then drop it in.
  async foldAway(slip) {
    if (this.reduced) {
      await this.tween(150, (t) => (slip.alpha = 1 - t));
      Object.assign(slip, { f1: 1, f2: 1, s: 1, x: 0, y: this.v.entryY, a: 0, front: false, lift: 0 });
      await this.tween(150, (t) => (slip.alpha = t));
      this.landSlip(slip, 2);
      return;
    }
    const R = slip.s;
    // Shrinks toward its final size while folding, like a hand taking it back.
    const shrink = this.tween(680, (t) => {
      slip.s = lerp(R, 1, t);
      slip.lift = lerp(1, 0.7, t);
    }, ease.inOut);
    this.emit('fold');
    await this.tween(320, (t) => (slip.f1 = t), ease.inOut);
    this.emit('fold');
    const cork = this.wait(120).then(() => this.liftCork());
    await this.tween(320, (t) => (slip.f2 = t), ease.inOut);
    await shrink;
    await cork;

    // Carry it up into the gap under the lifted cork, with a slight swing.
    const x0 = slip.x, y0 = slip.y, a0 = slip.a;
    // Open containers: up above the invisible ceiling, then down past it.
    const yTop = Math.min(this.v.lipTop - 16, this.v.entryY - 30);
    await this.tween(380, (t) => {
      slip.x = lerp(x0, 0, t);
      slip.y = lerp(y0, yTop, t);
      slip.a = lerp(a0, 0, t) + Math.sin(t * Math.PI) * 0.08;
    }, ease.inOut);

    await this.fallIn(slip);
  }

  // Gravity takes it: accelerate down through the neck, then hand off to physics.
  async fallIn(slip) {
    const y0 = slip.y, a0 = slip.a;
    const y1 = this.v.entryY;
    const a1 = (Math.random() - 0.5) * 0.6;
    const T = 240;
    await this.tween(T, (t) => {
      slip.y = lerp(y0, y1, t);
      slip.a = lerp(a0, a1, t);
      slip.lift = lerp(0.7, 0, t);
      slip.front = slip.y < this.v.lipTop - 14;
    }, ease.in);
    // End speed of a cubic ease-in is 3 × average speed. Matter wants units per 16.7 ms.
    const vy = ((3 * (y1 - y0)) / T) * 16.67;
    this.landSlip(slip, Math.min(vy, 12));
    await this.wait(140);
    await this.closeCork();
  }

  landSlip(slip, vy) {
    const body = this.addPaperBody(slip.x, slip.y, slip.W / 2, slip.H / 2, slip.a, slip);
    Body.setVelocity(body, { x: 0, y: vy });
    this.slip = null;
    this.emit('land');
  }

  /* ---------- paper out: rise and unfold ---------- */

  // With an id (from search) that exact note comes out, whatever the filter.
  async reveal(id) {
    const pool = id ? this.papers.filter((b) => b.paper.id === id) : this.matching();
    if (this.busy || this.revealed || !pool.length) return null;
    this.busy = true;
    this.drag = null;
    this.shakeStart = -1;

    const pick = pool[Math.floor(Math.random() * pool.length)];
    const body = this.papers.splice(this.papers.indexOf(pick), 1)[0];
    Composite.remove(this.engine.world, body);
    const p = body.paper;
    const slip = this.makeSlip({ id: p.id, text: p.text, platform: p.platform, pillar: p.pillar, color: p.color, W: p.w * 2, H: p.h * 2 });
    // Nearest upright-ish angle, so it doesn't spin a half turn on the way out.
    let a = body.angle % Math.PI;
    if (a > Math.PI / 2) a -= Math.PI;
    if (a < -Math.PI / 2) a += Math.PI;
    Object.assign(slip, { x: body.position.x, y: body.position.y, a, s: 1, f1: 1, f2: 1, lift: 0, front: false });
    this.slip = slip;
    const R = this.presentScale(slip.W, slip.H);

    if (this.reduced) {
      Object.assign(slip, { x: 0, y: PRESENT_Y, a: 0, s: R, f1: 0, f2: 0, lift: 1, front: true, alpha: 0 });
      await this.tween(200, (t) => (slip.alpha = t));
      this.revealed = slip;
      this.busy = false;
      return slip;
    }

    await this.liftCork();

    // Drawn out of the pile and up through the neck.
    const x0 = slip.x, y0 = slip.y;
    const yOut = Math.min(this.v.lipTop - 18, PRESENT_Y + 30);
    await this.tween(560, (t) => {
      slip.x = lerp(x0, 0, ease.out(Math.min(1, t * 1.6)));
      slip.y = lerp(y0, yOut, ease.inOut(t));
      slip.a = lerp(a, 0, ease.out(t));
      slip.lift = t * 0.6;
      if (slip.y < this.v.lipTop - 14) slip.front = true;
    }, ease.linear);

    this.closeCork();

    // Settle in front of the jar, growing, then open it up.
    const present = this.tween(460, (t) => {
      slip.y = lerp(yOut, PRESENT_Y, t);
      slip.s = lerp(1, R, t);
      slip.lift = lerp(0.6, 1, t);
    }, ease.out);
    await this.wait(80);
    this.emit('fold');
    await this.tween(300, (t) => (slip.f2 = 1 - t), ease.inOut);
    this.emit('fold');
    await this.tween(320, (t) => (slip.f1 = 1 - t), ease.inOut);
    await present;

    this.revealed = slip;
    this.busy = false;
    return slip;
  }

  async putBack() {
    if (this.busy || !this.revealed) return;
    this.busy = true;
    const slip = this.revealed;
    this.revealed = null;
    await this.foldAway(slip);
    this.busy = false;
  }

  // The presented note turns edge-on, so a brief card can turn in where it was.
  async flipAway() {
    const sl = this.revealed;
    if (!sl || this.busy) return false;
    this.busy = true;
    if (this.reduced) await this.tween(150, (t) => (sl.alpha = 1 - t));
    else {
      this.emit('fold');
      await this.tween(200, (t) => (sl.sx = 1 - t), ease.in);
      sl.alpha = 0;
    }
    this.busy = false;
    return true;
  }

  async flipBack() {
    const sl = this.revealed;
    if (!sl) return;
    this.busy = true;
    if (this.reduced) {
      sl.sx = 1;
      await this.tween(150, (t) => (sl.alpha = t));
    } else {
      sl.alpha = 1;
      await this.tween(220, (t) => (sl.sx = t), ease.out);
    }
    this.busy = false;
  }

  // The focus is a platform ("X") or a theme ("#Story"); '' is everything.
  inFocus(p) {
    const f = this.focus;
    if (!f) return true;
    return f.startsWith('#') ? p.pillar === f.slice(1) : p.platform === f;
  }

  // Notes that can come out: all of them, or only the focused ones.
  matching() {
    return this.focus ? this.papers.filter((b) => this.inFocus(b.paper)) : this.papers;
  }

  setFocus(platform) {
    this.focus = platform || '';
    this.draw();
  }

  // The idea was edited: rewrite the presented note in place.
  // A theme was renamed (or removed, to = null): notes keep up, filter too.
  renamePillar(from, to) {
    for (const b of this.papers) if (b.paper.pillar === from) b.paper.pillar = to;
    if (this.revealed?.pillar === from) this.revealed.pillar = to;
  }

  updateRevealed({ text, platform, pillar = null }) {
    const sl = this.revealed;
    if (!sl) return;
    sl.pillar = pillar;
    const next = this.makeSlip({ id: sl.id, text, platform, W: sl.W });
    Object.assign(sl, { text, platform, color: next.color, lines: next.lines, H: next.H });
    sl.s = this.presentScale(sl.W, sl.H);
  }

  // The idea is done: the presented note leaves for good.
  discardRevealed() {
    this.revealed = null;
    this.slip = null;
  }

  // Where the presented note sits on screen, in CSS pixels.
  slipRect() {
    const sl = this.revealed;
    if (!sl) return null;
    const r = this.canvas.getBoundingClientRect();
    const k = this.scale * sl.s;
    return {
      x: r.left + this.cx + sl.x * this.scale,
      y: r.top + this.cy + sl.y * this.scale,
      w: sl.W * k,
      h: sl.H * k,
    };
  }

  /* ---------- cork ---------- */

  liftCork() {
    if (!this.v.lid) return Promise.resolve();
    this.emit('lift');
    if (this.reduced) return Promise.resolve();
    return this.tween(260, (t) => {
      this.cork.y = -CORK_LIFT * t;
      this.cork.a = -0.12 * t;
    }, ease.out);
  }

  async closeCork() {
    if (!this.v.lid) return;
    if (!this.reduced) {
      const y0 = this.cork.y, a0 = this.cork.a;
      await this.tween(260, (t) => {
        this.cork.y = lerp(y0, 0, t);
        this.cork.a = lerp(a0, 0, t);
      }, ease.in);
      // Seating the cork gives the jar a tiny knock.
      this.jar.vy += 18;
    }
    this.emit('seat');
  }

  /* ---------- simulation ---------- */

  loop(now) {
    if (!this.running) return;
    let dt = now - this.last;
    this.last = now;
    if (dt > 100) dt = STEP_MS; // tab was hidden; don't fast-forward
    dt *= this.timeScale;
    this.clock += dt;
    this.acc += dt;
    let steps = 0;
    while (this.acc >= STEP_MS && steps < 6) {
      this.physicsStep();
      this.acc -= STEP_MS;
      steps++;
    }
    if (steps === 6) this.acc = 0;
    this.runTasks();
    this.draw();
    requestAnimationFrame(this.loop);
  }

  physicsStep(silent = false) {
    const dt = STEP_MS / 1000;
    const j = this.jar;
    this.simTime += STEP_MS;

    // 1. Where does the jar want to be?
    //    Springs here are near critical, so it settles with at most a faint overshoot.
    let tx = 0, ty = 0, k = 170, zeta = 0.82;
    if (this.drag) {
      tx = this.drag.tx;
      ty = this.drag.ty;
      k = 520;
      zeta = 0.9;
    } else if (this.shakeStart >= 0) {
      const t = (this.simTime - this.shakeStart) / 1000;
      const T = 1.05;
      if (t > T) {
        this.shakeStart = -1;
      } else {
        // Three beats that swell and fade, never starting or stopping abruptly.
        const env = Math.pow(Math.sin((Math.PI * t) / T), 1.4);
        const A = this.reduced ? 8 : 28;
        const f = 3;
        tx = A * env * Math.sin(2 * Math.PI * f * t);
        // An up-down swing on each beat: a small figure-of-eight, which is what tosses papers.
        ty = -A * 0.6 * env * Math.sin(2 * Math.PI * f * t + Math.PI / 2) ** 2;
        k = 1600;
        zeta = 0.7;
      }
    }
    // Phone motion nudges the jar a little, so you see the shake land.
    const mScale = this.reduced ? 0.3 : 1.2;
    tx += clamp(this.motion.x * mScale, -20, 20);
    ty += clamp(this.motion.y * mScale, -14, 14);

    // 2. Damped spring toward the target.
    const c = 2 * zeta * Math.sqrt(k);
    const ax = k * (tx - j.x) - c * j.vx;
    const ay = k * (ty - j.y) - c * j.vy;
    j.vx += ax * dt;
    j.vy += ay * dt;
    j.x += j.vx * dt;
    j.y += j.vy * dt;

    // Tilt trails horizontal speed, like a jar held by its middle.
    const tilt = this.reduced ? 0.0002 : 0.0007;
    const ta = clamp(j.vx * tilt, -0.22, 0.22);
    const ka = 220;
    const aa = ka * (ta - j.a) - 2 * 0.78 * Math.sqrt(ka) * j.va;
    j.va += aa * dt;
    j.a += j.va * dt;

    // 3. Gravity felt inside the jar: real gravity, minus the jar's
    //    acceleration, rotated into the jar's frame.
    const inertia = 0.7;
    let gx = (-ax / G_UNITS) * inertia - (this.motion.x / 9.81) * 1.3;
    let gy = GRAVITY + (-ay / G_UNITS) * inertia - (this.motion.y / 9.81) * 1.3;
    const mag = Math.hypot(gx, gy);
    const MAX = 6;
    if (mag > MAX) {
      gx = (gx / mag) * MAX;
      gy = (gy / mag) * MAX;
    }
    const cs = Math.cos(-j.a), sn = Math.sin(-j.a);
    this.engine.gravity.x = gx * cs - gy * sn;
    this.engine.gravity.y = gx * sn + gy * cs;

    this.silent = silent;
    Engine.update(this.engine, STEP_MS);

    for (const p of this.papers) {
      const sp = Body.getSpeed(p);
      if (sp > 20) Body.setVelocity(p, { x: (p.velocity.x / sp) * 20, y: (p.velocity.y / sp) * 20 });
      if (Math.abs(p.angularVelocity) > 0.4) Body.setAngularVelocity(p, Math.sign(p.angularVelocity) * 0.4);
    }

    // Let phone motion fade if events stop arriving.
    this.motion.x *= 0.9;
    this.motion.y *= 0.9;

    if (!silent) this.trackShake(dt);
  }

  // A shake counts once it is over: the jar moved hard, then sat still.
  trackShake(dt) {
    if (this.busy || this.revealed) {
      this.agitation = 0;
      return;
    }
    const j = this.jar;
    const speed = Math.hypot(j.vx, j.vy);
    this.agitation = this.agitation * Math.exp(-dt / 3) + speed * dt;
    const held = this.drag || this.shakeStart >= 0;
    if (!held && speed < 12) this.calmFor += dt;
    else this.calmFor = 0;
    if (this.calmFor > 0.35 && this.agitation > 0) {
      const strong = this.agitation > (this.reduced ? 40 : 160);
      this.agitation = 0;
      if (strong) this.onShaken();
    }
  }

  handleCollisions(e) {
    if (this.silent) return;
    for (const pair of e.pairs) {
      const a = pair.bodyA, b = pair.bodyB;
      const n = pair.collision.normal;
      const rv = (a.velocity.x - b.velocity.x) * n.x + (a.velocity.y - b.velocity.y) * n.y;
      const speed = Math.abs(rv);
      if (speed < 1.1) continue;
      const onGlass = (a.isStatic || b.isStatic) && !this.v.soft; // cardboard and wood don't clink
      this.onCollide(speed, onGlass);

      // Papers knocking the glass push back on the jar, very slightly.
      if (onGlass && speed > 2.5 && !this.reduced) {
        const p = a.isStatic ? b : a;
        const c = Math.cos(this.jar.a), s = Math.sin(this.jar.a);
        const vx = p.velocity.x * c - p.velocity.y * s;
        const vy = p.velocity.x * s + p.velocity.y * c;
        this.jar.vx += clamp(vx * 0.45, -6, 6);
        this.jar.vy += clamp(vy * 0.25, -4, 4);
      }
    }
  }

  /* ---------- rendering ---------- */

  resize() {
    const r = this.canvas.getBoundingClientRect();
    this.dpr = Math.min(window.devicePixelRatio || 1, 2.5);
    this.w = r.width;
    this.h = r.height;
    this.canvas.width = Math.round(r.width * this.dpr);
    this.canvas.height = Math.round(r.height * this.dpr);
    // Lay out only the height the jar needs: headroom for the lifted cork on
    // top, room for the floor shadow below. No extra margin, so the headline
    // sits close to the jar.
    const top = S.lipTop - 34 - CORK_LIFT - 2;
    const bottom = S.bottom + 30; // the shelf's front edge and its shadow
    const jarW = S.hw * 2 + 70;
    this.scale = clamp(Math.min(r.width / jarW, r.height / (bottom - top)), 0.6, 1.5);
    this.cx = r.width / 2;
    this.cy = (r.height - (bottom - top) * this.scale) / 2 - top * this.scale;
    for (const p of this.papers) this.makePaperSprite(p.paper);
  }

  makeCorkPattern() {
    const c = document.createElement('canvas');
    c.width = c.height = 96;
    const g = c.getContext('2d');
    for (let i = 0; i < 520; i++) {
      const dark = Math.random() < 0.6;
      g.fillStyle = dark
        ? `rgba(${110 + Math.random() * 30}, ${72 + Math.random() * 20}, ${40 + Math.random() * 15}, ${0.25 + Math.random() * 0.4})`
        : `rgba(240, 214, 176, ${0.2 + Math.random() * 0.35})`;
      g.beginPath();
      g.ellipse(Math.random() * 96, Math.random() * 96, 0.6 + Math.random() * 1.8, 0.5 + Math.random() * 1.2, Math.random() * Math.PI, 0, Math.PI * 2);
      g.fill();
    }
    const pat = this.ctx.createPattern(c, 'repeat');
    pat.setTransform(new DOMMatrix().scale(0.5));
    return pat;
  }

  // Fine paper grain, shared by every note.
  makeGrain() {
    const c = document.createElement('canvas');
    c.width = c.height = 64;
    const g = c.getContext('2d');
    for (let i = 0; i < 900; i++) {
      const dark = Math.random() < 0.5;
      g.fillStyle = dark ? `rgba(60,40,20,${0.03 + Math.random() * 0.04})` : `rgba(255,255,255,${0.05 + Math.random() * 0.08})`;
      g.fillRect(Math.random() * 64, Math.random() * 64, 0.5 + Math.random(), 0.5 + Math.random());
    }
    return c;
  }

  // Re-draw notes once the handwriting font has loaded.
  refreshSprites() {
    for (const p of this.papers) this.makePaperSprite(p.paper);
  }

  // The first word or two of the idea, as big as fits on the note.
  noteLabel(g, text, maxW, h) {
    const words = (text || '').split(/\s+/).filter(Boolean);
    let size = Math.min(10, h * 0.46);
    for (const n of [2, 1]) {
      const label = words.slice(0, n).join(' ');
      g.font = `300 ${size}px ${HAND}`;
      if (n === 1 || g.measureText(label).width <= maxW) {
        const wdt = g.measureText(label).width;
        if (wdt > maxW) size = Math.max(5.5, (size * maxW) / wdt);
        return { label, size };
      }
    }
    return { label: '', size };
  }

  // Each note is drawn once to its own small canvas, then stamped every frame.
  makePaperSprite(p) {
    const pad = 3;
    const res = (this.scale || 1) * (this.dpr || 1) * 1.5;
    const c = p.sprite || document.createElement('canvas');
    c.width = Math.ceil((p.w + pad * 2) * res);
    c.height = Math.ceil((p.h + pad * 2) * res);
    const g = c.getContext('2d');
    g.setTransform(res, 0, 0, res, (p.w / 2 + pad) * res, (p.h / 2 + pad) * res);
    g.clearRect(-p.w, -p.h, p.w * 2, p.h * 2);
    const { w, h } = p;

    // Outline: square corners, one bottom corner curling up off the pile.
    const curl = 3 + p.ink * 3;
    const right = !p.flip;
    const note = new Path2D();
    note.moveTo(-w / 2, -h / 2);
    note.lineTo(w / 2, -h / 2);
    if (right) {
      note.lineTo(w / 2, h / 2 - curl);
      note.quadraticCurveTo(w / 2 - curl * 0.15, h / 2 - curl * 0.1, w / 2 - curl * 1.5, h / 2);
      note.lineTo(-w / 2, h / 2);
    } else {
      note.lineTo(w / 2, h / 2);
      note.lineTo(-w / 2 + curl * 1.5, h / 2);
      note.quadraticCurveTo(-w / 2 + curl * 0.15, h / 2 - curl * 0.1, -w / 2, h / 2 - curl);
    }
    note.closePath();
    g.fillStyle = p.color;
    g.fill(note);

    g.save();
    g.clip(note);
    // Light from above; the note bows a little along its middle.
    const lg = g.createLinearGradient(0, -h / 2, 0, h / 2);
    lg.addColorStop(0, 'rgba(255,255,255,0.26)');
    lg.addColorStop(0.48, 'rgba(255,255,255,0.04)');
    lg.addColorStop(0.52, 'rgba(0,0,0,0.03)');
    lg.addColorStop(1, 'rgba(0,0,0,0.07)');
    g.fillStyle = lg;
    g.fillRect(-w / 2, -h / 2, w, h);
    // A soft fold across the width.
    const fx = -w / 2 + w * p.fold;
    const fg = g.createLinearGradient(fx - 4, 0, fx + 4, 0);
    fg.addColorStop(0, 'rgba(0,0,0,0)');
    fg.addColorStop(0.45, 'rgba(0,0,0,0.05)');
    fg.addColorStop(0.55, 'rgba(255,255,255,0.14)');
    fg.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = fg;
    g.fillRect(fx - 4, -h / 2, 8, h);
    // Paper grain
    const grain = g.createPattern(this.grain, 'repeat');
    grain.setTransform(new DOMMatrix().scale(0.5));
    g.fillStyle = grain;
    g.fillRect(-w / 2, -h / 2, w, h);

    // One or two words in thin marker.
    const { label, size } = this.noteLabel(g, p.text, w - 10, h);
    g.save();
    g.translate(-w / 2 + 5, size * 0.34);
    g.rotate(-0.025 + (p.ink - 0.5) * 0.03);
    g.fillStyle = INK;
    g.font = `300 ${size}px ${HAND}`;
    g.fillText(label, 0, 0);
    g.restore();
    g.restore();

    // The curled corner shows its underside: same paper, a shade darker.
    const cx0 = right ? w / 2 : -w / 2;
    const dir = right ? -1 : 1;
    g.beginPath();
    g.moveTo(cx0, h / 2 - curl);
    g.quadraticCurveTo(cx0 + dir * curl * 0.15, h / 2 - curl * 0.1, cx0 + dir * curl * 1.5, h / 2);
    g.quadraticCurveTo(cx0 + dir * curl * 0.75, h / 2 - curl * 0.35, cx0 + dir * curl * 0.35, h / 2 - curl * 1.15);
    g.closePath();
    g.fillStyle = p.color;
    g.fill();
    g.fillStyle = 'rgba(0,0,0,0.1)';
    g.fill();
    g.strokeStyle = 'rgba(255,255,255,0.45)';
    g.lineWidth = 0.4;
    g.stroke();

    // Edge
    g.strokeStyle = 'rgba(0,0,0,0.07)';
    g.lineWidth = 0.4;
    g.stroke(note);

    p.sprite = c;
    p.pad = pad;
  }

  draw() {
    const ctx = this.ctx;
    const j = this.jar;
    const sc = this.scale;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.clearRect(0, 0, this.w, this.h);

    // A small contact shadow under the base. It fades as the jar lifts.
    const floorY = this.cy + (S.bottom + 3) * sc;
    this.drawShelf(ctx, floorY);
    this.drawSeason(ctx);
    if (this.keepN) this.drawKeepsakes(ctx);
    const lift = clamp(-j.y / 90, -0.3, 1);
    const contact = clamp(1 - Math.max(0, lift) * 2.2, 0, 1);
    if (contact > 0) {
      ctx.save();
      ctx.translate(this.cx + j.x * sc, floorY);
      ctx.scale(1, 0.08);
      const cr = (this.v.hw + 4) * sc;
      const cg = ctx.createRadialGradient(0, 0, 0, 0, 0, cr);
      cg.addColorStop(0, this.sh(0.2 * contact));
      cg.addColorStop(0.6, this.sh(0.09 * contact));
      cg.addColorStop(1, this.sh(0));
      ctx.fillStyle = cg;
      ctx.beginPath();
      ctx.arc(0, 0, cr, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    ctx.save();
    ctx.translate(this.cx + j.x * sc, this.cy + j.y * sc);
    ctx.rotate(j.a);
    ctx.scale(sc, sc);

    const sheet = this.slip || this.revealed;
    const v = this.v;
    if (v === JAR) this.drawBackGlass(ctx);
    else v.drawBack(ctx);
    this.drawPapers(ctx);
    if (v === JAR) this.drawCork(ctx);
    if (sheet && !sheet.front) this.drawSlip(ctx, sheet);
    if (v === JAR) this.drawFrontGlass(ctx);
    else v.drawFront(ctx);
    if (sheet && sheet.front) this.drawSlip(ctx, sheet);

    ctx.restore();
  }

  // They live on the wall beside the jar's neck, where there's room even on a
  // narrow phone: a small ledge on the left, a postcard and a frame on the right.
  drawKeepsakes(ctx) {
    const sc = this.scale;
    const n = this.keepN;
    const LEDGE = -128;
    ctx.save();
    ctx.translate(this.cx, this.cy);
    ctx.scale(sc, sc);
    // Each arrives with a fade and a small drop.
    const place = (level, fn) => {
      if (n < level) return;
      const p = this.keepIn(level);
      if (p <= 0) return;
      const e = 1 - Math.pow(1 - p, 3);
      ctx.save();
      ctx.globalAlpha = Math.min(1, p * 1.6);
      ctx.translate(0, (1 - e) * -12);
      fn();
      ctx.restore();
    };
    place(1, () => this.drawLedge(ctx, -162, -96, LEDGE));
    place(5, () => this.drawFrame(ctx, 122, -188));
    place(3, () => this.drawPostcard(ctx, 120, -138));
    ctx.translate(0, LEDGE);
    place(2, () => this.drawBooks(ctx, -158));
    place(1, () => this.drawPlant(ctx, -110, n >= 4 ? this.keepIn(4) : 0));
    ctx.restore();
  }

  /* A paper cutout pinned high on the wall, changing with the month:
     a star in January, a heart in February, a flower in spring, a sun in
     summer, a leaf in autumn, a snowflake in December. */
  drawSeason(ctx) {
    const m = new Date().getMonth();
    const kind = m === 0 ? 'star' : m === 1 ? 'heart' : m <= 4 ? 'flower' : m <= 7 ? 'sun' : m <= 10 ? 'leaf' : 'snow';
    const sc = this.scale;
    const x = -134, y = -200;
    ctx.save();
    ctx.translate(this.cx + x * sc, this.cy + y * sc);
    ctx.scale(sc, sc);
    // Pin and thread.
    ctx.fillStyle = this.dark ? '#bbb' : '#8a8f8b';
    ctx.beginPath();
    ctx.arc(0, -16, 1.3, 0, Math.PI * 2);
    ctx.fill();
    // A slow sway from the pin, unless motion is reduced.
    const sway = this.reduced ? 0 : Math.sin(this.clock / 1400) * 0.06;
    ctx.translate(0, -16);
    ctx.rotate(sway);
    ctx.strokeStyle = this.dark ? 'rgba(255,255,255,0.25)' : 'rgba(31,36,33,0.25)';
    ctx.lineWidth = 0.7;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(0, 7);
    ctx.stroke();
    ctx.translate(0, 18);
    ctx.shadowColor = this.sh(0.18);
    ctx.shadowBlur = 3;
    ctx.shadowOffsetY = 1.5;
    const path = new Path2D();
    if (kind === 'star') {
      for (let i = 0; i < 10; i++) {
        const r = i % 2 ? 4.6 : 11;
        const a = -Math.PI / 2 + (i * Math.PI) / 5;
        path.lineTo(Math.cos(a) * r, Math.sin(a) * r);
      }
      path.closePath();
      ctx.fillStyle = '#f6d36b';
    } else if (kind === 'heart') {
      path.moveTo(0, 9);
      path.bezierCurveTo(-13, 0, -9, -11, 0, -4);
      path.bezierCurveTo(9, -11, 13, 0, 0, 9);
      ctx.fillStyle = '#f2a6b6';
    } else if (kind === 'flower') {
      for (let i = 0; i < 5; i++) {
        const a = (i / 5) * Math.PI * 2 - Math.PI / 2;
        path.moveTo(Math.cos(a) * 6 + 5, Math.sin(a) * 6);
        path.arc(Math.cos(a) * 6, Math.sin(a) * 6, 5, 0, Math.PI * 2);
      }
      ctx.fillStyle = '#f5b8c4';
    } else if (kind === 'sun') {
      path.arc(0, 0, 6.5, 0, Math.PI * 2);
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2;
        const c = Math.cos(a), sn = Math.sin(a);
        path.moveTo(c * 8.5 - sn * 2, sn * 8.5 + c * 2);
        path.lineTo(c * 12.5, sn * 12.5);
        path.lineTo(c * 8.5 + sn * 2, sn * 8.5 - c * 2);
        path.closePath();
      }
      ctx.fillStyle = '#f6c75a';
    } else if (kind === 'leaf') {
      path.moveTo(0, -11);
      path.bezierCurveTo(9, -5, 8, 6, 0, 11);
      path.bezierCurveTo(-8, 6, -9, -5, 0, -11);
      ctx.fillStyle = '#e59a5c';
    } else {
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        const c = Math.cos(a), sn = Math.sin(a);
        // An arm: a slim diamond with two little side twigs.
        path.moveTo(-sn * 1.4, c * 1.4);
        path.lineTo(c * 12, sn * 12);
        path.lineTo(sn * 1.4, -c * 1.4);
        path.closePath();
        const bx = c * 7, by = sn * 7;
        for (const t of [0.6, -0.6]) {
          const ca = Math.cos(a + t), sa = Math.sin(a + t);
          path.moveTo(bx - sa * 0.9, by + ca * 0.9);
          path.lineTo(bx + ca * 4, by + sa * 4);
          path.lineTo(bx + sa * 0.9, by - ca * 0.9);
          path.closePath();
        }
      }
      path.moveTo(3, 0);
      path.arc(0, 0, 3, 0, Math.PI * 2);
      ctx.fillStyle = '#cfe0ec';
    }
    ctx.fill(path, 'nonzero');
    ctx.shadowColor = 'transparent';
    if (kind === 'leaf') {
      ctx.strokeStyle = 'rgba(120,60,20,0.35)';
      ctx.lineWidth = 0.8;
      ctx.beginPath();
      ctx.moveTo(0, -9);
      ctx.lineTo(0, 9);
      ctx.stroke();
    } else if (kind === 'flower') {
      ctx.fillStyle = '#f6d36b';
      ctx.beginPath();
      ctx.arc(0, 0, 3.2, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  // A short floating ledge: a thin plank with its shadow on the wall.
  drawLedge(ctx, x0, x1, y) {
    const w = x1 - x0;
    ctx.save();
    ctx.shadowColor = this.sh(0.16);
    ctx.shadowBlur = 6;
    ctx.shadowOffsetY = 3;
    ctx.fillStyle = '#c9ab80';
    ctx.fillRect(x0, y, w, 6);
    ctx.restore();
    ctx.fillStyle = '#dcc6a2';
    ctx.fillRect(x0, y - 3, w, 3);
    ctx.fillStyle = '#c9ab80';
    ctx.fillRect(x0, y, w, 6);
    ctx.fillStyle = 'rgba(255,255,255,0.35)';
    ctx.fillRect(x0, y - 3, w, 0.8);
    ctx.fillStyle = 'rgba(120,86,48,0.25)';
    ctx.fillRect(x0, y, w, 0.8);
  }

  // Soft shadow under something standing on the shelf.
  contact(ctx, x, w) {
    ctx.save();
    ctx.translate(x, 0);
    ctx.scale(1, 0.12);
    const g = ctx.createRadialGradient(0, 0, 0, 0, 0, w);
    g.addColorStop(0, this.sh(0.22));
    g.addColorStop(1, this.sh(0));
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(0, 0, w, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // Two books lying flat, one on the other.
  drawBooks(ctx, x) {
    this.contact(ctx, x + 18, 21);
    const book = (bx, y, w, h, cover, spine) => {
      ctx.fillStyle = cover;
      ctx.beginPath();
      ctx.roundRect(bx, y - h, w, h, 1.5);
      ctx.fill();
      ctx.fillStyle = '#f3ecdd'; // page edges on the right
      ctx.fillRect(bx + w - 4, y - h + 1.5, 3, h - 3);
      ctx.fillStyle = 'rgba(80,60,40,0.12)';
      for (let i = 1; i < 3; i++) ctx.fillRect(bx + w - 4, y - h + (h * i) / 3, 3, 0.6);
      ctx.fillStyle = spine;
      ctx.fillRect(bx + 4, y - h + 2, 2, h - 4);
    };
    book(x, 0, 36, 9, '#9fb59f', 'rgba(255,255,255,0.35)');
    book(x + 3, -9, 30, 8, '#8ea5c2', 'rgba(255,255,255,0.35)');
  }

  // A small succulent in a terracotta pot. `bloom` 0 → 1 grows a flower.
  drawPlant(ctx, x, bloom) {
    this.contact(ctx, x, 15);
    // Leaves first, so the pot's rim covers their base.
    const leaf = (ang, len, w, col) => {
      ctx.save();
      ctx.translate(x, -15);
      ctx.rotate(ang);
      ctx.fillStyle = col;
      ctx.beginPath();
      ctx.ellipse(0, -len / 2, w, len / 2, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    };
    leaf(-0.9, 15, 4.2, '#6f9a6c');
    leaf(0.9, 15, 4.2, '#6f9a6c');
    leaf(-0.45, 19, 4.6, '#7fa97a');
    leaf(0.45, 19, 4.6, '#7fa97a');
    leaf(0, 22, 5, '#8db886');
    if (bloom > 0) {
      const r = 3.4 * (1 - Math.pow(1 - bloom, 3));
      ctx.save();
      ctx.translate(x, -38);
      ctx.fillStyle = '#f2a6b6';
      for (let i = 0; i < 5; i++) {
        const a = (i / 5) * Math.PI * 2;
        ctx.beginPath();
        ctx.arc(Math.cos(a) * r * 0.9, Math.sin(a) * r * 0.9, r * 0.75, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.fillStyle = '#f6d36b';
      ctx.beginPath();
      ctx.arc(0, 0, r * 0.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
    // Pot: tapered, with a rim.
    ctx.fillStyle = '#c97a55';
    ctx.beginPath();
    ctx.moveTo(x - 10, -14);
    ctx.lineTo(x + 10, -14);
    ctx.lineTo(x + 7.5, 0);
    ctx.lineTo(x - 7.5, 0);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = 'rgba(0,0,0,0.12)';
    ctx.beginPath();
    ctx.moveTo(x + 3, -14);
    ctx.lineTo(x + 10, -14);
    ctx.lineTo(x + 7.5, 0);
    ctx.lineTo(x + 2, 0);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#d58a64';
    ctx.beginPath();
    ctx.roundRect(x - 12, -18, 24, 5, 1.5);
    ctx.fill();
  }

  // A postcard taped to the wall: a little sun over hills.
  drawPostcard(ctx, x, y) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(-0.08);
    ctx.shadowColor = this.sh(0.18);
    ctx.shadowBlur = 4;
    ctx.shadowOffsetY = 1.5;
    ctx.fillStyle = '#fbf8f1';
    ctx.fillRect(-21, -15, 42, 30);
    ctx.shadowColor = 'transparent';
    ctx.save();
    ctx.beginPath();
    ctx.rect(-18, -12, 36, 24);
    ctx.clip();
    ctx.fillStyle = '#cfe3ee';
    ctx.fillRect(-18, -12, 36, 24);
    ctx.fillStyle = '#f6d36b';
    ctx.beginPath();
    ctx.arc(8, -3, 4.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#9fbf95';
    ctx.beginPath();
    ctx.moveTo(-18, 12);
    ctx.quadraticCurveTo(-8, -2, 4, 6);
    ctx.quadraticCurveTo(12, 1, 18, 5);
    ctx.lineTo(18, 12);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
    ctx.fillStyle = 'rgba(255,240,200,0.75)';
    ctx.save();
    ctx.translate(0, -15);
    ctx.rotate(0.1);
    ctx.fillRect(-8, -3, 16, 6);
    ctx.restore();
    ctx.restore();
  }

  // A little wooden frame on a nail, holding a yellow note with a star.
  drawFrame(ctx, x, y) {
    ctx.save();
    ctx.translate(x, y);
    ctx.strokeStyle = this.dark ? 'rgba(255,255,255,0.25)' : 'rgba(31,36,33,0.3)';
    ctx.lineWidth = 0.8;
    ctx.beginPath();
    ctx.moveTo(-8, -14);
    ctx.lineTo(0, -21);
    ctx.lineTo(8, -14);
    ctx.stroke();
    ctx.fillStyle = this.dark ? '#bbb' : '#6b6f6c';
    ctx.beginPath();
    ctx.arc(0, -21, 1.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.rotate(0.03);
    ctx.shadowColor = this.sh(0.2);
    ctx.shadowBlur = 4;
    ctx.shadowOffsetY = 2;
    ctx.fillStyle = '#b48a5a';
    ctx.fillRect(-15, -14, 30, 30);
    ctx.shadowColor = 'transparent';
    ctx.fillStyle = '#f4efe6';
    ctx.fillRect(-11, -10, 22, 22);
    ctx.fillStyle = '#ffe27a';
    ctx.save();
    ctx.rotate(-0.06);
    ctx.fillRect(-7, -6, 14, 14);
    ctx.fillStyle = '#2b2b2b';
    ctx.beginPath();
    for (let i = 0; i < 10; i++) {
      const r = i % 2 ? 2 : 4.6;
      const a = -Math.PI / 2 + (i * Math.PI) / 5;
      ctx.lineTo(Math.cos(a) * r, 1 + Math.sin(a) * r);
    }
    ctx.closePath();
    ctx.fill();
    ctx.restore();
    ctx.restore();
  }

  // A thin wooden shelf on the wall. It stays put while the jar moves.
  drawShelf(ctx, topY) {
    const sc = this.scale;
    const hw = (S.hw + 40) * sc;
    const x = this.cx - hw;
    const w = hw * 2;
    const top = 5 * sc;
    const face = 9 * sc;
    ctx.save();
    // Soft shadow the plank casts on the wall below it.
    ctx.shadowColor = this.sh(0.16);
    ctx.shadowBlur = 10 * sc;
    ctx.shadowOffsetY = 5 * sc;
    ctx.fillStyle = '#c9ab80';
    ctx.fillRect(x, topY, w, face);
    ctx.restore();
    // Top surface, seen from slightly above.
    ctx.fillStyle = '#dcc6a2';
    ctx.fillRect(x, topY - top, w, top);
    // Front face with a little grain.
    ctx.fillStyle = '#c9ab80';
    ctx.fillRect(x, topY, w, face);
    ctx.save();
    ctx.beginPath();
    ctx.rect(x, topY - top, w, top + face);
    ctx.clip();
    ctx.strokeStyle = 'rgba(120,86,48,0.12)';
    ctx.lineWidth = 0.8;
    for (const [fy, phase] of [[0.3, 0.2], [0.62, 1.4], [0.85, 2.6]]) {
      ctx.beginPath();
      const y = topY + face * fy;
      ctx.moveTo(x, y);
      for (let px = 0; px <= w; px += 12) ctx.lineTo(x + px, y + Math.sin(px / 70 + phase) * 0.9 * sc);
      ctx.stroke();
    }
    ctx.restore();
    // Crisp edge where the top meets the front.
    ctx.fillStyle = 'rgba(255,255,255,0.35)';
    ctx.fillRect(x, topY - top, w, 1);
    ctx.fillStyle = 'rgba(120,86,48,0.25)';
    ctx.fillRect(x, topY, w, 1);
  }

  drawBackGlass(ctx) {
    const g = ctx.createLinearGradient(-S.hw, 0, S.hw, 0);
    g.addColorStop(0, W(0.62));
    g.addColorStop(0.16, W(0.22));
    g.addColorStop(0.62, W(0.12));
    g.addColorStop(1, W(0.46));
    ctx.fillStyle = g;
    ctx.fill(this.outerPath);
    ctx.fillStyle = T('206,222,214', 0.16);
    ctx.fill(this.outerPath);

    // The inside of the base, seen through the front.
    const by = S.bottom - S.base;
    ctx.beginPath();
    ctx.ellipse(0, by, S.hw - S.glass - 10, 9, 0, 0, Math.PI * 2);
    ctx.fillStyle = W(0.3);
    ctx.fill();
    ctx.strokeStyle = O(0.07);
    ctx.lineWidth = 1;
    ctx.stroke();

    // Back edge of the lip.
    ctx.beginPath();
    ctx.ellipse(0, S.lipTop + 2, S.nw + 3, 6, 0, Math.PI, Math.PI * 2);
    ctx.strokeStyle = O(0.12);
    ctx.stroke();
  }

  drawPapers(ctx) {
    const d = this.dpr;
    ctx.shadowColor = this.sh(0.2);
    ctx.shadowBlur = 2 * d * this.scale;
    for (const b of this.papers) {
      const p = b.paper;
      // Shadow offset is in screen space, so it always falls downward.
      ctx.shadowOffsetX = 0;
      ctx.shadowOffsetY = 0.8 * d * this.scale;
      ctx.save();
      // Out of focus: faded, so the chosen platform's notes stand out.
      if (!this.inFocus(p)) ctx.globalAlpha = 0.28;
      ctx.translate(b.position.x, b.position.y);
      ctx.rotate(b.angle);
      ctx.drawImage(p.sprite, -p.w / 2 - p.pad, -p.h / 2 - p.pad, p.w + p.pad * 2, p.h + p.pad * 2);
      ctx.restore();
    }
    ctx.shadowColor = 'transparent';
    ctx.shadowBlur = 0;
    ctx.shadowOffsetY = 0;
  }

  /*
   * A sheet folds twice: f1 brings the top half down over the bottom,
   * then f2 brings the right half over the left. Unfolding runs f2 back
   * first, then f1. Each half is drawn as a flat face squashed by
   * cos(angle), with the far side shown once it passes edge-on.
   */
  drawSlip(ctx, sl) {
    const { W, H } = sl;
    const c1 = Math.cos(Math.PI * sl.f1);
    const c2 = Math.cos(Math.PI * sl.f2);
    ctx.save();
    ctx.translate(sl.x, sl.y);
    ctx.rotate(sl.a);
    ctx.scale(sl.s * Math.max(sl.sx ?? 1, 0.001), sl.s);
    ctx.globalAlpha = sl.alpha;
    // Keep what is visible centred on (x, y) as it folds.
    ctx.translate((W / 4) * sl.f2, (-H / 4) * sl.f1);

    // Silhouette carries the drop shadow; the faces paint over it.
    let x0 = -W / 2, x1 = W / 2, y0 = Math.min(0, (-H / 2) * c1);
    const y1 = H / 2;
    if (sl.f2 > 0) {
      y0 = 0;
      x1 = c2 > 0 ? (W / 2) * c2 : 0;
    }
    // Same corner radius as the slips in the jar, so it reads as one paper.
    const silhouette = new Path2D();
    silhouette.roundRect(x0, y0, x1 - x0, y1 - y0, PAPER_RADIUS);
    // Two shadow layers: a tight contact shadow and a soft ambient one that
    // spreads as the sheet lifts. Offsets are in screen pixels.
    const px = this.dpr * this.scale * sl.s;
    ctx.fillStyle = sl.color;
    ctx.shadowColor = this.sh(0.05 + 0.07 * sl.lift);
    ctx.shadowBlur = (2 + 14 * sl.lift) * px;
    ctx.shadowOffsetY = (1 + 6 * sl.lift) * px;
    ctx.fill(silhouette);
    ctx.shadowColor = this.sh(0.12 - 0.04 * sl.lift);
    ctx.shadowBlur = 1.5 * px;
    ctx.shadowOffsetY = 0.5 * px;
    ctx.fill(silhouette);
    ctx.shadowColor = 'transparent';
    ctx.clip(silhouette);

    if (sl.f2 === 0) {
      this.drawFace(ctx, sl, -W / 2, 0, W, H / 2, true, 0);
      ctx.save();
      if (c1 >= 0) {
        ctx.scale(1, Math.max(c1, 0.001));
        this.drawFace(ctx, sl, -W / 2, -H / 2, W, H / 2, true, (1 - c1) * 0.22);
      } else {
        ctx.scale(1, -c1);
        this.drawFace(ctx, sl, -W / 2, 0, W, H / 2, false, (1 + c1) * 0.16);
      }
      ctx.restore();
    } else {
      this.drawFace(ctx, sl, -W / 2, 0, W / 2, H / 2, false, 0);
      ctx.save();
      if (c2 >= 0) {
        ctx.scale(Math.max(c2, 0.001), 1);
        this.drawFace(ctx, sl, 0, 0, W / 2, H / 2, false, (1 - c2) * 0.22);
      } else {
        ctx.scale(-c2, 1);
        this.drawFace(ctx, sl, -W / 2, 0, W / 2, H / 2, false, (1 + c2) * 0.16);
      }
      ctx.restore();
    }
    ctx.restore();
  }

  drawFace(ctx, sl, x, y, w, h, front, shade) {
    ctx.save();
    ctx.beginPath();
    ctx.rect(x, y, w, h);
    ctx.clip();
    ctx.fillStyle = sl.color;
    ctx.fillRect(x, y, w, h);
    const g = ctx.createLinearGradient(0, -sl.H / 2, 0, sl.H / 2);
    g.addColorStop(0, 'rgba(255,255,255,0.22)');
    g.addColorStop(1, 'rgba(0,0,0,0.04)');
    ctx.fillStyle = g;
    ctx.fillRect(x, y, w, h);
    if (!this.grainPattern) {
      this.grainPattern = ctx.createPattern(this.grain, 'repeat');
      this.grainPattern.setTransform(new DOMMatrix().scale(0.5));
    }
    ctx.fillStyle = this.grainPattern;
    ctx.fillRect(x, y, w, h);

    if (front) {
      ctx.fillStyle = 'rgba(43,43,43,0.9)';
      ctx.font = `300 5.5px ${HAND}`;
      ctx.fillText(sl.platform, -sl.W / 2 + 9, -sl.H / 2 + 9);
      ctx.fillStyle = INK;
      ctx.font = `300 8.5px ${HAND}`;
      sl.lines.forEach((l, i) => ctx.fillText(l, -sl.W / 2 + 9, -sl.H / 2 + 21 + i * LINE_GAP));
      // It has been folded before, so the creases show faintly.
      ctx.strokeStyle = 'rgba(60,50,40,0.055)';
      ctx.lineWidth = 0.5;
      ctx.beginPath();
      ctx.moveTo(-sl.W / 2, 0);
      ctx.lineTo(sl.W / 2, 0);
      ctx.moveTo(0, -sl.H / 2);
      ctx.lineTo(0, sl.H / 2);
      ctx.stroke();
    }

    if (shade > 0) {
      ctx.fillStyle = `rgba(40,35,28,${shade})`;
      ctx.fillRect(x, y, w, h);
    }
    ctx.restore();

    ctx.strokeStyle = 'rgba(50,45,35,0.12)';
    ctx.lineWidth = 0.5;
    ctx.strokeRect(x, y, w, h);
  }

  drawCork(ctx) {
    const top = S.lipTop - 32;
    const bot = S.neckY + 2;
    const tw = S.nw + 2; // wider at the top
    const bw = S.nw - S.glass - 1;
    ctx.save();
    // Lifts and tips around its middle.
    ctx.translate(0, (top + bot) / 2 + this.cork.y);
    ctx.rotate(this.cork.a);
    ctx.translate(0, -(top + bot) / 2);

    ctx.beginPath();
    ctx.moveTo(-bw, bot);
    ctx.lineTo(-tw, top + 4);
    ctx.quadraticCurveTo(-tw, top, -tw + 6, top);
    ctx.lineTo(tw - 6, top);
    ctx.quadraticCurveTo(tw, top, tw, top + 4);
    ctx.lineTo(bw, bot);
    ctx.closePath();
    const g = ctx.createLinearGradient(-tw, 0, tw, 0);
    g.addColorStop(0, '#9b7049');
    g.addColorStop(0.22, '#c49a6f');
    g.addColorStop(0.42, '#d3ae86');
    g.addColorStop(0.75, '#b58a60');
    g.addColorStop(1, '#8f6643');
    ctx.fillStyle = g;
    ctx.fill();
    ctx.fillStyle = this.corkPattern;
    ctx.globalAlpha = 0.75;
    ctx.fill();
    ctx.globalAlpha = 1;
    // Soft shade where the cork meets the glass
    const sg = ctx.createLinearGradient(0, S.lipTop - 4, 0, S.lipTop + 6);
    sg.addColorStop(0, 'rgba(70,45,25,0)');
    sg.addColorStop(1, 'rgba(70,45,25,0.25)');
    ctx.fillStyle = sg;
    ctx.fill();

    // Top face
    ctx.beginPath();
    ctx.ellipse(0, top + 1, tw - 2, 5, 0, 0, Math.PI * 2);
    ctx.fillStyle = '#dcbd98';
    ctx.fill();
    ctx.fillStyle = this.corkPattern;
    ctx.globalAlpha = 0.6;
    ctx.fill();
    ctx.globalAlpha = 1;
    ctx.strokeStyle = 'rgba(110,75,45,0.25)';
    ctx.lineWidth = 0.8;
    ctx.stroke();
    ctx.restore();
  }

  drawFrontGlass(ctx) {
    const hw = S.hw, bottom = S.bottom;
    const by = bottom - S.base;

    ctx.save();
    ctx.clip(this.outerPath);

    // Thick glass base
    const bg = ctx.createLinearGradient(0, by - 4, 0, bottom);
    bg.addColorStop(0, W(0.0));
    bg.addColorStop(0.35, T('214,228,220', 0.45));
    bg.addColorStop(0.85, T('236,244,240', 0.7));
    bg.addColorStop(1, T('160,180,170', 0.4));
    ctx.fillStyle = bg;
    ctx.fillRect(-hw, by - 4, hw * 2, S.base + 6);

    // Edges look darker where you see through more glass.
    const eg = ctx.createLinearGradient(-hw, 0, hw, 0);
    eg.addColorStop(0, E(0.26));
    eg.addColorStop(0.07, E(0.0));
    eg.addColorStop(0.93, E(0.0));
    eg.addColorStop(1, E(0.3));
    ctx.fillStyle = eg;
    ctx.fillRect(-hw, S.lipTop, hw * 2, bottom - S.lipTop);

    // Specular streaks
    const streak = (x, w, y0, y1, alpha) => {
      const sg = ctx.createLinearGradient(0, y0, 0, y1);
      sg.addColorStop(0, W(0));
      sg.addColorStop(0.18, W(alpha));
      sg.addColorStop(0.75, W(alpha * 0.8));
      sg.addColorStop(1, W(0));
      ctx.fillStyle = sg;
      roundRect(ctx, x, y0, w, y1 - y0, w / 2);
      ctx.fill();
    };
    streak(-hw + 13, 10, S.shoulderY + 4, bottom - 36, 0.72);
    streak(-hw + 29, 2.5, S.shoulderY + 20, bottom - 70, 0.4);
    streak(hw - 21, 5, S.shoulderY + 14, bottom - 48, 0.42);
    streak(hw - 9, 1.6, S.shoulderY + 6, bottom - 24, 0.55);

    ctx.restore();

    // Shoulder glint
    ctx.beginPath();
    const p0 = { x: -S.nw + 8, y: S.neckY + 6 };
    const p3 = { x: -hw + 12, y: S.shoulderY + 4 };
    ctx.moveTo(p0.x, p0.y);
    ctx.bezierCurveTo(p0.x, p0.y + 18, p3.x, p3.y - 28, p3.x, p3.y);
    ctx.strokeStyle = W(0.7);
    ctx.lineWidth = 3;
    ctx.lineCap = 'round';
    ctx.stroke();

    // Base rim highlight (front half of an ellipse)
    ctx.beginPath();
    ctx.ellipse(0, by, hw - S.glass - 8, 8, 0, 0.15, Math.PI - 0.15);
    ctx.strokeStyle = W(0.75);
    ctx.lineWidth = 1.2;
    ctx.stroke();

    // Glass thickness: dark outer line, bright inner line.
    ctx.strokeStyle = O(0.2);
    ctx.lineWidth = 1.2;
    ctx.stroke(this.outerPath);
    ctx.strokeStyle = W(0.45);
    ctx.lineWidth = 1;
    ctx.stroke(this.innerPath);

    // Lip ring around the neck
    const lw = S.nw + 5;
    roundRect(ctx, -lw, S.lipTop, lw * 2, 12, 5);
    const lg = ctx.createLinearGradient(-lw, 0, lw, 0);
    lg.addColorStop(0, T('160,180,170', 0.5));
    lg.addColorStop(0.18, W(0.8));
    lg.addColorStop(0.5, T('240,246,243', 0.35));
    lg.addColorStop(0.85, W(0.65));
    lg.addColorStop(1, T('150,170,160', 0.5));
    ctx.fillStyle = lg;
    ctx.fill();
    ctx.strokeStyle = O(0.18);
    ctx.lineWidth = 0.9;
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(-lw + 6, S.lipTop + 3);
    ctx.lineTo(-lw + 30, S.lipTop + 3);
    ctx.strokeStyle = W(0.9);
    ctx.lineWidth = 1.4;
    ctx.stroke();

    // Thread ring just below the lip
    roundRect(ctx, -S.nw - 1, S.lipTop + 14, (S.nw + 1) * 2, 5, 2.5);
    ctx.fillStyle = W(0.35);
    ctx.fill();
    ctx.strokeStyle = O(0.1);
    ctx.stroke();
  }

  destroy() {
    this.running = false;
  }
}

// A still picture of a container with a few notes in it, for the picker.
export function drawContainerPreview(canvas, id) {
  const v = byId(id);
  const dpr = Math.min(window.devicePixelRatio || 1, 2.5);
  const r = canvas.getBoundingClientRect();
  canvas.width = Math.round(r.width * dpr);
  canvas.height = Math.round(r.height * dpr);
  const ctx = canvas.getContext('2d');
  const top = -200, bottom = 160, span = 320;
  const k = Math.min(r.width / span, r.height / (bottom - top));
  ctx.setTransform(dpr * k, 0, 0, dpr * k, (r.width / 2) * dpr, (r.height / 2 - ((bottom + top) / 2) * k) * dpr);
  const fake = { outerPath: toPath(OUTER), innerPath: toPath(INNER), cork: { y: 0, a: 0 }, corkPattern: JarScene.prototype.makeCorkPattern.call({ ctx }) };
  if (v === JAR) JarScene.prototype.drawBackGlass.call(fake, ctx);
  else v.drawBack(ctx);
  const notes = [
    ['#FFE27A', -34, 112, 0.18],
    ['#A9D8F5', 26, 116, -0.12],
    ['#FFB3C1', -6, 92, 0.42],
    ['#FFC48A', 30, 86, -0.5],
    ['#FFE27A', -30, 74, -0.2],
  ];
  ctx.shadowColor = 'rgba(31,36,33,0.2)';
  ctx.shadowBlur = 2 * dpr * k;
  for (const [c, x, y, a] of notes) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(a);
    ctx.fillStyle = c;
    ctx.fillRect(-30, -11, 60, 22);
    ctx.restore();
  }
  ctx.shadowColor = 'transparent';
  if (v === JAR) {
    JarScene.prototype.drawCork.call(fake, ctx);
    JarScene.prototype.drawFrontGlass.call(fake, ctx);
  } else v.drawFront(ctx);
}
