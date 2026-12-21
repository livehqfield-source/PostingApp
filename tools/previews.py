"""Builds one-page preview websites for prospects: public/p/<slug>/index.html.
Input: tools/previews.json (only real details from the business's public listing).
Every page is noindex and carries a banner saying it is a preview, not the official site."""
import json, html, os, re, urllib.parse
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DAYS_PT = {'Monday':'Segunda','Tuesday':'Terça','Wednesday':'Quarta','Thursday':'Quinta','Friday':'Sexta','Saturday':'Sábado','Sunday':'Domingo'}
DAYS_EN = {d:d for d in DAYS_PT}
THEMES = {
 'barber': ('#14110f','#f3ede4','#c9a227','"Oswald", Impact, sans-serif','Oswald:wght@500;700'),
 'gym':    ('#0e1116','#eef2f6','#e4572e','"Archivo Black", Impact, sans-serif','Archivo+Black'),
 'beauty': ('#2b1d22','#fbf3f1','#b0546b','"Playfair Display", Georgia, serif','Playfair+Display:wght@500;700'),
 'food':   ('#1d1a16','#f7f1e6','#8c2f1b','"Playfair Display", Georgia, serif','Playfair+Display:wght@500;700'),
 'calm':   ('#1f2a24','#f3f5f0','#5c7f63','"Fraunces", Georgia, serif','Fraunces:wght@500;700'),
}
T = {
 'pt': dict(lang='pt-PT', banner='Pré-visualização criada pela Live HQ para {n}. Não é o site oficial.', price='Quer este site com o seu domínio? {p}, pagamento único.', yes='Quero este site', pay_btn='Pagar {p} com PayPal', services='Serviços', hours='Horário', where='Onde estamos', closed='Fechado', call='Ligar', wa='Marcar pelo WhatsApp', map='Abrir no mapa', pay='Pagamento', photos='Aqui entram as suas fotos', foot='Site de demonstração feito pela Live HQ com os dados públicos do negócio.', days=DAYS_PT, cta_msg='Olá Johan, quero o site da {n}.'),
 'en': dict(lang='en-ZA', banner='Preview made by HQ Live for {n}. This is not the official site.', price='Want this site on your own domain? {p} once-off.', yes='I want this site', pay_btn='Pay {p} with PayPal', services='Services', hours='Opening hours', where='Find us', closed='Closed', call='Call', wa='Book on WhatsApp', map='Open in maps', pay='Payment', photos='Your photos go here', foot='Demo site made by HQ Live from the business\'s public details.', days=DAYS_EN, cta_msg="Hi Johan, I'd like the website for {n}."),
}
HQ_WA = '27674072899'
PAYPAL = 'https://paypal.me/xxraichuxxza'
e = html.escape

def hours_rows(spec, t):
    order = list(DAYS_PT)
    by = {d: [] for d in order}
    for h in spec: by[h['day']].append(f"{h['opens']}–{h['closes']}")
    return ''.join(f"<tr><th>{t['days'][d]}</th><td>{' · '.join(by[d]) or t['closed']}</td></tr>" for d in order)

def phone_links(phone, cc):
    digits = re.sub(r'\D', '', phone)
    if cc == 'pt':
        local = digits[-9:]; intl = '351' + local; mobile = local.startswith('9')
        shown = f"{local[:3]} {local[3:6]} {local[6:]}"
    else:
        local = digits[-9:]; intl = '27' + local; mobile = local[0] in '678'
        shown = f"0{local[:2]} {local[2:5]} {local[5:]}"
    return intl, mobile, shown

def build(b):
    t = T[b['lang']]; bg, fg, acc, font, gf = THEMES[b['theme']]
    n = b['name']; intl, mobile, shown = phone_links(b['phone'], b['lang'])
    addr = f"{b['street']}, {b['postcode']} {b['town']}"
    maps = 'https://www.google.com/maps/search/?api=1&query=' + urllib.parse.quote(f"{n} {addr}")
    wa = f"https://wa.me/{intl}" if mobile else ''
    hq = f"https://wa.me/{HQ_WA}?text=" + urllib.parse.quote(t['cta_msg'].format(n=n))
    serv = ''.join(f'<li>{e(s)}</li>' for s in b.get('services', []))
    pay = ', '.join(b.get('payment', []))
    paras = ''.join(f'<p>{e(p)}</p>' for p in b['about'])
    main_btn = f'<a class="btn acc" href="{wa}">{t["wa"]}</a>' if wa else f'<a class="btn acc" href="tel:+{intl}">{t["call"]} {shown}</a>'
    second = f'<a class="btn" href="tel:+{intl}">{t["call"]} {shown}</a>' if wa else ''
    return f'''<!doctype html><html lang="{t['lang']}"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>{e(n)} | {e(b['tagline'])}</title>
<meta name="robots" content="noindex,nofollow">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family={gf}&family=Inter:wght@400;600&display=swap" rel="stylesheet">
<style>
:root{{--bg:{bg};--fg:{fg};--acc:{acc}}}*{{box-sizing:border-box}}body{{margin:0;font:17px/1.6 Inter,system-ui,sans-serif;color:var(--bg);background:var(--fg)}}
.pv{{background:#ffd84d;color:#111;font:600 14px/1.4 Inter,sans-serif;padding:10px 16px;text-align:center}}.pv a{{color:#111}}
header{{background:var(--bg);color:var(--fg);padding:22px 6vw;display:flex;justify-content:space-between;align-items:center;gap:16px}}
.logo{{font-family:{font};font-size:24px;letter-spacing:.02em;text-transform:uppercase}}
.hero{{background:linear-gradient(160deg,var(--bg) 55%,var(--acc));color:var(--fg);padding:12vh 6vw 14vh}}
h1,h2{{font-family:{font};line-height:1.05;margin:0 0 .4em}}h1{{font-size:clamp(40px,8vw,84px)}}h2{{font-size:clamp(28px,4vw,42px)}}
.hero p{{max-width:620px;font-size:19px;opacity:.9}}.btns{{display:flex;flex-wrap:wrap;gap:12px;margin-top:26px}}
.btn{{display:inline-block;padding:14px 22px;border-radius:999px;border:2px solid currentColor;color:inherit;text-decoration:none;font-weight:600}}
.btn.acc{{background:var(--acc);border-color:var(--acc);color:#fff}}
section{{padding:9vh 6vw}}.grid{{display:grid;gap:40px;grid-template-columns:repeat(auto-fit,minmax(280px,1fr));max-width:1150px;margin:auto}}
ul.s{{list-style:none;padding:0;margin:0}}ul.s li{{padding:14px 0;border-bottom:1px solid #0002;font-weight:600}}ul.s li:before{{content:"";display:inline-block;width:10px;height:10px;border-radius:50%;background:var(--acc);margin-right:12px}}
.ph{{aspect-ratio:4/3;border-radius:18px;background:repeating-linear-gradient(45deg,#0000000d 0 14px,#0000 14px 28px),color-mix(in srgb,var(--acc) 18%,var(--fg));display:grid;place-items:center;color:#0008;font-weight:600}}
table{{width:100%;border-collapse:collapse}}th,td{{text-align:left;padding:10px 0;border-bottom:1px solid #0002}}th{{font-weight:600;width:40%}}
.dark{{background:var(--bg);color:var(--fg)}}
.offer{{background:#ffd84d;color:#111;text-align:center;padding:8vh 6vw}}.offer .btn{{border-color:#111}}.offer .btn.acc{{background:#111;border-color:#111}}
footer{{padding:30px 6vw;font-size:14px;opacity:.7;text-align:center}}
.fab{{position:fixed;right:16px;bottom:16px;background:#25d366;color:#fff;border-radius:999px;padding:14px 18px;font-weight:600;text-decoration:none;box-shadow:0 6px 20px #0004}}
</style></head><body>
<div class="pv">{e(t['banner'].format(n=n))} <a href="#offer">{e(t['price'].format(p=b['price']))}</a></div>
<header><span class="logo">{e(n)}</span><a class="btn" href="tel:+{intl}">{shown}</a></header>
<div class="hero"><h1>{e(b['headline'])}</h1><p>{e(b['tagline'])}</p><div class="btns">{main_btn}{second}<a class="btn" href="{maps}" target="_blank" rel="noopener">{t['map']}</a></div></div>
<section><div class="grid"><div><h2>{t['services']}</h2><ul class="s">{serv}</ul></div><div class="ph">{t['photos']}</div></div></section>
<section class="dark"><div class="grid"><div>{paras}</div><div><h2>{t['hours']}</h2><table>{hours_rows(b['hours'], t)}</table></div></div></section>
<section><div class="grid"><div><h2>{t['where']}</h2><p>{e(addr)}</p><p><a class="btn acc" href="{maps}" target="_blank" rel="noopener">{t['map']}</a></p>{f'<p><strong>{t["pay"]}:</strong> {e(pay)}</p>' if pay else ''}</div>
<iframe title="map" style="border:0;width:100%;min-height:300px;border-radius:18px" loading="lazy" src="https://www.google.com/maps?q={b['lat']},{b['lng']}&z=16&output=embed"></iframe></div></section>
<div class="offer" id="offer"><h2>{e(t['price'].format(p=b['price']))}</h2><div class="btns" style="justify-content:center"><a class="btn acc" href="{hq}">{t['yes']}</a><a class="btn" href="{PAYPAL}/{re.sub(r'[^0-9]', '', b['price'])}EUR" target="_blank" rel="noopener">{t['pay_btn'].format(p=b['price'])}</a></div></div>
<footer>{e(t['foot'])}</footer>
{f'<a class="fab" href="{wa}">WhatsApp</a>' if wa else ''}
</body></html>'''

data = json.load(open(os.path.join(ROOT, 'tools/previews.json'), encoding='utf8'))
for b in data:
    d = os.path.join(ROOT, 'public/p', b['slug']); os.makedirs(d, exist_ok=True)
    open(os.path.join(d, 'index.html'), 'w', encoding='utf8').write(build(b))
    print('built /p/%s/' % b['slug'])
