// Names of platform users: an organiser does not read them (see api/client).
export function useUserNames(ids: (string | null | undefined)[]): Record<string, { name: string; href: string }> {
  void ids
  return {}
}
