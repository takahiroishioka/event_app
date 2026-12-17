"use client";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { MAX_MASTER_FILE_BYTES, canonicalPack, parseMasterRows, readMasterFile, type MaterialInput, type MasterChange, type MasterPreview, type ParsedMasters, type SupplierInput } from "@/lib/master-import";

const SQL = "https://github.com/takahiroishioka/event_app/blob/main/supabase/migrations/20261217090000_taskspace_material_supplier_masters.sql";
const button = "rounded-lg border border-neutral-300 bg-white px-4 py-2 text-sm text-neutral-700 disabled:opacity-40 aria-pressed:border-[#527ca1] aria-pressed:bg-[#eaf1f8]";
const primary = "rounded-lg bg-[#527ca1] px-5 py-2.5 text-sm font-bold text-white disabled:opacity-40";
const headings: Record<string, string> = { material_code: "原料コード", material_name: "原料名", supplier_code: "仕入先コード", supplier_name: "仕入先名称", order_pack: "手配入数", order_unit: "手配単位" };
const valueText = (key: string, value: unknown) => value == null || value === "" ? "（空欄）" : key === "order_pack" ? canonicalPack(value) || "（空欄）" : String(value);
const messageOf = (error: unknown) => (error as { message?: string })?.message || "処理できませんでした。もう一度お試しください。";

async function readAll<T>(table: string, columns: string, order: string[]) {
  const db = createClient(); const records: T[] = [];
  for (let offset = 0; ; offset += 500) {
    let query = db.from(table).select(columns);
    for (const column of order) query = query.order(column);
    const { data, error } = await query.range(offset, offset + 499);
    if (error) throw error;
    records.push(...(data || []) as unknown as T[]);
    if (!data || data.length < 500) return records;
  }
}

export default function MasterManager() {
  const [suppliers, setSuppliers] = useState<SupplierInput[]>([]);
  const [materials, setMaterials] = useState<MaterialInput[]>([]);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [needsSQL, setNeedsSQL] = useState(false);
  const [notice, setNotice] = useState("");
  const [sheets, setSheets] = useState<{ name: string; rows: unknown[][] }[]>([]);
  const [sheet, setSheet] = useState("");
  const [filename, setFilename] = useState("");
  const [parsed, setParsed] = useState<ParsedMasters | null>(null);
  const [preview, setPreview] = useState<MasterPreview | null>(null);
  const [tab, setTab] = useState<"materials" | "suppliers">("materials");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const operation = useRef(0);
  const showError = useCallback((error: unknown) => {
    setError(messageOf(error));
    setNeedsSQL(["42P01", "42883", "PGRST202", "PGRST205"].includes((error as { code?: string })?.code || ""));
  }, []);
  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [supplierRows, materialRows] = await Promise.all([
        readAll<SupplierInput>("taskspace_supplier_master", "supplier_code,supplier_name", ["supplier_code"]),
        readAll<MaterialInput>("taskspace_material_master", "material_code,material_name,supplier_code,order_pack::text,order_unit", ["material_code", "supplier_code"]),
      ]);
      setSuppliers(supplierRows); setMaterials(materialRows);
    } catch (error) { showError(error); }
    finally { setLoading(false); }
  }, [showError]);
  useEffect(() => { const timer = setTimeout(() => void load(), 0); return () => clearTimeout(timer); }, [load]);
  async function chooseFile(file: File | undefined) {
    if (!file) return;
    const current = ++operation.current;
    setBusy(true); setParsed(null); setPreview(null); setSheets([]); setSheet(""); setError(""); setNotice(""); setFilename(file.name);
    try {
      if (file.size > MAX_MASTER_FILE_BYTES) throw new Error("ファイルは10MB以内のものを選択してください。");
      const data = await readMasterFile(await file.arrayBuffer(), file.name);
      if (current !== operation.current) return;
      if (!data.length) throw new Error("読み込めるシートがありません。");
      setSheets(data);
      let selected = data[0];
      for (const candidate of data) { try { parseMasterRows(candidate.rows); selected = candidate; break; } catch { /* 次のシートも確認 */ } }
      setSheet(selected.name); setParsed(parseMasterRows(selected.rows));
    } catch (error) { if (current === operation.current) showError(error); }
    finally { if (current === operation.current) setBusy(false); }
  }
  function chooseSheet(name: string) {
    setSheet(name); setPreview(null); setParsed(null); setError(""); setNotice("");
    try { const selected = sheets.find(item => item.name === name); if (selected) setParsed(parseMasterRows(selected.rows)); } catch (error) { showError(error); }
  }
  async function compare(apply = false) {
    if (!parsed || busy || apply && !preview) return;
    setBusy(true); setError(""); setNotice("");
    try {
      const { data, error } = await createClient().rpc("import_taskspace_masters", { p_suppliers: parsed.suppliers, p_materials: parsed.materials, p_apply: apply, p_expected_revision: apply ? preview!.revision : null });
      if (error) throw error;
      const result = data as MasterPreview;
      if (apply) {
        setPreview(null);
        setNotice(`反映しました。原料：追加${result.materials.added}件・変更${result.materials.changed}件、仕入先：追加${result.suppliers.added}件・変更${result.suppliers.changed}件。`);
        await load();
      } else setPreview(result);
    } catch (error) { if (apply) setPreview(null); showError(error); }
    finally { setBusy(false); }
  }
  const supplierNames = useMemo(() => new Map(suppliers.map(item => [item.supplier_code, item.supplier_name])), [suppliers]);
  const term = search.trim().toLocaleLowerCase("ja-JP");
  const filteredMaterials = materials.filter(item => `${item.material_code} ${item.material_name} ${item.supplier_code} ${supplierNames.get(item.supplier_code) || ""}`.toLocaleLowerCase("ja-JP").includes(term));
  const filteredSuppliers = suppliers.filter(item => `${item.supplier_code} ${item.supplier_name}`.toLocaleLowerCase("ja-JP").includes(term));
  const count = tab === "materials" ? filteredMaterials.length : filteredSuppliers.length;
  const maxPage = Math.max(1, Math.ceil(count / 50)); const currentPage = Math.min(page, maxPage);
  const start = (currentPage - 1) * 50;
  const changeCount = preview ? preview.materials.added + preview.materials.changed + preview.suppliers.added + preview.suppliers.changed : 0;
  return <main data-taskspace-admin className="min-h-screen px-4 py-8 text-neutral-800 sm:px-6"><div className="mx-auto max-w-6xl space-y-6">
    <nav className="flex flex-wrap gap-5 text-sm text-[#527ca1]"><Link href="/task-manager">← TaskSpace</Link><Link href="/admin/taskspace">ユーザー・共有権限</Link><Link href="/admin/negotiations">商談進捗</Link></nav>
    <header><p className="text-xs tracking-widest text-neutral-500">TASKSPACE MASTERS</p><h1 className="mt-2 text-2xl font-bold">原料・仕入先マスタ</h1><p className="mt-3 text-sm leading-7 text-neutral-500">CSV・Excelを読み込み、追加と変更だけを反映します。原料は「原料コード＋仕入先コード」、仕入先は「仕入先コード」で照合します。ファイルにない行は削除しません。</p></header>
    {error && <div role="alert" className="rounded-xl bg-red-50 p-4 text-sm text-red-700">{error}{needsSQL && <p className="mt-2"><a href={SQL} target="_blank" rel="noopener noreferrer" className="underline">初期設定SQLを開く</a></p>}</div>}
    {notice && <p role="status" className="rounded-xl bg-green-50 p-4 text-sm text-green-800">{notice}</p>}
    <section className="rounded-2xl border border-neutral-200 bg-white p-5 sm:p-6"><h2 className="font-bold">ファイルを差分取り込み</h2><p className="my-3 text-xs leading-6 text-neutral-500">CSV（UTF-8・Shift_JIS）、TSV、Excel（.xls・.xlsx）／10MB・20,000行まで。読み込んだだけでは保存されません。</p>
      <label className="block text-sm">取り込みファイル<input type="file" accept=".csv,.tsv,.txt,.xls,.xlsx" disabled={busy} className="mt-2 block max-w-full text-sm" onChange={event => void chooseFile(event.target.files?.[0])} /></label>
      {sheets.length > 1 && <label className="mt-4 block text-sm">シート<select aria-label="取り込むシート" className="ml-3 rounded-lg border border-neutral-300 p-2" disabled={busy} value={sheet} onChange={e => chooseSheet(e.target.value)}>{sheets.map(item => <option key={item.name}>{item.name}</option>)}</select></label>}
      {parsed && <div className="mt-4 space-y-4"><p className="break-all text-sm">{filename}：{parsed.sourceRows.toLocaleString()}行 → 原料・仕入先の組み合わせ{parsed.materials.length.toLocaleString()}件／仕入先{parsed.suppliers.length.toLocaleString()}件{parsed.duplicateRows > 0 && `（同じ内容の重複${parsed.duplicateRows}行を統合）`}</p>
        <details className="text-xs text-neutral-500"><summary className="cursor-pointer">読み取り列を確認</summary><div className="mt-2 grid gap-2 sm:grid-cols-2">{Object.entries(parsed.columns).map(([key, source]) => <p key={key}>{source} → {headings[key]}</p>)}</div></details>
        {parsed.warnings.length > 0 && <details className="rounded-lg bg-amber-50 p-3 text-xs text-amber-900"><summary className="cursor-pointer">空欄の確認：{parsed.warnings.length}件</summary><ul className="mt-2 max-h-40 list-disc overflow-auto pl-5">{parsed.warnings.map((warning, index) => <li key={index}>{warning}</li>)}</ul></details>}
        <button type="button" className={primary} disabled={busy} onClick={() => void compare()}>{busy ? "処理中…" : "差分を確認する"}</button></div>}
      {preview && <div className="mt-6 border-t border-neutral-200 pt-5"><h3 className="font-bold">反映前の差分</h3><div className="mt-3 overflow-x-auto"><table className="w-full text-left text-sm"><thead><tr className="border-b border-neutral-200"><th className="p-2">テーブル</th><th className="p-2">追加</th><th className="p-2">変更</th><th className="p-2">変更なし</th></tr></thead><tbody>{([['原料マスタ', preview.materials], ['仕入先マスタ', preview.suppliers]] as const).map(([label, values]) => <tr key={label}><th className="p-2">{label}</th><td className="p-2">{values.added}</td><td className="p-2">{values.changed}</td><td className="p-2">{values.unchanged}</td></tr>)}</tbody></table></div>
        <Changes title="原料の追加・変更" changes={preview.material_changes} total={preview.materials.added + preview.materials.changed} /><Changes title="仕入先の追加・変更" changes={preview.supplier_changes} total={preview.suppliers.added + preview.suppliers.changed} />
        <p className="my-4 text-xs leading-6 text-neutral-500">確認した内容を2テーブルにまとめて反映します。途中で失敗した場合は両方の更新を取り消します。</p><button type="button" className={primary} disabled={busy || changeCount === 0} onClick={() => void compare(true)}>{busy ? "反映中…" : changeCount === 0 ? "変更はありません" : "この差分を反映する"}</button>
      </div>}
    </section>
    <section className="rounded-2xl border border-neutral-200 bg-white p-5 sm:p-6"><div className="flex flex-wrap items-center gap-3"><h2 className="mr-auto font-bold">登録済みマスタ</h2><button className={button} disabled={busy || loading} onClick={() => { setError(""); void load(); }}>{loading ? "読み込み中…" : "一覧を更新"}</button></div><div className="my-4 flex flex-wrap gap-2" role="group" aria-label="マスタの表示切り替え"><button className={button} aria-pressed={tab === "materials"} onClick={() => { setTab("materials"); setPage(1); }}>原料マスタ（{materials.length}件）</button><button className={button} aria-pressed={tab === "suppliers"} onClick={() => { setTab("suppliers"); setPage(1); }}>仕入先マスタ（{suppliers.length}件）</button></div><input type="search" aria-label="マスタを検索" className="mb-4 w-full rounded-lg border border-neutral-300 p-3 text-sm sm:max-w-md" placeholder="コード・名称で検索" value={search} onChange={e => { setSearch(e.target.value); setPage(1); }} />
      <div className="overflow-x-auto"><table className="w-full min-w-[560px] text-left text-sm"><thead><tr className="border-b border-neutral-200">{(tab === "materials" ? ["原料コード", "原料名", "仕入先コード", "手配入数", "手配単位"] : ["仕入先コード", "仕入先名称"]).map(label => <th className="p-3" key={label}>{label}</th>)}</tr></thead><tbody>{tab === "materials" ? filteredMaterials.slice(start, start + 50).map(item => <tr key={JSON.stringify([item.material_code, item.supplier_code])} className="border-b border-neutral-100"><td className="p-3 font-mono">{item.material_code}</td><td className="p-3">{item.material_name || "（未設定）"}</td><td className="p-3"><span className="font-mono">{item.supplier_code}</span><small className="mt-1 block text-xs text-neutral-400">{supplierNames.get(item.supplier_code)}</small></td><td className="p-3">{valueText("order_pack", item.order_pack)}</td><td className="p-3">{item.order_unit || "（未設定）"}</td></tr>) : filteredSuppliers.slice(start, start + 50).map(item => <tr key={item.supplier_code} className="border-b border-neutral-100"><td className="p-3 font-mono">{item.supplier_code}</td><td className="p-3">{item.supplier_name || "（未設定）"}</td></tr>)}</tbody></table></div>{!loading && count === 0 && <p className="py-6 text-sm text-neutral-500">{search ? "条件に合うデータがありません。" : "登録済みデータはありません。"}</p>}
      <div className="mt-4 flex flex-wrap items-center justify-between gap-3 text-xs text-neutral-500"><span>{count.toLocaleString()}件・{currentPage} / {maxPage}ページ</span><div className="flex gap-2"><button className={button} disabled={currentPage <= 1} onClick={() => setPage(currentPage - 1)}>前へ</button><button className={button} disabled={currentPage >= maxPage} onClick={() => setPage(currentPage + 1)}>次へ</button></div></div>
    </section>
  </div></main>;
}

function Changes({ title, changes, total }: { title: string; changes: MasterChange[]; total: number }) {
  if (!total) return null;
  return <details className="mt-4 rounded-lg border border-neutral-200 p-3 text-sm"><summary className="cursor-pointer font-bold">{title}：{total}件</summary>{total > changes.length && <p className="my-2 text-xs text-neutral-500">先頭{changes.length}件を表示します。反映対象は全{total}件です。</p>}<div className="mt-3 max-h-80 space-y-3 overflow-auto">{changes.map(item => <article key={JSON.stringify([item.code, item.supplier_code])} className="rounded-lg bg-neutral-50 p-3"><h4 className="mb-2 text-xs font-bold">{item.kind === "added" ? "追加" : "変更"} · {item.code}{item.supplier_code ? ` ／ 仕入先 ${item.supplier_code}` : ""}</h4>{Object.entries(item.after).filter(([key, value]) => key !== "material_code" && key !== "supplier_code" && (item.kind === "added" || valueText(key, value) !== valueText(key, item.before?.[key]))).map(([key, value]) => <p key={key} className="break-all text-xs leading-6">{headings[key]}：{item.kind === "changed" && <><span className="text-neutral-500">{valueText(key, item.before?.[key])}</span> → </>}<strong>{valueText(key, value)}</strong></p>)}</article>)}</div></details>;
}
