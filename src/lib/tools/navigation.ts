import { z } from "zod";
import type { ToolDefinition } from "./types";

const DESTINATIONS = {
  home: "/dashboard",
  chat: "/dashboard",
  tasks: "/dashboard/tasks",
  notes: "/dashboard/notes",
  memory: "/dashboard/memory",
  settings: "/dashboard/settings",
  integrations: "/dashboard/settings#integrations",
  mike: "/dashboard/chat/mike",
  darwin: "/dashboard/chat/darwin",
  rubin: "/dashboard/chat/robin",
  ev: "/dashboard/chat/ev",
  aston: "/dashboard/chat/aston",
  demos: "/dashboard/aston",
  friday: "/dashboard/friday",
  teleprompter: "/dashboard/teleprompter",
  intel: "/dashboard/intel?brief=1",
  trading: "/dashboard/trading",
  crm: "/dashboard/crm",
  portal: "/dashboard/portal",
  outreach: "/dashboard/outreach",
  agent_tasks: "/dashboard/jobs",
  calendar: "/dashboard/calendar",
  studio: "/dashboard/aston/studio",
} as const;

const schema = z.object({
  destination: z
    .enum(["home", "chat", "tasks", "notes", "memory", "settings", "integrations", "mike", "darwin", "rubin", "ev", "aston", "friday", "demos", "teleprompter", "crm", "portal", "outreach", "agent_tasks", "intel", "trading", "calendar", "studio"])
    .describe("Which section of the app to open."),
});

/**
 * Internal navigation. Returns a route the client should navigate to. The
 * agent route surfaces this as a `navigate` action for the UI to act on —
 * JARVIS never claims to have opened a page it cannot reach.
 */
export const navigationTool: ToolDefinition<z.infer<typeof schema>> = {
  name: "navigate",
  description:
    "Open a section of the JARVIS app for the user (home, chat, tasks, notes, " +
    "memory, settings, integrations, mike / darwin / rubin / ev = that agent's chat: MIKE market analysis, DARWIN lead generation, RUBIN sales & CRM, EV Instagram marketing, ASTON website/app demos, FRIDAY 3D modelling workspace; demos = ASTON's demo previews; teleprompter = today's marketing plan; crm = DARWIN CRM; agent_tasks = delegated tasks; intel = the Business Environment Command Center; trading = MIKE's Trading Intelligence weekly review; calendar = JARVIS's calendar window (\'what\'s on my calendar\', \'pull up the calendar\', \'show my week\'); studio = ASTON's live studio — the code being written with a side-by-side preview (\'show me the studio\', \'show me the coding\', \'how is ASTON doing\')). Use when the user asks to go to or open a page.",
  schema,
  inputSchema: {
    type: "object",
    properties: {
      destination: {
        type: "string",
        enum: ["home", "chat", "tasks", "notes", "memory", "settings", "integrations", "mike", "darwin", "rubin", "ev", "aston", "friday", "demos", "teleprompter", "crm", "portal", "outreach", "agent_tasks", "intel", "trading", "calendar", "studio"],
      },
    },
    required: ["destination"],
  },
  activityLabel: "Navigating",
  async execute({ destination }) {
    const path = DESTINATIONS[destination];
    return {
      data: { navigate: path, destination },
      summary: `Opening ${destination}.`,
    };
  },
};
