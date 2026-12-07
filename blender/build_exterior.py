"""SPAO 매장 외관 모델 생성 (Blender 5.x, headless)

실행:
  /Volumes/BGISEOK/Applications/Blender.app/Contents/MacOS/Blender -b --factory-startup \
      -P blender/build_exterior.py -- [--render]

결과:
  assets/models/exterior.glb     웹 사이트가 불러오는 외관 모델
  blender/exterior.blend         Blender에서 열어 수정할 원본
  blender/renders/exterior.png   (--render) Cycles 미리보기

좌표: 웹(three.js)과 같은 값으로 작성한다 — x 오른쪽, y 위, z 정면(입구) 방향.
P()가 Blender 좌표(z-up)로 바꾸고, glTF 내보내기가 다시 y-up으로 돌려준다.
치수는 src/config.js 의 BUILDING 과 반드시 같아야 한다.
"""
import bpy, bmesh, math, sys, random
from mathutils import Matrix, noise
from pathlib import Path
from mathutils import Vector

ROOT = Path(__file__).resolve().parent.parent
ARGS = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []

# ── src/config.js 와 동일 ─────────────────────────────
W, D = 40.0, 28.0
H0, H1 = 5.0, 14.0
CEIL = 4.6
T = 0.3
OVER = 0.6
GLASS = (-14.0, 14.0)
DOOR = (-3.0, 3.0, 3.2)

xL, xR, zB, zF = -W / 2, W / 2, -D / 2, D / 2
OW, OD = W + 2 * OVER, D + 2 * OVER


def P(x, y, z):
    """three.js 좌표 → Blender 좌표"""
    return Vector((x, -z, y))


# ── 초기화 ─────────────────────────────────────────
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
scene.unit_settings.system = "METRIC"


# ── 재질 ──────────────────────────────────────────
def mat(name, color, metal=0.0, rough=0.5, alpha=1.0, emit=None, emit_strength=0.0, coat=0.0):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    b = m.node_tree.nodes["Principled BSDF"]
    b.inputs["Base Color"].default_value = (*color, 1)
    b.inputs["Metallic"].default_value = metal
    b.inputs["Roughness"].default_value = rough
    b.inputs["Coat Weight"].default_value = coat
    if alpha < 1:
        b.inputs["Alpha"].default_value = alpha
        m.surface_render_method = "BLENDED"
    if emit:
        b.inputs["Emission Color"].default_value = (*emit, 1)
        b.inputs["Emission Strength"].default_value = emit_strength
    m.diffuse_color = (*color, 1)
    return m


def srgb(h):
    h = h.lstrip("#")
    c = [int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)]
    return tuple(((v + 0.055) / 1.055) ** 2.4 if v > 0.04045 else v / 12.92 for v in c)


M = {
    "red": mat("SPAO_Red_Cladding", srgb("#b0102a"), metal=0.55, rough=0.38, coat=0.3),
    "redcore": mat("SPAO_Red_Core", srgb("#8a0c20"), metal=0.4, rough=0.5),
    "trim": mat("SPAO_Red_Trim", srgb("#e3142f"), metal=0.45, rough=0.3, coat=0.4),
    "panel": mat("Gray_Metal_Panel", srgb("#c3c6ca"), metal=0.5, rough=0.42),
    "seam": mat("Panel_Seam", srgb("#5c6066"), metal=0.3, rough=0.6),
    "plinth": mat("Concrete_Plinth", srgb("#8f9194"), rough=0.85),
    "glass": mat("Storefront_Glass", srgb("#7d97a6"), metal=0.0, rough=0.03, alpha=0.22),
    "alu": mat("Dark_Aluminium", srgb("#26282b"), metal=0.85, rough=0.32),
    "canopy": mat("Canopy_Black", srgb("#161718"), metal=0.3, rough=0.45),
    "logo": mat("Logo_White", srgb("#ffffff"), rough=0.35, emit=(1, 1, 1), emit_strength=0.6),
    "roof": mat("Roof_Membrane", srgb("#6d6f72"), rough=0.9),
    "lamp": mat("Lamp_Warm", srgb("#fff3dd"), rough=0.4, emit=(1.0, 0.93, 0.8), emit_strength=6.0),
    "pipe": mat("Downpipe_Gray", srgb("#9a9ea3"), metal=0.7, rough=0.35),
    "hvac": mat("HVAC_Unit", srgb("#d5d7d9"), metal=0.4, rough=0.5),
    "grille": mat("Grille_Dark", srgb("#2e3033"), metal=0.6, rough=0.5),
    "annex": mat("Annex_Panel", srgb("#b9bcc0"), metal=0.45, rough=0.45),
    "darkglass": mat("Dark_Glass", srgb("#2a3238"), metal=0.6, rough=0.08),
    "steel": mat("Steel_Brushed", srgb("#b7babd"), metal=0.9, rough=0.28),
    "concrete": mat("Precast_Concrete", srgb("#a9a7a2"), rough=0.88),
    "soil": mat("Soil_Bark", srgb("#3b2f25"), rough=1.0),
    "leaf": mat("Foliage", srgb("#4a6436"), rough=0.85),
    "leaf2": mat("Foliage_Dark", srgb("#33492a"), rough=0.85),
    "bark": mat("Tree_Bark", srgb("#4f4033"), rough=0.95),
    "wood": mat("Bench_Wood", srgb("#9b7450"), rough=0.6),
    "shutter": mat("Roller_Shutter", srgb("#a3a7ab"), metal=0.6, rough=0.4),
}


# ── 메시 헬퍼 ─────────────────────────────────────
buckets = {k: [] for k in M}   # 재질별 bmesh 를 모아 마지막에 오브젝트 하나로 합친다
BM = {k: bmesh.new() for k in M}


def add_box(key, w, h, d, x, y, z):
    """three 좌표 중심(x,y,z), 크기 w(x)·h(y)·d(z) 박스"""
    bm = BM[key]
    hx, hy, hz = w / 2, h / 2, d / 2
    vs = [bm.verts.new(P(x + sx * hx, y + sy * hy, z + sz * hz))
          for sx in (-1, 1) for sy in (-1, 1) for sz in (-1, 1)]
    idx = lambda sx, sy, sz: vs[(sx > 0) * 4 + (sy > 0) * 2 + (sz > 0)]
    faces = [
        [(-1, -1, -1), (-1, -1, 1), (-1, 1, 1), (-1, 1, -1)],
        [(1, -1, -1), (1, 1, -1), (1, 1, 1), (1, -1, 1)],
        [(-1, -1, -1), (1, -1, -1), (1, -1, 1), (-1, -1, 1)],
        [(-1, 1, -1), (-1, 1, 1), (1, 1, 1), (1, 1, -1)],
        [(-1, -1, -1), (-1, 1, -1), (1, 1, -1), (1, -1, -1)],
        [(-1, -1, 1), (1, -1, 1), (1, 1, 1), (-1, 1, 1)],
    ]
    for f in faces:
        bm.faces.new([idx(*c) for c in f])


def corrugated(key, origin, along, out, length, y0, y1, pitch=0.34, depth=0.11):
    """사다리꼴 골강판 한 면. origin=면 시작점(three), along=길이 방향, out=바깥 방향"""
    bm = BM[key]
    o, a, n = Vector(origin), Vector(along), Vector(out)
    prof = [(0.0, 0), (0.12, 0), (0.155, 1), (0.285, 1), (0.32, 0)]  # 한 피치 내 (s, 돌출여부)
    count = int(length / pitch)
    start = (length - count * pitch) / 2
    pts = [(0.0, 0)]
    for i in range(count):
        for s, up in prof[1:]:
            pts.append((start + i * pitch + s, up))
    pts.append((length, 0))
    col = []
    for s, up in pts:
        base = o + a * s + n * (up * depth)
        col.append((bm.verts.new(P(base.x, y0, base.z)), bm.verts.new(P(base.x, y1, base.z))))
    for (b0, t0), (b1, t1) in zip(col, col[1:]):
        if (b1.co - b0.co).length < 1e-5:
            continue
        bm.faces.new([b0, b1, t1, t0])


# ── 1. 빨간 볼륨 (2~3층) ──────────────────────────
ry0, ry1 = H0 + 0.36, H1 - 0.24
add_box("redcore", OW - 0.03, H1 - H0, OD - 0.03, 0, (H0 + H1) / 2, 0)
corrugated("red", (-OW / 2, 0, OD / 2), (1, 0, 0), (0, 0, 1), OW, ry0, ry1)      # 정면
corrugated("red", (OW / 2, 0, -OD / 2), (-1, 0, 0), (0, 0, -1), OW, ry0, ry1)    # 후면
corrugated("red", (OW / 2, 0, OD / 2), (0, 0, -1), (1, 0, 0), OD, ry0, ry1)      # 오른쪽
corrugated("red", (-OW / 2, 0, -OD / 2), (0, 0, 1), (-1, 0, 0), OD, ry0, ry1)    # 왼쪽

# 밝은 빨강 테두리 (하단 두껍게, 상단 얇게) + 세로 모서리
for y, h in ((H0 + 0.18, 0.36), (H1 - 0.12, 0.24)):
    e = 0.34
    add_box("trim", OW + e, h, 0.22, 0, y, OD / 2 + 0.11)
    add_box("trim", OW + e, h, 0.22, 0, y, -OD / 2 - 0.11)
    add_box("trim", 0.22, h, OD + e, OW / 2 + 0.11, y, 0)
    add_box("trim", 0.22, h, OD + e, -OW / 2 - 0.11, y, 0)
for sx in (-1, 1):
    for sz in (-1, 1):
        add_box("trim", 0.22, H1 - H0, 0.22, sx * (OW / 2 + 0.11), (H0 + H1) / 2, sz * (OD / 2 + 0.11))
# 하부 소핏(돌출 아랫면) 진하게
add_box("redcore", OW, 0.04, OD, 0, H0 + 0.02, 0)
# 지붕 + 파라펫
add_box("roof", OW - 0.4, 0.05, OD - 0.4, 0, H1 - 0.05, 0)

# ── 2. 기단(1층) 회색 패널 벽 ─────────────────────
PANEL_H, PANEL_W, GAP = 1.15, 3.0, 0.018
PL = 0.35  # 하부 콘크리트 띠


def panels_along(a0, a1, fixed, axis, sign, y0, y1):
    """axis='x': z=fixed 인 벽, axis='z': x=fixed 인 벽. sign=바깥 방향"""
    L = a1 - a0
    nx = max(1, round(L / PANEL_W))
    pw = L / nx
    ny = max(1, round((y1 - y0) / PANEL_H))
    ph = (y1 - y0) / ny
    for i in range(nx):
        for j in range(ny):
            ca = a0 + pw * (i + 0.5)
            cy = y0 + ph * (j + 0.5)
            if axis == "x":
                add_box("panel", pw - GAP, ph - GAP, 0.05, ca, cy, fixed + sign * 0.025)
            else:
                add_box("panel", 0.05, ph - GAP, pw - GAP, fixed + sign * 0.025, cy, ca)
    # 줄눈 뒤판 (어두운 면)
    if axis == "x":
        add_box("seam", L, y1 - y0, 0.02, (a0 + a1) / 2, (y0 + y1) / 2, fixed + sign * 0.005)
    else:
        add_box("seam", 0.02, y1 - y0, L, fixed + sign * 0.005, (y0 + y1) / 2, (a0 + a1) / 2)


# 벽체(구조) — 내부는 사이트에서 흰 마감을 따로 붙인다
add_box("seam", T, H0, D, xL + T / 2, H0 / 2, 0)
add_box("seam", T, H0, D, xR - T / 2, H0 / 2, 0)
add_box("seam", W, H0, T, 0, H0 / 2, zB + T / 2)
gx0, gx1 = GLASS
add_box("seam", gx0 - xL, H0, T, (xL + gx0) / 2, H0 / 2, zF - T / 2)
add_box("seam", xR - gx1, H0, T, (xR + gx1) / 2, H0 / 2, zF - T / 2)
add_box("panel", gx1 - gx0, H0 - CEIL, T, 0, (H0 + CEIL) / 2, zF - T / 2)  # 유리 위 헤더

panels_along(zB, zF, xL, "z", -1, PL, H0)
panels_along(zB, zF, xR, "z", 1, PL, H0)
panels_along(xL, xR, zB, "x", -1, PL, H0)
panels_along(xL, gx0, zF, "x", 1, PL, H0)
panels_along(gx1, xR, zF, "x", 1, PL, H0)
# 하부 콘크리트 띠
for (x0, x1) in ((xL, gx0), (gx1, xR)):
    add_box("plinth", x1 - x0, PL, 0.12, (x0 + x1) / 2, PL / 2, zF + 0.06)
add_box("plinth", W + 0.12, PL, 0.12, 0, PL / 2, zB - 0.06)
add_box("plinth", 0.12, PL, D, xL - 0.06, PL / 2, 0)
add_box("plinth", 0.12, PL, D, xR + 0.06, PL / 2, 0)

# ── 3. 유리 쇼윈도 + 입구 ─────────────────────────
dx0, dx1, dh = DOOR
zg = zF - T / 2
for a, b in ((gx0, dx0), (dx1, gx1)):
    add_box("glass", b - a, CEIL, 0.024, (a + b) / 2, CEIL / 2, zg)
    n = max(1, round((b - a) / 2.2))
    for i in range(n + 1):
        add_box("alu", 0.07, CEIL, 0.16, a + (b - a) * i / n, CEIL / 2, zg)
    add_box("alu", b - a, 0.09, 0.16, (a + b) / 2, 0.045, zg)        # 하부 프레임
    add_box("alu", b - a, 0.07, 0.16, (a + b) / 2, CEIL - 0.035, zg)  # 상부 프레임
    add_box("alu", b - a, 0.05, 0.12, (a + b) / 2, 2.9, zg)           # 중간 가로대
# 입구: 상부 유리 + 문틀 + 열린 자동문(양옆으로 밀림)
add_box("glass", dx1 - dx0, CEIL - dh, 0.024, 0, (CEIL + dh) / 2, zg)
add_box("alu", dx1 - dx0 + 0.14, 0.12, 0.18, 0, dh, zg)
for x in (dx0, dx1):
    add_box("alu", 0.09, CEIL, 0.18, x, CEIL / 2, zg)
for s in (-1, 1):
    cx = s * ((dx1 - dx0) / 2 + 0.75)
    add_box("glass", 1.5, dh - 0.1, 0.02, cx, (dh - 0.1) / 2, zg - 0.14)
    add_box("alu", 1.5, 0.06, 0.06, cx, dh - 0.12, zg - 0.14)
    add_box("alu", 0.05, dh - 0.1, 0.06, cx + s * 0.73, (dh - 0.1) / 2, zg - 0.14)
    add_box("alu", 0.05, dh - 0.1, 0.06, cx - s * 0.73, (dh - 0.1) / 2, zg - 0.14)

# 캐노피
CW, CD, CY = (dx1 - dx0) + 3.0, 2.2, dh + 0.55
add_box("canopy", CW, 0.35, CD, 0, CY, zF + CD / 2 - 0.1)
for x in (-CW / 2 + 0.3, CW / 2 - 0.3):
    add_box("alu", 0.03, H0 - CY, 0.03, x, (H0 + CY) / 2 + 0.1, zF + CD - 0.4)  # 행거 로드

# ── 5. 디테일 ────────────────────────────────────
random.seed(7)
COLLIDERS = []  # (x0, x1, z0, z1) — 웹에서 걷기 충돌로 쓰임 (COL_ 오브젝트로 내보냄)


def col(x0, x1, z0, z1):
    COLLIDERS.append((min(x0, x1), max(x0, x1), min(z0, z1), max(z0, z1)))


def add_cyl(key, r, length, cx, cy, cz, axis="y", seg=12):
    bm = BM[key]
    r0, r1 = [], []
    for i in range(seg):
        a = 2 * math.pi * i / seg
        u, v = r * math.cos(a), r * math.sin(a)
        if axis == "y":
            p0, p1 = (cx + u, cy - length / 2, cz + v), (cx + u, cy + length / 2, cz + v)
        elif axis == "x":
            p0, p1 = (cx - length / 2, cy + u, cz + v), (cx + length / 2, cy + u, cz + v)
        else:
            p0, p1 = (cx + u, cy + v, cz - length / 2), (cx + u, cy + v, cz + length / 2)
        r0.append(bm.verts.new(P(*p0)))
        r1.append(bm.verts.new(P(*p1)))
    for i in range(seg):
        j = (i + 1) % seg
        bm.faces.new([r0[i], r0[j], r1[j], r1[i]])
    bm.faces.new(list(reversed(r0)))
    bm.faces.new(r1)


def blob(key, r, x, y, z, sub=2, rough=0.28, squash=1.0):
    """나뭇잎 덩어리: 노이즈로 울퉁불퉁한 구"""
    res = bmesh.ops.create_icosphere(BM[key], subdivisions=sub, radius=r, matrix=Matrix.Translation(P(x, y, z)))
    c = P(x, y, z)
    for v in res["verts"]:
        d = v.co - c
        n = noise.noise(v.co * 0.9 + Vector((x, y, z)))
        d *= 1 + rough * n
        d.z *= squash
        v.co = c + d


# 5-1. 돌출 하부 다운라이트 + 소핏 줄눈
for i in range(17):
    x = -20 + i * 2.5
    add_cyl("lamp", 0.07, 0.02, x, H0 - 0.005, zF + OVER / 2, seg=16)
    add_cyl("lamp", 0.07, 0.02, x, H0 - 0.005, zB - OVER / 2, seg=16)
for i in range(12):
    z = -13.2 + i * 2.4
    add_cyl("lamp", 0.07, 0.02, xL - OVER / 2, H0 - 0.005, z, seg=16)
    add_cyl("lamp", 0.07, 0.02, xR + OVER / 2, H0 - 0.005, z, seg=16)

# 5-2. 벽부등 (측면·후면)
for z in (-9, -2, 5, 11):
    for x, s_ in ((xL, -1), (xR, 1)):
        add_box("grille", 0.16, 0.22, 0.32, x + s_ * 0.1, 3.7, z)
        add_box("lamp", 0.1, 0.02, 0.26, x + s_ * 0.12, 3.58, z)
for x in (-14, -5, 5, 14):
    add_box("grille", 0.32, 0.22, 0.16, x, 3.7, zB - 0.1)
    add_box("lamp", 0.26, 0.02, 0.1, x, 3.58, zB - 0.12)

# 5-3. 우수관 (모서리 + 후면 중앙)
for (x, z) in ((xL - 0.09, zF - 0.45), (xR + 0.09, zF - 0.45), (xL - 0.09, zB + 0.45), (xR + 0.09, zB + 0.45), (0, zB - 0.09)):
    add_cyl("pipe", 0.055, H0 - 0.25, x, (H0 - 0.25) / 2 + 0.25, z, seg=10)
    add_box("pipe", 0.16, 0.12, 0.16, x, 0.3, z)
    add_box("pipe", 0.2, 0.1, 0.2, x, H0 - 0.1, z)

# 5-4. 입구 디테일: 자동문 센서, 운영시간 사인, 소화전 연결구
add_box("grille", 0.5, 0.08, 0.1, 0, DOOR[2] + 0.12, zF + 0.02)
add_box("canopy", 0.55, 0.75, 0.02, DOOR[1] + 1.1, 1.45, zF - T / 2 + 0.03)
add_box("logo", 0.4, 0.04, 0.005, DOOR[1] + 1.1, 1.65, zF - T / 2 + 0.045)
for k in range(4):
    add_box("logo", 0.36, 0.015, 0.005, DOOR[1] + 1.1, 1.5 - k * 0.08, zF - T / 2 + 0.045)
add_box("trim", 0.32, 0.22, 0.16, xL + 1.2, 0.8, zF + 0.08)

# 5-5. 옥상 설비
for (x, z) in ((-8, -6), (-3.5, -6), (9, -2)):
    add_box("hvac", 2.4, 1.3, 1.6, x, H1 + 0.65, z)
    add_cyl("grille", 0.5, 0.05, x - 0.5, H1 + 1.32, z, seg=20)
    add_cyl("grille", 0.5, 0.05, x + 0.6, H1 + 1.32, z, seg=20)
add_box("hvac", 1.0, 0.6, 1.0, 14, H1 + 0.3, 8)

# 5-6. 왼쪽 회색 별관 (세로 골강판 + 띠창)
AX0, AX1, AZ0, AZ1, AH = -33.0, -21.0, -14.0, 6.0, 12.0
add_box("annex", AX1 - AX0 - 0.06, AH, AZ1 - AZ0 - 0.06, (AX0 + AX1) / 2, AH / 2, (AZ0 + AZ1) / 2)
corrugated("annex", (AX0, 0, AZ1), (1, 0, 0), (0, 0, 1), AX1 - AX0, 0.4, AH - 0.3, pitch=0.6, depth=0.05)
corrugated("annex", (AX0, 0, AZ0), (0, 0, 1), (-1, 0, 0), AZ1 - AZ0, 0.4, AH - 0.3, pitch=0.6, depth=0.05)
add_box("darkglass", AX1 - AX0 - 1.0, 1.1, 0.06, (AX0 + AX1) / 2, 8.6, AZ1 + 0.08)
add_box("darkglass", 0.06, 1.1, AZ1 - AZ0 - 1.0, AX0 - 0.08, 8.6, (AZ0 + AZ1) / 2)
add_box("pipe", AX1 - AX0 + 0.2, 0.25, 0.2, (AX0 + AX1) / 2, AH - 0.12, AZ1 + 0.06)
add_box("pipe", 0.2, 0.25, AZ1 - AZ0 + 0.2, AX0 - 0.06, AH - 0.12, (AZ0 + AZ1) / 2)
add_box("plinth", AX1 - AX0, 0.4, 0.1, (AX0 + AX1) / 2, 0.2, AZ1 + 0.05)
add_box("alu", 1.2, 2.3, 0.08, -24.5, 1.15, AZ1 + 0.1)      # 별관 출입문
add_box("darkglass", 1.0, 2.1, 0.02, -24.5, 1.15, AZ1 + 0.15)
col(AX0, AX1, AZ0, AZ1 + 0.15)

# 5-7. 오른쪽 뒤 낮은 건물 (셔터 + 패널)
BX0, BX1, BZ0, BZ1, BH = 21.6, 37.6, -14.0, 4.0, 6.0
add_box("annex", BX1 - BX0, BH, BZ1 - BZ0, (BX0 + BX1) / 2, BH / 2, (BZ0 + BZ1) / 2)
panels_along(BX0, BX1, BZ1, "x", 1, 0.3, BH)
for k, x in enumerate((26.0, 31.0)):
    add_box("alu", 3.6, 3.7, 0.12, x, 1.85, BZ1 + 0.1)
    for j in range(22):
        add_box("shutter", 3.3, 0.12, 0.04, x, 0.15 + j * 0.16, BZ1 + 0.17)
add_box("pipe", BX1 - BX0 + 0.2, 0.2, 0.2, (BX0 + BX1) / 2, BH - 0.1, BZ1 + 0.08)
col(BX0, BX1, BZ0, BZ1 + 0.2)

# 5-8. 단(포디움) + 옹벽 + 계단 + 난간  — src/config.js 의 PODIUM 과 같은 값
PH = 1.5
PX0, PX1, PZ0, PZ1 = -40.0, 40.0, -20.0, 27.0
SX0, SX1, RUN, RISE, STEPS = -4.0, 4.0, 0.3, 0.15, 9
WT = 0.35  # 옹벽 두께


def add_tube(key, a, b, r, seg=10):
    """three 좌표 a→b 를 잇는 원기둥"""
    bm = BM[key]
    a, b = Vector(a), Vector(b)
    ax = (b - a).normalized()
    t1 = ax.cross(Vector((0, 1, 0)) if abs(ax.y) < 0.9 else Vector((1, 0, 0))).normalized()
    t2 = ax.cross(t1).normalized()
    r0, r1 = [], []
    for i in range(seg):
        ang = 2 * math.pi * i / seg
        o = t1 * (r * math.cos(ang)) + t2 * (r * math.sin(ang))
        r0.append(bm.verts.new(P(*(a + o))))
        r1.append(bm.verts.new(P(*(b + o))))
    for i in range(seg):
        j = (i + 1) % seg
        bm.faces.new([r0[i], r0[j], r1[j], r1[i]])
    bm.faces.new(list(reversed(r0)))
    bm.faces.new(r1)


def wall_seg(x0, x1, z0, z1):
    """옹벽 한 구간 (아래 -PH ~ 위 0) + 상부 캡 + 거푸집 줄눈"""
    cx, cz, w, d = (x0 + x1) / 2, (z0 + z1) / 2, x1 - x0, z1 - z0
    add_box("concrete", w, PH, d, cx, -PH / 2, cz)
    add_box("plinth", w + 0.06, 0.08, d + 0.06, cx, 0.04, cz)
    for y in (-1.0, -0.5):
        add_box("seam", w + 0.01, 0.012, d + 0.01, cx, y, cz)
    col(x0, x1, z0, z1)


def balustrade(x0, z0, x1, z1):
    """옹벽 위 유리 난간: 기둥 + 유리 + 상부 핸드레일"""
    L = math.hypot(x1 - x0, z1 - z0)
    n = max(1, round(L / 1.6))
    for i in range(n + 1):
        f = i / n
        add_box("steel", 0.05, 1.05, 0.05, x0 + (x1 - x0) * f, 0.6, z0 + (z1 - z0) * f)
    if abs(z1 - z0) < 1e-6:
        add_box("glass", L - 0.1, 0.9, 0.02, (x0 + x1) / 2, 0.58, z0)
    else:
        add_box("glass", 0.02, 0.9, L - 0.1, x0, 0.58, (z0 + z1) / 2)
    add_tube("steel", (x0, 1.12, z0), (x1, 1.12, z1), 0.03)


# 옹벽 (정면은 계단 자리 비움)
fz = PZ1 + WT / 2
wall_seg(PX0 - WT, SX0 - WT, PZ1, PZ1 + WT)
wall_seg(SX1 + WT, PX1 + WT, PZ1, PZ1 + WT)
wall_seg(PX0 - WT, PX0, PZ0, PZ1)
wall_seg(PX1, PX1 + WT, PZ0, PZ1)
wall_seg(PX0 - WT, PX1 + WT, PZ0 - WT, PZ0)
balustrade(PX0 - WT / 2, fz, SX0 - WT, fz)
balustrade(SX1 + WT, fz, PX1 + WT / 2, fz)
balustrade(PX0 - WT / 2, PZ0, PX0 - WT / 2, fz)
balustrade(PX1 + WT / 2, PZ0, PX1 + WT / 2, fz)

# 계단 (z: PZ1 → PZ1+RUN*STEPS, 높이 0 → -PH)
for k in range(1, STEPS + 1):
    top = -RISE * k
    z0 = PZ1 + RUN * (k - 1)
    add_box("concrete", SX1 - SX0, top + PH, RUN, (SX0 + SX1) / 2, (top - PH) / 2, z0 + RUN / 2)
    add_box("grille", SX1 - SX0, 0.012, 0.05, (SX0 + SX1) / 2, top + 0.006, z0 + 0.03)  # 미끄럼방지 논슬립
SZ1 = PZ1 + RUN * STEPS
# 계단 옆벽(cheek wall)
wall_seg(SX0 - WT, SX0, PZ1, SZ1)
wall_seg(SX1, SX1 + WT, PZ1, SZ1)
# 계단 핸드레일 (양옆 + 가운데)
for x in (SX0 + 0.1, 0.0, SX1 - 0.1):
    y_top, y_bot = 0.9, -PH + 0.9
    add_tube("steel", (x, y_top, PZ1 - 0.4), (x, y_top, PZ1), 0.025)
    add_tube("steel", (x, y_top, PZ1), (x, y_bot + RISE, SZ1 - RUN), 0.025)
    add_tube("steel", (x, y_bot + RISE, SZ1 - RUN), (x, y_bot, SZ1 + 0.3), 0.025)
    for (zz, yy) in ((PZ1 - 0.4, 0.0), (PZ1 + RUN * 4, -RISE * 5), (SZ1 + 0.3, -PH)):
        add_tube("steel", (x, yy, zz), (x, yy + 0.9, zz), 0.022)

for x in (-16.0, -9.0, 9.0, 16.0):
    add_box("concrete", 3.6, 0.6, 1.2, x, 0.3, 22.0)
    add_box("soil", 3.4, 0.05, 1.0, x, 0.58, 22.0)
    for k in range(5):
        blob("leaf2" if k % 2 else "leaf", 0.42, x - 1.4 + k * 0.7, 0.85, 22.0 + random.uniform(-0.15, 0.15), sub=2, squash=0.8)
    col(x - 1.8, x + 1.8, 21.4, 22.6)
for x in (-12.5, 12.5):
    for dx in (-0.7, 0.7):
        add_box("concrete", 0.3, 0.42, 0.5, x + dx, 0.21, 22.0)
    for k in range(5):
        add_box("wood", 1.9, 0.04, 0.08, x, 0.44, 21.8 + k * 0.1)
    col(x - 0.95, x + 0.95, 21.7, 22.3)

for x in (-6.5, 6.5):
    add_cyl("grille", 0.09, 6.0, x, 3.0, 25.4, seg=12)
    add_box("grille", 0.12, 0.1, 1.3, x, 5.95, 24.8)
    add_box("grille", 0.36, 0.12, 0.6, x, 5.9, 24.25)
    add_box("lamp", 0.3, 0.02, 0.52, x, 5.83, 24.25)
    add_box("concrete", 0.4, 0.2, 0.4, x, 0.1, 25.4)
    col(x - 0.2, x + 0.2, 25.2, 25.6)


def tree(x, z, h=4.2, r=1.4, y0=0.0):
    add_cyl("bark", 0.13, h * 0.55, x, y0 + h * 0.275, z, seg=8)
    add_cyl("bark", 0.05, 1.2, x + 0.3, y0 + h * 0.5, z, axis="x", seg=6)
    for k in range(7):
        a = k / 7 * math.tau
        rr = r * random.uniform(0.55, 0.8)
        blob("leaf" if k % 3 else "leaf2", rr,
             x + math.cos(a) * r * 0.45, y0 + h * random.uniform(0.62, 0.85), z + math.sin(a) * r * 0.45, sub=2)
    blob("leaf", r * 0.75, x, y0 + h * 0.92, z, sub=2)
    add_box("concrete", 1.2, 0.08, 1.2, x, y0 + 0.04, z)
    col(x - 0.3, x + 0.3, z - 0.3, z + 0.3)


for (x, z) in ((-27, 19), (-31, 24), (27, 19), (31, 24)):
    tree(x, z, h=random.uniform(4.0, 5.2), r=random.uniform(1.2, 1.6))
for x in (-34, -24, -14, 14, 24, 34):   # 단 아래 보도 가로수
    tree(x, 32.2, h=random.uniform(5.0, 6.2), r=random.uniform(1.4, 1.8), y0=-PH)

for i in range(5):
    x = -21.5 + i * 0.8
    add_cyl("steel", 0.03, 0.75, x, 0.375, 23.6, seg=8)
    add_cyl("steel", 0.03, 0.75, x, 0.375, 24.3, seg=8)
    add_cyl("steel", 0.03, 0.7, x, 0.75, 23.95, axis="z", seg=8)
col(-21.7, -18.1, 23.5, 24.4)

# ── bmesh → 오브젝트 ─────────────────────────────
coll = bpy.data.collections.new("SPAO_Exterior")
scene.collection.children.link(coll)
for key, bm in BM.items():
    if not bm.verts:
        continue
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5)
    if key not in ("red", "annex"):
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    me = bpy.data.meshes.new(f"EXT_{key}")
    bm.to_mesh(me)
    bm.free()
    me.materials.append(M[key])
    ob = bpy.data.objects.new(f"EXT_{key}", me)
    coll.objects.link(ob)
    for p in me.polygons:
        p.use_smooth = key in ("leaf", "leaf2", "pipe", "steel")

# 패널 모서리 살짝 베벨 (빛이 맺히도록)
for name in ("EXT_panel", "EXT_trim"):
    ob = bpy.data.objects.get(name)
    if ob:
        mod = ob.modifiers.new("bevel", "BEVEL")
        mod.width = 0.008
        mod.segments = 1
        mod.limit_method = "ANGLE"


# ── 4. 로고 (spao.com 공식 SVG) ────────────────────
def import_logo(name, width, center, rot_y, depth=0.12):
    before = set(bpy.data.objects)
    bpy.ops.import_curve.svg(filepath=str(ROOT / "assets" / "spao-logo.svg"))
    curves = [o for o in bpy.data.objects if o not in before and o.type == "CURVE"]
    # SVG는 아주 작은 단위로 들어오므로, 먼저 최종 배율을 구해 두께를 그 배율로 나눠 준다
    xs = [(c.matrix_world @ Vector(v)).x for c in curves for v in c.bound_box]
    s_pre = width / (max(xs) - min(xs))
    for c in curves:
        c.data.extrude = depth / 2 / s_pre
        c.data.materials.clear()
        c.data.materials.append(M["logo"])
    bpy.ops.object.select_all(action="DESELECT")
    for c in curves:
        c.select_set(True)
    bpy.context.view_layer.objects.active = curves[0]
    bpy.ops.object.convert(target="MESH")
    bpy.ops.object.join()
    ob = bpy.context.view_layer.objects.active
    ob.name = name
    # 원점을 기하 중심으로, 크기 맞추기
    bpy.ops.object.origin_set(type="ORIGIN_GEOMETRY", center="BOUNDS")
    s = width / ob.dimensions.x
    ob.scale = (s, s, s)
    ob.location = (0, 0, 0)
    ob.rotation_euler = (math.radians(90), 0, rot_y)  # SVG는 XY 평면 → 세워서 정면(-Y Blender)을 바라보게
    ob.location = P(*center)
    bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
    for c in list(ob.users_collection):
        c.objects.unlink(ob)
    coll.objects.link(ob)
    return ob


rib = 0.11 + 0.08
logo_y = H1 - 2.5
import_logo("LOGO_front", 9.0, (4.0, logo_y, OD / 2 + rib), 0)
import_logo("LOGO_right", 7.0, (OW / 2 + rib, logo_y, 0), math.radians(90))
import_logo("LOGO_left", 7.0, (-OW / 2 - rib, logo_y, 0), math.radians(-90))
import_logo("LOGO_canopy", 2.0, (0, CY, zF + CD - 0.1 + 0.03), 0, depth=0.04)

# 충돌 박스 (웹에서 COL_ 이름으로 읽고 숨김)
for i, (x0, x1, z0, z1) in enumerate(COLLIDERS):
    bm = bmesh.new()
    BM["_col"] = bm
    M["_col"] = None
    add_box("_col", x1 - x0, 1.0, z1 - z0, (x0 + x1) / 2, 0.5, (z0 + z1) / 2)
    me = bpy.data.meshes.new(f"COL_{i}")
    bm.to_mesh(me)
    bm.free()
    ob = bpy.data.objects.new(f"COL_{i}", me)
    coll.objects.link(ob)

# ── 저장 / 내보내기 ──────────────────────────────
out_glb = ROOT / "assets" / "models" / "exterior.glb"
out_glb.parent.mkdir(parents=True, exist_ok=True)
bpy.ops.object.select_all(action="DESELECT")
bpy.ops.export_scene.gltf(
    filepath=str(out_glb), export_format="GLB", use_selection=False,
    export_apply=True, export_yup=True, export_cameras=False, export_lights=False,
)
print("EXPORTED", out_glb, out_glb.stat().st_size)

# ── 미리보기 렌더 (--render) ─────────────────────
if "--render" in ARGS:
    # 바닥
    bpy.ops.mesh.primitive_plane_add(size=200, location=(0, 0, 0))
    gnd = bpy.context.active_object
    gnd.data.materials.append(mat("Ground", srgb("#9a9c9e"), rough=0.9))
    # 하늘 + 해
    world = bpy.data.worlds.new("Sky")
    scene.world = world
    world.use_nodes = True
    nt = world.node_tree
    bg = nt.nodes["Background"]
    try:
        sky = nt.nodes.new("ShaderNodeTexSky")
        sky.sky_type = "MULTIPLE_SCATTERING"
        sky.sun_elevation = math.radians(38)
        sky.sun_rotation = math.radians(215)
        nt.links.new(sky.outputs["Color"], bg.inputs["Color"])
        bg.inputs["Strength"].default_value = 0.35
    except Exception as e:
        print("SKY_FALLBACK", e)
        bg.inputs["Color"].default_value = (0.62, 0.74, 0.88, 1)
    sun = bpy.data.lights.new("Sun", "SUN")
    sun.energy = 3.2
    sun.angle = math.radians(1.5)
    so = bpy.data.objects.new("Sun", sun)
    so.rotation_euler = (math.radians(52), 0, math.radians(215))
    scene.collection.objects.link(so)
    # 카메라 (사이트 시작 위치와 비슷한 시점)
    cam = bpy.data.cameras.new("Cam")
    cam.lens = 24
    co = bpy.data.objects.new("Cam", cam)
    co.location = P(16, 1.7, 40)
    scene.collection.objects.link(co)
    tgt = bpy.data.objects.new("Target", None)
    tgt.location = P(0, 6.0, 0)
    scene.collection.objects.link(tgt)
    tc = co.constraints.new("TRACK_TO")
    tc.target = tgt
    scene.camera = co
    try:
        scene.render.engine = "CYCLES"
        scene.cycles.samples = 48
        scene.cycles.use_denoising = True
        scene.cycles.device = "CPU"   # headless에서 Metal 초기화가 멈추는 경우가 있어 CPU 사용
    except Exception as e:
        print("CYCLES_FALLBACK", e)
        scene.render.engine = "BLENDER_EEVEE"
    scene.view_settings.view_transform = "AgX"
    scene.render.resolution_x, scene.render.resolution_y = 1280, 720
    out_png = ROOT / "blender" / "renders" / "exterior.png"
    out_png.parent.mkdir(parents=True, exist_ok=True)
    scene.render.filepath = str(out_png)
    bpy.ops.render.render(write_still=True)
    print("RENDERED", out_png)

bpy.ops.wm.save_as_mainfile(filepath=str(ROOT / "blender" / "exterior.blend"))
print("SAVED blend")
