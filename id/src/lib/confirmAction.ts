import type { t as translate } from "@/i18n/t"

// What the person is asked to confirm. The code comes from the server (routerights/actions.go) through the site that
// waits; the words are only here. A code from the address that is not in the list says nothing: the general text stays.
export const CONFIRM_ACTIONS = [
  "role.give",
  "role.take",
  "role.save",
  "role.delete",
  "group.members",
  "group.delete",
  "user.delete",
  "user.block",
  "user.sessions",
  "event.delete",
  "event.owner",
  "event.team",
  "event.signInAs",
  "mail.sender",
  "mail.server",
  "mail.check",
  "registry.save",
  "registry.check",
  "module.delete",
  "module.owner",
  "module.access",
  "module.export",
  "agent.add",
  "agent.delete",
  "agent.save",
  "agent.check",
  "agent.keys",
  "brain.connect",
  "brain.disconnect",
  "brain.inference",
  "device.rescue",
  "device.reset",
  "account.export",
  "account.email",
  "account.delete",
  "account.password",
  "account.factor",
  "account.google",
] as const

const known = (code: string | null | undefined): code is (typeof CONFIRM_ACTIONS)[number] => (CONFIRM_ACTIONS as readonly string[]).includes(code ?? "")

/** "Confirm to delete the agent." for a known code, else that the action needs a confirmation. */
export const confirmReason = (t: typeof translate, code: string | null | undefined) =>
  known(code) ? t("stepUp.subtitleFor", { action: t(`stepUp.action.${code}`) }) : t("stepUp.subtitle")
