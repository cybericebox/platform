"use client"

import { useLang, useT } from "@/i18n/useT"
import { useContext, useEffect, useRef, useState, type JSX, type KeyboardEvent, type ReactNode } from "react"
import { useLexicalComposerContext } from "@lexical/react/LexicalComposerContext"
import { $getNodeByKey, $getRoot, $isElementNode, $applyNodeReplacement, DecoratorNode, REDO_COMMAND, SKIP_DOM_SELECTION_TAG, UNDO_COMMAND, type LexicalEditor, type LexicalNode, type NodeKey, type SerializedLexicalNode, type Spread } from "lexical"
import { ArrowDown, ArrowUp, Download, Ellipsis, File as FileIcon, GripVertical, Play, Upload } from "lucide-react"
import { exerciseInlineURL } from "@/api/exercises/files"
import { useAttachmentDownload } from "@/components/exercises/AttachmentDownload"
import { RemoveAction } from "@/components/exercises/RemoveAction"
import { Button } from "@/components/ui/button"
import { FieldHelp } from "@/components/ui/field-help"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@ui/controls/dropdown-menu"
import { HoverTooltip } from "@/components/ui/hover-tooltip"
import { Spinner } from "@/components/ui/spinner"
import { MAX_BLOCK_CAPTION } from "@/api/exercises/model"
import { parseVideoLink, videoLink, type ContentFormValues } from "@/lib/editor/content"
import { formatBytes } from "@/lib/formatBytes"
import { FieldError, fieldProps, useFieldError } from "../../fieldErrors"
import { InsertContext, type InsertApi } from "./insertContext"
import type { Slot } from "./media"
import { INSERT_TYPE, insertPlaces } from "./theoryDocument"

/** The data type of an insert dragged inside the text. */
export const DRAG_TYPE = "application/x-cib-theory-insert"

type SerializedInsert = Spread<{ block: ContentFormValues }, SerializedLexicalNode>

export class TheoryInsertNode extends DecoratorNode<JSX.Element> {
  __block: ContentFormValues

  static getType(): string { return INSERT_TYPE }
  static clone(node: TheoryInsertNode): TheoryInsertNode { return new TheoryInsertNode(node.__block, node.__key) }
  static importJSON(serialized: SerializedInsert): TheoryInsertNode { return $createInsertNode(serialized.block) }

  constructor(block: ContentFormValues, key?: NodeKey) {
    super(key)
    this.__block = block
  }

  exportJSON(): SerializedInsert { return { type: INSERT_TYPE, version: 1, block: this.getLatest().__block } }
  createDOM(): HTMLElement {
    const element = document.createElement("div")
    element.contentEditable = "false"
    element.className = "theory-insert"
    return element
  }
  updateDOM(): boolean { return false }
  isInline(): boolean { return false }
  block(): ContentFormValues { return this.getLatest().__block }
  patch(change: Partial<ContentFormValues>): void {
    const node = this.getWritable()
    node.__block = { ...node.__block, ...change }
  }
  decorate(): JSX.Element { return <InsertView nodeKey={this.getKey()} block={this.__block} /> }
}

export const $createInsertNode = (block: ContentFormValues): TheoryInsertNode => $applyNodeReplacement(new TheoryInsertNode(block))
export const $isInsertNode = (node: LexicalNode | null | undefined): node is TheoryInsertNode => node instanceof TheoryInsertNode

const isBlankParagraph = (node: LexicalNode) => node.getType() === "paragraph" && node.getTextContent() === ""

/** Moves an insert past the nearest written neighbour; blank lines are not stored, so passing one would change nothing. */
export function $moveInsert(node: TheoryInsertNode, step: -1 | 1): void {
  const next = (from: LexicalNode) => (step < 0 ? from.getPreviousSibling() : from.getNextSibling())
  let other = next(node)
  while (other && isBlankParagraph(other)) other = next(other)
  if (!other) return
  if (step < 0) other.insertBefore(node)
  else other.insertAfter(node)
}

const ordinalOf = (editor: LexicalEditor, nodeKey: NodeKey) => editor.getEditorState().read(() => $getRoot().getChildren().filter($isInsertNode).findIndex((node) => node.getKey() === nodeKey))

function InsertView({ nodeKey, block }: { nodeKey: NodeKey; block: ContentFormValues }): JSX.Element | null {
  useLang()
  const api = useContext(InsertContext)
  const [editor] = useLexicalComposerContext()
  if (!api) return null
  const ordinal = ordinalOf(editor, nodeKey)
  const index = insertPlaces(api.blocks)[ordinal] ?? -1
  return <Insert api={api} nodeKey={nodeKey} block={block} at={`${api.base}.${index}`} n={ordinal + 1} />
}

function Insert({ api, nodeKey, block, at, n }: { api: InsertApi; nodeKey: NodeKey; block: ContentFormValues; at: string; n: number }) {
  const t = useT()
  const [editor] = useLexicalComposerContext()
  const root = useRef<HTMLDivElement>(null)
  const [menu, setMenu] = useState(false)
  const opaque = block.Type === "text"
  const kind = t(opaque ? "ed.b.insert.opaque" : `ed.b.block.${block.Type}`)
  const upload = api.uploads[block.Key]
  const fileError = useFieldError(`${at}.FileID`)

  const update = (change: (node: TheoryInsertNode) => void, then?: () => void) => editor.update(() => {
    const node = $getNodeByKey(nodeKey)
    if ($isInsertNode(node)) change(node)
    // The focus stays where it is: the caret of the text is not put back while a field or a button of the insert is used.
  }, { tag: SKIP_DOM_SELECTION_TAG, onUpdate: then })
  // The moved element loses the focus in the browser: it gets it back once it is in its new place.
  const focusSelf = () => requestAnimationFrame(() => root.current?.focus())
  const move = (step: -1 | 1) => update((node) => $moveInsert(node, step), focusSelf)
  const remove = () => update((node) => node.remove(), () => editor.focus())
  const leave = () => editor.update(() => {
    const node = $getNodeByKey(nodeKey)
    const next = node?.getNextSibling()
    if (next && $isElementNode(next)) next.selectStart()
  }, { onUpdate: () => editor.focus() })

  useEffect(() => {
    if (api.takeFocus(block.Key)) root.current?.querySelector<HTMLElement>("input")?.focus()
  }, [api, block.Key])

  // Keys pressed on the insert or in its controls are theirs, not the text's.
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    event.stopPropagation()
    if (api.disabled) return
    const own = event.target === event.currentTarget
    if (event.altKey && (event.key === "ArrowUp" || event.key === "ArrowDown")) {
      event.preventDefault()
      move(event.key === "ArrowUp" ? -1 : 1)
    } else if (own && (event.key === "Delete" || event.key === "Backspace")) {
      event.preventDefault()
      remove()
    } else if (own && (event.key === "Escape" || event.key === "Enter")) {
      event.preventDefault()
      leave()
    } else if (own && (event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "z") {
      event.preventDefault()
      editor.dispatchCommand(event.shiftKey ? REDO_COMMAND : UNDO_COMMAND, undefined)
    }
  }

  const replaceable = block.Type === "image" || block.Type === "video" || block.Type === "file"
  const tools = !api.disabled && <div className="theory-insert__tools">
    <HoverTooltip text={t("ed.b.insert.drag")}>
      <span className="theory-insert__grip" draggable aria-hidden="true" onDragStart={(event) => { event.stopPropagation(); event.dataTransfer.setData(DRAG_TYPE, nodeKey); event.dataTransfer.effectAllowed = "move"; if (root.current) event.dataTransfer.setDragImage(root.current, 0, 0) }}><GripVertical className="h-4 w-4" /></span>
    </HoverTooltip>
    {replaceable && <HoverTooltip text={t("ed.b.block.replaceFile")}><Button type="button" variant="ghost" size="icon" aria-label={t("ed.b.block.replaceFile")} onClick={() => api.replace(block.Key, block.Type as "image" | "video" | "file")}><Upload aria-hidden="true" className="h-4 w-4" /></Button></HoverTooltip>}
    <RemoveAction ariaLabel={t("ed.b.block.remove", { n })} onClick={remove} />
    <DropdownMenu open={menu} onOpenChange={setMenu} modal={false}>
      <HoverTooltip text={t("ed.b.insert.more")}>
        <DropdownMenuTrigger asChild><Button type="button" variant="ghost" size="icon" aria-label={t("ed.b.insert.more")}><Ellipsis aria-hidden="true" className="h-4 w-4" /></Button></DropdownMenuTrigger>
      </HoverTooltip>
      <DropdownMenuContent align="end" onCloseAutoFocus={(event) => { event.preventDefault(); focusSelf() }}>
        <DropdownMenuItem className="gap-2" onSelect={() => move(-1)}><ArrowUp aria-hidden="true" className="h-4 w-4" />{t("ed.b.insert.up")}<span className="ml-auto pl-4 text-xs text-muted-foreground">{t("ed.b.insert.keyUp")}</span></DropdownMenuItem>
        <DropdownMenuItem className="gap-2" onSelect={() => move(1)}><ArrowDown aria-hidden="true" className="h-4 w-4" />{t("ed.b.insert.down")}<span className="ml-auto pl-4 text-xs text-muted-foreground">{t("ed.b.insert.keyDown")}</span></DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  </div>

  const caption = () => line("Caption", t("ed.b.insert.caption"), { prefix: t("ed.b.insert.captionPrefix"), placeholder: t("ed.b.insert.caption.placeholder"), maxLength: MAX_BLOCK_CAPTION, keep: Boolean(block.Caption) })
  const extras = (slots: Slot[]) => <Extras api={api} block={block} at={at} slots={slots} onRemove={(slot) => update((node) => node.patch({ [slot]: null }), focusSelf)} />
  const cover = block.Poster && <CoverImage fileId={block.Poster.FileID} />

  // A quiet line under the insert. Without `keep` it shows only while the insert is selected.
  const line = (key: "Alt" | "Title" | "Url" | "Caption", label: string, options: { prefix?: string; help?: string; placeholder?: string; maxLength?: number; keep?: boolean } = {}) =>
    <InsertLine path={`${at}.${key}`} label={label} {...options} value={block[key]} disabled={api.disabled} onValue={(value) => update((node) => node.patch({ [key]: value }))} />

  const body = (): ReactNode => {
    if (opaque) return <p className="text-sm text-muted-foreground">{t("ed.b.insert.opaqueText")}</p>
    if (block.Type === "file") return <FileRow block={block} busy={upload?.progress !== undefined} />
    if (block.Type === "embed") {
      const video = parseVideoLink(block.Url)
      const provider = video ? (video.Provider === "vimeo" ? "Vimeo" : "YouTube") : ""
      return <>
        <VideoCard title={block.Title || t("ed.d.theory.video")} note={provider} cover={cover}
          play={video && <a className="theory-video__play" href={videoLink(video.Provider, video.VideoID)} target="_blank" rel="noopener noreferrer" aria-label={t("ed.d.theory.open", { provider })}><Play aria-hidden="true" /></a>} />
        {line("Url", t("ed.b.block.link"), { keep: !video })}
        {block.Url && !video && <p role="alert" className="text-xs font-medium text-destructive">{t("ed.b.val.videoLink")}</p>}
        {line("Title", t("ed.b.block.title"), { prefix: t("ed.b.insert.titlePrefix"), maxLength: 120 })}
        {caption()}
        {extras(["Poster"])}
      </>
    }
    if (block.Type === "video") return <>
      {block.FileID ? <FileVideo key={`${block.FileID}:${block.Subtitles?.FileID}`} fileId={block.FileID} title={block.Title || block.Name} posterId={block.Poster?.FileID} subtitlesId={block.Subtitles?.FileID} /> : <p className="text-sm [overflow-wrap:anywhere]">{block.Name}</p>}
      {line("Title", t("ed.b.block.title"), { prefix: t("ed.b.insert.titlePrefix"), maxLength: 120 })}
      {caption()}
      {extras(["Poster", "Subtitles"])}
    </>
    return <>
      {block.FileID
        // eslint-disable-next-line @next/next/no-img-element -- a stored file of the API, not a static asset.
        ? <img src={exerciseInlineURL(block.FileID)} alt={block.Alt} className="max-w-full self-start rounded-md border border-border" />
        : <p className="text-sm [overflow-wrap:anywhere]">{block.Name}</p>}
      {line("Alt", t("ed.b.block.alt"), { prefix: t("ed.b.insert.alt"), help: t("ed.b.insert.alt.help"), placeholder: t("ed.b.insert.alt.placeholder"), maxLength: 200, keep: Boolean(block.Alt) })}
      {caption()}
    </>
  }

  return <div ref={root} {...(replaceable ? fieldProps(`${at}.FileID`, fileError) : {})} tabIndex={api.disabled ? -1 : 0} role="group" aria-label={block.Name ? `${kind}: ${block.Name}` : kind}
    aria-keyshortcuts="Alt+ArrowUp Alt+ArrowDown Delete" className="theory-insert__box" data-menu={menu || undefined} data-testid="theory-insert" data-type={block.Type} onKeyDown={onKeyDown}>
    {tools}
    {body()}
    {upload?.progress !== undefined && <p role="status" className="flex items-center gap-2 text-xs text-muted-foreground"><Spinner size="sm" />{t("admin.exFiles.uploadingProgress", { percent: upload.progress })}</p>}
    {upload?.error && <p role="alert" className="text-xs font-medium text-destructive">{upload.error}</p>}
    {replaceable && <FieldError path={`${at}.FileID`} />}
  </div>
}

function InsertLine({ path, label, prefix, help, placeholder = label, keep, value, maxLength, disabled, onValue }: { path: string; label: string; prefix?: string; help?: string; placeholder?: string; keep?: boolean; value: string; maxLength?: number; disabled: boolean; onValue: (value: string) => void }) {
  const error = useFieldError(path)
  return <div className="theory-insert__edit" data-keep={keep || Boolean(error) || undefined}>
    <div className="theory-insert__line">
      {prefix && <span><span aria-hidden="true">{prefix}</span>{help && <FieldHelp text={help} />}</span>}
      <input {...fieldProps(path, error)} aria-label={label} placeholder={placeholder} value={value} maxLength={maxLength} disabled={disabled} onChange={(event) => onValue(event.target.value)} />
    </div>
    <FieldError path={path} />
  </div>
}

const SLOTS = {
  Poster: { name: "ed.b.insert.poster", add: "ed.b.insert.poster.add", remove: "ed.b.insert.poster.remove" },
  Subtitles: { name: "ed.b.insert.subtitles", add: "ed.b.insert.subtitles.add", remove: "ed.b.insert.subtitles.remove" },
} as const

/** The cover and the subtitles: only while the insert is selected, or while a file goes up or is refused. */
function Extras({ api, block, at, slots, onRemove }: { api: InsertApi; block: ContentFormValues; at: string; slots: Slot[]; onRemove: (slot: Slot) => void }) {
  const t = useT()
  const poster = useFieldError(`${at}.Poster`)
  const subtitles = useFieldError(`${at}.Subtitles`)
  const errors = { Poster: poster, Subtitles: subtitles }
  const keep = slots.some((slot) => errors[slot] || api.uploads[`${block.Key}:${slot}`])
  return <div className="theory-insert__edit" data-keep={keep || undefined}>
    {slots.map((slot) => {
      const file = block[slot]
      const upload = api.uploads[`${block.Key}:${slot}`]
      const names = SLOTS[slot]
      return <div key={slot} {...fieldProps(`${at}.${slot}`, errors[slot])} role="group" aria-label={t(names.name)} className="group theory-insert__file" data-empty={!file || undefined}>
        {upload?.progress !== undefined
          ? <p role="status" className="flex items-center gap-2"><Spinner size="sm" />{t("admin.exFiles.uploadingProgress", { percent: upload.progress })}</p>
          : file
            ? <>
              <span>{t(names.name)}:</span>
              <button type="button" disabled={api.disabled} onClick={() => api.attach(block.Key, slot)}>{file.Name}</button>
              {!api.disabled && <RemoveAction ariaLabel={t(names.remove)} onClick={() => onRemove(slot)} />}
            </>
            : !api.disabled && <button type="button" onClick={() => api.attach(block.Key, slot)}>{t(names.add)}</button>}
        {upload?.error && <p role="alert" className="text-xs font-medium text-destructive">{upload.error}</p>}
        <FieldError path={`${at}.${slot}`} />
      </div>
    })}
  </div>
}

function CoverImage({ fileId }: { fileId: string }) {
  // eslint-disable-next-line @next/next/no-img-element -- a stored file of the API, not a static asset.
  return <img className="theory-video__cover" src={exerciseInlineURL(fileId)} alt="" />
}

/** A film as a card. Nothing is loaded from the provider or of the film until it is played. */
function VideoCard({ title, note, play, cover }: { title: string; note?: string; play: ReactNode; cover?: ReactNode }) {
  return <div className="theory-video">
    {cover}
    {play}
    <p className="theory-video__title">{title}{note && <span>{note}</span>}</p>
  </div>
}

function FileVideo({ fileId, title, posterId, subtitlesId }: { fileId: string; title: string; posterId?: string; subtitlesId?: string }) {
  const t = useT()
  const [playing, setPlaying] = useState(false)
  // A track of another origin is read only by a film asked for with the session.
  if (playing) return <video src={exerciseInlineURL(fileId)} controls autoPlay aria-label={title} crossOrigin={subtitlesId ? "use-credentials" : undefined} className="aspect-video w-full rounded-md bg-black">
    {subtitlesId && <track kind="captions" srcLang="uk" label={t("ed.b.insert.subtitles")} src={exerciseInlineURL(subtitlesId)} />}
  </video>
  return <VideoCard title={title} cover={posterId && <CoverImage fileId={posterId} />} play={<button type="button" className="theory-video__play" aria-label={t("ed.b.insert.play", { name: title })} onClick={() => setPlaying(true)}><Play aria-hidden="true" /></button>} />
}

function FileRow({ block, busy: uploading }: { block: ContentFormValues; busy: boolean }) {
  const t = useT()
  const size = block.Size
  const { download, busy, error } = useAttachmentDownload({ FileID: block.FileID, Name: block.Name })
  return <>
    <div className="flex min-h-11 min-w-0 items-center gap-3 rounded-md border border-border py-1 pl-3 pr-1 dark:border-[var(--ib-control)]">
      <FileIcon aria-hidden="true" className="h-4 w-4 shrink-0 text-muted-foreground" />
      <span className="min-w-0 flex-1 truncate text-sm">{block.Name}</span>
      {size !== undefined && <span className="shrink-0 text-xs text-muted-foreground">{formatBytes(Math.max(size, 1024))}</span>}
      {block.FileID && !uploading && <HoverTooltip text={t("admin.exFiles.download")}>
        <Button type="button" variant="ghost" size="icon" aria-label={t(busy ? "admin.exFiles.downloading" : "admin.exTest.downloadFile", { name: block.Name })} aria-busy={busy || undefined} disabled={busy} onClick={() => void download()}>
          {busy ? <Spinner size="sm" /> : <Download aria-hidden="true" className="h-4 w-4 text-primary" />}
        </Button>
      </HoverTooltip>}
    </div>
    {error && <p role="alert" className="text-xs text-destructive">{error}</p>}
  </>
}
