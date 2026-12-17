import { cookies } from "next/headers";
// Placeholder identity until real auth (e.g. Clerk) is added: an anonymous per-browser id set by middleware.
export function currentUserId(): string {
  return cookies().get("pp_uid")?.value ?? "anonymous";
}
