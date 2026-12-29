// Package owntext puts an author's own words, for one sending, in place of the ready text of a notification
// template. The template keeps everything else: its heading, its lines about the recipient and its button. Nothing of the
// stored template changes.
//
// The ready text is every paragraph of the body that says nothing about the recipient: a paragraph that uses one of the
// kept variables stays.
package owntext

import (
	"encoding/json"
	"html"
	"regexp"
	"slices"
	"strings"
)

// Variable is the payload key that carries the author's words; empty sends the template as it is.
const Variable = "custom_text"

type node = map[string]any

// blocksOf decodes an email body; nil when it is not a block array.
func blocksOf(body json.RawMessage) []node {
	var blocks []node
	if json.Unmarshal(body, &blocks) != nil {
		return nil
	}
	return blocks
}

// paragraphs calls fn for the children of the root of every text block and keeps what it returns.
func paragraphs(blocks []node, fn func([]any) []any) {
	for _, block := range blocks {
		content, _ := block["content"].(node)
		root, _ := content["root"].(node)
		if block["type"] != "rich_text" || root == nil {
			continue
		}
		children, _ := root["children"].([]any)
		root["children"] = fn(children)
	}
}

func isReadyText(child any, keep []string) bool {
	paragraph, _ := child.(node)
	if paragraph == nil || paragraph["type"] != "paragraph" {
		return false
	}
	items, _ := paragraph["children"].([]any)
	return !slices.ContainsFunc(items, func(item any) bool {
		part, _ := item.(node)
		name, _ := part["varName"].(string)
		return part["type"] == "variable" && slices.Contains(keep, name)
	})
}

// Email returns the body with the ready text replaced by text; the body is returned as it is when it has none.
func Email(body json.RawMessage, text string, keep ...string) (json.RawMessage, error) {
	blocks := blocksOf(body)
	var lines []any
	for i, line := range strings.Split(text, "\n") {
		if i > 0 {
			lines = append(lines, node{"type": "linebreak"})
		}
		lines = append(lines, node{"type": "text", "text": line})
	}
	placed := false
	paragraphs(blocks, func(children []any) []any {
		out := make([]any, 0, len(children))
		for _, child := range children {
			if !isReadyText(child, keep) {
				out = append(out, child)
			} else if !placed {
				out, placed = append(out, node{"type": "paragraph", "children": lines}), true
			}
		}
		return out
	})
	if !placed {
		return body, nil
	}
	return json.Marshal(blocks)
}

// EmailText is the ready text of an email body as plain lines, its variables filled from vars.
func EmailText(body json.RawMessage, vars map[string]string, keep ...string) string {
	var out []string
	paragraphs(blocksOf(body), func(children []any) []any {
		for _, child := range children {
			if isReadyText(child, keep) {
				out = append(out, plain(child, vars))
			}
		}
		return children
	})
	return strings.TrimSpace(strings.Join(out, "\n"))
}

// EmailKept is the lines of the body about the recipient, its variables filled from vars.
func EmailKept(body json.RawMessage, vars map[string]string, keep ...string) string {
	var out []string
	paragraphs(blocksOf(body), func(children []any) []any {
		for _, child := range children {
			paragraph, _ := child.(node)
			if paragraph != nil && paragraph["type"] == "paragraph" && !isReadyText(child, keep) {
				out = append(out, plain(child, vars))
			}
		}
		return children
	})
	return strings.TrimSpace(strings.Join(out, "\n"))
}

func plain(n any, vars map[string]string) string {
	part, _ := n.(node)
	switch part["type"] {
	case "text":
		s, _ := part["text"].(string)
		return s
	case "variable":
		name, _ := part["varName"].(string)
		return vars[name]
	case "linebreak":
		return "\n"
	}
	items, _ := part["children"].([]any)
	var b strings.Builder
	for _, item := range items {
		b.WriteString(plain(item, vars))
	}
	return b.String()
}

var htmlParagraph = regexp.MustCompile(`(?s)<p(?:\s[^>]*)?>.*?</p>`)

// HTML is Email for an in-app body. The text stays text: its markup is escaped and a brace starts no variable.
func HTML(body, text string, keep ...string) string {
	escaped := "<p>" + strings.NewReplacer("{", "&#123;", "\n", "<br>").Replace(html.EscapeString(text)) + "</p>"
	placed := false
	return htmlParagraph.ReplaceAllStringFunc(body, func(paragraph string) string {
		if slices.ContainsFunc(keep, func(name string) bool { return strings.Contains(paragraph, name) }) {
			return paragraph
		}
		if placed {
			return ""
		}
		placed = true
		return escaped
	})
}
