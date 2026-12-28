"use client";

import { Plus } from "lucide-react";
import { useState } from "react";
import type { Run } from "@/components/relay-context";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";

export function CreateWorkspace({
  create,
  run,
  busy,
}: {
  create: (n: string) => Promise<void>;
  run: Run;
  busy: boolean;
}) {
  const [open, setOpen] = useState(false);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger
        render={
          <Button
            aria-label="New workspace"
            className="max-md:size-11 max-md:p-0"
          >
            <Plus size={16} />
            <span className="max-md:hidden">New workspace</span>
          </Button>
        }
      />
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Create workspace</DialogTitle>
          <DialogDescription>
            A separate inbox and team for each business.
          </DialogDescription>
        </DialogHeader>
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            const name = String(new FormData(e.currentTarget).get("name"));
            run(async () => {
              await create(name);
              setOpen(false);
            });
          }}
        >
          <Input
            name="name"
            aria-label="Workspace name"
            placeholder="Business name"
            autoComplete="organization"
            required
            maxLength={120}
          />
          <Button disabled={busy}>Create workspace</Button>
        </form>
      </DialogContent>
    </Dialog>
  );
}
