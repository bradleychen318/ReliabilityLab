"""PDF and Word reporting from a single immutable results snapshot."""

from datetime import datetime
from functools import lru_cache
from html import escape
from io import BytesIO
from pathlib import Path
import os
from threading import Lock

import matplotlib
matplotlib.use("Agg")
from matplotlib import font_manager
from matplotlib.figure import Figure
from docx import Document
from docx.oxml.ns import qn
from docx.shared import Cm, Pt, RGBColor
from reportlab.lib import colors
from reportlab.lib.enums import TA_LEFT
from reportlab.lib.styles import ParagraphStyle
from reportlab.lib.units import mm
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.cidfonts import UnicodeCIDFont
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.platypus import Image, LongTable, Paragraph, SimpleDocTemplate, Spacer, TableStyle


PALETTE = ["#167e72", "#596bc5", "#d88b46", "#4183a0", "#a05a82", "#667887"]
PLOT_LOCK = Lock()
HEADERS = {
    "fits": ("候选分布", {"name": "分布", "params": "参数", "aicc": "AICc", "ks": "K–S", "ksP": "K–S p", "chi": "χ²", "chiP": "χ² p"}),
    "importance": ("重要度", {"event": "基本事件", "probability": "失效概率", "structural": "结构", "birnbaum": "Birnbaum", "critical": "临界", "fv": "F–V"}),
    "cuts": ("割集／最小逻辑项", {"terms": "条件", "probability": "概率"}),
    "stateResults": ("状态概率", {"name": "状态", "transient": "瞬态", "steady": "稳态"}),
    "fmea": ("FMEA", {"mode": "失效模式", "effect": "影响", "cause": "原因", "s": "S", "o": "O", "d": "D", "rpn": "RPN", "risk": "风险"}),
    "allocation": ("分配结果", {"name": "子系统", "score": "原始权重", "weight": "归一化权重", "rate": "分配失效率", "reliability": "目标可靠度"}),
    "prediction": ("预计结果", {"name": "器件", "count": "数量", "base": "基准", "factor": "因子", "rate": "预计失效率", "source": "来源"}),
}


@lru_cache
def font_path():
    windows = Path(os.environ.get("WINDIR", "C:/Windows")) / "Fonts"
    choices = [os.getenv("RELIABILITY_CJK_FONT"), windows / "simhei.ttf", windows / "simfang.ttf",
               "/usr/share/fonts/truetype/wqy/wqy-zenhei.ttc",
               "/System/Library/Fonts/Supplemental/Songti.ttc"]
    return next((str(Path(p)) for p in choices if p and Path(p).is_file()), None)


@lru_cache
def pdf_font():
    if font_path():
        try:
            pdfmetrics.registerFont(TTFont("ReliabilityCJK", font_path()))
            return "ReliabilityCJK"
        except Exception:
            pass
    pdfmetrics.registerFont(UnicodeCIDFont("STSong-Light"))
    return "STSong-Light"


def figure_image(chart):
    with PLOT_LOCK:
        fig = Figure(figsize=(7.2, 3.2), dpi=150, layout="constrained")
        axis = fig.subplots()
        path = font_path()
        font = font_manager.FontProperties(fname=path) if path else font_manager.FontProperties()
        for i, (label, y) in enumerate(chart.get("series", {}).items()):
            color = PALETTE[i % len(PALETTE)]
            x = chart["x"]
            values = [float("nan") if v is None else v for v in y]
            if chart.get("bars"):
                axis.bar(x, values, width=(x[1] - x[0]) * .82 if len(x) > 1 else 1, color=color, label=label)
            else:
                axis.plot(x, values, lw=1.7, color=color, label=label)
        for i, (label, pairs) in enumerate(chart.get("points", {}).items()):
            if pairs:
                x, y = zip(*pairs)
                axis.scatter(x, y, s=12, color=PALETTE[(i + 2) % len(PALETTE)], label=label)
        if chart.get("probability"):
            axis.set_ylim(-.01, 1.02)
        if chart.get("weibullPaper"):
            import math
            probabilities = [.01, .05, .10, .2, .4, .63212, .8, .95, .99]
            points = [math.log(-math.log1p(-p)) for p in probabilities]
            lower, upper = axis.get_ylim()
            use = [(p, tick) for p, tick in zip(probabilities, points) if lower <= tick <= upper]
            if use:
                axis.set_yticks([tick for _, tick in use], [f"{p:.1%}" for p, _ in use])
        for i, (start, end, label) in enumerate(chart.get("bands", [])):
            axis.axvspan(start, end, alpha=.08, color=PALETTE[i])
            axis.text((start + end) / 2, .97, label, transform=axis.get_xaxis_transform(),
                      va="top", ha="center", color=PALETTE[i], fontproperties=font, fontsize=9)
        axis.set_title(chart["title"], loc="left", fontproperties=font, fontsize=13)
        axis.set_xlabel(chart.get("xlabel", "时间").replace("−", "-"), fontproperties=font)
        axis.set_ylabel(chart.get("ylabel", "").replace("−", "-"), fontproperties=font)
        axis.spines[["top", "right"]].set_visible(False)
        axis.grid(axis="y", alpha=.18)
        if chart.get("series") or chart.get("points"):
            axis.legend(loc="best", frameon=False, prop=font, fontsize=8)
        out = BytesIO()
        fig.savefig(out, format="png", dpi=150, facecolor="white")
        out.seek(0)
        return out


def rendered(value):
    if value is None:
        return "—"
    if isinstance(value, float):
        return f"{value:.8g}"
    if isinstance(value, dict):
        return "，".join(f"{k}={rendered(v)}" for k, v in value.items())
    if isinstance(value, list):
        if value and isinstance(value[0], dict) and "event" in value[0]:
            return " ∧ ".join(item["event"] if item["fails"] else "¬" + item["event"] for item in value)
        return "，".join(rendered(v) for v in value)
    if isinstance(value, str):
        return value[:2500]
    return str(value)


def sections(snapshot):
    for section in snapshot.get("sections", [])[:12]:
        result = section.get("result", {})
        tables = []
        if result.get("metrics"):
            tables.append(("关键结果", [["指标", "数值"]] + [
                [name, rendered(value)] for name, value in result["metrics"].items()
            ]))
        table = result.get("courseTable", {})
        if table.get("rows"):
            tables.append(("计算明细", [table["headers"]] + [
                [rendered(value) for value in row] for row in table["rows"]
            ]))
        for key, (title, fields) in HEADERS.items():
            rows = result.get(key, [])
            if rows:
                cells = [list(fields.values())] + [[rendered(row.get(k)) for k in fields] for row in rows]
                tables.append((title, cells))
        yield section, result, tables


def make_docx(snapshot):
    doc = Document()
    default = doc.styles["Normal"]
    default.font.name = "Cambria"
    default.font.size = Pt(10.5)
    default.element.get_or_add_rPr().rFonts.set(qn("w:eastAsia"), "宋体")
    for name in ("Title", "Heading 1", "Heading 2"):
        style = doc.styles[name]
        style.font.color.rgb = RGBColor.from_string("175E56")
        style.font.name = "Calibri"
        style.element.get_or_add_rPr().rFonts.set(qn("w:eastAsia"), "黑体")
    doc.add_heading(snapshot.get("title") or "可靠性分析报告", 0)
    doc.add_paragraph(snapshot.get("subtitle", ""), style="Subtitle")
    if snapshot.get("summary"):
        doc.add_heading("分析结论", 1)
        doc.add_paragraph(snapshot["summary"])
    for section, result, tables in sections(snapshot):
        doc.add_heading(section["title"], 1)
        for entry in section.get("context", []):
            doc.add_paragraph(entry)
        for formula in section.get("formulas", []):
            doc.add_paragraph(formula)
        for title, cells in tables:
            doc.add_heading(title, 2)
            table = doc.add_table(rows=0, cols=len(cells[0]))
            table.style = "Light Shading Accent 1"
            for row in cells:
                for cell, value in zip(table.add_row().cells, row):
                    cell.text = str(value)
        for note in result.get("notes", []):
            doc.add_paragraph(note)
        for chart in result.get("charts", [])[:8]:
            doc.add_picture(figure_image(chart), width=Cm(15.4))
    out = BytesIO()
    doc.save(out)
    return out.getvalue()


def make_pdf(snapshot):
    out = BytesIO()
    doc = SimpleDocTemplate(out, pagesize=(210 * mm, 297 * mm), leftMargin=17 * mm, rightMargin=17 * mm,
                            topMargin=16 * mm, bottomMargin=17 * mm,
                            title=snapshot.get("title") or "可靠性分析报告")
    font = pdf_font()
    base = dict(fontName=font, wordWrap="CJK", alignment=TA_LEFT, splitLongWords=True)
    text = ParagraphStyle("Body", fontSize=9.5, leading=14, spaceAfter=5, **base)
    title = ParagraphStyle("Title", fontSize=24, leading=32, spaceAfter=8,
                           textColor=colors.HexColor("#153E3A"), **base)
    header = ParagraphStyle("Heading", fontSize=14, leading=20, spaceBefore=13, spaceAfter=7,
                            keepWithNext=True, textColor=colors.HexColor("#175E56"), **base)
    subhead = ParagraphStyle("Sub", fontSize=10, leading=14, spaceBefore=7, keepWithNext=True, **base)
    cell = ParagraphStyle("Cell", fontSize=8, leading=11, **base)
    cell_head = ParagraphStyle("HeadCell", parent=cell, textColor=colors.white)

    def p(message, style=text):
        return Paragraph(escape(str(message)).replace("\n", "<br/>"), style)

    story = [p(snapshot.get("title") or "可靠性分析报告", title), p(snapshot.get("subtitle", ""))]
    if snapshot.get("summary"):
        story += [p("分析结论", header), p(snapshot["summary"])]
    for section, result, tables in sections(snapshot):
        story.append(p(section["title"], header))
        story += [p(entry) for entry in section.get("context", [])]
        story += [p(formula) for formula in section.get("formulas", [])]
        for name, cells in tables:
            story.append(p(name, subhead))
            rows = [[p(c, cell_head if i == 0 else cell) for c in row] for i, row in enumerate(cells)]
            table = LongTable(rows, colWidths=[(doc.width - 10) / len(rows[0])] * len(rows[0]),
                              repeatRows=1, hAlign="LEFT", splitInRow=1)
            table.setStyle(TableStyle([("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#175E56")),
                                       ("ROWBACKGROUNDS", (0, 1), (-1, -1), [colors.white, colors.HexColor("#EDF6F4")]),
                                       ("VALIGN", (0, 0), (-1, -1), "TOP"),
                                       ("LINEBELOW", (0, -1), (-1, -1), .5, colors.HexColor("#CAE4E0"))]))
            story.append(table)
            story.append(Spacer(1, 7))
        story += [p(note) for note in result.get("notes", [])]
        for chart in result.get("charts", [])[:8]:
            story.append(Image(figure_image(chart), width=doc.width, height=doc.width * 3.2 / 7.2))

    def page(canvas, current_doc):
        canvas.setFont(font, 8)
        canvas.setFillColor(colors.HexColor("#50716E"))
        canvas.drawString(current_doc.leftMargin, 10 * mm, "可靠性分析工具")
        canvas.drawRightString(193 * mm, 10 * mm, str(current_doc.page))

    doc.build(story, onFirstPage=page, onLaterPages=page)
    return out.getvalue()


def export(data):
    if not data.get("sections"):
        raise ValueError("请选择至少一个已有计算结果的分析模块")
    data["subtitle"] = data.get("subtitle") or ("生成于 " + datetime.now().strftime("%Y-%m-%d %H:%M"))
    if data.get("format") == "pdf":
        return make_pdf(data), "application/pdf", "reliability-report.pdf"
    return make_docx(data), "application/vnd.openxmlformats-officedocument.wordprocessingml.document", "reliability-report.docx"
