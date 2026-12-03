"""Rebuild the self-contained throwaway comparison without network or live state."""
from pathlib import Path
import json, hashlib, base64
p = Path(__file__).parent
data = {k: json.loads((p / (k + '.json')).read_text()) for k in ['snapshot', 'detail', 'story']}
bytes_by_digest = json.loads((p / 'log-bytes.json').read_text())
data['logs'] = {}
for gate in data['detail']['gates']:
    for check in gate['checks']:
        for log in check['logs']:
            digest = log['logSha256']
            text = bytes_by_digest.get(digest)
            matched = text is not None and hashlib.sha256(text.encode()).hexdigest() == digest
            data['logs'][digest] = {'state': 'ok' if matched else 'unavailable', 'text': text if matched else 'Not captured; no verified bytes.'}
(p / 'fixture.json').write_text(json.dumps(data, ensure_ascii=False))
html = (p / 'template.html').read_text().replace('/*FONTS*/', (p / 'fonts.css').read_text()).replace('/*DATA*/', json.dumps(data, ensure_ascii=False).replace('</', '<\\/'))
html += '\n<!-- Embedded font license:\n' + (p / 'FONT-LICENSE.txt').read_text() + '\n-->\n'
for marker, image in [('BEFORE_DESKTOP', 'before-desktop.png'), ('BEFORE_PHONE', 'before-phone.png')]:
    html = html.replace(marker, 'data:image/png;base64,' + base64.b64encode((p / image).read_bytes()).decode())
(p / 'apos-uiux-concepts-v1.html').write_text(html)
out = Path('/home/kaiser/.config/orca/chat-scratch/f525b53c3afd898b526101fb7bc41399/apos-uiux-concepts-v1.html')
out.parent.mkdir(parents=True, exist_ok=True)
out.write_text(html)
assert len(html.encode()) < 512_000
print(len(html.encode()), out)
