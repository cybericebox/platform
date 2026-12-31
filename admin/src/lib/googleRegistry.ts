/** The address and the keys of Google Artifact Registry, checked as the server checks them. */

const HOST = /^[a-z0-9]+(-[a-z0-9]+)*-docker\.pkg\.dev$/
const PATH = /^[a-z0-9]+([._-]+[a-z0-9]+)*(\/[a-z0-9]+([._-]+[a-z0-9]+)*){2,}$/

/** Only a host of Artifact Registry: the key is sent to it. */
export const isGoogleHost = (value: string) => HOST.test(value)

/** project/repository/image: the image name is part of the path. */
export const isGooglePath = (value: string) => PATH.test(value)

export function isServiceAccountKey(value: string): boolean {
  try {
    const key = JSON.parse(value) as { type?: unknown; client_email?: unknown; private_key?: unknown } | null
    return key?.type === "service_account" && !!key.client_email && !!key.private_key
  } catch {
    return false
  }
}

/** The saved repository as the two fields of the form. */
export function splitGoogleRepository(repository: string): { host: string; path: string } {
  const slash = repository.indexOf("/")
  return slash < 0 ? { host: "", path: "" } : { host: repository.slice(0, slash), path: repository.slice(slash + 1) }
}
