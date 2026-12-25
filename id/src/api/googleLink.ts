import { apiPost } from "./client"

// The backend answers with the Google consent URL once the owner is confirmed (api/client asks when it is not); the
// link itself is made by the OAuth callback.
export async function startGoogleLink(): Promise<string> {
  const res = await apiPost<{ Url: string }>("/api/auth/google/link", undefined)
  return res.Url
}
