"""지자체 도시계획 조례의 용도지역별 건폐율·용적률 표를 국가법령정보센터 원문에서 만든다.

    python scripts/fetch_ordinances.py      # → src/lib/ordinances.json
    (조문이 '별표 N 과 같다'면 HWP 첨부를 읽으므로 olefile 이 있으면 좋다: uv run --with olefile python scripts/fetch_ordinances.py)

이름으로 못 찾거나 다른 지역 조례가 나오면 국가법령정보 OPEN API 로 '지자체기관명'이 정확히 그 시군인 계획 조례를 찾는다.
API 는 .env.local 의 LAW_OC(open.law.go.kr 가입 ID)와 등록된 접속 IP 가 있어야 한다.

원문에서 읽은 값만 넣는다. 조문을 못 찾거나 읽지 못한 지역은 표에서 빠지고(앱은 시행령 상한을 쓴다), 실행 끝에 목록을 출력한다.
"(단, ...)" 같은 예외는 note 에 원문 그대로 남긴다(앱은 기본값을 쓰고 예외를 화면에 보여 준다).
"""
import html
import io
import json
import pathlib
import re
import struct
import sys
import time
import zlib
import urllib.parse
import urllib.request

ZONES = ["제1종전용주거지역", "제2종전용주거지역", "제1종일반주거지역", "제2종일반주거지역", "제3종일반주거지역", "준주거지역",
         "중심상업지역", "일반상업지역", "근린상업지역", "유통상업지역", "전용공업지역", "일반공업지역", "준공업지역",
         "보전녹지지역", "생산녹지지역", "자연녹지지역"]
GG = ["수원시", "성남시", "의정부시", "안양시", "부천시", "광명시", "평택시", "동두천시", "안산시", "고양시", "과천시", "구리시",
      "남양주시", "오산시", "시흥시", "군포시", "의왕시", "하남시", "용인시", "파주시", "이천시", "안성시", "김포시", "화성시",
      "광주시", "양주시", "포천시", "여주시", "연천군", "가평군", "양평군"]
# 주소 앞부분(브이월드 addr) → 조례 이름
METRO = ["서울특별시", "부산광역시", "인천광역시", "대구광역시", "대전광역시", "울산광역시", "세종특별자치시", "제주특별자치도"]
# 전라남도·광주광역시는 전남광주통합특별시로 합쳐졌다(브이월드 주소도 '전남광주통합특별시 ○○'). 옛 광주 자치구에는 통합특별시 도시계획 조례를
# 찾지 못해 (구)광주광역시 조례를 붙이되, 화면에 '통합 전 조례, 효력 확인 필요'를 띄운다(old).
OLD_GWANGJU = {f"전남광주통합특별시 {g}": "광주광역시 도시계획 조례" for g in ["동구", "서구", "남구", "북구", "광산구"]}
# 도 단위 시군(2026 행정구역). 지역번호는 참고용.
PROV = {
    "경기도": ("031", GG),
    "강원특별자치도": ("033", ["춘천시", "원주시", "강릉시", "동해시", "태백시", "속초시", "삼척시", "홍천군", "횡성군", "영월군", "평창군",
                           "정선군", "철원군", "화천군", "양구군", "인제군", "고성군", "양양군"]),
    "충청북도": ("043", ["청주시", "충주시", "제천시", "보은군", "옥천군", "영동군", "증평군", "진천군", "괴산군", "음성군", "단양군"]),
    "충청남도": ("041", ["천안시", "공주시", "보령시", "아산시", "서산시", "논산시", "계룡시", "당진시", "금산군", "부여군", "서천군", "청양군",
                     "홍성군", "예산군", "태안군"]),
    "전북특별자치도": ("063", ["전주시", "군산시", "익산시", "정읍시", "남원시", "김제시", "완주군", "진안군", "무주군", "장수군", "임실군",
                           "순창군", "고창군", "부안군"]),
    "전남광주통합특별시": ("061", ["목포시", "여수시", "순천시", "나주시", "광양시", "담양군", "곡성군", "구례군", "고흥군", "보성군", "화순군", "장흥군",
                     "강진군", "해남군", "영암군", "무안군", "함평군", "영광군", "장성군", "완도군", "진도군", "신안군"]),
    "경상북도": ("054", ["포항시", "경주시", "김천시", "안동시", "구미시", "영주시", "영천시", "상주시", "문경시", "경산시", "의성군", "청송군",
                     "영양군", "영덕군", "청도군", "고령군", "성주군", "칠곡군", "예천군", "봉화군", "울진군", "울릉군"]),
    "경상남도": ("055", ["창원시", "진주시", "통영시", "사천시", "김해시", "밀양시", "거제시", "양산시", "의령군", "함안군", "창녕군", "고성군",
                     "남해군", "하동군", "산청군", "함양군", "거창군", "합천군"]),
}
METRO_GUN = {"부산광역시": "기장군", "대구광역시": "달성군", "인천광역시": ["강화군", "옹진군"], "울산광역시": "울주군"}


def names(c):
    """조례 이름 후보. 군은 '군계획 조례'가 많고, 시는 '도시계획 조례'."""
    a, b, c2 = f"{c} 도시계획 조례", f"{c} 군계획 조례", f"{c}계획 조례"  # c2: '완주군계획 조례' 처럼 붙여 쓴 이름
    return [b, c2, a] if c.endswith("군") else [a]


TARGETS = {**{m: [f"{m} 도시계획 조례"] for m in METRO},
           **{f"{p} {c}": names(c) for p, (_, cs) in PROV.items() for c in cs},
           **{f"{m} {g}": names(g) for m, gs in METRO_GUN.items() for g in ([gs] if isinstance(gs, str) else gs)},
           **{k: [v] for k, v in OLD_GWANGJU.items()}}
UA = {"User-Agent": "Mozilla/5.0"}
# 조문 대신 별표(HWP 첨부)에 수치가 있는 지역: 첨부 파일을 직접 열어 옮긴 값. (건폐율, 용적률, 공동주택 용적률 또는 None, 단서)
MANUAL = {
    "울산광역시": {"article": "별표 24", "source": "별표 24 건폐율 및 용적률(제46조 관련), 2026. 4. 9. 개정본 HWP", "zones": {
        "제1종전용주거지역": (50, 100, None, None), "제2종전용주거지역": (50, 150, None, None),
        "제1종일반주거지역": (60, 150, None, None), "제2종일반주거지역": (60, 200, None, None),
        "제3종일반주거지역": (50, 300, 250, "제3호 가목: 공동주택은 250퍼센트 이하(재건축 공동주택 300퍼센트 이하)"),
        "준주거지역": (70, 500, 350, "제3호 나목: 공동주택 및 공동주택과 주거용 외의 용도가 복합된 건축물은 350퍼센트 이하"),
        "중심상업지역": (80, 1300, None, "제3호 아목: 주거복합건축물은 공동주택 연면적 비율에 따라 별표 24 표의 용적률 적용"),
        "일반상업지역": (70, 1200, None, "제3호 아목: 주거복합건축물은 공동주택 연면적 비율에 따라 별표 24 표의 용적률 적용"),
        "근린상업지역": (60, 700, None, "제3호 아목: 주거복합건축물은 공동주택 연면적 비율에 따라 별표 24 표의 용적률 적용"),
        "유통상업지역": (70, 900, None, None), "전용공업지역": (70, 300, None, None), "일반공업지역": (70, 350, None, None),
        "준공업지역": (70, 400, 250, "제3호 다목: 준공업지역에서의 공동주택은 250퍼센트 이하"),
        "보전녹지지역": (20, 80, None, None), "생산녹지지역": (20, 100, None, None), "자연녹지지역": (20, 100, None, None)}},
}
# 자동으로 읽기 어려운 문장 구조라 원문을 보고 직접 넣은 값. (지역, 항목, 용도지역) → 공동주택 값, 근거 문구
OVERRIDES = {
    ("경기도 수원시", "far", "일반상업지역"): (500, "제70조 제1항 제8호: 일반건축은 800퍼센트 이하(다만, 각 목의 어느 하나에 해당하는 경우 500퍼센트 이하로 한다) 가.공동주택 또는 공동주택 용도가 복합된 건축물"),
    ("경기도 수원시", "far", "근린상업지역"): (500, "제70조 제1항 제9호: 일반건축물은 600퍼센트 이하(다만, 각 목의 어느 하나에 해당하는 경우 500퍼센트 이하로 한다) 가.공동주택 또는 공동주택 용도가 복합된 건축물"),
    ("경기도 안산시", "far", "중심상업지역"): (600, "용적률 조문 제1항 제7호: (다만, 각 목의 어느 하나에 해당하는 부분의 용적률은 600퍼센트 이하로 한다) 가.공동주택과 주거용 외의 용도가 복합된 건축물의 주거용으로 사용되는 부분"),
    ("경기도 안산시", "far", "일반상업지역"): (500, "용적률 조문 제1항 제8호: (다만, 각 목의 어느 하나에 해당하는 부분의 용적률은 500퍼센트 이하로 한다) 가.공동주택과 주거용 외의 용도가 복합된 건축물의 주거용으로 사용되는 부분"),
    ("경기도 안산시", "far", "근린상업지역"): (500, "용적률 조문 제1항 제9호: (다만, 각 목의 어느 하나에 해당하는 부분의 용적률은 500퍼센트 이하로 한다) 가.공동주택과 주거용 외의 용도가 복합된 건축물의 주거용으로 사용되는 부분"),
    ("경기도 평택시", "far", "준주거지역"): (300, "용적률 조문 준주거지역 나목: 『건축법 시행령』 별표1 제2호에 따른 공동주택을 건축하는 경우 제3종일반주거지역의 용적률(300퍼센트)로 적용한다"),
}


def get(url):
    with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=40) as r:
        return r.read().decode("utf-8", "ignore")


def law_oc():
    env = pathlib.Path(__file__).resolve().parent.parent / ".env.local"
    m = re.search(r"^LAW_OC=(\S+)", env.read_text(encoding="utf-8"), re.M) if env.exists() else None
    return m.group(1) if m else None


def text_by_api(org):
    """OPEN API: 지자체기관명이 org 인 'OO(도시·군·관리)계획 조례'를 찾아 본문을 돌려준다. (일련번호, 글자, 조례 이름, 시행일)"""
    oc = law_oc()
    if not oc:
        raise LookupError("이름으로 못 찾음(LAW_OC 없음)")
    q = urllib.parse.quote(org.split(" ")[-1] + " 계획 조례")
    x = get(f"https://www.law.go.kr/DRF/lawSearch.do?OC={oc}&target=ordin&type=XML&display=100&query={q}")
    for mst, name, who in re.findall(r"<자치법규일련번호>(\d+)</자치법규일련번호><자치법규명><!\[CDATA\[(.*?)\]\]></자치법규명>.*?<지자체기관명>(.*?)</지자체기관명>", x, re.S):
        if who == org and re.fullmatch(r"\S+?\s*(?:도시|군|관리)?\s*계획\s*조례(?:\s*\[.*\])?", name.strip()):
            b = get(f"https://www.law.go.kr/DRF/lawService.do?OC={oc}&target=ordin&MST={mst}&type=XML")
            day = re.search(r"<시행일자>(\d{4})(\d{2})(\d{2})</시행일자>", b)
            t = re.sub(r"\s+", " ", html.unescape(re.sub(r"<[^>]+>", " ", b.replace("<![CDATA[", "").replace("]]>", ""))))
            return mst, t, re.sub(r"\s*\[.*\]$", "", name.strip()), f"{day.group(1)}. {int(day.group(2))}. {int(day.group(3))}" if day else ""
    raise LookupError("OPEN API 에서도 계획 조례를 찾지 못함")


def text_of(name, raw=False):
    page = get("https://www.law.go.kr/" + urllib.parse.quote("자치법규/" + name.replace(" ", "")))
    seq = re.search(r"ordinSeq\s*=\s*'?(\d+)", page)
    if not seq:
        raise LookupError("조례를 찾지 못함")
    h = get(f"https://www.law.go.kr/LSW/ordinInfoR.do?ordinSeq={seq.group(1)}")
    t = re.sub(r"\s+", " ", html.unescape(re.sub(r"<[^>]+>", " ", h)))
    return (seq.group(1), t, h) if raw else (seq.group(1), t)


def byl_text(h, n):
    """조례 HTML 에서 [별표 n] 의 HWP 첨부를 받아 문단 글자만 꺼낸다(HWP5: OLE 안 BodyText 스트림, zlib, PARA_TEXT 레코드)."""
    import olefile  # 별표를 읽을 때만 필요
    m = re.search(rf"\[별표\s*{n}\][^<]*</a>.{{0,600}}?flSeq=(\d+)", h, re.S)
    if not m:
        return ""
    with urllib.request.urlopen(urllib.request.Request(f"https://www.law.go.kr/LSW/flDownload.do?gubun=&flSeq={m.group(1)}", headers=UA), timeout=60) as r:
        f = olefile.OleFileIO(io.BytesIO(r.read()))
    packed = f.openstream("FileHeader").read()[36] & 1
    out = []
    for st in sorted(p for p in f.listdir() if p[0] == "BodyText"):
        d = f.openstream(st).read()
        d = zlib.decompress(d, -15) if packed else d
        i = 0
        while i < len(d):
            hd = struct.unpack_from("<I", d, i)[0]
            tag, size = hd & 0x3FF, (hd >> 20) & 0xFFF
            i += 4
            if size == 0xFFF:
                size = struct.unpack_from("<I", d, i)[0]
                i += 4
            if tag == 67:
                out.append("".join(c for c in d[i:i + size].decode("utf-16le", "ignore") if c >= " "))
            i += size
    return " " + " ".join(x.strip() for x in out if x.strip())


def pct(s):
    s = s.replace(",", "").replace(" ", "")
    m = re.fullmatch(r"(\d+)천(?:(\d+)백)?(\d+)?", s)
    return int(m.group(1)) * 1000 + int(m.group(2) or 0) * 100 + int(m.group(3) or 0) if m else int(s)


def article(t, word):
    """'용도지역(안)에서의 {word}' 조문 본문(다음 조문 앞까지). 제목은 지자체마다 '용도지역에서의·용도지역 안에서·용도지역의·
    용도지역ㆍ지구 등에서의' 처럼 다르다."""
    m = re.search(rf"(제\d+조(?:의\d+)?)\s*\(\s*용도(?:구역\s*[·ㆍ]\s*)?지역(?:\s*[·ㆍ]\s*지구)?(?:\s*등)?\s*(?:안\s*)?(?:에서의|에서|의)\s*{word}\s*(?:및\s*완화)?\s*(?:<[^>]*>)?\s*\)", t)
    if not m:
        return None, None
    end = re.search(r"제\d+조(?:의\d+)?\s*\(", t[m.end():])
    return m.group(1), t[m.end(): m.end() + (end.start() if end else 3000)]


NUM = r"(\d[\d,]*(?:\s*천(?:\s*\d+\s*백)?\s*\d*)?)\s*퍼센트|100\s*분의\s*(\d[\d,]*)"  # 1,300 · 1천 · 1천3백
# 국토계획법 시행령 제84·85조 상한(%). 이보다 큰 값은 읽기 잘못으로 보고 버린다(src/lib/zones.ts 와 같은 값).
LIMIT = {"bcr": [50, 50, 60, 60, 50, 70, 90, 80, 70, 80, 70, 70, 70, 20, 20, 20],
         "far": [100, 150, 200, 250, 300, 500, 1500, 1300, 900, 1100, 300, 350, 400, 80, 100, 100]}


def parse(body, key):
    """조문을 번호 항목('1. ', '2. ' …)으로 나눠 항목 머리의 용도지역 이름(띄어쓰기 무시)과 첫 수치를 읽는다.
    수치 뒤 단서는 note 로, 단서에 '공동주택 … N퍼센트'가 있으면 apt 로 따로 둔다."""
    out = {}
    body = body.split("②")[0]  # ② 이후는 학교·공원·시장 같은 특례라 기본 한도가 아니다
    for it in re.split(r"(?:^|\s)\d+\.\s*(?=\D)", body):  # '10.유통상업지역' 처럼 붙여 쓴 번호도 나눈다
        m = re.search(NUM, it)
        if not m:
            continue
        head = re.sub(r"\s+", "", it[:m.start()])
        zs = [z for z in ZONES if z in head]
        if not zs:
            continue
        e = {"v": pct(m.group(1) or m.group(2))}
        # 개정·신설 표시(<개정 …>, 〈신설 …〉, [전문개정 …])는 조건이 아니므로 지운다. 항목 경계에서 잘려 닫는 괄호가 없을 수도 있다.
        tail = re.sub(r"[<〈\[(]\s*(?:전문)?(?:개정|신설|본조신설)[^>〉\])]*[>〉\])]?", "", it[m.end():]).strip()
        tail = re.sub(r"^이하\s*", "", tail).strip(" ,.")
        if tail:
            e["note"] = tail[:300]
            # 일반 공동주택에 대한 값만 쓴다. 정비사업·재건축·소규모주택정비 특례는 빼고, 단서의 나머지는 note 로 보여 준다.
            # '「주택법」 … 사업계획(의) 승인대상'도 공동주택 사업이다(포천·창원)
            for apt in re.finditer(r"(?:공동주택|사업계획의?\s*승인\s*대상)[^.]*?(?:" + NUM + ")", tail):
                if not re.search(r"정비|재건축|소규모주택", tail[max(0, apt.start() - 60): apt.end()]):
                    e["apt"] = pct(apt.group(1) or apt.group(2))
                    break
        for z in (z for z in zs if z not in out):  # 같은 지역이 다시 나오면 처음 값이 기본 한도
            lim = LIMIT[key][ZONES.index(z)]
            if e["v"] <= lim and e.get("apt", 0) <= lim:
                out[z] = e
            else:
                print(f"   상한 초과로 버림: {z} {e}", flush=True)
    return out


def main():
    table, missing = {}, []
    for prefix, cands in TARGETS.items():
        try:
            via_api = None
            for name in cands:
                try:
                    seq, t, h = text_of(name, raw=True)
                    break
                except LookupError:
                    continue
            else:
                t = ""
            # 같은 이름 시군이 다른 도·광역시에 있을 수 있다(강원·경남 고성군). 조례 머리 '[○○도○○군조례 제…호' 의 시도가 맞는지 본다.
            sido = prefix.split(" ")[0]
            if not t or (" " in prefix and prefix not in OLD_GWANGJU and sido not in t[:400].replace(" ", "")):
                if " " not in prefix:
                    raise LookupError("조례를 찾지 못함")
                seq, t, name, via_api = text_by_api(prefix)  # 이름 조회 실패·다른 지역 → OPEN API 로 기관명을 맞춰 찾는다
                h = ""
            head = re.search(r"\[시행\s*([\d. ]+)\]", t)
            entry = {"name": ("(구)" if prefix in OLD_GWANGJU else "") + name, "seq": seq, **({"api": True} if via_api else {}),
                     **({"old": "전남광주통합특별시 출범 전 (구)광주광역시 조례입니다(2026-11-01 법령정보센터 OPEN API 확인: 통합특별시 도시계획 조례 없음). 현재 효력을 확인하세요."}
                        if prefix in OLD_GWANGJU else {}), "effective": via_api or (head.group(1).strip(" .") if head else ""), "bcr": {}, "far": {}}
            for key, word in (("bcr", "건폐율"), ("far", "용적률")):
                art, body = article(t, word)
                if body:
                    entry[f"{key}_article"] = art
                    entry[key] = parse(body, key)
                    byl = re.search(r"별표\s*(\d+)", body.split("②")[0])
                    if not entry[key] and byl:  # 수치가 별표(HWP 첨부)에 있다
                        entry[f"{key}_article"] = f"{art} 별표 {byl.group(1)}"
                        entry[key] = parse(byl_text(h, byl.group(1)), key)
            for (pre, key, z), (v, why) in OVERRIDES.items():
                if pre == prefix and z in entry[key]:
                    entry[key][z]["apt"] = v
                    entry[key][z]["override"] = why
            if prefix in MANUAL:
                man = MANUAL[prefix]
                entry.update(bcr_article=man["article"], far_article=man["article"], manual=man["source"],
                             bcr={z: {"v": b} for z, (b, f, a, n) in man["zones"].items()},
                             far={z: {"v": f, **({"apt": a} if a else {}), **({"note": n} if n else {})} for z, (b, f, a, n) in man["zones"].items()})
            if not entry["bcr"] and not entry["far"]:
                raise LookupError("조문을 읽지 못함")
            table[prefix] = entry
            print(f"{prefix}: 건폐율 {len(entry['bcr'])} · 용적률 {len(entry['far'])} ({entry['effective']})", flush=True)
        except Exception as ex:  # 네트워크·형식 문제: 그 지역만 빼고 계속
            missing.append(f"{prefix}: {ex}")
        time.sleep(0.5)
    out = pathlib.Path(__file__).resolve().parent.parent / "src" / "lib" / "ordinances.json"
    out.write_text(json.dumps(table, ensure_ascii=False, indent=1), encoding="utf-8")
    print(f"\n{len(table)}개 지역 저장: {out}")
    if missing:
        print("빠진 지역:\n  " + "\n  ".join(missing))


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    main()
