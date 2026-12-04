import json
from pathlib import Path

from reportlab.lib.colors import HexColor, white
from reportlab.lib.pagesizes import letter
from reportlab.lib.utils import ImageReader, simpleSplit
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.pdfgen import canvas

OUT = Path("/tmp/sig")
D = json.loads((OUT / "content.json").read_text())
SUPPORT = D["support"]
FONT_DIR = Path("/tmp/ddq/fonts")
for name, filename in [
    ("RubikB", "Rubik-Bold.ttf"),
    ("RubikM", "Rubik-Medium.ttf"),
    ("Pop", "Poppins-Regular.ttf"),
    ("PopM", "Poppins-Medium.ttf"),
    ("PopL", "Poppins-Light.ttf"),
]:
    pdfmetrics.registerFont(TTFont(name, str(FONT_DIR / filename)))

NAVY, TEAL, INK, SLATE = [HexColor(value) for value in ("#142647", "#5DC6D1", "#221F20", "#415B81")]
PALE = HexColor("#E8F6F8")
W, H = letter
M = 54
CW = W - 2 * M
BODY_SIZE = 9.6
BODY_LEAD = 13.4
BOTTOM = 58
LOGO_WIDTH = 142
LOGO_HEIGHT = LOGO_WIDTH * 449 / 1917
WHITE_LOGO = ImageReader("/tmp/ddq/logo-white.png")
NAVY_LOGO = ImageReader("/tmp/ddq/logo-navy.png")


def link_text(link):
    label = link["label"]
    url = link["url"]
    if url.startswith("mailto:"):
        address = url.removeprefix("mailto:")
        return f"{label}: {address}"
    return f"{label}: {url}"


def wrapped_item(item):
    paragraphs = [simpleSplit(p, "Pop", BODY_SIZE, CW) for p in item["paragraphs"]]
    links = []
    for link in item.get("links", []):
        lines = simpleSplit(link_text(link), "Pop", BODY_SIZE - 0.2, CW)
        links.append((lines, link["url"]))
    return paragraphs, links


def item_height(item):
    paragraphs, links = wrapped_item(item)
    height = 18
    height += sum(len(lines) * BODY_LEAD + 2 for lines in paragraphs)
    height += sum(len(lines) * BODY_LEAD + 1 for lines, _ in links)
    return height + 5


def build(guide, path):
    c = canvas.Canvas(str(path), pagesize=letter)
    c.setTitle(f"Harmonious · {guide['title']}")
    c.setAuthor("Harmonious")
    c.setSubject(guide["intro"])
    state = {"page": 0, "y": 0}

    def chrome():
        state["page"] += 1
        c.setFont("Pop", 7.3)
        c.setFillColor(SLATE)
        c.drawString(M, 31, f"Harmonious · {guide['eyebrow']} · Help: {SUPPORT}")
        c.drawRightString(W - M, 31, f"Page {state['page']}")
        if state["page"] > 1:
            c.drawImage(NAVY_LOGO, M, H - 45, width=96, height=96 * 449 / 1917, mask="auto")
            c.setFont("PopM", 8)
            c.drawRightString(W - M, H - 38, guide["eyebrow"])
            c.setStrokeColor(TEAL)
            c.setLineWidth(1.2)
            c.line(M, H - 54, W - M, H - 54)
        state["y"] = H - 78

    def new_page():
        c.showPage()
        chrome()

    def need(height):
        if state["y"] - height < BOTTOM:
            new_page()

    def section_heading(title, first_item):
        need(34 + item_height(first_item))
        c.setFillColor(TEAL)
        c.roundRect(M, state["y"] - 18, 4, 22, 2, stroke=0, fill=1)
        c.setFillColor(NAVY)
        c.setFont("RubikB", 14)
        c.drawString(M + 13, state["y"] - 12, title)
        state["y"] -= 34

    def draw_item(item):
        paragraphs, links = wrapped_item(item)
        need(item_height(item))
        c.setFillColor(NAVY)
        c.setFont("RubikM", 11.2)
        c.drawString(M, state["y"] - 10, item["title"])
        state["y"] -= 20
        for lines in paragraphs:
            c.setFont("Pop", BODY_SIZE)
            c.setFillColor(INK)
            for line in lines:
                c.drawString(M, state["y"] - 9, line)
                state["y"] -= BODY_LEAD
            state["y"] -= 2
        for lines, url in links:
            c.setFont("Pop", BODY_SIZE - 0.2)
            c.setFillColor(NAVY)
            for line in lines:
                baseline = state["y"] - 9
                c.drawString(M, baseline, line)
                width = pdfmetrics.stringWidth(line, "Pop", BODY_SIZE - 0.2)
                c.linkURL(url, (M, baseline - 2, M + width + 1, baseline + BODY_SIZE), relative=0)
                c.setStrokeColor(TEAL)
                c.setLineWidth(0.45)
                c.line(M, baseline - 2, M + width, baseline - 2)
                state["y"] -= BODY_LEAD
            state["y"] -= 1
        state["y"] -= 5

    chrome()
    band_height = 192
    c.setFillColor(NAVY)
    c.rect(0, H - band_height, W, band_height, stroke=0, fill=1)
    c.setFillColor(TEAL)
    c.rect(0, H - band_height - 4, W, 4, stroke=0, fill=1)
    c.drawImage(WHITE_LOGO, M, H - 68, width=LOGO_WIDTH, height=LOGO_HEIGHT, mask="auto")
    c.setFillColor(TEAL)
    c.setFont("PopM", 9.5)
    c.drawString(M, H - 98, guide["eyebrow"].upper())
    c.setFillColor(white)
    c.setFont("RubikB", 25)
    c.drawString(M, H - 132, guide["title"])
    c.setFont("PopL", 10.6)
    c.setFillColor(HexColor("#D3DEEB"))
    intro_lines = simpleSplit(guide["intro"], "PopL", 10.6, CW)
    intro_y = H - 156
    for line in intro_lines:
        c.drawString(M, intro_y, line)
        intro_y -= 14
    state["y"] = H - band_height - 34

    for section in guide["sections"]:
        section_heading(section["title"], section["items"][0])
        for item in section["items"]:
            draw_item(item)
        state["y"] -= 4

    c.showPage()
    c.save()
    return state["page"]


for key, filename in [
    ("initial", "Harmonious-Initial-Sign-In-Setup-Guide_v3.pdf"),
    ("returning", "Harmonious-Sign-In-After-Setup-Guide_v3.pdf"),
]:
    destination = OUT / filename
    pages = build(D["securityGuides"][key], destination)
    print(filename, pages)
