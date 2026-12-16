#!/usr/bin/env python3
"""Builds Projects/SEP/Docs/index.html from Projects/SEP/README.md (user guide) and DOCS.md (technical reference).
Edit the Markdown, then run:  python3 tools/build-sep-docs.py   (needs: pip install markdown)"""
import re, html, pathlib, markdown
root = pathlib.Path(__file__).resolve().parent.parent
sep = root / 'Projects' / 'SEP'
readme = (sep / 'README.md').read_text(encoding='utf-8')
docs = (sep / 'DOCS.md').read_text(encoding='utf-8')

def md(text):
    m = markdown.Markdown(extensions=['tables', 'fenced_code', 'toc', 'sane_lists'], extension_configs={'toc': {'permalink': False}})
    out = m.convert(text)
    out = re.sub(r'<table>', '<div class="table"><table>', out); out = out.replace('</table>', '</table></div>')
    out = re.sub(r'<pre>', '<div class="pre"><pre>', out); out = out.replace('</pre>', '</pre><button type="button" class="copy">Copy</button></div>')
    out = out.replace('<h3 ', '<h3 ').replace('<h4>', '<h4>')
    return out

def split(text):  # -> list of (title, body markdown) at "## "
    parts = re.split(r'^## (.+)$', text, flags=re.M)
    return list(zip(parts[1::2], parts[2::2]))

def slug(t):
    return re.sub(r'[\s]+', '-', re.sub(r'[^\w\s-]', '', t.strip().lower()))

guide = [(t, b) for t, b in split(readme) if t not in ('Feedback',)]
ref_intro = docs.split('Contents')[0].split('\n\n', 1)[1].strip()
ref = split(docs)
# the in-page links
fix = lambda s: s.replace('](DOCS.md#', '](#').replace('](DOCS.md)', '](#1-overview)')

def section(title, body, group):
    sid = slug(title)
    body = fix(body)
    if group == 'ref': body = re.sub(r'^#{2,}\s', lambda m: m.group(0), body, flags=re.M)
    return sid, f'<section id="{sid}">\n<div class="eyebrow">{group_name[group]}</div>\n<h2>{html.escape(title)}</h2>\n{md(body)}\n</section>\n'

group_name = {'guide': 'Use it', 'ref': 'Reference'}
toc, secs = [], []
toc.append('<b>Use it</b>')
for t, b in guide:
    sid, h = section(t, b, 'guide'); secs.append(h); toc.append(f'<a href="#{sid}">{html.escape(t)}</a>')
toc.append('<b>Reference</b>')
for t, b in ref:
    sid, h = section(t, b, 'ref'); secs.append(h); toc.append(f'<a href="#{sid}">{html.escape(t)}</a>')
intro = md(fix(ref_intro))

page = (pathlib.Path(__file__).parent / 'sep-docs-template.html').read_text(encoding='utf-8')
page = page.replace('{{TOC}}', '\n\t'.join(toc)).replace('{{SECTIONS}}', '\n'.join(secs)).replace('{{INTRO}}', intro)
out = sep / 'Docs' / 'index.html'; out.parent.mkdir(exist_ok=True); out.write_text(page, encoding='utf-8')
print('wrote', out.relative_to(root), len(page), 'bytes,', len(secs), 'sections')
