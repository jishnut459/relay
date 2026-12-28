"use client";

import { ChevronRight, ContactRound, Megaphone, Workflow } from "lucide-react";
import { useRelay } from "@/components/relay-context";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";

export function UpcomingSection({
  section,
}: {
  section: "campaigns" | "contacts" | "automation";
}) {
  const { open } = useRelay();
  const campaigns = section === "campaigns";
  const contacts = section === "contacts";
  const Icon = campaigns ? Megaphone : contacts ? ContactRound : Workflow;
  return (
    <section
      className="upcoming-section"
      aria-label={`${campaigns ? "Campaigns" : contacts ? "Contacts" : "Automations"} availability`}
    >
      <div className="upcoming-icon">
        <Icon size={32} strokeWidth={1.5} />
      </div>
      <Badge variant="secondary">Coming soon</Badge>
      <h2>
        {campaigns
          ? "Make every message count"
          : contacts
            ? "Get to know your customers"
            : "Automations are coming soon"}
      </h2>
      <p>
        {campaigns
          ? "Campaign creation, audiences and broadcast messaging are planned for a future release."
          : contacts
            ? "A dedicated contact directory, customer segments and consent management are planned for a future release. You can view individual customer details in Team Inbox today."
            : "Workflow building, starter templates and automated replies are planned for a future release."}
      </p>
      <Button onClick={() => open("inbox")}>
        Go to Team Inbox <ChevronRight size={16} />
      </Button>
    </section>
  );
}
