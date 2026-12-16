import type { Metadata } from "next";
import { PoForm, type PoItemValue } from "@/components/procurement/po-form";
import { PageHeader } from "@/components/ui";
import { requireMember } from "@/lib/auth";
import { getMoldLinkOptions, getPoFormOptions } from "@/lib/data/procurement";
import { kstToday } from "@/lib/format";
import { t } from "@/lib/i18n";
import type { PoType } from "@/lib/types";

export const metadata: Metadata = { title: t("procurement.newTitle") };
export const instant = false;

const ids = (v: string | string[] | undefined) => (typeof v === "string" ? v.split(",").filter((x) => /^[0-9a-f-]{36}$/i.test(x)) : []);

/**
 * S53 발주 등록.
 * ?mold=…&parts=a,b  → 파트리스트 [선택 부품 발주 만들기] (품목 자동 채움)
 * ?mold=…&tasks=a,b  → 공정 [외주로 전환] (외주가공 발주)
 */
export default async function NewPurchaseOrderPage({ searchParams }: PageProps<"/procurement/new">) {
  const ctx = await requireMember({ roles: ["admin", "manager"] });
  const sp = await searchParams;
  const opts = await getPoFormOptions(ctx.company.id);
  const moldId = typeof sp.mold === "string" && opts.molds.some((m) => m.id === sp.mold) ? sp.mold : "";
  const links = moldId ? await getMoldLinkOptions(ctx.company.id, moldId) : { parts: [], tasks: [] };
  const partIds = ids(sp.parts);
  const taskIds = ids(sp.tasks);
  const type: PoType = taskIds.length || sp.type === "outsourcing" ? "outsourcing" : sp.type === "standard_part" ? "standard_part" : "material";

  let items: PoItemValue[] = [];
  if (type === "outsourcing") {
    items = links.tasks
      .filter((x) => taskIds.includes(x.id))
      .map((x) => ({ part_id: "", task_id: x.id, description: x.label.replace(/^\d+\.\s*/, ""), spec: "", qty: 1, unit_price: "" }));
  } else {
    items = links.parts
      .filter((p) => partIds.includes(p.id))
      .map((p) => ({ part_id: p.id, task_id: "", description: p.label, spec: p.spec ?? "", qty: p.qty || 1, unit_price: "" }));
  }
  if (items.length === 0) items = [{ part_id: "", task_id: "", description: "", spec: "", qty: 1, unit_price: "" }];
  const fitting = opts.suppliers.filter((s) => (type === "outsourcing" ? s.outsourcer : s.supplier));

  return (
    <>
      <PageHeader title={t("procurement.newTitle")} description={t("procurement.newHelp")} />
      <PoForm
        cancelHref={moldId ? `/molds/${moldId}?tab=procurement` : "/procurement"}
        suppliers={opts.suppliers}
        molds={opts.molds}
        links={links}
        initial={{
          type,
          supplier_id: fitting.length === 1 ? fitting[0].id : "",
          mold_id: moldId,
          order_date: kstToday(),
          due_date: "",
          memo: "",
          items,
        }}
      />
    </>
  );
}
