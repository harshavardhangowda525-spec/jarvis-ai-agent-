import Papa from "papaparse";
import { stages, schema, identity } from "./model";
export const fields = [
  "contact",
  "category",
  "phone",
  "whatsapp",
  "email",
  "website",
  "instagram",
  "google",
  "address",
  "source",
  "service",
  "priority",
  "last",
  "tags",
  "assigned",
  "notes",
  "history",
  "quotation",
  "requirements",
  "agreed",
  "deadline",
  "delivery",
  "progress",
  "maintenance",
  "period",
  "renewal",
  "feedback",
  "cost",
];
export const columns = ["name", "stage", "value", "due", ...fields];
const synonyms: Record<string, string> = {
  businessname: "name",
  company: "name",
  companyname: "name",
  business: "name",
  clientname: "name",
  owner: "contact",
  contactperson: "contact",
  contactname: "contact",
  mobile: "phone",
  mobilenumber: "phone",
  phonenumber: "phone",
  whatsappnumber: "whatsapp",
  emailaddress: "email",
  emailid: "email",
  status: "stage",
  currentstatus: "stage",
  leadstatus: "stage",
  followup: "due",
  nextfollowup: "due",
  nextfollowupdate: "due",
  nextfollowupdatetime: "due",
  leadsource: "source",
  estimatedprojectvalue: "value",
  projectvalue: "value",
  communicationhistory: "history",
  internalnotes: "notes",
  lastcontacted: "last",
  businesscategory: "category",
  servicerequirements: "service",
  googlebusinessprofileurl: "google",
  instagramurl: "instagram",
  websiteurl: "website",
};
const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");
export const suggest = (h: string) =>
  synonyms[norm(h)] || (columns.includes(norm(h)) ? norm(h) : "custom");
export function parseDate(v: string) {
  const s = v
    .replace(
      /^(\d{1,2})[\/-](\d{1,2})[\/-](\d{4})/,
      (_, d, m, y) => y + "-" + m.padStart(2, "0") + "-" + d.padStart(2, "0"),
    )
    .replace(" ", "T");
  if (
    !/^\d{4}-\d\d-\d\d/.test(s) ||
    new Date(s.slice(0, 10)).toISOString().slice(0, 10) !== s.slice(0, 10)
  )
    throw Error();
  return new Date(
    s.length === 10
      ? s + "T09:00:00+05:30"
      : /(Z|[+-]\d\d:?\d\d)$/.test(s)
        ? s
        : s + "+05:30",
  ).toISOString();
}
export function convert(
  rows: any[],
  map: Record<string, string>,
  existing: any[],
) {
  const seen = [...existing];
  return rows.map((row) => {
    const info: any = {},
      x: any = { info },
      extra = Object.create(null);
    for (const h of Object.keys(row)) {
      const k = map[h],
        v = String(row[h] ?? "").trim();
      if (!v) continue;
      try {
        if (k === "name") x.name = v;
        else if (k === "value") x.value = Number(v.replace(/[₹, ]/g, ""));
        else if (k === "stage") {
          x.stage = stages.findIndex((a) => norm(a) === norm(v));
          if (x.stage < 0) {
            // common status words from other CRMs / sheets; anything unknown becomes New Lead (kept in custom)
            const n = norm(v);
            const syn: [RegExp, number][] = [
              [/^(new|fresh|open|lead|notcontacted|nottouched|pending|todo)$/, 0],
              [/contacted|called|attempt|messaged|dm|whatsapp|emailed|reachedout|tried/, 1],
              [/notreach|noanswer|noresponse|unreachable|switchedoff|notpicking|busy|ringing|noreply/, 2],
              [/follow|callback|callagain|later|reminder|recontact/, 3],
              [/veryinterest|highlyinterest|hot/, 5],
              [/interest|warm|positive|keen/, 4],
              [/meeting|appointment|visit|scheduled/, 6],
              [/demo|presentation/, 7],
              [/quot|proposal|estimate|pricesent/, 8],
              [/negotiat|discuss|consider/, 9],
              [/won|client|converted|closed(won)?$|customer|paid|signed|onboard|active/, 10],
              [/notinterest|rejected|declined|cold|nointerest|dnd/, 11],
              [/lost|dead|closedlost|dropped|invalid|junk|spam|wrong/, 12],
            ];
            x.stage = syn.find(([re]) => re.test(n))?.[1] ?? 0;
            if (norm(stages[x.stage]) !== n) extra["Original status"] = v;
          }
        } else if (k === "due") x.due = parseDate(v);
        else if (["last", "delivery", "renewal", "deadline"].includes(k)) {
          parseDate(v);
          info[k] = v
            .split(/[ T]/)[0]
            .replace(
              /^(\d{1,2})[\/-](\d{1,2})[\/-](\d{4})/,
              (_, d, m, y) =>
                y + "-" + m.padStart(2, "0") + "-" + d.padStart(2, "0"),
            );
        } else if (fields.includes(k)) info[k] = v;
        else extra[h] = v;
      } catch {
        x.error = "Invalid " + h;
      }
    }
    // a phone the CRM can't read isn't a reason to lose the lead: keep it as written, in custom
    if (info.phone && !/^\d{7,15}$/.test(String(info.phone).replace(/\D/g, "").replace(/^(91|0)(?=\d{10}$)/, ""))) {
      extra["Phone (as written)"] = info.phone;
      delete info.phone;
    }
    if (Object.keys(extra).length) info.custom = extra;
    let p = schema.safeParse(x);
    if (!p.success && p.error.issues.some((i) => i.path.join(".") === "info.phone")) {
      extra["Phone (as written)"] = info.phone;
      delete info.phone;
      info.custom = extra;
      p = schema.safeParse(x);
    }
    if (!p.success)
      x.error = p.error.issues
        .map((i) => i.path.join(".") + " invalid")
        .join(", ");
    if (!x.error) {
      x.duplicate = seen.some((l) => identity(l, x));
      seen.push(x);
    }
    return x;
  });
}
export const csv = (data: any[]) =>
  Papa.unparse(data, { escapeFormulae: /^\s*[=+@\-\t\r]/ });
