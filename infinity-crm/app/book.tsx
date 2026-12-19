"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowUpDown,
  PanelRight,
  Pin,
  Pencil,
  ChevronLeft,
  ChevronRight,
  Search,
  SlidersHorizontal,
  Download,
  Plus,
  X,
  CalendarDays,
  Phone,
  Mail,
  Check,
  FileUp,
  Clock3,
  MessageCircle,
  House,SquareCheck,Notebook,
  Users,
  BriefcaseBusiness,
  Ellipsis,
  PinOff,
} from "lucide-react";
import { motion } from "framer-motion";
import {
  buildDirectory,
  matching,
  blank,
  norm,
  Entry,
  Note,
} from "../lib/directory";
import { display, day, money, phone, stages } from "../lib/model";
import { csv } from "../lib/csv";
import { download } from "./widgets";

const screens = ["Overview", "Leads", "Follow-ups", "Clients", "More"];
const navIcons = [House, Users, Clock3, BriefcaseBusiness, Ellipsis];
export function Dock({ page, go, more,quick }: any) {
  const [wide,W]=useState(false),[last,L]=useState(0)
  useEffect(()=>{const media=matchMedia("(min-width:861px)");const update=()=>W(media.matches);update();media.addEventListener("change",update);return()=>media.removeEventListener("change",update)},[])
  const desktop=wide&&quick
  const buttons=desktop?[Phone,SquareCheck,Plus,CalendarDays,Notebook]:navIcons
  const titles=desktop?["Log call","Follow-ups","Add lead","Schedule meeting","Add note"]:screens

  const index = desktop?last:screens.includes(page) ? screens.indexOf(page) : 4;
  const ref = useRef<HTMLDivElement>(null),
    start = useRef<number | null>(null);
  const [pos, set] = useState<number | null>(null);
  const at = (x: number) => {
    const b = ref.current!.getBoundingClientRect();
    return Math.min(4, Math.max(0, ((x - b.left) * 5) / b.width - 0.5));
  };
  const select = (i:number)=>{if(desktop){L(i);quick(i)}else if(i===4)more();else go(screens[i])};
  const stop = () => {
    start.current = null;
    set(null);
  };
  return (
    <div className="dock" role="navigation" aria-label="Quick navigation">
      <div
        ref={ref}
        onPointerDown={(e) => {
          if (e.button !== 0) return;
          start.current = e.clientX;
          e.currentTarget.setPointerCapture(e.pointerId);
          set(at(e.clientX));
        }}
        onPointerMove={(e) => {
          if (start.current !== null) set(at(e.clientX));
        }}
        onPointerUp={(e) => {
          if (start.current === null) return;
          const target = Math.round(at(e.clientX));
          stop();
          select(target);
        }}
        onPointerCancel={stop}
        onLostPointerCapture={stop}
      >
        <motion.span
          className="lens"
          initial={false}
          animate={{
            x: (pos ?? index) * 100 + "%",
            scaleX: pos === null ? 1 : 1.055,
            scaleY: pos === null ? 1 : 0.93,
          }}
          transition={
            pos === null
              ? { type: "spring", stiffness: 520, damping: 36, mass: 0.75 }
              : { duration: 0 }
          }
        />
        {buttons.map((Icon, i) => (
          <button
            key={i}
            aria-label={titles[i]} title={titles[i]} aria-current={!desktop&&index === i ? "page" : undefined}
            className={Math.round(pos ?? index) === i ? "chosen" : ""}
            onClick={(e) => {
              if (e.detail === 0) select(i);
            }}
          >
            <Icon />
            {!desktop&&<span>{i === 0 ? "Home" : screens[i]}</span>}
          </button>
        ))}
      </div>
    </div>
  );
}
const initials = (name: string) =>
  name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((n) => n[0])
    .join("")
    .toUpperCase();
const dateLabel = (v: string) => {
  const d = day(v),
    time = new Date(v).toLocaleTimeString("en-IN", {
      timeZone: "Asia/Kolkata",
      hour: "numeric",
      minute: "2-digit",
    });
  return d === day()
    ? "Today, " + time
    : d === day(Date.now() + 86400000)
      ? "Tomorrow, " + time
      : display(v);
};
function Avatar({ name }: { name: string }) {
  return (
    <span className={"monogram tint" + (name.charCodeAt(0) % 6)}>
      {initials(name)}
    </span>
  );
}
function Inspector({ row, close, open, taskFor, run, busy, write }: any) {
  const { lead: l, notes, pending, events }: Entry = row;
  const [tab, T] = useState("Notes"),
    [draft, D] = useState(""),
    [editing, A] = useState<Note>(),
    [adding, B] = useState(false);
  const input = useRef<HTMLTextAreaElement>(null);
  const f = pending[0],
    i = l.info;
  function compose(n?: Note) {
    D(n?.text || "");
    A(n);
    B(true);
    requestAnimationFrame(() => input.current?.focus());
  }
  async function save() {
    if (!draft.trim() || busy) return;
    const result = editing
      ? await run("notes/" + editing.id, {
          lead: l.id,
          version: editing.version,
          note: draft.trim(),
        })
      : await run("activities", {
          type: "Note",
          lead: l.id,
          note: draft.trim(),
        });
    if (result) {
      D("");
      A(undefined);
      B(false);
    }
  }
  const p = phone(i.whatsapp || i.phone);
  return (
    <section className="inspect sheet" aria-label="Lead details">
      <div className="who">
        <Avatar name={l.name} />
        <div>
          <h2>{l.name}</h2>
          <small>
            {[i.contact, row.location].filter(Boolean).join(" · ") ||
              stages[l.stage]}
          </small>
        </div>
        <button aria-label="Close details" onClick={close}>
          <X />
        </button>
      </div>
      {l.stage===10?<div className="clientInfo"><b>{i.service || "Client"}</b><span>{money(i.agreed??l.value)} agreed · {i.progress??0}% complete</span>{i.deadline&&<small>Payment due {i.deadline}</small>}</div>:<label className="quickstage">Stage<select disabled={busy||!write} value={l.stage} onChange={e=>run("leads/"+l.id,{stage:+e.target.value,updated_at:l.updated_at})}>{stages.map((v,n)=><option value={n} key={v}>{v}</option>)}</select></label>}
      <div className="quick">
        {i.phone && (
          <a href={"tel:" + i.phone}>
            <Phone />
            Call
          </a>
        )}
        {i.email && (
          <a href={"mailto:" + i.email}>
            <Mail />
            Email
          </a>
        )}
        {p && (
          <a
            aria-label="WhatsApp"
            target="_blank"
            rel="noreferrer"
            href={"https://wa.me/" + (p.length === 10 ? "91" : "") + p}
          >
            <MessageCircle />
          </a>
        )}
        <button onClick={() => open(l.id)}>
          <Pencil />
          {write ? "Edit" : "View"}
        </button>
      </div>
      <button
        className="duebar"
        disabled={!write}
        onClick={() => taskFor("followups", l.id, f?.id)}
      >
        <CalendarDays />
        {f ? "Next follow-up" : "Schedule follow-up"}{" "}
        <b>{f ? dateLabel(f.due) : ""}</b>
        <Pencil />
      </button>
      <div className="booktabs">
        {["Notes", "Details", "Activity"].map((t) => (
          <button aria-pressed={t === tab} key={t} onClick={() => T(t)}>
            {t}
          </button>
        ))}
      </div>
      <div className="reveal" key={tab}>
        {tab === "Notes" ? (
          <>
            {write && (
              <>
                {!adding && (
                  <button
                    className="primary phoneadd"
                    onClick={() => compose()}
                  >
                    <Plus />
                    Add note
                  </button>
                )}
                <div className={"composer " + (adding ? "show" : "")}>
                  <textarea
                    ref={input}
                    aria-label="Internal note"
                    placeholder="Add an internal note…"
                    maxLength={5000}
                    value={draft}
                    onChange={(e) => D(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) save();
                    }}
                  />
                  <div>
                    {(adding || draft) && (
                      <button
                        onClick={() => {
                          D("");
                          A(undefined);
                          B(false);
                        }}
                      >
                        Cancel
                      </button>
                    )}
                    <button
                      className="primary"
                      onClick={save}
                      disabled={busy || !draft.trim()}
                    >
                      {editing ? "Update note" : "Save note"}
                    </button>
                  </div>
                </div>
              </>
            )}
            {!notes.length && <p>No notes saved for this record.</p>}
            {notes.map((n) => (
              <div className="journal" key={n.id}>
                <div>
                  {n.pinned ? <Pin /> : <Clock3 />}
                  <span>
                    {n.pinned ? "Pinned" : n.label}
                    {n.at && " · " + display(n.at)}
                  </span>
                  {write && n.editable && (
                    <>
                      <button
                        disabled={busy}
                        aria-label={n.pinned ? "Unpin note" : "Pin note"}
                        onClick={() =>
                          run("notes/" + n.id, {
                            lead: l.id,
                            version: n.version,
                            pinned: !n.pinned,
                          })
                        }
                      >
                        {n.pinned ? <PinOff /> : <Pin />}
                      </button>
                      <button aria-label="Edit note" onClick={() => compose(n)}>
                        <Pencil />
                      </button>
                    </>
                  )}
                  {write && (n.id === "notes" || n.id === "history") && (
                    <button
                      aria-label="Edit lead notes"
                      onClick={() => open(l.id)}
                    >
                      <Pencil />
                    </button>
                  )}
                </div>
                <p>{n.text}</p>
              </div>
            ))}
          </>
        ) : tab === "Details" ? (
          <>
            {write && (
              <div className="tools">
                <button onClick={() => taskFor("meetings", l.id)}>
                  Meeting
                </button>
                <button onClick={() => taskFor("activities", l.id)}>
                  Log activity
                </button>
                {l.stage === 10 && (
                  <button onClick={() => taskFor("payments", l.id)}>
                    Payment
                  </button>
                )}
              </div>
            )}
            {Object.entries({
              Stage: stages[l.stage],
              Value: money(l.value),
              Score: row.points,
              ...i,
              ...i.custom,
            })
              .filter(
                ([k, v]) =>
                  v !== "" &&
                  v != null &&
                  typeof v !== "object" &&
                  !["custom", "normalized", "noteUpdatedAt"].includes(k),
              )
              .map(([k, v]) => (
                <div className="prop" key={k}>
                  <small>{k}</small>
                  {String(v)}
                </div>
              ))}
          </>
        ) : (
          <>
            {write && (
              <button onClick={() => taskFor("activities", l.id)}>
                <Plus />
                Log activity
              </button>
            )}
            {events.map((a) => (
              <div className="journal" key={a.id}>
                <small>
                  {a.info.type} · {display(a.created_at)}
                </small>
                <p>{a.info.note}</p>
              </div>
            ))}
            {!events.length && <p>No activity recorded yet.</p>}
          </>
        )}
      </div>
    </section>
  );
}
const options = (values: string[]) =>
  Array.from(
    new Map(
      values.filter(Boolean).map((v) => [norm(v), String(v).trim()]),
    ).values(),
  ).sort((a, b) => a.localeCompare(b));
export function Book({
  d,
  page,
  stage,
  tab,
  open,
  taskFor,
  run,
  busy,
  go,
}: any) {
  const client = page === "Clients",
    write = d.role !== "viewer";
  const all = useMemo(
    () => buildDirectory(d).filter((r) => !client || r.lead.stage === 10),
    [d, client],
  );
  const [f, F] = useState({
    ...blank,
    stage: stage < 0 ? "" : String(stage),
    view: tab === "Hot" ? "Hot" : blank.view,
  });
  const [index, I] = useState(0),
    [chosen, C] = useState(""),
    [panel, P] = useState(true),
    [mobile, M] = useState(false),
    [more, R] = useState(false),
    [selected, S] = useState<string[]>([]),
    [now, N] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => N(Date.now()), 30000);
    return () => clearInterval(timer);
  }, []);
  const list = useMemo(() => matching(all, f, now), [all, f, now]);
  const count = Math.max(1, Math.ceil(list.length / 8)),
    num = Math.min(index, count - 1),
    visible = list.slice(num * 8, num * 8 + 8);
  const row = visible.find((r) => r.lead.id === chosen) || visible[0];
  const opt = useMemo(
    () => ({
      category: options(all.map((r) => r.category)),
      source: options(all.map((r) => r.lead.info.source)),
      location: options(all.map((r) => r.location)),
    }),
    [all],
  );
  function update(k: keyof typeof blank, v: string) {
    F({ ...f, [k]: v });
    I(0);
    C("");
    S([]);
    M(false);
  }
  function reset() {
    F(blank);
    I(0);
    S([]);
    C("");
    R(false);
    M(false);
  }
  const criterion = (k: keyof typeof blank, title: string, vals: string[]) => (
    <select
      aria-label={title}
      className={f[k] ? "on" : ""}
      value={f[k]}
      onChange={(e) => update(k, e.target.value)}
    >
      <option value="">{title}</option>
      {vals.map((v, i) => (
        <option key={v} value={k === "stage" ? String(i) : v}>
          {v}
        </option>
      ))}
    </select>
  );
  const checked =
    visible.length > 0 && visible.every((r) => selected.includes(r.lead.id));
  const ids = visible.map((r) => r.lead.id);
  const active = Object.keys(blank).filter(
    (k) =>
      k !== "sort" &&
      k !== "view" &&
      k !== "query" &&
      f[k as keyof typeof blank],
  ).length;
  async function bulk(body: any) {
    if (await run("bulk", { ids: selected, ...body })) S([]);
  }
  function exportFile() {
    const items = list.map(({ lead: l, pending, notes }) => ({
      name: l.name,
      stage: stages[l.stage],
      value: l.value,
      ...l.info,
      custom: JSON.stringify(l.info.custom),
      due: pending[0]?.due,
      allNotes: notes.map((n) => n.text).join("\n"),
    }));
    const keys = [...new Set(items.flatMap((o) => Object.keys(o)))];
    download(
      page + ".csv",
      csv(
        items.map((o) => Object.fromEntries(keys.map((k) => [k, o[k] ?? ""]))),
      ),
    );
  }
  return (
    <>
      <div className="booktitle">
        <h1>{page}</h1>
        <b>{all.length.toLocaleString("en-IN")}</b>
        <div className="grow" />
        {d.role === "owner" && (
          <button className="glassBtn" onClick={() => go("Import CSV")}>
            <FileUp />
            Import CSV
          </button>
        )}
        {write && (
          <button className="primary" onClick={() => open()}>
            <Plus />
            Add lead
          </button>
        )}
      </div>
      <div className="booktabs views">
        {[
          client ? "All clients" : "All leads",
          "Due today",
          "Overdue",
          "High priority",
          ...(client ? [] : ["Uncontacted", "Hot"]),
        ].map((v, i) => (
          <button
            key={v}
            aria-pressed={f.view === (i ? v : blank.view)}
            onClick={() => update("view", i ? v : blank.view)}
          >
            {v}
          </button>
        ))}
      </div>
      <div
        className={
          "book " +
          (panel && row ? "splitbook " : "") +
          (mobile && row ? "focusbook" : "")
        }
      >
        <section className="sheet data">
          <div className="toolbar">
            <label>
              <Search />
              <input
                type="search"
                placeholder="Search leads or notes"
                value={f.query}
                onChange={(e) => update("query", e.target.value)}
              />
            </label>
            <button
              className="glassBtn"
              aria-expanded={more}
              onClick={() => R(!more)}
            >
              <SlidersHorizontal />
              Filters {active || ""}
            </button>
            <label className="sorter">
              <ArrowUpDown />
              <span>{f.sort === "Newest" ? "Sort" : f.sort}</span>
              <select
                aria-label="Sort"
                value={f.sort}
                onChange={(e) => update("sort", e.target.value)}
              >
                {[
                  "Newest",
                  "Next follow-up",
                  "Latest note",
                  "Name",
                  "Score",
                  "Value",
                ].map((v) => (
                  <option key={v}>{v}</option>
                ))}
              </select>
            </label>
            <button
              aria-label="Export CSV"
              title="Export CSV"
              className="glassBtn"
              disabled={!list.length}
              onClick={exportFile}
            >
              <Download />
            </button>
            <button
              className="glassBtn togglepanel"
              aria-label="Toggle details"
              onClick={() => P(!panel)}
            >
              <PanelRight />
            </button>
          </div>
          <div className="facets">
            {!client && criterion("stage", "Stage", stages)}
            {criterion("category", "Category", opt.category)}
            <input
              aria-label="Location"
              placeholder="Location"
              list="areas"
              value={f.location}
              onChange={(e) => update("location", e.target.value)}
            />
            <datalist id="areas">
              {opt.location.slice(0, 120).map((x) => (
                <option key={x}>{x}</option>
              ))}
            </datalist>
            {criterion("follow", "Follow-up", [
              "Due today",
              "Overdue",
              "Upcoming",
              "Tomorrow",
              "None",
            ])}
            {more && (
              <>
                {criterion("priority", "Priority", ["High", "Normal", "Low"])}
                {criterion("source", "Source", opt.source)}
                {criterion("notes", "Notes", ["With notes", "No notes"])}
                <input
                  aria-label="Tag"
                  placeholder="Tag"
                  value={f.tag}
                  onChange={(e) => update("tag", e.target.value)}
                />
              </>
            )}
            {(active > 0 || f.query || f.view !== blank.view) && (
              <button onClick={reset}>Clear all</button>
            )}
          </div>
          {write && selected.length > 0 && (
            <div className="tools">
              {selected.length} selected
              <select
                aria-label="Set stage"
                value=""
                onChange={(e) => bulk({ stage: +e.target.value })}
              >
                <option value="" disabled>
                  Set stage
                </option>
                {stages.map((s, i) => (
                  <option key={s} value={i}>
                    {s}
                  </option>
                ))}
              </select>
              {["tags", "assigned", "priority"].map((k) => (
                <button
                  key={k}
                  onClick={() => {
                    const v = prompt("Replace " + k);
                    if (v) bulk({ info: { [k]: v } });
                  }}
                >
                  Set {k}
                </button>
              ))}
              <button onClick={() => S([])}>Clear</button>
            </div>
          )}
          <div className="bookrow cols">
            <input
              aria-label="Select page"
              type="checkbox"
              disabled={!write}
              checked={checked}
              onChange={() =>
                S(
                  checked
                    ? selected.filter((id) => !ids.includes(id))
                    : [...new Set([...selected, ...ids])],
                )
              }
            />
            <span>Business</span>
            <span>Stage</span>
            <span>Latest note</span>
            <span>Next follow-up</span>
          </div>
          <div key={num} className="reveal">
            {visible.map((r) => {
              const l = r.lead,
                dt = r.pending[0]?.due;
              return (
                <div
                  className={
                    "bookrow " + (panel && row === r ? "highlight" : "")
                  }
                  key={l.id}
                >
                  <input
                    type="checkbox"
                    aria-label={"Select " + l.name}
                    checked={selected.includes(l.id)}
                    disabled={!write}
                    onChange={() =>
                      S(
                        selected.includes(l.id)
                          ? selected.filter((id) => id !== l.id)
                          : [...selected, l.id],
                      )
                    }
                  />
                  <button
                    onClick={() => {
                      C(l.id);
                      P(true);
                      M(true);
                    }}
                  >
                    <span className="business">
                      <Avatar name={l.name} />
                      <span>
                        <b title={l.name}>{l.name}</b>
                        <small>
                          {r.location ||
                            l.info.contact ||
                            r.category ||
                            l.info.phone}
                        </small>
                      </span>
                    </span>
                    <span className={"status st" + l.stage}>
                      {stages[l.stage]}
                    </span>
                    <span className="snippet" title={r.latest}>
                      {r.latest || "—"}
                    </span>
                    <span
                      className={dt && Date.parse(dt) < now ? "late" : "date"}
                    >
                      {dt ? dateLabel(dt) : "—"}
                    </span>
                  </button>
                </div>
              );
            })}
          </div>
          {!list.length && (
            <div className="nothing">
              <Search />
              <h3>No matching {page.toLowerCase()}</h3>
              <button onClick={reset}>Reset filters</button>
            </div>
          )}
          <div className="pager">
            <span aria-live="polite">
              {list.length ? num * 8 + 1 : 0}–{num * 8 + visible.length} of{" "}
              {list.length.toLocaleString("en-IN")}
            </span>
            <div className="grow" />
            <button
              aria-label="Previous page"
              disabled={!num}
              onClick={() => I(num - 1)}
            >
              <ChevronLeft />
            </button>
            {Array.from({ length: count }, (_, i) => i)
              .filter(
                (i) => i === 0 || i === count - 1 || Math.abs(i - num) <= 1,
              )
              .map((i, j, a) => (
                <span key={i}>
                  {j > 0 && i - a[j - 1] > 1 ? "…" : ""}
                  <button
                    className={i === num ? "active" : ""}
                    onClick={() => I(i)}
                  >
                    {i + 1}
                  </button>
                </span>
              ))}
            <button
              aria-label="Next page"
              disabled={num >= count - 1}
              onClick={() => I(num + 1)}
            >
              <ChevronRight />
            </button>
          </div>
        </section>
        {panel && row && (
          <Inspector
            key={row.lead.id}
            {...{ row, open, taskFor, run, busy, write }}
            close={() => {
              if (window.innerWidth > 1050) P(false);
              M(false);
            }}
          />
        )}
      </div>
    </>
  );
}
