// Example mock: the image for the 2026-11-29 inbox announcement
// (public/announcements/2026-11-29/inbox-*.png). Copy it as a starting point: same
// palette, card, chat bubbles and event lines as the app. Fictional data only.
// Post photo: a plain coloured tile here; put a real photo of your own (base64 data URL)
// in `img` if the mock needs one -- never a real user's photo, name or address.
const img = "data:image/svg+xml;utf8," + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="88" height="88"><rect width="88" height="88" fill="#7cc79a"/><circle cx="44" cy="40" r="22" fill="#2f8f5b"/></svg>');
const T = {
  sv: { title: "Monstera-sticklingar", role: "Din pif", feed: "Visa i flödet", ev1: "Erik är intresserad av din pif", t1: "tisdag 14:02", ev2: "Erik kommenterade ditt inlägg", t2: "tisdag 15:10",
        m1: "Hej! Vad roligt. Passar lördag förmiddag?", m2: "Lördag passar perfekt!", done: "Piffen är genomförd", t3: "lördag 11:20", rate: "Betygsätt Erik", hint: "Visas här tills du har lämnat ett betyg.", cta: "Betygsätt", input: "Piffen är genomförd — konversationen är avslutad." },
  en: { title: "Monstera cuttings", role: "Your pif", feed: "Show in feed", ev1: "Erik is interested in your pif", t1: "Tuesday 14:02", ev2: "Erik commented on your post", t2: "Tuesday 15:10",
        m1: "Hi! How lovely. Does Saturday morning work?", m2: "Saturday works perfectly!", done: "The pif is completed", t3: "Saturday 11:20", rate: "Rate Erik", hint: "Stays here until you've left a rating.", cta: "Rate", input: "The pif is completed — the conversation is closed." },
};
const html = (t) => `<!doctype html><html><head><meta charset="utf-8"><style>
*{box-sizing:border-box;margin:0}body{width:480px;font-family:-apple-system,BlinkMacSystemFont,"Inter","Helvetica Neue",sans-serif;color:#1f2937;background:transparent}
.bg{background:#e6f8f2;border-radius:16px;padding:22px}
.card{background:#fff;border-radius:14px;box-shadow:0 6px 24px rgba(0,80,60,.08);overflow:hidden}
.hd{display:flex;gap:12px;align-items:center;padding:14px 16px;border-bottom:1px solid #e6f2ee}
.hd img{width:44px;height:44px;border-radius:8px;object-fit:cover}
.t{font-weight:600;font-size:16px}.s{font-size:12.5px;color:#6b7280;margin-top:2px}.s b{color:#00b894;font-weight:500}
.pp{display:flex;gap:10px;align-items:center;padding:10px 16px;border-bottom:1px solid #e6f2ee;font-weight:500;font-size:14px}
.av{width:30px;height:30px;border-radius:50%;background:#ffd6e5;color:#9d2457;display:flex;align-items:center;justify-content:center;font-size:13px;font-weight:600}
.tl{padding:14px 16px 16px;display:flex;flex-direction:column;gap:8px}
.ev{align-self:center;text-align:center;font-size:12px;color:#6b7280;padding:4px 10px}.ev small{display:block;font-size:11px;color:#9ca3af;margin-top:1px}
.ev.new{background:#e0faf3;color:#111827;font-weight:500;border-radius:8px}
.b{max-width:76%;padding:8px 12px;border-radius:14px;font-size:13.5px;line-height:1.35}
.l{background:#f3f4f6;align-self:flex-start}.r{background:#00dab0;color:#04342c;align-self:flex-end}
.rc{margin-top:4px;border:1px solid #dcefe9;border-radius:10px;padding:10px 12px;display:flex;align-items:center;gap:10px}
.rc .x{flex:1}.rc .x div:first-child{font-weight:600;font-size:13.5px}.rc .x div:last-child{font-size:11.5px;color:#6b7280;margin-top:1px}
.btn{background:#00dab0;color:#04342c;font-weight:600;font-size:13px;border-radius:8px;padding:7px 12px;white-space:nowrap}
.in{border-top:1px solid #e6f2ee;background:#f7f9f9;padding:11px 16px;font-size:12.5px;color:#6b7280;text-align:center}
</style></head><body><div class="bg"><div class="card">
<div class="hd"><img src="${img}"><div><div class="t">${t.title}</div><div class="s">${t.role} · <b>${t.feed}</b></div></div></div>
<div class="pp"><div class="av">E</div>Erik</div>
<div class="tl">
<div class="ev">${t.ev1}<small>${t.t1}</small></div>
<div class="ev">${t.ev2}<small>${t.t2}</small></div>
<div class="b l">${t.m1}</div>
<div class="b r">${t.m2}</div>
<div class="ev new">${t.done}<small>${t.t3}</small></div>
<div class="rc"><div class="x"><div>${t.rate}</div><div>${t.hint}</div></div><div class="btn">★ ${t.cta}</div></div>
</div>
<div class="in">${t.input}</div>
</div></div></body></html>`;
module.exports = { slug: "inbox", html: (lang) => html(T[lang]) };
