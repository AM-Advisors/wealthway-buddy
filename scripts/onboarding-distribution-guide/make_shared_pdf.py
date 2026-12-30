import json
from pathlib import Path
from reportlab.pdfgen import canvas
from reportlab.lib.pagesizes import letter
from reportlab.lib.colors import HexColor, white
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.lib.utils import simpleSplit
from PIL import Image,ImageDraw
for name,file in [('Body','Poppins-Regular.ttf'),('Medium','Poppins-Medium.ttf'),('Heading','Rubik-Bold.ttf')]:pdfmetrics.registerFont(TTFont(name,'/tmp/ddq/fonts/'+file))
W,H=letter; margin=48; width=W-96
navy=HexColor('#142647'); teal=HexColor('#5DC6D1'); ink=HexColor('#221F20'); gray=HexColor('#415B81')
for guide in json.loads(Path('src/lib/shared-investor-guides.json').read_text()):
 filename='Harmonious-'+guide['title'].replace(' ','-')+'.pdf'
 c=canvas.Canvas('/tmp/dual-guides/'+filename,pagesize=letter);c.setTitle(guide['title']);c.setAuthor('Harmonious')
 for i,page in enumerate(guide['pages']):
  c.setFillColor(navy);c.rect(0,H-100,W,100,fill=1,stroke=0)
  c.drawImage('/tmp/ddq/logo-white.png',margin,H-37,width=110,height=110*449/1917,mask='auto')
  c.setFont('Heading',23);c.setFillColor(white);c.drawString(margin,H-77,guide['title'])
  c.setFillColor(teal);c.rect(0,H-104,W,4,fill=1,stroke=0)
  y=H-133;c.setFont('Heading',17);c.setFillColor(navy);c.drawString(margin,y,page['title']);y-=25
  def paragraph(text,font='Body',size=10.1,color=ink,indent=0):
   global y
   lines=simpleSplit(text,font,size,width-indent)
   c.setFont(font,size);c.setFillColor(color)
   for line in lines:c.drawString(margin+indent,y,line);y-=14.5
   y-=5
  if i==0:paragraph(guide['intro'],size=10,color=gray);y-=6
  for title,paras in page['sections']:
   y-=6;c.setFillColor(teal);c.rect(margin,y-3,3,13,fill=1,stroke=0)
   paragraph(title,font='Medium',size=11.2,color=navy,indent=12)
   for p in paras:paragraph(p,indent=12)
  assert y>49,(filename,i,y)
  c.setStrokeColor(teal);c.line(margin,44,W-margin,44)
  c.setFont('Body',8);c.setFillColor(gray);c.drawString(margin,29,'Harmonious · Investors, fund managers and Harmonious');c.drawRightString(W-margin,29,f'{i+1} of 4')
  c.showPage()
 c.save();print(filename)
