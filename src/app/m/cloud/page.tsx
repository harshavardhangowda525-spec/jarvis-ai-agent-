import { CloudScreen } from "@/components/m/cloud-screen";

export default function PhoneCloud({ searchParams }: { searchParams: { id?: string } }) {
  return <CloudScreen id={typeof searchParams.id === "string" ? searchParams.id : null} />;
}
