// Search scenes: a flat isometric magnifying glass on an index card.
// Empty (nothing to search, or no match): the card is blank, the glass hops
// across it, finds nothing and hops back. With notes ("type a word to look
// through N ideas"): four sticky notes lie on the card and the glass hops
// from note to note, looking them over. 2.0s loop;
// every pose is a pure function of time. Moving parts are re-projected from
// 3D each frame (strokes stay uniform), with Echo motion blur only on fast
// frames. Built with the flat-isometric-motion engine (src/iso, credits in
// src/iso/THIRD_PARTY.md).
import { gsap } from 'gsap';
import './iso/iso-engine.js';

const ISO = window.ISO;
const LOOP = 2;

export function createSearchScene({ notes = false } = {}) {
  const { v, projector, pathOf, el, ring, hull, shutterClock } = ISO;

  const figure = document.createElement('figure');
  figure.className = 'iso';
  figure.setAttribute('aria-hidden', 'true');
  const svg = el('svg', { viewBox: '0 0 300 240' });
  figure.append(svg);

  const P = projector([34, 132], [0.894, 0.447], [0.894, -0.447]); // 2:1 dimetric
  const V = P.V;
  const clock = shutterClock();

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

  // The index card: blank, with dashed lines where words would go.
  const TOP = 8;
  el('path', {
    d: pathOf([[0, 0, 0], [150, 0, 0], [150, 110, 0], [0, 110, 0]].map(P).map((p) => [p[0] - 9, p[1] + 10])),
    class: 'ink',
  }, gShadow);
  box(0, 0, 0, 150, 110, TOP, ['paper', 'g1', 'g2']).forEach((F) => el('path', { d: pathOf(F.q.map(P)), class: 'o ' + F.cls }, gBase));
  // Sticky notes, one per platform colour, each with a scribbled line.
  const NOTE = 2;
  const SURF = notes ? TOP + NOTE : TOP;
  if (notes) {
    // Far row first (larger y), then left to right, so nearer notes paint over.
    const list = [
      [20, 60, 'y'], [72, 62, 'p'],
      [16, 12, 'o'], [70, 14, 'b'],
    ];
    for (const [x0, y0, c] of list) {
      box(x0, y0, TOP, x0 + 40, y0 + 40, SURF, [c + '0', c + '1', c + '2']).forEach((F) =>
        el('path', { d: pathOf(F.q.map(P)), class: 'o ' + F.cls }, gBase)
      );
      for (const [dy, len] of [[28, 26], [20, 18]]) {
        el('path', { d: pathOf([[x0 + 7, y0 + dy, SURF], [x0 + 7 + len, y0 + dy, SURF]].map(P), false), class: 'dash' }, gBase);
      }
    }
  } else {
    for (const [y, x1] of [[96, 118], [84, 92]]) {
      el('path', { d: pathOf([[16, y, TOP], [x1, y, TOP]].map(P), false), class: 'dash' }, gBase);
    }
  }

  // Floating shadow of the lens on the card, shrinking as it rises.
  const shadow = el('path', { class: 'cast' }, gFloat);

  // The hero: a magnifying glass. Lens ring R, thickness 2T; the handle points
  // toward the viewer (local +x, -y), so it always paints after the lens.
  const R = 27, T = 3, GLASS = 0.72;
  const HA = -Math.PI / 4;
  const hd = [Math.cos(HA), Math.sin(HA), 0];
  const hs = [-hd[1], hd[0], 0];
  const HL0 = R - 3, HL1 = R + 36, HW = 5.5;
  const HANDLE = [];
  for (const z of [-T, T]) {
    for (const [l, w] of [[HL0, -HW], [HL1, -HW], [HL1, HW], [HL0, HW]]) {
      HANDLE.push(v.add(v.add(v.mul(hd, l), v.mul(hs, w)), [0, 0, z]));
    }
  }
  const HFACES = [
    { n: [0, 0, 1], idx: [4, 5, 6, 7], cls: 'p0' },
    { n: [0, 0, -1], idx: [3, 2, 1, 0], cls: 'p2' },
    { n: v.mul(hs, -1), idx: [0, 1, 5, 4], cls: 'p1' },
    { n: hs, idx: [2, 3, 7, 6], cls: 'p1' },
    { n: hd, idx: [1, 2, 6, 5], cls: 'p2' },
  ];

  const [A, B] = notes ? [[40, 80], [92, 82]] : [[44, 62], [98, 50]];
  const REST = SURF + T;
  const H = 46; // hop height in world units
  const wrap = (t) => ((t % LOOP) + LOOP) % LOOP;
  const dir = v.norm([B[0] - A[0], B[1] - A[1], 0]);
  const tiltAxis = [-dir[1], dir[0], 0];

  // Rest at A, hop to B with a tilt, land and rock, rest, hop back, land.
  function hop(t, t0, from, to) {
    const p = (t - t0) / 0.6;
    return {
      x: from[0] + (to[0] - from[0]) * p,
      y: from[1] + (to[1] - from[1]) * p,
      z: REST + 4 * H * p * (1 - p),
      tilt: (to === B ? 1 : -1) * 0.42 * Math.sin(Math.PI * p),
    };
  }
  function land(t, t0, at, sign) {
    const q = (t - t0) / 0.2;
    return { x: at[0], y: at[1], z: REST + 5 * Math.sin(Math.PI * q) * (1 - q), tilt: sign * 0.07 * Math.sin(2 * Math.PI * q) * (1 - q) };
  }
  function pose(time) {
    const t = wrap(time);
    if (t < 0.2) return { x: A[0], y: A[1], z: REST, tilt: 0 };
    if (t < 0.8) return hop(t, 0.2, A, B);
    if (t < 1.0) return land(t, 0.8, B, 1);
    if (t < 1.2) return { x: B[0], y: B[1], z: REST, tilt: 0 };
    if (t < 1.8) return hop(t, 1.2, B, A);
    return land(t, 1.8, A, -1);
  }

  const turn = (p, s) => v.rot(p, tiltAxis, s.tilt);
  const place = (p, s) => v.add(turn(p, s), [s.x, s.y, s.z]);

  function shape(s) {
    const n = turn([0, 0, 1], s);
    const a = turn([1, 0, 0], s), b = turn([0, 1, 0], s);
    const c = [s.x, s.y, s.z];
    const up = v.add(c, v.mul(n, T)), down = v.add(c, v.mul(n, -T));
    const face = v.dot(n, V) > 0 ? up : down;
    return {
      rim: hull([...ring(up, a, b, R), ...ring(down, a, b, R)].map(P)),
      face: ring(face, a, b, R).map(P),
      glass: ring(face, a, b, R * GLASS).map(P),
      glint: ring(face, a, b, R * 0.48, 36).slice(19, 25).map(P),
      handle: HANDLE.map((p) => P(place(p, s))),
      hn: HFACES.map((F) => v.dot(turn(F.n, s), V) > 0),
    };
  }

  function drawGlass(L, s) {
    const g = shape(s);
    L.rim.setAttribute('d', pathOf(g.rim));
    L.face.setAttribute('d', pathOf(g.face) + pathOf(g.glass)); // a ring: the glass shows through
    L.glass.setAttribute('d', pathOf(g.glass));
    L.glint.setAttribute('d', pathOf(g.glint, false));
    HFACES.forEach((F, i) => L.handle[i].setAttribute('d', g.hn[i] ? pathOf(F.idx.map((k) => g.handle[k])) : ''));
  }

  const fx = ISO.echo(gHero, (g) => ({
    rim: el('path', { class: 'o g2' }, g),
    face: el('path', { class: 'o paper', 'fill-rule': 'evenodd' }, g),
    glass: el('path', { class: 'o lens' }, g),
    glint: el('path', { class: 'glint' }, g),
    handle: HFACES.map((F) => el('path', { class: 'o ' + F.cls }, g)),
  }));

  // Key points for the streak: rim and handle tip, in screen px.
  const keys = (s) => {
    const g = shape(s);
    return [g.face[0], g.face[9], g.face[18], g.face[27], g.handle[1], g.handle[2]];
  };

  function render(t) {
    clock.tick();
    const win = fx.open() * clock.dt;
    const ppu = svg.__k || 1;
    const streak = win ? ISO.travel(keys(pose(t - win / 2)), keys(pose(t + win / 2)), ppu) : 0;
    render.streak = streak;
    render.copies = fx.paint((L, u) => drawGlass(L, pose(t + u * win)), streak);

    const s = pose(t);
    const lift = s.z - REST;
    if (lift < 0.5) shadow.setAttribute('d', '');
    else {
      const k = Math.max(0.5, 1 - lift / 100);
      shadow.setAttribute('d', pathOf(ring([s.x, s.y, SURF], [1, 0, 0], [0, 1, 0], R * k).map(P)));
      shadow.style.opacity = String(0.3 * k);
    }
  }

  const tl = gsap.timeline({ repeat: -1, paused: true, onUpdate: () => render(tl.time()) });
  tl.set({}, {}, LOOP);

  let measure = null;
  const reducedQuery = matchMedia('(prefers-reduced-motion: reduce)');
  const still = () => {
    ISO.MB.enabled = false;
    tl.pause();
    render(0.5); // mid-hop, so the still still tells the story
  };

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
  if (import.meta.env.DEV) window[notes ? '__searchNotes' : '__searchScene'] = { render, pose, tl, fx };

  return {
    el: figure,
    attach() {
      if (!measure) measure = ISO.fit(svg);
      else measure();
      sync();
    },
  };
}
