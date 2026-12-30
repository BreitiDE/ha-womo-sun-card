/* Sunny side of Womo – Dashboard-Karte für Home Assistant
 * Position des Wohnmobils auf OpenStreetMap, Front oben, Sonne auf der Türseite. */
const VERSION = "1.0.5";
const DEFAULTS = {
  title: "Sunny side of Womo",
  view: "all",                    // all, radar oder data
  radius: 100,
  show_title: true,
  show_time: true,
  show_day: true,
  show_mode: true,
  compact: false,                 // nur für view: radar
  door_side: "right",
  sun_source: "gps",              // gps = aus Position berechnet, sensor = Sonnensensoren
  motor_off_state: "auto",        // auto, on oder off: Zustand, der "Motor aus" bedeutet
  tile_url: "https://tile.openstreetmap.org/{z}/{x}/{y}.png",
};
/* Vorschläge für neue Karten: Entitäten, deren ID nach dem gesuchten Wert klingt */
const GUESS = {
  latitude: [/^sensor\..*gps.*lat/, /^sensor\..*latitude/],
  longitude: [/^sensor\..*gps.*lon/, /^sensor\..*longitude/],
  heading: [/^sensor\..*heading/, /^sensor\..*(compass|kompass|bearing)/],
  elevation: [/^sensor\.sun_solar_elevation$/, /^sensor\..*(sun|sonne).*elevation/],
  azimuth: [/^sensor\.sun_solar_azimuth$/, /^sensor\..*(sun|sonne).*azimut/],
  motor: [/^binary_sensor\..*motor(?!ola)/, /^binary_sensor\..*(engine|ignition|zuendung)/],
  weather: [/^weather\..*womo/, /^weather\./],
};
let EN = false;
const L = (de, en) => (EN ? en : de);
const RAD = Math.PI / 180, DAY = 86400000, MIN = 60000;
const R = 165;                    // Radar-Radius in SVG-Einheiten
const mod = (a, n) => ((a % n) + n) % n;
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const f1 = (n) => n.toFixed(1);

/* ---------- Sonnenstand (NOAA-Näherung, inkl. Refraktion) ---------- */
function sunPos(ms, lat, lon) {
  const T = (ms / DAY + 2440587.5 - 2451545) / 36525;
  const L0 = mod(280.46646 + T * (36000.76983 + T * 0.0003032), 360);
  const M = (357.52911 + T * (35999.05029 - 0.0001537 * T)) * RAD;
  const e = 0.016708634 - T * 0.000042037;
  const C = Math.sin(M) * (1.914602 - T * 0.004817) + Math.sin(2 * M) * 0.019993 + Math.sin(3 * M) * 0.000289;
  const om = (125.04 - 1934.136 * T) * RAD;
  const lam = (L0 + C - 0.00569 - 0.00478 * Math.sin(om)) * RAD;
  const eps = (23.439291 - 0.0130042 * T + 0.00256 * Math.cos(om)) * RAD;
  const dec = Math.asin(Math.sin(eps) * Math.sin(lam));
  const y = Math.tan(eps / 2) ** 2, l = L0 * RAD;
  const eot = 4 / RAD * (y * Math.sin(2 * l) - 2 * e * Math.sin(M) + 4 * e * y * Math.sin(M) * Math.cos(2 * l)
    - 0.5 * y * y * Math.sin(4 * l) - 1.25 * e * e * Math.sin(2 * M));
  const ha = (mod(mod(ms, DAY) / MIN + eot + 4 * lon, 1440) / 4 - 180) * RAD;
  const p = lat * RAD;
  let el = Math.asin(Math.sin(p) * Math.sin(dec) + Math.cos(p) * Math.cos(dec) * Math.cos(ha)) / RAD;
  const az = mod(Math.atan2(Math.sin(ha), Math.cos(ha) * Math.sin(p) - Math.tan(dec) * Math.cos(p)) / RAD + 180, 360);
  if (el > -1) el += 1.02 / Math.tan((el + 10.3 / (el + 5.11)) * RAD) / 60;
  return { el, az };
}

/* Beginn des lokalen Tages in der Zeitzone von Home Assistant */
function dayStart(ms, tz) {
  const off = (t) => {
    const p = {};
    new Intl.DateTimeFormat("en-US", { timeZone: tz, hourCycle: "h23", year: "numeric", month: "numeric",
      day: "numeric", hour: "numeric", minute: "numeric", second: "numeric" })
      .formatToParts(t).forEach((x) => { p[x.type] = +x.value; });
    return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) - Math.floor(t / 1000) * 1000;
  };
  const midnight = Math.floor((ms + off(ms)) / DAY) * DAY;
  let t = midnight - off(ms);
  return midnight - off(t);
}

const CLOUD = { sunny: 5, "clear-night": 5, windy: 30, partlycloudy: 45, "windy-variant": 70, cloudy: 95, fog: 100,
  rainy: 100, pouring: 100, snowy: 100, "snowy-rainy": 100, hail: 100, lightning: 100, "lightning-rainy": 100, exceptional: 60 };
const WEATHER = { sunny: ["sonnig", "sunny"], "clear-night": ["klar", "clear"], windy: ["windig", "windy"],
  partlycloudy: ["teils bewölkt", "partly cloudy"], "windy-variant": ["windig, bewölkt", "windy, cloudy"], cloudy: ["bewölkt", "cloudy"],
  fog: ["Nebel", "fog"], rainy: ["Regen", "rain"], pouring: ["Starkregen", "heavy rain"], snowy: ["Schnee", "snow"],
  "snowy-rainy": ["Schneeregen", "sleet"], hail: ["Hagel", "hail"], lightning: ["Gewitter", "thunderstorm"],
  "lightning-rainy": ["Gewitter, Regen", "thunderstorm, rain"], exceptional: ["Unwetter", "severe weather"] };
const cloudWord = (c) => (c < 25 ? L("meist klarer Himmel", "mostly clear") : c < 65 ? L("teils bewölkt", "partly cloudy")
  : c < 88 ? L("überwiegend bewölkt", "mostly cloudy") : L("bedeckt", "overcast"));
const DIRS = () => L("N NO O SO S SW W NW", "N NE E SE S SW W NW").split(" ");
const compass = (d) => DIRS()[Math.round(mod(d, 360) / 45) % 8];

const CSS = `
:host{display:block;
  --ink:var(--primary-text-color,#0b0b0b);--ink-2:var(--secondary-text-color,#52514e);
  --surface:var(--ha-card-background,var(--card-background-color,#fcfcfb));--line:var(--divider-color,#e1e0d9);
  --accent:#ce6c00;--accent-text:#a45502;--on-accent:#0b0b0b;--accent-soft:rgba(206,108,0,.12);
  --track:#f0efec;--shade:#c3c2b7;--path:#6b6a65}
:host([dark]){--accent-text:#e09156;--accent-soft:rgba(206,108,0,.18);--track:#262624;--shade:#55544e;--path:#9a998f}
ha-card{display:block;padding:16px;color:var(--ink);font-size:14px;line-height:1.45;container-type:inline-size;overflow:hidden}
.seg.mode{margin:0}.seg.mode button[data-mode=auto][aria-pressed=true]{background:var(--track);color:var(--ink)}
.head.two h2{flex:1 0 100%}
.north{cursor:grab;touch-action:none}.north:active{cursor:grabbing}.north:focus{outline:none}.north:focus-visible circle:last-of-type{stroke:var(--ink)}
.step{display:inline-flex;align-items:center;background:var(--surface);border:1px solid var(--accent);border-radius:8px;pointer-events:auto;color:var(--ink);font-size:13px}
.step button{font:inherit;font-size:17px;line-height:1;width:30px;height:30px;border:0;background:none;color:var(--ink);cursor:pointer}
.step input{font:inherit;font-weight:600;width:30px;border:0;padding:0;background:none;color:inherit;text-align:right;appearance:textfield;-moz-appearance:textfield;outline:0}
.step input::-webkit-inner-spin-button{appearance:none}.step i{font-style:normal}.step:focus-within{outline:2px solid var(--accent);outline-offset:1px}
.body:first-child{margin-top:0}.seg{margin-left:auto}
.head{display:flex;flex-wrap:wrap;gap:8px 12px;align-items:center;justify-content:space-between}
h2{font-size:15px;font-weight:600;margin:0}
.seg{display:inline-flex;border:1px solid var(--line);border-radius:8px;padding:2px}
.seg button{font:inherit;font-size:13px;min-height:30px;border:0;background:none;color:var(--ink-2);border-radius:6px;padding:0 12px;cursor:pointer}
.seg button[aria-pressed=true]{background:var(--accent);color:var(--on-accent);font-weight:600}
button:focus-visible,.tl:focus-visible{outline:2px solid var(--accent);outline-offset:2px}
.body{display:grid;gap:16px;margin-top:12px}
@container (min-width:600px){.body{grid-template-columns:minmax(0,1fr) minmax(0,1fr);align-items:center}
.body.radar-only{grid-template-columns:minmax(0,1fr)}.body.data-only{grid-template-columns:minmax(0,1fr)}
.data-only .info{grid-template-columns:minmax(0,3fr) minmax(0,2fr);gap:14px 24px}.data-only .msg{grid-column:1/-1}
.data-only dl{border-top:0;padding-top:0;align-self:center}}
.msg>b{display:block;font-size:20px;line-height:1.25;font-weight:650;letter-spacing:-.01em;text-wrap:balance}
.msg span{color:var(--ink-2);font-size:13px}
.radar{position:relative;width:100%;max-width:520px;aspect-ratio:1;margin:0 auto}
.map{position:absolute;inset:8.75%;border-radius:50%;overflow:hidden;background:var(--track)}
.tiles{position:absolute;inset:0}
.tiles img{position:absolute;display:block;max-width:none}
:host([dark]) .tiles{filter:invert(1) hue-rotate(180deg) brightness(1.1) contrast(.85)}
.radar svg{position:absolute;inset:0;width:100%;height:100%;overflow:visible}
svg text{font-family:inherit;font-variant-numeric:tabular-nums}
.halo{paint-order:stroke;stroke:var(--surface);stroke-width:4px;stroke-linejoin:round}
.osm{display:flex;justify-content:space-between;gap:12px;font-size:11px;color:var(--ink-2);margin:2px auto 0;max-width:520px}
.osm a{color:inherit}.osm b{color:var(--ink);font-variant-numeric:tabular-nums}.osm .at{font-size:13px}.osm .cr{margin-left:auto;align-self:end}
.info{display:grid;gap:14px;min-width:0}
.tlhead{display:flex;justify-content:space-between;align-items:center;min-height:30px;font-size:13px;color:var(--ink-2)}
.tlhead b{color:var(--ink);font-variant-numeric:tabular-nums}
.link{font:inherit;font-size:13px;border:0;background:none;padding:0 0 0 12px;min-height:30px;color:var(--accent-text);text-decoration:underline;cursor:pointer}
.tl{display:block;width:100%;touch-action:pan-y;cursor:ew-resize;border-radius:4px}
.legend{display:flex;flex-wrap:wrap;gap:4px 14px;font-size:12px;color:var(--ink-2)}
.legend i{display:inline-block;width:12px;height:10px;border-radius:2px;margin-right:5px}
dl{display:grid;grid-template-columns:1fr 1fr;gap:10px 16px;margin:0;border-top:1px solid var(--line);padding-top:12px}
dt{font-size:12px;color:var(--ink-2)}dd{margin:0;font-variant-numeric:tabular-nums}
/* Feste Höhe: Radar und Zeitleiste füllen den Platz, notfalls wird gescrollt */
ha-card.fix{box-sizing:border-box;display:flex;flex-direction:column}
.fix .head{flex:none}.fix .body{flex:1;min-height:0;overflow:auto;display:flex;flex-direction:column}
.fix .rw{flex:1 1 0;min-height:200px;display:flex;flex-direction:column}
.fix .rbox{flex:1;min-height:0;container-type:size;display:grid;place-items:center}
.fix .radar{width:min(100cqw,100cqh);max-width:none}.fix .osm{width:100%;max-width:none;flex:none}
.fix .info{flex:none}
@container (min-width:600px){.fix .body.both{display:grid;grid-template-rows:minmax(0,1fr)}.fix .both .rw{height:100%}}
.msg .link{min-height:0;padding:0 0 0 8px}
/* Kompakt (nur Radar): Bedienelemente liegen in den Ecken neben dem Kreis */
ha-card.slim{padding:12px;position:relative}
.slim .body{margin:0}.slim .map{inset:3.39%}.slim .radar{max-width:none}
.slim .head{position:absolute;z-index:1;top:8px;left:12px;right:8px;pointer-events:none;align-items:flex-start}
.slim .seg{pointer-events:auto;background:var(--surface)}
.slim .seg button{font-size:12px;min-height:28px;padding:0 8px}
.slim .osm{position:absolute;bottom:7px;left:12px;right:10px;width:auto;max-width:none;margin:0;font-size:10px;pointer-events:none}.slim .osm a{pointer-events:auto}
.slim .osm .at{font-size:12px}
@container (max-width:400px){.slim .osm .at{display:grid;line-height:1.2}}
.empty{padding:24px 0;color:var(--ink-2)}`;

class HaWomoSunCard extends HTMLElement {
  static getStubConfig(hass) {
    const ids = Object.keys(hass?.states || {}), c = { title: DEFAULTS.title, radius: DEFAULTS.radius };
    for (const [k, res] of Object.entries(GUESS)) {
      const id = res.map((re) => ids.find((i) => re.test(i))).find(Boolean);
      if (id) c[k] = id;
    }
    return c;
  }
  static getConfigElement() { return document.createElement("ha-womo-sun-card-editor"); }
  getCardSize() { return { radar: 8, data: 6 }[this._cfg?.view] || 11; }
  getGridOptions() { return { columns: 12, min_columns: 6, rows: "auto" }; }

  constructor() {
    super();
    this.attachShadow({ mode: "open" });
    this._day = 0;          // 0 = heute, 1 = morgen
    this._pick = null;      // auf der Zeitleiste gewählte Zeit (ms)
    this._man = null;       // manuell eingestellte Ausrichtung, null = Kompass; wird nie gespeichert
    this._forecast = [];
    this.shadowRoot.addEventListener("click", (e) => {
      const b = e.target.closest("button"); if (!b) return;
      const d = b.dataset;
      if (d.mode) this._man = d.mode === "man" ? this._man ?? 0 : null;
      else if (d.step) this._man = mod(this._man + +d.step, 360);
      else { if (d.day) this._day = +d.day; this._pick = null; }
      const again = ["mode", "step", "day"].find((k) => d[k]);
      this._render(); this._share();
      if (again) this.shadowRoot.querySelector(`button[data-${again}="${d[again]}"]`)?.focus();
    });
    this.shadowRoot.addEventListener("change", (e) => {
      if (!e.target.matches(".deg") || e.target.value === "") return;
      this._man = mod(Math.round(+e.target.value), 360); e.target.blur(); this._render(); this._share();
    });
    /* N am Kreisrand ziehen: Winkel des Zeigers um die Radarmitte */
    const turn = (e) => {
      const q = this.shadowRoot.querySelector(".radar"); if (!q || this._man == null) return;
      const b = q.getBoundingClientRect();
      const a = Math.atan2(e.clientX - b.left - b.width / 2, b.top + b.height / 2 - e.clientY) / RAD;
      const m = mod(Math.round(-a), 360);
      if (m !== this._man) { this._man = m; this._render(); this._share(); }
    };
    const grab = (e) => { try { this.setPointerCapture(e.pointerId); } catch { /* ohne Capture geht es über window */ } };
    const pick = (e) => {
      const tl = this.shadowRoot.querySelector(".tl"); if (!tl) return;
      const b = tl.getBoundingClientRect();
      const x = Math.min(1, Math.max(0, (e.clientX - b.left) / b.width));
      this._pick = this._t0 + Math.round(x * (this._t1 - this._t0) / (5 * MIN)) * 5 * MIN;
      this._render(); this._share();
    };
    // Karten mit denselben Sensoren teilen sich Tag und Uhrzeit (z. B. Radar und Daten getrennt).
    this._sync = (e) => {
      if (e.detail.from === this || !this._cfg || e.detail.key !== this._key()) return;
      this._day = e.detail.day; this._pick = e.detail.pick; this._man = e.detail.man; this._render();
    };
    // Der Zeiger wird am Fenster verfolgt, weil die Zeitleiste beim Ziehen neu gezeichnet wird.
    this._move = (e) => { if (this._drag === "turn") turn(e); else if (this._drag) pick(e); };
    this._up = () => { this._drag = false; };
    this.shadowRoot.addEventListener("pointerdown", (e) => {
      if (e.target.closest(".tl")) { grab(e); this._drag = true; pick(e); }
      else if (e.target.closest(".north")) { grab(e); this._drag = "turn"; }
    });
    // touch-action wirkt nicht auf SVG-Gruppen: Scrollen nur beim Greifen des N unterbinden
    this.shadowRoot.addEventListener("touchstart", (e) => { if (e.target.closest(".north")) e.preventDefault(); }, { passive: false });
    this.shadowRoot.addEventListener("keydown", (e) => {
      const step = { ArrowLeft: -15, ArrowRight: 15 }[e.key];
      if (step && e.target.closest(".north")) {
        e.preventDefault(); this._man = mod(this._man - Math.sign(step), 360);
        this._render(); this._share(); this.shadowRoot.querySelector(".north")?.focus(); return;
      }
      if (!step || !e.target.closest(".tl")) return;
      e.preventDefault();
      this._pick = Math.min(this._t1, Math.max(this._t0, (this._pick ?? this._shown) + step * MIN));
      this._render(); this._share(); this.shadowRoot.querySelector(".tl")?.focus();
    });
  }

  setConfig(c) {
    const cfg = { ...DEFAULTS, ...c };
    cfg.radius = Math.min(5000, Math.max(20, Number(cfg.radius) || DEFAULTS.radius));
    cfg.height = Number(cfg.height) > 0 ? Math.min(2000, Math.max(200, Number(cfg.height))) : null;
    this._chart = 84;
    this._cfg = cfg; this._sig = null; this._unsub(); this._subscribe(); this._update();
  }
  set hass(h) { this._hass = h; this._subscribe(); this._update(); }
  _busy() { return this._drag || this.shadowRoot.activeElement?.matches(".deg"); }
  _key() { const c = this._cfg; return [c.latitude, c.longitude, c.heading, c.door_side].join("|"); }
  _share() { window.dispatchEvent(new CustomEvent("ha-womo-sun-card", { detail: { from: this, key: this._key(), day: this._day, pick: this._pick, man: this._man } })); }
  connectedCallback() {
    this._ro = new ResizeObserver(() => { const w = this.offsetWidth; if (w !== this._w) { this._w = w; this._cfg?.height && this._render(); } });
    this._ro.observe(this);
    this._timer = setInterval(() => { if (!this._busy()) this._render(); }, MIN);
    window.addEventListener("ha-womo-sun-card", this._sync);
    window.addEventListener("pointermove", this._move);
    window.addEventListener("pointerup", this._up); window.addEventListener("pointercancel", this._up);
    this._subscribe(); this._render();
  }
  disconnectedCallback() {
    this._man = null; this._drag = false;       // beim nächsten Öffnen gilt wieder der Kompass
    clearInterval(this._timer); this._ro.disconnect(); this._unsub();
    window.removeEventListener("ha-womo-sun-card", this._sync);
    window.removeEventListener("pointermove", this._move);
    window.removeEventListener("pointerup", this._up); window.removeEventListener("pointercancel", this._up);
  }

  _subscribe() {
    if (this._sub || !this.isConnected || !this._hass?.connection || !this._cfg?.weather || this._cfg.view === "radar") return;
    if (!this._hass.states[this._cfg.weather]) return;
    const p = this._hass.connection.subscribeMessage((m) => {
      if (this._sub !== p) return;
      this._forecast = (m.forecast || []).map((f) => ({ t: Date.parse(f.datetime),
        c: f.cloud_coverage ?? CLOUD[f.condition] ?? null })).filter((f) => f.c != null);
      this._render();
    }, { type: "weather/subscribe_forecast", forecast_type: "hourly", entity_id: this._cfg.weather });
    this._sub = p;
    p.catch(() => {});       // Wetterdienst ohne Stundenvorhersage: Karte läuft ohne Wolken
  }
  _unsub() { this._sub?.then((u) => u()).catch(() => {}); this._sub = null; this._forecast = []; }

  _num(id) {
    const s = id && this._hass.states[id]?.state;
    return s == null || s === "" || !Number.isFinite(Number(s)) ? null : Number(s);
  }
  _update() {
    if (!this._hass || !this._cfg) return;
    const c = this._cfg;
    const sig = [this._hass.locale?.language, c.latitude, c.longitude, c.heading, c.elevation, c.azimuth, c.motor, c.weather]
      .map((id) => this._hass.states[id]?.state).join("|") + this._hass.themes?.darkMode;
    if (sig !== this._sig && !this._busy()) { this._sig = sig; this._render(); }
  }

  /* Sonnenlauf eines Tages im 1-Minuten-Raster */
  _course(start, end, lat, lon, door) {
    const key = [start, lat.toFixed(3), lon.toFixed(3), door].join();
    this._cache ??= new Map();
    if (this._cache.has(key)) return this._cache.get(key);
    const pts = [], win = []; let open = null;
    for (let t = start; t <= end; t += MIN) {
      const s = sunPos(t, lat, lon); if (s.el <= 0) { if (open) { win.push(open); open = null; } continue; }
      const hit = Math.cos((s.az - door) * RAD) > 0;
      pts.push({ t, ...s, hit });
      if (hit) { open ??= { a: t }; open.b = t; } else if (open) { win.push(open); open = null; }
    }
    if (open) win.push(open);
    const r = { pts, win: win.filter((w) => w.b - w.a >= 5 * MIN) };
    if (this._cache.size > 6) this._cache.clear();
    this._cache.set(key, r); return r;
  }
  _cloud(a, b) {
    const f = this._forecast.filter((x) => x.t + 60 * MIN > a && x.t < b);
    return f.length ? f.reduce((s, x) => s + x.c, 0) / f.length : null;
  }

  _render() {
    if (!this._hass || !this._cfg) return;
    const c = this._cfg, H = this._hass;
    EN = !(H.locale?.language || H.language || "de").startsWith("de");
    const loc = EN ? H.locale?.language || "en" : "de-DE";
    this.toggleAttribute("dark", !!H.themes?.darkMode);
    const lat = this._num(c.latitude), lon = this._num(c.longitude), headRaw = this._man ?? this._num(c.heading);
    const unset = ["latitude", "longitude", "heading"].filter((k) => !c[k]).map((k) => label(k));
    if (unset.length) {
      this._html(`<h2>${esc(c.title)}</h2><div class="empty">${L("Bitte im Karteneditor auswählen", "Please select in the card editor")}: ${unset.join(", ")}.</div>`); return;
    }
    const missing = [[lat, c.latitude], [lon, c.longitude], [headRaw, c.heading]].filter((x) => x[0] == null).map((x) => x[1]);
    if (missing.length) {
      this._html(`<h2>${esc(c.title)}</h2><div class="empty">${L("Kein Wert von", "No value from")} ${missing.map(esc).join(", ")}.${headRaw == null && lat != null && lon != null && c.view !== "data" && c.show_mode
        ? ` <button class="link" data-mode="man">${L("Manuell einstellen", "Set manually")}</button>` : ""}</div>`); return;
    }
    const head = mod(Math.round(headRaw), 360), door = mod(head + (c.door_side === "left" ? -90 : 90), 360);
    const tz = H.config?.time_zone || undefined;
    const hm = (t) => new Date(t).toLocaleTimeString(loc, { timeZone: tz, hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
    const now = Date.now(), today = dayStart(now, tz), next = dayStart(today + 36 * 60 * MIN, tz);
    const start = this._day ? next : today, end = this._day ? dayStart(next + 36 * 60 * MIN, tz) : next;
    const { pts, win } = this._course(start, end, lat, lon, door);
    if (!pts.length) { this._html(`<h2>${esc(c.title)}</h2><div class="empty">${L("Die Sonne geht an diesem Tag nicht auf.", "The sun does not rise on this day.")}</div>`); return; }
    const rise = pts[0].t, set = pts[pts.length - 1].t;
    this._t0 = rise; this._t1 = set;

    /* Angezeigter Zeitpunkt */
    const live = !this._day && this._pick == null;
    const mid = win.length ? (win[0].a + win[0].b) / 2 : (rise + set) / 2;
    const t = this._shown = this._pick ?? (this._day ? mid : now);
    let sun = sunPos(t, lat, lon);
    if (live && c.sun_source === "sensor") {
      const el = this._num(c.elevation), az = this._num(c.azimuth);
      if (el != null && az != null) sun = { el, az };
    }
    const up = sun.el > 0, hit = up && Math.cos((sun.az - door) * RAD) > 0;

    /* Kernaussage */
    const dur = (ms) => { const m = Math.max(1, Math.round(ms / MIN)); return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ""}`; };
    const span = win.map((w) => `${hm(w.a)}–${hm(w.b)}`).join(L(" und ", " and "));
    let msg, sub, ref = win[0];
    if (!win.length) { msg = this._day ? L("Morgen keine Sonne auf der Türseite", "No sun on the door side tomorrow") : L("Heute keine Sonne auf der Türseite", "No sun on the door side today"); sub = L("Die Tür liegt den ganzen Tag im Schatten.", "The door is in the shade all day."); }
    else if (this._day) { msg = `${L("Morgen Sonne auf der Türseite", "Sun on the door side tomorrow")}: ${span}`; sub = `${L("insgesamt", "total")} ${dur(win.reduce((s, w) => s + w.b - w.a, 0))}`; }
    else {
      const cur = win.find((w) => now >= w.a && now <= w.b), nx = win.find((w) => w.a > now);
      ref = cur || nx;
      if (cur) { msg = `${L("Sonne auf der Türseite bis", "Sun on the door side until")} ${hm(cur.b)}`; sub = `${L("seit", "since")} ${hm(cur.a)} · ${L(`noch ${dur(cur.b - now)}`, `${dur(cur.b - now)} left`)}`; }
      else if (nx) { msg = `${L("Sonne auf der Türseite ab", "Sun on the door side from")} ${hm(nx.a)}`; sub = `in ${dur(nx.a - now)} · ${L("bis", "until")} ${hm(nx.b)}`; }
      else { msg = L("Heute keine Sonne mehr auf der Türseite", "No more sun on the door side today"); sub = `${L("war", "was")} ${span}`; }
    }
    const cl = ref ? this._cloud(Math.max(ref.a, this._day ? 0 : now), ref.b) : null;
    if (cl != null) sub += ` · ${cloudWord(cl)}`;
    /* Öffnungssensoren melden "geöffnet" (on), wenn der Motor aus ist, alle anderen "on" = läuft */
    const mo = H.states[c.motor], mst = mo?.state;
    const offState = c.motor_off_state !== "auto" ? c.motor_off_state
      : ["opening", "door", "window", "garage_door"].includes(mo?.attributes?.device_class) ? "on" : "off";
    const running = mst === "on" || mst === "off" ? mst !== offState : null;
    if (running) sub += L(" · Motor läuft, gilt für die aktuelle Richtung", " · Engine running, valid for the current heading");

    const w = H.states[c.weather];
    const facts = [
      [L("Sonne", "Sun"), up ? `${Math.round(sun.el)}° ${L("hoch", "high")}, ${Math.round(sun.az)}° ${compass(sun.az)}` : L("unter dem Horizont", "below the horizon")],
      ["Front", `${head}° ${compass(head)}${this._man != null ? L(", manuell", ", manual") : ""}`],
      [L("Türseite", "Door side"), `${door}° ${compass(door)}${up ? (hit ? L(", in der Sonne", ", in the sun") : L(", im Schatten", ", in the shade")) : ""}`],
    ];
    if (w) facts.push([L("Wetter jetzt", "Weather now"), (WEATHER[w.state] ? L(...WEATHER[w.state]) : "–") + (w.attributes?.temperature != null
      ? `, ${Number(w.attributes.temperature).toLocaleString(loc, { maximumFractionDigits: 1 })} ${esc(w.attributes.temperature_unit || "°C")}` : "")]);
    if (running != null) facts.push([L("Motor", "Engine"), running ? L("läuft", "running") : L("aus", "off")]);
    facts.push([L("Tageslicht", "Daylight"), `${hm(rise)}–${hm(set)}`]);

    const radar = c.view !== "data", data = c.view !== "radar", slim = c.compact && !data;
    const at = `${live ? L("Jetzt", "Now") : this._day ? L("Morgen", "Tomorrow") : L("Heute", "Today")}, <b>${hm(t)}</b>`;
    const reset = this._pick != null ? `<button class="link">${L("Zurücksetzen", "Reset")}</button>` : "";
    const man = this._man != null, on = radar && c.show_mode;
    const title = c.title && c.show_title && !(slim && on) ? `<h2>${esc(c.title)}</h2>` : "";
    const mode = on ? `<div class="seg mode" role="group" aria-label="${L("Ausrichtung", "Heading")}"><button data-mode="auto" aria-pressed="${!man}">${L("Kompass", "Compass")}</button><button data-mode="man" aria-pressed="${man}">${L("Manuell", "Manual")}</button></div>` : "";
    const step = man && radar ? `<span class="step"><button data-step="-1" aria-label="${L("1° weniger", "1° less")}" title="${L("1° weniger", "1° less")}">−</button><input class="deg" type="number" inputmode="numeric" min="0" max="359" value="${head}" aria-label="${L("Front in Grad", "Front in degrees")}"><i>°</i><button data-step="1" aria-label="${L("1° mehr", "1° more")}" title="${L("1° mehr", "1° more")}">+</button></span>` : "";
    this._html(`
      ${title || mode || c.show_day ? `<div class="head${title && mode ? " two" : ""}">${title}${mode}${c.show_day ? `<div class="seg" role="group" aria-label="${L("Tag", "Day")}"><button data-day="0" aria-pressed="${!this._day}">${L("Heute", "Today")}</button><button data-day="1" aria-pressed="${!!this._day}">${L("Morgen", "Tomorrow")}</button></div>` : ""}</div>` : ""}
      <div class="body${radar && data ? " both" : radar ? " radar-only" : " data-only"}">
        ${radar ? `<div class="rw"><div class="rbox"><div class="radar"><div class="map">${this._tiles(lat, lon, head)}</div>${this._radar({ head, door, pts, win, sun, up, hit, t, live, hm })}</div></div>
          <div class="osm">${step ? step : data || !(c.show_time || this._pick != null || (this._day && !c.show_day)) ? "" : `<span class="at">${at}</span>`}<span class="cr">© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">${slim ? "OpenStreetMap" : L("OpenStreetMap-Mitwirkende", "OpenStreetMap contributors")}</a></span></div></div>` : ""}
        ${data ? `<div class="info">
          <div class="msg" role="status"><b>${msg}</b><span>${!c.show_time && this._pick != null ? at + reset : sub}</span></div>
          <div>${c.show_time ? `<div class="tlhead"><span>${at}</span>${reset}</div>` : ""}
            ${this._timeline({ pts, win, rise, set, t, up, hm })}
            <div class="legend"><span><i style="background:var(--accent)"></i>${L("Sonne auf Türseite", "Sun on door side")}</span><span><i style="background:var(--shade)"></i>${L("Türseite im Schatten", "Door side in shade")}</span>${this._forecast.some((f) => f.t + 60 * MIN > rise && f.t < set) ? `<span><i style="background:var(--path)"></i>${L("Bewölkung", "Clouds")}</span>` : ""}</div></div>
          <dl>${facts.map(([a, b]) => `<div><dt>${a}</dt><dd>${b}</dd></div>`).join("")}</dl>
        </div>` : ""}</div>`);
    /* ha-card baut seinen Inhalt erst in einem Microtask auf, vorher ist nichts messbar */
    if (c.height && c.view === "data" && !this._fitting) Promise.resolve(this.shadowRoot.querySelector("ha-card").updateComplete).then(() => this._fit());
  }

  /* Datenkarte mit fester Höhe: Zeitleiste so hoch zeichnen, dass die Karte gefüllt ist */
  _fit() {
    if (!this._cfg.height || this._cfg.view !== "data") return;
    const q = (x) => this.shadowRoot.querySelector(x), body = q(".body"), info = q(".info"), tl = q(".tl");
    if (!tl?.clientWidth && !tl?.getBoundingClientRect().width) return;
    const px = tl.getBoundingClientRect().width / 400;
    const want = Math.min(600, Math.max(36, this._chart + (body.clientHeight - info.offsetHeight) / px));
    if (Math.abs(want - this._chart) < 1) return;
    this._chart = want; this._fitting = true; this._render(); this._fitting = false;
  }

  /* Kacheln bleiben beim Neuzeichnen erhalten, solange sich ihr HTML nicht ändert. */
  _html(body) {
    const root = this.shadowRoot;
    const old = root.querySelector(".tiles");
    const tpl = document.createElement("template");
    tpl.innerHTML = `<style>${CSS}</style><ha-card class="${this._cfg.height ? "fix" : ""}${this._cfg.compact && this._cfg.view === "radar" ? " slim" : ""}"${this._cfg.height ? ` style="height:${this._cfg.height}px"` : ""}>${body}</ha-card>`;
    const neu = tpl.content.querySelector(".tiles");
    if (old && neu && old.dataset.key === neu.dataset.key) { old.style.transform = neu.style.transform; neu.replaceWith(old); }
    root.replaceChildren(tpl.content);
  }

  _tiles(lat, lon, head) {
    const rad = this._cfg.radius;
    const z = Math.max(1, Math.min(19, Math.round(Math.log2(156543.03 * Math.cos(lat * RAD) * 700 / (2 * rad)))));
    const n = 2 ** z, size = 40075016.7 * Math.cos(lat * RAD) / n;      // Kachelbreite in Metern
    const x = (lon + 180) / 360 * n, y = (1 - Math.asinh(Math.tan(lat * RAD)) / Math.PI) / 2 * n;
    const w = size / (2 * rad) * 100, reach = rad / size;
    let img = "";
    for (let i = Math.floor(x - reach); i <= Math.floor(x + reach); i++)
      for (let j = Math.floor(y - reach); j <= Math.floor(y + reach); j++) {
        if (j < 0 || j >= n) continue;
        const url = this._cfg.tile_url.replace("{z}", z).replace("{x}", mod(i, n)).replace("{y}", j);
        // OSM verlangt einen Referer, Home Assistant unterdrückt ihn sonst.
        img += `<img alt="" referrerpolicy="strict-origin-when-cross-origin" src="${esc(url)}" style="left:${(50 + (i - x) * w).toFixed(3)}%;top:${(50 + (j - y) * w).toFixed(3)}%;width:${(w * 1.003).toFixed(3)}%;height:${(w * 1.003).toFixed(3)}%">`;
      }
    return `<div class="tiles" data-key="${[z, x.toFixed(4), y.toFixed(4), rad]}" style="transform:rotate(${-head}deg)">${img}</div>`;
  }

  _radar({ head, door, pts, win, sun, up, hit, t, live, hm }) {
    const xy = (az, r) => { const a = (az - head) * RAD; return [Math.sin(a) * r, -Math.cos(a) * r]; };
    const P = (az, r) => xy(az, r).map(f1).join(" ");
    const rOf = (el) => R * (1 - Math.max(0, el) / 90);
    const rad = this._cfg.radius;
    const dist = (m) => (m >= 1000 ? `${(m / 1000).toLocaleString(L("de-DE", "en"), { maximumFractionDigits: 2 })} km` : `${Math.round(m)} m`);
    let s = "";
    /* Sektor, aus dem die Sonne auf die Türseite scheint */
    for (const w of win) {
      const seg = pts.filter((p, i) => p.t >= w.a && p.t <= w.b && (i % 5 === 0 || p.t === w.a || p.t === w.b));
      s += `<path d="M0 0L${seg.map((p) => P(p.az, R)).join("L")}Z" fill="var(--accent)" fill-opacity=".2"/>`;
    }
    /* Entfernungsringe */
    for (const q of [0.25, 0.5, 0.75, 1]) s += `<circle r="${R * q}" fill="none" stroke="var(--ink)" stroke-opacity="${q === 1 ? .5 : .28}" stroke-width="1"/>`;
    s += `<path d="M0 ${-R}V${R}M${-R} 0H${R}" stroke="var(--ink)" stroke-opacity=".16"/>`;
    for (const q of [0.5, 1]) s += `<text class="halo" x="${f1(-R * q * .707)}" y="${f1(R * q * .707 + (q === 1 ? -6 : 4))}" ${q === 1 ? 'dx="10"' : 'text-anchor="middle"'} font-size="10.5" fill="var(--ink)">${dist(rad * q)}</text>`;
    /* Himmelsrichtungen */
    let north = null;
    for (const [n, a] of [["N", 0], [L("O", "E"), 90], ["S", 180], ["W", 270]]) {
      if (a === 0 && this._man != null) { north = xy(0, R); continue; }
      if (this._cfg.compact && this._cfg.view === "radar") {
        const [x, y] = xy(a, R);
        s += `<circle cx="${f1(x)}" cy="${f1(y)}" r="10" fill="var(--surface)" stroke="var(--ink)" stroke-opacity=".5"/><text x="${f1(x)}" y="${f1(y + 4.3)}" text-anchor="middle" font-size="12" font-weight="650" fill="var(--ink)">${n}</text>`;
        continue;
      }
      const [x, y] = xy(a, R + 15), [x1, y1] = xy(a, R - 5), [x2, y2] = xy(a, R + 5);
      s += `<path d="M${f1(x1)} ${f1(y1)}L${f1(x2)} ${f1(y2)}" stroke="var(--ink)" stroke-width="2"/><text x="${f1(x)}" y="${f1(y + 5)}" text-anchor="middle" font-size="14" font-weight="650" fill="var(--ink)">${n}</text>`;
    }
    /* Sonnenbahn: Rand = Horizont, Mitte = Zenit */
    const line = (a) => a.filter((p, i) => i % 6 === 0 || i === a.length - 1).map((p) => P(p.az, rOf(p.el))).join("L");
    s += `<path d="M${line(pts)}" fill="none" stroke="var(--surface)" stroke-width="7" stroke-linecap="round"/><path d="M${line(pts)}" fill="none" stroke="var(--path)" stroke-width="3" stroke-linecap="round"/>`;
    for (const w of win) s += `<path d="M${line(pts.filter((p) => p.t >= w.a && p.t <= w.b))}" fill="none" stroke="var(--accent)" stroke-width="5" stroke-linecap="round"/>`;
    /* Uhrzeiten an Beginn und Ende des Türfensters */
    const [sx, sy] = xy(sun.az, rOf(sun.el));
    const marks = win.flatMap((w) => [w.a, w.b]);
    for (const m of marks) {
      const p = pts.reduce((a, b) => (Math.abs(b.t - m) < Math.abs(a.t - m) ? b : a));
      const [x, y] = xy(p.az, rOf(p.el)), [lx, ly] = xy(p.az, rOf(p.el) - 24);
      s += `<circle cx="${f1(x)}" cy="${f1(y)}" r="4" fill="var(--surface)" stroke="var(--accent)" stroke-width="2.5"/>`;
      if (!up || Math.hypot(sx - lx, sy - ly) > 34) s += `<text class="halo" x="${f1(lx)}" y="${f1(ly + 4)}" text-anchor="middle" font-size="11.5" font-weight="600" fill="var(--ink)">${hm(m)}</text>`;
    }
    /* Strahl zum Wohnmobil und Sonne */
    if (up) {
      const d = Math.hypot(sx, sy) || 1, ux = sx / d, uy = sy / d;
      const stop = Math.min(d, 1 / Math.max(Math.abs(ux) / 19, Math.abs(uy) / 40));
      const col = hit ? "var(--accent)" : "var(--path)";
      s += `<path d="M${f1(sx)} ${f1(sy)}L${f1(ux * stop)} ${f1(uy * stop)}" stroke="var(--surface)" stroke-width="5"/><path d="M${f1(sx)} ${f1(sy)}L${f1(ux * stop)} ${f1(uy * stop)}" stroke="${col}" stroke-width="2" stroke-dasharray="6 4"/>`;
    }
    /* Wohnmobil von oben, Front oben (vergrößert dargestellt) */
    const side = this._cfg.door_side === "left" ? -1 : 1, lit = hit ? "var(--accent)" : "var(--path)";
    s += `<g><rect x="-14" y="-35" width="28" height="70" rx="5" fill="var(--surface)" stroke="var(--ink)" stroke-width="2"/>
      <path d="M-10 -27Q0 -33 10 -27L9 -19H-9Z" fill="var(--ink)" fill-opacity=".75"/>
      <rect x="-7" y="-9" width="14" height="11" rx="2" fill="none" stroke="var(--ink)" stroke-opacity=".45"/>
      <rect x="-7" y="15" width="14" height="11" rx="2" fill="none" stroke="var(--ink)" stroke-opacity=".45"/>
      <path d="M${14 * side} -31V31" stroke="${lit}" stroke-width="5" stroke-linecap="round"/>
      <rect x="${side > 0 ? 11 : -17}" y="0" width="6" height="14" rx="1.5" fill="var(--surface)" stroke="var(--ink)" stroke-width="1.5"/></g>`;
    if (up) {
      s += `<g transform="translate(${f1(sx)} ${f1(sy)})"><circle r="12" fill="var(--surface)"/><g stroke="var(--accent)" stroke-width="2" stroke-linecap="round">${
        [0, 45, 90, 135, 180, 225, 270, 315].map((a) => `<path d="M0 -8.5V-11" transform="rotate(${a})"/>`).join("")}</g><circle r="6" fill="var(--accent)"/></g>`;
    }
    /* Manuell: N ist der Griff zum Drehen */
    if (north) {
      const [x, y] = north, t = Math.atan2(x, -y) / RAD;
      s += `<g class="north" tabindex="0" role="slider" aria-label="${L("Norden, zum Drehen ziehen", "North, drag to rotate")}" aria-valuemin="0" aria-valuemax="359" aria-valuenow="${head}" transform="translate(${f1(x)} ${f1(y)})"><circle r="26" fill="transparent"/><g transform="rotate(${f1(t)})" fill="none" stroke="var(--accent)" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="M-19 -3L-24 2L-18 6M19 -3L24 2L18 6"/></g><circle r="13" fill="var(--accent)" stroke="var(--surface)" stroke-width="2.5"/><text y="5" text-anchor="middle" font-size="14.5" font-weight="700" fill="var(--on-accent)">N</text></g>`;
    }
    const label = `Radar, ${dist(rad)}. Front ${head}° ${compass(head)}. ${up ? `${hm(t)}: ${hit ? L("Türseite in der Sonne", "door side in the sun") : L("Türseite im Schatten", "door side in the shade")}` : L("Sonne unter dem Horizont", "sun below the horizon")}.`;
    return `<svg viewBox="${this._cfg.compact && this._cfg.view === "radar" ? "-177 -177 354 354" : "-200 -200 400 400"}" role="img" aria-label="${label}">${s}</svg>`;
  }

  _timeline({ pts, win, rise, set, t, up, hm }) {
    const W = 400, B = this._chart, X = (m) => (m - rise) / (set - rise) * W;
    const top = Math.max(...pts.map((p) => p.el)), Y = (el) => B - el / top * (B - 18);
    const area = (a) => `M${f1(X(a[0].t))} ${B}L${a.filter((p, i) => i % 6 === 0 || i === a.length - 1).map((p) => `${f1(X(p.t))} ${f1(Y(p.el))}`).join("L")}L${f1(X(a[a.length - 1].t))} ${B}Z`;
    let s = `<path d="${area(pts)}" fill="var(--shade)"/>`;
    for (const w of win) s += `<path d="${area(pts.filter((p) => p.t >= w.a && p.t <= w.b))}" fill="var(--accent)"/>`;
    s += `<path d="M0 ${B}H${W}" stroke="var(--line)"/>`;
    /* Bewölkung je Stunde: Balkenhöhe = Anteil */
    const fc = this._forecast.filter((f) => f.t + 60 * MIN > rise && f.t < set);
    let base = B;
    if (fc.length) {
      base = B + 22;
      for (const f of fc) {
        const a = Math.max(0, X(f.t)) + 1, b = Math.min(W, X(f.t + 60 * MIN)) - 1, h = Math.max(1, f.c / 100 * 14);
        if (b > a) s += `<rect x="${f1(a)}" y="${B + 6}" width="${f1(b - a)}" height="14" fill="var(--track)"/><rect x="${f1(a)}" y="${f1(B + 20 - h)}" width="${f1(b - a)}" height="${f1(h)}" fill="var(--path)"><title>${Math.round(f.c)} % ${L("bewölkt", "clouds")}</title></rect>`;
      }
    }
    /* Stundenbeschriftung */
    const hours = (set - rise) / 3600000, step = hours > 13 ? 3 : 2;
    for (let m = Math.ceil(rise / 3600000) * 3600000; m < set; m += 3600000) {
      const h = parseInt(hm(m), 10), x = X(m);
      if (h % step === 0 && x > 22 && x < W - 22) s += `<text x="${f1(x)}" y="${base + 15}" text-anchor="middle" font-size="11.5" fill="var(--ink-2)">${L(`${h} Uhr`, `${h}:00`)}</text>`;
    }
    if (up && t >= rise && t <= set) {
      const x = f1(X(t)), y = f1(Y(pts[Math.min(pts.length - 1, Math.round((t - rise) / MIN))].el));
      s += `<path d="M${x} 6V${base}" stroke="var(--surface)" stroke-width="4"/><path d="M${x} 6V${base}" stroke="var(--ink)" stroke-width="1.5"/><circle cx="${x}" cy="${y}" r="5.5" fill="var(--accent)" stroke="var(--surface)" stroke-width="2"/>`;
    }
    const v = Math.min(set, Math.max(rise, t));
    return `<svg class="tl" viewBox="0 0 ${W} ${base + 20}" tabindex="0" role="slider" aria-label="${L("Uhrzeit", "Time")}" aria-valuemin="0" aria-valuemax="${Math.round((set - rise) / MIN)}" aria-valuenow="${Math.round((v - rise) / MIN)}" aria-valuetext="${hm(v)}">${s}</svg>`;
  }
}

/* ---------- Visueller Editor ---------- */
const LABELS = {
  position: ["Position und Ausrichtung", "Position and heading"], sun: ["Sonnenstand", "Sun position"],
  extra: ["Motor und Wetter (optional)", "Engine and weather (optional)"],
  show_title: ["Titel anzeigen", "Show title"], show_time: ["Uhrzeit anzeigen", "Show time"], compact: ["Kompakt", "Compact"], show_mode: ["„Kompass/Manuell“ anzeigen", "Show “Compass/Manual”"], show_day: ["„Heute/Morgen“ anzeigen", "Show “Today/Tomorrow”"], height: ["Höhe der Karte", "Card height"],
  title: ["Titel", "Title"], view: ["Ansicht", "View"], radius: ["Radius", "Radius"], latitude: ["Breitengrad (Latitude)", "Latitude"],
  longitude: ["Längengrad (Longitude)", "Longitude"], heading: ["Ausrichtung Front (Heading)", "Front heading"],
  door_side: ["Türseite", "Door side"], sun_source: ["Aktueller Sonnenstand", "Current sun position"],
  elevation: ["Sonnenhöhe (Elevation)", "Sun elevation"], azimuth: ["Sonnenrichtung (Azimut)", "Sun azimuth"],
  motor: ["Motorstatus", "Engine status"], motor_off_state: ["Motor ist aus bei", "Engine is off when"], weather: ["Wetter", "Weather"],
};
const HELP = {
  view: ["Für zwei getrennte Karten: einmal „Nur Radar“ und einmal „Nur Daten“ einfügen.", "For two separate cards, add one with “Radar only” and one with “Data only”."],
  show_mode: ["Ausrichtung im Radar vorübergehend von Hand einstellen.", "Temporarily set the heading by hand in the radar."],
  compact: ["Nur für „Nur Radar“: quadratische Karte mit größerem Kreis.", "For “Radar only”: square card with a larger circle."],
  show_day: ["Gekoppelte Karten wechseln trotzdem mit.", "Linked cards still switch along."],
  height: ["Leer = automatisch. Gleicher Wert in beiden Karten ergibt gleiche Höhe.", "Empty = automatic. Use the same value in both cards for equal height."],
  heading: ["Kompassrichtung der Front in Grad, 0 = Norden", "Compass direction of the front in degrees, 0 = north"],
  sun_source: ["Die Vorschau wird immer aus der GPS-Position berechnet.", "The preview is always calculated from the GPS position."],
  motor_off_state: ["Automatisch: Öffnungssensoren gelten bei „geöffnet“ als aus, alle anderen bei „aus“.",
    "Automatic: opening sensors count as off when open, all others when off."],
  weather: ["Für die Bewölkung wird eine stündliche Vorhersage benötigt.", "Clouds require an hourly forecast."],
};
const label = (k) => L(...LABELS[k]);
const ent = (domain) => ({ entity: { filter: [{ domain }] } });
const pickOne = (...o) => ({ select: { mode: "dropdown", options: o.map(([value, de, en]) => ({ value, label: L(de, en) })) } });
const group = (name, icon, schema, expanded = false) => ({ type: "expandable", name, title: label(name), icon, expanded, flatten: true, schema });
const schema = () => [
  { name: "view", selector: pickOne(["all", "Radar und Daten", "Radar and data"], ["radar", "Nur Radar", "Radar only"], ["data", "Nur Daten", "Data only"]) },
  { name: "title", selector: { text: {} } },
  { type: "grid", name: "", flatten: true, schema: [
    { name: "show_title", selector: { boolean: {} } },
    { name: "show_time", selector: { boolean: {} } },
    { name: "show_day", selector: { boolean: {} } },
    { name: "show_mode", selector: { boolean: {} } },
    { name: "compact", selector: { boolean: {} } },
  ] },
  { name: "height", selector: { number: { min: 200, max: 2000, step: 10, mode: "box", unit_of_measurement: "px" } } },
  { name: "radius", selector: { number: { min: 20, max: 5000, step: 10, mode: "box", unit_of_measurement: "m" } } },
  group("position", "mdi:crosshairs-gps", [
    { name: "latitude", required: true, selector: ent("sensor") },
    { name: "longitude", required: true, selector: ent("sensor") },
    { name: "heading", required: true, selector: ent("sensor") },
    { name: "door_side", selector: pickOne(["right", "rechts", "right"], ["left", "links", "left"]) },
  ], true),
  group("sun", "mdi:white-balance-sunny", [
    { name: "sun_source", selector: pickOne(["gps", "Aus GPS-Position berechnen", "Calculate from GPS position"], ["sensor", "Sonnensensoren verwenden", "Use sun sensors"]) },
    { name: "elevation", selector: ent("sensor") },
    { name: "azimuth", selector: ent("sensor") },
  ], true),
  group("extra", "mdi:engine", [
    { name: "motor", selector: ent("binary_sensor") },
    { name: "motor_off_state", selector: pickOne(["auto", "Automatisch", "Automatic"], ["on", "an / geöffnet", "on / open"], ["off", "aus / geschlossen", "off / closed"]) },
    { name: "weather", selector: ent("weather") },
  ], true),
];
class HaWomoSunCardEditor extends HTMLElement {
  setConfig(c) { this._config = c; this._draw(); }
  set hass(h) { this._hass = h; this._draw(); }
  _draw() {
    if (!this._hass || !this._config) return;
    EN = !(this._hass.locale?.language || this._hass.language || "de").startsWith("de");
    if (!this._form) {
      this._form = document.createElement("ha-form");
      this._form.schema = schema();
      this._form.computeLabel = (s) => (LABELS[s.name] ? label(s.name) : s.name);
      this._form.computeHelper = (s) => (HELP[s.name] ? L(...HELP[s.name]) : undefined);
      this._form.addEventListener("value-changed", (e) => {
        e.stopPropagation();
        const config = { ...e.detail.value };
        for (const k of Object.keys(config)) {
          // Leere Felder und unveränderte Vorgaben nicht ins YAML schreiben
          if ((config[k] === "" && k !== "title") || config[k] == null || (config[k] === DEFAULTS[k] && !(k in this._config))) delete config[k];
        }
        this.dispatchEvent(new CustomEvent("config-changed", { detail: { config }, bubbles: true, composed: true }));
      });
      this.appendChild(this._form);
    }
    const { tile_url, ...d } = DEFAULTS;
    this._form.hass = this._hass; this._form.data = { ...d, ...this._config };
  }
}

if (!customElements.get("ha-womo-sun-card")) {
  customElements.define("ha-womo-sun-card-editor", HaWomoSunCardEditor);
  customElements.define("ha-womo-sun-card", HaWomoSunCard);
  window.customCards = window.customCards || [];
  window.customCards.push({ type: "ha-womo-sun-card", name: "Sunny side of Womo", preview: true,
    documentationURL: "https://github.com/BreitiDE/ha-womo-sun-card",
    description: "Wann scheint die Sonne auf die Türseite des Wohnmobils? / When does the sun reach the door side of your motorhome?" });
  console.info(`ha-womo-sun-card ${VERSION}`);
}
