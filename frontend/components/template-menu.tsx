"use client";

import { useRef, useState, type RefObject } from "react";
import { InboxDialogContent } from "@/components/inbox-dialog";
import type { useApprovedTemplates } from "@/components/use-approved-templates";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Popover } from "@/components/ui/overlays";
import type { Template } from "@/lib/api";
import {
  groupChoices,
  matchingChoices,
  suggestedChoices,
  type Choice,
} from "@/lib/template-fills";

type Catalog = ReturnType<typeof useApprovedTemplates>;
const title = "Choose a template";

function ChoiceName({ choice }: { choice: Choice }) {
  return (
    <>
      {choice.title}
      {choice.language && (
        <span className="template-choice-language"> {choice.language}</span>
      )}
    </>
  );
}

function None({ canManage }: { canManage: boolean }) {
  return (
    <p className="text-sm text-muted-foreground">
      No approved templates yet.{" "}
      {canManage
        ? "Create your first one in Automations, under Templates."
        : "Ask an owner or admin to create one."}
    </p>
  );
}

function Problem({ catalog }: { catalog: Catalog }) {
  return (
    <div role="alert" className="space-y-2 text-sm">
      <p className="text-red-700">{catalog.error}</p>
      <Button
        type="button"
        size="sm"
        variant="outline"
        onClick={() => void catalog.refresh()}
      >
        Try again
      </Button>
    </div>
  );
}

function List({
  catalog,
  connected,
  canManage,
  notice,
  search,
  onChoose,
}: {
  catalog: Catalog;
  connected: boolean;
  canManage: boolean;
  notice: string;
  search: RefObject<HTMLInputElement | null>;
  onChoose: (template: Template) => void;
}) {
  const [query, setQuery] = useState("");
  const list = useRef<HTMLDivElement>(null);
  if (!connected)
    return <p className="text-sm">Connect WhatsApp to use templates.</p>;
  const groups = groupChoices(matchingChoices(catalog.choices, query));
  const move = (from: Element, step: number) => {
    const buttons = [...(list.current?.querySelectorAll("button") ?? [])];
    const next = buttons.indexOf(from as HTMLButtonElement) + step;
    (next < 0 ? search.current : buttons[next])?.focus();
  };
  return (
    <div
      className="template-choices"
      onKeyDown={(event) => {
        const step = { ArrowDown: 1, ArrowUp: -1 }[event.key];
        if (!step || (step < 0 && event.target === search.current)) return;
        event.preventDefault();
        move(event.target as Element, step);
      }}
    >
      {notice && (
        <p role="alert" className="text-sm text-red-700">
          {notice}
        </p>
      )}
      <Input
        ref={search}
        type="search"
        aria-label="Search approved templates"
        placeholder="Search templates"
        value={query}
        onChange={(event) => setQuery(event.target.value)}
      />
      {catalog.error ? (
        <Problem catalog={catalog} />
      ) : catalog.loading ? (
        <p role="status" className="text-sm">
          Loading templates…
        </p>
      ) : !catalog.choices.length ? (
        <None canManage={canManage} />
      ) : !groups.length ? (
        <p role="status" className="text-sm text-muted-foreground">
          No templates match your search.
        </p>
      ) : (
        <div ref={list} className="template-choice-list">
          {groups.map((group) => (
            <section key={group.label} aria-label={group.label}>
              <h3>{group.label}</h3>
              <ul>
                {group.choices.map((choice) => (
                  <li key={choice.template.version}>
                    <button
                      type="button"
                      onClick={() => onChoose(choice.template)}
                    >
                      <ChoiceName choice={choice} />
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      )}
    </div>
  );
}

/** The list of templates: above the reply box, or a sheet on phones. */
export function TemplateMenu({
  phone,
  open,
  onOpenChange,
  anchor,
  returnFocus,
  onChoose,
  ...list
}: {
  phone: boolean;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  anchor: RefObject<HTMLElement | null>;
  /** Where focus goes when the list closes without a choice. */
  returnFocus: () => HTMLElement | null;
  catalog: Catalog;
  connected: boolean;
  canManage: boolean;
  notice: string;
  onChoose: (template: Template) => void;
}) {
  const search = useRef<HTMLInputElement>(null);
  const chosen = useRef(false);
  const content = (
    <List
      {...list}
      search={search}
      onChoose={(template) => {
        chosen.current = true;
        onChoose(template);
      }}
    />
  );
  const focus = {
    initialFocus: () => {
      chosen.current = false;
      return search.current ?? true;
    },
    // A chosen template puts the focus in its first gap.
    finalFocus: () => (chosen.current ? false : (returnFocus() ?? true)),
  };
  return phone ? (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <InboxDialogContent side="bottom" {...focus}>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription className="sr-only">
            You fill it in before anything is sent.
          </DialogDescription>
        </DialogHeader>
        {content}
      </InboxDialogContent>
    </Dialog>
  ) : (
    <Popover.Root
      open={open}
      onOpenChange={(next, details) => {
        // Its own button closes the list with the click that follows.
        if (
          details.reason === "outside-press" &&
          (details.event.target as Element).closest(
            ".composer-template-trigger",
          )
        )
          return;
        onOpenChange(next);
      }}
    >
      <Popover.Portal>
        <Popover.Content
          side="top"
          align="start"
          sideOffset={8}
          anchor={anchor}
          className="thread-dropdown template-menu"
          aria-label={title}
          {...focus}
        >
          {content}
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}

/** Quick picks for a customer who can only get a template. */
export function SuggestedTemplates({
  catalog,
  canManage,
  onChoose,
  onAll,
}: {
  catalog: Catalog;
  canManage: boolean;
  onChoose: (template: Template) => void;
  onAll: () => void;
}) {
  if (catalog.error) return <Problem catalog={catalog} />;
  if (catalog.loading)
    return (
      <p role="status" className="text-sm">
        Loading templates…
      </p>
    );
  if (!catalog.choices.length) return <None canManage={canManage} />;
  return (
    <ul className="template-suggestions" aria-label="Suggested templates">
      {suggestedChoices(catalog.choices).map((choice) => (
        <li key={choice.template.version}>
          <Button
            type="button"
            variant="outline"
            onClick={() => onChoose(choice.template)}
          >
            <span>
              <ChoiceName choice={choice} />
            </span>
          </Button>
        </li>
      ))}
      <li>
        <Button
          type="button"
          variant="ghost"
          className="composer-template-trigger"
          aria-haspopup="dialog"
          onClick={onAll}
        >
          See all
        </Button>
      </li>
    </ul>
  );
}
