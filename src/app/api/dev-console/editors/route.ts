import { NextRequest } from "next/server";
import { devJson, guardDevApi } from "@/lib/dev-console/http";
import {
  applySafeEditorChange,
  getSafeEditorsState,
  type SafeEditInput,
} from "@/lib/dev-console/service";

export async function GET(req: NextRequest) {
  const guard = await guardDevApi(req, { bucketPrefix: "dev-editors-get" });
  if (!guard.ok) return guard.response;

  const state = await getSafeEditorsState();
  return devJson(state);
}

export async function POST(req: NextRequest) {
  const guard = await guardDevApi(req, { write: true, bucketPrefix: "dev-editors-post" });
  if (!guard.ok) return guard.response;

  const body = (await req.json()) as SafeEditInput;
  const result = await applySafeEditorChange(guard.ctx, body);
  if (!result.ok) {
    return devJson({ error: result.error }, result.status);
  }
  return devJson(result);
}
