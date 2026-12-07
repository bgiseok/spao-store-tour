#!/usr/bin/env python3
"""스파오몰 랭킹 API에서 구역별 상품을 수집해 src/products.js 와 assets/products/*.webp 를 만든다 (400px, cwebp 필요).

사용법:  python3 tools/fetch_products.py [구역당 상품 수, 기본 16]
카테고리 코드는 스파오몰 햄버거 메뉴(/h/hamburger-menu)의 dispCategoryNo 값.
"""
import json, re, subprocess, sys, time, urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
PER_ZONE = int(sys.argv[1]) if len(sys.argv) > 1 else 16
API = "https://www.spao.com/api/item/rank?size={size}&sortType=R:1&dispCategoryNo={cat}"
IMG = "https://spao-item.elandrs.com/{path}?w=600&q=90"
ITEM = "https://www.spao.com/i/item?itemNo={no}&lowerVendNo={lv}"
UA = {"User-Agent": "Mozilla/5.0 (store-tour prototype)"}

ZONES = {
    "women": {"아우터": "2605000006", "맨투맨/후드": "2605000073", "가디건/니트": "2605000068",
              "티셔츠": "2605000015", "셔츠/블라우스": "2605000122", "팬츠": "2605000051",
              "스커트/원피스": "2605000064", "홈웨어": "2609001022"},
    "men": {"아우터": "2605000141", "맨투맨/후드": "2605000136", "가디건/니트": "2605000131",
            "티셔츠": "2605000102", "셔츠": "2605000127", "팬츠": "2605000109", "홈웨어": "2605000149"},
    "kids": {"아우터": "2605000200", "상의": "2605000177", "하의": "2605000184",
             "상하의 세트": "2605000191", "스커트/원피스": "2605000190", "파자마": "2605000172"},
}


def get(url):
    req = urllib.request.Request(url, headers=UA)
    with urllib.request.urlopen(req, timeout=20) as r:
        return r.read()


def clean_name(name):
    name = re.sub(r"_SP[A-Z0-9]+$", "", name).strip()
    return name


def main():
    out, seen = {}, set()
    img_dir = ROOT / "assets" / "products"
    img_dir.mkdir(parents=True, exist_ok=True)
    for zone, cats in ZONES.items():
        pools = {}
        for cname, cno in cats.items():
            data = json.loads(get(API.format(size=12, cat=cno)))["data"] or []
            pools[cname] = [d for d in data if d.get("itemSellPossYn") == "Y"]
            time.sleep(0.3)
        picked, i = [], 0
        while len(picked) < PER_ZONE and any(pools.values()):
            cname = list(pools)[i % len(pools)]
            i += 1
            while pools[cname]:
                d = pools[cname].pop(0)
                if d["itemNo"] in seen:
                    continue
                seen.add(d["itemNo"])
                code = (re.search(r"_(SP[A-Z0-9]+)$", d["itemName"]) or [None, None])[1]
                img_path = d.get("representImagePath")
                local = None
                if img_path:
                    local = f"assets/products/{d['itemNo']}.webp"
                    if not (ROOT / local).exists():
                        tmp = ROOT / f"assets/products/{d['itemNo']}.jpg"
                        tmp.write_bytes(get(IMG.format(path=img_path)))
                        subprocess.run(["cwebp", "-quiet", "-q", "80", "-resize", "400", "0", str(tmp), "-o", str(ROOT / local)], check=True)
                        time.sleep(0.15)
                picked.append({
                    "id": d["itemNo"],
                    "code": code,
                    "name": clean_name(d["itemName"]),
                    "category": cname,
                    "price": d.get("finalDcPrice") or d.get("sellprice"),
                    "orgPrice": d.get("orgSellprice"),
                    "dcRate": d.get("dcRate") or 0,
                    "colors": [c["hexCode"] for c in (d.get("colorChip") or []) if re.fullmatch(r"#[0-9A-Fa-f]{6}", c.get("hexCode") or "")][:6],
                    "image": local,
                    "url": ITEM.format(no=d["itemNo"], lv=d.get("lowerVendNo", "")),
                })
                break
        out[zone] = picked
        print(f"{zone}: {len(picked)}개")

    stamp = time.strftime("%Y-%m-%d")
    js = (f"// 스파오몰(spao.com) 랭킹 상품에서 자동 수집 — {stamp}\n"
          "// 다시 수집: python3 tools/fetch_products.py\n"
          f"export const PRODUCTS = {json.dumps(out, ensure_ascii=False, indent=2)};\n")
    (ROOT / "src" / "products.js").write_text(js, encoding="utf-8")


if __name__ == "__main__":
    main()
