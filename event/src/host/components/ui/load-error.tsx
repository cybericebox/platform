import type {ComponentProps} from "react"
import {EventLoadError} from "@/components/event/EventLoadError"

/** The event's load error as the shared components ask for it. `selfRestores` says nothing here: the event's block never reads again by itself. */
export function LoadError(props: ComponentProps<typeof EventLoadError> & {selfRestores?: boolean}) {
    const own = {...props}
    delete own.selfRestores
    return <EventLoadError {...own} />
}
