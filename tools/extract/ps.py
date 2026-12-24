import sys, io, re, json
sys.stdout = io.TextIOWrapper(sys.stdout.buffer, encoding="utf-8")
src, start, end = sys.argv[1], int(sys.argv[2]), int(sys.argv[3])
lines = open(src, encoding="utf-8").read().split("\n")[start-1:end]
HDR = re.compile(r"^(분류 품 명 종 류 재구입비\(천원\) 내용연수|품 명 종 류 가격\(천원\) 내용연수|분 류 품 명 규격·형식 표준단가 내용연수|【예시】|\(단위：천원\)|[0-9]{3})$")
ROWEND = re.compile(r"^(.*?)\s*([0-9]{1,3}(?:,[0-9]{3})*)\s+([0-9]{1,2})$")
rows, buf, skipped = [], [], []
for ln in lines[3:]:
    s = ln.strip()
    if not s: continue
    if HDR.match(s):
        if buf and re.fullmatch(r"[0-9]{3}", s): pass
        continue
    m = ROWEND.match(s)
    if not m: buf.append(s); continue
    parts = buf + ([m.group(1)] if m.group(1) else []); buf = []
    text = ("".join(parts) if sum(len(p) <= 2 for p in parts) >= 4 else " ".join(parts))
    rows.append({"raw": re.sub(r"\s+", " ", text).strip(), "price": int(m.group(2).replace(",", "")), "life": int(m.group(3))})
if buf: print("LEFTOVER", buf, file=sys.stderr)
print(len(rows), file=sys.stderr)
json.dump(rows, sys.stdout, ensure_ascii=False)
