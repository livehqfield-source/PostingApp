// Zombie Block Party settings. Edit freely; reload the page to apply.
// Gift names and coin values differ a little by country; a gift that is not listed by name
// gets an effect from its coin value (coinTiers).
window.ZOMBIE_CONFIG = {
  nightSeconds: 180,      // survive this long to win the night (+1 win)
  nightGrowth: 0.15,      // zombies get this much tougher each night (0.15 = +15 % HP)
  // difficulty: raise these to make it harder, lower them to make it easier
  zombieSpeed: 1.6,       // every zombie walks this many times its speed below
  nightSpeedGrowth: 0.05, // and 5 % faster each night
  hypeFire: 1.25,         // in HYPE MODE likes send double zombies and the hero fires this much faster
  levelGrowth: 0.3,       // zombies get 30 % more HP for every level the hero has, so a strong hero still has to fight
  gunRange: 22,           // the hero only opens fire on zombies within this many metres of the barricade
  lungeRange: 10,         // zombies this close to the barricade lunge at it...
  lunge: 1.8,             // ...this many times faster
  lastStand: 1.4,         // with the barricade under 35 % the hero fires this much faster
  maxZombies: 45,         // most zombies on the street at once (the rest wait in line)
  heroHp: 150,            // barricade health at level 1 (+15 per level)
  commentXp: 2,           // a comment cheers the hero on: XP per comment (once per 3 s per viewer)

  like: 'walker',         // every like sends this zombie, named after the viewer
  follow: 'medkit',       // what a follow does
  share: 'grenade',       // what a share does

  // Gift name (lower case) -> effect. Shown on screen in this order. Bigger gifts send scarier zombies.
  gifts: {
    'rose': 'runner',
    'gg': 'randomgun',
    'ice cream cone': 'medkit',
    'finger heart': 'grenade',
    'rosa': 'brute',
    'perfume': 'shield',
    'doughnut': 'crawlers',
    'paper crane': 'turret',
    'confetti': 'exploders',
    'hand hearts': 'rapid',
    'sunglasses': 'armored',
    'corgi': 'boss',
    'money gun': 'airstrike',
  },
  // Coin value shown next to each named gift (only for the on-screen list).
  giftCoins: { 'rose': 1, 'gg': 1, 'ice cream cone': 1, 'finger heart': 5, 'rosa': 10, 'perfume': 20, 'doughnut': 30,
               'paper crane': 99, 'confetti': 100, 'hand hearts': 100, 'sunglasses': 199, 'corgi': 299, 'money gun': 500 },
  // Any other gift: the highest tier whose coin value is <= the gift's coins.
  coinTiers: [[1, 'runner'], [5, 'grenade'], [10, 'brute'], [20, 'shield'], [30, 'crawlers'], [49, 'horde'], [99, 'turret'],
              [100, 'exploders'], [150, 'tank'], [199, 'armored'], [250, 'jam'], [299, 'boss'], [500, 'airstrike'], [1000, 'levelup']],

  // The hero's gun changes at these levels (pistol before the first one).
  weaponLevels: { shotgun: 4, minigun: 8, laser: 12 },
  randomGunSecs: 20,      // how long a random weapon (GG gift) lasts

  // Kill streaks: kills less than streakWindow seconds apart. Number of kills -> what pops up.
  streakWindow: 1.5,
  streaks: { 2: 'DOUBLE KILL', 3: 'TRIPLE KILL', 5: 'MULTI KILL', 8: 'MEGA KILL', 12: 'RAMPAGE', 20: 'UNSTOPPABLE', 35: 'GODLIKE', 60: 'APOCALYPSE' },

  // Records (best night, top level, most kills, best streak) are kept on this computer between streams.
  // The run itself (level, wins, night, kills, leaderboards) carries on after a page reload for this many hours.
  // Add ?reset=1 to the page address to start a fresh run, or ?reset=all to also clear the records.
  // every night looks different, in this order, then it repeats: clear, rain, storm (lightning), fire (burning cars)
  weather: ['clear', 'rain', 'storm', 'fire'],
  // How much lightning lights up the street on storm nights: 0 = no flash (you still see the bolt and hear thunder), 1 = full flash
  lightningFlash: 0.3,
  // after a night is survived, the recap (podium, top gift, stats) shows this long before the next night starts
  recapSeconds: 10,
  // CHAT VOTE: during the recap, chat types 1, 2 or 3 to pick a twist for the next night (the recap then lasts this
  // many seconds). on: false (or ?vote=0 on the link) turns it off.
  vote: { on: true, seconds: 15 },
  // LIKE GOAL: everyone's likes fill a bar; when it's full the crowd gets the reward (named after the top tapper) and the
  // next goal is bigger (x growth, up to max). Set likeGoal: false (or ?goal=0) to turn it off.
  likeGoal: { start: 500, growth: 1.5, max: 5000, reward: 'airstrike' },
  // REVIVE: when the barricade falls the hero goes down, and viewers get this many seconds to save them before the night
  // is lost. A share, a follow or a gift is 1 point (a gift worth instantCoins or more revives at once); every
  // likesPerPoint likes is 1 point. Set revive: false (or ?revive=0) to turn it off.
  revive: { seconds: 15, points: 3, likesPerPoint: 25, instantCoins: 20 },
  // TOP FAN: the viewer who gifted the most coins tonight wears the crown 👑 (on the HUD and on their zombies).
  crown: true,
  // quiet street: after this many seconds with no likes, comments or gifts, an unnamed horde keeps coming so the
  // game never looks dead (it's not on any leaderboard and stops as soon as a viewer joins in). 0 or ?idle=0 turns it off.
  idleAfter: 20,
  idleRate: 0.7,          // horde zombies per second
  // the host: your hero talks to the viewers in speech bubbles and waves, cheers and dances (works while you're away).
  // Write your own lines: {name} is the viewer's @name, {gift} the gift, {level} the hero's level, {streak} the kill streak.
  // A random line is picked each time. on: false (or ?host=0 on the link) turns the host off.
  host: {
    on: true,
    lines: {
      welcome: ['Welcome {name}! 👋', 'Yo {name}, grab a seat! 🍿', 'Hey {name}! Tap ❤️ to send me zombies 🧟'],
      follow: ['Thanks for the follow {name}! ❤️', '{name} just joined the squad! 🙌'],
      share: ['{name} shared the LIVE! Legend 🙌', 'Thanks for sharing {name}! 📣'],
      gift: ['Thank you {name} for the {gift}! 🎁', '{name} with the {gift}! 🙏', 'Appreciate the {gift} {name}! 💜'],
      bigGift: ['{name}!!! THANK YOU for the {gift}! 🤯', 'NO WAY {name}! The {gift}!! 🔥'],
      chat: ['Thanks for chatting {name}! 💬', '{name}, send some zombies my way! 😤', 'I see you {name} 👀'],
      likes: ['{name} is sending zombies like crazy 😤', '{name} wants me gone! 😂 Keep tapping!'],
      boss: ['{name} sent a BOSS?! 😱', 'Who sent THAT?! {name}!! 😱'],
      streak: ['{streak}! I\'m on fire 🔥', '{streak}! Too easy 😎'],
      level: ['Level {level}! Check the new gear 😎', 'Level {level}! Let\'s gooo 💪'],
      help: ['Help! Send a medkit 🩹 (Ice Cream Cone)', 'The barricade is breaking! 😰 Shield me (Perfume)!'],
      overrun: ['Nooo! They got through 😭', 'Overrun! Send help next time 😭'],
      dawn: ['We survived! GG everyone 🎉', 'Night done! You were amazing 🙌'],
      down: ['HELP! Share or gift to save me! 😰', 'I\'m down! Share, follow or gift to revive me! 🙏'],
      revived: ['{name} saved me! 🙏 Back in the fight!', 'REVIVED! Thank you {name}! 💪'],
      goal: ['Like goal smashed! Thanks {name}! ✈️', 'You did it! {name} tapped the hardest! 🔥'],
      crown: ['👑 {name} is the TOP FAN tonight!', '👑 {name} takes the crown! Who can beat that?'],
      vote: ['Vote in chat! Type 1, 2 or 3 for the next night 🗳️', 'Chat decides! 1, 2 or 3? 🗳️'],
      idle: ['Quiet in here... tap ❤️ to send zombies with YOUR name!', 'Who\'s brave enough to send a BOSS? 👀 (Corgi)', 'Follow to send me a medkit 🩹', 'Comment to give me XP! 💬', 'Share the LIVE and I\'ll throw a grenade 💣', 'I can do this all night 😎'],
    },
  },
  // YOUR VOICE: the host can speak with your own recordings. Put short mp3 clips in the zombie-party/voice folder and
  // list them under the line type they fit, e.g. welcome: ['voice/welcome1.mp3', 'voice/welcome2.mp3'].
  // A random clip plays with the speech bubble and the hero's mouth moves with it; line types with no clips just
  // show the bubble. ?voice=0 on the link turns voices off.
  voice: {
    volume: 1,
    welcome: [], follow: [], share: [], gift: [], bigGift: [], chat: [], likes: [], boss: [], streak: [], level: [],
    help: [], overrun: [], dawn: [], idle: [], down: [], revived: [], goal: [], crown: [], vote: [],
  },
  // MUSIC: real music tracks (made with the ACE-Step music AI) that change with the game: night, boss, HYPE MODE and
  // the dawn recap. volume 0-1. on: false (or ?music=0 on the link) turns all music off. To use your own tracks,
  // list them here, e.g. tracks: { night: ['music/my-song.mp3'] } (mp3 files in the zombie-party/music folder).
  music: { on: true, volume: 0.45 },
  resumeHours: 6,

  // Zombie types: hp, speed (m/s), damage per hit (1 hit a second at the barricade), XP for the kill, size.
  // crawl: low and hard to hit (dodge = share of bullets that miss). explode: blows up on the barricade, or on the
  // zombies around it when shot. armor: plain bullets only do this share of damage (piercing rounds, the laser and explosions do full).
  zombies: {
    walker:   { level: 1, hp: 7,   speed: 1.4, dmg: 2,  xp: 1,   size: 1.0 },
    runner:   { level: 2, hp: 14,  speed: 3.2, dmg: 6,  xp: 4,   size: 1.0,  shirt: 0xdc2626 },
    crawler:  { level: 2, hp: 7,   speed: 2.4, dmg: 4,  xp: 4,   size: 1.0,  shirt: 0x57534e, crawl: true, dodge: 0.35 },
    exploder: { level: 3, hp: 12,  speed: 1.7, dmg: 30, xp: 8,   size: 1.2,  shirt: 0xc2410c, explode: true },
    brute:    { level: 3, hp: 45,  speed: 1.2, dmg: 12, xp: 12,  size: 1.45, shirt: 0x7c3aed },
    armored:  { level: 4, hp: 70,  speed: 1.0, dmg: 14, xp: 30,  size: 1.5,  shirt: 0x475569, armor: 0.25 },
    tank:     { level: 4, hp: 140, speed: 0.9, dmg: 25, xp: 35,  size: 2.0,  shirt: 0x334155 },
    boss:     { level: 5, hp: 450, speed: 0.7, dmg: 45, xp: 120, size: 2.8,  shirt: 0x111827 },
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
  crawlers:  { icon: '🕷️', label: 'Crawlers ×5',          good: false },
  exploders: { icon: '💥', label: 'Exploders ×3',         good: false },
  armored:   { icon: '🛡️', label: 'Armoured zombie Lv 4', good: false },
  randomgun: { icon: '🎲', label: 'Random weapon 20 s',   good: true },
  medkit:    { icon: '🩹', label: 'Medkit +30 HP',        good: true },
  grenade:   { icon: '💣', label: 'Grenade',              good: true },
  shield:    { icon: '🛡️', label: 'Shield 15 s',          good: true },
  turret:    { icon: '🔫', label: 'Turret 30 s',          good: true },
  rapid:     { icon: '⚡', label: 'Rapid fire 15 s',      good: true },
  airstrike: { icon: '✈️', label: 'Airstrike',            good: true },
  levelup:   { icon: '⭐', label: 'Hero +1 level',        good: true },
};
