// What a rich text editor was given, to tell an edit from Lexical writing the same document its own way. A stored
// document often has fewer fields than Lexical writes back, and «typed and taken back» must give the stored one again:
// otherwise the page believes something is unsaved and the browser asks before a reload.
export type DocumentOrigin<T> = {key: string; value: T};

type Node = {type?: string; children?: unknown[]};

// Two documents with the same key read the same. Typing hints of an element (textFormat, textStyle) are not content,
// and an empty document is one thing however it is written: absent, no paragraph or one empty paragraph.
export function documentKey(document: unknown): string {
    const children = (document as {root?: Node} | null | undefined)?.root?.children as Node[] | undefined;
    if (!children?.length || (children.length === 1 && children[0].type === "paragraph" && !children[0].children?.length)) return "";
    return JSON.stringify(document, (name, item) => name === "textFormat" || name === "textStyle" ? undefined : item);
}
