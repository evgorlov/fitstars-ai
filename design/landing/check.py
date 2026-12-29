#!/usr/bin/env python3
"""Проверка лендинга FitStars · правила landing-2026-12-28-c-beta

Запуск:
    python3 check.py index.html                 # проверка разметки и текстов
    python3 check.py index.html --sheet SHEET.md  # + сверка цифр с фактами брифа
    python3 check.py index.html --shots shots/  # + снимки 375/390/1280 по экранам (нужен playwright)

Только стандартная библиотека Python (снимки — по желанию, через playwright).
Код возврата 1, если есть FAIL. WARN — посмотреть глазами и решить.
"""
import argparse
import os
import re
import sys
from html.parser import HTMLParser

NBSP = '\u00a0'
SHORT = ('а и в к с у о на по из за от до не ни для без при про под над или чем что как но '
         'да же ли бы со во ко об обо').split()
UNITS = r'(?:₽|руб|%|мин|минут\w*|час\w*|дн\w*|день|недел\w*|месяц\w*|тренировк\w*|программ\w*|тренер\w*|кг|раз\w*|человек|тыс\.?|млн|отзыв\w*|профил\w*)'
MED = [
    r'вылеч', r'лечит', r'избав\w* от', r'забуд\w* о бол', r'боль уйд', r'уйд[её]т боль', r'перестал\w* болеть',
    r'грыж', r'протруз', r'сколиоз', r'диагноз', r'без таблеток', r'вместо врача',
    r'[−-]\s?\d+\s?кг', r'вес не вернётся', r'навсегда избав', r'гарантированн\w* результат',
]
SERVICE = [r'\bTODO\b', r'\bTBD\b', r'lorem', r'заменить', r'черновик', r'черновой', r'плейсхолдер',
           r'placeholder', r'\bXXX\b', r'текст[ыа]? (?:временн|черн)', r'\[.*?\]']
PRESSURE = [r'через не могу', r'хватит лениться', r'последний шанс', r'ты обязан', r'заставь себя',
            r'побеждай', r'живи сильнее']
GIFTS = [r'коврик', r'комплект одежды', r'одежда fitstars shop', r'бутылк\w* в подарок']
CODE_BAD = [
    (r'\bonclick=', 'onclick в разметке'), (r'\bfetch\(', 'fetch'), (r'localStorage', 'localStorage'),
    (r'["\'(]data:', 'data:-URI'), (r'checkout-loader|/_landings/|fs-checkout', 'код оплаты'),
    (r'cta_tariff_', 'идентификатор тарифа'), (r'setInterval\([^)]*tick|осталось\s*<span|закончится через', 'таймер обратного отсчёта'),
    (r'<script[^>]+src=', 'внешний скрипт'), (r'\.svg["\')]', 'SVG-файл на странице'),
    (r'PLACEHOLDER', 'PLACEHOLDER в разметке'),
]
LIB = ('https://raw.githubusercontent.com/evgorlov/fitstars-ai/', 'https://cdn.jsdelivr.net/gh/evgorlov/fitstars-ai')


class Page(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.stack, self.texts, self.imgs, self.h1, self.skip = [], [], [], 0, 0

    def handle_starttag(self, tag, attrs):
        a = dict(attrs)
        if tag in ('script', 'style', 'title'):
            self.skip += 1
        if tag == 'h1':
            self.h1 += 1
        if tag == 'img':
            self.imgs.append(a)
        if tag not in ('img', 'br', 'meta', 'link', 'input', 'source', 'hr'):
            self.stack.append(tag)

    def handle_endtag(self, tag):
        if tag in ('script', 'style', 'title'):
            self.skip = max(0, self.skip - 1)
        if tag in self.stack:
            while self.stack and self.stack.pop() != tag:
                pass

    def handle_data(self, d):
        if not self.skip and d.strip():
            self.texts.append((self.stack[-1] if self.stack else '', d))


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('html')
    ap.add_argument('--sheet')
    ap.add_argument('--shots')
    o = ap.parse_args()
    raw = open(o.html, encoding='utf-8').read()
    base = os.path.dirname(os.path.abspath(o.html))
    p = Page()
    p.feed(raw)
    fails, warns = [], []
    F = lambda m: fails.append(m)
    W = lambda m: warns.append(m)

    if 'правила: landing-' not in raw[:600]:
        W('нет комментария с версией правил в начале файла')

    # --- текст ---
    full = ' '.join(t for _, t in p.texts)
    full_n = re.sub(r'[ \t\r\n]+', ' ', full)
    hang = set()
    for tag, t in p.texts:
        t = re.sub(r'[\t\r\n]+', ' ', t)
        for w in SHORT:
            for m in re.finditer(r'(?:(?<=^)|(?<=[\s(«"]))(' + w + r') (?=\S)', t, flags=re.I):
                hang.add(f'«{t[max(0, m.start() - 15):m.end() + 12].strip()}»')
        for m in re.finditer(r'\d ' + UNITS, t):
            hang.add(f'«{t[max(0, m.start() - 10):m.end() + 3].strip()}» (число и единица)')
    if hang:
        F(f'висячие предлоги / неразрывные пробелы — {len(hang)} мест, поставь &nbsp;: ' + '; '.join(sorted(hang)[:12]) + (' …' if len(hang) > 12 else ''))
    for rx, name in ((MED, 'обещание по здоровью'), (PRESSURE, 'язык преодоления'), (GIFTS, 'конкретный акционный подарок')):
        hits = sorted({m.group(0) for r in rx for m in re.finditer(r, full_n, flags=re.I)})
        if hits:
            (W if name == 'конкретный акционный подарок' else F)(f'{name}: ' + ', '.join(hits))
    svc = sorted({m.group(0) for r in SERVICE for m in re.finditer(r, full_n, flags=re.I)})
    if svc:
        F('служебные пометки на странице: ' + ', '.join(svc[:8]))
    if p.h1 != 1:
        F(f'<h1> на странице: {p.h1}, нужен ровно один')
    em = len(re.findall(r'[\U0001F300-\U0001FAFF]', ' '.join(t for tag, t in p.texts if tag in ('h1', 'h2', 'h3'))))
    if em:
        W(f'эмодзи в заголовках: {em}')

    # --- цифры против SHEET ---
    if o.sheet:
        sheet = re.sub(r'[\s\u00a0\u202f]', '', open(o.sheet, encoding='utf-8').read())
        nums = sorted({re.sub(r'[\s\u00a0\u202f]', '', n) for n in re.findall(r'\d[\d \u00a0\u202f]*(?:[.,]\d+)?', full)})
        extra = [n for n in nums if n not in ('0', '1') and n.replace(',', '.') not in sheet.replace(',', '.') and n not in sheet]
        if extra:
            F('цифры на странице, которых нет в SHEET.md: ' + ', '.join(extra[:20]))
    else:
        W('цифры не сверены: запусти с --sheet SHEET.md')

    # --- код ---
    for rx, name in CODE_BAD:
        if re.search(rx, raw, flags=re.I):
            F(name)
    if re.search(r'text-transform\s*:\s*uppercase[^}]*color\s*:\s*var\(--accent\)|color\s*:\s*var\(--accent\)[^}]*text-transform\s*:\s*uppercase', raw):
        F('розовый капс (uppercase + --accent): у FitStars так не делают')
    dark = re.findall(r'background(?:-color)?\s*:\s*(?:#181D31|#000\b|#000000|#111|#1[0-9a-f]{5}\b|var\(--fg\))', raw, flags=re.I)
    if dark:
        W('тёмная заливка — допустима только на мелкой плашке-ленте, не на блоке: ' + ', '.join(sorted(set(dark)))[:200])
    if 'color-scheme:light' not in raw.replace(' ', ''):
        W('нет color-scheme:light — тёмная тема ОС может перекрасить страницу')

    # --- картинки ---
    cats = 0
    for i, a in enumerate(p.imgs):
        src = a.get('src', '')
        for k in ('width', 'height'):
            if k not in a:
                F(f'<img> без {k}: {src[-60:]}')
        if 'alt' not in a:
            F(f'<img> без alt: {src[-60:]}')
        if i >= 2 and a.get('loading') != 'lazy':
            W(f'с третьей картинки нужен loading="lazy": {src[-60:]}')
        if '/Cats/' in src or 'cat-' in os.path.basename(src):
            cats += 1
            if re.search(r'(discount|sign-pink)\.', src):
                F(f'кот с надписью не для лендинга: {os.path.basename(src)}')
        if src.startswith('http') and not src.startswith(LIB):
            F(f'картинка не из библиотеки FitStars: {src[:80]}')
        if src.startswith('data:'):
            continue
        if src.startswith('file://'):
            src = src[7:]
        if not src.startswith('http'):
            fp = src if os.path.isabs(src) else os.path.join(base, src)
            if not os.path.exists(fp):
                F(f'файл не найден: {src}')
            else:
                if not src.lower().endswith('.webp'):
                    W(f'не WebP: {src}')
                if os.path.getsize(fp) > 250 * 1024:
                    F(f'тяжелее 250 КБ: {src} ({os.path.getsize(fp) // 1024} КБ)')
        if re.search(r'/Icons/opt/256/[^/]+(?<!_img)\.webp', src):
            F(f'иконка без суффикса _img: {src}')
    if cats > 2:
        F(f'котов на странице {cats}, можно не больше двух')

    # --- снимки ---
    if o.shots:
        shots(o.html, o.shots, fails, warns)

    print('Проверка лендинга · ' + os.path.basename(o.html))
    for m in fails:
        print('FAIL  ' + m)
    for m in warns:
        print('WARN  ' + m)
    print(f'Итого: {len(fails)} FAIL, {len(warns)} WARN' + ('' if fails else ' — можно к просмотру глазами'))
    sys.exit(1 if fails else 0)


def shots(html, out, fails, warns):
    try:
        from playwright.sync_api import sync_playwright
    except ImportError:
        warns.append('снимков нет: playwright не установлен (pip install playwright && playwright install chromium)')
        return
    os.makedirs(out, exist_ok=True)
    url = 'file://' + os.path.abspath(html)
    with sync_playwright() as pw:
        try:
            b = pw.chromium.launch()
        except Exception as e:
            warns.append(f'снимков нет: браузер не запустился ({str(e)[:80]})')
            return
        for w, h in ((375, 667), (390, 844), (1280, 800)):
            pg = b.new_page(viewport={'width': w, 'height': h})
            pg.goto(url, wait_until='networkidle')
            pg.evaluate("document.querySelectorAll('img').forEach(i=>i.loading='eager');"
                        "document.querySelectorAll('.reveal').forEach(e=>e.classList.add('in'))")
            total = pg.evaluate('document.documentElement.scrollHeight')
            for y in range(0, total, h):
                pg.evaluate(f'scrollTo(0,{y})')
                pg.wait_for_timeout(120)
            pg.wait_for_timeout(600)
            sw = pg.evaluate('[document.documentElement.scrollWidth, innerWidth]')
            if sw[0] > sw[1]:
                fails.append(f'горизонтальный скролл на {w}px: {sw[0]} > {sw[1]}')
            broken = pg.evaluate("[...document.images].filter(i=>!i.naturalWidth).map(i=>i.src.slice(-50))")
            if broken:
                fails.append(f'не загрузились картинки на {w}px: ' + ', '.join(broken[:6]))
            if pg.evaluate("document.querySelectorAll('h1').length") and w < 600:
                lines = pg.evaluate("(()=>{const h=document.querySelector('h1');const lh=parseFloat(getComputedStyle(h).lineHeight)||1;return Math.round(h.getBoundingClientRect().height/lh)})()")
                if lines > 2:
                    warns.append(f'h1 на {w}px в {lines} строки — нужно две, подбери кегль')
            pg.evaluate('scrollTo(0,0)')
            n = 0
            for y in range(0, total, h):
                n += 1
                pg.screenshot(path=os.path.join(out, f'{w}-{n:02d}.png'), clip={'x': 0, 'y': y, 'width': w, 'height': min(h, total - y)}, full_page=True)
            pg.close()
        b.close()
    warns.append(f'снимки по экранам — в {out}/: 375-*, 390-*, 1280-*. Просмотри каждый (§8)')


if __name__ == '__main__':
    main()
