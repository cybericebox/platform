import type { ComponentProps } from "react"
import { EventDateTimePicker } from "@/components/ui/EventDateTimePicker"

type Props = Omit<ComponentProps<typeof EventDateTimePicker>, "ariaLabel"> & { "aria-label": string }

/** The event site's picker (it renders inside its native dialogs) under the shared name. */
export function DateTimePicker({ "aria-label": label, ...props }: Props) {
  return <EventDateTimePicker {...props} ariaLabel={label} />
}
