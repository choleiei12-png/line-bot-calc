// LINE bot คำนวณเวร — ไม่ต้อง npm install (ใช้ Node 18+)
const http = require("http"), crypto = require("crypto"), fs = require("fs");
const SECRET = process.env.LINE_CHANNEL_SECRET, TOKEN = process.env.LINE_CHANNEL_ACCESS_TOKEN;
const FILE = process.env.DATA_FILE || "./data.json", PORT = process.env.PORT || 3000;
const MN = ["ม.ค.","ก.พ.","มี.ค.","เม.ย.","พ.ค.","มิ.ย.","ก.ค.","ส.ค.","ก.ย.","ต.ค.","พ.ย.","ธ.ค."];
const T0 = () => [["m","เวรเช้า","ช",800,"s"],["a","เวรบ่าย","บ",900,"s"],["n","เวรดึก","ด",1000,"s"],
  ["om","OT เช้า","OT",700,"o"],["oa","OT บ่าย","OT",900,"o"],["on","OT ดึก","OT",800,"o"],["x","OFF","OFF",0,"x"]]
  .map(([id,name,short,rate,kind]) => ({id,name,short,rate,kind}));
// เก็บข้อมูล: ถ้าตั้ง SUPABASE_URL + SUPABASE_KEY จะเก็บใน Supabase (ไม่หายตอน Render รีสตาร์ท) ไม่งั้นเก็บในไฟล์
const SB_URL = (process.env.SUPABASE_URL || "").replace(/\/$/, ""), SB_KEY = process.env.SUPABASE_KEY, useSB = !!(SB_URL && SB_KEY);
let DB = {}; if (!useSB) { try { DB = JSON.parse(fs.readFileSync(FILE, "utf8")); } catch {} }
const snap = {}; let chain = Promise.resolve();
async function sb(path, opts = {}) {
  const headers = { apikey: SB_KEY, "Content-Type": "application/json", ...(opts.headers || {}) };
  if (SB_KEY.startsWith("eyJ")) headers.Authorization = "Bearer " + SB_KEY;
  const r = await fetch(`${SB_URL}/rest/v1/${path}`, { ...opts, headers });
  if (!r.ok) throw new Error(`supabase ${r.status} ${await r.text()}`);
  return r;
}
async function loadDB() {
  if (!useSB) return;
  (await (await sb("bot_data?select=id,data")).json()).forEach(r => { DB[r.id] = r.data; snap[r.id] = JSON.stringify(r.data); });
  console.log("โหลดข้อมูลจาก Supabase " + Object.keys(DB).length + " บัญชี");
}
const save = () => {
  if (!useSB) { try { fs.writeFileSync(FILE, JSON.stringify(DB)); } catch (e) { console.error(e); } return; }
  Object.keys(DB).forEach(id => {
    const s = JSON.stringify(DB[id]); if (snap[id] === s) return; snap[id] = s;
    chain = chain.then(() => sb("bot_data?on_conflict=id", { method: "POST", headers: { Prefer: "resolution=merge-duplicates,return=minimal" }, body: JSON.stringify({ id, data: JSON.parse(s) }) }))
      .catch(e => { console.error("บันทึกไม่สำเร็จ จะลองใหม่ครั้งหน้า", e.message); delete snap[id]; });
  });
};
// ===== ทดลองใช้ฟรี: ผู้ใช้ใหม่ได้ TRIAL_DAYS วัน (ผู้ใช้เดิมที่ไม่มี sub = ใช้ได้ไม่จำกัด) · ต่ออายุโดยผู้ดูแล =====
const TRIAL_BONUS = 90, TRIAL_DAYS = (+process.env.TRIAL_DAYS || 30) + TRIAL_BONUS, ADMIN_IDS = (process.env.ADMIN_IDS || "").split(",").map(s => s.trim()).filter(Boolean);
const PAY_TEXT = process.env.PAY_TEXT || "วิธีต่ออายุ: โอนค่าบริการ แล้วส่งสลิปพร้อมรหัสสมาชิกให้ผู้ดูแล เมื่อตรวจสอบแล้วจะต่ออายุให้";
const genCode = () => { for (;;) { let c = ""; for (let i = 0; i < 6; i++) c += "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"[crypto.randomInt(32)]; if (!Object.values(DB).some(x => x.code === c)) return c; } };
const user = id => DB[id] || (DB[id] = { types: T0(), other: [], days: {}, code: genCode(), sub: { start: Date.now(), until: Date.now() + TRIAL_DAYS * 864e5, plan: "trial", warn: 99, welcomed: false, bonus: true } });
// ขยายช่วงทดลองใช้ +3 เดือนให้ผู้ใช้ทดลองเดิม (ทำครั้งเดียวต่อคน · คนที่หมดอายุแล้วนับใหม่จากวันนี้ · ไม่แตะสมาชิกที่จ่ายเงิน)
function extendTrials(now = Date.now()) {
  let n = 0;
  Object.values(DB).forEach(u => { const s = u.sub; if (!s || s.plan !== "trial" || s.bonus) return; s.until = Math.max(s.until, now) + TRIAL_BONUS * 864e5; s.bonus = true; s.warn = 99; n++; });
  if (n) { save(); console.log("ขยายช่วงทดลองใช้ " + n + " บัญชี"); }
}
const tok = u => u.token || (u.token = crypto.randomBytes(16).toString("hex"));
const byTok = t => Object.values(DB).find(u => u.token && u.token === t);
const COL = { m: "#19d3c5", a: "#f6c915", n: "#1f3b73", om: "#6b8cc0", oa: "#6b8cc0", on: "#6b8cc0", x: "#b9dfe0" };
const color = t => t.color || COL[t.id] || (t.kind === "o" ? "#17a589" : t.kind === "x" ? "#9a97b3" : "#e0457b");
const fmt = n => Math.round(n).toLocaleString("th-TH");
const pad = n => String(n).padStart(2, "0");
const alias = t => t.name.replace(/^เวร/, "") || t.name;
const bkk = now => { const d = new Date(now.getTime() + 7 * 36e5); return { Y: d.getUTCFullYear(), M: d.getUTCMonth(), D: d.getUTCDate(), H: d.getUTCHours(), I: d.getUTCMinutes() }; };
const key = (Y, M, d) => `${Y}-${pad(M + 1)}-${pad(d)}`;
const dim = (Y, M) => new Date(Y, M + 1, 0).getDate();
const find = (u, n) => { n = n.toLowerCase(); return u.types.find(t => [t.name, alias(t), t.short].some(x => x.toLowerCase() === n)); };

function calc(u, Y, M) {
  const r = { ns: 0, no: 0, nx: 0, ms: 0, mo: 0, bt: {} };
  for (let d = 1; d <= dim(Y, M); d++) (u.days[key(Y, M, d)] || []).forEach(id => {
    const t = u.types.find(x => x.id === id); if (!t) return;
    const b = r.bt[t.id] || (r.bt[t.id] = { n: 0, amt: 0 }); b.n++; b.amt += t.kind === "x" ? 0 : t.rate;
    if (t.kind === "x") r.nx++; else if (t.kind === "o") { r.no++; r.mo += t.rate; } else { r.ns++; r.ms += t.rate; }
  });
  r.oth = u.other.reduce((s, o) => s + o.amt, 0); r.total = r.ms + r.mo + r.oth; r.exp = (u.expense || []).reduce((s, o) => s + o.amt, 0); r.net = r.total - r.exp;
  const eb = ex(u); r.link = eb.link !== false; // true = เชื่อมกับปฏิทินค่าใช้จ่าย (ค่าเริ่มต้น) · false = แยกกัน
  r.calx = expMonth(eb, Y, M).total; r.incx = incMonth(eb, Y, M).total; // ยอดจริงฝั่งปฏิทินค่าใช้จ่าย
  r.cal = r.link ? r.calx : 0; r.inc = r.link ? r.incx : 0; r.budget = r.link ? eb.budget || 0 : 0; // ฝั่งเวรเห็นเฉพาะตอนเชื่อม
  r.spent = r2(r.exp + r.cal); r.left = r2(r.total + r.inc - r.spent);
  r.over = r.budget && r.cal > r.budget ? r2(r.cal - r.budget) : 0; r.bleft = r.budget ? r2(r.budget - r.cal) : 0; return r;
}
function monthData(u, Y, M) {
  const days = {}; for (let d = 1; d <= dim(Y, M); d++) { const a = u.days[key(Y, M, d)]; if (a && a.length) days[d] = a; }
  const notes = {}; for (let d = 1; d <= dim(Y, M); d++) { const n = (u.notes || {})[key(Y, M, d)]; if (n) notes[d] = n; }
  return { Y, M, days, notes, other: u.other, expense: u.expense || [], me: u.name || "", hosp: u.hosp || null, sum: calc(u, Y, M), types: u.types.map(t => ({ id: t.id, name: t.name, short: t.short, kind: t.kind, rate: t.rate, color: color(t) })) };
}
function parseDays(u, text, Y, M) {
  const names = []; u.types.forEach(t => [t.name, alias(t)].forEach(n => names.push([n.toLowerCase(), t.id])));
  names.sort((a, b) => b[0].length - a[0].length);
  const out = {};
  text.split("\n").forEach(line => {
    const m = line.trim().match(/^(?:วันที่\s*)?(\d{1,2})\s*[:.\-]?\s*(.+)$/); if (!m) return;
    const d = +m[1]; if (d < 1 || d > dim(Y, M)) return;
    let rest = m[2].toLowerCase(), ids = [];
    names.forEach(([n, id]) => { if (rest.includes(n)) { ids.push(id); rest = rest.split(n).join(" "); } });
    rest.split(/[\s,/+]+/).filter(Boolean).forEach(w => { const t = u.types.find(t => t.short.toLowerCase() === w); if (t) ids.push(t.id); });
    ids = [...new Set(ids)];
    if (ids.some(id => u.types.find(t => t.id === id).kind === "x")) ids = ids.filter(id => u.types.find(t => t.id === id).kind === "x").slice(0, 1);
    if (ids.length) out[d] = ids;
  });
  return out;
}
// ===== ค่าใช้จ่าย (ปฏิทินค่าใช้จ่าย) =====
const asking = new Map(); // id -> { t: เวลา, kind: "cal" | "sum", mo } ที่บอทถามว่าจะเลือกเวรหรือค่าใช้จ่าย (ไม่เก็บลงไฟล์)
const ASKSUM = "จะสรุปอะไร?\n1. สรุปเวร\n2. สรุปค่าใช้จ่าย\n\nพิมพ์ 1 หรือ 2 (หรือพิมพ์ เวร / ค่าใช้จ่าย)";
function shiftSummary(u, Y, mo) {
  const c = calc(u, Y, mo);
  return `สรุป ${MN[mo]} ${Y + 543}\nเวรปกติ ${c.ns} เวร: ${fmt(c.ms)}\nOT ${c.no} เวร: ${fmt(c.mo)}\nรายได้อื่น: ${fmt(c.oth)}\nวันหยุด ${c.nx} วัน\nรวม ${fmt(c.total)} บาท${c.inc ? `\nรายรับเพิ่มเติม ${fmtx(c.inc)} บาท` : ""}${c.exp ? `\nรายจ่ายประจำ ${fmt(c.exp)} บาท` : ""}${c.cal ? `\nค่าใช้จ่ายจากปฏิทิน ${fmtx(c.cal)} บาท` : ""}${c.spent || c.inc ? `\nยอดคงเหลือ ${fmtx(c.left)} บาท${c.left < 0 ? " ⚠ ติดลบ (ใช้เกินรายได้)" : ""}` : ""}${c.budget ? "\n" + budgetTxt(c.budget, c.cal) : ""}`;
}
const ASK = "จะใช้ปฏิทินอะไร?\n1. ปฏิทินเวร\n2. ปฏิทินค่าใช้จ่าย\n\nพิมพ์ 1 หรือ 2 (หรือพิมพ์ชื่อปฏิทินก็ได้)";
const C0 = () => [["b","อาหารเช้า","#f5b83d"],["l","อาหารกลางวัน","#ee8a4b"],["d","อาหารเย็น","#3b2fd8"],["n","มื้อดึก","#6b5bd6"],["k","เครื่องดื่ม","#17a589"],["s","ของว่าง","#e0457b"],["fu","ค่าน้ำมัน","#e5484d"],["tr","ค่าเดินทาง","#2e86c1"],["hh","ของใช้","#0ea5a4"],["o","ค่าใช้จ่ายอื่นๆ","#9a97b3"]].map(([id,name,color]) => ({id,name,color}));
const ex = u => {
  const e = u.exp || (u.exp = { cats: C0(), items: {}, budget: 0, v: 6 });
  if (!e.v) { // ย้ายจากชุดหมวดรุ่นแรก (อาหาร/เดินทาง/ของใช้/ที่พัก/อื่นๆ) มาเป็นประเภทอาหาร
    if (e.cats.length === 5 && ["f","t","g","h","o"].every((id, i) => e.cats[i].id === id)) {
      e.cats = C0(); Object.keys(e.items).forEach(k => e.items[k].forEach(x => { x.c = x.c === "f" ? "l" : ""; }));
    }
    e.v = 2;
  }
  if (e.v < 3) { // เพิ่มประเภท "ค่าใช้จ่ายอื่นๆ" ให้ผู้ใช้เดิม
    if (!e.cats.some(c => c.id === "o" || /อื่น/.test(c.name))) e.cats.push({ id: "o", name: "ค่าใช้จ่ายอื่นๆ", color: "#9a97b3" });
    e.v = 3;
  }
  if (e.v < 4) { // เพิ่มประเภท "ค่าน้ำมัน" และ "ค่าเดินทาง" ให้ผู้ใช้เดิม (ข้ามถ้ามีหมวดชื่อนี้อยู่แล้ว)
    [["fu", "ค่าน้ำมัน", "#e5484d"], ["tr", "ค่าเดินทาง", "#2e86c1"]].forEach(([id, name, color]) => {
      if (e.cats.some(c => c.id === id) || findCat(e, name.replace(/^ค่า/, ""))) return;
      const at = e.cats.findIndex(c => c.id === "o"); e.cats.splice(at < 0 ? e.cats.length : at, 0, { id, name, color });
    });
    e.v = 4;
  }
  if (e.v < 5) { // เพิ่มประเภท "ของใช้" (ใช้บันทึกค่าใช้จ่ายตอนกด ซื้อแล้ว ในรายการของใช้)
    if (!e.cats.some(c => c.id === "hh") && !findCat(e, "ของใช้")) { const at = e.cats.findIndex(c => c.id === "o"); e.cats.splice(at < 0 ? e.cats.length : at, 0, { id: "hh", name: "ของใช้", color: "#0ea5a4" }); }
    e.v = 5;
  }
  if (e.v < 6) { // เพิ่มประเภท "มื้อดึก" ให้ผู้ใช้เดิม (เลือกมื้อตามเวลาอัตโนมัติ)
    if (!e.cats.some(c => c.id === "n") && !findCat(e, "ดึก")) { const at = e.cats.findIndex(c => c.id === "d"); e.cats.splice(at < 0 ? e.cats.length : at + 1, 0, { id: "n", name: "มื้อดึก", color: "#6b5bd6" }); }
    e.v = 6;
  }
  if (!e.meal) e.meal = { b: 360, l: 720, d: 960, n: 1141 }; // นาทีที่แต่ละมื้อเริ่ม: เช้า 06:00 · กลางวัน 12:00 · เย็น 16:00 · มื้อดึก 19:01 (ก่อนเช้า = มื้อดึก)
  if (!e.zero) e.zero = {}; // วันที่ระบุว่าไม่มีค่าใช้จ่าย (ยอด 0)
  return e;
};
const NOCAT = { id: "", name: "ไม่มีหมวด", color: "#9a97b3" };
const catOf = (e, id) => e.cats.find(c => c.id === id) || NOCAT;
const findCat = (e, n) => { n = n.toLowerCase(); return e.cats.find(c => { const x = c.name.toLowerCase(); return x === n || x.replace(/^(อาหาร|ค่าใช้จ่าย|ค่า|มื้อ)/, "") === n || (n === "อื่น" && x === "ค่าใช้จ่ายอื่นๆ"); }); }; // พิมพ์ "เช้า" ได้เท่ากับ "อาหารเช้า"
const r2 = n => Math.round(n * 100) / 100;
const budgetTxt = (b, spent) => b ? (spent > b ? `⚠ เกินงบ ${fmtx(spent - b)} บาท (งบ ${fmtx(b)})` : `งบ ${fmtx(b)} · ยอดคงเหลือ ${fmtx(b - spent)} บาท`) : "";
const fmtx = n => (+n).toLocaleString("th-TH", { maximumFractionDigits: 2 });
const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
const PAL = ["#e0457b","#17a589","#f5b83d","#3b2fd8","#ee8a4b","#8e44ad","#2e86c1","#7f8c8d"];
function calReply(u, base, kind) {
  const l = tok(u); save();
  return (kind === "exp" ? "ปฏิทินค่าใช้จ่ายของคุณ\n" : "ปฏิทินเวรของคุณ\n") + `${base}/c/${l}${kind === "exp" ? "?v=exp" : ""}\n(ลิงก์ส่วนตัว ใครมีลิงก์ก็ดูและแก้ได้ อย่าแชร์)`;
}
function addCat(e, name, color) {
  name = String(name || "").trim().slice(0, 20); if (!name) return { err: "ต้องใส่ชื่อหมวด" };
  if (findCat(e, name)) return { err: "มีหมวดนี้แล้ว" };
  if (e.cats.length >= 30) return { err: "มีหมวดได้สูงสุด 30 หมวด" };
  const c = { id: "c" + newId(), name, color: /^#[0-9a-f]{6}$/i.test(color) ? color : PAL[e.cats.length % PAL.length] };
  e.cats.push(c); return { ok: c };
}
function addExp(e, k, cat, amt, note, t) {
  amt = Math.min(1e8, r2(+amt)); if (!(amt > 0)) return { err: "ต้องใส่จำนวนเงินมากกว่า 0" };
  const list = e.items[k] || (e.items[k] = []);
  if (list.length >= 100) return { err: "วันนี้มีรายการเยอะเกินไป (สูงสุด 100)" };
  const item = { i: newId(), c: cat, a: amt, n: String(note || "").trim().slice(0, 120) }; if (t != null) item.t = t; // t = เวลาที่จด (นาทีนับจากเที่ยงคืน)
  list.push(item);
  if (e.zero) delete e.zero[k];
  return { ok: true, item };
}
// ===== ช่วงเวลามื้ออาหาร (เลือกมื้ออัตโนมัติตามเวลาที่จด · เลือกเอง/แก้เวลาได้) =====
const hm = n => `${pad(Math.floor(n / 60))}:${pad(n % 60)}`;
const mealId = (e, min) => { const m = e.meal; return min >= m.n || min < m.b ? "n" : min >= m.d ? "d" : min >= m.l ? "l" : "b"; };
const mealCat = (e, now) => { if (e.mealAuto === false) return ""; const { H, I } = bkk(now), id = mealId(e, H * 60 + I); return e.cats.some(c => c.id === id) ? id : ""; };
const mealTxt = e => { const m = e.meal; return `เช้า ${hm(m.b)}–${hm(m.l - 1)}\nกลางวัน ${hm(m.l)}–${hm(m.d - 1)}\nเย็น ${hm(m.d)}–${hm(m.n - 1)}\nมื้อดึก ${hm(m.n)}–${hm(m.b - 1)}`; };
function parseHM(v) {
  if (typeof v === "number") return Number.isInteger(v) && v >= 0 && v < 1440 ? v : null;
  const m = String(v == null ? "" : v).trim().match(/^(\d{1,2})(?:[:.](\d{2}))?$/); if (!m) return null;
  const h = +m[1], mi = +(m[2] || 0); return h < 24 && mi < 60 ? h * 60 + mi : null;
}
function setMeal(e, b) {
  if (b.reset) { e.meal = { b: 360, l: 720, d: 960, n: 1141 }; e.mealAuto = true; return { ok: true }; }
  const m = Object.assign({}, e.meal);
  for (const k of ["b", "l", "d", "n"]) if (b[k] !== undefined && b[k] !== "") { const v = parseHM(b[k]); if (v === null) return { err: "รูปแบบเวลาไม่ถูกต้อง (เช่น 06:00)" }; m[k] = v; }
  if (!(m.b < m.l && m.l < m.d && m.d < m.n)) return { err: "เวลาต้องเรียงจาก เช้า → กลางวัน → เย็น → มื้อดึก (ก่อนเวลาเช้าถือเป็นมื้อดึก)" };
  e.meal = m; if (b.auto !== undefined) e.mealAuto = !!b.auto; return { ok: true };
}
function findItem(e, id) { for (const k of Object.keys(e.items)) { const x = e.items[k].find(i => i.i === id); if (x) return { k, x }; } return null; }
const itemTxt = (e, k, x) => `${x.n || "(ไม่ระบุเมนู)"} ฿${fmtx(x.a)} · ${catOf(e, x.c).name} (${fd(k)}${x.t != null ? " " + hm(x.t) : ""})`;
// การ์ด "จดสำเร็จ" (LINE Flex Message) — ปุ่ม ✏️ แก้ไข / ✕ ลบ ส่งกลับเป็น postback
const PINK = "#D6336C";
function expCard(u, k, x, o = {}) {
  const e = ex(u), c = catOf(e, x.c), [yy, mo, dd] = k.split("-").map(Number), mm = expMonth(e, yy, mo - 1), tot = mm.by[x.c] || 0;
  const when = `${dd} ${MN[mo - 1]} ${yy + 543}` + (x.t != null ? ` ${hm(x.t)}` : ""), nm = x.n || "(ไม่ระบุเมนู)";
  const btn = (ic, bg, fg, label, data, shown) => ({ type: "box", layout: "vertical", flex: 0, width: "34px", height: "34px", backgroundColor: bg, cornerRadius: "md", justifyContent: "center",
    action: { type: "postback", label, data, displayText: shown.slice(0, 300) }, contents: [{ type: "text", text: ic, size: "sm", align: "center", color: fg }] });
  const body = [
    { type: "box", layout: "horizontal", spacing: "sm", alignItems: "center", contents: [
      { type: "box", layout: "vertical", flex: 0, backgroundColor: PINK, cornerRadius: "lg", paddingTop: "2px", paddingBottom: "2px", paddingStart: "10px", paddingEnd: "10px", contents: [{ type: "text", text: "รายจ่าย", size: "xs", weight: "bold", color: "#ffffff" }] },
      { type: "text", text: "- " + c.name, size: "md", weight: "bold", flex: 1, wrap: true, color: "#1F2A44" }] },
    { type: "text", text: when, size: "xs", color: "#6B7280" }];
  if (o.auto) body.push({ type: "text", text: `🕒 จัดเป็น “${c.name}” ให้อัตโนมัติตามเวลา · แตะ ✏️ เพื่อเปลี่ยน`, size: "xxs", color: "#8A6D1D", wrap: true });
  body.push(
    { type: "box", layout: "horizontal", spacing: "sm", alignItems: "center", margin: "sm", contents: [
      { type: "text", text: nm, size: "lg", flex: 1, wrap: true, color: "#1F2A44" },
      { type: "text", text: "฿" + fmtx(x.a), size: "lg", weight: "bold", color: PINK, flex: 0 },
      btn("✏️", "#EEF1F5", "#1F2A44", "แก้ไข", `แก้ไขรายการ ${x.i}`, `แก้ไข ${nm} ฿${fmtx(x.a)}`),
      btn("✕", "#FDE8EA", "#E5484D", "ลบ", `ลบรายการ ${x.i}`, `ลบ ${nm} ฿${fmtx(x.a)}`)] },
    { type: "separator", margin: "md", color: "#1F2A44" },
    { type: "box", layout: "horizontal", margin: "md", contents: [
      { type: "text", text: c.name, weight: "bold", size: "lg", flex: 1, gravity: "center", wrap: true, color: "#1F2A44" },
      { type: "box", layout: "vertical", flex: 0, contents: [
        { type: "text", text: "฿" + fmtx(tot), size: "lg", weight: "bold", color: PINK, align: "end" },
        { type: "box", layout: "vertical", height: "4px", margin: "xs", backgroundColor: PINK, cornerRadius: "md", contents: [{ type: "filler" }] }] }] },
    { type: "text", text: `รอบรวม: รายเดือน (${MN[mo - 1]} ${yy + 543})`, size: "xs", color: "#6B7280", align: "end", margin: "md" });
  const title = o.title || "จดสำเร็จ ✅";
  return { alt: `${title.replace(" ✅", "")}: ${nm} ฿${fmtx(x.a)} (${c.name})`, flex: { type: "bubble", size: "mega",
    header: { type: "box", layout: "horizontal", backgroundColor: "#FBF3E1", paddingAll: "18px", alignItems: "center", contents: [
      { type: "box", layout: "vertical", flex: 1, contents: [
        { type: "text", text: title, weight: "bold", size: "xl", color: "#1F2A44" },
        { type: "text", text: "อย่าลืมตรวจรายการที่จดด้วยนะ", size: "xs", color: "#4A4F5C", wrap: true, margin: "md" }] },
      { type: "text", text: "🧾", size: "4xl", flex: 0, gravity: "center" }] },
    body: { type: "box", layout: "vertical", spacing: "md", paddingAll: "18px", contents: body } } };
}
// การ์ด "จดสำเร็จ" ของปฏิทินเวร — หน้าตาเดียวกับ expCard (ปุ่ม ✏️ แก้ไข / ✕ ลบ ส่งกลับเป็น postback)
function shiftCard(u, Y, M, ds, o = {}) {
  const c = calc(u, Y, M), tag = `${MN[M]} ${Y + 543}`, SHOW = 12;
  const btn = (ic, bg, fg, label, data, shown) => ({ type: "box", layout: "vertical", flex: 0, width: "34px", height: "34px", backgroundColor: bg, cornerRadius: "md", justifyContent: "center",
    action: { type: "postback", label, data, displayText: shown.slice(0, 300) }, contents: [{ type: "text", text: ic, size: "sm", align: "center", color: fg }] });
  const body = [
    { type: "box", layout: "horizontal", spacing: "sm", alignItems: "center", contents: [
      { type: "box", layout: "vertical", flex: 0, backgroundColor: PINK, cornerRadius: "lg", paddingTop: "2px", paddingBottom: "2px", paddingStart: "10px", paddingEnd: "10px", contents: [{ type: "text", text: "ลงเวร", size: "xs", weight: "bold", color: "#ffffff" }] },
      { type: "text", text: `- ${ds.length} วัน`, size: "md", weight: "bold", flex: 1, wrap: true, color: "#1F2A44" }] },
    { type: "text", text: tag, size: "xs", color: "#6B7280" }];
  ds.slice(0, SHOW).forEach(d => {
    const k = key(Y, M, d), a = ofMember(u, k), off = a.length > 0 && a.every(t => t.kind === "x");
    const pay = a.reduce((s, t) => s + (t.kind === "x" ? 0 : t.rate), 0), nm = a.map(alias).join("+") || "-", dl = `${d} ${MN[M]}`;
    body.push({ type: "box", layout: "horizontal", spacing: "sm", alignItems: "center", margin: "sm", contents: [
      { type: "box", layout: "vertical", flex: 1, contents: [
        { type: "text", text: nm, size: "lg", wrap: true, color: "#1F2A44" },
        { type: "text", text: dl + (a.some(t => t.kind === "o") ? " · OT" : ""), size: "xs", color: "#6B7280" }] },
      { type: "text", text: off ? "หยุด" : "฿" + fmt(pay), size: "lg", weight: "bold", color: off ? "#6B7280" : PINK, flex: 0 },
      btn("✏️", "#EEF1F5", "#1F2A44", "แก้ไข", `แก้เวรวัน ${k}`, `แก้เวร ${dl}`),
      btn("✕", "#FDE8EA", "#E5484D", "ลบ", `ลบเวรวัน ${k}`, `ลบเวร ${dl}`)] });
  });
  if (ds.length > SHOW) body.push({ type: "text", text: `…และอีก ${ds.length - SHOW} วัน (พิมพ์ ตาราง เพื่อดูทั้งหมด)`, size: "xs", color: "#6B7280", margin: "sm" });
  if (o.warn) body.push({ type: "text", text: o.warn, size: "xs", color: "#B45309", wrap: true, margin: "sm" });
  body.push(
    { type: "separator", margin: "md", color: "#1F2A44" },
    { type: "box", layout: "horizontal", margin: "md", contents: [
      { type: "text", text: "รายได้เดือนนี้", weight: "bold", size: "lg", flex: 1, gravity: "center", wrap: true, color: "#1F2A44" },
      { type: "box", layout: "vertical", flex: 0, contents: [
        { type: "text", text: "฿" + fmt(c.total), size: "lg", weight: "bold", color: PINK, align: "end" },
        { type: "box", layout: "vertical", height: "4px", margin: "xs", backgroundColor: PINK, cornerRadius: "md", contents: [{ type: "filler" }] }] }] },
    { type: "text", text: `รอบรวม: รายเดือน (${tag})`, size: "xs", color: "#6B7280", align: "end", margin: "md" });
  const title = o.title || "จดสำเร็จ ✅";
  return { alt: `${title.replace(" ✅", "")}: ${ds.length} วัน (${tag}) รายได้เดือนนี้ ฿${fmt(c.total)}`, flex: { type: "bubble", size: "mega",
    header: { type: "box", layout: "horizontal", backgroundColor: "#FBF3E1", paddingAll: "18px", alignItems: "center", contents: [
      { type: "box", layout: "vertical", flex: 1, contents: [
        { type: "text", text: title, weight: "bold", size: "xl", color: "#1F2A44" },
        { type: "text", text: "อย่าลืมตรวจเวรที่จดด้วยนะ", size: "xs", color: "#4A4F5C", wrap: true, margin: "md" }] },
      { type: "text", text: "🗓", size: "4xl", flex: 0, gravity: "center" }] },
    body: { type: "box", layout: "vertical", spacing: "md", paddingAll: "18px", contents: body } } };
}
// ===== การ์ดสรุป (LINE Flex) — แปลงข้อความสรุปเป็นกรอบหน้าตาเดียวกับการ์ด "จดสำเร็จ" =====
function sumCard(text) {
  const L = String(text).trim().split("\n"); if (L.length < 2) return text; // ข้อความบรรทัดเดียว (เช่น แจ้งข้อผิดพลาด) ส่งแบบเดิม
  const title = L.shift().trim().slice(0, 100), INK = "#1F2A44", MUTE = "#6B7280";
  const txt = (t, o = {}) => Object.assign({ type: "text", text: t, size: "sm", color: INK, wrap: true }, o);
  const pair = (a, b, o = {}, bo = {}) => ({ type: "box", layout: "horizontal", spacing: "md", contents: [txt(a, Object.assign({ flex: 1 }, o)), txt(b, Object.assign({ flex: 0, align: "end", weight: "bold", color: PINK, wrap: false }, bo))] });
  const rows = []; let gap = false;
  for (const raw of L) {
    const line = raw.trim(); if (!line) { gap = rows.length > 0; continue; }
    if (gap) { rows.push({ type: "separator", margin: "md", color: "#D9DCE3" }); gap = false; }
    const warn = line.includes("⚠") ? { color: "#E5484D", weight: "bold" } : {};
    const sub = /^([•\-☐]|\d+\.\s)/.test(line);
    let m;
    if (sub && (m = line.match(/^(.+?)\s+(\d[\d,]*(?:\.\d+)?(?:\s*บาท)?)$/))) rows.push(pair(m[1], m[2], { color: MUTE }, { color: INK, weight: "regular" }));
    else if (!sub && (m = line.match(/^(รวม[^\d=:]*?)\s+(\d[\d,.]*\s*บาท)$/))) rows.push(pair(m[1], m[2], { weight: "bold", size: "md" }, { size: "lg" }));
    else if (!sub && (m = line.match(/^(.{1,40}?)(?::| —)\s+(.{1,20})$/))) rows.push(pair(m[1], m[2], warn, warn.color ? warn : {}));
    else rows.push(txt(line, sub ? Object.assign({ color: MUTE }, warn) : warn));
  }
  const icon = /ของ|ซื้อ/.test(title) ? "📦" : /เวร/.test(title) ? "🗓" : /จ่าย|ยอดเงิน/.test(title) ? "💰" : "📊";
  const PER = 50, pages = [];
  for (let i = 0; i < rows.length; i += PER) pages.push(rows.slice(i, i + PER));
  const bubbles = pages.map((p, i) => ({ type: "bubble", size: "mega",
    header: { type: "box", layout: "horizontal", backgroundColor: "#FBF3E1", paddingAll: "18px", alignItems: "center", spacing: "md", contents: [
      txt(title + (pages.length > 1 ? ` (${i + 1}/${pages.length})` : ""), { weight: "bold", size: "lg", flex: 1 }), txt(icon, { size: "3xl", flex: 0, wrap: false })] },
    body: { type: "box", layout: "vertical", spacing: "sm", paddingAll: "18px", contents: p } }));
  const flex = bubbles.length > 1 ? { type: "carousel", contents: bubbles } : bubbles[0];
  // LINE จำกัดขนาดการ์ด — ถ้ายาวเกินให้ส่งเป็นข้อความธรรมดาแทน (ส่งไม่หาย)
  if (bubbles.length > 12 || bubbles.some(b => Buffer.byteLength(JSON.stringify(b)) > 29000) || Buffer.byteLength(JSON.stringify(flex)) > 49000) return text;
  return { alt: title, flex, text };
}
const sentAt = new Map(); // กันกดส่งการ์ดจากหน้าเว็บรัวๆ (ข้อความ push มีโควตา)
function expMonth(e, Y, M) {
  const by = {}, days = {}, menus = {}, zero = []; let total = 0, n = 0;
  for (let d = 1; d <= dim(Y, M); d++) {
    const k = key(Y, M, d), l = e.items[k]; if (!l || !l.length) { if (e.zero && e.zero[k]) zero.push(d); continue; }
    days[d] = l; l.forEach(x => { by[x.c] = (by[x.c] || 0) + x.a; const mm = menus[x.c] || (menus[x.c] = {}), nm = (x.n || "").trim(); mm[nm] = r2((mm[nm] || 0) + x.a); total += x.a; n++; });
  }
  return { days, by, menus, zero, total: r2(total), n };
}
// ===== รายรับเพิ่มเติมรายเดือน (บวกเข้ายอดเงินของเดือนนั้น เช่น โบนัส เบี้ยเลี้ยง ขายของ) =====
const incKey = (Y, M) => `${Y}-${pad(M + 1)}`;
function incMonth(e, Y, M) {
  const list = (e.inc && e.inc[incKey(Y, M)]) || [];
  return { list, total: r2(list.reduce((s, x) => s + x.a, 0)) };
}
function addInc(e, Y, M, amt, note) {
  amt = Math.min(1e8, r2(+amt)); if (!(amt > 0)) return { err: "ต้องใส่จำนวนเงินมากกว่า 0" };
  if (!e.inc) e.inc = {};
  const l = e.inc[incKey(Y, M)] || (e.inc[incKey(Y, M)] = []);
  if (l.length >= 50) return { err: "เดือนนี้มีรายรับเพิ่มเติมเยอะเกินไป (สูงสุด 50 รายการ)" };
  l.push({ i: newId(), a: amt, n: String(note || "").trim().slice(0, 40) });
  return { ok: true };
}
function delInc(e, Y, M, id) {
  const k = incKey(Y, M), l = ((e.inc && e.inc[k]) || []).filter(x => x.i !== id);
  if (l.length) e.inc[k] = l; else if (e.inc) delete e.inc[k];
}
// ยอดเงินฝั่งปฏิทินค่าใช้จ่าย: เชื่อม = รวมรายได้เวร+รายจ่ายประจำ · แยก = เฉพาะรายรับที่ใส่ − ค่าใช้จ่ายในปฏิทิน
function balOf(u, Y, M) {
  const c = calc(u, Y, M);
  return c.link ? { link: true, shift: c.total, inc: c.incx, fixed: c.exp, spent: c.calx, left: c.left }
    : { link: false, shift: 0, inc: c.incx, fixed: 0, spent: c.calx, left: r2(c.incx - c.calx) };
}
function balText(u, Y, M) {
  const b = balOf(u, Y, M), l = incMonth(ex(u), Y, M).list, ik = b.link ? "รายรับเพิ่มเติม" : "รายรับ";
  return `ยอดเงิน ${MN[M]} ${Y + 543}${b.link ? "" : " (แยกจากปฏิทินเวร)"}`
    + (b.link ? `\nรายได้จากเวร/รายได้อื่น ${fmtx(b.shift)} บาท` : "")
    + (b.inc || !b.link ? `\n${ik} +${fmtx(b.inc)} บาท` + l.map((x, i) => `\n  ${i + 1}. ${x.n || "ไม่ระบุ"} ${fmtx(x.a)}`).join("") : "")
    + (b.fixed ? `\nรายจ่ายประจำ −${fmtx(b.fixed)} บาท` : "") + (b.spent ? `\nค่าใช้จ่ายจากปฏิทิน −${fmtx(b.spent)} บาท` : "")
    + `\nยอดคงเหลือ ${fmtx(b.left)} บาท${b.left < 0 ? " ⚠ ติดลบ (ใช้เกินรายได้)" : ""}`
    + (b.left < 0 ? "\n\nได้เงินเพิ่ม? พิมพ์ เช่น รายรับ 500 โบนัส เพื่อบวกเข้ายอดเดือนนี้" : "");
}
// ===== ของใช้ในบ้าน: ต้องซื้อ / ยังมีอยู่ (ราคาปกติ / ราคาโปร, ราคานี้ได้กี่ชิ้น, จำนวนที่มีเป็นชิ้น) =====
const G0 = () => [["bath", "ของใช้ในห้องน้ำ"], ["kit", "ของใช้ในครัว"], ["oth", "ของใช้อื่นๆ"]].map(([id, name]) => ({ id, name }));
const S0 = () => [["bath", "สบู่", "ชิ้น"], ["bath", "โฟมล้างหน้า", "ชิ้น"], ["bath", "ยาสีฟัน", "ชิ้น"], ["kit", "น้ำแพ็ค", "แพ็ค"], ["kit", "ข้าว", "ชิ้น"], ["kit", "มาม่า", "แพ็ค"], ["kit", "ไข่", "แพ็ค"]]
  .map(([g, name, un]) => ({ id: newId(), name, g, st: "have", p: 0, pc: 1, pr: 0, prc: 1, pm: "n", un, q: 1, h: null, hk: 1 }));
// p/pc = ราคาปกติ และราคานี้ได้กี่ชิ้น, pr/prc = ราคาโปร และได้กี่ชิ้น, pm = ราคาที่ใช้คิดยอด (n ปกติ / p โปร), q = จำนวนที่ต้องซื้อ (หน่วย un), h = จำนวนที่มีอยู่ (นับเป็นหน่วย cu)
const UNITS = ["ชิ้น", "ขวด", "แพ็ค", "กล่อง", "หลอด"], cuOf = i => (i && UNITS.includes(i.cu)) ? i.cu : "ชิ้น"; // un = หน่วยที่ซื้อ/ราคา · cu = หน่วยนับจำนวนที่มี (ชิ้น ขวด แพ็ค กล่อง หลอด)
const norm = i => { if (!UNITS.includes(i.cu)) i.cu = "ชิ้น"; if (i.h === undefined) i.h = 0; if (i.hk === undefined) { i.hk = 1; if (i.h === 0 && i.st !== "buy") i.h = null; } if (i.pc === undefined) i.pc = 1; if (i.pr === undefined) { i.pr = 0; i.prc = 1; i.pm = "n"; } return i; };
const stk = u => { const e = ex(u); if (!e.stock) { e.stock = { groups: G0(), items: S0() }; save(); } e.stock.items.forEach(norm); return e.stock; };
const ep = i => (i.pm === "p" && i.pr > 0) ? { p: i.pr, c: i.prc || 1, promo: true } : { p: i.p, c: i.pc || 1, promo: false };
const buyTotal = s => r2(s.items.filter(i => i.st === "buy").reduce((t, i) => t + ep(i).p * i.q, 0));
function stockData(u) {
  const s = stk(u), buy = s.items.filter(i => i.st === "buy");
  return { groups: s.groups, items: s.items, total: buyTotal(s), nbuy: buy.length, unpriced: buy.filter(i => !(ep(i).p > 0)).length };
}
const lvOf = h => h == null ? "u" : h <= 1 ? "r" : h === 2 ? "y" : "g";   // 0-1 แดง ควรซื้อ / 2 เหลือง ใกล้ซื้อ / 3+ เขียว พอใช้
const LVE = { r: "🔴 ควรซื้อ", y: "🟡 ใกล้ถึงเวลาซื้อ", g: "🟢 พอใช้", u: "⚪ ยังไม่ระบุจำนวน" };
function boardText(u) {
  const s = stk(u), by = { r: [], y: [], g: [], u: [] }; s.items.forEach(i => by[lvOf(i.h)].push(i));
  const it = i => `${i.name}${i.h == null ? "" : " " + i.h + " " + cuOf(i)}${i.st === "buy" ? " 🛒" : ""}`;
  const sec = (k, e, t) => by[k].length ? `${e} ${t} (${by[k].length}): ${by[k].sort((a, b) => (a.h ?? 0) - (b.h ?? 0)).map(it).join(", ")}` : null;
  return "📦 ของใช้ในบ้าน — เหลืออะไรบ้าง\n" + [sec("r", "🔴", "ควรซื้อ เหลือ 0–1"), sec("y", "🟡", "ใกล้ถึงเวลาซื้อ เหลือ 2"), sec("g", "🟢", "พอใช้ เหลือ 3 ขึ้นไป"), sec("u", "⚪", "ยังไม่ระบุจำนวน")].filter(Boolean).join("\n")
    + "\n\n(🛒 = อยู่ในรายการซื้อแล้ว) ลดของ: ใช้ ไข่ 2 · เติมของ: เติม ไข่ 6 · ตั้งจำนวน: ยังมี ไข่ 12";
}
const perPc = (p, c, u = "ชิ้น") => c > 1 ? ` (ได้ ${c} ${u} ≈${fmtx(p / c)}/${u})` : "";
const sline = i => { const e = ep(i); return `${i.name} ${i.q} ${i.un} — ` + (e.p > 0 ? `${e.promo ? "โปร " : ""}${fmtx(e.p)} บาท/${i.un}${perPc(e.p, e.c, cuOf(i))}${i.q > 1 ? ` = ${fmtx(e.p * i.q)}` : ""}` : "ยังไม่ใส่ราคา"); };
// ---- ไอคอนของใช้: จับคู่จากชื่อ (คำยาวสุดก่อน) หรือใช้ไอคอนที่ตั้งเอง ----
const ICOS = "🧼 สบู่|soap;🪥 ยาสีฟัน|แปรงสีฟัน|toothpaste;🧴 แชมพู|ครีมนวด|โฟมล้างหน้า|โฟม|เจลอาบน้ำ|เจล|โลชั่น|ครีม|แอลกอฮอล์|น้ำยาบ้วนปาก|ระงับกลิ่น|shampoo|lotion;🧻 ทิชชู่|กระดาษชำระ|กระดาษเช็ด|tissue;🪒 มีดโกน|ใบมีด;🌸 น้ำหอม|ผ้าอนามัย;🩹 พลาสเตอร์|ผ้าก๊อซ;💊 ยา|วิตามิน|พาราเซตามอล;😷 หน้ากาก;🧺 ผงซักฟอก|น้ำยาซักผ้า|ซักผ้า|ปรับผ้านุ่ม|ผ้าขนหนู|ผ้าเช็ดตัว|ไม้แขวน;🧽 น้ำยาล้างจาน|ล้างจาน|ฟองน้ำ|ใยขัด|ผ้าเช็ดจาน;🧹 ไม้กวาด|ไม้ถู|ถูพื้น|ที่โกยผง;🗑️ ถุงขยะ|ขยะ;💡 หลอดไฟ;🔋 ถ่าน|แบตเตอรี่|แบต;🕯️ เทียน;🍚 ข้าวสาร|ข้าวหอม|ข้าว;🍜 มาม่า|บะหมี่|เส้น|ก๋วยเตี๋ยว|ราเมน|วุ้นเส้น;🥚 ไข่;💧 น้ำดื่ม|น้ำแพ็ค|น้ำเปล่า|น้ำแร่|น้ำ;🍬 น้ำตาล;🧂 เกลือ|ผงปรุงรส|ซุป;🛢️ น้ำมันพืช|น้ำมันหอย|น้ำมัน;🐟 น้ำปลา|ปลากระป๋อง|ทูน่า|ปลา;🍶 ซีอิ๊ว|ซีอิ้ว|ซอสปรุงรส|ซอส|น้ำส้มสายชู;🌶️ พริก;🧅 หอมใหญ่|หอมแดง|หัวหอม;🧄 กระเทียม;🍋 มะนาว;🥛 นมสด|นมจืด|นม;☕ กาแฟ;🍵 ชา;🍞 ขนมปัง;🧈 เนย|มาการีน;🧀 ชีส;🥩 หมู|เนื้อ|สเต็ก|แฮม|ไส้กรอก|เบคอน;🍗 ไก่;🦐 กุ้ง|อาหารทะเล;🥬 ผักกาด|คะน้า|ผักบุ้ง|ผัก|กะหล่ำ;🥕 แครอท;🍅 มะเขือเทศ;🥔 มันฝรั่ง;🍌 กล้วย;🍊 ส้ม;🍎 แอปเปิ้ล|ผลไม้;🥭 มะม่วง;🍉 แตงโม;🥤 น้ำอัดลม|โค้ก|เป๊ปซี่|น้ำหวาน|แก้ว|ขวด;🧃 น้ำผลไม้|น้ำส้ม;🍺 เบียร์|เหล้า;🍪 ขนม|คุกกี้|บิสกิต;🍫 ช็อกโกแลต|ช็อกโก;🍦 ไอศกรีม;🌾 แป้ง|ข้าวโอ๊ต|ซีเรียล;🥫 อาหารกระป๋อง|กระป๋อง;🍽️ จาน|ชาม|ช้อน|ส้อม|ตะเกียบ;🐱 อาหารแมว|ทรายแมว|แมว;🐶 อาหารหมา|อาหารสุนัข|สุนัข|หมา;👶 ผ้าอ้อม|นมผง|เด็ก;✏️ ปากกา|ดินสอ;📄 กระดาษ|สมุด;🔧 ไขควง|ค้อน|เครื่องมือ;🦟 ยากันยุง|สเปรย์กันยุง|กันยุง";
const ICOL = ICOS.split(";").flatMap(s => { const k = s.indexOf(" "); return s.slice(k + 1).split("|").map(w => [w.toLowerCase(), s.slice(0, k)]); }).sort((a, b) => b[0].length - a[0].length);
const GICO = { bath: "🛁", kit: "🍳", oth: "📦" };
const icoAuto = (name, g) => { const n = String(name || "").toLowerCase(), m = ICOL.find(([w]) => n.includes(w)); return m ? m[1] : (GICO[g] || "📦"); };
const ico = i => i.ic || icoAuto(i.name, i.g);
// ---- สรุปของใช้ตามมุมมองที่เลือก (โค้ดชุดนี้ใช้ตรงกันทั้งบอทและหน้าเว็บ) ----
function stockRows(items, o) {
  const lv = h => h == null ? "u" : h <= 1 ? "r" : h === 2 ? "y" : "g", q = String(o.q || "").trim().toLowerCase(), f = o.f || "all";
  return o.view === "back" ? items.filter(i => (o.tab === "buy") === (i.st === "buy"))
    : items.filter(i => (f === "all" || lv(i.h) === f) && (!q || i.name.toLowerCase().includes(q))).sort((a, b) => (a.h ?? 0) - (b.h ?? 0));
}
function buildStockSummary(items, groups, o, today, H) {
  const { ep, fx, ico } = H, lvl = h => h == null ? "u" : h <= 1 ? "r" : h === 2 ? "y" : "g";
  const EM = { r: "🔴", y: "🟡", g: "🟢", u: "⚪" }, FL = { r: "🔴 ควรซื้อ", y: "🟡 ใกล้ซื้อ", g: "🟢 พอใช้", u: "⚪ ยังไม่ระบุ" };
  const GN = { bath: "🛁 ห้องน้ำ", kit: "🍳 ครัว", oth: "📦 อื่นๆ" }, f = o.f || "all", q = String(o.q || "").trim();
  const rows = stockRows(items, o); if (!rows.length) return "";
  const state = i => i.h == null ? "" : i.h === 0 ? "หมดแล้ว" : `เหลือ ${i.h} ${cuOf(i)}`;
  const byG = fn => groups.map(g => { const l = rows.filter(i => i.g === g.id); return l.length ? `${GN[g.id] || g.name} (${l.length})\n` + l.map(fn).join("\n") : ""; }).filter(Boolean).join("\n\n");
  const shop = i => { const e = ep(i), s = state(i); return `☐ ${ico(i)} ${i.name}${s ? ` — ${s}` : ""} → ซื้อ ${i.q} ${i.un}` + (e.p > 0 ? ` ≈ ${fx(e.p * i.q)} บาท${e.promo ? " (โปร)" : ""}` : " (ยังไม่ใส่ราคา)"); };
  const lst = i => `• ${ico(i)} ${i.name}${state(i) ? ` — ${state(i)}` : ""}`;
  const withLv = i => `${EM[lvl(i.h)]} ${ico(i)} ${i.name}${i.h == null ? "" : ` — มี ${i.h} ${cuOf(i)}`}`;
  let title, body, foot = "";
  if (q) { title = `🔍 ค้นหา "${q}"${o.view !== "back" && f !== "all" ? ` · ${FL[f]}` : ""}`; body = rows.map(withLv).join("\n"); }
  else if (o.view === "back" && o.tab === "buy") { title = "🛒 รายการที่ต้องซื้อ"; body = byG(shop); }
  else if (o.view === "back") { title = "✅ ของที่ยังมีอยู่"; body = byG(withLv); }
  else if (f === "r") { title = "🔴 ของที่ควรซื้อ (เหลือ 0–1)"; body = byG(shop); }
  else if (f === "y") { title = "🟡 ของที่ใกล้ถึงเวลาซื้อ (เหลือ 2)"; body = byG(lst); foot = "💡 เหลือน้อยแล้ว ควรเตรียมซื้อเร็วๆ นี้"; }
  else if (f === "g") { title = "🟢 ของที่ยังพอใช้ (เหลือ 3 ขึ้นไป)"; body = byG(lst); }
  else if (f === "u") { title = "⚪ ของที่ยังไม่ระบุจำนวน"; body = byG(lst); foot = "💡 ตั้งจำนวนที่หลังบ้าน หรือพิมพ์ ยังมี ไข่ 12 เพื่อให้สรุปแม่นขึ้น"; }
  else {
    const c = { r: 0, y: 0, g: 0, u: 0 }; rows.forEach(i => c[lvl(i.h)]++); title = "📦 สรุปของใช้ในบ้าน";
    const sec = (k, t) => { const l = rows.filter(i => lvl(i.h) === k); return l.length ? `${EM[k]} ${t} (${l.length})\n` + l.map(lst).join("\n") : ""; };
    body = `🔴 ${c.r} · 🟡 ${c.y} · 🟢 ${c.g}${c.u ? ` · ⚪ ${c.u}` : ""}\n\n` + [sec("r", "ควรซื้อ · เหลือ 0–1"), sec("y", "ใกล้ถึงเวลาซื้อ · เหลือ 2"), sec("g", "พอใช้ · เหลือ 3 ขึ้นไป"), sec("u", "ยังไม่ระบุจำนวน")].filter(Boolean).join("\n\n");
  }
  if (!q && ((o.view === "back" && o.tab === "buy") || (o.view !== "back" && f === "r"))) {
    const tot = rows.reduce((t, i) => t + ep(i).p * i.q, 0), np = rows.filter(i => !(ep(i).p > 0)).length;
    foot = tot > 0 ? `💰 รวมประมาณ ${fx(tot)} บาท` + (np ? ` (ยังไม่ใส่ราคา ${np} รายการ)` : "") : `💰 ยังไม่ใส่ราคา ${np} รายการ จึงยังคำนวณยอดรวมไม่ได้`;
  }
  return `${title}\n📅 ${today} · ${rows.length} รายการ\n\n${body}` + (foot ? `\n\n${foot}` : "");
}
const icv = v => Array.from(String(v || "").trim()).slice(0, 8).join("");
const sumStock = (u, o, now = new Date()) => { const s = stk(u), { Y, M, D } = bkk(now); return buildStockSummary(s.items, s.groups, o, shortHead(key(Y, M, D)), { ep, fx: fmtx, ico }); };
function stockText(u) {
  const s = stk(u), buy = s.items.filter(i => i.st === "buy"), have = s.items.filter(i => i.st !== "buy"), np = buy.filter(i => !(ep(i).p > 0)).length;
  const gname = id => (s.groups.find(g => g.id === id) || { name: "อื่นๆ" }).name.replace(/^ของใช้(ใน)?/, "");
  const byg = s.groups.map(g => [g, have.filter(i => i.g === g.id)]).filter(([, l]) => l.length).map(([g, l]) => `${gname(g.id)}: ${l.map(i => i.name + (i.h > 0 ? ` ${i.h} ${cuOf(i)}` : "")).join(", ")}`).join("\n");
  return `🛒 ต้องซื้อ (${buy.length})\n` + (buy.length ? buy.map(i => "• " + sline(i)).join("\n") + `\nรวมประมาณ ${fmtx(buyTotal(s))} บาท` + (np ? ` (ยังไม่ใส่ราคา ${np} รายการ)` : "") : "ไม่มี")
    + `\n\n✅ ยังมีอยู่ (${have.length})\n${byg || "ไม่มี"}\n\nพิมพ์: หมด ไข่ 2 / ซื้อแล้ว ไข่ / ราคา ไข่ 120 แพ็ค 30 (30 = ได้กี่หน่วยนับ) / โปร ไข่ 100 แพ็ค 30 / ใช้ราคาโปร ไข่ / เพิ่มของ ครัว น้ำตาล 30 / ยังมี ไข่ 12 / จำนวน ไข่ 3 / หน่วยนับ น้ำ ขวด / ลบของ ไข่`;
}
function sfind(s, q) {
  q = q.trim().toLowerCase(); const ex1 = s.items.filter(i => i.name.toLowerCase() === q); if (ex1.length === 1) return ex1[0];
  const part = s.items.filter(i => i.name.toLowerCase().includes(q)); return part.length === 1 ? part[0] : null;
}
function stockOp(u, b, now) {
  const s = stk(u), it = s.items.find(i => i.id === b.id);
  const nm = v => String(v || "").trim().slice(0, 30), mny = v => Math.min(1e6, Math.max(0, r2(+v || 0))), pcs = v => Math.min(9999, Math.max(1, Math.round(+v) || 1));
  const un = v => { v = String(v || "").trim(); if (v === "แพค") v = "แพ็ค"; return UNITS.includes(v) ? v : "ชิ้น"; }, qy = v => Math.min(999, Math.max(1, Math.round(+v) || 1)), gp = v => s.groups.some(g => g.id === v) ? v : "oth", hq = v => Math.min(9999, Math.max(0, Math.round(+v) || 0));
  const dup = (name, self) => s.items.some(i => i !== self && i.name.toLowerCase() === name.toLowerCase());
  if (b.op === "sadd") {
    const name = nm(b.name); if (!name) return { err: "ต้องใส่ชื่อของ" };
    if (dup(name)) return { err: `มี "${name}" ในรายการแล้ว` };
    if (s.items.length >= 200) return { err: "รายการเต็ม (สูงสุด 200 รายการ)" };
    const pr = mny(b.pr);
    s.items.push({ id: newId(), name, g: gp(b.g), st: b.st === "buy" ? "buy" : "have", p: mny(b.p), pc: pcs(b.pc), pr, prc: pcs(b.prc), pm: pr > 0 && b.pm !== "n" ? "p" : "n", un: un(b.un), cu: un(b.cu), ic: icv(b.ic), q: qy(b.q), h: (b.h === undefined || b.h === "") ? (b.st === "buy" ? 0 : null) : hq(b.h), hk: 1 });
    return { ok: `เพิ่ม ${name} แล้ว` };
  }
  if (!it) return { err: "ไม่พบรายการนี้" };
  if (b.op === "supd") {
    if (b.name !== undefined) { const name = nm(b.name); if (!name) return { err: "ต้องใส่ชื่อของ" }; if (dup(name, it)) return { err: `มี "${name}" ในรายการแล้ว` }; it.name = name; }
    if (b.g !== undefined) it.g = gp(b.g);
    if (b.p !== undefined) it.p = mny(b.p);
    if (b.pc !== undefined) it.pc = pcs(b.pc);
    if (b.pr !== undefined) { const old = it.pr; it.pr = mny(b.pr); if (!(it.pr > 0)) it.pm = "n"; else if (!(old > 0)) it.pm = "p"; }
    if (b.prc !== undefined) it.prc = pcs(b.prc);
    if (b.pm !== undefined) it.pm = b.pm === "p" && it.pr > 0 ? "p" : "n";
    if (b.un !== undefined) it.un = un(b.un);
    if (b.cu !== undefined) { const old = cuOf(it); it.cu = un(b.cu); if (b.un === undefined && it.un === old) it.un = it.cu; } // หน่วยซื้อ (ต้องซื้อ/ราคา) ตามหน่วยนับ ถ้าเดิมเป็นหน่วยเดียวกัน
    if (b.q !== undefined) it.q = qy(b.q);
    if (b.ic !== undefined) it.ic = icv(b.ic);
    if (b.h !== undefined) it.h = (b.h === "" || b.h === null) ? null : hq(b.h);
    return { ok: "บันทึกแล้ว" };
  }
  if (b.op === "sst") { it.st = b.st === "buy" ? "buy" : "have"; if (it.st === "buy" && b.q !== undefined) it.q = qy(b.q); if (it.st === "buy" && b.out) it.h = 0; if (it.st === "have" && b.h !== undefined) it.h = hq(b.h); return { ok: it.st === "buy" ? `${it.name}: ต้องซื้อ ${it.q} ${it.un}` : `${it.name}: ยังมีอยู่${it.h > 0 ? ` ${it.h} ${cuOf(it)}` : ""}` }; }
  if (b.op === "sadj") {
    const d = Math.round(+b.d) || 0;
    if (b.f === "q") { it.q = qy(it.q + d); return { ok: `${it.name}: ต้องซื้อ ${it.q} ${it.un}` }; }
    it.h = Math.min(9999, Math.max(0, hq(it.h) + d)); return { ok: `${it.name}: เหลือ ${it.h} ${cuOf(it)} ${LVE[lvOf(it.h)]}` };
  }
  if (b.op === "sdel") { s.items = s.items.filter(i => i !== it); return { ok: `ลบ ${it.name} แล้ว` }; }
  if (b.op === "sbought") {
    const e0 = ep(it), bq = it.q, cost = r2(e0.p * bq), got = e0.c * bq; let rec = "";
    if (b.rec && cost > 0) {
      const { Y, M, D } = bkk(now), e = ex(u), r = addExp(e, key(Y, M, D), e.cats.some(c => c.id === "hh") ? "hh" : "", cost, it.name + (bq > 1 ? ` ×${bq}` : "") + (e0.promo ? " (โปร)" : ""));
      if (!r.err) rec = ` และบันทึกเป็นค่าใช้จ่ายวันนี้ ${fmtx(cost)} บาทแล้ว`;
    }
    it.h = Math.min(9999, hq(it.h) + got); it.st = "have"; it.q = 1;
    return { ok: `ซื้อ ${it.name} ${bq} ${it.un}${e0.c > 1 ? ` (ได้ ${got} ${cuOf(it)})` : ""} แล้ว${rec} (มีอยู่ ${it.h} ${cuOf(it)})` };
  }
  return { err: "bad op" };
}
function stockCmd(u, t, now) {
  const s = stk(u); let m;
  const run = (b, f) => { const r = stockOp(u, b, now); if (!r.err) save(); return r.err || r.ok + (f === false ? "" : `\nต้องซื้อรวม ${s.items.filter(i => i.st === "buy").length} รายการ ประมาณ ${fmtx(buyTotal(s))} บาท`); };
  const nf = n => `ไม่พบ "${n}" ในรายการของใช้ (พิมพ์ ของใช้ เพื่อดูรายการ)`;
  const cmp = f => f.p > 0 && f.pr > 0 ? `\nเทียบต่อ${cuOf(f)}: ปกติ ${fmtx(f.p / (f.pc || 1))} · โปร ${fmtx(f.pr / (f.prc || 1))} บาท (${f.pr / (f.prc || 1) < f.p / (f.pc || 1) ? "โปรถูกกว่า" : "ปกติถูกกว่า หรือเท่ากัน"})` : "";
  if (t === "ของใช้") return sumCard(stockText(u));
  if (/^(ต้องซื้อ|ของที่ต้องซื้อ|รายการซื้อ)$/.test(t)) return sumCard(sumStock(u, { view: "back", tab: "buy" }, now) || "🛒 ไม่มีของที่ต้องซื้อตอนนี้ 🎉");
  if (/^(ของที่มี|ของมี|ของที่ยังมี)$/.test(t)) return sumCard(sumStock(u, { view: "back", tab: "have" }, now) || "ยังไม่มีรายการของที่ยังมีอยู่");
  if ((m = t.match(/^(?:ของเหลือ|เช็คของ|ตารางของใช้)(?:\s+(.+))?$/))) {
    const a = (m[1] || "").trim(), F = { "ควรซื้อ": "r", "แดง": "r", "ใกล้ซื้อ": "y", "ใกล้หมด": "y", "เหลือง": "y", "พอใช้": "g", "เขียว": "g", "ยังไม่ระบุ": "u", "เทา": "u", "ทั้งหมด": "all", "": "all" };
    const o = a in F ? { view: "front", f: F[a] } : { view: "front", f: "all", q: a };
    return sumCard(sumStock(u, o, now) || (a in F && a ? `ไม่มีของในกลุ่ม "${a}" ตอนนี้` : `ไม่พบ "${a}" ในรายการของใช้`));
  }
  if ((m = t.match(/^(ใช้|เติม)\s+(.+?)(?:\s+(\d{1,4}))?$/))) {
    const f = sfind(s, m[2]); if (!f) return nf(m[2]);
    if (f.h == null) return `${f.name} ยังไม่ได้ระบุจำนวนที่มี ตั้งก่อนด้วย: ยังมี ${f.name} 12`;
    const n = +m[3] || 1, old = f.h, r = run({ op: "sadj", id: f.id, f: "h", d: m[1] === "ใช้" ? -n : n }, false);
    return r.err ? r : `${m[1] === "ใช้" ? "ใช้" : "เติม"} ${f.name} ${n} ${cuOf(f)} (${old} → ${f.h})\n${LVE[lvOf(f.h)]}` + (lvOf(f.h) === "r" || lvOf(f.h) === "y" ? `\nใส่ในรายการซื้อ: หมด ${f.name}` : "");
  }
  if ((m = t.match(/^(ต้องซื้อ|หมด)\s+(.+?)(?:\s+(\d{1,3}))?$/))) {
    const f = sfind(s, m[2]);
    return f ? run({ op: "sst", id: f.id, st: "buy", q: m[3], out: m[1] === "หมด" }) : run({ op: "sadd", name: m[2], st: "buy", q: m[3] || 1 }) + "\n(ใส่ราคาได้ เช่น ราคา " + m[2] + " 25 ชิ้น)";
  }
  if ((m = t.match(/^หน่วย(?:นับ)?\s+(.+?)\s+(ชิ้น|ขวด|แพ็ค|แพค|กล่อง|หลอด)$/))) { const f = sfind(s, m[1]); if (!f) return nf(m[1]); run({ op: "supd", id: f.id, cu: m[2] }, false); return `${f.name}: นับเป็น ${cuOf(f)} แล้ว` + (f.h != null ? ` (มีอยู่ ${f.h} ${cuOf(f)})` : "") + (f.un === cuOf(f) ? `\nต้องซื้อ/ราคา ใช้หน่วย ${f.un} ตามด้วย` : ""); }
  if ((m = t.match(/^ไอคอน\s+(.+?)(?:\s+(\S+))?$/))) { const f = sfind(s, m[1]); if (!f) return nf(m[1]); run({ op: "supd", id: f.id, ic: m[2] || "" }, false); return `${f.name}: ${m[2] ? "ตั้งไอคอนเป็น" : "ใช้ไอคอนอัตโนมัติ"} ${ico(f)}`; }
  if ((m = t.match(/^ยังมี\s+(.+?)(?:\s+(\d{1,4}))?$/))) { const f = sfind(s, m[1]); return f ? run({ op: "sst", id: f.id, st: "have", h: m[2] }) : nf(m[1]); }
  if ((m = t.match(/^จำนวน\s+(.+?)\s+(\d{1,4})$/))) {
    const f = sfind(s, m[1]); if (!f) return nf(m[1]); const buy = f.st === "buy", r = run({ op: "supd", id: f.id, [buy ? "q" : "h"]: m[2] }, false);
    return r.startsWith("บันทึก") ? `ตั้งจำนวน${buy ? "ที่ต้องซื้อ" : "ที่มีอยู่"} ${f.name} เป็น ${buy ? f.q + " " + f.un : f.h + " " + cuOf(f)} แล้ว` : r;
  }
  if ((m = t.match(/^ซื้อแล้ว\s+(.+)$/))) { const f = sfind(s, m[1]); return f ? run({ op: "sbought", id: f.id, rec: true }) : nf(m[1]); }
  if ((m = t.match(/^ราคา\s+(.+?)\s+(\d+(?:\.\d+)?)(?:\s*(ชิ้น|ขวด|แพ็ค|แพค|กล่อง|หลอด))?(?:\s+(\d{1,4}))?$/))) {
    const f = sfind(s, m[1]); if (!f) return nf(m[1]);
    const r = run({ op: "supd", id: f.id, p: m[2], un: m[3], pc: m[4] }, false); return r.startsWith("บันทึก") ? `ตั้งราคาปกติ ${f.name} ${fmtx(f.p)} บาท/${f.un}${perPc(f.p, f.pc, cuOf(f))} แล้ว` + cmp(f) : r;
  }
  if ((m = t.match(/^(?:โปรโมชั่น|โปร)\s+(.+?)\s+(\d+(?:\.\d+)?)(?:\s*(ชิ้น|ขวด|แพ็ค|แพค|กล่อง|หลอด))?(?:\s+(\d{1,4}))?$/))) {
    const f = sfind(s, m[1]); if (!f) return nf(m[1]);
    const r = run({ op: "supd", id: f.id, pr: m[2], un: m[3], prc: m[4] }, false);
    return r.startsWith("บันทึก") ? (f.pr > 0 ? `ตั้งราคาโปร ${f.name} ${fmtx(f.pr)} บาท/${f.un}${perPc(f.pr, f.prc, cuOf(f))} แล้ว (ใช้ราคาโปรคิดยอด)` + cmp(f) : `ยกเลิกราคาโปรของ ${f.name} แล้ว (กลับไปใช้ราคาปกติ)`) : r;
  }
  if ((m = t.match(/^ใช้ราคา(ปกติ|โปรโมชั่น|โปร)\s+(.+)$/))) {
    const f = sfind(s, m[2]); if (!f) return nf(m[2]); const promo = m[1] !== "ปกติ";
    if (promo && !(f.pr > 0)) return `${f.name} ยังไม่ได้ตั้งราคาโปร (พิมพ์ เช่น โปร ${f.name} 100)`;
    return run({ op: "supd", id: f.id, pm: promo ? "p" : "n" }) .replace(/^บันทึกแล้ว/, `${f.name}: ใช้ราคา${promo ? "โปร" : "ปกติ"}คิดยอด`);
  }
  if ((m = t.match(/^เพิ่มของ\s+(.+)$/))) {
    let rest = m[1].trim(), g = "oth"; const gm = rest.match(/^(ห้องน้ำ|ครัว|อื่นๆ)\s+(.+)$/);
    if (gm) { g = { "ห้องน้ำ": "bath", "ครัว": "kit", "อื่นๆ": "oth" }[gm[1]]; rest = gm[2]; }
    const pm = rest.match(/^(.+?)(?:\s+(\d+(?:\.\d+)?))?(?:\s*(ชิ้น|ขวด|แพ็ค|แพค|กล่อง|หลอด))?(?:\s+(\d{1,3}))?$/);
    return run({ op: "sadd", name: pm[1], g, p: pm[2], un: pm[3], q: pm[4], st: "buy" });
  }
  if ((m = t.match(/^ลบของ\s+(.+)$/))) { const f = sfind(s, m[1]); return f ? run({ op: "sdel", id: f.id }, false) : nf(m[1]); }
  return null;
}
function expData(u, Y, M) {
  const e = ex(u), m = expMonth(e, Y, M);
  return { link: e.link !== false, meal: e.meal, mealAuto: e.mealAuto !== false, Y, M, days: m.days, zero: m.zero, cats: e.cats, budget: e.budget || 0, sum: { total: m.total, n: m.n, by: m.by, menus: m.menus }, stock: stockData(u),
    inc: incMonth(e, Y, M).list, bal: balOf(u, Y, M) };
}
function expBreakdown(e, by, menus) {
  const L = Object.keys(by).map(id => [id, catOf(e, id).name, by[id]]).sort((a, b) => b[2] - a[2]);
  const menuLines = id => { const ms = Object.entries(menus[id] || {}).sort((a, b) => b[1] - a[1]); return ms.slice(0, 8).map(([n, v]) => `   • ${n || "ไม่ระบุเมนู"} ${fmtx(v)}`).concat(ms.length > 8 ? [`   …อีก ${ms.length - 8} เมนู`] : []); };
  return L.map(([id, n, v]) => [`${n}: ${fmtx(v)}`, ...menuLines(id)].join("\n")).join("\n");
}
function expSummary(u, Y, M) {
  const e = ex(u), m = expMonth(e, Y, M);
  if (!m.n) return `ยังไม่มีค่าใช้จ่าย ${MN[M]} ${Y + 543}\nพิมพ์ เช่น จ่าย กลางวัน 60 ข้าวมันไก่`;
  return `ค่าใช้จ่าย ${MN[M]} ${Y + 543}\n` + expBreakdown(e, m.by, m.menus) + `\nรวม ${fmtx(m.total)} บาท (${m.n} รายการ)`
    + (e.budget ? "\n" + budgetTxt(e.budget, m.total) : "")
    + (b => b.shift || b.inc ? "\n\n" + balText(u, Y, M) : "")(balOf(u, Y, M));
}
// รายการจ่ายรายวัน: ทั้งเดือน / วันเดียว / หลายวัน / ช่วงวัน แล้วสรุปรวมให้
const BADDAY = "รูปแบบวันที่ไม่ถูกต้อง ตัวอย่าง: รายการจ่าย 16 / รายการจ่าย 16 18 20 / รายการจ่าย 16-20 / รายการจ่าย 16/11 / รายการจ่าย เดือน 9";
function parseDayArgs(args, Y, M) { // 16 | 16 18 20 | 16-20 | 16/11 | 16-20/11
  const set = new Set();
  for (const tk of args.split(/[\s,]+/).filter(Boolean)) {
    const x = tk.match(/^(\d{1,2})(?:-(\d{1,2}))?(?:\/(\d{1,2}))?$/); if (!x) return null;
    const mo = x[3] ? +x[3] - 1 : M, a = +x[1], b = x[2] ? +x[2] : a;
    if (mo < 0 || mo > 11 || a < 1 || b < a || b > dim(Y, mo)) return null;
    for (let d = a; d <= b; d++) set.add(key(Y, mo, d));
  }
  return set.size ? [...set].sort() : null;
}
function budgetOfRange(e, keys) {
  const ms = [...new Set(keys.map(k => k.slice(0, 7)))]; if (!e.budget || ms.length !== 1) return "";
  const [yy, mm] = ms[0].split("-").map(Number), mt = expMonth(e, yy, mm - 1).total;
  return `\n\nทั้งเดือน ${MN[mm - 1]}: ใช้ไป ${fmtx(mt)} บาท\n` + budgetTxt(e.budget, mt);
}
function expRange(u, now, args) {
  const e = ex(u), { Y, M } = bkk(now); let keys = [], head, m; args = (args || "").trim();
  const whole = mo => { const k = []; for (let d = 1; d <= dim(Y, mo); d++) k.push(key(Y, mo, d)); return k; };
  if (!args) { keys = whole(M); head = `${MN[M]} ${Y + 543} (ทั้งเดือน)`; }
  else if ((m = args.match(/^เดือน\s*(\d{1,2})$/))) { const mo = +m[1] - 1; if (mo < 0 || mo > 11) return "เดือนต้องเป็น 1–12"; keys = whole(mo); head = `${MN[mo]} ${Y + 543} (ทั้งเดือน)`; }
  else { keys = parseDayArgs(args, Y, M); if (!keys) return BADDAY; head = `เลือก ${keys.length} วัน`; }
  const by = {}, menus = {}, rows = []; let total = 0, n = 0;
  keys.forEach(k => {
    const l = e.items[k]; if (!l || !l.length) { if (e.zero[k]) rows.push(`${fd(k)} — 0 บาท (ไม่มีค่าใช้จ่าย)`); return; } let dt = 0;
    l.forEach(x => { by[x.c] = (by[x.c] || 0) + x.a; const mm = menus[x.c] || (menus[x.c] = {}), nm = (x.n || "").trim(); mm[nm] = r2((mm[nm] || 0) + x.a); dt += x.a; total += x.a; n++; });
    rows.push(`${fd(k)} — ${fmtx(dt)} บาท\n` + l.map((x, i) => ` ${i + 1}. ${catOf(e, x.c).name}${x.n ? " " + x.n : ""} ${fmtx(x.a)}`).join("\n"));
  });
  if (!rows.length) return `รายการจ่าย ${head}\nไม่มีรายการในช่วงนี้ พิมพ์ เช่น จ่าย กลางวัน 60 ข้าวมันไก่`;
  return `รายการจ่าย ${head}\nรวม ${fmtx(total)} บาท (${n} รายการ ใน ${rows.length} วัน · เฉลี่ย ${fmtx(total / keys.length)}/วัน หาร ${keys.length} วัน)` + (args && keys.length > rows.length ? `\n(ไม่มีรายการ ${keys.length - rows.length} วัน)` : "")
    + "\n\n" + rows.join("\n") + budgetOfRange(e, keys);
}
const UNK = "ไม่เข้าใจข้อความ ลองพิมพ์ เช่น 16 เช้า หรือพิมพ์ ช่วยเหลือ";
const CMDW = /^(สรุป|ลบ|ตั้ง|เพิ่ม|ทีม|รับ|ปฏิเสธ|ยกเลิก|แลก|ฝาก|เข้า|ออก|งบ|ยอด|ราย|หมด|ซื้อ|ใช้|เติม|ยังมี|จำนวน|ราคา|โปร|ของ|แก้|ย้าย|เวลา|มื้อ|ชื่อ|สร้าง|คำขอ|ปฏิทิน|ลิงก์|ตาราง|ช่วย|เชื่อม|แยก|หมวด|ไม่จ่าย|จ่าย|รีเซ็ต|ยืนยัน)/;
// จ่าย [วัน] ประเภท ยอด [เมนู] · จ่าย ชื่อรายการ ยอด · จ่าย ยอด ชื่อรายการ — ไม่ใส่ประเภท = เลือกมื้อตามเวลาให้ (เลือกเอง/แก้ทีหลังได้)
function expAdd(u, text, now, bare, uid) {
  const e = ex(u), { Y, M, D: today, H, I } = bkk(now), ok = [], bad = [], got = [];
  text.split("\n").forEach(raw => {
    const line = raw.trim().replace(/^จ่าย\s+/, ""); if (!line) return;
    let day, amtS, rest, name, cat = null, m;
    if ((m = line.match(/^(?:(\d{1,2}(?:\/\d{1,2})?)\s+)?(\S+)\s+(\d[\d,]*(?:\.\d{1,2})?)(?:\s+(.+))?$/))) { day = m[1]; amtS = m[3]; rest = m[4]; cat = findCat(e, m[2]) || null; name = cat ? "" : m[2]; }
    else if ((m = line.match(/^(?:(\d{1,2}(?:\/\d{1,2})?)\s+)?(\D.*?)\s+(\d[\d,]*(?:\.\d{1,2})?)(?:\s+(.+))?$/))) { day = m[1]; amtS = m[3]; rest = m[4]; name = m[2].trim(); }
    else if ((m = line.match(/^(\d[\d,]*(?:\.\d{1,2})?)\s+(\D.*)$/))) { amtS = m[1]; name = m[2].trim(); }
    else { bad.push(`${line} (รูปแบบไม่ถูกต้อง)`); return; }
    const k = day ? dkey(day, now) : key(Y, M, today); if (!k) { bad.push(`${line} (วันที่ไม่ถูกต้อง)`); return; }
    const amt = +amtS.replace(/,/g, ""); if (!(r2(amt) > 0)) { bad.push(`${line} (ต้องใส่จำนวนเงินมากกว่า 0)`); return; }
    const auto = !cat, cid = cat ? cat.id : mealCat(e, now), note = cat ? (rest || "").trim().slice(0, 120) : (name + (rest ? ` (${rest.trim()})` : "")).slice(0, 120);
    const r = addExp(e, k, cid, amt, note, k === key(Y, M, today) ? H * 60 + I : undefined);
    if (r.err) { bad.push(`${line} (${r.err})`); return; }
    got.push({ k, item: r.item, auto: auto && cid !== "" }); ok.push(`${fd(k)} ${catOf(e, cid).name}${note ? " " + note : ""} ${fmtx(amt)}`);
  });
  save();
  if (!ok.length) return bare ? UNK : "บันทึกไม่ได้\n" + bad.join("\n") + "\n\nตัวอย่าง: จ่าย กลางวัน 60 ข้าวมันไก่ · จ่าย 16 เช้า 40 ไข่กระทะ · จ่าย กินกาแฟ 80 (ไม่ใส่ประเภท = เลือกมื้อตามเวลาให้)";
  if (ok.length === 1 && !bad.length) return expCard(u, got[0].k, got[0].item, { auto: got[0].auto });
  const mm = expMonth(e, Y, M);
  if (uid) lastBatch.set(uid, { ids: got.map(g => g.item.i), t: Date.now() });
  const foot = `รวม${MN[M]} ${fmtx(mm.total)} บาท` + (e.budget ? "\n" + budgetTxt(e.budget, mm.total) : "");
  return imgCard(u, got[0].k, got, { kind: "text", foot, batch: !!uid, warn: bad.length ? "บันทึกไม่ได้:\n" + bad.join("\n") : "" });
}
// ===== จดจากรูปใบเสร็จ / สลิปโอนเงิน: ดึงรูปจาก LINE -> ให้ Claude (vision) อ่านรายการ -> จดเป็นค่าใช้จ่าย =====
// เปิดใช้เมื่อตั้ง ANTHROPIC_API_KEY · รูปถูกส่งไปที่ Anthropic API เพื่ออ่านเท่านั้น ไม่ได้เก็บรูปไว้ในระบบ
const lastBatch = new Map(), imgLog = new Map(); // uid -> { ids, t } ชุดที่เพิ่งจดจากรูป (ใช้ปุ่ม ลบทั้งใบ) · uid -> [เวลาที่ส่งรูป] (ไม่เก็บลงไฟล์)
const RCPT_SYS = `You read Thai images sent to a personal finance + shift-work bot: retail receipts, bank transfer slips, expense-calendar screenshots and shift-roster calendar screenshots. Reply with ONE JSON object only, no markdown.
Schema: {"kind":"receipt"|"slip"|"expense_calendar"|"shift_calendar"|"other","date":"YYYY-MM-DD"|null,"direction":"out"|"in"|null,"merchant":string|null,"total":number|null,"items":[{"name":string,"amount":number,"category":string,"date":"YYYY-MM-DD"|null}],"year":number|null,"month":number|null,"days":[{"d":number,"codes":[string],"ot":[string]}]}
Rules:
- kind="other" with items=[] and days=[] if the image is none of the four kinds or is unreadable.
- Receipt: one item per purchased line. amount = what was actually paid for that line in THB (line total after item discounts). Never list VAT, subtotal, total, cash, change, points or discount lines as items. Fix obvious OCR typos in Thai product names and keep names short (max 40 chars). total = the grand total printed on the receipt.
- Slip: exactly one item. name = "โอนให้ " + recipient name (append the memo if there is one). amount = amount transferred. total = same amount. direction = "out" if the sender paid, "in" if the user received money.
- expense_calendar: a month calendar/list of spending. One item per expense entry shown, each with its own "date". Skip daily/monthly totals. Skip income entries.
- shift_calendar: a monthly shift roster (colored pills per day). Put the month shown as year (Gregorian) and month (1-12) and leave items=[]. Read ONLY days belonging to the displayed month (ignore greyed-out days of the previous/next month). For each day: d = day number, codes = the shift label(s) normalised to one of "D" (DAY/D/เช้า), "E" (EVE/E/บ่าย), "N" (NIG/N/ดึก), "OFF", "VAC". A combined label such as D/N, D/E or E/N becomes two codes, e.g. ["D","N"]. ot = small notes under a day that mean overtime: "โอทีเช้า" or "D" -> "D", "โอทีบ่าย" or "E" -> "E", "โอทีดึก" or "N" -> "N". Ignore any other free-text note (appointments etc.). Days with no label are omitted. Never guess a day you cannot read.
- date: use the Gregorian year (Thai Buddhist years above 2400 minus 543); null if not visible. Calendar headers like "Dec, 2569" mean December 2026.
- category: choose exactly one of the user's categories listed in the user message, whichever fits that item best (for meal categories use the time printed on the receipt if visible); "" if none fits.
- Never invent items, amounts or shifts that are not visible. Skip lines you cannot read.`;
async function readReceipt(buf, mime, cats, todayStr) {
  const r = await fetch("https://api.anthropic.com/v1/messages", { method: "POST", signal: AbortSignal.timeout(45000),
    headers: { "content-type": "application/json", "x-api-key": VISION_KEY, "anthropic-version": "2023-06-01" },
    body: JSON.stringify({ model: VISION_MODEL, max_tokens: 4000, system: RCPT_SYS, messages: [{ role: "user", content: [
      { type: "image", source: { type: "base64", media_type: mime, data: buf.toString("base64") } },
      { type: "text", text: `Today is ${todayStr}.\nCategories: ${cats.join(" | ")}` }] }] }) });
  if (!r.ok) throw new Error("vision " + r.status + " " + (await r.text()).slice(0, 200));
  const txt = ((await r.json()).content || []).filter(c => c.type === "text").map(c => c.text).join(""), m = txt.match(/\{[\s\S]*\}/);
  if (!m) throw new Error("vision: no json"); return JSON.parse(m[0]);
}
function receiptKey(d, T) { // ใช้วันที่ในใบเสร็จถ้าไม่ใช่อนาคตและไม่เก่าเกิน 45 วัน ไม่งั้นใช้วันนี้
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(d || ""));
  if (m && +m[2] >= 1 && +m[2] <= 12 && +m[3] >= 1 && +m[3] <= dim(+m[1], +m[2] - 1)) { const t = Date.UTC(+m[1], +m[2] - 1, +m[3]), t0 = Date.UTC(T.Y, T.M, T.D); if (t <= t0 && t >= t0 - 45 * 864e5) return key(+m[1], +m[2] - 1, +m[3]); }
  return key(T.Y, T.M, T.D);
}
function imgCard(u, k, got, o) { // การ์ดสรุปรายการที่จดจากรูป (ปุ่ม ✏️ ✕ ใช้ postback เดียวกับการ์ดจดสำเร็จ)
  const e = ex(u), typed = o.kind === "text", [yy, mo, dd] = k.split("-").map(Number), sum = r2(got.reduce((a, g) => a + g.item.a, 0)), shown = got.slice(0, 12);
  const btn = (ic, bg, fg, label, data, txt) => ({ type: "box", layout: "vertical", flex: 0, width: "34px", height: "34px", backgroundColor: bg, cornerRadius: "md", justifyContent: "center",
    action: { type: "postback", label, data, displayText: txt.slice(0, 300) }, contents: [{ type: "text", text: ic, size: "sm", align: "center", color: fg }] });
  const rows = []; shown.forEach(({ item: x }, i) => { if (i) rows.push({ type: "separator", color: "#E5E7EB" });
    const nm = x.n || "(ไม่ระบุ)";
    rows.push({ type: "box", layout: "horizontal", spacing: "sm", alignItems: "center", contents: [
      { type: "box", layout: "vertical", flex: 1, contents: [{ type: "text", text: nm, size: "md", wrap: true, color: "#1F2A44" }, { type: "text", text: catOf(e, x.c).name + (got[i].k !== k ? " · " + fd(got[i].k) : ""), size: "xxs", color: "#6B7280" }] },
      { type: "text", text: "฿" + fmtx(x.a), size: "md", weight: "bold", color: PINK, flex: 0 },
      btn("✏️", "#EEF1F5", "#1F2A44", "แก้ไข", `แก้ไขรายการ ${x.i}`, `แก้ไข ${nm} ฿${fmtx(x.a)}`),
      btn("✕", "#FDE8EA", "#E5484D", "ลบ", `ลบรายการ ${x.i}`, `ลบ ${nm} ฿${fmtx(x.a)}`)] }); });
  const body = [{ type: "text", text: `${typed ? "รายจ่าย" : o.kind === "slip" ? "สลิป" : o.kind === "expense_calendar" ? "ปฏิทินค่าใช้จ่าย" : "ใบเสร็จ"}${o.merchant ? " · " + o.merchant : ""} · ${dd} ${MN[mo - 1]} ${yy + 543}`, size: "xs", color: "#6B7280", wrap: true }].concat(rows);
  if (got.length > shown.length) body.push({ type: "text", text: `…และอีก ${got.length - shown.length} รายการ (พิมพ์ รายการจ่าย เพื่อดูทั้งหมด)`, size: "xs", color: "#6B7280" });
  body.push({ type: "separator", margin: "md", color: "#1F2A44" }, { type: "box", layout: "horizontal", margin: "md", contents: [
    { type: "text", text: `รวม ${got.length} รายการ`, weight: "bold", size: "md", flex: 1, color: "#1F2A44" }, { type: "text", text: "฿" + fmtx(sum), weight: "bold", size: "lg", color: PINK, flex: 0 }] });
  if (o.foot) body.push({ type: "text", text: o.foot, size: "xs", color: "#6B7280", align: "end", wrap: true });
  if (o.warn) body.push({ type: "text", text: o.warn, size: "xs", color: "#B45309", wrap: true, margin: "sm" });
  return { alt: `${typed ? "จดแล้ว" : "จดจากรูป"} ${got.length} รายการ รวม ฿${fmtx(sum)}`, flex: { type: "bubble", size: "mega",
    header: { type: "box", layout: "horizontal", backgroundColor: "#FBF3E1", paddingAll: "18px", alignItems: "center", contents: [
      { type: "box", layout: "vertical", flex: 1, contents: [{ type: "text", text: "จดสำเร็จ ✅", weight: "bold", size: "xl", color: "#1F2A44" }, { type: "text", text: (typed ? "" : "อ่านจากรูป · ") + "อย่าลืมตรวจรายการที่จดด้วยนะ", size: "xs", color: "#4A4F5C", wrap: true, margin: "md" }] },
      { type: "text", text: "🧾", size: "4xl", flex: 0, gravity: "center" }] },
    body: { type: "box", layout: "vertical", spacing: "md", paddingAll: "18px", contents: body } },
    quick: typed ? (o.batch ? [{ label: "🗑 ลบทั้งหมดชุดนี้", data: "ลบชุดรูป", display: "ลบรายการชุดนี้ทั้งหมด" }] : undefined)
      : [{ label: "🗑 ลบทั้งหมดจากรูปนี้", data: "ลบชุดรูป", display: "ลบรายการจากรูปนี้ทั้งหมด" }] };
}
// อ่านรูปปฏิทินเวร: D/DAY=เช้า · E/EVE=บ่าย · N/NIG=ดึก · OFF · VAC · ป้าย OT เล็ก ๆ ใต้วัน
function shiftFromImage(u, r, now) {
  const T = bkk(now); let Y = +r.year, M = +r.month - 1;
  if (!(Y >= 2000 && Y <= 2100 && M >= 0 && M <= 11)) { Y = T.Y; M = T.M; }
  const byId = id => u.types.find(t => t.id === id), SH = { D: "m", DAY: "m", E: "a", EVE: "a", N: "n", NIG: "n", NIGHT: "n" }, OT = { D: "om", E: "oa", N: "on" };
  const offT = () => u.types.find(t => t.kind === "x" && /^off$/i.test(t.short || t.name)) || u.types.find(t => t.kind === "x");
  const vacT = () => { let t = u.types.find(t => t.kind === "x" && /^vac/i.test(t.short || t.name)); if (!t) { t = { id: "v", name: "VAC", short: "VAC", rate: 0, kind: "x" }; if (u.types.some(x => x.id === "v")) t.id = "v" + Date.now().toString(36); u.types.push(t); } return t; };
  const out = {}; let otN = 0, otSkip = 0;
  (Array.isArray(r.days) ? r.days : []).forEach(o => {
    const d = +o.d; if (!(d >= 1 && d <= dim(Y, M))) return;
    const codes = [...new Set((Array.isArray(o.codes) ? o.codes : []).flatMap(c => String(c).toUpperCase().split(/[^A-Z]+/)).filter(Boolean))];
    const ots = [...new Set((Array.isArray(o.ot) ? o.ot : []).map(c => String(c).toUpperCase().trim()).filter(c => OT[c]))];
    let ids;
    if (codes.includes("VAC")) ids = [vacT().id]; else if (codes.includes("OFF") || codes.includes("OFFDAY")) { const t = offT(); ids = t ? [t.id] : []; }
    else ids = [...new Set(codes.map(c => SH[c]).filter(id => id && byId(id)))];
    if (!ids.length) return;
    if (byId(ids[0]).kind === "x") { if (ots.length) otSkip++; }
    else ots.forEach(c => { if (byId(OT[c])) { ids.push(OT[c]); otN++; } });
    out[d] = ids;
  });
  const ds = Object.keys(out).map(Number).sort((a, b) => a - b); if (!ds.length) return null;
  const over = ds.filter(d => (u.days[key(Y, M, d)] || []).length).length;
  ds.forEach(d => { u.days[key(Y, M, d)] = out[d]; }); save();
  const warn = [over ? `ทับเวรเดิม ${over} วัน` : "", otN ? `มี OT ${otN} รายการ (อ่านจากโน้ตใต้วัน) ถ้าไม่ใช่ OT กด ✏️ แก้ได้` : "", otSkip ? `โน้ต OT บนวันหยุด ${otSkip} วัน ไม่ได้จด` : ""].filter(Boolean).join(" · ");
  return shiftCard(u, Y, M, ds, { title: `จดเวรจากรูป ${ds.length} วัน ✅`, warn });
}
async function imageEntry(id, msgId, now) {
  const u = user(id); if (!VISION_KEY) return "ยังไม่เปิดใช้การอ่านรูป (ใบเสร็จ/สลิป/ปฏิทินเวร)\nจดด้วยข้อความได้เลย เช่น จ่าย กลางวัน 60 ข้าวมันไก่";
  if (subState(u, now).state === "expired" && !isAdmin(id)) return lockMsg(u, now);
  const log = (imgLog.get(id) || []).filter(x => now.getTime() - x < 864e5);
  if (log.length >= IMG_LIMIT) return `วันนี้ส่งรูปให้อ่านครบ ${IMG_LIMIT} รูปแล้ว พรุ่งนี้ลองใหม่ หรือจดด้วยข้อความได้เลย`;
  log.push(now.getTime()); imgLog.set(id, log);
  try {
    const c = await fetch(`https://api-data.line.me/v2/bot/message/${encodeURIComponent(msgId)}/content`, { headers: { Authorization: "Bearer " + TOKEN }, signal: AbortSignal.timeout(20000) });
    if (!c.ok) throw new Error("line content " + c.status);
    const mime = (c.headers.get("content-type") || "").split(";")[0].trim(), buf = Buffer.from(await c.arrayBuffer());
    if (!/^image\/(jpeg|png|gif|webp)$/.test(mime)) return "อ่านรูปนี้ไม่ได้ ลองส่งเป็นรูปภาพ JPG/PNG";
    if (buf.length > 4.5e6) return "รูปใหญ่เกินไป ลองส่งรูปที่เล็กลง (ไม่เกิน ~4 MB)";
    const e = ex(u), T = bkk(now), r = await readReceipt(buf, mime, e.cats.map(x => x.name), key(T.Y, T.M, T.D));
    if (r.kind === "shift_calendar") return shiftFromImage(u, r, now) || "อ่านเวรจากรูปนี้ไม่ได้ ลองแคปหน้าปฏิทินให้เห็นทั้งเดือนชัด ๆ หรือพิมพ์เอง เช่น 16 เช้า";
    const items = (Array.isArray(r.items) ? r.items : []).map(i => ({ name: String(i.name || "").trim().slice(0, 40), amount: r2(+i.amount), cat: String(i.category || ""), date: r.kind === "expense_calendar" ? i.date : null })).filter(i => i.amount > 0 && i.amount <= 1e6).slice(0, 40);
    const NOREAD = "อ่านรายการจากรูปนี้ไม่ได้ ลองถ่ายใหม่ให้เห็นตัวหนังสือชัด ๆ ไม่เอียง หรือจดด้วยข้อความ เช่น จ่าย กลางวัน 60 ข้าวมันไก่";
    if (r.kind === "other" || !items.length) return NOREAD;
    if (r.kind === "slip" && r.direction === "in") return `สลิปนี้เป็นเงินเข้า ฿${fmtx(items[0].amount)} (${items[0].name})\nไม่ได้จดเป็นค่าใช้จ่ายให้ · ถ้าเป็นรายรับ พิมพ์ รายรับ ${items[0].amount} ชื่อรายการ`;
    const day = receiptKey(r.date, T), tm = day === key(T.Y, T.M, T.D) ? T.H * 60 + T.I : undefined, other = e.cats.find(x => x.id === "o"), got = [];
    items.forEach(i => { const dk = i.date ? receiptKey(i.date, T) : day, cat = (i.cat && findCat(e, i.cat)) || other, a = addExp(e, dk, cat ? cat.id : "", i.amount, i.name, dk === key(T.Y, T.M, T.D) ? tm : undefined); if (a.ok) got.push({ k: dk, item: a.item }); });
    save(); if (!got.length) return NOREAD;
    lastBatch.set(id, { ids: got.map(g => g.item.i), t: Date.now() });
    const sum = r2(got.reduce((a, g) => a + g.item.a, 0)), tot = +r.total, warn = tot > 0 && Math.abs(sum - tot) > 1 ? `⚠ ยอดรวมที่อ่านได้ ฿${fmtx(sum)} ไม่ตรงกับยอดในใบเสร็จ ฿${fmtx(tot)} ตรวจรายการอีกครั้งนะ` : "";
    return imgCard(u, got[got.length - 1].k, got, { kind: r.kind, merchant: r.merchant ? String(r.merchant).slice(0, 30) : "", warn });
  } catch (err) { console.error("image entry failed", err.message); return "อ่านรูปไม่สำเร็จ ลองส่งใหม่อีกครั้ง หรือจดด้วยข้อความ เช่น จ่าย กลางวัน 60 ข้าวมันไก่"; }
}
const editing = new Map(); // uid -> { id, t } รายการที่กำลังแก้ไข (ไม่เก็บลงไฟล์)
// พิมพ์รายรับในแชท: โบนัส 1000 / ทำงาน 500 / โอที 200 (พิมพ์หลายรายการในข้อความเดียวได้)
const INC_WORD = "(?:ค่าโอที|โอที|[Oo][Tt]|ค่าทำงาน|ทำงาน|โบนัส|เงินเดือน)", INC_PAIR = `(${INC_WORD})\\s*[:=]?\\s*(\\d[\\d,]*(?:\\.\\d{1,2})?)(?:\\s*(?:บาท|฿))?`;
const INC_LINE = new RegExp(`^(?:${INC_PAIR}[\\s,+]*)+$`);
function incomeCmd(u, t, Y, M) {
  if (!INC_LINE.test(t)) return null;
  const done = [], bad = [];
  for (const [, name, num] of t.matchAll(new RegExp(INC_PAIR, "g"))) {
    const amt = +num.replace(/,/g, ""), r = addInc(ex(u), Y, M, amt, name);
    if (r.err) bad.push(`${name}: ${r.err}`); else done.push(`${name} +${fmtx(Math.min(1e8, r2(amt)))}`);
  }
  if (done.length) save();
  return (done.length ? `เพิ่มรายรับแล้ว ✅\n${done.join("\n")}\n\n` : "") + (bad.length ? bad.join("\n") + "\n\n" : "") + balText(u, Y, M) + (done.length ? "\n\nพิมพ์ผิด? พิมพ์ ลบรายรับ ตามด้วยเลขรายการ" : "");
}
function expCmd(u, text, now, uid) {
  const t = text.trim(), { Y, M } = bkk(now); let m;
  if ((m = t.match(/^จ่าย\s+([\s\S]+)$/))) return expAdd(u, m[1], now, false, uid);
  // ----- แก้ไข/ลบรายการที่จด (ปุ่ม ✏️ ✕ บนการ์ด หรือพิมพ์เอง) -----
  if ((m = t.match(/^แก้ไขรายการ\s+(\S+)$/))) {
    const e = ex(u), f = findItem(e, m[1]); if (!f) return "ไม่พบรายการนี้แล้ว (อาจถูกลบไปแล้ว)";
    editing.set(uid, { id: f.x.i, t: Date.now() });
    return { text: `✏️ แก้ไขรายการ\n${itemTxt(e, f.k, f.x)}\n\n• แตะปุ่มด้านล่างเพื่อย้ายไปมื้อ/ประเภทอื่น\n• พิมพ์ แก้ยอด 90 เพื่อเปลี่ยนยอด\n• พิมพ์ แก้ชื่อ ข้าวมันไก่ เพื่อเปลี่ยนชื่อ\n• พิมพ์ แก้เวลา 08:30 เพื่อเปลี่ยนเวลา (ระบบย้ายมื้อตามเวลาให้)`,
      quick: e.cats.filter(c => c.id !== f.x.c).slice(0, 11).map(c => ({ label: c.name, data: `ย้ายหมวด ${f.x.i} ${c.id}`, display: `ย้ายไป ${c.name}` })).concat([{ label: "🗑 ลบรายการ", data: `ลบรายการ ${f.x.i}`, display: "ลบรายการนี้" }]) };
  }
  if ((m = t.match(/^ย้ายหมวด\s+(\S+)\s+(\S+)$/))) {
    const e = ex(u), f = findItem(e, m[1]); if (!f) return "ไม่พบรายการนี้แล้ว"; if (!e.cats.some(c => c.id === m[2])) return "ไม่พบประเภทนี้แล้ว";
    f.x.c = m[2]; save(); return expCard(u, f.k, f.x, { title: "แก้ไขสำเร็จ ✅" });
  }
  if ((m = t.match(/^(แก้ยอด|แก้ชื่อ|แก้เวลา)\s+(.+)$/))) {
    const g = editing.get(uid), e = ex(u), f = g && Date.now() - g.t < 15 * 6e4 ? findItem(e, g.id) : null;
    if (!f) return "ยังไม่ได้เลือกรายการ แตะ ✏️ ที่การ์ดรายการก่อน แล้วค่อยพิมพ์ เช่น แก้ยอด 90";
    const v = m[2].trim();
    if (m[1] === "แก้ยอด") { const a = r2(+v.replace(/,/g, "")); if (!(a > 0 && a <= 1e8)) return "ต้องใส่จำนวนเงินมากกว่า 0 เช่น แก้ยอด 90"; f.x.a = a; }
    else if (m[1] === "แก้ชื่อ") f.x.n = v.slice(0, 120);
    else { const tm = parseHM(v); if (tm === null) return "รูปแบบเวลาไม่ถูกต้อง เช่น แก้เวลา 08:30"; f.x.t = tm; if (["b", "l", "d", "n"].includes(f.x.c) && e.mealAuto !== false) { const id = mealId(e, tm); if (e.cats.some(c => c.id === id)) f.x.c = id; } }
    save(); return expCard(u, f.k, f.x, { title: "แก้ไขสำเร็จ ✅" });
  }
  if ((m = t.match(/^ลบรายการ\s+(\S+)$/))) {
    const e = ex(u), f = findItem(e, m[1]); if (!f) return "ไม่พบรายการนี้แล้ว (อาจถูกลบไปแล้ว)";
    return { text: `ลบรายการนี้ใช่ไหม?\n${itemTxt(e, f.k, f.x)}`, quick: [{ label: "🗑 ลบเลย", data: `ยืนยันลบรายการ ${f.x.i}`, display: "ลบเลย" }, { label: "ไม่ลบ", data: "ยกเลิกลบ", display: "ไม่ลบ" }] };
  }
  if ((m = t.match(/^ยืนยันลบรายการ\s+(\S+)$/))) {
    const e = ex(u), f = findItem(e, m[1]); if (!f) return "ไม่พบรายการนี้แล้ว (อาจถูกลบไปแล้ว)";
    const l = e.items[f.k].filter(i => i !== f.x); if (l.length) e.items[f.k] = l; else delete e.items[f.k]; save();
    return `ลบ ${f.x.n || "รายการ"} ฿${fmtx(f.x.a)} แล้ว ✅\nรวม${MN[M]} ${fmtx(expMonth(e, Y, M).total)} บาท`;
  }
  if (t === "ลบชุดรูป") {
    const b = lastBatch.get(uid), e = ex(u); if (!b || Date.now() - b.t > 30 * 6e4) return "ไม่มีชุดรายการที่ลบได้แล้ว (ลบทีละรายการด้วยปุ่ม ✕ ได้)";
    lastBatch.delete(uid); let n = 0;
    b.ids.forEach(id => { const f = findItem(e, id); if (f) { const l = e.items[f.k].filter(i => i !== f.x); if (l.length) e.items[f.k] = l; else delete e.items[f.k]; n++; } });
    save(); return `ลบ ${n} รายการแล้ว ✅\nรวม${MN[M]} ${fmtx(expMonth(e, Y, M).total)} บาท`;
  }
  if (t === "ยกเลิกลบ") return "ไม่ลบแล้ว 👍";
  // ----- ช่วงเวลามื้ออาหาร -----
  if (t === "เวลามื้อ") { const e = ex(u); return `🕒 ช่วงเวลามื้ออาหาร\n${mealTxt(e)}\n\nเลือกมื้ออัตโนมัติ: ${e.mealAuto === false ? "ปิด" : "เปิด"}\n\nแก้: ตั้งเวลามื้อ เช้า 05:30 (หรือ กลางวัน / เย็น / ดึก)\nปิด/เปิดอัตโนมัติ: มื้ออัตโนมัติ ปิด\nคืนค่าเริ่มต้น: รีเซ็ตเวลามื้อ`; }
  if ((m = t.match(/^ตั้งเวลามื้อ\s+(เช้า|กลางวัน|เย็น|ดึก|มื้อดึก)\s+(\d{1,2}(?:[:.]\d{2})?)$/))) {
    const e = ex(u), r = setMeal(e, { [{ เช้า: "b", กลางวัน: "l", เย็น: "d", ดึก: "n", มื้อดึก: "n" }[m[1]]]: m[2] }); if (r.err) return r.err; save();
    return `ตั้งเวลามื้อแล้ว ✅\n${mealTxt(e)}`;
  }
  if ((m = t.match(/^มื้ออัตโนมัติ\s+(เปิด|ปิด)$/))) { ex(u).mealAuto = m[1] === "เปิด"; save(); return m[1] === "เปิด" ? "เปิดเลือกมื้ออัตโนมัติตามเวลาแล้ว 🕒" : "ปิดเลือกมื้ออัตโนมัติแล้ว (ถ้าไม่ใส่ประเภท รายการจะไม่มีหมวด)"; }
  if (t === "รีเซ็ตเวลามื้อ") { const e = ex(u); setMeal(e, { reset: true }); save(); return `คืนค่าเริ่มต้นแล้ว ✅\n${mealTxt(e)}`; }
  if ((m = t.match(/^(?:รายรับ|รับเพิ่ม)\s+(\d[\d,]*(?:\.\d+)?)(?:\s+(.+))?$/))) { // รายรับ 500 โบนัส — บวกเข้ายอดเดือนนี้
    const r = addInc(ex(u), Y, M, m[1].replace(/,/g, ""), m[2]); if (r.err) return r.err; save();
    return `เพิ่มรายรับ ${fmtx(m[1].replace(/,/g, ""))} บาท${m[2] ? ` (${m[2].trim().slice(0, 40)})` : ""} เข้ายอด ${MN[M]} ${Y + 543} แล้ว\n\n` + balText(u, Y, M);
  }
  if ((m = t.match(/^ลบรายรับ\s+(\d{1,2})$/))) {
    const e = ex(u), l = incMonth(e, Y, M).list, x = l[+m[1] - 1]; if (!x) return `ไม่พบรายรับรายการที่ ${m[1]} ของเดือนนี้ (มี ${l.length} รายการ)`;
    delInc(e, Y, M, x.i); save(); return `ลบรายรับ ${x.n || "ไม่ระบุ"} ${fmtx(x.a)} บาทแล้ว\n\n` + balText(u, Y, M);
  }
  if (t === "รายรับ") return balText(u, Y, M);
  if (/^(?:เชื่อม|ผูก)(?:ปฏิทิน|ปฏิทินค่าใช้จ่าย)$/.test(t)) { ex(u).link = true; save(); return "เชื่อมปฏิทินเวรกับปฏิทินค่าใช้จ่ายแล้ว 🔗\n• ยอดคงเหลือ = รายได้เวร + รายรับเพิ่มเติม − (รายจ่ายประจำ + ค่าใช้จ่ายจากปฏิทิน)\n• ปฏิทินเวรจะเห็นค่าใช้จ่ายและงบ\n\nพิมพ์ แยกปฏิทิน เพื่อแยกกลับ"; }
  if (/^(?:แยก|ไม่เชื่อม)(?:ปฏิทิน|ปฏิทินค่าใช้จ่าย)$/.test(t)) { ex(u).link = false; save(); return "แยกปฏิทินเวรกับปฏิทินค่าใช้จ่ายแล้ว ✂️\n• ปฏิทินเวร: รายได้เวร − รายจ่ายประจำ\n• ปฏิทินค่าใช้จ่าย: รายรับที่ใส่เอง (รายรับ 500 โบนัส) − ค่าใช้จ่ายในปฏิทิน\n\nพิมพ์ เชื่อมปฏิทิน เพื่อรวมกลับ (ข้อมูลที่จดไว้ไม่หาย)"; }
  if ((m = t.match(/^(?:ยอดเงิน|ยอดคงเหลือ)\s*(\d{1,2})?$/))) { const mo = m[1] ? +m[1] - 1 : M; return mo < 0 || mo > 11 ? "เดือนต้องเป็น 1–12" : sumCard(balText(u, Y, mo)); }
  if ((m = t.match(/^(?:ไม่จ่าย|ไม่มีค่าใช้จ่าย)(?:\s+(.+))?$/))) {
    const e = ex(u), keys = m[1] ? parseDayArgs(m[1].trim(), Y, M) : [key(Y, M, bkk(now).D)];
    if (!keys) return "รูปแบบวันที่ไม่ถูกต้อง ตัวอย่าง: ไม่จ่าย / ไม่จ่าย 16 / ไม่จ่าย 16-18 / ไม่จ่าย 16/11";
    const ok = [], skip = [];
    keys.forEach(k => { if ((e.items[k] || []).length) skip.push(k); else { e.zero[k] = 1; ok.push(k); } });
    if (ok.length) save();
    const L = a => a.length <= 5 ? a.map(fd).join(", ") : `${a.length} วัน`;
    return (ok.length ? `บันทึก "ไม่มีค่าใช้จ่าย" (ยอด 0 บาท) ${L(ok)}` : "ไม่ได้บันทึก") + (skip.length ? `\n${L(skip)} มีรายการจ่ายอยู่แล้ว (ถ้าจะล้างให้พิมพ์ ลบจ่าย วันที่)` : "");
  }
  if ((m = t.match(/^(?:สรุปจ่าย|สรุปค่าใช้จ่าย|ค่าใช้จ่าย)\s*(\d{1,2})?$/))) { const mo = m[1] ? +m[1] - 1 : M; return mo < 0 || mo > 11 ? "เดือนต้องเป็น 1–12" : sumCard(expSummary(u, Y, mo)); }
  if ((m = t.match(/^(?:รายการจ่าย|สรุปวัน)(?:\s+(.+))?$/))) return sumCard(expRange(u, now, m[1]));
  if ((m = t.match(/^ลบจ่าย\s+(\d{1,2}(?:\/\d{1,2})?)(?:\s+(\d+))?$/))) {
    const e = ex(u), k = dkey(m[1], now); if (!k) return "วันที่ไม่ถูกต้อง";
    const l = e.items[k] || [];
    if (!l.length) { if (e.zero[k] && !m[2]) { delete e.zero[k]; save(); return `ยกเลิก "ไม่มีค่าใช้จ่าย" ของวันที่ ${fd(k)} แล้ว`; } return `วันที่ ${fd(k)} ไม่มีรายการจ่าย`; }
    if (m[2]) {
      const i = +m[2] - 1; if (!l[i]) return `ไม่พบรายการที่ ${m[2]} ของวันที่ ${fd(k)} (มี ${l.length} รายการ)`;
      const x = l.splice(i, 1)[0]; if (!l.length) delete e.items[k]; save(); return `ลบ ${catOf(e, x.c).name} ${fmtx(x.a)} ของวันที่ ${fd(k)} แล้ว`;
    }
    delete e.items[k]; save(); return `ล้างรายการจ่ายวันที่ ${fd(k)} แล้ว (${l.length} รายการ)`;
  }
  if (/^(หมวด|ประเภท)$/.test(t)) return "ประเภทที่มี\n" + ex(u).cats.map(c => c.name).join(", ") + "\n\nเพิ่ม: เพิ่มหมวด ชานม / ลบ: ลบหมวด ชานม";
  if ((m = t.match(/^เพิ่ม(?:หมวด|ประเภท)\s+(.+)$/))) { const r = addCat(ex(u), m[1]); if (r.err) return r.err; save(); return `เพิ่มประเภท "${r.ok.name}" แล้ว`; }
  if ((m = t.match(/^ลบ(?:หมวด|ประเภท)\s+(.+)$/))) {
    const e = ex(u), c = findCat(e, m[1].trim()); if (!c) return `ไม่พบประเภท "${m[1].trim()}"`;
    e.cats = e.cats.filter(x => x !== c); save(); return `ลบประเภท ${c.name} แล้ว (รายการเดิมจะกลายเป็น "ไม่มีหมวด")`;
  }
  if ((m = t.match(/^งบ(?:\s+([\d,]+))?$/))) {
    const e = ex(u); if (m[1] === undefined) return e.budget ? `งบต่อเดือน ${fmtx(e.budget)} บาท\n` + budgetTxt(e.budget, expMonth(e, Y, M).total) : "ยังไม่ได้ตั้งงบ พิมพ์ เช่น งบ 15000";
    e.budget = Math.min(1e8, +m[1].replace(/,/g, "")); save(); return e.budget ? `ตั้งงบต่อเดือน ${fmtx(e.budget)} บาท แล้ว\n` + budgetTxt(e.budget, expMonth(e, Y, M).total) : "ยกเลิกงบแล้ว";
  }
  return null;
}
// ===== ทีม / ดูตารางกัน / แลกเวร =====
const outbox = [];
const flush = () => outbox.splice(0).forEach(m => push(m.to, m.text));
const idOf = u => Object.keys(DB).find(k => DB[k] === u);
const tm = u => u.team && DB["team:" + u.team];
const NOTEAM = "ยังไม่ได้อยู่ในทีม พิมพ์ สร้างทีม ชื่อทีม หรือ เข้าทีม รหัส";
const ofMember = (m, k) => (m.days[k] || []).map(i => m.types.find(x => x.id === i)).filter(Boolean);
const shiftsOn = (m, k) => ofMember(m, k).filter(x => x.kind !== "x");
const label = (m, k) => shiftsOn(m, k).map(alias).join("+");
const fd = k => { const [, mo, d] = k.split("-"); return `${+d} ${MN[+mo - 1]}`; };
function dkey(s, now) {
  const m = String(s).match(/^(\d{1,2})(?:\/(\d{1,2}))?$/); if (!m) return null;
  const { Y, M } = bkk(now), mo = m[2] ? +m[2] - 1 : M, d = +m[1];
  return mo < 0 || mo > 11 || d < 1 || d > dim(Y, mo) ? null : key(Y, mo, d);
}
function uniq(t, name, selfId) {
  const base = name.trim().slice(0, 20) || "สมาชิก"; let n = base, i = 2;
  const taken = x => t.members.some(id => id !== selfId && DB[id] && (DB[id].name || "").toLowerCase() === x.toLowerCase());
  while (taken(n)) n = base + " " + i++;
  return n;
}
function member(t, q, selfId) {
  q = q.trim().toLowerCase(); const ms = t.members.filter(id => id !== selfId && DB[id]), nm = id => (DB[id].name || "").toLowerCase();
  const ex = ms.filter(id => nm(id) === q); if (ex.length === 1) return ex[0];
  const st = ms.filter(id => nm(id).startsWith(q)); return st.length === 1 ? st[0] : null;
}
function mapType(t, to) {
  let x = to.types.find(y => y.name === t.name) || to.types.find(y => y.short === t.short && y.kind === t.kind);
  if (!x) { x = { id: "c" + Date.now() + Math.random().toString(36).slice(2, 5), name: t.name, short: t.short, rate: 0, kind: t.kind, color: t.color }; to.types.push(x); }
  return x.id;
}
const put = (to, k, shifts) => {
  const ids = (to.days[k] || []).filter(i => { const x = to.types.find(t => t.id === i); return x && x.kind !== "x"; });
  shifts.forEach(t => { const id = mapType(t, to); if (!ids.includes(id)) ids.push(id); }); to.days[k] = ids;
};
function createTeam(u, id, name) {
  if (u.team) return { err: "คุณอยู่ในทีมแล้ว พิมพ์ ออกทีม ก่อนถ้าจะสร้างใหม่" };
  name = name.trim().slice(0, 30); if (!name) return { err: "ต้องใส่ชื่อทีม" };
  let code; do code = crypto.randomBytes(4).toString("hex").slice(0, 6).toUpperCase(); while (DB["team:" + code]);
  const t = DB["team:" + code] = { name, owner: id, members: [id], swaps: [], seq: 0 };
  u.team = code; u.name = uniq(t, u.name || "สมาชิก 1", id); save();
  return { ok: `สร้างทีม "${name}" แล้ว\nรหัสทีม: ${code}\n\nส่งข้อความนี้เข้ากลุ่ม LINE ให้เพื่อนได้เลย:\nเข้าทีมเวร "${name}" แอดบอทแล้วพิมพ์ในแชทบอท: เข้าทีม ${code}${process.env.LINE_ADD_URL ? "\nแอดบอท: " + process.env.LINE_ADD_URL : ""}\n\nตั้งชื่อที่เพื่อนจะเห็น: ชื่อ ฝน` };
}
function joinTeam(u, id, code) {
  code = code.trim().toUpperCase(); const t = DB["team:" + code];
  if (u.team === code) return { err: "คุณอยู่ในทีมนี้แล้ว" };
  if (u.team) return { err: "คุณอยู่ในทีมอื่นอยู่ พิมพ์ ออกทีม ก่อน" };
  if (!t) return { err: "ไม่พบรหัสทีมนี้ ตรวจรหัสอีกครั้ง" };
  if (t.members.length >= 30) return { err: "ทีมเต็มแล้ว (สูงสุด 30 คน)" };
  t.members.push(id); u.team = code; u.name = uniq(t, u.name || `สมาชิก ${t.members.length}`, id); save();
  return { ok: `เข้าทีม "${t.name}" แล้ว (${t.members.length} คน) ชื่อของคุณในทีมคือ "${u.name}" เปลี่ยนได้ด้วย: ชื่อ ฝน\nพิมพ์ ตารางทีม เพื่อดูเวรของทุกคน` };
}
function leaveTeam(u, id) {
  const t = tm(u); if (!t) return { err: NOTEAM };
  t.swaps.filter(s => s.status === "pending" && (s.from === id || s.to === id)).forEach(s => {
    s.status = "cancelled"; const o = s.from === id ? s.to : s.from;
    outbox.push({ to: o, text: `คำขอ #${s.id} ถูกยกเลิก เพราะ ${u.name} ออกจากทีมแล้ว` });
  });
  t.members = t.members.filter(x => x !== id); if (t.owner === id && t.members.length) t.owner = t.members[0];
  const nm = t.name; u.team = null; save(); return { ok: `ออกจากทีม "${nm}" แล้ว` };
}
function rename(u, id, name) {
  name = name.trim().slice(0, 20); if (!name) return { err: "ต้องใส่ชื่อ" };
  const t = tm(u); u.name = t ? uniq(t, name, id) : name; save(); return { ok: `ตั้งชื่อเป็น "${u.name}" แล้ว` };
}
const describe = s => { const A = DB[s.from], B = DB[s.to]; return s.kind === "swap" ? `#${s.id} ${A.name} (${fd(s.a)} ${s.la}) ⇄ ${B.name} (${fd(s.b)} ${s.lb})` : `#${s.id} ${A.name} ฝากเวร ${fd(s.a)} (${s.la}) ให้ ${B.name}`; };
function newSwap(u, id, kind, aStr, name, bStr, now) {
  const t = tm(u); if (!t) return { err: NOTEAM };
  const to = member(t, name, id); if (!to) return { err: `ไม่พบสมาชิก "${name}" ในทีม (พิมพ์ ทีม เพื่อดูรายชื่อ)` };
  const B = DB[to], a = dkey(aStr, now), b = kind === "swap" ? dkey(bStr, now) : null;
  if (!a || (kind === "swap" && !b)) return { err: "วันที่ไม่ถูกต้อง" };
  if (!shiftsOn(u, a).length) return { err: `คุณไม่มีเวรวันที่ ${fd(a)} (ลงเวรก่อนแล้วค่อยขอแลก)` };
  if (kind === "swap" && !shiftsOn(B, b).length) return { err: `${B.name} ไม่มีเวรวันที่ ${fd(b)}` };
  if (t.swaps.some(s => s.status === "pending" && s.from === id && s.to === to && s.a === a)) return { err: "มีคำขอนี้รออยู่แล้ว" };
  const s = { id: ++t.seq, kind, from: id, to, a, b, la: label(u, a), lb: b ? label(B, b) : "", status: "pending", at: Date.now() };
  t.swaps.push(s); if (t.swaps.length > 200) t.swaps = t.swaps.slice(-200);
  const warn = shiftsOn(B, a).length ? `\n⚠ ${fd(a)} คุณมีเวรอยู่แล้ว ถ้ารับจะซ้อนเวร` : "";
  outbox.push({ to, text: `📩 ${u.name} ขอ${kind === "swap" ? "แลกเวร" : "ฝากเวร"}\n${describe(s)}${warn}\nพิมพ์ รับ ${s.id} หรือ ปฏิเสธ ${s.id}` });
  save(); return { ok: `ส่งคำขอถึง ${B.name} แล้ว\n${describe(s)}\nรอ ${B.name} พิมพ์ รับ ${s.id} (ถ้าไม่เห็นแจ้งเตือน ให้ ${B.name} พิมพ์ คำขอ)` };
}
function answer(u, id, sid, op) {
  const t = tm(u); if (!t) return { err: NOTEAM };
  const s = t.swaps.find(x => x.id === +sid); if (!s) return { err: `ไม่พบคำขอ #${sid}` };
  if (s.status !== "pending") return { err: `คำขอ #${sid} ปิดไปแล้ว (${{ accepted: "รับแล้ว", rejected: "ปฏิเสธแล้ว", cancelled: "ยกเลิกแล้ว", invalid: "ใช้ไม่ได้แล้ว" }[s.status]})` };
  const A = DB[s.from], B = DB[s.to];
  if (op === "cancel") {
    if (s.from !== id) return { err: "ยกเลิกได้เฉพาะคนที่ส่งคำขอ" };
    s.status = "cancelled"; outbox.push({ to: s.to, text: `${A.name} ยกเลิกคำขอ #${s.id}` }); save(); return { ok: `ยกเลิกคำขอ #${s.id} แล้ว` };
  }
  if (s.to !== id) return { err: "คำขอนี้ไม่ได้ส่งถึงคุณ" };
  if (op === "reject") { s.status = "rejected"; outbox.push({ to: s.from, text: `❌ ${B.name} ปฏิเสธคำขอ #${s.id}\n${describe(s)}` }); save(); return { ok: `ปฏิเสธคำขอ #${s.id} แล้ว` }; }
  const sa = shiftsOn(A, s.a), sb = s.kind === "swap" ? shiftsOn(B, s.b) : [1];
  if (!sa.length || !sb.length) { s.status = "invalid"; save(); return { err: `เวรของคำขอ #${s.id} เปลี่ยนไปแล้ว ใช้คำขอนี้ไม่ได้ ให้ขอใหม่` }; }
  if (s.kind === "swap") { const bs = shiftsOn(B, s.b); delete A.days[s.a]; delete B.days[s.b]; put(A, s.b, bs); put(B, s.a, sa); }
  else { delete A.days[s.a]; put(B, s.a, sa); }
  s.status = "accepted"; outbox.push({ to: s.from, text: `✅ ${B.name} รับคำขอ #${s.id} แล้ว ตารางเวรของคุณอัปเดตแล้ว\n${describe(s)}` });
  save(); return { ok: `รับคำขอ #${s.id} แล้ว ตารางเวรของทั้งสองฝ่ายอัปเดตแล้ว\n${describe(s)}` };
}
function teamInfo(u) {
  const t = tm(u); if (!t) return NOTEAM;
  return `ทีม "${t.name}" (${t.members.length} คน)\nรหัสทีม: ${u.team}\nสมาชิก: ${t.members.map(i => DB[i] && DB[i].name).filter(Boolean).join(", ")}\n\nชวนเพื่อน: ให้พิมพ์ เข้าทีม ${u.team}`;
}
function teamMonth(u, now) {
  const t = tm(u); if (!t) return NOTEAM; const { Y, M } = bkk(now);
  return `ตารางทีม ${t.name} ${MN[M]} ${Y + 543}\n` + t.members.map(i => DB[i]).filter(Boolean).map(m => {
    const a = []; for (let d = 1; d <= dim(Y, M); d++) { const s = shiftsOn(m, key(Y, M, d)).map(x => x.short); if (s.length) a.push(d + " " + s.join("+")); }
    return `${m.name}: ${a.join(", ") || "-"}`;
  }).join("\n");
}
function teamDay(u, arg, now) {
  const t = tm(u); if (!t) return NOTEAM; const k = dkey(arg, now); if (!k) return "วันที่ไม่ถูกต้อง";
  const ms = t.members.map(i => DB[i]).filter(Boolean), work = ms.filter(m => shiftsOn(m, k).length), off = ms.filter(m => (m.days[k] || []).some(i => (m.types.find(x => x.id === i) || {}).kind === "x"));
  return `ทีม ${t.name} วันที่ ${fd(k)}\n` + (work.map(m => `• ${m.name}: ${label(m, k)}`).join("\n") || "ไม่มีคนลงเวร") + (off.length ? `\nหยุด: ${off.map(m => m.name).join(", ")}` : "");
}
function pending(u, id) {
  const t = tm(u); if (!t) return NOTEAM;
  const L = t.swaps.filter(s => s.status === "pending" && (s.from === id || s.to === id)).map(s => `${describe(s)}\n  ${s.to === id ? `รอคุณตอบ → รับ ${s.id} / ปฏิเสธ ${s.id}` : `รอ ${DB[s.to].name} ตอบ (ยกเลิกคำขอ ${s.id})`}`);
  return L.length ? "คำขอที่รออยู่\n" + L.join("\n") : "ไม่มีคำขอที่รออยู่";
}
function teamCmd(u, id, t, now) {
  let m; const R = r => r.err || r.ok, D = "(\\d{1,2}(?:\\/\\d{1,2})?)";
  if ((m = t.match(/^สร้างทีม\s+(.+)$/))) return R(createTeam(u, id, m[1]));
  if ((m = t.match(/^เข้าทีม\s+(\S+)$/))) return R(joinTeam(u, id, m[1]));
  if (t === "ออกทีม") return R(leaveTeam(u, id));
  if (t === "ทีม") return teamInfo(u);
  if (t === "ตารางทีม") return teamMonth(u, now);
  if (t === "ทีมวันนี้") return teamDay(u, String(new Date(now.getTime() + 7 * 36e5).getUTCDate()), now);
  if ((m = t.match(new RegExp(`^ทีม\\s+${D}$`)))) return teamDay(u, m[1], now);
  if (t === "คำขอ") return pending(u, id);
  if ((m = t.match(new RegExp(`^แลกเวร\\s+${D}\\s+กับ\\s+(.+?)\\s+${D}$`)))) return R(newSwap(u, id, "swap", m[1], m[2], m[3], now));
  if ((m = t.match(new RegExp(`^ฝากเวร\\s+${D}\\s+ให้\\s+(.+)$`)))) return R(newSwap(u, id, "give", m[1], m[2], null, now));
  if ((m = t.match(/^(รับ|ปฏิเสธ|ยกเลิกคำขอ)\s+(\d+)$/))) return R(answer(u, id, m[2], { "รับ": "accept", "ปฏิเสธ": "reject", "ยกเลิกคำขอ": "cancel" }[m[1]]));
  return null;
}
function teamData(u, Y, M) {
  const t = tm(u); if (!t) return { team: null };
  const myId = idOf(u);
  const members = t.members.map(i => DB[i]).filter(Boolean).map(m => {
    const days = {}; for (let d = 1; d <= dim(Y, M); d++) { const a = ofMember(m, key(Y, M, d)).map(x => ({ s: x.short, c: color(x), x: x.kind === "x" })).filter(x => !x.x); if (a.length) days[d] = a; }
    return { name: m.name, me: m === u, days };
  });
  const swaps = t.swaps.filter(s => s.status === "pending" && (s.from === myId || s.to === myId)).map(s => ({ id: s.id, text: describe(s), incoming: s.to === myId }));
  return { team: { name: t.name, code: u.team, add: process.env.LINE_ADD_URL || "" }, me: u.name, members, swaps, others: members.filter(m => !m.me).map(m => m.name) };
}
async function profileName(id) {
  try { const r = await fetch("https://api.line.me/v2/bot/profile/" + id, { headers: { Authorization: "Bearer " + TOKEN } }); if (r.ok) return (await r.json()).displayName; } catch {}
  return null;
}
async function push(to, text) {
  try {
    const r = await fetch("https://api.line.me/v2/bot/message/push", { method: "POST", headers: { "Content-Type": "application/json", Authorization: "Bearer " + TOKEN }, body: JSON.stringify({ to, messages: [lineMsg(text)] }) });
    if (!r.ok) console.error("push failed", r.status, await r.text());
    return r.ok;
  } catch (e) { console.error("push error", e.message); return false; }
}
// ===== แจ้งปัญหา / สอบถาม: ลิงก์ Google Form (เปลี่ยนได้ด้วย env SUPPORT_URL) =====
const VISION_KEY = process.env.ANTHROPIC_API_KEY || "", VISION_MODEL = process.env.VISION_MODEL || "claude-sonnet-5-5", IMG_LIMIT = +process.env.IMG_LIMIT || 30; // อ่านรูปใบเสร็จ/สลิป: ตั้ง ANTHROPIC_API_KEY เพื่อเปิดใช้ · จำกัดรูปต่อคนต่อวัน
const SUPPORT_URL = process.env.SUPPORT_URL || "https://docs.google.com/forms/d/e/1FAIpQLSeweIL1OlCuY5aFd58g_T8wbsTKoO_c1YocQQyHaEoe1uesQw/viewform?usp=header";
const SUPPORT_MSG = `📝 แจ้งปัญหา / สอบถามเพิ่มเติม\nกรอกแบบฟอร์มได้ที่ลิงก์นี้ ผู้ดูแลจะติดต่อกลับครับ\n${SUPPORT_URL}`;
const HELP = `วิธีใช้
🗓 เวร
• 16 เช้า / 17 บ่าย / 18 ดึก / 19 OFF — ลงเวร (หลายบรรทัดได้)
• ลบ 16 — ล้างเวร · ตาราง — ดูเวรเดือนนี้
• ตั้งค่า — ดู/แก้ค่าเวร · ค่าเวร — ค้นตามโรงพยาบาล/วอร์ด
• เพิ่มเวร / ลบเวร / รายได้อื่น / รายรับ 500 โบนัส
• พิมพ์รายรับได้เลย: โบนัส 1000 / ทำงาน 500 / โอที 200

💸 ค่าใช้จ่าย
• กินกาแฟ 80 หรือ จ่าย กลางวัน 60 ข้าวมันไก่
• หลายรายการ: ขึ้นบรรทัดใหม่ เช่น หมูปิ้ง 29 ⏎ ขนมหวาน 45
• จ่าย 16 เย็น 80 — ระบุวันที่ · ไม่จ่าย 16 — วันไม่มีรายจ่าย
• รายการจ่าย — ดูรายวัน · ลบจ่าย 16 · งบ 15000
• หมวด / เพิ่มหมวด / ลบหมวด · เวลามื้อ
${VISION_KEY ? "• ส่งรูปใบเสร็จ/สลิป/แคปปฏิทิน — บอทอ่านให้\n" : ""}
📊 สรุป
• สรุป · สรุปวันนี้ · สรุปเดือนนี้ · สรุปรายวัน · ยอดเงิน

🛒 ของใช้
• ของใช้ · ของเหลือ · ต้องซื้อ
• หมด ไข่ · ซื้อแล้ว ไข่ · เพิ่มของ ครัว น้ำตาล 30

👥 ทีม
• สร้างทีม / เข้าทีม รหัส / ตารางทีม / ทีมวันนี้
• แลกเวร 20 กับ ฝน 25 · ฝากเวร 20 ให้ ฝน

⚙️ อื่นๆ
• ปฏิทิน · ลิงก์ใหม่ · เชื่อมปฏิทิน / แยกปฏิทิน
• สถานะ · ต่ออายุ

📝 แจ้งปัญหา/สอบถาม: ${SUPPORT_URL}`;

// ===== รายงานรายวัน: รายการ "- ชื่อ จำนวน บาท" + (รายละเอียด) + รวมยอด =====
const shortHead = k => { const [y, mo, d] = k.split("-"); return `${+d} ${MN[+mo - 1]} ${String((+y + 543) % 100).padStart(2, "0")}`; };
const splitNote = n => { const s = String(n || "").trim(), m = s.match(/^(.*?)\s*[(（]([^()（）]+)[)）]\s*$/); return m ? { t: m[1].trim(), d: m[2].trim() } : { t: s, d: "" }; };
const repTitle = (e, x) => { const t = splitNote(x.n).t, c = catOf(e, x.c).name, g = !x.c || x.c === "o" || /อื่น|ไม่ระบุ/.test(c); return g ? (t || c) : (t ? c + " " + t : c); };
function dayReport(e, k) {
  const l = e.items[k] || [];
  if (!l.length) return `${shortHead(k)}\n\n` + (e.zero && e.zero[k] ? "ไม่มีค่าใช้จ่าย" : "ยังไม่มีรายการ");
  const tot = r2(l.reduce((s, x) => s + x.a, 0));
  return `${shortHead(k)}\n\n` + l.map(x => { const d = splitNote(x.n).d; return `- ${repTitle(e, x)} ${fmtx(x.a)} บาท` + (d ? `\n(${d})` : ""); }).join("\n")
    + `\n\nรวม ${l.length > 1 ? l.map(x => String(+x.a)).join("+") + "=" : ""}${fmtx(tot)} บาท`;
}
function reportCmd(u, t, now) {
  const m = t.match(/^(?:สรุปรายวัน|รายงานวัน)(?:\s+(.+))?$/); if (!m) return null;
  const e = ex(u), { Y, M, D } = bkk(now), keys = m[1] ? parseDayArgs(m[1].trim(), Y, M) : [key(Y, M, D)];
  if (!keys) return BADDAY;
  const has = k => (e.items[k] || []).length, shown = keys.length === 1 ? keys : keys.filter(k => has(k) || (e.zero && e.zero[k]));
  if (!shown.length) return "ไม่มีรายการในช่วงนี้ พิมพ์ เช่น จ่าย กลางวัน 60 ข้าวมันไก่";
  const wi = keys.filter(has), grand = r2(wi.reduce((s, k) => s + e.items[k].reduce((a, x) => a + x.a, 0), 0));
  return shown.map(k => dayReport(e, k)).join("\n\n") + (wi.length > 1 ? `\n\nรวมทุกวัน ${fmtx(grand)} บาท (${wi.length} วัน)` : "");
}
function daySummary(u, now) {
  const { Y, M, D } = bkk(now), k = key(Y, M, D), e = ex(u), sh = shiftsOn(u, k);
  const off = (u.days[k] || []).some(i => (u.types.find(x => x.id === i) || {}).kind === "x");
  const pay = sh.reduce((s, t) => s + (+t.rate || 0), 0), mt = expMonth(e, Y, M).total;
  const body = (e.items[k] || []).length ? dayReport(e, k).split("\n").slice(2).join("\n") : "ค่าใช้จ่าย: " + (e.zero && e.zero[k] ? "ไม่มีค่าใช้จ่าย" : "ยังไม่มีรายการ");
  return `สรุปวันนี้ ${shortHead(k)}\nเวร: ${sh.length ? label(u, k) + ` (${fmt(pay)} บาท)` : off ? "วันหยุด (OFF)" : "ไม่มีเวร"}\n\n${body}`
    + (e.budget ? `\n\nทั้งเดือนใช้ไป ${fmtx(mt)} บาท\n` + budgetTxt(e.budget, mt) : "");
}
function monthSummary(u, Y, M) {
  const e = ex(u), m = expMonth(e, Y, M);
  return shiftSummary(u, Y, M) + (m.n ? "\n\nค่าใช้จ่ายแยกประเภท\n" + expBreakdown(e, m.by, m.menus) : "");
}
const dstr = ms => { const b = bkk(new Date(ms)); return `${b.D} ${MN[b.M]} ${b.Y + 543}`; };
const isAdmin = id => ADMIN_IDS.includes(id);
const isAdminUser = u => { const k = Object.keys(DB).find(k => DB[k] === u); return !!k && isAdmin(k); };
const memberCode = u => u.code || (u.code = genCode());
function subState(u, now) {
  const s = u.sub; if (!s) return { state: "legacy" };
  const t = now.getTime(); if (t < s.until) return { state: s.plan === "paid" ? "paid" : "trial", days: Math.ceil((s.until - t) / 864e5), until: s.until };
  return { state: "expired", until: s.until };
}
function statusText(u, now) {
  const st = subState(u, now), c = memberCode(u);
  const head = st.state === "legacy" ? "สถานะ: ใช้งานได้ไม่จำกัดเวลา" : st.state === "trial" ? `สถานะ: ทดลองใช้ฟรี · เหลือ ${st.days} วัน (ถึง ${dstr(st.until)})`
    : st.state === "paid" ? `สถานะ: สมาชิก · เหลือ ${st.days} วัน (ถึง ${dstr(st.until)})` : `สถานะ: หมดอายุแล้ว (เมื่อ ${dstr(st.until)})`;
  return `${head}\nรหัสสมาชิก: ${c}` + (st.state === "legacy" ? "" : `\n\n${PAY_TEXT}`);
}
const lockMsg = (u, now) => `⏰ ${u.sub && u.sub.plan === "paid" ? "สิทธิ์ใช้งานหมดอายุแล้ว" : "หมดช่วงทดลองใช้ฟรีแล้ว"} (หมดเมื่อ ${dstr(subState(u, now).until)})\nข้อมูลของคุณยังอยู่ครบ และจะกลับมาใช้ได้ทันทีเมื่อต่ออายุ\n\n${PAY_TEXT}\n\nรหัสสมาชิกของคุณ: ${memberCode(u)}\nพิมพ์ สถานะ เพื่อดูสถานะ`;
function adminCmd(t, now) {
  let m; const byCode = c => Object.entries(DB).find(([, v]) => v.code === c.toUpperCase());
  const nm = x => x.name || "(ไม่มีชื่อ)", line = x => { const s = subState(x, now); return `${memberCode(x)} ${nm(x)} · ${s.state === "expired" ? "หมดเมื่อ " + dstr(s.until) : s.state === "legacy" ? "ผู้ใช้เดิม" : "เหลือ " + s.days + " วัน"}`; };
  if ((m = t.match(/^ต่ออายุ\s+([A-Za-z0-9]{6})\s+(\d{1,4})$/))) {
    const f = byCode(m[1]); if (!f) return `ไม่พบรหัสสมาชิก ${m[1].toUpperCase()}`;
    const [uid, x] = f, days = +m[2]; if (!(days >= 1 && days <= 3650)) return "จำนวนวันต้องอยู่ระหว่าง 1–3650";
    if (!x.sub) return `${nm(x)} เป็นผู้ใช้เดิม ใช้งานได้ไม่จำกัดอยู่แล้ว ไม่ต้องต่ออายุ`;
    const base = x.sub.until > now.getTime() ? x.sub.until : now.getTime();
    x.sub = { start: x.sub.start, until: base + days * 864e5, plan: "paid", warn: 99, welcomed: true }; save();
    outbox.push({ to: uid, text: `✅ ต่ออายุให้แล้ว +${days} วัน ใช้งานได้ถึง ${dstr(x.sub.until)}\nขอบคุณที่ใช้บริการครับ` });
    return `ต่ออายุ ${nm(x)} (${m[1].toUpperCase()}) +${days} วัน ✅\nใช้งานได้ถึง ${dstr(x.sub.until)}`;
  }
  if ((m = t.match(/^ยกเลิกสิทธิ์\s+([A-Za-z0-9]{6})$/))) {
    const f = byCode(m[1]); if (!f) return `ไม่พบรหัสสมาชิก ${m[1].toUpperCase()}`; if (!f[1].sub) return "เป็นผู้ใช้เดิม (ไม่จำกัด) ยกเลิกด้วยคำสั่งนี้ไม่ได้";
    f[1].sub.until = now.getTime() - 1; save(); return `ยกเลิกสิทธิ์ ${nm(f[1])} (${m[1].toUpperCase()}) แล้ว`;
  }
  if ((m = t.match(/^สมาชิก\s+([A-Za-z0-9]{6})$/))) {
    const f = byCode(m[1]); if (!f) return `ไม่พบรหัสสมาชิก ${m[1].toUpperCase()}`; const x = f[1], s = subState(x, now);
    return `${nm(x)} (${m[1].toUpperCase()})\n` + (s.state === "legacy" ? "ผู้ใช้เดิม ใช้งานได้ไม่จำกัด" : `แพ็กเกจ: ${x.sub.plan === "paid" ? "สมาชิก" : "ทดลอง"}\nเริ่ม ${dstr(x.sub.start)}\nหมด ${dstr(s.until)} (${s.state === "expired" ? "หมดอายุแล้ว" : "เหลือ " + s.days + " วัน"})`);
  }
  if (t === "ดูสมาชิก") {
    const all = Object.entries(DB).filter(([k]) => !/^(team|hosp):/.test(k)).map(([, v]) => v), c = { trial: 0, paid: 0, expired: 0, legacy: 0 }; all.forEach(x => c[subState(x, now).state]++);
    const soon = all.filter(x => { const s = subState(x, now); return (s.state === "trial" || s.state === "paid") && s.days <= 7; }), exp = all.filter(x => subState(x, now).state === "expired");
    return `👥 สมาชิก ${all.length} คน\nทดลอง ${c.trial} · สมาชิก ${c.paid} · หมดอายุ ${c.expired} · ผู้ใช้เดิม ${c.legacy}`
      + (soon.length ? `\n\n⏳ ใกล้หมด (≤7 วัน)\n` + soon.slice(0, 10).map(line).join("\n") : "") + (exp.length ? `\n\n⛔ หมดอายุแล้ว\n` + exp.slice(0, 10).map(line).join("\n") : "") + `\n\nต่ออายุ: ต่ออายุ รหัส 30`;
  }
  return null;
}
// ===== ฐานข้อมูลค่าเวรรายโรงพยาบาล/วอร์ด (แชร์ร่วมกันทุกคน · ไม่เก็บว่าใครเป็นคนบันทึก) =====
// ค้นด้วย: ค่าเวร → ชื่อโรงพยาบาล → ชื่อวอร์ด · มีข้อมูล = แสดงค่าเวรให้กดใช้ · ยังไม่มี = ใส่ค่าเวรแล้วกดบันทึก คนถัดไปจะเห็นเลย
// เก็บใน DB["hosp:rates"] = { list: [{ h, w, hk, wk, v: [{ r: {m,a,n,om,oa,on}, n: จำนวนคนที่ยืนยัน, t }] }] } (เพิ่มอย่างเดียว ไม่ลบ ดัชนีจึงคงที่)
const HK = [["m", "เช้า"], ["a", "บ่าย"], ["n", "ดึก"], ["om", "OT เช้า"], ["oa", "OT บ่าย"], ["on", "OT ดึก"]];
const hospFlow = new Map(), hospLog = new Map(); // uid -> { step: h|w|r|save, h, w, rates, t } (ไม่เก็บลงไฟล์) · uid -> [เวลาที่บันทึก]
const HDB = () => DB["hosp:rates"] || (DB["hosp:rates"] = { list: [] });
const hnorm = s => String(s || "").toLowerCase().replace(/โรงพยาบาล|รพ\.?|วอร์ด|ward|หอผู้ป่วย|หอ|[\s.\-_/,|]/g, "");
const hclean = s => String(s || "").replace(/[<>"`\\]/g, "").replace(/\s+/g, " ").trim().slice(0, 50);
const hline = r => HK.filter(([k]) => r[k] > 0).map(([k, n]) => `${n} ${fmt(r[k])}`).join(" · ");
const hfind = (h, w) => HDB().list.findIndex(e => e.hk === hnorm(h) && e.wk === hnorm(w));
const HASKH = "ค่าเวรรายโรงพยาบาล 🏥\nพิมพ์ชื่อโรงพยาบาล (เช่น ศิริราช)\n\nพิมพ์รวดเดียวก็ได้: ค่าเวร ศิริราช / ICU\nพิมพ์ ยกเลิก เพื่อออก";
const HEX = "พิมพ์ค่าเวรของวอร์ดนี้ได้เลย เช่น\nเช้า 800 บ่าย 900 ดึก 1000\nมี OT ใส่ต่อท้ายได้ เช่น OT เช้า 700 OT บ่าย 900 OT ดึก 800\n(ใส่เฉพาะที่มี ไม่ต้องครบ)";
function hparse(t) {
  const r = {}, re = /(ot|โอที)?\s*(เช้า|บ่าย|ดึก)\s*[:=]?\s*(\d[\d,]*)/gi; let m;
  while ((m = re.exec(t))) { const v = +m[3].replace(/,/g, ""); if (v > 0 && v <= 20000) r[(m[1] ? "o" : "") + { "เช้า": "m", "บ่าย": "a", "ดึก": "n" }[m[2]]] = v; }
  return r;
}
function hApply(u, r) { // ตั้งค่าเวรของผู้ใช้ตามที่ให้มา (เฉพาะประเภทที่มีค่า)
  const done = []; HK.forEach(([k, n]) => { const t = r[k] > 0 && u.types.find(x => x.id === k); if (t) { t.rate = r[k]; done.push(`${n} ${fmt(r[k])}`); } });
  save(); return done;
}
function hConfirm(u, ei, vi) { // นับคนยืนยันต่อแบบ (1 คน 1 แบบ ถ้าเปลี่ยนแบบจะย้ายคะแนน)
  const L = HDB().list, p = u.hospUse; if (p && p.e === ei && p.v === vi) return;
  if (p) { const pv = L[p.e] && L[p.e].v[p.v]; if (pv && pv.n > 0) pv.n--; }
  L[ei].v[vi].n++; u.hospUse = { e: ei, v: vi };
}
function hShow(idx) {
  const e = HDB().list[idx], vs = e.v.map((v, i) => ({ v, i })).sort((a, b) => b.v.n - a.v.n).slice(0, 3);
  return { text: `🏥 ${e.h} · ${e.w}\nค่าเวรที่มีคนบันทึกไว้:\n` + vs.map((x, j) => `\nแบบที่ ${j + 1} (ยืนยัน ${x.v.n} คน)\n${hline(x.v.r)}`).join("") + "\n\nตรงกับของคุณไหม? กดใช้ได้เลย ถ้าไม่ตรงกดใส่ค่าใหม่",
    quick: vs.map((x, j) => ({ label: `✅ ใช้แบบ ${j + 1}`, data: `ใช้ค่าเวร ${idx}.${x.i}`, display: `ใช้ค่าเวรแบบ ${j + 1}` })).concat([{ label: "✏️ ใส่ค่าใหม่", data: `ค่าเวรใหม่ ${idx}`, display: "ค่าไม่ตรง ใส่ค่าใหม่" }]) };
}
function hHosp(id, h) {
  const hk = hnorm(h); if (!hk) return "ชื่อโรงพยาบาลไม่ถูกต้อง พิมพ์ใหม่อีกครั้ง หรือพิมพ์ ยกเลิก";
  const L = HDB().list, wards = L.filter(e => e.hk === hk).map(e => e.w), q = [{ label: "ยกเลิก", data: "ยกเลิก" }];
  hospFlow.set(id, { step: "w", h, t: Date.now() });
  if (wards.length) return { text: `🏥 ${h}\nมีวอร์ดที่บันทึกไว้แล้ว: ${wards.slice(0, 11).join(", ")}\nกดเลือก หรือพิมพ์ชื่อวอร์ดของคุณ`, quick: wards.slice(0, 11).map(w => ({ label: w.slice(0, 20), data: w, display: w })).concat(q) };
  const sim = [...new Set(L.filter(e => e.hk !== hk && hk.length >= 3 && (e.hk.includes(hk) || hk.includes(e.hk))).map(e => e.h))].slice(0, 5);
  return { text: `🏥 ${h}\nยังไม่มีโรงพยาบาลนี้ในระบบ${sim.length ? "\nหรือหมายถึง: " + sim.join(", ") + " ? (กดเลือกเพื่อใช้ข้อมูลร่วมกัน)" : ""}\n\nพิมพ์ชื่อวอร์ด (เช่น ICU, อายุรกรรมชาย) เพื่อบันทึกค่าเวรใหม่`,
    quick: sim.map(x => ({ label: x.slice(0, 20), data: `ค่าเวร ${x}`, display: x })).concat(q) };
}
function hWard(id, h, w) {
  if (!hnorm(h) || !hnorm(w)) return "ชื่อไม่ถูกต้อง พิมพ์ใหม่อีกครั้ง หรือพิมพ์ ยกเลิก";
  const i = hfind(h, w); if (i >= 0) { hospFlow.delete(id); return hShow(i); }
  hospFlow.set(id, { step: "r", h, w, t: Date.now() });
  return { text: `🏥 ${h} · ${w}\nยังไม่มีข้อมูลค่าเวรของที่นี่ มาช่วยกันบันทึกไว้ให้คนถัดไปนะ\n\n${HEX}`, quick: [{ label: "ยกเลิก", data: "ยกเลิก" }] };
}
function hSave(u, id, fl, useIt) {
  const now = Date.now(), log = (hospLog.get(id) || []).filter(x => now - x < 864e5); if (log.length >= 10) return { err: "วันนี้บันทึกค่าเวรครบ 10 ครั้งแล้ว พรุ่งนี้ลองใหม่ได้เลย" };
  const H = HDB(), hk = hnorm(fl.h), wk = hnorm(fl.w); let ei = hfind(fl.h, fl.w);
  if (ei < 0) { if (H.list.length >= 5000) return { err: "ฐานข้อมูลเต็มชั่วคราว ลองใหม่ภายหลัง" }; H.list.push({ h: fl.h, w: fl.w, hk, wk, v: [] }); ei = H.list.length - 1; }
  const e = H.list[ei]; let vi = e.v.findIndex(v => HK.every(([k]) => (v.r[k] || 0) === (fl.rates[k] || 0)));
  if (vi < 0) { if (e.v.length >= 10) return { err: "ที่นี่มีค่าเวรหลายแบบแล้ว ลองค้นหาแล้วเลือกแบบที่ตรงกับของคุณได้เลย" }; e.v.push({ r: { ...fl.rates }, n: 0, t: now }); vi = e.v.length - 1; }
  hConfirm(u, ei, vi); u.hosp = { h: e.h, w: e.w }; log.push(now); hospLog.set(id, log); hospFlow.delete(id);
  const done = useIt ? hApply(u, fl.rates) : []; save();
  return { ok: `บันทึกค่าเวร ${e.h} · ${e.w} แล้ว ✅\n${hline(fl.rates)}\nคนถัดไปที่เลือกวอร์ดนี้จะเห็นค่านี้ทันที (ข้อมูลแชร์ให้ทุกคน ไม่มีชื่อคุณ)` + (useIt ? `\n\nตั้งเป็นค่าเวรของคุณแล้ว: ${done.join(" · ")}` : "") };
}
function hospCmd(u, id, t) {
  let m; const fl = hospFlow.get(id), live = !!fl && Date.now() - fl.t < 10 * 6e4; if (fl && !live) hospFlow.delete(id);
  if (live && t === "ยกเลิก") { hospFlow.delete(id); return "ยกเลิกแล้ว"; }
  if ((m = t.match(/^ใช้ค่าเวร\s+(\d+)\.(\d+)$/))) {
    const e = HDB().list[+m[1]], v = e && e.v[+m[2]]; if (!v) return "ไม่พบข้อมูลนี้แล้ว พิมพ์ ค่าเวร เพื่อค้นใหม่";
    hConfirm(u, +m[1], +m[2]); u.hosp = { h: e.h, w: e.w }; const done = hApply(u, v.r);
    return `ตั้งค่าเวรตาม ${e.h} · ${e.w} แล้ว ✅\n${done.join(" · ")}\nดูค่าเวรทั้งหมดพิมพ์ ตั้งค่า (ปรับเองได้: ตั้งค่า เช้า 850)`;
  }
  if ((m = t.match(/^ค่าเวรใหม่\s+(\d+)$/))) { const e = HDB().list[+m[1]]; if (!e) return "ไม่พบข้อมูลนี้แล้ว พิมพ์ ค่าเวร เพื่อค้นใหม่"; hospFlow.set(id, { step: "r", h: e.h, w: e.w, t: Date.now() }); return { text: `🏥 ${e.h} · ${e.w}\nใส่ค่าเวรที่ถูกต้องของคุณ จะบันทึกเพิ่มเป็นอีกแบบ\n\n${HEX}`, quick: [{ label: "ยกเลิก", data: "ยกเลิก" }] }; }
  if (t === "บันทึกค่าเวร" || t === "บันทึกและใช้ค่าเวร") { if (!live || fl.step !== "save") return "หมดเวลาแล้ว พิมพ์ ค่าเวร เพื่อเริ่มใหม่"; const r = hSave(u, id, fl, t === "บันทึกและใช้ค่าเวร"); return r.err || r.ok; }
  if ((m = t.match(/^ค่าเวร(?:\s+(.+))?$/))) {
    const arg = (m[1] || "").trim(); if (!arg) { hospFlow.set(id, { step: "h", t: Date.now() }); return { text: HASKH, quick: [{ label: "ยกเลิก", data: "ยกเลิก" }] }; }
    const p = arg.split(/\s*[\/|,]\s*/), w = hclean(p.slice(1).join(" "));
    return p.length >= 2 && hclean(p[0]) && w ? hWard(id, hclean(p[0]), w) : hHosp(id, hclean(arg));
  }
  if (live && !CMDW.test(t)) {
    if (fl.step === "h") return hHosp(id, hclean(t));
    if (fl.step === "w") return hWard(id, fl.h, hclean(t));
    if (fl.step === "r" || fl.step === "save") {
      const r = hparse(t); if (!Object.keys(r).length) return { text: `อ่านค่าเวรไม่ได้ ลองพิมพ์แบบนี้\n${HEX}`, quick: [{ label: "ยกเลิก", data: "ยกเลิก" }] };
      hospFlow.set(id, { step: "save", h: fl.h, w: fl.w, rates: r, t: Date.now() });
      return { text: `🏥 ${fl.h} · ${fl.w}\n${hline(r)}\n\nกดบันทึกเพื่อให้คนที่อยู่วอร์ดเดียวกันไม่ต้องใส่เอง (พิมพ์ค่าใหม่ทับได้ถ้าจะแก้)`,
        quick: [{ label: "💾 บันทึก", data: "บันทึกค่าเวร" }, { label: "💾 บันทึก+ใช้กับฉัน", data: "บันทึกและใช้ค่าเวร", display: "บันทึกและใช้เป็นค่าเวรของฉัน" }, { label: "ยกเลิก", data: "ยกเลิก" }] };
    }
  } else if (live) hospFlow.delete(id);
  return null;
}
function handle(id, text, now = new Date(), base = "") {
  const u = user(id), t = text.trim(), adm = isAdmin(id);
  if (adm) { const r = adminCmd(t, now); if (r) return r; }
  if (t === "ไอดีของฉัน") return `LINE userId ของคุณ:\n${id}`;
  if (/^(แจ้งปัญหา|สอบถาม|ติดต่อ(ผู้ดูแล)?)$/.test(t)) return SUPPORT_MSG;
  if (/^(สถานะ|สถานะสมาชิก|รหัสสมาชิก|ชำระเงิน|ต่ออายุ(\s+.*)?)$/.test(t)) return statusText(u, now);
  const st = subState(u, now);
  if (st.state === "expired" && !adm) return lockMsg(u, now);
  const out = handleCore(id, text, now, base), extra = [];
  if (u.sub) {
    if (!u.sub.welcomed) { u.sub.welcomed = true; save(); if (st.state === "trial") extra.push(`🎁 ทดลองใช้ฟรี ${TRIAL_DAYS} วัน ใช้งานได้ถึง ${dstr(st.until)}\nพิมพ์ สถานะ เพื่อดูวันที่เหลือ`); }
    else if ((st.state === "trial" || st.state === "paid") && st.days <= 7) {
      const th = st.days <= 1 ? 1 : st.days <= 3 ? 3 : 7;
      if (u.sub.warn > th) { u.sub.warn = th; save(); extra.push(`⏳ ${st.state === "trial" ? "ช่วงทดลองใช้ฟรี" : "สิทธิ์ใช้งาน"}จะหมดในอีก ${st.days} วัน (${dstr(st.until)})\nพิมพ์ ต่ออายุ เพื่อดูวิธีต่ออายุ`); }
    }
  }
  if (!extra.length) return out;
  const ex = extra.join("\n\n");
  if (typeof out === "string") return { text: out, extra: ex };
  out.extra = ex; return out;
}
function handleCore(id, text, now = new Date(), base = "") {
  const u = user(id), t = text.trim(), { Y, M } = bkk(now); let m;
  if (/^(ช่วยเหลือ|help|เมนู)$/i.test(t)) return { text: HELP, quick: [{ label: "📝 แจ้งปัญหา/สอบถาม", uri: SUPPORT_URL }] };
  const hp = hospCmd(u, id, t); if (hp) return hp;
  const ak = asking.get(id);
  if (ak) {
    asking.delete(id);
    if (Date.now() - ak.t < 10 * 6e4) {
      const isShift = /^(1|เวร|ปฏิทินเวร|สรุปเวร)$/.test(t), isExp = /^(2|ค่าใช้จ่าย|จ่าย|อาหาร|ปฏิทินค่าใช้จ่าย|ปฏิทินจ่าย|สรุปค่าใช้จ่าย|สรุปจ่าย)$/.test(t);
      if (isShift || isExp) {
        if (ak.kind === "sum") return sumCard(isExp ? expSummary(u, Y, ak.mo) : shiftSummary(u, Y, ak.mo));
        return calReply(u, base, isExp ? "exp" : "shift");
      }
    }
  }
  const rp = reportCmd(u, t, now); if (rp) return sumCard(rp);
  const sk = stockCmd(u, t, now); if (sk) return sk;
  if (t === "สรุปวันนี้") return sumCard(daySummary(u, now));
  if (t === "สรุปเดือนนี้") return sumCard(monthSummary(u, Y, M));
  if ((m = t.match(/^สรุป(เวร)?\s*(\d{1,2})?$/))) {
    const mo = m[2] ? +m[2] - 1 : M; if (mo < 0 || mo > 11) return "เดือนต้องเป็น 1–12";
    if (m[1]) return sumCard(shiftSummary(u, Y, mo));
    asking.set(id, { t: Date.now(), kind: "sum", mo }); return ASKSUM;
  }
  if (t === "ปฏิทิน" || t === "ลิงก์ใหม่") {
    const fresh = t === "ลิงก์ใหม่"; if (fresh) { u.token = null; tok(u); save(); }
    asking.set(id, { t: Date.now(), kind: "cal" });
    return (fresh ? "สร้างลิงก์ใหม่แล้ว (ลิงก์เก่าใช้ไม่ได้)\n\n" : "") + ASK;
  }
  if (t === "ปฏิทินเวร") return calReply(u, base, "shift");
  if (/^ปฏิทิน(ค่าใช้จ่าย|จ่าย)$/.test(t)) return calReply(u, base, "exp");
  if (t === "ตาราง") {
    const L = []; for (let d = 1; d <= dim(Y, M); d++) { const a = (u.days[key(Y, M, d)] || []).map(i => u.types.find(x => x.id === i)).filter(Boolean); if (a.length) L.push(d + " " + a.map(alias).join(" ")); }
    return sumCard(`ตารางเวร ${MN[M]} ${Y + 543}\n` + (L.join("\n") || "ยังไม่มีเวร พิมพ์เช่น 16 เช้า"));
  }
  if (t === "ตั้งค่า") return "ค่าเวร\n" + u.types.filter(x => x.kind !== "x").map(x => `${x.name}: ${fmt(x.rate)} บาท`).join("\n") + "\n\nรายได้อื่น\n" + (u.other.map(o => `${o.name}: ${fmt(o.amt)}`).join("\n") || "-");
  if ((m = t.match(/^ตั้งค่า\s+(.+?)\s+(\d+)$/))) { const x = find(u, m[1]); if (!x || x.kind === "x") return `ไม่พบเวร "${m[1]}"`; x.rate = +m[2]; save(); return `ตั้งค่า ${x.name} เป็น ${fmt(x.rate)} บาท`; }
  if ((m = t.match(/^เพิ่มเวร\s+(\S+)\s+(\S+)\s+(\d+)(?:\s+(ot|หยุด))?$/i))) {
    if (find(u, m[1]) || find(u, m[2])) return "ชื่อหรือตัวย่อนี้มีอยู่แล้ว";
    const kind = !m[4] ? "s" : m[4].toLowerCase() === "ot" ? "o" : "x";
    u.types.push({ id: "c" + Date.now(), name: m[1], short: m[2], rate: kind === "x" ? 0 : +m[3], kind }); save(); return `เพิ่ม ${m[1]} (${m[2]}) ${fmt(+m[3])} บาท แล้ว`;
  }
  if ((m = t.match(/^ลบเวร\s+(\S+)$/))) {
    const x = find(u, m[1]); if (!x) return `ไม่พบเวร "${m[1]}"`;
    u.types = u.types.filter(y => y !== x); Object.keys(u.days).forEach(k => { u.days[k] = u.days[k].filter(i => i !== x.id); if (!u.days[k].length) delete u.days[k]; });
    save(); return `ลบ ${x.name} แล้ว`;
  }
  if ((m = t.match(/^ลบ\s+(\d{1,2})$/))) { delete u.days[key(Y, M, +m[1])]; save(); return `ล้างเวรวันที่ ${m[1]} แล้ว`; }
  if ((m = t.match(/^รายได้อื่น\s+(\S+)\s+(\d+)$/))) { const o = u.other.find(x => x.name === m[1]); if (o) o.amt = +m[2]; else u.other.push({ name: m[1], amt: +m[2] }); save(); return `บันทึก ${m[1]} ${fmt(+m[2])} บาท`; }
  if ((m = t.match(/^รายจ่าย\s+(\S+)\s+(\d+)$/))) { u.expense = u.expense || []; const o = u.expense.find(x => x.name === m[1]); if (o) o.amt = +m[2]; else u.expense.push({ name: m[1], amt: +m[2] }); save(); return `บันทึกรายจ่าย ${m[1]} ${fmt(+m[2])} บาท/เดือน`; }
  if ((m = t.match(/^ลบรายจ่าย\s+(\S+)$/))) { u.expense = (u.expense || []).filter(x => x.name !== m[1]); save(); return `ลบรายจ่าย ${m[1]} แล้ว`; }
  if ((m = t.match(/^ลบรายได้อื่น\s+(\S+)$/))) { u.other = u.other.filter(x => x.name !== m[1]); save(); return `ลบ ${m[1]} แล้ว`; }
  if ((m = t.match(/^ชื่อ\s+(.+)$/))) { const r = rename(u, id, m[1]); return r.err || r.ok; }
  const ic = incomeCmd(u, t, Y, M); if (ic) return sumCard(ic);
  const xr = expCmd(u, text, now, id); if (xr) return xr;
  const g = teamCmd(u, id, t, now); if (g) return g;
  // ----- ปุ่ม ✏️ แก้ไข / ✕ ลบ บนการ์ดเวร -----
  const DK = "(\\d{4}-\\d{2}-\\d{2})";
  if ((m = t.match(new RegExp(`^แก้เวรวัน\\s+${DK}$`)))) {
    const k = m[1], [, mo, dd] = k.split("-").map(Number), cur = ofMember(u, k);
    return { text: `✏️ แก้เวรวันที่ ${dd} ${MN[mo - 1]}\nตอนนี้: ${cur.length ? cur.map(alias).join("+") : "ไม่มีเวร"}\n\n• แตะปุ่มด้านล่างเพื่อเปลี่ยนเป็นเวรอื่น\n• หรือพิมพ์เอง เช่น ${dd} เช้า บ่าย (ลงหลายเวรในวันเดียว)`,
      quick: u.types.slice(0, 11).map(x => ({ label: alias(x).slice(0, 20), data: `ตั้งเวรวัน ${k} ${x.id}`, display: `เปลี่ยนเป็น ${x.name}` })).concat([{ label: "🗑 ลบเวรวันนี้", data: `ลบเวรวัน ${k}`, display: "ลบเวรวันนี้" }]) };
  }
  if ((m = t.match(new RegExp(`^ตั้งเวรวัน\\s+${DK}\\s+(\\S+)$`)))) {
    const x = u.types.find(y => y.id === m[2]); if (!x) return "ไม่พบเวรนี้แล้ว";
    const [yy, mo, dd] = m[1].split("-").map(Number); u.days[m[1]] = [x.id]; save();
    return shiftCard(u, yy, mo - 1, [dd], { title: "แก้ไขสำเร็จ ✅" });
  }
  if ((m = t.match(new RegExp(`^ลบเวรวัน\\s+${DK}$`)))) {
    const k = m[1], [, mo, dd] = k.split("-").map(Number); if (!ofMember(u, k).length) return "วันนี้ไม่มีเวรแล้ว (อาจถูกลบไปแล้ว)";
    return { text: `ล้างเวรวันที่ ${dd} ${MN[mo - 1]} ใช่ไหม?\n${label(u, k) || "OFF"}`, quick: [{ label: "🗑 ลบเลย", data: `ยืนยันลบเวรวัน ${k}`, display: "ลบเลย" }, { label: "ไม่ลบ", data: "ยกเลิกลบ", display: "ไม่ลบ" }] };
  }
  if ((m = t.match(new RegExp(`^ยืนยันลบเวรวัน\\s+${DK}$`)))) {
    const [yy, mo, dd] = m[1].split("-").map(Number); delete u.days[m[1]]; save();
    return `ล้างเวรวันที่ ${dd} ${MN[mo - 1]} แล้ว ✅\nรายได้เดือนนี้ ${fmt(calc(u, yy, mo - 1).total)} บาท`;
  }
  const r = parseDays(u, text, Y, M), ds = Object.keys(r);
  if (!ds.length) { // พิมพ์ "ชื่อรายการ ราคา" เช่น กินกาแฟ 80 = จดค่าใช้จ่าย (เลือกมื้อตามเวลาให้)
    // หลายรายการ: ขึ้นบรรทัดใหม่ หรือคั่นด้วย ", " หลังราคา
    const lines = t.split(/\n|(?<=\d|บาท|฿)\s*[,，]\s+/).map(x => x.trim()).filter(Boolean), good = [], unread = [];
    lines.forEach(line => {
      const bm = line.match(/^([^\d\s][^\d\n]{0,38}?)\s*(\d[\d,]*(?:\.\d{1,2})?)\s*(?:บาท|฿)?$/);
      if (bm && !CMDW.test(bm[1]) && !INC_LINE.test(line)) good.push(`${bm[1].trim()} ${bm[2]}`); else unread.push(line);
    });
    if (!good.length) return UNK;
    if (unread.length) return `ยังไม่ได้จด เพราะอ่านบางบรรทัดไม่ได้:\n${unread.join("\n")}\n\nแก้แล้วส่งใหม่ทั้งหมดได้เลย (รายรับหรือคำสั่งอื่น ให้ส่งแยกข้อความ)`;
    return expAdd(u, good.join("\n"), now, true, id);
  }
  ds.forEach(d => { u.days[key(Y, M, d)] = r[d]; }); save();
  return shiftCard(u, Y, M, ds.map(Number).sort((a, b) => a - b));
}

function lineMsg(out) { // out = ข้อความล้วน | { flex, alt, quick? } | { text, quick? }
  if (typeof out === "string") return { type: "text", text: out.slice(0, 4900) };
  const m = out.flex ? { type: "flex", altText: String(out.alt || "การ์ดจากบอท").slice(0, 400), contents: out.flex } : { type: "text", text: String(out.text || "").slice(0, 4900) };
  if (out.quick && out.quick.length) m.quickReply = { items: out.quick.slice(0, 13).map(q => ({ type: "action", action: q.uri ? { type: "uri", label: String(q.label).slice(0, 20), uri: q.uri } : { type: "postback", label: String(q.label).slice(0, 20), data: String(q.data).slice(0, 300), displayText: String(q.display || q.label).slice(0, 300) } })) };
  return m;
}
async function reply(token, text) {
  const r = await fetch("https://api.line.me/v2/bot/message/reply", { method: "POST",
    headers: { "Content-Type": "application/json", Authorization: "Bearer " + TOKEN },
    body: JSON.stringify({ replyToken: token, messages: [lineMsg(text)].concat(text && text.extra ? [{ type: "text", text: String(text.extra).slice(0, 4900) }] : []) }) });
  if (!r.ok) console.error("reply failed", r.status, await r.text());
}
function api(req, res, t, act, url) {
  const u = byTok(t), send = (c, o) => { res.writeHead(c, { "Content-Type": "application/json", "Cache-Control": "no-store" }); res.end(JSON.stringify(o)); };
  if (!u) return send(404, { error: "not found" });
  { const st = subState(u, new Date()); if (st.state === "expired" && !isAdminUser(u)) return send(402, { error: "หมดอายุการใช้งาน", expired: true, until: st.until, untilText: dstr(st.until), code: memberCode(u), pay: PAY_TEXT }); }
  const now = bkk(new Date());
  if (act === "month" && req.method === "GET") {
    const q = url.searchParams, Y = q.has("y") ? +q.get("y") : now.Y, M = q.has("m") ? +q.get("m") : now.M;
    if (!(M >= 0 && M <= 11)) return send(400, { error: "bad month" });
    return send(200, monthData(u, Y, M));
  }
  if (act === "team" && req.method === "GET") {
    const q = url.searchParams, Y = q.has("y") ? +q.get("y") : now.Y, M = q.has("m") ? +q.get("m") : now.M;
    return send(200, teamData(u, Y, M >= 0 && M <= 11 ? M : now.M));
  }
  if (act === "hosp" && req.method === "GET") { // ค้นค่าเวรตามโรงพยาบาล/วอร์ด (ข้อมูลแชร์ร่วมกัน)
    const q = url.searchParams, L = HDB().list, h = hclean(q.get("h")), w = hclean(q.get("w")); let found = null;
    if (hnorm(h) && hnorm(w)) { const i = hfind(h, w); if (i >= 0) { const e = L[i]; found = { e: i, h: e.h, w: e.w, v: e.v.map((v, vi) => ({ vi, r: v.r, n: v.n })).sort((a, b) => b.n - a.n).slice(0, 3) }; } }
    return send(200, { hospitals: [...new Set(L.map(e => e.h))].slice(0, 500), wards: hnorm(h) ? L.filter(e => e.hk === hnorm(h)).map(e => e.w) : [], found, mine: u.hosp || null });
  }
  if (act === "exp" && req.method === "GET") {
    const q = url.searchParams, Y = q.has("y") ? +q.get("y") : now.Y, M = q.has("m") ? +q.get("m") : now.M;
    if (!(M >= 0 && M <= 11) || !Number.isInteger(Y)) return send(400, { error: "bad month" });
    return send(200, expData(u, Y, M));
  }
  if (req.method !== "POST") return send(405, { error: "method" });
  const chunks = []; let n = 0;
  req.on("data", c => { n += c.length; if (n < 1e5) chunks.push(c); });
  req.on("end", () => {
    try {
      const b = JSON.parse(Buffer.concat(chunks)), kd = i => u.types.find(x => x.id === i);
      const str = (v, max) => typeof v === "string" ? v.trim().slice(0, max) : "";
      const num = v => Math.min(1e6, Math.max(0, Math.round(+v) || 0));
      const okc = c => /^#[0-9a-f]{6}$/i.test(c);
      const y = +b.y, m = +b.m, [Y, M] = Number.isInteger(y) && m >= 0 && m <= 11 ? [y, m] : [now.Y, now.M];
      const strip = id => Object.keys(u.days).forEach(k => { u.days[k] = u.days[k].filter(i => i !== id); if (!u.days[k].length) delete u.days[k]; });
      const done = extra => { save(); send(200, Object.assign(monthData(u, Y, M), extra)); };
      if (act === "send") { // ปุ่มบนหน้าเว็บ: ส่งสรุปเป็นการ์ดเข้าแชทบอทของตัวเอง
        const text = str(b.text, 8000), to = idOf(u); if (!text) return send(400, { error: "ไม่มีข้อความให้ส่ง" });
        if (Date.now() - (sentAt.get(to) || 0) < 10000) return send(429, { error: "เพิ่งส่งไป รอ 10 วินาทีแล้วลองใหม่" });
        sentAt.set(to, Date.now());
        push(to, sumCard(text)).then(ok => { if (!ok) sentAt.delete(to); send(ok ? 200 : 502, ok ? { ok: true } : { error: "ส่งเข้าแชทไม่สำเร็จ (โควตาข้อความ LINE อาจเต็ม)" }); });
        return;
      }
      if (act === "note") { // โน้ตรายวันในปฏิทินเวร (ข้อความว่าง = ลบ)
        const d = +b.d; if (!(Number.isInteger(d) && d >= 1 && d <= dim(Y, M))) return send(400, { error: "bad date" });
        const k = key(Y, M, d), t = str(b.text, 5000); u.notes = u.notes || {};
        if (t) u.notes[k] = t; else delete u.notes[k];
        return done();
      }
      if (act === "day") {
        const d = +b.d; if (!(d >= 1 && d <= dim(Y, M))) return send(400, { error: "bad date" });
        let ids = [...new Set((b.ids || []).filter(kd))];
        if (ids.some(i => kd(i).kind === "x")) ids = ids.filter(i => kd(i).kind === "x").slice(0, 1);
        const k = key(Y, M, d); if (ids.length) u.days[k] = ids; else delete u.days[k];
        return done();
      }
      if (act === "hosp") {
        const id = idOf(u), rates = {}; HK.forEach(([k]) => { const v = Math.round(+(b.rates && b.rates[k])); if (v > 0 && v <= 20000) rates[k] = v; });
        if (b.op === "use") {
          const ei = Math.floor(+b.e), vi = Math.floor(+b.v), e = HDB().list[ei], v = e && e.v[vi]; if (!v) return send(400, { error: "ไม่พบข้อมูลนี้แล้ว ลองค้นหาใหม่" });
          hConfirm(u, ei, vi); u.hosp = { h: e.h, w: e.w }; const d = hApply(u, v.r);
          return done({ hospMsg: `ตั้งค่าเวรตาม ${e.h} · ${e.w} แล้ว: ${d.join(" · ")}` });
        }
        if (b.op === "save") {
          const h = hclean(b.h), w = hclean(b.w); if (!hnorm(h) || !hnorm(w)) return send(400, { error: "กรอกชื่อโรงพยาบาลและวอร์ดก่อน" });
          if (!Object.keys(rates).length) return send(400, { error: "ใส่ค่าเวรอย่างน้อย 1 ช่อง" });
          const r = hSave(u, id, { h, w, rates }, !!b.use); if (r.err) return send(400, { error: r.err });
          return done({ hospMsg: r.ok });
        }
        return send(400, { error: "bad op" });
      }
      if (act === "type") {
        if (b.op === "add") {
          const name = str(b.name, 30), kind = ["s", "o", "x"].includes(b.kind) ? b.kind : "s";
          const short = str(b.short, 6) || (kind === "o" ? "OT" : name.replace(/^เวร/, "").slice(0, 2));
          if (!name) return send(400, { error: "ต้องใส่ชื่อเวร" });
          if (find(u, name) || (short.toLowerCase() !== "ot" && find(u, short))) return send(409, { error: "ชื่อหรือตัวย่อนี้มีอยู่แล้ว" });
          u.types.push({ id: "c" + Date.now(), name, short, rate: kind === "x" ? 0 : num(b.rate), kind, color: okc(b.color) ? b.color : undefined });
        } else if (b.op === "update") {
          const x = kd(b.id); if (!x) return send(404, { error: "ไม่พบเวร" });
          if (b.name !== undefined) { const nm = str(b.name, 30); if (!nm) return send(400, { error: "ต้องใส่ชื่อเวร" }); x.name = nm; }
          if (b.rate !== undefined && x.kind !== "x") x.rate = num(b.rate);
          if (b.short !== undefined) x.short = str(b.short, 6) || x.short;
          if (okc(b.color)) x.color = b.color;
        } else if (b.op === "delete") {
          const x = kd(b.id); if (!x) return send(404, { error: "ไม่พบเวร" });
          u.types = u.types.filter(y => y !== x); strip(x.id);
        } else return send(400, { error: "bad op" });
        return done();
      }
      if (act === "other") {
        const L = b.list === "expense" ? "expense" : "other"; u[L] = u[L] || [];
        if (b.op === "add") {
          const name = str(b.name, 30), amt = num(b.amt); if (!name || !amt) return send(400, { error: "ต้องใส่ชื่อและจำนวนเงิน" });
          const o = u[L].find(x => x.name === name); if (o) o.amt = amt; else u[L].push({ name, amt });
        } else if (b.op === "delete") u[L] = u[L].filter(x => x.name !== b.name);
        else return send(400, { error: "bad op" });
        return done();
      }
      if (act === "import") {
        const r = parseDays(u, str(b.text, 20000), Y, M), ds = Object.keys(r);
        ds.forEach(d => { u.days[key(Y, M, d)] = r[d]; });
        return done({ imported: ds.length });
      }
      if (act === "exp") {
        const x = ex(u);
        if (b.op === "add") {
          const d = +b.d; if (!(d >= 1 && d <= dim(Y, M))) return send(400, { error: "bad date" });
          if (!x.cats.some(c => c.id === b.cat)) return send(400, { error: "เลือกหมวดก่อน" });
          const r = addExp(x, key(Y, M, d), b.cat, b.amt, str(b.note, 40), Y === now.Y && M === now.M && d === now.D ? now.H * 60 + now.I : undefined); if (r.err) return send(400, { error: r.err });
        } else if (b.op === "del") {
          const k = key(Y, M, +b.d), l = (x.items[k] || []).filter(i => i.i !== b.id); if (l.length) x.items[k] = l; else delete x.items[k];
        } else if (b.op === "catadd") {
          const r = addCat(x, str(b.name, 20), b.color); if (r.err) return send(400, { error: r.err });
        } else if (b.op === "catupd") {
          const c = x.cats.find(i => i.id === b.id); if (!c) return send(404, { error: "ไม่พบหมวด" });
          if (b.name !== undefined) {
            const nm = str(b.name, 20); if (!nm) return send(400, { error: "ต้องใส่ชื่อหมวด" });
            if (x.cats.some(i => i !== c && i.name.toLowerCase() === nm.toLowerCase())) return send(409, { error: "มีหมวดนี้แล้ว" });
            c.name = nm;
          }
          if (okc(b.color)) c.color = b.color;
        } else if (b.op === "zero") {
          const ds = (Array.isArray(b.ds) ? b.ds : [b.d]).map(Number).filter(d => d >= 1 && d <= dim(Y, M)).slice(0, 31);
          if (!ds.length) return send(400, { error: "bad date" });
          let set = 0;
          ds.forEach(d => { const k = key(Y, M, d); if (!b.on) delete x.zero[k]; else if (!(x.items[k] || []).length) { x.zero[k] = 1; set++; } });
          if (b.on && !set) return send(400, { error: "วันที่เลือกมีรายการค่าใช้จ่ายอยู่แล้ว" });
        } else if (b.op === "catdel") x.cats = x.cats.filter(i => i.id !== b.id);
        else if (b.op === "budget") x.budget = Math.min(1e8, Math.max(0, r2(+b.amt || 0)));
        else if (b.op === "incadd") { const r = addInc(x, Y, M, b.amt, str(b.note, 40)); if (r.err) return send(400, { error: r.err }); }
        else if (b.op === "incdel") delInc(x, Y, M, String(b.id));
        else if (b.op === "meal") { const r = setMeal(x, b); if (r.err) return send(400, { error: r.err }); }
        else if (b.op === "link") x.link = b.on !== false && b.on !== 0 && b.on !== "0";
        else if (/^s(add|upd|st|del|bought|adj)$/.test(b.op)) { const r = stockOp(u, b, new Date()); if (r.err) return send(400, { error: r.err }); }
        else return send(400, { error: "bad op" });
        save(); return send(200, expData(u, Y, M));
      }
      if (act === "team" || act === "swap") {
        const id = idOf(u); let r;
        if (act === "team") r = b.op === "create" ? createTeam(u, id, str(b.name, 30)) : b.op === "join" ? joinTeam(u, id, str(b.code, 12)) : b.op === "leave" ? leaveTeam(u, id) : b.op === "name" ? rename(u, id, str(b.name, 20)) : { err: "bad op" };
        else r = b.op === "new" ? newSwap(u, id, b.kind === "give" ? "give" : "swap", String(b.a), str(b.name, 20), String(b.b), new Date()) : ["accept", "reject", "cancel"].includes(b.op) ? answer(u, id, b.id, b.op) : { err: "bad op" };
        if (r.err) return send(400, { error: r.err });
        save(); flush();
        return send(200, Object.assign(teamData(u, Y, M), { msg: r.ok }));
      }
      send(404, { error: "not found" });
    } catch { send(400, { error: "bad request" }); }
  });
}
module.exports = { handle, outbox, imageEntry, sumStock, buildStockSummary, stockRows };
if (require.main === module) {
  if (!SECRET || !TOKEN) { console.error("ตั้งค่าไม่ครบ ยังไม่ได้ใส่ใน Environment:", [!SECRET && "LINE_CHANNEL_SECRET", !TOKEN && "LINE_CHANNEL_ACCESS_TOKEN"].filter(Boolean).join(", ")); process.exit(1); }
  let host = "-"; try { host = new URL(SB_URL).host; } catch {}
  console.log("storage:", useSB ? "supabase (" + host + ")" : "ไฟล์ " + FILE);
  loadDB().then(() => extendTrials()).then(() => http.createServer((req, res) => {
    const url = new URL(req.url, "http://x"), base = process.env.BASE_URL || `https://${req.headers["x-forwarded-host"] || req.headers.host}`;
    let m;
    if (req.method === "GET" && (m = url.pathname.match(/^\/c\/(\w+)$/))) {
      if (!byTok(m[1])) { res.writeHead(404).end("not found"); return; }
      res.writeHead(200, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" });
      { const _f = __dirname + "/calendar.html", _d = new Date(fs.statSync(_f).mtimeMs + 7 * 3600 * 1000), _p = n => String(n).padStart(2, "0"),
          _t = `${_d.getUTCDate()} ${["ม.ค.","ก.พ.","มี.ค.","เม.ย.","พ.ค.","มิ.ย.","ก.ค.","ส.ค.","ก.ย.","ต.ค.","พ.ย.","ธ.ค."][_d.getUTCMonth()]} ${_d.getUTCFullYear() + 543} ${_p(_d.getUTCHours())}:${_p(_d.getUTCMinutes())} น.`;
        res.end(fs.readFileSync(_f, "utf8").replace("{{UPDATED}}", _t)); return; }
    }
    if ((m = url.pathname.match(/^\/api\/(\w+)\/(month|day|note|type|other|import|team|swap|exp|hosp|send)$/))) { api(req, res, m[1], m[2], url); return; }
    if (req.method !== "POST") { res.end("shift bot ok"); return; }
    const chunks = []; req.on("data", c => chunks.push(c)); req.on("end", () => {
      const raw = Buffer.concat(chunks);
      const sig = crypto.createHmac("sha256", SECRET).update(raw).digest("base64");
      if (sig !== req.headers["x-line-signature"]) { res.writeHead(401).end("bad signature"); return; }
      res.writeHead(200).end("ok");
      try { (JSON.parse(raw).events || []).forEach(ev => {
        if (ev.type === "message" && ev.message.type === "text" && ev.source.userId) (async () => {
          const id = ev.source.userId, text = ev.message.text.trim();
          if (ev.source.type !== "user" && !/^(ตารางทีม|ทีมวันนี้|ทีม\s+\d{1,2}(\/\d{1,2})?)$/.test(text)) return; // ในกลุ่มตอบเฉพาะคำสั่งดูตารางทีม (ไม่เปิดเผยรายได้)
          const u = user(id); if (!u.name && ev.source.type === "user") { const n = await profileName(id); if (n) { u.name = n.slice(0, 20); save(); } }
          await reply(ev.replyToken, handle(id, ev.message.text, new Date(), base)); flush();
        })().catch(console.error);
        if (ev.type === "message" && ev.message.type === "image" && ev.source.type === "user" && ev.source.userId) (async () => { // รูปใบเสร็จ/สลิป
          await reply(ev.replyToken, await imageEntry(ev.source.userId, ev.message.id, new Date())); flush();
        })().catch(console.error);
        if (ev.type === "postback" && ev.postback && ev.postback.data && ev.source.type === "user" && ev.source.userId) (async () => { // ปุ่มบนการ์ด (✏️ ✕ และตัวเลือกด่วน)
          await reply(ev.replyToken, handle(ev.source.userId, ev.postback.data, new Date(), base)); flush();
        })().catch(console.error);
        if (ev.type === "follow") { const fu = ev.source.userId ? user(ev.source.userId) : null, fs_ = fu && fu.sub && subState(fu, new Date()).state === "trial" ? subState(fu, new Date()) : null; if (fu && fs_) { fu.sub.welcomed = true; save(); }
          reply(ev.replyToken, fs_ ? { text: `🎁 ทดลองใช้ฟรี ${TRIAL_DAYS} วัน ใช้งานได้ถึง ${dstr(fs_.until)}`, extra: HELP } : HELP).catch(console.error); } // ข้อความที่ 1 = แจ้งทดลองใช้ฟรี · ข้อความที่ 2 = คู่มือการใช้งาน
      }); } catch (e) { console.error(e); }
    });
  }).listen(PORT, () => console.log("listening on " + PORT))).catch(e => { console.error("โหลดข้อมูลจาก Supabase ไม่ได้ ตรวจ SUPABASE_URL / SUPABASE_KEY และตาราง bot_data |", e.message, e.cause ? "| " + (e.cause.message || e.cause) : ""); process.exit(1); });
}
