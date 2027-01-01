"use client"

import { useLang, useT } from "@/i18n/useT"
import { useEffect, useMemo, useRef, useState, type JSX } from "react"
import { createPortal } from "react-dom"
import { useLexicalComposerContext } from "@lexical/react/LexicalComposerContext"
import { LexicalTypeaheadMenuPlugin, MenuOption } from "@lexical/react/LexicalTypeaheadMenuPlugin"
import { DRAG_DROP_PASTE } from "@lexical/rich-text"
import { $insertNodeToNearestRoot, mergeRegister } from "@lexical/utils"
import { $createParagraphNode, $getNodeByKey, $getRoot, $getSelection, $isNodeSelection, $isParagraphNode, $isRangeSelection, COMMAND_PRIORITY_HIGH, DRAGOVER_COMMAND, DROP_COMMAND, PASTE_COMMAND, type LexicalNode, type NodeKey, type TextNode } from "lexical"
import { File as FileIcon, Film, Image as ImageIcon, Link2, Plus, type LucideIcon } from "lucide-react"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@ui/controls/dropdown-menu"
import { HoverTooltip } from "@/components/ui/hover-tooltip"
import { t } from "@/i18n/t"
import { emptyBlock, parseVideoLink, type ContentFormValues } from "@/lib/editor/content"
import { cn } from "@/utils/cn"
import { $createInsertNode, $isInsertNode, DRAG_TYPE, TheoryInsertNode } from "./InsertNode"
import { MEDIA, type UploadKind } from "./media"

export type InsertKind = UploadKind | "embed"

const KINDS: { kind: InsertKind; icon: LucideIcon; label: string; hint?: () => string }[] = [
  { kind: "image", icon: ImageIcon, label: "ed.b.block.image", hint: () => t("ed.b.insert.upTo", { max: MEDIA.image.max / 1024 / 1024 }) },
  { kind: "video", icon: Film, label: "ed.b.block.video", hint: () => t("ed.b.insert.upTo", { max: MEDIA.video.max / 1024 / 1024 }) },
  { kind: "embed", icon: Link2, label: "ed.b.block.embed" },
  { kind: "file", icon: FileIcon, label: "ed.b.block.file" },
]

/** The top-level node the caret (or the selected insert) is in. */
function $currentBlock(): LexicalNode | null {
  const selection = $getSelection()
  if ($isNodeSelection(selection)) return selection.getNodes()[0] ?? null
  if (!$isRangeSelection(selection)) return null
  const node = selection.anchor.getNode()
  return node.getKey() === "root" ? $getRoot().getChildAtIndex(selection.anchor.offset) ?? $getRoot().getLastChild() : node.getTopLevelElement()
}

const $isBlank = (node: LexicalNode) => $isParagraphNode(node) && node.getTextContent() === ""

/** Where a new insert goes: in place of an empty line, or before or after a block. */
export type Spot = { key: NodeKey; place: "replace" | "before" | "after" }

/** Puts an insert into the text: at the spot, else in place of the empty line of the caret, or at the caret. */
export function $putInsert(block: ContentFormValues, spot?: Spot): NodeKey {
  const node = $createInsertNode(block)
  const chosen = spot ? $getNodeByKey(spot.key) : null
  const target = chosen ?? $currentBlock()
  if (!target) $getRoot().append(node)
  else if (chosen && spot?.place === "before") target.insertBefore(node)
  else if ($isBlank(target)) target.replace(node)
  else if (!chosen && $isParagraphNode(target) && $isRangeSelection($getSelection())) $insertNodeToNearestRoot(node)
  else target.insertAfter(node)
  let next = node.getNextSibling()
  if (!next || $isInsertNode(next)) {
    next = $createParagraphNode()
    node.insertAfter(next)
  }
  if ($isParagraphNode(next)) next.selectStart()
  return node.getKey()
}

/** The blocks an insert is added with. */
export const newInsert = (kind: InsertKind, name = ""): ContentFormValues => ({ ...emptyBlock(kind), Name: name })

export type InsertActions = {
  /** A kind chosen in a menu: a file picker for a stored file, at once an insert for a link. */
  choose: (kind: InsertKind, spot?: Spot) => void
  addFiles: (files: File[], spot?: Spot) => void
}

/** How near a gap between two blocks the pointer must be for the “+” to go there. */
const GAP_REACH = 10

/** “+” in the margin: on the empty line of the caret or between two blocks, never over one. */
function AddButton({ full, actions }: { full: boolean; actions: InsertActions }) {
  const t = useT()
  const [editor] = useLexicalComposerContext()
  const [spot, setSpot] = useState<(Spot & { top: number }) | null>(null)
  const [open, setOpen] = useState(false)
  const chosen = useRef(false)

  useEffect(() => {
    const blocks = () => editor.getEditorState().read(() => $getRoot().getChildren().map((node) => ({ key: node.getKey(), blank: $isBlank(node), element: editor.getElementByKey(node.getKey()) })))
    type Block = ReturnType<typeof blocks>[number]
    const onLine = (block: Block) => block.element && setSpot({ key: block.key, place: "replace", top: block.element.offsetTop + block.element.offsetHeight / 2 })
    const after = (block: Block, next?: Block) => {
      if (!block.element) return
      const bottom = block.element.offsetTop + block.element.offsetHeight
      setSpot({ key: block.key, place: "after", top: next?.element ? (bottom + next.element.offsetTop) / 2 : bottom + 12 })
    }
    const follow = () => {
      const current = editor.getEditorState().read(() => $currentBlock()?.getKey())
      const all = blocks()
      const index = current ? all.findIndex((block) => block.key === current) : all.length - 1
      const block = all[index]
      if (!block) return
      if (block.blank) onLine(block)
      else after(block, all[index + 1])
    }
    const hover = (event: MouseEvent) => {
      const all = blocks()
      const y = event.clientY
      for (const [index, block] of all.entries()) {
        const box = block.element?.getBoundingClientRect()
        if (!box) continue
        if (block.blank && y >= box.top && y <= box.bottom) return onLine(block)
        const next = all[index + 1]
        const nextTop = next?.element?.getBoundingClientRect().top
        if (index === 0 && !block.blank && y < box.top + GAP_REACH) return block.element && setSpot({ key: block.key, place: "before", top: block.element.offsetTop - 8 })
        if (nextTop !== undefined && !next.blank && y >= box.bottom - GAP_REACH && y <= nextTop + GAP_REACH) return after(block, next)
      }
    }
    const root = editor.getRootElement()
    root?.addEventListener("mousemove", hover)
    // A picture that has loaded moves every line below it.
    const resized = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(() => { if (!open) follow() })
    if (root) resized?.observe(root)
    const unregister = editor.registerUpdateListener(() => { if (!open) follow() })
    return () => {
      root?.removeEventListener("mousemove", hover)
      resized?.disconnect()
      unregister()
    }
  }, [editor, open])

  return <DropdownMenu open={open} onOpenChange={(next) => { chosen.current = false; setOpen(next) }} modal={false}>
    <HoverTooltip text={t("ed.b.insert.add")}>
      <DropdownMenuTrigger asChild>
        <button type="button" className="theory-add" style={{ top: spot?.top ?? 28 }} aria-label={t("ed.b.insert.add")} disabled={full}>
          <Plus aria-hidden="true" className="h-4 w-4" />
        </button>
      </DropdownMenuTrigger>
    </HoverTooltip>
    <DropdownMenuContent align="start" aria-label={t("ed.b.insert.add")} onCloseAutoFocus={(event) => { if (chosen.current) event.preventDefault() }}>
      {KINDS.map(({ kind, icon: Icon, label, hint }) => <DropdownMenuItem key={kind} className="gap-2" onSelect={() => { chosen.current = true; actions.choose(kind, spot ?? undefined) }}>
        <Icon aria-hidden="true" className="h-4 w-4" /><span>{t(label)}</span>{hint && <span className="ml-auto pl-4 text-xs text-muted-foreground">{hint()}</span>}
      </DropdownMenuItem>)}
    </DropdownMenuContent>
  </DropdownMenu>
}

class InsertOption extends MenuOption {
  readonly item: (typeof KINDS)[number]
  constructor(item: (typeof KINDS)[number]) {
    super(item.kind)
    this.item = item
  }
}

/** “/” at the start of a line. */
function SlashMenu({ actions }: { actions: InsertActions }) {
  const t = useT()
  const [editor] = useLexicalComposerContext()
  const [query, setQuery] = useState<string | null>(null)
  const options = useMemo(() => KINDS.filter(({ label, kind }) => `${t(label)} ${kind}`.toLocaleLowerCase().includes((query ?? "").toLocaleLowerCase())).map((item) => new InsertOption(item)), [query, t])
  return <LexicalTypeaheadMenuPlugin<InsertOption>
    options={options}
    onQueryChange={setQuery}
    triggerFn={(text) => {
      const match = /^\/([^\s/]{0,20})$/.exec(text)
      return match ? { leadOffset: 0, matchingString: match[1], replaceableString: match[0] } : null
    }}
    onSelectOption={(option: InsertOption, textNode: TextNode | null, close) => {
      editor.update(() => textNode?.remove(), { discrete: true })
      close()
      actions.choose(option.item.kind)
    }}
    menuRenderFn={(anchor, { selectedIndex, selectOptionAndCleanUp, setHighlightedIndex }) => anchor.current && options.length ? createPortal(
      <ul role="listbox" data-typeahead-menu="" aria-label={t("ed.b.insert.add")} className="theory-slash">
        {options.map((option, index) => <li key={option.key} id={`typeahead-item-${index}`} ref={option.setRefElement} role="option" aria-selected={selectedIndex === index}
          className={cn("theory-slash__item", selectedIndex === index && "is-active")}
          onMouseEnter={() => setHighlightedIndex(index)} onMouseDown={(event) => event.preventDefault()} onClick={() => selectOptionAndCleanUp(option)}>
          <option.item.icon aria-hidden="true" className="h-4 w-4" />{t(option.item.label)}
        </li>)}
      </ul>, anchor.current) : null}
  />
}

/** Dropped and pasted files, a pasted video link, dragging an insert to another line. */
function PasteAndDrop({ full, actions }: { full: boolean; actions: InsertActions }) {
  useLang()
  const [editor] = useLexicalComposerContext()
  // Registered once: a transform marks every node of its type dirty, which is an update of its own.
  useEffect(() => editor.registerNodeTransform(TheoryInsertNode, (node) => {
    // A copied and pasted insert gets its own key, so an upload or an error never names two.
    const key = node.block().Key
    if ($getRoot().getChildren().some((other) => $isInsertNode(other) && other !== node && other.getKey() < node.getKey() && other.block().Key === key)) node.patch({ Key: crypto.randomUUID() })
  }), [editor])

  useEffect(() => mergeRegister(
    editor.registerCommand(DRAG_DROP_PASTE, (files) => { actions.addFiles(files); return true }, COMMAND_PRIORITY_HIGH),
    editor.registerCommand(PASTE_COMMAND, (event) => {
      const text = (event as ClipboardEvent).clipboardData?.getData("text/plain").trim() ?? ""
      const line = $currentBlock()
      // A video link pasted on an empty line becomes a video; inside a sentence it stays a link.
      if (full || !line || !$isBlank(line) || !/^https?:\/\/\S+$/.test(text) || !parseVideoLink(text)) return false
      event.preventDefault()
      $putInsert({ ...newInsert("embed"), Url: text })
      return true
    }, COMMAND_PRIORITY_HIGH),
    editor.registerCommand(DRAGOVER_COMMAND, (event) => {
      const types = Array.from(event.dataTransfer?.types ?? [])
      if (!types.includes(DRAG_TYPE) && !types.includes("Files")) return false
      event.preventDefault()
      return true
    }, COMMAND_PRIORITY_HIGH),
    editor.registerCommand(DROP_COMMAND, (event) => {
      const key = event.dataTransfer?.getData(DRAG_TYPE)
      const files = Array.from(event.dataTransfer?.files ?? [])
      if (!key && !files.length) return false
      event.preventDefault()
      // Before the first block whose middle is below the pointer: a drop never cuts a paragraph.
      const before = $getRoot().getChildren().find((other) => {
        const box = editor.getElementByKey(other.getKey())?.getBoundingClientRect()
        return box !== undefined && event.clientY < box.top + box.height / 2
      })
      if (!key) {
        const last = $getRoot().getLastChild()
        actions.addFiles(files, before ? { key: before.getKey(), place: "before" } : last ? { key: last.getKey(), place: "after" } : undefined)
        return true
      }
      const node = $getNodeByKey(key)
      if (!$isInsertNode(node)) return true
      if (before && before !== node) before.insertBefore(node)
      else if (!before) $getRoot().append(node)
      return true
    }, COMMAND_PRIORITY_HIGH),
  ), [editor, full, actions])
  return null
}

export function InsertPlugins({ full, actions }: { full: boolean; actions: InsertActions }): JSX.Element {
  return <>
    <AddButton full={full} actions={actions} />
    {!full && <SlashMenu actions={actions} />}
    <PasteAndDrop full={full} actions={actions} />
  </>
}
