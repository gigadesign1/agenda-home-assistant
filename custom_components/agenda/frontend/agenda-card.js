/* Agenda card: appointments, SportCity classes, daycare days and train trips in one list per day.
 * type: custom:agenda-card
 * days: how many days to show before a day is tapped (default 2)
 * calendar: the calendar that is chosen first for a new appointment (default Privé)
 * Changes are sent only after "Opslaan", "Versturen", "Verwijderen" or "Goedkeuren" is tapped.
 */
const TZ = "Europe/Amsterdam";
const WEEKDAYS = ["zondag", "maandag", "dinsdag", "woensdag", "donderdag", "vrijdag", "zaterdag"];
const MONTHS = ["januari", "februari", "maart", "april", "mei", "juni", "juli", "augustus", "september", "oktober", "november", "december"];
const CLASS_DAYS = 13; // how far the schedule of SportCity goes
const WEEKS_AHEAD = 52;
const MONTHS_AHEAD = 6;
const BOARD_FROM = 60; // minutes before leaving that a trip becomes a departure board
const FRESH = 3 * 60000; // how long an answer about classes or daycare is used again

// --- pure helpers. A day is a "2027-01-13" text; times come with the offset of Amsterdam in them. ---
const utc = (day) => new Date(`${day}T00:00:00Z`);
const parts = (day) => { const d = utc(day); return { w: d.getUTCDay(), d: d.getUTCDate(), m: d.getUTCMonth(), y: d.getUTCFullYear() }; };
export const plus = (day, n) => new Date(+utc(day) + n * 864e5).toISOString().slice(0, 10);
export const local = (date) => new Intl.DateTimeFormat("sv-SE", { timeZone: TZ, dateStyle: "short", timeStyle: "short" }).format(date).replace(" ", "T");
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
export const longDay = (day) => { const p = parts(day); return `${WEEKDAYS[p.w]} ${p.d} ${MONTHS[p.m]}`; };
const shortDay = (day) => { const p = parts(day); return `${WEEKDAYS[p.w].slice(0, 2)} ${p.d} ${MONTHS[p.m]}`; };
const clock = (iso) => iso.slice(11, 16);
const minutesTo = (iso, now) => Math.round((Date.parse(iso) - now) / 60000);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const count = (n) => `${n} ${n === 1 ? "dag" : "dagen"}`;
export const club = (name) => (name || "").replace(/^(Amsterdam|Rotterdam|Utrecht|Den Haag|Haarlem|Leiden|Groningen|Eindhoven|Breda|Dordrecht|Alkmaar|Amersfoort|Arnhem) (?=\S)/, "");
export const station = (name) => (name || "").replace(/ Centraal$/, " C.");
const nice = (url) => (/^https:\/\//.test(url || "") ? url : null);

export function dayName(day, today) {
  return day === today ? "Vandaag" : day === plus(today, 1) ? "Morgen" : cap(longDay(day));
}
/** The day after the last one that an item touches. */
export function endDay(item) {
  if (item.all_day) return item.end > item.start ? item.end : plus(item.start, 1);
  const last = item.end.slice(0, 10);
  return clock(item.end) === "00:00" && item.end > item.start ? last : plus(last, 1);
}
export const isOn = (item, day) => item.start.slice(0, 10) <= day && endDay(item) > day;
/** Not certain yet, such as a delivery that is not ordered. */
export const isMaybe = (i) => i.type === "appointment" && i.status === "tentative";
export const isPast = (item, now) => (item.all_day ? item.end <= local(now).slice(0, 10) : Date.parse(item.end) <= now);

/** Put the travel to and from an appointment with it: a list of { item, there, back } in the order of the day. */
export function blocks(items) {
  const byId = new Map(items.map((i) => [i.id, i])), taken = new Set(), found = new Map();
  for (const item of items) {
    if (!item.travel) continue;
    const take = (id, fits) => {
      const t = byId.get(id);
      if (!t || taken.has(id) || !fits(t)) return null;
      taken.add(id);
      return t;
    };
    const there = take(item.travel.there, (t) => Date.parse(t.start) <= Date.parse(item.start));
    const back = take(item.travel.back, (t) => Date.parse(t.end) >= Date.parse(item.end));
    found.set(item.id, { item, there, back });
  }
  return items.filter((i) => !taken.has(i.id)).map((i) => found.get(i.id) ?? { item: i, there: null, back: null });
}

/** The start and end time to show on one day. */
export function hours(item, day) {
  if (item.all_day) return ["hele dag", ""];
  const starts = item.start.slice(0, 10) === day, ends = endDay(item) === plus(day, 1);
  if (starts) return [clock(item.start), ends && item.end !== item.start ? clock(item.end) : ""];
  return ends ? ["tot", clock(item.end)] : ["hele dag", ""];
}
export function when(item) {
  const first = item.start.slice(0, 10), last = plus(endDay(item), -1);
  if (item.all_day) return first === last ? cap(longDay(first)) : `${cap(longDay(first))} tot en met ${longDay(last)}`;
  return first === last ? `${cap(longDay(first))}, ${clock(item.start)} tot ${clock(item.end)}` : `${cap(longDay(first))} ${clock(item.start)} tot ${longDay(item.end.slice(0, 10))} ${clock(item.end)}`;
}
/** When a meeting itself starts, if you want to be there earlier. */
export const begins = (item) => (item.begins ? `begint ${clock(item.begins)}` : "");
/** A distance in metres, in words. */
export const far = (m) => (m == null ? "" : m < 950 ? `${Math.max(100, Math.round(m / 100) * 100)} m` : m < 9950 ? `${(m / 1000).toFixed(1).replace(".", ",")} km` : `${Math.round(m / 1000)} km`);
export function spotsText(c) {
  if (c.status === "CANCELED") return "Geannuleerd";
  if (c.status === "FULL" || c.spots === 0) return "Vol";
  if (c.spots == null) return "";
  return c.spots === 1 ? "Nog 1 plek" : `${c.spots} plekken`;
}
export function daycareSummary(add, remove) {
  if (add.length === 1 && remove.length === 1) return `${shortDay(remove[0])} wordt ${shortDay(add[0])}`;
  return [remove.length && `${count(remove.length)} eraf`, add.length && `${count(add.length)} erbij`].filter(Boolean).join(", ");
}

/** Black or white, whichever reads best on this color. */
export function inkOn(color) {
  const [red, green, blue] = [1, 3, 5].map((n) => (parseInt(color.slice(n, n + 2), 16) / 255) ** 2.2);
  return 0.2126 * red + 0.7152 * green + 0.0722 * blue > 0.36 ? "#1b1b1b" : "#fff";
}

/** A link into the SportCity app, which exists for phones only. The app opens a class only when you
 * have booked it, so for other classes the link goes to its booking page. In the Home Assistant app
 * another app opens only from a link with a new window. */
const inSportCity = (id, booked) => {
  const text = booked ? "Openen" : "Boeken", page = booked ? `/bookings/${esc(id)}` : "";
  return navigator.maxTouchPoints ? `<a href="https://app.sportcity.nl/link/book${page}" target="_blank" rel="noopener noreferrer">${text} in SportCity</a>`
    : `<p class="hint">${text} kan in de SportCity-app op je telefoon.</p>`;
};

// --- drawings ---------------------------------------------------------------------------------------
const line = (d) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const ICON = {
  class: line('<path d="M2 12h2M20 12h2M5 7v10M8 5v14M16 5v14M19 7v10M8 12h8"/>'),
  trip: line('<rect x="5" y="3" width="14" height="14" rx="3"/><path d="M5 11h14M9 14h.01M15 14h.01M8 17l-3 4M16 17l3 4"/>'),
  appointment: line('<rect x="4" y="5" width="16" height="15" rx="2"/><path d="M4 10h16M8 3v4M16 3v4"/>'),
  group: line('<circle cx="9" cy="8" r="3"/><path d="M3.500 19a5.500 5.500 0 0 1 11 0M16 5.500a3 3 0 0 1 0 5M17.500 14.200a5.500 5.500 0 0 1 3 4.800"/>'),
  bell: line('<path d="M6 16V11a6 6 0 0 1 12 0v5l1.500 2h-15zM10 21h4"/>'),
  plus: line('<path d="M12 5v14M5 12h14"/>'),
  walk: line('<circle cx="13" cy="4" r="1.500"/><path d="M9 21l2.500-6L9 12.500l1-5 3 1.500 3 2M10 7.500L7 10v3M12.500 14.500L15 21"/>'),
  bike: line('<circle cx="6" cy="16" r="4"/><circle cx="18" cy="16" r="4"/><path d="M6 16l4-8h6l2 8M10 8l3 8h-7M9 8h2M15 5h2"/>'),
  ebike: line('<path d="M13 3L6 13h5l-1 8 8-11h-6z"/>'),
  car: line('<path d="M4 16v-3l2-6h12l2 6v5H4zM4 13h16M7 18v2M17 18v2M7.500 15.500h.01M16.500 15.500h.01"/>'),
  back: line('<path d="M15 5l-7 7 7 7"/>'),
  next: line('<path d="M9 5l7 7-7 7"/>'),
};
const PAW = '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><ellipse cx="5" cy="11" rx="2.2" ry="2.8"/><ellipse cx="9.3" cy="6.5" rx="2.3" ry="3"/><ellipse cx="14.7" cy="6.5" rx="2.3" ry="3"/><ellipse cx="19" cy="11" rx="2.2" ry="2.8"/><path d="M12 11.500c-3 0-6 3.400-6 6 0 2 1.600 2.700 3 2.500 1.200-.2 2-.5 3-.5s1.800.3 3 .5c1.400.2 3-.5 3-2.500 0-2.600-3-6-6-6z"/></svg>';

const CSS = `
:host{display:block;--sc:#f7b52c;--dd:#2ab7c4;--ns:#ffc917;--sct:#8a5a00;--ddt:#08707c;--tx:var(--primary-text-color);--so:var(--secondary-text-color);--li:var(--divider-color,rgba(127,127,127,.25));--fill:rgba(127,127,127,.16);--red:var(--error-color,#db4437)}
:host([dark]){--sct:var(--sc);--ddt:var(--dd)}
*{box-sizing:border-box;min-width:0}
ha-card{overflow:hidden;color:var(--tx);line-height:1.4}
button,input,select,textarea{font:inherit;color:inherit}
button{background:none;border:0;cursor:pointer;padding:0;text-align:inherit}
button:disabled{cursor:default}
button:focus-visible,a:focus-visible,input:focus-visible,select:focus-visible,textarea:focus-visible{outline:2px solid var(--dd);outline-offset:-2px}
p{margin:0}
.top{display:flex;align-items:center;padding:2px 4px 0 16px}
.top b{flex:1;font-size:17px;font-weight:500;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.top.sub{padding-left:4px}
.ib{width:44px;height:44px;flex:none;display:grid;place-items:center;border-radius:50%;color:var(--so)}.ib:disabled{opacity:.25}.ib svg{width:22px;height:22px}
.weeks{display:flex;overflow-x:auto;overscroll-behavior-x:contain;scroll-snap-type:x mandatory;scrollbar-width:none}.weeks::-webkit-scrollbar{display:none}
.week{flex:none;width:100%;box-sizing:border-box;scroll-snap-align:start;scroll-snap-stop:always;display:grid;grid-template-columns:repeat(7,1fr);gap:4px;padding:0 10px 8px}
.week button{height:62px;border-radius:12px;display:flex;flex-direction:column;align-items:center;justify-content:center;font-size:13px;color:var(--so);line-height:1.2;border:1.5px solid transparent}
.week b{font-size:17px;color:var(--tx);font-weight:500;line-height:1.3}
.week .now b{color:var(--card-background-color,#fff);background:var(--tx);border-radius:10px;padding:0 6px}
.week svg{width:13px;height:13px;color:var(--ddt)}.week .ask{opacity:.45}
.week [aria-pressed=true]{background:rgba(127,127,127,.28);border:1.5px solid var(--tx)}
.week i{display:flex;gap:3px;height:13px;margin-top:1px;align-items:center}.week u{width:6px;height:6px;border-radius:50%;background:var(--so)}.week u.maybe{box-sizing:border-box;background:none;border:1.5px solid var(--c,var(--so))}
u.class{background:var(--sc)!important}u.trip{background:#1d5bbf!important;border-radius:1px!important}:host([dark]) u.trip{background:var(--ns)!important}
.day{border-top:1px solid var(--li);padding:8px 0 6px}
.day h3{margin:0;padding:0 16px 2px;font-size:14px;font-weight:700;display:flex;align-items:center;justify-content:space-between;min-height:26px;gap:8px}
.r{display:flex;width:100%;gap:10px;padding:5px 16px;align-items:center;min-height:44px}
.r time{width:44px;flex:none;font-weight:500;font-size:15px;line-height:1.25}.r time span{display:block;font-size:13px;font-weight:400;color:var(--so)}.r time.w{font-size:13px;color:var(--so)}
.ic{width:30px;height:30px;flex:none;border-radius:9px;display:grid;place-items:center;background:var(--fill)}.ic svg{width:19px;height:19px}
.tr{position:relative;display:flex;width:100%;gap:10px;padding:0 16px;align-items:center;min-height:32px;font-size:13px;color:var(--so)}
.tr time{width:44px;flex:none}.tr .p{color:var(--so)}
.tr i{position:relative;z-index:1;width:30px;flex:none;display:grid;place-items:center}.tr svg{width:22px;height:22px;padding:3px;background:var(--ha-card-background,var(--card-background-color,#fff))}
.tr::before{content:"";position:absolute;left:84px;width:2px;background:var(--c,var(--li));top:50%;bottom:-8px}.tr.back::before{top:-8px;bottom:50%}
.tr .x{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.tr em{font-style:normal;font-weight:700;background:#db0029;color:#fff;border-radius:5px;padding:0 6px}
.blk{padding:3px 0}
.trip .x .m{white-space:normal}
.class .ic{background:var(--sc);color:#1b1b1b}.trip .ic{background:#003082;color:var(--ns)}
.dogday{width:calc(100% - 16px);margin:0 8px 4px;padding:3px 8px;min-height:36px;border-radius:10px;background:rgba(42,183,196,.2)}.r.dogday time{font-size:12px;white-space:nowrap}.dogday .ic{width:24px;height:24px;margin:0 3px;border-radius:7px;background:#0a8594;color:#fff}.dogday .ic svg{width:16px;height:16px}.dogday>svg{width:18px;height:18px;flex:none;color:var(--so)}.dogday small{font-size:13px;font-weight:400;color:var(--so)}
.dogday.ask{background:none;outline:1.5px dashed var(--dd);outline-offset:-1.5px}.dogday.ask .ic{background:none;color:var(--ddt)}
.dogday.no{background:none}.dogday.no .ic{background:none;color:var(--so)}.dogday.no .n{font-size:14px;font-weight:400;color:var(--so)}
.fit .ic{background:none;box-shadow:inset 0 0 0 1.5px var(--sct);color:var(--sct)}.fit.other .ic{box-shadow:inset 0 0 0 1.5px var(--so);color:var(--so)}
.x{flex:1}.x>div{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.n{font-size:15px;font-weight:500}.m{font-size:13px;color:var(--so)}
.p{flex:none;font-size:13px;color:var(--so);text-align:right}.p b{color:var(--tx);font-weight:700}
.maybe .ic{background:none;border:1.5px dashed var(--c,var(--so));color:var(--so)}.maybe time,.maybe .n{color:var(--so);font-weight:400}
.past{opacity:.45}.busy .p{color:var(--tx);font-weight:500}
.gone .n{text-decoration:line-through}.bad{color:var(--red)!important;font-weight:500}
.none{padding:4px 16px 6px;font-size:14px;color:var(--so)}
.ns{width:calc(100% - 24px);margin:4px 12px 6px;border-radius:10px;background:#003082;color:#fff;padding:10px 12px;display:flex;align-items:center;gap:12px}
.ns .t{font-size:26px;font-weight:700;color:var(--ns);line-height:1.05}.ns .t s{display:block;font-size:14px;font-weight:500;color:inherit;opacity:.8}
.ns .n{font-size:17px}.ns .m{color:#cdd9ef;white-space:normal}
.ns .s{flex:none;background:var(--ns);color:#003082;border-radius:8px;padding:4px 10px;text-align:center;font-weight:700;font-size:20px;line-height:1.1}.ns .s small{display:block;font-size:13px}
.ns.late{background:var(--ns);color:#003082}.ns.late .t,.ns.late .n,.ns.late .m{color:#003082}.ns.late .s{background:#003082;color:var(--ns)}
.trip .s{background:#003082;color:var(--ns);border-radius:7px;padding:3px 8px;text-align:center;font-weight:700;font-size:16px;line-height:1.1}.trip .s small{display:block;font-size:12px}
.ns em,.trip em{font-style:normal;font-weight:700;background:#db0029;color:#fff;border-radius:5px;padding:0 6px;font-size:13px}
.plan{border-top:1px solid var(--li);padding:10px 0 4px}.plan h4{margin:0 16px 4px;font-size:13px;font-weight:500;color:var(--sct)}
.b{display:flex;gap:8px}.b>*{flex:1;min-height:44px;border-radius:22px;background:var(--fill);font-size:14px;font-weight:500;padding:0 10px;text-align:center;color:inherit;text-decoration:none;display:grid;place-items:center}
.b .go{background:var(--dd);color:#06252a;font-weight:700}.b .del{background:#c62839;color:#fff;font-weight:700}.b button:disabled{opacity:.4}
.b .hint{background:none;min-height:0;padding:0;text-align:left;place-items:start;font-weight:400;color:var(--so)}
.b.col{flex-direction:column}
.links{display:flex;justify-content:space-between}
.link{min-height:44px;padding:0 16px;font-size:14px;font-weight:500;color:var(--sct)}
.msg{font-size:14px;margin:0 0 10px}.msg.err{color:var(--red);margin:10px 0 0}
.foot{border-top:1px solid var(--li);padding:8px 16px 10px;font-size:13px;color:var(--so)}
.ask-ai{padding:12px 16px;background:rgba(247,181,44,.16);border-bottom:1px solid var(--li)}.ask-ai small{font-size:13px;color:var(--so);display:block}.ask-ai p{font-size:15px;font-weight:500;margin-bottom:10px}
.done{display:flex;align-items:center;gap:8px;padding:2px 8px 2px 16px;font-size:14px;background:var(--fill)}.done span{flex:1;padding:10px 0}.done button{min-height:44px;padding:0 10px;font-weight:700;color:var(--ddt)}
.pad{padding:2px 16px 14px}.pad h3{margin:0 0 2px;font-size:20px;font-weight:500;overflow-wrap:anywhere}.pad .m{font-size:14px;margin-bottom:10px}
.dot{display:inline-block;width:10px;height:10px;border-radius:50%;margin-right:5px}
.kv{font-size:15px;margin:0 0 10px;white-space:pre-line;overflow-wrap:anywhere}.kv small{display:block;font-size:13px;color:var(--so)}
.leg{display:flex;gap:10px;font-size:14px;padding:6px 0;border-top:1px solid var(--li)}.leg time{font-weight:500;width:44px;flex:none}.leg p{flex:1}.leg small{color:var(--so);font-size:13px;display:block}
.legs{margin:0 0 12px}
form{padding:0 16px 14px;display:grid;gap:10px}
label{font-size:13px;color:var(--so);display:grid;gap:3px}
input,select,textarea{width:100%;min-height:44px;border-radius:10px;border:1px solid var(--li);background:var(--fill);color:var(--tx);padding:8px 10px;font-size:16px}
select option{color:#111;background:#fff}
:host([dark]) input,:host([dark]) select,:host([dark]) textarea{color-scheme:dark}
.two{display:grid;grid-template-columns:3fr 2fr;gap:8px;align-items:end}.two.one{grid-template-columns:1fr}
.chk{display:flex;align-items:center;gap:10px;color:var(--tx);font-size:15px;min-height:44px}.chk input{width:22px;min-height:22px;height:22px;accent-color:var(--dd)}
.hints{margin:-4px -16px 0}.hints:empty{display:none}.hints .r{min-height:48px}
.bar{display:flex;gap:6px;overflow-x:auto;padding:4px 16px 8px;scrollbar-width:none}.bar::-webkit-scrollbar{display:none}
.bar button{flex:none;min-height:40px;padding:0 13px;border-radius:20px;background:var(--fill);font-size:14px;text-align:center}
.bar button[aria-pressed=true]{background:var(--sc);color:#1b1b1b;font-weight:600}.bar button:disabled{opacity:.35}
.bar.days button{padding:0;width:46px;height:48px;border-radius:12px;font-size:13px;line-height:1.25}.bar.days b{display:block;font-size:16px}
.list{max-height:380px;overflow-y:auto;padding-bottom:6px}
.list h5{margin:0;padding:10px 16px 2px;font-size:13px;font-weight:700;color:var(--sct)}
.clash{opacity:.55}
.row{display:flex;align-items:center}.row .r{flex:1;min-width:0;padding-right:8px}.row .ib{margin-right:6px}.in{flex:none;padding-right:16px;font-size:13px;color:var(--so)}
.bell[aria-pressed=true]{color:var(--sct);background:rgba(247,181,44,.2)}
.wait{min-height:120px;display:grid;place-items:center;color:var(--so);font-size:14px;padding:16px;text-align:center}
.grid{display:grid;grid-template-columns:repeat(var(--cols),minmax(0,1fr));gap:6px;padding:2px 12px 10px}.grid span{text-align:center;font-size:13px;color:var(--so)}
.d{height:52px;border-radius:10px;background:var(--fill);font-size:17px;line-height:1.15;border:1.5px solid transparent;display:grid;place-content:center;text-align:center;padding:0 2px}
.d i{display:block;font-style:normal;font-size:12px;font-weight:400;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.d.no{background:none;opacity:.45}.d.full{background:repeating-linear-gradient(135deg,rgba(127,127,127,.18) 0 5px,rgba(127,127,127,.07) 5px 10px);opacity:.65}
.d.booked{background:#0a8594;color:#fff;font-weight:700}.d.booked:disabled,.d.requested:disabled{opacity:.6}
.d.requested{border:1.5px dashed var(--dd);background:none;font-weight:700}
.d.add{background:#ffd166;color:#1b1b1b;font-weight:700}.d.off{background:none;border-color:#f2685a;color:var(--red);font-weight:700}.d.off b{text-decoration:line-through}.d b{font-weight:inherit}.d.at{outline:2px solid var(--tx);outline-offset:1px}
.act{border-top:1px solid var(--li);padding:10px 16px 14px;font-size:14px}.act p{margin:0 0 10px}
.chg{display:flex;align-items:center;gap:12px;padding:8px 0;font-size:16px}.chg i{font-style:normal;width:64px;flex:none;text-align:center;border-radius:8px;font-size:13px;padding:3px 0;font-weight:700}
.chg .a{background:#ffd166;color:#1b1b1b}.chg .o{box-shadow:inset 0 0 0 1.5px #f2685a;color:var(--red)}
`;

const off = (yes) => (yes ? "disabled" : "");
const SOURCES = { calendars: "iCloud", classes: "SportCity", daycare: "DoggyDoggy", trips: "NS", meetings: "de suggesties", work: "de werkagenda", picnic: "Picnic" };

class AgendaCard extends HTMLElement {
  static getStubConfig() { return {}; }
  setConfig(config) {
    const days = config.days ?? 2;
    if (!Number.isInteger(days) || days < 1 || days > 7) throw new Error("days: kies een getal van 1 tot en met 7");
    this._c = { calendar: "Privé", ...config, days };
    if (!this._view) this._home();
    this._draw();
  }
  set hass(hass) {
    const first = !this._hass;
    const dark = Boolean(hass.themes?.darkMode);
    this._hass = hass;
    if (this.hasAttribute("dark") !== dark) this.toggleAttribute("dark", dark);
    if (first && this.isConnected) this._listen();
  }
  connectedCallback() {
    this._tick = setInterval(() => ["home", "day"].includes(this._view) && this._refresh(), 30000);
    if (this._hass) this._listen();
  }
  disconnectedCallback() {
    clearInterval(this._tick);
    clearTimeout(this._retry);
    this._conn?.removeEventListener("ready", this._again);
    this._conn = null;
    this._stop?.();
    this._stop = null;
  }
  getCardSize() { return 7; }
  getGridOptions() { return { columns: 12, rows: "auto", min_columns: 6 }; }

  // --- data -------------------------------------------------------------------------------------------

  _listen() {
    if (this._conn) return;
    this._conn = this._hass.connection;
    this._again = () => { this._stop = null; this._subscribe(); }; // Home Assistant itself was away
    this._conn.addEventListener("ready", this._again);
    this._subscribe();
  }
  async _subscribe() {
    clearTimeout(this._retry);
    const conn = this._conn, turn = (this._turn = (this._turn || 0) + 1);
    try {
      const stop = await conn.subscribeMessage((data) => turn === this._turn && this._got(data), { type: "agenda/subscribe" }, { resubscribe: false });
      if (conn !== this._conn || turn !== this._turn) return void stop();
      this._stop = stop;
    } catch {
      // Right after a restart the integration may not be there yet.
      if (conn === this._conn) this._retry = setTimeout(() => this._subscribe(), 5000);
      if (!this._data) { this._missing = true; this._draw(); }
    }
  }
  _got(data) {
    this._missing = !data.ready;
    if (data.ready) {
      this._data = data;
      this._weeks = {}; // other weeks may have changed too
      for (const key of Object.keys(this._cache)) if (/^(fitting|suggestions|classes)/.test(key)) this._cache[key].at = 0;
      if (this._view === "home" || this._view === "day") this._need();
    }
    this._refresh();
  }
  _ws(type, more) { return this._hass.callWS({ type: `agenda/${type}`, ...more }); }

  _cache = {};
  /** An answer that may be a few minutes old; draws again when a new one is in. */
  _ask(type, more, force) {
    const key = type + JSON.stringify(more), known = (this._cache[key] ??= {});
    if (!known.busy && (force || !(Date.now() - known.at < FRESH))) {
      known.busy = true;
      this._ws(type, more).then((value) => Object.assign(known, { value, error: null }), (err) => (known.error = err?.message || "Dit is nu niet bereikbaar."))
        .finally(() => { known.busy = false; known.at = Date.now(); this._refresh(); });
    }
    return known;
  }
  get _today() { return local(new Date()).slice(0, 10); }
  _items(week = this._week) {
    return this._data.until >= plus(this._today, week * 7 + 7) ? this._data.items : this._weeks?.[week] || null;
  }
  /** Get weeks that lie outside what Home Assistant sent by itself: this one, and the ones beside it for the next swipe. */
  _need() {
    if (this._data) for (const week of [this._week, this._week + 1, this._week - 1]) if (week >= 0 && week <= WEEKS_AHEAD && !this._items(week)) this._fetch(week);
  }
  async _fetch(week) {
    const weeks = (this._weeks ??= {}), base = plus(this._today, week * 7);
    if (week in weeks) return; // on its way
    weeks[week] = null;
    try { weeks[week] = await this._ws("list", { from: base, to: plus(base, 7) }); } catch {
      delete weeks[week];
      if (week === this._week) this._error = "Deze week kan nu niet worden opgehaald.";
    }
    if (weeks === this._weeks) this._refresh();
  }

  // --- what a tap does -----------------------------------------------------------------------------

  _home() {
    Object.assign(this, { _view: "home", _week: this._week || 0, _open: null, _item: null, _step: null, _error: null, _busy: false, _from: null });
  }
  _show(view, more = {}) { Object.assign(this, { _view: view, _step: null, _error: null, ...more }); this._draw(); }
  _back() {
    if (this._view === "gym" && this._from === "classes") return this._show("classes");
    if (this._view === "suggestion" && this._from === "form") return this._show("form", { _from: null });
    if (this._open) this._show("day", { _item: null, _from: null });
    else { this._home(); this._draw(); }
  }
  _say(text, undo) {
    clearTimeout(this._quiet);
    this._told = { text, undo };
    this._quiet = setTimeout(() => { this._told = null; this._refresh(); }, 12000);
  }
  /** Send a change; the error text comes from the service. */
  async _send(change, text, then, ask = () => this._ws("change", { change })) {
    if (this._busy) return;
    this._busy = true;
    this._error = null;
    this._draw();
    try {
      const result = await ask();
      if (result.state !== "done") throw new Error(result.error || "De wijziging is niet gelukt.");
      this._busy = false;
      this._say(text, change.kind !== "undo" && change.kind !== "daycare" && result.can_undo ? result.id : null);
      then?.();
    } catch (err) {
      this._busy = false;
      this._error = err?.message || "Het is niet zeker of dit gelukt is. Kijk het na voordat je het opnieuw probeert.";
      if (change.kind === "daycare") { this._step = null; this._add?.clear(); this._del?.clear(); if (this._view === "check") this._view = "month"; }
    }
    if (change.kind === "daycare") for (const key of Object.keys(this._cache)) if (key.startsWith("month")) delete this._cache[key];
    this._draw();
  }

  _act(what, key) {
    const on = {
      day: () => (this._open === key ? (this._home(), this._draw()) : this._show("day", { _open: key })),
      prev: () => this._turnTo(-1),
      next: () => this._turnTo(1),
      back: () => this._back(),
      item: () => this._show("item", { _item: this._items()?.find((i) => i.id === key) }),
      suggestion: () => this._show("suggestion", { _chosen: this._found[key], _from: null }),
      hint: () => this._fill(this._f.hints[key]),
      plan: () => {
        const s = this._found[key] || this._chosen, day = (s.begins || s.start).slice(0, 10);
        this._send({ kind: "add" }, `Toegevoegd: ${s.title}.`, () => this._mark(s, true), () => this._ws("add_suggestion", { source: s.source, suggestion_id: s.id, day }));
      },
      gym: () => this._show("gym", { _gym: this._gyms[key], _from: this._view }),
      add: () => this._form(null),
      edit: () => this._form(this._item),
      step: () => { this._step = key; this._error = null; this._draw(); },
      nostep: () => { this._step = null; this._draw(); },
      remove: () => this._send({ kind: "delete", id: this._item.id, all: key === "all" }, "Verwijderd.", () => this._back()),
      undo: () => this._send({ kind: "undo", change: this._told.undo }, "Ongedaan gemaakt.", () => this._planned && this._mark(this._planned, false)),
      yes: () => this._decide(key, true),
      no: () => this._decide(key, false),
      more: () => { this._more = this._more === key ? null : key; this._draw(); },
      classes: () => this._show("classes", { _club: null, _day: this._open && this._open < plus(this._today, CLASS_DAYS) ? this._open : this._today }),
      club: () => { this._club = key || null; this._draw(); },
      cday: () => { if (this._club) { this._day = key; this._draw(); } else this._jump(key); },
      watch: () => this._watch(this._gyms[key]),
      month: () => this._show("month", { _month: (key || this._open || plus(this._today, 2)).slice(0, 7), _add: new Set(), _del: new Set() }),
      mprev: () => this._show("month", { _month: plus(`${this._month}-01`, -1).slice(0, 7) }),
      mnext: () => this._show("month", { _month: plus(`${this._month}-01`, 32).slice(0, 7) }),
      dday: () => {
        const set = this._monthDays().find((d) => d.day === key).state === "free" ? this._add : this._del;
        if (!set.delete(key)) set.add(key);
        this._error = null;
        this._draw();
      },
      check: () => this._show("check"),
      wipe: () => this._show("month", { _add: new Set(), _del: new Set() }),
      uncheck: () => this._show("month"),
      dsend: () => this._send({ kind: "daycare", add: [...this._add].sort(), remove: [...this._del].sort() }, "De wijziging is verstuurd.", () => this._back()),
    }[what];
    on?.();
  }
  _turnTo(n) {
    this._home();
    this._week = Math.min(WEEKS_AHEAD, Math.max(0, this._week + n));
    this._need();
    this._draw();
  }
  async _decide(id, approve) {
    if (this._busy) return;
    this._busy = true;
    this._draw();
    try {
      const result = await this._ws("decide", { change_id: id, approve });
      this._say(result.error || (result.state === "expired" ? "Te laat. Er is niets veranderd." : approve ? "Goedgekeurd en gedaan." : "Geweigerd. Er is niets veranderd."));
    } catch (err) {
      this._say(err?.message || "Dat lukt nu niet.");
    }
    this._busy = false;
    this._draw();
  }
  async _watch(c) {
    if (this._busy) return;
    this._busy = true;
    const on = !this._data.watched.includes(c.id);
    try {
      await this._ws("watch", { class_id: c.id, club: c.club_id, day: c.start.slice(0, 10), on });
      this._data = { ...this._data, watched: on ? [...this._data.watched, c.id] : this._data.watched.filter((x) => x !== c.id) };
      this._say(on ? "Je krijgt een bericht als er een plek vrijkomt." : "Je volgt deze les niet meer.");
    } catch (err) {
      this._say(err?.message || "Volgen is niet gelukt.");
    }
    this._busy = false;
    this._draw();
  }
  _jump(day) {
    const box = this.shadowRoot.querySelector(".list"), head = box?.querySelector(`[data-day="${day}"]`);
    if (head) box.scrollTop += head.getBoundingClientRect().top - box.getBoundingClientRect().top;
  }

  // --- swiping through the weeks -----------------------------------------------------------------------

  _weekAt(box) { return Math.min(WEEKS_AHEAD, Math.max(0, Math.round(box.scrollLeft / box.clientWidth))); }
  /** The row of days moves by itself; the title moves along, and the rest follows when it stands still. */
  _swiped(box) {
    if (!box.clientWidth) return;
    this._moving = true;
    this.shadowRoot.querySelector(".top b").textContent = this._title(this._weekAt(box));
    this._settle();
  }
  _settle() {
    clearTimeout(this._still);
    this._still = setTimeout(() => {
      if (this._touching) return;
      this._moving = false;
      const box = this.shadowRoot.querySelector(".weeks"), week = box?.clientWidth ? this._weekAt(box) : this._week;
      if (week !== this._week) this._turnTo(week - this._week);
      else if (this._late) this._draw();
    }, 140);
  }
  /** Put the row of days at the current week. */
  _align() {
    const box = this.shadowRoot.querySelector(".weeks");
    if (box) box.scrollLeft = this._week * box.clientWidth;
  }
  /** Draw news, but not under a finger: a new row of days would stop the swipe. */
  _refresh() {
    if (this._view === "form") return;
    if (this._moving || this._touching) this._late = true;
    else this._draw();
  }

  // --- drawing -----------------------------------------------------------------------------------------

  _draw() {
    if (!this._c) return;
    if (!this.shadowRoot) {
      this.attachShadow({ mode: "open" }).innerHTML = `<style>${CSS}</style><ha-card></ha-card>`;
      this.shadowRoot.addEventListener("click", (e) => {
        const b = e.target.closest("[data-a]");
        if (b && !b.disabled) this._act(b.dataset.a, b.dataset.k);
      });
      const on = (names, what) => names.forEach((name) => this.shadowRoot.addEventListener(name, (e) => e.target.closest?.(".weeks") && what(e.target.closest(".weeks")), { capture: true, passive: true }));
      on(["scroll"], (box) => this._swiped(box));
      on(["touchstart"], () => { this._touching = true; });
      on(["touchend", "touchcancel"], () => { this._touching = false; this._settle(); });
      new ResizeObserver(() => this._moving || this._touching || this._align()).observe(this.shadowRoot.querySelector("ha-card"));
      this.shadowRoot.addEventListener("submit", (e) => { e.preventDefault(); this._save(); });
      this.shadowRoot.addEventListener("change", (e) => this._view === "form" && this._changed(e.target));
      this.shadowRoot.addEventListener("input", (e) => this._view === "form" && e.target.name === "title" && this._typed(e.target.value));
    }
    const card = this.shadowRoot.querySelector("ha-card");
    const at = this.shadowRoot.activeElement?.dataset, scroll = [...card.querySelectorAll(".bar,.list")].map((e) => [e.scrollLeft, e.scrollTop]);
    this._moving = this._late = false;
    const same = this._drawn === this._view;
    this._drawn = this._view;
    this._gyms = {};
    this._found = {};
    card.innerHTML = this._data ? this._banner() + this[`_${this._view}View`]() : `<div class="wait">${this._missing ? "De agenda is nu niet beschikbaar in Home Assistant." : "Agenda ophalen…"}</div>`;
    if (same) [...card.querySelectorAll(".bar,.list")].forEach((e, i) => { if (scroll[i]) [e.scrollLeft, e.scrollTop] = scroll[i]; });
    this._align();
    if (at?.a) [...card.querySelectorAll(`[data-a="${at.a}"]`)].find((e) => e.dataset.k === at.k)?.focus({ preventScroll: true });
  }

  _banner() {
    const now = Date.now();
    const wait = this._data.pending.filter((c) => Date.parse(c.expires) > now).map((c) =>
      `<div class="ask-ai"><small>${esc(c.name || "Een AI-app")} vraagt je goedkeuring, tot ${clock(c.expires)}</small><p>${esc(c.summary)}</p><div class="b"><button data-a="no" data-k="${c.id}" ${off(this._busy)}>Weigeren</button><button class="go" data-a="yes" data-k="${c.id}" ${off(this._busy)}>Goedkeuren</button></div></div>`).join("");
    const told = this._told ? `<div class="done" role="status"><span>${esc(this._told.text)}</span>${this._told.undo ? `<button data-a="undo">Ongedaan maken</button>` : ""}</div>` : "";
    return wait + told;
  }
  _foot() {
    const { connected, sources, live } = this._data;
    const login = sources.picnic?.login === false; // it stays like this until you log in again
    const bad = Object.entries(sources).filter(([k, s]) => !s.ok && !(k === "picnic" && login)).map(([k]) => SOURCES[k]).filter(Boolean);
    const text = !connected ? "Geen verbinding met de agendaserver. Dit is de laatst bekende agenda."
      : bad.length ? `Nu niet bereikbaar: ${bad.join(", ")}. Dit is wat het laatst bekend was.`
      : login ? "Picnic vraagt om opnieuw inloggen. Tot dan volgt je agenda de bezorging niet."
      : !live ? "Alleen lezen: wijzigen staat nog uit." : "";
    return text && `<div class="foot">${text}</div>`;
  }
  /** The color that this calendar has in iCloud. */
  _color(name) {
    const color = this._data.calendars.find((c) => c.name === name)?.color;
    return /^#[0-9a-f]{6}$/i.test(color || "") ? color : null;
  }
  _title(week) {
    const base = plus(this._today, week * 7), p = parts(base), q = parts(plus(base, 6));
    return p.m === q.m ? `${cap(MONTHS[p.m])} ${p.y}` : `${cap(MONTHS[p.m])} en ${MONTHS[q.m]} ${q.y}`;
  }
  _weekRow(week) {
    const base = plus(this._today, week * 7), items = this._items(week) || [], away = week === this._week ? "" : ` tabindex="-1"`;
    return [0, 1, 2, 3, 4, 5, 6].map((n) => {
      const day = plus(base, n), p = parts(day), on = items.filter((i) => isOn(i, day));
      const dog = on.find((i) => i.type === "daycare"), kinds = ["trip", "class", "appointment"].filter((k) => on.some((i) => i.type === k));
      const own = on.filter((i) => i.type === "appointment"), colors = new Set(own.map((i) => this._color(i.calendar)));
      const dots = [...kinds.filter((k) => k !== "appointment").map((k) => `<u class="${k}"></u>`), ...[...colors].map((c) => (own.some((i) => !isMaybe(i) && this._color(i.calendar) === c) ? `<u${c ? ` style="background:${c}"` : ""}></u>` : `<u class="maybe"${c ? ` style="--c:${c}"` : ""}></u>`))].slice(0, dog ? 4 : 5);
      const says = [longDay(day), dog && (dog.daycare.requested ? "opvang aangevraagd" : "opvang"), kinds.includes("trip") && "reis", kinds.includes("class") && "les", kinds.includes("appointment") && "afspraak"].filter(Boolean).join(", ");
      return `<button data-a="day"${away} data-k="${day}" aria-pressed="${this._open === day}" aria-label="${says}" class="${day === this._today ? "now" : ""}">${WEEKDAYS[p.w].slice(0, 2)}<b>${p.d}</b><i>${dog ? PAW.replace("<svg", `<svg class="${dog.daycare.requested ? "ask" : ""}"`) : ""}${dots.join("")}</i></button>`;
    }).join("");
  }
  _strip() {
    const rows = Array.from({ length: WEEKS_AHEAD + 1 }, (_, week) => `<div class="week">${this._weekRow(week)}</div>`);
    return `<div class="top"><b>${this._title(this._week)}</b><button class="ib" data-a="prev" aria-label="Vorige week" ${off(!this._week)}>${ICON.back}</button><button class="ib" data-a="next" aria-label="Volgende week" ${off(this._week >= WEEKS_AHEAD)}>${ICON.next}</button>${this._data.live ? `<button class="ib" data-a="add" aria-label="Afspraak toevoegen" title="Afspraak toevoegen">${ICON.plus}</button>` : ""}</div><div class="weeks">${rows.join("")}</div>`;
  }
  _homeView() {
    const items = this._items(), base = plus(this._today, this._week * 7);
    let days = "";
    if (!items) days = `<div class="wait">${this._error ? esc(this._error) : "Week ophalen…"}</div>`;
    else if (!this._week) for (let n = 0; n < this._c.days; n++) days += this._dayList(plus(base, n));
    else {
      const full = [0, 1, 2, 3, 4, 5, 6].map((n) => plus(base, n)).filter((day) => items.some((i) => isOn(i, day)));
      days = full.map((day) => this._dayList(day)).join("") || `<div class="day"><div class="none">Geen afspraken in deze week</div></div>`;
    }
    return this._strip() + days + this._foot();
  }
  _dayView() { return this._strip() + this._dayList(this._open, true) + this._plan(this._open) + this._foot(); }

  _dayList(day, all) {
    const now = Date.now(), today = day === this._today;
    const on = (this._items() || []).filter((i) => isOn(i, day));
    const dog = on.find((i) => i.type === "daycare");
    const shown = on.filter((i) => i.type !== "daycare" && (all || !isPast(i, now))).sort((a, b) => Number(b.all_day) - Number(a.all_day));
    const none = today && on.some((i) => i.type !== "daycare") ? "Niets meer vandaag" : "Geen afspraken";
    return `<div class="day"><h3>${dayName(day, this._today)}</h3>${dog || (all && day >= this._today && this._data.daycare) ? this._dogRow(dog, day) : ""}${blocks(shown).map((b) => this._block(b, day, now)).join("") || (dog ? "" : `<div class="none">${none}</div>`)}</div>`;
  }
  /** Daycare takes the whole day, so it comes first. Tapping opens the month, also on a day without daycare. */
  _dogRow(dog, day) {
    const { pets, requested } = dog?.daycare || {}, name = (pets || this._data.daycare?.pets || []).join(" en ");
    const text = dog ? cap(`${name} opvang`.trim()) : `Geen opvang${name && ` voor ${name}`}`;
    return `<button class="r dogday ${!dog ? "no" : requested ? "ask" : ""}" data-a="month" data-k="${day}" aria-label="${esc(text)}${requested ? ", nog niet bevestigd" : ""}. Open de kalender"><time class="w">${dog ? "hele dag" : ""}</time><div class="ic">${PAW}</div><div class="x"><div class="n">${esc(text)}${requested ? ` <small>· nog niet bevestigd</small>` : ""}</div></div>${ICON.next}</button>`;
  }
  /** An appointment with the way there and back as small lines around it. */
  _block({ item, there, back }, day, now) {
    const row = this._row(item, day, now);
    if (!there && !back) return row;
    const color = item.type === "class" ? "var(--sc)" : this._color(item.calendar);
    return `<div class="blk"${color ? ` style="--c:${color}"` : ""}>${there ? this._way(there, "there", now) : ""}${row}${back ? this._way(back, "back", now) : ""}</div>`;
  }
  _way(i, way, now) {
    const t = i.trip, f = i.travel_for, past = isPast(i, now), there = way === "there";
    if (t?.departs && !past && minutesTo(t.leave || i.start, now) <= BOARD_FROM) return this._board(i, now);
    const how = { walk: "lopen", bike: "fietsen", ebike: "e-bike", car: "met de auto" }[f?.mode];
    const text = [there ? "Vertrek" : "Terug"];
    if (t?.to) text.push(`trein ${t.departs}${t.delay > 0 ? ` <em>+${t.delay} min</em>` : ""}`, `aan ${t.arrives}`);
    else {
      text.push(`${f ? f.minutes : minutesTo(i.end, Date.parse(i.start))} min${how ? ` ${how}` : ""}`);
      if (!there) text.push(`${f?.to === "Thuis" ? "thuis" : "aan"} ${clock(i.end)}`);
    }
    const busy = !past && Date.parse(i.start) <= now;
    const right = i.warning ? `<span class="bad">${i.warning.kind === "moved" ? "Gewijzigd" : "Vervallen?"}</span>` : t?.status === "CANCELLED" ? `<span class="bad">Rijdt niet</span>` : f?.recheck ? "Reistijd nakijken" : t?.track && !past ? `spoor ${esc(t.track)}` : busy ? "nu" : "";
    return `<button class="tr ${way} ${past ? "past" : ""}" data-a="item" data-k="${i.id}" title="${esc(i.title)}"><time>${clock(i.start)}</time><i>${ICON[f?.mode] || ICON.trip}</i><span class="x">${text.join(" · ")}</span><span class="p">${right}</span></button>`;
  }
  _row(i, day, now) {
    const past = isPast(i, now), maybe = isMaybe(i), busy = !past && !maybe && !i.all_day && Date.parse(i.start) <= now, t = i.trip, c = i.class;
    if (t?.departs && !past && minutesTo(t.leave || i.start, now) <= BOARD_FROM) return this._board(i, now);
    const [from, to] = hours(i, day);
    let title = i.title, text = [begins(i), i.place].filter(Boolean).join(" · "), right = busy ? "nu" : "", gone = false, late = "";
    if (i.warning) right = `<span class="bad">${i.warning.kind === "moved" ? "Gewijzigd" : "Vervallen?"}</span>`;
    if (t?.to) {
      title = `Naar ${t.to}`;
      text = `${t.departs} van ${station(t.from)}${t.via?.length ? ` via ${t.via.map(station).join(" en ")}` : ""} · aan ${t.arrives}`;
      if (t.status === "CANCELLED") [right, gone] = [`<span class="bad">Rijdt niet</span>`, true];
      else {
        if (t.delay > 0) late = `<em>+${t.delay} min</em> `;
        if (t.track && !past) right = `<div class="s"><small>spoor</small>${esc(t.track)}</div>`;
      }
    }
    if (c) {
      if (c.club) text = [club(c.club), c.room, c.teacher].filter(Boolean).join(" · ");
      if (c.status === "CANCELED") [right, gone] = [`<span class="bad">Geannuleerd</span>`, true];
    }
    const color = i.type === "appointment" && this._color(i.calendar), paint = color ? ` style="${maybe ? `--c:${color}` : `background:${color};color:${inkOn(color)}`}"` : "";
    return `<button class="r ${i.type} ${maybe ? "maybe" : ""} ${past ? "past" : ""} ${busy ? "busy" : ""} ${gone ? "gone" : ""}" data-a="item" data-k="${i.id}"><time class="${/^\d/.test(from) ? "" : "w"}">${from}<span>${to}</span></time><div class="ic"${paint}>${ICON[i.type]}</div><div class="x"><div class="n">${esc(title)}</div>${text ? `<div class="m">${late}${esc(text)}</div>` : ""}</div><div class="p">${right}</div></button>`;
  }
  /** A trip that starts soon, or is under way, as on the platform. */
  _board(i, now) {
    const t = i.trip, late = t.delay > 0, dead = t.status === "CANCELLED";
    const left = t.departs_at ? minutesTo(t.departs_at, now) : null;
    const tail = left === null ? "" : left > 0 ? ` · vertrek over ${left} min` : " · onderweg";
    return `<button class="ns ${late || dead ? "late" : ""}" data-a="item" data-k="${i.id}"><div class="t">${late ? `<s>${esc(t.planned)}</s>` : ""}${esc(t.departs)}</div><div class="x"><div class="n">${esc(t.to)}</div><div class="m">${dead ? "<em>Rijdt niet</em> " : late ? `<em>+${t.delay} min</em> ` : ""}aan ${esc(t.arrives)}${dead ? "" : tail}</div></div>${t.track ? `<div class="s"><small>spoor</small>${esc(t.track)}</div>` : ""}</button>`;
  }

  // --- a day to plan ----------------------------------------------------------------------------------

  _plan(day) {
    if (day < this._today) return "";
    const { classes, meetings } = this._data.sources;
    let out = "";
    if (classes || meetings) {
      const { value, error } = this._ask("suggestions", { day });
      const all = (value?.suggestions || []).filter((s) => Date.parse(s.start) > Date.now());
      const best = all.filter((s) => s.best), open = this._more === day, rest = all.length - best.length;
      const names = Object.fromEntries((value?.sources || []).map((s) => [s.id, s.name]));
      const shown = open ? all : best, many = new Set(all.map((s) => s.source)).size > 1;
      const down = (value?.sources || []).filter((s) => s.ok === false).map((s) => s.name);
      const unknown = classes && day >= plus(this._today, CLASS_DAYS) ? "Het rooster van SportCity is dan nog niet bekend" : "";
      const none = rest ? "Niets wat je meestal doet" : unknown || "Niets gevonden dat past";
      const rows = value ? shown.map((s) => this._suggestion(s, names[s.source], many)).join("") || (down.length ? "" : `<div class="none">${none}</div>`) : `<div class="none">${error ? esc(error) : "Suggesties zoeken…"}</div>`;
      const missing = down.length ? `<div class="none">Nu niet bereikbaar: ${esc(down.join(", "))}</div>` : "";
      const more = rest ? `<button class="link" data-a="more" data-k="${day}" aria-expanded="${open}">${open ? "Toon minder" : `Toon meer (${rest})`}</button>` : "";
      const list = classes ? `<button class="link" data-a="classes">Rooster per club</button>` : "";
      out += `<div class="plan"><h4>Suggesties</h4>${this._error && this._items() ? `<p class="msg err" role="alert" style="margin:0;padding:0 16px 6px">${esc(this._error)}</p>` : ""}${rows}${missing}<div class="links">${more}${list}</div></div>`;
    }
    return out;
  }
  /** Show at once that a suggestion is in the calendar, or no longer; the service tells it again a moment later. */
  _mark(s, added) {
    this._planned = added ? s : null;
    for (const { value } of Object.values(this._cache)) for (const v of value?.suggestions || []) if (v.source === s.source && v.id === s.id) v.added = added;
  }
  _suggestion(s, name, many) {
    const key = `${s.source}|${s.id}`, own = s.source === "sportcity";
    this._found[key] = { ...s, name };
    const text = [begins(s), far(s.distance), s.place, many && !own && name].filter(Boolean).join(" · ");
    const plus = s.added ? `<span class="in">Toegevoegd</span>` : s.can_add ? `<button class="ib" data-a="plan" data-k="${esc(key)}" ${off(this._busy)} aria-label="Zet ${esc(s.title)} om ${clock(s.begins || s.start)} in je agenda">${ICON.plus}</button>` : "";
    const row = `<button class="r fit ${own ? "" : "other"}" data-a="suggestion" data-k="${esc(key)}"><time>${clock(s.start)}<span>${s.end ? clock(s.end) : ""}</span></time><div class="ic">${ICON[own ? "class" : "group"]}</div><div class="x"><div class="n">${esc(s.title)}</div><div class="m">${esc(text)}</div></div><div class="p">${spotsText(s)}</div></button>`;
    return plus ? `<div class="row">${row}${plus}</div>` : row;
  }
  _suggestionView() {
    const now = this._ask("suggestions", { day: (this._chosen.begins || this._chosen.start).slice(0, 10) }).value?.suggestions.find((v) => v.source === this._chosen.source && v.id === this._chosen.id);
    const s = { ...this._chosen, ...now }, own = s.source === "sportcity", kv = (name, value) => (value ? `<div class="kv"><small>${name}</small>${esc(value)}</div>` : "");
    const time = s.end ? when({ ...s, all_day: false }) : `${cap(longDay(s.start.slice(0, 10)))}, ${clock(s.start)}`;
    const from = s.near === "thuis" ? "huis" : s.near;
    const link = own ? inSportCity(s.id, false) : nice(s.link) ? `<a href="${esc(s.link)}" target="_blank" rel="noopener noreferrer">Meer informatie</a>` : "";
    const plan = s.can_add && !s.added ? `<button class="go" data-a="plan" data-k="${esc(`${s.source}|${s.id}`)}" ${off(this._busy)}>${this._busy ? "Toevoegen…" : "Zet in agenda"}</button>` : "";
    const error = this._error ? `<p class="msg err" role="alert">${esc(this._error)}</p>` : "";
    return `${this._head(s.name || "Suggestie")}<div class="pad"><h3>${esc(s.title)}</h3><p class="m">${[time, begins(s)].filter(Boolean).join(" · ")}</p>${s.end ? "" : `<p class="msg">De eindtijd is niet bekend. Er is gerekend met anderhalf uur.</p>`}${kv("Plaats", s.place)}${s.address !== s.place ? kv("Adres", s.address) : ""}${kv(own ? "Zaal en docent" : "Bijzonderheden", s.detail)}${s.spots != null ? kv("Vrije plekken", String(s.spots)) : ""}${s.distance != null ? kv("Afstand", `${far(s.distance)} van ${from}, hemelsbreed`) : ""}${error}${link || plan ? `<div class="b">${link}${plan}</div>` : ""}${s.added ? `<p class="m">Deze staat in je agenda.</p>` : ""}${own ? `<p class="m">Na het boeken staat de les vanzelf in je agenda.</p>` : ""}</div>`;
  }
  _fit(c) {
    const key = c.clubs[0].id;
    this._gyms[key] = c;
    const text = c.clubs.length === 1 ? [club(c.clubs[0].name), c.clubs[0].room, c.clubs[0].teacher].filter(Boolean).join(" · ") : c.clubs.map((v) => club(v.name)).join(" of ");
    return `<button class="r fit" data-a="gym" data-k="${key}"><time>${clock(c.start)}<span>${clock(c.end)}</span></time><div class="ic">${ICON.class}</div><div class="x"><div class="n">${esc(c.name)}</div><div class="m">${esc(text)}</div></div><div class="p">${spotsText(c)}</div></button>`;
  }
  // --- one item --------------------------------------------------------------------------------------------

  _head(title) { return `<div class="top sub"><button class="ib" data-a="back" aria-label="Terug">${ICON.back}</button><b>${esc(title)}</b></div>`; }
  _itemView() {
    const i = this._item = this._items()?.find((x) => x.id === this._item?.id) || this._item;
    if (!i) return `${this._head("Afspraak")}<div class="wait">Deze afspraak is er niet meer.</div>`;
    const t = i.trip, c = i.class, names = { class: "Les", trip: "Reis", daycare: "Opvang", appointment: "Afspraak" };
    const kv = (name, value) => (value ? `<div class="kv"><small>${name}</small>${esc(value)}</div>` : "");
    let body = "", links = "";
    if (c) {
      body = kv("Club", c.club) + kv("Zaal", c.room) + kv("Docent", c.teacher) + (c.spots != null && !isPast(i, Date.now()) ? kv("Vrije plekken", c.capacity ? `${c.spots} van ${c.capacity}` : c.spots) : "") + (c.club ? "" : kv("Plaats", i.place)) + (c.status === "CANCELED" ? `<p class="msg bad">SportCity heeft deze les geannuleerd.</p>` : "");
      links = inSportCity(c.id, true);
    } else if (t?.to) {
      body = this._legs(i);
      if (nice(i.url)) links = `<a href="${esc(i.url)}" target="_blank" rel="noopener noreferrer">Openen bij NS</a>`;
    } else {
      body = (i.warning ? `<p class="msg bad">${esc(i.warning.text)}</p>` : i.travel_for?.recheck ? `<p class="msg">De afspraak kreeg een andere tijd. Kijk na of de reistijd nog klopt.</p>` : "") + kv("Plaats", i.place) + kv("Notities", i.begins ? i.notes?.replace(/^Begint om \d\d:\d\d\n?/, "") : i.notes) + (i.guests ? kv("Deelnemers", "Er zijn ook anderen uitgenodigd") : "");
      if (nice(i.url)) links = `<a href="${esc(i.url)}" target="_blank" rel="noopener noreferrer">Link openen</a>`;
    }
    const err = this._error ? `<p class="msg err" role="alert">${esc(this._error)}</p>` : "";
    return `${this._head(names[i.type])}<div class="pad"><h3>${esc(t?.to ? `Naar ${t.to}` : i.title)}</h3><p class="m">${[when(i), begins(i)].filter(Boolean).join(" · ")} · ${this._color(i.calendar) ? `<span class="dot" style="background:${this._color(i.calendar)}"></span>` : ""}${esc(i.calendar)}</p>${body}${this._step === "delete" ? this._sure(i) : this._buttons(i, links)}${err}</div>`;
  }
  _buttons(i, links) {
    const live = this._data.live;
    const own = `${live && i.can.includes("edit") ? `<button data-a="edit">Wijzigen</button>` : ""}${live && i.can.includes("delete") ? `<button data-a="step" data-k="delete">Verwijderen</button>` : ""}`;
    const series = i.series && !i.class ? `<p class="msg m">Deze afspraak herhaalt zich. Wijzigen kan in je agenda-app.</p>` : "";
    return `${series}${links ? `<div class="b" style="margin-bottom:8px">${links}</div>` : ""}${own ? `<div class="b">${own}</div>` : ""}`;
  }
  _sure(i) {
    const text = i.class ? "Dit haalt de les alleen uit je agenda. Je boeking bij SportCity blijft staan; annuleer die in de SportCity-app."
      : i.guests ? "Deze afspraak heeft ook andere deelnemers. Zij kunnen bericht krijgen dat hij vervalt." : i.series ? "Deze afspraak herhaalt zich. Wat wil je verwijderen?" : "Deze afspraak verwijderen?";
    const no = off(this._busy), one = `<button class="del" data-a="remove" data-k="one" ${no}>${i.series ? "Alleen deze" : "Verwijderen"}</button>`;
    return `<p class="msg">${text}</p><div class="b"><button data-a="nostep" ${no}>Terug</button>${one}${i.series ? `<button class="del" data-a="remove" data-k="all" ${no}>Hele reeks</button>` : ""}</div>`;
  }
  _legs(i) {
    const t = i.trip, whole = t.details;
    const row = (time, text, small) => `<div class="leg"><time>${esc(time)}</time><p>${esc(text)}<small>${small}</small></p></div>`;
    const track = (n) => (n ? ` · spoor ${esc(n)}` : ""), late = (n) => (n > 0 ? ` · <span class="bad">+${n} min</span>` : "");
    if (!whole) return `<div class="legs">${row(t.departs, t.from, `Vertrek${track(t.track)}${late(t.delay)}`)}${row(t.arrives, t.to, `Aankomst${track(t.arrival_track)}${late(t.arrival_delay)}`)}</div>`;
    // NS leaves the time of a walk as planned; after a late train you walk later too.
    const from = (l, n) => [l.departure, whole.legs[n - 1]?.arrival].filter(Boolean).sort((a, b) => Date.parse(a) - Date.parse(b)).at(-1);
    const legs = whole.legs.map((l, n) => l.type === "WALK"
      ? row(l.departure ? clock(from(l, n)) : "", `Lopen naar ${l.to}`, "")
      : row(clock(l.departure), `${l.from} naar ${l.to}`, `${esc(l.name || "")}${l.direction ? ` richting ${esc(l.direction)}` : ""}${track(l.departure_track)}${late(l.departure_delay)} · aan ${clock(l.arrival)}${track(l.arrival_track)}${l.cancelled ? ` · <span class="bad">rijdt niet</span>` : ""}`));
    const news = whole.messages.map((m) => (typeof m === "string" ? m : m?.text || m?.head)).filter(Boolean).map((m) => `<p class="msg bad">${esc(m)}</p>`).join("");
    const crowd = { LOW: "Rustig", MEDIUM: "Redelijk druk", HIGH: "Druk" }[whole.crowd];
    const facts = [whole.minutes && `${whole.minutes} min onderweg`, crowd, whole.total && `€ ${whole.total.toFixed(2).replace(".", ",")}`].filter(Boolean).join(" · ");
    return `${news}<div class="legs">${legs.join("")}</div>${facts ? `<p class="m">${facts}</p>` : ""}`;
  }

  // --- add or edit ---------------------------------------------------------------------------------------

  _form(item) {
    let v;
    if (item) {
      const last = item.all_day ? plus(endDay(item), -1) : item.end.slice(0, 10);
      v = { title: item.title, all: item.all_day, sd: item.start.slice(0, 10), st: item.all_day ? "09:00" : clock(item.start), ed: last, et: item.all_day ? "10:00" : clock(item.end), place: item.place || "", notes: item.notes || "", calendar: item.calendar };
    } else {
      const now = local(new Date(Date.now() + 3600000)), day = this._open || now.slice(0, 10), hour = this._open && this._open !== this._today ? 9 : Number(now.slice(11, 13));
      const names = this._data.calendars.map((c) => c.name);
      const p = (n) => String(n).padStart(2, "0");
      v = { title: "", all: false, sd: day, st: `${p(hour)}:00`, ed: hour === 23 ? plus(day, 1) : day, et: `${p((hour + 1) % 24)}:00`, place: "", notes: "", calendar: names.includes(this._c.calendar) ? this._c.calendar : names[0] };
    }
    this._f = { item, before: { ...v }, v };
    this._show("form");
    if (!item) this.shadowRoot.querySelector("[name=title]")?.focus();
  }
  _formView() {
    const { item, v } = this._f, no = off(this._busy);
    const field = (label, inner) => `<label>${label}${inner}</label>`;
    const time = (name, value) => (v.all ? "" : `<input type="time" name="${name}" value="${value}" required aria-label="${name === "st" ? "Begintijd" : "Eindtijd"}" ${no}>`);
    const pick = item ? "" : field("Agenda", `<select name="calendar" ${no}>${this._data.calendars.map((c) => `<option ${c.name === v.calendar ? "selected" : ""}>${esc(c.name)}</option>`).join("")}</select>`);
    const guests = item?.guests ? `<p class="msg">Deze afspraak heeft ook andere deelnemers. Zij kunnen bericht krijgen van de wijziging.</p>` : "";
    return `${this._head(item ? "Afspraak wijzigen" : "Nieuwe afspraak")}<form novalidate>${guests}
      ${field("Titel", `<input name="title" value="${esc(v.title)}" maxlength="300" autocomplete="off" ${no}>`)}
      ${item ? "" : `<div class="hints" aria-label="Suggesties">${this._hints()}</div>`}
      <label class="chk"><input type="checkbox" name="all" ${v.all ? "checked" : ""} ${no}>Hele dag</label>
      <div class="two ${v.all ? "one" : ""}">${field("Van", `<input type="date" name="sd" value="${v.sd}" required ${no}>`)}${time("st", v.st)}</div>
      <div class="two ${v.all ? "one" : ""}">${field(v.all ? "Tot en met" : "Tot", `<input type="date" name="ed" value="${v.ed}" required ${no}>`)}${time("et", v.et)}</div>
      ${pick}${field("Plaats", `<input name="place" value="${esc(v.place)}" maxlength="500" autocomplete="off" ${no}>`)}
      ${field("Notities", `<textarea name="notes" rows="2" maxlength="5000" ${no}>${esc(v.notes)}</textarea>`)}
      ${this._error ? `<p class="msg err" role="alert" style="margin:0">${esc(this._error)}</p>` : ""}
      <div class="b"><button type="button" data-a="back" ${no}>Annuleren</button><button type="submit" class="go" ${no}>${this._busy ? "Opslaan…" : "Opslaan"}</button></div></form>`;
  }
  _read() {
    const v = this._f.v;
    for (const e of this.shadowRoot.querySelectorAll("form [name]")) v[e.name] = e.type === "checkbox" ? e.checked : e.value;
    return v;
  }
  /** Suggestions while you type, a moment after the last key. Without an answer you just type on. */
  _typed(text) {
    const f = this._f;
    if (f.item) return;
    if (!text.trim()) f.made = null; // you start again
    clearTimeout(this._pause);
    const show = (hints) => {
      f.hints = hints;
      const box = this._f === f && this.shadowRoot.querySelector(".hints");
      if (box) box.innerHTML = this._hints();
    };
    if (text.trim().length < 2) return show([]);
    this._pause = setTimeout(async () => {
      const { suggestions } = await this._ws("complete", { text: text.trim().slice(0, 200), day: this._read().sd || this._today }).catch(() => ({ suggestions: [] }));
      if (this._f === f && this._view === "form" && this.shadowRoot.querySelector("[name=title]")?.value === text) show(suggestions);
    }, 300);
  }
  _hints() {
    return (this._f.hints || []).map((s, n) => {
      const own = s.source === "sportcity", old = s.source === "calendar", color = old && this._color(s.calendar);
      const at = s.start ? `${longDay(s.start.slice(0, 10))}` : s.all_day ? "Hele dag" : "";
      return `<button type="button" class="r ${old ? "" : `fit ${own ? "" : "other"}`}" data-a="hint" data-k="${n}"><time>${s.time || ""}</time><div class="ic"${color ? ` style="background:${color};color:${inkOn(color)}"` : ""}>${ICON[old ? "appointment" : own ? "class" : "group"]}</div><div class="x"><div class="n">${esc(s.title)}</div><div class="m">${esc([at, begins(s), s.place].filter(Boolean).join(" · ") || s.calendar)}</div></div></button>`;
    }).join("");
  }
  /** Put a suggestion in the form. What you filled in yourself stays, and so does your day when it has none of its own. */
  _fill(s) {
    const f = this._f, v = this._read(), had = f.filled || {};
    if (!s) return;
    if (s.source === "sportcity") return this._show("suggestion", { _chosen: s, _from: "form" }); // booked in SportCity's own app
    const put = (name, value) => { if (!v[name].trim() || v[name] === had[name]) v[name] = value || ""; };
    v.title = s.title;
    put("place", s.place);
    put("notes", s.notes);
    if (this._data.calendars.some((c) => c.name === s.calendar)) v.calendar = s.calendar;
    if (s.start) Object.assign(v, { all: false, sd: s.start.slice(0, 10), st: clock(s.start), ed: s.end.slice(0, 10), et: clock(s.end) });
    else if (s.all_day) Object.assign(v, { all: true, ed: plus(v.sd, Math.max(1, Math.round((s.minutes || 1440) / 1440)) - 1) });
    else if (v.sd) {
      const from = v.all ? "09:00" : v.st;
      Object.assign(v, { all: false, st: s.time || from });
      const end = new Date(Date.parse(`${v.sd}T${v.st}:00Z`) + (s.minutes ?? 60) * 60000);
      if (!Number.isNaN(+end)) [v.ed, v.et] = [end.toISOString().slice(0, 10), end.toISOString().slice(11, 16)];
    }
    Object.assign(f, { hints: [], filled: { place: v.place, notes: v.notes }, made: s.source === "meetings" ? { source: s.source, id: s.id, day: (s.begins || s.start).slice(0, 10) } : null });
    this._error = null;
    this._draw();
  }
  /** When the start moves, the end moves along. */
  _changed(input) {
    const old = { ...this._f.v }, v = this._read(), at = (d, t) => Date.parse(`${d}T${v.all ? "00:00" : t}:00Z`);
    if (input.name === "all") {
      if (v.all && v.et === "00:00" && v.ed > v.sd) v.ed = plus(v.ed, -1); // until midnight is not a day more
      return void this._draw();
    }
    if (!["sd", "st"].includes(input.name) || !v.sd || !v.st) return;
    const end = new Date(at(v.ed, v.et) + at(v.sd, v.st) - at(old.sd, old.st));
    if (Number.isNaN(+end)) return;
    v.ed = end.toISOString().slice(0, 10);
    if (!v.all) v.et = end.toISOString().slice(11, 16);
    for (const name of ["ed", "et"]) { const e = this.shadowRoot.querySelector(`[name=${name}]`); if (e) e.value = v[name]; }
  }
  _save() {
    const v = this._read(), { item, before } = this._f;
    const start = v.all ? v.sd : `${v.sd}T${v.st}`, end = v.all ? v.ed && plus(v.ed, 1) : `${v.ed}T${v.et}`;
    const wrong = !v.title.trim() ? "Vul een titel in." : !v.sd || !v.ed || (!v.all && (!v.st || !v.et)) ? "Vul een begin en een einde in." : end <= start && !(item && start === end) ? "Het einde ligt voor het begin." : null;
    if (wrong) { this._error = wrong; this._draw(); return; }
    let change;
    if (!item) {
      change = { kind: "add", calendar: v.calendar, title: v.title.trim(), start, end, ...(v.place.trim() && { place: v.place.trim() }), ...(v.notes.trim() && { notes: v.notes }), ...(this._f.made && { suggestion: this._f.made }) };
    } else {
      const moved = ["all", "sd", "st", "ed", "et"].some((k) => v[k] !== before[k]);
      change = { kind: "edit", id: item.id, ...(v.title !== before.title && { title: v.title.trim() }), ...(moved && { start, end }), ...(v.place !== before.place && { place: v.place.trim() }), ...(v.notes !== before.notes && { notes: v.notes }) };
      if (Object.keys(change).length === 2) return this._back();
    }
    this._send(change, item ? "Gewijzigd." : `Toegevoegd: ${v.title.trim()}.`, () => {
      const day = Math.floor((utc(v.sd) - utc(this._today)) / 864e5);
      if (day >= 0) this._week = Math.min(WEEKS_AHEAD, Math.floor(day / 7));
      this._open = day >= 0 ? v.sd : null;
      this._view = this._open ? "day" : "home";
      this._need();
    });
  }

  // --- classes --------------------------------------------------------------------------------------------

  _classesView() {
    const head = this._head("Lessen"), { value: clubs, error } = this._ask("clubs", {});
    if (!clubs) return `${head}<div class="wait">${error ? esc(error) : "Lessen ophalen…"}</div>`;
    const chip = (id, name) => `<button data-a="club" data-k="${esc(id)}" aria-pressed="${(this._club || "") === id}">${esc(name)}</button>`;
    const fit = this._club ? null : this._ask("fitting", { from: this._today, to: plus(this._today, CLASS_DAYS - 1) });
    const picks = fit?.value?.filter((c) => Date.parse(c.start) > Date.now());
    const days = Array.from({ length: CLASS_DAYS }, (_, n) => plus(this._today, n)).map((day) => {
      const p = parts(day), none = !this._club && !picks?.some((c) => c.start.startsWith(day));
      return `<button data-a="cday" data-k="${day}" aria-pressed="${Boolean(this._club) && this._day === day}" aria-label="${longDay(day)}" ${off(none)}>${day === this._today ? "nu" : WEEKDAYS[p.w].slice(0, 2)}<b>${p.d}</b></button>`;
    });
    return `${head}<div class="bar">${chip("", "Voor jou")}${clubs.map((c) => chip(c.id, club(c.name))).join("")}</div><div class="bar days">${days.join("")}</div>${this._club ? this._clubDay() : this._forYou(fit, picks)}`;
  }
  _forYou(fit, picks) {
    if (!picks) return `<div class="wait">${fit.error ? esc(fit.error) : "Lessen zoeken die in je agenda passen…"}</div>`;
    if (!picks.length) return `<div class="wait">Geen vrije lessen gevonden die in je agenda passen. Kies een club om alles te zien.</div>`;
    let day = "", out = "";
    for (const c of picks) {
      if (c.start.slice(0, 10) !== day) { day = c.start.slice(0, 10); out += `<h5 data-day="${day}">${dayName(day, this._today)}</h5>`; }
      out += this._fit(c);
    }
    return `<div class="list">${out}</div>`;
  }
  _clubDay() {
    const { value, error } = this._ask("classes", { club: this._club, day: this._day });
    if (!value) return `<div class="wait">${error ? esc(error) : "Lessen ophalen…"}</div>`;
    const rows = value.filter((c) => Date.parse(c.start) > Date.now()).map((c) => {
      this._gyms[c.id] = { ...c, clubs: [{ id: c.id, club_id: c.club_id, name: c.club, teacher: c.teacher, room: c.room, spots: c.spots }] };
      const gone = c.status === "CANCELED", full = !gone && (c.status === "FULL" || c.spots === 0), clash = c.clash && !c.booked, on = this._data.watched.includes(c.id);
      const text = c.booked ? "Geboekt" : clash ? `Tijdens ${c.clash}` : [c.room, c.teacher].filter(Boolean).join(" · ");
      const bell = (full && !c.booked && this._data.live) || on ? `<button class="ib bell" data-a="watch" data-k="${c.id}" aria-pressed="${on}" aria-label="${on ? `Stop met volgen van ${esc(c.name)}` : `Waarschuw als er een plek vrijkomt bij ${esc(c.name)}`}">${ICON.bell}</button>` : "";
      return `<div class="row ${gone ? "gone" : ""} ${clash ? "clash" : ""}"><button class="r ${c.booked ? "class" : "fit"}" data-a="gym" data-k="${c.id}"><time>${clock(c.start)}<span>${clock(c.end)}</span></time><div class="ic">${ICON.class}</div><div class="x"><div class="n">${esc(c.name)}</div><div class="m">${esc(text)}</div></div><div class="p ${gone || full ? "bad" : ""}">${spotsText(c)}</div></button>${bell}</div>`;
    });
    return rows.length ? `<div class="list">${rows.join("")}</div>` : `<div class="wait">Geen lessen meer op deze dag</div>`;
  }
  _gymView() {
    const c = this._gym;
    const each = c.clubs.map((v) => `<div class="kv"><small>${esc(v.name)}</small>${esc([v.room, v.teacher, spotsText({ status: c.status, spots: v.spots })].filter(Boolean).join(" · "))}</div><div class="b" style="margin-bottom:12px">${inSportCity(v.id, c.booked)}</div>`);
    return `${this._head("Les")}<div class="pad"><h3>${esc(c.name)}</h3><p class="m">${when({ ...c, all_day: false })}</p>${c.clash && !c.booked ? `<p class="msg">Valt samen met ${esc(c.clash)}.</p>` : ""}${c.done ? `<p class="msg">Deze les heb je de laatste tijd ${c.done}× gedaan of geboekt.</p>` : ""}${each.join("")}${c.booked ? "" : `<p class="m">Na het boeken staat de les vanzelf in je agenda.</p>`}</div>`;
  }

  // --- the daycare month ---------------------------------------------------------------------------------

  _monthDays() { return this._ask("month", { month: this._month }).value?.days || []; }
  _monthView() {
    const { value, error } = this._ask("month", { month: this._month });
    const at = parts(`${this._month}-01`), now = parts(this._today), ahead = (at.y - now.y) * 12 + at.m - now.m, changes = this._add.size + this._del.size;
    const head = `<div class="top sub"><button class="ib" data-a="back" aria-label="Terug">${ICON.back}</button><b>Opvang ${MONTHS[at.m]} ${at.y}</b><button class="ib" data-a="mprev" aria-label="Vorige maand" ${off(ahead <= 0 || changes)}>${ICON.back}</button><button class="ib" data-a="mnext" aria-label="Volgende maand" ${off(ahead >= MONTHS_AHEAD || changes)}>${ICON.next}</button></div>`;
    const note = this._error ? `<p class="bad" role="alert">${esc(this._error)}</p>` : "";
    if (!value) return `${head}<div class="wait">${error ? esc(error) : "Opvang ophalen…"}</div>${note && `<div class="act">${note}</div>`}`;
    const five = value.days.every((d) => parts(d.day).w % 6 || d.state === "closed"); // nothing ever happens in the weekend
    const shown = value.days.filter((d) => !five || parts(d.day).w % 6);
    const lead = shown.length ? (parts(shown[0].day).w + 6) % 7 : 0;
    const heads = [1, 2, 3, 4, 5, 6, 0].slice(0, five ? 5 : 7).map((w) => `<span>${WEEKDAYS[w].slice(0, 2)}</span>`).join("");
    const may = this._data.live && value.order_id !== null, can = may && value.days.some((d) => d.can);
    const text = changes ? cap(daycareSummary([...this._add].sort(), [...this._del].sort()))
      : value.order_id === null ? "Voor deze maand is nog niets geboekt. Boek de eerste dagen in DoggyDoggy."
      : can ? "Tik op een vrije dag om die toe te voegen, of op een opvangdag om die weg te halen." : "In deze maand kun je niets meer wijzigen.";
    return `${head}<div class="grid" style="--cols:${five ? 5 : 7}">${heads}${"<div></div>".repeat(lead)}${shown.map((d) => this._cell(d, may)).join("")}</div>
      <div class="act">${note}<p>${text}</p>${changes ? `<div class="b"><button data-a="wipe">Wissen</button><button class="go" data-a="check">Controleren</button></div>` : ""}</div>`;
  }
  _cell(d, may) {
    const open = d.day === this._open ? " at" : "";
    let cls = d.state, text = { booked: "opvang", requested: "wacht", full: "vol" }[d.state] || "";
    if (d.state === "closed") { cls = "no"; text = d.name && d.name.length < 9 ? d.name : "dicht"; }
    if (d.state === "free" && !d.can) cls = "no";
    if (this._add.has(d.day)) { cls = "add"; text = "erbij"; }
    if (this._del.has(d.day)) { cls = "off"; text = "eraf"; }
    return `<button class="d ${cls}${open}" data-a="dday" data-k="${d.day}" ${off(!d.can || !may)} aria-label="${esc(longDay(d.day) + (text ? `, ${d.name || text}` : ""))}"><b>${parts(d.day).d}</b>${text ? `<i>${esc(text)}</i>` : ""}</button>`;
  }
  _checkView() {
    const row = (day, cls, text) => `<div class="chg"><i class="${cls}">${text}</i>${cap(longDay(day))}</div>`, no = off(this._busy);
    return `<div class="top"><b>Klopt dit?</b></div><div class="pad">${[...this._del].sort().map((d) => row(d, "o", "Eraf")).join("")}${[...this._add].sort().map((d) => row(d, "a", "Erbij")).join("")}
      <p class="m" style="margin-top:8px">${this._add.size ? "Een nieuwe dag krijgt dezelfde dienst als je andere dagen en moet nog worden bevestigd door de opvang." : "De boeking wordt meteen aangepast."}</p>
      <div class="b"><button data-a="uncheck" ${no}>Terug</button><button class="go" data-a="dsend" ${no}>${this._busy ? "Versturen…" : "Versturen"}</button></div></div>`;
  }
}

if (!customElements.get("agenda-card")) {
  customElements.define("agenda-card", AgendaCard);
  window.customCards = window.customCards || [];
  window.customCards.push({ type: "agenda-card", name: "Agenda", description: "Afspraken, sportlessen, opvang en treinreizen in één kaart." });
}
