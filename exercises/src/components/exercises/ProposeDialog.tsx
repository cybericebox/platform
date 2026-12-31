"use client"

import { useT } from "@/i18n/useT"
import { useState } from "react"
import { proposeExercise } from "@/api/exercises/proposals"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Label } from "@/components/ui/label"
import { Textarea } from "@ui/controls/textarea"
import { toast } from "@/components/ui/toast"
import { toastApiError } from "@/components/ui/toastApiError"

export const PROPOSAL_NOTE_LIMIT = 2000

/** The author sends the published version to be checked for all events. */
export function ProposeDialog({ exerciseId, onClose, onProposed }: {
  exerciseId: string
  onClose: () => void
  onProposed: () => void
}) {
  const t = useT()
  const [note, setNote] = useState("")
  const [busy, setBusy] = useState(false)
  const tooLong = note.trim().length > PROPOSAL_NOTE_LIMIT

  async function submit() {
    setBusy(true)
    try {
      await proposeExercise(exerciseId, note)
      toast.success(t("exercises.propose.sent"))
      onProposed()
    } catch (error) {
      toastApiError(error, () => void submit())
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog open onOpenChange={(open) => { if (!open && !busy) onClose() }}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t("exercises.propose.title")}</DialogTitle>
          <DialogDescription>{t("exercises.propose.description")}</DialogDescription>
        </DialogHeader>
        <div className="space-y-1">
          <Label htmlFor="proposal-note">{t("exercises.propose.note")}</Label>
          <Textarea id="proposal-note" rows={4} value={note} aria-invalid={tooLong} aria-describedby={tooLong ? "proposal-note-error" : undefined} onChange={(event) => setNote(event.target.value)} />
          {tooLong && <p id="proposal-note-error" role="alert" className="text-xs text-destructive">{t("exercises.propose.noteTooLong")}</p>}
        </div>
        <DialogFooter>
          <Button type="button" variant="outline" disabled={busy} onClick={onClose}>{t("admin.exPage.dialog.cancel")}</Button>
          <Button type="button" busy={busy} busyLabel={t("exercises.propose.sending")} disabled={tooLong} onClick={() => void submit()}>{t("exercises.propose.submit")}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
