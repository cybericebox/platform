// A frame without the side menu: the top bar stays, the content sits under it.
export function BareShell({ bar, children }: { bar: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className="flex h-dvh flex-col overflow-hidden bg-background">
      {bar}
      <main id="main" tabIndex={-1} className="min-h-0 flex-1 overflow-auto bg-background p-4 md:p-6">{children}</main>
    </div>
  )
}
