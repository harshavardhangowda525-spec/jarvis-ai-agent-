/** Your daily schedule (IST). Weekdays Mon–Fri, weekend Sat–Sun. Pure (tested). */
export type Block = { at: string; end?: string; title: string; note?: string };

export const WEEKDAY: Block[] = [
  { at: "05:00", title: "Wake up and hydrate", note: "a glass of water before anything else" },
  { at: "05:15", end: "05:45", title: "Morning reading" },
  { at: "06:00", end: "06:15", title: "Morning manifestation" },
  { at: "06:15", end: "07:15", title: "NIOS study session", note: "60 minutes of focus" },
  { at: "07:15", end: "07:45", title: "Trading practice" },
  { at: "07:45", end: "08:45", title: "Gym and cardio" },
  { at: "09:15", end: "11:15", title: "Deep development work", note: "120 minutes of focus" },
  { at: "11:30", end: "12:30", title: "Research" },
  { at: "13:00", end: "14:30", title: "Cold calling and Instagram outreach" },
  { at: "14:30", end: "15:15", title: "Client meetings and proposals" },
  { at: "15:15", end: "16:00", title: "Content recording" },
  { at: "16:00", end: "17:00", title: "Video editing" },
  { at: "17:00", end: "17:45", title: "Client development and CRM" },
  { at: "18:00", end: "18:15", title: "Evening manifestation" },
  { at: "18:15", end: "19:15", title: "Assignments", note: "NIOS assignments and coursework" },
  { at: "19:30", end: "20:00", title: "Trading journal" },
  { at: "20:00", end: "20:30", title: "Evening reading", note: "The Psychology of Money" },
  { at: "20:30", end: "21:00", title: "Daily journaling" },
  { at: "21:15", end: "21:30", title: "Night manifestation" },
  { at: "21:30", title: "Sleep", note: "screens off" },
];

export const WEEKEND: Block[] = [
  { at: "05:00", title: "Wake up and hydrate" },
  { at: "05:15", end: "06:00", title: "Reading", note: "The Lean Startup" },
  { at: "06:00", end: "06:15", title: "Morning manifestation" },
  { at: "06:15", end: "07:15", title: "Gym and cardio", note: "mandatory, one hour" },
  { at: "07:30", end: "08:00", title: "Weekly reset", note: "clear the desk, tidy cables, reset the room" },
  { at: "08:00", end: "10:00", title: "Research and exploration" },
  { at: "10:15", end: "12:15", title: "Develop Kairo", note: "deep work on the app" },
  { at: "13:15", end: "14:15", title: "Assignments", note: "NIOS" },
  { at: "14:30", end: "15:30", title: "Content creation", note: "script and record reels" },
  { at: "15:30", end: "16:30", title: "Video editing" },
  { at: "16:45", end: "17:45", title: "App updates and exploring" },
  { at: "18:00", end: "18:15", title: "Evening manifestation" },
  { at: "18:30", end: "19:15", title: "Weekly analytics review", note: "wins, misses, next week's top priorities" },
  { at: "19:30", end: "20:15", title: "Reading", note: "The Psychology of Money" },
  { at: "20:30", end: "21:00", title: "Daily journaling" },
  { at: "21:15", end: "21:30", title: "Night manifestation" },
  { at: "21:30", title: "Sleep", note: "screens off" },
];

/** Extra reminders at an exact time. days: 0=Sun … 6=Sat (empty = every day). */
export const RECURRING: { at: string; title: string; days: number[] }[] = [
  { at: "05:58", title: "Manifestation", days: [] },
  { at: "19:55", title: "Evening reading", days: [] },
  { at: "06:10", title: "Study session", days: [1, 2, 3, 4, 5] },
  { at: "07:40", title: "Gym", days: [1, 2, 3, 4, 5] },
  { at: "16:55", title: "Client follow-ups", days: [1, 2, 3, 4, 5] },
  { at: "07:00", title: "Weekly body measurement", days: [0] },
];

/** Every N days from a start date (counted in IST days). */
export const EVERY_N: { at: string; title: string; every: number; from: string }[] = [
  { at: "07:30", title: "Replace your towel", every: 3, from: "2026-12-12" },
  { at: "20:45", title: "Replace your pillow cover", every: 3, from: "2026-12-12" },
];
/** Every N months on the same day of the month as the start date. */
export const EVERY_MONTHS: { at: string; title: string; months: number; from: string }[] = [
  { at: "05:05", title: "Replace your toothbrush", months: 6, from: "2026-12-12" },
];
const dayNo = (ymd: string) => Math.round(Date.parse(`${ymd}T00:00:00Z`) / 86_400_000);

export const JOURNAL = ["What did I accomplish today?", "What was my biggest win?", "What did I struggle with?", "What did I learn?", "How did I perform in my business?", "What can I improve tomorrow?", "What are tomorrow's top priorities?"];

export const LEAD_MIN = 3;
const min = (hhmm: string) => { const [h, m] = hhmm.split(":").map(Number); return h * 60 + m; };

/** IST wall clock for a moment. */
export function istParts(now: Date) {
  const p = new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Kolkata", weekday: "short", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false }).formatToParts(now);
  const g = (t: string) => p.find((x) => x.type === t)?.value ?? "";
  const dow = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(g("weekday"));
  return { date: `${g("year")}-${g("month")}-${g("day")}`, dow, minute: (Number(g("hour")) % 24) * 60 + Number(g("minute")) };
}

export type Due = { key: string; title: string; text: string; at: string; end?: string };

/** Reminders that are due now: a block LEAD_MIN minutes before it starts (or at its start), recurring ones at their time. */
export function dueNow(now: Date, windowMin = 6): Due[] {
  const { date, dow, minute } = istParts(now);
  const blocks = dow === 0 || dow === 6 ? WEEKEND : WEEKDAY;
  const out: Due[] = [];
  const inWin = (t: number) => minute >= t && minute < t + windowMin;
  for (const b of blocks) {
    const start = min(b.at);
    if (!inWin(Math.max(0, start - LEAD_MIN))) continue;
    const soon = minute < start ? `in ${start - minute} minute${start - minute === 1 ? "" : "s"}` : "now";
    let text = b.title === "Sleep" ? `Hey buddy, it's ${b.at} — time to sleep. Screens off.`
      : b.title === "Wake up and hydrate" ? `Good morning, buddy. Wake up and drink a glass of water before anything else.`
      : `Hey buddy, ${b.title}${b.note ? ` (${b.note})` : ""} starts ${soon}${b.end ? `, till ${b.end}` : ""}. Let's grind.`;
    if (b.title === "Daily journaling") text += ` Tonight's questions: ${JOURNAL.join(" ")}`;
    out.push({ key: `${date}|b|${b.at}`, title: b.title, text, at: b.at, end: b.end });
  }
  for (const r of RECURRING) {
    if (r.days.length && !r.days.includes(dow)) continue;
    if (!inWin(min(r.at))) continue;
    out.push({ key: `${date}|r|${r.at}|${r.title}`, title: r.title, text: `Reminder, buddy: ${r.title}.`, at: r.at });
  }
  for (const r of EVERY_N) {
    const d = dayNo(date) - dayNo(r.from);
    if (d < 0 || d % r.every !== 0 || !inWin(min(r.at))) continue;
    out.push({ key: `${date}|n|${r.at}|${r.title}`, title: r.title, text: `Reminder, buddy: ${r.title.toLowerCase()} today.`, at: r.at });
  }
  for (const r of EVERY_MONTHS) {
    const [y, m, d] = date.split("-").map(Number), [fy, fm, fd] = r.from.split("-").map(Number);
    const months = (y - fy) * 12 + (m - fm);
    if (d !== fd || months <= 0 || months % r.months !== 0 || !inWin(min(r.at))) continue;
    out.push({ key: `${date}|m|${r.at}|${r.title}`, title: r.title, text: `Reminder, buddy: ${r.title.toLowerCase()} today — it's been ${r.months} months.`, at: r.at });
  }
  return out;
}
