"""Spreadsheet preview, dataset normalization and export."""

import base64
import csv
import io
import re
from zipfile import ZipFile

from openpyxl import Workbook, load_workbook
from openpyxl.styles import Font, PatternFill

from .life import samples


HEADERS = ("试验编号", "观测类型", "时间或下界", "区间上界", "时间单位")
KINDS = {"exact": "exact", "完整": "exact", "失效": "exact", "0": "exact", "0.0": "exact",
         "right": "right", "右删失": "right", "1": "right", "1.0": "right",
         "interval": "interval", "区间删失": "interval", "2": "interval", "2.0": "interval",
         "left": "left", "左删失": "left", "3": "left", "3.0": "left"}
LABELS = {"exact": "完整", "right": "右删失", "interval": "区间删失", "left":"左删失"}
UNITS = {"h": "小时", "hr": "小时", "hours": "小时", "hour": "小时", "小时": "小时",
         "d": "天", "days": "天", "天": "天", "min": "分钟", "分钟": "分钟",
         "s": "秒", "秒": "秒", "year": "年", "年": "年", "cycles": "次", "次": "次"}


def workbook(data):
    try:
        raw = base64.b64decode(data.get("bytes", ""), validate=True)
    except (TypeError, ValueError):
        raise ValueError("文件编码有误") from None
    if len(raw) > 12_000_000:
        raise ValueError("数据文件须小于 12 MB")
    name = str(data.get("name", "")).lower()
    if name.endswith(".xlsx"):
        try:
            with ZipFile(io.BytesIO(raw)) as archive:
                if sum(i.file_size for i in archive.infolist()) > 80_000_000:
                    raise ValueError("工作簿解压后过大")
            book = load_workbook(io.BytesIO(raw), data_only=True, read_only=True)
            sheet = data.get("sheet") or book.sheetnames[0]
            if sheet not in book.sheetnames:
                raise ValueError("找不到指定工作表")
            with_columns = list(book[sheet].iter_rows(max_row=20002, max_col=min(book[sheet].max_column or 24, 80),
                                                      values_only=True))
            names = book.sheetnames
            book.close()
        except ValueError:
            raise
        except Exception:
            raise ValueError("无法读取工作簿，请检查是否为有效的 .xlsx 文件") from None
    elif name.endswith(".csv"):
        try:
            decoded = raw.decode("utf-8-sig")
        except UnicodeDecodeError:
            try:
                decoded = raw.decode("gb18030")
            except UnicodeDecodeError:
                raise ValueError("CSV 请使用 UTF-8 或 GB18030 编码") from None
        try:
            delimiter = csv.Sniffer().sniff(decoded[:8000], delimiters=",;\t").delimiter
        except csv.Error:
            delimiter = ","
        with_columns = list(csv.reader(io.StringIO(decoded), delimiter=delimiter))
        names, sheet = [], None
    else:
        raise ValueError("请选择 CSV 或 Excel .xlsx 文件")
    data_rows = [row for row in with_columns if any(value not in (None, "") for value in row)]
    if not data_rows:
        raise ValueError("所选文件或工作表为空")
    if len(data_rows) > 20001:
        raise ValueError("最多导入 20,000 条记录")
    raw_headers, *body = data_rows if data.get("headers", True) else [[""] * len(data_rows[0]), *data_rows]
    ncols = min(80, len(raw_headers))
    fields = [str(c).strip() if c not in ("", None) else f"列 {i + 1}" for i, c in enumerate(raw_headers[:ncols])]
    frame = [[str(v) if v is not None else "" for v in row[:ncols]] for row in body]
    return {"columns": fields, "rows": frame, "sheets": names, "sheet": sheet}


def data_import(data):
    records = workbook(data)
    mapping = data.get("map", {})
    rows = []
    all_units = set()
    for i, row in enumerate(records["rows"], 1):
        def get(key, default=""):
            col = mapping.get(key)
            if col is None or col == -1:
                return default
            if not isinstance(col, int) or not 0 <= col < len(records["columns"]):
                raise ValueError("列映射超出范围")
            return row[col].strip() if col < len(row) else default
        kind = get("kind", "exact").lower()
        if kind not in KINDS:
            raise ValueError(f"第 {i} 条记录的删失标记无法识别：{kind}")
        raw_unit = get("unit").lower()
        if raw_unit:
            if raw_unit not in UNITS:
                raise ValueError(f"第 {i} 条记录的时间单位无法识别")
            all_units.add(UNITS[raw_unit])
        rows.append({"id": get("id", str(i))[:100], "kind": KINDS[kind], "lo": get("lo"),
                     "hi": get("hi") if KINDS[kind] in ("interval", "left") else ""})
    if len(all_units) > 1:
        raise ValueError("试验数据包含不同时间单位，请先换算为同一单位")
    lo, hi = samples(rows)
    for i, row in enumerate(rows):
        row["lo"] = float(lo[i])
        if row["kind"] in ("interval", "left"):
            row["hi"] = float(hi[i])
    return {"rows": rows, "unit": next(iter(all_units), None)}


def data_export(data):
    rows = data.get("rows", [])
    lo, hi = samples(rows)
    stream = io.BytesIO()
    unit = data.get("unit", "小时")
    table = [[str(row.get("id", i + 1)), LABELS[row["kind"]], float(lo[i]),
              float(hi[i]) if row["kind"] in ("interval", "left") else None, unit] for i, row in enumerate(rows)]
    if data.get("format") == "csv":
        output = io.StringIO(newline="")
        writer = csv.writer(output)
        writer.writerow(HEADERS)
        # Protect spreadsheet users from interpreting exported identifiers as formulas.
        writer.writerows([["'" + r[0], *r[1:]] if re.match(r"^[=+\-@\t\r]", r[0]) else r for r in table])
        return output.getvalue().encode("utf-8-sig"), "text/csv; charset=utf-8", "trial-data.csv"
    book = Workbook()
    tab = book.active
    tab.title = "试验数据"
    tab.append(HEADERS)
    for cell in tab[1]:
        cell.font = Font(bold=True, color="FFFFFF")
        cell.fill = PatternFill("solid", fgColor="153334")
    for row in table:
        tab.append(row)
        tab.cell(tab.max_row, 1).data_type = "s"
    for col, width in zip("ABCDE", [20, 18, 19, 19, 16]):
        tab.column_dimensions[col].width = width
    tab.freeze_panes = "A2"
    tab.auto_filter.ref = tab.dimensions
    book.save(stream)
    return stream.getvalue(), "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "trial-data.xlsx"
