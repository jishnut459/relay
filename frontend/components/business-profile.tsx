"use client";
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
import { Input } from "@/components/ui/input";
import { api, type Workspace } from "@/lib/api";
export function BusinessProfile({
  workspace,
  base,
  refresh,
}: {
  workspace: Workspace;
  base: string;
  refresh: () => Promise<void>;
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
      <Card>
        <CardHeader>
          <div className="flex gap-3 items-center">
            <span className="settings-icon">
              <Building2 size={19} />
            </span>
            <CardTitle>Your business</CardTitle>
            {workspace.profile.business && (
              <Check size={16} className="ml-auto text-primary" />
            )}
          </div>
          <CardDescription>
            A few details to make this space your own.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form
            className="space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              const d = new FormData(e.currentTarget);
              run(async () => {
                await api(base, "PATCH", {
                  business: d.get("business"),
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
              />
            </label>
            <label className="block space-y-2">
              Business timezone
              <Input
                name="timezone"
                defaultValue={workspace.profile.timezone || "Asia/Kolkata"}
                disabled={!admin}
                required
              />
            </label>
            <p className="text-xs text-muted-foreground">
              Business hours are Monday–Friday, 9am–5pm in this timezone.
            </p>
            <Button disabled={busy || !admin}>Save business profile</Button>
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
