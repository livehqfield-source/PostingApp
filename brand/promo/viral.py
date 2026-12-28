import subprocess, glob, os, sys, json, wave
import numpy as np
from PIL import Image, ImageDraw, ImageFont
S = '/tmp/claude-0/s/572807985062/scratchpad/vid'
O = S + '/viral'; os.makedirs(O, exist_ok=True)
F = '/usr/share/fonts/opentype/inter/'
BLK = lambda n: ImageFont.truetype(F + 'Inter-Black.otf' if os.path.exists(F + 'Inter-Black.otf') else F + 'Inter-ExtraBold.otf', n)
W, H = 1080, 1920
BEAT = 60 / 112
LOGO = Image.open('/home/user/postingapp/brand/hqlive-app-icon-1024.png').convert('RGBA')

def caption(path, lines, y=700, size=118, hl='#facc15'):
    """lines: list of strings; words wrapped in *stars* are highlighted."""
    from PIL import ImageFilter
    im = Image.new('RGBA', (W, H), (0, 0, 0, 0))
    hgt = sum(int(size * 1.12) for _ in lines)
    band = Image.new('L', (W, H), 0); ImageDraw.Draw(band).rounded_rectangle([20, y - 70, W - 20, y + hgt + 50], 80, fill=150)
    band = band.filter(ImageFilter.GaussianBlur(40)); im.paste((0, 0, 0, 255), (0, 0), band)
    d = ImageDraw.Draw(im)
    for line in lines:
        f = BLK(size)
        plain = line.replace('*', '')
        while f.getlength(plain) > 980: f = BLK(f.size - 4)
        x = W / 2 - f.getlength(plain) / 2
        for i, part in enumerate(line.split('*')):
            if not part: continue
            col = hl if i % 2 else 'white'
            d.text((x, y), part, font=f, fill=col, stroke_width=max(8, f.size // 11), stroke_fill='black')
            x += f.getlength(part)
        y += int(f.size * 1.12)
    im.save(path)

def endcard(path, top, big, sub, cta, gv, acc):
    im = Image.new('RGB', (W, H), '#0a0716'); d = ImageDraw.Draw(im)
    for r in range(1000, 0, -25):
        k = 1 - r / 1000
        d.ellipse([W / 2 - r, 820 - r, W / 2 + r, 820 + r], fill=(int(12 + 60 * k), int(6 + 10 * k), int(24 + 70 * k)))
    lg = LOGO.resize((190, 190)); im.paste(lg, (W // 2 - 95, 210), lg)
    def ctext(y, t, f, fill, stroke=0):
        d.text((W / 2 - f.getlength(t) / 2, y), t, font=f, fill=fill, stroke_width=stroke, stroke_fill='black')
    ctext(430, top, BLK(64), '#e5e7eb')
    y = 540
    for line in big:
        f = BLK(150)
        while f.getlength(line) > 980: f = BLK(f.size - 4)
        ctext(y, line, f, acc, 10); y += int(f.size * 1.08)
    fs = BLK(52)
    while fs.getlength(sub) > 960: fs = BLK(fs.size - 2)
    ctext(y + 20, sub, fs, '#e5e7eb')
    f = BLK(72); tw = f.getlength(cta)
    d.rounded_rectangle([W / 2 - tw / 2 - 50, y + 140, W / 2 + tw / 2 + 50, y + 260], 60, fill=acc)
    ctext(y + 160, cta, f, '#0b0b12')
    d.rounded_rectangle([90, y + 330, W - 90, y + 520], 34, outline='#facc15', width=6)
    gy = y + 355
    for g in gv:
        fg = BLK(56)
        while fg.getlength(g) > 840: fg = BLK(fg.size - 2)
        ctext(gy, g, fg, '#fde68a'); gy += 74
    im.save(path)

def seg(src, start, dur, cap, out, zoom=0.16, shake=0, flash=True):
    z = f"(1.04+{zoom}*max(0,1-t/0.28))"
    sh = f"{shake}*max(0,1-t/0.45)"
    vf = (f"fps=30,scale=w='trunc(1080*{z}/2)*2':h='trunc(1920*{z}/2)*2':eval=frame,"
          f"crop=1080:1920:x='(iw-1080)/2+{sh}*sin(t*95)':y='(ih-1920)/2+{sh}*cos(t*77)',setsar=1")
    cmd = ['ffmpeg', '-y', '-loglevel', 'error']
    if src.endswith('.png'): cmd += ['-loop', '1', '-t', str(dur), '-i', src]
    else: cmd += ['-ss', str(start), '-t', str(dur), '-i', src]
    if cap:
        cmd += ['-i', cap, '-filter_complex', f"[0:v]{vf}[b];[b][1:v]overlay=0:0" + (",fade=t=in:st=0:d=0.12:color=white" if flash else '')]
    else:
        cmd += ['-vf', vf + (",fade=t=in:st=0:d=0.12:color=white" if flash else '')]
    subprocess.run(cmd + ['-t', str(dur), '-an', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '18', '-pix_fmt', 'yuv420p', out], check=True)

def sfx(path, total, cuts, booms):
    sr = 44100; n = int(sr * total); a = np.zeros(n)
    rng = np.random.default_rng(1)
    for c in cuts:   # whoosh: filtered noise sweep
        L = int(sr * 0.32); i0 = int(sr * max(0, c - 0.2)); t = np.arange(L) / sr
        noise = rng.standard_normal(L)
        env = np.sin(np.pi * np.clip(t / 0.32, 0, 1)) ** 2
        sm = np.convolve(noise, np.ones(6) / 6, 'same')
        w = sm * env * 0.22
        a[i0:i0 + L] += w[:max(0, min(L, n - i0))]
    for b in booms:  # boom: pitched-down sine + click
        L = int(sr * 0.7); i0 = int(sr * b); t = np.arange(L) / sr
        f = 120 * np.exp(-t * 6) + 40
        s = np.sin(2 * np.pi * np.cumsum(f) / sr) * np.exp(-t * 5) * 0.7
        s[:200] += rng.standard_normal(200) * 0.4
        a[i0:i0 + L] += s[:max(0, min(L, n - i0))]
    a = np.clip(a, -1, 1)
    st = np.repeat((a * 32767).astype(np.int16)[:, None], 2, axis=1)
    with wave.open(path, 'wb') as w:
        w.setnchannels(2); w.setsampwidth(2); w.setframerate(sr); w.writeframes(st.tobytes())

VOICE = '/tmp/claude-0/s/572807985062/scratchpad/voices/en_US-ryan-high.onnx'
def say(text, out):
    subprocess.run(['python3', '-m', 'piper', '-m', VOICE, '--length-scale', '0.88', '-f', out], input=text.encode(), check=True, capture_output=True)
    with wave.open(out) as w: return w.getnframes() / w.getframerate()

def build(name, segs, music_start=0.0):
    # voice lines: stretch the group of shots under each line so the line fits
    lines = []
    idx = [i for i, s in enumerate(segs) if s.get('say')]
    for k, i in enumerate(idx):
        f = f'{O}/{name}_v{i:02d}.wav'; d = say(segs[i]['say'], f) + 0.25 + (1.0 if k == len(idx) - 1 else 0)
        j = idx[k + 1] if k + 1 < len(idx) else len(segs)
        have = sum(s['dur'] for s in segs[i:j])
        if have < d:
            q = BEAT / 2; extra = -(-(d - have) // q) * q
            segs[j - 1]['dur'] += extra
        lines.append((i, f))
    parts, cuts, booms, t = [], [], [], 0.0
    for i, s in enumerate(segs):
        src, start, dur, cap = s['src'], s.get('start', 0), s['dur'], s.get('cap')
        o = f'{O}/{name}_{i:02d}.mp4'
        seg(src, start, dur, cap, o, zoom=s.get('zoom', 0.16), shake=s.get('shake', 0), flash=s.get('flash', True))
        parts.append(o); cuts.append(t)
        if s.get('boom'): booms.append(t)
        t += dur
    lst = f'{O}/{name}.txt'; open(lst, 'w').write(''.join(f"file '{p}'\n" for p in parts))
    starts = [sum(s['dur'] for s in segs[:i]) for i in range(len(segs))]
    sr = 44100; vo = np.zeros(int(sr * (t + 1)))
    for i, f in lines:
        x = f + '.44.wav'
        subprocess.run(['ffmpeg', '-y', '-loglevel', 'error', '-i', f, '-ar', str(sr), '-ac', '1', x], check=True)
        with wave.open(x) as w: a = np.frombuffer(w.readframes(w.getnframes()), np.int16) / 32768
        p0 = int(sr * (starts[i] + 0.08)); vo[p0:p0 + len(a)] += a[:len(vo) - p0]
    vo = np.clip(vo * 1.6, -1, 1)
    with wave.open(f'{O}/{name}_vo.wav', 'wb') as w:
        w.setnchannels(1); w.setsampwidth(2); w.setframerate(sr); w.writeframes((vo * 32767).astype(np.int16).tobytes())
    subprocess.run(['node', '/home/user/postingapp/brand/music.mjs', f'{O}/{name}_m.wav', str(t + 1)], check=True, stdout=subprocess.DEVNULL)
    sfx(f'{O}/{name}_s.wav', t + 1, cuts[1:], booms)
    out = f'/home/user/postingapp/brand/tiktok/{name}.mp4'
    subprocess.run(['ffmpeg', '-y', '-loglevel', 'error', '-f', 'concat', '-safe', '0', '-i', lst, '-i', f'{O}/{name}_m.wav', '-i', f'{O}/{name}_s.wav', '-i', f'{O}/{name}_vo.wav',
                    '-filter_complex', '[1:a]volume=0.32[m];[2:a]volume=0.6[s];[3:a]aformat=channel_layouts=stereo,volume=1.0[v];[m][s][v]amix=inputs=3:normalize=0,alimiter=limit=0.9:level=false,afade=t=out:st=%.2f:d=0.6[a]' % (t - 0.6),
                    '-map', '0:v', '-map', '[a]', '-c:v', 'libx264', '-preset', 'slow', '-crf', '23', '-maxrate', '3M', '-bufsize', '6M', '-pix_fmt', 'yuv420p',
                    '-c:a', 'aac', '-b:a', '160k', '-t', '%.2f' % t, '-movflags', '+faststart', out], check=True)
    return out, t
