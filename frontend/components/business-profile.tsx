"use client";
import { useState, type ReactNode } from "react";
import { Building2 } from "lucide-react";
import {
  Card,
  CardHeader,
  CardTitle,
  CardDescription,
  CardContent,
} from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/skeleton";
import { SettingsRow } from "@/components/settings-row";
import { StatusPill } from "@/components/status-pill";
import { Textarea } from "@/components/ui/textarea";
import { TimezoneSelect } from "@/components/ui/timezone-select";
import { api, type Workspace } from "@/lib/api";

/** Stacked during setup; in Settings the label sits beside its field. */
function Field({
  id,
  label,
  hint,
  stacked,
  children,
}: {
  id: string;
  label: string;
  hint: string;
  stacked: boolean;
  children: ReactNode;
}) {
  const name = (
    <label htmlFor={id} className={stacked ? "block" : undefined}>
      {label}
    </label>
  );
  if (!stacked)
    return (
      <SettingsRow title={name} hint={hint}>
        {children}
      </SettingsRow>
    );
  return (
    <div className="space-y-2">
      {name}
      <div>{children}</div>
    </div>
  );
}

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
              <CardTitle>Business</CardTitle>
            )}
            {workspace.profile.business ? (
              <StatusPill done>Saved</StatusPill>
            ) : (
              !setup && <StatusPill done={false}>Not added yet</StatusPill>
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
            <Field
              id="business-profile"
              label="Business profile"
              hint="What your business does. Your team sees this."
              stacked={setup}
            >
              <Textarea
                id="business-profile"
                name="business"
                defaultValue={workspace.profile.business}
                placeholder="Tell your team what your business does"
                maxLength={300}
                disabled={!admin}
                required={setup}
              />
            </Field>
            <Field
              id="business-timezone"
              label="Business timezone"
              hint="The timezone your support team uses."
              stacked={setup}
            >
              <TimezoneSelect
                id="business-timezone"
                name="timezone"
                saved={workspace.profile.timezone}
                disabled={!admin}
              />
            </Field>
            {setup && (
              <p className="text-sm text-muted-foreground">
                Choose the timezone your support team uses.
              </p>
            )}
            <div className={setup ? undefined : "flex justify-end"}>
              <Button disabled={busy || !admin}>
                {busy && <Spinner />}
                {busy
                  ? "Saving…"
                  : setup
                    ? "Save and continue"
                    : "Save business profile"}
              </Button>
            </div>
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
