# ─────────────────────────────────────────────────────────────
# 매장 대표 상품 3D 모형 — 푸퍼 3종 (마네킹 토르소에 입힌 디스플레이), 디테일 버전
#   실행: Blender -b --factory-startup -P blender/build_outfits.py
#   결과: assets/toon/outfits.glb (+ blender/outfits.blend)
#   PufferThin   : [씬라이트] 후드 푸퍼 — 촘촘한 가로 퀼팅, 등 뒤 후드 + 스트링, 지퍼 주머니, 소매 라벨
#   PufferPastel : 파스텔 푸퍼 — 두툼한 V자 퀼팅, 퍼넬 칼라 + 턱 가리개, 광택, 니트 소매, 밑단 조임끈
#   PufferBasic  : 베이직 푸퍼 — 중간 퀼팅, 스탠드 칼라, 똑딱이 덧단, 뚜껑 주머니, 가슴 로고 패치
# 재질 이름 (three.js 에서 색 입힘):
#   shell 겉감 · stitch 박음선 · tape 지퍼 천 · zip 지퍼 금속 · cuff 니트 시보리 · lining 안감
#   cord 스트링 · toggle 스토퍼 · patch 로고 패치 · logo 로고 글자 · form/pole/base/brass 마네킹
# Blender: Z 위, 정면 -Y  →  glTF(+Y 위, +Z 정면)
# ─────────────────────────────────────────────────────────────
import bpy, bmesh, math, os
from mathutils import Vector

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, 'assets', 'toon', 'outfits.glb')
bpy.ops.wm.read_factory_settings(use_empty=True)
scn = bpy.context.scene

def lin(h):
    h = h.lstrip('#'); c = [int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)]
    return [x / 12.92 if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4 for x in c]
MATS = {}
def mat(name, hexcol, rough=0.8, metal=0.0):
    if name in MATS: return MATS[name]
    m = bpy.data.materials.new(name); m.use_nodes = True
    b = m.node_tree.nodes['Principled BSDF']
    b.inputs['Base Color'].default_value = (*lin(hexcol), 1); b.inputs['Roughness'].default_value = rough
    b.inputs['Metallic'].default_value = metal
    MATS[name] = m; return m
SHELL = mat('shell', '#ffffff'); STITCH = mat('stitch', '#c8c8c8', 0.9); TAPE = mat('tape', '#9a9a9a', 0.9)
ZIP = mat('zip', '#d9dde3', 0.35, 0.8); CUFF = mat('cuff', '#e4e4e4', 0.95); LINING = mat('lining', '#f2f2f2', 0.6)
CORD = mat('cord', '#f4f4f4', 0.9); TOGGLE = mat('toggle', '#2a2a2a', 0.5); PATCH = mat('patch', '#f7f7f7', 0.7)
LOGO = mat('logo', '#da0e2b', 0.6); FORM = mat('form', '#f3e6d4', 0.9); POLE = mat('pole', '#6e4a30', 0.6)
BASE = mat('base', '#c98d58', 0.8); BRASS = mat('brass', '#d4b06a', 0.35, 0.9)

WRINKLE = bpy.data.textures.new('wrinkle', 'CLOUDS'); WRINKLE.noise_scale = 0.045; WRINKLE.noise_depth = 2

def sel(o):
    bpy.ops.object.select_all(action='DESELECT'); o.select_set(True); bpy.context.view_layer.objects.active = o
def smooth(o):
    for p in o.data.polygons: p.use_smooth = True
    return o
def setmat(o, m): o.data.materials.clear(); o.data.materials.append(m); return o
def apply_all(o):
    sel(o); bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    for md in list(o.modifiers): bpy.ops.object.modifier_apply(modifier=md.name)
    return o
def bevel(o, w, seg=2):
    md = o.modifiers.new('b', 'BEVEL'); md.width = w; md.segments = seg; md.limit_method = 'ANGLE'; return o
def sub(o, lv=1):
    md = o.modifiers.new('s', 'SUBSURF'); md.levels = lv; md.render_levels = lv; return o
def wrinkle(o, s=0.004):
    md = o.modifiers.new('w', 'DISPLACE'); md.texture = WRINKLE; md.strength = s; md.mid_level = 0.5; return o
def orient(o, n):
    """오브젝트 로컬 Z 를 n 방향으로 (로컬 Y 는 위쪽)"""
    o.rotation_euler = n.to_track_quat('Z', 'Y').to_euler()

def mesh_obj(name, verts, faces, m):
    me = bpy.data.meshes.new(name); me.from_pydata([tuple(v) for v in verts], [], faces); me.update()
    o = bpy.data.objects.new(name, me); scn.collection.objects.link(o)
    return smooth(setmat(o, m))

def loft(name, rings, m, cap0=True, cap1=True):
    M = len(rings[0]); V = [v for r in rings for v in r]; F = []
    for i in range(len(rings) - 1):
        for j in range(M):
            a, b = i * M + j, i * M + (j + 1) % M
            F.append((a, b, b + M, a + M))
    if cap0:
        c = len(V); V.append(sum(rings[0], Vector()) / M)
        for j in range(M): F.append((c, (j + 1) % M, j))
    if cap1:
        c = len(V); V.append(sum(rings[-1], Vector()) / M); o = (len(rings) - 1) * M
        for j in range(M): F.append((c, o + j, o + (j + 1) % M))
    return mesh_obj(name, V, F, m)

def tube(name, pts, r, m, res=1, closed=False):
    cd = bpy.data.curves.new(name, 'CURVE'); cd.dimensions = '3D'; cd.bevel_depth = r; cd.bevel_resolution = res
    cd.use_fill_caps = True
    sp = cd.splines.new('POLY'); sp.points.add(len(pts) - 1); sp.use_cyclic_u = closed
    for p, c in zip(sp.points, pts): p.co = (*c, 1)
    o = bpy.data.objects.new(name, cd); scn.collection.objects.link(o); setmat(o, m)
    sel(o); bpy.ops.object.convert(target='MESH'); return smooth(bpy.context.object)

class Boxes:
    """작은 상자(지퍼 이빨 등)를 한 메시에 모아 만들기"""
    def __init__(self): self.V, self.F = [], []
    def add(self, c, ax, ay, az):
        b = len(self.V)
        for sx in (-1, 1):
            for sy in (-1, 1):
                for sz in (-1, 1): self.V.append(c + ax * sx + ay * sy + az * sz)
        for f in ((0, 1, 3, 2), (4, 6, 7, 5), (0, 4, 5, 1), (2, 3, 7, 6), (0, 2, 6, 4), (1, 5, 7, 3)):
            self.F.append(tuple(b + i for i in f))
    def build(self, name, m): return mesh_obj(name, self.V, self.F, m)

def ease(a, b, f):
    f = max(0, min(1, f)); f = f * f * (3 - 2 * f); return a + (b - a) * f

def text(s, pos, n, size):
    bpy.ops.object.text_add(location=(0, 0, 0))
    t = bpy.context.object; t.data.body = s; t.data.size = size; t.data.extrude = 0.0012
    t.data.align_x = 'CENTER'; t.data.align_y = 'CENTER'
    sel(t); bpy.ops.object.convert(target='MESH'); t = bpy.context.object
    t.location = pos; orient(t, n)
    return setmat(t, LOGO)

def small_box(pos, n, sx, sy, sz, m, bev):
    bpy.ops.mesh.primitive_cube_add(size=1, location=pos)
    o = bpy.context.object; o.scale = (sx, sy, sz); orient(o, n); bevel(o, bev, 2)
    return smooth(setmat(o, m))

# ═════════════════════════════════ 재킷 ═════════════════════════════════
def jacket(cfg):
    P = []
    h0, h1, ch, puff, k = cfg['h0'], cfg['h1'], cfg['ch'], cfg['puff'], cfg['chunk']
    chev = cfg.get('chevron', 0.0)
    SH = 0.13 * k                 # 어깨선 → 목둘레 높이
    ztop = h1 + SH
    neck = 0.105 * k
    EXP = 2.3                     # 단면 슈퍼타원 지수 (원통보다 살짝 각진 몸통)

    def half(z):
        u = (z - h0) / (h1 - h0)
        if cfg.get('boxy'):
            rx = ease(0.285, 0.3, u); ry = ease(0.19, 0.2, u)
        else:
            rx = ease(0.27, 0.252, u / 0.35) if u < 0.35 else ease(0.252, 0.292, (u - 0.35) / 0.55)
            ry = ease(0.185, 0.172, u / 0.35) if u < 0.35 else ease(0.172, 0.198, (u - 0.35) / 0.55)
        return rx * k, ry * k
    rx1, ry1 = half(h1)

    def quilt(t, sharp=0.42):
        f = (t / ch + cfg.get('phase', 0.0)) % 1.0
        return 1.0 + puff * (math.sin(math.pi * f) ** sharp) - puff * 0.55

    def base(z, a):
        if z <= h1:
            rx, ry = half(z); yo = 0.0
        else:
            f = math.asin(min(1.0, (z - h1) / SH)) / (math.pi / 2)
            rx = ease(rx1, neck, f); ry = ease(ry1, neck * 0.95, f); yo = 0.018 * f
        c, s = math.cos(a), math.sin(a)
        px = math.copysign(abs(c) ** (2 / EXP), c) * rx
        py = math.copysign(abs(s) ** (2 / EXP), s) * ry * (1.05 if s > 0 else 1.0)
        n = Vector((px / rx ** 2, py / ry ** 2, 0)).normalized()
        return Vector((px, py + yo, z)), n, rx

    def surf(z, a, off=0.0):
        """몸판 표면 점과 바깥 방향 (퀼팅 포함)"""
        p, n, rx = base(z, a)
        if z <= h1: q = quilt(z - h0 + chev * abs(math.cos(a)) * rx)
        else:
            f = math.asin(min(1.0, (z - h1) / SH)) / (math.pi / 2)
            q = 1.0 + puff * 0.25 * math.sin(f * math.pi)
        return Vector((p.x * q, p.y * q, z)) + n * off, n

    M = 64
    ANG = [-math.pi / 2 + 2 * math.pi * j / M for j in range(M)]  # j=0 이 정면 가운데
    # ── 몸판 ──
    rings = []
    steps = int((h1 - h0) / ch * cfg.get('rpc', 12))
    ZS = [h0 + (h1 - h0) * i / steps for i in range(steps + 1)]
    for i in range(steps + 1):
        z = h0 + (h1 - h0) * i / steps
        rings.append([surf(z, a)[0] for a in ANG])
    for i in range(1, 11):
        z = h1 + SH * math.sin(i / 10 * math.pi / 2)
        rings.append([surf(z, a)[0] for a in ANG])
    body = loft('body', rings, SHELL, cap0=False, cap1=True)
    wrinkle(body, 0.0035 * k)
    P.append(body)
    # 박음선 (몸판 가로, V자면 옆으로 내려감)
    for kk in range(1, int((h1 - h0) / ch) + 2):
        runs, cur = [], []
        for a in ANG[2:-1]:  # 앞 지퍼 자리는 비움
            z = h0 + (kk - cfg.get('phase', 0.0)) * ch
            for _ in range(3): z = h0 + (kk - cfg.get('phase', 0.0)) * ch - chev * abs(math.cos(a)) * base(z, a)[2]
            if h0 + 0.03 < z < h1 - 0.005: cur.append(surf(z, a, 0.0028)[0])
            elif cur: runs.append(cur); cur = []
        if cur: runs.append(cur)
        for r in runs:
            if len(r) >= 3: P.append(tube('seam', r, 0.0028, STITCH, res=0))
    if cfg.get('raglan'):
        for s in (-1, 1):
            for base_a, sg in ((-math.pi / 2, s), (math.pi / 2, -s)):  # 앞, 뒤
                pts = []
                for i in range(24):
                    f = i / 23
                    z = ztop - 0.02 - (ztop - 0.02 - (h1 - 0.17)) * f
                    pts.append(surf(z, base_a + sg * (0.36 + 1.0 * f ** 0.85), 0.003)[0])
                P.append(tube('raglan', pts, 0.0028, STITCH, res=0))
    # 안감: 밑단 안쪽으로 살짝 보이게
    lr = []; qmin = (1 - 0.55 * puff) * 0.95
    for i in range(4):
        f = i / 3; z = h0 + 0.004 + 0.12 * f
        lr.append([Vector((p.x * qmin, p.y * qmin, z)) for p in (base(z, a)[0] for a in ANG)])
    P.append(loft('lining', lr, LINING, cap0=False, cap1=True))

    # ── 밑단 ──
    hem = [surf(h0 + 0.012, a, 0.004)[0] for a in ANG]
    if cfg.get('hem') == 'binding':
        P.append(tube('hem', hem, 0.016 * k, SHELL, res=2, closed=True))
        P.append(tube('hemSt', [surf(h0 + 0.034, a, 0.0015)[0] for a in ANG], 0.0022, STITCH, res=0, closed=True))
    else:
        P.append(tube('hem', hem, 0.024 * k, SHELL, res=3, closed=True))
    if cfg.get('hemCord'):
        # 밑단 조임끈: 양옆 아일렛에서 나온 끈 + 스토퍼
        for s in (-1, 1):
            a = -math.pi / 2 + s * 0.75
            p, n = surf(h0 + 0.02, a, 0.02)
            pts = [p, p + n * 0.012 + Vector((0, 0, -0.03)), p + n * 0.02 + Vector((s * 0.008, 0, -0.08)), p + n * 0.022 + Vector((s * 0.01, 0, -0.12))]
            P.append(tube('cord', pts, 0.0045, CORD, res=1))
            bpy.ops.mesh.primitive_cylinder_add(vertices=14, radius=0.013, depth=0.032, location=pts[2])
            st = bpy.context.object; bevel(st, 0.006, 2); P.append(smooth(setmat(st, TOGGLE)))
            bpy.ops.mesh.primitive_cylinder_add(vertices=10, radius=0.0065, depth=0.022, location=pts[3] + Vector((0, 0, -0.008)))
            P.append(smooth(setmat(bpy.context.object, TOGGLE)))
            bpy.ops.mesh.primitive_torus_add(major_radius=0.008, minor_radius=0.0025, major_segments=14, minor_segments=6, location=p)
            ey = bpy.context.object; orient(ey, n); P.append(smooth(setmat(ey, ZIP)))

    # ── 소매: 어깨 → 팔꿈치(살짝 굽음) → 손목, 퀼팅 + 박음선 + 손목 마감 ──
    for s in (-1, 1):
        dr = cfg.get('drop', 0.0)
        A = Vector((s * (rx1 - 0.03 * k + dr), 0.0, h1 - 0.05 - dr * 0.9))
        W = Vector((s * (rx1 + 0.04 * k + dr * 0.6), -0.035, h0 - cfg.get('sleeveDown', 0.03) * k))
        E = Vector((s * (rx1 + 0.05 * k + dr * 0.8), 0.012, (A.z + W.z) / 2))
        C = 2 * E - (A + W) / 2
        def bez(t): return A * (1 - t) ** 2 + C * 2 * t * (1 - t) + W * t * t
        def tan(t): return ((C - A) * 2 * (1 - t) + (W - C) * 2 * t).normalized()
        n = 90; ts = [i / n for i in range(n + 1)]
        L = [0.0]
        for i in range(1, n + 1): L.append(L[-1] + (bez(ts[i]) - bez(ts[i - 1])).length)
        Ltot = L[-1]
        ref = Vector((0, -1, 0))
        frames = []
        for t in ts:
            T = tan(t); side = ref.cross(T).normalized(); up = T.cross(side).normalized(); frames.append((T, side, up))
        R0, R1 = 0.102 * k * cfg.get('sleeveW', 1.0), 0.078 * k * cfg.get('sleeveW', 1.0) * cfg.get('cuffW', 1.0)
        def srad(i, th):
            t = ts[i]
            f = (L[i] / (ch * 0.92)) % 1.0
            q = 1.0 + puff * 0.95 * (math.sin(math.pi * f) ** 0.42) - puff * 0.52
            r = (R0 + (R1 - R0) * t) * q
            el = math.exp(-((t - 0.52) / 0.07) ** 2)  # 팔꿈치 안쪽 주름
            r *= 1 + 0.05 * el * max(0.0, math.cos(th - math.pi / 2)) * math.sin(th * 5) ** 2
            return r
        def ring_at(i, off=0.0, cnt=40):
            c = bez(ts[i]); T, side, up = frames[i]
            return [c + (side * math.cos(th) + up * math.sin(th)) * (srad(i, th) + off) for th in (2 * math.pi * j / cnt for j in range(cnt))]
        sl = loft('sleeve', [ring_at(i) for i in range(n + 1)], SHELL, cap0=True, cap1=False)
        wrinkle(sl, 0.003 * k)
        P.append(sl)
        kk = 1
        while kk * ch * 0.92 < Ltot - 0.02:
            target = kk * ch * 0.92; i = min(range(len(L)), key=lambda q: abs(L[q] - target))
            P.append(tube('sseam', ring_at(i, 0.0015, 32), 0.0026, STITCH, res=0, closed=True)); kk += 1
        # 어깨 볼륨 + 진동 박음선
        bpy.ops.mesh.primitive_uv_sphere_add(segments=32, ring_count=16, radius=R0 * 1.02, location=A + Vector((-s * 0.02, 0, 0.0)))
        sh = bpy.context.object; sh.scale = (1.15, 0.98, 0.8); wrinkle(sh, 0.003); P.append(smooth(setmat(sh, SHELL)))
        # 손목 마감
        T, side, up = frames[-1]
        rw = srad(n, 0)
        if cfg.get('cuff') == 'rib':
            RR = []
            for i2 in range(7):
                f = i2 / 6; c = W + T * (-0.01 + 0.06 * f)
                rr = rw * (0.86 - 0.08 * f)
                RR.append([c + (side * math.cos(th) + up * math.sin(th)) * rr * (1 + 0.045 * math.cos(th * 28)) for th in (2 * math.pi * j / 112 for j in range(112))])
            P.append(loft('cuff', RR, CUFF, cap0=False, cap1=False))
            endc, endr = W + T * 0.05, rw * 0.76
        elif cfg.get('cuff') == 'plain':
            P.append(tube('bind', [W + T * 0.002 + (side * math.cos(th) + up * math.sin(th)) * (rw * 0.97) for th in (2 * math.pi * j / 40 for j in range(40))], 0.008 * k, SHELL, res=2, closed=True))
            RR = []
            for i2 in range(4):
                f = i2 / 3; c = W + T * (-0.03 + 0.025 * f)
                RR.append([c + (side * math.cos(th) + up * math.sin(th)) * rw * 0.62 * (1 + 0.04 * math.cos(th * 24)) for th in (2 * math.pi * j / 96 for j in range(96))])
            P.append(loft('cuff', RR, CUFF, cap0=False, cap1=False))
            endc, endr = W - T * 0.0, rw * 0.6
        else:
            P.append(tube('bind', [W + T * 0.004 + (side * math.cos(th) + up * math.sin(th)) * (rw * 0.93) for th in (2 * math.pi * j / 40 for j in range(40))], 0.014 * k, SHELL, res=2, closed=True))
            endc, endr = W + T * 0.006, rw * 0.8
        bpy.ops.mesh.primitive_circle_add(vertices=24, radius=endr, fill_type='NGON', location=endc - T * 0.012)
        dk = bpy.context.object; orient(dk, T); P.append(smooth(setmat(dk, LINING)))
        # 소매 라벨 (왼팔 위쪽 바깥)
        if cfg.get('sleeveLabel') and s == 1:
            i = 22; c = bez(ts[i]); T2, side2, up2 = frames[i]
            th = 0.35
            nrm = (side2 * math.cos(th) + up2 * math.sin(th)).normalized()
            if nrm.x < 0: nrm = -nrm
            pos = c + nrm * (srad(i, th) + 0.004)
            P.append(small_box(pos, nrm, 0.05, 0.028, 0.004, PATCH, 0.003))
            P.append(text('SPAO', pos + nrm * 0.0045, nrm, 0.022))

    # ── 칼라 ──
    cz0 = ztop - 0.025
    CH = cfg.get('collar', 0.05)
    def crad(f): return neck * (1.05 + 0.1 * f) * (1 + puff * 0.4 * math.sin(f * math.pi))
    crings = []
    for i in range(10):
        f = i / 9; z = cz0 + CH * f; r = crad(f)
        crings.append([Vector((math.cos(a) * r, math.sin(a) * r * 0.95 + 0.018, z)) for a in ANG])
    inner = [[Vector((v.x * 0.85, (v.y - 0.018) * 0.85 + 0.018, v.z)) for v in r] for r in reversed(crings)]
    col = loft('collar', crings, SHELL, cap0=False, cap1=False); wrinkle(col, 0.002); P.append(col)
    P.append(loft('collarIn', inner, LINING, cap0=False, cap1=False))
    P.append(tube('collarEdge', [Vector((v.x * 0.925, (v.y - 0.018) * 0.925 + 0.018, v.z)) for v in crings[-1]], 0.009 * k + 0.004, SHELL, res=2, closed=True))
    if CH > 0.1:
        P.append(tube('cseam', [v + Vector((v.x, v.y - 0.018, 0)).normalized() * 0.0015 for v in crings[4][2:-1]], 0.0026, STITCH, res=0))
    def collar_front(z):
        f = max(0.0, min(1.0, (z - cz0) / CH))
        return Vector((0, -crad(f) * 0.95 + 0.018, z))

    # ── 후드 (씬라이트): 목을 감싸며 서 있는 후드 — 앞이 열린 둥근 껍데기 + 테두리 바인딩 + 가운데 박음선 ──
    if cfg.get('hood'):
        _top = h1 + 0.13 * k + cfg.get('collar', 0.05) - 0.06
        hc = Vector(head_center(_top)) + Vector((0, 0.035, -0.04)); hr = 0.165
        bpy.ops.mesh.primitive_uv_sphere_add(segments=48, ring_count=24, radius=hr, location=hc)
        hd = bpy.context.object; hd.scale = (1.0, 1.06, 1.28)
        apply_all(hd)
        bm = bmesh.new(); bm.from_mesh(hd.data)
        # 얼굴 쪽 열림: 앞으로 기울어진 평면으로 잘라냄 / 아래는 칼라에 붙도록 잘라냄
        nrm = Vector((0, -1, 0.3)).normalized()
        bmesh.ops.bisect_plane(bm, geom=bm.verts[:] + bm.edges[:] + bm.faces[:], plane_co=hc + Vector((0, -0.03, 0)), plane_no=nrm, clear_outer=True)
        bmesh.ops.bisect_plane(bm, geom=bm.verts[:] + bm.edges[:] + bm.faces[:], plane_co=(0, 0, ztop + 0.005), plane_no=(0, 0, -1), clear_outer=True)
        bm.verts.ensure_lookup_table()
        rim = [v.co.copy() for v in bm.verts if v.is_boundary and v.co.z > ztop + 0.0]
        bm.to_mesh(hd.data); bm.free()
        md = hd.modifiers.new('so', 'SOLIDIFY'); md.thickness = 0.03; md.offset = 1
        wrinkle(hd, 0.0025); P.append(smooth(setmat(hd, SHELL)))
        # 얼굴 테두리: 앞쪽 경계를 각도순으로 이어 바인딩
        rc = sum(rim, Vector()) / max(1, len(rim))
        rim.sort(key=lambda v: math.atan2(v.z - rc.z, v.x - rc.x))
        if len(rim) > 6:
            P.append(tube('hoodRim', rim, 0.011 * k, SHELL, res=2, closed=True))
        # 가운데 박음선 (정수리 → 뒤통수) + 옆 패널 박음선
        for dx in (0.0, -0.06, 0.06):
            cl = []
            for i in range(30):
                th = math.radians(-70 + 200 * i / 29)
                y = hc.y + 1.06 * hr * math.cos(th); z = hc.z + 1.28 * hr * math.sin(th)
                xr = math.sqrt(max(0.0, 1 - ((y - hc.y) / (1.12 * hr)) ** 2 - ((z - hc.z) / (1.32 * hr)) ** 2)) * 0.98 * hr if dx else 0
                v = Vector((dx, y, z)) if not dx else Vector((dx, hc.y + (y - hc.y) * math.sqrt(max(0, 1 - (dx / (0.98 * hr)) ** 2)), hc.z + (z - hc.z) * math.sqrt(max(0, 1 - (dx / (0.98 * hr)) ** 2))))
                v = hc + (v - hc) * 1.012
                if (v - hc).dot(nrm) < -0.03 and v.z > ztop: cl.append(v)
            if len(cl) > 2 and not dx: P.append(tube('hoodSeam', cl, 0.0026, STITCH, res=0))
        # 후드 퀼팅 (앞뒤로 도는 가로 박음선)
        for zl in [hc.z - 0.1 + 0.055 * i for i in range(6)]:
            u = (zl - hc.z) / (1.28 * hr)
            if abs(u) >= 0.97 or zl < ztop + 0.03: continue
            rr = math.sqrt(1 - u * u)
            run, runs = [], []
            for i in range(73):
                t = 2 * math.pi * i / 72
                v = Vector((math.cos(t) * hr * rr, math.sin(t) * 1.06 * hr * rr, 0)) * 1.06 + Vector((hc.x, hc.y, zl))
                if (v - hc).dot(nrm) < -0.045: run.append(v)
                elif run: runs.append(run); run = []
            if run: runs.append(run)
            for r_ in runs:
                if len(r_) > 3: P.append(tube('hoodQ', r_, 0.0024, STITCH, res=0))

    # ── 앞 여밈 ──
    zip_top = cz0 + CH - 0.012
    path = []
    N = 140
    # 몸판은 몸 메시의 고리 높이 그대로 따라감 (퀼팅 골에 묻히지 않게)
    for z in ZS:
        if z >= h0 + 0.02: path.append(surf(z, -math.pi / 2, 0.0))
    for i in range(1, 11):
        z = h1 + SH * math.sin(i / 10 * math.pi / 2)
        if z <= ztop - 0.03: path.append(surf(z, -math.pi / 2, 0.0))
    for i in range(N // 4 + 1):
        z = ztop - 0.03 + (zip_top - ztop + 0.03) * i / (N // 4)
        path.append((collar_front(z), Vector((0, -1, 0))))
    if cfg.get('placket'):
        # 똑딱이 덧단: 가운데 위로 두툼한 띠 + 박음선 + 스냅 단추
        lw = cfg.get('placketW', 0.032)
        V, F = [], []
        for p, nn in path:
            for sx in (-1, -0.6, 0.6, 1):
                V.append(p + Vector((lw * sx, 0, 0)) + nn * (0.009 if abs(sx) < 1 else 0.004))
        for i in range(len(path) - 1):
            for j in range(3):
                a = i * 4 + j; F.append((a, a + 4, a + 5, a + 1))
        pl = mesh_obj('placket', V, F, SHELL); md = pl.modifiers.new('so', 'SOLIDIFY'); md.thickness = 0.006
        P.append(pl)
        for sx in (-1, 1):
            P.append(tube('pst', [p + Vector((sx * (lw - 0.007), 0, 0)) + nn * 0.008 for p, nn in path[2:-2]], 0.0022, STITCH, res=0))
        zz = h0 + 0.09
        while cfg.get('snaps') and zz < zip_top - 0.04:
            p, nn = min(path, key=lambda q: abs(q[0].z - zz))
            bpy.ops.mesh.primitive_cylinder_add(vertices=20, radius=0.012, depth=0.006, location=p + nn * 0.02)
            sn = bpy.context.object; orient(sn, nn); bevel(sn, 0.0025, 2); P.append(smooth(setmat(sn, BRASS)))
            bpy.ops.mesh.primitive_torus_add(major_radius=0.006, minor_radius=0.0018, major_segments=14, minor_segments=6, location=p + nn * 0.0235)
            tr = bpy.context.object; orient(tr, nn); P.append(smooth(setmat(tr, BRASS)))
            zz += 0.115
    else:
        # 지퍼 천 (양쪽 띠)
        V, F = [], []
        for p, nn in path:
            for sx in (-0.012, -0.002, 0.002, 0.012): V.append(p + Vector((sx, 0, 0)) + nn * 0.004)
        for i in range(len(path) - 1):
            for j in (0, 2):
                a = i * 4 + j; F.append((a, a + 4, a + 5, a + 1))
        tp = mesh_obj('tape', V, F, TAPE); md = tp.modifiers.new('so', 'SOLIDIFY'); md.thickness = 0.003
        P.append(tp)
        # 이빨: 번갈아 맞물림
        bx = Boxes(); step = 0.0085; acc = 0; tog = 1
        for i in range(1, len(path)):
            p, nn = path[i]; acc += (path[i][0] - path[i - 1][0]).length
            if acc < step: continue
            acc = 0; tog *= -1
            T = (path[i][0] - path[i - 1][0]).normalized()
            bx.add(p + Vector((0.0028 * tog, 0, 0)) + nn * 0.0072, Vector((0.0042, 0, 0)), T * 0.0021, nn * 0.0022)
        P.append(bx.build('teeth', ZIP))
        # 손잡이: 슬라이더 + 탭 (+ 파스텔은 끈 고리)
        sp_, sn_ = path[-5]
        P.append(small_box(sp_ + sn_ * 0.011, sn_, 0.017, 0.024, 0.009, ZIP, 0.003))
        big = cfg.get('bigPull'); tl = 0.05 if big else 0.034
        P.append(small_box(sp_ + sn_ * 0.017 + Vector((0, 0, -tl / 2 - 0.004)), sn_, 0.018 if big else 0.013, tl, 0.004, ZIP, 0.004))
        if big:
            lp = [sp_ + sn_ * 0.019 + Vector((0.012 * math.sin(t), 0, -tl - 0.004 - 0.016 * (1 - math.cos(t)))) for t in (math.pi * 2 * i / 16 for i in range(17))]
            P.append(tube('pullLoop', lp, 0.0035, CORD, res=1))
        if cfg.get('chinGuard'):
            p = collar_front(cz0 + CH - 0.035)
            bpy.ops.mesh.primitive_uv_sphere_add(segments=24, ring_count=12, radius=0.032, location=p + Vector((0, -0.008, 0)))
            cg = bpy.context.object; cg.scale = (1.0, 0.32, 0.95); P.append(smooth(setmat(cg, SHELL)))

    # ── 주머니 ──
    pk = cfg.get('pockets')
    zp = h0 + (h1 - h0) * 0.26
    if pk == 'zip':
        for s in (-1, 1):
            pts = [surf(zp - 0.05 + 0.13 * f, -math.pi / 2 + s * (0.62 + 0.18 * f), 0.003)[0] for f in (i / 11 for i in range(12))]
            P.append(tube('pzip', pts, 0.0042, TAPE, res=1))
            p, nn = surf(zp + 0.07, -math.pi / 2 + s * 0.79, 0.009)
            P.append(small_box(p + Vector((0, 0, -0.012)), nn, 0.01, 0.026, 0.004, ZIP, 0.003))
    elif pk == 'welt':
        for s in (-1, 1):
            za, zb = h0 + (h1 - h0) * cfg.get('pocketLo', 0.12), h0 + (h1 - h0) * cfg.get('pocketHi', 0.42)
            aa, ab = -math.pi / 2 + s * cfg.get('pocketA', 0.95), -math.pi / 2 + s * (cfg.get('pocketA', 0.95) - cfg.get('pocketSlant', 0.12))
            line = [surf(za + (zb - za) * f, aa + (ab - aa) * f, 0.0)[0] for f in (i / 16 for i in range(17))]
            nl = [surf(za + (zb - za) * f, aa + (ab - aa) * f, 0.0)[1] for f in (i / 16 for i in range(17))]
            # 입술(앞으로 도톰한 띠)
            V, F = [], []
            for p, nn in zip(line, nl):
                T = Vector((-nn.y, nn.x, 0)).normalized() * s
                for w, h in ((-0.011, 0.002), (-0.004, 0.007), (0.004, 0.007), (0.011, 0.002)):
                    V.append(p + T * w + nn * h)
            for i in range(len(line) - 1):
                for j in range(3):
                    q = i * 4 + j; F.append((q, q + 1, q + 5, q + 4) if s > 0 else (q, q + 4, q + 5, q + 1))
            P.append(mesh_obj('welt', V, F, SHELL))
            P.append(tube('weltGap', [p + nn * 0.006 + Vector((-nn.y, nn.x, 0)).normalized() * s * 0.013 for p, nn in zip(line, nl)], 0.0018, TAPE, res=0))
            for e in (0, -1):
                P.append(tube('bar', [line[e] + nl[e] * 0.008 + Vector((-nl[e].y, nl[e].x, 0)).normalized() * s * w for w in (-0.016, 0.018)], 0.0025, STITCH, res=0))
    elif pk == 'flap':
        for s in (-1, 1):
            a0, a1 = -math.pi / 2 + s * 0.45, -math.pi / 2 + s * 1.0
            z0, z1 = zp - 0.01, zp + 0.065
            nu, nv = 14, 6
            V, F = [], []
            for iv in range(nv + 1):
                for iu in range(nu + 1):
                    a = a0 + (a1 - a0) * iu / nu; z = z0 + (z1 - z0) * iv / nv
                    edge = min(iu, nu - iu, iv) / 2
                    V.append(surf(z, a, 0.007 + 0.006 * min(1, edge))[0])
            for iv in range(nv):
                for iu in range(nu):
                    a = iv * (nu + 1) + iu
                    F.append((a, a + 1, a + nu + 2, a + nu + 1) if s < 0 else (a, a + nu + 1, a + nu + 2, a + 1))
            fl = mesh_obj('flap', V, F, SHELL); md = fl.modifiers.new('so', 'SOLIDIFY'); md.thickness = 0.008; sub(fl, 1)
            P.append(fl)
            P.append(tube('fst', [surf(z0 + 0.012, a0 + (a1 - a0) * f, 0.016)[0] for f in (i / 12 for i in range(13))], 0.002, STITCH, res=0))
            p, nn = surf(z0 + 0.024, (a0 + a1) / 2, 0.021)
            bpy.ops.mesh.primitive_cylinder_add(vertices=18, radius=0.01, depth=0.005, location=p)
            sn = bpy.context.object; orient(sn, nn); bevel(sn, 0.002, 2); P.append(smooth(setmat(sn, BRASS)))

    # ── 가슴 로고 패치 (베이직) ──
    if cfg.get('chestLogo'):
        p, nn = surf(h1 - 0.12, -math.pi / 2 + 0.5, 0.006)
        P.append(small_box(p, nn, 0.075, 0.032, 0.005, PATCH, 0.008))
        P.append(text('SPAO', p + nn * 0.0035, nn, 0.028))
    return P

def head_center(top):
    return (0.0, 0.01, top + 0.2)

def stand(h0, top, k):
    P = []
    bpy.ops.mesh.primitive_cylinder_add(vertices=48, radius=0.42, depth=0.12, location=(0, 0, 0.06))
    b = bpy.context.object; bevel(b, 0.035, 3); P.append(smooth(setmat(b, BASE)))
    bpy.ops.mesh.primitive_torus_add(major_radius=0.41, minor_radius=0.012, major_segments=48, minor_segments=8, location=(0, 0, 0.11))
    P.append(smooth(setmat(bpy.context.object, BRASS)))
    bpy.ops.mesh.primitive_cylinder_add(vertices=24, radius=0.06, depth=0.05, location=(0, 0, 0.145))
    c = bpy.context.object; bevel(c, 0.012, 2); P.append(smooth(setmat(c, BRASS)))
    bpy.ops.mesh.primitive_cylinder_add(vertices=16, radius=0.03, depth=h0, location=(0, 0, h0 / 2 + 0.1))
    P.append(smooth(setmat(bpy.context.object, POLE)))
    bpy.ops.mesh.primitive_cylinder_add(vertices=32, radius=0.072 * k, depth=0.16, location=(0, 0.015, top + 0.04))
    nk = bpy.context.object; bevel(nk, 0.025, 3); P.append(smooth(setmat(nk, FORM)))
    hx, hy, hz = head_center(top)
    bpy.ops.mesh.primitive_uv_sphere_add(segments=40, ring_count=24, radius=0.1, location=(hx, hy, hz))
    hd = bpy.context.object; hd.scale = (0.82, 0.9, 1.12); P.append(smooth(setmat(hd, FORM)))
    return P

def asset(name, parts):
    for p in parts: apply_all(p)
    bpy.ops.object.select_all(action='DESELECT')
    for p in parts: p.select_set(True)
    bpy.context.view_layer.objects.active = parts[0]
    bpy.ops.object.join()
    o = bpy.context.object; o.name = name + '_mesh'; o.data.name = name
    sel(o); bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.uv.cube_project(cube_size=0.35); bpy.ops.object.mode_set(mode='OBJECT')  # 원단 무늬(멜란지)용 UV
    scn.cursor.location = (0, 0, 0); bpy.ops.object.origin_set(type='ORIGIN_CURSOR')
    root = bpy.data.objects.new(name, None); scn.collection.objects.link(root); o.parent = root
    return root

CFG = {
    # [씬라이트] 후드 재킷: 엉덩이 기장, 촘촘한 가로 퀼팅(약 12칸), 서 있는 후드, 같은 색 지퍼, 얇은 고무 바인딩
    'PufferThin':   dict(h0=0.8, h1=1.42, ch=0.052, puff=0.055, chunk=1.0, hood=True, collar=0.06, pockets='welt', pocketA=1.05, pocketSlant=0.05, pocketLo=0.1, pocketHi=0.36,
                         hem='binding', cuff='binding', rpc=12),
    # 파스텔 푸퍼: 크롭·박시, 래글런 소매, 높은 스탠드 칼라, 가린 덧단, 넓은 퀼팅, 사선 웰트 주머니, 새틴 광택
    'PufferPastel': dict(h0=0.98, h1=1.42, ch=0.13, puff=0.115, chunk=1.08, sleeveDown=0.2, boxy=True, raglan=True, drop=0.04, collar=0.17, placket=True, placketW=0.036,
                         pockets='welt', pocketA=0.72, pocketSlant=0.2, pocketLo=0.12, pocketHi=0.55, cuff='plain', sleeveW=1.1, cuffW=1.05, rpc=14, phase=0.15),
    # 베이직 푸퍼: 엉덩이 기장, 높은 스탠드 칼라, 넓은 가린 덧단, 넓은 가로 퀼팅(약 5칸), 세로 웰트 주머니, 무광 멜란지
    'PufferBasic':  dict(sleeveDown=0.06, h0=0.76, h1=1.42, ch=0.13, puff=0.11, chunk=1.08, drop=0.035, collar=0.18, placket=True, placketW=0.04,
                         pockets='welt', pocketA=0.82, pocketSlant=0.04, pocketLo=0.08, pocketHi=0.36, cuff='plain', sleeveW=1.06, rpc=12),
}
for i, (name, cfg) in enumerate(CFG.items()):
    parts = jacket(cfg)
    top = cfg['h1'] + 0.13 * cfg['chunk'] + cfg.get('collar', 0.05) - 0.06
    parts += stand(cfg['h0'], top, cfg['chunk'])
    r = asset(name, parts)
    r.location.x = (i - 1) * 1.2

bpy.ops.wm.save_as_mainfile(filepath=os.path.join(ROOT, 'blender', 'outfits.blend'))
for o in scn.objects:
    if o.type == 'EMPTY': o.location = (0, 0, 0)
bpy.ops.object.select_all(action='SELECT')
bpy.ops.export_scene.gltf(filepath=OUT, export_format='GLB', export_apply=True, export_yup=True)
print('OUTFITS OK', OUT, {o.name: len(o.data.polygons) for o in scn.objects if o.type == 'MESH'})
