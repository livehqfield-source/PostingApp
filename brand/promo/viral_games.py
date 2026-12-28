import sys, glob; sys.path.insert(0, '/tmp/claude-0/s/572807985062/scratchpad')
from viral import *
v = lambda g: glob.glob(f'{S}/{g}/*.webm')[0]
c = f'{O}/vg_'
B = BEAT
caption(c+'1.png', ['We need', '*10 streamers*'], y=720)
caption(c+'2.png', ['to *TEST* this', 'on their LIVE'], y=720)
caption(c+'3.png', ['*Comment*', '= you spawn in'], y=720)
caption(c+'4.png', ['*Likes* heal you'], y=760)
caption(c+'5.png', ['*Gifts* =', 'bigger weapons'], y=720)
caption(c+'6.png', ['Last one *standing*', 'wins the round'], y=720)
caption(c+'7.png', ['and there are', '*4 more games*'], y=720)
caption(c+'8.png', ['*Bomb Run*'], y=820, hl='#f97316')
caption(c+'9.png', ['*Zombie Party*'], y=1050, hl='#a3e635')
caption(c+'10.png', ['*Goal Rush*'], y=800, hl='#38bdf8')
caption(c+'11.png', ['*Snow Day*'], y=820, hl='#7dd3fc')
endcard(c+'end.png', 'HQ LIVE · TikTok LIVE Games', ['TESTERS', 'WANTED'], 'Free key · play it on your LIVE · tell us what to fix', 'Comment GAMES', ['10 FREE KEYS', 'Your feedback shapes the game'], '#4ade80')
segs = [
 dict(src=v('ls2'), start=12.9, say='We need ten streamers to test this, on their TikTok LIVE!', dur=2*B, cap=c+'1.png', shake=22, boom=1, zoom=0.25),
 dict(src=v('ls2'), start=13.9, dur=2*B, cap=c+'2.png', shake=14, boom=1),
 dict(src=v('ls2'), start=1.6, say='Comment, and you spawn in.', dur=3*B, cap=c+'3.png'),
 dict(src=v('ls2'), start=6.0, say='Likes heal you.', dur=2*B, cap=c+'4.png', shake=10),
 dict(src=v('ls2'), start=9.3, say='Gifts give you bigger weapons.', dur=2*B, cap=c+'5.png'),
 dict(src=v('ls2'), start=37.4, say='Last one standing, wins!', dur=2*B, cap=c+'6.png', shake=12),
 dict(src=v('ls2'), start=44.0, dur=2*B, cap=None, boom=1, zoom=0.3),
 dict(src=v('bomb-run'), start=5.0, say='And there are four more games.', dur=2*B, cap=c+'7.png'),
 dict(src=v('bomb-run'), start=12.4, say='Bomb Run.', dur=2*B, cap=c+'8.png', shake=14, boom=1),
 dict(src=v('zombie-party'), say='Zombie Party.', start=20.2, dur=2*B, cap=c+'9.png', shake=10),
 dict(src=v('goal-rush'), say='Goal Rush.', start=8.0, dur=2*B, cap=c+'10.png'),
 dict(src=v('snow-day'), say='Snow Day.', start=9.0, dur=2*B, cap=c+'11.png'),
 dict(src=c+'end.png', dur=7*B, say='Testers wanted! Comment GAMES for a free key, and tell us what to fix.', cap=None, zoom=0.08, boom=1),
]
print(build('hq-viral-games', segs))
