import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { canonicalPack, parseMasterRows, readMasterFile } from '../lib/master-import.ts';

const columns = ['品目ｺｰﾄﾞ', '品目名称1', '仕入先ｺｰﾄﾞ', '仕入先名称', '手配入数', '手配単位名称'];
const row = ['0012', '原料A', '0007', '仕入先A', '16.5000', 'kg'];
test('source aliases, leading zeros, multi-supplier keys and exact deduplication', () => {
  const parsed = parseMasterRows([columns, row, [...row], ['0012', '原料A', '0008', '仕入先B', '1', '箱']]);
  assert.equal(parsed.sourceRows, 3); assert.equal(parsed.duplicateRows, 1);
  assert.equal(parsed.materials.length, 2); assert.equal(parsed.suppliers.length, 2);
  assert.equal(parsed.materials[0].material_code, '0012'); assert.equal(parsed.materials[0].supplier_code, '0007');
  assert.equal(parsed.materials[0].order_pack, '16.5');
});
test('blank names remain records with warnings, and blank pack differs from zero', () => {
  const parsed = parseMasterRows([columns, ['0012', '', '0007', '', '', ''], ['0013', '原料B', '0008', '仕入先B', '0', '箱']]);
  assert.equal(parsed.materials.length, 2); assert.equal(parsed.warnings.length, 2);
  assert.equal(parsed.materials[0].order_pack, null); assert.equal(parsed.materials[1].order_pack, '0');
});
test('conflicting duplicate keys stop the import rather than select the last row', () => {
  assert.throws(() => parseMasterRows([columns, row, ['0012', '変更後', '0007', '仕入先A', '1', '箱']]), /内容が/);
  assert.throws(() => parseMasterRows([columns, row, ['0013', '原料B', '0007', '別の仕入先名', '1', '箱']]), /名称が/);
  assert.throws(() => parseMasterRows([columns, ['', '原料A', '0007', '仕入先A', '1', '箱']]), /必須/);
  assert.throws(() => parseMasterRows([columns]), /データ行/);
  assert.throws(() => parseMasterRows([['原料コード', '原料名']]), /必要な列/);
});
test('quantities normalize decimal formats without rounding or negative values', () => {
  assert.equal(canonicalPack('１，２００．５００'), '1200.5');
  assert.equal(canonicalPack('000.000010'), '0.00001'); assert.equal(canonicalPack(''), null);
  for (const invalid of ['-1', '1e3', 'NaN', '1,20', '0.0000001', '1000000000']) assert.throws(() => canonicalPack(invalid));
});
test('CSV quoting, UTF-8 BOM, UTF-16 and identifier text survive file decoding', async () => {
  const csv = columns.join(',') + '\r\n0012,"原料,\nA",0007,仕入先A,16.5,kg\r\n';
  for (const bytes of [Buffer.from('\ufeff' + csv, 'utf8'), Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(csv, 'utf16le')])]) {
    const sheets = await readMasterFile(bytes, 'test.csv'); const parsed = parseMasterRows(sheets[0].rows);
    assert.equal(parsed.materials[0].material_code, '0012'); assert.equal(parsed.materials[0].supplier_code, '0007');
    assert.equal(parsed.materials[0].material_name, '原料,\nA');
  }
  await assert.rejects(() => readMasterFile(new Uint8Array(), 'empty.csv'));
});
test('Shift_JIS CSV preserves Japanese headers and code zeros', async () => {
  const bytes = Buffer.from('8CB497BF8352815B83682C8CB497BF96BC2C8E6493FC90E68352815B83682C8E6493FC90E696BC8FCC2C8EE8947A93FC90942C8EE8947A925088CA0D0A303031322C8CB497BF412C303030372C8E6493FC90E6412C312C94A00D0A', 'hex');
  const [sheet] = await readMasterFile(bytes, 'shift-jis.csv'); const parsed = parseMasterRows(sheet.rows);
  assert.equal(parsed.materials[0].material_code, '0012'); assert.equal(parsed.materials[0].order_unit, '箱');
  assert.equal(parsed.suppliers[0].supplier_name, '仕入先A');
});
test('supplied legacy Excel is read without modifying the file', { skip: !process.env.MASTER_IMPORT_SAMPLE }, async () => {
  const bytes = await readFile(process.env.MASTER_IMPORT_SAMPLE);
  const sheets = await readMasterFile(bytes, 'sample.xls'); const parsed = parseMasterRows(sheets[0].rows);
  assert.equal(parsed.sourceRows, 625); assert.equal(parsed.materials.length, 625); assert.equal(parsed.suppliers.length, 72);
  assert.equal(parsed.warnings.length, 1); assert.ok(parsed.materials.some(row => row.material_code.startsWith('0')));
});
