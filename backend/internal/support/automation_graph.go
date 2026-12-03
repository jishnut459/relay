package support

import (
	"fmt"
	"regexp"
	"strings"
	"unicode/utf8"
)

type automationGraph struct {
	Trigger   string           `json:"trigger"`
	Keyword   string           `json:"keyword"`
	Start     string           `json:"start"`
	Variables []string         `json:"variables"`
	Nodes     []automationNode `json:"nodes"`
	Edges     []automationEdge `json:"edges"`
}

type automationNode struct {
	ID       string             `json:"id"`
	Kind     string             `json:"kind"`
	Text     string             `json:"text"`
	X        float64            `json:"x"`
	Y        float64            `json:"y"`
	Variable string             `json:"variable"`
	Mode     string             `json:"mode"`
	Team     string             `json:"team"`
	Choices  []automationChoice `json:"choices"`
	Checks   []automationCheck  `json:"checks"`
}

type automationChoice struct {
	ID    string `json:"id"`
	Label string `json:"label"`
}

type automationCheck struct {
	Kind     string `json:"kind"`
	Variable string `json:"variable"`
	Value    string `json:"value"`
}

type automationEdge struct {
	From string `json:"from"`
	Port string `json:"port"`
	To   string `json:"to"`
}

type automationError struct {
	Step    string `json:"step"`
	Message string `json:"message"`
}

var automationStepID = regexp.MustCompile(`^[a-zA-Z0-9_-]{1,128}$`)
var automationName = regexp.MustCompile(`^[a-zA-Z_][a-zA-Z0-9_]{0,63}$`)
var automationToken = regexp.MustCompile(`\{\{([^{}|]+)(?:\|([^{}]*))?\}\}`)

func (n automationNode) ports() []string {
	switch n.Kind {
	case "condition":
		return []string{"yes", "no"}
	case "choice":
		ports := []string{"fallback"}
		for _, choice := range n.Choices {
			ports = append(ports, choice.ID)
		}
		return ports
	case "end", "handoff":
		return nil
	default:
		return []string{"next"}
	}
}

func (n automationNode) waits() bool { return n.Kind == "ask" || n.Kind == "choice" }

func (g automationGraph) validate() []automationError {
	issues := []automationError{}
	add := func(id, message string) { issues = append(issues, automationError{id, message}) }
	if len(g.Nodes) > 100 || len(g.Edges) > 1100 || len(g.Variables) > 100 {
		return []automationError{{Message: "Flow exceeds the step, connection or variable limit"}}
	}
	switch g.Trigger {
	case "welcome", "after_hours":
	case "keyword":
		if strings.TrimSpace(g.Keyword) == "" {
			add("", "Enter an exact keyword")
		}
	default:
		add("", "Select a trigger")
	}
	vars := make(map[string]bool)
	for _, name := range g.Variables {
		if !automationName.MatchString(name) || vars[name] {
			add("", "Invalid or duplicate variable: "+name)
		}
		vars[name] = true
	}
	nodes := make(map[string]automationNode)
	destinations := make(map[[2]string]string)
	for _, n := range g.Nodes {
		if !automationStepID.MatchString(n.ID) || nodes[n.ID].ID != "" {
			add(n.ID, "Steps need unique IDs")
		}
		nodes[n.ID] = n
		switch n.Kind {
		case "send", "ask", "choice", "set", "condition", "handoff", "end":
		default:
			add(n.ID, "Unknown step type")
		}
		if n.Kind == "set" && utf8.RuneCountInString(n.Text) > 4096 {
			add(n.ID, "Enter a value of up to 4096 characters")
		}
		if n.Kind == "ask" || n.Kind == "set" {
			if !vars[n.Variable] {
				add(n.ID, "Choose a defined variable")
			}
		}
		for _, token := range automationToken.FindAllStringSubmatch(n.Text, -1) {
			if !vars[strings.TrimSpace(token[1])] {
				add(n.ID, "Undefined variable: "+token[1])
			}
		}
		if n.Kind == "send" || n.waits() {
			limit := 4096
			if n.Kind == "choice" {
				limit = 1024
			}
			if strings.TrimSpace(n.Text) == "" || utf8.RuneCountInString(n.Text) > limit {
				add(n.ID, fmt.Sprintf("Enter a message of up to %d characters", limit))
			}
		}
		if n.Kind == "choice" {
			limit, titleLimit := 3, 20
			if n.Mode == "list" {
				limit, titleLimit = 10, 24
			} else if n.Mode != "buttons" {
				add(n.ID, "Choose buttons or list")
			}
			if len(n.Choices) < 1 || len(n.Choices) > limit {
				add(n.ID, fmt.Sprintf("Add 1 to %d choices", limit))
			}
			ids, labels := map[string]bool{"fallback": true}, make(map[string]bool)
			for _, choice := range n.Choices {
				label := strings.TrimSpace(choice.Label)
				if !automationName.MatchString(choice.ID) || ids[choice.ID] || labels[label] || label == "" || utf8.RuneCountInString(label) > titleLimit {
					add(n.ID, "Choices need unique IDs and nonempty, distinct titles within the WhatsApp limit")
				}
				ids[choice.ID], labels[label] = true, true
			}
		}
		if n.Kind == "condition" {
			if (n.Mode != "all" && n.Mode != "any") || len(n.Checks) == 0 {
				add(n.ID, "Choose all or any and add at least one check")
			}
			for _, check := range n.Checks {
				switch check.Kind {
				case "inside_hours", "outside_hours":
				case "equals", "contains":
					if !vars[check.Variable] {
						add(n.ID, "Choose a defined variable for each variable check")
					}
				default:
					add(n.ID, "Unknown condition check")
				}
			}
		}
		if n.Kind == "handoff" && !uuid(n.Team) {
			add(n.ID, "Select a team")
		}
	}
	if nodes[g.Start].ID == "" {
		add("", "Choose a starting step")
	}
	for _, edge := range g.Edges {
		key := [2]string{edge.From, edge.Port}
		valid := false
		for _, port := range nodes[edge.From].ports() {
			if port == edge.Port {
				valid = true
			}
		}
		if !valid || nodes[edge.From].ID == "" || nodes[edge.To].ID == "" || destinations[key] != "" {
			add(edge.From, "Invalid or duplicate connection")
		}
		destinations[key] = edge.To
	}
	for _, n := range g.Nodes {
		for _, port := range n.ports() {
			if destinations[[2]string{n.ID, port}] == "" {
				add(n.ID, "Connect the "+port+" exit")
			}
		}
	}
	if len(issues) != 0 {
		return issues
	}
	marks := make(map[string]int)
	var visit func(string)
	visit = func(id string) {
		if marks[id] == 1 {
			add(id, "This loop must wait for customer input")
			return
		}
		if marks[id] == 2 {
			return
		}
		marks[id] = 1
		if !nodes[id].waits() {
			for _, port := range nodes[id].ports() {
				visit(destinations[[2]string{id, port}])
			}
		}
		marks[id] = 2
	}
	for _, n := range g.Nodes {
		visit(n.ID)
	}
	return issues
}

func (g automationGraph) matches(text string, opened, withinHours bool) bool {
	switch g.Trigger {
	case "keyword":
		return strings.EqualFold(strings.TrimSpace(text), strings.TrimSpace(g.Keyword))
	case "after_hours":
		return opened && !withinHours
	case "welcome":
		return opened
	}
	return false
}

type automationReply struct {
	Text   string `json:"text"`
	Choice string `json:"choice"`
}

type automationOutput struct {
	Mode    string             `json:"-"`
	Step    string             `json:"step"`
	Text    string             `json:"text"`
	Choices []automationChoice `json:"choices,omitempty"`
}

type automationTrace struct {
	Waiting   string             `json:"-"`
	Path      []string           `json:"path"`
	Outputs   []automationOutput `json:"outputs"`
	Variables map[string]string  `json:"variables"`
	Outcome   string             `json:"outcome"`
	Team      string             `json:"team,omitempty"`
}

func (g automationGraph) simulate(trigger string, opened, withinHours bool, replies []automationReply) automationTrace {
	trace := automationTrace{Path: []string{}, Outputs: []automationOutput{}, Variables: map[string]string{}, Outcome: "skipped"}
	if !g.matches(trigger, opened, withinHours) {
		return trace
	}
	return g.evaluate(g.Start, false, withinHours, trace.Variables, replies)
}

func (g automationGraph) evaluate(start string, resume bool, withinHours bool, variables map[string]string, replies []automationReply) automationTrace {
	trace := automationTrace{Path: []string{}, Outputs: []automationOutput{}, Variables: variables}
	nodes := make(map[string]automationNode)
	exits := make(map[[2]string]string)
	for _, n := range g.Nodes {
		nodes[n.ID] = n
	}
	for _, edge := range g.Edges {
		exits[[2]string{edge.From, edge.Port}] = edge.To
	}
	render := func(text string, limit int) (string, bool) {
		remaining := limit
		expanded := automationToken.ReplaceAllStringFunc(text, func(token string) string {
			if remaining < 0 {
				return ""
			}
			parts := automationToken.FindStringSubmatch(token)
			value := trace.Variables[strings.TrimSpace(parts[1])]
			if value == "" {
				value = parts[2]
			}
			remaining -= utf8.RuneCountInString(value)
			if remaining < 0 {
				return ""
			}
			return value
		})
		return expanded, remaining >= 0 && utf8.RuneCountInString(expanded) <= limit
	}
	for id := start; id != ""; {
		n := nodes[id]
		trace.Path = append(trace.Path, id)
		port := "next"
		switch n.Kind {
		case "send", "ask", "choice":
			limit := 4096
			if n.Kind == "choice" {
				limit = 1024
			}
			text, valid := render(n.Text, limit)
			if !valid || strings.TrimSpace(text) == "" {
				trace.Outcome = "invalid_message"
				return trace
			}
			if !resume {
				output := automationOutput{Mode: n.Mode, Step: id, Text: text}
				if n.Kind == "choice" {
					output.Choices = n.Choices
				}
				trace.Outputs = append(trace.Outputs, output)
			}
			resume = false
			if n.waits() {
				if len(replies) == 0 {
					trace.Outcome, trace.Waiting = "waiting", id
					return trace
				}
				reply := replies[0]
				replies = replies[1:]
				if n.Kind == "ask" {
					if utf8.RuneCountInString(reply.Text) > 4096 {
						trace.Outcome = "invalid_variable"
						return trace
					}
					trace.Variables[n.Variable] = reply.Text
				} else {
					port = "fallback"
					for _, option := range n.Choices {
						if option.ID == reply.Choice {
							port = option.ID
							break
						}
					}
				}
			}
		case "set":
			value, valid := render(n.Text, 4096)
			if !valid {
				trace.Outcome = "invalid_variable"
				return trace
			}
			trace.Variables[n.Variable] = value
		case "condition":
			result := n.Mode == "all"
			for _, check := range n.Checks {
				value, exists := trace.Variables[check.Variable]
				var match bool
				switch check.Kind {
				case "inside_hours":
					match = withinHours
				case "outside_hours":
					match = !withinHours
				case "equals":
					match = exists && value == check.Value
				case "contains":
					match = exists && strings.Contains(value, check.Value)
				}
				if n.Mode == "all" {
					result = result && match
				} else {
					result = result || match
				}
			}
			port = "no"
			if result {
				port = "yes"
			}
		case "handoff":
			trace.Outcome, trace.Team = "handoff", n.Team
			return trace
		case "end":
			trace.Outcome = "ended"
			return trace
		}
		id = exits[[2]string{id, port}]
	}
	trace.Outcome = "missing_destination"
	return trace
}
