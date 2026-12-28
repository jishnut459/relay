import { redirect } from "next/navigation";
import { screenPath, settingsSections } from "@/lib/screens";

export default async function SettingsSectionPage({
  params,
}: {
  params: Promise<{ workspace: string; section: string }>;
}) {
  const { workspace, section } = await params;
  if (!settingsSections.some(([id]) => id === section))
    redirect(screenPath(workspace, "settings/business"));
  return null;
}
