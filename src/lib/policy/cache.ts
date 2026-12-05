import crypto from "node:crypto";
import type { UserScope } from "./scope";

export const PRIVATE_NO_STORE_HEADERS = {
  "Cache-Control": "private, no-store, no-cache, must-revalidate",
  Vary: "Cookie, Authorization, x-api-key",
} as const;

export function buildScopedCacheKey(
  scope: Pick<UserScope, "user" | "activeUnitIds" | "facultyId">,
  namespace: string,
  params?: Record<string, string | number | boolean | null | undefined>
): string {
  const scopeSig = crypto
    .createHash("sha256")
    .update(
      JSON.stringify({
        uid: scope.user.id,
        role: scope.user.role,
        fid: scope.facultyId,
        uids: [...scope.activeUnitIds].sort(),
        ns: namespace,
        p: params ?? {},
      })
    )
    .digest("hex")
    .slice(0, 20);
  return `${namespace}:${scope.user.role}:${scope.user.id}:${scopeSig}`;
}
