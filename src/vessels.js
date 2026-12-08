/*
 * The containers the notes can live in, besides the glass jar (which jar.js
 * draws itself). All share the jar's frame: "jar units", y grows downward,
 * the base sits on the shelf at y = 150, and everything stays within
 * x ±150 and y ≥ -230, so switching never moves the page around.
 *
 * Each vessel gives:
 *   outer   closed outline, for drawing (top L→R, right side down, bottom R→L, left side up)
 *   inner   closed outline the notes collide with, same traversal. Open
 *           containers close it with an invisible ceiling well above the rim,
 *           so a hard shake never throws notes out.
 *   hw      half width of the body (contact shadow, grabbing)
 *   lipTop  the rim: a note above it is drawn in front of the container
 *   entryY  where a dropped note is handed to physics
 *   drawBack(ctx) / drawFront(ctx), around the notes
 */

const BOTTOM = 150;

/* Glass colours for the wall behind it. On the dark wall the white sheen is
   dimmed (it would look milky) and the edges catch light instead of shade. */
export const G = { dark: false, hi: 1 };
export function setGlassDark(dark) {
  G.dark = dark;
  G.hi = dark ? 0.32 : 1;
}
export const W = (a) => `rgba(255,255,255,${a * (G.dark ? 0.55 : 1)})`; // highlights
export const T = (rgb, a) => `rgba(${rgb},${a * G.hi})`; // tinted body and base
export const E = (a) => (G.dark ? `rgba(200,222,212,${a * 0.45})` : `rgba(90,115,102,${a})`); // thick edges
export const O = (a) => (G.dark ? `rgba(225,238,232,${Math.min(1, a * 1.4)})` : `rgba(55,72,63,${a})`); // outlines
const CEIL = -150; // invisible lid for open containers

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

const toPath = (pts) => {
  const p = new Path2D();
  pts.forEach((pt, i) => (i ? p.lineTo(pt.x, pt.y) : p.moveTo(pt.x, pt.y)));
  p.closePath();
  return p;
};

// A box with a flat top and rounded bottom corners, in outline order.
function cupPts(hw, top, bottom, r) {
  const pts = [{ x: -hw, y: top }, { x: hw, y: top }, { x: hw, y: bottom - r }];
  for (let i = 1; i <= 10; i++) {
    const a = (i / 10) * (Math.PI / 2);
    pts.push({ x: hw - r + r * Math.cos(a), y: bottom - r + r * Math.sin(a) });
  }
  pts.push({ x: -hw + r, y: bottom });
  for (let i = 1; i <= 10; i++) {
    const a = Math.PI / 2 + (i / 10) * (Math.PI / 2);
    pts.push({ x: -hw + r + r * Math.cos(a), y: bottom - r + r * Math.sin(a) });
  }
  return pts;
}

// A round bowl cut flat at the mouth (top) and the foot (bottom).
function bowlPts(R, cy, top, bottom) {
  const ang = (y) => Math.asin((y - cy) / R); // angle from the right, y down
  const a0 = ang(top), a1 = ang(bottom);
  const pts = [];
  const N = 40;
  // Right side, mouth down to foot.
  for (let i = 0; i <= N; i++) {
    const a = a0 + ((a1 - a0) * i) / N;
    pts.push({ x: R * Math.cos(a), y: cy + R * Math.sin(a) });
  }
  // Left side, foot up to mouth.
  for (let i = 0; i <= N; i++) {
    const a = a1 + ((a0 - a1) * i) / N;
    pts.push({ x: -R * Math.cos(a), y: cy + R * Math.sin(a) });
  }
  // Start at the mouth's left end so the top edge comes first.
  return [pts[pts.length - 1], ...pts.slice(0, -1)];
}

/* ---------- glass, shared by the bowl, the pencil cup and the mug ---------- */

function glassBack(ctx, path, hw) {
  const g = ctx.createLinearGradient(-hw, 0, hw, 0);
  g.addColorStop(0, W(0.62));
  g.addColorStop(0.16, W(0.22));
  g.addColorStop(0.62, W(0.12));
  g.addColorStop(1, W(0.46));
  ctx.fillStyle = g;
  ctx.fill(path);
  ctx.fillStyle = T('206,222,214', 0.16);
  ctx.fill(path);
}

function glassFront(ctx, v, { streaks = [], base = 14 } = {}) {
  const { hw, outerPath, innerPath } = v;
  const top = v.lipTop, bottom = BOTTOM, by = bottom - base;
  ctx.save();
  ctx.clip(outerPath);
  // Thick base
  const bg = ctx.createLinearGradient(0, by - 4, 0, bottom);
  bg.addColorStop(0, W(0));
  bg.addColorStop(0.35, T('214,228,220', 0.45));
  bg.addColorStop(0.85, T('236,244,240', 0.7));
  bg.addColorStop(1, T('160,180,170', 0.4));
  ctx.fillStyle = bg;
  ctx.fillRect(-hw, by - 4, hw * 2, base + 6);
  // Darker where you look through more glass.
  const eg = ctx.createLinearGradient(-hw, 0, hw, 0);
  eg.addColorStop(0, E(0.26));
  eg.addColorStop(0.07, E(0));
  eg.addColorStop(0.93, E(0));
  eg.addColorStop(1, E(0.3));
  ctx.fillStyle = eg;
  ctx.fillRect(-hw, top, hw * 2, bottom - top);
  for (const [x, w, y0, y1, alpha] of streaks) {
    const sg = ctx.createLinearGradient(0, y0, 0, y1);
    sg.addColorStop(0, W(0));
    sg.addColorStop(0.18, W(alpha));
    sg.addColorStop(0.75, W(alpha * 0.8));
    sg.addColorStop(1, W(0));
    ctx.fillStyle = sg;
    roundRect(ctx, x, y0, w, y1 - y0, w / 2);
    ctx.fill();
  }
  ctx.restore();
  // Base rim highlight
  ctx.beginPath();
  ctx.ellipse(0, by, v.footW, 7, 0, 0.15, Math.PI - 0.15);
  ctx.strokeStyle = W(0.75);
  ctx.lineWidth = 1.2;
  ctx.stroke();
  // Glass thickness
  ctx.strokeStyle = O(0.2);
  ctx.lineWidth = 1.2;
  ctx.stroke(outerPath);
  ctx.strokeStyle = W(0.45);
  ctx.lineWidth = 1;
  ctx.stroke(innerPath);
}

// A round rim seen slightly from above: the back half behind the notes,
// the front half over them.
function rimBack(ctx, y, rx, ry) {
  ctx.beginPath();
  ctx.ellipse(0, y, rx, ry, 0, Math.PI, Math.PI * 2);
  ctx.strokeStyle = O(0.16);
  ctx.lineWidth = 1.2;
  ctx.stroke();
  ctx.strokeStyle = W(0.5);
  ctx.lineWidth = 3;
  ctx.stroke();
}
function rimFront(ctx, y, rx, ry) {
  ctx.beginPath();
  ctx.ellipse(0, y, rx, ry, 0, 0, Math.PI);
  ctx.strokeStyle = W(0.85);
  ctx.lineWidth = 3.5;
  ctx.stroke();
  ctx.strokeStyle = O(0.22);
  ctx.lineWidth = 1;
  ctx.stroke();
  // A glint on the left of the rim.
  ctx.beginPath();
  ctx.ellipse(0, y, rx, ry, 0, Math.PI * 0.62, Math.PI * 0.86);
  ctx.strokeStyle = W(1);
  ctx.lineWidth = 2;
  ctx.stroke();
}

/* ---------- fishbowl ---------- */

const BOWL = { R: 134, cy: 26, top: -80, glass: 5, base: 10 };
const fishbowl = {
  id: 'fishbowl',
  name: 'Fishbowl',
  tab: 'Bowl',
  hw: BOWL.R,
  footW: 44,
  lipTop: BOWL.top - 6,
  entryY: BOWL.top + 18,
  outer: bowlPts(BOWL.R, BOWL.cy, BOWL.top, BOTTOM),
  inner: bowlPts(BOWL.R - BOWL.glass, BOWL.cy, BOWL.top, BOTTOM - BOWL.base),
  spawnX: 70,
  drawBack(ctx) {
    glassBack(ctx, this.outerPath, this.hw);
    // The far side of the floor, seen through the front.
    ctx.beginPath();
    ctx.ellipse(0, BOTTOM - BOWL.base, 52, 7, 0, 0, Math.PI * 2);
    ctx.fillStyle = W(0.3);
    ctx.fill();
    rimBack(ctx, BOWL.top, this.mouth + 3, 8);
  },
  drawFront(ctx) {
    glassFront(ctx, this, {
      base: BOWL.base,
      streaks: [
        [-BOWL.R + 30, 9, -20, 70, 0.5],
        [BOWL.R - 26, 4, -10, 60, 0.4],
      ],
    });
    // A long curved glint that follows the bowl.
    ctx.beginPath();
    ctx.arc(0, BOWL.cy, BOWL.R - 12, Math.PI * 0.78, Math.PI * 1.12);
    ctx.strokeStyle = W(0.75);
    ctx.lineWidth = 3;
    ctx.lineCap = 'round';
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(0, BOWL.cy, BOWL.R - 12, Math.PI * 1.88, Math.PI * 1.98);
    ctx.lineWidth = 2;
    ctx.stroke();
    rimFront(ctx, BOWL.top, this.mouth + 3, 8);
  },
};
fishbowl.mouth = Math.sqrt(BOWL.R ** 2 - (BOWL.top - BOWL.cy) ** 2);

/* ---------- pencil cup ---------- */

const CUP = { hw: 92, top: -150, glass: 6, base: 18, r: 12 };
const cup = {
  id: 'cup',
  name: 'Pencil cup',
  tab: 'Cup',
  hw: CUP.hw,
  footW: CUP.hw - 14,
  lipTop: CUP.top - 6,
  entryY: CUP.top + 16,
  outer: cupPts(CUP.hw, CUP.top, BOTTOM, CUP.r),
  inner: cupPts(CUP.hw - CUP.glass, CUP.top, BOTTOM - CUP.base, CUP.r - 4),
  spawnX: 50,
  drawBack(ctx) {
    glassBack(ctx, this.outerPath, this.hw);
    rimBack(ctx, CUP.top, CUP.hw, 8);
  },
  drawFront(ctx) {
    glassFront(ctx, this, {
      base: CUP.base,
      streaks: [
        [-CUP.hw + 12, 9, CUP.top + 20, BOTTOM - 40, 0.7],
        [-CUP.hw + 26, 2.5, CUP.top + 40, BOTTOM - 80, 0.4],
        [CUP.hw - 18, 5, CUP.top + 30, BOTTOM - 50, 0.42],
      ],
    });
    rimFront(ctx, CUP.top, CUP.hw, 8);
  },
};

/* ---------- glass mug ---------- */

const MUG = { hw: 104, top: -116, glass: 6, base: 14, r: 24 };
const mug = {
  id: 'mug',
  name: 'Glass mug',
  tab: 'Mug',
  hw: MUG.hw,
  footW: MUG.hw - 22,
  lipTop: MUG.top - 6,
  entryY: CEIL + 16,
  outer: cupPts(MUG.hw, MUG.top, BOTTOM, MUG.r),
  // Room above the rim, so a full mug heaps up instead of packing tight.
  inner: cupPts(MUG.hw - MUG.glass, CEIL, BOTTOM - MUG.base, MUG.r - 6),
  innerShown: cupPts(MUG.hw - MUG.glass, MUG.top, BOTTOM - MUG.base, MUG.r - 6),
  spawnX: 60,
  handle() {
    // A D-shaped loop on the right, as a ring between two curves.
    const p = new Path2D();
    const x0 = MUG.hw - 2;
    p.moveTo(x0, -58);
    p.bezierCurveTo(x0 + 56, -64, x0 + 52, 92, x0, 84);
    p.lineTo(x0, 66);
    p.bezierCurveTo(x0 + 32, 70, x0 + 34, -40, x0, -40);
    p.closePath();
    return p;
  },
  drawBack(ctx) {
    glassBack(ctx, this.outerPath, this.hw);
    rimBack(ctx, MUG.top, MUG.hw, 8);
  },
  drawFront(ctx) {
    glassFront(ctx, this, {
      base: MUG.base,
      streaks: [
        [-MUG.hw + 12, 10, MUG.top + 18, BOTTOM - 36, 0.7],
        [-MUG.hw + 28, 2.5, MUG.top + 34, BOTTOM - 70, 0.4],
        [MUG.hw - 20, 5, MUG.top + 26, BOTTOM - 46, 0.42],
      ],
    });
    const h = (this._handle ??= this.handle());
    const g = ctx.createLinearGradient(MUG.hw, 0, MUG.hw + 46, 0);
    g.addColorStop(0, W(0.35));
    g.addColorStop(0.5, T('214,228,220', 0.55));
    g.addColorStop(1, T('160,180,170', 0.4));
    ctx.fillStyle = g;
    ctx.fill(h);
    ctx.strokeStyle = O(0.22);
    ctx.lineWidth = 1.1;
    ctx.stroke(h);
    ctx.beginPath();
    ctx.moveTo(MUG.hw + 10, -48);
    ctx.bezierCurveTo(MUG.hw + 40, -44, MUG.hw + 42, 20, MUG.hw + 36, 40);
    ctx.strokeStyle = W(0.8);
    ctx.lineWidth = 2;
    ctx.lineCap = 'round';
    ctx.stroke();
    rimFront(ctx, MUG.top, MUG.hw, 8);
  },
};

/* ---------- cardboard box ---------- */

const BOX = { hw: 132, front: 50, back: 26, inset: 12, flap: 16 };
const KRAFT = '#c9a274';
const box = {
  id: 'box',
  name: 'Cardboard box',
  tab: 'Box',
  soft: true,
  hw: BOX.hw,
  lipTop: BOX.back,
  entryY: CEIL + 16,
  outer: cupPts(BOX.hw, BOX.back - 50, BOTTOM, 2),
  inner: cupPts(BOX.hw - 10, CEIL, BOTTOM - 8, 2),
  spawnX: 90,
  drawBack(ctx) {
    const bw = BOX.hw - BOX.inset;
    // Flaps folded open behind: back one up, the sides leaning out.
    ctx.fillStyle = '#d6b388';
    ctx.beginPath();
    ctx.moveTo(-bw, BOX.back);
    ctx.lineTo(-bw + 6, BOX.back - 48);
    ctx.lineTo(bw - 6, BOX.back - 48);
    ctx.lineTo(bw, BOX.back);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = 'rgba(110,78,44,0.25)';
    ctx.lineWidth = 1;
    ctx.stroke();
    for (const s of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(s * bw, BOX.back);
      ctx.lineTo(s * (bw + BOX.flap), BOX.back - 34);
      ctx.lineTo(s * (BOX.hw + BOX.flap), BOX.front - 30);
      ctx.lineTo(s * BOX.hw, BOX.front);
      ctx.closePath();
      ctx.fillStyle = s < 0 ? '#cfa97b' : '#c29a6a';
      ctx.fill();
      ctx.stroke();
    }
    // The inside: back wall in shade.
    const g = ctx.createLinearGradient(0, BOX.back, 0, BOX.front + 40);
    g.addColorStop(0, '#a98257');
    g.addColorStop(1, '#8e6a44');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.moveTo(-bw, BOX.back);
    ctx.lineTo(bw, BOX.back);
    ctx.lineTo(BOX.hw, BOX.front);
    ctx.lineTo(BOX.hw, BOTTOM);
    ctx.lineTo(-BOX.hw, BOTTOM);
    ctx.lineTo(-BOX.hw, BOX.front);
    ctx.closePath();
    ctx.fill();
  },
  drawFront(ctx) {
    const top = BOX.front, h = BOTTOM - top;
    const g = ctx.createLinearGradient(-BOX.hw, 0, BOX.hw, 0);
    g.addColorStop(0, '#bd9566');
    g.addColorStop(0.3, KRAFT);
    g.addColorStop(0.8, '#cfa97b');
    g.addColorStop(1, '#b88f60');
    ctx.fillStyle = g;
    ctx.fillRect(-BOX.hw, top, BOX.hw * 2, h);
    // Shade toward the floor.
    const sg = ctx.createLinearGradient(0, top, 0, BOTTOM);
    sg.addColorStop(0, 'rgba(255,255,255,0.12)');
    sg.addColorStop(1, 'rgba(90,60,30,0.14)');
    ctx.fillStyle = sg;
    ctx.fillRect(-BOX.hw, top, BOX.hw * 2, h);
    // Packing tape down the middle.
    ctx.fillStyle = 'rgba(214,190,150,0.55)';
    ctx.fillRect(-14, top, 28, h);
    ctx.fillStyle = 'rgba(255,255,255,0.18)';
    ctx.fillRect(-14, top, 28, 2);
    // Corrugated edge and the side walls' top edges.
    ctx.fillStyle = '#e2c79f';
    ctx.fillRect(-BOX.hw, top - 2, BOX.hw * 2, 3);
    ctx.strokeStyle = 'rgba(120,86,50,0.35)';
    ctx.lineWidth = 0.8;
    ctx.beginPath();
    for (let x = -BOX.hw + 2; x < BOX.hw; x += 4) ctx.arc(x, top, 1.2, Math.PI, 0);
    ctx.stroke();
    const bw = BOX.hw - BOX.inset;
    ctx.lineWidth = 2.5;
    ctx.strokeStyle = '#ddc097';
    for (const s of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(s * BOX.hw, top);
      ctx.lineTo(s * bw, BOX.back);
      ctx.stroke();
    }
    ctx.strokeStyle = 'rgba(110,78,44,0.3)';
    ctx.lineWidth = 1;
    ctx.strokeRect(-BOX.hw, top, BOX.hw * 2, h);
  },
};

/* ---------- wooden crate ---------- */

const CRATE = { hw: 122, front: 10, back: -8, post: 12, slats: [[12, 46], [56, 90], [100, 134]] };
function plank(ctx, x, y, w, h, light) {
  const g = ctx.createLinearGradient(0, y, 0, y + h);
  g.addColorStop(0, light ? '#e6cb9f' : '#c9a876');
  g.addColorStop(1, light ? '#d4b384' : '#b69363');
  ctx.fillStyle = g;
  ctx.fillRect(x, y, w, h);
  // Grain
  ctx.save();
  ctx.beginPath();
  ctx.rect(x, y, w, h);
  ctx.clip();
  ctx.strokeStyle = 'rgba(120,84,44,0.16)';
  ctx.lineWidth = 0.7;
  for (const f of [0.28, 0.55, 0.8]) {
    ctx.beginPath();
    const gy = y + h * f;
    ctx.moveTo(x, gy);
    for (let px = 0; px <= w; px += 10) ctx.lineTo(x + px, gy + Math.sin(px / 23 + f * 9) * 1.1);
    ctx.stroke();
  }
  ctx.restore();
  ctx.strokeStyle = 'rgba(100,70,36,0.28)';
  ctx.lineWidth = 0.8;
  ctx.strokeRect(x, y, w, h);
}
const crate = {
  id: 'crate',
  name: 'Wooden crate',
  tab: 'Crate',
  soft: true,
  hw: CRATE.hw,
  lipTop: CRATE.back,
  entryY: CEIL + 16,
  outer: cupPts(CRATE.hw, CRATE.back, BOTTOM, 2),
  inner: cupPts(CRATE.hw - 14, CEIL, BOTTOM - 10, 2),
  spawnX: 70,
  drawBack(ctx) {
    const bw = CRATE.hw - 10;
    // The far side, seen between the front slats.
    ctx.fillStyle = 'rgba(120,88,52,0.18)';
    ctx.fillRect(-bw, CRATE.back, bw * 2, BOTTOM - CRATE.back);
    for (const [y0, y1] of CRATE.slats) plank(ctx, -bw, y0 - 18, bw * 2, y1 - y0, false);
    ctx.fillStyle = 'rgba(70,48,24,0.18)';
    ctx.fillRect(-bw, CRATE.back, bw * 2, BOTTOM - CRATE.back);
  },
  drawFront(ctx) {
    const { hw, post } = CRATE;
    const bw = hw - 10;
    // Top edges of the side boards, running back.
    for (const s of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(s * hw, CRATE.front);
      ctx.lineTo(s * bw, CRATE.back);
      ctx.lineTo(s * (bw - post), CRATE.back);
      ctx.lineTo(s * (hw - post), CRATE.front);
      ctx.closePath();
      ctx.fillStyle = '#e8d0a8';
      ctx.fill();
      ctx.strokeStyle = 'rgba(100,70,36,0.28)';
      ctx.lineWidth = 0.8;
      ctx.stroke();
    }
    for (const [y0, y1] of CRATE.slats) plank(ctx, -hw, y0, hw * 2, y1 - y0, true);
    plank(ctx, -hw, 140, hw * 2, 10, true);
    for (const s of [-1, 1]) {
      const x = s < 0 ? -hw : hw - post;
      plank(ctx, x, CRATE.front, post, BOTTOM - CRATE.front, true);
      // Nails
      ctx.fillStyle = 'rgba(80,70,60,0.55)';
      for (const [y0] of CRATE.slats) {
        ctx.beginPath();
        ctx.arc(x + post / 2, y0 + 8, 1.4, 0, Math.PI * 2);
        ctx.arc(x + post / 2, y0 + 26, 1.4, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  },
};

export const VESSELS = [fishbowl, cup, mug, box, crate];
for (const v of VESSELS) {
  v.outerPath = toPath(v.outer);
  v.innerPath = toPath(v.innerShown ?? v.inner); // drawn; the walls use v.inner
  v.footW ??= v.hw - 14;
}
