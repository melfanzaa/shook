import './style.css';
import { JarScene, CONTAINERS, drawContainerPreview } from './jar.js';
import { PaperSound } from './audio.js';
import { needsMotionPermission, requestMotionPermission, listenToMotion } from './motion.js';

import { formatFor, pickHooks } from './prompts.js';
import { nextSpark } from './sparks.js';
import { dealFreshExamples, openIdeas, wallIdeas, doneIdeas, deleteIdea, putIdea, exportIdeas, importIdeas, allIdeas, addIdea, getIdea, updateIdea, renamePillar, emptyBrief, isDusty, isExample, ageDays } from './store.js';

const $ = (id) => document.getElementById(id);
const canvas = $('jar');
const countEl = $('count');
const muteBtn = $('mute');
const announce = $('announce');
const hint = $('hint');
const homeActions = $('homeActions');
const revealActions = $('revealActions');

const reducedQuery = matchMedia('(prefers-reduced-motion: reduce)');
const reduced = () => reducedQuery.matches;
const sound = new PaperSound();
let quietShakeUntil = 0; // a Mix shake doesn't also reveal a note
// A light tap from the phone (Android; iOS has no vibration for web pages).
// Quiet mode keeps it still, like the sound.
let lastBuzz = 0;
function buzz(ms, gap = 0) {
  if (sound.muted || !navigator.vibrate) return;
  const now = performance.now();
  if (now - lastBuzz < gap) return;
  lastBuzz = now;
  navigator.vibrate(ms);
}

const scene = new JarScene(canvas, {
  reducedMotion: reducedQuery.matches,
  onCollide: (speed, onGlass) => {
    sound.hit(speed, onGlass);
    if (speed > 5) buzz(speed > 8 ? 9 : 5, 70); // only the firmer knocks
  },
  onEvent: (name) => {
    if (name === 'fold') sound.fold();
    else if (name === 'lift') sound.lift();
    else if (name === 'seat') {
      sound.seat();
      buzz(12);
    }
  },
  onRevealTap: () => openBrief(),
  onShaken: () => performance.now() > quietShakeUntil && revealOne(),
});
// Notes are painted on a canvas: redraw them once the handwriting font arrives.
document.fonts.load('300 16px "Shantell Sans"').then(() => scene.refreshSprites());
/* Where the notes live: the glass jar or another container, remembered. */
const VESSEL = 'shook:vessel';
const vesselOf = (id) => CONTAINERS.find((v) => v.id === id) ?? CONTAINERS[0];
const vesselName = (id) => vesselOf(id).name;
function useVessel(id) {
  scene.setVessel(id);
  // The first tab is named after the container: Jar, Bowl, Cup, Mug, Box, Crate.
  document.getElementById('jarTab').textContent = vesselOf(id).tab;
  canvas.setAttribute('aria-label', `A ${vesselName(id).toLowerCase()} of sticky notes, one per idea. Drag it to shake.`);
}
useVessel(localStorage.getItem(VESSEL) ?? 'jar');

/* Light or dark: follows the system ("auto") unless you pick one. The <head>
   script already set data-theme before the first paint; this keeps it current. */
const THEME = 'shook:theme';
const systemDark = matchMedia('(prefers-color-scheme: dark)');
const themeChoice = () => localStorage.getItem(THEME) ?? 'auto';
function applyTheme() {
  const t = themeChoice();
  const dark = t === 'dark' || (t === 'auto' && systemDark.matches);
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  // The browser bar takes the wall's colour, tint included.
  document.querySelector('meta[name="theme-color"]').content = getComputedStyle(document.documentElement).getPropertyValue('--bg').trim() || (dark ? '#1C1B19' : '#F7F6F3');
  scene.setDark(dark);
  $('themeBtn').setAttribute('aria-pressed', String(dark));
}
// The nav's sun/moon flips the room. Landing on what the device already uses
// goes back to "auto", so it keeps following the device from then on.
$('themeBtn').addEventListener('click', () => {
  const dark = document.documentElement.dataset.theme !== 'dark';
  localStorage.setItem(THEME, dark === systemDark.matches ? 'auto' : dark ? 'dark' : 'light');
  applyTheme();
  sound.lightSwitch(dark);
  buzz(14);
  say(dark ? 'Dark room.' : 'Light room.');
});
applyTheme();
systemDark.addEventListener('change', applyTheme);
// Dev only: __jar.timeScale = 0.1 replays every motion at a tenth of the speed.
if (import.meta.env.DEV) window.__jar = scene;
reducedQuery.addEventListener('change', (e) => scene.setReducedMotion(e.matches));

/* ---------- ideas and count ---------- */

let ideas = [];
let pinned = []; // planned posts on the wall, newest first
let done = []; // finished ideas, newest first
const plural = new Intl.PluralRules('en');
const countText = (n) =>
  n === 0 ? 'The jar is empty' : `${n} ${plural.select(n) === 'one' ? 'idea' : 'ideas'} in the jar`;
// The platform the jar is focused on ('' = all), remembered between visits.
const FOCUS = 'shook:focus';
let focus = localStorage.getItem(FOCUS) ?? '';
// Focus is a platform ("X") or a theme ("#Story").
const focusMatch = (i) => !focus || (focus.startsWith('#') ? i.pillar === focus.slice(1) : i.platform === focus);
const focusLabel = () => (focus.startsWith('#') ? focus.slice(1) : focus);

function renderCount() {
  const planBtn = $('planWeek');
  if (planBtn) planBtn.hidden = ideas.length === 0;
  renderJarThemes();
  if (!focus) {
    countEl.textContent = countText(ideas.length);
    return;
  }
  const n = ideas.filter(focusMatch).length;
  countEl.textContent = n
    ? `${n} ${focusLabel()} ${plural.select(n) === 'one' ? 'idea' : 'ideas'} of ${ideas.length}`
    : `No ${focusLabel()} ideas in the jar`;
}

// Themes used by ideas in the jar join the filter row, after the platforms.
let jarThemesKey = null;
function renderJarThemes() {
  const used = [...new Set(ideas.map((i) => i.pillar).filter(Boolean))];
  if (focus.startsWith('#') && !used.includes(focus.slice(1))) used.push(focus.slice(1));
  used.sort((a, b) => a.localeCompare(b));
  const key = used.join('\n');
  if (key === jarThemesKey) return;
  jarThemesKey = key;
  const row = $('jarFilter');
  row.querySelectorAll('.jf-theme, .jf-sep').forEach((el) => el.remove());
  row.classList.toggle('has-themes', used.length > 0);
  if (!used.length) return;
  const sep = document.createElement('span');
  sep.className = 'jf-sep';
  sep.setAttribute('aria-hidden', 'true');
  row.append(
    sep,
    ...used.map((p) => {
      const label = document.createElement('label');
      label.className = 'jf jf-all jf-theme';
      const input = document.createElement('input');
      input.type = 'radio';
      input.name = 'jarFilter';
      input.value = `#${p}`;
      input.checked = focus === `#${p}`;
      const span = document.createElement('span');
      span.textContent = p;
      label.append(input, span);
      return label;
    })
  );
}
const say = (msg) => {
  // Clearing first makes a repeated message announce again.
  announce.textContent = '';
  requestAnimationFrame(() => (announce.textContent = msg));
};
/* Undo toast: one at a time. It stays until it's dismissed or replaced by
   the next one, so there's no rush to reach Undo. The action itself is
   already done and saved. Cmd/Ctrl+Z also undoes it. */
const toastEl = $('toast');
let toastUndo = null;
function toast(msg, undo) {
  $('toastText').textContent = msg;
  toastUndo = undo;
  $('toastUndo').hidden = !undo;
  toastEl.hidden = false;
  requestAnimationFrame(() => toastEl.classList.add('show'));
}
function hideToast() {
  toastUndo = null;
  toastEl.classList.remove('show');
  setTimeout(() => toastEl.classList.contains('show') || (toastEl.hidden = true), 200);
}
async function runUndo() {
  const undo = toastUndo;
  if (!undo) return;
  hideToast();
  try {
    await undo();
  } catch {
    toast("Couldn't undo. Try again.", undo);
  }
}
$('toastUndo').addEventListener('click', runUndo);
$('toastClose').addEventListener('click', hideToast);
document.addEventListener('keydown', (e) => {
  if (e.key.toLowerCase() !== 'z' || !(e.metaKey || e.ctrlKey) || e.shiftKey || e.altKey) return;
  if (!toastUndo || e.target.closest?.('input, textarea, [contenteditable]')) return;
  e.preventDefault();
  runUndo();
});

// An idea comes back into the jar: it drops in if the jar is free.
async function backInJar(idea) {
  ideas = [...ideas.filter((i) => i.id !== idea.id), idea];
  renderCount();
  if (!atWall && !document.querySelector('dialog[open]') && (await scene.drop(idea))) return;
  // The note out front isn't among the bodies, so it isn't added twice.
  scene.setIdeas(ideas.filter((i) => i.id !== scene.revealed?.id));
}

const isTouch = navigator.maxTouchPoints > 0 || matchMedia('(pointer: coarse)').matches;
const homeHint = isTouch ? 'Shake your phone, or drag the jar.' : 'Drag the jar, or click Shake.';

/* First visits: the hint line walks through shake → brief → wall, then gets
   out of the way. Done after the first brief is pinned or copied, or on the
   fourth visit, whichever comes first. */
const WELCOMED = 'shook:welcomed';
const VISITS = 'shook:visits';
const visits = Number(localStorage.getItem(VISITS) ?? 0) + 1;
localStorage.setItem(VISITS, String(visits));
if (visits > 3) localStorage.setItem(WELCOMED, '1');
let firstRun = !localStorage.getItem(WELCOMED);
function welcomeDone() {
  if (!firstRun) return;
  firstRun = false;
  localStorage.setItem(WELCOMED, '1');
}
/* After the walkthrough: one tip per visit about the shelf buttons, each
   shown once, and skipped for a button you've already used. */
const TIPS = 'shook:tipsSeen';
const SHELF_TIPS = {
  mix: 'Tip: Mix, bottom left, pulls two ideas out at once to combine into one post.',
  room: 'Tip: Room, bottom right, changes the container and the wall.',
};
const tipsSeen = () => {
  try {
    return JSON.parse(localStorage.getItem(TIPS)) ?? [];
  } catch {
    return [];
  }
};
const markTip = (id) => {
  const seen = tipsSeen();
  if (!seen.includes(id)) localStorage.setItem(TIPS, JSON.stringify([...seen, id]));
};
function showShelfTip() {
  const id = Object.keys(SHELF_TIPS).find((k) => !tipsSeen().includes(k));
  if (!id) return;
  hint.textContent = SHELF_TIPS[id];
  markTip(id);
}
const tipShake = () => `New here? ${isTouch ? 'Shake your phone or tap Shake' : 'Click Shake or drag the jar'}, and an idea comes out.`;

// Fresh random examples on every visit, on top of your own ideas.
const EXAMPLES_PER_VISIT = 20;

async function init() {
  try {
    await dealFreshExamples(EXAMPLES_PER_VISIT);
    ideas = await openIdeas();
    pinned = await datedWall();
  } catch {
    hint.textContent = "Can't save ideas here. Open Shook outside a private window.";
  }
  scene.setIdeas(ideas, { settle: true });
  renderCount();
  renderWall();
  setFocus(focus);
  document.fonts?.ready.then(showChosenChip); // chips widen once the font arrives
  if (firstRun && ideas.length) hint.textContent = tipShake();
  else if (ideas.length) showShelfTip();
  if (location.hash === '#wall') setView(true, { instant: true });
  const shared = takeShared();
  if (shared) openIdeaSheet(null, { text: shared });
  else if (takeAddShortcut()) openIdeaSheet(null);
  checkBackup();
  maybeRecap();
}
init();

/* Long-press the app icon → "Add idea" (the manifest's shortcuts) opens /?add. */
function takeAddShortcut() {
  if (!new URLSearchParams(location.search).has('add')) return false;
  history.replaceState(null, '', location.pathname + location.hash);
  return !atWall;
}

/* Shared into Shook from another app (Share → Shook, via the manifest's
   share_target): the text becomes a new idea, ready to edit and drop in. */
function takeShared() {
  const q = new URLSearchParams(location.search);
  if (!['title', 'text', 'url'].some((k) => q.has(k))) return '';
  // Clean the address, so a reload doesn't ask again.
  history.replaceState(null, '', location.pathname + location.hash);
  const noLinks = (t) => (t ?? '').replace(/https?:\/\/\S+/g, ' ').replace(/\s+/g, ' ').trim();
  const title = noLinks(q.get('title'));
  const text = noLinks(q.get('text'));
  let idea = text && title && !text.includes(title) && !title.includes(text) ? `${title}: ${text}` : text || title;
  if (!idea) idea = (q.get('url') || q.get('text') || '').trim();
  if (idea.length > 140) {
    const cut = idea.slice(0, 139);
    idea = `${cut.slice(0, cut.lastIndexOf(' ') > 90 ? cut.lastIndexOf(' ') : 139)}…`;
  }
  return idea;
}

const nextFrame = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
const pause = (ms) => new Promise((r) => setTimeout(r, reduced() ? Math.min(ms, 150) : ms));

/* ---------- platform focus ---------- */

const jarFilter = $('jarFilter');
function setFocus(p) {
  focus = p;
  localStorage.setItem(FOCUS, p);
  scene.setFocus(p);
  renderCount();
  const input = [...jarFilter.querySelectorAll('input')].find((i) => i.value === p);
  if (input) input.checked = true;
  showChosenChip();
}

// In a sideways-scrolling row, keep the chosen chip in view (only the row moves).
function showChosenChip() {
  const row = jarFilter;
  const chip = row.querySelector('input:checked')?.closest('label');
  if (!chip || row.scrollWidth <= row.clientWidth) return;
  const r = chip.getBoundingClientRect(), rr = row.getBoundingClientRect();
  if (r.right > rr.right - 16) row.scrollLeft += r.right - rr.right + 24;
  else if (r.left < rr.left + 16) row.scrollLeft -= rr.left - r.left + 24;
}
jarFilter.addEventListener('change', (e) => {
  setFocus(e.target.value);
  if (!scene.revealed) showHome();
  say(focus ? `Only ${focusLabel()} ideas come out. ${countEl.textContent}.` : `All ideas. ${countEl.textContent}.`);
});
if (!['', 'X', 'Threads', 'Instagram', 'TikTok'].includes(focus) && !/^#./.test(focus)) focus = '';
setFocus(focus);

/* ---------- states: home or a note in front of the jar ---------- */

// Edit and close sit on the revealed note's top-right corner.
const noteTools = $('noteTools');
const noteClose = $('noteClose');
function placeClose() {
  const r = scene.slipRect();
  if (!r) return;
  const stage = $('stage').getBoundingClientRect();
  noteTools.style.left = `${Math.round(r.x + r.w / 2 - stage.left - 4)}px`;
  noteTools.style.top = `${Math.round(r.y - r.h / 2 - stage.top + 4)}px`;
}
function showClose(on) {
  noteTools.hidden = !on;
  $('vesselBtn').hidden = on;
  $('mixBtn').hidden = on;
  if (on) placeClose();
}

function showHome() {
  showDust(null);
  showClose(false);
  const hadFocus = revealActions.contains(document.activeElement) || noteTools.contains(document.activeElement);
  revealActions.hidden = true;
  homeActions.hidden = false;
  hint.textContent = !ideas.length ? 'Add your first idea to fill the jar.' : firstRun ? tipShake() : homeHint;
  if (hadFocus) $('shake').focus();
}

function showReveal() {
  const hadFocus = homeActions.contains(document.activeElement);
  homeActions.hidden = true;
  revealActions.hidden = false;
  showClose(true);
  hint.textContent = firstRun
    ? 'Next: make a brief from it. Or put it back for another day.'
    : `${isTouch ? 'Tap' : 'Click'} the note to make a brief.`;
  if (hadFocus) $('makeBrief').focus();
  const idea = ideas.find((i) => i.id === scene.revealed?.id);
  showDust(idea && isDusty(idea) ? idea : null);
}

/* Dust: a note untouched for a month comes out faded, with a quiet choice.
   Keep makes it fresh again; Let it go deletes it (with undo). */
let dustIdea = null;
function showDust(idea) {
  dustIdea = idea;
  $('dust').hidden = !idea;
  hint.hidden = Boolean(idea);
  if (!idea) return;
  const d = ageDays(idea);
  $('dustText').textContent = `In the jar for ${d} days.`;
  say(`This idea has been in the jar for ${d} days. Keep it, or let it go.`);
}

$('dustKeep').addEventListener('click', async () => {
  const idea = dustIdea;
  if (!idea || scene.busy) return;
  let saved;
  try {
    saved = await updateIdea(idea.id, { sample: false });
  } catch {
    $('dustText').textContent = "Couldn't save. Try again.";
    return;
  }
  if (!saved) return;
  ideas = ideas.map((i) => (i.id === saved.id ? saved : i));
  scene.updateRevealed(saved); // its colour comes back
  showDust(null);
  hint.textContent = 'Kept. It’s fresh again.';
  $('makeBrief').focus();
  say('Kept. The idea is fresh again.');
});

$('dustGo').addEventListener('click', async () => {
  const idea = dustIdea;
  if (!idea || scene.busy) return;
  const gone = (await getIdea(idea.id).catch(() => null)) ?? idea;
  try {
    await deleteIdea(idea.id);
  } catch {
    $('dustText').textContent = "Couldn't remove it. Try again.";
    return;
  }
  scene.discardRevealed();
  ideas = ideas.filter((i) => i.id !== idea.id);
  renderCount();
  showHome();
  $('shake').focus();
  hint.textContent = 'Let go. One less thing in the jar.';
  say(`Idea let go. ${countText(ideas.length)}.`);
  toast('Idea let go.', async () => {
    await putIdea(gone);
    await backInJar(gone);
    hint.textContent = homeHint;
    say(`Idea back in the jar. ${countText(ideas.length)}.`);
  });
});

async function revealOne(id) {
  if (atWall || scene.busy || scene.revealed || document.querySelector('dialog[open]')) return;
  if (!id && !scene.matching().length) {
    hint.textContent = focus ? `No ${focusLabel()} ideas in the jar. Add one, or pick All.` : 'The jar is empty. Add an idea first.';
    return;
  }
  const slip = await scene.reveal(id);
  if (!slip) return;
  buzz(18);
  showReveal();
  // The note is drawn on a canvas, so its words go to screen readers here.
  say(`${slip.platform} idea: ${slip.text}`);
}

$('shake').addEventListener('click', () => {
  if (!scene.matching().length) {
    hint.textContent = focus ? `No ${focusLabel()} ideas in the jar. Add one, or pick All.` : 'The jar is empty. Add an idea first.';
    return;
  }
  scene.shake();
});

async function putBack() {
  if (scene.busy || !scene.revealed || briefSheet.open) return;
  showClose(false);
  await scene.putBack();
  showHome();
  say('Idea put back in the jar.');
}
$('putBack').addEventListener('click', putBack);
noteClose.addEventListener('click', putBack);

// Escape steps back: a revealed note goes back in the jar, the wall pans down.
// Open dialogs handle their own Escape.
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape' || e.defaultPrevented || document.querySelector('dialog[open]')) return;
  if (scene.revealed) putBack();
  else if (atWall) closeWall();
});
$('makeBrief').addEventListener('click', () => openBrief());

/* ---------- dialogs: open and close with a transition ---------- */

async function openDialog(d) {
  d.showModal();
  await nextFrame();
  d.classList.add('open');
}

async function closeDialog(d, ms = 200) {
  d.classList.remove('open');
  await pause(ms);
  d.close();
}

/* ---------- Add sheet ---------- */

const addSheet = $('addSheet');
const addForm = $('addForm');
const ideaText = $('ideaText');
const ideaError = $('ideaError');
const ideaCount = $('ideaCount');
const LAST_PLATFORM = 'shook:platform';

const addTitle = $('addTitle');
const addSubmit = $('addSubmit');
const deleteBtn = $('deleteIdea');
let editing = null; // the idea being edited, or null when adding
let deleteArmed = 0;

function disarmDelete() {
  clearTimeout(deleteArmed);
  deleteArmed = 0;
  deleteBtn.classList.remove('armed');
  deleteBtn.textContent = 'Delete this idea';
}

function setError(msg) {
  ideaError.textContent = msg;
  ideaText.setAttribute('aria-invalid', String(Boolean(msg)));
}

// One sheet for adding and editing.
function openIdeaSheet(idea = null, { text = '', note = '', platform: pick = '' } = {}) {
  editing = idea;
  addForm.reset();
  setError('');
  disarmDelete();
  addTitle.textContent = idea ? 'Edit idea' : 'New idea';
  addSubmit.textContent = idea ? 'Save' : 'Drop it in';
  deleteBtn.hidden = !idea;
  ideaText.value = idea?.text ?? text;
  ideaCount.textContent = `${ideaText.value.length}/140`;
  stopDictation();
  $('ideaNote').value = idea?.note ?? note;
  showNoteField(Boolean($('ideaNote').value));
  renderLandedStarters(!idea && !text && !note);
  showSpark(!idea && !text && !note);
  const platform = idea?.platform ?? (pick || localStorage.getItem(LAST_PLATFORM));
  const radio = addForm.querySelector(`input[value="${platform}"]`);
  if (radio) radio.checked = true;
  renderThemes(idea?.pillar ?? '');
  $('themeNew').hidden = true;
  $('themeError').textContent = '';
  openDialog(addSheet);
}

/* Themes (content pillars): an optional label per idea. A few to start,
   your own added from the sheet, kept in localStorage. */
const PILLARS = 'shook:pillars';
const DEFAULT_PILLARS = ['Story', 'Tips', 'Opinion', 'Behind the scenes'];
const MAX_PILLARS = 12;

function savedPillars() {
  try {
    const v = JSON.parse(localStorage.getItem(PILLARS));
    if (Array.isArray(v)) return v.filter((x) => typeof x === 'string' && x.trim());
  } catch {}
  return [...DEFAULT_PILLARS];
}
const samePillar = (a, b) => a.toLowerCase() === b.toLowerCase();
function pillarList() {
  const out = savedPillars();
  for (const i of [...ideas, ...pinned, ...done]) {
    if (i.pillar && !out.some((p) => samePillar(p, i.pillar))) out.push(i.pillar);
  }
  return out;
}

let managingThemes = false;
let manageSelected = ''; // the theme picked before Edit themes, kept while editing
const X_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" /></svg>';
const chosenTheme = () => $('themeList').querySelector('input:checked')?.value ?? '';

function renderThemes(selected = '') {
  managingThemes = false;
  $('themes').classList.remove('managing');
  const list = $('themeList');
  const opt = (value, label) => {
    const l = document.createElement('label');
    l.className = 'chip chip-theme';
    const input = document.createElement('input');
    input.type = 'radio';
    input.name = 'pillar';
    input.value = value;
    input.checked = value === selected;
    const span = document.createElement('span');
    span.textContent = label;
    l.append(input, span);
    return l;
  };
  const more = document.createElement('button');
  more.type = 'button';
  more.className = 'chip-new';
  more.textContent = '+ New theme';
  more.setAttribute('aria-expanded', 'false');
  more.setAttribute('aria-controls', 'themeNew');
  more.hidden = pillarList().length >= MAX_PILLARS;
  more.addEventListener('click', () => {
    $('themeNew').hidden = false;
    more.setAttribute('aria-expanded', 'true');
    $('themeInput').value = '';
    $('themeInput').focus();
  });
  const edit = document.createElement('button');
  edit.type = 'button';
  edit.className = 'theme-edit';
  edit.textContent = 'Edit themes';
  edit.hidden = pillarList().length === 0;
  edit.addEventListener('click', () => manageThemes(chosenTheme()));
  list.replaceChildren(opt('', 'None'), ...pillarList().map((p) => opt(p, p)), more, edit);
}

/* Edit themes: rename one (every idea with it follows) or remove it (ideas
   keep their text, just lose the theme; two taps). Done goes back to picking. */
const themeUses = (name) => [...ideas, ...pinned, ...done].filter((i) => i.pillar === name).length;
function manageThemes(selected, focusName) {
  managingThemes = true;
  manageSelected = selected;
  $('themes').classList.add('managing');
  $('themeNew').hidden = true;
  $('themeError').textContent = '';
  const list = $('themeList');
  const rows = pillarList().map((name) => {
    const row = document.createElement('div');
    row.className = 'theme-row';
    const input = document.createElement('input');
    input.type = 'text';
    input.value = name;
    input.maxLength = 24;
    input.autocomplete = 'off';
    input.enterKeyHint = 'done';
    input.setAttribute('aria-label', `Rename ${name}`);
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.isComposing) {
        e.preventDefault();
        input.blur();
      }
    });
    input.addEventListener('change', () => commitRename(name, input, selected));
    const del = document.createElement('button');
    del.type = 'button';
    del.className = 'theme-del';
    del.setAttribute('aria-label', `Remove ${name}`);
    del.innerHTML = X_ICON;
    let armed = 0;
    const disarm = () => {
      clearTimeout(armed);
      armed = 0;
      del.classList.remove('armed');
      del.setAttribute('aria-label', `Remove ${name}`);
      del.innerHTML = X_ICON;
    };
    del.addEventListener('click', async () => {
      if (!armed) {
        const n = themeUses(name);
        del.classList.add('armed');
        del.textContent = n ? `Remove from ${n}?` : 'Remove?';
        del.setAttribute('aria-label', n ? `Tap again to remove ${name} from ${n} ${plural.select(n) === 'one' ? 'idea' : 'ideas'}` : `Tap again to remove ${name}`);
        armed = setTimeout(disarm, 4000);
        return;
      }
      disarm();
      await applyRename(name, null, selected === name ? '' : selected);
    });
    del.addEventListener('blur', () => armed && setTimeout(() => document.activeElement !== del && disarm(), 0));
    row.append(input, del);
    return row;
  });
  const doneBtn = document.createElement('button');
  doneBtn.type = 'button';
  doneBtn.className = 'theme-edit';
  doneBtn.textContent = 'Done';
  doneBtn.addEventListener('click', () => {
    renderThemes(selected);
    list.querySelector('.theme-edit')?.focus();
  });
  if (!rows.length) {
    const empty = document.createElement('p');
    empty.className = 'theme-empty';
    empty.textContent = 'No themes yet. Add one with + New theme.';
    rows.push(empty);
  }
  list.replaceChildren(...rows, doneBtn);
  const target = focusName ? [...list.querySelectorAll('.theme-row input')].find((i) => i.value === focusName) : null;
  (target ?? list.querySelector('.theme-row input') ?? doneBtn).focus();
}

async function commitRename(from, input, selected) {
  const err = $('themeError');
  const to = input.value.replace(/\s+/g, ' ').trim();
  if (to === from) return (err.textContent = '');
  if (!to) {
    input.value = from;
    err.textContent = 'A theme needs a name. Type one, or use × to remove it.';
    return;
  }
  const clash = pillarList().find((p) => p !== from && samePillar(p, to));
  if (clash) {
    input.value = from;
    err.textContent = `There's already a theme called ${clash}. Choose another name.`;
    return;
  }
  err.textContent = '';
  await applyRename(from, to, selected === from ? to : selected);
}

// One rename or removal, everywhere: the saved list, every record, what's on
// screen and the jar's filter.
async function applyRename(from, to, selected) {
  try {
    await renamePillar(from, to);
  } catch {
    $('themeError').textContent = "Couldn't change the theme. Try again.";
    return;
  }
  const list = savedPillars();
  const at = list.indexOf(from);
  if (at >= 0) to ? list.splice(at, 1, to) : list.splice(at, 1);
  localStorage.setItem(PILLARS, JSON.stringify(list));
  const fix = (i) => {
    if (i.pillar !== from) return i;
    const next = { ...i };
    if (to) next.pillar = to;
    else delete next.pillar;
    return next;
  };
  ideas = ideas.map(fix);
  pinned = pinned.map(fix);
  done = done.map(fix);
  if (editing) editing = fix(editing);
  scene.renamePillar(from, to);
  if (focus === `#${from}`) setFocus(to ? `#${to}` : '');
  else renderCount();
  renderWall();
  manageThemes(selected, to);
  say(to ? `Renamed to ${to}.` : `${from} removed.`);
}

function addTheme() {
  const name = $('themeInput').value.replace(/\s+/g, ' ').trim();
  const err = $('themeError');
  if (!name) {
    err.textContent = 'Give the theme a name.';
    $('themeInput').focus();
    return;
  }
  const existing = pillarList().find((p) => samePillar(p, name));
  if (!existing) localStorage.setItem(PILLARS, JSON.stringify([...savedPillars(), name]));
  err.textContent = '';
  $('themeNew').hidden = true;
  renderThemes(existing ?? name);
  [...$('themeList').querySelectorAll('input')].find((i) => i.checked)?.focus();
  say(existing ? `${existing} selected.` : `Theme ${name} added and selected.`);
}
$('themeAdd').addEventListener('click', addTheme);
$('themeInput').addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && !e.isComposing) {
    e.preventDefault(); // not the sheet's submit
    addTheme();
  }
});

$('add').addEventListener('click', () => {
  if (scene.busy || scene.revealed) return;
  openIdeaSheet();
});

$('noteEdit').addEventListener('click', async () => {
  const slip = scene.revealed;
  if (!slip || scene.busy) return;
  openIdeaSheet((await getIdea(slip.id)) ?? { id: slip.id, text: slip.text, platform: slip.platform });
});

async function closeIdeaSheet() {
  const wasEditing = editing;
  disarmDelete();
  await closeDialog(addSheet);
  editing = null;
  if (wasEditing && scene.revealed) $('noteEdit').focus();
}

// Delete takes two taps; the first one only arms it for a few seconds.
deleteBtn.addEventListener('click', async () => {
  if (!editing) return;
  if (!deleteArmed) {
    deleteBtn.classList.add('armed');
    deleteBtn.textContent = 'Tap again to delete';
    deleteArmed = setTimeout(disarmDelete, 4000);
    return;
  }
  const id = editing.id;
  const gone = (await getIdea(id).catch(() => null)) ?? editing;
  try {
    await deleteIdea(id);
  } catch {
    setError("Couldn't delete. Try again.");
    return;
  }
  disarmDelete();
  await closeDialog(addSheet);
  editing = null;
  if (scene.revealed?.id === id) scene.discardRevealed();
  ideas = ideas.filter((i) => i.id !== id);
  renderCount();
  showHome();
  $('shake').focus();
  hint.textContent = 'Idea deleted.';
  say(`Idea deleted. ${countText(ideas.length)}. Undo is available for a few seconds.`);
  toast('Idea deleted.', async () => {
    await putIdea(gone);
    await backInJar(gone);
    hint.textContent = homeHint;
    say(`Idea restored. ${countText(ideas.length)}.`);
  });
});

ideaText.addEventListener('input', () => {
  ideaCount.textContent = `${ideaText.value.length}/140`;
  if (ideaText.value.trim()) setError('');
});
// One sentence: Enter saves instead of starting a new line.
ideaText.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
    e.preventDefault();
    addForm.requestSubmit();
  }
});

$('addCancel').addEventListener('click', closeIdeaSheet);
addSheet.addEventListener('close', () => stopDictation());
addSheet.addEventListener('cancel', (e) => {
  e.preventDefault();
  closeIdeaSheet();
});
// A tap on the dimmed backdrop closes the sheet.
addSheet.addEventListener('click', (e) => {
  if (e.target === addSheet) closeIdeaSheet();
});

/* From what landed: new angles on posts marked Landed, ready to tweak.
   No AI: a few plain patterns around your own words. */
const ANGLES = [
  (t) => `Part 2: ${t}`,
  (t) => `What I'd do differently: ${t}`,
  (t) => `The question I got most about "${t}"`,
  (t) => `${t}, a year later`,
  (t) => `The mistake I made before "${t}"`,
  (t) => `How I'd explain "${t}" to a beginner`,
];
const shorten = (t, max) => {
  const clean = t.replace(/[.!?…]+$/, '');
  if (clean.length <= max) return clean;
  const cut = clean.slice(0, max);
  return `${cut.slice(0, Math.max(cut.lastIndexOf(' '), max - 12))}…`;
};
function renderLandedStarters(isNew) {
  const box = $('landedStarters');
  const list = $('landedList');
  const landed = isNew ? done.filter((i) => i.result === 'hit') : [];
  box.hidden = !landed.length;
  list.replaceChildren();
  if (!landed.length) return;
  const picks = [...landed].sort(() => Math.random() - 0.5).slice(0, 1);
  const angles = [...ANGLES].sort(() => Math.random() - 0.5);
  picks.forEach((post, k) => {
    const text = angles[k](shorten(post.text, 70)).slice(0, 140);
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = text;
    b.addEventListener('click', () => {
      ideaText.value = text;
      ideaText.dispatchEvent(new Event('input', { bubbles: true }));
      const radio = addForm.querySelector(`input[name="platform"][value="${post.platform}"]`);
      if (radio) radio.checked = true;
      ideaText.focus();
      ideaText.setSelectionRange(text.length, text.length);
    });
    list.append(b);
  });
}

/* Idea sparks: a question above an empty new idea. The answer is the idea. */
function showSpark(on) {
  const box = $('spark');
  box.hidden = !on;
  ideaText.setAttribute('aria-describedby', on ? 'sparkText ideaError ideaCount' : 'ideaError ideaCount');
  if (on) $('sparkText').textContent = nextSpark();
}
$('sparkNext').addEventListener('click', () => {
  $('sparkText').textContent = nextSpark();
  sound.fold?.();
  say($('sparkText').textContent);
});

/* A note or link behind the idea: tucked away until you ask for it. */
function showNoteField(show) {
  $('noteField').hidden = !show;
  $('noteToggle').hidden = show;
  $('noteToggle').setAttribute('aria-expanded', String(show));
}
$('noteToggle').addEventListener('click', () => {
  showNoteField(true);
  $('ideaNote').focus();
});

// The note's text with its links made tappable; built as nodes, never as HTML.
function fillNote(el, note) {
  el.hidden = !note;
  el.replaceChildren();
  if (!note) return;
  for (const part of note.split(/(https?:\/\/[^\s]+)/g)) {
    if (!part) continue;
    if (/^https?:\/\//.test(part)) {
      const a = document.createElement('a');
      const url = part.replace(/[.,;:!?)]+$/, '');
      a.href = url;
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
      a.textContent = url.replace(/^https?:\/\/(www\.)?/, '').slice(0, 48) + (url.length > 60 ? '…' : '');
      el.append(a, part.slice(url.length));
    } else el.append(part);
  }
}

/* Say it instead of typing: the browser's own speech recognition, where there is one. */
const Speech = window.SpeechRecognition || window.webkitSpeechRecognition;
const micBtn = $('micBtn');
let dictation = null;
micBtn.hidden = !Speech;
function stopDictation() {
  if (!dictation) return;
  const d = dictation;
  dictation = null;
  d.abort();
  micBtn.setAttribute('aria-pressed', 'false');
}
micBtn.addEventListener('click', () => {
  if (dictation) return stopDictation();
  const rec = new Speech();
  rec.lang = navigator.language || 'en-US';
  rec.interimResults = true;
  rec.continuous = false;
  const before = ideaText.value.trim();
  rec.onresult = (e) => {
    const heard = [...e.results].map((r) => r[0].transcript).join(' ').trim();
    ideaText.value = (before ? `${before} ${heard}` : heard).slice(0, 140);
    ideaText.dispatchEvent(new Event('input', { bubbles: true }));
  };
  rec.onerror = (e) => {
    if (e.error === 'not-allowed' || e.error === 'service-not-allowed') setError('Allow the microphone to say your idea, or type it.');
    else if (e.error !== 'aborted' && e.error !== 'no-speech') setError("Couldn't hear that. Try again, or type it.");
  };
  rec.onend = () => {
    if (dictation === rec) {
      dictation = null;
      micBtn.setAttribute('aria-pressed', 'false');
    }
  };
  dictation = rec;
  setError('');
  micBtn.setAttribute('aria-pressed', 'true');
  try {
    rec.start();
  } catch {
    stopDictation();
  }
});

addForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  const text = ideaText.value.replace(/\s+/g, ' ').trim();
  if (!text) {
    setError('Write your idea first.');
    ideaText.focus();
    return;
  }
  const platform = new FormData(addForm).get('platform');
  const pillar = (managingThemes ? manageSelected : new FormData(addForm).get('pillar')) || null;
  const note = $('ideaNote').value.trim() || null;
  stopDictation();
  if (editing) {
    let idea;
    try {
      // An edited example is yours now: it stays across visits.
      idea = await updateIdea(editing.id, { text, platform, pillar, note, sample: false });
    } catch {
      setError("Couldn't save. Try again.");
      return;
    }
    await closeIdeaSheet();
    if (!idea) return;
    ideas = ideas.map((i) => (i.id === idea.id ? idea : i));
    scene.updateRevealed(idea);
    placeClose();
    say(`Idea updated: ${idea.text}`);
    return;
  }
  localStorage.setItem(LAST_PLATFORM, platform);
  let idea;
  try {
    idea = await addIdea({ text, platform, pillar, note });
  } catch {
    setError("Couldn't save. Try again.");
    return;
  }
  keepStorage();
  await closeDialog(addSheet);
  $('add').focus();
  ideas.push(idea);
  // If the jar is mid-move the note goes straight in.
  if (!(await scene.drop(idea))) scene.setIdeas(ideas);
  renderCount();
  showHome();
  say(`Idea added. ${countText(ideas.length)}.`);
});

/* ---------- The wall: planned posts, above the jar ---------- */

// Every pinned note has a day. Notes from before days existed land on today.
async function datedWall() {
  const today = dayKey(new Date());
  const list = await wallIdeas();
  for (const i of list.filter((n) => !n.planDate)) {
    Object.assign(i, await updateIdea(i.id, { planDate: today }));
  }
  return list;
}

const COLORS = { X: '#FFE27A', Threads: '#FFB3C1', Instagram: '#FFC48A', TikTok: '#A9D8F5' };
const room = $('room');
const wallEl = $('wall');
const home = $('home');
const wallBtn = $('wallBtn');
const wallDays = $('wallDays');
const jarTab = $('jarTab');
const seg = $('seg');
let atWall = false;
let wallInHistory = false;

// Stable tilt and size per note, so the wall looks the same on every visit.
function noteLook(id) {
  let h = 0;
  for (const c of String(id)) h = (h * 31 + c.charCodeAt(0)) | 0;
  const r = (n) => ((Math.abs(h >> n) % 1000) / 1000);
  return { tilt: (r(0) * 5 - 2.5).toFixed(2), tape: (r(3) * 8 - 4).toFixed(1), size: (0.94 + r(6) * 0.08).toFixed(3) };
}

function wallNote(idea) {
  const look = noteLook(idea.id);
  const li = document.createElement('li');
  const b = document.createElement('button');
  b.type = 'button';
  b.className = 'wall-note';
  b.dataset.id = idea.id;
  b.style.cssText = `--note:${COLORS[idea.platform] ?? COLORS.X};--tilt:${look.tilt}deg;--tape:${look.tape}deg;--size:${look.size}`;
  const text = document.createElement('span');
  text.className = 'wn-text';
  text.textContent = idea.text;
  const meta = document.createElement('span');
  meta.className = 'wn-meta';
  meta.textContent = `${idea.platform} · ${idea.pillar ?? formatFor(idea.platform).name}`;
  b.append(text, meta);
  b.addEventListener('click', () => openBrief(idea, { from: b }));
  li.append(b);
  return li;
}

/* Days: every planned post carries a local date ("2026-12-08"). */

const dayKey = (d) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const fromKey = (k) => {
  const [y, m, d] = k.split('-').map(Number);
  return new Date(y, m - 1, d);
};
// Today and the six days after it.
function nextDays() {
  const now = new Date();
  return Array.from({ length: 7 }, (_, i) => new Date(now.getFullYear(), now.getMonth(), now.getDate() + i));
}
const weekday = (d) => d.toLocaleDateString('en', { weekday: 'short' });
function dayName(key) {
  const days = nextDays().map(dayKey);
  if (key === days[0]) return 'Today';
  if (key === days[1]) return 'Tomorrow';
  const d = fromKey(key);
  return `${weekday(d)} ${d.getDate()}`;
}
const dayLong = (key) => fromKey(key).toLocaleDateString('en', { weekday: 'long', day: 'numeric', month: 'short' });

// The wall shows one day at a time, picked in the week strip. Overdue,
// and later notes stay listed under it.
let wallDay = null; // a day key from the strip; today when unset

function currentDay() {
  const keys = nextDays().map(dayKey);
  if (!keys.includes(wallDay)) wallDay = keys[0];
  return wallDay;
}

function selectDay(k) {
  const prev = currentDay();
  if (k === prev) return;
  wallDay = k;
  renderWall();
  // The day's notes slide in from the side you moved toward.
  const dir = k > prev ? 1 : -1;
  $('dayPanel')?.animate(
    reduced()
      ? [{ opacity: 0 }, { opacity: 1 }]
      : [
          { opacity: 0, transform: `translateX(${12 * dir}px)` },
          { opacity: 1, transform: 'none' },
        ],
    { duration: 220, easing: 'cubic-bezier(0.23, 1, 0.32, 1)' }
  );
}

const postsText = (n) => (n ? `${n} ${plural.select(n) === 'one' ? 'post' : 'posts'}` : 'nothing planned');

// A strip of the coming week. Dots show what's planned; the white card is
// the day being shown.
function renderWeek() {
  const week = $('week');
  week.hidden = pinned.length === 0;
  const sel = currentDay();
  const cells = nextDays().map((d, i) => {
    const k = dayKey(d);
    const list = pinned.filter((p) => p.planDate === k);
    const cell = document.createElement('button');
    cell.type = 'button';
    cell.className = 'week-day';
    cell.dataset.day = k;
    cell.setAttribute('aria-pressed', String(k === sel));
    cell.setAttribute('aria-label', `${i === 0 ? 'Today, ' : ''}${dayLong(k)}, ${postsText(list.length)}`);
    cell.addEventListener('click', () => selectDay(k));
    const name = document.createElement('span');
    name.className = 'wd-name';
    name.textContent = i === 0 ? 'Today' : weekday(d);
    const num = document.createElement('span');
    num.className = 'wd-num';
    num.textContent = d.getDate();
    const dots = document.createElement('span');
    dots.className = 'wd-dots';
    dots.append(
      ...list.slice(0, 4).map((p) => {
        const dot = document.createElement('i');
        dot.style.background = COLORS[p.platform] ?? COLORS.X;
        return dot;
      })
    );
    cell.append(name, num, dots);
    return cell;
  });
  // The thumb stays in place across renders, so its move can animate.
  if (!week.querySelector('.week-thumb')) {
    const thumb = document.createElement('span');
    thumb.className = 'week-thumb';
    thumb.setAttribute('aria-hidden', 'true');
    week.append(thumb);
  }
  week.querySelectorAll('.week-day').forEach((el) => el.remove());
  week.append(...cells);
  placeWeekThumb();
}

// The white card slides to the chosen day.
function placeWeekThumb() {
  const week = $('week');
  const on = week.querySelector('[aria-pressed="true"]');
  if (!on) return;
  week.style.setProperty('--x', `${on.offsetLeft}px`);
  week.style.setProperty('--w', `${on.offsetWidth}px`);
}
new ResizeObserver(placeWeekThumb).observe($('week'));

function groupEl(id, title, sub, list, extraClass = '') {
  const sec = document.createElement('section');
  sec.className = `day-group ${extraClass}`.trim();
  sec.id = `day-${id}`;
  const h = document.createElement('h3');
  h.className = 'day-title';
  h.textContent = title;
  if (sub) {
    const span = document.createElement('span');
    span.textContent = ` · ${sub}`;
    h.append(span);
  }
  const ul = document.createElement('ul');
  ul.className = 'wall-grid';
  ul.append(...list.map(wallNote));
  sec.append(h, ul);
  return sec;
}

// Nothing on this day yet: a blank note hops off its pad and lands again.
// One scene, loaded on first need and moved into whichever empty day shows.
let emptyScene = null;
let scenePromise = null;
function emptyDay(k) {
  const box = document.createElement('div');
  box.className = 'day-empty';
  if (emptyScene) box.append(emptyScene.el);
  else {
    // Same size as the scene, so nothing jumps when it arrives.
    const slot = document.createElement('div');
    slot.className = 'iso';
    box.append(slot);
    scenePromise ??= import('./emptyScene.js').then((m) => (emptyScene = m.createEmptyScene()));
    scenePromise.then((sc) => {
      if (!slot.isConnected) return;
      slot.replaceWith(sc.el);
      sc.attach();
    });
  }
  const p = document.createElement('p');
  p.className = 'de-title';
  p.textContent = `Nothing planned for ${k === nextDays().map(dayKey)[0] ? 'today' : dayName(k) === 'Tomorrow' ? 'tomorrow' : dayName(k)}.`;
  const hint = document.createElement('p');
  hint.className = 'de-hint';
  hint.textContent = 'Open any note and pick this day under “Post on”.';
  box.append(p, hint);
  return box;
}

// This week (Monday to Sunday): what's posted and what's still planned.
// A calm count, not a streak.
function renderRhythm() {
  const el = $('rhythm');
  if (!el) return;
  const now = new Date();
  const monday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - ((now.getDay() + 6) % 7));
  const sunday = new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + 6);
  const [from, to] = [dayKey(monday), dayKey(sunday)];
  const posted = done.filter((i) => (i.doneAt ?? 0) >= monday.getTime()).length;
  const toGo = pinned.filter((i) => i.planDate >= from && i.planDate <= to).length;
  el.hidden = posted + toGo === 0;
  if (el.hidden) return;
  $('rhText').textContent =
    toGo === 0
      ? `This week: ${posted} posted. Nothing left on the plan.`
      : `This week: ${posted} posted · ${toGo} to go`;
  const total = Math.min(posted + toGo, 14);
  $('rhBar').replaceChildren(
    ...Array.from({ length: total }, (_, i) => {
      const seg = document.createElement('i');
      if (i < Math.min(posted, total)) seg.className = 'on';
      return seg;
    })
  );
}

function renderWall({ stuck } = {}) {
  const n = pinned.length;
  $('wallCount').textContent = n ? `${n} ${plural.select(n) === 'one' ? 'post' : 'posts'} planned.` : 'nothing yet.';
  $('wallEmpty').hidden = n > 0;
  renderRhythm();
  renderWeek();
  const days = nextDays().map(dayKey);
  const sel = currentDay();
  const parts = [];
  if (n) {
    const list = pinned.filter((i) => i.planDate === sel);
    const sub = dayLong(sel).replace(/^\w+, /, '');
    const panel = list.length ? groupEl('sel', dayName(sel), sub, list) : groupEl('sel', dayName(sel), sub, []);
    panel.id = 'dayPanel';
    if (!list.length) panel.querySelector('ul').replaceWith(emptyDay(sel));
    parts.push(panel);
  }
  const late = pinned.filter((i) => i.planDate && i.planDate < days[0]);
  const later = pinned.filter((i) => i.planDate && i.planDate > days[6]);
  if (late.length) parts.push(groupEl('late', 'Still to post', 'from earlier days', late, 'late'));
  if (later.length) parts.push(groupEl('later', 'Later', '', later));
  wallDays.replaceChildren(...parts);
  if (emptyScene?.el.isConnected) emptyScene.attach();
  if (stuck) wallDays.querySelector(`[data-id="${stuck}"]`)?.classList.add('stuck');
  const badge = $('wallBadge');
  badge.hidden = n === 0;
  badge.textContent = n;
  wallBtn.setAttribute('aria-label', n ? `Wall, ${n} planned` : 'Wall');
  renderNav();
}

/* Drag a wall note onto a day in the week strip. Touch: hold, then drag.
   Mouse: just drag. The day chips in the brief do the same by keyboard. */

const HOLD_MS = 320;
let drag = null;
let swallowClick = false;

wallDays.addEventListener('pointerdown', (e) => {
  const note = e.target.closest('.wall-note');
  if (!note || e.button > 0 || drag) return;
  const idea = pinned.find((i) => i.id === note.dataset.id);
  if (!idea) return;
  drag = { note, idea, x: e.clientX, y: e.clientY, px: e.clientX, py: e.clientY, touch: e.pointerType !== 'mouse', active: false };
  if (drag.touch) drag.timer = setTimeout(startDrag, HOLD_MS);
});

function startDrag() {
  if (!drag || drag.active) return;
  drag.active = true;
  const r = drag.note.getBoundingClientRect();
  const ghost = drag.note.cloneNode(true);
  ghost.classList.add('ghost');
  ghost.classList.remove('stuck');
  Object.assign(ghost.style, { left: `${r.left}px`, top: `${r.top}px`, width: `${r.width}px`, height: `${r.height}px` });
  document.body.append(ghost);
  drag.ghost = ghost;
  drag.note.classList.add('away');
  $('week').classList.add('drop-ready');
  navigator.vibrate?.(8);
  sound.lift();
  moveGhost();
}

function moveGhost() {
  const { ghost, x, y, px, py } = drag;
  ghost.style.translate = `${px - x}px ${py - y}px`;
  const cell = document.elementFromPoint(px, py)?.closest('.week-day');
  $('week').querySelectorAll('.drop-over').forEach((c) => c !== cell && c.classList.remove('drop-over'));
  cell?.classList.add('drop-over');
  drag.over = cell?.dataset.day ?? null;
  // Near the top or bottom edge the wall scrolls along.
  const wr = wallEl.getBoundingClientRect();
  if (py < wr.top + 120) wallEl.scrollTop -= 10;
  else if (py > wr.bottom - 80) wallEl.scrollTop += 10;
}

document.addEventListener('pointermove', (e) => {
  if (!drag) return;
  drag.px = e.clientX;
  drag.py = e.clientY;
  const moved = Math.hypot(e.clientX - drag.x, e.clientY - drag.y);
  if (!drag.active) {
    if (drag.touch && moved > 8) endDrag(); // a scroll, not a hold
    else if (!drag.touch && moved > 6) startDrag();
    return;
  }
  e.preventDefault();
  moveGhost();
});
// Once a note is picked up, the finger moves the note, not the page.
document.addEventListener('touchmove', (e) => drag?.active && e.preventDefault(), { passive: false });
document.addEventListener('pointerup', () => drag && endDrag(true));
document.addEventListener('pointercancel', () => drag && endDrag());
wallDays.addEventListener('contextmenu', (e) => e.target.closest('.wall-note') && e.preventDefault());
// The click that ends a drag doesn't open the brief.
wallDays.addEventListener(
  'click',
  (e) => {
    if (!swallowClick) return;
    swallowClick = false;
    e.stopPropagation();
    e.preventDefault();
  },
  true
);

async function endDrag(dropped = false) {
  const d = drag;
  drag = null;
  clearTimeout(d.timer);
  if (!d.active) return;
  swallowClick = true;
  setTimeout(() => (swallowClick = false), 400);
  const week = $('week');
  week.classList.remove('drop-ready');
  week.querySelectorAll('.drop-over').forEach((c) => c.classList.remove('drop-over'));
  const target = dropped ? d.over : null;
  const cell = target && week.querySelector(`[data-day="${target}"]`);

  if (!target || target === d.idea.planDate) {
    // Back to where it was.
    // The ghost sits at its start rect plus a translate; aim at the note's rect now.
    const r = d.note.getBoundingClientRect();
    const back = `${r.left - parseFloat(d.ghost.style.left)}px ${r.top - parseFloat(d.ghost.style.top)}px`;
    await d.ghost.animate([{ translate: d.ghost.style.translate }, { translate: back }], {
      duration: reduced() ? 0 : 220,
      easing: 'cubic-bezier(0.23, 1, 0.32, 1)',
      fill: 'forwards',
    }).finished;
    d.ghost.remove();
    d.note.classList.remove('away');
    return;
  }

  // Into the day: the note shrinks into its cell.
  const c = cell.getBoundingClientRect();
  const g = d.ghost.getBoundingClientRect();
  const [tx, ty] = d.ghost.style.translate.split(' ').map((v) => parseFloat(v) || 0);
  d.ghost.animate(
    [
      { translate: `${tx}px ${ty}px`, scale: 1.06, opacity: 1 },
      { translate: `${tx + c.left + c.width / 2 - (g.left + g.width / 2)}px ${ty + c.top + c.height / 2 - (g.top + g.height / 2)}px`, scale: 0.15, opacity: 0 },
    ],
    { duration: reduced() ? 0 : 280, easing: 'cubic-bezier(0.5, 0, 0.75, 0)', fill: 'forwards' }
  ).finished.then(() => d.ghost.remove());
  let moved;
  try {
    moved = await updateIdea(d.idea.id, { planDate: target });
  } catch {
    d.note.classList.remove('away');
    return;
  }
  if (!moved) {
    // Gone from the store (another tab took it): drop the note.
    pinned = pinned.filter((i) => i.id !== d.idea.id);
    renderWall();
    return;
  }
  pinned = pinned.map((i) => (i.id === moved.id ? moved : i));
  renderWall();
  sound.seat();
  say(`Moved to ${dayLong(target)}.`);
  const was = d.idea.planDate;
  toast(`Moved to ${dayLong(target)}.`, async () => {
    const back = await updateIdea(moved.id, { planDate: was });
    if (!back) return;
    pinned = pinned.map((i) => (i.id === back.id ? back : i));
    renderWall();
    say(`Back on ${dayLong(was)}.`);
  });
}

// The dark thumb sits under the current view's tab.
function renderNav() {
  jarTab.setAttribute('aria-current', String(!atWall));
  wallBtn.setAttribute('aria-current', String(atWall));
  const on = atWall ? wallBtn : jarTab;
  seg.style.setProperty('--x', `${on.offsetLeft}px`);
  seg.style.setProperty('--w', `${on.offsetWidth}px`);
}

// Moving between the jar and the wall pans the whole room like a camera.
function setView(toWall, { instant = false } = {}) {
  if (toWall === atWall) return;
  // Focus left inside the wall would vanish once it goes inert.
  const focusInWall = wallEl.contains(document.activeElement);
  atWall = toWall;
  if (toWall) scene.setMotion(0, 0);
  room.classList.toggle('panning', !instant);
  room.classList.toggle('at-wall', toWall);
  if (reduced() && !instant) room.animate([{ opacity: 0.2 }, { opacity: 1 }], { duration: 220, easing: 'ease-out' });
  wallEl.inert = !toWall;
  home.inert = toWall;
  renderWall();
  if (toWall) {
    wallEl.scrollTop = 0;
    $('wallTitle').focus({ preventScroll: true });
  } else if (!instant && focusInWall) {
    jarTab.focus({ preventScroll: true });
  }
  if (!toWall) setTimeout(showKeepsake, instant || reduced() ? 0 : 600); // once the room has panned
}

function openWall() {
  if (atWall || scene.busy || scene.revealed) return;
  history.pushState(null, '', '#wall');
  wallInHistory = true;
  setView(true);
}
function closeWall() {
  if (!atWall) return;
  if (wallInHistory) history.back(); // popstate does the move
  else {
    history.replaceState(null, '', location.pathname + location.search);
    setView(false);
  }
}
window.addEventListener('popstate', () => {
  wallInHistory = false;
  if (briefSheet.open) closeBrief();
  setView(location.hash === '#wall');
});

wallBtn.addEventListener('click', openWall);
jarTab.addEventListener('click', closeWall);
renderNav();
// Slide only after the first placement, and once the font has its width.
document.fonts.ready.then(() => {
  renderNav();
  requestAnimationFrame(() => seg.classList.add('ready'));
});
$('toJar').addEventListener('click', closeWall);

// A downward swipe above the jar looks up at the wall; an upward swipe at the
// bottom of the wall looks back down.
let swipe = null;
const SWIPE = 70;
document.addEventListener('pointerdown', (e) => {
  if (e.pointerType !== 'touch' || document.querySelector('dialog[open]')) return;
  if (!atWall && e.target.closest('#stage, button')) return;
  swipe = { x: e.clientX, y: e.clientY, atBottom: wallEl.scrollTop + wallEl.clientHeight >= wallEl.scrollHeight - 2 };
});
document.addEventListener('pointerup', (e) => {
  if (!swipe) return;
  const dx = e.clientX - swipe.x;
  const dy = e.clientY - swipe.y;
  const vertical = Math.abs(dy) > SWIPE && Math.abs(dy) > Math.abs(dx) * 1.5;
  if (vertical && dy > 0 && !atWall) openWall();
  else if (vertical && dy < 0 && atWall && swipe.atBottom) closeWall();
  swipe = null;
});
document.addEventListener('pointercancel', () => (swipe = null));

/* ---------- Container picker ---------- */

const vesselSheet = $('vesselSheet');
function renderVessels() {
  const list = $('vesselList');
  const now = localStorage.getItem(VESSEL) ?? 'jar';
  list.querySelectorAll('.vessel-opt').forEach((el) => el.remove());
  for (const v of CONTAINERS) {
    const label = document.createElement('label');
    label.className = 'vessel-opt';
    const input = document.createElement('input');
    input.type = 'radio';
    input.name = 'vessel';
    input.value = v.id;
    input.checked = v.id === now;
    const pic = document.createElement('canvas');
    pic.setAttribute('aria-hidden', 'true');
    const name = document.createElement('span');
    name.textContent = v.name;
    label.append(input, pic, name);
    list.append(label);
  }
}
const drawPreviews = () => {
  for (const c of $('vesselList').querySelectorAll('canvas')) drawContainerPreview(c, c.previousElementSibling.value);
};
$('vesselBtn').addEventListener('click', async () => {
  markTip('room');
  if (scene.busy || scene.revealed || document.querySelector('dialog[open]')) return;
  renderVessels();
  const wall = document.documentElement.dataset.wall || 'dots';
  for (const r of $('wallList').querySelectorAll('input')) r.checked = r.value === wall;
  await openDialog(vesselSheet);
  drawPreviews(); // once they have a size on screen
  $('vesselList').querySelector('input:checked')?.focus();
});
$('vesselList').addEventListener('change', (e) => {
  const id = e.target.value;
  localStorage.setItem(VESSEL, id);
  useVessel(id);
  renderNav(); // the tab's new name has a new width
  sound.seat();
  say(`Your notes are in the ${vesselName(id).toLowerCase()} now.`);
});
// The wall behind everything: a pattern, sometimes a tint.
const WALL = 'shook:wall';
$('wallList').addEventListener('change', (e) => {
  const w = e.target.value;
  localStorage.setItem(WALL, w);
  document.documentElement.dataset.wall = w;
  applyTheme(); // the browser bar follows the wall's colour
  sound.fold();
  say(`${e.target.nextElementSibling.nextElementSibling.textContent} wall.`);
});
$('vesselDone').addEventListener('click', () => closeDialog(vesselSheet).then(() => $('vesselBtn').focus()));
vesselSheet.addEventListener('cancel', (e) => {
  e.preventDefault();
  closeDialog(vesselSheet).then(() => $('vesselBtn').focus());
});
vesselSheet.addEventListener('click', (e) => {
  if (e.target === vesselSheet) closeDialog(vesselSheet);
});

/* ---------- Backup and restore ---------- */

const dataSheet = $('dataSheet');
const dataStatus = $('dataStatus');
const LAST_BACKUP = 'shook:lastBackup';

const BACKUP_DAYS = 14;
let backupDue = false;

function renderDataMeta() {
  const at = Number(localStorage.getItem(LAST_BACKUP));
  const when = at
    ? `Last backup: ${new Date(at).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })}.`
    : 'No backup yet.';
  const nudge = at ? 'Ideas have changed since, so it’s a good time for a new one.' : 'It’s a good time to save one.';
  $('dataMeta').textContent = backupDue ? `${when} ${nudge}` : when;
}

/* Ideas live only in this browser, which may clear them (Safari does after
   7 days unused, unless Shook is on the home screen). Ask once per visit,
   after the first idea you add, to keep them; browsers decide quietly or ask. */
let storageAsked = false;
async function keepStorage() {
  if (storageAsked || !navigator.storage?.persist) return;
  storageAsked = true;
  try {
    if (!(await navigator.storage.persisted())) await navigator.storage.persist();
  } catch {}
}

/* A quiet dot on the Backup icon: your own ideas changed since the last
   backup (or since you started), and that was 14+ days ago. */
async function checkBackup() {
  let due = false;
  try {
    const yours = await exportIdeas();
    const last = Number(localStorage.getItem(LAST_BACKUP)) || 0;
    const stamp = (i) => Math.max(i.createdAt ?? 0, i.updatedAt ?? 0);
    const changed = yours.filter((i) => stamp(i) > last);
    const since = last || Math.min(...changed.map((i) => i.createdAt ?? Date.now()));
    due = changed.length > 0 && Date.now() - since >= BACKUP_DAYS * 864e5;
  } catch {}
  backupDue = due;
  $('dataBtn').classList.toggle('due', due);
  $('dataBtn').setAttribute('aria-label', due ? 'Backup and restore, backup due' : 'Backup and restore');
}

$('dataBtn').addEventListener('click', async () => {
  if (scene.busy || document.querySelector('dialog[open]')) return;
  // A restore refills the jar, so a note out front goes back in first.
  if (scene.revealed) await putBack();
  dataStatus.textContent = '';
  dataStatus.style.color = '';
  renderDataMeta();
  openDialog(dataSheet);
});
dataSheet.addEventListener('cancel', (e) => {
  e.preventDefault();
  closeDialog(dataSheet);
});
dataSheet.addEventListener('click', (e) => {
  if (e.target === dataSheet) closeDialog(dataSheet);
});

function dataMessage(msg, error = false) {
  dataStatus.textContent = msg;
  dataStatus.style.color = error ? 'var(--danger)' : '';
}

$('backupBtn').addEventListener('click', async () => {
  try {
    const list = await exportIdeas();
    if (!list.length) {
      dataMessage('Nothing to back up yet. Ideas you add or work on are saved here.');
      return;
    }
    const file = JSON.stringify({ app: 'shook', version: 1, exportedAt: new Date().toISOString(), ideas: list }, null, 2);
    saveFile(`shook-backup-${new Date().toISOString().slice(0, 10)}.json`, file, 'application/json');
    localStorage.setItem(LAST_BACKUP, String(Date.now()));
    await checkBackup();
    renderDataMeta();
    keepStorage();
    dataMessage(`Saved ${list.length} ${plural.select(list.length) === 'one' ? 'idea' : 'ideas'} to a file.`);
  } catch {
    dataMessage("Couldn't save the backup. Try again.", true);
  }
});

$('restoreBtn').addEventListener('click', () => $('restoreFile').click());

// Only well-formed ideas come in; anything else in the file is ignored.
function cleanIdea(i) {
  if (!i || typeof i.id !== 'string' || typeof i.text !== 'string' || !COLORS[i.platform]) return null;
  const b = i.brief ?? {};
  const str = (v) => (typeof v === 'string' ? v : '');
  return {
    ...i,
    text: i.text.slice(0, 140),
    done: Boolean(i.done),
    onWall: Boolean(i.onWall),
    brief: { hook: str(b.hook), points: [0, 1, 2].map((k) => str(b.points?.[k])), cta: str(b.cta) },
  };
}

$('restoreFile').addEventListener('change', async (e) => {
  const file = e.target.files?.[0];
  e.target.value = '';
  if (!file) return;
  let list;
  try {
    const data = JSON.parse(await file.text());
    list = (Array.isArray(data) ? data : data.ideas ?? []).map(cleanIdea).filter(Boolean);
  } catch {
    dataMessage("That file isn't a Shook backup. Choose a .json file saved from Shook.", true);
    return;
  }
  if (!list.length) {
    dataMessage('No ideas found in that file.', true);
    return;
  }
  try {
    await importIdeas(list);
    ideas = await openIdeas();
    pinned = await datedWall();
  } catch {
    dataMessage("Couldn't restore. Try again.", true);
    return;
  }
  scene.setIdeas(ideas, { settle: true });
  renderCount();
  renderWall();
  refreshDoneCount();
  dataMessage(`Restored ${list.length} ${plural.select(list.length) === 'one' ? 'idea' : 'ideas'}.`);
});

/* ---------- Brief ---------- */


const briefSheet = $('briefSheet');
const briefForm = $('briefForm');
const fields = { hook: $('bHook'), points: [$('bP1'), $('bP2'), $('bP3')], cta: $('bCta') };
const briefSaved = $('briefSaved');
const stamp = $('briefStamp');
const shuffleBtn = $('shuffleHooks');
let briefIdea = null;
let saveTimer = 0;
let shownHooks = [];
let lastPoint = null;

// Handwritten fields grow with their text instead of cutting it off.
const allFields = () => [fields.hook, ...fields.points, fields.cta];
function fitField(el) {
  el.style.height = 'auto';
  el.style.height = `${el.scrollHeight}px`;
}
const fitFields = () => allFields().forEach(fitField);

/* Length per platform: characters for written posts, seconds for TikTok. */

const WORDS_PER_SECOND = 2.5;
const limitEls = new Map();
for (const el of allFields()) {
  const c = document.createElement('span');
  c.className = 'limit';
  c.id = `${el.id}Limit`;
  el.after(c);
  el.setAttribute('aria-describedby', c.id);
  limitEls.set(el, c);
}
const fieldKind = (el) => (el === fields.hook ? 'hook' : el === fields.cta ? 'cta' : 'point');

function renderLimit(el) {
  const c = limitEls.get(el);
  if (!c || !briefIdea) return;
  const lim = formatFor(briefIdea.platform).limits;
  const max = lim[fieldKind(el)];
  const v = el.value.trim();
  if (!v) {
    c.textContent = '';
    c.classList.remove('over');
    return;
  }
  let used, text;
  if (lim.unit === 'seconds') {
    used = v.split(/\s+/).length / WORDS_PER_SECOND;
    text = `about ${Math.max(1, Math.round(used))}s of ${max}s`;
  } else {
    used = [...v].length;
    text = `${used}/${max}`;
  }
  const over = used > max;
  c.classList.toggle('over', over);
  c.textContent = over ? `${text} · too long` : text;
}
const renderLimits = () => allFields().forEach(renderLimit);

const readBrief = () => ({
  hook: fields.hook.value.trim(),
  points: fields.points.map((f) => f.value.trim()),
  cta: fields.cta.value.trim(),
});

// Complete: every field written, and no blank ("___") left from a starter.
const isComplete = (b) =>
  [b.hook, ...b.points, b.cta].every((v) => v && !v.includes('___'));

function renderStamp({ animate = true } = {}) {
  const done = isComplete(readBrief());
  const was = stamp.classList.contains('on');
  stamp.classList.toggle('instant', !animate);
  stamp.classList.toggle('on', done);
  if (done && !was && animate) {
    sound.seat();
    briefSaved.textContent = 'All filled in. Ready to copy.';
  }
}

async function saveDraft() {
  clearTimeout(saveTimer);
  if (!briefIdea) return;
  try {
    const saved = await updateIdea(briefIdea.id, { brief: readBrief() });
    if (!saved) return; // gone from the store: keep the card as it is
    briefIdea = saved;
    if (!stamp.classList.contains('on')) briefSaved.textContent = 'Draft saved';
  } catch {
    briefSaved.textContent = "Couldn't save the draft. Keep typing to try again.";
  }
}

function onBriefInput(target) {
  if (target?.classList.contains('hand')) {
    fitField(target);
    renderLimit(target);
  }
  briefSaved.textContent = '';
  renderStamp();
  clearTimeout(saveTimer);
  saveTimer = setTimeout(saveDraft, 400);
}
briefForm.addEventListener('input', (e) => onBriefInput(e.target));
fields.points.forEach((el) => el.addEventListener('focus', () => (lastPoint = el)));

/* Starters: tap one to write it in, with its blank selected. */

const blankLabel = (text) => text.replaceAll('___', '…').replaceAll('….', '…');

function chip(text, onPick) {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = 'chip-btn';
  b.textContent = blankLabel(text);
  b.addEventListener('click', () => onPick(text));
  return b;
}

function insertStarter(el, text) {
  const current = el.value.trimEnd();
  const start = current ? current.length + 1 : 0;
  el.value = current ? `${current} ${text}` : text;
  el.focus();
  const blank = el.value.indexOf('___', start);
  if (blank >= 0) el.setSelectionRange(blank, blank + 3);
  else el.setSelectionRange(el.value.length, el.value.length);
  onBriefInput(el);
}

function pointTarget() {
  if (lastPoint && !lastPoint.value.trim()) return lastPoint;
  return fields.points.find((el) => !el.value.trim()) ?? lastPoint ?? fields.points[2];
}

function renderChips(container, items, onPick, { stagger = false } = {}) {
  container.replaceChildren(...items.map((t) => chip(t, onPick)));
  if (!stagger) return;
  // Fresh starters land one after another, like cards dealt onto the note.
  const kids = [...container.children];
  kids.forEach((el, i) =>
    el.animate(
      reduced()
        ? [{ opacity: 0 }, { opacity: 1 }]
        : [
            { opacity: 0, transform: 'translateY(4px) rotate(-1.5deg)' },
            { opacity: 1, transform: 'none' },
          ],
      { duration: 220, delay: i * 50, easing: 'cubic-bezier(0.23, 1, 0.32, 1)', fill: 'backwards' }
    )
  );
}

// Hooks that worked before: from posts marked Landed, same platform first.
function landedHooks(idea) {
  const seen = new Set();
  return done
    .filter((i) => i.result === 'hit' && i.id !== idea.id && i.brief?.hook?.trim())
    .sort((a, b) => (b.platform === idea.platform) - (a.platform === idea.platform) || (b.doneAt ?? 0) - (a.doneAt ?? 0))
    .map((i) => i.brief.hook.trim())
    .filter((h) => !seen.has(h) && seen.add(h))
    .slice(0, 3);
}

function shuffleHooks({ stagger = true } = {}) {
  if (!briefIdea) return;
  shownHooks = pickHooks(briefIdea.platform, shownHooks);
  renderChips($('chipsHook'), shownHooks, (t) => insertStarter(fields.hook, t), { stagger });
  // Hooks from your Landed posts come first; they stay put when you shuffle.
  const box = $('chipsHook');
  box.prepend(
    ...landedHooks(briefIdea).map((h) => {
      const b = chip(h, (t) => insertStarter(fields.hook, t));
      b.classList.add('chip-mine');
      b.setAttribute('aria-label', `Your landed hook: ${h}`);
      return b;
    })
  );
  if (stagger) {
    sound.fold();
    shuffleBtn.classList.remove('rolled');
    void shuffleBtn.offsetWidth; // restart the roll
    shuffleBtn.classList.add('rolled');
  }
}
shuffleBtn.addEventListener('click', () => shuffleHooks());

function fillBrief(idea) {
  const f = formatFor(idea.platform);
  const brief = { ...emptyBrief(), ...idea.brief };
  $('briefFormat').textContent = `${idea.platform} · ${f.name}${idea.pillar ? ` · ${idea.pillar}` : ''}`;
  $('briefIdea').textContent = idea.text;
  fillNote($('briefNote'), idea.note);
  $('qHook').textContent = f.questions.hook;
  $('qPoints').textContent = f.questions.points;
  $('qCta').textContent = f.questions.cta;
  $('shuffleTip').textContent = motionOn && isTouch ? 'Or shake your phone for new starters.' : '';
  fields.hook.value = brief.hook;
  fields.hook.placeholder = f.placeholders.hook;
  fields.points.forEach((el, i) => {
    el.value = brief.points[i] ?? '';
    el.placeholder = f.placeholders.points[i];
  });
  fields.cta.value = brief.cta;
  fields.cta.placeholder = f.placeholders.cta;
  shownHooks = [];
  lastPoint = null;
  shuffleHooks({ stagger: false });
  renderChips($('chipsPoints'), f.points, (t) => insertStarter(pointTarget(), t));
  renderChips($('chipsCta'), f.ctas, (t) => insertStarter(fields.cta, t));
  briefSaved.textContent = firstRun ? 'Tap a starter to begin. When it’s ready, put it on the wall.' : '';
  renderStamp({ animate: false });
  briefForm.style.setProperty('--note', COLORS[idea.platform] ?? COLORS.X);
  // New pins default to today.
  briefDay = idea.planDate ?? dayKey(new Date());
  renderDayChips();
  renderLimits();
  renderAlso();
}

/* Also for: the same idea for another platform, its hook carried over.
   The copy goes in the jar; this brief stays as it is. */
const PLATFORMS = ['X', 'Threads', 'Instagram', 'TikTok'];
const alsoMade = new Map(); // `${id}:${platform}` → true, for this visit

function renderAlso() {
  if (!briefIdea) return;
  const box = $('alsoChips');
  box.replaceChildren(
    ...PLATFORMS.filter((p) => p !== briefIdea.platform).map((p) => {
      const made = alsoMade.has(`${briefIdea.id}:${p}`);
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'chip-btn also-chip';
      b.style.setProperty('--dot', COLORS[p]);
      b.textContent = made ? `${p} ✓` : p;
      b.setAttribute('aria-label', made ? `${p} copy is in the jar` : `Make a ${p} copy`);
      if (made) b.setAttribute('aria-disabled', 'true');
      b.addEventListener('click', () => makeCopyFor(p));
      return b;
    })
  );
}

async function makeCopyFor(platform) {
  const src = briefIdea;
  if (!src || alsoMade.has(`${src.id}:${platform}`)) return;
  const hook = fields.hook.value.trim();
  let copy;
  try {
    copy = await addIdea({ text: src.text, platform, pillar: src.pillar, note: src.note, from: src.id, brief: { hook } });
  } catch {
    briefSaved.textContent = "Couldn't make the copy. Try again.";
    return;
  }
  alsoMade.set(`${src.id}:${platform}`, true);
  ideas.push(copy);
  // The note out front (this brief's) isn't among the bodies; don't add it twice.
  scene.setIdeas(ideas.filter((i) => i.id !== scene.revealed?.id));
  renderCount();
  renderAlso();
  $('alsoChips').querySelector(`[aria-label="${platform} copy is in the jar"]`)?.focus();
  briefSaved.textContent = `A ${platform} copy is in the jar${hook ? ', hook included' : ''}.`;
  say(briefSaved.textContent);
}

/* When to post: one of the next seven days. */

const dayChips = $('dayChips');
let briefDay = null;

function renderDayChips() {
  const keys = nextDays().map(dayKey);
  const opts = keys.map((k) => [k, dayName(k)]);
  // A day that has passed (or is far off) stays visible while it's chosen.
  if (briefDay && !keys.includes(briefDay)) opts.unshift([briefDay, dayName(briefDay)]);
  dayChips.replaceChildren(
    ...opts.map(([k, label]) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'chip-btn day-chip';
      b.textContent = label;
      b.setAttribute('aria-pressed', String(k === briefDay));
      b.addEventListener('click', () => pickDay(k));
      return b;
    })
  );
}

async function pickDay(k) {
  if (k === briefDay) return;
  briefDay = k;
  renderDayChips();
  dayChips.querySelector('[aria-pressed="true"]')?.focus();
  if (briefSource !== 'wall' || !briefIdea) return;
  // On the wall the change is saved and the note moves to its day right away.
  let saved;
  try {
    saved = await updateIdea(briefIdea.id, { planDate: k });
  } catch {
    briefSaved.textContent = "Couldn't save the day. Pick it again.";
    return;
  }
  if (!saved) {
    briefSaved.textContent = "Couldn't find this idea. Close the card and try again.";
    return;
  }
  briefIdea = saved;
  pinned = pinned.map((i) => (i.id === briefIdea.id ? briefIdea : i));
  // Follow the note to its new day, so it's there when the card turns back.
  if (nextDays().map(dayKey).includes(k)) wallDay = k;
  renderWall();
  wallNoteEl = wallDays.querySelector(`[data-id="${briefIdea.id}"]`);
  wallNoteEl?.classList.add('away');
  briefSaved.textContent = `Planned for ${dayLong(k)}.`;
}

// Where the open brief came from: the note in front of the jar, or a note on the wall.
let briefSource = 'jar';
let wallNoteEl = null;

function setBriefMode(source) {
  briefSource = source;
  const onWall = source === 'wall';
  $('toWall').hidden = onWall;
  $('posted').hidden = !onWall;
  $('briefCopy').classList.toggle('primary', onWall);
}

function turnFrom(r) {
  // The card turns in from where the note sat.
  briefSheet.style.setProperty('--from-x', `${Math.round(r.x - innerWidth / 2)}px`);
  briefSheet.style.setProperty('--from-y', `${Math.round(r.y - innerHeight / 2)}px`);
}

async function openBrief(wallIdea, { from } = {}) {
  if (briefSheet.open) return;
  if (wallIdea) {
    // From the wall: the pinned note turns into the card.
    briefIdea = (await getIdea(wallIdea.id)) ?? wallIdea;
    setBriefMode('wall');
    fillBrief(briefIdea);
    const r = from.getBoundingClientRect();
    turnFrom({ x: r.left + r.width / 2, y: r.top + r.height / 2 });
    wallNoteEl = from;
    from.classList.add('away');
    await openDialog(briefSheet);
    fitFields();
    return;
  }
  const slip = scene.revealed;
  if (!slip || scene.busy) return;
  briefIdea = (await getIdea(slip.id)) ?? { id: slip.id, text: slip.text, platform: slip.platform };
  setBriefMode('jar');
  fillBrief(briefIdea);
  const r = scene.slipRect();
  if (r) turnFrom(r);
  showClose(false);
  if (!(await scene.flipAway())) return;
  await openDialog(briefSheet);
  fitFields();
}

// gone: the card lifts away (copied, pinned or posted) instead of turning back.
async function closeBrief({ gone = false } = {}) {
  await saveDraft();
  const source = briefSource;
  if (gone) {
    sound.fold();
    briefSheet.classList.add('sent');
    await pause(380);
    briefSheet.classList.remove('open', 'sent');
    briefSheet.close();
    briefIdea = null;
    wallNoteEl = null;
    return;
  }
  await closeDialog(briefSheet, 170);
  briefIdea = null;
  if (source === 'wall') {
    wallNoteEl?.classList.remove('away');
    wallNoteEl?.focus({ preventScroll: true });
    wallNoteEl = null;
    return;
  }
  await scene.flipBack();
  showClose(true);
  $('makeBrief').focus();
}

$('briefBack').addEventListener('click', () => closeBrief());
briefSheet.addEventListener('cancel', (e) => {
  e.preventDefault();
  closeBrief();
});
briefSheet.addEventListener('click', (e) => {
  if (e.target === briefSheet) closeBrief();
});

function briefMarkdown(idea, b) {
  const f = formatFor(idea.platform);
  const out = [`# ${idea.text}`, '', `*${idea.platform} · ${f.name}*`, ''];
  if (idea.note) out.push(`> ${idea.note.replace(/\n/g, '\n> ')}`, '');
  out.push('## Hook', b.hook || '_To write_', '');
  out.push('## Key points');
  b.points.forEach((p, i) => out.push(`${i + 1}. ${p || '_To write_'}`));
  out.push('', '## CTA', b.cta || '_To write_', '');
  return out.join('\n');
}

async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    // Older browsers, or no clipboard permission: the selection fallback.
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    briefSheet.append(ta);
    ta.select();
    const ok = document.execCommand('copy');
    ta.remove();
    return ok;
  }
}

// Briefs finished since Monday, for a quiet sense of progress.
async function briefsThisWeek() {
  const now = new Date();
  const monday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - ((now.getDay() + 6) % 7));
  return (await allIdeas()).filter((i) => i.done && i.doneAt >= monday.getTime()).length;
}

const weekLine = async () => {
  const week = await briefsThisWeek().catch(() => 0);
  return week ? ` ${week} ${plural.select(week) === 'one' ? 'brief' : 'briefs'} this week.` : '';
};

briefForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  if (!briefIdea) return;
  const brief = readBrief();
  if (!(await copyText(briefMarkdown(briefIdea, brief)))) {
    briefSaved.textContent = "Couldn't copy. Your draft is saved, try again.";
    return;
  }
  if (briefSource === 'wall') {
    // A planned post stays pinned until it's live.
    await saveDraft();
    briefSaved.textContent = "Copied. Mark it posted when it's live.";
    return;
  }
  const id = briefIdea.id;
  clearTimeout(saveTimer);
  try {
    await updateIdea(id, { brief, done: true, doneAt: Date.now() });
  } catch {
    /* Copied anyway; it stays in the jar. */
  }
  await closeBrief({ gone: true });
  welcomeDone();
  scene.discardRevealed();
  ideas = ideas.filter((i) => i.id !== id);
  renderCount();
  showHome();
  $('shake').focus();
  refreshDoneCount();
  const weekText = await weekLine();
  hint.textContent = `Brief copied.${weekText}`;
  say(`Brief copied as Markdown. Idea marked done.${weekText}`);
  toast('Brief copied. Marked done.', async () => {
    const back = await updateIdea(id, { done: false, doneAt: null });
    if (!back) return;
    await backInJar(back);
    refreshDoneCount();
    hint.textContent = homeHint;
    say('Back in the jar, not done.');
  });
});

// Pin the brief to the wall as a planned post, then look up at it.
$('toWall').addEventListener('click', async () => {
  if (!briefIdea || briefSource !== 'jar') return;
  const id = briefIdea.id;
  clearTimeout(saveTimer);
  let idea;
  try {
    idea = await updateIdea(id, { brief: readBrief(), onWall: true, wallAt: Date.now(), planDate: briefDay });
  } catch {
    briefSaved.textContent = "Couldn't pin it. Your draft is saved.";
    return;
  }
  if (!idea) {
    briefSaved.textContent = "Couldn't find this idea. Close the card and try again.";
    return;
  }
  await closeBrief({ gone: true });
  welcomeDone();
  scene.discardRevealed();
  ideas = ideas.filter((i) => i.id !== id);
  pinned = [idea, ...pinned.filter((i) => i.id !== id)];
  renderCount();
  showHome();
  openWall();
  wallDay = idea.planDate;
  renderWall({ stuck: id });
  // Land on the note's day, not just the top of the wall.
  wallDays.querySelector(`[data-id="${id}"]`)?.scrollIntoView({ block: 'center' });
  setTimeout(() => sound.seat(), reduced() ? 0 : 760);
  say(`Pinned to the wall for ${dayLong(idea.planDate)}.`);
});

// Posted: the note comes off the wall and counts as done.
$('posted').addEventListener('click', async () => {
  if (!briefIdea || briefSource !== 'wall') return;
  const id = briefIdea.id;
  clearTimeout(saveTimer);
  try {
    await updateIdea(id, { brief: readBrief(), done: true, doneAt: Date.now() });
  } catch {
    briefSaved.textContent = "Couldn't save. Try again.";
    return;
  }
  await closeBrief({ gone: true });
  pinned = pinned.filter((i) => i.id !== id);
  renderWall();
  refreshDoneCount();
  $('wallTitle').focus({ preventScroll: true });
  const weekText = await weekLine();
  say(`Marked as posted. Taken off the wall.${weekText}`);
  const empty = $('wallEmpty');
  if (!pinned.length) empty.textContent = `Posted.${weekText} Finish another brief to plan the next one.`;
  toast('Posted. Off the wall.', async () => {
    const back = await updateIdea(id, { done: false, doneAt: null });
    if (!back) return;
    pinned = [back, ...pinned.filter((i) => i.id !== id)];
    if (back.planDate && nextDays().map(dayKey).includes(back.planDate)) wallDay = back.planDate;
    renderWall();
    refreshDoneCount();
    say(`Back on the wall for ${dayLong(back.planDate)}.`);
  });
});

/* ---------- Add to calendar: an .ics file, no server ---------- */

// iCalendar text: escape \ ; , and newlines, fold lines at 75 octets.
const icsText = (t) => String(t).replace(/\\/g, '\\\\').replace(/;/g, '\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
function icsFold(line) {
  const bytes = new TextEncoder().encode(line);
  if (bytes.length <= 75) return line;
  const out = [];
  let cur = '';
  let len = 0;
  for (const ch of line) {
    const n = new TextEncoder().encode(ch).length;
    if (len + n > (out.length ? 74 : 75)) {
      out.push(cur);
      cur = '';
      len = 0;
    }
    cur += ch;
    len += n;
  }
  out.push(cur);
  return out.join('\r\n ');
}

// An all-day event on the planned day, with a reminder at 9:00.
function briefIcs(idea, day, b) {
  const ymd = day.replaceAll('-', '');
  const next = fromKey(day);
  next.setDate(next.getDate() + 1);
  const f = formatFor(idea.platform);
  const lines = [`${idea.platform} · ${f.name}`];
  if (b.hook) lines.push('', `Hook: ${b.hook}`);
  const pts = b.points.filter(Boolean);
  if (pts.length) lines.push('', 'Key points:', ...pts.map((p, i) => `${i + 1}. ${p}`));
  if (b.cta) lines.push('', `CTA: ${b.cta}`);
  lines.push('', `Open Shook: ${location.origin}/#wall`);
  const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d+/, '');
  return [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Shook//Planned posts//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    'BEGIN:VEVENT',
    `UID:${idea.id}@shook`,
    `DTSTAMP:${stamp}`,
    `DTSTART;VALUE=DATE:${ymd}`,
    `DTEND;VALUE=DATE:${dayKey(next).replaceAll('-', '')}`,
    `SUMMARY:${icsText(`Post on ${idea.platform}: ${idea.text}`)}`,
    `DESCRIPTION:${icsText(lines.join('\n'))}`,
    `URL:${location.origin}/#wall`,
    'TRANSP:TRANSPARENT',
    'BEGIN:VALARM',
    'ACTION:DISPLAY',
    `DESCRIPTION:${icsText(`Post today: ${idea.text}`)}`,
    'TRIGGER:PT9H',
    'END:VALARM',
    'END:VEVENT',
    'END:VCALENDAR',
  ]
    .map(icsFold)
    .join('\r\n');
}

function saveFile(name, text, type) {
  const url = URL.createObjectURL(text instanceof Blob ? text : new Blob([text], { type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/* ---------- Save the brief as an image: the note, handwritten, 1080×1350 ---------- */

// Words into lines that fit `max` px wide.
function wrapText(ctx, text, max) {
  const out = [];
  for (const para of String(text).split('\n')) {
    let line = '';
    for (const word of para.split(/\s+/).filter(Boolean)) {
      const next = line ? `${line} ${word}` : word;
      if (ctx.measureText(next).width <= max || !line) line = next;
      else {
        out.push(line);
        line = word;
      }
    }
    out.push(line);
  }
  return out;
}

async function briefImage(idea, b) {
  const W = 1080, H = 1350;
  await Promise.all([
    document.fonts.load('300 40px "Shantell Sans"'),
    document.fonts.load('500 24px Geist'),
  ]).catch(() => {});
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const ctx = c.getContext('2d');
  // The wall: off-white with a fine dot grid.
  ctx.fillStyle = '#F7F6F3';
  ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = 'rgba(31, 36, 33, 0.13)';
  for (let y = 22; y < H; y += 44) for (let x = 22; x < W; x += 44) ctx.fillRect(x - 1.5, y - 1.5, 3, 3);

  const hand = (px) => `300 ${px}px "Shantell Sans", "Comic Sans MS", cursive`;
  const sans = (px) => `500 ${px}px Geist, system-ui, sans-serif`;
  const f = formatFor(idea.platform);
  const blocks = [];
  const fields = [
    ['Hook', b.hook],
    ['Key points', b.points.filter((p) => p.trim()).map((p, i) => `${i + 1}. ${p}`).join('\n')],
    ['CTA', b.cta],
  ].filter(([, v]) => v && v.trim());

  // Lay out at a scale; shrink until it fits the note.
  const NW = 860, PAD = 64, MAXH = 1180;
  let k = 1;
  let height = 0;
  for (; k > 0.5; k -= 0.05) {
    blocks.length = 0;
    const inner = NW - PAD * 2;
    let y = PAD + 8;
    ctx.font = sans(26 * k);
    blocks.push({ font: sans(26 * k), color: 'rgba(43,43,43,0.6)', lines: [`${idea.platform} · ${f.name}${idea.pillar ? ` · ${idea.pillar}` : ''}`], lh: 34 * k, y });
    y += 34 * k + 22 * k;
    ctx.font = hand(58 * k);
    const title = wrapText(ctx, idea.text, inner);
    blocks.push({ font: hand(58 * k), color: '#2B2B2B', lines: title, lh: 72 * k, y });
    y += title.length * 72 * k + 26 * k;
    for (const [label, v] of fields) {
      y += 18 * k;
      blocks.push({ font: sans(24 * k), color: 'rgba(43,43,43,0.6)', lines: [label.toUpperCase()], lh: 32 * k, y, track: true });
      y += 36 * k;
      ctx.font = hand(38 * k);
      const lines = wrapText(ctx, v, inner);
      blocks.push({ font: hand(38 * k), color: '#2B2B2B', lines, lh: 50 * k, y });
      y += lines.length * 50 * k;
    }
    height = y + PAD;
    if (height <= MAXH) break;
  }
  const NH = Math.max(NW * 0.8, Math.min(height, MAXH));
  const nx = (W - NW) / 2, ny = (H - NH) / 2;

  // The note: slight tilt, soft contact shadow, a tape strip.
  ctx.save();
  ctx.translate(W / 2, H / 2);
  ctx.rotate((-1.2 * Math.PI) / 180);
  ctx.translate(-W / 2, -H / 2);
  ctx.shadowColor = 'rgba(0,0,0,0.22)';
  ctx.shadowBlur = 40;
  ctx.shadowOffsetY = 18;
  ctx.fillStyle = COLORS[idea.platform] ?? COLORS.X;
  ctx.beginPath();
  ctx.roundRect(nx, ny, NW, NH, [4, 4, 36, 4]);
  ctx.fill();
  ctx.shadowColor = 'transparent';
  ctx.fillStyle = 'rgba(255,255,255,0.55)';
  ctx.save();
  ctx.translate(W / 2, ny);
  ctx.rotate((-3 * Math.PI) / 180);
  ctx.fillRect(-90, -24, 180, 48);
  ctx.restore();
  ctx.textBaseline = 'top';
  for (const bl of blocks) {
    ctx.font = bl.font;
    ctx.fillStyle = bl.color;
    if ('letterSpacing' in ctx) ctx.letterSpacing = bl.track ? '2px' : '0px';
    bl.lines.forEach((line, i) => ctx.fillText(line, nx + PAD, ny + bl.y + i * bl.lh));
  }
  ctx.restore();
  return new Promise((res) => c.toBlob(res, 'image/png'));
}

// On a phone the share sheet can save it to Photos; elsewhere it downloads.
async function deliverImage(blob, name, status) {
  const file = new File([blob], name, { type: 'image/png' });
  if (isTouch && navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file] });
      status.textContent = 'Image ready.';
      return;
    } catch (e) {
      if (e?.name === 'AbortError') return;
    }
  }
  saveFile(name, blob, 'image/png');
  status.textContent = `Saved ${name}.`;
  say(`Image saved: ${name}.`);
}

$('saveImage').addEventListener('click', async () => {
  if (!briefIdea) return;
  const blob = await briefImage(briefIdea, readBrief());
  if (!blob) {
    briefSaved.textContent = "Couldn't make the image. Try again.";
    return;
  }
  const slug = briefIdea.text.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'brief';
  await deliverImage(blob, `${slug}.png`, briefSaved);
});

/* ---------- Mix two ideas: two notes out at once, as a prompt to combine them ---------- */

const mixSheet = $('mixSheet');
let mixPair = [];
function dealMix() {
  const ids = new Set(scene.matching().map((b) => b.paper.id));
  const pool = ideas.filter((i) => ids.has(i.id));
  const pick = [];
  while (pick.length < 2 && pool.length) pick.push(pool.splice(Math.floor(Math.random() * pool.length), 1)[0]);
  mixPair = pick;
  const box = $('mixNotes');
  box.replaceChildren(
    ...pick.map((i) => {
      const n = document.createElement('div');
      n.className = 'plan-note';
      n.style.setProperty('--note', COLORS[i.platform] ?? COLORS.X);
      const t = document.createElement('p');
      t.className = 'pn-text';
      t.textContent = i.text;
      const m = document.createElement('p');
      m.className = 'pn-meta';
      m.textContent = i.platform;
      n.append(t, m);
      return n;
    })
  );
  box.classList.remove('dealt');
  void box.offsetWidth; // replay the deal
  box.classList.add('dealt');
  sound.fold();
  buzz(10);
  say(`${pick[0].text}, and ${pick[1].text}.`);
}
$('mixBtn').addEventListener('click', async () => {
  markTip('mix');
  if (atWall || scene.busy || scene.revealed || document.querySelector('dialog[open]')) return;
  if (scene.matching().length < 2) {
    hint.textContent = focus ? `Mixing needs two ${focusLabel()} ideas in the jar.` : 'Mixing needs two ideas in the jar.';
    return;
  }
  quietShakeUntil = performance.now() + 4000;
  scene.shake();
  await pause(650); // the jar shakes, then two come out
  dealMix();
  await openDialog(mixSheet);
  $('mixWrite').focus();
});
$('mixAgain').addEventListener('click', dealMix);
$('mixWrite').addEventListener('click', async () => {
  const [a, b] = mixPair;
  await closeDialog(mixSheet);
  openIdeaSheet(null, { note: `Mixed from:\n• ${a.text}\n• ${b.text}`, platform: a.platform });
});
mixSheet.addEventListener('cancel', (e) => {
  e.preventDefault();
  closeDialog(mixSheet).then(() => $('mixBtn').focus());
});
mixSheet.addEventListener('click', (e) => {
  if (e.target === mixSheet) closeDialog(mixSheet).then(() => $('mixBtn').focus());
});

/* ---------- Last week: a quiet recap, once, the first time you open Shook in a new week ---------- */

const RECAP = 'shook:recapWeek';
const recapSheet = $('recapSheet');
let recap = null;
const count = (n, one, many = `${one}s`) => `${n} ${plural.select(n) === 'one' ? one : many}`;

async function lastWeek() {
  const thisWeek = startOfWeek(Date.now());
  const from = startOfWeek(thisWeek - 864e5);
  const inRange = (t) => t >= from && t < thisWeek;
  const [finished, all] = await Promise.all([doneIdeas(), allIdeas()]);
  const posted = finished.filter((i) => inRange(i.doneAt ?? 0));
  const landed = posted.filter((i) => i.result === 'hit');
  const added = all.filter((i) => !isExample(i) && inRange(i.createdAt ?? 0)).length;
  const dusty = all.filter(isDusty).sort((a, b) => ageDays(b) - ageDays(a))[0] ?? null;
  return { from, to: thisWeek - 864e5, thisWeek, posted: posted.length, landed, added, dusty };
}

async function maybeRecap() {
  const thisWeek = startOfWeek(Date.now());
  if (Number(localStorage.getItem(RECAP)) === thisWeek) return;
  const r = await lastWeek().catch(() => null);
  if (!r) return;
  localStorage.setItem(RECAP, String(thisWeek));
  if (firstRun || (!r.posted && !r.added)) return;
  await pause(900); // let the room settle first
  if (atWall || scene.busy || scene.revealed || document.querySelector('dialog[open]')) return;
  showRecap(r);
}

function showRecap(r) {
  recap = r;
  const sameMonth = new Date(r.from).getMonth() === new Date(r.to).getMonth();
  $('recapRange').textContent = `${shortDate(r.from)} – ${sameMonth ? new Date(r.to).getDate() : shortDate(r.to)}`;
  const stats = $('recapStats');
  stats.replaceChildren();
  for (const [n, label] of [[r.posted, count(r.posted, 'post').replace(/^\d+ /, '')], [r.landed.length, 'landed'], [r.added, count(r.added, 'new idea').replace(/^\d+ /, '')]]) {
    const box = document.createElement('div');
    const dt = document.createElement('dt');
    dt.textContent = label;
    const dd = document.createElement('dd');
    dd.textContent = n;
    box.append(dt, dd);
    stats.append(box);
  }
  const best = r.landed[0];
  const landedLine = $('recapLanded');
  landedLine.hidden = !best;
  if (best) {
    const q = document.createElement('q');
    q.textContent = best.text;
    landedLine.replaceChildren('★ Landed: ', q);
  }
  const dusty = $('recapDusty');
  dusty.hidden = !r.dusty;
  if (r.dusty) {
    $('recapDustyAge').textContent = `Waiting in the jar for ${ageDays(r.dusty)} days. Worth a look this week?`;
    $('recapDustyText').textContent = r.dusty.text;
  }
  $('recapStatus').textContent = '';
  openDialog(recapSheet).then(() => $('recapDone').focus());
}

const closeRecap = () => closeDialog(recapSheet);
$('recapDone').addEventListener('click', closeRecap);
recapSheet.addEventListener('cancel', (e) => {
  e.preventDefault();
  closeRecap();
});
recapSheet.addEventListener('click', (e) => {
  if (e.target === recapSheet) closeRecap();
});
$('recapTake').addEventListener('click', async () => {
  const id = recap?.dusty?.id;
  await closeRecap();
  if (id) revealOne(id);
});
$('recapImage').addEventListener('click', async () => {
  if (!recap) return;
  const blob = await recapImage(recap);
  if (!blob) {
    $('recapStatus').textContent = "Couldn't make the image. Try again.";
    return;
  }
  await deliverImage(blob, `shook-week-${dayKey(new Date(recap.from))}.png`, $('recapStatus'));
});

// The week as a 1080×1350 image: a taped sticky note on the dotted wall.
async function recapImage(r) {
  const W = 1080, H = 1350;
  await Promise.all([document.fonts.load('300 40px "Shantell Sans"'), document.fonts.load('500 24px Geist')]).catch(() => {});
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#F7F6F3';
  ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = 'rgba(31, 36, 33, 0.13)';
  for (let y = 22; y < H; y += 44) for (let x = 22; x < W; x += 44) ctx.fillRect(x - 1.5, y - 1.5, 3, 3);
  const hand = (px) => `300 ${px}px "Shantell Sans", "Comic Sans MS", cursive`;
  const sans = (px) => `500 ${px}px Geist, system-ui, sans-serif`;
  const NW = 820, PAD = 72, inner = NW - PAD * 2;
  // Measure first, so the note is as tall as what it holds.
  const best = r.landed[0];
  let px = 46;
  let lines = [];
  if (best) {
    for (; px > 26; px -= 2) {
      ctx.font = hand(px);
      lines = wrapText(ctx, best.text, inner);
      if (lines.length <= 4) break;
    }
  }
  const NH = PAD * 2 + 70 + 3 * 104 - 8 + (best ? 30 + 40 + lines.length * px * 1.3 : 0);
  const nx = (W - NW) / 2, ny = (H - NH) / 2;
  ctx.save();
  ctx.translate(W / 2, H / 2);
  ctx.rotate((1.4 * Math.PI) / 180);
  ctx.translate(-W / 2, -H / 2);
  ctx.shadowColor = 'rgba(0,0,0,0.22)';
  ctx.shadowBlur = 40;
  ctx.shadowOffsetY = 18;
  ctx.fillStyle = COLORS.X;
  ctx.beginPath();
  ctx.roundRect(nx, ny, NW, NH, [4, 4, 36, 4]);
  ctx.fill();
  ctx.shadowColor = 'transparent';
  ctx.fillStyle = 'rgba(255,255,255,0.55)';
  ctx.save();
  ctx.translate(W / 2, ny);
  ctx.rotate((2.5 * Math.PI) / 180);
  ctx.fillRect(-90, -24, 180, 48);
  ctx.restore();
  ctx.textBaseline = 'top';
  let y = ny + PAD;
  const x = nx + PAD;
  ctx.fillStyle = 'rgba(43,43,43,0.6)';
  ctx.font = sans(28);
  ctx.fillText(`Last week · ${$('recapRange').textContent}`, x, y);
  y += 70;
  ctx.fillStyle = '#2B2B2B';
  ctx.font = hand(76);
  for (const line of [`${count(r.posted, 'post')} out`, `${r.landed.length} landed${r.landed.length ? ' ★' : ''}`, count(r.added, 'new idea')]) {
    ctx.fillText(line, x, y);
    y += 104;
  }
  if (best) {
    y += 30;
    ctx.fillStyle = 'rgba(43,43,43,0.6)';
    ctx.font = sans(24);
    if ('letterSpacing' in ctx) ctx.letterSpacing = '2px';
    ctx.fillText('LANDED', x, y);
    if ('letterSpacing' in ctx) ctx.letterSpacing = '0px';
    y += 40;
    ctx.fillStyle = '#2B2B2B';
    ctx.font = hand(px);
    lines.forEach((l, i) => ctx.fillText(l, x, y + i * px * 1.3));
  }
  ctx.restore();
  return new Promise((res) => c.toBlob(res, 'image/png'));
}

$('toCalendar').addEventListener('click', () => {
  if (!briefIdea) return;
  const day = briefDay ?? dayKey(new Date());
  const slug = briefIdea.text.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'post';
  saveFile(`shook-${day}-${slug}.ics`, briefIcs(briefIdea, day, readBrief()), 'text/calendar');
  briefSaved.textContent = `Calendar event for ${dayLong(day)}, reminder at 9:00. Open the file to add it.`;
});

/* ---------- Posted: everything finished, by week ---------- */

const doneSheet = $('doneSheet');
const doneList = $('doneList');
let doneFilter = '';

const startOfWeek = (t) => {
  const d = new Date(t);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() - ((d.getDay() + 6) % 7)).getTime();
};
const shortDate = (t) => new Date(t).toLocaleDateString('en', { day: 'numeric', month: 'short' });

/* Keepsakes: posting brings small things to the shelf. Never taken away,
   even when a post goes back to the jar. */
const KEEP = 'shook:keepsakes';
const KEEPSAKES = [
  [1, 'a little plant'],
  [5, 'two books'],
  [10, 'a postcard'],
  [25, 'a flower on the plant'],
  [50, 'a frame for your best note'],
];
let keepPending = 0;
function updateKeepsakes(posted) {
  const level = KEEPSAKES.filter(([n]) => posted >= n).length;
  const saved = localStorage.getItem(KEEP);
  const had = Number(saved) || 0;
  if (saved === null || level <= had) {
    // First run of this version: what you've earned is simply there.
    if (saved === null) localStorage.setItem(KEEP, String(level));
    scene.setKeepsakes(Math.max(level, had));
    return;
  }
  localStorage.setItem(KEEP, String(level));
  keepPending = level;
  if (!atWall) showKeepsake();
}
function showKeepsake() {
  if (!keepPending) return;
  const level = keepPending;
  keepPending = 0;
  scene.setKeepsakes(level, true);
  setTimeout(() => sound.seat(), reduced() ? 0 : 450);
  say(`New on your shelf: ${KEEPSAKES[level - 1][1]}.`);
}

async function refreshDoneCount() {
  done = await doneIdeas().catch(() => []);
  updateKeepsakes(done.length);
  const btn = $('openDone');
  btn.hidden = done.length === 0;
  $('doneCount').textContent = done.length;
  renderRhythm();
  btn.setAttribute('aria-label', `Posted, ${done.length}`);
}

function doneBrief(idea) {
  const b = { ...emptyBrief(), ...idea.brief };
  const box = document.createElement('div');
  box.className = 'done-brief';
  box.id = `done-${idea.id}`;
  const dl = document.createElement('dl');
  const field = (label, value) => {
    const dt = document.createElement('dt');
    dt.textContent = label;
    const dd = document.createElement('dd');
    if (Array.isArray(value)) {
      const ol = document.createElement('ol');
      value.forEach((v) => {
        const li = document.createElement('li');
        li.textContent = v || '—';
        ol.append(li);
      });
      dd.append(ol);
    } else if (value) dd.textContent = value;
    else {
      dd.textContent = 'Not written';
      dd.className = 'empty';
    }
    dl.append(dt, dd);
  };
  field('Hook', b.hook);
  if (b.points.some(Boolean)) field('Key points', b.points);
  else field('Key points', '');
  field('CTA', b.cta);
  box.append(dl, resultPicker(idea));
  const actions = document.createElement('div');
  actions.className = 'done-actions';
  const copy = document.createElement('button');
  copy.type = 'button';
  copy.className = 'pill';
  copy.textContent = 'Copy brief';
  copy.addEventListener('click', async () => {
    const ok = await copyText(briefMarkdown(idea, b));
    copy.textContent = ok ? 'Copied' : "Couldn't copy";
    $('doneStatus').textContent = ok ? 'Brief copied as Markdown.' : "Couldn't copy. Try Copy brief again.";
    setTimeout(() => (copy.textContent = 'Copy brief'), 1600);
  });
  const again = document.createElement('button');
  again.type = 'button';
  again.className = 'pill primary';
  again.textContent = 'Do it again';
  again.addEventListener('click', () => doItAgain(idea, again));
  actions.append(copy, again);
  // For a mistake: it wasn't really posted.
  const unpost = document.createElement('button');
  unpost.type = 'button';
  unpost.className = 'done-unpost';
  unpost.textContent = 'Not posted? Put it back in the jar';
  unpost.addEventListener('click', () => reuseIdea(idea));
  box.append(actions, unpost);
  return box;
}

function doneRow(idea) {
  const li = document.createElement('li');
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'done-item';
  btn.setAttribute('aria-expanded', 'false');
  btn.setAttribute('aria-controls', `done-${idea.id}`);
  btn.style.setProperty('--note', COLORS[idea.platform] ?? COLORS.X);
  const sw = document.createElement('span');
  sw.className = 'done-swatch';
  const text = document.createElement('span');
  text.className = 'done-text';
  text.textContent = idea.text;
  const meta = document.createElement('span');
  meta.className = 'done-meta';
  meta.textContent = doneMeta(idea);
  text.append(meta);
  btn.append(sw, text);
  btn.insertAdjacentHTML('beforeend', '<svg class="done-chevron" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 9l6 6 6-6" /></svg>');
  const panel = doneBrief(idea);
  panel.hidden = true;
  btn.addEventListener('click', () => {
    const open = btn.getAttribute('aria-expanded') !== 'true';
    btn.setAttribute('aria-expanded', String(open));
    panel.hidden = !open;
  });
  li.append(btn, panel);
  return li;
}

function renderDone() {
  renderDoneThemes();
  const list =
    doneFilter === 'hit'
      ? done.filter((i) => i.result === 'hit')
      : doneFilter.startsWith('#')
        ? done.filter((i) => i.pillar === doneFilter.slice(1))
        : doneFilter
          ? done.filter((i) => i.platform === doneFilter)
          : done;
  const thisWeek = startOfWeek(Date.now());
  const weekN = done.filter((i) => i.doneAt >= thisWeek).length;
  const hits = done.filter((i) => i.result === 'hit').length;
  $('doneSummary').textContent = `${done.length} ${plural.select(done.length) === 'one' ? 'post' : 'posts'} in total · ${weekN} this week${hits ? ` · ${hits} landed` : ''}`;
  if (!list.length) {
    const p = document.createElement('p');
    p.className = 'done-empty';
    p.textContent = done.length
      ? doneFilter === 'hit'
        ? 'Nothing marked Landed yet. Open a post and say how it went.'
        : `No ${doneFilter} posts yet.`
      : 'Nothing posted yet. Copy a brief, or mark a wall note Posted, and it lands here.';
    doneList.replaceChildren(p);
    return;
  }
  const weeks = new Map();
  for (const i of list) {
    const w = startOfWeek(i.doneAt ?? 0);
    if (!weeks.has(w)) weeks.set(w, []);
    weeks.get(w).push(i);
  }
  doneList.replaceChildren(
    ...[...weeks].flatMap(([w, items]) => {
      const h = document.createElement('h3');
      h.className = 'done-week';
      h.textContent = weekLabel(w);
      const n = document.createElement('span');
      n.textContent = ` · ${items.length}`;
      h.append(n);
      const ul = document.createElement('ul');
      ul.className = 'done-items';
      ul.append(...items.map(doneRow));
      return [h, ul];
    })
  );
}

/* How it went: a quiet three-way mark per post, saved on tap. Landed posts
   get their own filter, so what works is easy to find again. */
const RESULTS = [
  ['hit', 'Landed'],
  ['ok', 'Okay'],
  ['quiet', 'Quiet'],
];
const resultName = (r) => RESULTS.find(([k]) => k === r)?.[1];

// Themes used by posted ideas join the Posted filter, after the platforms.
let doneThemesKey = null;
function renderDoneThemes() {
  const used = [...new Set(done.map((i) => i.pillar).filter(Boolean))].sort((a, b) => a.localeCompare(b));
  const key = used.join('\n');
  if (key === doneThemesKey) return;
  doneThemesKey = key;
  const row = $('doneFilter');
  row.querySelectorAll('.chip-theme').forEach((el) => el.remove());
  if (doneFilter.startsWith('#') && !used.includes(doneFilter.slice(1))) doneFilter = '';
  row.append(
    ...used.map((p) => {
      const l = document.createElement('label');
      l.className = 'chip chip-all chip-theme';
      const input = document.createElement('input');
      input.type = 'radio';
      input.name = 'doneFilter';
      input.value = `#${p}`;
      input.checked = doneFilter === `#${p}`;
      const span = document.createElement('span');
      span.textContent = p;
      l.append(input, span);
      return l;
    })
  );
}

function doneMeta(idea) {
  const date = new Date(idea.doneAt).toLocaleDateString('en', { weekday: 'short', day: 'numeric', month: 'short' });
  const r = resultName(idea.result);
  return `${idea.platform}${idea.pillar ? ` · ${idea.pillar}` : ''} · ${date}${r ? ` · ${r}` : ''}`;
}

function resultPicker(idea) {
  const wrap = document.createElement('div');
  wrap.className = 'result';
  wrap.setAttribute('role', 'group');
  const label = document.createElement('span');
  label.className = 'result-label';
  label.id = `res-${idea.id}`;
  label.textContent = 'How did it go?';
  wrap.setAttribute('aria-labelledby', label.id);
  const row = document.createElement('div');
  row.className = 'result-row';
  const paint = () =>
    row.querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', String(b.value === (idea.result ?? ''))));
  for (const [k, name] of RESULTS) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'result-btn';
    b.value = k;
    b.textContent = name;
    b.addEventListener('click', async () => {
      const next = idea.result === k ? null : k; // a second tap clears it
      let saved;
      try {
        saved = await updateIdea(idea.id, { result: next });
      } catch {
        $('doneStatus').textContent = "Couldn't save. Try again.";
        return;
      }
      if (!saved) return;
      idea.result = next;
      done = done.map((i) => (i.id === idea.id ? { ...i, result: next } : i));
      paint();
      const meta = doneList.querySelector(`[aria-controls="done-${CSS.escape(idea.id)}"] .done-meta`);
      if (meta) meta.textContent = doneMeta(idea);
      const hits = done.filter((i) => i.result === 'hit').length;
      const thisWeek = startOfWeek(Date.now());
      const weekN = done.filter((i) => i.doneAt >= thisWeek).length;
      $('doneSummary').textContent = `${done.length} ${plural.select(done.length) === 'one' ? 'post' : 'posts'} in total · ${weekN} this week${hits ? ` · ${hits} landed` : ''}`;
      $('doneStatus').textContent = next ? `Marked ${name}.` : 'Mark cleared.';
    });
    row.append(b);
  }
  paint();
  wrap.append(label, row);
  return wrap;
}

// Do it again: a fresh copy of the idea goes in the jar; the post stays in Posted.
async function doItAgain(idea, btn) {
  let fresh;
  try {
    fresh = await addIdea({ text: idea.text, platform: idea.platform, pillar: idea.pillar, note: idea.note, from: idea.id });
  } catch {
    $('doneStatus').textContent = "Couldn't add it. Try again.";
    return;
  }
  ideas.push(fresh);
  scene.setIdeas(ideas.filter((i) => i.id !== scene.revealed?.id));
  renderCount();
  btn.textContent = 'In the jar';
  setTimeout(() => (btn.textContent = 'Do it again'), 1600);
  $('doneStatus').textContent = `A fresh copy is in the jar. ${countText(ideas.length)}.`;
}

function weekLabel(start) {
  const thisWeek = startOfWeek(Date.now());
  const lastWeek = startOfWeek(thisWeek - 864e5);
  if (start === thisWeek) return 'This week';
  if (start === lastWeek) return 'Last week';
  const end = new Date(start);
  end.setDate(end.getDate() + 6);
  return `${shortDate(start)} – ${shortDate(end.getTime())}`;
}

// A finished idea goes back in the jar to be used again.
async function reuseIdea(idea) {
  let back;
  try {
    back = await updateIdea(idea.id, { done: false, doneAt: null, onWall: false, sample: false });
  } catch {
    $('doneStatus').textContent = "Couldn't move it. Try again.";
    return;
  }
  if (!back) return;
  ideas.push(back);
  scene.setIdeas(ideas.filter((i) => i.id !== scene.revealed?.id));
  renderCount();
  await refreshDoneCount();
  renderDone();
  $('doneStatus').textContent = `Back in the jar. ${countText(ideas.length)}.`;
  if (!done.length) closeDialog(doneSheet);
}

$('openDone').addEventListener('click', async () => {
  await refreshDoneCount();
  doneFilter = '';
  $('doneFilter').querySelector('input[value=""]').checked = true;
  renderDone();
  doneList.scrollTop = 0;
  openDialog(doneSheet);
});
$('doneFilter').addEventListener('change', (e) => {
  doneFilter = e.target.value;
  renderDone();
  doneList.scrollTop = 0;
});
$('doneClose').addEventListener('click', () => closeDialog(doneSheet));
doneSheet.addEventListener('cancel', (e) => {
  e.preventDefault();
  closeDialog(doneSheet);
});
doneSheet.addEventListener('click', (e) => {
  if (e.target === doneSheet) closeDialog(doneSheet);
});
doneSheet.addEventListener('close', () => $('openDone').hidden || $('openDone').focus({ preventScroll: true }));
refreshDoneCount();

/* ---------- Plan the week: deal a few jar ideas onto days ---------- */

const planSheet = $('planSheet');
const planNote = $('planNote');
const planDays = $('planDays');
const PLAN_MAX = 5;
let plan = null; // { queue, placed, busy }

function shuffled(list) {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

async function openPlan() {
  if (document.querySelector('dialog[open]') || scene.busy || scene.revealed) return;
  // The jar's platform filter limits what comes out here too.
  const pool = focus ? ideas.filter(focusMatch) : ideas;
  const src = pool.length ? pool : ideas;
  if (!src.length) return;
  plan = { queue: shuffled(src), placed: [], busy: false };
  showPlanCard({ animate: false });
  await openDialog(planSheet);
  planDays.querySelector('button')?.focus();
}

function showPlanCard({ animate = true } = {}) {
  const idea = plan?.queue[0];
  if (!idea || plan.placed.length >= PLAN_MAX) return finishPlan();
  planNote.style.setProperty('--note', COLORS[idea.platform] ?? COLORS.X);
  $('planText').textContent = idea.text;
  $('planMeta').textContent = `${idea.platform} · ${formatFor(idea.platform).name}`;
  const n = plan.placed.length;
  $('planStep').textContent = n
    ? `${n} planned. Tap a day for this one, or skip it.`
    : `Up to ${PLAN_MAX} ideas, one at a time. Tap a day, or skip.`;
  renderPlanDays();
  if (!animate) return;
  planNote.animate(
    reduced()
      ? [{ opacity: 0 }, { opacity: 1 }]
      : [
          { opacity: 0, transform: 'translateY(12px) rotate(-2deg) scale(0.98)' },
          { opacity: 1, transform: 'none' },
        ],
    { duration: 260, easing: 'cubic-bezier(0.23, 1, 0.32, 1)' }
  );
  say(`${idea.platform} idea: ${idea.text}`);
}

function renderPlanDays() {
  planDays.replaceChildren(
    ...nextDays().map((d, i) => {
      const k = dayKey(d);
      const list = pinned.filter((p) => p.planDate === k);
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'plan-day';
      b.setAttribute('aria-label', `${i === 0 ? 'Today, ' : ''}${dayLong(k)}, ${postsText(list.length)}`);
      const name = document.createElement('span');
      name.className = 'wd-name';
      name.textContent = i === 0 ? 'Today' : weekday(d);
      const num = document.createElement('span');
      num.className = 'wd-num';
      num.textContent = d.getDate();
      const dots = document.createElement('span');
      dots.className = 'wd-dots';
      dots.append(
        ...list.slice(0, 4).map((p) => {
          const dot = document.createElement('i');
          dot.style.background = COLORS[p.platform] ?? COLORS.X;
          return dot;
        })
      );
      b.append(name, num, dots);
      b.addEventListener('click', () => planPlace(k, b));
      return b;
    })
  );
}

async function planPlace(k, btn) {
  const idea = plan?.queue[0];
  if (!idea || plan.busy) return;
  plan.busy = true;
  let saved;
  try {
    saved = await updateIdea(idea.id, { onWall: true, wallAt: Date.now(), planDate: k });
  } catch {
    $('planStep').textContent = "Couldn't save. Try again.";
    plan.busy = false;
    return;
  }
  plan.queue.shift();
  ideas = ideas.filter((i) => i.id !== idea.id);
  if (!saved) {
    // Gone from the store (another tab swapped it out): drop it and move on.
    scene.setIdeas(ideas.filter((i) => i.id !== scene.revealed?.id));
    renderCount();
    plan.busy = false;
    showPlanCard();
    return;
  }
  plan.placed.push(saved);
  pinned = [saved, ...pinned.filter((i) => i.id !== saved.id)];
  scene.setIdeas(ideas.filter((i) => i.id !== scene.revealed?.id));
  renderCount();
  renderWall();
  sound.seat();
  say(`Planned for ${dayLong(k)}.`);
  // The note flies into its day.
  if (!reduced()) {
    const r = btn.getBoundingClientRect();
    const n = planNote.getBoundingClientRect();
    await planNote.animate(
      [
        { transform: 'none', opacity: 1 },
        {
          transform: `translate(${r.left + r.width / 2 - (n.left + n.width / 2)}px, ${r.top + r.height / 2 - (n.top + n.height / 2)}px) scale(0.15)`,
          opacity: 0,
        },
      ],
      { duration: 280, easing: 'cubic-bezier(0.5, 0, 0.75, 0)', fill: 'forwards' }
    ).finished;
  }
  planNote.getAnimations().forEach((a) => a.cancel());
  if (!plan) return; // closed mid-flight
  plan.busy = false;
  showPlanCard();
  planDays.querySelector('button')?.focus({ preventScroll: true });
}

async function planSkip() {
  if (!plan || plan.busy) return;
  plan.busy = true;
  plan.queue.shift();
  if (!reduced() && plan.queue.length && plan.placed.length < PLAN_MAX) {
    await planNote.animate(
      [
        { transform: 'none', opacity: 1 },
        { transform: 'translateX(-24px) rotate(-3deg)', opacity: 0 },
      ],
      { duration: 150, easing: 'ease-out', fill: 'forwards' }
    ).finished;
    planNote.getAnimations().forEach((a) => a.cancel());
  }
  if (!plan) return;
  plan.busy = false;
  showPlanCard();
}

async function finishPlan() {
  if (!plan) return;
  const placed = plan.placed;
  const ranOut = !plan.queue.length && placed.length < PLAN_MAX;
  plan = null;
  await closeDialog(planSheet);
  $('planWeek').hidden || $('planWeek').focus({ preventScroll: true });
  if (!placed.length) {
    if (ranOut) say('No more ideas in the jar.');
    return;
  }
  // Show the first planned day.
  wallDay = [...placed].sort((a, b) => a.planDate.localeCompare(b.planDate))[0].planDate;
  renderWall();
  const n = placed.length;
  const msg = `${n} ${plural.select(n) === 'one' ? 'idea' : 'ideas'} planned.`;
  say(`${msg}${ranOut ? ' The jar is out of ideas.' : ''}`);
  toast(msg, async () => {
    const back = [];
    for (const p of placed) {
      const b = await updateIdea(p.id, { onWall: false, wallAt: null, planDate: null });
      if (b) back.push(b);
    }
    const ids = new Set(back.map((b) => b.id));
    pinned = pinned.filter((i) => !ids.has(i.id));
    ideas = [...ideas.filter((i) => !ids.has(i.id)), ...back];
    scene.setIdeas(ideas.filter((i) => i.id !== scene.revealed?.id));
    renderCount();
    renderWall();
    say(`Back in the jar. ${countText(ideas.length)}.`);
  });
}

$('planWeek').addEventListener('click', openPlan);
$('planSkip').addEventListener('click', planSkip);
$('planDone').addEventListener('click', finishPlan);
planSheet.addEventListener('cancel', (e) => {
  e.preventDefault();
  finishPlan();
});
planSheet.addEventListener('click', (e) => {
  if (e.target === planSheet) finishPlan();
});

/* ---------- Search: one box for the jar, the wall and Posted ---------- */

const searchSheet = $('searchSheet');
const searchInput = $('searchInput');
const searchList = $('searchList');
const searchStatus = $('searchStatus');
let searchTimer = 0;
// Read fresh when the sheet opens: brief drafts autosave straight to the store.
let found = { jar: [], wall: [], posted: [] };

// Case and accents don't matter: "cafe" finds "Café".
const fold = (t) => (t ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

function searchHit(idea, words) {
  const b = { ...emptyBrief(), ...idea.brief };
  const parts = [
    ['', idea.text],
    ['Theme', idea.pillar ?? ''],
    ['Note', idea.note ?? ''],
    ['Hook', b.hook],
    ...b.points.map((v, i) => [`Point ${i + 1}`, v]),
    ['CTA', b.cta],
  ];
  const all = fold(parts.map((p) => p[1]).join(' \n '));
  if (!words.every((w) => all.includes(w))) return null;
  // When the idea itself doesn't say it, show the brief line that does.
  const inText = words.every((w) => fold(idea.text).includes(w));
  const extra = inText ? null : parts.slice(1).find(([, v]) => words.some((w) => fold(v).includes(w)));
  return { idea, extra };
}

// Text with the matching words marked; built as nodes, never as HTML.
function marked(text, words) {
  const f = fold(text);
  const spans = [];
  for (const w of words) {
    for (let i = f.indexOf(w); i !== -1 && w; i = f.indexOf(w, i + w.length)) spans.push([i, i + w.length]);
  }
  spans.sort((a, b) => a[0] - b[0]);
  const frag = document.createDocumentFragment();
  let at = 0;
  for (const [a, b] of spans) {
    if (a < at) continue;
    frag.append(text.slice(at, a));
    const m = document.createElement('mark');
    m.textContent = text.slice(a, b);
    frag.append(m);
    at = b;
  }
  frag.append(text.slice(at));
  return frag;
}

function searchRow({ idea, extra }, words, where, go) {
  const li = document.createElement('li');
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'done-item search-item';
  btn.style.setProperty('--note', COLORS[idea.platform] ?? COLORS.X);
  const sw = document.createElement('span');
  sw.className = 'done-swatch';
  const text = document.createElement('span');
  text.className = 'done-text';
  // NFD folding can shift indexes on accented text; mark only when lengths agree.
  const canMark = (t) => fold(t).length === t.length;
  text.append(canMark(idea.text) ? marked(idea.text, words) : idea.text);
  if (extra) {
    const ex = document.createElement('span');
    ex.className = 'search-extra';
    ex.append(`${extra[0]}: `, canMark(extra[1]) ? marked(extra[1], words) : extra[1]);
    text.append(ex);
  }
  const meta = document.createElement('span');
  meta.className = 'done-meta';
  meta.textContent = `${idea.platform} · ${where}`;
  text.append(meta);
  btn.append(sw, text);
  btn.insertAdjacentHTML('beforeend', '<svg class="done-chevron search-go" viewBox="0 0 24 24" aria-hidden="true"><path d="M9 6l6 6-6 6" /></svg>');
  btn.addEventListener('click', go);
  li.append(btn);
  return li;
}

// A magnifying glass on an index card: hopping over a blank card when there
// is nothing to find, over sticky notes while waiting for a word. Each scene
// is made once, on first need, like the empty day on the wall.
const searchScenes = {};
function showSearchEmpty(text, kind = 'empty') {
  const box = document.createElement('div');
  box.className = 'day-empty search-empty';
  const s = (searchScenes[kind] ??= { scene: null, promise: null });
  if (s.scene) box.append(s.scene.el);
  else {
    const slot = document.createElement('div');
    slot.className = 'iso';
    box.append(slot);
    s.promise ??= import('./searchScene.js').then((m) => (s.scene = m.createSearchScene({ notes: kind === 'notes' })));
    s.promise.then((sc) => {
      if (!slot.isConnected) return;
      slot.replaceWith(sc.el);
      sc.attach();
    });
  }
  const p = document.createElement('p');
  p.className = 'de-hint';
  p.textContent = text;
  box.append(p);
  searchList.replaceChildren(box);
  if (s.scene) s.scene.attach();
}

function renderSearch() {
  const words = fold(searchInput.value).split(/\s+/).filter(Boolean);
  const total = found.jar.length + found.wall.length + found.posted.length;
  if (!words.length) {
    if (total) showSearchEmpty(`Type a word to look through ${total} ${plural.select(total) === 'one' ? 'idea' : 'ideas'} and their briefs.`, 'notes');
    else showSearchEmpty('Nothing to search yet. Add an idea first.');
    searchStatus.textContent = '';
    return;
  }
  const find = (list) => list.map((i) => searchHit(i, words)).filter(Boolean);
  const byDate = (a, b) => (a.idea.planDate ?? '').localeCompare(b.idea.planDate ?? '');
  const groups = [
    ['In the jar', find(found.jar), () => 'In the jar', (i) => () => goJar(i)],
    ['On the wall', find(found.wall).sort(byDate), (i) => dayLong(i.planDate ?? dayKey(new Date())), (i) => () => goWall(i)],
    ['Posted', find(found.posted), (i) => `Posted ${shortDate(i.doneAt ?? 0)}`, (i) => () => goPosted(i)],
  ].filter((g) => g[1].length);
  const n = groups.reduce((sum, g) => sum + g[1].length, 0);
  searchStatus.textContent = n ? `${n} ${plural.select(n) === 'one' ? 'result' : 'results'}.` : 'No results.';
  if (!n) {
    showSearchEmpty(`Nothing matches “${searchInput.value.trim()}”. Try a shorter word.`);
    return;
  }
  searchList.replaceChildren(
    ...groups.flatMap(([title, hits, where, go]) => {
      const h = document.createElement('h3');
      h.className = 'done-week';
      h.textContent = title;
      const c = document.createElement('span');
      c.textContent = ` · ${hits.length}`;
      h.append(c);
      const ul = document.createElement('ul');
      ul.className = 'done-items';
      ul.append(...hits.map((hit) => searchRow(hit, words, where(hit.idea), go(hit.idea))));
      return [h, ul];
    })
  );
}

async function openSearch() {
  if (scene.busy || document.querySelector('dialog[open]')) return;
  await refreshDoneCount();
  const all = await allIdeas().catch(() => []);
  const inJar = new Set(ideas.map((i) => i.id));
  found = {
    jar: all.filter((i) => inJar.has(i.id)),
    wall: all.filter((i) => i.onWall && !i.done),
    posted: done,
  };
  renderSearch();
  searchList.scrollTop = 0;
  await openDialog(searchSheet);
  searchInput.focus();
  searchInput.select();
}

searchInput.addEventListener('input', () => {
  clearTimeout(searchTimer);
  searchTimer = setTimeout(() => {
    renderSearch();
    searchList.scrollTop = 0;
  }, 120);
});
// Enter opens the first result.
$('searchForm').addEventListener('submit', (e) => {
  e.preventDefault();
  clearTimeout(searchTimer);
  renderSearch();
  searchList.querySelector('.search-item')?.click();
});
$('searchBtn').addEventListener('click', openSearch);
$('searchClose').addEventListener('click', () => closeDialog(searchSheet));
searchSheet.addEventListener('cancel', (e) => {
  e.preventDefault();
  closeDialog(searchSheet);
});
searchSheet.addEventListener('click', (e) => {
  if (e.target === searchSheet) closeDialog(searchSheet);
});
// Cmd/Ctrl+K opens search when no sheet is open.
document.addEventListener('keydown', (e) => {
  if (e.key.toLowerCase() !== 'k' || !(e.metaKey || e.ctrlKey) || e.altKey || e.shiftKey) return;
  if (document.querySelector('dialog[open]')) return;
  e.preventDefault();
  openSearch();
});

// A jar result comes out of the jar, even if the filter would hide it.
async function goJar(idea) {
  await closeDialog(searchSheet);
  if (atWall) {
    closeWall();
    while (atWall) await nextFrame();
    await pause(640);
  }
  if (scene.revealed?.id === idea.id) return;
  if (scene.revealed) await putBack();
  await revealOne(idea.id);
}

// A wall result: the wall, its day, then its brief.
async function goWall(idea) {
  await closeDialog(searchSheet);
  if (scene.revealed) await putBack();
  if (!atWall) {
    openWall();
    await pause(640);
  }
  if (idea.planDate && nextDays().map(dayKey).includes(idea.planDate)) selectDay(idea.planDate);
  const note = wallDays.querySelector(`.wall-note[data-id="${CSS.escape(idea.id)}"]`);
  if (!note) return;
  note.scrollIntoView({ block: 'nearest', behavior: reduced() ? 'auto' : 'smooth' });
  await pause(200);
  openBrief(pinned.find((i) => i.id === idea.id) ?? idea, { from: note });
}

// A posted result: the Posted sheet with that row open.
async function goPosted(idea) {
  await closeDialog(searchSheet);
  doneFilter = '';
  $('doneFilter').querySelector('input[value=""]').checked = true;
  renderDone();
  await openDialog(doneSheet);
  const btn = doneList.querySelector(`[aria-controls="done-${CSS.escape(idea.id)}"]`);
  if (!btn) return;
  btn.click();
  btn.scrollIntoView({ block: 'nearest' });
  btn.focus({ preventScroll: true });
}

// Audio can only start after a gesture.
window.addEventListener('pointerdown', () => sound.unlock(), { capture: true });
window.addEventListener('keydown', () => sound.unlock(), { capture: true });

const renderMute = () => {
  // The name stays fixed; aria-pressed carries the state.
  muteBtn.setAttribute('aria-pressed', String(sound.muted));
};
renderMute();
muteBtn.addEventListener('click', () => {
  sound.setMuted(!sound.muted);
  renderMute();
});

// Phone shaking
let lastShuffle = 0;
let motionOn = false;
const startMotion = () => {
  motionOn = true;
  return listenToMotion((x, y) => {
    if (!atWall) scene.setMotion(x, y);
    // With the brief open, a firm shake deals new hook starters.
    if (briefSheet.open && Math.hypot(x, y) > 12 && performance.now() - lastShuffle > 900) {
      lastShuffle = performance.now();
      shuffleHooks();
    }
  });
};
hint.textContent = homeHint;
// iOS asks for motion access, and only from a tap. Instead of a separate
// button, the first tap on Shake or the jar asks; the tap still shakes.
// Declined is fine: Shake and dragging keep working.
if (!needsMotionPermission()) {
  startMotion();
} else if (isTouch) {
  let asked = false;
  const ask = () => {
    if (asked) return;
    asked = true;
    // Called straight from the tap, before any await, so iOS shows the prompt.
    requestMotionPermission().then((ok) => {
      if (ok) startMotion();
    });
  };
  $('shake').addEventListener('click', ask);
  canvas.addEventListener('pointerup', ask);
}

new ResizeObserver(() => {
  scene.resize();
  if (!noteTools.hidden) placeClose();
}).observe(canvas);

// Offline and installable: the service worker only runs in the built app.
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => navigator.serviceWorker.register('/sw.js').catch(() => {}));
}
