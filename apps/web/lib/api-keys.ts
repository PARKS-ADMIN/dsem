import "server-only";
import { createHash, randomBytes } from "node:crypto";

/** 새 API 키 원문: "dsem_" + 무작위 32바이트. 화면에 한 번만 보여 주고 DB 에는 해시만 둔다 */
export function newApiKey(): { key: string; prefix: string; hash: string } {
  const key = `dsem_${randomBytes(32).toString("base64url")}`;
  return { key, prefix: key.slice(0, 10), hash: hashApiKey(key) };
}

export function hashApiKey(key: string): string {
  return createHash("sha256").update(key).digest("hex");
}
