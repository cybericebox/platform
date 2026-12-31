/**
 * The registries whose address is typed (Google Artifact Registry, Amazon ECR), checked as the server checks them. Only a
 * host of the registry itself is accepted: a key is sent to it.
 */
export type TypedProvider = "google" | "amazon"

const RULES: Record<TypedProvider, { host: RegExp; path: RegExp; account: string }> = {
  google: {
    host: /^[a-z0-9]+(-[a-z0-9]+)*-docker\.pkg\.dev$/,
    // project/repository/image: the image name is part of the path
    path: /^[a-z0-9]+([._-]+[a-z0-9]+)*(\/[a-z0-9]+([._-]+[a-z0-9]+)*){2,}$/,
    account: "_json_key",
  },
  amazon: {
    host: /^[0-9]{12}\.dkr\.ecr\.[a-z]{2}(-[a-z]+)+-[0-9]\.amazonaws\.com$/,
    path: /^(?=.{2,256}$)[a-z0-9]+((\.|_|__|-+)[a-z0-9]+)*(\/[a-z0-9]+((\.|_|__|-+)[a-z0-9]+)*)*$/,
    account: "AWS",
  },
}

export const isTyped = (provider: string): provider is TypedProvider => provider === "google" || provider === "amazon"

/** The user name of the registry's keys; the server sets it by itself. */
export const typedAccount = (provider: TypedProvider) => RULES[provider].account
export const isRegistryHost = (provider: TypedProvider, value: string) => RULES[provider].host.test(value)
export const isRegistryPath = (provider: TypedProvider, value: string) => RULES[provider].path.test(value)

export function isServiceAccountKey(value: string): boolean {
  try {
    const key = JSON.parse(value) as { type?: unknown; client_email?: unknown; private_key?: unknown } | null
    return key?.type === "service_account" && !!key.client_email && !!key.private_key
  } catch {
    return false
  }
}

/** A long-term key of an IAM user; a temporary one (ASIA...) works only with a session token. */
export const isAccessKeyID = (value: string) => /^AKIA[A-Z0-9]{12,124}$/.test(value)
export const isSecretAccessKey = (value: string) => /^[A-Za-z0-9/+=]{16,128}$/.test(value)

/** The saved repository as the two fields of the form. */
export function splitRepository(repository: string): { host: string; path: string } {
  const slash = repository.indexOf("/")
  return slash < 0 ? { host: "", path: "" } : { host: repository.slice(0, slash), path: repository.slice(slash + 1) }
}
