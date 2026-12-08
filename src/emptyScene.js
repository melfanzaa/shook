// "Nothing planned": a flat isometric sticky-note pad on a blank day card.
// The top sheet hops, does one full flip with nothing written on it, and
// lands back on the pad. 2.0s loop; every pose is a pure function of time.
// Moving parts are re-projected from 3D each frame (strokes stay uniform),
// with Echo motion blur only on fast frames. Built with the
// flat-isometric-motion engine (src/iso, credits in src/iso/THIRD_PARTY.md).
import { gsap } from 'gsap';
import './iso/iso-engine.js';

const ISO = window.ISO;
const LOOP = 2;

export function createEmptyScene() {
  const { v, projector, pathOf, el, ring, shutterClock } = ISO;

  const figure = document.createElement('figure');
  figure.className = 'iso';
  figure.setAttribute('aria-hidden', 'true');
  const svg = el('svg', { viewBox: '0 0 300 240' });
  figure.append(svg);

  const P = projector([34, 132], [0.894, 0.447], [0.894, -0.447]); // 2:1 dimetric
  const V = P.V;
  const clock = shutterClock();

  // Axis-aligned box, visible faces only (top, front, right).
  const box = (x0, y0, z0, x1, y1, z1, cls) =>
    [
      { n: [0, 0, 1], q: [[x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]], cls: cls[0] },
      { n: [0, -1, 0], q: [[x0, y0, z1], [x1, y0, z1], [x1, y0, z0], [x0, y0, z0]], cls: cls[1] },
      { n: [1, 0, 0], q: [[x1, y0, z1], [x1, y1, z1], [x1, y1, z0], [x1, y0, z0]], cls: cls[2] },
    ].filter((F) => v.dot(F.n, V) > 0);

  const gShadow = el('g', {}, svg);
  const gBase = el('g', {}, svg);
  const gFloat = el('g', {}, svg);
  const gHero = el('g', {}, svg);

  // The day card: a blank calendar page with two binding holes.
  const CARD = [0, 0, 0, 150, 110, 8];
  el('path', {
    d: pathOf([[0, 0, 0], [150, 0, 0], [150, 110, 0], [0, 110, 0]].map(P).map((p) => [p[0] - 9, p[1] + 10])),
    class: 'ink',
  }, gShadow);
  box(...CARD, ['paper', 'g1', 'g2']).forEach((F) => el('path', { d: pathOf(F.q.map(P)), class: 'o ' + F.cls }, gBase));
  // Along the far edge, clear of the pad, so both stay visible.
  for (const x of [114, 138]) {
    el('path', { d: pathOf(ring([x, 101, 8], [1, 0, 0], [0, 1, 0], 4.5, 24).map(P)), class: 'ink' }, gBase);
  }

  // The pad: a stack of yellow sheets, with a stitch line for the sheet edges.
  const PAD = { x0: 45, x1: 105, y0: 22, y1: 82, z0: 8, z1: 22 };
  box(PAD.x0, PAD.y0, PAD.z0, PAD.x1, PAD.y1, PAD.z1, ['y0', 'y1', 'y2']).forEach((F) =>
    el('path', { d: pathOf(F.q.map(P)), class: 'o ' + F.cls }, gBase)
  );
  const zm = (PAD.z0 + PAD.z1) / 2;
  el('path', {
    d: pathOf([[PAD.x0 + 4, PAD.y0, zm], [PAD.x1, PAD.y0, zm], [PAD.x1, PAD.y1 - 4, zm]].map(P), false),
    class: 'dash',
  }, gBase);

  // Floating shadow of the sheet on the pad, shrinking as it rises.
  const shadow = el('path', { class: 'cast' }, gFloat);

  // The hero: one sheet, 60 x 60 x 2, centred over the pad.
  const HW = 30, HT = 1;
  const REST = PAD.z1 + HT;
  const C0 = [(PAD.x0 + PAD.x1) / 2, (PAD.y0 + PAD.y1) / 2];
  const FACES = [
    { n: [0, 0, 1], idx: [4, 5, 6, 7], cls: 'y0' }, // front of the note
    { n: [0, 0, -1], idx: [3, 2, 1, 0], cls: 'y3' }, // its back
    { n: [0, -1, 0], idx: [0, 1, 5, 4], cls: 'y1' },
    { n: [0, 1, 0], idx: [2, 3, 7, 6], cls: 'y1' },
    { n: [1, 0, 0], idx: [1, 2, 6, 5], cls: 'y2' },
    { n: [-1, 0, 0], idx: [3, 0, 4, 7], cls: 'y2' },
  ];
  const LOCAL = [
    [-HW, -HW, -HT], [HW, -HW, -HT], [HW, HW, -HT], [-HW, HW, -HT],
    [-HW, -HW, HT], [HW, -HW, HT], [HW, HW, HT], [-HW, HW, HT],
  ];

  const ease = gsap.parseEase('power2.inOut');
  const wrap = (t) => ((t % LOOP) + LOOP) % LOOP;
  const H = 64; // hop height in world units

  // Rest, hop with one full flip, land with a small rebound and rock, rest.
  function pose(time) {
    const t = wrap(time);
    let z = REST, flip = 0, rock = 0;
    if (t >= 0.3 && t < 1.15) {
      const p = (t - 0.3) / 0.85;
      z = REST + 4 * H * p * (1 - p);
      flip = Math.PI * 2 * ease(p);
    } else if (t >= 1.15 && t < 1.5) {
      const q = (t - 1.15) / 0.35;
      z = REST + 7 * Math.sin(Math.PI * q) * (1 - q);
      rock = 0.07 * Math.sin(2 * Math.PI * q) * (1 - q);
    }
    return { z, flip, rock };
  }

  const turn = (p, s) => v.rot(v.rot(p, [1, 0, 0], s.flip), [0, 1, 0], s.rock);
  const corners = (s) => LOCAL.map((c) => v.add(turn(c, s), [C0[0], C0[1], s.z]));

  function drawSheet(L, s) {
    const pts = corners(s).map(P);
    FACES.forEach((F, i) => {
      const facing = v.dot(turn(F.n, s), V) > 0;
      L.faces[i].setAttribute('d', facing ? pathOf(F.idx.map((k) => pts[k])) : '');
    });
  }

  const fx = ISO.echo(gHero, (g) => ({
    faces: FACES.map((F) => el('path', { class: 'o ' + F.cls }, g)),
  }));

  function render(t) {
    clock.tick();
    const win = fx.open() * clock.dt;
    const ppu = svg.__k || 1;
    const a = corners(pose(t - win / 2)).map(P);
    const b = corners(pose(t + win / 2)).map(P);
    const streak = win ? ISO.travel(a, b, ppu) : 0;
    render.streak = streak;
    render.copies = fx.paint((L, u) => drawSheet(L, pose(t + u * win)), streak);

    // Shadow on the pad: smaller and lighter the higher the sheet goes.
    const lift = pose(t).z - REST;
    if (lift < 0.5) shadow.setAttribute('d', '');
    else {
      const k = Math.max(0.45, 1 - lift / 110);
      const r = HW * k;
      shadow.setAttribute('d', pathOf([[-r, -r], [r, -r], [r, r], [-r, r]].map(([x, y]) => P([C0[0] + x, C0[1] + y, PAD.z1]))));
      shadow.style.opacity = String(0.32 * k);
    }
  }

  const tl = gsap.timeline({ repeat: -1, paused: true, onUpdate: () => render(tl.time()) });
  tl.set({}, {}, LOOP);

  let measure = null;
  const reducedQuery = matchMedia('(prefers-reduced-motion: reduce)');
  const still = () => {
    ISO.MB.enabled = false;
    tl.pause();
    render(0.62); // mid-flip, so the still still tells the story
  };

  // Play only while on screen.
  let visible = false;
  const sync = () => {
    if (reducedQuery.matches) return still();
    ISO.MB.enabled = true;
    if (visible && figure.isConnected) tl.play();
    else tl.pause();
  };
  new IntersectionObserver((entries) => {
    visible = entries[entries.length - 1].isIntersecting;
    sync();
  }).observe(figure);
  reducedQuery.addEventListener('change', sync);

  render(0);
  if (import.meta.env.DEV) window.__emptyScene = { render, pose, tl, fx };

  return {
    el: figure,
    // Call after the figure is placed in the page, so strokes match its size.
    attach() {
      if (!measure) measure = ISO.fit(svg);
      else measure();
      sync();
    },
  };
}
