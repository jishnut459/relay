"use client";

import { useSyncExternalStore, type ReactNode } from "react";
import { Brand } from "@/components/brand";
import { Bone, Loading, Skeleton } from "@/components/ui/skeleton";
import { PhoneFrame } from "@/components/whatsapp-template-bubble";
import { useScreen } from "@/components/use-screen";
import { cn } from "@/lib/utils";

const nameWidths = ["w-3/5", "w-1/2", "w-2/3", "w-2/5", "w-3/5", "w-1/2"];

export function ConversationBones() {
  return nameWidths.map((width, index) => (
    <div key={index} className="conversation-row h-[97px] shrink-0">
      <Bone className="mt-0.5 size-8 shrink-0 rounded-full" />
      <div className="min-w-0 flex-1 space-y-3 pt-1">
        <Bone className={width} />
        <Bone className="h-2.5 w-5/6" />
        <Bone className="h-2.5 w-1/3" />
      </div>
    </div>
  ));
}

export function MessageBones() {
  return (
    <div className="space-y-3">
      <Bone className="h-10 w-1/2" />
      <Bone className="ml-auto h-10 w-2/5" />
      <Bone className="h-14 w-3/5" />
      <Bone className="ml-auto h-10 w-1/3" />
    </div>
  );
}

/** The whole inbox, before it is known what to show in it. */
export function InboxSkeleton({
  label,
  chat,
}: {
  label: string;
  /** A chat is opening too. Phones show only that. */
  chat: boolean;
}) {
  return (
    <Loading
      label={label}
      className={cn("inbox-grid details-hidden", chat && "selected")}
    >
      <div className="thread-list flex min-h-0 flex-col overflow-hidden border-r">
        <div className="list-toolbar space-y-2 p-3">
          <div className="flex h-8 items-center text-sm font-semibold">
            Team Inbox
          </div>
          <Bone className="h-9 rounded-lg" />
        </div>
        <ConversationBones />
      </div>
      <div className="thread-detail flex min-w-0 flex-col">
        {chat && (
          <>
            <div className="thread-header">
              <div className="flex items-center gap-3">
                <Bone className="size-9 shrink-0 rounded-full" />
                <Bone className="w-32" />
              </div>
            </div>
            <div className="message-timeline flex-1 p-3">
              <MessageBones />
            </div>
          </>
        )}
      </div>
    </Loading>
  );
}

const cards = (count: number, card: (width: string) => ReactNode) =>
  nameWidths.slice(0, count).map((width, index) => (
    <div key={index} className="contents">
      {card(width)}
    </div>
  ));

export function TemplateNameBones() {
  return (
    <div className="template-groups">
      <div className="template-group" data-many data-more>
        <Bone className="mt-1.5 mb-4 h-4 w-24" />
        <div className="template-group-list">
          {cards(6, (width) => (
            <div className="template-name">
              <Bone className={width} />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

export function TemplateStageSkeleton() {
  return (
    <Skeleton className="template-stage">
      <Bone className="my-1.5 h-4 w-40 shrink-0" />
      <Bone className="my-1.5 w-28 shrink-0" />
      <PhoneFrame fill>
        <div className="m-3 space-y-2.5 rounded-lg bg-white p-3">
          <Bone className="w-11/12" />
          <Bone />
          <Bone className="w-1/2" />
        </div>
      </PhoneFrame>
    </Skeleton>
  );
}

export function QuickReplyBones() {
  return (
    <div className="quick-response-cards">
      {cards(4, (width) => (
        <div className="quick-response-card h-36 gap-3">
          <Bone className={cn("h-4", width)} />
          <Bone />
          <Bone className="w-3/4" />
        </div>
      ))}
    </div>
  );
}

/** A table whose headings are known before its rows. */
export function TableBones({
  headings,
  headingClass,
  rowClass,
}: {
  headings: readonly string[];
  headingClass: string;
  rowClass: string;
}) {
  return (
    <div className="overflow-hidden rounded-xl border bg-white">
      <table className="w-full text-left text-sm">
        <thead className="bg-muted/50">
          <tr>
            {headings.map((heading) => (
              <th key={heading} className={cn("font-medium", headingClass)}>
                {heading}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {["w-28", "w-36", "w-24"].map((width) => (
            <tr key={width} className={cn("border-t", rowClass)}>
              {headings.map((heading, index) => (
                <td key={heading} className="px-4">
                  <Bone className={index ? "w-12" : width} />
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function SetupBones() {
  return (
    <div className="space-y-6">
      <Bone className="mx-auto w-32" />
      <div className="grid grid-cols-2 gap-y-4 sm:grid-cols-4">
        {[1, 2, 3, 4].map((step) => (
          <div key={step} className="grid justify-items-center gap-2">
            <Bone className="size-8 rounded-full" />
            <Bone className="w-20" />
          </div>
        ))}
      </div>
      <div className="space-y-4 rounded-xl border bg-white p-6">
        <Bone className="h-5 w-1/3" />
        <Bone className="w-3/4" />
        <Bone className="h-10" />
        <Bone className="h-10 w-36" />
      </div>
    </div>
  );
}

const subscribe = () => () => {};

/** The frame of the app, while the session and the workspaces load. */
export function AppSkeleton({
  inbox,
  chat,
}: {
  inbox: boolean;
  chat: boolean;
}) {
  const screen = useScreen();
  // The server does not know the size of the screen, so it sends no page.
  const ready = useSyncExternalStore(
    subscribe,
    () => true,
    () => false,
  );
  const label = "Opening your workspace…";
  const items = [1, 2, 3, 4, 5].slice(0, screen === "phone" ? 4 : 5);
  const icons = items.map((item) => (
    <div
      key={item}
      className="flex h-14 flex-1 flex-col items-center justify-center gap-2"
    >
      <Bone className="size-5" />
      {screen !== "tablet" && <Bone className="h-2 w-11" />}
    </div>
  ));
  return (
    <>
      {!(ready && inbox) && (
        <p role="status" className="sr-only">
          {label}
        </p>
      )}
      <div
        data-screen={screen}
        className={cn(
          "workspace-shell",
          inbox && "inbox-active",
          inbox && chat && "chat-open",
        )}
      >
        <Skeleton className="app-topbar">
          <Brand />
        </Skeleton>
        {ready && (
          <>
            {screen !== "phone" && (
              <Skeleton className="sidebar">
                <div className="space-y-2">{icons}</div>
              </Skeleton>
            )}
            <main className="min-w-0">
              {inbox ? (
                <div className="workspace-content inbox-page">
                  <InboxSkeleton label={label} chat={chat} />
                </div>
              ) : (
                <Skeleton className="workspace-content space-y-6">
                  <Bone className="h-8 w-64 max-w-full" />
                  <Bone className="h-10" />
                  <Bone className="h-40 rounded-xl" />
                </Skeleton>
              )}
            </main>
            {screen === "phone" && (
              <Skeleton className="bottom-bar">{icons}</Skeleton>
            )}
          </>
        )}
      </div>
    </>
  );
}
