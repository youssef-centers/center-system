// WhatsApp outbox: message templates, phone normalising, and the Cloud API call.
// The queue always fills; whether anything actually leaves the server depends on
// the centre having entered its WhatsApp credentials and switched sending on.

export const WA_TEMPLATES = {
  absence: {
    key: 'absence',
    title: 'إشعار غياب',
    template: 'absence_notice',
    category: 'utility',
    params: ['اسم ولي الأمر', 'اسم الطالب', 'المجموعة', 'التاريخ', 'تليفون السنتر'],
    body: 'حضرتك {{1}}، نود إبلاغكم بغياب الطالب {{2}} عن حصة {{3}} يوم {{4}}. للاستفسار: {{5}}',
    preview: (v) => `حضرتك ${v[0]}، نود إبلاغكم بغياب الطالب ${v[1]} عن حصة ${v[2]} يوم ${v[3]}. للاستفسار: ${v[4]}`,
  },
  invoice_due: {
    key: 'invoice_due',
    title: 'فاتورة مستحقة',
    template: 'invoice_due',
    category: 'utility',
    params: ['اسم ولي الأمر', 'الفترة', 'اسم الطالب', 'المبلغ', 'تاريخ الاستحقاق', 'تليفون السنتر'],
    body: 'حضرتك {{1}}، فاتورة {{2}} للطالب {{3}} بقيمة {{4}} جنيه مستحقة يوم {{5}}. للاستفسار: {{6}}',
    preview: (v) => `حضرتك ${v[0]}، فاتورة ${v[1]} للطالب ${v[2]} بقيمة ${v[3]} جنيه مستحقة يوم ${v[4]}. للاستفسار: ${v[5]}`,
  },
  receipt: {
    key: 'receipt',
    title: 'إيصال دفع',
    template: 'payment_receipt',
    category: 'utility',
    params: ['اسم ولي الأمر', 'اسم الطالب', 'المبلغ', 'رقم الإيصال', 'تليفون السنتر'],
    body: 'حضرتك {{1}}، تم استلام {{3}} جنيه للطالب {{2}} — إيصال رقم {{4}}. شكرًا لتعاونكم. للاستفسار: {{5}}',
    preview: (v) => `حضرتك ${v[0]}، تم استلام ${v[2]} جنيه للطالب ${v[1]} — إيصال رقم ${v[3]}. شكرًا لتعاونكم. للاستفسار: ${v[4]}`,
  },
};

/** Digits only, international, no plus. Egypt default when the local 0 form is used. */
export function normalizePhone(raw) {
  let p = String(raw || '').replace(/\D/g, '');
  if (!p) return '';
  if (p.startsWith('00')) p = p.slice(2);
  if (p.startsWith('0')) p = '20' + p.slice(1);
  if (p.length === 10 && p.startsWith('1')) p = '20' + p;
  return p;
}

export function waConfig(settings) {
  const s = settings || {};
  return {
    enabled: s.wa_enabled === true || s.wa_enabled === 'true',
    phoneId: String(s.wa_phone_id || '').trim(),
    wabaId: String(s.wa_waba_id || '').trim(),
    token: String(s.wa_token || '').trim(),
    lang: String(s.wa_lang || 'ar').trim() || 'ar',
    version: String(s.wa_version || 'v21.0').trim() || 'v21.0',
    templates: {
      absence: String(s.wa_tpl_absence || 'absence_notice').trim() || 'absence_notice',
      invoice_due: String(s.wa_tpl_invoice_due || 'invoice_due').trim() || 'invoice_due',
      receipt: String(s.wa_tpl_receipt || 'payment_receipt').trim() || 'payment_receipt',
    },
  };
}

/** True only when the centre can actually send right now. */
export const waReady = (cfg) => !!(cfg.enabled && cfg.phoneId && cfg.token);

export function renderBody(kind, vars) {
  const t = WA_TEMPLATES[kind];
  if (!t) return '';
  return t.preview(vars.map((v) => String(v == null ? '' : v)));
}

/** Send one approved template through Meta's Cloud API. */
export async function sendTemplate(cfg, { to, kind, vars }) {
  const t = WA_TEMPLATES[kind];
  if (!t) return { ok: false, error: 'نوع الرسالة غير معروف' };
  const url = `https://graph.facebook.com/${cfg.version}/${cfg.phoneId}/messages`;
  const payload = {
    messaging_product: 'whatsapp',
    to,
    type: 'template',
    template: {
      name: cfg.templates[kind] || t.template,
      language: { code: cfg.lang },
      components: [{ type: 'body', parameters: vars.map((v) => ({ type: 'text', text: String(v == null ? '' : v) })) }],
    },
  };
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: { Authorization: `Bearer ${cfg.token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(15000),
    });
    const data = await res.json().catch(() => null);
    if (!res.ok) {
      const err = (data && data.error && (data.error.message || data.error.type)) || `HTTP ${res.status}`;
      return { ok: false, error: String(err).slice(0, 300) };
    }
    const id = data && data.messages && data.messages[0] && data.messages[0].id;
    return { ok: true, id: id || null };
  } catch (err) {
    return { ok: false, error: String((err && err.message) || err).slice(0, 300) };
  }
}
