/**
 * The tool registry. Adding a capability to JARVIS = registering a Tool here.
 * The agent loop reads this list, hands the model each tool's JSON schema, and
 * lets the model decide what to call. No command matching lives in the agent.
 */
import { loadWindowsUserEnv, COMPASS_KEYS } from "@/lib/win-user-env";
import { delegateTaskTool, taskControlTool, taskStatusTool } from "./jobs";
import { astonBuildTool, astonDemosTool, astonPlanTool, astonProjectTool, jarvisAstonDemoTool, jarvisPlanTool, jarvisProjectTool } from "./aston";
import { fridayAgentTool, jarvisFridayTool } from "./friday";
import type { ToolDefinition } from "./types";
import { cloudBrowserTool } from "./cloud";
import { capabilities } from "@/lib/env";
import { isProviderConfigured } from "@/lib/integrations/providers";

import { calculatorTool } from "./calculator";
import { timeTool } from "./time";
import { weatherTool } from "./weather";
import { webSearchTool } from "./webSearch";
import { memoryTool } from "./memory";
import { tasksTool } from "./tasks";
import { notesTool } from "./notes";
import { navigationTool } from "./navigation";
import { instagramQueueTool } from "./instagram-queue";
import { niftyTradeTool } from "./nifty";
import { marketPageTool } from "./market-page";
import { tradeCoachTool, tradeRiskTool, zerodhaTool } from "./trading-desk";
import { quickOpenTool } from "./quick";
import { scriptWriteTool, scriptOpenTool } from "./scripts";
import { geoNearbyTool, geoFocusTool } from "./geo";
import { openLinkTool } from "./openLink";
import { openAppTool } from "./openApp";
import { gmailTool } from "./gmail";
import { calendarTool } from "./calendar";
import { googleWorkspaceTool } from "./googleWorkspace";
import { analyticsTool } from "./analytics";
import { websiteDataTool } from "./websiteData";
import { compassTool, compassSummaryTool, compassOpenTool } from "./infinity-compass";
import { replyRulesTool } from "./reply-rules";
import { tvTool } from "./tv";
import { busyModeTool } from "./busy";
import { healthCheckTool, morningBriefTool, weeklyReportTool, clientConvertTool } from "./ops";
import { pluslideTool } from "./pluslide";
import { evContentTool } from "./ev/content";
import { evIdeasTool } from "./ev/ideas";
import { evLeadsTool } from "./ev/leads";
import { evInstagramTool } from "./ev/instagram";
import { evAnalyticsTool } from "./ev/analytics";
import { evOutreachTool } from "./ev/outreach";
import { evImageTool } from "./ev/image";
import { evVideoTool } from "./ev/video";
import { darwinSearchTool } from "./darwin/search";
import { darwinLeadsTool } from "./darwin/leads";
import { darwinStageTool, darwinQualifyTool, darwinNoteTool } from "./darwin/crm";
import { darwinFollowUpTool } from "./darwin/followup";
import { darwinOutreachTool } from "./darwin/outreach";
import { darwinMessageTool } from "./darwin/message";
import { darwinMapTool } from "./darwin/map";
import { crmFindLeadsTool, crmLeadsTool, crmUpdateTool, crmAddTool, computerTaskTool, crmNightlyTool } from "./crm";
import { saveContactTool } from "./personal";
import { spotifyTool } from "./spotify";
import { swiggyTool } from "./swiggy";
import { swiggyOrderTool } from "./swiggy-order";
import { zeptoTool, zeptoOrderTool } from "./zepto";
import { companyInfoTool } from "./company-info";
import { payeeAddTool, payTool } from "./payments";
import { leadsNowTool } from "./leads-now";
import { callMeTool as sarvamCallMeTool, callBusinessTool, callResultsTool } from "./agent-calls";
import { whatsappSendTool, whatsappInboxTool, whatsappConnectTool } from "./whatsapp-web";
import { outreachDraftTool, outreachSendTool, outreachStatusTool, instagramConnectTool } from "./outreach";
import { quotationPrepareTool, quotationWhatsAppTool } from "./quotes";
import { portalOverviewTool, portalProjectTool, portalReplyTool, portalProposalDraftTool, portalPriceListTool, portalPreviewTool, portalMilestonesTool, portalBillTool } from "./portal";
import { instagramManagerTool } from "./instagram-manager";
import { proactiveTool } from "./proactive";
import { pulseTool } from "./pulse";
import { niosTool } from "./nios";
import { tradingReviewTool } from "./trading";
import { businessIntelTool } from "./intel";
import { mikeAnalyzeTool, mikeScanTool, mikeBacktestTool, mikeJournalTool, mikeAlertTool, mikeMarketSummaryTool, mikeChartTool } from "./mike";
import { activityTool } from "./activity";
import { razorpaySummaryTool, razorpayPaymentLinkTool, razorpayPayoutRequestTool, welcomeHomeTool } from "./business";
import {
  robinLeadsTool, robinLeadTool, robinUpdateStageTool, robinSetPriorityTool, robinScheduleFollowUpTool, robinFollowUpsTool, robinCompleteFollowUpTool, robinNoteTool,
  robinLogInteractionTool, robinScheduleDemoTool, robinQuotationTool, robinAnalyticsTool, robinBriefingTool, robinReportTool,
  robinQuotationDecisionTool, robinConvertClientTool,
} from "./robin";

const ALL_TOOLS: ToolDefinition[] = [
  delegateTaskTool as ToolDefinition,
  taskStatusTool as ToolDefinition,
  taskControlTool as ToolDefinition,
  jarvisAstonDemoTool as ToolDefinition,
  jarvisProjectTool as ToolDefinition,
  astonProjectTool as ToolDefinition,
  jarvisFridayTool as ToolDefinition,
  fridayAgentTool as ToolDefinition,
  jarvisPlanTool as ToolDefinition,
  astonBuildTool as ToolDefinition,
  astonDemosTool as ToolDefinition,
  astonPlanTool as ToolDefinition,
  calculatorTool as ToolDefinition,
  timeTool as ToolDefinition,
  weatherTool as ToolDefinition,
  webSearchTool as ToolDefinition,
  memoryTool as ToolDefinition,
  tasksTool as ToolDefinition,
  notesTool as ToolDefinition,
  navigationTool as ToolDefinition,
  instagramQueueTool as ToolDefinition,
  marketPageTool as ToolDefinition,
  zerodhaTool as ToolDefinition,
  tradeRiskTool as ToolDefinition,
  tradeCoachTool as ToolDefinition,
  niftyTradeTool as ToolDefinition,
  quickOpenTool as ToolDefinition,
  scriptWriteTool as ToolDefinition,
  scriptOpenTool as ToolDefinition,
  geoNearbyTool as ToolDefinition,
  geoFocusTool as ToolDefinition,
  openLinkTool as ToolDefinition,
  openAppTool as ToolDefinition,
  gmailTool as ToolDefinition,
  calendarTool as ToolDefinition,
  googleWorkspaceTool as ToolDefinition,
  analyticsTool as ToolDefinition,
  websiteDataTool as ToolDefinition,
  compassTool as ToolDefinition,
  pluslideTool as ToolDefinition,
  evContentTool as ToolDefinition,
  evIdeasTool as ToolDefinition,
  evLeadsTool as ToolDefinition,
  evInstagramTool as ToolDefinition,
  evAnalyticsTool as ToolDefinition,
  evOutreachTool as ToolDefinition,
  evImageTool as ToolDefinition,
  evVideoTool as ToolDefinition,
  darwinSearchTool as ToolDefinition,
  darwinLeadsTool as ToolDefinition,
  darwinStageTool as ToolDefinition,
  darwinQualifyTool as ToolDefinition,
  darwinNoteTool as ToolDefinition,
  darwinFollowUpTool as ToolDefinition,
  darwinOutreachTool as ToolDefinition,
  darwinMessageTool as ToolDefinition,
  darwinMapTool as ToolDefinition,
  crmFindLeadsTool as ToolDefinition,
  crmNightlyTool as ToolDefinition,
  crmLeadsTool as ToolDefinition,
  crmUpdateTool as ToolDefinition,
  crmAddTool as ToolDefinition,
  computerTaskTool as ToolDefinition,
  sarvamCallMeTool as ToolDefinition,
  callBusinessTool as ToolDefinition,
  spotifyTool as ToolDefinition,
  swiggyTool as ToolDefinition,
  swiggyOrderTool as ToolDefinition,
  zeptoTool as ToolDefinition,
  zeptoOrderTool as ToolDefinition,
  companyInfoTool as ToolDefinition,
  payeeAddTool as ToolDefinition,
  payTool as ToolDefinition,
  leadsNowTool as ToolDefinition,
  callResultsTool as ToolDefinition,
  whatsappSendTool as ToolDefinition,
  whatsappInboxTool as ToolDefinition,
  whatsappConnectTool as ToolDefinition,
  outreachDraftTool as ToolDefinition,
  outreachSendTool as ToolDefinition,
  outreachStatusTool as ToolDefinition,
  instagramConnectTool as ToolDefinition,
  quotationPrepareTool as ToolDefinition,
  quotationWhatsAppTool as ToolDefinition,
  instagramManagerTool as ToolDefinition,
  proactiveTool as ToolDefinition,
  pulseTool as ToolDefinition,
  compassSummaryTool as ToolDefinition,
  compassOpenTool as ToolDefinition,
  cloudBrowserTool as ToolDefinition,
  saveContactTool as ToolDefinition,
  portalOverviewTool as ToolDefinition,
  portalProjectTool as ToolDefinition,
  portalReplyTool as ToolDefinition,
  portalProposalDraftTool as ToolDefinition,
  portalPriceListTool as ToolDefinition,
  portalMilestonesTool as ToolDefinition,
  portalBillTool as ToolDefinition,
  replyRulesTool as ToolDefinition,
  tvTool as ToolDefinition,
  busyModeTool as ToolDefinition,
  healthCheckTool as ToolDefinition,
  morningBriefTool as ToolDefinition,
  weeklyReportTool as ToolDefinition,
  clientConvertTool as ToolDefinition,
  portalPreviewTool as ToolDefinition,
  niosTool as ToolDefinition,
  activityTool as ToolDefinition,
  mikeAnalyzeTool as ToolDefinition,
  mikeScanTool as ToolDefinition,
  mikeBacktestTool as ToolDefinition,
  mikeJournalTool as ToolDefinition,
  mikeAlertTool as ToolDefinition,
  mikeMarketSummaryTool as ToolDefinition,
  mikeChartTool as ToolDefinition,
  tradingReviewTool as ToolDefinition,
  businessIntelTool as ToolDefinition,
  razorpaySummaryTool as ToolDefinition,
  razorpayPaymentLinkTool as ToolDefinition,
  razorpayPayoutRequestTool as ToolDefinition,
  welcomeHomeTool as ToolDefinition,
  // RUBIN (sales & CRM): its own tools only while Rubin is active; JARVIS can ask Rubin / open Rubin
  ...[robinLeadsTool, robinLeadTool, robinUpdateStageTool, robinSetPriorityTool, robinScheduleFollowUpTool, robinFollowUpsTool, robinCompleteFollowUpTool, robinNoteTool,
    robinLogInteractionTool, robinScheduleDemoTool, robinQuotationTool, robinAnalyticsTool, robinBriefingTool, robinReportTool,
    robinQuotationDecisionTool, robinConvertClientTool] as unknown as ToolDefinition[],
];

/**
 * Tools available given the current capability + integration configuration and
 * the active agent. EV's marketing tools only appear when `agent` is "ev"; the
 * base JARVIS toolset never includes them (and never excludes anything it had).
 */
/** Infinity Compass is the CRM now: JARVIS's own old lead lists aren't offered to the brain (finding leads still is — they go to Compass). */
const REPLACED_BY_COMPASS = new Set(["crm_leads", "crm_update", "crm_add", "crm_plan_calls"]);
const ROBIN_BASICS = new Set(["calculator", "get_time", "memory", "tasks", "notes", "web_search"]);

// keys saved with setx on the laptop (Compass) are read from Windows directly, whichever window started JARVIS
loadWindowsUserEnv(COMPASS_KEYS);

export function availableTools(agent?: "ev" | "darwin" | "mike" | "robin" | "aston" | "friday"): ToolDefinition[] {
  const googleReady = isProviderConfigured("google");
  return ALL_TOOLS.filter((t) => {
    // Agent-scoped tools (EV's) only surface for their agent.
    // DARWIN, RUBIN and MIKE are retired: their tools are never offered to anyone
    if (t.agentScope === "darwin" || t.agentScope === "robin" || t.agentScope === "mike") return false;
    if (REPLACED_BY_COMPASS.has(t.name) && process.env.INFINITY_CRM_TOKEN?.trim()) return false;
    if (t.agentScope) return t.agentScope === (agent ?? "jarvis");
    // RUBIN stays on sales: its own tools plus a few basics (smaller requests, isolated context)
    if (agent === "robin" && !ROBIN_BASICS.has(t.name)) return false;
    // ASTON: its own tools plus the same few basics
    if (agent === "aston" && !ROBIN_BASICS.has(t.name)) return false;
    // FRIDAY: its own tool plus the same few basics
    if (agent === "friday" && !ROBIN_BASICS.has(t.name)) return false;
    if (t.requiresCapability === "search") return capabilities.search;
    if (t.requiresCapability === "weather") return capabilities.weather;
    if (t.requiresCapability === "websiteData") return capabilities.websiteData;
    if (t.requiresCapability === "compass") return capabilities.compass;
    if (t.requiresCapability === "pluslide") return capabilities.pluslide;
    // Google tools only appear once the OAuth client is configured.
    if (t.name === "gmail" || t.name === "google_calendar" || t.name === "google_analytics" || t.name === "google_workspace")
      return googleReady;
    return true;
  });
}

export function getTool(name: string): ToolDefinition | undefined {
  return ALL_TOOLS.find((t) => t.name === name);
}

/** Metadata for the UI (Settings → capabilities, system status). */
export function toolCatalog() {
  return ALL_TOOLS.map((t) => ({
    name: t.name,
    description: t.description,
    requiresConfirmation: !!t.requiresConfirmation,
    requiresCapability: t.requiresCapability ?? null,
    available: availableTools().some((a) => a.name === t.name),
  }));
}
