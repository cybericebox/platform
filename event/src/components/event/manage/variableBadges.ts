// A text with variables, {{name}}, as an editable element: every variable is one chip that goes as a whole.
export const variableToken = /\{\{([a-z][a-zA-Z0-9.]*)\}\}/g;

export function badge(name: string, label = name): HTMLSpanElement {
    const node = document.createElement("span");
    node.className = "event-content-editor__variable-token";
    node.dataset.variable = name;
    node.contentEditable = "false";
    node.textContent = label;
    return node;
}

export function renderBadges(editor: HTMLElement, raw: string, labels: Record<string, string> = {}) {
    const lines = raw.split("\n");
    const nodes: Node[] = [];
    lines.forEach((line, lineIndex) => {
        if (lineIndex) nodes.push(document.createElement("br"));
        let position = 0;
        for (const match of line.matchAll(variableToken)) {
            const start = match.index ?? 0;
            if (start > position) nodes.push(document.createTextNode(line.slice(position, start)));
            nodes.push(badge(match[1], labels[match[1]]));
            nodes.push(document.createTextNode("\u200b"));
            position = start + match[0].length;
        }
        if (position < line.length) nodes.push(document.createTextNode(line.slice(position)));
    });
    editor.replaceChildren(...nodes);
}

export function serializeBadges(editor: HTMLElement): string {
    function read(node: Node): string {
        if (node.nodeType === Node.TEXT_NODE) return (node.textContent ?? "").replaceAll("\u00a0", " ").replaceAll("\u200b", "");
        if (!(node instanceof HTMLElement)) return "";
        if (node.dataset.variable) return `{{${node.dataset.variable}}}`;
        if (node.tagName === "BR") return "\n";
        return readChildren(node);
    }
    function readChildren(parent: Node): string {
        let result = "";
        for (const child of parent.childNodes) {
            if (child instanceof HTMLElement && (child.tagName === "DIV" || child.tagName === "P") && result && !result.endsWith("\n")) result += "\n";
            result += read(child);
        }
        return result;
    }
    return readChildren(editor);
}
