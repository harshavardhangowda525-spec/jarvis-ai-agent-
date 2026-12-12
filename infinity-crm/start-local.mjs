import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
if (!existsSync(".env.local")) await import("./setup.mjs");
process.loadEnvFile(".env.local");
if (process.env.LOCAL_ONLY !== "true")
  throw Error("Use npm start for hosted environments");
const url = "http://127.0.0.1:3210";
const proc = spawn(
  process.execPath,
  ["node_modules/next/dist/bin/next", "start", "-H", "127.0.0.1", "-p", "3210"],
  { stdio: "inherit" },
);
const timer = setInterval(async () => {
  try {
    const r = await fetch(url + "/api/dispatch", {
      method: "POST",
      headers: { Authorization: "Bearer " + process.env.CRON_SECRET },
    });
    if (!r.ok) console.error("Reminder worker HTTP", r.status);
  } catch {
    console.error("Reminder worker unavailable");
  }
}, 60000);
proc.on("exit", (code) => {
  clearInterval(timer);
  process.exitCode = code ?? 0;
});
console.log("Open " + url + " and sign in with LOCAL_PASSWORD from .env.local");
