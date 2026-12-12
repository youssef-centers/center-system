// Fills a centre with a realistic demo dataset: 10 teachers, 40 groups, 150 students,
// two months of attendance, grades, invoices and payments.
// Every record it writes carries demo: true so tools/remove-demo-data.mjs can take it all out again.
// Real records in the centre are never touched: the script only appends, and it refuses to run twice.
//
//   SEED_CENTER_CODE=CODE-REDACTED node tools/seed-demo-data.mjs
//
import { openStore } from '../core/store.mjs';
import { hashPassword } from '../core/auth.mjs';
import { randomBytes, randomUUID } from 'node:crypto';
import { writeFileSync, mkdirSync } from 'node:fs';

const CODE = process.env.SEED_CENTER_CODE || '';
if (!CODE) { console.error('set SEED_CENTER_CODE to the centre code this should run on'); process.exit(1); }
const PASSWORD_DIR = process.env.SEED_PASSWORD_DIR || '/tmp/demo-teachers';
const COLL = new Intl.Collator('ar');

/* ---------- deterministic randomness, so a rerun builds the same centre ---------- */
function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const rnd = mulberry32(20261212);
const pick = (arr) => arr[Math.floor(rnd() * arr.length)];
const int = (a, b) => a + Math.floor(rnd() * (b - a + 1));
const nid = (p) => `${p}-${randomUUID()}`;

/* ---------- dates, all in UTC so the numbers do not drift with the box clock ---------- */
const DAY_NAMES = ['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];
const iso = (d) => d.toISOString().slice(0, 10);
const parse = (s) => new Date(s + 'T00:00:00Z');
const addDays = (s, n) => iso(new Date(parse(s).getTime() + n * 86400000));
const dayName = (s) => DAY_NAMES[parse(s).getUTCDay()];
const MONTH_AR = ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'];
const monthLabel = (s) => MONTH_AR[Number(s.slice(5, 7)) - 1] + ' ' + s.slice(0, 4);

const TODAY = iso(new Date());
const WINDOW_START = addDays(TODAY, -63); // nine weeks of history

/* ---------- the ten teachers ---------- */
const TEACHERS = [
  { name: 'أحمد فتحي', subject: 'انجليزي', username: 'demo_ahmed' },
  { name: 'محمد عبد الرحمن', subject: 'انجليزي', username: 'demo_mohamed' },
  { name: 'طارق حسين', subject: 'رياضيات', username: 'demo_tarek' },
  { name: 'محمود الشاذلي', subject: 'رياضيات', username: 'demo_mahmoud' },
  { name: 'شريف عبد الله', subject: 'علوم', username: 'demo_sherif' },
  { name: 'حسام الدين عمر', subject: 'عربي', username: 'demo_hossam' },
  { name: 'أشرف رمضان', subject: 'عربي', username: 'demo_ashraf' },
  { name: 'كريم يوسف', subject: 'فرنساوي', username: 'demo_karim' },
  { name: 'محمد الجندي', subject: 'دراسات', username: 'demo_gendy' },
  { name: 'مصطفى كامل', subject: 'كيمياء', username: 'demo_mostafa' },
];

/* ---------- the forty groups: [teacher, subject, grade, days, from, to, room, monthly, session, capacity] ---------- */
const GROUPS = [
  [0, 'انجليزي', 'خامسة ابتدائي', ['السبت', 'الثلاثاء'], '14:00', '16:00', 'قاعة 1', 350, 50, 18],
  [0, 'انجليزي', 'أولى اعدادي', ['السبت', 'الثلاثاء'], '16:00', '18:00', 'قاعة 1', 450, 60, 20],
  [0, 'انجليزي', 'ثانية اعدادي', ['الأحد', 'الأربعاء'], '16:00', '18:00', 'قاعة 1', 450, 60, 20],
  [0, 'انجليزي', 'أولى ثانوي', ['الأحد', 'الأربعاء'], '18:00', '20:00', 'قاعة 1', 600, 80, 16],
  [1, 'انجليزي', 'سادسة ابتدائي', ['السبت', 'الخميس'], '14:00', '16:00', 'قاعة 2', 350, 50, 18],
  [1, 'انجليزي', 'ثالثة اعدادي', ['السبت', 'الخميس'], '18:00', '20:00', 'قاعة 2', 500, 70, 20],
  [1, 'انجليزي', 'ثانية ثانوي', ['الاثنين', 'الخميس'], '18:00', '20:00', 'قاعة 2', 650, 85, 16],
  [1, 'انجليزي', 'ثالثة ثانوي', ['الاثنين', 'الخميس'], '20:00', '22:00', 'قاعة 2', 700, 90, 14],
  [2, 'رياضيات', 'رابعة ابتدائي', ['السبت', 'الثلاثاء'], '13:00', '15:00', 'قاعة 3', 350, 50, 18],
  [2, 'رياضيات', 'خامسة ابتدائي', ['السبت', 'الثلاثاء'], '15:00', '17:00', 'قاعة 3', 350, 50, 18],
  [2, 'رياضيات', 'أولى اعدادي', ['الأحد', 'الأربعاء'], '14:00', '16:00', 'قاعة 3', 450, 60, 20],
  [2, 'رياضيات', 'ثانية اعدادي', ['الأحد', 'الأربعاء'], '16:00', '18:00', 'قاعة 3', 450, 60, 20],
  [2, 'رياضيات', 'ثالثة اعدادي', ['الاثنين', 'الخميس'], '14:00', '16:00', 'قاعة 3', 500, 70, 20],
  [3, 'رياضيات', 'سادسة ابتدائي', ['السبت', 'الخميس'], '15:00', '17:00', 'قاعة 4', 350, 50, 18],
  [3, 'رياضيات', 'أولى ثانوي', ['السبت', 'الخميس'], '17:00', '19:00', 'قاعة 4', 600, 80, 16],
  [3, 'رياضيات', 'ثانية ثانوي', ['الأحد', 'الأربعاء'], '18:00', '20:00', 'قاعة 4', 650, 85, 14],
  [4, 'علوم', 'خامسة ابتدائي', ['الأحد', 'الثلاثاء'], '13:00', '15:00', 'قاعة 5', 300, 45, 18],
  [4, 'علوم', 'سادسة ابتدائي', ['الأحد', 'الثلاثاء'], '15:00', '17:00', 'قاعة 5', 300, 45, 18],
  [4, 'علوم', 'أولى اعدادي', ['السبت', 'الأربعاء'], '14:00', '16:00', 'قاعة 5', 450, 60, 20],
  [4, 'علوم', 'ثانية اعدادي', ['السبت', 'الأربعاء'], '16:00', '18:00', 'قاعة 5', 450, 60, 20],
  [4, 'علوم', 'ثالثة اعدادي', ['الاثنين', 'الخميس'], '16:00', '18:00', 'قاعة 5', 500, 70, 18],
  [5, 'عربي', 'رابعة ابتدائي', ['السبت', 'الثلاثاء'], '13:00', '15:00', 'قاعة 6', 300, 45, 18],
  [5, 'عربي', 'أولى اعدادي', ['الأحد', 'الأربعاء'], '15:00', '17:00', 'قاعة 6', 450, 60, 20],
  [5, 'عربي', 'ثانية اعدادي', ['الأحد', 'الأربعاء'], '17:00', '19:00', 'قاعة 6', 450, 60, 20],
  [5, 'عربي', 'ثالثة اعدادي', ['الاثنين', 'الخميس'], '15:00', '17:00', 'قاعة 6', 500, 70, 18],
  [6, 'عربي', 'سادسة ابتدائي', ['السبت', 'الخميس'], '13:00', '15:00', 'قاعة 7', 300, 45, 18],
  [6, 'عربي', 'أولى ثانوي', ['السبت', 'الخميس'], '17:00', '19:00', 'قاعة 7', 600, 80, 16],
  [6, 'عربي', 'ثانية ثانوي', ['الأحد', 'الأربعاء'], '19:00', '21:00', 'قاعة 7', 650, 85, 14],
  [6, 'عربي', 'ثالثة ثانوي', ['الاثنين', 'الخميس'], '17:00', '19:00', 'قاعة 7', 700, 90, 14],
  [7, 'فرنساوي', 'أولى اعدادي', ['السبت', 'الثلاثاء'], '17:00', '19:00', 'قاعة 8', 400, 55, 18],
  [7, 'فرنساوي', 'ثانية اعدادي', ['الأحد', 'الأربعاء'], '15:00', '17:00', 'قاعة 8', 400, 55, 18],
  [7, 'فرنساوي', 'ثالثة اعدادي', ['الاثنين', 'الخميس'], '17:00', '19:00', 'قاعة 8', 450, 60, 18],
  [7, 'فرنساوي', 'أولى ثانوي', ['السبت', 'الخميس'], '19:00', '21:00', 'قاعة 8', 550, 75, 14],
  [8, 'دراسات', 'خامسة ابتدائي', ['السبت', 'الثلاثاء'], '12:00', '14:00', 'قاعة 9', 250, 40, 18],
  [8, 'دراسات', 'سادسة ابتدائي', ['الأحد', 'الأربعاء'], '12:00', '14:00', 'قاعة 9', 250, 40, 18],
  [8, 'دراسات', 'أولى اعدادي', ['الاثنين', 'الخميس'], '13:00', '15:00', 'قاعة 9', 400, 55, 20],
  [8, 'دراسات', 'ثانية اعدادي', ['السبت', 'الخميس'], '13:00', '15:00', 'قاعة 9', 400, 55, 20],
  [9, 'كيمياء', 'أولى ثانوي', ['السبت', 'الثلاثاء'], '18:00', '20:00', 'قاعة 10', 600, 80, 16],
  [9, 'كيمياء', 'ثانية ثانوي', ['الأحد', 'الأربعاء'], '18:00', '20:00', 'قاعة 10', 650, 85, 14],
  [9, 'فيزياء', 'ثالثة ثانوي', ['الاثنين', 'الخميس'], '19:00', '21:00', 'قاعة 10', 700, 90, 14],
];

/* ---------- names: they run through the Arabic alphabet once sorted ---------- */
const FIRST = ['أحمد', 'إبراهيم', 'إسلام', 'أمير', 'أنس', 'آية', 'إنجي', 'أميرة', 'أيمن', 'أسامة',
  'بلال', 'بسنت', 'بسملة', 'تامر', 'تسنيم', 'تقى', 'ثابت', 'ثريا', 'جمال', 'جميلة',
  'جهاد', 'حسن', 'حسين', 'حنان', 'حبيبة', 'خالد', 'خلود', 'دعاء', 'دينا', 'رامي',
  'رحمة', 'رقية', 'ريم', 'زينب', 'سارة', 'سلمى', 'سيف', 'شادي', 'شروق', 'شهد',
  'صفاء', 'صابرين', 'علياء', 'غادة', 'فاتن', 'فرح', 'فاطمة', 'كريم', 'كمال', 'كوثر',
  'لبنى', 'لمياء', 'مازن', 'مريم', 'مروة', 'مصطفى', 'ملك', 'منى', 'مها', 'ميار',
  'ناصر', 'ندى', 'نرمين', 'نور', 'نيرة', 'هادي', 'هالة', 'هبة', 'هدير', 'وائل',
  'وفاء', 'وداد', 'ياسمين', 'يارا', 'يسري', 'يوسف'];
const FAMILY = ['عبد الرحمن', 'عبد الله', 'عبد العاطي', 'الشاذلي', 'الفولي', 'الجندي', 'الديب', 'الزيات',
  'السيد', 'الشريف', 'الصعيدي', 'العشري', 'الغزالي', 'المصري', 'النجار', 'الهواري',
  'البدري', 'التونسي', 'الحلواني', 'سعيد', 'رمضان', 'فتحي', 'حسين', 'خليل',
  'مرسي', 'شعبان', 'سليمان', 'طلعت', 'عادل', 'عثمان', 'فهمي', 'قنديل',
  'كامل', 'لطفي', 'متولي', 'نصار', 'هلال', 'وهدان', 'ياسين', 'بدر',
  'جابر', 'سلامة', 'عبده', 'محمود', 'منصور', 'عرفة', 'زهران', 'شلبي'];

function buildNames(n) {
  const out = [];
  const used = new Set();
  let i = 0;
  while (out.length < n && i < n * 40) {
    const first = FIRST[i % FIRST.length];
    const f1 = FAMILY[(i * 7 + 3) % FAMILY.length];
    const f2 = FAMILY[(i * 13 + 5) % FAMILY.length];
    let full = `${first} ${f1}`;
    if (used.has(full)) full = `${first} ${f1} ${f2}`;
    if (used.has(full)) { i += 1; continue; }
    used.add(full); out.push(full); i += 1;
  }
  return out.sort((a, b) => COLL.compare(a, b));
}

/* ---------- money helpers ---------- */
const phone = () => pick(['010', '011', '012', '015']) + String(int(10000000, 99999999));
const receipt = (n) => 'R' + String(1000 + n).padStart(6, '0');
const newPassword = () => {
  const alphabet = 'abcdefghijkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let out = '';
  const bytes = randomBytes(14);
  for (let i = 0; i < 14; i++) out += alphabet[bytes[i] % alphabet.length];
  return out + '!7aZ';
};

/* ---------- build ---------- */
const store = await openStore({});
const center = await store.getCenterByCode(CODE);
if (!center) { console.error('centre not found: ' + CODE); process.exit(1); }
const doc = center.data;
const realStudents = new Set((doc.students || []).map((s) => s.id));
const realGroups = new Set((doc.groups || []).map((g) => g.id));
const realPhones = new Set((doc.students || []).map((s) => String(s.guardian_phone || '')).filter(Boolean));
const already = (doc.students || []).filter((s) => s.demo).length;
if (already && process.env.SEED_FORCE !== '1') {
  console.error(`refusing to run: ${already} demo students are already in this centre (set SEED_FORCE=1 to add another batch)`);
  process.exit(2);
}

doc.students = doc.students || [];
doc.groups = doc.groups || [];
doc.enrollments = doc.enrollments || [];
doc.invoices = doc.invoices || [];
doc.payments = doc.payments || [];
doc.grades = doc.grades || [];
doc.attendanceRows = doc.attendanceRows || [];
doc.users = doc.users || [];
doc.teachers = doc.teachers || [];
doc.sessions = doc.sessions || {};
doc.wallet_accruals = doc.wallet_accruals || [];
doc.audit = doc.audit || [];

/* teachers: a login each, the password goes to a file the vault reads, never to stdout */
mkdirSync(PASSWORD_DIR, { recursive: true });
const teacherPasswords = {};
const newUsers = [];
const teacherRows = [];
TEACHERS.forEach((t) => {
  const id = nid('usr');
  const pw = newPassword();
  teacherPasswords[t.username] = pw;
  writeFileSync(`${PASSWORD_DIR}/${t.username}.pw`, pw + '\n');
  const row = {
    id, name: t.name + ' (تجريبي)', username: t.username, role: 'teacher', phone: phone(),
    subject: t.subject, active: 1, created_at: new Date().toISOString(),
    password_hash: hashPassword(pw), demo: true,
  };
  newUsers.push(row);
  teacherRows.push({ id, name: row.name, phone: row.phone, subject: t.subject, center_percent: 25, demo: true });
});
doc.users.push(...newUsers);
doc.teachers.push(...teacherRows);

/* groups */
const groupRows = GROUPS.map(([ti, subject, grade, days, from, to, room, monthly, sessionFee, capacity], i) => ({
  id: nid('grp'), center_id: CODE,
  name: `[تجريبي] ${subject} — ${grade}`,
  subject, grade, teacher_id: teacherRows[ti].id, teacher_name: teacherRows[ti].name,
  weekdays: days, weekday: days[0], starts_at: from, ends_at: to, room,
  default_fee: monthly, session_fee: sessionFee, center_percent: 25, capacity,
  billing_cycle: 'monthly', active: 1, demo: true, seed_index: i,
}));
doc.groups.push(...groupRows);

/* students, spread over the groups, in name order */
const names = buildNames(150);
const usedPhones = new Set(realPhones);
const groupOf = (row) => groupRows[row];
const seats = groupRows.map(() => 0);
const weights = groupRows.map((g) => Number(g.capacity) * (0.6 + rnd() * 0.9));
// spread the 150 over the 40 groups, then even it out so no group is left with one or two students
const assignment = new Array(names.length).fill(0);
names.forEach((_, i) => {
  const total = weights.reduce((a, w, j) => a + (seats[j] < Number(groupRows[j].capacity) ? w : 0), 0);
  let r = rnd() * total;
  let idx = groupRows.findIndex((g, j) => seats[j] < Number(g.capacity));
  for (let j = 0; j < weights.length; j++) {
    if (seats[j] >= Number(groupRows[j].capacity)) continue;
    r -= weights[j];
    if (r <= 0) { idx = j; break; }
  }
  seats[idx] += 1;
  assignment[i] = idx;
});
for (let pass = 0; pass < 500; pass++) {
  const thin = seats.findIndex((n) => n < 3);
  if (thin < 0) break;
  let fat = -1;
  seats.forEach((n, j) => { if (n > 4 && (fat < 0 || n > seats[fat])) fat = j; });
  if (fat < 0) break;
  const i = assignment.findIndex((j) => j === fat);
  if (i < 0) break;
  assignment[i] = thin;
  seats[fat] -= 1;
  seats[thin] += 1;
}
const pickGroup = (allowSubject) => {
  for (let attempt = 0; attempt < 60; attempt++) {
    const total = weights.reduce((a, w, i) => a + w, 0);
    let r = rnd() * total;
    let idx = 0;
    for (let i = 0; i < weights.length; i++) { r -= weights[i]; if (r <= 0) { idx = i; break; } }
    const g = groupRows[idx];
    if (allowSubject && g.subject === allowSubject) continue;
    if (seats[idx] >= Number(g.capacity)) continue;
    seats[idx] += 1;
    return g;
  }
  const fallback = groupRows.findIndex((g, i) => seats[i] < Number(g.capacity));
  const idx = fallback < 0 ? 0 : fallback;
  seats[idx] += 1;
  return groupRows[idx];
};

const studentRows = [];
const enrollmentRows = [];
const invoiceRows = [];
const paymentRows = [];
const gradeRows = [];
const attendanceRows = [];
const walletRows = [];
let receiptNo = 1000;
let invoiceNo = 0;

names.forEach((name, idx) => {
  let guardianPhone = phone();
  while (usedPhones.has(guardianPhone)) guardianPhone = phone();
  usedPhones.add(guardianPhone);
  const primary = groupRows[assignment[idx]];
  const sid = nid('stu');
  const code = 'DEMO-' + String(idx + 1).padStart(3, '0');
  const student = {
    id: sid, center_id: CODE, code, name,
    student_phone: '',
    guardian_name: 'ولي أمر ' + name.split(' ')[0],
    guardian_phone: guardianPhone,
    grade: primary.grade, status: 'active', notes: 'ملف تجريبي للعرض',
    created_at: new Date().toISOString(), updated_at: new Date().toISOString(), demo: true,
  };
  studentRows.push(student);

  const enrol = (group) => {
    // three block ages so the renewals screen has fresh, mid and finished packages
    const roll = rnd();
    const blockStart = roll < 0.25 ? addDays(TODAY, -int(56, 63))
      : roll < 0.6 ? addDays(TODAY, -int(28, 42))
        : addDays(TODAY, -int(7, 18));
    const sessionsBought = 8;
    const en = {
      enrollment_id: nid('enr'), student_id: sid, group_id: group.id,
      fee: sessionsBought * Number(group.session_fee), discount: 0, billing_cycle: '8_sessions',
      status: 'active', start_date: blockStart, sessions_bought: sessionsBought,
      sessions_fee: Number(group.session_fee), block_started_at: blockStart,
      block_started_ts: blockStart + 'T00:00:00+02:00', block_note: '', demo: true,
    };
    enrollmentRows.push(en);

    // the invoice for this block
    const amount = sessionsBought * Number(group.session_fee);
    const discount = rnd() < 0.12 ? pick([50, 100]) : 0;
    const items = [{ kind: 'subscription', label: `باقة ${sessionsBought} حصص — ${group.subject}`, amount }];
    if (discount) items.push({ kind: 'discount', label: 'خصم أخوات', amount: -discount });
    const total = items.reduce((a, it) => a + it.amount, 0);
    invoiceNo += 1;
    const inv = {
      id: nid('invc'), center_id: CODE, enrollment_id: en.enrollment_id,
      number: 'INV-' + String(invoiceNo).padStart(4, '0'),
      period_key: blockStart.slice(0, 7), period_label: 'باقة 8 حصص — ' + monthLabel(blockStart),
      due_date: blockStart, amount: total, created_at: blockStart + 'T19:00:00+02:00',
      student_id: sid, student_name: name, student_code: code,
      group_name: group.name, items, note: 'فاتورة تجريبية', issued_by: 'إدارة السنتر', demo: true,
    };
    invoiceRows.push(inv);
    const pay = (amt, at) => {
      receiptNo += 1;
      const p = { id: nid('pay'), invoice_id: inv.id, receipt_no: receipt(receiptNo), amount: amt,
        method: pick(['cash', 'cash', 'cash', 'wallet']), note: 'دفعة تجريبية', paid_at: at,
        voided_at: null, collected_by: 'إدارة السنتر', student_name: name, demo: true };
      paymentRows.push(p);
      walletRows.push({
        id: 'wa-' + p.id, net: Math.round(amt * 0.75), note: 'استحقاق من دفعة ' + p.receipt_no,
        gross: amt, paid_at: at, group_id: group.id, created_by: 'إدارة السنتر',
        group_name: group.name, invoice_id: inv.id, payment_id: p.id, receipt_no: p.receipt_no,
        teacher_id: group.teacher_id, center_percent: 25, demo: true,
      });
    };
    const payRoll = rnd();
    const payDay = addDays(blockStart, int(0, 9)) + 'T18:30:00+02:00';
    if (payRoll < 0.5) pay(total, payDay);
    else if (payRoll < 0.75) pay(Math.round(total * (0.4 + rnd() * 0.3)), payDay);

    // an earlier, settled block for most of them, so last month has money in it too
    if (rnd() < 0.6) {
      const oldStart = addDays(blockStart, -35);
      invoiceNo += 1;
      const oldInv = {
        id: nid('invc'), center_id: CODE, enrollment_id: en.enrollment_id,
        number: 'INV-' + String(invoiceNo).padStart(4, '0'),
        period_key: oldStart.slice(0, 7), period_label: 'باقة 8 حصص — ' + monthLabel(oldStart),
        due_date: oldStart, amount, created_at: oldStart + 'T19:00:00+02:00',
        student_id: sid, student_name: name, student_code: code,
        group_name: group.name, items: [{ kind: 'subscription', label: `باقة ${sessionsBought} حصص — ${group.subject}`, amount }],
        note: 'فاتورة تجريبية', issued_by: 'إدارة السنتر', demo: true,
      };
      invoiceRows.push(oldInv);
      receiptNo += 1;
      const p = { id: nid('pay'), invoice_id: oldInv.id, receipt_no: receipt(receiptNo), amount,
        method: 'cash', note: 'دفعة تجريبية', paid_at: addDays(oldStart, int(1, 8)) + 'T18:00:00+02:00',
        voided_at: null, collected_by: 'إدارة السنتر', student_name: name, demo: true };
      paymentRows.push(p);
      walletRows.push({
        id: 'wa-' + p.id, net: Math.round(amount * 0.75), note: 'استحقاق من دفعة ' + p.receipt_no,
        gross: amount, paid_at: p.paid_at, group_id: group.id, created_by: 'إدارة السنتر',
        group_name: group.name, invoice_id: oldInv.id, payment_id: p.id, receipt_no: p.receipt_no,
        teacher_id: group.teacher_id, center_percent: 25, demo: true,
      });
    }
    return en;
  };

  enrol(primary);
  // a few of them take a second subject as well
  if (rnd() < 0.18) {
    const second = pickGroup(primary.subject);
    if (second.id !== primary.id) enrol(second);
  }
});

/* ---------- two months of attendance, plus grades ---------- */
const byGroup = {};
enrollmentRows.forEach((e) => { (byGroup[e.group_id] = byGroup[e.group_id] || []).push(e); });
const nameOfStudent = new Map(studentRows.map((s) => [s.id, s]));

const datesFor = (g) => {
  const out = [];
  for (let d = WINDOW_START; d <= TODAY; d = addDays(d, 1)) {
    if (g.weekdays.includes(dayName(d))) out.push(d);
  }
  return out;
};

const streakTargets = new Set();
groupRows.forEach((g) => {
  const list = byGroup[g.id] || [];
  list.forEach((e, i) => {
    // five students carry a three-in-a-row absence so the streak alert has something real to show
    if (streakTargets.size < 5 && i === 0 && Number(g.capacity) >= 18 && rnd() < 0.3) streakTargets.add(e.student_id);
  });
});

groupRows.forEach((g) => {
  const list = (byGroup[g.id] || []).slice().sort((a, b) => COLL.compare(nameOfStudent.get(a.student_id).name, nameOfStudent.get(b.student_id).name));
  const dates = datesFor(g);
  doc.sessions[g.id] = doc.sessions[g.id] || {};
  dates.forEach((date, di) => {
    const isToday = date === TODAY;
    const rows = list.map((e) => {
      const s = nameOfStudent.get(e.student_id);
      let status;
      if (isToday) status = rnd() < 0.86 ? 'present' : (rnd() < 0.5 ? 'absent' : 'late');
      else {
        const r = rnd();
        status = r < 0.86 ? 'present' : r < 0.94 ? 'absent' : r < 0.98 ? 'late' : 'excused';
      }
      // the last three sessions for the streak students
      if (streakTargets.has(e.student_id) && di >= dates.length - 3) status = 'absent';
      const row = {
        student_id: e.student_id, code: s.code, name: s.name, enrollment_id: e.enrollment_id,
        status, note: status === 'excused' ? 'بعذر' : '', block: null, outside_block: false,
      };
      attendanceRows.push({ student_id: e.student_id, session_date: date, group_name: g.name,
        status, note: row.note, created_at: date + 'T' + g.ends_at + ':00+02:00', demo: true });
      return row;
    });
    doc.sessions[g.id][date] = rows;
  });

  // grades for the last two months
  ['2026-11', '2026-12'].forEach((month, mi) => {
    const max = pick([20, 30, 40]);
    const title = (mi === 0 ? 'امتحان نوفمبر' : 'امتحان ديسمبر') + ' (تجريبي)';
    list.forEach((e) => {
      const s = nameOfStudent.get(e.student_id);
      const score = Math.max(1, Math.min(max, Math.round(max * (0.45 + rnd() * 0.5))));
      gradeRows.push({
        id: nid('grd'), student_id: e.student_id, group_id: g.id, exam_month: month, exam_title: title,
        score, max_score: max, entered_by_name: g.teacher_name,
        created_at: month + '-20T18:00:00+02:00', demo: true,
      });
    });
  });
});

doc.students.push(...studentRows);
doc.enrollments.push(...enrollmentRows);
doc.invoices.push(...invoiceRows);
doc.payments.push(...paymentRows);
doc.grades.push(...gradeRows);
doc.attendanceRows.push(...attendanceRows);
doc.wallet_accruals.push(...walletRows);
doc.audit.unshift({
  actor_name: 'النظام', action: `إضافة بيانات تجريبية (${studentRows.length} طالب، ${groupRows.length} مجموعة، ${teacherRows.length} مدرس)`,
  entity_type: 'system', entity_id: 'demo-seed', created_at: new Date().toISOString(),
  before_json: null, after_json: JSON.stringify({ demo: true, students: studentRows.length, groups: groupRows.length, teachers: teacherRows.length }),
});

await store.saveCenter(center.id, doc);
await store.replaceLogins(center.id, doc.users);
await store.close();

const money = (n) => Math.round(n);
console.log(JSON.stringify({
  centre: { code: center.code, name: center.name },
  written: {
    teachers: teacherRows.length, groups: groupRows.length, students: studentRows.length,
    enrollments: enrollmentRows.length, attendance_rows: attendanceRows.length,
    session_days: groupRows.reduce((a, g) => a + Object.keys(doc.sessions[g.id] || {}).length, 0),
    grades: gradeRows.length, invoices: invoiceRows.length, payments: paymentRows.length,
  },
  money: {
    invoiced: money(invoiceRows.reduce((a, i) => a + Number(i.amount), 0)),
    collected: money(paymentRows.reduce((a, p) => a + Number(p.amount), 0)),
    outstanding: money(invoiceRows.reduce((a, i) => {
      const paid = paymentRows.filter((p) => p.invoice_id === i.id).reduce((x, p) => x + Number(p.amount), 0);
      return a + Math.max(0, Number(i.amount) - paid);
    }, 0)),
  },
  unpaid_invoices: invoiceRows.filter((i) => !paymentRows.some((p) => p.invoice_id === i.id)).length,
  teachers: teacherRows.map((t, i) => ({ name: t.name, subject: t.subject, username: TEACHERS[i].username })),
  passwords_file_dir: PASSWORD_DIR,
  groups_per_subject: groupRows.reduce((a, g) => { a[g.subject] = (a[g.subject] || 0) + 1; return a; }, {}),
  students_per_group: groupRows.map((g) => ({ group: g.name, students: seats[groupRows.indexOf(g)] })),
  real_records_untouched: { students: realStudents.size, groups: realGroups.size },
}, null, 1));
