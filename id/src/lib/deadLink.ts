import { ApiError } from "@/api/client"

// The answers to a link from a letter that no longer works: a code that is wrong or already used, and one that ran out.
const CODE_INVALID = 20501
const CODE_EXPIRED = 20502

/** The link is the reason, not the network or the server: only a new link helps. */
export const isDeadLink = (err: unknown): boolean => err instanceof ApiError && (err.code === CODE_INVALID || err.code === CODE_EXPIRED)
