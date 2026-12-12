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
          if (x.stage < 0)
            x.stage =
              ({ new: 0, won: 10, client: 10, followup: 3 } as any)[norm(v)] ??
              -1;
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
    if (Object.keys(extra).length) info.custom = extra;
    const p = schema.safeParse(x);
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
