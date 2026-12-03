import { notFound } from "next/navigation";
import { InboxPreview } from "./inbox-preview";

export const metadata = { title: "Team Inbox | Relay Preview" };

export default function PreviewPage() {
  if (process.env.NODE_ENV !== "development") notFound();
  return <InboxPreview />;
}
