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
import bpy, bmesh, math, sys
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

# ── bmesh → 오브젝트 ─────────────────────────────
coll = bpy.data.collections.new("SPAO_Exterior")
scene.collection.children.link(coll)
for key, bm in BM.items():
    if not bm.verts:
        continue
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5)
    me = bpy.data.meshes.new(f"EXT_{key}")
    bm.to_mesh(me)
    bm.free()
    me.materials.append(M[key])
    ob = bpy.data.objects.new(f"EXT_{key}", me)
    coll.objects.link(ob)
    for p in me.polygons:
        p.use_smooth = False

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
