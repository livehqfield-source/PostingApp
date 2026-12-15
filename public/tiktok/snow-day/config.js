// Snow Day Stadium settings. Edit freely; reload the page to apply.
// Gift names and coin values differ a little by country; a gift that is not listed by name
// gets an effect from its coin value (coinTiers).
window.SNOW_DAY_CONFIG = {
  startKg: 1000000,       // snow on the pitch at the first storm
  stormGrowth: 0.15,      // each new storm is this much deeper (0.15 = +15 %)
  keeperSpeed: 1.2,       // groundskeeper's snowblower speed (m/s) with no help
  likeSpeed: 0.08,        // extra speed per like (fades out over a few seconds)
  maxLikeSpeed: 3.5,      // cap on the speed likes can add
  commentHelperSecs: 25,  // a comment puts you on the pitch with a shovel for this long
  likeHelperSecs: 12,     // a like puts you on the pitch with a shovel for this long (each like tops it up)
  maxShovelFans: 24,      // most shovel helpers on the pitch at once
  winSeconds: 12,         // celebration before the next storm

  follow: 'squad',        // what a follow does
  share: 'blower',        // what a share does

  // Gift name (lower case) -> effect. Shown on screen in this order.
  gifts: {
    'rose': 'fan',
    'ice cream cone': 'snowball',
    'finger heart': 'blower',
    'rosa': 'squad',
    'perfume': 'cloud',
    'doughnut': 'plow',
    'paper crane': 'blizzard',
    'confetti': 'snowman',
    'hand hearts': 'fleet',
    'corgi': 'heatwave',
    'money gun': 'avalanche',
  },
  // Coin value shown next to each named gift (only for the on-screen list).
  giftCoins: { 'rose': 1, 'ice cream cone': 1, 'finger heart': 5, 'rosa': 10, 'perfume': 20, 'doughnut': 30,
               'paper crane': 99, 'confetti': 100, 'hand hearts': 100, 'corgi': 299, 'money gun': 500 },
  // Any other gift: the highest tier whose coin value is <= the gift's coins.
  coinTiers: [[1, 'fan'], [5, 'blower'], [10, 'squad'], [20, 'cloud'], [30, 'plow'], [99, 'blizzard'],
              [100, 'fleet'], [200, 'snowman'], [299, 'heatwave'], [500, 'avalanche']],
};

// What each effect is called on screen. good = helps clear the pitch, bad = sabotage.
window.SNOW_DAY_EFFECTS = {
  fan:       { icon: '🧑‍🔧', label: 'Shovel helper',     good: true },
  squad:     { icon: '👥', label: 'Shovel squad ×5',     good: true },
  blower:    { icon: '❄️', label: 'Snowblower helper',   good: true },
  plow:      { icon: '🚜', label: 'Snow plow',           good: true },
  fleet:     { icon: '🚚', label: 'Plow fleet ×3',       good: true },
  heatwave:  { icon: '☀️', label: 'Heat wave',           good: true },
  snowball:  { icon: '⚪', label: 'Snowball the keeper', good: false },
  cloud:     { icon: '🌨️', label: 'Snow cloud',          good: false },
  blizzard:  { icon: '🌪️', label: 'Blizzard',            good: false },
  snowman:   { icon: '☃️', label: 'Giant snowman',       good: false },
  avalanche: { icon: '🏔️', label: 'Avalanche',           good: false },
};
