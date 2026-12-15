// Bomb Run settings. Edit freely; reload the page to apply.
// Gift names and coin values differ a little by country; any gift that is not listed by name
// gets an effect from its coin value (coinTiers).
window.BOMB_RUN_CONFIG = {
  levels: 10,             // checkpoints to the finish
  levelLength: 60,        // metres per level
  baseSpeed: 1.6,         // m/s with no help from the chat (too slow to beat the fuse alone)
  fuseSeconds: 32,        // fuse at level 1 ...
  fuseDropPerLevel: 1,    // ... gets this much shorter every level ...
  minFuse: 22,            // ... but never below this
  likeSpeed: 0.12,        // crowd speed added per like (fades out over ~2 s)
  commentSpeed: 0.8,      // crowd speed added per comment (once per 2 s per viewer)
  maxCrowdSpeed: 4.5,      // cap on crowd speed (m/s)

  follow: 'shield',       // what a follow does
  share: 'time',          // what a share does

  // Gift name (lower case) -> effect. Shown on screen in this order.
  gifts: {
    'rose': 'boost',
    'finger heart': 'time',
    'rosa': 'shield',
    'perfume': 'drop',
    'doughnut': 'freeze',
    'paper crane': 'skip_half',
    'hand hearts': 'back',
    'confetti': 'skip',
    'corgi': 'detonate',
    'money gun': 'skip2',
  },
  // Coin value shown next to each named gift (only for the on-screen list).
  giftCoins: { 'rose': 1, 'finger heart': 5, 'rosa': 10, 'perfume': 20, 'doughnut': 30, 'paper crane': 99,
               'hand hearts': 100, 'confetti': 100, 'corgi': 299, 'money gun': 500 },
  // Any other gift: the highest tier whose coin value is <= the gift's coins.
  coinTiers: [[1, 'boost'], [5, 'time'], [10, 'shield'], [20, 'drop'], [30, 'freeze'], [99, 'skip_half'],
              [100, 'back'], [200, 'skip'], [300, 'detonate'], [500, 'skip2']],
};

// What each effect is called on screen. good = helps the runner, bad = sabotage.
window.BOMB_RUN_EFFECTS = {
  boost:     { icon: '🚀', label: 'Speed boost',   good: true },
  time:      { icon: '⏱️', label: '+5 s fuse',     good: true },
  shield:    { icon: '🛡️', label: 'Shield',        good: true },
  skip_half: { icon: '⏩', label: 'Jump ahead',    good: true },
  skip:      { icon: '⏭️', label: 'Skip a level',  good: true },
  skip2:     { icon: '🚁', label: 'Skip 2 levels', good: true },
  drop:      { icon: '💣', label: 'Drop the bomb', good: false },
  freeze:    { icon: '🧊', label: 'Freeze',        good: false },
  back:      { icon: '⏪', label: 'Back a level',  good: false },
  detonate:  { icon: '💥', label: 'Detonate!',     good: false },
};
