// Idea sparks: questions that pull a post out of your own week.
// Shown one at a time above an empty new idea; the answer is the idea.
// No AI: a fixed list, dealt in a shuffled order so none repeats until all have shown.
export const SPARKS = [
  // From your work
  'What did someone ask you this week?',
  'What question do you answer again and again?',
  'What took you way longer than it should have?',
  'What tool or habit saves you an hour a week?',
  'What do you do differently from most people in your field?',
  'What is a small win from this week?',
  'What part of your work do people never see?',
  'What would you tell yourself on day one?',
  'What did you get wrong, and what fixed it?',
  'What are you working on right now?',
  // Opinions
  'What popular advice do you quietly ignore?',
  'What do you think is overrated right now?',
  'What is underrated in your field?',
  'What changed your mind this year?',
  'What hill would you die on?',
  'What is one rule you broke that worked?',
  // Stories
  'What happened this week that made you laugh?',
  'When did you almost give up?',
  'What is the best mistake you ever made?',
  'Who taught you something you still use?',
  'What did you learn the hard way?',
  'What surprised you most when you started?',
  'What is a moment you were proud of, but never shared?',
  'What did you see today that stuck with you?',
  // Helping
  'What would a beginner get stuck on first?',
  'What is a 3-step version of something you do?',
  'What do people spend money on that they don’t need?',
  'What checklist do you keep in your head?',
  'What is the fastest way to get better at what you do?',
  'What would you look up if you were starting today?',
  'What myth do you want to clear up?',
  'What resource do you send people most often?',
  // Behind the scenes
  'What does a normal day look like for you?',
  'What is on your desk, and why?',
  'What did this week’s work really look like?',
  'What are you trying for the first time?',
  'What does your process look like, start to finish?',
  'What is the messiest part of how you work?',
  // Lists and comparisons
  'What 3 things would you never go back to?',
  'What did you stop doing this year?',
  'What is the same in your field now as 5 years ago?',
  'What is the difference between good and great at your job?',
  'What would you do with one free hour a day?',
  'What is something you thought was hard but isn’t?',
];

let deck = [];
let last = '';

// The next question, never the same one twice in a row.
export function nextSpark() {
  if (!deck.length) {
    deck = [...SPARKS].sort(() => Math.random() - 0.5);
    if (deck[deck.length - 1] === last) deck.reverse();
  }
  last = deck.pop();
  return last;
}
