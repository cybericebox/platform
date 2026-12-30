/** The names the compared lines of a version start with. */
export const diffLabels = (t: (key: string) => string) => ({
  email: { subject: t("ui.tpl.versions.label.subject"), preheader: t("ui.tpl.versions.label.preheader"), button: t("ui.tpl.versions.label.button"), image: t("ui.tpl.versions.label.image") },
  inApp: { title: t("ui.tpl.versions.label.title"), titleEn: t("ui.tpl.versions.label.titleEn"), link: t("ui.tpl.versions.label.link") },
})
