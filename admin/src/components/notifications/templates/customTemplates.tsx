export type TemplateChannel = "email" | "in_app"

// The address of a custom template's editor (static export: the id and the page's channel are query parameters).
export function customTemplateHref(channel: TemplateChannel, id?: string): string {
  const query = new URLSearchParams({ channel })
  if (id) query.set("id", id)
  return `/notifications/templates/custom?${query.toString()}`
}
