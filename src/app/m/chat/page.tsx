import { ChatScreen } from "@/components/m/chat-screen";

export default function PhoneChat({ searchParams }: { searchParams: { q?: string } }) {
  return <ChatScreen initial={typeof searchParams.q === "string" ? searchParams.q.slice(0, 500) : ""} />;
}
