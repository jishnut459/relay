"use client";

import { useEffect, useState } from "react";
import { ArrowDown, ArrowUp, ArrowUpDown, RefreshCw } from "lucide-react";
import { api, type Team } from "@/lib/api";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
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
};

const columns = [
  ["name", "Teammate"],
  ["active_seconds", "Active chat time"],
  ["assigned", "Assigned"],
  ["open", "Open now"],
  ["replied", "Replied to"],
  ["resolved", "Resolved"],
  ["without_reply", "Closed without reply"],
  ["first_reply_seconds", "Median first reply"],
  ["first_reply_samples", "Reply samples"],
  ["unanswered", "Unanswered"],
  ["resolve_seconds", "Median time to resolve"],
] as const;

type Column = (typeof columns)[number][0];

function elapsed(seconds: number | null) {
  if (seconds === null) return "—";
  if (seconds < 60) return `${Math.floor(seconds)}s`;
  if (seconds < 3600)
    return `${Math.floor(seconds / 60)}m ${Math.floor(seconds % 60)}s`;
  return `${Math.floor(seconds / 3600)}h ${Math.floor((seconds % 3600) / 60)}m`;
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
        if (!request.query) {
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
    <section aria-labelledby="agent-performance-heading" className="space-y-5">
      <div className="flex flex-wrap items-center gap-3">
        <h1 id="agent-performance-heading" className="page-title">
          Agent performance
        </h1>
        {report?.simulator && <Badge variant="secondary">Simulator data</Badge>}
      </div>
      <form
        className="flex flex-wrap items-end gap-3"
        onSubmit={(event) => {
          event.preventDefault();
          load(new URLSearchParams({ from, through, team }).toString());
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
        <label className="grid gap-2 text-sm">
          Team
          <Select
            aria-label="Team"
            value={team || "all"}
            onValueChange={(value) => setTeam(value === "all" ? "" : value)}
          >
            <SelectItem value="all">All teams</SelectItem>
            {teams.map((item) => (
              <SelectItem key={item.id} value={item.id}>
                {item.name}
              </SelectItem>
            ))}
          </Select>
        </label>
        <div className="flex w-full flex-wrap gap-2 lg:w-auto">
          <Button type="submit" disabled={loading}>
            Apply filters
          </Button>
          <Button
            type="button"
            variant="outline"
            disabled={loading}
            onClick={() => load(request.query)}
          >
            <RefreshCw size={15} /> Refresh report
          </Button>
        </div>
      </form>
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
        {loading ? (report ? "Refreshing report…" : "Loading report…") : ""}
      </p>
      {report && (
        <>
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div className="space-y-1 text-sm text-muted-foreground">
              <p>
                {report.from} through {report.through} · {report.timezone} ·
                Reporting began {report.reporting_started}
              </p>
              <p>
                Open now is a live snapshot. Unanswered counts assignments
                without an accepted reply by the end of the selected period.
              </p>
            </div>
            <label className="grid gap-2 text-sm">
              Search teammates
              <Input
                type="search"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Name or email"
              />
            </label>
          </div>
          <p
            id="metrics-scroll-hint"
            className="text-sm text-muted-foreground lg:sr-only"
          >
            Scroll the table sideways to see more metrics.
          </p>
          <div
            className="overflow-x-auto rounded-lg border"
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
                    <th
                      scope="row"
                      className="min-w-44 px-4 py-3 text-left font-medium"
                    >
                      {agent.name}
                      {agent.former && (
                        <span className="block text-xs text-muted-foreground">
                          Former teammate
                        </span>
                      )}
                    </th>
                    <td className="px-4 py-3 tabular-nums">
                      {(agent.active_seconds / 60).toFixed(1)} min
                    </td>
                    <td className="px-4 py-3 tabular-nums">{agent.assigned}</td>
                    <td className="px-4 py-3 tabular-nums">
                      {report.open_now[agent.agent_id] ?? 0}
                    </td>
                    <td className="px-4 py-3 tabular-nums">{agent.replied}</td>
                    <td className="px-4 py-3 tabular-nums">{agent.resolved}</td>
                    <td className="px-4 py-3 tabular-nums">
                      {agent.without_reply}
                    </td>
                    <td className="px-4 py-3 tabular-nums">
                      {elapsed(agent.first_reply_seconds)}
                    </td>
                    <td className="px-4 py-3 tabular-nums">
                      {agent.first_reply_samples}
                    </td>
                    <td className="px-4 py-3 tabular-nums">
                      {agent.unanswered}
                    </td>
                    <td className="px-4 py-3 tabular-nums">
                      {elapsed(agent.resolve_seconds)}
                    </td>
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
        </>
      )}
    </section>
  );
}
