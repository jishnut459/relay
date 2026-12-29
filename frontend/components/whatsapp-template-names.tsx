"use client";

import {
  Copy,
  MoreHorizontal,
  Pencil,
  RotateCw,
  Trash2,
  Wrench,
  type LucideIcon,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { DropdownMenu } from "@/components/ui/overlays";
import type { LibraryEntry } from "@/lib/api";
import {
  canCopy,
  groupRows,
  languageName,
  plainName,
  primaryAction,
  statusKind,
  statusLabel,
  type Row,
  type StatusFilter,
} from "@/lib/whatsapp-template-rows";

export type TemplateAction = "fix" | "edit" | "retry" | "duplicate" | "delete";

export const actionLabels: Record<TemplateAction, string> = {
  fix: "Fix",
  edit: "Edit",
  retry: "Check and retry",
  duplicate: "Duplicate",
  delete: "Delete",
};

const actionIcons: Record<TemplateAction, LucideIcon> = {
  fix: Wrench,
  edit: Pencil,
  retry: RotateCw,
  duplicate: Copy,
  delete: Trash2,
};

const filters: [StatusFilter, string][] = [
  ["", "All"],
  ["approved", "Approved"],
  ["rejected", "Rejected"],
  ["review", "In review"],
  ["draft", "Drafts"],
];

/** The actions kept behind the menu for one language. */
export function menuActions(entry: LibraryEntry) {
  const actions: TemplateAction[] = [];
  if (canCopy(entry)) actions.push("duplicate");
  if (entry.deletable) actions.push("delete");
  return actions;
}

export function TemplateFilters({
  phone,
  counts,
  filter,
  onFilter,
}: {
  /** One line has no room for Approved, which needs no attention. */
  phone: boolean;
  /** Unknown until the templates arrive. */
  counts?: Record<StatusFilter, number>;
  filter: StatusFilter;
  onFilter: (filter: StatusFilter) => void;
}) {
  return (
    <div role="group" aria-label="Status" className="template-filters">
      {filters
        .filter(([value]) => !phone || value !== "approved")
        .map(([value, label]) => (
          <button
            key={value}
            type="button"
            data-kind={value || undefined}
            aria-pressed={filter === value}
            onClick={() => onFilter(value)}
          >
            {label}
            {counts && <b>{counts[value]}</b>}
          </button>
        ))}
    </div>
  );
}

export function TemplateNames({
  phone,
  rows,
  shown,
  busy,
  onSelect,
  onAction,
}: {
  /** Names only: a message opens over the list, with its actions. */
  phone: boolean;
  rows: Row[];
  /** The key of the row on the phone. */
  shown?: string;
  busy: boolean;
  onSelect: (row: Row) => void;
  onAction: (action: TemplateAction, entry: LibraryEntry) => void;
}) {
  return (
    <section aria-label="Template library" className="template-groups">
      {groupRows(rows).map((group) => (
        <div
          key={group.label}
          className="template-group"
          data-many={group.rows.length > 1 || undefined}
          data-more={group.rows.length > 2 || undefined}
        >
          <h2>{group.label}</h2>
          <ul aria-label={group.label}>
            {group.rows.map((row) => (
              <TemplateName
                key={row.key}
                phone={phone}
                row={row}
                shown={row.key === shown}
                busy={busy}
                onSelect={() => onSelect(row)}
                onAction={onAction}
              />
            ))}
          </ul>
        </div>
      ))}
    </section>
  );
}

function TemplateName({
  phone,
  row,
  shown,
  busy,
  onSelect,
  onAction,
}: {
  phone: boolean;
  row: Row;
  shown: boolean;
  busy: boolean;
  onSelect: () => void;
  onAction: (action: TemplateAction, entry: LibraryEntry) => void;
}) {
  const { lead, entries } = row;
  const name = plainName(row.name);
  const kind = statusKind(lead.status);
  const next = primaryAction(lead);
  // With several languages, everything says which one it is about.
  const suffix = (entry: LibraryEntry) =>
    entries.length > 1 ? ` ${languageName(entry.language)}` : "";
  // The button serves the lead, so the menu has the other languages' next step.
  const menu = entries.flatMap((entry) => {
    const own = entry === lead ? undefined : primaryAction(entry);
    return [...(own ? [own] : []), ...menuActions(entry)].map((action) => ({
      action,
      entry,
    }));
  });
  return (
    <li className="template-name" data-shown={(shown && !phone) || undefined}>
      <div className="template-name-text">
        {/* The ::after overlay makes the whole tile select the template. */}
        <button
          type="button"
          aria-pressed={phone ? undefined : shown}
          aria-haspopup={phone ? "dialog" : undefined}
          onClick={onSelect}
        >
          {name}
        </button>
        {kind !== "approved" && (
          <span className="template-tag" data-kind={kind}>
            {statusLabel(lead.status)}
            {entries.length > 1 && ` · ${languageName(lead.language)}`}
          </span>
        )}
      </div>
      {!phone && next && (
        <Button
          variant="outline"
          size="sm"
          aria-label={`${actionLabels[next]} ${name}${suffix(lead)}`}
          disabled={busy && next === "retry"}
          onClick={() => onAction(next, lead)}
        >
          {actionLabels[next]}
        </Button>
      )}
      {!phone && menu.length > 0 && (
        <DropdownMenu.Root>
          <DropdownMenu.Trigger
            render={
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label={`More for ${name}`}
              >
                <MoreHorizontal />
              </Button>
            }
          />
          <DropdownMenu.Portal>
            <DropdownMenu.Content
              align="end"
              sideOffset={4}
              className="thread-dropdown template-actions-menu"
            >
              {menu.map(({ action, entry }) => {
                const Icon = actionIcons[action];
                return (
                  <DropdownMenu.Item
                    key={`${action}:${entry.id}:${entry.language}`}
                    className="thread-menu-item"
                    data-action={action}
                    disabled={busy && action === "retry"}
                    onClick={() => onAction(action, entry)}
                  >
                    <Icon size={16} aria-hidden="true" />
                    {actionLabels[action]}
                    {suffix(entry)}
                  </DropdownMenu.Item>
                );
              })}
            </DropdownMenu.Content>
          </DropdownMenu.Portal>
        </DropdownMenu.Root>
      )}
    </li>
  );
}
