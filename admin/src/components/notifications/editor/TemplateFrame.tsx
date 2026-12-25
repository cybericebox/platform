import type { ReactNode } from "react"

/** The panel of a preview: the preview fills it edge to edge. */
export function PreviewPanel({ children }: { children: ReactNode }) {
  return <div className="flex min-h-[36rem] min-w-0 flex-col overflow-hidden rounded-lg border border-border bg-card xl:min-h-0">{children}</div>
}

/**
 * The page of a message template: the title stays, the fields scroll on the left, the preview is always in sight on the
 * right. A version that cannot be changed is only its preview. On a narrow screen the preview follows the fields.
 */
export function TemplateFrame({ header, form, preview, children }: { header: ReactNode; form: ReactNode | null; preview: ReactNode; children?: ReactNode }) {
  return <div className="ib-index">
    {header}
    <div className={`grid min-h-0 flex-1 content-start gap-4 max-xl:overflow-y-auto xl:content-stretch ${form ? "xl:grid-cols-[minmax(0,1fr)_minmax(400px,45%)]" : ""}`}>
      {form && <div className="min-w-0 rounded-lg border border-border bg-card p-5 xl:min-h-0 xl:overflow-y-auto">{form}</div>}
      <PreviewPanel>{preview}</PreviewPanel>
    </div>
    {children}
  </div>
}
