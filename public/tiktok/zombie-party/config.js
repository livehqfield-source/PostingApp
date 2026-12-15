// Zombie Block Party settings. Edit freely; reload the page to apply.
// Gift names and coin values differ a little by country; a gift that is not listed by name
// gets an effect from its coin value (coinTiers).
window.ZOMBIE_CONFIG = {
  nightSeconds: 180,      // survive this long to win the night (+1 win)
  nightGrowth: 0.15,      // zombies get this much tougher each night (0.15 = +15 % HP)
  maxZombies: 45,         // most zombies on the street at once (the rest wait in line)
  heroHp: 150,            // barricade health at level 1 (+15 per level)
  commentXp: 2,           // a comment cheers the hero on: XP per comment (once per 3 s per viewer)

  like: 'walker',         // every like sends this zombie, named after the viewer
  follow: 'medkit',       // what a follow does
  share: 'grenade',       // what a share does

  // Gift name (lower case) -> effect. Shown on screen in this order.
  gifts: {
    'rose': 'runner',
    'ice cream cone': 'medkit',
    'finger heart': 'grenade',
    'rosa': 'brute',
    'perfume': 'shield',
    'doughnut': 'horde',
    'paper crane': 'turret',
    'confetti': 'tank',
    'hand hearts': 'rapid',
    'corgi': 'boss',
    'money gun': 'airstrike',
  },
  // Coin value shown next to each named gift (only for the on-screen list).
  giftCoins: { 'rose': 1, 'ice cream cone': 1, 'finger heart': 5, 'rosa': 10, 'perfume': 20, 'doughnut': 30,
               'paper crane': 99, 'confetti': 100, 'hand hearts': 100, 'corgi': 299, 'money gun': 500 },
  // Any other gift: the highest tier whose coin value is <= the gift's coins.
  coinTiers: [[1, 'runner'], [5, 'grenade'], [10, 'brute'], [20, 'shield'], [30, 'horde'], [99, 'turret'],
              [100, 'tank'], [199, 'jam'], [299, 'boss'], [500, 'airstrike'], [1000, 'levelup']],

  // Zombie types: hp, speed (m/s), damage per hit (1 hit a second at the barricade), XP for the kill, size.
  zombies: {
    walker: { level: 1, hp: 3,   speed: 1.4, dmg: 2,  xp: 1,   size: 1.0 },
    runner: { level: 2, hp: 14,  speed: 3.2, dmg: 6,  xp: 4,   size: 1.0,  shirt: 0xdc2626 },
    brute:  { level: 3, hp: 45,  speed: 1.2, dmg: 12, xp: 12,  size: 1.45, shirt: 0x7c3aed },
    tank:   { level: 4, hp: 140, speed: 0.9, dmg: 25, xp: 35,  size: 2.0,  shirt: 0x334155 },
    boss:   { level: 5, hp: 450, speed: 0.7, dmg: 45, xp: 120, size: 2.8,  shirt: 0x111827 },
  },
};

// What each effect is called on screen. good = helps the hero, bad = more zombies or trouble.
window.ZOMBIE_EFFECTS = {
  walker:    { icon: '🧟', label: 'Zombie Lv 1',         good: false },
  runner:    { icon: '🏃', label: 'Runner zombie Lv 2',   good: false },
  brute:     { icon: '💪', label: 'Brute zombie Lv 3',    good: false },
  horde:     { icon: '🧟‍♂️', label: 'Horde ×20',          good: false },
  tank:      { icon: '🦍', label: 'Tank zombie Lv 4',     good: false },
  jam:       { icon: '🔧', label: 'Jam the gun 6 s',      good: false },
  boss:      { icon: '👹', label: 'BOSS zombie Lv 5',     good: false },
  medkit:    { icon: '🩹', label: 'Medkit +30 HP',        good: true },
  grenade:   { icon: '💣', label: 'Grenade',              good: true },
  shield:    { icon: '🛡️', label: 'Shield 15 s',          good: true },
  turret:    { icon: '🔫', label: 'Turret 30 s',          good: true },
  rapid:     { icon: '⚡', label: 'Rapid fire 15 s',      good: true },
  airstrike: { icon: '✈️', label: 'Airstrike',            good: true },
  levelup:   { icon: '⭐', label: 'Hero +1 level',        good: true },
};
