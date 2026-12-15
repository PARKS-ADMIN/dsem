"use client";
import { ChevronDown, ChevronRight, Download, Eye, FilePlus2, UploadCloud } from "lucide-react";
import { useRef, useState, type DragEvent } from "react";
import { Alert, Button, cx } from "@/components/ui";
import { confirmUpload, getDocumentUrl, prepareUpload } from "@/lib/actions/documents";
import type { DocumentRow } from "@/lib/data/molds";
import { fileSize } from "@/lib/format";
import { t } from "@/lib/i18n";
import { createClient } from "@/lib/supabase/browser";

type Doc = DocumentRow & { history: DocumentRow[] };
type Msg = { tone: "ok" | "bad" | "info"; text: string };

const PREVIEWABLE = /^(image\/|application\/pdf)/;

function when(iso: string) {
  return new Date(iso).toLocaleString("ko-KR", { timeZone: "Asia/Seoul", year: "2-digit", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" });
}

/** S31 도면·문서 탭: 끌어다 놓기 업로드, 리비전, 내려받기·미리보기 */
export function DocumentsPanel({ moldId, docs, editable, maxBytes }: { moldId: string; docs: Doc[]; editable: boolean; maxBytes: number }) {
  const [busy, setBusy] = useState<string | null>(null);
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [over, setOver] = useState(false);
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const fileInput = useRef<HTMLInputElement>(null);
  const revInput = useRef<HTMLInputElement>(null);
  const [revTarget, setRevTarget] = useState<string | null>(null);
  const maxLabel = `${Math.round(maxBytes / 1024 / 1024)}MB`;

  async function uploadOne(file: File, replacesId?: string): Promise<Msg> {
    if (file.size > maxBytes) return { tone: "bad", text: t("molds.docs.tooBig", { name: file.name, max: maxLabel }) };
    setBusy(file.name);
    try {
      const prep = await prepareUpload({ moldId, fileName: file.name, size: file.size });
      if (prep.error || !prep.path || !prep.token) return { tone: "bad", text: prep.error ?? t("molds.docs.failed", { name: file.name }) };
      const { error } = await createClient()
        .storage.from("documents")
        .uploadToSignedUrl(prep.path, prep.token, file, { contentType: file.type || "application/octet-stream" });
      if (error) return { tone: "bad", text: t("molds.docs.failed", { name: file.name }) };
      const done = await confirmUpload({ moldId, path: prep.path, fileName: file.name, size: file.size, mime: file.type, replacesId });
      if (done.error) return { tone: "bad", text: done.error };
      return { tone: "ok", text: t("molds.docs.uploaded", { name: file.name }) };
    } catch {
      return { tone: "bad", text: t("molds.docs.failed", { name: file.name }) };
    } finally {
      setBusy(null);
    }
  }

  async function uploadMany(files: FileList | File[], replacesId?: string) {
    const list = Array.from(files);
    if (list.length === 0) return;
    const results: Msg[] = [];
    // 큰 파일이 많을 수 있으니 한 번에 하나씩
    for (const f of list) results.push(await uploadOne(f, replacesId));
    setMsgs(results);
  }

  async function open_(docId: string, mode: "download" | "preview") {
    const res = await getDocumentUrl(docId, mode);
    if (res.error || !res.url) {
      setMsgs([{ tone: "bad", text: res.error ?? t("common.unknownError") }]);
      return;
    }
    if (mode === "preview") window.open(res.url, "_blank", "noopener");
    else window.location.assign(res.url);
  }

  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    setOver(false);
    if (!editable || busy) return;
    void uploadMany(e.dataTransfer.files);
  };

  const row = (d: DocumentRow, latest: boolean, historyCount = 0) => (
    <tr key={d.id} className={cx("border-t border-slate-100", !latest && "bg-slate-50 text-slate-500")}>
      <td className="px-3 py-2">
        <div className="flex items-center gap-1.5">
          {latest && historyCount > 0 ? (
            <button
              type="button"
              className="rounded p-0.5 hover:bg-slate-200"
              aria-expanded={Boolean(open[d.id])}
              aria-label={t("molds.docs.history", { n: historyCount })}
              onClick={() => setOpen((o) => ({ ...o, [d.id]: !o[d.id] }))}
            >
              {open[d.id] ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
            </button>
          ) : (
            <span className="inline-block w-5" />
          )}
          <span className={cx("break-all", latest && "font-medium")}>{d.file_name}</span>
        </div>
        {latest && historyCount > 0 && <p className="ml-6 text-xs text-slate-500">{t("molds.docs.history", { n: historyCount })}</p>}
      </td>
      <td className="px-3 py-2 num">Rev.{d.revision}</td>
      <td className="px-3 py-2 text-right num">{fileSize(d.size_bytes)}</td>
      <td className="px-3 py-2">{d.uploaderName ?? "–"}</td>
      <td className="px-3 py-2 text-sm num">{when(d.created_at)}</td>
      <td className="px-2 py-2">
        <div className="flex flex-wrap justify-end gap-1">
          {d.mime_type && PREVIEWABLE.test(d.mime_type) && (
            <Button type="button" variant="ghost" className="min-h-9 px-2 text-sm" onClick={() => void open_(d.id, "preview")}>
              <Eye className="h-4 w-4" /> {t("molds.docs.preview")}
            </Button>
          )}
          <Button type="button" variant="ghost" className="min-h-9 px-2 text-sm" onClick={() => void open_(d.id, "download")}>
            <Download className="h-4 w-4" /> {t("molds.docs.download")}
          </Button>
          {latest && editable && (
            <Button
              type="button"
              variant="ghost"
              className="min-h-9 px-2 text-sm"
              disabled={Boolean(busy)}
              onClick={() => {
                setRevTarget(d.id);
                revInput.current?.click();
              }}
            >
              <FilePlus2 className="h-4 w-4" /> {t("molds.docs.newRev")}
            </Button>
          )}
        </div>
      </td>
    </tr>
  );

  return (
    <div className="space-y-4">
      {editable && (
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setOver(true);
          }}
          onDragLeave={() => setOver(false)}
          onDrop={onDrop}
          className={cx(
            "flex flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed px-4 py-8 text-center",
            over ? "border-brand-500 bg-brand-50" : "border-slate-300 bg-white",
          )}
        >
          <UploadCloud className="h-8 w-8 text-brand-500" aria-hidden />
          <button type="button" className="text-[15px] font-semibold text-brand-700 hover:underline" disabled={Boolean(busy)} onClick={() => fileInput.current?.click()}>
            {t("molds.docs.drop")}
          </button>
          <p className="text-sm text-slate-500">{t("molds.docs.dropHelp", { max: maxLabel })}</p>
          <input
            ref={fileInput}
            type="file"
            multiple
            className="sr-only"
            aria-label={t("molds.docs.drop")}
            data-testid="doc-input"
            onChange={(e) => {
              const files = e.target.files;
              if (files) void uploadMany(Array.from(files));
              e.target.value = "";
            }}
          />
          <input
            ref={revInput}
            type="file"
            className="sr-only"
            aria-label={t("molds.docs.newRev")}
            data-testid="rev-input"
            onChange={(e) => {
              const files = e.target.files;
              if (files && revTarget) void uploadMany(Array.from(files).slice(0, 1), revTarget);
              e.target.value = "";
              setRevTarget(null);
            }}
          />
        </div>
      )}

      {busy && <Alert tone="info">{t("molds.docs.uploading", { name: busy })}</Alert>}
      {msgs.map((m, i) => (
        <Alert key={i} tone={m.tone}>
          {m.text}
        </Alert>
      ))}

      {docs.length === 0 ? (
        <p className="py-6 text-center text-slate-500">{t("molds.docs.empty")}</p>
      ) : (
        <div className="overflow-x-auto rounded-lg border border-slate-200">
          <table className="w-full min-w-[820px] text-[15px]">
            <thead className="bg-slate-50 text-left text-sm text-slate-600">
              <tr>
                <th className="px-3 py-2 font-semibold">{t("molds.docs.name")}</th>
                <th className="w-20 px-3 py-2 font-semibold">{t("molds.docs.rev")}</th>
                <th className="w-24 px-3 py-2 text-right font-semibold">{t("molds.docs.size")}</th>
                <th className="w-28 px-3 py-2 font-semibold">{t("molds.docs.uploader")}</th>
                <th className="w-36 px-3 py-2 font-semibold">{t("molds.docs.at")}</th>
                <th className="px-3 py-2" />
              </tr>
            </thead>
            <tbody>{docs.flatMap((d) => [row(d, true, d.history.length), ...(open[d.id] ? d.history.map((h) => row(h, false)) : [])])}</tbody>
          </table>
        </div>
      )}
    </div>
  );
}
