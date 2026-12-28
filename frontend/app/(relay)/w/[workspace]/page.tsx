import { redirect } from "next/navigation";
import { screenPath } from "@/lib/screens";

export default async function WorkspacePage({
  params,
}: {
  params: Promise<{ workspace: string }>;
}) {
  redirect(screenPath((await params).workspace, "inbox"));
}
