"use client";

import {
  Background,
  Controls,
  Handle,
  Position,
  type Node,
  type NodeProps,
  useUpdateNodeInternals,
  ReactFlow,
  ReactFlowProvider,
  useReactFlow,
  useNodesInitialized,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import { useEffect, useRef, useState } from "react";
import { api, type Team } from "@/lib/api";
import {
  block,
  kinds,
  ports,
  starter,
  starters,
  step,
  triggers,
  type Graph,
  type Kind,
  type Step,
} from "./automation-starters";

type Draft = {
  id: string;
  name: string;
  revision: number;
  graph: Graph;
  status: string;
  last_outcome?: string;
  last_reason?: string;
};
type Reply = { text: string; choice: string };
type Result = {
  status?: string;
  errors?: { step: string; message: string }[];
  trace?: {
    path: string[];
    outputs: {
      step: string;
      text: string;
      choices?: { id: string; label: string }[];
    }[];
    outcome: string;
    variables: Record<string, string>;
    team?: string;
  };
};

type CanvasNode = Node<
  { step: Step; start: boolean; outcome: "error" | "taken" | "" },
  "automation"
>;

function portLabel(node: Step | undefined, port: string) {
  return (
    node?.choices.find((choice) => choice.id === port)?.label ??
    ((
      {
        yes: "Yes",
        no: "No",
        fallback: "Typed or unrecognized reply",
        next: "Next",
      } as Record<string, string>
    )[port] ||
      port)
  );
}

function CanvasStep({ id, data, selected }: NodeProps<CanvasNode>) {
  const { step, outcome, start } = data;
  const exits = ports(step);
  const handles = exits.join(",");
  const update = useUpdateNodeInternals();
  useEffect(() => {
    update(id);
  }, [id, handles, update]);
  return (
    <div
      className={[
        "min-w-36 max-w-60 rounded-lg border bg-card p-3 text-sm shadow-sm",
        selected ? "ring-2 ring-primary" : "",
        outcome === "taken" ? "border-emerald-600" : "",
        outcome === "error" ? "border-red-600" : "",
      ].join(" ")}
    >
      <Handle type="target" position={Position.Left} />
      <p className="font-medium">{kinds[step.kind]}</p>
      {start && <span className="text-xs text-muted-foreground">Start</span>}
      {step.text && (
        <p className="truncate text-muted-foreground">{step.text}</p>
      )}
      {exits.map((port) => (
        <div className="relative mt-1 pr-2 text-right text-xs" key={port}>
          {portLabel(step, port)}
          <Handle
            type="source"
            position={Position.Right}
            id={port}
            style={{ right: -15 }}
          />
        </div>
      ))}
    </div>
  );
}
const canvasTypes = { automation: CanvasStep };
const fitOptions = { padding: 0.22, maxZoom: 1.1 };
export function Automations({ workspace }: { workspace: string }) {
  const base = "/workspaces/" + workspace;
  const path = base + "/automations";
  const [drafts, setDrafts] = useState<Draft[]>([]);
  const [teams, setTeams] = useState<Team[]>([]);
  const [opened, setOpened] = useState<Draft>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(true);
  const [starterName, setStarterName] = useState(starters[0]);
  useEffect(() => {
    let active = true;
    Promise.all([api<Draft[]>(path), api<Team[]>(base + "/teams")])
      .then(([rows, teamRows]) => {
        if (active) {
          setDrafts(rows ?? []);
          setTeams(teamRows);
        }
      })
      .catch((err: Error) => {
        if (active) setError(err.message);
      })
      .finally(() => {
        if (active) setBusy(false);
      });
    return () => {
      active = false;
    };
  }, [path, base]);
  async function create() {
    setBusy(true);
    setError("");
    try {
      const draft = await api<Draft>(path, "POST", {
        name:
          starterName === "Blank flow" ? "Untitled automation" : starterName,
        graph: starter(
          starterName,
          teams.find((team) => team.is_default)?.id ?? "",
        ),
      });
      setDrafts((rows) => [...rows, draft]);
      setOpened(draft);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function open(id: string) {
    setBusy(true);
    setError("");
    try {
      setOpened(await api<Draft>(path + "/" + id));
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }
  if (opened)
    return (
      <ReactFlowProvider>
        <Editor
          initial={opened}
          path={path + "/" + opened.id}
          teams={teams}
          onExit={(draft) => {
            setDrafts((rows) =>
              rows.map((row) => (row.id === draft.id ? draft : row)),
            );
            setOpened(undefined);
            void api<Draft[]>(path)
              .then((rows) => setDrafts(rows ?? []))
              .catch((err: Error) => setError(err.message));
          }}
        />
      </ReactFlowProvider>
    );
  return (
    <section className="automation-editor p-6 space-y-4">
      <div className="flex flex-wrap items-end gap-3">
        <label>
          Starter{" "}
          <select
            value={starterName}
            onChange={(e) => setStarterName(e.target.value)}
          >
            {starters.map((name) => (
              <option key={name}>{name}</option>
            ))}
          </select>
        </label>
        <button disabled={busy} onClick={create}>
          Create automation
        </button>
      </div>
      {error && <p role="alert">{error}</p>}
      {busy && <p role="status">Loading automations…</p>}
      <ul className="divide-y rounded-lg border">
        {drafts.map((d) => (
          <li key={d.id} className="flex flex-wrap items-center gap-4 p-4">
            <button onClick={() => open(d.id)} disabled={busy}>
              {d.name}
            </button>
            <span>{triggers[d.graph.trigger as keyof typeof triggers]}</span>
            <span className="capitalize">{d.status}</span>
            <span>
              {[d.last_outcome, d.last_reason].filter(Boolean).join(" · ") ||
                "No runs yet"}
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}

function Editor({
  initial,
  path,
  teams,
  onExit,
}: {
  initial: Draft;
  path: string;
  teams: Team[];
  onExit: (draft: Draft) => void;
}) {
  const initialGraph = {
    ...initial.graph,
    nodes: (initial.graph.nodes ?? []).map((n) => ({
      ...n,
      choices: n.choices ?? [],
      checks: n.checks ?? [],
    })),
    edges: initial.graph.edges ?? [],
    variables: initial.graph.variables ?? [],
  };
  const [status, setStatus] = useState(initial.status);
  const [actionError, setActionError] = useState("");
  const [name, setName] = useState(initial.name);
  const [graph, setGraph] = useState(initialGraph);
  const [selected, select] = useState(initialGraph.start);
  const undo = useRef<Graph[]>([]);
  const redo = useRef<Graph[]>([]);
  const saved = useRef({ ...initial, graph: initialGraph });
  const pending = useRef<Promise<Draft> | null>(null);
  const [saving, setSaving] = useState(false);
  const [stale, setStale] = useState(false);
  const [error, setError] = useState("");
  const [sample, setSample] = useState("");
  const [time, setTime] = useState("");
  const [opened, setOpened] = useState(true);
  const [reply, setReply] = useState("");
  const [showTest, setShowTest] = useState(false);
  const testButton = useRef<HTMLButtonElement>(null);
  const previewHeading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (showTest) previewHeading.current?.focus();
  }, [showTest]);
  const [insertVariable, setInsertVariable] = useState("");
  const [fallbackText, setFallbackText] = useState("");
  const [replies, setReplies] = useState<Reply[]>([]);
  const [result, setResult] = useState<Result>();
  const [testing, setTesting] = useState(false);
  const flow = useReactFlow();
  const nodesInitialized = useNodesInitialized();
  const fitted = useRef(initialGraph.nodes.length === 0);
  useEffect(() => {
    if (!nodesInitialized || fitted.current) return;
    const frame = requestAnimationFrame(() => {
      fitted.current = true;
      void flow.fitView(fitOptions);
    });
    return () => cancelAnimationFrame(frame);
  }, [flow, nodesInitialized]);
  const node = graph.nodes.find((n) => n.id === selected);
  const dirty = graph !== saved.current.graph || name !== saved.current.name;

  async function save() {
    if (pending.current) await pending.current;
    if (saved.current.graph === graph && saved.current.name === name)
      return saved.current;
    setSaving(true);
    const request = api<Draft>(path, "PUT", {
      revision: saved.current.revision,
      name,
      graph,
    }).then((draft) => {
      saved.current = { ...draft, name, graph };
      return saved.current;
    });
    pending.current = request;
    try {
      await request;
      setError("");
      return saved.current;
    } catch (err) {
      setError((err as Error).message);
      setStale((err as { status?: number }).status === 409);
      throw err;
    } finally {
      pending.current = null;
      setSaving(false);
    }
  }

  useEffect(() => {
    if (!dirty || saving || error || stale) return;
    const timeout = setTimeout(() => {
      void save().catch(() => {});
    }, 650);
    return () => clearTimeout(timeout);
  });

  function edit(next: Graph) {
    undo.current.push(graph);
    redo.current = [];
    setGraph(next);
    setResult(undefined);
  }
  function history(source: Graph[], target: Graph[]) {
    const next = source.pop();
    if (!next) return;
    target.push(graph);
    setGraph(next);
    setResult(undefined);
  }
  function patch(changes: Partial<Step>) {
    if (!node) return;
    const next = { ...node, ...changes };
    edit({
      ...graph,
      nodes: graph.nodes.map((n) => (n.id === node.id ? next : n)),
      edges: graph.edges.filter(
        (e) => e.from !== node.id || ports(next).includes(e.port),
      ),
    });
  }
  function connect(from: string, port: string, to: string) {
    edit({
      ...graph,
      edges: [
        ...graph.edges.filter((e) => e.from !== from || e.port !== port),
        ...(to ? [{ from, port, to }] : []),
      ],
    });
  }
  function insert(
    type: string,
    position = {
      x: 40 + graph.nodes.length * 25,
      y: 60 + graph.nodes.length * 45,
    },
  ) {
    const team = teams.find((t) => t.is_default)?.id ?? "";
    const single = Object.hasOwn(kinds, type) ? step(type as Kind) : undefined;
    const add = single
      ? {
          ...graph,
          start: single.id,
          nodes: [single],
          edges: [],
          variables: [],
        }
      : block(type, team, graph.variables);
    if (graph.nodes.length + add.nodes.length > 100) return;
    edit({
      ...graph,
      start: graph.start || add.start,
      variables: [...new Set([...graph.variables, ...add.variables])],
      nodes: [
        ...graph.nodes,
        ...add.nodes.map((n) => ({
          ...n,
          x: n.x + position.x,
          y: n.y + position.y,
        })),
      ],
      edges: [...graph.edges, ...add.edges],
    });
    select(add.start);
  }
  function reorder(offset: number) {
    const index = graph.nodes.findIndex((n) => n.id === selected);
    const next = [...graph.nodes];
    if (!node || !next[index + offset]) return;
    next.splice(index, 1);
    next.splice(index + offset, 0, node);
    edit({ ...graph, nodes: next });
  }
  async function simulate(next: Reply[]) {
    setTesting(true);
    setActionError("");
    try {
      const draft = await save();
      const response = await api<Result>(path + "/simulate", "POST", {
        revision: draft.revision,
        text: sample,
        opened,
        time: time ? new Date(time).toISOString() : null,
        replies: next,
      });
      setReplies(next);
      setResult(response);
    } catch (err) {
      setActionError((err as Error).message);
    } finally {
      setTesting(false);
    }
  }

  async function changeStatus(action: "publish" | "pause") {
    setTesting(true);
    setActionError("");
    try {
      const draft = await save();
      const response = await api<Result>(path + "/" + action, "POST", {
        revision: draft.revision,
      });
      if (response.errors) setResult(response);
      if (response.status) {
        saved.current = { ...saved.current, status: response.status };
        setStatus(response.status);
      }
    } catch (err) {
      setActionError((err as Error).message);
    } finally {
      setTesting(false);
    }
  }

  const palette = [
    ...Object.keys(kinds),
    "FAQ menu",
    "Collect a reference number",
  ];
  return (
    <section className="automation-editor space-y-3 p-4">
      <div className="flex flex-wrap items-center gap-3">
        <button
          onClick={() => {
            if (!dirty && !saving) onExit(saved.current);
            else
              void save()
                .then(onExit)
                .catch(() => {});
          }}
          disabled={stale || saving}
        >
          All automations
        </button>
        <label>
          Name <input value={name} onChange={(e) => setName(e.target.value)} />
        </label>
        <button
          disabled={!undo.current.length}
          onClick={() => history(undo.current, redo.current)}
        >
          Undo
        </button>
        <button
          disabled={!redo.current.length}
          onClick={() => history(redo.current, undo.current)}
        >
          Redo
        </button>
        <button
          ref={testButton}
          aria-expanded={showTest}
          aria-controls={showTest ? "automation-test-panel" : undefined}
          onClick={() => setShowTest(!showTest)}
        >
          Test flow
        </button>
        <button
          disabled={testing || saving || stale}
          onClick={() => changeStatus("publish")}
        >
          {status === "live" ? "Publish update" : "Publish"}
        </button>
        {status === "live" && (
          <button
            disabled={testing || saving}
            onClick={() => changeStatus("pause")}
          >
            Pause
          </button>
        )}
        <span className="capitalize">{status}</span>
        <span role="status">
          {saving ? "Saving…" : dirty ? "Unsaved changes" : "Draft saved"}
        </span>
      </div>
      {actionError && <p role="alert">{actionError}</p>}
      {error && (
        <p role="alert">
          {error}{" "}
          {stale ? (
            <button onClick={() => onExit(saved.current)}>
              Return to automations
            </button>
          ) : (
            <button onClick={() => void save().catch(() => {})}>
              Retry save
            </button>
          )}
        </p>
      )}
      {result?.errors && (
        <ul
          className="space-y-1 rounded-lg border p-3"
          aria-label="Validation issues"
        >
          {result.errors.map((issue, i) => (
            <li key={i}>
              {issue.step ? (
                <button
                  onClick={() => {
                    select(issue.step);
                    setShowTest(false);
                  }}
                >
                  {issue.message}
                </button>
              ) : (
                issue.message
              )}
            </li>
          ))}
        </ul>
      )}
      <div className="grid gap-3 lg:grid-cols-[12rem_minmax(0,1fr)_18rem]">
        <aside className="space-y-2 rounded-lg border p-3">
          <h2 className="font-semibold">Add steps</h2>
          {palette.map((type) => (
            <button
              key={type}
              className="block"
              draggable
              onDragStart={(e) =>
                e.dataTransfer.setData("application/relay-step", type)
              }
              onClick={() => insert(type)}
            >
              {kinds[type as Kind] ?? type}
            </button>
          ))}
          <h2 className="font-semibold">Step list</h2>
          <ol className="space-y-1">
            {graph.nodes.map((n) => (
              <li key={n.id}>
                <button
                  aria-pressed={selected === n.id}
                  onClick={() => select(n.id)}
                >
                  {kinds[n.kind]}
                  {n.id === graph.start ? " (start)" : ""}
                  {n.text ? " · " + n.text.slice(0, 28) : ""}
                </button>
              </li>
            ))}
          </ol>
        </aside>
        <div
          className="h-[480px] rounded-lg border"
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault();
            const type = e.dataTransfer.getData("application/relay-step");
            if (palette.includes(type))
              insert(
                type,
                flow.screenToFlowPosition({ x: e.clientX, y: e.clientY }),
              );
          }}
        >
          <ReactFlow<CanvasNode>
            nodeTypes={canvasTypes}
            nodes={graph.nodes.map((n) => ({
              id: n.id,
              position: { x: n.x, y: n.y },
              type: "automation",
              selected: n.id === selected,
              data: {
                step: n,
                start: n.id === graph.start,
                outcome: result?.errors?.some((issue) => issue.step === n.id)
                  ? "error"
                  : result?.trace?.path.includes(n.id)
                    ? "taken"
                    : "",
              },
            }))}
            edges={graph.edges.map((e) => ({
              id: e.from + "/" + e.port,
              source: e.from,
              target: e.to,
              sourceHandle: e.port,
              label: portLabel(
                graph.nodes.find((n) => n.id === e.from),
                e.port,
              ),
              animated: Boolean(
                result?.trace?.path.some(
                  (id, i, ids) => id === e.from && ids[i + 1] === e.to,
                ),
              ),
            }))}
            onNodeClick={(_, n) => select(n.id)}
            onNodeDragStop={(_, n) =>
              edit({
                ...graph,
                nodes: graph.nodes.map((item) =>
                  item.id === n.id ? { ...item, ...n.position } : item,
                ),
              })
            }
            onConnect={({ source, sourceHandle, target }) => {
              if (sourceHandle) connect(source, sourceHandle, target);
            }}
            deleteKeyCode={null}
          >
            <Background />
            <Controls fitViewOptions={fitOptions} />
          </ReactFlow>
        </div>
        {showTest ? (
          <section
            id="automation-test-panel"
            aria-labelledby="automation-test-title"
            className="min-w-0 space-y-3 rounded-lg border bg-muted p-3 lg:max-h-[480px] lg:overflow-y-auto"
            onKeyDown={(event) => {
              if (event.key === "Escape") {
                setShowTest(false);
                testButton.current?.focus();
              }
            }}
          >
            <h2
              id="automation-test-title"
              ref={previewHeading}
              tabIndex={-1}
              className="font-semibold"
            >
              Phone preview
            </h2>
            <button
              onClick={() => {
                setShowTest(false);
                testButton.current?.focus();
              }}
            >
              Close preview
            </button>
            <label className="block">
              Sample message{" "}
              <input
                value={sample}
                onChange={(e) => setSample(e.target.value)}
              />
            </label>
            <label className="block">
              Test time{" "}
              <input
                type="datetime-local"
                value={time}
                onChange={(e) => setTime(e.target.value)}
              />
            </label>
            <label className="block">
              <input
                type="checkbox"
                checked={opened}
                onChange={(e) => setOpened(e.target.checked)}
              />{" "}
              New or reopened chat
            </label>
            <button disabled={testing || stale} onClick={() => simulate([])}>
              Test saved draft
            </button>
            {result?.trace && (
              <>
                {result.trace.outputs.map((out, index) => (
                  <p key={index} className="rounded-lg bg-background p-2">
                    {out.text}
                  </p>
                ))}
                <p role="status">
                  {result.trace.outcome}
                  {result.trace.team &&
                    " · " +
                      (teams.find((t) => t.id === result.trace?.team)?.name ??
                        "")}
                </p>
                <dl>
                  {Object.entries(result.trace.variables).map(
                    ([key, value]) => (
                      <div key={key}>
                        <dt>{key}</dt>
                        <dd>{value}</dd>
                      </div>
                    ),
                  )}
                </dl>
                {result.trace.outcome === "waiting" && (
                  <div className="space-y-2">
                    {result.trace.outputs.at(-1)?.choices?.map((c) => (
                      <button
                        disabled={testing}
                        key={c.id}
                        onClick={() =>
                          simulate([
                            ...replies,
                            { choice: c.id, text: c.label },
                          ])
                        }
                      >
                        {c.label}
                      </button>
                    ))}
                    <label>
                      Typed reply{" "}
                      <input
                        value={reply}
                        onChange={(e) => setReply(e.target.value)}
                      />
                    </label>
                    <button
                      disabled={testing || !reply.trim()}
                      onClick={() => {
                        void simulate([
                          ...replies,
                          { text: reply, choice: "" },
                        ]);
                        setReply("");
                      }}
                    >
                      Send test reply
                    </button>
                  </div>
                )}
              </>
            )}
          </section>
        ) : null}
        <aside hidden={showTest} className="space-y-3 rounded-lg border p-3">
          <label className="block">
            Trigger{" "}
            <select
              value={graph.trigger}
              onChange={(e) => edit({ ...graph, trigger: e.target.value })}
            >
              {Object.entries(triggers).map(([id, label]) => (
                <option key={id} value={id}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          {graph.trigger === "keyword" && (
            <label>
              Exact keyword{" "}
              <input
                value={graph.keyword}
                onChange={(e) => edit({ ...graph, keyword: e.target.value })}
              />
            </label>
          )}
          <label className="block">
            Variables, separated by commas{" "}
            <input
              value={graph.variables.join(",")}
              onChange={(e) =>
                edit({ ...graph, variables: e.target.value.split(",") })
              }
            />
          </label>
          {node && (
            <>
              <h2 className="font-semibold">{kinds[node.kind]}</h2>
              <div className="flex flex-wrap gap-2">
                <button onClick={() => reorder(-1)}>Move earlier</button>
                <button onClick={() => reorder(1)}>Move later</button>
                <button onClick={() => edit({ ...graph, start: node.id })}>
                  Set as start
                </button>
                <button
                  onClick={() => {
                    edit({
                      ...graph,
                      start: graph.start === node.id ? "" : graph.start,
                      nodes: graph.nodes.filter((n) => n.id !== node.id),
                      edges: graph.edges.filter(
                        (e) => e.from !== node.id && e.to !== node.id,
                      ),
                    });
                    select("");
                  }}
                >
                  Remove step
                </button>
              </div>
              {["send", "ask", "set", "choice"].includes(node.kind) && (
                <label className="block">
                  {node.kind === "set" ? "Value" : "Message"}
                  <textarea
                    className="block w-full"
                    value={node.text}
                    onChange={(e) => patch({ text: e.target.value })}
                  />
                </label>
              )}
              {["send", "ask", "set", "choice"].includes(node.kind) &&
                graph.variables.some(Boolean) && (
                  <div className="space-y-2">
                    <label className="block">
                      Insert variable
                      <select
                        value={insertVariable}
                        onChange={(event) =>
                          setInsertVariable(event.target.value)
                        }
                      >
                        <option value="">Choose variable</option>
                        {graph.variables
                          .filter(Boolean)
                          .map((variable, index) => (
                            <option key={index}>{variable}</option>
                          ))}
                      </select>
                    </label>
                    <label className="block">
                      Fallback text
                      <input
                        value={fallbackText}
                        onChange={(event) =>
                          setFallbackText(event.target.value)
                        }
                      />
                    </label>
                    <button
                      disabled={
                        !insertVariable ||
                        !graph.variables.includes(insertVariable) ||
                        /[{}]/.test(fallbackText)
                      }
                      onClick={() => {
                        patch({
                          text:
                            node.text +
                            "{{" +
                            insertVariable +
                            "|" +
                            fallbackText +
                            "}}",
                        });
                        setFallbackText("");
                      }}
                    >
                      Insert into message
                    </button>
                  </div>
                )}
              {["ask", "set"].includes(node.kind) && (
                <label>
                  Save to variable{" "}
                  <select
                    value={node.variable}
                    onChange={(e) => patch({ variable: e.target.value })}
                  >
                    <option value="">Choose</option>
                    {graph.variables.filter(Boolean).map((v, i) => (
                      <option key={i}>{v}</option>
                    ))}
                  </select>
                </label>
              )}
              {node.kind === "handoff" && (
                <label>
                  Team{" "}
                  <select
                    value={node.team}
                    onChange={(e) => patch({ team: e.target.value })}
                  >
                    <option value="">Choose</option>
                    {teams.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.name}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              {node.kind === "choice" && (
                <>
                  <label>
                    Options{" "}
                    <select
                      value={node.mode}
                      onChange={(e) => patch({ mode: e.target.value })}
                    >
                      <option value="buttons">Buttons</option>
                      <option value="list">List</option>
                    </select>
                  </label>
                  {node.choices.map((c) => (
                    <div key={c.id}>
                      <label>
                        Choice title{" "}
                        <input
                          value={c.label}
                          onChange={(e) =>
                            patch({
                              choices: node.choices.map((item) =>
                                item.id === c.id
                                  ? { ...item, label: e.target.value }
                                  : item,
                              ),
                            })
                          }
                        />
                      </label>
                      <button
                        onClick={() =>
                          patch({
                            choices: node.choices.filter(
                              (item) => item.id !== c.id,
                            ),
                          })
                        }
                      >
                        Remove choice
                      </button>
                    </div>
                  ))}
                  <button
                    onClick={() =>
                      patch({
                        choices: [
                          ...node.choices,
                          {
                            id:
                              "choice_" +
                              crypto.randomUUID().replaceAll("-", ""),
                            label: "New choice",
                          },
                        ],
                      })
                    }
                  >
                    Add choice
                  </button>
                </>
              )}
              {node.kind === "condition" && (
                <>
                  <label>
                    Match{" "}
                    <select
                      value={node.mode}
                      onChange={(e) => patch({ mode: e.target.value })}
                    >
                      <option value="all">All checks</option>
                      <option value="any">Any check</option>
                    </select>
                  </label>
                  {node.checks.map((check, i) => {
                    const change = (update: Partial<typeof check>) =>
                      patch({
                        checks: node.checks.map((item, index) =>
                          index === i ? { ...item, ...update } : item,
                        ),
                      });
                    return (
                      <fieldset key={i} className="space-y-1">
                        <legend>Check {i + 1}</legend>
                        <select
                          aria-label="Check type"
                          value={check.kind}
                          onChange={(e) => change({ kind: e.target.value })}
                        >
                          <option value="equals">Equals</option>
                          <option value="contains">Contains</option>
                          <option value="inside_hours">
                            Within business hours
                          </option>
                          <option value="outside_hours">
                            Outside business hours
                          </option>
                        </select>
                        {["equals", "contains"].includes(check.kind) && (
                          <>
                            <select
                              aria-label="Check variable"
                              value={check.variable}
                              onChange={(e) =>
                                change({ variable: e.target.value })
                              }
                            >
                              <option value="">Choose variable</option>
                              {graph.variables.filter(Boolean).map((v, j) => (
                                <option key={j}>{v}</option>
                              ))}
                            </select>
                            <input
                              aria-label="Check value"
                              value={check.value}
                              onChange={(e) =>
                                change({ value: e.target.value })
                              }
                            />
                          </>
                        )}
                        <button
                          onClick={() =>
                            patch({
                              checks: node.checks.filter(
                                (_, index) => index !== i,
                              ),
                            })
                          }
                        >
                          Remove check
                        </button>
                      </fieldset>
                    );
                  })}
                  <button
                    onClick={() =>
                      patch({
                        checks: [
                          ...node.checks,
                          { kind: "equals", variable: "", value: "" },
                        ],
                      })
                    }
                  >
                    Add check
                  </button>
                </>
              )}
              {ports(node).map((port) => (
                <label className="block" key={port}>
                  {portLabel(node, port)} destination
                  <select
                    className="block w-full"
                    value={
                      graph.edges.find(
                        (e) => e.from === node.id && e.port === port,
                      )?.to ?? ""
                    }
                    onChange={(e) => connect(node.id, port, e.target.value)}
                  >
                    <option value="">Choose step</option>
                    {graph.nodes.map((n, i) => (
                      <option key={n.id} value={n.id}>
                        {i + 1}. {kinds[n.kind]} {n.text.slice(0, 32)}
                      </option>
                    ))}
                  </select>
                </label>
              ))}
            </>
          )}
        </aside>
      </div>
    </section>
  );
}
