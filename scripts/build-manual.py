"""Build the versioned desktop manual. Requires reportlab and Pillow."""
from pathlib import Path
import re
from xml.sax.saxutils import escape
from reportlab.pdfgen.canvas import Canvas
from reportlab.platypus import SimpleDocTemplate, Paragraph, Spacer, Table, TableStyle, PageBreak, Image
from reportlab.lib.styles import ParagraphStyle
from reportlab.lib import colors
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont

ROOT = Path(__file__).resolve().parents[1]
SOURCE = ROOT / 'docs/X-ray Suite User Manual.md'
OUTPUT = ROOT / 'docs/X-ray Suite User Manual.pdf'
FONT_DIR = Path('C:/Windows/Fonts')
if FONT_DIR.exists():
    regular, bold = FONT_DIR / 'segoeui.ttf', FONT_DIR / 'segoeuib.ttf'
else:
    regular = Path('/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf')
    bold = regular.with_name('DejaVuSans-Bold.ttf')
pdfmetrics.registerFont(TTFont('Manual', str(regular)))
pdfmetrics.registerFont(TTFont('ManualBold', str(bold)))
BLUE = colors.HexColor('#075ba8')
INK = colors.HexColor('#243648')
WIDTH, HEIGHT = 595.28, 841.89
styles = {
    'body': ParagraphStyle('body', fontName='Manual', fontSize=9.8, leading=14.2, textColor=INK, spaceAfter=8),
    'h1': ParagraphStyle('h1', fontName='ManualBold', fontSize=21, leading=26, textColor=BLUE, spaceAfter=17),
    'h2': ParagraphStyle('h2', fontName='ManualBold', fontSize=12, leading=16, textColor=BLUE, spaceBefore=8, spaceAfter=7, keepWithNext=True),
    'table': ParagraphStyle('table', fontName='Manual', fontSize=9, leading=12.6, textColor=INK),
    'thead': ParagraphStyle('thead', fontName='ManualBold', fontSize=9, leading=12.6, textColor=colors.white),
    'note': ParagraphStyle('note', fontName='Manual', fontSize=9.5, leading=14, textColor=BLUE, backColor=colors.HexColor('#edf5fc'), borderPadding=9, spaceBefore=5, spaceAfter=12),
    'code': ParagraphStyle('code', fontName='Courier', fontSize=9, leading=13, leftIndent=12, spaceAfter=4),
}

BASE = 'https://github.com/yue-here/rietx/blob/41c5f64ed88070a7acbd1bab1c074478c88df9f3/docs/manual/'
REFS = {'R1':'using/gui-guide.md','R2':'using/refining.md','R3':'using/model.md','R4':'using/history.md','R5':'using/report.md','R6':'profiles.md','R7':'using/qpa.md','R8':'using/results.md'}

def markup(text):
    text = escape(text)
    text = re.sub(r'\b(R[1-8])\b', lambda m: '<link href="'+BASE+REFS[m[0]]+'" color="#075ba8">'+m[0]+'</link>', text)
    if text.startswith('Pinned source:'):
        return 'Pinned source: <link href="'+BASE.replace('/blob/','/tree/')+'" color="#075ba8">RietX 1.4.0 manual source (exact commit)</link>'
    if text.startswith('Public documentation:'):
        return 'Public documentation: <link href="https://rietx.org/manual.html" color="#075ba8">rietx.org/manual.html</link>'
    return text

class ManualDoc(SimpleDocTemplate):
    def afterFlowable(self, flowable):
        if hasattr(flowable, 'bookmark'):
            self.canv.bookmarkPage(flowable.bookmark)
            self.canv.addOutlineEntry(flowable.getPlainText(), flowable.bookmark, 0)

def footer(canvas, doc):
    canvas.saveState()
    canvas.setStrokeColor(colors.HexColor('#d3e1ec'))
    canvas.line(44, 41, WIDTH-44, 41)
    canvas.setFont('Manual', 8)
    canvas.setFillColor(colors.HexColor('#5a7185'))
    canvas.drawString(44, 27, 'X-ray Suite  |  User manual  |  October 2026')
    canvas.drawRightString(WIDTH-44, 27, str(doc.page))
    if doc.page > 1:
        canvas.drawString(44, HEIGHT-29, 'DESKTOP 1.1.0  /  RIETX 1.4.0')
    canvas.restoreState()

def parse_section(section, index):
    result=[]
    lines=section.strip().splitlines()
    i=0
    while i<len(lines):
        line=lines[i].strip()
        if not line:
            i+=1; continue
        if line.startswith('# '):
            p=Paragraph(markup(line[2:]),styles['h1']); p.bookmark=f'chapter-{index}'
            result.append(p)
        elif line.startswith('## '): result.append(Paragraph(markup(line[3:]),styles['h2']))
        elif line.startswith('|'):
            rows=[]
            while i<len(lines) and lines[i].startswith('|'):
                rows.append([v.strip() for v in lines[i].strip('|').split('|')]); i+=1
            content=[[Paragraph(markup(c), styles['thead' if r==0 else 'table']) for c in row] for r,row in enumerate(rows)]
            widths = [145, WIDTH-88-145] if len(rows[0]) == 2 else [75, 190, WIDTH-88-265]
            t=Table(content, colWidths=widths, repeatRows=1, hAlign='LEFT')
            t.setStyle(TableStyle([('BACKGROUND',(0,0),(-1,0),BLUE),('VALIGN',(0,0),(-1,-1),'TOP'),('LEFTPADDING',(0,0),(-1,-1),7),('RIGHTPADDING',(0,0),(-1,-1),7),('TOPPADDING',(0,0),(-1,-1),5),('BOTTOMPADDING',(0,0),(-1,-1),5),('ROWBACKGROUNDS',(0,1),(-1,-1),[colors.HexColor('#f1f6fa'),colors.white]),('LINEBELOW',(0,1),(-1,-1),0.35,colors.HexColor('#dce6ee'))]))
            result.extend([t,Spacer(1,10)]); continue
        elif line.startswith('> '): result.append(Paragraph(markup(line[2:]), styles['note']))
        elif line=='```':
            i+=1
            while i<len(lines) and lines[i]!='```':
                result.append(Paragraph(escape(lines[i]),styles['code'])); i+=1
            result.append(Spacer(1,7))
        else: result.append(Paragraph(markup(line), styles['body']))
        i+=1
    return result

sections=SOURCE.read_text(encoding='utf-8').split('\n---\n')
story=[]
logo=ROOT/'src/renderer/public/app-icon.png'
story.extend([Spacer(1,24),Image(str(logo),width=155,height=155),Spacer(1,24)])
story.extend(parse_section(sections[0],0))
story.append(PageBreak())
story.append(Paragraph('Contents', styles['h1']))
story.append(Paragraph('Choose a chapter below or use the PDF viewer’s bookmarks. Links in the reference chapter open the pinned RietX source.',styles['body']))
for n,section in enumerate(sections[1:],1):
    title=section.strip().splitlines()[0][2:]
    story.append(Paragraph(f'<link href="#chapter-{n}" color="#075ba8">{escape(title)}</link>',styles['body']))
for n,section in enumerate(sections[1:],1):
    story.append(PageBreak()); story.extend(parse_section(section,n))
doc=ManualDoc(str(OUTPUT), pagesize=(WIDTH,HEIGHT), rightMargin=44,leftMargin=44,topMargin=51,bottomMargin=53,title='X-ray Suite User Manual',author='X-ray Suite',subject='Desktop workflows and RietX refinement reference')
doc.build(story,onFirstPage=footer,onLaterPages=footer)
print(OUTPUT)
