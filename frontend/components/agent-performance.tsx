"use client";

import { useEffect, useState } from "react";
import { ArrowDown, ArrowUp, ArrowUpDown, RefreshCw } from "lucide-react";
import { api, type Team } from "@/lib/api";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Bone, Loading } from "@/components/ui/skeleton";
import { TableBones } from "@/components/loading";
import { Input } from "@/components/ui/input";
import { Select, SelectItem } from "@/components/ui/select";

type Agent = {
  agent_id: string;
  name: string;
  email: string;
  former: boolean;
  active_seconds: number;
  assigned: number;
  replied: number;
  resolved: number;
  without_reply: number;
  unanswered: number;
  first_reply_samples: number;
  first_reply_seconds: number | null;
  resolve_seconds: number | null;
};

type Report = {
  from: string;
  through: string;
  timezone: string;
  reporting_started: string;
  simulator: boolean;
  agents: Agent[];
  open_now: Record<string, number>;
  team: {
    waiting: number;
    longest_wait_seconds: number | null;
    first_reply_seconds: number | null;
    previous_first_reply_seconds: number | null;
    resolved: number;
    previous_resolved: number | null;
  };
};

const columns = [
  ["name", "Teammate"],
  ["open", "Open now"],
  ["resolved", "Resolved"],
  ["first_reply_seconds", "Median first reply"],
  ["unanswered", "Missed replies"],
  ["resolve_seconds", "Median time to resolve"],
] as const;

type Column = (typeof columns)[number][0];

const ranges = [
  ["Today", 1],
  ["7 days", 7],
  ["30 days", 30],
] as const;

// Report dates are calendar days in the workspace timezone, so shift in UTC.
function daysBefore(date: string, days: number) {
  const value = new Date(`${date}T00:00:00Z`);
  value.setUTCDate(value.getUTCDate() - days);
  return value.toISOString().slice(0, 10);
}

function elapsed(seconds: number | null) {
  if (seconds === null) return "—";
  if (seconds < 60) return `${Math.floor(seconds)}s`;
  if (seconds < 3600)
    return `${Math.floor(seconds / 60)}m ${Math.floor(seconds % 60)}s`;
  return `${Math.floor(seconds / 3600)}h ${Math.floor((seconds % 3600) / 60)}m`;
}

const noHistory = "no earlier data to compare";

function replyTrend(now: number | null, before: number | null) {
  if (now === null) return "no replies in this period";
  if (before === null) return noHistory;
  const change = Math.round(before - now);
  if (!change) return "same as the previous period";
  return `${elapsed(Math.abs(change))} ${change > 0 ? "faster" : "slower"} than the previous period`;
}

function resolvedTrend(now: number, before: number | null) {
  if (before === null) return noHistory;
  if (now === before) return "same as the previous period";
  return `${Math.abs(now - before)} ${now > before ? "more" : "fewer"} than the previous period`;
}

const tileLabels = [
  "Waiting for a reply now",
  "Median first reply",
  "Resolved",
  "Missed replies",
] as const;

function tiles(report: Report) {
  const { team } = report;
  return [
    {
      label: tileLabels[0],
      value: team.waiting,
      detail:
        team.longest_wait_seconds === null
          ? "no one is waiting"
          : `longest ${elapsed(team.longest_wait_seconds)}`,
      warn: team.waiting > 0,
    },
    {
      label: tileLabels[1],
      value: elapsed(team.first_reply_seconds),
      detail: replyTrend(
        team.first_reply_seconds,
        team.previous_first_reply_seconds,
      ),
    },
    {
      label: tileLabels[2],
      value: team.resolved,
      detail: resolvedTrend(team.resolved, team.previous_resolved),
    },
    {
      label: tileLabels[3],
      value: report.agents.reduce((total, a) => total + a.unanswered, 0),
      detail: "moved on or closed with no reply",
    },
  ];
}

export function AgentPerformance({ base }: { base: string }) {
  const [teams, setTeams] = useState<Team[]>([]);
  const [teamError, setTeamError] = useState("");
  const [report, setReport] = useState<Report | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [request, setRequest] = useState({ query: "" });
  const [from, setFrom] = useState("");
  const [through, setThrough] = useState("");
  const [team, setTeam] = useState("");
  const [today, setToday] = useState("");
  const [range, setRange] = useState("7 days");
  const [search, setSearch] = useState("");
  const [sort, setSort] = useState<{ key: Column; descending: boolean }>({
    key: "name",
    descending: false,
  });

  useEffect(() => {
    let current = true;
    api<Team[]>(`${base}/teams`)
      .then((data) => {
        if (current) setTeams(data);
      })
      .catch(() => {
        if (current) setTeamError("Teams could not be loaded.");
      });
    return () => {
      current = false;
    };
  }, [base]);

  useEffect(() => {
    let current = true;
    api<Report>(`${base}/reports/agent-performance?${request.query}`)
      .then((data) => {
        if (!current) return;
        setReport(data);
        // A team picked before the first report leaves the dates empty.
        if (!data.from || !data.through) return;
        if (!new URLSearchParams(request.query).get("through")) {
          setToday(data.through);
          setFrom((value) => value || data.from);
          setThrough((value) => value || data.through);
        }
      })
      .catch((failure: Error) => {
        if (current) setError(failure.message);
      })
      .finally(() => {
        if (current) setLoading(false);
      });
    return () => {
      current = false;
    };
  }, [base, request]);

  function load(query: string) {
    setError("");
    setLoading(true);
    setRequest({ query });
  }

  function show(nextFrom: string, nextThrough: string, nextTeam: string) {
    load(
      new URLSearchParams({
        ...(nextFrom && { from: nextFrom }),
        ...(nextThrough && { through: nextThrough }),
        team: nextTeam,
      }).toString(),
    );
  }

  function pick(label: string, days: number) {
    const start = daysBefore(today, days - 1);
    setRange(label);
    setFrom(start);
    setThrough(today);
    show(start, today, team);
  }

  const cell: Record<Column, (agent: Agent) => React.ReactNode> = {
    name: (agent) => agent.name,
    open: (agent) => report?.open_now[agent.agent_id] ?? 0,
    resolved: (agent) => agent.resolved,
    first_reply_seconds: (agent) => elapsed(agent.first_reply_seconds),
    unanswered: (agent) => agent.unanswered,
    resolve_seconds: (agent) => elapsed(agent.resolve_seconds),
  };
  const everyone = report?.agents ?? [];

  const needle = search.trim().toLowerCase();
  const agents =
    report?.agents.filter((agent) =>
      [agent.name, agent.email].some((value) =>
        value.toLowerCase().includes(needle),
      ),
    ) ?? [];
  function value(agent: Agent, column: Column) {
    return column === "open"
      ? (report?.open_now[agent.agent_id] ?? 0)
      : agent[column];
  }
  agents.sort((a, b) => {
    const left = value(a, sort.key);
    const right = value(b, sort.key);
    if (left === null || right === null)
      return Number(left === null) - Number(right === null);
    const order =
      typeof left === "number" && typeof right === "number"
        ? left - right
        : String(left).localeCompare(String(right));
    return (sort.descending ? -order : order) || a.name.localeCompare(b.name);
  });

  return (
    <section aria-labelledby="agent-performance-heading" className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <h1 id="agent-performance-heading" className="page-title">
            Team performance
          </h1>
          {report?.simulator && (
            <Badge variant="secondary">Simulator data</Badge>
          )}
        </div>
        <Button
          variant="outline"
          size="icon"
          aria-label="Refresh report"
          title="Refresh report"
          disabled={loading}
          onClick={() => load(request.query)}
        >
          <RefreshCw size={16} />
        </Button>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <div
          role="group"
          aria-label="Date range"
          className="flex flex-wrap gap-1"
        >
          {ranges.map(([label, days]) => (
            <Button
              key={label}
              size="sm"
              variant={range === label ? "default" : "outline"}
              aria-pressed={range === label}
              disabled={!today}
              onClick={() => pick(label, days)}
            >
              {label}
            </Button>
          ))}
          <Button
            size="sm"
            variant={range === "Custom" ? "default" : "outline"}
            aria-pressed={range === "Custom"}
            onClick={() => setRange("Custom")}
          >
            Custom
          </Button>
        </div>
        <Select
          aria-label="Team"
          value={team || "all"}
          onValueChange={(value) => {
            const next = value === "all" ? "" : value;
            setTeam(next);
            show(from, through, next);
          }}
        >
          <SelectItem value="all">All teams</SelectItem>
          {teams.map((item) => (
            <SelectItem key={item.id} value={item.id}>
              {item.name}
            </SelectItem>
          ))}
        </Select>
      </div>
      {range === "Custom" && (
        <form
          className="flex flex-wrap items-end gap-3"
          onSubmit={(event) => {
            event.preventDefault();
            show(from, through, team);
          }}
        >
          <label className="grid gap-2 text-sm">
            From
            <Input
              required
              type="date"
              value={from}
              max={through || undefined}
              onChange={(event) => setFrom(event.target.value)}
            />
          </label>
          <label className="grid gap-2 text-sm">
            Through
            <Input
              required
              type="date"
              value={through}
              min={from || undefined}
              onChange={(event) => setThrough(event.target.value)}
            />
          </label>
          <Button type="submit" disabled={loading}>
            Apply
          </Button>
        </form>
      )}
      {teamError && (
        <p role="alert" className="text-sm">
          {teamError}
        </p>
      )}
      {error && (
        <p role="alert" className="text-sm">
          {error}
        </p>
      )}
      <p role="status" className="text-sm empty:sr-only">
        {loading && report ? "Refreshing report…" : ""}
      </p>
      {loading && !report && (
        <Loading label="Loading report…" className="space-y-5">
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            {tileLabels.map((label) => (
              <div key={label} className="rounded-xl border bg-white p-4">
                <p className="text-sm text-muted-foreground">{label}</p>
                <Bone className="my-1.5 h-5 w-14" />
                <Bone className="my-1 h-2 w-3/4" />
              </div>
            ))}
          </div>
          <TableBones
            headings={columns.map(([, label]) => label)}
            headingClass="h-12 px-4"
            rowClass="h-[45px]"
          />
        </Loading>
      )}
      {report && (
        <>
          <div
            role="group"
            aria-label="Totals"
            className="grid grid-cols-2 gap-3 lg:grid-cols-4"
          >
            {tiles(report).map(({ label, value, detail, warn }) => (
              <div
                key={label}
                className={`rounded-xl border p-4 ${warn ? "border-amber-400 bg-amber-50" : "bg-white"}`}
              >
                <p className="text-sm text-muted-foreground">{label}</p>
                <p className="text-2xl font-bold tabular-nums">{value}</p>
                <p className="text-xs text-muted-foreground">{detail}</p>
              </div>
            ))}
          </div>
          {(everyone.length > 6 || search) && (
            <label className="grid max-w-xs gap-2 text-sm">
              Search teammates
              <Input
                type="search"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Name or email"
              />
            </label>
          )}
          <p
            id="metrics-scroll-hint"
            className="text-sm text-muted-foreground lg:sr-only"
          >
            Scroll the table sideways to see every metric.
          </p>
          <div
            className="overflow-x-auto rounded-lg border bg-white"
            tabIndex={0}
            role="region"
            aria-label="Agent performance metrics"
            aria-describedby="metrics-scroll-hint"
            aria-busy={loading}
          >
            <table className="w-full text-sm">
              <thead className="bg-muted/60">
                <tr>
                  {columns.map(([key, label]) => {
                    const SortIcon =
                      key !== sort.key
                        ? ArrowUpDown
                        : sort.descending
                          ? ArrowDown
                          : ArrowUp;
                    return (
                      <th
                        key={key}
                        scope="col"
                        className="p-2 text-left"
                        aria-sort={
                          key === sort.key
                            ? sort.descending
                              ? "descending"
                              : "ascending"
                            : undefined
                        }
                      >
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() =>
                            setSort({
                              key,
                              descending:
                                key === sort.key
                                  ? !sort.descending
                                  : key !== "name",
                            })
                          }
                        >
                          {label} <SortIcon size={13} aria-hidden="true" />
                        </Button>
                      </th>
                    );
                  })}
                </tr>
              </thead>
              <tbody>
                {agents.map((agent) => (
                  <tr key={agent.agent_id} className="border-t">
                    {columns.map(([key]) =>
                      key === "name" ? (
                        <th
                          key={key}
                          scope="row"
                          className="min-w-32 px-4 py-3 text-left font-medium"
                        >
                          {agent.name}
                          {agent.former && (
                            <span className="block text-xs text-muted-foreground">
                              Former teammate
                            </span>
                          )}
                        </th>
                      ) : (
                        <td key={key} className="px-4 py-3 tabular-nums">
                          {cell[key](agent)}
                        </td>
                      ),
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
            {!agents.length && (
              <p className="p-5 text-sm text-muted-foreground">
                No teammates match these filters.
              </p>
            )}
          </div>
          <p className="text-xs text-muted-foreground">
            {report.from} through {report.through} · {report.timezone} ·
            Reporting began {report.reporting_started}. Waiting and open counts
            are live. Missed replies counts assignments that moved on or closed
            without a reply.
          </p>
        </>
      )}
    </section>
  );
}
