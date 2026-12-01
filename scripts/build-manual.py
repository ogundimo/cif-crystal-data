"""Build the offline user manual from its Markdown source and local figures."""
import argparse
from pathlib import Path
import re
from xml.sax.saxutils import escape, quoteattr

from PIL import Image as Raster
from reportlab import rl_config
from reportlab.lib import colors
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.platypus import Image, KeepTogether, PageBreak, Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle
from reportlab.platypus.tableofcontents import TableOfContents

ROOT = Path(__file__).resolve().parents[1]
WIDTH, HEIGHT = A4
MARGIN = 47
CONTENT = WIDTH - 2 * MARGIN - 12
NAVY = colors.HexColor("#142940")
BLUE = colors.HexColor("#075ba8")
TEAL = colors.HexColor("#087f70")
INK = colors.HexColor("#243648")
MUTED = colors.HexColor("#4d6378")
RULE = colors.HexColor("#d5e1eb")
WASH = colors.HexColor("#eff5fa")

font_dir = Path("C:/Windows/Fonts")
if font_dir.exists():
    regular, bold = font_dir / "segoeui.ttf", font_dir / "segoeuib.ttf"
else:
    regular = Path("/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf")
    bold = regular.with_name("DejaVuSans-Bold.ttf")
pdfmetrics.registerFont(TTFont("Manual", str(regular)))
pdfmetrics.registerFont(TTFont("ManualBold", str(bold)))
pdfmetrics.registerFontFamily("Manual", normal="Manual", bold="ManualBold")


def style(name, size, leading, color=INK, *, bold=False, **options):
    return ParagraphStyle(
        name, fontName="ManualBold" if bold else "Manual",
        fontSize=size, leading=leading, textColor=color, **options,
    )


STYLES = {
    "body": style("body", 11, 16.2, spaceAfter=9, allowWidows=False),
    "title": style("cover title", 38, 44, NAVY, bold=True, spaceAfter=22),
    "subtitle": style("cover subtitle", 16, 23, TEAL, bold=True, spaceAfter=18),
    "chapter": style("chapter", 25, 30, NAVY, bold=True, spaceAfter=18, keepWithNext=True),
    "heading": style("heading", 15, 20, BLUE, bold=True, spaceBefore=11, spaceAfter=7, keepWithNext=True),
    "subheading": style("subheading", 11, 15, TEAL, bold=True, spaceBefore=7, spaceAfter=5, keepWithNext=True),
    "table": style("table", 9.6, 13.3),
    "thead": style("table header", 9.6, 13.3, colors.white, bold=True),
    "note": style("note", 10.3, 15, NAVY, backColor=WASH, borderPadding=8, spaceBefore=5, spaceAfter=13),
    "caption": style("caption", 9.3, 13.2, MUTED, spaceAfter=12),
    "code": style("code", 9.4, 13.5, NAVY, backColor=WASH, borderPadding=8, spaceAfter=13),
    "toc": style("toc", 11.1, 24, NAVY, leftIndent=0, rightIndent=14),
}

INLINE = re.compile(r"\[([^\]]+)\]\(((?:https://|#chapter-)[^ )]+)\)|\*\*([^*]+)\*\*|`([^`]+)`")
FIGURE = re.compile(r"!\[(.+)\]\((manual-assets/[^ )]+)\)")
FIGURE_HEIGHTS = {
    "01-workspace.png": 255,
    "03-structure.png": 185,
    "05-match.png": 255,
}


def markup(text):
    chunks = []
    end = 0
    for match in INLINE.finditer(text):
        chunks.append(escape(text[end:match.start()]))
        if match[1]:
            chunks.append(f'<link href={quoteattr(match[2])} color="#075ba8">{escape(match[1])}</link>')
        elif match[3]:
            chunks.append(f"<b>{escape(match[3])}</b>")
        else:
            chunks.append(f'<font color="#142940">{escape(match[4])}</font>')
        end = match.end()
    chunks.append(escape(text[end:]))
    return "".join(chunks)


class Manual(SimpleDocTemplate):
    def afterFlowable(self, flowable):
        if getattr(flowable, "chapter", None):
            key = f"chapter-{flowable.chapter}"
            name = flowable.getPlainText()
            self.canv.bookmarkPage(key)
            self.canv.addOutlineEntry(name, key)
            self.notify("TOCEntry", (0, name, self.page, key))


def footer(canvas, doc):
    canvas.saveState()
    canvas.setStrokeColor(RULE)
    canvas.line(MARGIN, 43, WIDTH - MARGIN, 43)
    canvas.setFont("Manual", 8.4)
    canvas.setFillColor(MUTED)
    canvas.drawString(MARGIN, 28, "X-ray Suite 4.0.0  /  User manual")
    canvas.drawRightString(WIDTH - MARGIN, 28, str(doc.page))
    if doc.page > 1:
        canvas.drawString(MARGIN, HEIGHT - 29, "DESKTOP GUIDE")
        canvas.drawRightString(WIDTH - MARGIN, HEIGHT - 29, "RIETX 1.4.0")
    canvas.restoreState()


def table(lines):
    rows = [[cell.strip() for cell in line.strip("|").split("|")] for line in lines]
    rows = [row for row in rows if not all(re.fullmatch(r":?-+:?", cell) for cell in row)]
    assert all(len(row) == len(rows[0]) for row in rows), lines
    cells = [[Paragraph(markup(cell), STYLES["thead" if i == 0 else "table"]) for cell in row]
             for i, row in enumerate(rows)]
    count = len(rows[0])
    shares = {
        2: (0.29, 0.71),
        3: (0.23, 0.42, 0.35),
        6: (0.36, 0.10, 0.14, 0.14, 0.14, 0.12),
    }.get(count, (1 / count,) * count)
    result = Table(cells, colWidths=[CONTENT * share for share in shares], repeatRows=1, hAlign="LEFT")
    result.setStyle(TableStyle([
        ("BACKGROUND", (0, 0), (-1, 0), NAVY),
        ("ROWBACKGROUNDS", (0, 1), (-1, -1), [WASH, colors.white]),
        ("VALIGN", (0, 0), (-1, -1), "TOP"),
        ("TOPPADDING", (0, 0), (-1, -1), 5),
        ("BOTTOMPADDING", (0, 0), (-1, -1), 5),
        ("LINEBELOW", (0, 1), (-1, -1), 0.4, RULE),
    ]))
    return result


def read_body(section, chapter, folder, figures):
    lines = iter(section.strip().splitlines())
    title = next(lines).removeprefix("# ")
    heading = Paragraph(markup(title), STYLES["chapter"])
    heading.chapter = chapter
    story = [heading]
    pending = []
    for raw in lines:
        line = raw.strip()
        if line.startswith("|"):
            pending.append(line)
            continue
        if pending:
            story.extend((table(pending), Spacer(1, 11)))
            pending = []
        if not line or line == f'<a name="chapter-{chapter}"></a>':
            continue
        if line == "<!-- page -->":
            story.append(PageBreak())
        elif (figure := FIGURE.fullmatch(line)):
            figures.append(figure[2])
            file = folder / figure[2]
            with Raster.open(file) as raster:
                width, height = raster.size
            scale = min(CONTENT / width, FIGURE_HEIGHTS.get(file.name, 304) / height)
            caption = Paragraph(f"<b>Figure {len(figures)}.</b> {markup(figure[1])}", STYLES["caption"])
            story.append(KeepTogether([Image(str(file), width=scale * width, height=scale * height),
                                       Spacer(1, 5), caption]))
        elif line.startswith("## "):
            story.append(Paragraph(markup(line[3:]), STYLES["heading"]))
        elif line.startswith("### "):
            story.append(Paragraph(markup(line[4:]), STYLES["subheading"]))
        elif line.startswith("> "):
            story.append(Paragraph(markup(line[2:]), STYLES["note"]))
        elif line == "```":
            code = []
            for item in lines:
                if item.strip() == "```":
                    break
                code.append(escape(item).replace(" ", "&#160;"))
            story.append(Paragraph("<br/>".join(code), STYLES["code"]))
        else:
            story.append(Paragraph(markup(line.removeprefix("- ")), STYLES["body"]))
    if pending:
        story.extend((table(pending), Spacer(1, 11)))
    return story


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--source", type=Path, default=ROOT / "docs/X-ray Suite User Manual.md")
    parser.add_argument("--output", type=Path, default=ROOT / "docs/X-ray Suite User Manual.pdf")
    parser.add_argument("--logo", type=Path, default=ROOT / "src/renderer/public/app-icon.png")
    args = parser.parse_args()
    # Store compressed streams as binary data in the bundled PDF.
    rl_config.useA85 = False
    cover, *chapters = args.source.read_text(encoding="utf-8").split("\n---\n")
    assert len(chapters) == 18
    title, subtitle, *cover_body = [line for line in cover.strip().splitlines() if line.strip()]
    logo = Image(str(args.logo), width=100, height=100, hAlign="LEFT")
    story = [Spacer(1, 49), logo, Spacer(1, 31),
             Paragraph(markup(title.removeprefix("# ")), STYLES["title"]),
             Paragraph(markup(subtitle.removeprefix("## ")), STYLES["subtitle"])]
    story.extend(Paragraph(markup(line), STYLES["body"]) for line in cover_body)
    toc = TableOfContents()
    toc.levelStyles = [STYLES["toc"]]
    toc.dotsMinLevel = 0
    story.extend([PageBreak(), Paragraph("Contents", STYLES["chapter"]), toc])
    figures = []
    for chapter, section in enumerate(chapters, 1):
        assert section.lstrip().startswith(f"# {chapter}. ")
        story.append(PageBreak())
        story.extend(read_body(section, chapter, args.source.parent, figures))
    assert len(figures) == len(set(figures)), "Repeated figure asset"
    document = Manual(str(args.output), pagesize=A4, leftMargin=MARGIN, rightMargin=MARGIN,
                      topMargin=55, bottomMargin=53, title="X-ray Suite 4.0.0 User Manual",
                      author="X-ray Suite", subject="Powder diffraction, structure editing and NaCl refinement")
    document.multiBuild(story, onFirstPage=footer, onLaterPages=footer)
    print(f"{args.output} ({len(chapters)} chapters, {len(figures)} figures)")


if __name__ == "__main__":
    main()
