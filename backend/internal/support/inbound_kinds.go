package support

import (
	"bytes"
	"mime"
	"net/http"
	"path"
	"slices"
	"strings"
)

// attachmentTypes lists the files that Relay accepts from customers, with the
// name endings that suit each. The first ending is added to a name without one.
var attachmentTypes = map[string][]string{
	"image/png":                     {".png"},
	"image/jpeg":                    {".jpg", ".jpeg"},
	"image/webp":                    {".webp"},
	"audio/ogg":                     {".ogg", ".oga", ".opus"},
	"audio/mpeg":                    {".mp3"},
	"audio/mp4":                     {".m4a", ".mp4"},
	"audio/aac":                     {".aac"},
	"audio/amr":                     {".amr"},
	"video/mp4":                     {".mp4"},
	"video/3gpp":                    {".3gp"},
	"application/pdf":               {".pdf"},
	"text/plain":                    {".txt", ".csv"},
	"text/csv":                      {".csv"},
	"application/msword":            {".doc"},
	"application/vnd.ms-excel":      {".xls", ".csv"},
	"application/vnd.ms-powerpoint": {".ppt"},
	"application/vnd.openxmlformats-officedocument.wordprocessingml.document":   {".docx"},
	"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet":         {".xlsx"},
	"application/vnd.openxmlformats-officedocument.presentationml.presentation": {".pptx"},
}

func supportedAttachment(ct string) bool { return attachmentTypes[ct] != nil }

// baseType drops parameters: Meta calls a voice message audio/ogg; codecs=opus.
func baseType(contentType string) string {
	base, _, err := mime.ParseMediaType(contentType)
	if err != nil {
		return contentType
	}
	return base
}

// attachmentMatches reports whether the bytes look like the named type. Go's own
// detection does not know most of the audio, video and Office formats.
func attachmentMatches(ct string, data []byte) bool {
	starts := func(prefixes ...string) bool {
		return slices.ContainsFunc(prefixes, func(p string) bool { return bytes.HasPrefix(data, []byte(p)) })
	}
	// MP3 and AAC frames both start with a sync pattern.
	frame := len(data) > 1 && data[0] == 0xff && data[1]&0xe0 == 0xe0
	iso := len(data) > 11 && string(data[4:8]) == "ftyp"
	switch ct {
	case "image/png", "image/jpeg", "image/webp", "application/pdf":
		return http.DetectContentType(data) == ct
	case "audio/ogg":
		return starts("OggS")
	case "audio/mpeg":
		return frame || starts("ID3")
	case "audio/aac":
		return frame || iso
	case "audio/amr":
		return starts("#!AMR")
	case "audio/mp4", "video/mp4", "video/3gpp":
		return iso
	case "text/plain", "text/csv":
		return strings.HasPrefix(http.DetectContentType(data), "text/")
	}
	// Office files are ZIP archives. Older and password-protected ones are OLE.
	// Windows names a CSV file as Excel.
	return supportedAttachment(ct) && (starts("PK\x03\x04", "\xd0\xcf\x11\xe0") ||
		ct == "application/vnd.ms-excel" && strings.HasPrefix(http.DetectContentType(data), "text/"))
}

// attachmentName makes the sender's file name safe to show and to save under.
// Its ending always suits the type, so a PDF cannot be saved as a program.
func attachmentName(name, ct string) string {
	name = strings.Map(func(r rune) rune {
		// Direction marks can make an ending look like another one.
		if r < 32 || r == 127 || r == 0x200e || r == 0x200f || r >= 0x202a && r <= 0x202e || r >= 0x2066 && r <= 0x2069 {
			return -1
		}
		return r
	}, name)
	name = strings.TrimSpace(name[strings.LastIndexAny(name, `/\`)+1:])
	if strings.Trim(name, ". ") == "" {
		return ""
	}
	ending := path.Ext(name)
	if allowed := attachmentTypes[ct]; allowed != nil && !slices.Contains(allowed, strings.ToLower(ending)) {
		ending = allowed[0]
	} else {
		name = strings.TrimSuffix(name, ending)
	}
	if runes := []rune(name); len(runes) > 120 {
		name = string(runes[:120])
	}
	if runes := []rune(ending); len(runes) > 20 {
		ending = string(runes[:20])
	}
	return name + ending
}

// messageDetails is what a customer's message holds besides its text.
type messageDetails struct {
	FileName string          `json:"file_name,omitempty"`
	Voice    bool            `json:"voice,omitempty"`
	Location *sharedLocation `json:"location,omitempty"`
	Contacts []sharedContact `json:"contacts,omitempty"`
}

type sharedLocation struct {
	Latitude  float64 `json:"latitude"`
	Longitude float64 `json:"longitude"`
	Name      string  `json:"name"`
	Address   string  `json:"address"`
}

func (l *sharedLocation) valid() bool {
	return l != nil && l.Latitude >= -90 && l.Latitude <= 90 && l.Longitude >= -180 && l.Longitude <= 180
}

type sharedContact struct {
	Name   string   `json:"name"`
	Phones []string `json:"phones"`
}

// metaContact is a contact card as Meta sends it.
type metaContact struct {
	Name struct {
		Formatted string `json:"formatted_name"`
	} `json:"name"`
	Phones []struct {
		Phone string `json:"phone"`
		WaID  string `json:"wa_id"`
	} `json:"phones"`
}

func sharedContacts(cards []metaContact) []sharedContact {
	var out []sharedContact
	for _, card := range cards {
		contact := sharedContact{Name: card.Name.Formatted, Phones: []string{}}
		for _, phone := range card.Phones {
			number := phone.Phone
			if number == "" && phone.WaID != "" {
				number = "+" + phone.WaID
			}
			if number != "" {
				contact.Phones = append(contact.Phones, number)
			}
		}
		out = append(out, contact)
	}
	return out
}
