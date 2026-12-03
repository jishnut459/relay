package support

import "testing"

func TestAutomationSimulationWaitsAndBranches(t *testing.T) {
	graph := automationGraph{
		Trigger: "keyword", Keyword: "Help", Start: "menu", Variables: []string{"reference"},
		Nodes: []automationNode{
			{ID: "menu", Kind: "choice", Mode: "buttons", Text: "Choose a topic", Choices: []automationChoice{{ID: "reference", Label: "Enter reference"}}},
			{ID: "ask", Kind: "ask", Text: "What's your reference?", Variable: "reference"},
			{ID: "check", Kind: "condition", Mode: "all", Checks: []automationCheck{{Kind: "equals", Variable: "reference", Value: "123"}}},
			{ID: "reply", Kind: "send", Text: "Found {{reference|unknown}}"},
			{ID: "team", Kind: "handoff", Team: "00000000-0000-0000-0000-000000000001"},
		},
		Edges: []automationEdge{{"menu", "reference", "ask"}, {"menu", "fallback", "team"}, {"ask", "next", "check"}, {"check", "yes", "reply"}, {"check", "no", "team"}, {"reply", "next", "menu"}},
	}
	if issues := graph.validate(); len(issues) != 0 {
		t.Fatalf("valid graph: %+v", issues)
	}
	if got := graph.simulate("help me", true, true, nil); got.Outcome != "skipped" {
		t.Fatalf("not exact: %+v", got)
	}
	if got := graph.simulate(" HELP ", false, true, []automationReply{{Text: "Enter reference"}}); got.Outcome != "handoff" {
		t.Fatalf("typed fallback: %+v", got)
	}
	got := graph.simulate(" HELP ", false, true, []automationReply{{Choice: "reference"}, {Text: "123"}})
	if got.Outcome != "waiting" || got.Waiting != "menu" || got.Variables["reference"] != "123" || len(got.Outputs) != 4 || got.Outputs[2].Text != "Found 123" {
		t.Fatalf("recognized selection: %+v", got)
	}
	resumed := graph.evaluate("ask", true, true, map[string]string{}, []automationReply{{Text: "unrecognized reference"}})
	if resumed.Outcome != "handoff" || len(resumed.Outputs) != 0 {
		t.Fatalf("resumed prompt repeated: %+v", resumed)
	}
}

func TestAutomationRejectsInvalidGraphs(t *testing.T) {
	for name, graph := range map[string]automationGraph{
		"missing destination": {Trigger: "welcome", Start: "a", Nodes: []automationNode{{ID: "a", Kind: "send", Text: "Hello"}}},
		"instant loop":        {Trigger: "welcome", Start: "a", Nodes: []automationNode{{ID: "a", Kind: "send", Text: "Hello"}}, Edges: []automationEdge{{"a", "next", "a"}}},
		"undefined variable":  {Trigger: "welcome", Start: "a", Nodes: []automationNode{{ID: "a", Kind: "send", Text: "Hi {{name|there}}"}, {ID: "end", Kind: "end"}}, Edges: []automationEdge{{"a", "next", "end"}}},
		"invalid buttons":     {Trigger: "welcome", Start: "a", Nodes: []automationNode{{ID: "a", Kind: "choice", Text: "Pick", Mode: "buttons", Choices: []automationChoice{{ID: "fallback", Label: "Reserved"}}}}},
	} {
		t.Run(name, func(t *testing.T) {
			if len(graph.validate()) == 0 {
				t.Fatal("invalid graph accepted")
			}
		})
	}
}

func TestAutomationInteractivePayload(t *testing.T) {
	for _, mode := range []string{"buttons", "list"} {
		expected := "button"
		if mode == "list" {
			expected = "list"
		}
		payload := interactivePayload(automationOutput{Mode: mode, Text: "Pick one", Choices: []automationChoice{{ID: "orders", Label: "Orders"}}})
		if payload["type"] != expected || payload["action"] == nil {
			t.Fatalf("%s payload: %+v", mode, payload)
		}
	}
}
