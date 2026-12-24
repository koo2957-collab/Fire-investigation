import sys, io, re, json
sys.stdout = io.TextIOWrapper(sys.stdout.buffer, encoding="utf-8")
src, start, end = sys.argv[1], int(sys.argv[2]), int(sys.argv[3])
lines = open(src, encoding="utf-8").read().split("\n")[start-1:end]
HDR = {"대분류 용 도 구조(급수)", "표준단가", "(㎡당 천원)", "내용", "연수", "【예시】"}
ROWEND = re.compile(r"^(.*?)\s*([0-9]{1,3}(?:,[0-9]{3})*)\s+([0-9]{1,3})$")
rows, buf, firsts = [], [], []
newpage = True
for ln in lines:
    s = ln.strip()
    if not s: continue
    if s in HDR: newpage = True; continue
    if re.fullmatch(r"[0-9]{3}", s) and not buf: continue
    m = ROWEND.match(s)
    if not m:
        buf.append(s); continue
    parts = buf + ([m.group(1)] if m.group(1) else [])
    buf = []
    # vertical text: many short fragments
    if sum(len(p) <= 3 for p in parts) >= 5:
        text = "".join(parts)
    else:
        text = " ".join(parts)
    rows.append({"raw": text, "price": int(m.group(2).replace(",", "")), "life": int(m.group(3)), "pageStart": newpage})
    newpage = False
if buf: print("LEFTOVER", buf, file=sys.stderr)
json.dump(rows, sys.stdout, ensure_ascii=False, indent=0)
