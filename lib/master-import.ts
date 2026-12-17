export const MAX_MASTER_ROWS = 20000;
export const MAX_MASTER_FILE_BYTES = 10 * 1024 * 1024;
export type SupplierInput = { supplier_code: string; supplier_name: string };
export type MaterialInput = { material_code: string; material_name: string; supplier_code: string; order_pack: string | null; order_unit: string };
export type MasterPayload = { suppliers: SupplierInput[]; materials: MaterialInput[] };
export type ParsedMasters = MasterPayload & { sourceRows: number; duplicateRows: number; warnings: string[]; columns: Record<string, string> };
export type ImportCounts = { added: number; changed: number; unchanged: number };
export type MasterChange = { code: string; supplier_code?: string; kind: "added" | "changed"; before: Record<string, string | null> | null; after: Record<string, string | null> };
export type MasterPreview = { revision: string; applied: boolean; suppliers: ImportCounts; materials: ImportCounts; supplier_changes: MasterChange[]; material_changes: MasterChange[] };

const aliases = {
  material_code: ["原料コード", "品目コード"],
  material_name: ["原料名", "原料名称", "品目名称1", "品目名称", "品目名"],
  supplier_code: ["仕入先コード"],
  supplier_name: ["仕入先名称", "仕入先名"],
  order_pack: ["手配入数"],
  order_unit: ["手配単位", "手配単位名称", "手配単位名"],
} as const;
type Field = keyof typeof aliases;
const fields = Object.keys(aliases) as Field[];
const header = (value: unknown) => String(value ?? "").normalize("NFKC").replace(/[\s\uFEFF]+/g, "");
const text = (value: unknown) => String(value ?? "").trim();

export function canonicalPack(value: unknown): string | null {
  let number = text(value).normalize("NFKC");
  if (!number) return null;
  if (/^\d{1,3}(,\d{3})+(\.\d+)?$/.test(number)) number = number.replaceAll(",", "");
  if (!/^\d+(\.\d+)?$/.test(number)) throw new Error("手配入数は0以上の数値で指定してください。");
  const [integer, fraction = ""] = number.split(".");
  const whole = integer.replace(/^0+(?=\d)/, "");
  const decimal = fraction.replace(/0+$/, "");
  if (whole.length > 9 || decimal.length > 6) throw new Error("手配入数は整数9桁・小数6桁以内で指定してください。");
  return decimal ? `${whole}.${decimal}` : whole;
}

export function parseMasterRows(rows: unknown[][]): ParsedMasters {
  let headerIndex = -1;
  let indexes = {} as Record<Field, number>;
  for (let i = 0; i < Math.min(30, rows.length); i++) {
    const normalized = rows[i].map(header);
    const found = Object.fromEntries(fields.map(field => [field, normalized.map((value, index) => aliases[field].some(alias => header(alias) === value) ? index : -1).filter(index => index >= 0)])) as Record<Field, number[]>;
    if (!fields.every(field => found[field].length > 0)) continue;
    if (fields.some(field => found[field].length > 1)) throw new Error("同じ項目に対応する列が複数あります。原料コード・原料名・仕入先コード・仕入先名称・手配入数・手配単位の列を1つずつにしてください。");
    headerIndex = i; indexes = Object.fromEntries(fields.map(field => [field, found[field][0]])) as Record<Field, number>; break;
  }
  if (headerIndex < 0) throw new Error("必要な列が見つかりません。原料コード（品目コード）・原料名（品目名称1）・仕入先コード・仕入先名称・手配入数・手配単位（名称）が必要です。");
  const suppliers = new Map<string, { row: SupplierInput; line: number }>();
  const materials = new Map<string, { row: MaterialInput; line: number }>();
  const warnings: string[] = [];
  let sourceRows = 0, duplicateRows = 0;
  for (let i = headerIndex + 1; i < rows.length; i++) {
    const cells = rows[i];
    if (cells.every(value => text(value) === "")) continue;
    if (++sourceRows > MAX_MASTER_ROWS) throw new Error(`1回に取り込めるのは${MAX_MASTER_ROWS.toLocaleString()}行までです。`);
    const values = Object.fromEntries(fields.map(field => [field, text(cells[indexes[field]])])) as Record<Field, string>;
    const line = i + 1;
    if (!values.material_code || !values.supplier_code) throw new Error(`${line}行目：原料コードと仕入先コードは必須です。`);
    if ([values.material_code, values.supplier_code].some(value => [...value].length > 100 || /[\u0000-\u001f\u007f]/.test(value))) throw new Error(`${line}行目：コードは改行を含まない100文字以内で指定してください。`);
    if ([values.material_name, values.supplier_name].some(value => [...value].length > 300) || [...values.order_unit].length > 50) throw new Error(`${line}行目：名称は300文字・手配単位は50文字以内で指定してください。`);
    let pack: string | null;
    try { pack = canonicalPack(values.order_pack); } catch (error) { throw new Error(`${line}行目：${(error as Error).message}`); }
    if (!values.material_name) warnings.push(`${line}行目：原料名が空欄です（${values.material_code}）。空欄のまま保持します。`);
    if (!values.supplier_name) warnings.push(`${line}行目：仕入先名称が空欄です（${values.supplier_code}）。空欄のまま保持します。`);
    const supplier: SupplierInput = { supplier_code: values.supplier_code, supplier_name: values.supplier_name };
    const previousSupplier = suppliers.get(supplier.supplier_code);
    if (previousSupplier && previousSupplier.row.supplier_name !== supplier.supplier_name) throw new Error(`${line}行目：仕入先コード「${supplier.supplier_code}」の名称が${previousSupplier.line}行目と異なります。修正して再度読み込んでください。`);
    suppliers.set(supplier.supplier_code, { row: supplier, line });
    const material: MaterialInput = { material_code: values.material_code, material_name: values.material_name, supplier_code: values.supplier_code, order_pack: pack, order_unit: values.order_unit };
    const key = JSON.stringify([material.material_code, material.supplier_code]);
    const previous = materials.get(key);
    if (previous) {
      if (JSON.stringify(previous.row) !== JSON.stringify(material)) throw new Error(`${line}行目：原料「${material.material_code}」・仕入先「${material.supplier_code}」の内容が${previous.line}行目と異なります。どちらを使うか確認してください。`);
      duplicateRows++; continue;
    }
    materials.set(key, { row: material, line });
  }
  if (!sourceRows) throw new Error("取り込めるデータ行がありません。");
  return { suppliers: [...suppliers.values()].map(value => value.row), materials: [...materials.values()].map(value => value.row), sourceRows, duplicateRows, warnings, columns: Object.fromEntries(fields.map(field => [field, text(rows[headerIndex][indexes[field]])])) };
}

export async function readMasterFile(bytes: ArrayBuffer | Uint8Array, filename: string): Promise<{ name: string; rows: unknown[][] }[]> {
  const data = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  if (!data.length || data.length > MAX_MASTER_FILE_BYTES) throw new Error("ファイルは空でない10MB以内のものを選択してください。");
  const XLSX = await import("xlsx");
  const binary = data[0] === 0xd0 && data[1] === 0xcf || data[0] === 0x50 && data[1] === 0x4b;
  let source: string | Uint8Array = data;
  if (!binary) {
    if (/\.xlsx?$/i.test(filename)) throw new Error("Excelファイルの形式を確認してください。CSVの場合は.csvの拡張子で保存してください。");
    if (data[0] === 0xff && data[1] === 0xfe) source = new TextDecoder("utf-16le", { fatal: true }).decode(data);
    else if (data[0] === 0xfe && data[1] === 0xff) source = new TextDecoder("utf-16be", { fatal: true }).decode(data);
    else { try { source = new TextDecoder("utf-8", { fatal: true }).decode(data); } catch { source = new TextDecoder("shift_jis", { fatal: true }).decode(data); } }
  }
  const book = XLSX.read(source, { type: typeof source === "string" ? "string" : "array", raw: true, cellDates: false, cellNF: true, sheetRows: MAX_MASTER_ROWS + 31 });
  return book.SheetNames.map(name => {
    const sheet = book.Sheets[name];
    const range = sheet["!fullref"] || sheet["!ref"];
    if (range && XLSX.utils.decode_range(range).e.r > MAX_MASTER_ROWS + 29) throw new Error(`シート「${name}」の行数が上限を超えています。分割して読み込んでください。`);
    const rows = XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1, defval: "", raw: false, blankrows: true, range: 0 });
    return { name, rows };
  });
}
