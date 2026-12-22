"use client";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { createClient } from "@/lib/supabase/client";
import { todayInJapan } from "@/lib/task-manager";
import { NEGOTIATION_COLUMNS, NEGOTIATION_STATUSES, NEGOTIATION_ITEM_STATUSES, itemProgress, negotiationFinished, negotiationInput, negotiationOverdue, validateNegotiation, type Negotiation, type NegotiationInput, type NegotiationItem, type NegotiationItemInput, type NegotiationHistory, type NegotiationStatus, type NegotiationItemStatus } from "@/lib/negotiations";

type Supplier = { supplier_code: string; supplier_name: string };
type Material = { material_code: string; material_name: string; supplier_code: string };
const SQL = "https://github.com/takahiroishioka/event_app/blob/main/supabase/migrations/20261217100000_taskspace_negotiation_progress.sql";
const field = "mt-2 w-full rounded-lg border border-neutral-300 bg-white p-3 text-sm text-neutral-800 disabled:bg-neutral-100";
const secondary = "rounded-lg border border-neutral-300 bg-white px-4 py-2 text-sm text-neutral-700 disabled:opacity-40";
const primary = "rounded-lg bg-[#527ca1] px-5 py-2.5 text-sm font-bold text-white disabled:opacity-40";
const labels: Record<string, string> = { title: "商談名", supplier_code: "仕入先", status: "進捗", assignee: "担当者", due_date: "期限", next_action: "次の対応", notes: "商談メモ" };
const empty = (): NegotiationInput => ({ title: "", supplier_code: "", status: "todo", assignee: "", due_date: null, next_action: "", notes: "" });
const dateText = (value: string) => new Date(value).toLocaleString("ja-JP", { timeZone: "Asia/Tokyo", hour12: false });
async function allRows<T>(table: string, columns: string, order: string[]) {
  const result: T[] = [], db = createClient();
  for (let offset = 0; ; offset += 500) {
    let query = db.from(table).select(columns); for (const key of order) query = query.order(key);
    const { data, error } = await query.range(offset, offset + 499); if (error) throw error;
    result.push(...(data || []) as unknown as T[]); if (!data || data.length < 500) return result;
  }
}

export default function NegotiationManager() {
  const [records, setRecords] = useState<Negotiation[]>([]);
  const [items, setItems] = useState<NegotiationItem[]>([]);
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [materials, setMaterials] = useState<Material[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const [error, setError] = useState("");
  const [setup, setSetup] = useState(false);
  const [notice, setNotice] = useState("");
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("active");
  const [supplierFilter, setSupplierFilter] = useState("");
  const [overdueOnly, setOverdueOnly] = useState(false);
  const [editor, setEditor] = useState<{ id: string; record: Negotiation | null } | null>(null);
  const [draft, setDraft] = useState<NegotiationInput>(empty);
  const [selected, setSelected] = useState<NegotiationItemInput[]>([]);
  const [materialSearch, setMaterialSearch] = useState("");
  const [note, setNote] = useState("");
  const [formError, setFormError] = useState("");
  const [history, setHistory] = useState<NegotiationHistory[]>([]);
  const [historyMore, setHistoryMore] = useState(false);
  const [historyBusy, setHistoryBusy] = useState(false);
  const historyGeneration = useRef(0);
  const dialog = useRef<HTMLDialogElement>(null);
  const showError = useCallback((error: unknown) => {
    setError((error as { message?: string })?.message || "読み込めませんでした。再度お試しください。");
    setSetup(["42P01", "42883", "PGRST202", "PGRST205"].includes((error as { code?: string })?.code || ""));
  }, []);
  const load = useCallback(async () => {
    setLoading(true); setError("");
    try {
      const [cases, caseItems, supplierRows, materialRows] = await Promise.all([
        allRows<Negotiation>("taskspace_negotiations", NEGOTIATION_COLUMNS, ["id"]),
        allRows<NegotiationItem>("taskspace_negotiation_items", "negotiation_id,material_code,supplier_code,status", ["negotiation_id", "material_code"]),
        allRows<Supplier>("taskspace_supplier_master", "supplier_code,supplier_name", ["supplier_code"]),
        allRows<Material>("taskspace_material_master", "material_code,material_name,supplier_code", ["supplier_code", "material_code"]),
      ]);
      setRecords(cases); setItems(caseItems); setSuppliers(supplierRows); setMaterials(materialRows); setSetup(false);
    } catch (error) { showError(error); }
    finally { setLoading(false); }
  }, [showError]);
  useEffect(() => { const timer = setTimeout(() => void load(), 0); return () => clearTimeout(timer); }, [load]);
  const supplierName = (code: string) => suppliers.find(value => value.supplier_code === code)?.supplier_name || code;
  async function fetchHistory(id: string, offset: number, generation: number) {
    setHistoryBusy(true);
    const { data, error } = await createClient().from("taskspace_negotiation_history").select("id,negotiation_id,kind,changes,note,created_at").eq("negotiation_id", id).order("created_at", { ascending: false }).order("id").range(offset, offset + 99);
    if (generation !== historyGeneration.current) return;
    if (error) setFormError(error.message);
    else { setHistory(previous => offset ? [...previous, ...(data as NegotiationHistory[])] : data as NegotiationHistory[]); setHistoryMore(data.length === 100); }
    setHistoryBusy(false);
  }
  function open(record: Negotiation | null = null) {
    if (busyRef.current || loading) return;
    const id = record?.id || crypto.randomUUID(); const generation = ++historyGeneration.current;
    setEditor({ id, record }); setDraft(record ? negotiationInput(record) : empty());
    setSelected(record ? items.filter(item => item.negotiation_id === id).map(({ material_code, status }) => ({ material_code, status })) : []);
    setMaterialSearch(""); setNote(""); setFormError(""); setHistory([]); setHistoryMore(false); setHistoryBusy(false);
    dialog.current?.showModal(); requestAnimationFrame(() => { if (dialog.current?.open) dialog.current.scrollTop = 0; }); if (record) void fetchHistory(id, 0, generation);
  }
  function close() { if (busyRef.current) return; historyGeneration.current++; dialog.current?.close(); setEditor(null); }
  async function persist(id: string, previous: Negotiation | null, input: NegotiationInput, targets: NegotiationItemInput[], activity: string) {
    const values = validateNegotiation(input, targets);
    const { data, error } = await createClient().rpc("save_taskspace_negotiation", { p_id: id, p_values: values, p_items: targets, p_expected_updated_at: previous?.updated_at || null, p_note: activity });
    if (error) throw error;
    const saved = data as { record: Negotiation; items: NegotiationItem[] };
    setRecords(current => [...current.filter(record => record.id !== id), saved.record]);
    setItems(current => [...current.filter(item => item.negotiation_id !== id), ...saved.items]);
  }
  async function submit(event: FormEvent) {
    event.preventDefault(); if (!editor || busyRef.current) return;
    busyRef.current = true; setBusy(true); setFormError("");
    try {
      await persist(editor.id, editor.record, draft, selected, note);
      historyGeneration.current++; dialog.current?.close(); setEditor(null); setNotice(editor.record ? "商談の更新を保存しました。" : "商談を登録しました。");
    } catch (error) { setFormError((error as Error).message || "保存できませんでした。"); }
    finally { busyRef.current = false; setBusy(false); }
  }
  async function quickStatus(record: Negotiation, value: NegotiationStatus) {
    if (busyRef.current) return;
    busyRef.current = true; setBusy(true); setError("");
    try { await persist(record.id, record, { ...negotiationInput(record), status: value }, items.filter(item => item.negotiation_id === record.id).map(({ material_code, status }) => ({ material_code, status })), ""); setNotice("進捗を更新しました。"); }
    catch (error) { showError(error); }
    finally { busyRef.current = false; setBusy(false); }
  }
  const today = todayInJapan(), term = search.trim().toLocaleLowerCase("ja-JP");
  const visible = records.filter(record => (status === "all" || (status === "active" ? !negotiationFinished(record.status) : record.status === status)) && (!supplierFilter || supplierFilter === record.supplier_code) && (!overdueOnly || negotiationOverdue(record, today)) && `${record.title} ${record.assignee} ${record.next_action} ${record.notes} ${record.supplier_code} ${supplierName(record.supplier_code)}`.toLocaleLowerCase("ja-JP").includes(term))
    .sort((a, b) => Number(negotiationFinished(a.status)) - Number(negotiationFinished(b.status)) || (a.due_date || "9999").localeCompare(b.due_date || "9999") || b.updated_at.localeCompare(a.updated_at));
  const eligible = materials.filter(item => item.supplier_code === draft.supplier_code);
  const shownMaterials = eligible.filter(item => `${item.material_code} ${item.material_name}`.toLocaleLowerCase("ja-JP").includes(materialSearch.trim().toLocaleLowerCase("ja-JP")));
  function toggleMaterial(code: string, checked: boolean) { setSelected(current => checked ? [...current, { material_code: code, status: "todo" }] : current.filter(item => item.material_code !== code)); }
  return <main data-taskspace-admin className="min-h-screen px-4 py-8 text-neutral-800 sm:px-6"><div className="mx-auto max-w-6xl space-y-6">
    <nav className="flex flex-wrap gap-5 text-sm text-[#527ca1]"><Link href="/task-manager">← TaskSpace</Link><Link href="/admin/masters">原料・仕入先マスタ</Link><Link href="/admin/taskspace">ユーザー・共有権限</Link></nav>
    <header className="flex flex-wrap items-end justify-between gap-4"><div><p className="text-xs tracking-widest text-neutral-500">NEGOTIATIONS</p><h1 className="mt-2 text-2xl font-bold">商談進捗</h1><p className="mt-3 text-sm text-neutral-500">仕入先・対象品目・次の対応をまとめて管理します。</p></div><button type="button" className={primary} disabled={loading || busy || setup || suppliers.length === 0} onClick={() => open()}>商談を登録</button></header>
    {error && <div role="alert" className="rounded-xl bg-red-50 p-4 text-sm text-red-700">{error}{setup && <p className="mt-2"><a className="underline" href={SQL} target="_blank" rel="noopener noreferrer">商談管理の追加SQLを開く</a> · <Link href="/admin/masters" className="underline">マスタの設定を確認</Link></p>}</div>}{notice && <p role="status" className="rounded-xl bg-green-50 p-4 text-sm text-green-800">{notice}</p>}
    <section className="rounded-2xl border border-neutral-200 bg-white p-5"><div className="flex flex-wrap gap-3"><label className="min-w-0 flex-1 text-xs text-neutral-500">検索<input className={field} placeholder="商談名・仕入先・担当者・次の対応" value={search} onChange={e => setSearch(e.target.value)} /></label><label className="text-xs text-neutral-500">進捗<select aria-label="進捗" className={field} value={status} onChange={e => setStatus(e.target.value)}><option value="active">進行中すべて</option><option value="all">すべて</option>{Object.entries(NEGOTIATION_STATUSES).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label><label className="max-w-full text-xs text-neutral-500">仕入先<select aria-label="仕入先で絞り込み" className={`${field} max-w-full sm:max-w-xs`} value={supplierFilter} onChange={e => setSupplierFilter(e.target.value)}><option value="">すべての仕入先</option>{suppliers.map(supplier => <option key={supplier.supplier_code} value={supplier.supplier_code}>{supplier.supplier_code} {supplier.supplier_name}</option>)}</select></label></div><div className="mt-4 flex flex-wrap items-center justify-between gap-3"><label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={overdueOnly} onChange={e => setOverdueOnly(e.target.checked)} />期限超過のみ</label><button type="button" className={secondary} disabled={busy || loading} onClick={() => void load()}>{loading ? "読み込み中…" : "一覧を更新"}</button></div></section>
    {!loading && suppliers.length === 0 && <p className="rounded-xl bg-amber-50 p-4 text-sm">先に<Link href="/admin/masters" className="underline">原料・仕入先マスタ</Link>を取り込んでください。</p>}
    <div className="text-sm text-neutral-500">{visible.length}件表示／進行中{records.filter(record => !negotiationFinished(record.status)).length}件・期限超過{records.filter(record => negotiationOverdue(record, today)).length}件</div>
    <section aria-label="商談一覧" className="space-y-4">{visible.map(record => { const targets = items.filter(item => item.negotiation_id === record.id), progress = itemProgress(targets); return <article key={record.id} className="rounded-2xl border border-neutral-200 bg-white p-5"><div className="flex flex-wrap items-start justify-between gap-4"><div className="min-w-0 flex-1"><p className="break-all text-xs text-neutral-500">{record.supplier_code} · {supplierName(record.supplier_code)}</p><button type="button" className="mt-2 text-left text-lg font-bold text-[#405b75]" onClick={() => open(record)}>{record.title}</button></div><select className="max-w-full rounded-lg border border-neutral-300 bg-neutral-50 px-3 py-2 text-sm" aria-label={`${record.title}の進捗`} value={record.status} disabled={busy} onChange={e => void quickStatus(record, e.target.value as NegotiationStatus)}>{Object.entries(NEGOTIATION_STATUSES).map(([value, label]) => <option value={value} key={value}>{label}</option>)}</select></div><div className="mt-4 flex flex-wrap gap-x-5 gap-y-2 text-xs text-neutral-500"><span>担当：{record.assignee || "未設定"}</span><span className={negotiationOverdue(record, today) ? "font-bold text-red-600" : ""}>期限：{record.due_date?.replaceAll("-", "/") || "未設定"}{negotiationOverdue(record, today) && "（超過）"}</span><span>{progress.total ? `品目：対応済 ${progress.resolved}／${progress.total}` : "対象：仕入先全体"}</span></div><p className="mt-4 whitespace-pre-wrap break-words text-sm"><span className="mr-2 text-neutral-400">次の対応</span>{record.next_action || "未設定"}</p><div className="mt-4 flex flex-wrap items-center justify-between gap-3"><span className="text-xs text-neutral-400">更新：{dateText(record.updated_at)}</span><Link href={`/task-manager/calendar?case=${record.id}`} className={secondary}>Google予定</Link><button type="button" className={secondary} disabled={busy} onClick={() => open(record)}>詳細・編集</button></div></article>; })}{!loading && visible.length === 0 && <p className="rounded-2xl border border-dashed border-neutral-300 p-8 text-center text-sm text-neutral-500">{records.length ? "条件に合う商談がありません。" : "最初の商談を登録してください。"}</p>}</section>
  </div>
  <dialog ref={dialog} className="m-auto max-h-[92dvh] w-[min(900px,calc(100%_-_24px))] overflow-auto rounded-2xl border border-neutral-200 bg-[#ffffff] p-0 text-neutral-800 shadow-xl backdrop:bg-black/30" aria-labelledby="negotiation-title" onCancel={event => { if (busyRef.current) event.preventDefault(); else { historyGeneration.current++; setEditor(null); } }}>
    <form onSubmit={submit}><header className="sticky top-0 z-10 flex items-center justify-between gap-3 border-b border-neutral-200 bg-[#ffffff] p-5"><h2 id="negotiation-title" className="text-xl font-bold">{editor?.record ? "商談の詳細・編集" : "商談を登録"}</h2><button type="button" className={secondary} disabled={busy} onClick={close}>閉じる</button></header><fieldset disabled={busy} className="space-y-5 p-5 sm:p-6">
      <label className="block text-sm">商談名<input aria-label="商談名" className={field} required maxLength={200} value={draft.title} onChange={e => setDraft({ ...draft, title: e.target.value })} placeholder="例：1月改定に向けた商談" /></label>
      <div className="grid gap-4 sm:grid-cols-2"><label className="block text-sm">仕入先<select aria-label="仕入先" className={field} required value={draft.supplier_code} onChange={e => { setDraft({ ...draft, supplier_code: e.target.value }); setSelected([]); setMaterialSearch(""); }}><option value="">選択してください</option>{suppliers.map(supplier => <option key={supplier.supplier_code} value={supplier.supplier_code}>{supplier.supplier_code} {supplier.supplier_name}</option>)}</select></label><label className="block text-sm">商談の進捗<select aria-label="商談の進捗" className={field} value={draft.status} onChange={e => setDraft({ ...draft, status: e.target.value as NegotiationStatus })}>{Object.entries(NEGOTIATION_STATUSES).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label><label className="block text-sm">担当者<input aria-label="担当者" className={field} maxLength={100} value={draft.assignee} onChange={e => setDraft({ ...draft, assignee: e.target.value })} placeholder="担当者名" /></label><label className="block text-sm">期限<input aria-label="期限" className={field} type="date" min="2000-01-01" max="2100-12-31" value={draft.due_date || ""} onChange={e => setDraft({ ...draft, due_date: e.target.value || null })} /></label></div>
      <label className="block text-sm">次の対応<textarea aria-label="次の対応" className={field} rows={2} maxLength={500} value={draft.next_action} onChange={e => setDraft({ ...draft, next_action: e.target.value })} placeholder="誰に何を確認するか、次に行うこと" /></label>
      <section className="rounded-xl border border-neutral-200 p-4"><h3 className="text-sm font-bold">対象品目（{selected.length}件）</h3><p className="mt-2 text-xs leading-6 text-neutral-500">仕入先を選ぶと、その仕入先の品目が表示されます。未選択なら仕入先全体の商談として管理します。検索で隠れた品目も選択状態を保持します。</p><input className={field} aria-label="対象品目を検索" disabled={!draft.supplier_code || busy} value={materialSearch} onChange={e => setMaterialSearch(e.target.value)} placeholder="原料コード・原料名" /><div className="my-3 flex flex-wrap gap-2"><button type="button" className={secondary} disabled={!draft.supplier_code || busy} onClick={() => setSelected(current => [...current, ...shownMaterials.filter(item => !current.some(selected => selected.material_code === item.material_code)).map(item => ({ material_code: item.material_code, status: "todo" as const }))])}>表示中の品目を追加</button><button type="button" className={secondary} onClick={() => setSelected([])}>品目の選択をすべて外す</button></div><div className="max-h-64 space-y-2 overflow-auto">{shownMaterials.map(material => { const selectedItem = selected.find(item => item.material_code === material.material_code); return <div key={material.material_code} className="flex flex-wrap items-center gap-3 rounded-lg border border-neutral-200 p-3"><label className="flex w-full min-w-0 flex-1 items-center gap-3 text-sm"><input type="checkbox" aria-label={`${material.material_code}を対象にする`} checked={Boolean(selectedItem)} onChange={e => toggleMaterial(material.material_code, e.target.checked)} /><span className="break-words"><span className="mr-2 font-mono text-xs">{material.material_code}</span>{material.material_name || "（原料名未設定）"}</span></label>{selectedItem && <select className="rounded-lg border border-neutral-300 p-2 text-xs" aria-label={`${material.material_code}の品目進捗`} value={selectedItem.status} onChange={e => setSelected(current => current.map(item => item.material_code === material.material_code ? { ...item, status: e.target.value as NegotiationItemStatus } : item))}>{Object.entries(NEGOTIATION_ITEM_STATUSES).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select>}</div>; })}{draft.supplier_code && shownMaterials.length === 0 && <p className="p-3 text-xs text-neutral-500">該当する品目がありません。</p>}</div></section>
      <label className="block text-sm">商談メモ<textarea aria-label="商談メモ" className={field} maxLength={10000} rows={3} value={draft.notes} onChange={e => setDraft({ ...draft, notes: e.target.value })} placeholder="商談の経緯・確認事項" /></label><label className="block text-sm">今回の活動記録<textarea aria-label="今回の活動記録" className={field} maxLength={10000} rows={2} value={note} onChange={e => setNote(e.target.value)} placeholder="例：先方へ連絡。来週までに回答予定。（保存すると履歴に残ります）" /></label>
      {formError && <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{formError}</p>}
      {editor?.record && <section className="border-t border-neutral-200 pt-4"><h3 className="font-bold">これまでの記録</h3><div className="mt-3 space-y-3">{history.map(entry => <article key={entry.id} className="rounded-lg bg-neutral-50 p-3 text-xs"><p className="mb-2 font-bold">{dateText(entry.created_at)} · {entry.kind === "created" ? "商談を登録" : "商談を更新"}</p>{Object.entries(labels).filter(([key]) => entry.changes.before && entry.changes.before[key as keyof Negotiation] !== entry.changes.after[key as keyof Negotiation]).map(([key, label]) => <p key={key} className="whitespace-pre-wrap break-words leading-6">{label}：{key === "status" ? `${NEGOTIATION_STATUSES[entry.changes.before!.status]} → ${NEGOTIATION_STATUSES[entry.changes.after.status]}` : `${String(entry.changes.before![key as keyof Negotiation] || "未設定")} → ${String(entry.changes.after[key as keyof Negotiation] || "未設定")}`}</p>)}{JSON.stringify(entry.changes.items_before) !== JSON.stringify(entry.changes.items_after) && <p className="leading-6">対象品目・品目の進捗を更新（{itemProgress(entry.changes.items_after).resolved}／{entry.changes.items_after.length}件対応済）</p>}{entry.note && <p className="mt-2 whitespace-pre-wrap break-words leading-6">{entry.note}</p>}</article>)}</div>{historyBusy && <p className="mt-3 text-xs text-neutral-500">履歴を読み込み中…</p>}{historyMore && <button type="button" className={`${secondary} mt-3`} disabled={historyBusy} onClick={() => editor && void fetchHistory(editor.id, history.length, historyGeneration.current)}>さらに履歴を読む</button>}</section>}
    </fieldset><footer className="sticky bottom-0 flex justify-end gap-3 border-t border-neutral-200 bg-[#ffffff] p-5"><button type="button" className={secondary} disabled={busy} onClick={close}>キャンセル</button><button type="submit" className={primary} disabled={busy}>{busy ? "保存中…" : "保存する"}</button></footer></form>
  </dialog></main>;
}
