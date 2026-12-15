import ko from "@/messages/ko.json";

type Messages = typeof ko;

/** "auth.login" 같은 점 경로로 문구를 꺼낸다. {name} 자리는 vars 로 채운다. */
export function t(path: string, vars?: Record<string, string | number>): string {
  const value = path.split(".").reduce<unknown>((acc, key) => {
    if (acc && typeof acc === "object") return (acc as Record<string, unknown>)[key];
    return undefined;
  }, ko as Messages);
  if (typeof value !== "string") return path;
  if (!vars) return value;
  return value.replace(/\{(\w+)\}/g, (_, k: string) => String(vars[k] ?? `{${k}}`));
}

/** 배열 문구 (예: 요일, 단계 이름) */
export function tList(path: string): string[] {
  const value = path.split(".").reduce<unknown>((acc, key) => {
    if (acc && typeof acc === "object") return (acc as Record<string, unknown>)[key];
    return undefined;
  }, ko as Messages);
  return Array.isArray(value) ? (value as string[]) : [];
}
