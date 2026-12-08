// Writing help for the brief card, per platform. All local, no AI.
// "___" marks a blank: inserting a starter selects it, so typing replaces it.

export const FORMATS = {
  X: {
    name: 'Thread',
    // How long each field can be: X counts characters per post.
    limits: { unit: 'chars', hook: 280, point: 280, cta: 280 },
    placeholders: {
      hook: 'First post: a bold claim that earns the click',
      points: ['Post 2: the setup', 'Post 3: the key insight', 'Post 4: an example or proof'],
      cta: 'Last post: ask for a reply or a repost',
    },
    questions: {
      hook: 'What bold claim would make someone open the thread?',
      points: 'What does each post add? Setup, insight, proof.',
      cta: 'What should readers do when they reach the end?',
    },
    hooks: [
      'Most people get ___ wrong. Here’s why:',
      'I spent ___ years doing ___. Here’s what I learned:',
      'Unpopular opinion: ___',
      '___ in 5 lessons:',
      'Stop ___. Do this instead:',
      'The ___ nobody talks about:',
      'How I ___ without ___:',
      'If you ___, read this.',
      'I was wrong about ___.',
      'Here’s the exact ___ I use:',
    ],
    points: ['The mistake: ___', 'What I do instead: ___', 'Example: ___', 'The numbers: ___', 'Why it works: ___'],
    ctas: ['Repost if this helps someone you know', 'Which one hit home? Reply below', 'Follow for more on ___', 'Bookmark this for later'],
  },
  Threads: {
    name: 'Short post',
    limits: { unit: 'chars', hook: 500, point: 500, cta: 500 },
    placeholders: {
      hook: 'An opening line that sounds like you talking',
      points: ['The context, in one line', 'The point you want to make', 'A quick example'],
      cta: 'End on a question to start replies',
    },
    questions: {
      hook: 'How would you say it to a friend?',
      points: 'What is the one thing they should take away?',
      cta: 'What question would start a real conversation?',
    },
    hooks: [
      'Honest question: ___',
      'Small thing that changed my ___:',
      'Can we talk about ___?',
      'I used to think ___. Now ___.',
      'Nobody warned me that ___',
      'Hot take: ___',
      'Today I learned ___',
      'The best ___ advice I ever got:',
      'Confession: ___',
      'What I’d tell myself a year ago: ___',
    ],
    points: ['What happened: ___', 'What I realised: ___', 'Small example: ___', 'The twist: ___', 'Why it matters: ___'],
    ctas: ['Has this happened to you?', 'What would you add?', 'Agree or disagree?', 'Tell me I’m not the only one'],
  },
  Instagram: {
    name: 'Carousel',
    // Words on a slide: short enough to read at a glance.
    limits: { unit: 'chars', hook: 80, point: 150, cta: 80 },
    placeholders: {
      hook: 'Slide 1: the promise, in about six words',
      points: ['Slides 2–3: the problem', 'Slides 4–5: the steps', 'Slide 6: the result'],
      cta: 'Last slide: save this, or follow for more',
    },
    questions: {
      hook: 'What promise fits on slide 1 in six words?',
      points: 'What will each slide show?',
      cta: 'What should they do on the last slide?',
    },
    hooks: [
      '___ in 5 steps',
      'Stop scrolling if you ___',
      'The ___ cheat sheet',
      '___ mistakes I see every day',
      'Before vs after: ___',
      'Save this before you ___',
      'How to ___ (even if ___)',
      '___ I wish I knew sooner',
      'Your ___, but better',
      'The only ___ guide you need',
    ],
    points: ['The problem: ___', 'Step 1: ___', 'A quick example: ___', 'Before and after: ___', 'The result: ___'],
    ctas: ['Save this for later', 'Send this to someone who needs it', 'Follow for more ___', 'Which slide was your favourite?'],
  },
  TikTok: {
    name: '30s script',
    // Spoken: about 2.5 words a second. The hook has to land in 3 seconds.
    limits: { unit: 'seconds', hook: 3, point: 8, cta: 4 },
    placeholders: {
      hook: '0–3s: the line that stops the scroll',
      points: ['3–10s: set it up', '10–20s: the main moment', '20–27s: the payoff'],
      cta: '27–30s: follow for part 2',
    },
    questions: {
      hook: 'What do they see or hear in the first 3 seconds?',
      points: 'What happens at each beat?',
      cta: 'What should they do before the video ends?',
    },
    hooks: [
      'POV: you ___',
      'I tried ___ for 30 days',
      'Watch me ___ in 30 seconds',
      'Don’t ___ until you see this',
      '3 ___ that actually work',
      'Rating ___ from 1 to 10',
      'This is your sign to ___',
      'Things that just make sense: ___',
      'The ___ trick nobody uses',
      'Day ___ of ___',
    ],
    points: ['Show: ___', 'Say: ___', 'Cut to: ___', 'Reveal: ___', 'On-screen text: ___'],
    ctas: ['Follow for part 2', 'Comment ___ and I’ll send it', 'Try it and tell me how it goes', 'Save this for your next ___'],
  },
};

export const formatFor = (platform) => FORMATS[platform] ?? FORMATS.X;

// Three hook starters, different from the ones on screen when possible.
export function pickHooks(platform, current = [], n = 3) {
  const pool = formatFor(platform).hooks;
  const fresh = pool.filter((h) => !current.includes(h));
  const source = fresh.length >= n ? fresh : pool;
  const copy = [...source];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy.slice(0, n);
}
