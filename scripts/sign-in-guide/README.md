# Sign-in guide PDFs

Content lives in src/lib/sign-in-guide-content.ts. Run export.ts with bun from the project root to write /tmp/sig/content.json, then make_pdf.py for the client and investor guides or make_security_guides.py for the first-time setup and returning-user guides. Both generators need the brand fonts and official logo PNGs in /tmp/ddq. Copy application downloads into public/downloads only when an app update is requested.
