# Shook

A mobile-first PWA: a jar for content ideas. It should also work well on desktop.

## Look and feel
See `references/` for mood. Don't copy layouts.
- Light mode, calm: off-white #F7F6F3 wall with a fine grey dot grid (22px) over faint plaster grain, running through the whole room, text #1F2421. No gradients or glows. Shadows only under the jar, the shelf and the notes
- One room: the jar stands on a thin wooden shelf (drawn on the canvas) against the wall. The wall with pinned notes is directly above; moving between them pans the whole room like a camera
- Generous whitespace, large centred two-tone headline (grey + dark) close to the jar, pill buttons
- No brand label. One small floating frosted nav pill, centred at the top: a Jar | Wall segmented switch (dark sliding thumb, Wall shows a count badge), then Search, Backup and Mute icons
- The home screen fits a 390x844 phone (and 320px wide) without scrolling
- Only the jar, the shelf and the notes look realistic. The rest of the UI stays flat and minimal

## Notes (papers)
- Post-it style sticky notes, slightly curled at a corner, varied sizes, soft contact shadow, subtle paper grain
- One colour per platform: X yellow #FFE27A, Threads pink #FFB3C1, Instagram orange #FFC48A, TikTok blue #A9D8F5
- Handwritten text like a thin marker: Shantell Sans, weight 300, ink #2B2B2B
- In the jar a note shows only its first 1-2 words. The reveal view shows the full idea with the platform name

## Screens and flow
1. Home: jar in the center, a platform filter row (All, X, Threads, Insta, TikTok; remembered in localStorage) that fades other notes and limits what comes out, idea count, "Add idea" and "Shake" buttons
2. Add: bottom sheet with a one-sentence idea (max 140 chars) + platform (X, Threads, Instagram, TikTok). On save the note folds and drops into the jar
3. Shake: shake the phone, drag the jar, or press Shake. When a real shake ends, a note is revealed automatically (a light tap doesn't count)
4. Reveal: one random note rises, grows and unfolds with the full idea. Actions: "Make a brief" or "Put it back". Small round Edit and × buttons sit on the note's corner (× or Escape puts it back). Edit reuses the Add sheet (title "Edit idea", Save) with "Delete this idea", which needs a second tap to confirm
5. Brief: the note flips into a card with handwritten fields: Hook, 3 key points, CTA. Placeholders and format follow the platform (X thread, Threads short post, Instagram carousel, TikTok 30s script). Drafts autosave. No AI: each field has a guiding question and tappable starter chips per platform (`src/prompts.js`, "___" blanks get selected on insert); Shuffle or a phone shake deals new hook starters; a "Ready" stamp appears when every field is filled. Under each field a length counter follows `limits` in `src/prompts.js` (X 280 chars, Threads 500, Instagram slide text 80/150/80, TikTok spoken seconds at 2.5 words/s: hook 3s, point 8s, CTA 4s); over the limit it says "too long" but never blocks. "Add to calendar" (next to "Post on") downloads an .ics all-day event on the chosen day with the brief and a 9:00 reminder. "Copy brief" copies Markdown, the note lifts away, the idea is marked done (out of the jar) and the hint shows briefs done this week. "Put on the wall" pins it instead (see Wall)
6. Wall: planned posts, pinned as tilted, taped sticky notes, newest first. Open it with the Wall tab or a downward swipe; Escape or the Jar tab goes back; `#wall` in the URL so Back returns to the jar. A quiet rhythm line under the title: "This week: N posted · M to go" with a segmented bar (no streaks, no guilt). It reads as a week: a 7-day strip (today first, coloured dots per planned post; sticky while the wall scrolls) is a day switcher; a white card slides to the chosen day and only that day's notes show. An empty day shows a looping flat-isometric scene (`src/emptyScene.js`, lazy-loaded, GSAP + `src/iso` engine from the flat-isometric-motion skill): a blank sticky note hops off its pad, flips once and lands. Still to post (past days) and Later stay listed below. There is no Someday: every wall note has a day. The brief card has a "Post on" row of day chips (Today, Tomorrow, the next five days; Today by default); "Put on the wall" uses the chosen day, and on the wall changing it moves the note right away. A wall note can also be dragged onto a day in the strip (touch: hold ~320ms, then drag; mouse: just drag); dropping elsewhere snaps it back, and the click after a drag never opens the brief. Tapping a note turns it into its brief, with "Copy brief" (copy only, stays pinned) and "Posted" (marks it done and takes it off the wall)
7. Posted: a sheet opened from the "Posted N" pill at the bottom of the wall (hidden when nothing is done). Every finished idea (copied from the jar or marked Posted), grouped by week (This week, Last week, then date ranges), with a total and this-week count and a platform filter. Tapping a row expands its brief, a "How did it go?" mark (Landed / Okay / Quiet, saved as `result`, a second tap clears it; shown in the row and counted in the summary, with a Landed filter chip), "Copy brief", "Do it again" (a fresh copy of the idea goes in the jar with `from` and `sample: false`; the post stays) and a quiet "Not posted? Put it back in the jar" link (un-done, returns it to the jar)
8. Search: the nav search icon (or "/" on desktop) opens a sheet that searches idea text and brief fields (case and accents ignored, every word must match), read fresh from IndexedDB. Results are grouped In the jar / On the wall (with day) / Posted (with date), matches marked, and a brief line shown when only the brief matched. A jar result comes out of the jar (even past the platform filter), a wall result opens the wall on its day and its brief, a Posted result opens the Posted sheet with that row expanded. Enter opens the first result
9. Share in: the manifest's `share_target` (GET to `/?title&text&url`) opens the Add sheet with the shared text (links stripped, title + text joined, trimmed to 140; the URL only if nothing else). The query is removed from the address right away. Works once installed on Android; iOS Safari has no share target for PWAs
10. Undo: after Delete, Copy brief from the jar (marked done), Posted on the wall and dragging a note to another day, a dark toast at the bottom offers "Undo" for 6 s (paused while hovered or focused). Undo writes the record back as it was

## Motion
- Feels like shaking a real glass jar: notes collide, bounce and settle with gravity (e.g. Matter.js)
- Subtle and soft, with a quiet paper sound and a mute toggle
- Respect reduced-motion settings

## Technical
- Store data in IndexedDB (`src/store.js`), no login. One record per idea, with its brief draft, an `onWall` flag (+ `wallAt`, and `planDate` as a local "YYYY-MM-DD"; undated wall notes from older versions are moved to today on load) and a done flag. In the jar = not done and not on the wall. Every visit deals 20 fresh random examples from a pool of 120 (`src/ideas.js`, 30 per platform) on top of your own ideas, in one IndexedDB transaction. Untouched examples are swapped out; one you start a brief on, pin or finish becomes yours and stays
- Backup sheet (nav icon): "Save backup" downloads a JSON file of your ideas (untouched examples left out); "Restore" merges a backup file by id and ignores malformed entries
- Installable PWA: `public/manifest.webmanifest`, icons (`public/icon.svg` source, PNGs at 192/512 and apple-touch 180), and `public/sw.js` (registered only in production) caches the shell, built assets and Google Fonts for offline use. Bump `CACHE` in sw.js when its logic changes
- On iOS, motion permission is asked on the first tap on Shake or the jar (no separate button); that tap still shakes. Declined is fine: Shake and dragging always work
- Hosting: Cloudflare (static assets on Workers), app at `https://shook.shook-brief.workers.dev`. Deploy with `npm run deploy` (root `wrangler.toml`). No server code and no AI
