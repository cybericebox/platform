import type { ReactNode } from "react"

/** «Зберегти» and «Скасувати» of a form: seen only when something is changed, their place is kept, so nothing jumps. */
export function OnChange({ dirty, children }: { dirty: boolean; children: ReactNode }) {
  return <span className={dirty ? "contents" : "invisible contents"}>{children}</span>
}
