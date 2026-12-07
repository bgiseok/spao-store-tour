# ─────────────────────────────────────────────────────────────
# 스파오 곰돌이 '우디' — 동글동글 마을 주민 비율의 3D 캐릭터 (디테일 버전)
#   실행: Blender -b --factory-startup -P blender/build_woody.py
#   결과: assets/toon/woody.glb (+ blender/woody.blend)
# 레퍼런스: 베이지 곰 인형, 둥근 귀, 밝은 주둥이, 검은 코, 남색 니트(흰 R 펠트)
# 부위별 오브젝트(관절 피벗)로 내보냄: Head / Body / ArmL / ArmR / LegL / LegR / Hat
# 정면 = Blender -Y  (glTF 로 내보내면 three.js +Z)
# 재질 이름(fur, sweater …)은 three.js 에서 텍스처·광택을 입히는 데 씀
# ─────────────────────────────────────────────────────────────
import bpy, math, os, random
from mathutils import Vector

random.seed(11)
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, 'assets', 'toon', 'woody.glb')
os.makedirs(os.path.dirname(OUT), exist_ok=True)

bpy.ops.wm.read_factory_settings(use_empty=True)
scn = bpy.context.scene

def lin(h):
    h = h.lstrip('#'); c = [int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)]
    return [x / 12.92 if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4 for x in c]

MATS = {}
def mat(name, hexcol, rough=0.9):
    if name in MATS: return MATS[name]
    m = bpy.data.materials.new(name); m.use_nodes = True
    b = m.node_tree.nodes['Principled BSDF']
    b.inputs['Base Color'].default_value = (*lin(hexcol), 1)
    b.inputs['Roughness'].default_value = rough
    MATS[name] = m
    return m

FUR = mat('fur', '#c79f70')
FUR_LIGHT = mat('furLight', '#ecd5b0')
FUR_DARK = mat('furDark', '#9a7350')
SEAM = mat('furSeam', '#a98159')
INK = mat('ink', '#1f1715', 0.25)
EYE_HI = mat('eyeHi', '#ffffff', 0.2)
BLUSH = mat('blush', '#f3a49a')
SWEATER = mat('sweater', '#1f2b52')
RIB = mat('sweaterRib', '#19223f')
FELT = mat('felt', '#f7f4ed')
PAD = mat('pad', '#b98c60')
HAT = mat('hatRed', '#d33140')
FLUFF = mat('hatFluff', '#fbfaf6')

# 털 질감: 표면을 아주 살짝 울퉁불퉁하게 (봉제 인형 실루엣)
FUZZ = bpy.data.textures.new('fuzz', 'CLOUDS'); FUZZ.noise_scale = 0.035; FUZZ.noise_depth = 2
PUFF = bpy.data.textures.new('puff', 'CLOUDS'); PUFF.noise_scale = 0.05; PUFF.noise_depth = 1

def sel(o):
    bpy.ops.object.select_all(action='DESELECT'); o.select_set(True); bpy.context.view_layer.objects.active = o

def smooth(o):
    for p in o.data.polygons: p.use_smooth = True
    return o

def setmat(o, m):
    o.data.materials.clear(); o.data.materials.append(m); return o

def apply_tf(o):
    sel(o); bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)

def apply_mods(o):
    sel(o)
    for md in list(o.modifiers): bpy.ops.object.modifier_apply(modifier=md.name)
    return o

def fuzz(o, strength=0.006, tex=None):
    md = o.modifiers.new('fuzz', 'DISPLACE'); md.texture = tex or FUZZ; md.strength = strength; md.mid_level = 0.5
    return apply_mods(o)

def ell(m, loc, r, sx=1, sy=1, sz=1, seg=48, ring=32, rot=(0, 0, 0)):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=seg, ring_count=ring, radius=r, location=loc, rotation=rot)
    o = bpy.context.object; o.scale = (sx, sy, sz); apply_tf(o)
    return smooth(setmat(o, m))

def torus(m, loc, R, r, rot=(0, 0, 0), sx=1, sy=1, sz=1, ribs=0, rib_amp=0.0, seg=64):
    bpy.ops.mesh.primitive_torus_add(major_radius=R, minor_radius=r, major_segments=seg, minor_segments=16, location=(0, 0, 0))
    o = bpy.context.object
    if ribs:  # 니트 고무단: 둘레를 따라 골이 지게
        for v in o.data.vertices:
            a = math.atan2(v.co.y, v.co.x)
            d = Vector((v.co.x, v.co.y, 0)).normalized()
            off = math.sin(a * ribs) * rib_amp
            v.co += d * off * (1 if Vector((v.co.x, v.co.y, 0)).length > R else 0.4)
    o.scale = (sx, sy, sz); o.rotation_euler = rot; o.location = loc; apply_tf(o)
    sel(o); bpy.ops.object.transform_apply(location=True, rotation=False, scale=False)
    return smooth(setmat(o, m))

def curve_tube(name, pts, radius, m):
    cu = bpy.data.curves.new(name, 'CURVE'); cu.dimensions = '3D'
    cu.bevel_depth = radius; cu.bevel_resolution = 3; cu.use_fill_caps = True
    sp = cu.splines.new('POLY'); sp.points.add(len(pts) - 1)
    for k, v in enumerate(pts): sp.points[k].co = (*v, 1)
    ob = bpy.data.objects.new(name, cu); scn.collection.objects.link(ob)
    sel(ob); bpy.ops.object.convert(target='MESH'); ob = bpy.context.object
    return smooth(setmat(ob, m))

def join(name, objs, pivot):
    bpy.ops.object.select_all(action='DESELECT')
    for o in objs: o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    if len(objs) > 1: bpy.ops.object.join()
    o = bpy.context.object; o.name = name; o.data.name = name
    scn.cursor.location = pivot
    bpy.ops.object.origin_set(type='ORIGIN_CURSOR')
    return o

def on_ell(c, r, x, z, push=0.004):
    """타원체(c, r) 앞면(-Y) 위의 점"""
    k = 1 - (x / r.x) ** 2 - ((z - c.z) / r.z) ** 2
    return Vector((x, c.y - r.y * math.sqrt(max(k, 0)) - push, z))

# ── 비율: 머리 ≈ 몸통+다리 (마을 주민풍 2등신) ──
HZ = 0.9
H_C, H_R = Vector((0, 0, HZ)), Vector((0.36 * 1.1, 0.36, 0.36 * 0.93))

# ───────── 머리 ─────────
head = fuzz(ell(FUR, H_C, 0.36, 1.1, 1.0, 0.93, seg=64, ring=40), 0.007)
MZ_C, MZ_R = Vector((0, -0.272, HZ - 0.1)), Vector((0.17 * 1.2, 0.17 * 0.66, 0.17 * 0.8))
muzzle = fuzz(ell(FUR_LIGHT, MZ_C, 0.17, 1.2, 0.66, 0.8), 0.004)
# 코: 둥근 역삼각형 느낌 (위가 넓고 아래가 좁게)
nose = ell(INK, (0, -0.385, HZ - 0.04), 0.062, 1.35, 0.78, 0.8)
for v in nose.data.vertices:  # 로컬 좌표: 아래쪽을 좁혀 둥근 역삼각형
    if v.co.z < 0: v.co.x *= 1 + v.co.z * 5
nose_hi = ell(EYE_HI, (0.02, -0.43, HZ - 0.018), 0.016, 1.5, 0.5, 0.75, seg=16, ring=10)
# 입: 코 아래 세로 바느질 + ω
stitch = curve_tube('stitch', [on_ell(MZ_C, MZ_R, 0, HZ - 0.085 - t * 0.04, push=0.0) for t in (0, 0.5, 1)], 0.0075, INK)
omega = []
for i in range(31):
    u = i / 30; x = (u * 2 - 1) * 0.058
    omega.append(on_ell(MZ_C, MZ_R, x, HZ - 0.125 - abs(math.sin(u * math.pi * 2)) * 0.022, push=0.0))
mouth = curve_tube('omega', omega, 0.0075, INK)
# 이마 가운데 봉제선 (코 위 → 정수리)
seam_pts = []
for i in range(24):
    t = i / 23; z = HZ + 0.02 + t * 0.33
    p = on_ell(H_C, H_R, 0, min(z, H_C.z + H_R.z - 0.005), push=0.002)
    seam_pts.append(p)
seam = curve_tube('seam', seam_pts, 0.005, SEAM)
# 눈: 반짝이는 단추 눈 + 하이라이트 2개
eyes = []
for s in (-1, 1):
    e_c = on_ell(H_C, H_R, s * 0.135, HZ + 0.055, push=-0.012)
    eyes.append(ell(INK, e_c, 0.048, 1.0, 0.55, 1.18))
    eyes.append(ell(EYE_HI, e_c + Vector((s * -0.012 + 0.012, -0.022, 0.022)), 0.014, 1, 0.5, 1, seg=12, ring=8))
    eyes.append(ell(EYE_HI, e_c + Vector((s * -0.012 - 0.008, -0.022, -0.016)), 0.006, 1, 0.5, 1, seg=10, ring=6))
    eyes.append(ell(BLUSH, on_ell(H_C, H_R, s * 0.25, HZ - 0.075, push=-0.006), 0.058, 1.25, 0.35, 0.72))
# 귀: 바깥 털 + 안쪽 오목한 진한 털
ears = []
for s in (-1, 1):
    ec = Vector((s * 0.285, 0.01, HZ + 0.27))
    outer = fuzz(ell(FUR, ec, 0.135, 1.0, 0.62, 1.0), 0.005)
    inner = ell(FUR_DARK, ec + Vector((0, -0.055, -0.005)), 0.088, 1.0, 0.3, 0.95)
    ears += [outer, inner]
head_o = join('Woody_Head', [head, muzzle, nose, nose_hi, stitch, mouth, seam] + eyes + ears, (0, 0, 0.6))

# ───────── 산타 모자 (보송한 털 테 + 방울) ─────────
bpy.ops.mesh.primitive_cone_add(vertices=48, radius1=0.21, radius2=0.012, depth=0.46, location=(0, 0, 0))
hc = bpy.context.object
sel(hc); bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT')
bpy.ops.object.mode_set(mode='OBJECT')
sub = hc.modifiers.new('sub', 'SUBSURF'); sub.levels = 2; sub.subdivision_type = 'SIMPLE'
apply_mods(hc)
# 끝으로 갈수록 옆으로 축 처지게 (z: -0.23 → +0.23)
for v in hc.data.vertices:
    t = (v.co.z + 0.23) / 0.46
    v.co.x += (t ** 2) * 0.2
    v.co.z -= (t ** 3) * 0.12
smooth(setmat(hc, HAT))
tip = max((v.co.copy() for v in hc.data.vertices), key=lambda p: p.x + p.z * 0.2)
brim = torus(FLUFF, (0, 0, -0.22), 0.205, 0.065, seg=64)
brim = fuzz(brim, 0.03, PUFF)
bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=4, radius=0.07, location=tip)
pom = smooth(setmat(bpy.context.object, FLUFF)); pom = fuzz(pom, 0.03, PUFF)
hat = join('Woody_Hat', [hc, brim, pom], (0, 0, -0.22))
hat.location = (-0.06, 0.04, HZ + 0.31)
hat.rotation_euler = (math.radians(-10), math.radians(-20), math.radians(25))

# ───────── 몸통: 남색 니트 + 흰 펠트 R ─────────
T_C, T_R = Vector((0, 0, 0.42)), Vector((0.245, 0.245 * 0.88, 0.245 * 1.08))
torso = ell(SWEATER, T_C, 0.245, 1.0, 0.88, 1.08)
hem = torus(RIB, (0, 0, 0.215), 0.215, 0.034, sy=0.88, ribs=40, rib_amp=0.004)
collar = torus(RIB, (0, 0, 0.66), 0.13, 0.032, sy=0.9, ribs=28, rib_amp=0.003)
bpy.ops.object.text_add(location=(0, 0, 0), rotation=(math.radians(90), 0, 0))
txt = bpy.context.object
txt.data.body = 'R'; txt.data.size = 0.21; txt.data.extrude = 0.012; txt.data.bevel_depth = 0.008; txt.data.bevel_resolution = 3
txt.data.align_x = 'CENTER'; txt.data.align_y = 'CENTER'
bpy.ops.object.convert(target='MESH'); txt = bpy.context.object; setmat(txt, FELT); smooth(txt)
apply_tf(txt)
for v in txt.data.vertices:  # 니트 곡면 위로 감싸기
    x, z = v.co.x, v.co.z + 0.43
    p = on_ell(T_C, T_R, x, z, push=0.0)
    v.co = Vector((x, p.y + v.co.y - 0.004, z))
tail = fuzz(ell(FUR, (0, 0.22, 0.26), 0.075), 0.006)
body = join('Woody_Body', [torso, hem, collar, txt, tail], (0, 0, 0.2))

# ───────── 팔: 소매 + 고무단 + 앞발(발바닥 패드) — 어깨 피벗 ─────────
def arm(s):
    rot = (0, math.radians(s * 24), 0)
    sl = ell(SWEATER, (s * 0.255, 0, 0.47), 0.088, 1, 1, 1.55, rot=rot)
    cuff = torus(RIB, (s * 0.29, 0, 0.36), 0.07, 0.02, rot=rot, ribs=16, rib_amp=0.003)
    paw = fuzz(ell(FUR, (s * 0.305, -0.005, 0.305), 0.078, 1, 1, 0.95), 0.004)
    pad = ell(PAD, (s * 0.31, -0.06, 0.295), 0.042, 1, 0.4, 0.9)
    return join('Woody_Arm' + ('L' if s < 0 else 'R'), [sl, cuff, paw, pad], (s * 0.2, 0, 0.56))
arm(-1); arm(1)

# ───────── 다리: 짧고 통통 + 발바닥 — 엉덩이 피벗 ─────────
def leg(s):
    lg = fuzz(ell(FUR, (s * 0.115, -0.01, 0.11), 0.1, 1, 1.12, 1.15), 0.004)
    sole = ell(FUR_LIGHT, (s * 0.115, -0.06, 0.035), 0.075, 1.0, 0.85, 0.35)
    pad = ell(PAD, (s * 0.115, -0.115, 0.05), 0.035, 1.0, 0.35, 0.9)
    return join('Woody_Leg' + ('L' if s < 0 else 'R'), [lg, sole, pad], (s * 0.115, 0, 0.22))
leg(-1); leg(1)

# ───────── 계층 ─────────
root = bpy.data.objects.new('Woody', None); scn.collection.objects.link(root)
for o in list(scn.objects):
    if o is root or o.name == 'Woody_Hat': continue
    o.parent = root
hat.parent = head_o
hat.matrix_parent_inverse = head_o.matrix_world.inverted()

bpy.ops.wm.save_as_mainfile(filepath=os.path.join(ROOT, 'blender', 'woody.blend'))
bpy.ops.object.select_all(action='SELECT')
bpy.ops.export_scene.gltf(filepath=OUT, export_format='GLB', export_apply=True, export_yup=True)
print('WOODY OK', OUT, sum(len(o.data.polygons) for o in scn.objects if o.type == 'MESH'), 'faces')
