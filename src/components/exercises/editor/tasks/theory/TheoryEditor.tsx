"use client"

import { useT } from "@/i18n/useT"
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react"
import { EditorRefPlugin } from "@lexical/react/LexicalEditorRefPlugin"
import { $getRoot, HISTORY_MERGE_TAG, type LexicalEditor } from "lexical"
import RichTextEditor, { EMIT_MERGED_TAG, type LexicalState } from "@/components/editor/RichTextEditor"
import { uploadExerciseAttachment } from "@/api/exercises/files"
import { MAX_CONTENT_BLOCKS } from "@/api/exercises/model"
import { t } from "@/i18n/t"
import type { ContentFormValues } from "@/lib/editor/content"
import { exerciseErrorMessage } from "@/lib/exerciseErrors"
import { useExerciseId } from "../../../ExerciseIdContext"
import { InsertContext, type InsertApi, type Upload } from "./insertContext"
import { $isInsertNode, TheoryInsertNode } from "./InsertNode"
import { $putInsert, InsertPlugins, newInsert, type InsertActions, type Spot } from "./InsertPlugins"
import { kindOfFile, MEDIA, type Slot, type UploadKind } from "./media"
import { contentSignature, joinBlocks, splitDocument } from "./theoryDocument"

const NODES = [TheoryInsertNode]

/** Why a file cannot be an insert of that kind, or null. The server checks the content again on save. */
function refusal(file: File, kind: UploadKind): string | null {
  if (kind === "file") return null
  if (!(MEDIA[kind].accept as readonly string[]).includes(file.type)) return t(kind === "image" ? "ed.b.block.imageType" : "ed.b.block.videoType")
  return tooBig(file, MEDIA[kind].max)
}

const tooBig = (file: File, max: number) => (file.size > max ? t("ed.b.block.tooBig", { max: max / 1024 / 1024 }) : null)

function slotRefusal(file: File, slot: Slot): string | null {
  if (slot === "Poster") return refusal(file, "image")
  // Some systems give a .vtt no type at all; the server reads the content anyway.
  if (file.type !== "text/vtt" && !/\.vtt$/i.test(file.name)) return t("ed.b.block.subtitlesType")
  return tooBig(file, MEDIA.subtitles.max)
}

export type TheoryEditorProps = {
  /** The form path of the blocks. */
  base: string
  blocks: ContentFormValues[]
  disabled: boolean
  invalid: boolean
  describedBy?: string
  ariaLabel: string
  onChange: (blocks: ContentFormValues[]) => void
  /** A finished upload, for an insert whose editor is already gone (another task is open). */
  onStored: (key: string, change: Partial<ContentFormValues>) => void
  children?: ReactNode
}

/** The one field of a theory task: text with pictures, films, video links and files between its paragraphs. */
export function TheoryEditor({ base, blocks, disabled, invalid, describedBy, ariaLabel, onChange, onStored }: TheoryEditorProps) {
  const t = useT()
  const exerciseId = useExerciseId()
  const editor = useRef<LexicalEditor | null>(null)
  const signature = contentSignature(blocks)
  // The document of the editor belongs to the list it was cut into; another list (a reload) opens as a new document.
  // The form shows a change of the editor a render later: what was handed to it and not yet seen is not a reload.
  const [opened, setOpened] = useState<{ seen: string; pending: string[]; doc: LexicalState }>(() => ({ seen: signature, pending: [], doc: joinBlocks(blocks) }))
  if (opened.seen !== signature) {
    const own = opened.pending.indexOf(signature)
    setOpened(own >= 0 ? { seen: signature, pending: opened.pending.slice(own + 1), doc: opened.doc } : { seen: signature, pending: [], doc: joinBlocks(blocks) })
  }

  const [uploads, setUploads] = useState<Record<string, Upload>>({})
  const [refused, setRefused] = useState("")
  const picker = useRef<HTMLInputElement>(null)
  const picking = useRef<{ kind: UploadKind; spot?: Spot; replace?: string; slot?: Slot }>({ kind: "file" })
  const focus = useRef<string | null>(null)
  const full = blocks.length >= MAX_CONTENT_BLOCKS
  const mounted = useRef(true)
  useEffect(() => {
    mounted.current = true
    return () => { mounted.current = false }
  }, [])

  const change = (doc: LexicalState) => {
    const next = splitDocument(doc)
    // Opening or clicking around never rewrites the stored blocks.
    if (contentSignature(next) === contentSignature(splitDocument(joinBlocks(blocks)))) return setOpened((current) => ({ ...current, doc }))
    const emitted = contentSignature(next)
    setOpened((current) => ({ ...current, pending: [...current.pending, emitted], doc }))
    onChange(next)
  }

  const upload = useCallback(async (key: string, file: File, slot?: Slot) => {
    const id = slot ? `${key}:${slot}` : key
    const set = (value: Upload | null) => setUploads((all) => {
      const next = { ...all }
      if (value) next[id] = value
      else delete next[id]
      return next
    })
    set({ progress: 0 })
    try {
      const stored = await uploadExerciseAttachment(exerciseId, file, (progress) => set({ progress }))
      set(null)
      const ref = { FileID: stored.FileID, Name: stored.Name }
      const value: Partial<ContentFormValues> = slot ? { [slot]: ref } : { ...ref, Size: stored.Size }
      if (!mounted.current || !editor.current) return onStored(key, value)
      // Not a step of its own in the undo history (undo never goes back to a file that is still going up), yet saved.
      editor.current.update(() => {
        for (const node of $getRoot().getChildren()) if ($isInsertNode(node) && node.block().Key === key) node.patch(value)
      }, { tag: [HISTORY_MERGE_TAG, EMIT_MERGED_TAG] })
    } catch (failure) {
      set({ error: exerciseErrorMessage(failure) })
    }
  }, [exerciseId, onStored])

  /** Adds the inserts of new files and starts their uploads; a refused file is named, the others go on. */
  const add = useCallback((files: File[], kind: UploadKind | null, spot?: Spot) => {
    const added: { block: ContentFormValues; file: File }[] = []
    let problems = ""
    for (const file of files) {
      const as = kind ?? kindOfFile(file)
      const problem = full ? t("ed.b.val.blocksMax", { max: MAX_CONTENT_BLOCKS }) : refusal(file, as)
      if (problem) problems = `${file.name}: ${problem}`
      else added.push({ block: newInsert(as, file.name), file })
    }
    setRefused(problems)
    if (!added.length) return
    // One update, each insert after the one before it: put at the same spot again they would come out reversed.
    editor.current?.update(() => {
      let at = spot
      for (const { block } of added) at = { key: $putInsert(block, at), place: "after" }
    }, { discrete: true })
    for (const { block, file } of added) void upload(block.Key, file)
  }, [upload, full, t])

  const open = useCallback((kind: UploadKind, spot?: Spot, replace?: string, slot?: Slot) => {
    const input = picker.current
    if (!input) return
    picking.current = { kind, spot, replace, slot }
    input.accept = slot === "Subtitles" ? MEDIA.subtitles.accept.join(",") : kind === "file" ? "" : MEDIA[kind].accept.join(",")
    input.value = ""
    input.click()
  }, [])

  const actions = useMemo<InsertActions>(() => ({
    choose: (kind, spot) => {
      if (kind !== "embed") return open(kind, spot)
      const block = newInsert("embed")
      focus.current = block.Key
      editor.current?.update(() => $putInsert(block, spot), { discrete: true })
    },
    addFiles: (files, spot) => add(files, null, spot),
  }), [add, open])

  const picked = (file: File | undefined) => {
    const { kind, spot, replace, slot } = picking.current
    if (!file) return
    if (!replace) return add([file], kind, spot)
    const problem = slot ? slotRefusal(file, slot) : refusal(file, kind)
    if (problem) return setRefused(`${file.name}: ${problem}`)
    setRefused("")
    void upload(replace, file, slot)
  }

  const api = useMemo<InsertApi>(() => ({
    base, blocks, disabled, uploads,
    replace: (key, kind) => open(kind, undefined, key),
    attach: (key, slot) => open("image", undefined, key, slot),
    takeFocus: (key) => {
      if (focus.current !== key) return false
      focus.current = null
      return true
    },
  }), [base, blocks, disabled, uploads, open])

  return <InsertContext.Provider value={api}>
    <RichTextEditor value={opened.doc} onChange={change} extraNodes={NODES} disabled={disabled} invalid={invalid} ariaLabel={ariaLabel} ariaDescribedBy={describedBy}
      className="theory-editor" minHeightClassName="min-h-[320px]" placeholder={blocks.length ? undefined : t("ed.b.insert.placeholder")}
      contentChildren={<>
        <EditorRefPlugin editorRef={editor} />
        {!disabled && <InsertPlugins full={full} actions={actions} />}
      </>} />
    <input ref={picker} type="file" className="hidden" tabIndex={-1} aria-hidden="true" data-testid="theory-file-input" onChange={(event) => picked(event.target.files?.[0])} />
    {refused && <p role="alert" className="text-xs font-medium text-destructive">{refused}</p>}
    {blocks.length > MAX_CONTENT_BLOCKS && <p role="alert" className="text-xs font-medium text-destructive">{t("ed.b.val.blocksMax", { max: MAX_CONTENT_BLOCKS })}</p>}
  </InsertContext.Provider>
}
