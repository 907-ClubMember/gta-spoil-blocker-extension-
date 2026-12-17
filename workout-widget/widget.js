// Today's workout from a weekly plan (index = weekday, 0 is Sunday). Each entry: name, focus, minutes, 5 moves.
const PLAN = [
  ["Rest day", "Recovery", 30, [["Easy walk", "30 min"], ["Hip mobility", "10 min"], ["Foam roll", "10 min"], ["Stretch", "10 min"], ["Sleep", "8 h"]]],
  ["Push day", "Chest, shoulders", 50, [["Bench press", "4×8"], ["Overhead press", "3×10"], ["Incline press", "3×10"], ["Lateral raise", "3×15"], ["Pushdown", "3×12"]]],
  ["Pull day", "Back and biceps", 50, [["Deadlift", "3×5"], ["Pull-ups", "4×8"], ["Barbell row", "3×10"], ["Face pull", "3×15"], ["Biceps curl", "3×12"]]],
  ["Leg day", "Quads and hams", 55, [["Back squat", "4×6"], ["Romanian DL", "3×10"], ["Walking lunge", "3×12"], ["Leg curl", "3×12"], ["Calf raise", "4×15"]]],
  ["Cardio", "Zone 2 and core", 45, [["Easy run", "30 min"], ["Plank", "3×45 s"], ["Dead bug", "3×12"], ["Side plank", "3×30 s"], ["Bird dog", "3×10"]]],
  ["Upper body", "Strength", 50, [["Incline bench", "4×8"], ["Chin-ups", "3×8"], ["Shoulder press", "3×10"], ["Cable row", "3×12"], ["Dips", "3×10"]]],
  ["Lower body", "Power and glutes", 50, [["Front squat", "4×6"], ["Hip thrust", "3×10"], ["Split squat", "3×10"], ["KB swing", "3×15"], ["Calf raise", "3×15"]]],
];

const FULL = { maxWidth: "infinity", maxHeight: "infinity" };
const system = ({ ground = { light: "#FFFFFF", dark: "#1F1F1F" }, well = { light: "#F4F4F4", dark: "#2C2C2C" }, ink = { light: "#1A1A1A", dark: "#EFEFEF" }, gray = { light: "#1A1A1AB3", dark: "#EFEFEFB3" }, accent = ink, muted = { light: "#1A1A1A9E", dark: "#EFEFEF8C" } } = {}) => {
  const t = (s, font, weight, o = {}) => Text(String(s), { font, weight, color: ink, lineLimit: 1, ...o }), pill = (label, color, { icon, font = 15, ...o }) => HStack({ spacing: 6, clip: "capsule", ...o }, icon ? Icon(icon, { font: 17, weight: "semibold", color }) : null, t(label, font, "semibold", { color, padding: { trailing: icon ? 4 : 0 } }));
  return { ground, well, ink, gray, accent, muted, t, second: (s, font = 15, o = {}) => t(s, font, "regular", { color: gray, ...o }),
    main: (label, action, args, o = {}) => Button({ action, args }, pill(label, ground, { height: 40, padding: { horizontal: 16 }, background: ink, ...o })),
    quiet: (label, action, args, o = {}) => Button({ action, args }, pill(label, ink, { height: 32, padding: { horizontal: 12 }, border: { color: { color: ink, opacity: 0.2 }, width: 1 }, ...o })),
    round: (icon, label, action, args, o = {}) => Button({ action, args }, Icon(icon, { label, font: 17, color: gray, width: 32, height: 32, ...o })),
    tile: (name, o = {}) => Icon(name, { font: 20, color: accent, width: 36, height: 36, background: well, cornerRadius: 12, ...o }),
    hero: (label, value, font = 34, o = {}) => VStack({ align: "leading", spacing: 2 }, t(label, 15, "regular", { color: gray }), t(value, font, "bold", { contentTransition: "numericText", accentable: true, ...o })),
    pair: (title, line, font = 15, o = {}) => VStack({ align: "leading", spacing: font > 13 ? 6 : 4, maxWidth: "infinity", frameAlign: "leading" }, t(title, font, "semibold", o), line ? t(line, font, "regular", { color: gray, ...o }) : null),
    chip: (value, font = 15, o = {}) => t(value, font, "bold", { color: ground, background: accent, cornerRadius: 10, height: 36, padding: { horizontal: 8 }, ...o }),
    box: (o, ...kids) => VStack({ align: "leading", spacing: 6, padding: 12, background: well, cornerRadius: 16, ...o }, kids),
    root: { containerBackground: { linear: [ground, ground] }, tint: accent, color: ink, lineGap: 3, padding: 4, ...FULL } }; };
const DAY = 86400000;
const dayAt = (year, month, day) => Date.UTC(year, month - 1, day) / DAY;
const FORMATS = new Map(), formatOf = (locale, options) => { const key = locale + JSON.stringify(options); if (!FORMATS.has(key)) FORMATS.set(key, new Intl.DateTimeFormat(locale, options)); return FORMATS.get(key); };
const dayOf = (when, zone) => {
  if (typeof when === "string" && /^\d{4}-\d{2}-\d{2}([T ][\d:.]+)?$/.test(when)) return dayAt(+when.slice(0, 4), +when.slice(5, 7), +when.slice(8, 10));
  if (typeof when === "number" && Math.abs(when) < 1e7) return when;
  const date = new Date(typeof when === "number" && when >= 1e9 && when < 4e9 ? when * 1000 : when ?? NaN), p = {};
  if (isNaN(date)) return NaN;
  for (const { type, value } of formatOf("en-US", { timeZone: zone, year: "numeric", month: "numeric", day: "numeric" }).formatToParts(date)) p[type] = +value;
  return dayAt(p.year, p.month, p.day);
};
const partsOf = day => { const d = new Date(day * DAY); return { year: d.getUTCFullYear(), month: d.getUTCMonth() + 1, n: d.getUTCDate(), weekday: d.getUTCDay() }; };
const sayDay = (day, locale, options = { weekday: "short", month: "short", day: "numeric" }) => formatOf(locale, { ...options, timeZone: "UTC" }).format(new Date(day * DAY));
const daysFrom = (first, n) => Array.from({ length: n }, (_, i) => first + i);
const weekOf = (day, firstWeekday = 0) => daysFrom(day - (partsOf(day).weekday - firstWeekday + 7) % 7, 7);
const midnights = (now, n = 3) => Array.from({ length: n }, (_, i) => { const d = new Date(now); return { at: new Date(d.getFullYear(), d.getMonth(), d.getDate() + i + 1).getTime() + 1000, state: {} }; });

const P = (light, dark) => ({ light, dark });
const ACCENT = P("#FEC394", "#FEC394"), GROUND = P("#121214", "#121214"), WELL = P("#232326", "#232326"), MUTED = P("#FFFFFF8C", "#FFFFFF8C");
const { t, second, main, box, root: base } = system({ ground: GROUND, well: WELL, ink: P("#FFFFFF", "#FFFFFF"), gray: P("#FFFFFFB3", "#FFFFFFB3"), accent: ACCENT, muted: MUTED });
const LEFT = { maxWidth: "infinity", frameAlign: "leading" };

const today = ctx => dayOf(ctx.now, ctx.timeZone);
const planOf = day => PLAN[partsOf(day).weekday];
const isDone = (ctx, day) => !!ctx.state.log[String(day)];
const week = ctx => weekOf(today(ctx), 1);

// The week strip: 7 tiles, today in the accent, a done day has a check.
const strip = (ctx, h) => HStack({ spacing: 6, maxWidth: "infinity" }, week(ctx).map(day => {
  const now = day === today(ctx), done = isDone(ctx, day), rest = partsOf(day).weekday === 0;
  const fg = now ? GROUND : done ? ACCENT : MUTED;
  return ZStack({ maxWidth: "infinity", height: h },
    RoundedRectangle({ radius: 10, fill: now ? ACCENT : WELL }),
    VStack({ spacing: 4 },
      t(sayDay(day, ctx.locale, { weekday: "narrow" }), 13, "semibold", { color: now ? GROUND : P("#FFFFFFB3", "#FFFFFFB3") }),
      Icon(done ? "check" : rest ? "moon" : "barbell", { font: 17, weight: "bold", color: fg, label: sayDay(day, ctx.locale, { weekday: "long" }) + ", " + planOf(day)[0] + (done ? ", done" : ", not done") })));
}));

const doneButton = (ctx, o = {}, plain = false) => isDone(ctx, today(ctx))
  ? Button({ action: "toggle" }, HStack({ spacing: 6, height: 36, padding: { horizontal: 16 }, background: WELL, clip: "capsule", ...o },
      Icon("check-circle", { font: 17, style: "fill", color: ACCENT }), t("Done", 15, "semibold", { padding: { trailing: 4 } })))
  : main("Mark done", "toggle", {}, { icon: plain ? undefined : "check", height: 36, ...o });

const moveRow = ([name, sets], h, font) => HStack({ spacing: 8, height: h, maxWidth: "infinity" },
  t(name, font, "semibold", LEFT), second(sets, font, { fixedSize: true, monospacedDigit: true }));

const moves = (ctx, h, font) => List({ id: "moves", spacing: 0 }, planOf(today(ctx))[3].map(m => moveRow(m, h, font)));

const heroBlock = (ctx, font) => {
  const [name, focus, min] = planOf(today(ctx));
  return VStack({ align: "leading", spacing: 2, ...LEFT },
    second("Today · " + min + " min", 15, { height: 18 }),
    t(name, font, "bold", { accentable: true, minScale: 0.7, height: 34, ...LEFT }),
    second(focus, 15, { height: 18 }));
};

const comingUp = ctx => {
  const wk = week(ctx), n = wk.filter(d => isDone(ctx, d)).length;
  return box({ spacing: 6, maxWidth: "infinity", margin: { horizontal: -4 } },
    t("This week · " + n + " of 7 done", 15, "semibold", { contentTransition: "numericText" }),
    daysFrom(today(ctx) + 1, 3).map(day => HStack({ spacing: 8, height: 24 },
      second(sayDay(day, ctx.locale, { weekday: "short" }), 15, { width: 48, frameAlign: "leading" }),
      t(planOf(day)[0], 15, "semibold", LEFT),
      second(planOf(day)[2] + " min", 15, { fixedSize: true, monospacedDigit: true }))));
};

widget = {
  layout: 2,
  initialState: { log: {} },
  refreshMinutes: 720,
  timeline(ctx) { return midnights(ctx.now); },
  actions: {
    toggle(ctx) {
      const key = String(dayOf(ctx.now, ctx.timeZone));
      if (ctx.state.log[key]) delete ctx.state.log[key]; else ctx.state.log[key] = ctx.now;
    },
  },
  render(ctx) {
    const f = ctx.family, room = ctx.height - 40, root = { ...base, align: "leading", spacing: 0 };
    const [name, , min] = planOf(today(ctx));
    const dots = Dots({ data: week(ctx).map(d => (isDone(ctx, d) ? 1 : 0)), columns: 7, gap: 0.5, color: ACCENT, empty: P("#FFFFFF33", "#FFFFFF33"), today: week(ctx).indexOf(today(ctx)), height: 12, maxWidth: "infinity" });
    if (f === "small") return VStack(root,
      second("Workout · " + sayDay(today(ctx), ctx.locale, { weekday: "short" }), 15),
      t(name, 20, "bold", { accentable: true, minScale: 0.85, ...LEFT, padding: { top: 2 } }),
      Spacer({ minLength: 4 }), dots, Spacer({ minLength: 8 }),
      doneButton(ctx, { maxWidth: "infinity", margin: { horizontal: -4, bottom: -4 } }, true));
    if (f === "medium") return HStack({ ...root, align: "top", spacing: 16 },
      VStack({ align: "leading", spacing: 0, width: 120, maxHeight: "infinity" },
        second("Today · " + min + " min", 15),
        t(name, 20, "bold", { accentable: true, minScale: 0.85, ...LEFT, padding: { top: 2 } }),
        Spacer({ minLength: 4 }), dots, Spacer({ minLength: 8 }),
        doneButton(ctx, { maxWidth: "infinity", margin: { leading: -4, bottom: -4 } }, true)),
      VStack({ spacing: 0, ...FULL }, moves(ctx, 32, 13)));
    const top = VStack({ spacing: 16, maxWidth: "infinity" }, strip(ctx, 52),
      HStack({ align: "bottom", spacing: 8, maxWidth: "infinity" }, heroBlock(ctx, 28), doneButton(ctx, { width: 132, margin: { trailing: -4 } }, true)));
    if (f === "extraWide") return HStack({ ...root, align: "top", spacing: 32 },
      VStack({ spacing: 16, ...FULL }, top, comingUp(ctx)),
      VStack({ spacing: 0, ...FULL }, moves(ctx, Math.floor(room / 5), 15)));
    if (f === "extraLarge") return VStack({ ...root, spacing: 16 }, top, comingUp(ctx), moves(ctx, Math.floor((room - 310) / 5), 15));
    return VStack({ ...root, spacing: 16 }, top, moves(ctx, Math.floor((room - 160) / 5), 15));
  },
  extraWide: ctx => widget.render(ctx),
  lockScreen: {
    circular: ctx => VStack({ spacing: 2 }, Icon(isDone(ctx, today(ctx)) ? "check" : "barbell", { font: 17, weight: "bold", label: isDone(ctx, today(ctx)) ? "Workout done" : "Workout" }),
      Text(planOf(today(ctx))[0].split(" ")[0], { font: 13, weight: "semibold", lineLimit: 1, minScale: 0.6 })),
    rectangular: ctx => VStack({ align: "leading", spacing: 0, maxWidth: "infinity", frameAlign: "leading" },
      Text("Workout", { font: 15, weight: "semibold", lineLimit: 1 }),
      Text(planOf(today(ctx))[0] + " · " + planOf(today(ctx))[2] + " min", { font: 15, lineLimit: 1, minScale: 0.6 }),
      Text(isDone(ctx, today(ctx)) ? "Done today" : planOf(today(ctx))[3][0][0] + " first", { font: 15, color: "secondary", lineLimit: 1, minScale: 0.6 })),
    inline: ctx => Text(planOf(today(ctx))[0] + " · " + planOf(today(ctx))[2] + " min"),
  },
  control: ctx => ({ title: isDone(ctx, today(ctx)) ? "Undo workout" : "Log workout", value: isDone(ctx, today(ctx)) ? "Done" : planOf(today(ctx))[0], icon: "barbell", action: "toggle" }),
};
