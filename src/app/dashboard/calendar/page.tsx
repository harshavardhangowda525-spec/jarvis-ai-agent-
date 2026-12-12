import { CalendarView } from "@/components/calendar/calendar-view";

export const dynamic = "force-dynamic";
export const metadata = { title: "Calendar — JARVIS" };

/** "What's on my calendar?" — JARVIS's own calendar window: Google Calendar + your schedule. */
export default function CalendarPage() {
  return <CalendarView />;
}
