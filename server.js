'use strict';
/*
 * Pi Network app server for the feasibility-study tool (Testnet/Staging first).
 * Node 18+ only: no external dependencies, so it deploys anywhere.
 *
 * Endpoints
 *   GET  /                       -> the study tool (HTML inlined in this file)
 *   GET  /api/config             -> public client config (network, sandbox, price)
 *   POST /api/me                 -> verify a Pi accessToken against Pi, return uid + username
 *   GET  /api/entitlement        -> does the signed-in uid own the full study?
 *   POST /api/payments/approve   -> server-side approve for a Pi payment
 *   POST /api/payments/complete  -> server-side complete; only this unlocks the study
 *   GET  /pi.js                  -> the Pi browser layer (inlined in this file)
 *   GET  /validation-key.txt     -> domain-ownership proof for the Pi Developer Portal
 *   GET  /healthz
 *
 * The Pi API key never leaves this process.
 *
 * Single-file build: the front end is embedded below as strings, so the deploy
 * is just this file plus package.json. Nothing is read from disk except the
 * JSON data store.
 */

const http = require('node:http');
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const path = require('node:path');

// ---------------------------------------------------------------- config
function intEnv(name, def) {
  const v = parseInt(process.env[name] || '', 10);
  return Number.isFinite(v) ? v : def;
}

const CFG = {
  port: intEnv('PORT', 8080),
  apiKey: process.env.PI_API_KEY || '',
  network: (process.env.PI_APP_NETWORK || 'staging').toLowerCase(), // staging | production
  pricePi: String(process.env.PRICE_PI || '3'),
  validationKey: process.env.VALIDATION_KEY || '',
  piBase: (process.env.PI_API_BASE || 'https://api.minepi.com').replace(/\/+$/, ''),
  dataDir: process.env.DATA_DIR || path.join(__dirname, 'data'),
  log: process.env.LOG_LEVEL === 'quiet' ? () => {} : console.log,
};

// Domain-ownership proof for the Pi Developer Portal, served at /validation-key.txt.
const PORTAL_VALIDATION_KEY = '06a992026b52c17c4412068db8e6cb4dd53b6649c7dee5d29e7554b2f2c2ec9198b2983f17d446181ed1dea7cfb552dab15917011529e433846cc0aa5fefcd06';

const DB_FILE = path.join(CFG.dataDir, 'db.json');
const isProd = CFG.network === 'production';

// ---------------------------------------------------------------- inlined client
// public/index.html and public/pi.js, embedded so the deploy is one file.
const INDEX_HTML = "<!doctype html>\n<html lang=\"ar\" dir=\"rtl\">\n<head>\n<meta charset=\"utf-8\">\n<meta name=\"viewport\" content=\"width=device-width, initial-scale=1, viewport-fit=cover\">\n<meta name=\"theme-color\" content=\"#1f3864\">\n<title>دراسة جدوى — أداة جاهزة لأي مشروع</title>\n<style>\n:root{\n  --ink:#0f2138; --muted:#5c6b7d; --brand:#1f3864; --accent:#2e75b6;\n  --line:#dbe3ec; --bg:#eef2f7; --card:#ffffff; --input:#fffdf3;\n  --good:#0f7b45; --goodbg:#e6f4ec; --bad:#b42318; --badbg:#fdecea;\n  --radius:14px; --shadow:0 1px 2px rgba(15,33,56,.06),0 6px 18px rgba(15,33,56,.05);\n}\n*{box-sizing:border-box}\nhtml{-webkit-text-size-adjust:100%}\nbody{margin:0;background:var(--bg);color:var(--ink);font-size:15px;line-height:1.65;\n  font-family:\"Segoe UI\",\"Noto Kufi Arabic\",Tahoma,Arial,sans-serif}\n.appbar{position:sticky;top:0;z-index:30;background:var(--brand);color:#fff;padding:10px 14px;\n  display:flex;align-items:center;gap:10px;flex-wrap:wrap;box-shadow:0 2px 10px rgba(0,0,0,.12)}\n.brand{font-weight:700;font-size:16px;line-height:1.25}\n.brand small{display:block;font-weight:400;font-size:11.5px;opacity:.82}\n.actions{margin-inline-start:auto;display:flex;gap:8px;flex-wrap:wrap}\nbutton{font:inherit;cursor:pointer;border-radius:10px;border:1px solid transparent;min-height:40px;padding:8px 12px;transition:background .15s}\n.btn{background:#fff;color:var(--brand);border-color:#cdd8e6;font-weight:600;font-size:13.5px}\n.btn:hover{background:#f1f5fa}\n.btn.primary{background:#ffd166;border-color:#e2b64a;color:#3a2a00}\n.btn.primary:hover{background:#ffc94d}\n.tabs{position:sticky;top:0;z-index:25;display:flex;gap:6px;padding:8px 12px;background:rgba(238,242,247,.97);\n  border-bottom:1px solid var(--line)}\n.tabs button{flex:1;background:#fff;border:1px solid var(--line);color:var(--muted);font-weight:700;font-size:14px}\n.tabs button.active{background:var(--brand);color:#fff;border-color:var(--brand)}\nmain{padding:12px;max-width:1420px;margin:0 auto}\n.pane{display:none}\n.pane.active{display:block}\n@media(min-width:1000px){\n  main{display:grid;grid-template-columns:minmax(380px,430px) minmax(0,1fr);gap:18px;align-items:start}\n  .pane{display:block!important}\n  .tabs{display:none}\n  #formPane{position:sticky;top:14px;max-height:calc(100vh - 28px);overflow:auto;padding-inline-end:4px}\n  .appbar{position:static}\n}\n.card{background:var(--card);border:1px solid var(--line);border-radius:var(--radius);box-shadow:var(--shadow);\n  margin-bottom:12px;overflow:hidden}\ndetails.card>summary{list-style:none;cursor:pointer;padding:14px;font-weight:700;display:flex;gap:10px;align-items:center;background:#f8fafc}\ndetails.card>summary::-webkit-details-marker{display:none}\ndetails.card[open]>summary{border-bottom:1px solid var(--line)}\ndetails.card>summary .n{width:26px;height:26px;border-radius:8px;background:var(--brand);color:#fff;\n  display:grid;place-items:center;font-size:12.5px;flex:none;font-weight:700}\ndetails.card>summary .sub{font-weight:400;font-size:11.5px;color:var(--muted);margin-inline-start:auto;text-align:left}\n.card .body{padding:14px}\n.card .body.tight{padding:10px 14px 14px}\n.field{margin-bottom:12px}\n.field:last-child{margin-bottom:0}\n.field>label{display:block;font-size:12.5px;color:var(--muted);margin-bottom:5px;font-weight:700}\ninput,textarea,select{width:100%;font:inherit;font-size:16px;padding:10px 12px;border:1px solid #cdd8e6;\n  border-radius:10px;background:var(--input);color:var(--ink);min-height:44px}\ntextarea{min-height:66px;resize:vertical;line-height:1.5}\ninput:focus,textarea:focus{outline:2px solid #9cc3ea;outline-offset:1px}\n.hint{font-size:11.5px;color:var(--muted);margin-top:4px;line-height:1.45}\n.grid2{display:grid;grid-template-columns:1fr 1fr;gap:10px}\n.grid3{display:grid;grid-template-columns:1fr 1fr 1fr;gap:8px}\n.err input,.err textarea{border-color:var(--bad);background:#fff6f5}\n.err .hint{color:var(--bad);font-weight:600}\n.readout{display:flex;justify-content:space-between;gap:8px;padding:7px 0;border-bottom:1px dashed var(--line);font-size:13.5px}\n.readout:last-child{border-bottom:0}\n.readout b{font-variant-numeric:tabular-nums}\n.banner{border-radius:12px;padding:10px 12px;font-size:13px;margin-bottom:12px;line-height:1.5}\n.banner.warn{background:#fff5e6;border:1px solid #f0c48a;color:#7a4300}\n.banner.bad{background:var(--badbg);border:1px solid #f3b6b1;color:#8f1d14}\n.banner.ok{background:var(--goodbg);border:1px solid #b6e0c9;color:#0b5c34}\n.item{border:1px dashed #cfd9e6;border-radius:12px;padding:10px;margin-bottom:8px;background:#fbfcfe}\n.item .nums{display:grid;grid-template-columns:1fr 1fr 1fr;gap:6px;margin-top:6px}\n.item .nums label{font-size:11px;color:var(--muted);font-weight:600;display:block;margin-bottom:3px}\n.item .del{float:left;background:#fff;border:1px solid #e3b4ae;color:var(--bad);min-height:32px;padding:2px 10px;font-size:12px;border-radius:8px}\n.addbtn{width:100%;background:#eef4fb;border:1px dashed #9cc3ea;color:var(--accent);font-weight:700;min-height:42px;font-size:13.5px}\n/* ---------- report ---------- */\n.doc{background:#fff;border:1px solid var(--line);border-radius:var(--radius);box-shadow:var(--shadow);overflow:hidden}\n.dochead{background:linear-gradient(135deg,#1f3864,#2e5a97);color:#fff;padding:22px 20px}\n.dochead h1{margin:0 0 4px;font-size:22px;line-height:1.35}\n.dochead .meta{font-size:12.5px;opacity:.9}\n.docbody{padding:16px}\n.sec{margin-bottom:18px}\n.sec h2{font-size:16px;margin:0 0 10px;color:var(--brand);border-inline-start:5px solid var(--accent);padding-inline-start:9px}\n.sec h3{font-size:13.5px;margin:14px 0 6px;color:var(--ink)}\n.kpi{display:grid;grid-template-columns:repeat(2,1fr);gap:8px;margin:10px 0}\n@media(min-width:520px){.kpi{grid-template-columns:repeat(4,1fr)}}\n.kpi .k{border:1px solid var(--line);border-radius:12px;padding:10px;background:#f9fbfd}\n.kpi .k .t{font-size:11.5px;color:var(--muted);font-weight:600}\n.kpi .k .v{font-size:17px;font-weight:700;font-variant-numeric:tabular-nums;margin-top:2px}\n.verdict{border-radius:12px;padding:14px;font-size:14px;line-height:1.7;border:1px solid}\n.verdict.good{background:var(--goodbg);border-color:#b6e0c9}\n.verdict.bad{background:var(--badbg);border-color:#f3b6b1}\n.verdict .tag{display:inline-block;font-weight:700;font-size:12px;padding:2px 10px;border-radius:99px;margin-bottom:6px}\n.verdict.good .tag{background:#0f7b45;color:#fff}\n.verdict.bad .tag{background:#b42318;color:#fff}\ntable{width:100%;border-collapse:collapse;font-size:13px;margin:6px 0 10px}\nth,td{padding:7px 8px;border-bottom:1px solid var(--line);text-align:right;vertical-align:middle}\nthead th{background:#eef4fb;color:var(--brand);font-size:12px;font-weight:700}\ntd.num,th.num{text-align:left;font-variant-numeric:tabular-nums;white-space:nowrap;direction:ltr}\ntr.total td{font-weight:700;background:#f6f8fb}\ntr.sub td{color:var(--muted)}\n.tblwrap{overflow-x:auto;-webkit-overflow-scrolling:touch}\n.note{font-size:12px;color:var(--muted);line-height:1.6}\n.pill{display:inline-block;font-size:11.5px;padding:2px 9px;border-radius:99px;background:#eef4fb;color:var(--brand);font-weight:700}\n.pill.bad{background:var(--badbg);color:var(--bad)}\n.pill.good{background:var(--goodbg);color:var(--good)}\nsvg.chart{width:100%;height:auto;display:block}\n\n@media(max-width:560px){\n  .dochead h1{font-size:19px}\n  .kpi .k .v{font-size:15.5px}\n  .tblwrap{overflow:visible}\n  .tblwrap table{display:block;width:100%;min-width:0;margin:8px 0 4px}\n  .tblwrap thead{display:none}\n  .tblwrap tbody{display:block}\n  .tblwrap tr{display:block;border:1px solid var(--line);border-radius:10px;margin:0 0 8px;padding:7px 12px;background:#fff}\n  .tblwrap tr.total{background:#f6f8fb;border-color:#cfdbe8}\n  .tblwrap tr.sub{background:#fbfcfd}\n  .tblwrap td,.tblwrap td.num{display:flex;justify-content:space-between;align-items:baseline;gap:12px;\n    border:0;border-bottom:1px dashed #eef1f5;padding:5px 0;text-align:right;white-space:normal;\n    direction:rtl;font-size:13px;font-variant-numeric:tabular-nums}\n  .tblwrap tr td:last-child{border-bottom:0}\n  .tblwrap td:before{content:attr(data-l);color:var(--muted);font-weight:600;font-size:12px;flex:0 0 auto}\n  .tblwrap td:first-child{display:block;font-weight:700;font-size:13px;border-bottom:1px solid var(--line);\n    padding:0 0 6px;margin-bottom:3px}\n  .tblwrap td:first-child:before{content:none}\n}\n.toast{position:fixed;inset-inline:0;bottom:18px;margin:auto;width:max-content;max-width:90vw;background:#0f2138;color:#fff;\n  padding:10px 16px;border-radius:99px;font-size:13px;opacity:0;pointer-events:none;transition:opacity .25s;z-index:60}\n.toast.show{opacity:1}\n@media print{\n  body{background:#fff;font-size:10.5pt}\n  .tblwrap{overflow:visible}\n  .tblwrap table{display:table;width:100%}\n  .tblwrap thead{display:table-header-group}\n  .tblwrap tbody{display:table-row-group}\n  .tblwrap tr{display:table-row;border:0;border-radius:0;padding:0;background:transparent!important}\n  .tblwrap td,.tblwrap td.num{display:table-cell;border-bottom:1px solid #dfe5ec;padding:4px 6px;font-size:9.5pt;white-space:nowrap}\n  .tblwrap td:first-child{display:table-cell;font-weight:400;font-size:9.5pt;border-bottom:1px solid #dfe5ec;padding:4px 6px;margin:0}\n  .tblwrap td:before{content:none}\n  .appbar,.tabs,#formPane,.toast,.noprint{display:none!important}\n  main{display:block;padding:0;max-width:none}\n  #reportPane{display:block!important}\n  .doc{border:0;box-shadow:none;border-radius:0}\n  .dochead{padding:0 0 10px;background:#fff!important;color:#0f2138!important;border-bottom:2px solid #1f3864}\n  .dochead h1{font-size:18pt}\n  .docbody{padding:0}\n  .sec{break-inside:auto}\n  table{font-size:9pt}\n  tr{break-inside:avoid}\n  .kpi .k,.verdict,.item{break-inside:avoid}\n  @page{size:A4;margin:12mm 10mm}\n}\n\n/* ================= Pi integration (added for the Pi app build) ================= */\n.pibar{position:relative;z-index:60;background:#0f2138;color:#fff;font-size:12.5px;line-height:1.35}\n.pibar-in{max-width:980px;margin:0 auto;padding:7px 12px;display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap}\n.pistate{display:flex;align-items:center;gap:7px;opacity:.95}\n.pistate .dot{width:8px;height:8px;border-radius:50%;background:#f0b429;flex:0 0 auto}\n.pistate.ok .dot{background:#22c55e}\n.pistate.bad .dot{background:#ef4444}\n.pistate.busy .dot{background:#38bdf8;animation:pulse 1s infinite}\n@keyframes pulse{0%,100%{opacity:.35}50%{opacity:1}}\n.piact{display:flex;align-items:center;gap:8px;flex-wrap:wrap}\n.piwho{opacity:.85;font-size:12px}\n.pibar .btn{background:#24466f;color:#fff;border-color:#33587f;padding:6px 12px;font-size:12.5px}\n.pibar .btn.primary{background:#2e75b6;border-color:#2e75b6}\n.pibar .btn[hidden]{display:none!important}\n.paywall .pwbox{border:1.5px dashed #b9c8da;border-radius:14px;padding:18px 16px;background:#f8fbff;text-align:center}\n.paywall .pwlock{font-size:26px;line-height:1}\n.paywall h3{margin:8px 0 6px;font-size:17px;color:#0f2138}\n.paywall .pwbox p{margin:0 0 10px;color:#42546a;font-size:13.5px}\n.paywall ul{list-style:none;padding:0;margin:0 auto 14px;max-width:430px;text-align:right;font-size:13.5px;color:#22364d}\n.paywall li{padding:5px 22px 5px 0;position:relative}\n.paywall li:before{content:\"✓\";position:absolute;right:0;color:#0f7b45;font-weight:700}\n.paywall .pwprice{font-size:14px;margin-bottom:12px;color:#0f2138}\n.paywall .pwprice b{font-size:18px}\n.paywall .pwnote{font-size:12px;color:#5c6b7d;margin-top:10px}\n@media print{.pibar{display:none!important}.paywall{display:none!important}}\n</style>\n</head>\n<body>\n<div class=\"pibar\" id=\"piBar\">\n  <div class=\"pibar-in\">\n    <div class=\"pistate\" id=\"piState\"><span class=\"dot\"></span><span id=\"piStateText\">جارٍ التحقق من Pi…</span></div>\n    <div class=\"piact\">\n      <span class=\"piwho\" id=\"piWho\"></span>\n      <button class=\"btn primary\" id=\"piSignIn\" type=\"button\" hidden>تسجيل الدخول بـ Pi</button>\n      <button class=\"btn primary\" id=\"piPay\" type=\"button\" hidden>افتح الدراسة الكاملة</button>\n    </div>\n  </div>\n</div>\n<header class=\"appbar\">\n  <div class=\"brand\">دراسة جدوى<small>أداة جاهزة لأي مشروع — بالعربي وبالجنيه المصري</small></div>\n  <div class=\"actions\">\n    <button class=\"btn\" id=\"btnSample\" type=\"button\">بيانات نموذج</button>\n    <button class=\"btn\" id=\"btnBlank\" type=\"button\">ابدأ من الصفر</button>\n    <button class=\"btn primary\" id=\"btnPrint\" type=\"button\">طباعة / PDF</button>\n  </div>\n</header>\n\n<nav class=\"tabs\">\n  <button type=\"button\" id=\"tabForm\" class=\"active\">المدخلات</button>\n  <button type=\"button\" id=\"tabReport\">الدراسة</button>\n</nav>\n\n<main>\n<section class=\"pane active\" id=\"formPane\">\n  <div id=\"banner\"></div>\n\n  <details class=\"card\" open>\n    <summary><span class=\"n\">١</span> بيانات المشروع <span class=\"sub\">الاسم والقطاع والمكان</span></summary>\n    <div class=\"body\">\n      <div class=\"field\"><label for=\"f_name\">اسم المشروع</label>\n        <input id=\"f_name\" type=\"text\" placeholder=\"مثال: مشروع تعبئة وتغليف البهارات\"></div>\n      <div class=\"grid2\">\n        <div class=\"field\"><label for=\"f_sector\">القطاع</label>\n          <input id=\"f_sector\" type=\"text\" placeholder=\"صناعات غذائية، خدمات، تجارة…\"></div>\n        <div class=\"field\"><label for=\"f_location\">الموقع</label>\n          <input id=\"f_location\" type=\"text\" placeholder=\"المحافظة أو المنطقة\"></div>\n      </div>\n    </div>\n  </details>\n\n  <details class=\"card\">\n    <summary><span class=\"n\">٢</span> الاستثمار والتمويل <span class=\"sub\">كام محتاج ومن فين</span></summary>\n    <div class=\"body\">\n      <div class=\"grid2\">\n        <div class=\"field\"><label for=\"f_preop\">مصروفات ما قبل التشغيل</label>\n          <input id=\"f_preop\" type=\"number\" inputmode=\"decimal\" min=\"0\" step=\"1000\">\n          <div class=\"hint\">تأسيس وتراخيص ودراسات</div></div>\n        <div class=\"field\"><label for=\"f_wc\">رأس المال العامل</label>\n          <input id=\"f_wc\" type=\"number\" inputmode=\"decimal\" min=\"0\" step=\"1000\">\n          <div class=\"hint\">مخزون وسيولة أول 3 شهور</div></div>\n      </div>\n      <div class=\"grid3\">\n        <div class=\"field\"><label for=\"f_eq\">التمويل الذاتي %</label>\n          <input id=\"f_eq\" type=\"number\" inputmode=\"decimal\" min=\"0\" max=\"100\" step=\"5\"></div>\n        <div class=\"field\"><label for=\"f_rate\">فائدة القرض %</label>\n          <input id=\"f_rate\" type=\"number\" inputmode=\"decimal\" min=\"0\" max=\"100\" step=\"0.5\"></div>\n        <div class=\"field\"><label for=\"f_tenor\">مدة القرض (سنة)</label>\n          <input id=\"f_tenor\" type=\"number\" inputmode=\"numeric\" min=\"0\" max=\"30\" step=\"1\"></div>\n      </div>\n      <div class=\"field\"><label for=\"f_grace\">فترة السماح (سنة)</label>\n        <input id=\"f_grace\" type=\"number\" inputmode=\"numeric\" min=\"0\" max=\"30\" step=\"1\">\n        <div class=\"hint\">سنوات تدفع فيها فايدة بس بدون سداد أصل</div></div>\n      <div class=\"readout\"><span>إجمالي الأصول الثابتة</span><b id=\"roFA\">—</b></div>\n      <div class=\"readout\"><span>إجمالي الاستثمار</span><b id=\"roInv\">—</b></div>\n      <div class=\"readout\"><span>التمويل الذاتي</span><b id=\"roEquity\">—</b></div>\n      <div class=\"readout\"><span>مبلغ القرض</span><b id=\"roLoan\">—</b></div>\n    </div>\n  </details>\n\n  <details class=\"card\">\n    <summary><span class=\"n\">٣</span> الطاقة والإيرادات <span class=\"sub\">بتنتج كام وبتبيع بكام</span></summary>\n    <div class=\"body\">\n      <div class=\"grid2\">\n        <div class=\"field\"><label for=\"f_cap\">الطاقة القصوى (طن/سنة)</label>\n          <input id=\"f_cap\" type=\"number\" inputmode=\"decimal\" min=\"0\" step=\"1\"></div>\n        <div class=\"field\"><label for=\"f_util1\">استغلال السنة الأولى %</label>\n          <input id=\"f_util1\" type=\"number\" inputmode=\"decimal\" min=\"0\" max=\"100\" step=\"5\"></div>\n      </div>\n      <div class=\"grid2\">\n        <div class=\"field\"><label for=\"f_utilg\">نمو الاستغلال سنوياً %</label>\n          <input id=\"f_utilg\" type=\"number\" inputmode=\"decimal\" min=\"0\" max=\"100\" step=\"1\"></div>\n        <div class=\"field\"><label for=\"f_priceg\">نمو سعر البيع سنوياً %</label>\n          <input id=\"f_priceg\" type=\"number\" inputmode=\"decimal\" min=\"0\" max=\"100\" step=\"1\"></div>\n      </div>\n      <div class=\"field\"><label for=\"f_price1\">سعر البيع للطن — السنة الأولى</label>\n        <input id=\"f_price1\" type=\"number\" inputmode=\"decimal\" min=\"0\" step=\"1000\"></div>\n      <div class=\"grid2\">\n        <div class=\"field\"><label for=\"f_vc1\">التكلفة المتغيرة للطن</label>\n          <input id=\"f_vc1\" type=\"number\" inputmode=\"decimal\" min=\"0\" step=\"500\"></div>\n        <div class=\"field\"><label for=\"f_vcg\">نمو التكلفة المتغيرة %</label>\n          <input id=\"f_vcg\" type=\"number\" inputmode=\"decimal\" min=\"0\" max=\"100\" step=\"1\"></div>\n      </div>\n      <div class=\"hint\">الوحدات كلها بالطن. لو مشروعك بالوحدة أو الكيلو، استخدم نفس الوحدة في كل الأرقام.</div>\n    </div>\n  </details>\n\n  <details class=\"card\">\n    <summary><span class=\"n\">٤</span> التكاليف الثابتة <span class=\"sub\">إيجار ورواتب ومصاريف</span></summary>\n    <div class=\"body\">\n      <div class=\"grid2\">\n        <div class=\"field\"><label for=\"f_rent\">الإيجار السنوي</label>\n          <input id=\"f_rent\" type=\"number\" inputmode=\"decimal\" min=\"0\" step=\"1000\"></div>\n        <div class=\"field\"><label for=\"f_util\">المرافق (كهرباء ومياه)</label>\n          <input id=\"f_util\" type=\"number\" inputmode=\"decimal\" min=\"0\" step=\"1000\"></div>\n      </div>\n      <div class=\"grid2\">\n        <div class=\"field\"><label for=\"f_mkt\">تسويق وبيع</label>\n          <input id=\"f_mkt\" type=\"number\" inputmode=\"decimal\" min=\"0\" step=\"1000\"></div>\n        <div class=\"field\"><label for=\"f_other\">مصاريف إدارية أخرى</label>\n          <input id=\"f_other\" type=\"number\" inputmode=\"decimal\" min=\"0\" step=\"1000\"></div>\n      </div>\n      <div class=\"field\"><label for=\"f_fixedg\">نمو التكاليف الثابتة سنوياً %</label>\n        <input id=\"f_fixedg\" type=\"number\" inputmode=\"decimal\" min=\"0\" max=\"100\" step=\"1\"></div>\n      <div class=\"readout\"><span>الرواتب سنوياً (من جدول العمالة)</span><b id=\"roSal\">—</b></div>\n      <div class=\"readout\"><span>إجمالي التكاليف الثابتة</span><b id=\"roFixed\">—</b></div>\n    </div>\n  </details>\n\n  <details class=\"card\">\n    <summary><span class=\"n\">٥</span> الأصول والمعدات <span class=\"sub\">كل أصل بتكلفته وعمره</span></summary>\n    <div class=\"body tight\">\n      <div id=\"assetsBody\"></div>\n      <button class=\"addbtn\" id=\"addAsset\" type=\"button\">+ أصل جديد</button>\n      <div class=\"readout\"><span>إجمالي الأصول الثابتة</span><b id=\"roFAb\">—</b></div>\n    </div>\n  </details>\n\n  <details class=\"card\">\n    <summary><span class=\"n\">٦</span> العمالة <span class=\"sub\">الوظائف والرواتب</span></summary>\n    <div class=\"body tight\">\n      <div id=\"jobsBody\"></div>\n      <button class=\"addbtn\" id=\"addJob\" type=\"button\">+ وظيفة جديدة</button>\n      <div class=\"readout\"><span>إجمالي الرواتب شهرياً</span><b id=\"roSalM\">—</b></div>\n      <div class=\"readout\"><span>إجمالي الرواتب سنوياً</span><b id=\"roSalY\">—</b></div>\n    </div>\n  </details>\n\n  <details class=\"card\">\n    <summary><span class=\"n\">٧</span> مكونات التكلفة للوحدة <span class=\"sub\">مراجعة سريعة للتكلفة</span></summary>\n    <div class=\"body tight\">\n      <div id=\"bomBody\"></div>\n      <button class=\"addbtn\" id=\"addBom\" type=\"button\">+ بند جديد</button>\n      <div class=\"readout\"><span>التكلفة التقديرية للطن</span><b id=\"roBom\">—</b></div>\n      <div class=\"readout\"><span>الفرق عن التكلفة المدخلة</span><b id=\"roBomDiff\">—</b></div>\n      <div class=\"hint\">المعادلة مش بتستخدم الرقم ده في الحسابات، بس بتقارنه بالتكلفة اللي كتبتها فوق.</div>\n    </div>\n  </details>\n\n  <details class=\"card\">\n    <summary><span class=\"n\">٨</span> دراسة السوق <span class=\"sub\">حجم السوق والمنافسين</span></summary>\n    <div class=\"body tight\">\n      <div class=\"grid2\">\n        <div class=\"field\"><label for=\"f_msize\">حجم السوق (جنيه/سنة)</label>\n          <input id=\"f_msize\" type=\"number\" inputmode=\"decimal\" min=\"0\" step=\"1000000\"></div>\n        <div class=\"field\"><label for=\"f_mgrowth\">نمو السوق %</label>\n          <input id=\"f_mgrowth\" type=\"number\" inputmode=\"decimal\" min=\"0\" max=\"100\" step=\"1\"></div>\n      </div>\n      <div class=\"field\"><label for=\"f_segment\">الشريحة المستهدفة</label>\n        <textarea id=\"f_segment\" placeholder=\"مين العميل اللي هتخدمه؟\"></textarea></div>\n      <div class=\"field\"><label for=\"f_channels\">قنوات التوزيع</label>\n        <textarea id=\"f_channels\" placeholder=\"بتوصل للمشتري إزاي؟\"></textarea></div>\n      <div class=\"field\"><label for=\"f_edge\">الميزة التنافسية</label>\n        <textarea id=\"f_edge\" placeholder=\"ليه العميل يختارك؟\"></textarea></div>\n      <h3 style=\"font-size:13px;margin:14px 0 6px\">المنافسون</h3>\n      <div id=\"compBody\"></div>\n      <button class=\"addbtn\" id=\"addComp\" type=\"button\">+ منافس جديد</button>\n      <div class=\"readout\"><span>متوسط سعر المنافسين</span><b id=\"roCompAvg\">—</b></div>\n      <div class=\"readout\"><span>سعرنا مقارنة بالسوق</span><b id=\"roPriceDiff\">—</b></div>\n      <h3 style=\"font-size:13px;margin:14px 0 6px\">المخاطر</h3>\n      <div class=\"field\"><label for=\"f_risk1\">خطر الطلب</label><input id=\"f_risk1\" type=\"text\"></div>\n      <div class=\"field\"><label for=\"f_risk2\">خطر المنافسة</label><input id=\"f_risk2\" type=\"text\"></div>\n      <div class=\"field\"><label for=\"f_risk3\">خطر التوريد</label><input id=\"f_risk3\" type=\"text\"></div>\n    </div>\n  </details>\n\n  <details class=\"card\">\n    <summary><span class=\"n\">٩</span> إعدادات التحليل <span class=\"sub\">ضريبة وخصم وظروف تشغيل</span></summary>\n    <div class=\"body\">\n      <div class=\"grid2\">\n        <div class=\"field\"><label for=\"f_tax\">معدل الضريبة %</label>\n          <input id=\"f_tax\" type=\"number\" inputmode=\"decimal\" min=\"0\" max=\"60\" step=\"0.5\">\n          <div class=\"hint\">22.5% في مصر</div></div>\n        <div class=\"field\"><label for=\"f_disc\">معدل الخصم %</label>\n          <input id=\"f_disc\" type=\"number\" inputmode=\"decimal\" min=\"0\" max=\"100\" step=\"0.5\">\n          <div class=\"hint\">تكلفة رأس المال أو العائد البديل</div></div>\n      </div>\n      <div class=\"grid2\">\n        <div class=\"field\"><label for=\"f_shifts\">عدد الورديات</label>\n          <input id=\"f_shifts\" type=\"number\" inputmode=\"numeric\" min=\"1\" max=\"3\" step=\"1\"></div>\n        <div class=\"field\"><label for=\"f_hours\">ساعات العمل اليومية</label>\n          <input id=\"f_hours\" type=\"number\" inputmode=\"decimal\" min=\"1\" max=\"24\" step=\"1\"></div>\n      </div>\n    </div>\n  </details>\n  <p class=\"note\">الأرقام كلها بالجنيه المصري وبأسعار جارية. الملف بيحفظ شغلك تلقائياً على الجهاز، وبيشتغل بدون إنترنت.</p>\n</section>\n\n<section class=\"pane\" id=\"reportPane\">\n  <div class=\"doc\" id=\"doc\">\n    <div class=\"dochead\">\n      <h1 id=\"docName\">دراسة جدوى</h1>\n      <div class=\"meta\" id=\"docMeta\"></div>\n    </div>\n    <div class=\"docbody\" id=\"docBody\"></div>\n  </div>\n</section>\n</main>\n<div class=\"toast\" id=\"toast\"></div>\n<script>\n\"use strict\";\n/* ---------- helpers ---------- */\nconst $ = id => document.getElementById(id);\nconst NF = new Intl.NumberFormat('en-US',{maximumFractionDigits:0});\nconst NF2 = new Intl.NumberFormat('en-US',{minimumFractionDigits:2,maximumFractionDigits:2});\nconst isNum = v => typeof v === 'number' && isFinite(v);\nconst fmt  = v => isNum(v) ? NF.format(Math.round(v)) : '—';\nconst fmt2 = v => isNum(v) ? NF2.format(v) : '—';\nconst pct  = (v,d) => isNum(v) ? (v*100).toFixed(d===undefined?1:d)+'%' : '—';\nconst clamp = (v,a,b) => Math.min(b,Math.max(a,v));\nconst sum = a => a.reduce((x,y)=>x+y,0);\nconst num = v => { const n = typeof v==='number' ? v : parseFloat(String(v==null?'':v).replace(/[,\\u066C\\s]/g,'')); return isFinite(n)? n : 0; };\nconst esc = s => String(s==null?'':s).replace(/[&<>\"]/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','\"':'&quot;'}[c]));\nconst todayAr = () => new Date().toLocaleDateString('ar-EG',{year:'numeric',month:'long',day:'numeric'});\n\n/* ---------- sample ---------- */\nconst SAMPLE = {\n  name:'مشروع تعبئة وتغليف البهارات والتوابل', sector:'الصناعات الغذائية',\n  location:'العاشر من رمضان — محافظة الشرقية',\n  preop:150000, wc:400000, eq:50, rate:21, tenor:5, grace:1,\n  cap:48, util1:65, utilg:8, price1:102000, priceg:8, vc1:48000, vcg:7,\n  rent:96000, util:48000, mkt:36000, other:30000, fixedg:10,\n  tax:22.5, disc:22, shifts:1, hours:8,\n  assets:[\n    {name:'خط تحميص وطحن',qty:1,price:450000,life:10},\n    {name:'ماكينة تعبئة وتغليف أوتوماتيك',qty:2,price:280000,life:10},\n    {name:'معدات معمل جودة',qty:1,price:120000,life:8},\n    {name:'تجهيزات وفرش المصنع',qty:1,price:250000,life:5},\n    {name:'سيارة نقل',qty:1,price:400000,life:5},\n    {name:'أنظمة وبرامج ومحاسبة',qty:1,price:60000,life:3},\n    {name:'أدوات ومعدات صغيرة',qty:1,price:40000,life:4}\n  ],\n  jobs:[\n    {name:'مدير مصنع',count:1,salary:12000},\n    {name:'مشرف إنتاج',count:1,salary:8000},\n    {name:'عمال تعبئة وتغليف',count:4,salary:4500},\n    {name:'عامل مخزن',count:1,salary:5000},\n    {name:'محاسب',count:1,salary:6000},\n    {name:'مندوب بيع وتوزيع',count:1,salary:5500}\n  ],\n  bom:[\n    {name:'مواد خام (بهارات وتوابل) — كجم',qty:600,price:65},\n    {name:'عبوات وتغليف — وحدة',qty:400,price:12},\n    {name:'كهرباء ووقود — ك.و.س',qty:350,price:4.5},\n    {name:'نقل وتوزيع — رحلة',qty:1,price:2625}\n  ],\n  msize:900000000, mgrowth:12,\n  segment:'الأسر متوسطة الدخل + محلات البقالة والمطاعم الصغيرة في الشرقية والقاهرة',\n  channels:'توزيع مباشر على السوبر ماركت + جملة + بيع أونلاين',\n  edge:'تعبئة صغيرة الحجم بجودة ثابتة وسعر أقل 3-5% من متوسط السوق',\n  risks:['تقلب أسعار التوابل عالمياً — نقلل المخزون ونشتري بعقود قصيرة',\n         'منافسون غير رسميين بأسعار أقل — نعتمد على الجودة والتعبئة',\n         'موردان بديلان لكل خامة أساسية'],\n  comps:[\n    {name:'الشركة الوطنية للبهارات',price:112000,share:18,note:'علامة قديمة، توزيع قوي'},\n    {name:'الأسرة للتعبئة',price:105000,share:12,note:'أسعار أقل، جودة متقلبة'},\n    {name:'جودة فودز',price:118000,share:9,note:'تركيز على المطاعم'},\n    {name:'مصنع الدلتا',price:99000,share:15,note:'منتج سائب غير معبأ'},\n    {name:'منتجات صغيرة غير مسجلة',price:96000,share:20,note:'سوق غير رسمي'}\n  ]\n};\nconst BLANK = {\n  name:'', sector:'', location:'', preop:0, wc:0, eq:50, rate:21, tenor:5, grace:1,\n  cap:0, util1:65, utilg:5, price1:0, priceg:8, vc1:0, vcg:7,\n  rent:0, util:0, mkt:0, other:0, fixedg:10, tax:22.5, disc:22, shifts:1, hours:8,\n  assets:[{name:'',qty:1,price:0,life:10}],\n  jobs:[{name:'',count:1,salary:0}],\n  bom:[{name:'',qty:1,price:0}],\n  msize:0, mgrowth:10, segment:'', channels:'', edge:'', risks:['','',''],\n  comps:[{name:'',price:0,share:0,note:''}]\n};\nconst clone = o => JSON.parse(JSON.stringify(o));\nlet S = clone(SAMPLE);\n\n/* ---------- compute ---------- */\nfunction compute(s){\n  const tax = clamp(num(s.tax),0,100)/100;\n  const disc = Math.max(-0.9, num(s.disc)/100);\n  const assets = (s.assets||[]).map(a=>({name:a.name||'',qty:num(a.qty),price:num(a.price),life:num(a.life),cost:num(a.qty)*num(a.price)}));\n  const fixedAssets = sum(assets.map(a=>a.cost));\n  const invTotal = fixedAssets + num(s.preop) + num(s.wc);\n  const equity = invTotal * clamp(num(s.eq),0,100)/100;\n  const loan = invTotal - equity;\n  const jobs = (s.jobs||[]).map(j=>({name:j.name||'',count:num(j.count),salary:num(j.salary)}));\n  const salMonth = sum(jobs.map(j=>j.count*j.salary));\n  const salaries = salMonth*12;\n  const fixed1 = num(s.rent)+salaries+num(s.util)+num(s.mkt)+num(s.other);\n  const bom = (s.bom||[]).map(b=>({name:b.name||'',qty:num(b.qty),price:num(b.price),cost:num(b.qty)*num(b.price)}));\n  const bomCost = sum(bom.map(b=>b.cost));\n  const cap = num(s.cap);\n  const years = [];\n  let util=0, price=0, vcu=0, fixed=0;\n  for(let t=0;t<5;t++){\n    util  = t===0 ? clamp(num(s.util1),0,100)/100 : Math.min(0.95, util*(1+num(s.utilg)/100));\n    price = t===0 ? num(s.price1) : price*(1+num(s.priceg)/100);\n    vcu   = t===0 ? num(s.vc1) : vcu*(1+num(s.vcg)/100);\n    fixed = t===0 ? fixed1 : fixed*(1+num(s.fixedg)/100);\n    const qty = cap*util, rev = qty*price, vct = qty*vcu, gross = rev-vct;\n    const dep = sum(assets.map(a=> (a.life>0 && (t+1)<=a.life) ? a.cost/a.life : 0));\n    years.push({util,qty,price,vcu,rev,vct,gross,fixed,dep});\n  }\n  const rate = Math.max(0,num(s.rate))/100;\n  const tenor = Math.max(0,num(s.tenor)), grace = Math.max(0,num(s.grace));\n  const repayYears = Math.max(1, tenor-grace);\n  const principalPerYear = tenor>grace ? loan/repayYears : 0;\n  const loanRows=[]; let opening = loan;\n  for(let t=0;t<5;t++){\n    const interest = opening*rate;\n    const principal = (t+1<=grace) ? 0 : principalPerYear;\n    const closing = opening - principal;\n    loanRows.push({opening,interest,principal,ds:interest+principal,closing});\n    opening = closing;\n  }\n  years.forEach((y,t)=>{\n    y.ebitda = y.gross - y.fixed;\n    y.ebit = y.ebitda - y.dep;\n    y.interest = loanRows[t].interest;\n    y.ebt = y.ebit - y.interest;\n    y.taxPaid = Math.max(0, y.ebt*tax);\n    y.ni = y.ebt - y.taxPaid;\n    y.gm = y.rev ? y.gross/y.rev : 0;\n    y.nm = y.rev ? y.ni/y.rev : 0;\n    y.dscr = loanRows[t].ds>0 ? (y.ebitda - Math.max(0,y.ebit*tax))/loanRows[t].ds : null;\n  });\n  const flows = [-invTotal];\n  years.forEach((y,t)=>{ flows.push(y.ebitda - Math.max(0,y.ebit*tax) + (t===4 ? num(s.wc) : 0)); });\n  const cums=[]; let c=0; flows.forEach(f=>{c+=f;cums.push(c);});\n  const df = flows.map((_,t)=>1/Math.pow(1+disc,t));\n  const pv = flows.map((f,t)=>f*df[t]);\n  const pvc=[]; let pc=0; pv.forEach(v=>{pc+=v;pvc.push(pc);});\n  const valid = invTotal>0 && years.some(y=>y.rev>0);\n  const npv = valid ? sum(pv) : null;\n  const irrV = valid ? irrOf(flows) : null;\n  const fcfe = [-equity, ...years.map((y,t)=> y.ni + y.dep - loanRows[t].principal)];\n  const enpv = valid ? fcfe.reduce((a,f,t)=>a+f/Math.pow(1+disc,t),0) : null;\n  const eirr = valid ? irrOf(fcfe) : null;\n  const bepUnits = (num(s.price1)-num(s.vc1))>0 ? (fixed1+years[0].dep)/(num(s.price1)-num(s.vc1)) : null;\n  const dsVals = years.map(y=>y.dscr).filter(v=>v!==null);\n  const comps = (s.comps||[]).filter(c=>num(c.price)>0);\n  const compAvg = comps.length ? sum(comps.map(c=>num(c.price)))/comps.length : null;\n  const sens = [];\n  [['p','سعر البيع'],['c','التكلفة المتغيرة'],['v','حجم المبيعات']].forEach(function(pair){\n    const k=pair[0], nm=pair[1];\n    [-0.2,-0.1,0,0.1,0.2].forEach(ch=>{\n      const pm = k==='p'?1+ch:1, cm = k==='c'?1+ch:1, vm = k==='v'?1+ch:1;\n      const fl = [-invTotal];\n      years.forEach((y,t)=>{\n        const rev = y.rev*pm*vm, vct = y.vct*cm*vm, eb = rev-vct-y.fixed, ebit = eb-y.dep;\n        fl.push(eb - Math.max(0,ebit*tax) + (t===4 ? num(s.wc):0));\n      });\n      sens.push({key:k,name:nm,ch:ch,npv:fl.reduce((a,f,t)=>a+f/Math.pow(1+disc,t),0),irr:irrOf(fl)});\n    });\n  });\n  const byFactor = ['p','c','v'].map(k=>{\n    const rows = sens.filter(r=>r.key===k).map(r=>r.npv);\n    return {key:k, name:sens.filter(r=>r.key===k)[0].name, min:Math.min.apply(null,rows), max:Math.max.apply(null,rows), range:Math.max.apply(null,rows)-Math.min.apply(null,rows)};\n  });\n  return {tax,disc,assets,fixedAssets,invTotal,equity,loan,jobs,salMonth,salaries,fixed1,bom,bomCost,cap,\n    years,loanRows,flows,cums,df,pv,pvc,npv,irr:irrV,fcfe,enpv,eirr,\n    pb:payback(flows),pbd:payback(pv),bepUnits,\n    bepRev: bepUnits!==null ? bepUnits*num(s.price1) : null,\n    bepPct: (bepUnits!==null && cap>0) ? bepUnits/cap : null,\n    safety: (bepUnits!==null && years[0].qty>0) ? 1-bepUnits/years[0].qty : null,\n    roi: invTotal>0 ? sum(years.map(y=>y.ni))/5/invTotal : null,\n    nmAvg: sum(years.map(y=>y.nm))/5,\n    dscrMin: dsVals.length ? Math.min.apply(null,dsVals) : null,\n    dscrAvg: dsVals.length ? sum(dsVals)/dsVals.length : null,\n    compAvg, priceDiff: compAvg ? num(s.price1)/compAvg-1 : null,\n    share: num(s.msize)>0 ? years[0].rev/num(s.msize) : null,\n    sens, byFactor, price1:num(s.price1), vc1:num(s.vc1), msize:num(s.msize)};\n}\nfunction irrOf(flows){\n  if(!flows.some(v=>v>0) || !flows.some(v=>v<0)) return null;\n  const f = r => flows.reduce((a,v,i)=>a+v/Math.pow(1+r,i),0);\n  let lo=-0.95, hi=1, flo=f(lo), fhi=f(hi);\n  if(!isFinite(flo)||!isFinite(fhi)) return null;\n  if(flo*fhi>0){ hi=10; fhi=f(hi); if(!isFinite(fhi)||flo*fhi>0) return null; }\n  for(let i=0;i<200;i++){\n    const mid=(lo+hi)/2, fm=f(mid);\n    if(!isFinite(fm)) return null;\n    if(fm===0) return mid;\n    if(flo*fm<0){ hi=mid; } else { lo=mid; flo=fm; }\n  }\n  return (lo+hi)/2;\n}\nfunction payback(flows){\n  let c=0; const cs=[]; flows.forEach(f=>{c+=f;cs.push(c);});\n  for(let i=1;i<cs.length;i++){ if(cs[i]>=0){ if(!(flows[i]>0)) return null; return (i-1) + (-cs[i-1])/flows[i]; } }\n  return null;\n}\n\n/* ---------- form binding ---------- */\nconst FIELDS = {\n  f_name:['name','text'], f_sector:['sector','text'], f_location:['location','text'],\n  f_preop:['preop','num'], f_wc:['wc','num'], f_eq:['eq','num'], f_rate:['rate','num'],\n  f_tenor:['tenor','num'], f_grace:['grace','num'],\n  f_cap:['cap','num'], f_util1:['util1','num'], f_utilg:['utilg','num'],\n  f_price1:['price1','num'], f_priceg:['priceg','num'], f_vc1:['vc1','num'], f_vcg:['vcg','num'],\n  f_rent:['rent','num'], f_util:['util','num'], f_mkt:['mkt','num'], f_other:['other','num'],\n  f_fixedg:['fixedg','num'], f_msize:['msize','num'], f_mgrowth:['mgrowth','num'],\n  f_segment:['segment','text'], f_channels:['channels','text'], f_edge:['edge','text'],\n  f_risk1:['risk0','text'], f_risk2:['risk1','text'], f_risk3:['risk2','text'],\n  f_tax:['tax','num'], f_disc:['disc','num'], f_shifts:['shifts','num'], f_hours:['hours','num']\n};\nconst BLANKROW = {\n  assets:()=>({name:'',qty:1,price:0,life:10}),\n  jobs:()=>({name:'',count:1,salary:0}),\n  bom:()=>({name:'',qty:1,price:0}),\n  comps:()=>({name:'',price:0,share:0,note:''})\n};\nfunction rowHTML(arr,i,d){\n  if(arr==='assets') return `<div class=\"item\" data-arr=\"assets\" data-i=\"${i}\">\n    <div style=\"display:flex;gap:8px;align-items:center\"><input data-k=\"name\" type=\"text\" placeholder=\"اسم الأصل\" value=\"${esc(d.name)}\" style=\"flex:1\"><button class=\"del\" type=\"button\" data-del=\"1\">حذف</button></div>\n    <div class=\"nums\">\n      <div><label>العدد</label><input data-k=\"qty\" type=\"number\" inputmode=\"decimal\" min=\"0\" value=\"${d.qty}\"></div>\n      <div><label>سعر الوحدة</label><input data-k=\"price\" type=\"number\" inputmode=\"decimal\" min=\"0\" value=\"${d.price}\"></div>\n      <div><label>العمر (سنة)</label><input data-k=\"life\" type=\"number\" inputmode=\"decimal\" min=\"0\" value=\"${d.life}\"></div>\n    </div></div>`;\n  if(arr==='jobs') return `<div class=\"item\" data-arr=\"jobs\" data-i=\"${i}\">\n    <div style=\"display:flex;gap:8px;align-items:center\"><input data-k=\"name\" type=\"text\" placeholder=\"اسم الوظيفة\" value=\"${esc(d.name)}\" style=\"flex:1\"><button class=\"del\" type=\"button\" data-del=\"1\">حذف</button></div>\n    <div class=\"nums\" style=\"grid-template-columns:1fr 1fr\">\n      <div><label>العدد</label><input data-k=\"count\" type=\"number\" inputmode=\"decimal\" min=\"0\" value=\"${d.count}\"></div>\n      <div><label>الراتب الشهري</label><input data-k=\"salary\" type=\"number\" inputmode=\"decimal\" min=\"0\" value=\"${d.salary}\"></div>\n    </div></div>`;\n  if(arr==='bom') return `<div class=\"item\" data-arr=\"bom\" data-i=\"${i}\">\n    <div style=\"display:flex;gap:8px;align-items:center\"><input data-k=\"name\" type=\"text\" placeholder=\"اسم البند\" value=\"${esc(d.name)}\" style=\"flex:1\"><button class=\"del\" type=\"button\" data-del=\"1\">حذف</button></div>\n    <div class=\"nums\" style=\"grid-template-columns:1fr 1fr\">\n      <div><label>الكمية للوحدة</label><input data-k=\"qty\" type=\"number\" inputmode=\"decimal\" min=\"0\" value=\"${d.qty}\"></div>\n      <div><label>سعر الوحدة</label><input data-k=\"price\" type=\"number\" inputmode=\"decimal\" min=\"0\" value=\"${d.price}\"></div>\n    </div></div>`;\n  return `<div class=\"item\" data-arr=\"comps\" data-i=\"${i}\">\n    <div style=\"display:flex;gap:8px;align-items:center\"><input data-k=\"name\" type=\"text\" placeholder=\"اسم المنافس\" value=\"${esc(d.name)}\" style=\"flex:1\"><button class=\"del\" type=\"button\" data-del=\"1\">حذف</button></div>\n    <div class=\"nums\">\n      <div><label>سعر الطن</label><input data-k=\"price\" type=\"number\" inputmode=\"decimal\" min=\"0\" value=\"${d.price}\"></div>\n      <div><label>الحصة %</label><input data-k=\"share\" type=\"number\" inputmode=\"decimal\" min=\"0\" max=\"100\" value=\"${d.share}\"></div>\n      <div><label>ملاحظة</label><input data-k=\"note\" type=\"text\" value=\"${esc(d.note)}\"></div>\n    </div></div>`;\n}\nfunction renderRows(){\n  $('assetsBody').innerHTML = S.assets.map((d,i)=>rowHTML('assets',i,d)).join('');\n  $('jobsBody').innerHTML   = S.jobs.map((d,i)=>rowHTML('jobs',i,d)).join('');\n  $('bomBody').innerHTML    = S.bom.map((d,i)=>rowHTML('bom',i,d)).join('');\n  $('compBody').innerHTML   = S.comps.map((d,i)=>rowHTML('comps',i,d)).join('');\n}\nfunction fillForm(){\n  Object.keys(FIELDS).forEach(function(id){\n    const el=$(id); if(!el) return;\n    const k=FIELDS[id][0];\n    let v;\n    if(k==='risk0') v=S.risks[0]; else if(k==='risk1') v=S.risks[1]; else if(k==='risk2') v=S.risks[2];\n    else v=S[k];\n    el.value = (v===undefined||v===null)?'':v;\n  });\n  renderRows();\n}\nfunction readField(id,el){\n  const f=FIELDS[id]; if(!f) return;\n  const k=f[0], type=f[1], v = type==='num' ? num(el.value) : el.value;\n  if(k==='risk0') S.risks[0]=v; else if(k==='risk1') S.risks[1]=v; else if(k==='risk2') S.risks[2]=v;\n  else S[k]=v;\n}\n/* ---------- validation ---------- */\nfunction validate(s){\n  const out=[];\n  const add=(id,msg,lvl)=>out.push({id:id,msg:msg,lvl:lvl});\n  if(!String(s.name||'').trim()) add('f_name','اكتب اسم المشروع عشان يظهر في أول الدراسة','warn');\n  if(num(s.cap)<=0) add('f_cap','الطاقة الإنتاجية لازم تكون أكبر من صفر','err');\n  if(num(s.price1)<=0) add('f_price1','سعر البيع لازم يكون أكبر من صفر','err');\n  if(num(s.vc1)<0) add('f_vc1','التكلفة المتغيرة مينفعش تكون بالسالب','err');\n  if(num(s.price1)>0 && num(s.vc1)>=num(s.price1)) add('f_vc1','التكلفة المتغيرة أكبر من أو تساوي سعر البيع — المشروع خاسر من أول يوم','warn');\n  if(num(s.tenor)>0 && num(s.grace)>=num(s.tenor)) add('f_grace','فترة السماح لازم تكون أقل من مدة القرض','warn');\n  const fa = sum((s.assets||[]).map(a=>num(a.qty)*num(a.price)));\n  if(fa+num(s.preop)+num(s.wc)<=0) add('f_preop','الاستثمار صفر — ضيف أصول أو رأس مال عامل','err');\n  if(num(s.disc)<=0) add('f_disc','معدل الخصم صفر أو أقل — مؤشرات الجدوى هتكون مضللة','warn');\n  if(num(s.msize)<=0) add('f_msize','حجم السوق فاضي — حصتنا السوقية مش هتتحسب','warn');\n  return out;\n}\nfunction showValidation(list){\n  Array.prototype.forEach.call(document.querySelectorAll('.field.err'),el=>el.classList.remove('err'));\n  const box=$('banner');\n  if(!list.length){ box.innerHTML=''; return; }\n  const errs=list.filter(x=>x.lvl==='err'), warns=list.filter(x=>x.lvl==='warn');\n  list.forEach(function(x){ const el=$(x.id); if(el&&el.closest('.field')) el.closest('.field').classList.add('err'); });\n  let h='';\n  if(errs.length) h+='<div class=\"banner bad\"><b>محتاج تعديل:</b> '+errs.map(e=>esc(e.msg)).join(' · ')+'</div>';\n  if(warns.length) h+='<div class=\"banner warn\"><b>خد بالك:</b> '+warns.map(e=>esc(e.msg)).join(' · ')+'</div>';\n  box.innerHTML=h;\n}\n/* ---------- readouts ---------- */\nfunction renderReadouts(C){\n  $('roFA').textContent=fmt(C.fixedAssets)+' ج';\n  $('roInv').textContent=fmt(C.invTotal)+' ج';\n  $('roEquity').textContent=fmt(C.equity)+' ج';\n  $('roLoan').textContent=fmt(C.loan)+' ج';\n  $('roSal').textContent=fmt(C.salaries)+' ج';\n  $('roFixed').textContent=fmt(C.fixed1)+' ج';\n  $('roFAb').textContent=fmt(C.fixedAssets)+' ج';\n  $('roSalM').textContent=fmt(C.salMonth)+' ج';\n  $('roSalY').textContent=fmt(C.salaries)+' ج';\n  $('roBom').textContent=fmt(C.bomCost)+' ج';\n  $('roBomDiff').textContent = C.vc1>0 ? pct(C.bomCost/C.vc1-1) : '—';\n  $('roCompAvg').textContent = C.compAvg!==null ? fmt(C.compAvg)+' ج' : '—';\n  $('roPriceDiff').textContent = C.priceDiff!==null ? pct(C.priceDiff) : '—';\n}\n\n/* ---------- report ---------- */\nconst YR = ['السنة 1','السنة 2','السنة 3','السنة 4','السنة 5'];\nfunction T(head, rows){\n  return '<div class=\"tblwrap\"><table><thead><tr>' +\n    head.map((x,i)=>'<th class=\"'+(i?'num':'')+'\">'+x+'</th>').join('') +\n    '</tr></thead><tbody>' +\n    rows.map(r=>'<tr class=\"'+(r.cls||'')+'\">'+r.c.map((c,i)=>'<td class=\"'+(i?'num':'')+'\" data-l=\"'+String(head[i]||'').replace(/\"/g,'')+'\">'+c+'</td>').join('')+'</tr>').join('') +\n    '</tbody></table></div>';\n}\nfunction sec(title, inner){ return '<section class=\"sec\"><h2>'+title+'</h2>'+inner+'</section>'; }\nfunction chartSVG(flows){\n  const W=600,H=170,pad=30,base=H-pad;\n  const max=Math.max.apply(null,flows.map(f=>Math.abs(f)))||1;\n  const n=flows.length, gap=(W-2*pad)/n, bw=gap*0.55;\n  let out='<svg class=\"chart\" viewBox=\"0 0 '+W+' '+H+'\" role=\"img\" aria-label=\"التدفق النقدي الحر للمشروع\">';\n  out+='<line x1=\"'+pad+'\" y1=\"'+base+'\" x2=\"'+(W-pad)+'\" y2=\"'+base+'\" stroke=\"#c9d6e5\" stroke-width=\"1\"/>';\n  flows.forEach(function(f,i){\n    const h=Math.abs(f)/max*(H-2*pad);\n    const x=W-pad-(i+1)*gap+(gap-bw)/2;\n    const y=f>=0?base-h:base;\n    out+='<rect x=\"'+x.toFixed(1)+'\" y=\"'+y.toFixed(1)+'\" width=\"'+bw.toFixed(1)+'\" height=\"'+Math.max(1,h).toFixed(1)+'\" rx=\"3\" fill=\"'+(f>=0?'#2e75b6':'#b42318')+'\"/>';\n    out+='<text x=\"'+(x+bw/2).toFixed(1)+'\" y=\"'+(H-pad+14)+'\" font-size=\"10\" fill=\"#5c6b7d\" text-anchor=\"middle\">'+(i===0?'سنة 0':'س'+i)+'</text>';\n    out+='<text x=\"'+(x+bw/2).toFixed(1)+'\" y=\"'+(f>=0?y-5:y+h+12).toFixed(1)+'\" font-size=\"9\" fill=\"#5c6b7d\" text-anchor=\"middle\">'+Math.round(f/1000)+' ألف</text>';\n  });\n  return out+'</svg>';\n}\nfunction verdictData(C){\n  if(!isNum(C.npv) || !isNum(C.irr)) return {ok:false, unknown:true,\n    text:'الأرقام لسه مش مكتملة. اكتب الاستثمار والسعر والتكلفة عشان الدراسة تحسب الجدوى.'};\n  const ok = C.npv>0 && C.irr>C.disc;\n  const bits=[];\n  bits.push('صافي القيمة الحالية '+fmt(C.npv)+' جنيه');\n  bits.push('معدل العائد الداخلي '+pct(C.irr));\n  bits.push('مقابل تكلفة رأس مال '+pct(C.disc));\n  let t = bits.join('، ')+'. ';\n  t += ok ? 'المشروع مجدٍ مالياً بالافتراضات الحالية ويستحق الاستمرار في إجراءات التمويل.'\n          : 'المشروع غير مجدٍ بالافتراضات الحالية — راجع السعر أو التكلفة أو حجم المبيعات قبل التقديم.';\n  if(isNum(C.pb)) t += ' الاستثمار بيترجع بعد '+fmt2(C.pb)+' سنة.';\n  if(isNum(C.dscrMin)) t += ' أقل نسبة تغطية لخدمة الدين '+fmt2(C.dscrMin)+(C.dscrMin>=1.2?' (أعلى من الحد الآمن 1.2).':' (أقل من الحد الآمن 1.2 — القرض محتاج ضمانات أو مدة أطول).');\n  if(isNum(C.safety)) t += ' هامش الأمان '+pct(C.safety)+' يعني المبيعات تقدر تنزل بالنسبة دي قبل ما المشروع يخسر.';\n  return {ok:ok, text:t};\n}\nfunction kpisHTML(C){\n  const k=[\n    ['صافي القيمة الحالية', fmt(C.npv)+' ج'],\n    ['معدل العائد الداخلي', pct(C.irr)],\n    ['فترة الاسترداد', isNum(C.pb)? fmt2(C.pb)+' سنة' : '—'],\n    ['تغطية خدمة الدين', fmt2(C.dscrMin)]\n  ];\n  return '<div class=\"kpi\">'+k.map(x=>'<div class=\"k\"><div class=\"t\">'+x[0]+'</div><div class=\"v\">'+x[1]+'</div></div>').join('')+'</div>';\n}\nfunction paywallSection(){\n  const price = (window.PI_STATE && window.PI_STATE.pricePi) ? window.PI_STATE.pricePi : '—';\n  return '<section class=\"sec paywall\" id=\"paywall\"><h2>الدراسة الكاملة</h2><div class=\"pwbox\">'+\n    '<div class=\"pwlock\">🔒</div>'+\n    '<h3>الجزء المالي لسه مقفول</h3>'+\n    '<p>اللي فوق مجاني: بيانات المشروع ودراسة السوق والدراسة الفنية. اللي بعده بيتفتح بعد الدفع:</p>'+\n    '<ul>'+\n      '<li>قائمة الدخل التقديرية لخمس سنوات</li>'+\n      '<li>التدفقات النقدية وجدول القرض</li>'+\n      '<li>صافي القيمة الحالية ومعدل العائد وفترة الاسترداد وتغطية خدمة الدين</li>'+\n      '<li>تحليل الحساسية لكل عامل</li>'+\n      '<li>الحكم النهائي مكتوب بالعربي</li>'+\n      '<li>تصدير الدراسة PDF أو طباعتها</li>'+\n    '</ul>'+\n    '<div class=\"pwprice\">السعر: <b class=\"pw-price\">'+price+'</b> Pi</div>'+\n    '<button class=\"btn primary\" id=\"pwBtn\" type=\"button\">ادفع وافتح الدراسة</button>'+\n    '<p class=\"pwnote\" id=\"pwNote\">الدفع بيتم بمحفظتك جوه Pi Browser.</p>'+\n  '</div></section>';\n}\nfunction goPaywall(){\n  setTab('report');\n  const el=$('paywall');\n  if(el && el.scrollIntoView) el.scrollIntoView({behavior:'smooth',block:'center'});\n}\nfunction renderReport(C){\n  const s=S, v=verdictData(C);\n  $('docName').textContent = (s.name && s.name.trim()) ? s.name : 'دراسة جدوى — مشروع بدون اسم';\n  $('docMeta').textContent = [s.sector, s.location, 'أُعدت في '+todayAr()].filter(x=>x&&String(x).trim()).join(' — ');\n  let h='';\n  if(PAID){\n    h += sec('الحكم السريع',\n      '<div class=\"verdict '+(v.ok?'good':'bad')+'\"><span class=\"tag\">'+(v.unknown?'بيانات ناقصة':(v.ok?'مشروع مجدٍ':'مشروع غير مجدٍ'))+'</span><div>'+esc(v.text)+'</div></div>'+kpisHTML(C));\n  } else {\n    h += sec('الحكم السريع',\n      '<div class=\"verdict locked\"><span class=\"tag\">مقفول</span><div>الحكم النهائي وصافي القيمة الحالية ومعدل العائد بيتحسبوا ويتفتحوا بعد الدفع. الشكل اللي تحت مجاني بالكامل وتقدر تعدّل فيه براحتك.</div></div>');\n  }\n\n  h += sec('أرقام المشروع باختصار', T(['البند','القيمة (جنيه)'],[\n    {c:['إجمالي الأصول الثابتة',fmt(C.fixedAssets)]},\n    {c:['مصروفات ما قبل التشغيل',fmt(num(s.preop))]},\n    {c:['رأس المال العامل',fmt(num(s.wc))]},\n    {c:['إجمالي الاستثمار',fmt(C.invTotal)],cls:'total'},\n    {c:['التمويل الذاتي (حقوق الملكية)',fmt(C.equity)]},\n    {c:['القرض البنكي',fmt(C.loan)]},\n    {c:['إيرادات السنة الأولى',fmt(C.years[0].rev)]},\n    {c:['صافي ربح السنة الأولى',fmt(C.years[0].ni)]}\n  ]));\n\n  const comps=(s.comps||[]).filter(c=>c.name||num(c.price)>0);\n  let mkt='<p class=\"note\">'+esc(s.segment||'الشريحة المستهدفة غير محددة.')+'</p>';\n  mkt+='<div class=\"readout\"><span>حجم السوق المستهدف</span><b>'+(C.msize>0?fmt(C.msize)+' ج':'—')+'</b></div>';\n  mkt+='<div class=\"readout\"><span>معدل نمو السوق</span><b>'+pct(num(s.mgrowth)/100)+'</b></div>';\n  mkt+='<div class=\"readout\"><span>قنوات التوزيع</span><b>'+esc(s.channels||'—')+'</b></div>';\n  mkt+='<div class=\"readout\"><span>الميزة التنافسية</span><b>'+esc(s.edge||'—')+'</b></div>';\n  if(comps.length){\n    mkt+='<h3>المنافسون وأسعارهم</h3>'+T(['المنافس','سعر الطن','الحصة %','ملاحظة'],\n      comps.map(c=>({c:[esc(c.name||'—'),fmt(num(c.price)),num(c.share)?pct(num(c.share)/100):'—',esc(c.note||'')]})));\n    mkt+='<div class=\"readout\"><span>متوسط سعر المنافسين</span><b>'+(C.compAvg!==null?fmt(C.compAvg)+' ج':'—')+'</b></div>';\n    mkt+='<div class=\"readout\"><span>سعرنا مقارنة بالسوق</span><b>'+(C.priceDiff!==null?pct(C.priceDiff):'—')+'</b></div>';\n  }\n  if(isNum(C.share)) mkt+='<div class=\"readout\"><span>حصتنا السوقية المستهدفة — السنة الأولى</span><b>'+pct(C.share,2)+'</b></div>';\n  const risks=(s.risks||[]).filter(x=>x&&x.trim());\n  if(risks.length) mkt+='<h3>المخاطر وخطط التعامل</h3><ul class=\"note\">'+risks.map(r=>'<li>'+esc(r)+'</li>').join('')+'</ul>';\n  h += sec('دراسة السوق', mkt);\n\n  let tech='<div class=\"readout\"><span>الطاقة الإنتاجية القصوى</span><b>'+fmt(C.cap)+' طن/سنة</b></div>';\n  tech+='<div class=\"readout\"><span>ظروف التشغيل</span><b>'+num(s.shifts)+' وردية · '+num(s.hours)+' ساعة يومياً</b></div>';\n  tech+='<h3>المعدات والأصول الثابتة</h3>'+T(['الأصل','العدد','سعر الوحدة','الإجمالي','العمر'],\n    C.assets.filter(a=>a.cost>0||a.name).map(a=>({c:[esc(a.name||'—'),fmt(a.qty),fmt(a.price),fmt(a.cost),num(a.life)+' سنة']}))\n      .concat([{c:['الإجمالي','','',fmt(C.fixedAssets),''],cls:'total'}]));\n  tech+='<h3>العمالة والرواتب</h3>'+T(['الوظيفة','العدد','الراتب الشهري','شهرياً','سنوياً'],\n    C.jobs.filter(j=>j.count||j.name).map(j=>({c:[esc(j.name||'—'),fmt(j.count),fmt(j.salary),fmt(j.count*j.salary),fmt(j.count*j.salary*12)]}))\n      .concat([{c:['الإجمالي','','',fmt(C.salMonth),fmt(C.salaries)],cls:'total'}]));\n  tech+='<h3>مكونات التكلفة المتغيرة للوحدة</h3>'+T(['البند','الكمية للطن','سعر الوحدة','التكلفة للطن'],\n    C.bom.filter(b=>b.cost>0||b.name).map(b=>({c:[esc(b.name||'—'),fmt2(b.qty),fmt2(b.price),fmt(b.cost)]}))\n      .concat([{c:['الإجمالي','','',fmt(C.bomCost)],cls:'total'}]));\n  tech+='<p class=\"note\">التكلفة التقديرية للطن '+fmt(C.bomCost)+' جنيه، مقابل '+fmt(C.vc1)+' جنيه في الافتراضات'+\n        (C.vc1>0?(' (فرق '+pct(C.bomCost/C.vc1-1)+').'):'.')+'</p>';\n  h += sec('الدراسة الفنية', tech);\n  if(PAID){\n    h += financialSections(C);\n    h += sensitivitySection(C);\n  } else {\n    h += paywallSection();\n  }\n  h += sec('المنهجية والملاحظات', '<ul class=\"note\">'+\n    '<li>كل الأرقام بالجنيه المصري وبأسعار جارية (تشمل التضخم) خلال 5 سنوات، بدون قيمة متبقية للأصول في نهاية المدة.</li>'+\n    '<li>الإهلاك بطريقة القسط الثابت من السنة الأولى، وكل أصل يتوقف إهلاكه بعد عمره الإنتاجي.</li>'+\n    '<li>الضريبة 22.5% على الربح بعد الفوائد، بدون ترحيل خسائر للسنوات التالية.</li>'+\n    '<li>مصروفات ما قبل التشغيل تُحمَّل في السنة صفر ولا تُطفَّأ على سنوات التشغيل.</li>'+\n    '<li>رأس المال العامل ثابت خلال السنوات ويُسترد بالكامل في السنة الخامسة.</li>'+\n    '<li>التدفق الحر للمشروع محسوب قبل أثر التمويل، والتدفق الحر لحقوق الملكية بعد الفوائد وسداد القرض.</li>'+\n    '<li>الدراسة تقديرية وبتعتمد على الأرقام المدخلة؛ أي تغيير في السعر أو التكلفة أو المبيعات بيغيّر النتيجة.</li>'+\n  '</ul>');\n  $('docBody').innerHTML=h;\n}\n\nfunction financialSections(C){\n  const y=C.years; let out='';\n  const R=(label,vals,cls)=>({c:[label].concat(vals.map(v=>typeof v==='number'?fmt(v):(v==null?'—':String(v)))),cls:cls||''});\n  out+=sec('التكاليف الثابتة والافتراضات', T(['البند','السنة الأولى'],[\n    {c:['الإيجار',fmt(num(S.rent))]},\n    {c:['الرواتب والأجور',fmt(C.salaries)]},\n    {c:['المرافق (كهرباء ومياه)',fmt(num(S.util))]},\n    {c:['تسويق وبيع',fmt(num(S.mkt))]},\n    {c:['مصاريف إدارية أخرى',fmt(num(S.other))]},\n    {c:['إجمالي التكاليف الثابتة',fmt(C.fixed1)],cls:'total'}\n  ])+'<p class=\"note\">نمو التكاليف الثابتة '+pct(num(S.fixedg)/100)+' سنوياً · نمو السعر '+pct(num(S.priceg)/100)+' · نمو التكلفة المتغيرة '+pct(num(S.vcg)/100)+' · الضريبة '+pct(C.tax)+' · معدل الخصم '+pct(C.disc)+' · فائدة القرض '+pct(num(S.rate)/100)+' · مدة القرض '+num(S.tenor)+' سنة بفترة سماح '+num(S.grace)+' سنة.</p>');\n\n  out+=sec('قائمة الدخل التقديرية', T(['البند'].concat(YR),[\n    R('نسبة الاستغلال',y.map(x=>pct(x.util)),'sub'),\n    R('الكمية المنتجة والمباعة (طن)',y.map(x=>x.qty),'sub'),\n    R('متوسط سعر البيع للطن',y.map(x=>x.price),'sub'),\n    R('الإيرادات',y.map(x=>x.rev)),\n    R('التكلفة المتغيرة للطن',y.map(x=>x.vcu),'sub'),\n    R('إجمالي التكاليف المتغيرة',y.map(x=>x.vct)),\n    R('إجمالي الربح',y.map(x=>x.gross)),\n    R('هامش الربح الإجمالي',y.map(x=>pct(x.gm)),'sub'),\n    R('التكاليف الثابتة',y.map(x=>x.fixed)),\n    R('الإهلاك',y.map(x=>x.dep)),\n    R('الربح قبل الفوائد والضريبة (EBIT)',y.map(x=>x.ebit)),\n    R('الفوائد',y.map(x=>x.interest)),\n    R('الربح قبل الضريبة',y.map(x=>x.ebt)),\n    R('الضريبة',y.map(x=>x.taxPaid)),\n    R('صافي الربح',y.map(x=>x.ni),'total'),\n    R('هامش الربح الصافي',y.map(x=>pct(x.nm)),'sub')\n  ]));\n\n  const z=(v)=>v;\n  const cfRows=[\n    R('الأرباح قبل الفوائد والضريبة والإهلاك (EBITDA)',[0].concat(y.map(x=>x.ebitda))),\n    R('الضريبة على الربح التشغيلي',[0].concat(y.map(x=>-Math.max(0,x.ebit*C.tax)))),\n    R('الاستثمار في الأصول ومصروفات التأسيس',[-(C.fixedAssets+num(S.preop)),0,0,0,0,0]),\n    R('التغير في رأس المال العامل',[-num(S.wc),0,0,0,0,num(S.wc)]),\n    R('التدفق النقدي الحر للمشروع (FCFF)',C.flows,'total'),\n    R('التدفق التراكمي',C.cums),\n    R('معامل الخصم',C.df.map(v=>fmt2(v)),'sub'),\n    R('القيمة الحالية للتدفق',C.pv),\n    R('التدفق الحر لحقوق الملكية (FCFE)',C.fcfe,'total'),\n    R('نسبة تغطية خدمة الدين (DSCR)',[''].concat(y.map(x=>fmt2(x.dscr))),'sub')\n  ];\n  out+=sec('التدفقات النقدية — السنة صفر و5 سنوات',\n    T(['البند','سنة 0'].concat(YR),cfRows)+chartSVG(C.flows)+\n    '<p class=\"note\">الأعمدة الزرقاء هي التدفق الحر للمشروع بالألف جنيه. التدفق الحر للمشروع قبل أثر التمويل، والتدفق الحر لحقوق الملكية بعد الفوائد وسداد القرض.</p>');\n\n  out+=sec('جدول سداد القرض', T(['البند'].concat(YR),[\n    R('الرصيد الافتتاحي',C.loanRows.map(r=>r.opening)),\n    R('الفوائد',C.loanRows.map(r=>r.interest)),\n    R('سداد أصل الدين',C.loanRows.map(r=>r.principal)),\n    R('إجمالي خدمة الدين',C.loanRows.map(r=>r.ds),'total'),\n    R('الرصيد الختامي',C.loanRows.map(r=>r.closing))\n  ])+'<p class=\"note\">إجمالي الفوائد على مدى القرض '+fmt(sum(C.loanRows.map(r=>r.interest)))+' جنيه، وإجمالي ما يُسدَّد للبنك '+fmt(sum(C.loanRows.map(r=>r.ds)))+' جنيه.</p>');\n\n  const ind=[\n    ['صافي القيمة الحالية للمشروع',fmt(C.npv)+' ج','موجب معناها المشروع يضيف قيمة فوق تكلفة رأس المال'],\n    ['معدل العائد الداخلي للمشروع',pct(C.irr),'المقارنة بمعدل الخصم '+pct(C.disc)],\n    ['صافي القيمة الحالية لحقوق الملكية',fmt(C.enpv)+' ج','بعد الفوائد وسداد القرض'],\n    ['معدل العائد الداخلي لحقوق الملكية',pct(C.eirr),'عائد المستثمر على التمويل الذاتي'],\n    ['فترة الاسترداد البسيطة',isNum(C.pb)?fmt2(C.pb)+' سنة':'—','إمتى بيرجع رأس المال'],\n    ['فترة الاسترداد المخصومة',isNum(C.pbd)?fmt2(C.pbd)+' سنة':'—','بالقيمة الحالية للنقود'],\n    ['نقطة التعادل',C.bepUnits!==null?fmt(C.bepUnits)+' طن/سنة':'—','حجم المبيعات اللي بيغطي كل التكاليف'],\n    ['إيرادات نقطة التعادل',C.bepRev!==null?fmt(C.bepRev)+' ج':'—',''],\n    ['نقطة التعادل كنسبة من الطاقة',pct(C.bepPct),''],\n    ['هامش الأمان',pct(C.safety),'نسبة انخفاض المبيعات المحتمل قبل الخسارة'],\n    ['هامش الربح الإجمالي — سنة 1',pct(y[0].gm),''],\n    ['هامش الربح الصافي — سنة 1',pct(y[0].nm),''],\n    ['متوسط هامش الربح الصافي',pct(C.nmAvg),''],\n    ['العائد على الاستثمار (ROI)',pct(C.roi),'متوسط صافي الربح ÷ إجمالي الاستثمار'],\n    ['أقل نسبة تغطية لخدمة الدين',fmt2(C.dscrMin),'الحد الآمن 1.2 أو أكثر'],\n    ['متوسط نسبة تغطية خدمة الدين',fmt2(C.dscrAvg),'']\n  ];\n  out+=sec('مؤشرات الجدوى', T(['المؤشر','القيمة','المعنى'],\n    ind.map(x=>({c:[x[0],x[1],'<span class=\"note\">'+x[2]+'</span>']}))));\n  return out;\n}\nfunction sensitivitySection(C){\n  const rows=C.sens.map(r=>({\n    c:[r.name, (r.ch>0?'+':'')+Math.round(r.ch*100)+'%', fmt(r.npv), isNum(r.irr)?pct(r.irr):'—',\n        '<span class=\"pill '+(r.npv>0?'good':'bad')+'\">'+(r.npv>0?'مقبول':'مرفوض')+'</span>'],\n    cls: r.ch===0?'sub':''\n  }));\n  const fRows=C.byFactor.map(f=>({c:[f.name,fmt(f.min),fmt(f.max),fmt(f.range)]}));\n  const worst=C.byFactor.slice().sort((a,b)=>b.range-a.range)[0];\n  return sec('تحليل الحساسية',\n    '<p class=\"note\">كل صف بيعيد حساب التدفقات الخمس سنوات بالكامل بتغيير عامل واحد فقط مع تثبيت الباقي.</p>'+\n    T(['العامل','التغيير','صافي القيمة الحالية','معدل العائد','التقييم'],rows)+\n    '<h3>أي عامل أخطر على المشروع؟</h3>'+\n    T(['العامل','أقل NPV','أعلى NPV','مدى التأثير'],fRows)+\n    '<p class=\"note\">أكتر عامل بيحرك النتيجة هو <b>'+esc(worst.name)+'</b> بمدى تأثير '+fmt(worst.range)+' جنيه.</p>');\n}\n\n/* ---------- state, events, init ---------- */\nconst KEY='feas_v1';\nlet saveTimer=null, toastTimer=null;\n/* set by the Pi layer (public/pi.js) after the server confirms the payment */\nlet PAID=false;\nwindow.PI_STATE={pricePi:'',username:'',status:'loading'};\nfunction save(){ try{ localStorage.setItem(KEY, JSON.stringify(S)); }catch(e){} }\nfunction load(){\n  try{ const t=localStorage.getItem(KEY); if(!t) return null;\n    const o=JSON.parse(t); return (o && typeof o==='object' && Array.isArray(o.assets)) ? normalize(o) : null;\n  }catch(e){ return null; }\n}\nfunction normalize(o){\n  const b=clone(SAMPLE);\n  Object.keys(b).forEach(k=>{ if(o[k]===undefined || o[k]===null) o[k]=b[k]; });\n  ['assets','jobs','bom','comps'].forEach(k=>{ if(!Array.isArray(o[k])||!o[k].length) o[k]=b[k]; });\n  if(!Array.isArray(o.risks)) o.risks=['','',''];\n  while(o.risks.length<3) o.risks.push('');\n  return o;\n}\nfunction toast(msg){\n  const t=$('toast'); t.textContent=msg; t.classList.add('show');\n  clearTimeout(toastTimer); toastTimer=setTimeout(()=>t.classList.remove('show'),2300);\n}\nfunction update(){\n  const C=compute(S);\n  window.__C=C; window.__S=S;\n  renderReadouts(C);\n  showValidation(validate(S));\n  renderReport(C);\n  clearTimeout(saveTimer); saveTimer=setTimeout(save,350);\n}\ndocument.addEventListener('input', function(e){\n  const t=e.target;\n  if(t.id && FIELDS[t.id]){ readField(t.id,t); update(); return; }\n  const item=t.closest ? t.closest('.item') : null;\n  if(item && t.dataset && t.dataset.k){\n    const arr=item.dataset.arr, i=+item.dataset.i, k=t.dataset.k;\n    if(S[arr] && S[arr][i]){ S[arr][i][k] = (t.type==='number') ? num(t.value) : t.value; update(); }\n  }\n});\ndocument.addEventListener('click', function(e){\n  const del=e.target.closest ? e.target.closest('[data-del]') : null;\n  if(!del) return;\n  const item=del.closest('.item'); if(!item) return;\n  const arr=item.dataset.arr, i=+item.dataset.i;\n  if(S[arr].length<=1) S[arr][i]=BLANKROW[arr]();\n  else S[arr].splice(i,1);\n  renderRows(); update();\n});\n[['addAsset','assets','assetsBody'],['addJob','jobs','jobsBody'],['addBom','bom','bomBody'],['addComp','comps','compBody']].forEach(function(p){\n  const btn=$(p[0]); if(!btn) return;\n  btn.addEventListener('click', function(){\n    S[p[1]].push(BLANKROW[p[1]]());\n    renderRows(); update();\n    const items=$(p[2]).querySelectorAll('.item');\n    const last=items[items.length-1];\n    if(last){ const inp=last.querySelector('input'); if(inp) inp.focus(); }\n  });\n});\n$('btnSample').addEventListener('click', function(){ S=clone(SAMPLE); fillForm(); update(); toast('تم تحميل بيانات النموذج — جرّب تغيّر أي رقم'); });\n$('btnBlank').addEventListener('click', function(){\n  if(!confirm('هتمسح البيانات الحالية وتبدأ من الصفر. متأكد؟')) return;\n  S=clone(BLANK); fillForm(); update(); toast('ابدأ بإدخال بيانات مشروعك');\n});\n$('btnPrint').addEventListener('click', function(){\n  if(!PAID){ toast('الطباعة وتصدير الـ PDF بيتفتحوا بعد الدفع'); goPaywall(); return; }\n  window.print();\n});\nfunction setTab(which){\n  const f=which==='form';\n  $('tabForm').classList.toggle('active',f); $('tabReport').classList.toggle('active',!f);\n  $('formPane').classList.toggle('active',f); $('reportPane').classList.toggle('active',!f);\n  try{ window.scrollTo({top:0,behavior:'smooth'}); }catch(e){ window.scrollTo(0,0); }\n}\n$('tabForm').addEventListener('click', function(){ setTab('form'); });\n$('tabReport').addEventListener('click', function(){ setTab('report'); });\nwindow.App={\n  setPaid:function(v){ PAID=!!v; update(); },\n  isPaid:function(){ return PAID; },\n  refresh:function(){ update(); },\n  goPaywall:goPaywall,\n  toast:toast,\n  setTab:setTab,\n  compute:compute,\n  state:function(){ return S; }\n};\n(function init(){\n  const saved=load();\n  S = saved ? saved : clone(SAMPLE);\n  fillForm();\n  update();\n})();\n</script>\n<script src=\"/pi.js\" defer></script>\n</body>\n</html>\n";
const PI_JS = "/* ============================================================================\n * Pi layer for the feasibility-study tool.\n * Everything the browser knows about the user comes from the server, and the\n * server asks Pi. Nothing here holds the API key.\n * States: loading | no-sdk | signed-out | unpaid | paying | paid | error\n * ==========================================================================*/\n(function () {\n  'use strict';\n\n  var ST = (window.PI_STATE = window.PI_STATE || { pricePi: '', username: '', status: 'loading' });\n  /* Sandbox mode is for the desktop sandbox (sandbox.minepi.com) and localhost\n     development only. A deployed Testnet app opened in Pi Browser must NOT set\n     sandbox: true: the SDK then talks to the sandbox environment and real\n     payments cannot go through. */\n  function isSandboxHost() {\n    var h = String((window.location && window.location.hostname) || '').toLowerCase();\n    return h === 'localhost' || h === '127.0.0.1' || h.indexOf('sandbox.minepi.com') !== -1;\n  }\n  var CFG = { network: 'staging', sandbox: isSandboxHost(), pricePi: '3' };\n  var token = '';\n  var user = null;\n  var paying = false;\n  /* Pi Browser puts \"PiBrowser\" in the user agent. It is only a hint: the real\n     check is whether Pi.authenticate answers. */\n  var inPiBrowser = /PiBrowser/i.test(navigator.userAgent);\n\n  function $(id) { return document.getElementById(id); }\n\n  function withTimeout(promise, ms, message) {\n    return new Promise(function (resolve, reject) {\n      var done = false;\n      var t = setTimeout(function () { if (!done) { done = true; reject(new Error(message)); } }, ms);\n      promise.then(function (v) { if (!done) { done = true; clearTimeout(t); resolve(v); } },\n                   function (e) { if (!done) { done = true; clearTimeout(t); reject(e); } });\n    });\n  }\n\n  function setStatus(kind, text, who) {\n    ST.status = kind;\n    var box = $('piState'), label = $('piStateText'), whoEl = $('piWho');\n    if (box) {\n      box.className = 'pistate' + (kind === 'paid' ? ' ok' : kind === 'error' || kind === 'no-sdk' ? ' bad' : kind === 'paying' || kind === 'loading' ? ' busy' : '');\n      if (label) label.textContent = text;\n    }\n    if (whoEl) whoEl.textContent = who || '';\n  }\n\n  function setButtons() {\n    var signIn = $('piSignIn'), pay = $('piPay');\n    if (signIn) signIn.hidden = !(ST.status === 'signed-out' || ST.status === 'error');\n    if (pay) pay.hidden = !(ST.status === 'unpaid' || ST.status === 'paying');\n    if (pay) pay.textContent = ST.status === 'paying' ? 'جاري الدفع…' : 'افتح الدراسة الكاملة — ' + CFG.pricePi + ' Pi';\n    var note = $('pwNote');\n    if (note) {\n      if (ST.status === 'paid') note.textContent = 'الدفع تم والدراسة مفتوحة على حسابك.';\n      else if (ST.status === 'unpaid') note.textContent = 'اضغط الدفع، وبعد ما Pi يأكد العملية على السيرفر الدراسة بتتفتح.';\n      else if (ST.status === 'no-sdk') note.textContent = 'الدفع بيتم جوه Pi Browser فقط. افتح التطبيق من هناك.';\n      else if (ST.status === 'signed-out' || ST.status === 'error') note.textContent = 'سجل الدخول بـ Pi الأول عشان تعرف تدفع.';\n      else note.textContent = 'الدفع بيتم بمحفظتك جوه Pi Browser.';\n    }\n    var priceEls = document.querySelectorAll('.pw-price');\n    for (var i = 0; i < priceEls.length; i++) priceEls[i].textContent = CFG.pricePi;\n  }\n\n  function api(path, opts) {\n    opts = opts || {};\n    var headers = { 'Accept': 'application/json' };\n    if (opts.body !== undefined) headers['Content-Type'] = 'application/json';\n    if (opts.auth && token) headers['Authorization'] = 'Bearer ' + token;\n    return fetch(path, {\n      method: opts.method || (opts.body !== undefined ? 'POST' : 'GET'),\n      headers: headers,\n      body: opts.body === undefined ? undefined : JSON.stringify(opts.body)\n    }).then(function (r) {\n      return r.text().then(function (t) {\n        var j = null;\n        try { j = t ? JSON.parse(t) : null; } catch (e) { j = null; }\n        if (!r.ok) {\n          var err = new Error((j && j.error) || ('HTTP ' + r.status));\n          err.status = r.status;\n          throw err;\n        }\n        return j || {};\n      });\n    });\n  }\n\n  function loadSdk() {\n    return new Promise(function (resolve) {\n      if (window.Pi) return resolve(window.Pi);\n      var s = document.createElement('script');\n      s.src = 'https://sdk.minepi.com/pi-sdk.js';\n      s.async = true;\n      s.onload = function () { resolve(window.Pi || null); };\n      s.onerror = function () { resolve(null); };\n      document.head.appendChild(s);\n      setTimeout(function () { resolve(window.Pi || null); }, 12000);\n    });\n  }\n\n  function applyPaid(paid) {\n    if (window.App) window.App.setPaid(!!paid);\n    if (paid) {\n      setStatus('paid', 'الدراسة الكاملة مفتوحة', user ? '@' + user.username : '');\n    } else {\n      setStatus('unpaid', 'مسجل الدخول — الدراسة الكاملة مقفولة', user ? '@' + user.username : '');\n    }\n    setButtons();\n  }\n\n  function refreshEntitlement() {\n    if (!token) return Promise.resolve(false);\n    return api('/api/entitlement', { auth: true })\n      .then(function (d) {\n        if (d.username) { user = { uid: d.uid, username: d.username }; ST.username = d.username; }\n        if (d.pricePi) { CFG.pricePi = d.pricePi; ST.pricePi = d.pricePi; }\n        applyPaid(!!d.paid);\n        return !!d.paid;\n      })\n      .catch(function (e) {\n        setStatus('error', 'تعذر التحقق من حالة الدفع: ' + e.message, user ? '@' + user.username : '');\n        setButtons();\n        return false;\n      });\n  }\n\n  /* A payment was started but never finished (app closed mid-payment). The\n     server approves it if needed and completes it, then we re-check. */\n  function onIncompletePaymentFound(payment) {\n    var paymentId = payment && (payment.identifier || payment.id);\n    var txid = payment && payment.transaction && payment.transaction.txid;\n    if (!paymentId || !txid) return Promise.resolve();\n    setStatus('paying', 'في عملية دفع ناقصة، بنكملها…', user ? '@' + user.username : '');\n    return api('/api/payments/complete', { auth: true, body: { accessToken: token, paymentId: paymentId, txid: txid } })\n      .then(function () { return refreshEntitlement(); })\n      .catch(function (e) { setStatus('error', 'تعذر إكمال الدفع الناقص: ' + e.message, user ? '@' + user.username : ''); });\n  }\n\n  function signIn() {\n    if (!window.Pi) {\n      setStatus('no-sdk', 'التطبيق لازم يفتح جوه Pi Browser', '');\n      setButtons();\n      return Promise.resolve(null);\n    }\n    setStatus('loading', 'بنفتح نافذة تسجيل الدخول…', '');\n    /* Inside Pi Browser the prompt answers quickly. Outside it, authenticate can\n       hang forever, so we give up sooner and say why. */\n    return withTimeout(window.Pi.authenticate(['username', 'payments'], onIncompletePaymentFound),\n        inPiBrowser ? 30000 : 8000,\n        'مفيش رد من Pi. التطبيق لازم يفتح من جوه Pi Browser عشان تسجيل الدخول يشتغل')\n      .then(function (auth) {\n        if (!auth || !auth.accessToken) throw new Error('لم يصل رمز الدخول من Pi');\n        token = auth.accessToken;\n        return api('/api/me', { body: { accessToken: token } });\n      })\n      .then(function (me) {\n        user = { uid: me.uid, username: me.username };\n        ST.username = me.username;\n        return refreshEntitlement().then(function () { return user; });\n      })\n      .catch(function (e) {\n        var msg = String(e && e.message ? e.message : e);\n        if (/denied|cancel|reject/i.test(msg)) msg = 'تم إلغاء تسجيل الدخول';\n        if (/Pi Browser/i.test(msg)) setStatus('no-sdk', 'افتح التطبيق جوه Pi Browser', '');\n        else setStatus('error', 'تعذر تسجيل الدخول: ' + msg, '');\n        setButtons();\n        return null;\n      });\n  }\n\n  function pay() {\n    if (paying) return;\n    if (!token || !user) return signIn().then(function (u) { if (u) return pay(); });\n    if (!window.Pi) {\n      setStatus('no-sdk', 'الدفع بيتم جوه Pi Browser فقط', '');\n      setButtons();\n      return;\n    }\n    paying = true;\n    setStatus('paying', 'بنفتح نافذة الدفع…', '@' + user.username);\n    setButtons();\n\n    var paymentData = {\n      amount: Number(CFG.pricePi),\n      memo: 'دراسة جدوى كاملة',\n      metadata: { product: 'feasibility-full-study' }\n    };\n\n    var callbacks = {\n      onReadyForServerApproval: function (paymentId) {\n        setStatus('paying', 'السيرفر بيعتمد الدفعة…', '@' + user.username);\n        api('/api/payments/approve', { auth: true, body: { accessToken: token, paymentId: paymentId } })\n          .catch(function (e) {\n            setStatus('error', 'اعتماد الدفعة فشل: ' + e.message, '@' + user.username);\n            paying = false;\n            setButtons();\n            if (window.Pi && window.Pi.cancelPayment) { try { window.Pi.cancelPayment(paymentId); } catch (x) {} }\n          });\n      },\n      onReadyForServerCompletion: function (paymentId, txid) {\n        setStatus('paying', 'بنأكد العملية على الشبكة…', '@' + user.username);\n        api('/api/payments/complete', { auth: true, body: { accessToken: token, paymentId: paymentId, txid: txid } })\n          .then(function (d) {\n            paying = false;\n            if (d && d.paid) {\n              applyPaid(true);\n              if (window.App) { window.App.toast('تم الدفع — الدراسة الكاملة اتفتحت'); window.App.setTab('report'); }\n            } else {\n              setStatus('error', 'السيرفر ما أكدش الدفع', '@' + user.username);\n              setButtons();\n            }\n          })\n          .catch(function (e) {\n            paying = false;\n            setStatus('error', 'تأكيد الدفع فشل: ' + e.message, '@' + user.username);\n            setButtons();\n          });\n      },\n      onCancel: function () {\n        paying = false;\n        setStatus('unpaid', 'تم إلغاء الدفع', '@' + user.username);\n        setButtons();\n      },\n      onError: function (error, payment) {\n        paying = false;\n        setStatus('error', 'خطأ في الدفع: ' + String(error && error.message ? error.message : error), '@' + user.username);\n        setButtons();\n      }\n    };\n\n    try {\n      window.Pi.createPayment(paymentData, callbacks);\n    } catch (e) {\n      paying = false;\n      setStatus('error', 'مش قادر أفتح الدفع: ' + String(e && e.message ? e.message : e), '@' + user.username);\n      setButtons();\n    }\n  }\n\n  /* ---------- wiring ---------- */\n  document.addEventListener('click', function (e) {\n    var t = e.target;\n    if (!t || !t.closest) return;\n    if (t.closest('#piSignIn')) { e.preventDefault(); signIn(); return; }\n    if (t.closest('#piPay')) { e.preventDefault(); pay(); return; }\n    if (t.closest('#pwBtn')) { e.preventDefault(); if (ST.status === 'paid') { return; } pay(); return; }\n  });\n\n  function boot() {\n    setStatus('loading', 'جارٍ التحقق من Pi…', '');\n    api('/api/config').then(function (c) {\n      CFG = { network: c.network || 'staging', sandbox: isSandboxHost(), pricePi: String(c.pricePi || '3') };\n      ST.pricePi = CFG.pricePi;\n      if (window.App) window.App.refresh();\n      setButtons();\n    }).catch(function () { /* keep defaults */ });\n\n    loadSdk().then(function (Pi) {\n      if (!Pi || typeof Pi.init !== 'function') {\n        setStatus('no-sdk', 'مفيش Pi SDK — افتح التطبيق جوه Pi Browser', '');\n        setButtons();\n        return;\n      }\n      try {\n        var initP = Pi.init({ version: '2.0', sandbox: CFG.sandbox });\n        if (initP && typeof initP.catch === 'function') {\n          initP.catch(function (e) {\n            setStatus('error', 'تهيئة Pi فشلت: ' + String(e && e.message ? e.message : e), '');\n          });\n        }\n      } catch (e) {\n        setStatus('error', 'تهيئة Pi فشلت: ' + String(e && e.message ? e.message : e), '');\n        setButtons();\n        return;\n      }\n      setStatus('signed-out', 'مش مسجل الدخول بـ Pi', '');\n      setButtons();\n      if (!inPiBrowser) {\n        setStatus('no-sdk', 'افتح التطبيق من جوه Pi Browser للدخول والدفع', '');\n        setButtons();\n        return;\n      }\n      /* Try a silent sign-in: Pi Browser keeps the session, so this usually\n         succeeds without showing a prompt. A failure just leaves the button. */\n      if (Pi.authenticate) {\n        window.Pi.authenticate(['username', 'payments'], onIncompletePaymentFound)\n          .then(function (auth) {\n            if (!auth || !auth.accessToken) return;\n            token = auth.accessToken;\n            return api('/api/me', { body: { accessToken: token } }).then(function (me) {\n              user = { uid: me.uid, username: me.username };\n              ST.username = me.username;\n              return refreshEntitlement();\n            });\n          })\n          .catch(function () { /* stay signed out, user can press the button */ });\n      }\n    });\n  }\n\n  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);\n  else boot();\n\n  window.PiApp = { signIn: signIn, pay: pay, refresh: refreshEntitlement, state: function () { return ST; } };\n})();\n";

// ---------------------------------------------------------------- tiny logger
function logLine(kind, msg, extra) {
  const line = '[' + new Date().toISOString() + '] ' + kind + ' ' + msg + (extra ? ' ' + JSON.stringify(extra) : '');
  CFG.log(line);
}

// ---------------------------------------------------------------- persistence
// users / payments / entitlements live in one JSON file. Writes are serialized
// through a promise chain and land with an atomic rename, so a crash mid-write
// leaves the previous file intact.
let DB = { users: {}, payments: {}, entitlements: {} };
let writeChain = Promise.resolve();

function loadDb() {
  try {
    const raw = fs.readFileSync(DB_FILE, 'utf8');
    const parsed = JSON.parse(raw);
    DB = {
      users: parsed.users && typeof parsed.users === 'object' ? parsed.users : {},
      payments: parsed.payments && typeof parsed.payments === 'object' ? parsed.payments : {},
      entitlements: parsed.entitlements && typeof parsed.entitlements === 'object' ? parsed.entitlements : {},
    };
    logLine('db', 'loaded', { users: Object.keys(DB.users).length, payments: Object.keys(DB.payments).length });
  } catch (e) {
    if (e.code !== 'ENOENT') logLine('db', 'load failed, starting empty: ' + e.message);
    DB = { users: {}, payments: {}, entitlements: {} };
  }
}

function saveDb() {
  const snapshot = JSON.stringify(DB, null, 2);
  writeChain = writeChain.then(async () => {
    await fsp.mkdir(CFG.dataDir, { recursive: true });
    const tmp = DB_FILE + '.' + process.pid + '.tmp';
    const fh = await fsp.open(tmp, 'w');
    try {
      await fh.writeFile(snapshot, 'utf8');
      await fh.sync();
    } finally {
      await fh.close();
    }
    await fsp.rename(tmp, DB_FILE);
  }).catch((e) => logLine('db', 'WRITE FAILED: ' + e.message));
  return writeChain;
}

function upsertUser(uid, username) {
  const now = new Date().toISOString();
  const u = DB.users[uid] || { uid: uid, username: '', firstSeen: now, lastSeen: now };
  if (username) u.username = username;
  u.lastSeen = now;
  DB.users[uid] = u;
  return u;
}

function isPaid(uid) {
  const e = DB.entitlements[uid];
  return !!(e && e.paid === true);
}

// ---------------------------------------------------------------- Pi API
async function piCall(method, apiPath, opts) {
  const o = opts || {};
  const headers = { Accept: 'application/json' };
  if (o.key) headers.Authorization = 'Key ' + CFG.apiKey;
  if (o.bearer) headers.Authorization = 'Bearer ' + o.bearer;
  if (o.body !== undefined) headers['Content-Type'] = 'application/json';
  let res;
  try {
    res = await fetch(CFG.piBase + apiPath, {
      method: method,
      headers: headers,
      body: o.body === undefined ? undefined : JSON.stringify(o.body),
      signal: AbortSignal.timeout(20000),
    });
  } catch (e) {
    return { ok: false, status: 0, error: 'network: ' + e.message, json: null };
  }
  const text = await res.text();
  let json = null;
  try { json = text ? JSON.parse(text) : null; } catch (e) { /* non-JSON body */ }
  return { ok: res.ok, status: res.status, json: json, text: text.slice(0, 400) };
}

// Access-token verification, cached briefly so /api/entitlement polling does not
// hammer Pi. The cache key is a hash of the token, never the token itself.
const meCache = new Map();
const ME_TTL_MS = 60 * 1000;

async function verifyToken(token) {
  if (!token) return { ok: false, status: 401, error: 'missing token' };
  const key = require('node:crypto').createHash('sha256').update(token).digest('hex');
  const hit = meCache.get(key);
  if (hit && hit.exp > Date.now()) return hit.value;

  const r = await piCall('GET', '/v2/me', { bearer: token });
  let value;
  if (!r.ok || !r.json || !r.json.uid) {
    value = { ok: false, status: r.status || 502, error: 'Pi rejected the access token' };
  } else {
    value = { ok: true, uid: String(r.json.uid), username: String(r.json.username || '') };
    upsertUser(value.uid, value.username);
    saveDb();
  }
  meCache.set(key, { value: value, exp: Date.now() + (value.ok ? ME_TTL_MS : 15000) });
  if (meCache.size > 5000) meCache.clear();
  return value;
}

function piErrorText(r) {
  if (!r) return 'no response';
  const j = r.json || null;
  if (j && (j.error_message || j.message || j.error)) return String(j.error_message || j.message || j.error);
  return String(r.text || r.error || '').slice(0, 200) || 'no detail';
}

function paymentAmountOf(p) {
  if (!p) return NaN;
  const raw = p.amount !== undefined ? p.amount : p.transaction && p.transaction.amount;
  const n = typeof raw === 'number' ? raw : parseFloat(String(raw));
  return Number.isFinite(n) ? n : NaN;
}

// ---------------------------------------------------------------- http helpers
const JSON_LIMIT = 32 * 1024;

function readJson(req) {
  return new Promise((resolve) => {
    let size = 0;
    const chunks = [];
    req.on('data', (c) => {
      size += c.length;
      if (size > JSON_LIMIT) { req.destroy(); resolve({ error: 'body too large' }); return; }
      chunks.push(c);
    });
    req.on('end', () => {
      if (!chunks.length) return resolve({ value: {} });
      try { resolve({ value: JSON.parse(Buffer.concat(chunks).toString('utf8')) }); }
      catch (e) { resolve({ error: 'invalid JSON' }); }
    });
    req.on('error', () => resolve({ error: 'request error' }));
  });
}

function sendJson(res, status, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
  });
  res.end(body);
}

function bearer(req) {
  const h = String(req.headers.authorization || '');
  const m = h.match(/^Bearer\s+(.+)$/i);
  return m ? m[1].trim() : '';
}

// crude per-IP limiter for /api/*
const buckets = new Map();
function rateLimited(ip) {
  const now = Date.now();
  const b = buckets.get(ip) || { n: 0, reset: now + 60000 };
  if (now > b.reset) { b.n = 0; b.reset = now + 60000; }
  b.n += 1;
  buckets.set(ip, b);
  if (buckets.size > 10000) buckets.clear();
  return b.n > 120;
}

const PAYMENT_ID_RE = /^[A-Za-z0-9_-]{4,128}$/;
const TXID_RE = /^[A-Za-z0-9]{8,128}$/;

function validPaymentId(v) { return typeof v === 'string' && PAYMENT_ID_RE.test(v); }
function validTxid(v) { return typeof v === 'string' && TXID_RE.test(v); }

// ---------------------------------------------------------------- API handlers
async function apiMe(req, res) {
  const body = await readJson(req);
  if (body.error) return sendJson(res, 400, { error: body.error });
  const token = typeof body.value.accessToken === 'string' ? body.value.accessToken.trim() : '';
  if (token.length < 10 || token.length > 4096) return sendJson(res, 400, { error: 'accessToken missing or malformed' });
  const who = await verifyToken(token);
  if (!who.ok) return sendJson(res, who.status === 401 ? 401 : 502, { error: who.error });
  logLine('auth', 'verified uid=' + who.uid + ' username=' + who.username);
  return sendJson(res, 200, { uid: who.uid, username: who.username, paid: isPaid(who.uid) });
}

async function apiEntitlement(req, res) {
  const who = await verifyToken(bearer(req));
  if (!who.ok) return sendJson(res, who.status === 401 ? 401 : 502, { error: who.error });
  const ent = DB.entitlements[who.uid] || null;
  return sendJson(res, 200, {
    uid: who.uid,
    username: who.username,
    paid: isPaid(who.uid),
    paidAt: ent ? ent.paidAt : null,
    pricePi: CFG.pricePi,
  });
}

async function apiApprove(req, res) {
  const body = await readJson(req);
  if (body.error) return sendJson(res, 400, { error: body.error });
  const token = typeof body.value.accessToken === 'string' ? body.value.accessToken.trim() : '';
  const paymentId = body.value.paymentId;
  if (!validPaymentId(paymentId)) return sendJson(res, 400, { error: 'paymentId malformed' });

  const who = await verifyToken(token);
  if (!who.ok) return sendJson(res, 401, { error: who.error });

  if (!CFG.apiKey) {
    logLine('pay', 'REFUSED approve: PI_API_KEY is not set');
    return sendJson(res, 500, { error: 'server is missing PI_API_KEY' });
  }

  // Best effort: read the payment first so the amount and owner can be checked
  // before approving. If Pi does not expose it, fall back to the approve response.
  const pre = await piCall('GET', '/v2/payments/' + encodeURIComponent(paymentId), { key: true });
  const payment = pre.ok && pre.json ? pre.json : null;

  if (payment) {
    if (payment.user_uid && String(payment.user_uid) !== who.uid) {
      logLine('pay', 'REFUSED approve: payment belongs to another uid', { paymentId: paymentId, paymentUid: String(payment.user_uid), uid: who.uid });
      return sendJson(res, 403, { error: 'this payment does not belong to the signed-in user' });
    }
    const amt = paymentAmountOf(payment);
    if (Number.isFinite(amt) && amt + 1e-9 < parseFloat(CFG.pricePi)) {
      logLine('pay', 'REFUSED approve: amount below price', { paymentId: paymentId, amount: amt, price: CFG.pricePi });
      return sendJson(res, 400, { error: 'payment amount is below the price of this app' });
    }
  }

  const r = await piCall('POST', '/v2/payments/' + encodeURIComponent(paymentId) + '/approve', { key: true });
  if (!r.ok) {
    logLine('pay', 'approve failed', { paymentId: paymentId, status: r.status, body: r.text });
    return sendJson(res, 502, { error: 'Pi rejected the approval (' + r.status + '): ' + piErrorText(r), status: r.status, detail: piErrorText(r) });
  }

  const fromPi = r.json || {};
  if (fromPi.user_uid && String(fromPi.user_uid) !== who.uid) {
    logLine('pay', 'REFUSED: approved payment belongs to another uid', { paymentId: paymentId });
    return sendJson(res, 403, { error: 'this payment does not belong to the signed-in user' });
  }

  DB.payments[paymentId] = {
    paymentId: paymentId,
    uid: who.uid,
    username: who.username,
    amount: paymentAmountOf(payment || fromPi),
    memo: String((payment && payment.memo) || (fromPi && fromPi.memo) || ''),
    status: 'approved',
    approvedAt: new Date().toISOString(),
  };
  await saveDb();
  logLine('pay', 'approved uid=' + who.uid + ' payment=' + paymentId + ' amount=' + DB.payments[paymentId].amount);
  return sendJson(res, 200, { ok: true, paymentId: paymentId, amount: DB.payments[paymentId].amount });
}

async function apiComplete(req, res) {
  const body = await readJson(req);
  if (body.error) return sendJson(res, 400, { error: body.error });
  const token = typeof body.value.accessToken === 'string' ? body.value.accessToken.trim() : '';
  const paymentId = body.value.paymentId;
  const txid = body.value.txid;
  if (!validPaymentId(paymentId)) return sendJson(res, 400, { error: 'paymentId malformed' });
  if (!validTxid(txid)) return sendJson(res, 400, { error: 'txid malformed' });

  const who = await verifyToken(token);
  if (!who.ok) return sendJson(res, 401, { error: who.error });

  const rec = DB.payments[paymentId];
  if (rec && rec.uid !== who.uid) {
    logLine('pay', 'REFUSED complete: payment belongs to another uid', { paymentId: paymentId, uid: who.uid });
    return sendJson(res, 403, { error: 'this payment does not belong to the signed-in user' });
  }

  // Already settled: answer idempotently.
  if (rec && rec.status === 'completed' && isPaid(who.uid)) {
    return sendJson(res, 200, { ok: true, paid: true, alreadyCompleted: true });
  }

  // No approval on record: this is the onIncompletePaymentFound case. Approve
  // first (if Pi still allows it), then complete.
  if (!rec) {
    if (!CFG.apiKey) return sendJson(res, 500, { error: 'server is missing PI_API_KEY' });
    const pre = await piCall('GET', '/v2/payments/' + encodeURIComponent(paymentId), { key: true });
    if (pre.ok && pre.json) {
      if (pre.json.user_uid && String(pre.json.user_uid) !== who.uid) {
        return sendJson(res, 403, { error: 'this payment does not belong to the signed-in user' });
      }
      const amt = paymentAmountOf(pre.json);
      if (Number.isFinite(amt) && amt + 1e-9 < parseFloat(CFG.pricePi)) {
        logLine('pay', 'REFUSED complete: amount below price', { paymentId: paymentId, amount: amt });
        return sendJson(res, 400, { error: 'payment amount is below the price of this app' });
      }
    }
    const ap = await piCall('POST', '/v2/payments/' + encodeURIComponent(paymentId) + '/approve', { key: true });
    logLine('pay', 'late approve for incomplete payment ' + paymentId + ' -> ' + ap.status);
    DB.payments[paymentId] = {
      paymentId: paymentId,
      uid: who.uid,
      username: who.username,
      amount: pre.ok && pre.json ? paymentAmountOf(pre.json) : NaN,
      memo: pre.ok && pre.json ? String(pre.json.memo || '') : '',
      status: 'approved',
      approvedAt: new Date().toISOString(),
      lateApprove: true,
    };
    await saveDb();
  }

  const r = await piCall('POST', '/v2/payments/' + encodeURIComponent(paymentId) + '/complete', { key: true, body: { txid: txid } });
  if (!r.ok) {
    const recNow = DB.payments[paymentId] || {};
    recNow.status = 'complete-failed';
    recNow.lastError = 'status ' + r.status + ' ' + String(r.text || '').slice(0, 200);
    DB.payments[paymentId] = recNow;
    await saveDb();
    logLine('pay', 'complete FAILED payment=' + paymentId + ' uid=' + who.uid, { status: r.status, body: r.text });
    return sendJson(res, 502, { error: 'Pi rejected the completion (' + r.status + '): ' + piErrorText(r), status: r.status, detail: piErrorText(r) });
  }

  const now = new Date().toISOString();
  const pay = DB.payments[paymentId] || { paymentId: paymentId, uid: who.uid, username: who.username };
  pay.status = 'completed';
  pay.txid = txid;
  pay.completedAt = now;
  DB.payments[paymentId] = pay;
  DB.entitlements[who.uid] = { paid: true, paymentId: paymentId, txid: txid, paidAt: now, username: who.username };
  await saveDb();
  logLine('pay', 'COMPLETED uid=' + who.uid + ' username=' + who.username + ' payment=' + paymentId + ' amount=' + pay.amount + ' txid=' + txid);
  return sendJson(res, 200, { ok: true, paid: true, paidAt: now });
}

// ---------------------------------------------------------------- static files (inlined)
const STATIC_FILES = {
  '/': { body: INDEX_HTML, type: 'text/html; charset=utf-8' },
  '/index.html': { body: INDEX_HTML, type: 'text/html; charset=utf-8' },
  '/pi.js': { body: PI_JS, type: 'text/javascript; charset=utf-8' },
};

function serveInline(res, pathOnly) {
  const f = STATIC_FILES[pathOnly];
  if (!f) {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    return res.end('404');
  }
  res.writeHead(200, {
    'Content-Type': f.type,
    'Content-Length': Buffer.byteLength(f.body),
    'Cache-Control': pathOnly === '/pi.js' ? 'public, max-age=300' : 'no-store',
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'same-origin',
  });
  res.end(f.body);
}

// ---------------------------------------------------------------- router
const server = http.createServer(async (req, res) => {
  const url = req.url || '/';
  const pathOnly = url.split('?')[0];
  const ip = (req.headers['x-forwarded-for'] || '').toString().split(',')[0].trim() || req.socket.remoteAddress || '?';

  try {
    if (pathOnly.startsWith('/api/') && rateLimited(ip)) {
      return sendJson(res, 429, { error: 'too many requests, slow down' });
    }

    if (pathOnly === '/api/config' && req.method === 'GET') {
      return sendJson(res, 200, {
        network: CFG.network,
        // Sandbox mode is a client-side decision (see isSandboxHost in PI_JS).
        // Never advertise sandbox:true to a deployed app: Pi then routes the
        // payment to the sandbox environment and users cannot pay.
        sandbox: String(process.env.PI_SANDBOX || '') === '1',
        pricePi: CFG.pricePi,
        appName: 'دراسة جدوى',
      });
    }
    if (pathOnly === '/api/me' && req.method === 'POST') return apiMe(req, res);
    if (pathOnly === '/api/entitlement' && req.method === 'GET') return apiEntitlement(req, res);
    if (pathOnly === '/api/payments/approve' && req.method === 'POST') return apiApprove(req, res);
    if (pathOnly === '/api/payments/complete' && req.method === 'POST') return apiComplete(req, res);
    if (pathOnly.startsWith('/api/')) return sendJson(res, 404, { error: 'no such endpoint' });

    if (pathOnly === '/healthz') {
      return sendJson(res, 200, { ok: true, network: CFG.network, users: Object.keys(DB.users).length, paid: Object.keys(DB.entitlements).length });
    }

    if (pathOnly === '/validation-key.txt') {
      const key = PORTAL_VALIDATION_KEY || CFG.validationKey.trim();
      if (!key) {
        logLine('portal', 'validation-key.txt requested but VALIDATION_KEY is not set');
        res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
        return res.end('validation key not configured');
      }
      res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' });
      return res.end(key);
    }

    if (req.method !== 'GET' && req.method !== 'HEAD') {
      return sendJson(res, 405, { error: 'method not allowed' });
    }
    return serveInline(res, pathOnly);
  } catch (e) {
    logLine('error', 'unhandled: ' + (e && e.stack ? e.stack : e));
    if (!res.headersSent) sendJson(res, 500, { error: 'internal error' });
  }
});

// ---------------------------------------------------------------- start
loadDb();
server.listen(CFG.port, () => {
  logLine('start', 'listening on :' + CFG.port, { network: CFG.network, sandbox: !isProd, pricePi: CFG.pricePi, piBase: CFG.piBase, apiKey: CFG.apiKey ? 'set' : 'MISSING' });
  if (!CFG.apiKey) logLine('start', 'WARNING: PI_API_KEY is not set. Approve/complete will fail until you add it.');
  if (!CFG.validationKey.trim() && !PORTAL_VALIDATION_KEY) logLine('start', 'WARNING: VALIDATION_KEY is not set; /validation-key.txt will 404.');
});

process.on('SIGTERM', () => { writeChain.finally(() => process.exit(0)); });
process.on('SIGINT', () => { writeChain.finally(() => process.exit(0)); });
