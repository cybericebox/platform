import { BusyMark as EventMark } from "@/components/ui/EventButton"

/** The busy mark of a button on an event site: the event logo; idle it only holds the place. */
export function BusyMark({ idle }: { idle?: boolean }) {
  return idle ? <span className="ib-busy-mark" /> : <EventMark />
}
