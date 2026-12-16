import { toKstDate } from "@mes/core";
import { t } from "@/lib/i18n";

/** 1234000 → "1,234,000" */
export function won(n: number | null | undefined): string {
  if (n === null || n === undefined || !Number.isFinite(n)) return "–";
  return Math.round(n).toLocaleString("ko-KR");
}

/** 오늘 날짜 (서울) "YYYY-MM-DD" */
export function kstToday(): string {
  return toKstDate(new Date());
}

/** "2026-12-15" → "12/15" (올해가 아니면 "27/01/05") */
export function shortDate(d: string | null | undefined, today = kstToday()): string {
  if (!d) return "–";
  const [y, m, day] = d.slice(0, 10).split("-");
  return y === today.slice(0, 4) ? `${m}/${day}` : `${y.slice(2)}/${m}/${day}`;
}

/** 파일 크기 "12.3 MB" */
export function fileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 ** 2) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 ** 3) return `${(bytes / 1024 ** 2).toFixed(1)} MB`;
  return `${(bytes / 1024 ** 3).toFixed(2)} GB`;
}

/** 서버 오류를 사람이 읽을 문구로. DB 함수가 일부러 보낸 한국어 메시지는 그대로 보여준다 */
export function friendlyError(err: { message?: string; code?: string } | null): string {
  if (!err) return t("common.unknownError");
  if (err.message && /[가-힣]/.test(err.message)) return err.message;
  if (err.code === "42501") return t("common.noPermission");
  if (err.code === "23505") return t("common.duplicate");
  if (err.code === "23503") return t("common.inUse");
  return t("common.unknownError");
}

/** ISO → datetime-local 칸 값 (한국 시간 "YYYY-MM-DDTHH:MM") */
export function toKstInput(iso: string): string {
  return new Date(Date.parse(iso) + 9 * 3600_000).toISOString().slice(0, 16);
}

/** datetime-local 칸 값(한국 시간) → ISO. 형식이 틀리면 null */
export function fromKstInput(v: string): string | null {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(v)) return null;
  return new Date(`${v}:00+09:00`).toISOString();
}

/** ISO → 한국 시간 "HH:MM" (날짜가 base 와 다르면 "M/D HH:MM") */
export function kstTime(iso: string, baseDate?: string): string {
  const s = toKstInput(iso);
  const hm = s.slice(11, 16);
  if (baseDate && s.slice(0, 10) !== baseDate) return `${Number(s.slice(5, 7))}/${Number(s.slice(8, 10))} ${hm}`;
  return hm;
}

/** 분 → "3.5h" 같은 시간 (소수 1자리) */
export function hoursText(minutes: number | null | undefined): string {
  if (!minutes) return "0";
  return String(Math.round((minutes / 60) * 10) / 10);
}

/** 지금 시각(ms). 서버 화면은 로그인 확인(cookies) 뒤에 부른다 (D-002) */
export function nowMs(): number {
  return Date.now();
}
