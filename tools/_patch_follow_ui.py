import io
p = 'tools/group-view.js'
s = io.open(p, encoding='utf-8').read()

def rep(old, new, label):
    global s
    n = s.count(old)
    assert n == 1, '%s: found %d' % (label, n)
    s = s.replace(old, new)
    print('ok', label)

FOLLOW_LABELS = "{ answered: 'ردّ', no_answer: 'مردش', promise: 'وعد', wrong_number: 'الرقم غلط' }"

# 1) the row: a «متابعة» button when there is something to follow, and the last call line
rep("""      '<div class="gv-line small muted">' + sessionsLine(row) + '</div>' +""",
"""      '<div class="gv-line small muted">' + sessionsLine(row) + '</div>' +
      (row.last_followup ? '<div class="gv-line small muted gv-fu-last">آخر متابعة: ' + esc(dayShort(row.last_followup.at)) + ' · ' + esc(FU_LABELS[row.last_followup.result] || '') + '</div>' : '') +""", 'row follow line')

rep("""        '<button type="button" class="gv-act gv-act-file" data-gv-act="profile" data-gv-student="' + esc(row.id) + '">ملف</button>' +""",
"""        '<button type="button" class="gv-act gv-act-file" data-gv-act="profile" data-gv-student="' + esc(row.id) + '">ملف</button>' +
        ((row.absent_month > 0 || row.followup_count > 0)
          ? '<button type="button" class="gv-act gv-act-file" data-gv-act="follow" data-gv-student="' + esc(row.id) + '">متابعة</button>'
          : '') +""", 'row follow button')

# 2) labels + the follow-up dialog
rep("""  const STATUS_AR = { present: 'حاضر', absent: 'غايب', late: 'متأخر', excused: 'غياب بعذر' };""",
"""  const STATUS_AR = { present: 'حاضر', absent: 'غايب', late: 'متأخر', excused: 'غياب بعذر' };
  const FU_LABELS = """ + FOLLOW_LABELS + """;
  const FU_ORDER = ['answered', 'no_answer', 'promise', 'wrong_number'];

  function followHtml(d) {
    const r = d.row;
    const items = d.items || [];
    const picks = FU_ORDER.map(function (k, i) {
      return '<label class="gv-fu-pick"><input type="radio" name="gv-result" value="' + k + '"' + (i === 0 ? ' checked' : '') + '> <span>' + esc(FU_LABELS[k]) + '</span></label>';
    }).join('');
    const history = items.length
      ? items.map(function (f) {
          return '<li><span>' + esc(dayShort(f.at)) + (f.note ? ' · ' + esc(f.note) : '') + '</span><b>' + esc(FU_LABELS[f.result] || '') + '</b></li>';
        }).join('')
      : '<li class="gv-pf-empty">مفيش متابعات مسجلة قبل كده</li>';
    return '<div class="gv-modal-back" data-gv-dialog-back><form class="gv-modal" id="gv-form">' +
      '<h3>متابعة ولي أمر ' + esc(r.name) + '</h3>' +
      '<p class="small muted">' + (r.guardian_phone ? 'الرقم: <span dir="ltr">' + esc(r.guardian_phone) + '</span> · ' : '') +
        'غاب ' + (r.absent_month || 0) + ' حصة الشهر ده</p>' +
      '<div class="gv-fu-picks">' + picks + '</div>' +
      '<label class="gv-field"><span>ملاحظة (اختياري)</span><input id="gv-follow-note" placeholder="اتكلمت معاه ووعد يبعت بكرة"></label>' +
      '<div class="gv-modal-foot"><button type="submit" class="btn btn-primary"' + (busy ? ' disabled' : '') + '>تسجيل المتابعة</button>' +
      '<button type="button" class="btn btn-ghost" data-gv-dialog-close>إلغاء</button></div>' +
      '<div class="gv-pf-sec"><h4>آخر المتابعات</h4><ul class="gv-pf-list">' + history + '</ul></div>' +
      '</form></div>';
  }

  async function openFollow(sid) {
    if (!data) return;
    const row = data.students.find(function (r) { return r.id === sid; }) || null;
    if (!row) return;
    dialog = { kind: 'follow', row: row, items: [] };
    render();
    try {
      const res = await call('/api/followups/' + encodeURIComponent(data.group.id) + '/' + encodeURIComponent(sid));
      if (dialog && dialog.kind === 'follow') { dialog.items = (res && res.items) || []; render(); }
    } catch (e) { /* the list is optional; the form still works */ }
  }""", 'follow dialog')

rep("""    if (dialog.kind === 'profile') return profileHtml(dialog.profile);""",
"""    if (dialog.kind === 'profile') return profileHtml(dialog.profile);
    if (dialog.kind === 'follow') return followHtml(dialog);""", 'follow render')

rep("""      if (act.dataset.gvAct === 'profile') { openProfile(act.dataset.gvStudent); return; }""",
"""      if (act.dataset.gvAct === 'profile') { openProfile(act.dataset.gvStudent); return; }
      if (act.dataset.gvAct === 'follow') { openFollow(act.dataset.gvStudent); return; }""", 'follow click')

# 3) saving the follow-up
rep("""  async function submit(form) {
    if (busy) return;""",
"""  async function submit(form) {
    if (busy) return;
    if (dialog && dialog.kind === 'follow') {
      const picked = form.querySelector('input[name="gv-result"]:checked');
      if (!picked) { say('اختار نتيجة المتابعة', true); return; }
      const note = ((form.querySelector('#gv-follow-note') || {}).value || '').trim();
      busy = true;
      try {
        await call('/api/followups', { method: 'POST', body: JSON.stringify({
          group_id: data.group.id, student_id: dialog.row.id, result: picked.value, note: note }) });
        say('اتسجلت المتابعة');
        await refresh();
      } catch (e) {
        say(uiError(e, 'تعذر تسجيل المتابعة'), true);
      }
      busy = false;
      return;
    }""", 'follow submit')

io.open(p, 'w', encoding='utf-8').write(s)
print('written')
