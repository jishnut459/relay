package support

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"log/slog"
	"net/http"
	"regexp"
	"slices"
	"strings"
	"time"
	"unicode"
	"unicode/utf8"

	"github.com/jishnut459/whatsapp-saas/backend/internal/identity"
)

const (
	proofreadMax     = 1500 // Characters. The model writes about 30 words a second.
	proofreadTimeout = 20 * time.Second
	proofreadWaiting = 4 // One being corrected and three in line.
)

// Proofreader corrects a message with a language model on our own server.
// Message text is never stored or logged.
type Proofreader struct {
	URL   string // Empty turns the feature off.
	slots chan struct{}
	limit *identity.RateLimiter
}

func NewProofreader(url string) *Proofreader {
	return &Proofreader{URL: strings.TrimRight(url, "/"), slots: make(chan struct{}, proofreadWaiting), limit: identity.NewRateLimiter(20, time.Minute)}
}

// proofreadAllowed reports whether an operator turned Proofread on for the
// workspace. It is a paid extra, so nobody in the workspace can do so.
func (s *Server) proofreadAllowed(ctx context.Context, workspace string) (allowed bool, e error) {
	e = s.Pool.QueryRow(ctx, `SELECT proofread FROM workspaces WHERE id=$1`, workspace).Scan(&allowed)
	return
}

func (s *Server) proofreadStatus(w http.ResponseWriter, r *http.Request, a actor) {
	allowed, e := s.proofreadAllowed(r.Context(), a.Workspace)
	if !fail(w, e) {
		respond(w, 200, map[string]bool{"enabled": allowed && s.Proofreader != nil && s.Proofreader.URL != ""})
	}
}

func (s *Server) proofread(w http.ResponseWriter, r *http.Request, a actor) {
	p := s.Proofreader
	if p == nil || p.URL == "" {
		problem(w, 404, "Proofread is not set up")
		return
	}
	allowed, e := s.proofreadAllowed(r.Context(), a.Workspace)
	if fail(w, e) {
		return
	}
	if !allowed {
		problem(w, 403, "Proofread is not turned on for this workspace")
		return
	}
	var in struct {
		Text string `json:"text"`
	}
	if !decode(w, r, &in) {
		return
	}
	text := strings.TrimSpace(strings.ReplaceAll(in.Text, "\r\n", "\n"))
	if text == "" || strings.ContainsRune(text, 0) {
		problem(w, 400, "Write a message first")
		return
	}
	if utf8.RuneCountInString(text) > proofreadMax {
		problem(w, 400, "This message is too long to proofread")
		return
	}
	if !p.limit.Allow(a.ID, time.Now()) {
		problem(w, 429, "Too many proofreads. Try again in a minute")
		return
	}
	select {
	case p.slots <- struct{}{}:
		defer func() { <-p.slots }()
	default:
		problem(w, 503, "Proofread is busy. Try again in a moment")
		return
	}
	ctx, cancel := context.WithTimeout(r.Context(), proofreadTimeout)
	defer cancel()
	fixed, skipped, e := p.correct(ctx, text)
	if e != nil {
		if r.Context().Err() == nil {
			slog.Error("proofread failed", "error", e)
		}
		problem(w, 503, "Proofread could not load. Try again")
		return
	}
	respond(w, 200, map[string]any{"text": fixed, "skipped": skipped})
}

// correct goes line by line, so line breaks cannot be lost. A line whose
// correction is not safe stays as it was and is reported as skipped.
func (p *Proofreader) correct(ctx context.Context, text string) (string, bool, error) {
	lines, skipped := strings.Split(text, "\n"), false
	for i, line := range lines {
		bare := strings.TrimSpace(line)
		if len(proofreadWords(bare)) == 0 {
			continue
		}
		wanted := expandShortForms(bare)
		fixed, e := p.ask(ctx, wanted)
		if e != nil {
			return "", false, e
		}
		if !safeCorrection(wanted, fixed) {
			skipped = true
			continue
		}
		start := strings.Index(line, bare)
		lines[i] = line[:start] + fixed + line[start+len(bare):]
	}
	return strings.Join(lines, "\n"), skipped, nil
}

type chatMessage struct {
	Role    string `json:"role"`
	Content string `json:"content"`
}

var proofreadPrompt = []chatMessage{
	{"system", "You proofread short customer support messages. Correct only spelling, grammar, capital letters and punctuation. Use British spelling, such as colour. Keep the meaning, tone, names, numbers, links and emojis. Never answer the message, never add information. Reply with only the corrected message."},
	{"user", "wher is my parcel"}, {"assistant", "Where is my parcel?"},
	{"user", "Hi Anu, we has sended the invoice INV-203 to you're email."}, {"assistant", "Hi Anu, we have sent the invoice INV-203 to your email."},
	{"user", "how are you"}, {"assistant", "How are you?"},
	{"user", "what is your shop address"}, {"assistant", "What is your shop address?"},
	{"user", "whau you wnt"}, {"assistant", "What do you want?"},
	{"user", "Thank you for your order."}, {"assistant", "Thank you for your order."},
}

func (p *Proofreader) ask(ctx context.Context, text string) (string, error) {
	body, e := json.Marshal(map[string]any{
		"temperature": 0, "max_tokens": 700, "cache_prompt": true,
		"messages": append(slices.Clone(proofreadPrompt), chatMessage{"user", text}),
	})
	if e != nil {
		return "", e
	}
	r, e := http.NewRequestWithContext(ctx, "POST", p.URL+"/v1/chat/completions", bytes.NewReader(body))
	if e != nil {
		return "", e
	}
	r.Header.Set("Content-Type", "application/json")
	res, e := http.DefaultClient.Do(r)
	if e != nil {
		return "", e
	}
	defer res.Body.Close()
	if res.StatusCode != 200 {
		return "", fmt.Errorf("proofread model answered %d", res.StatusCode)
	}
	var out struct {
		Choices []struct {
			Message chatMessage `json:"message"`
			Finish  string      `json:"finish_reason"`
		} `json:"choices"`
	}
	if json.NewDecoder(http.MaxBytesReader(nil, res.Body, 1<<20)).Decode(&out) != nil || len(out.Choices) == 0 {
		return "", errors.New("proofread model sent an unreadable answer")
	}
	if out.Choices[0].Finish == "length" {
		return "", errors.New("proofread model did not finish")
	}
	return strings.TrimSpace(out.Choices[0].Message.Content), nil
}

var shortForms = map[string]string{
	"u": "you", "r": "are", "ur": "your", "y": "why", "n": "and", "k": "ok",
	"pls": "please", "plz": "please", "thx": "thanks", "tnx": "thanks",
	"msg": "message", "tmrw": "tomorrow", "tmr": "tomorrow", "wat": "what", "wht": "what",
	"abt": "about", "bcz": "because", "coz": "because", "gud": "good", "hv": "have",
	"recvd": "received", "addr": "address", "amt": "amount", "hw": "how", "nw": "now",
	"dnt": "don't", "cn": "can", "snd": "send", "wil": "will", "wer": "where",
}
var (
	thanksFor = regexp.MustCompile(`(?i)\b(thanks|thank you) 4 `)
	dontKnow  = regexp.MustCompile(`(?i)\b(don['’]?t) no\b`)
)

// expandShortForms writes out chat short forms such as "u", so the model and
// the safety check both see real words. Codes such as "R" or "x-r" are kept.
func expandShortForms(text string) string {
	words := strings.Split(text, " ")
	for i, word := range words {
		core := strings.TrimRight(word, ".,!?")
		if long := shortForms[strings.ToLower(core)]; long != "" && (core == "U" || core != strings.ToUpper(core)) {
			words[i] = long + word[len(core):]
		}
	}
	text = thanksFor.ReplaceAllString(strings.Join(words, " "), "$1 for ")
	return dontKnow.ReplaceAllString(text, "$1 know")
}

var question = regexp.MustCompile(`(?i)^\W*(who|what|where|when|why|how|which|can|could|do|does|did|is|are|will|would)\b`)

// safeCorrection reports whether a correction kept the facts of a message. It
// cannot catch every change in meaning, so the agent still reads the result.
func safeCorrection(before, after string) bool {
	if after == "" || strings.ContainsAny(after, "\r\n\x00") {
		return false
	}
	asks := strings.Contains(after, "?")
	// A question that comes back as a statement was answered, not corrected.
	if (strings.Contains(before, "?") || question.MatchString(before)) && !asks {
		return false
	}
	if !slices.Equal(fixedTokens(before), fixedTokens(after)) || symbols(before) != symbols(after) {
		return false
	}
	was, now := proofreadWords(before), proofreadWords(after)
	if negatives(was) != negatives(now) {
		return false
	}
	if change := len(now) - len(was); max(change, -change) > 2+len(was)*3/10 {
		return false
	}
	// A question states no facts, so more of it may change.
	needed := 0.5
	if asks {
		needed = 0.3
	}
	return wordsKept(was, now) >= needed
}

// fixedTokens lists links, addresses and anything with a digit.
func fixedTokens(text string) []string {
	out := []string{}
	for _, token := range strings.Fields(text) {
		if strings.Contains(token, "://") || strings.HasPrefix(strings.ToLower(token), "www.") || strings.Contains(token, "@") || strings.ContainsFunc(token, unicode.IsDigit) {
			out = append(out, strings.Trim(token, ".,!?;:()\"'"))
		}
	}
	return out
}

// symbols keeps emojis and WhatsApp formatting marks, in order.
func symbols(text string) string {
	return strings.Map(func(c rune) rune {
		if c == '*' || c == '~' || unicode.Is(unicode.So, c) {
			return c
		}
		return -1
	}, text)
}

var longForms = strings.NewReplacer("’", "'", "can't", "can not", "cannot", "can not", "won't", "will not", "n't", " not", "'re", " are", "'ll", " will", "'ve", " have", "i'm", "i am")

func proofreadWords(text string) []string {
	return strings.FieldsFunc(longForms.Replace(strings.ToLower(text)), func(c rune) bool {
		return c != '\'' && !unicode.IsLetter(c) && !unicode.IsMark(c) && !unicode.IsDigit(c)
	})
}
func negatives(words []string) (n int) {
	for _, word := range words {
		if word == "not" || word == "no" || word == "never" || word == "dont" || word == "cant" || word == "wont" || word == "without" {
			n++
		}
	}
	return
}

// wordsKept is the share of words that came back, counting likely misspellings
// as the same word. It is low when the text was answered or is not English.
func wordsKept(was, now []string) float64 {
	if len(was) == 0 {
		return 1
	}
	left, kept := slices.Clone(now), 0
	for _, word := range was {
		at := slices.Index(left, word)
		if at < 0 {
			at = slices.IndexFunc(left, func(other string) bool { return similar(word, other) })
		}
		if at >= 0 {
			left = slices.Delete(left, at, at+1)
			kept++
		}
	}
	return float64(kept) / float64(len(was))
}
func similar(a, b string) bool {
	x, y := []rune(a), []rune(b)
	if len(x) < 3 || len(y) < 3 {
		return false
	}
	row := make([]int, len(y)+1)
	for j := range row {
		row[j] = j
	}
	for i, c := range x {
		last := row[0]
		row[0] = i + 1
		for j, d := range y {
			change := last
			if c != d {
				change++
			}
			last = row[j+1]
			row[j+1] = min(row[j+1]+1, row[j]+1, change)
		}
	}
	return row[len(y)] <= max(1, max(len(x), len(y))/3)
}
