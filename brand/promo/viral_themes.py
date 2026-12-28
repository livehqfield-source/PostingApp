import sys, glob; sys.path.insert(0, '/tmp/claude-0/s/572807985062/scratchpad')
from viral import *
from PIL import Image
th = lambda t: glob.glob(f'{S}/themes/{t}/*.webm')[0]
stage = glob.glob(f'{S}/stage/*.webm')[0]
c = f'{O}/vt_'; B = BEAT
# "before": the plain game, no overlay
Image.open('/home/user/postingapp/public/_promo/bg-game.png').convert('RGB').save(c+'plain.png')
# wall of all 14 themes
R = '/home/user/postingapp/brand/gumroad/raw/'
ims = [Image.open(f).convert('RGB').resize((560, 315)) for f in sorted(glob.glob(R+'*.png'))]
wall = Image.new('RGB', (1500, 2600), '#07050f')
for i in range(24):
    im = ims[i % len(ims)]; wall.paste(im, ((i % 2) * 600 + (300 if (i // 2) % 2 else 0) - 150, (i // 2) * 340 - 100))
wall = wall.rotate(-8, resample=Image.BICUBIC).crop((210, 340, 1290, 2260)); wall.save(c+'wall.png')
caption(c+'1.png', ['We need *10 streamers*', 'to test our themes'], y=760)
caption(c+'2.png', ['until you add', '*THIS*'], y=640, size=130, hl='#e0b84a')
caption(c+'3.png', ['*live alerts*', 'for every gift'], y=1200)
caption(c+'4.png', ['*Starting soon*', 'screens'], y=1250, hl='#e0b84a')
names = [('neon','Neon Night','#f472b6'),('match-day','Match Day','#a3e635'),('arcade','Arcade','#facc15'),('candy-pop','Candy Pop','#fb7185'),('frontline-ranked','Frontline Ranked','#f5c542'),('frontline-dropzone','Drop Zone','#22d3ee')]
for t, n, a in names: caption(c+f'n_{t}.png', [f'*{n}*'], y=1280, size=104, hl=a)
caption(c+'wall.png.cap.png', ['*14 themes*', 'your name already in'], y=760, size=124, hl='#f472b6')
endcard(c+'end.png', 'HQ LIVE · Stream Themes', ['TESTERS', 'WANTED'], 'Free key · use it on your LIVE · tell us what to fix', 'Comment THEMES', ['10 FREE THEME KEYS', 'Your feedback shapes the themes'], '#f472b6')
segs = [
 dict(src=c+'plain.png', say='We need ten streamers to test our stream themes.', dur=3*B, cap=c+'1.png', zoom=0.06),
 dict(src=stage, start=0.7, say='Your stream goes from basic, to this!', dur=3*B, cap=c+'2.png', shake=22, boom=1, zoom=0.28),
 dict(src=stage, start=3.55, say='Live alerts for every gift.', dur=3*B, cap=c+'3.png', zoom=0.2),
 dict(src=th('frontline-mp'), say='Starting soon screens.', start=0.9, dur=2*B, cap=c+'4.png', shake=10, boom=1),
] + [dict(src=th(t), start=1.2, dur=B * (1.5 if i < 2 else 1), cap=c+f'n_{t}.png', zoom=0.12) for i, (t, _, _) in enumerate(names)] + [
 dict(src=c+'wall.png', say='Fourteen themes, with your name already in.', dur=3*B, cap=c+'wall.png.cap.png', zoom=0.12, boom=1),
 dict(src=c+'end.png', dur=7*B, say="Testers wanted! Comment THEMES for a free key, and tell us what you'd change.", cap=None, zoom=0.08, boom=1),
]
print(build('hq-viral-themes', segs))
