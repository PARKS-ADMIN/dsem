"use client";
import { workMinutes } from "@mes/core";
import {
  Camera,
  CheckCircle2,
  Clock,
  Plus,
  RotateCcw,
  X,
  XCircle,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { Alert, Button, buttonClass, cx } from "@/components/ui";
import { finishWork, prepareWorkPhoto } from "@/lib/actions/shop";
import type { OpenLog, Option } from "@/lib/data/shop";
import { t } from "@/lib/i18n";
import { createClient } from "@/lib/supabase/browser";
import { isNetworkError, sendOrQueue } from "@/lib/shop/offline";
import { hm } from "./shop-home";

type Result = "done" | "partial" | "defect";
const MAX_PHOTOS = 5;

/** ISO → datetime-local 칸 값 (한국 시간) */
function toLocalInput(iso: string): string {
  return new Date(Date.parse(iso) + 9 * 3600_000).toISOString().slice(0, 16);
}
/** datetime-local 칸 값(한국 시간) → ISO */
function fromLocalInput(v: string): string | null {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(v)) return null;
  return new Date(`${v}:00+09:00`).toISOString();
}
const hhmm = (iso: string) =>
  new Date(iso).toLocaleTimeString("ko-KR", {
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
    timeZone: "Asia/Seoul",
  });

/** 사진을 긴 변 1600px JPEG 로 줄인다 (PRD 8.5). 실패하면 원본 */
async function shrink(file: File): Promise<Blob> {
  try {
    const bmp = await createImageBitmap(file);
    const scale = Math.min(1, 1600 / Math.max(bmp.width, bmp.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(bmp.width * scale);
    canvas.height = Math.round(bmp.height * scale);
    canvas.getContext("2d")?.drawImage(bmp, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob | null>((res) =>
      canvas.toBlob(res, "image/jpeg", 0.85),
    );
    return blob ?? file;
  } catch {
    return file;
  }
}

/** S41 작업 종료 입력 */
export function FinishForm({
  log,
  defectTypes,
  lunch,
}: {
  log: OpenLog;
  defectTypes: Option[];
  lunch: { lunchStart: string; lunchEnd: string };
}) {
  const router = useRouter();
  const [now, setNow] = useState(() => Date.now());
  const [result, setResult] = useState<Result | null>(null);
  const [defect, setDefect] = useState<string | null>(null);
  const [values, setValues] = useState<number[]>([]);
  const [valueText, setValueText] = useState("");
  const [note, setNote] = useState("");
  const [photos, setPhotos] = useState<{ path: string; url: string }[]>([]);
  const [uploading, setUploading] = useState(0);
  const [editing, setEditing] = useState(false);
  const [startText, setStartText] = useState(() => toLocalInput(log.startedAt));
  const [endText, setEndText] = useState(() =>
    toLocalInput(new Date().toISOString()),
  );
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [offline, setOffline] = useState(false);
  const [pending, start] = useTransition();
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 15_000);
    return () => clearInterval(id);
  }, []);

  const startIso = editing
    ? (fromLocalInput(startText) ?? log.startedAt)
    : log.startedAt;
  const endIso = editing
    ? (fromLocalInput(endText) ?? new Date(now).toISOString())
    : new Date(now).toISOString();
  const openPause = log.pausedSince
    ? Math.max(0, (now - Date.parse(log.pausedSince)) / 60_000)
    : 0;
  const minutes = workMinutes(
    startIso,
    endIso,
    lunch,
    log.pausedMinutes + openPause,
  );

  function addValue() {
    const n = Number(valueText.replace(",", "."));
    if (valueText.trim() === "" || !Number.isFinite(n)) return;
    setValues((v) => [...v, n].slice(0, 20));
    setValueText("");
  }

  async function onFiles(files: FileList | null) {
    if (!files) return;
    setError(null);
    const list = Array.from(files).slice(0, MAX_PHOTOS - photos.length);
    if (files.length > list.length)
      setError(t("shop.finish.photoMax", { n: MAX_PHOTOS }));
    for (const f of list) {
      setUploading((u) => u + 1);
      try {
        const blob = await shrink(f);
        const prep = await prepareWorkPhoto(log.id);
        if (!prep.path || !prep.token) throw new Error(prep.error);
        const { error: upErr } = await createClient()
          .storage.from("work-photos")
          .uploadToSignedUrl(prep.path, prep.token, blob, {
            contentType: "image/jpeg",
          });
        if (upErr) throw upErr;
        setPhotos((p) => [
          ...p,
          { path: prep.path!, url: URL.createObjectURL(blob) },
        ]);
      } catch {
        setError(t("shop.finish.photoFailed"));
      } finally {
        setUploading((u) => u - 1);
      }
    }
    if (fileRef.current) fileRef.current.value = "";
  }

  function save() {
    setError(null);
    if (!result) return setError(t("shop.finish.pickResult"));
    if (result === "defect" && !defect)
      return setError(t("shop.finish.pickDefect"));
    if (editing && !reason.trim())
      return setError(t("shop.finish.reasonRequired"));
    start(async () => {
      let r: { ok?: boolean; error?: string };
      try {
        r = await finishWork({
          logId: log.id,
          result,
          defectTypeId: result === "defect" ? defect : null,
          inspectionValues: values,
          note,
          photoPaths: photos.map((p) => p.path),
          editedStart: editing ? fromLocalInput(startText) : null,
          editedEnd: editing ? fromLocalInput(endText) : null,
          editReason: editing ? reason : "",
        });
      } catch (e) {
        if (!isNetworkError(e)) throw e;
        // 연결이 끊김: 이 기기에 저장해 두고 연결되면 보낸다 (F2-7). 시각 수정은 사무실에서
        await sendOrQueue({
          kind: "finish",
          payload: {
            logId: log.id,
            startEventId: null,
            result,
            defectTypeId: result === "defect" ? defect : null,
            inspectionValues: values,
            note,
            photoPaths: photos.map((p) => p.path),
          },
        });
        setOffline(true);
        return;
      }
      if (r.error) setError(r.error);
      else router.push("/shop?saved=1");
    });
  }

  const results: { key: Result; icon: typeof CheckCircle2; tone: string }[] = [
    { key: "done", icon: CheckCircle2, tone: "border-ok bg-ok/10 text-ok" },
    {
      key: "partial",
      icon: RotateCcw,
      tone: "border-brand-600 bg-brand-50 text-brand-700",
    },
    { key: "defect", icon: XCircle, tone: "border-bad bg-red-50 text-bad" },
  ];

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-extrabold">{t("shop.finish.title")}</h1>
        <p className="mt-1 text-lg text-slate-700">
          {log.moldNo} · {log.processName}
          {log.partName ? ` · ${log.partName}` : ""}
          {log.equipmentName ? ` · ${log.equipmentName}` : ""}
        </p>
      </div>

      <section className="rounded-2xl border border-slate-200 bg-white p-4">
        <div className="flex flex-wrap items-center gap-x-6 gap-y-2 text-lg">
          <span>
            {t("shop.finish.startAt")} <b className="num">{hhmm(startIso)}</b>
          </span>
          <span>
            {t("shop.finish.endAt")} <b className="num">{hhmm(endIso)}</b>
          </span>
          <span>
            {t("shop.finish.workTime")}{" "}
            <b className="num text-2xl" data-testid="work-time">
              {hm(minutes)}
            </b>
          </span>
        </div>
        <p className="mt-1 text-sm text-slate-500">
          {t("shop.finish.workTimeHelp")}
        </p>
        {!editing ? (
          <button
            type="button"
            onClick={() => setEditing(true)}
            className="mt-3 inline-flex min-h-16 items-center gap-2 rounded-xl border border-slate-300 px-5 text-lg font-semibold text-brand-700"
          >
            <Clock className="h-4 w-4" aria-hidden />{" "}
            {t("shop.finish.editTime")}
          </button>
        ) : (
          <div className="mt-3 grid gap-3 sm:grid-cols-2">
            <label className="block">
              <span className="mb-1 block text-sm font-semibold">
                {t("shop.finish.startAt")}
              </span>
              <input
                type="datetime-local"
                value={startText}
                onChange={(e) => setStartText(e.target.value)}
                className="min-h-12 w-full rounded-xl border border-slate-300 px-3 text-lg"
              />
            </label>
            <label className="block">
              <span className="mb-1 block text-sm font-semibold">
                {t("shop.finish.endAt")}
              </span>
              <input
                type="datetime-local"
                value={endText}
                onChange={(e) => setEndText(e.target.value)}
                className="min-h-12 w-full rounded-xl border border-slate-300 px-3 text-lg"
              />
            </label>
            <label className="block sm:col-span-2">
              <span className="mb-1 block text-sm font-semibold">
                {t("shop.finish.editReason")}{" "}
                <span className="text-bad">*</span>
              </span>
              <input
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                className="min-h-12 w-full rounded-xl border border-slate-300 px-3 text-lg"
              />
            </label>
          </div>
        )}
      </section>

      <fieldset>
        <legend className="mb-2 text-xl font-bold">
          {t("shop.finish.result")}
        </legend>
        <div className="grid grid-cols-3 gap-3">
          {results.map(({ key, icon: Icon, tone }) => (
            <button
              key={key}
              type="button"
              aria-pressed={result === key}
              onClick={() => setResult(key)}
              className={cx(
                "flex min-h-24 flex-col items-center justify-center gap-1 rounded-2xl border-2 text-xl font-bold",
                result === key
                  ? tone
                  : "border-slate-200 bg-white text-slate-700",
              )}
            >
              <Icon className="h-7 w-7" aria-hidden />
              {t(`shop.finish.results.${key}`)}
            </button>
          ))}
        </div>
        <p className="mt-2 text-sm text-slate-500">
          {result ? t(`shop.finish.resultHelp.${result}`) : ""}
        </p>
      </fieldset>

      {result === "defect" && (
        <fieldset>
          <legend className="mb-2 text-lg font-bold">
            {t("shop.finish.defectType")}
          </legend>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {defectTypes.map((d) => (
              <button
                key={d.id}
                type="button"
                aria-pressed={defect === d.id}
                onClick={() => setDefect(d.id)}
                className={cx(
                  "min-h-16 rounded-xl border-2 text-lg font-semibold",
                  defect === d.id
                    ? "border-bad bg-red-50 text-bad"
                    : "border-slate-200 bg-white",
                )}
              >
                {d.name}
              </button>
            ))}
          </div>
        </fieldset>
      )}

      <section className="space-y-4 rounded-2xl border border-slate-200 bg-white p-4">
        <div>
          <span className="mb-1 block font-semibold">
            {t("shop.finish.inspection")}{" "}
            <span className="text-sm font-normal text-slate-500">
              ({t("common.optional")})
            </span>
          </span>
          <div className="flex gap-2">
            <input
              value={valueText}
              onChange={(e) => setValueText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  addValue();
                }
              }}
              inputMode="decimal"
              aria-label={t("shop.finish.inspection")}
              className="min-h-16 w-40 rounded-xl border border-slate-300 px-3 text-lg"
            />
            <Button type="button" variant="secondary" size="xl" onClick={addValue}>
              <Plus className="h-4 w-4" aria-hidden /> {t("common.add")}
            </Button>
          </div>
          {values.length > 0 && (
            <ul className="mt-2 flex flex-wrap gap-2">
              {values.map((v, i) => (
                <li
                  key={i}
                  className="flex items-center gap-1 rounded-full bg-slate-100 px-3 py-1 text-lg num"
                >
                  {v}
                  <button
                    type="button"
                    aria-label={t("common.delete")}
                    onClick={() =>
                      setValues((xs) => xs.filter((_, j) => j !== i))
                    }
                  >
                    <X className="h-4 w-4" />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>

        <label className="block">
          <span className="mb-1 block font-semibold">
            {t("shop.finish.memo")}{" "}
            <span className="text-sm font-normal text-slate-500">
              ({t("shop.finish.memoHelp")})
            </span>
          </span>
          <textarea
            value={note}
            onChange={(e) => setNote(e.target.value)}
            rows={3}
            className="w-full rounded-xl border border-slate-300 p-3 text-lg"
          />
        </label>

        <div>
          <input
            ref={fileRef}
            type="file"
            accept="image/*"
            capture="environment"
            multiple
            className="hidden"
            aria-label={t("shop.finish.photo")}
            data-testid="photo-input"
            onChange={(e) => onFiles(e.target.files)}
          />
          <Button
            type="button"
            variant="secondary"
            size="xl"
            disabled={photos.length >= MAX_PHOTOS || uploading > 0}
            onClick={() => fileRef.current?.click()}
          >
            <Camera className="h-5 w-5" aria-hidden /> {t("shop.finish.photo")}{" "}
            ({photos.length}/{MAX_PHOTOS})
          </Button>
          {uploading > 0 && (
            <span className="ml-3 text-slate-500">
              {t("shop.finish.uploading")}
            </span>
          )}
          {photos.length > 0 && (
            <ul className="mt-3 flex flex-wrap gap-2" data-testid="photo-list">
              {photos.map((p) => (
                <li key={p.path} className="relative">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={p.url}
                    alt=""
                    className="h-20 w-20 rounded-lg object-cover"
                  />
                  <button
                    type="button"
                    aria-label={t("common.delete")}
                    onClick={() =>
                      setPhotos((xs) => xs.filter((x) => x.path !== p.path))
                    }
                    className="absolute -top-2 -right-2 rounded-full bg-white p-1 shadow"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </section>

      {error && <Alert tone="bad">{error}</Alert>}
      {offline && <Alert tone="warn">{t("shop.offline.savedOffline")}</Alert>}

      <div className="grid grid-cols-2 gap-3">
        <Link
          href="/shop"
          className={cx(buttonClass("secondary", "xl"), "min-h-16 text-xl")}
        >
          {t("common.cancel")}
        </Link>
        <Button
          type="button"
          size="xl"
          onClick={save}
          disabled={pending || uploading > 0}
          className="min-h-16 text-xl"
        >
          {pending ? t("common.saving") : t("common.save")}
        </Button>
      </div>
    </div>
  );
}
