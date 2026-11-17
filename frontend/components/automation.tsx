"use client";
import { useCallback, useEffect, useState } from "react";
import {
  ReactFlow,
  Background,
  Controls,
  Position,
  type NodeChange,
  type Connection,
  type Node as FlowNode,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import {
  Play,
  Plus,
  Save,
  Upload,
  Workflow,
  RotateCcw,
  Trash2,
} from "lucide-react";
import { Select, SelectItem } from "@/components/ui/select";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  Card,
  CardHeader,
  CardTitle,
  CardDescription,
  CardContent,
} from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { api } from "@/lib/api";
type BotNode = {
  id: string;
  type: string;
  text?: string;
  next?: string;
  else?: string;
  rule?: string;
  match?: string;
  options?: { label: string; next: string }[];
  x?: number;
  y?: number;
};
type Graph = { nodes: BotNode[] };
type Step = {
  node: string;
  messages: string[];
  done: boolean;
  handover: boolean;
};
type Run = (fn: () => Promise<void>) => Promise<void>;
const menu: Graph = {
  nodes: [
    { id: "start", type: "start", next: "menu", x: 0, y: 0 },
    {
      id: "menu",
      type: "choice",
      text: "Welcome! How can we help? Reply with an option below.",
      options: [
        { label: "Opening hours", next: "hours" },
        { label: "Talk to a person", next: "human" },
      ],
      x: 240,
      y: 0,
    },
    {
      id: "hours",
      type: "message",
      text: "We are open Monday–Friday, 9am–5pm.",
      next: "human",
      x: 480,
      y: 0,
    },
    {
      id: "human",
      type: "handover",
      text: "A teammate will be with you shortly.",
      x: 720,
      y: 150,
    },
  ],
};
const hours: Graph = {
  nodes: [
    { id: "start", type: "start", next: "hours", x: 0, y: 0 },
    {
      id: "hours",
      type: "condition",
      rule: "business_hours",
      next: "human",
      else: "closed",
      x: 240,
      y: 0,
    },
    {
      id: "closed",
      type: "message",
      text: "We are open Monday–Friday, 9am–5pm. We’ll reply when we return.",
      x: 480,
      y: 160,
    },
    {
      id: "human",
      type: "handover",
      text: "Connecting you to our team.",
      x: 480,
      y: 0,
    },
  ],
};
export function Automation({
  base,
  admin,
  run,
  busy,
}: {
  base: string;
  admin: boolean;
  run: Run;
  busy: boolean;
}) {
  const [graph, setGraph] = useState<Graph>(menu),
    [measurements, setMeasurements] = useState<
      Record<string, { width: number; height: number }>
    >({}),
    [selected, setSelected] = useState("menu"),
    [published, setPublished] = useState<string | null>(null),
    [notice, setNotice] = useState(""),
    [input, setInput] = useState(""),
    [step, setStep] = useState<Step | null>(null),
    [transcript, setTranscript] = useState<string[]>([]),
    [kind, setKind] = useState("message"),
    [at, setAt] = useState("2026-11-12T10:00"),
    [zone, setZone] = useState("Asia/Kolkata"),
    [loading, setLoading] = useState(true);
  useEffect(() => {
    api<{ graph: Graph; published: string | null }>(`${base}/workflow`)
      .then((r) => {
        setGraph(r.graph);
        setPublished(r.published);
      })
      .catch((e) => setNotice(e.message))
      .finally(() => setLoading(false));
  }, [base]);
  const n = graph.nodes.find((n) => n.id === selected);
  const change = (patch: Partial<BotNode>) => {
    setGraph((g) => ({
      nodes: g.nodes.map((n) => (n.id === selected ? { ...n, ...patch } : n)),
    }));
    setNotice("Unpublished changes");
  };
  const nodes: FlowNode[] = graph.nodes.map((n, i) => ({
    id: n.id,
    sourcePosition: Position.Right,
    targetPosition: Position.Left,
    measured: measurements[n.id],
    position: { x: n.x ?? i * 240, y: n.y ?? 0 },
    data: {
      label: (
        <div className="text-left">
          <span className="text-[9px] tracking-wider uppercase text-muted-foreground">
            {n.type === "start" ? "WHEN A CUSTOMER WRITES" : n.type}
          </span>
          <p className="font-semibold mt-1 text-sm truncate">
            {n.text?.slice(0, 35) || n.rule || n.id}
          </p>
          {n.type === "choice" && (
            <p className="text-[10px] mt-1 text-muted-foreground">
              {n.options?.map((o) => o.label).join(" · ")}
            </p>
          )}
        </div>
      ),
    },
    selected: n.id === selected,
    style: {
      width: 210,
      background:
        n.type === "start"
          ? "#e8f7ed"
          : n.type === "handover"
            ? "#fff4dc"
            : "white",
    },
  }));
  const edges = graph.nodes.flatMap((n) =>
    [
      { to: n.next, label: n.type === "condition" ? "Yes" : "" },
      { to: n.else, label: "No" },
      ...(n.options || []).map((o) => ({ to: o.next, label: o.label })),
    ]
      .filter((e) => e.to)
      .map((e, i) => ({
        id: `${n.id}-${i}`,
        source: n.id,
        target: e.to!,
        label: e.label,
        animated: n.type === "start",
        style: { stroke: "#82b59c", strokeWidth: 1.5 },
        labelStyle: { fontSize: 10 },
      })),
  );
  const onNodesChange = useCallback((changes: NodeChange[]) => {
    // Keep React Flow's measured sizes across controlled-node renders. Dropping
    // these resets handle bounds and leaves nodes hidden after initialization.
    setMeasurements((old) => {
      const next = { ...old };
      for (const c of changes) {
        if (c.type === "dimensions" && c.dimensions) next[c.id] = c.dimensions;
      }
      return next;
    });
    setGraph((g) => {
      return {
        nodes: g.nodes.map((n) => {
          const updated = changes.find(
            (c) => c.type === "position" && c.id === n.id,
          );
          return updated?.type === "position" && updated.position
            ? { ...n, x: updated.position.x, y: updated.position.y }
            : n;
        }),
      };
    });
  }, []);
  const onConnect = (c: Connection) => {
    if (!admin) return;
    setGraph((g) => ({
      nodes: g.nodes.map((n) =>
        n.id === c.source ? { ...n, next: c.target || "" } : n,
      ),
    }));
    setNotice("Unpublished changes");
  };
  const target = (field: "next" | "else", label: string) => (
    <label className="block space-y-2">
      {label}
      <Select
        className="w-full"
        value={n?.[field] || ""}
        disabled={!admin}
        onValueChange={(value) => change({ [field]: value })}
      >
        <SelectItem value="">End flow</SelectItem>
        {graph.nodes
          .filter((x) => x.id !== n?.id)
          .map((x) => (
            <SelectItem key={x.id} value={x.id}>
              {x.id} · {x.type}
            </SelectItem>
          ))}
      </Select>
    </label>
  );
  const save = async () => {
    await api(`${base}/workflow`, "PUT", graph);
    setNotice("Draft saved. Publish to make it active.");
  };
  const simulate = () =>
    run(async () => {
      const out = await api<Step>(`${base}/workflow/simulate`, "POST", {
        graph,
        node: step?.node || "",
        input,
        at: new Date(at + "Z").toISOString(),
        timezone: zone,
      });
      setTranscript((old) => [
        ...old,
        ...(input ? [`You: ${input}`] : []),
        ...out.messages.map((m) => `Bot: ${m}`),
        ...(out.handover ? ["→ Handed over to your team"] : []),
      ]);
      setStep(out);
      setInput("");
    });
  if (loading)
    return (
      <p className="text-sm text-muted-foreground">Loading your workflow…</p>
    );
  return (
    <div className="automation-page space-y-5">
      {!admin && (
        <p role="status" className="rounded-lg border bg-muted p-4 text-sm">
          You have agent access. Only workspace owners and admins can edit or
          publish workflows. You can view the flow and run the simulator.
        </p>
      )}
      <div className="workflow-toolbar flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-white p-4">
        <div className="flex items-center gap-3">
          <Badge variant={published ? "secondary" : "outline"}>
            {published ? "Published version active" : "Draft only"}
          </Badge>
          <Select
            aria-label="Starter template"
            defaultValue=""
            disabled={!admin}
            onValueChange={(value) => {
              if (value) {
                setGraph(structuredClone(value === "hours" ? hours : menu));
                setSelected("start");
                setStep(null);
                setTranscript([]);
                setNotice("Template loaded. Save and publish to activate.");
              }
            }}
          >
            <SelectItem value="">Choose a starter template</SelectItem>
            <SelectItem value="menu">Welcome & menu</SelectItem>
            <SelectItem value="hours">Business hours</SelectItem>
          </Select>
        </div>
        <div className="flex gap-2">
          <Button
            variant="outline"
            disabled={busy || !admin}
            onClick={() => run(save)}
          >
            <Save size={15} />
            Save draft
          </Button>
          <Button
            disabled={busy || !admin}
            onClick={() =>
              run(async () => {
                await save();
                const v = await api<{ id: string }>(
                  `${base}/workflow/publish`,
                  "POST",
                  {},
                );
                setPublished(v.id);
                setNotice(
                  "Workflow published. New conversations will use this version.",
                );
              })
            }
          >
            <Upload size={15} />
            Publish workflow
          </Button>
        </div>
      </div>
      {notice && (
        <p role="status" className="text-sm text-primary">
          {notice}
        </p>
      )}
      <div className="grid xl:grid-cols-[1fr_300px] gap-5">
        <Card className="overflow-hidden gap-0 py-0">
          <div className="workflow-canvas-toolbar p-4 border-b flex items-center gap-3">
            <Workflow size={16} className="text-primary" />
            <h2 className="font-medium text-sm flex-1">
              Your conversation flow
            </h2>
            <Select
              aria-label="New node type"
              value={kind}
              disabled={!admin}
              onValueChange={(value) => setKind(value)}
              className="max-w-32 py-1"
            >
              <SelectItem value="message">Message</SelectItem>
              <SelectItem value="choice">Choice</SelectItem>
              <SelectItem value="condition">Condition</SelectItem>
              <SelectItem value="handover">Handover</SelectItem>
            </Select>
            <Button
              size="sm"
              variant="outline"
              disabled={!admin || graph.nodes.length >= 30}
              onClick={() => {
                const id = `node_${crypto.randomUUID().slice(0, 8)}`;
                setGraph((g) => ({
                  nodes: [
                    ...g.nodes,
                    {
                      id,
                      type: kind,
                      text: kind === "message" ? "Your message" : "",
                      rule: kind === "condition" ? "contains" : undefined,
                      options:
                        kind === "choice"
                          ? [
                              { label: "Option 1", next: "" },
                              { label: "Option 2", next: "" },
                            ]
                          : undefined,
                      x: 100,
                      y: 220,
                    },
                  ],
                }));
                setSelected(id);
                setNotice("Connect the new node before publishing.");
              }}
            >
              <Plus size={14} />
              Add
            </Button>
          </div>
          <div style={{ height: 430 }}>
            <ReactFlow
              nodes={nodes}
              edges={edges}
              onNodesChange={onNodesChange}
              onConnect={onConnect}
              onNodeClick={(_, n) => setSelected(n.id)}
              nodesDraggable={admin}
              nodesConnectable={admin}
              fitView
              minZoom={0.3}
              maxZoom={1.5}
              deleteKeyCode={null}
            >
              <Background color="#d8e5dc" gap={20} />
              <Controls showInteractive={false} />
            </ReactFlow>
          </div>
          <p className="px-4 py-3 border-t text-xs text-muted-foreground">
            Select a node to edit it. Drag nodes to arrange your flow. Set
            choice and condition routes in the inspector.
          </p>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Node details</CardTitle>
            <CardDescription>
              {n ? `${n.type} · ${n.id}` : "Select a node to edit"}
            </CardDescription>
          </CardHeader>
          {n && (
            <CardContent className="space-y-4">
              {["message", "choice", "handover"].includes(n.type) && (
                <label className="block space-y-2">
                  {n.type === "choice" ? "Question" : "Message"}
                  <Textarea
                    value={n.text || ""}
                    onChange={(e) => change({ text: e.target.value })}
                    maxLength={4096}
                    disabled={!admin}
                  />
                </label>
              )}
              {n.type === "condition" && (
                <>
                  <label className="block space-y-2">
                    Rule
                    <Select
                      className="w-full"
                      value={n.rule}
                      disabled={!admin}
                      onValueChange={(value) => change({ rule: value })}
                    >
                      <SelectItem value="contains">Message contains</SelectItem>
                      <SelectItem value="business_hours">
                        Within business hours
                      </SelectItem>
                    </Select>
                  </label>
                  {n.rule === "contains" && (
                    <Input
                      aria-label="Match text"
                      placeholder="Text to match"
                      value={n.match || ""}
                      maxLength={200}
                      disabled={!admin}
                      onChange={(e) => change({ match: e.target.value })}
                    />
                  )}
                </>
              )}
              {!["choice", "handover"].includes(n.type) &&
                target(
                  "next",
                  n.type === "condition" ? "When true" : "Next node",
                )}
              {n.type === "condition" && target("else", "When false")}
              {n.type === "choice" && (
                <div className="space-y-3">
                  {n.options?.map((o, i) => (
                    <div key={i} className="rounded-lg border p-3 space-y-2">
                      <Input
                        aria-label={`Option ${i + 1} label`}
                        value={o.label}
                        maxLength={100}
                        disabled={!admin}
                        onChange={(e) =>
                          change({
                            options: n.options?.map((x, j) =>
                              i === j ? { ...x, label: e.target.value } : x,
                            ),
                          })
                        }
                      />
                      <Select
                        aria-label={`Option ${i + 1} route`}
                        className="w-full"
                        value={o.next}
                        disabled={!admin}
                        onValueChange={(value) =>
                          change({
                            options: n.options?.map((x, j) =>
                              i === j ? { ...x, next: value } : x,
                            ),
                          })
                        }
                      >
                        <SelectItem value="">Choose next node</SelectItem>
                        {graph.nodes
                          .filter((x) => x.id !== n.id)
                          .map((x) => (
                            <SelectItem key={x.id} value={x.id}>
                              {x.id}
                            </SelectItem>
                          ))}
                      </Select>
                    </div>
                  ))}
                </div>
              )}
              {admin && n.type !== "start" && (
                <Button
                  variant="ghost"
                  size="sm"
                  className="text-destructive"
                  onClick={() => {
                    setGraph((g) => ({
                      nodes: g.nodes.filter((x) => x.id !== n.id),
                    }));
                    setSelected("start");
                    setNotice(
                      "Node removed. Update any references before publishing.",
                    );
                  }}
                >
                  <Trash2 size={14} />
                  Remove node
                </Button>
              )}
            </CardContent>
          )}
        </Card>
      </div>
      <Card>
        <CardHeader>
          <CardTitle className="text-base flex items-center gap-2">
            <Play size={16} className="text-primary" />
            Try your conversation
          </CardTitle>
          <CardDescription>
            Test the draft before publishing. This simulator uses the UTC time
            below and sends no messages.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <div className="grid md:grid-cols-[1fr_1fr_auto] gap-3 mb-4">
            <label className="space-y-2">
              Test time (UTC)
              <Input
                type="datetime-local"
                value={at}
                onChange={(e) => setAt(e.target.value)}
              />
            </label>
            <label className="space-y-2">
              Business timezone
              <Input value={zone} onChange={(e) => setZone(e.target.value)} />
            </label>
            <Button
              variant="outline"
              className="self-end"
              onClick={() => {
                setStep(null);
                setTranscript([]);
                setInput("");
              }}
            >
              <RotateCcw size={14} />
              Restart
            </Button>
          </div>
          <div
            className="bg-muted rounded-lg p-4 min-h-24 max-h-72 overflow-auto space-y-3 text-sm whitespace-pre-wrap"
            aria-live="polite"
          >
            {transcript.length ? (
              transcript.map((t, i) => <p key={i}>{t}</p>)
            ) : (
              <p className="text-muted-foreground">Press Run to begin.</p>
            )}
          </div>
          <form
            className="flex gap-3 mt-4"
            onSubmit={(e) => {
              e.preventDefault();
              simulate();
            }}
          >
            <Input
              aria-label="Simulator reply"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder={
                step?.done
                  ? "Flow finished. Restart to try again."
                  : "Reply with a menu option…"
              }
              disabled={step?.done}
            />
            <Button disabled={busy || step?.done}>
              Run <Play size={13} />
            </Button>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}
