"use client";
import { useState, useEffect, useRef, useMemo } from "react";
import {
  LayoutDashboard,
  Users,
  Columns3,
  Clock3,
  BriefcaseBusiness,
  Wallet,
  ChartNoAxesCombined,
  FileUp,
  Settings,
  Search,
  Plus,
  LogOut,
  Download,
  Bell,
  Menu,
  X,
  Orbit,
  Phone,
  Mail,
  MessageCircle,
  CalendarPlus,
  Check,
  ArrowRight,
} from "lucide-react";
import {Ledger} from "./ledger";
import dynamic from 'next/dynamic'
import {ChevronDown} from 'lucide-react'
import {weighted} from '../lib/analytics'
const Analytics=dynamic(()=>import('./analytics'),{loading:()=> <div className="skeleton" role="status">Loading analytics…</div>})
import { Book, Dock } from "./book";
import { motion, MotionConfig } from "framer-motion";
import { createClient } from "@supabase/supabase-js";
import {

  Brand,

  Migration,
  Countdown,
  download,
} from "./widgets";
import {
  day,
  display,
  stamp,
  accounts,
  report,
  intelligence,
  score,
  total,
  money,
  phone,
  stages,
  signals,
  services,
} from "../lib/model";
import { fields, csv } from "../lib/csv";
const pages = [
  "Overview",
  "Leads",
  "Pipeline",
  "Follow-ups",
  "Clients",
  "Revenue",
  "Reports",
  "Import CSV",
  "Jarvis",
  "Settings",
];
const icons = [
  LayoutDashboard,
  Users,
  Columns3,
  Clock3,
  BriefcaseBusiness,
  Wallet,
  ChartNoAxesCombined,
  FileUp,
  Orbit,
  Settings,
];
const labels = [
  "Cold outreach",
  "Follow-up",
  "Meeting confirmation",
  "Quotation reminder",
  "Payment reminder",
];
const defaults = {
  targets: [100, 20, 20],
  goals: {revenue:1000000,clients:10,start:day()>"2027-01-31"?"2027-01-01":day(),deadline:"2027-01-31"},
  prob: [5, 10, 3, 20, 40, 60, 65, 70, 75, 85, 100, 0, 0],
  minutes: ["1440", "60", "15", "0"],
  payments: false,
  renewals: false,
  templates: [
    "Hi {name}, could we show you a quick website or automation idea for your business?",
    "Hi {name}, would you have five minutes to discuss the next step?",
    "Hi {name}, can you confirm our scheduled meeting?",
    "Hi {name}, did you have any questions about our quotation?",
    "Hi {name}, could you confirm the expected payment date?",
  ],
};
const fresh = () => ({ name: "", stage: 0, value: 0, info: {} });
const iso = (s: string) => new Date(s + ":00+05:30").toISOString();
const formLabels: any = {
  name: "Business name",
  value: "Estimated value (₹)",
  last: "Last contacted",
  google: "Google Business Profile",
  service: "Service requirements",
  assigned: "Assigned to",
  deadline: "Payment deadline",
  delivery: "Delivery deadline",
  maintenance: "Monthly maintenance (₹)",
  period: "Maintenance period",
  agreed: "Agreed value (₹)",
  progress: "Progress (%)",
  cost: "Project cost (₹)",
  renewal: "Renewal date",
};
export default function App() {
  const [lanes, expandLane] = useState<Record<number,number>>({});
  const [boardLimit, setBoardLimit] = useState(25);
  const [cfg, C] = useState<any>(),
    [d, D] = useState<any>(),
    [ready, R] = useState(false),
    [page, P] = useState("Overview"),
    [error, E] = useState(""),
    [toast, T] = useState(""),
    [busy, B] = useState(false),
    [menu, U] = useState(false),
    [pal, K] = useState(false),
    [term, Q] = useState(""),
    [stage, G] = useState(-1),
    [edit, A] = useState<any>(),
    [task, J] = useState<any>(),

    [s, S] = useState<any>(defaults),
    [install, I] = useState<any>(),
    [guide, Y] = useState(false),
    [secret, Z] = useState(""),
    [offline, O] = useState(false),
    [tab, F] = useState("All"),
    [tokenScopes, L] = useState(["leads:read"]);
  const [mode, setMode] = useState<"login" | "request" | "link" | "reset">("login");
  const [notice, setNotice] = useState("");
  const recoveryClient = useRef<any>(null);
  const auth = useRef<any>(null),
    recentWrites = useRef(new Set<string>()),
    pending = useRef(false),
    seeded = useRef(false),
    request = useRef(0);
  async function api(path: string, b?: any) {
    const token = (await auth.current?.auth.getSession())?.data?.session
      ?.access_token;
    const r = await fetch("/api/" + path, {
      method: b ? "POST" : "GET",
      headers: {
        "Content-Type": "application/json",
        ...(token ? { Authorization: "Bearer " + token } : {}),
      },
      body: b ? JSON.stringify(b) : undefined,
      cache: "no-store",
    });
    if (path.startsWith("documents/") && r.ok) return r.blob();
    const v = await r.json();
    if (!r.ok) {
      if (r.status === 401) {
        D(null);
        A(null);
        J(null);
        Z("");
      }
      throw Error(v.error);
    }
    return v;
  }
  function notify(t: string) {
    T(t);
    setTimeout(() => T(""), 3600);
  }
  const loadingState=useRef<Promise<any>|null>(null)
  async function sync(initial = false,force = false) {
    if (!force && loadingState.current) return;
    const work=api("state")
    loadingState.current=work
    const seq = ++request.current;
    try {
      const data = await work;
      if (seq !== request.current) return;
      D(data);
      O(false);
      if (!seeded.current) {
        S({ ...defaults, ...data.settings });
        seeded.current = true;
        const id = new URLSearchParams(location.search).get("lead");
        if (id) A(data.leads.find((l: any) => l.id === id));
      }
    } catch (e: any) {
      if (!initial || e.message !== "Sign in required") E(e.message);
    } finally {
      if(loadingState.current===work) loadingState.current=null;
      R(true);
    }
  }
  async function run(path: string, b: any) {
    if (pending.current) { notify("Save in progress. Try again in a moment."); return; }
    pending.current = true;
    B(true);
    E("");
    try {
      const partial = path === "bulk" || path === "leads" || path.startsWith("leads/");
      const r = await api(path, partial ? { ...b, returnChanges: true } : b);
      if (partial && r?.changes) {
        request.current++;
        const changes: Record<string, any[]> = r.changes;
        recentWrites.current = new Set((changes.audit || []).map(row => row.id));
        D((old: any) => {
          if (!old) return old;
          const next = { ...old };
          for (const [table, rows] of Object.entries(changes)) {
            const updates = new Map(rows.map(row => [row.id, row]));
            const existing = (old[table] || []).map((row: any) => {
              const replacement = updates.get(row.id);
              updates.delete(row.id);
              return replacement || row;
            });
            next[table] = [...Array.from(updates.values()), ...existing];
            if (table === "audit") next.audit = next.audit.slice(0, 100);
          }
          return next;
        });
      } else if (
        ((path === "activities" && b.type === "Note") ||
          path.startsWith("notes/")) &&
        r?.id
      ) {
        request.current++;
        D((old: any) =>
          old
            ? {
                ...old,
                activities: [
                  r,
                  ...old.activities.filter((a: any) => a.id !== r.id),
                ],
              }
            : old,
        );
      } else await sync(false,true);
      notify("Saved");
      return r;
    } catch (e: any) {
      E(e.message);
    } finally {
      B(false);
      pending.current = false;
    }
  }
  useEffect(() => {
    let stopped = false;
    api("config")
      .then((c) => {
        if (stopped) return;
        C(c);
        if (!c.local && c.url && c.key) {
          const fragment = new URLSearchParams(location.hash.slice(1));
          const recovery = fragment.get("type") === "recovery";
          const failed = fragment.has("error") || fragment.has("error_code");
          auth.current = createClient(c.url, c.key);
          if (recovery || failed) {
            auth.current.auth.getSession().then(({data, error}: any) => {
              if (stopped) return;
              history.replaceState(null, "", location.pathname);
              if (!failed && !error && data.session && fragment.has("access_token")
                  && data.session.access_token === fragment.get("access_token")) {
                setMode("reset");
              } else {
                E("This link is invalid or expired. Request a fresh reset email.");
                setMode("request");
              }
              R(true);
            });
            return;
          }
        }
        sync(true);
      })
      .catch((e) => {
        E(e.message);
        R(true);
      });
    if ("serviceWorker" in navigator)
      navigator.serviceWorker.register("/sw.js").catch(() => {});
    function key(e: KeyboardEvent) {
      if (e.key.toLowerCase() === "k" && (e.metaKey || e.ctrlKey)) {
        e.preventDefault();
        Q("");
        K(true);
      }
      if (e.key === "Escape") {
        K(false);
        A(null);
        J(null);
        U(false);
        Y(false);
      }
    }
    function prompt(e: any) {
      e.preventDefault();
      I(e);
    }
    function online() {
      sync();
    }
    function off() {
      O(true);
    }
    window.addEventListener("keydown", key);
    window.addEventListener("beforeinstallprompt", prompt);
    window.addEventListener("online", online);
    window.addEventListener("offline", off);
    return () => {
      stopped = true;
      window.removeEventListener("keydown", key);
      window.removeEventListener("beforeinstallprompt", prompt);
      window.removeEventListener("online", online);
      window.removeEventListener("offline", off);
    };
  }, []);
  useEffect(() => {
    if (!d?.actor) return;
    let refresh: ReturnType<typeof setTimeout>;
    const interval = setInterval(() => {
      if (!pending.current && navigator.onLine && !document.hidden) sync();
    }, 60000);
    const client = auth.current,
      channel = client
        ?.channel("workspace")
        .on(
          "postgres_changes",
          {
            event: "INSERT",
            schema: "public",
            table: "audit_logs",
            filter: "org=eq." + d.org,
          },
          (event: any) => {
            if (recentWrites.current.has(event.new?.id)) return;
            if (event.new?.info?.actor === d.actor && pending.current) return;
            clearTimeout(refresh);
            refresh = setTimeout(() => sync(false,true), 350);
          },
        )
        .subscribe();
    return () => {
      clearInterval(interval);
      clearTimeout(refresh);
      if (channel) client.removeChannel(channel);
    };
  }, [d?.actor]);
  async function login(e: any) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    E("");
    setNotice("");
    B(true);
    try {
      const email = String(f.get("email") || "").trim().toLowerCase();
      const password = String(f.get("password") || "");
      if (!cfg) throw Error("Unable to load sign-in settings. Reload this page.");
      if (cfg.local) await api("login", { password });
      else {
        const client = recoveryClient.current?.auth || auth.current.auth;
        if (mode === "link") {
          const invalid = "Copy the original Reset Password link from a new Infinity CRM email.";
          let link: URL;
          try { link = new URL(String(f.get("recoveryLink") || "").trim()); }
          catch { throw Error(invalid); }
          if (link.origin !== new URL(cfg.url).origin || link.protocol !== "https:" ||
              link.username || link.password || link.pathname !== "/auth/v1/verify" ||
              link.searchParams.get("type") !== "recovery") throw Error(invalid);
          const hash = link.searchParams.get("token") || link.searchParams.get("token_hash");
          if (!hash || hash.length > 1024) throw Error(invalid);
          e.currentTarget.reset();
          const isolated = createClient(cfg.url, cfg.key, {auth: {
            storageKey: "infinity-recovery", persistSession: false,
            detectSessionInUrl: false, autoRefreshToken: false
          }});
          const {data,error} = await isolated.auth.verifyOtp({type:"recovery", token_hash:hash});
          if (error || !data.session) throw Error("That reset link is invalid or expired. Request another and copy it without opening it.");
          recoveryClient.current = isolated;
          setMode("reset");
          return;
        }
        if (mode === "request") {
          const {error} = await client.resetPasswordForEmail(email, {
            redirectTo: "https://infinity-crm-seven.vercel.app/",
          });
          if (error) throw error;
          setNotice("If this address has an account, check your inbox and spam folder. Copy the reset link without opening it, then choose Use email link here.");
          return;
        }
        if (mode === "reset") {
          if (password !== f.get("confirm")) throw Error("Passwords do not match.");
          const {error} = await client.updateUser({password});
          if (error) throw error;
          await client.signOut({scope:"local"});
          recoveryClient.current = null;
          setMode("login");
          setNotice("Password updated. Sign in with your new password.");
          return;
        }
        const { error } = await client.signInWithPassword({email, password});
        if (error?.code === "invalid_credentials")
          throw Error("Email or password not recognized. Check the CRM email or use Forgot password.");
        if (error) throw error;
      }
      await sync();
    } catch (err: any) {
      E(err.message);
    } finally {
      B(false);
    }
  }
  const board=useMemo(()=>{const cols=stages.map(()=>[] as any[]);if(page==="Pipeline")d?.leads.forEach((l:any)=>cols[l.stage].push(l));return cols},[page,d?.leads])
  useEffect(()=>{
    if(!(edit||task||pal||guide||menu))return
    const prior=document.activeElement as HTMLElement
    const box=document.querySelector<HTMLElement>(".modal,aside.show")
    if(!box)return
    const nodes=()=>Array.from(box.querySelectorAll<HTMLElement>("button:not(:disabled),input:not(:disabled),textarea:not(:disabled),select:not(:disabled),a[href],summary")).filter(el=>el.getClientRects().length)
    if(!box.contains(document.activeElement))nodes()[0]?.focus()
    function trap(e:KeyboardEvent){
      if(e.key!=="Tab")return
      const items=nodes(),first=items[0],last=items.at(-1)
      if(e.shiftKey&&document.activeElement===first){e.preventDefault();last?.focus()}
      if(!e.shiftKey&&document.activeElement===last){e.preventDefault();first?.focus()}
    }
    document.addEventListener("keydown",trap)
    return()=>{document.removeEventListener("keydown",trap);prior?.focus()}
  },[!!edit,!!task,pal,guide,menu])
  const byId = useMemo(
    () => new Map<string, any>(d?.leads.map((l: any) => [l.id, l]) || []),
    [d],
  );
  const clients = useMemo(() => (d ? accounts(d) : []), [d]);
  const due = useMemo(
    () =>
      d
        ? d.followups
            .filter((f: any) => !f.completed)
            .sort((a: any, b: any) => Date.parse(a.due) - Date.parse(b.due))
        : [],
    [d],
  );
  const reportData = useMemo(
    () => (d && page === "Reports" ? intelligence(d) : null),
    [page, d],
  );
  if (!ready)
    return (
      <div className="loading skeleton" role="status">
        <Brand />
      </div>
    );
  if (!d)
    return (
      <main className="login">
        <div className="sculpture" aria-hidden="true" />
        <form className="card" onSubmit={login} key={mode}>
          <Brand />
          <h2>{mode === "link" ? "Verify reset link" : mode === "reset" ? "Choose a new password" : mode === "request" ? "Reset your password" : "Sign in to your workspace"}</h2>
          <p>{mode === "link" ? "Right-click or long-press Reset Password in your latest email. Copy the link without opening it and paste it here. Never share this link." : mode === "request" ? "Enter the email you use for Infinity CRM." : mode === "reset" ? "Use at least 12 characters." : "Infinity Web & Apps · " + (cfg?.local ? "Local workspace" : "Private access")}</p>
          {mode === "link" && <input type="password" name="recoveryLink" required maxLength={4096} autoComplete="off" placeholder="Paste reset link" aria-label="Paste reset link" />}
          {!cfg?.local && mode !== "reset" && mode !== "link" && (
            <input name="email" type="email" placeholder="Email" aria-label="Email" autoComplete="username" autoCapitalize="none" required />
          )}
          {mode !== "request" && mode !== "link" && <input
            type="password"
            name="password"
            placeholder={mode === "reset" ? "New password" : "Password"}
            aria-label={mode === "reset" ? "New password" : "Password"}
            minLength={mode === "reset" ? 12 : undefined}
            autoComplete={mode === "reset" ? "new-password" : "current-password"}
            required
          />}
          {mode === "reset" && <input type="password" name="confirm" placeholder="Confirm password" aria-label="Confirm password" autoComplete="new-password" required />}
          <button className="primary" disabled={busy || !cfg}>
            {mode === "link" ? "Verify link" : mode === "reset" ? "Save password" : mode === "request" ? "Send reset link" : "Sign in"} <ArrowRight />
          </button>
          {mode === "request" && <button type="button" disabled={busy} style={{width:"100%", marginTop:12, color:"#eeeeee"}} onClick={() => {
            E(""); setNotice(""); setMode("link");
          }}>Use email link here</button>}
          {cfg && !cfg.local && <button type="button" disabled={busy} style={{width:"100%",marginTop:12,color:"#eeeeee"}} onClick={async () => {
            if(mode === "reset") await (recoveryClient.current || auth.current).auth.signOut({scope:"local"});
            recoveryClient.current = null;
            E(""); setNotice(""); setMode(mode === "login" ? "request" : "login");
          }}>{mode === "login" ? "Forgot password?" : "Back to sign in"}</button>}
          {notice && <p role="status">{notice}</p>}
          <p role="alert">{error}</p>
        </form>
      </main>
    );
  const owner = d.role === "owner",
    leads: any[] = d.leads,
    find = (id: string) => byId.get(id);
  function go(p: string, n = -1) {
    expandLane({});
    setBoardLimit(25);
    P(p);
    G(n);
    U(false);
    K(false);
    Q("");

    F("All");
    Z("");
    window.scrollTo(0, 0);
  }
  function open(id?: string) {
    K(false);
    A(id ? find(id) : fresh());
  }
  function taskFor(type: string, lead = "", id = "",kind="Call") {
    K(false);
    A(null);
    J({
      type,
      lead,
      id,
      note: "",
      due: stamp(Date.now() + 3600000),
      kind,
    });
  }
  const nav = pages.map((p, i) => {
    const Icon = icons[i];
    return !owner && [7, 8].includes(i) ? null : (
      <button
        key={p}
        onClick={() => go(p)}
        className={page === p ? "active" : ""}
      >
        <Icon />
        {i===0?"Analytics":p}
      </button>
    );
  });
  const actions = (l: any) => (
    <div className="actions" onClick={(e) => e.stopPropagation()}>
      {l.info.phone && (
        <a title="Call" href={"tel:" + l.info.phone}>
          <Phone />
        </a>
      )}
      {(l.info.whatsapp || l.info.phone) && (
        <a
          title="WhatsApp"
          href={
            "https://wa.me/" +
            (phone(l.info.whatsapp || l.info.phone).length === 10 ? "91" : "") +
            phone(l.info.whatsapp || l.info.phone)
          }
          target="_blank"
          rel="noreferrer"
        >
          <MessageCircle />
        </a>
      )}
      {l.info.email && (
        <a title="Email" href={"mailto:" + l.info.email}>
          <Mail />
        </a>
      )}
      <button
        type="button"
        title="Schedule meeting"
        onClick={() => taskFor("meetings", l.id)}
      >
        <CalendarPlus />
      </button>
    </div>
  );
  const item = (l: any) => (
    <div key={l.id} className="record">
      <button onClick={() => open(l.id)} className="name">
        {l.name}
        <small>{l.info.contact || l.info.category || l.info.phone}</small>
      </button>
      <span className="chip">{stages[l.stage]}</span>
      <span>
        {score(l).n} · {score(l).label}
      </span>
      <b>{money(l.value)}</b>
      {actions(l)}
    </div>
  );
  const commands: any = {
    "Add new lead": () => open(),
    "Schedule follow-up": () => taskFor("followups"),
    "Record payment": () => taskFor("payments"),
    "View hot leads": () => {
      go("Leads");
      F("Hot");
    },
    "Today's business report": () => go("Reports"),
  };
  const modal = (children: any, close: () => void) => (
    <div
      className="shade"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) close();
      }}
    >
      <motion.div
        initial={{ opacity: 0, y: 15 }}
        animate={{ opacity: 1, y: 0 }}
        className="modal card"
        role="dialog"
        aria-modal aria-label={edit?.name || (edit?"Add lead":task?"Record activity":pal?"Command palette":"Install app")}
      >
        <button className="close" aria-label="Close" onClick={close}>
          <X />
        </button>
        {children}
      </motion.div>
    </div>
  );
  const saveEdit = async (e: any) => {
    e.preventDefault();
    if (
      await run("leads" + (edit.id ? "/" + edit.id : ""), {
        ...edit,
        due: edit.due ? iso(edit.due) : undefined,
      })
    )
      A(null);
  };
  const info = (k: string, v: any) =>
    A({ ...edit, info: { ...edit.info, [k]: v } });
  const change = (k: string, v: any) => J({ ...task, [k]: v });
  const input = (k: string) => {
    const top = ["name", "value", "due"].includes(k),
      attrs = {
        value:
          (top ? edit[k] : edit.info[k]) ?? (k === "agreed" ? edit.value : ""),
        onChange: (e: any) =>
          top ? A({ ...edit, [k]: e.target.value }) : info(k, e.target.value),
      };
    return (
      <label key={k}>
        {formLabels[k] || k}
        {k === "priority" ? (
          <select {...attrs}>
            {["", "High", "Normal", "Low"].map((v) => (
              <option key={v}>{v}</option>
            ))}
          </select>
        ) : [
            "notes",
            "history",
            "requirements",
            "feedback",
            "quotation",
          ].includes(k) ? (
          <textarea {...attrs} />
        ) : (
          <input
            {...attrs}
            required={k === "name"}
            list={k === "service" ? "services" : undefined}
            type={
              k === "due"
                ? "datetime-local"
                : ["deadline", "last", "renewal", "delivery"].includes(k)
                  ? "date"
                  : [
                        "value",
                        "progress",
                        "cost",
                        "agreed",
                        "maintenance",
                        "adjustment",
                      ].includes(k)
                    ? "number"
                    : k === "email"
                      ? "email"
                      : "text"
            }
            step={k === "due" ? 60 : "any"}
          />
        )}
      </label>
    );
  };
  const paymentList = clients.filter((l: any) => l.balance > 0);

  const filteredDue =
    page === "Follow-ups"
      ? due.filter(
          (f: any) =>
            tab === "All" ||
            (tab === "Calls" && /call/i.test(f.info.note)) ||
            (tab === "Today" && day(f.due) === day()) ||
            (tab === "Upcoming" && +new Date(f.due) > Date.now()) ||
            (tab === "Overdue" && +new Date(f.due) < Date.now()) ||
            (tab === "High priority" &&
              (score(find(f.lead)).n >= 90 ||
                find(f.lead).info.priority === "High")),
        )
      : [];
  const next = due.find((f: any) => +new Date(f.due) > Date.now());

  async function enablePush() {
    try {
      if (
        !cfg.vapid ||
        !("PushManager" in window) ||
        (await Notification.requestPermission()) !== "granted"
      )
        throw Error("Web Push unavailable or permission denied");
      const sw = await navigator.serviceWorker.ready,
        sub = await sw.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: cfg.vapid,
        });
      await run("push", sub.toJSON());
    } catch (e: any) {
      E(e.message);
    }
  }
  return (
    <MotionConfig reducedMotion="user">
      <div className="shell">
        {menu && <div className="scrim" onClick={() => U(false)} />}
        <aside inert={!menu} aria-label="All applications" className={menu ? "show" : ""}><button className="close" aria-label="Close menu" onClick={()=>U(false)}><X/></button>
          <Brand />
          <div className="workspace">
            <BriefcaseBusiness size={16} /> Infinity Web &amp; Apps
          </div>
          <small>WORKSPACE</small>
          {nav.slice(0, 7)}
          <small>TOOLS</small>
          {nav.slice(7)}
          <div className="grow" />
          <button onClick={() => (install ? install.prompt() : Y(true))}>
            <Download />
            Install app
          </button>
          <button
            onClick={async () => {
              if ("serviceWorker" in navigator) {
                const sw = await navigator.serviceWorker.getRegistration();
                const subscription = await sw?.pushManager?.getSubscription();
                await subscription?.unsubscribe();
              }
              if (cfg.local) await api("logout", {});
              else await auth.current.auth.signOut();
              location.replace("/");
            }}
          >
            <LogOut />
            Sign out
          </button>
          <button className="person" onClick={() => go("Settings")}>
            <span className="avatar">HG</span>
            <span>
              Harshavardhan<small>{owner ? "Founder" : d.role}</small>
            </span>
          </button>
        </aside>
        <main>
          <header>
            <button className="brandButton" aria-label="Analytics home" onClick={()=>go("Overview")}><Brand/></button>
            <nav>{[0,1,2,4].map(i=><button key={i} aria-current={page===pages[i]?"page":undefined} onClick={()=>go(pages[i])}>{i===0?"Analytics":pages[i]}{page===pages[i]&&<motion.i layoutId="navmark" transition={{type:"spring",stiffness:480,damping:34}}/>}</button>)}
            <button onClick={()=>U(true)} aria-expanded={menu}>More <ChevronDown/></button></nav>
            <div className="utilities"><button aria-label="Search workspace" title="Search workspace (Ctrl K)" onClick={()=>{K(true);Q("")}}><Search/></button>
            <button aria-label="Notifications" title="Follow-ups" onClick={()=>go("Follow-ups")}><Bell/></button>
            <button className="avatar" title="Settings" onClick={()=>go("Settings")}>HG</button>
            <button className="mobile" aria-label="Menu" onClick={()=>U(true)}><Menu/></button></div>
          </header>
          {offline && (
            <p>
              Offline · viewing the last loaded data. Reconnect before saving.
            </p>
          )}
          <motion.article
            data-view={page}
            key={page}
            transition={{ duration: 0.17 }}
            initial={false}
            animate={{ opacity: 1, y: 0 }}
          >
            {!["Overview","Clients","Leads"].includes(page)&&<div className="pageHeading"><h1>{page}</h1>{d.role!=="viewer"&&<button className="primary" onClick={()=>open()}><Plus/>Add lead</button>}</div>}
            {page === "Overview" && (
              <Analytics {...{ d,open,go }} />
            )}
            {["Leads", "Clients"].includes(page) && (
              <Book
                key={page + stage + tab}
                {...{ d, page, stage, tab, open, taskFor, run, busy, go }}
              />
            )}
            {page === "Pipeline" && (
              <>
                <div className="boardStats"><b>{money(total(board.slice(0,10).flat(),"value"))} open</b><span>{weighted(board.slice(0,10).flat(),d.settings?.prob)==null?"Confirm probabilities in Settings":money(weighted(board.slice(0,10).flat(),d.settings.prob)!)+ " weighted"}</span></div>
                <div className="board">
                  {stages.map((t, i) => (
                    <section
                      key={t}
                      className="card"
                      onDragOver={(e) => e.preventDefault()}
                      onDrop={(e) => {
                        const id = e.dataTransfer.getData("text/plain");
                        const lead = find(id);
                        if (lead && lead.stage !== i) run("leads/" + id, { stage: i, updated_at: lead.updated_at });
                      }}
                    >
                      <h3>
                        {t} <small>{board[i].length}</small>
                      </h3>
                      <small>{money(total(board[i],"value"))} {d.settings?.prob && " · "+d.settings.prob[i]+"%"}</small>{board[i]
                        .slice(0, lanes[i] ?? 12)
                        .map((l) => (
                          <button
                            key={l.id}
                            draggable
                            onDragStart={(e: any) =>
                              e.dataTransfer.setData("text/plain", l.id)
                            }
                            onClick={() => open(l.id)}
                          >
                            {l.name}
                            <small>
                              {money(l.value)} · {score(l).label}
                            </small>
                          </button>
                        ))}
                      {board[i].length > (lanes[i] ?? 12) && (
                        <button onClick={() => expandLane(old=>({...old,[i]:(old[i]??12)+25}))}>
                          Show more
                        </button>
                      )}
                    </section>
                  ))}
                </div>
              </>
            )}
            {page === "Follow-ups" && (
              <>
                <div className="card line">
                  <div>
                    <h2>Next follow-up</h2>
                    {next
                      ? find(next.lead)?.name + " · " + display(next.due)
                      : "No upcoming reminders"}
                  </div>
                  {next && <Countdown due={next.due} />}
                  <button
                    className="primary"
                    onClick={() => taskFor("followups")}
                  >
                    Schedule
                  </button>
                </div>
                <div className="tools">
                  {[
                    "All",
                    "Today",
                    "Upcoming",
                    "Overdue",
                    "High priority",
                    "Calls",
                    "Responses",
                    "Quotations",
                    "Payments",
                    "Meetings",
                  ].map((t) => (
                    <button
                      key={t}
                      className={t === tab ? "active" : ""}
                      onClick={() => {
                        F(t);
                        setBoardLimit(25);
                      }}
                    >
                      {t}
                    </button>
                  ))}
                </div>
                <div className="card">
                  {tab === "Meetings"
                    ? d.meetings
                        .filter((m: any) => +new Date(m.due) >= Date.now())
                        .map((m: any) => (
                          <button
                            className="line"
                            key={m.id}
                            onClick={() => open(m.lead)}
                          >
                            {find(m.lead)?.name} · {m.info.note}{" "}
                            {display(m.due)}
                          </button>
                        ))
                    : tab === "Payments"
                      ? paymentList.map(item)
                      : tab === "Quotations"
                        ? leads.filter((l) => l.stage === 8).map(item)
                        : tab === "Responses"
                          ? leads
                              .filter((l) => [1, 2, 3].includes(l.stage))
                              .map(item)
                          : filteredDue.slice(0, boardLimit).map((f: any) => (
                              <div className="line" key={f.id}>
                                <button onClick={() => open(f.lead)}>
                                  {find(f.lead)?.name} · {f.info.note}
                                </button>
                                <small>{Date.parse(f.due)<Date.now()&&<b>Overdue · </b>}{display(f.due)}</small>
                                <select
                                  value=""
                                  onChange={(e) =>
                                    e.target.value === "custom"
                                      ? taskFor("followups", f.lead, f.id)
                                      : run("followups/" + f.id, {
                                          due: new Date(
                                            Date.now() +
                                              Number(e.target.value) * 60000,
                                          ).toISOString(),
                                        })
                                  }
                                >
                                  <option disabled value="">
                                    Snooze
                                  </option>
                                  {[15, 30, 60, 1440, 10080].map((n, i) => (
                                    <option value={n} key={n}>
                                      {
                                        [
                                          "15 min",
                                          "30 min",
                                          "1 hour",
                                          "Tomorrow",
                                          "Next week",
                                        ][i]
                                      }
                                    </option>
                                  ))}
                                  <option value="custom">Custom</option>
                                </select>
                                <button
                                  onClick={() =>
                                    run("followups/" + f.id + "/complete", {})
                                  }
                                >
                                  <Check />
                                  Done
                                </button>
                              </div>
                            ))}
                  {filteredDue.length > boardLimit && (
                    <button onClick={() => setBoardLimit((n) => n + 25)}>
                      Show more · {filteredDue.length - boardLimit} remaining
                    </button>
                  )}
                  <p className="empty">No matching records</p>
                </div>
              </>
            )}
            {page === "Revenue" && (
              <>
                <div className="tools">
                  <button
                    className="primary"
                    onClick={() => taskFor("payments")}
                  >
                    Record payment
                  </button>
                </div>
                <div className="tiles">
                  {Object.entries({
                    "Revenue collected": total(d.payments),
                    "This month": total(
                      d.payments.filter((p: any) =>
                        day(p.created_at).startsWith(day().slice(0, 7)),
                      ),
                    ),
                    Advances: total(
                      d.payments.filter((p: any) => p.info.advance),
                    ),
                    Outstanding: total(clients, "balance"),
                    "Monthly maintenance": clients.some((l:any)=>l.info.maintenance!=null && l.info.maintenance!=="") ? total(
                      clients.map((l: any) => ({maintenance:l.info.maintenance||0})),
                      "maintenance",
                    ) : null,
                    "Expected pipeline": total(
                      leads.filter((l) => l.stage < 10),
                      "value",
                    ),
                  }).map(([k, n]) => (
                    <div className="card" key={k}>
                      {k}
                      <h2>{n==null?"Unavailable":money(n)}</h2>
                    </div>
                  ))}
                </div>
                <Ledger {...{clients,payments:d.payments,find,open}}/>
              </>
            )}
            {page === "Reports" && (
              <section className="card overflow-auto">
                <h3>Business report · {day()} IST</h3>
                <table>
                  <thead>
                    <tr>
                      {[
                        "Activity",
                        "Today",
                        "7 days",
                        "Previous 7",
                        "30 days",
                        "Previous 30",
                      ].map((t) => (
                        <th key={t}>{t}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {Object.keys(reportData!.today).map((k) => (
                      <tr key={k}>
                        <td>{k}</td>
                        {Object.values(reportData!)
                          .slice(0, 5)
                          .map((v: any, i) => (
                            <td key={i}>{v[k]}</td>
                          ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
                <h3>Tomorrow · highest score first</h3>
                {reportData!.tomorrow.map((f: any) => (
                  <button
                    className="line"
                    key={f.id}
                    onClick={() => open(f.lead)}
                  >
                    {find(f.lead)?.name} · {f.score} · {display(f.due)}
                  </button>
                ))}
                <h3>Open leads unchanged for over 7 days</h3>
                {reportData!.stalled.map((l: any) => (
                  <button
                    className="line"
                    key={l.id}
                    onClick={() => open(l.id)}
                  >
                    {l.name} · {l.stage}
                  </button>
                ))}
              </section>
            )}
            {page === "Import CSV" && <Migration {...{ d, run }} />}
            {page === "Settings" && (
              <>
                <section className="card settings">
                  <h3>Business targets</h3><p>Review suggested goals before saving. Existing daily targets are preserved.</p>
                  <div className="formgrid">{Object.entries({clients:"New clients",start:"Start date",deadline:"Deadline",revenue:"Monthly collections (₹)"}).map(([key,label])=>{
                   const date=["start","deadline"].includes(key)
                   return <label key={key}>{label}<input type={date?"date":"number"} min={date?undefined:1} value={s.goals[key]} onChange={e=>S({...s,goals:{...s.goals,[key]:date?e.target.value:Number(e.target.value)}})}/></label>})}</div>
                  <h3>Preferences · Asia/Kolkata</h3>
                  <button onClick={enablePush}>
                    <Bell />
                    Enable push on this device
                  </button>
                  <div className="tools">
                    {["1440", "60", "15", "0"].map((v) => (
                      <label key={v}>
                        <input
                          type="checkbox"
                          checked={s.minutes.includes(v)}
                          onChange={(e) =>
                            S({
                              ...s,
                              minutes: e.target.checked
                                ? [...s.minutes, v]
                                : s.minutes.filter((m: string) => m !== v),
                            })
                          }
                        />
                        {v === "0" ? "At due time" : v + " min before"}
                      </label>
                    ))}
                    {["payments", "renewals"].map((k) => (
                      <label key={k}>
                        <input
                          type="checkbox"
                          checked={s[k]}
                          onChange={() => S({ ...s, [k]: !s[k] })}
                        />
                        {k}
                      </label>
                    ))}
                  </div>
                  {["targets", "prob", "templates"].map((k, i) => (
                    <div key={k}>
                      <h3>
                        {
                          [
                            "Daily targets",
                            "Stage probabilities (%)",
                            "Message templates",
                          ][i]
                        }
                      </h3>
                      <div className="formgrid">
                        {[["Calls", "Emails", "DMs"], stages, labels][i].map(
                          (t, j) => {
                            const Tag = i === 2 ? "textarea" : "input";
                            return (
                              <label key={t}>
                                {t}
                                <Tag
                                  type="number"
                                  value={s[k][j]}
                                  onChange={(e) =>
                                    S({
                                      ...s,
                                      [k]: s[k].map((v: any, n: number) =>
                                        n === j
                                          ? i === 2
                                            ? e.target.value
                                            : Number(e.target.value)
                                          : v,
                                      ),
                                    })
                                  }
                                />
                              </label>
                            );
                          },
                        )}
                      </div>
                    </div>
                  ))}
                  {owner && (
                    <div className="tools">
                      <button
                        className="primary"
                        onClick={() => run("settings", s)}
                      >
                        Save settings
                      </button>
                      <button
                        onClick={async () =>
                          download(
                            "workspace.json",
                            JSON.stringify(await api("export")),
                          )
                        }
                      >
                        Export workspace
                      </button>
                    </div>
                  )}
                </section>
              </>
            )}
            {page === "Jarvis" && (
              <>
                <section className="card">
                  <h2>Jarvis integration</h2>
                  {Object.entries({
                    "Project URL": cfg.url,
                    "Project reference": cfg.ref,
                    "Publishable key": cfg.key,
                    "CRM API": location.origin + "/api/v1",
                    "Service ID": d.service,
                    Webhook: d.webhook ? "Endpoint configured" : "Disabled",
                  }).map(([k, v]: any) => (
                    <div key={k} className="line">
                      {k}
                      <code>{v || "Not configured"}</code>
                    </div>
                  ))}
                  <p>
                    Obtain server keys only from Supabase Dashboard → Project
                    Settings → API Keys. Keep them in a server secret manager.
                    This API uses scoped tokens. Configure WEBHOOK_URL and
                    INFINITY_CRM_WEBHOOK_SECRET on the server.
                  </p>
                  <a href="/openapi.json" target="_blank">
                    Open API specification ↗
                  </a>
                  <h3>Token permissions</h3>
                  <div className="tools">
                    {[
                      "leads:read",
                      "leads:write",
                      "finance:read",
                      "reports:read",
                    ].map((t) => (
                      <label key={t}>
                        <input
                          type="checkbox"
                          checked={tokenScopes.includes(t)}
                          onChange={(e) =>
                            L(
                              e.target.checked
                                ? [...tokenScopes, t]
                                : tokenScopes.filter((v) => v !== t),
                            )
                          }
                        />
                        {t}
                      </label>
                    ))}
                  </div>
                  <div className="tools">
                    <button
                      className="primary"
                      onClick={async () => {
                        if (confirm("Replace any current Jarvis token?"))
                          Z(
                            (await run("tokens", { scopes: tokenScopes }))
                              ?.token || "",
                          );
                      }}
                    >
                      Generate / rotate
                    </button>
                    <button
                      onClick={async () => {
                        if (confirm("Revoke active token?")) {
                          await run("tokens", { revoke: true });
                          Z("");
                        }
                      }}
                    >
                      Revoke
                    </button>
                  </div>
                  {secret && (
                    <p>
                      Copy once <code>{secret}</code>
                    </p>
                  )}
                  <form
                    className="tools"
                    onSubmit={async (e: any) => {
                      e.preventDefault();
                      const t = e.target.token.value || secret;
                      e.target.reset();
                      const r = await fetch("/api/v1/leads", {
                        headers: {
                          Authorization: "Bearer " + t,
                          "X-Service-ID": d.service,
                        },
                      });
                      notify(
                        r.ok
                          ? "Lead read succeeded"
                          : "Check token and leads:read permission",
                      );
                    }}
                  >
                    <input
                      type="password"
                      name="token"
                      placeholder="Token to test"
                    />
                    <button>Test connection</button>
                  </form>
                </section>
                <section className="card">
                  <h3>Integration activity</h3>
                  {d.audit
                    .filter((a: any) => a.info.bot)
                    .map((a: any) => (
                      <div key={a.id} className="line">
                        {display(a.created_at)} {a.info.event}
                      </div>
                    ))}
                  <h3>Webhook deliveries</h3>
                  {d.events.map((r: any) => (
                    <div key={r.id} className="line">
                      {r.info.type} ·{" "}
                      {r.info.sent ? "Sent" : r.info.status || "Queued"} ·{" "}
                      {r.info.attempt || 0} attempts
                    </div>
                  ))}
                </section>
              </>
            )}
          </motion.article>
        </main>
        <Dock page={page} go={go} more={() => U(true)} quick={d.role==="viewer"?null:(i:number)=>{if(i===0)taskFor("activities");if(i===1)go("Follow-ups");if(i===2)open();if(i===3)taskFor("meetings");if(i===4)taskFor("activities","","","Note")}}/>
        {edit &&
          modal(
            <form onSubmit={saveEdit}>
              <h2>{edit.id ? edit.name : "Add lead"}</h2>
              {edit.id && (
                <>
                  <small>
                    {edit.id} · Created {display(edit.created_at)} · Updated{" "}
                    {display(edit.updated_at)}
                  </small>
                  {actions(edit)}
                  <div className="tools">
                    {[
                      "activities",
                      "followups",
                      ...(edit.stage === 10 ? ["payments"] : []),
                    ].map((k, i) => (
                      <button
                        key={k}
                        type="button"
                        onClick={() => taskFor(k, edit.id)}
                      >
                        {
                          [
                            "Log activity",
                            "Schedule follow-up",
                            "Record payment",
                          ][i]
                        }
                      </button>
                    ))}
                  </div>
                </>
              )}
              <div className="formgrid">
                {input("name")}
                <label>
                  Stage
                  <select
                    value={edit.stage}
                    onChange={(e) => A({ ...edit, stage: +e.target.value })}
                  >
                    {stages.map((t, i) => (
                      <option key={t} value={i}>
                        {t}
                      </option>
                    ))}
                  </select>
                </label>
                {[
                  "contact",
                  "phone",
                  "email",
                  "value",
                  "service",
                  "priority",
                  "due",
                  "notes",
                ].map(input)}
              </div>
              <datalist id="services">
                {services.map((t) => (
                  <option key={t}>{t}</option>
                ))}
              </datalist>
              <details>
                <summary>Business details & history</summary>
                <div className="formgrid">
                  {fields
                    .filter(
                      (k) =>
                        ![
                          "contact",
                          "phone",
                          "email",
                          "service",
                          "priority",
                          "notes",
                          "agreed",
                          "deadline",
                          "delivery",
                          "progress",
                          "maintenance",
                          "period",
                          "renewal",
                          "feedback",
                          "cost",
                        ].includes(k),
                    )
                    .map(input)}
                </div>
                {edit.info.custom && (
                  <pre>{JSON.stringify(edit.info.custom, null, 2)}</pre>
                )}
              </details>
              {edit.stage === 10 && (
                <>
                  <h3>Client project</h3>
                  <div className="formgrid">
                    {[
                      "agreed",
                      "deadline",
                      "delivery",
                      "progress",
                      "maintenance",
                      "period",
                      "renewal",
                      "feedback",
                      "cost",
                    ].map(input)}
                  </div>
                </>
              )}
              <details>
                <summary>
                  Score {score(edit).n}/100 · {score(edit).label}
                </summary>
                <div className="formgrid">
                  {Object.keys(signals).map((k) => (
                    <label key={k}>
                      <input
                        type="checkbox"
                        disabled={
                          score(edit).reasons.includes(k) && !edit.info[k]
                        }
                        checked={score(edit).reasons.includes(k)}
                        onChange={(e) => info(k, e.target.checked)}
                      />
                      {k} +{signals[k]}
                    </label>
                  ))}
                  {input("adjustment")}
                </div>
              </details>
              <button className="primary" disabled={busy}>
                Save lead
              </button>
              {edit.id && (
                <>
                  <h3>Documents & receipts</h3>
                  <input
                    type="file"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (!f) return;
                      if (f.size > 3000000)
                        return E("Maximum file size is 3 MB");
                      const r = new FileReader();
                      r.onload = () =>
                        run("documents", {
                          lead: edit.id,
                          note: f.name,
                          data: String(r.result).split(",")[1],
                        });
                      r.readAsDataURL(f);
                    }}
                  />
                  {d.documents
                    .filter((v: any) => v.lead === edit.id)
                    .map((v: any) => (
                      <button
                        type="button"
                        className="line"
                        key={v.id}
                        onClick={async () =>
                          download(v.info.name, await api("documents/" + v.id))
                        }
                      >
                        {v.info.name}
                        <Download />
                      </button>
                    ))}
                  <h3>Pending follow-ups</h3>
                  {due
                    .filter((f: any) => f.lead === edit.id)
                    .map((f: any) => (
                      <div className="line" key={f.id}>
                        {display(f.due)} {f.info.note}
                        <button
                          type="button"
                          onClick={() => taskFor("followups", f.lead, f.id)}
                        >
                          Reschedule
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            run("followups/" + f.id + "/complete", {})
                          }
                        >
                          Done
                        </button>
                      </div>
                    ))}
                  <h3>Timeline</h3>
                  {d.activities
                    .filter((a: any) => a.lead === edit.id)
                    .map((a: any) => (
                      <div key={a.id} className="line">
                        <b>
                          {a.info.bot ? "Jarvis · " : ""}
                          {a.info.type}
                        </b>
                        {a.info.note}
                        <small>{display(a.created_at)}</small>
                      </div>
                    ))}
                </>
              )}
            </form>,
            () => A(null),
          )}
        {edit?.id && null}
        {task &&
          modal(
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                const r = await run(
                  task.type + (task.id ? "/" + task.id : ""),
                  { ...task, note:task.kind==="DM"&&task.instagram?"[Instagram] "+task.note:task.note, type: task.kind, due: iso(task.due) },
                );
                if (r) J(null);
              }}
            >
              <h2>
                {
                  {
                    payments: "Record payment",
                    activities: "Log activity",
                    meetings: "Schedule meeting",
                    followups: "Schedule follow-up",
                  }[task.type as string]
                }
              </h2>
              <label>
                Business
                <select
                  required
                  disabled={!!task.id}
                  value={task.lead}
                  onChange={(e) => change("lead", e.target.value)}
                >
                  <option value="">Select business</option>
                  {(task.type === "payments" ? clients : leads).map(
                    (l: any) => (
                      <option value={l.id} key={l.id}>
                        {l.name}{" "}
                        {l.balance !== undefined
                          ? money(l.balance) + " due"
                          : ""}
                      </option>
                    ),
                  )}
                </select>
              </label>
              {task.type === "payments" ? (
                <>
                  <label>
                    Amount (₹)
                    <input
                      required
                      type="number"
                      step=".01"
                      min=".01"
                      onChange={(e) => change("amount", e.target.value)}
                    />
                  </label>
                  <label>
                    <input
                      type="checkbox"
                      onChange={(e) => change("advance", e.target.checked)}
                    />
                    Advance
                  </label>
                </>
              ) : task.type === "activities" ? (
                <>
                  <label>
                    Activity
                    <select value={task.kind} onChange={(e) => change("kind", e.target.value)}>
                      {[
                        "Call",
                        "Email",
                        "DM",
                        "WhatsApp",
                        "Meeting",
                        "Quotation",
                        "Project update",
                        "Note",
                      ].map((k) => (
                        <option key={k}>{k}</option>
                      ))}
                    </select>
                  </label>
                  {task.kind==="DM"&&<label><input type="checkbox" checked={!!task.instagram} onChange={e=>change("instagram",e.target.checked)}/> Instagram</label>}
                  <select
                    value=""
                    onChange={(e) =>
                      change(
                        "note",
                        s.templates[+e.target.value].replaceAll(
                          "{name}",
                          find(task.lead)?.name || "",
                        ),
                      )
                    }
                  >
                    <option value="" disabled>
                      Use template
                    </option>
                    {labels.map((l, i) => (
                      <option value={i} key={l}>
                        {l}
                      </option>
                    ))}
                  </select>
                </>
              ) : (
                <label>
                  Date and time · IST
                  <input
                    type="datetime-local"
                    required
                    value={task.due}
                    onChange={(e) => change("due", e.target.value)}
                  />
                </label>
              )}
              {!task.id && (
                <label>
                  Notes
                  <textarea
                    value={task.note}
                    onChange={(e) => change("note", e.target.value)}
                  />
                </label>
              )}
              <button disabled={busy} className="primary">
                Save
              </button>
            </form>,
            () => J(null),
          )}
        {pal &&
          modal(
            <>
              <h2>Command palette</h2>
              <input
                autoFocus
                value={term}
                onChange={(e) => Q(e.target.value)}
                placeholder="Search or run a command"
              />
              {[
                ...Object.keys(commands),
                ...pages.filter((_, i) => owner || ![7, 8].includes(i)),
              ]
                .filter((k) => k.toLowerCase().includes(term.toLowerCase()))
                .map((k) => (
                  <button
                    key={k}
                    className="line"
                    onClick={commands[k] || (() => go(k))}
                  >
                    {k}
                  </button>
                ))}
              {[...leads, ...due, ...d.payments, ...d.meetings, ...d.projects]
                .filter((l) =>
                  (JSON.stringify(l) + (find(l.lead)?.name || ""))
                    .toLowerCase()
                    .includes(term.toLowerCase()),
                )
                .slice(0, 40)
                .map((l) => (
                  <button
                    key={l.id}
                    className="line"
                    onClick={() => open(l.lead || l.id)}
                  >
                    {l.name || find(l.lead)?.name}{" "}
                    {l.amount
                      ? money(l.amount)
                      : l.due
                        ? display(l.due)
                        : l.name
                          ? stages[l.stage]
                          : "Project"}
                  </button>
                ))}
            </>,
            () => K(false),
          )}
        {guide &&
          modal(
            <>
              <h2>Install Infinity CRM</h2>
              <p>
                iPhone · Open in Safari, tap Share, then Add to Home Screen.
                Launch the installed app before enabling push.
              </p>
              <p>Android · Chrome menu → Install app or Add to Home screen.</p>
              <p>
                Windows · In Edge or Chrome use the install icon in the address
                bar. HTTPS or localhost is required.
              </p>
            </>,
            () => Y(false),
          )}
        {(error || toast) && (
          <button
            role="alert"
            className="toast"
            onClick={() => {
              if(error) sync(false,true); E("");
              T("");
            }}
          >
            {error || toast}{error&&" · Refresh"}
            <X />
          </button>
        )}
      </div>
    </MotionConfig>
  );
}
