import sys, io, re, json
sys.stdout = io.TextIOWrapper(sys.stdout.buffer, encoding="utf-8")
rows = json.load(open(sys.argv[1], encoding="utf-8"))
CATS = ["단독주택","공동주택","근린생활시설","창고시설","공장","숙박시설","업무시설","판매시설","위락시설",
        "운동시설","의료시설","관람집회시설","교육연구시설","위험물 저장시설","자동차 관련시설","종교시설",
        "노유자시설","동식물 관련시설"]
# (원문 표기, 정리된 용도명) — 긴 것부터 비교
USES = [("일반주택",None),("조립식주택",None),("고급주택",None),("통나무주택",None),("스틸하우스",None),
 ("전통한옥(소형)",None),("신한옥",None),("상가아파트",None),("고급형 고층아파트","고급형고층아파트"),("아파트",None),
 ("연립주택-빌라",None),("연립주택",None),("다세대주택 -도시형생활주택","다세대주택-도시형생활주택"),("다세대주택",None),
 ("다가구주택",None),("기숙사 기숙사","기숙사"),("기숙사",None),("점포, 상가 (주상복합)","점포,상가(주상복합)"),
 ("점포, 상가","점포,상가"),("일반목욕탕",None),("대중사우나",None),("사우나 (구 위락시설)","사우나(구 위락시설)"),
 ("일반창고",None),("저온창고",None),("냉동창고",None),("일반공장",None),("냉동공장",None),("반도체공장",None),
 ("아파트형공장",None),("여관",None),("호텔",None),("콘도미니엄 (호텔형)","콘도미니엄(호텔형)"),
 ("콘도미니엄 (빌라형)","콘도미니엄(빌라형)"),("조립식사무실",None),("사무실",None),("오피스텔",None),("공공청사",None),
 ("방송국(스튜디오)",None),("영화촬영소",None),("백화점",None),("대형할인점",None),("유흥주점영업",None),("수영장",None),
 ("볼링장",None),("체육관",None),("레저시설",None),("병원",None),("장례식장(지상형)",None),("장례식장(지하형)",None),
 ("예식장",None),("영화관(전용건물)",None),("영화관(복합건물)",None),("학교",None),("주유소캐노피 (독립형)","주유소캐노피(독립형)"),
 ("주유소캐노피 (부착형)","주유소캐노피(부착형)"),("주유소",None),("주차빌딩",None),("교회",None),("재실",None),("유치원",None),
 ("축사(육우사)",None),("축사(비육돈사)",None),("축사(분만,자돈사)",None),("축사(산란계사)",None),("축사(육계사)",None),
 ("축사(일반)",None),("천막구조(간이) 건물","천막구조(간이)건물"),("시장 및 공장의 무벽건물",None),("기타",None)]
USES.sort(key=lambda u: -len(u[0]))
VFIX = {"철근콘크리트조슬래브지붕아스팔트슁글": "철근콘크리트조 슬래브지붕 아스팔트슁글"}
out, cat, bad = [], None, []
for i, r in enumerate(rows):
    t = r["raw"]
    for a, b in VFIX.items(): t = t.replace(a, b)
    t = re.sub(r"\s+", " ", t).strip()
    for c in CATS:
        if t.startswith(c + " "): cat = c; t = t[len(c)+1:]; break
    for raw, name in USES:
        if t.startswith(raw + " "):
            use = name or raw; struct = t[len(raw)+1:]; break
    else:
        bad.append((i, r["raw"])); continue
    g = re.search(r"\((\d)\)$", struct)
    out.append({"id": f"B{i+1:03d}", "cat": cat, "use": use, "struct": struct,
                "grade": int(g.group(1)) if g else None, "price": r["price"], "life": r["life"]})
for b in bad: print("BAD", b, file=sys.stderr)
print(len(out), file=sys.stderr)
json.dump(out, sys.stdout, ensure_ascii=False)
