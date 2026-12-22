"use client";
import { useSetupHours } from "@/components/setup-hours";
import { useState } from "react";
import { Building2, Check } from "lucide-react";
import {
  Card,
  CardHeader,
  CardTitle,
  CardDescription,
  CardContent,
} from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { TimezoneSelect } from "@/components/ui/timezone-select";
import { api, type Workspace } from "@/lib/api";

export function BusinessProfile({
  workspace,
  base,
  refresh,
  setup = false,
}: {
  workspace: Workspace;
  base: string;
  refresh: () => Promise<void>;
  setup?: boolean;
}) {
  const admin = workspace.role !== "agent";
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const hours = useSetupHours(base, setup && admin);
  async function run(fn: () => Promise<void>) {
    setBusy(true);
    setError("");
    try {
      await fn();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="space-y-3">
      <Card className={setup ? "gap-4 py-4 sm:py-6" : undefined}>
        <CardHeader className={setup ? "px-4 sm:px-6" : undefined}>
          <div className="flex gap-3 items-center">
            <span className="settings-icon">
              <Building2 size={19} />
            </span>
            {setup ? (
              <h2 className="text-xl font-semibold">Your business</h2>
            ) : (
              <CardTitle>Your business</CardTitle>
            )}
            {workspace.profile.business && (
              <Check size={16} className="ml-auto text-primary" />
            )}
          </div>
          <CardDescription>
            {setup
              ? "Confirm your business details before connecting WhatsApp."
              : "A few details to make this space your own."}
          </CardDescription>
        </CardHeader>
        <CardContent className={setup ? "px-4 sm:px-6" : undefined}>
          <form
            className="space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              const d = new FormData(e.currentTarget);
              const business = String(d.get("business") ?? "").trim();
              if (setup && !business) {
                setNotice("");
                setError(
                  "Enter a short description of your business to continue.",
                );
                e.currentTarget.querySelector("textarea")?.focus();
                return;
              }
              run(async () => {
                await hours.save();
                await api(base, "PATCH", {
                  business,
                  timezone: d.get("timezone"),
                  team_done: workspace.profile.team_done || false,
                });
                await refresh();
                setNotice("Business profile saved");
              });
            }}
          >
            <label className="block space-y-2">
              Business profile
              <Textarea
                name="business"
                defaultValue={workspace.profile.business}
                placeholder="Tell your team what your business does"
                maxLength={300}
                disabled={!admin}
                required={setup}
              />
            </label>
            <div className="space-y-2">
              <label htmlFor="business-timezone" className="block">
                Business timezone
              </label>
              <TimezoneSelect
                id="business-timezone"
                name="timezone"
                saved={workspace.profile.timezone}
                disabled={!admin}
              />
            </div>
            {setup && (
              <p className="text-sm text-muted-foreground">
                Choose the timezone your support team uses.
              </p>
            )}
            {setup && hours.fields}
            <Button disabled={busy || !admin}>
              {busy
                ? "Saving…"
                : setup
                  ? "Save and continue"
                  : "Save business profile"}
            </Button>
          </form>
        </CardContent>
      </Card>
      {notice && (
        <p role="status" className="text-sm text-primary">
          {notice}
        </p>
      )}
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error} Try saving again.
        </p>
      )}
    </div>
  );
}
