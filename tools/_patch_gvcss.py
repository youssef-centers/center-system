import io

p = 'tools/extra.css'
s = io.open(p, encoding='utf-8').read()

old = """.gv-s-paid b{color:#0f6b4f}.gv-s-late b{color:#b42318}.gv-s-none b{color:#8a5a00}"""
new = """.gv-s-paid b{color:#0f6b4f}.gv-s-partial b{color:#8a5a00}.gv-s-unpaid b{color:#b42318}"""
assert s.count(old) == 1, 'stats colors'
s = s.replace(old, new)

old2 = """.gv-who{display:flex;align-items:baseline;gap:8px;flex-wrap:wrap}
.gv-who strong{font-size:14px}
.gv-phone{font-size:11px}
.gv-state{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
.gv-badge{font-size:11.5px;font-weight:700;padding:3px 9px;border-radius:999px;white-space:nowrap}
.gv-paid{background:#e7f6ef;color:#0f6b4f}
.gv-late{background:#fdecea;color:#a4231c}
.gv-due{background:#fff4dd;color:#8a5a00}
.gv-none{background:#eef1f6;color:#5b6675}
html[data-theme] .gv-paid{background:#12352a;color:#5fe0ac}
html[data-theme] .gv-late{background:#3a1a1a;color:#ff9b93}
html[data-theme] .gv-due{background:#3a2f13;color:#f0c987}
html[data-theme] .gv-none{background:#1d2430;color:#a9b6c6}"""
new2 = """.gv-top{display:flex;align-items:flex-start;justify-content:space-between;gap:8px}
.gv-who{display:flex;align-items:baseline;gap:8px;flex-wrap:wrap;min-width:0}
.gv-who strong{font-size:14px}
.gv-phone{font-size:11px}
.gv-line{font-size:12.5px;line-height:1.5}
.gv-late-note{color:#b42318;font-weight:600}
.gv-badge{font-size:11.5px;font-weight:700;padding:3px 9px;border-radius:999px;white-space:nowrap;flex:none}
.gv-paid{background:#e7f6ef;color:#0f6b4f}
.gv-partial{background:#fff4dd;color:#8a5a00}
.gv-unpaid{background:#fdecea;color:#a4231c}
.gv-none{background:#eef1f6;color:#5b6675}
.gv-r-unpaid{border-color:#f0c4bf}
.gv-r-partial{border-color:#f0dca8}
html[data-theme] .gv-paid{background:#12352a;color:#5fe0ac}
html[data-theme] .gv-partial{background:#3a2f13;color:#f0c987}
html[data-theme] .gv-unpaid{background:#3a1a1a;color:#ff9b93}
html[data-theme] .gv-none{background:#1d2430;color:#a9b6c6}
html[data-theme] .gv-late-note{color:#ff9b93}
html[data-theme] .gv-r-unpaid{border-color:#4a2020}
html[data-theme] .gv-r-partial{border-color:#463718}"""
assert s.count(old2) == 1, 'badge block'
s = s.replace(old2, new2)

io.open(p, 'w', encoding='utf-8').write(s)
print('css updated')
