"""지자체 도시계획 조례의 용도지역별 건폐율·용적률 표를 국가법령정보센터 원문에서 만든다.

    python scripts/fetch_ordinances.py      # → src/lib/ordinances.json

원문에서 읽은 값만 넣는다. 조문을 못 찾거나 읽지 못한 지역은 표에서 빠지고(앱은 시행령 상한을 쓴다), 실행 끝에 목록을 출력한다.
"(단, ...)" 같은 예외는 note 에 원문 그대로 남긴다(앱은 기본값을 쓰고 예외를 화면에 보여 준다).
"""
import html
import json
import pathlib
import re
import sys
import time
import urllib.parse
import urllib.request

ZONES = ["제1종전용주거지역", "제2종전용주거지역", "제1종일반주거지역", "제2종일반주거지역", "제3종일반주거지역", "준주거지역",
         "중심상업지역", "일반상업지역", "근린상업지역", "유통상업지역", "전용공업지역", "일반공업지역", "준공업지역",
         "보전녹지지역", "생산녹지지역", "자연녹지지역"]
GG = ["수원시", "성남시", "의정부시", "안양시", "부천시", "광명시", "평택시", "동두천시", "안산시", "고양시", "과천시", "구리시",
      "남양주시", "오산시", "시흥시", "군포시", "의왕시", "하남시", "용인시", "파주시", "이천시", "안성시", "김포시", "화성시",
      "광주시", "양주시", "포천시", "여주시", "연천군", "가평군", "양평군"]
# 주소 앞부분(브이월드 addr) → 조례 이름
METRO = ["서울특별시", "부산광역시", "인천광역시", "대구광역시", "광주광역시", "대전광역시", "울산광역시", "세종특별자치시", "제주특별자치도"]
TARGETS = {**{m: f"{m} 도시계획 조례" for m in METRO},
           **{f"경기도 {c}": f"{c} {'군계획' if c in ('연천군', '가평군') else '도시계획'} 조례" for c in GG}}
UA = {"User-Agent": "Mozilla/5.0"}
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


def text_of(name):
    page = get("https://www.law.go.kr/" + urllib.parse.quote("자치법규/" + name.replace(" ", "")))
    seq = re.search(r"ordinSeq\s*=\s*'?(\d+)", page)
    if not seq:
        raise LookupError("조례를 찾지 못함")
    t = get(f"https://www.law.go.kr/LSW/ordinInfoR.do?ordinSeq={seq.group(1)}")
    t = re.sub(r"\s+", " ", html.unescape(re.sub(r"<[^>]+>", " ", t)))
    return seq.group(1), t


def pct(s):
    s = s.replace(",", "").replace(" ", "")
    m = re.fullmatch(r"(\d+)천(\d+)?", s)
    return int(m.group(1)) * 1000 + int(m.group(2) or 0) if m else int(s)


def article(t, word):
    """'용도지역(안)에서의 {word}' 조문 본문(다음 조문 앞까지). 지자체마다 띄어쓰기·'안' 유무가 다르다."""
    m = re.search(rf"(제\d+조(?:의\d+)?)\s*\(\s*용도지역\s*(?:안\s*)?에서의\s*{word}\s*\)", t)
    if not m:
        return None, None
    end = re.search(r"제\d+조(?:의\d+)?\s*\(", t[m.end():])
    return m.group(1), t[m.end(): m.end() + (end.start() if end else 3000)]


NUM = r"(\d[\d,]*\s*천?\s*\d*)\s*퍼센트|100\s*분의\s*(\d[\d,]*)"
# 국토계획법 시행령 제84·85조 상한(%). 이보다 큰 값은 읽기 잘못으로 보고 버린다(src/lib/zones.ts 와 같은 값).
LIMIT = {"bcr": [50, 50, 60, 60, 50, 70, 90, 80, 70, 80, 70, 70, 70, 20, 20, 20],
         "far": [100, 150, 200, 250, 300, 500, 1500, 1300, 900, 1100, 300, 350, 400, 80, 100, 100]}


def parse(body, key):
    """조문을 번호 항목('1. ', '2. ' …)으로 나눠 항목 머리의 용도지역 이름(띄어쓰기 무시)과 첫 수치를 읽는다.
    수치 뒤 단서는 note 로, 단서에 '공동주택 … N퍼센트'가 있으면 apt 로 따로 둔다."""
    out = {}
    body = body.split("②")[0]  # ② 이후는 학교·공원·시장 같은 특례라 기본 한도가 아니다
    for it in re.split(r"(?:^|\s)\d+\.\s", body):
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
            for apt in re.finditer(r"공동주택[^.]*?(?:" + NUM + ")", tail):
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
    for prefix, name in TARGETS.items():
        try:
            seq, t = text_of(name)
            head = re.search(r"\[시행\s*([\d. ]+)\]", t)
            entry = {"name": name, "seq": seq, "effective": head.group(1).strip(" .") if head else "", "bcr": {}, "far": {}}
            for key, word in (("bcr", "건폐율"), ("far", "용적률")):
                art, body = article(t, word)
                if body:
                    entry[f"{key}_article"] = art
                    entry[key] = parse(body, key)
            for (pre, key, z), (v, why) in OVERRIDES.items():
                if pre == prefix and z in entry[key]:
                    entry[key][z]["apt"] = v
                    entry[key][z]["override"] = why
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
