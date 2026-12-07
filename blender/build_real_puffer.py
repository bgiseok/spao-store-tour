# ─────────────────────────────────────────────────────────────
# 실사 버전: 전신 마네킹 + [씬라이트] 후드 푸퍼 (상품 사진 기준 고디테일)
#   실행: Blender -b --factory-startup -P blender/build_real_puffer.py [-- --render]
#   결과: assets/models/mannequin_puffer_hood.glb (+ blender/real_puffer.blend, blender/renders/*.png)
#
#   재킷 디테일 (사진 기준)
#     - 가로 퀼팅 약 5.2cm 간격, 다운이 아래로 살짝 처진 비대칭 볼륨, 박음선 골 주변 잔주름
#     - 래글런 소매 (목에서 겨드랑이로 이어지는 사선 이음), 소매도 팔과 직각인 퀼팅
#     - 같은 색 투웨이 코일 지퍼 (밑단 → 턱까지), 위·아래 슬라이더 + 손잡이
#     - 사선 지퍼 주머니 + 주머니 아래에서 옆으로 휘어 내려가는 패널 이음선
#     - 고무 바인딩 소매·밑단 (주름 잡힘)
#     - 퀼팅 후드: 바깥 가로 퀼팅, 안감은 짙은 회색 세로 퀼팅, 얼굴 둘레 바인딩, 가운데 패널 이음
#   마네킹: 무광 아이보리 FRP 전신 (얼굴 윤곽만 있는 두상, 손), 차콜 슬랙스, 흰 스니커즈, 원형 받침
# Blender: Z 위, 정면 -Y  →  glTF(+Y 위, +Z 정면)
# ─────────────────────────────────────────────────────────────
import bpy, bmesh, math, os, sys
import numpy as np
from mathutils import Vector, noise

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, 'assets', 'models', 'mannequin_puffer_hood.glb')
RENDER = '--render' in sys.argv
bpy.ops.wm.read_factory_settings(use_empty=True)
scn = bpy.context.scene
TAU = math.pi * 2

# ───────────────────────── 재질 ─────────────────────────
def lin(h):
    h = h.lstrip('#'); c = [int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)]
    return [x / 12.92 if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4 for x in c]
def mat(name, hexcol, rough=0.8, metal=0.0, sheen=0.0, coat=0.0):
    m = bpy.data.materials.new(name); m.use_nodes = True
    b = m.node_tree.nodes['Principled BSDF']
    b.inputs['Base Color'].default_value = (*lin(hexcol), 1); b.inputs['Roughness'].default_value = rough
    b.inputs['Metallic'].default_value = metal
    if sheen: b.inputs['Sheen Weight'].default_value = sheen; b.inputs['Sheen Roughness'].default_value = 0.35
    if coat: b.inputs['Coat Weight'].default_value = coat; b.inputs['Coat Roughness'].default_value = 0.25
    return m
SHELL = mat('shell', '#cfceca', 0.38, sheen=0.35)            # 연회색 나일론 (살짝 새틴 광)
LINING = mat('lining', '#a19f9a', 0.5, sheen=0.2)            # 안감: 한 톤 짙은 회색
TAPE = mat('tape', '#a9a8a3', 0.85)                           # 지퍼 천
COIL = mat('coil', '#b1b0ab', 0.4)                            # 코일 (같은 색 수지)
SLIDER = mat('slider', '#c9c8c4', 0.3, metal=0.55)            # 도장 금속 슬라이더
STITCH = mat('stitch', '#a8a7a2', 0.9)
FORM = mat('form', '#ece8e1', 0.38, coat=0.25)                # 마네킹 FRP
PANTS = mat('pants', '#3b3c40', 0.85, sheen=0.15)             # 차콜 슬랙스
SHOE = mat('shoe', '#f2f1ed', 0.55)                           # 흰 가죽 스니커즈
SOLE = mat('sole', '#e6e1d6', 0.7)
LACE = mat('lace', '#f7f6f2', 0.9)
STEEL = mat('steel', '#b9bcc0', 0.25, metal=1.0)              # 받침

# ───────────────────────── 공용 ─────────────────────────
def sel(o):
    bpy.ops.object.select_all(action='DESELECT'); o.select_set(True); bpy.context.view_layer.objects.active = o
def smooth(o):
    o.data.polygons.foreach_set('use_smooth', [True] * len(o.data.polygons)); return o
def setmat(o, m): o.data.materials.clear(); o.data.materials.append(m); return o
def apply_all(o):
    sel(o); bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    for md in list(o.modifiers): bpy.ops.object.modifier_apply(modifier=md.name)
    return o
PARTS = []
def keep(o): PARTS.append(o); return o

def mesh_obj(name, V, F, m, uv=None):
    me = bpy.data.meshes.new(name); me.from_pydata([tuple(map(float, v)) for v in V], [], F); me.update()
    if uv is not None:
        ul = me.uv_layers.new(name='UV'); loops = []
        for p in me.polygons:
            for li in p.loop_indices: loops.extend(uv[me.loops[li].vertex_index])
        ul.data.foreach_set('uv', loops)
    o = bpy.data.objects.new(name, me); scn.collection.objects.link(o)
    return smooth(setmat(o, m))

def grid_mesh(name, P, m, wrap=False, flip=False, uv_scale=(1.0, 1.0)):
    """P: (R, C, 3) 격자 → 사각 면 메시. wrap 이면 열 방향으로 닫힘"""
    R, C, _ = P.shape
    V = P.reshape(-1, 3); F = []
    cols = C if wrap else C - 1
    for i in range(R - 1):
        for j in range(cols):
            a, b = i * C + j, i * C + (j + 1) % C
            f = (a, b, b + C, a + C)
            F.append(f[::-1] if flip else f)
    uv = [(j / (C - 1) * uv_scale[0], i / (R - 1) * uv_scale[1]) for i in range(R) for j in range(C)]
    return mesh_obj(name, V, F, m, uv)

def grid_normals(P, wrap=False, outward_hint=None):
    """격자 수치 법선 (행·열 미분의 외적). outward_hint(P)와 같은 쪽을 보도록 부호 맞춤"""
    dS = np.gradient(P, axis=0)
    if wrap: dA = (np.roll(P, -1, axis=1) - np.roll(P, 1, axis=1)) * 0.5
    else: dA = np.gradient(P, axis=1)
    N = np.cross(dA, dS)
    N /= np.maximum(np.linalg.norm(N, axis=2, keepdims=True), 1e-9)
    if outward_hint is not None:
        h = outward_hint(P)
        if np.sum(N * h) < 0: N = -N
    return N

def smooth1d(a, sigma):
    if sigma <= 0: return a
    k = int(sigma * 3) + 1; x = np.arange(-k, k + 1); w = np.exp(-0.5 * (x / sigma) ** 2); w /= w.sum()
    pad = np.pad(a, (k, k), mode='edge'); return np.convolve(pad, w, mode='valid')

def sstep(e0, e1, x):
    t = np.clip((x - e0) / (e1 - e0), 0, 1); return t * t * (3 - 2 * t)

def nz(p, sx=1.0, sy=1.0, sz=1.0, off=(0, 0, 0)):
    return noise.noise(Vector((p[0] * sx + off[0], p[1] * sy + off[1], p[2] * sz + off[2])))
def noise_field(P, sx, sy, sz, off=(0, 0, 0)):
    flat = P.reshape(-1, 3); out = np.empty(len(flat))
    for k, p in enumerate(flat): out[k] = nz(p, sx, sy, sz, off)
    return out.reshape(P.shape[:2])

def resample(points, step):
    """폴리라인을 일정 간격으로 다시 샘플 → (점들, 누적 길이)"""
    pts = np.asarray(points, float); seg = np.linalg.norm(np.diff(pts, axis=0), axis=1)
    L = np.concatenate([[0], np.cumsum(seg)]); n = max(2, int(L[-1] / step) + 1)
    t = np.linspace(0, L[-1], n)
    return np.stack([np.interp(t, L, pts[:, k]) for k in range(pts.shape[1])], axis=1), t

def catmull(ctrl, n_per=40):
    c = [Vector(p) for p in ctrl]; c = [2 * c[0] - c[1]] + c + [2 * c[-1] - c[-2]]; out = []
    for i in range(1, len(c) - 2):
        p0, p1, p2, p3 = c[i - 1], c[i], c[i + 1], c[i + 2]
        for k in range(n_per):
            t = k / n_per
            out.append(0.5 * ((2 * p1) + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t * t + (-p0 + 3 * p1 - 3 * p2 + p3) * t ** 3))
    out.append(c[-2]); return np.array([tuple(v) for v in out])

def frames_along(C, ref=(0, -1, 0)):
    """곡선 C 를 따라 평행 이동 프레임 (T, side, up). side 는 ref(정면) 쪽에서 시작"""
    T = np.gradient(C, axis=0); T /= np.linalg.norm(T, axis=1, keepdims=True)
    r = np.array(ref, float); side = r - T[0] * np.dot(r, T[0]); side /= np.linalg.norm(side)
    S, U = [side], [np.cross(T[0], side)]
    for i in range(1, len(C)):
        s = S[-1] - T[i] * np.dot(S[-1], T[i]); s /= np.linalg.norm(s); S.append(s); U.append(np.cross(T[i], s))
    return T, np.array(S), np.array(U)

def tube(name, pts, r, m, res=2, closed=False):
    cd = bpy.data.curves.new(name, 'CURVE'); cd.dimensions = '3D'; cd.bevel_depth = r; cd.bevel_resolution = res
    cd.use_fill_caps = True
    sp = cd.splines.new('POLY'); sp.points.add(len(pts) - 1); sp.use_cyclic_u = closed
    for p, c in zip(sp.points, pts): p.co = (*map(float, c), 1)
    o = bpy.data.objects.new(name, cd); scn.collection.objects.link(o); setmat(o, m)
    sel(o); bpy.ops.object.convert(target='MESH'); return smooth(bpy.context.object)

def rbox(c, X, Y, Z, m, bev, seg=3):
    """중심 c, 반축 벡터 X·Y·Z 인 모서리 둥근 상자"""
    bpy.ops.mesh.primitive_cube_add(size=2)
    o = bpy.context.object
    for v in o.data.vertices:
        p = v.co.copy(); v.co = Vector(c) + Vector(X) * p.x + Vector(Y) * p.y + Vector(Z) * p.z
    md = o.modifiers.new('b', 'BEVEL'); md.width = bev; md.segments = seg
    return smooth(setmat(o, m))

class Grid:
    """최종 격자에서 (행 실수, 열 실수) 로 위치·법선 보간"""
    def __init__(self, P, N): self.P, self.N = P, N
    def at(self, r, c):
        R, C, _ = self.P.shape
        r = min(max(r, 0), R - 1.0001); c = min(max(c, 0), C - 1.0001)
        i, j = int(r), int(c); fr, fc = r - i, c - j
        def bl(A): return (A[i, j] * (1 - fr) * (1 - fc) + A[i, j + 1] * (1 - fr) * fc + A[i + 1, j] * fr * (1 - fc) + A[i + 1, j + 1] * fr * fc)
        n = bl(self.N); return bl(self.P), n / np.linalg.norm(n)

# ═══════════════════════════ 재킷 몸판 ═══════════════════════════
HEM, NECK_Z = 0.845, 1.548
CH, PUFF = 0.052, 0.0072            # 퀼팅 간격, 볼륨
M = 200                              # 둘레 분할
# 몸판 단면 키프레임 (z, 반폭 rx, 반두께 ry, 앞뒤 중심 cy, 단면 지수)
BODY_KEYS = [
    (0.845, 0.192, 0.140, 0.000, 2.35), (0.95, 0.194, 0.142, 0.000, 2.35), (1.08, 0.188, 0.136, 0.000, 2.35),
    (1.22, 0.194, 0.143, -0.003, 2.4), (1.34, 0.201, 0.147, -0.005, 2.4), (1.43, 0.203, 0.138, -0.002, 2.3),
    (1.485, 0.180, 0.120, 0.002, 2.15), (1.515, 0.135, 0.101, 0.006, 2.05), (1.535, 0.101, 0.090, 0.008, 2.0),
    (1.548, 0.091, 0.086, 0.008, 2.0)]

def ring_xy(rx, ry, cy, e, a):
    s, c = np.sin(a), np.cos(a)
    x = rx * np.sign(s) * np.abs(s) ** (2 / e)
    y = cy - ry * np.sign(c) * np.abs(c) ** (2 / e)
    return x, y

def body_profile():
    K = np.array(BODY_KEYS); zz = np.arange(HEM, NECK_Z + 1e-6, 0.0005)
    cols = [smooth1d(np.interp(zz, K[:, 0], K[:, k]), 18) for k in range(1, 5)]
    rm = (cols[0] + cols[1]) / 2
    s = np.concatenate([[0], np.cumsum(np.hypot(np.diff(zz), np.diff(rm)))])
    return zz, cols, s

zz, (BRX, BRY, BCY, BE), BS = body_profile()
S_BODY = BS[-1]
ROWS_B = int(S_BODY / 0.0036) + 1
sr = np.linspace(0, S_BODY, ROWS_B)
rz = np.interp(sr, BS, zz); rrx = np.interp(sr, BS, BRX); rry = np.interp(sr, BS, BRY); rcy = np.interp(sr, BS, BCY); re_ = np.interp(sr, BS, BE)
A = np.linspace(0, TAU, M + 1)                       # 0 = 정면 가운데 (지퍼 자리), 처음·끝 열이 겹침
P0 = np.zeros((ROWS_B, M + 1, 3))
for i in range(ROWS_B):
    x, y = ring_xy(rrx[i], rry[i], rcy[i], re_[i], A)
    P0[i, :, 0], P0[i, :, 1], P0[i, :, 2] = x, y, rz[i]
axis_hint = lambda P: np.stack([P[..., 0], P[..., 1] - 0.0, np.zeros(P.shape[:2])], axis=2)
N0 = grid_normals(P0, outward_hint=axis_hint)
G0 = Grid(P0, N0)

def quilt_profile(f):
    """한 칸 단면: 0·1 이 박음선 골, 다운이 아래쪽(f 작은 쪽)으로 살짝 처짐"""
    g = np.clip(f, 0, 1) ** 1.12
    return np.sin(np.pi * g) ** 0.3

def polyline_dist(P, line):
    """격자 점들 ↔ 3D 폴리라인 최단 거리"""
    flat = P.reshape(-1, 3); d = np.full(len(flat), 1e9); L = np.asarray(line)
    for a, b in zip(L[:-1], L[1:]):
        ab = b - a; t = np.clip(((flat - a) @ ab) / max(ab @ ab, 1e-12), 0, 1)
        d = np.minimum(d, np.linalg.norm(flat - (a + t[:, None] * ab), axis=1))
    return d.reshape(P.shape[:2])

def body_point0(z, a):
    """퀼팅 전 몸판 점 (디테일 선 계산용)"""
    s = np.interp(z, zz, BS)
    return G0.at(np.interp(s, sr, np.arange(ROWS_B)), (a % TAU) / TAU * M)[0]

# 주머니 지퍼선·옆 패널 이음선 (몸판 위의 선)
def pocket_line(side):
    return [body_point0(1.10 - 0.19 * f, side * (0.60 + 0.07 * f)) for f in np.linspace(0, 1, 30)]
def panel_line(side):
    return [body_point0(1.07 - 0.215 * f, side * (1.30 - 0.60 * (1 - (1 - f) ** 1.5))) for f in np.linspace(0, 1, 40)]
POCKETS = {s: pocket_line(s) for s in (-1, 1)}
PANELS = {s: panel_line(s) for s in (-1, 1)}

fq = ((S_BODY - sr) / CH) % 1.0                      # 목둘레가 박음선이 되도록 위에서부터 셈
q = quilt_profile(fq)[:, None] * np.ones((1, M + 1))
seam_w = (1 - q) ** 2                                # 박음선 근처에서 1
xabs = np.abs(P0[..., 0])
front = (P0[..., 1] < 0)
q *= np.where(front, sstep(0.008, 0.03, xabs), 1.0)  # 지퍼 양옆은 납작하게
for s in (-1, 1):
    q *= 0.45 + 0.55 * sstep(0.004, 0.016, polyline_dist(P0, POCKETS[s]))
    q *= 0.7 + 0.3 * sstep(0.002, 0.01, polyline_dist(P0, PANELS[s]))
hem_g = sstep(0.0, 0.03, (rz - HEM))[:, None]        # 밑단 고무줄로 살짝 조임
fold = noise_field(P0, 7, 7, 4.5) * 0.0032 + noise_field(P0, 22, 22, 14, (2.2, 7.1, 1.3)) * 0.0034  # 큰 주름 + 중간 구김
fold += noise_field(P0, 16, 16, 2.2, (4.4, 0.3, 9.9)) * 0.004 * sstep(1.25, 0.95, P0[..., 2])  # 가슴 아래 세로로 처지는 결
crease = noise_field(P0, 70, 70, 16, (3.1, 1.7, 0.4)) # 박음선 근처 세로 잔주름
micro = noise_field(P0, 160, 160, 60, (9.2, 4.4, 2.2)) * 0.0004
crinkle = (1 - np.abs(noise_field(P0, 34, 34, 26, (6.6, 2.4, 8.1)))) ** 5            # 날카로운 나일론 구김 능선
d = PUFF * (q - 0.32) + fold + crease * 0.0027 * (0.35 + seam_w) + micro + crinkle * 0.0024 - 0.006 * (1 - hem_g)
PB = P0 + N0 * d[..., None]
NB = grid_normals(PB, outward_hint=axis_hint)
GB = Grid(PB, NB)
keep(grid_mesh('body', PB, SHELL, uv_scale=(6, 8)))
def body_at(z, a):
    s = np.interp(z, zz, BS); return GB.at(np.interp(s, sr, np.arange(ROWS_B)), (a % TAU) / TAU * M)

# 안감 (밑단 안쪽으로 살짝 보임)
LR = np.stack([P0[0] - N0[0] * 0.013 + np.array([0, 0, 0.005 + 0.09 * k / 5]) for k in range(6)])
keep(grid_mesh('liningHem', LR, LINING, flip=True))
# 밑단 바인딩 (고무줄로 잡힌 잔주름)
hem_ring = []
for j in range(M):
    p, n = GB.at(0, j); a = A[j]
    hem_ring.append(p + n * 0.0015 + np.array([0, 0, 0.004]) + n * 0.0012 * math.cos(a * 46))
keep(tube('hemBind', hem_ring, 0.0075, SHELL, res=3, closed=True))
keep(tube('hemStitch', [GB.at(np.interp(0.019, sr, np.arange(ROWS_B)), j)[0] + GB.at(1, j)[1] * 0.0012 for j in range(M)], 0.0011, STITCH, res=0, closed=True))

# ═══════════════════════════ 후드 + 칼라 ═══════════════════════════
HC = np.array([0.0, 0.02, 1.70]); HA = np.array([0.126, 0.152, 0.158])
def hood_profile():
    pts = []
    for z, rx, ry, cy in [(1.548, 0.091, 0.086, 0.008), (1.575, 0.097, 0.098, 0.012), (1.596, 0.104, 0.114, 0.016)]:
        pts.append((z, rx, ry, cy))
    phi0 = math.asin((1.612 - HC[2]) / HA[2])
    for ph in np.linspace(phi0, math.pi / 2 - 0.035, 220):
        pts.append((HC[2] + HA[2] * math.sin(ph), HA[0] * math.cos(ph), HA[1] * math.cos(ph), HC[1]))
    pts = np.array(pts)
    dense, _ = resample(pts, 0.001)
    for k in range(1, 4): dense[:, k] = smooth1d(dense[:, k], 6)
    rm = (dense[:, 1] + dense[:, 2]) / 2
    s = np.concatenate([[0], np.cumsum(np.hypot(np.diff(dense[:, 0]), np.diff(rm)))])
    return dense, s
HP, HS = hood_profile()
S_HOOD = HS[-1]; ROWS_H = int(S_HOOD / 0.0036) + 1
hs = np.linspace(0, S_HOOD, ROWS_H)
hz, hrx, hry, hcy = (np.interp(hs, HS, HP[:, k]) for k in range(4))
# 얼굴 열림: 타원 (가운데 z 1.714, 반높이 0.108, 반폭 0.09)
FO_Z, FO_H, FO_W = 1.708, 0.098, 0.086
w_open = FO_W * np.sqrt(np.clip(1 - ((hz - FO_Z) / FO_H) ** 2, 0, 1))
acut = np.arcsin(np.clip(w_open / hrx, 0, 0.999))
acut[hz < FO_Z - FO_H] = 0
H0 = np.zeros((ROWS_H, M + 1, 3)); HAng = np.zeros((ROWS_H, M + 1))
for i in range(ROWS_H):
    a = np.linspace(acut[i], TAU - acut[i], M + 1); HAng[i] = a
    H0[i, :, 0] = hrx[i] * np.sin(a); H0[i, :, 1] = hcy[i] - hry[i] * np.cos(a); H0[i, :, 2] = hz[i]
hood_hint = lambda P: P - np.array([0, 0.02, 1.70])
HN0 = grid_normals(H0, outward_hint=hood_hint)
open_rows = np.where(acut > 0.002)[0]
OR0, OR1 = int(open_rows[0]), int(open_rows[-1])
# 열림 가장자리까지 거리 (테두리 근처는 납작)
edge_d = np.full(H0.shape[:2], 1.0)
for i in range(ROWS_H):
    if acut[i] > 0.002:
        arc = np.minimum(HAng[i] - acut[i], TAU - acut[i] - HAng[i]) * hrx[i]
        edge_d[i] = arc
dist_top = np.clip((np.arange(ROWS_H) - OR1) * 0.0036, 0, None)[:, None]
edge_d = np.where(np.arange(ROWS_H)[:, None] > OR1, np.minimum(1, np.hypot(dist_top, np.abs(H0[..., 0]) * 0.0 + np.where(H0[..., 1] < HC[1], 0, 1))), edge_d)
hq = quilt_profile((hs / 0.05) % 1.0)[:, None] * np.ones((1, M + 1))
hq *= sstep(0.006, 0.03, edge_d)
hq *= np.where(H0[..., 1] < 0, sstep(0.008, 0.028, np.abs(H0[..., 0])), 1.0) * np.where(np.arange(ROWS_H)[:, None] < OR0, 1, 1)
# 가운데 패널 이음선 (x = ±0.05, 정수리 → 뒷목)
hseam = sum(np.exp(-((H0[..., 0] - sx) / 0.004) ** 2) for sx in (-0.05, 0.05)) * (np.arange(ROWS_H)[:, None] > OR1 - 30)
hq *= 1 - 0.55 * np.clip(hseam, 0, 1)
hfold = noise_field(H0, 9, 9, 7, (5, 5, 5)) * 0.003 + noise_field(H0, 24, 24, 24, (1, 2, 3)) * 0.002
hcr = noise_field(H0, 60, 60, 22, (1.3, 8.8, 2.1)) * 0.0016 * (0.35 + (1 - hq) ** 2)
HD = PUFF * 0.95 * (hq - 0.32) + hfold + hcr + (1 - np.abs(noise_field(H0, 34, 34, 34, (3, 1, 7)))) ** 5 * 0.002
PH = H0 + HN0 * HD[..., None]
PH[0] = PB[-1]                                         # 몸판 목둘레와 정확히 맞물림
NH = grid_normals(PH, outward_hint=hood_hint)
GH = Grid(PH, NH)
hood = grid_mesh('hood', PH, SHELL, uv_scale=(6, 5))
keep(hood)
# 정수리 마감 (마지막 고리를 한 점으로)
top = PH[-1]; ctr = top.mean(axis=0) + np.array([0, 0, 0.002])
keep(mesh_obj('hoodTop', list(top) + [ctr], [(j, j + 1, M + 1) for j in range(M)], SHELL))
# 후드 안감 (세로 퀼팅) — 열림 아래 칸부터 정수리까지
li0 = max(0, OR0 - 8)
HI = H0[li0:] - HN0[li0:] * 0.011
lq = quilt_profile(((HAng[li0:] * hrx[li0:, None]) / 0.042) % 1.0)
HI = HI - HN0[li0:] * (0.004 * (lq - 0.3))[..., None]
keep(grid_mesh('hoodLining', HI, LINING, flip=True))
# 얼굴 둘레 바인딩: 바깥면과 안감 사이 가장자리
rim = [(PH[i, 0] + HI[i - li0, 0]) / 2 for i in range(OR0, OR1 + 1)]
rim += [(PH[i, M] + HI[i - li0, M]) / 2 for i in range(OR1, OR0 - 1, -1)]
rim, _ = resample(rim, 0.003)
keep(tube('hoodRim', rim, 0.0085, SHELL, res=3, closed=True))
# 후드 가운데 패널 박음선
for sx in (-0.05, 0.05):
    line = []
    for i in range(OR1 - 30, ROWS_H):
        if hrx[i] < abs(sx) + 0.002: break
        a = math.asin(sx / hrx[i]) % TAU
        if a < acut[i] or a > TAU - acut[i]: continue
        line.append(GH.at(i, (a - acut[i]) / (TAU - 2 * acut[i]) * M))
    for i in range(ROWS_H - 1, 0, -1):
        if hrx[i] < abs(sx) + 0.002: continue
        a = (math.pi - math.asin(sx / hrx[i])) % TAU
        line.append(GH.at(i, (a - acut[i]) / (TAU - 2 * acut[i]) * M))
    if len(line) > 3:
        keep(tube('hoodSeam', [p + n * 0.0012 for p, n in line], 0.0012, STITCH, res=0))

# ═══════════════════════════ 소매 (래글런) ═══════════════════════════
ARM_CTRL = [(0.062, 0.0, 1.53), (0.13, 0.0, 1.488), (0.185, 0.0, 1.44), (0.215, 0.004, 1.36), (0.236, 0.01, 1.25),
            (0.248, 0.012, 1.15), (0.262, -0.01, 1.02), (0.272, -0.04, 0.905)]
SLEEVE_R = [(0.0, 0.066, 0.028), (0.10, 0.078, 0.046), (0.22, 0.070, 0.064), (0.42, 0.063, 0.062), (0.62, 0.057, 0.056),
            (0.88, 0.050, 0.049), (1.0, 0.048, 0.047)]
CUFF_END = {}
SIDES = {}
SLEEVE_GRID = {}
def build_sleeve(sx):
    ctrl = [(sx * x, y, z) for x, y, z in ARM_CTRL]
    Cd = catmull(ctrl, 60); C, L = resample(Cd, 0.0036)
    T, Sd, U = frames_along(C)
    Lt = L[-1]; u = L / Lt
    K = np.array(SLEEVE_R)
    ra = smooth1d(np.interp(u, K[:, 0], K[:, 1]), 8); rb = smooth1d(np.interp(u, K[:, 0], K[:, 2]), 8)
    th = np.linspace(0, TAU, 129)
    gather = sstep(Lt - 0.035, Lt, L)                  # 손목 고무줄
    R = len(C); P = np.zeros((R, len(th), 3))
    for i in range(R):
        g = gather[i]; k = 1 - 0.2 * g
        rr_a = ra[i] * k * (1 + 0.05 * g * np.cos(th * 16)); rr_b = rb[i] * k * (1 + 0.05 * g * np.cos(th * 16))
        P[i] = C[i] + np.outer(np.cos(th) * rr_a, Sd[i]) + np.outer(np.sin(th) * rr_b, U[i])
    hint = lambda PP: PP - C[:, None, :]
    N = grid_normals(P, wrap=False, outward_hint=hint)
    fq = (L / CH) % 1.0
    qq = quilt_profile(fq)[:, None] * np.ones((1, len(th)))
    qq *= 1 - gather[:, None] * 0.8
    # 팔꿈치 안쪽 주름 + 손목 위 뭉침
    elbow = np.exp(-((u - 0.6) / 0.08) ** 2)[:, None]
    inner = np.clip(np.cos(th - math.pi / 2 * sx) , 0, 1)[None, :]  # 팔 안쪽
    bunch = sstep(Lt - 0.12, Lt - 0.03, L)[:, None] * (1 - gather[:, None])
    fold = noise_field(P, 8, 8, 8, (sx * 3, 1, 0)) * 0.003 + noise_field(P, 24, 24, 24, (sx * 5, 4, 1)) * 0.0032
    cr = noise_field(P, 60, 60, 60, (sx * 7, 2, 5)) * 0.0017 * (0.4 + (1 - qq) ** 2)
    wr = noise_field(P, 30, 30, 30, (sx, 9, 3)) * (0.004 * elbow * inner + 0.0035 * bunch)
    d = PUFF * 0.95 * (qq - 0.32) + fold + cr + wr + (1 - np.abs(noise_field(P, 34, 34, 34, (sx * 2, 6, 4)))) ** 5 * 0.0022
    P = P + N * d[..., None]
    keep(grid_mesh('sleeve', P, SHELL, wrap=False, uv_scale=(4, 10)))
    N2 = grid_normals(P, outward_hint=hint)
    SLEEVE_GRID[sx] = (P, N2, L)
    # 소매 끝 바인딩 + 안쪽 안감
    end = P[-1] + N2[-1] * 0.001
    keep(tube('cuffBind', list(end[:-1]), 0.0068, SHELL, res=3, closed=True))
    inner_ring = [C[-1] + (P[-1, j] - C[-1]) * 0.82 - T[-1] * 0.01 for j in range(len(th) - 1)]
    cuff_in = np.stack([np.array([C[-1] + (P[-1, j] - C[-1]) * f - T[-1] * (0.002 + 0.03 * (1 - f) * 3) for j in range(len(th))]) for f in (0.95, 0.85, 0.75)])
    keep(grid_mesh('cuffLining', cuff_in, LINING, flip=True))
    CUFF_END[sx] = (C[-1], T[-1], Sd[-1], U[-1])
    SIDES[sx] = (C, T, Sd, U, L)
for s in (-1, 1): build_sleeve(s)

# ── 퀼팅 박음선: 골을 따라 가는 가는 실선 (사진처럼 칸 경계가 또렷하게) ──
QR = 0.0008
k = 1
while S_BODY - k * CH > 0.012:
    r = (S_BODY - k * CH) / S_BODY * (ROWS_B - 1)
    pts = [GB.at(r, j)[0] + GB.at(r, j)[1] * 0.0005 for j in range(4, M - 3)]
    keep(tube('qseam', pts, QR, STITCH, res=0)); k += 1
for sx, (SP, SN, SL) in SLEEVE_GRID.items():
    Gs = Grid(SP, SN); k = 1
    while k * CH < SL[-1] - 0.04:
        r = k * CH / SL[-1] * (len(SL) - 1)
        keep(tube('qseam', [Gs.at(r, j)[0] + Gs.at(r, j)[1] * 0.0005 for j in range(SP.shape[1] - 1)], QR, STITCH, res=0, closed=True)); k += 1
k = 1
while k * 0.05 < S_HOOD - 0.02:
    r = k * 0.05 / S_HOOD * (ROWS_H - 1); i = int(round(r))
    j0, j1 = (1, M) if acut[i] > 0.002 else (4, M - 3)
    if hrx[i] > 0.03:
        keep(tube('qseam', [GH.at(r, j)[0] + GH.at(r, j)[1] * 0.0005 for j in range(j0, j1)], QR, STITCH, res=0))
    k += 1

# ═══════════════════════════ 앞 지퍼 (투웨이) ═══════════════════════════
zpath = []
for i in range(2, ROWS_B):
    zpath.append(GB.at(i, 0))
for i in range(1, OR0 - 1):
    zpath.append(GH.at(i, 0))
zp = np.array([p for p, n in zpath]); zn = np.array([n for p, n in zpath])
zp_s, zl = resample(zp, 0.0025)
zn_s = np.stack([np.interp(zl, np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(zp, axis=0), axis=1))]), zn[:, k]) for k in range(3)], axis=1)
zn_s /= np.linalg.norm(zn_s, axis=1, keepdims=True)
zT = np.gradient(zp_s, axis=0); zT /= np.linalg.norm(zT, axis=1, keepdims=True)
zX = np.cross(zT, zn_s); zX /= np.linalg.norm(zX, axis=1, keepdims=True)
# 지퍼 천 (양쪽) + 천 가장자리 박음선
V, F = [], []
for p, n, x in zip(zp_s, zn_s, zX):
    for w, h in ((-0.0125, 0.0008), (-0.0105, 0.0022), (-0.0018, 0.0026), (0.0018, 0.0026), (0.0105, 0.0022), (0.0125, 0.0008)):
        V.append(p + x * w + n * h)
for i in range(len(zp_s) - 1):
    for j in (0, 1, 3, 4):
        a = i * 6 + j; F.append((a, a + 1, a + 7, a + 6))
keep(mesh_obj('zipTape', V, F, TAPE))
for w in (-0.0098, 0.0098):
    keep(tube('zipStitch', [p + x * w + n * 0.0027 for p, n, x in zip(zp_s[3:-3], zn_s[3:-3], zX[3:-3])], 0.0007, STITCH, res=0))
# 코일 이빨: 양쪽에서 번갈아 맞물리는 작은 고리
bm = bmesh.new()
for k in range(0, len(zp_s), 1):
    p, n, x, t = zp_s[k], zn_s[k], zX[k], zT[k]
    sgn = 1 if k % 2 else -1
    c = p + n * 0.0034 + x * sgn * 0.0012
    ret = bmesh.ops.create_cube(bm, size=1)
    for v in ret['verts']:
        o = v.co.copy(); v.co = Vector(c + x * o.x * 0.0046 + t * o.y * 0.0014 + n * o.z * 0.0018)
me = bpy.data.meshes.new('coil'); bm.to_mesh(me); bm.free()
co = bpy.data.objects.new('coil', me); scn.collection.objects.link(co); setmat(co, COIL)
md = co.modifiers.new('b', 'BEVEL'); md.width = 0.0005; md.segments = 1
keep(co)

def slider(p, n, t, x, down=True, tab_len=0.032, small=False):
    """슬라이더 몸통 + 손잡이(아래로 늘어짐)"""
    k = 0.7 if small else 1.0
    x, t = x * k, t * k
    keep(rbox(p + n * 0.0062, x * 0.0072, t * 0.0125, n * 0.0034, SLIDER, 0.002))
    keep(rbox(p + n * 0.0098 + t * 0.004, x * 0.0028, t * 0.004, n * 0.0016, SLIDER, 0.001))
    # 손잡이: 끝이 살짝 둥근 판 + 구멍 테두리 느낌
    hang = -np.array([0, 0, 1.0]); hang = hang - n * np.dot(hang, n) * 0.6; hang /= np.linalg.norm(hang)
    c = p + n * 0.0112 + hang * (tab_len / 2 + 0.006)
    keep(rbox(c, x * 0.0062, hang * (tab_len / 2), n * 0.0013, SLIDER, 0.0022))
    keep(rbox(c + hang * (tab_len / 2 - 0.004) + n * 0.0014, x * 0.004, hang * 0.0035, n * 0.0004, TAPE, 0.0008))
k_top = len(zp_s) - 6
slider(zp_s[k_top], zn_s[k_top], zT[k_top], zX[k_top], tab_len=0.034)
k_bot = 10
slider(zp_s[k_bot], zn_s[k_bot], zT[k_bot], zX[k_bot], tab_len=0.034)
keep(rbox(zp_s[3] + zn_s[3] * 0.005, zX[3] * 0.009, zT[3] * 0.006, zn_s[3] * 0.003, SLIDER, 0.0015))   # 아래 고정 상자
# 지퍼 위 끝: 천 덮개 (턱 닿는 곳)
keep(rbox(zp_s[-2] + zn_s[-2] * 0.004 + zT[-2] * 0.006, zX[-2] * 0.016, zT[-2] * 0.012, zn_s[-2] * 0.004, SHELL, 0.004))

# ═══════════════════════════ 지퍼 주머니 + 패널 이음 ═══════════════════════════
def surf_line(line, side, off):
    out = []
    for p0 in line:
        z = p0[2]; a = math.atan2(p0[0], -p0[1]) % TAU
        out.append(body_at(z, a))
    return [(p + n * off, n) for p, n in out]
for s in (-1, 1):
    pl = surf_line(POCKETS[s], s, 0.0)
    pts = np.array([p for p, n in pl]); nrm = np.array([n for p, n in pl])
    pts, pl_l = resample(pts, 0.003)
    nrm = np.stack([np.interp(np.linspace(0, 1, len(pts)), np.linspace(0, 1, len(pl)), np.array([n for p, n in pl])[:, k]) for k in range(3)], axis=1)
    T_ = np.gradient(pts, axis=0); T_ /= np.linalg.norm(T_, axis=1, keepdims=True)
    X_ = np.cross(T_, nrm); X_ /= np.linalg.norm(X_, axis=1, keepdims=True)
    V, F = [], []
    for p, n, x in zip(pts, nrm, X_):
        for w, h in ((-0.009, 0.0004), (-0.0075, 0.0026), (-0.0016, 0.0016), (0.0016, 0.0016), (0.0075, 0.0026), (0.009, 0.0004)):
            V.append(p + x * w + n * h)
    for i in range(len(pts) - 1):
        for j in range(5):
            a = i * 6 + j; F.append((a, a + 1, a + 7, a + 6))
    keep(mesh_obj('pocketWelt', V, F, SHELL))
    keep(tube('pocketCoil', [p + n * 0.0019 for p, n in zip(pts, nrm)], 0.0014, COIL, res=1))
    for w in (-0.0062, 0.0062):
        keep(tube('pocketStitch', [p + x * w + n * 0.0029 for p, n, x in zip(pts[2:-2], nrm[2:-2], X_[2:-2])], 0.0006, STITCH, res=0))
    # 위쪽 끝 손잡이 (작은 것)
    slider(pts[4], nrm[4], T_[4] * -1, X_[4], tab_len=0.018, small=True)
    # 패널 이음선: 주머니 아래에서 옆구리 밑단으로
    pp = surf_line(PANELS[s], s, 0.0012)
    keep(tube('panelSeam', [p for p, n in pp], 0.0016, SHELL, res=1))
    keep(tube('panelStitch', [p + n * 0.0012 + np.array([0, 0, 0.004]) for p, n in pp[2:]], 0.0006, STITCH, res=0))

# ═══════════════════════════ 마네킹 ═══════════════════════════
# 두상: 얼굴 윤곽만 (코·눈두덩·턱), 무광 아이보리
HEAD_C = Vector((0, -0.008, 1.715))
bpy.ops.mesh.primitive_uv_sphere_add(segments=96, ring_count=64, radius=1)
hd = bpy.context.object
for v in hd.data.vertices:
    x, y, z = v.co
    X, Y, Z = x * 0.076, y * 0.098, z * 0.118
    if y > 0: X *= 1.04; Y *= 1.06                       # 뒤통수
    t = max(0.0, -z)
    X *= 1 - 0.27 * t ** 1.6                              # 턱선
    if y < 0: Y *= 1 - 0.12 * t ** 2
    fy = max(0.0, -y) ** 3
    # 코 / 눈두덩 / 눈 / 입술 / 턱 끝 (정면 방향으로 밀기)
    nose = 0.022 * math.exp(-(X / 0.011) ** 2 - ((Z + 0.012) / 0.024) ** 2) * (1 + 0.6 * max(0, -(Z + 0.012) / 0.024))
    brow = 0.007 * math.exp(-(X / 0.045) ** 2 - ((Z - 0.028) / 0.012) ** 2)
    eye = -0.009 * sum(math.exp(-((X - ex) / 0.016) ** 2 - ((Z - 0.008) / 0.011) ** 2) for ex in (-0.031, 0.031))
    lips = 0.006 * math.exp(-(X / 0.02) ** 2 - ((Z + 0.064) / 0.01) ** 2)
    chin = 0.009 * math.exp(-(X / 0.022) ** 2 - ((Z + 0.098) / 0.014) ** 2)
    cheek = 0.004 * sum(math.exp(-((X - ex) / 0.022) ** 2 - ((Z + 0.03) / 0.02) ** 2) for ex in (-0.045, 0.045))
    Y -= (nose + brow + eye + lips + chin + cheek) * fy
    v.co = Vector((X, Y, Z)) + HEAD_C
keep(smooth(setmat(hd, FORM)))
keep(tube('neck', [(0, -0.004, 1.47), (0, -0.006, 1.56), (0, -0.01, 1.64)], 0.056, FORM, res=6))

# 손: 엄지와 손가락 홈이 있는 이완된 손 (손바닥이 허벅지를 향함)
def hand(sx):
    c0, T, Sd, U = CUFF_END[sx]
    T = T * 0.35 + np.array([-sx * 0.06, -0.1, -1.0]); T = T / np.linalg.norm(T)
    Sd = Sd - T * np.dot(Sd, T); Sd /= np.linalg.norm(Sd); U = np.cross(T, Sd)
    pts, Ls = [], np.linspace(-0.025, 0.19, 70)
    for L in Ls:
        bend = max(0.0, L - 0.1) / 0.09
        dirv = T * math.cos(0.45 * bend) + Sd * math.sin(0.45 * bend)   # 손가락 끝이 살짝 앞으로 말림
        pts.append(c0 + T * min(L, 0.1) + dirv * max(0.0, L - 0.1))
    pts = np.array(pts)
    KW = [(-0.025, 0.05, 0.04), (0.0, 0.052, 0.038), (0.03, 0.066, 0.041), (0.07, 0.084, 0.032), (0.1, 0.085, 0.027),
          (0.14, 0.078, 0.022), (0.17, 0.064, 0.019), (0.185, 0.045, 0.016), (0.19, 0.02, 0.01)]
    K = np.array(KW)
    th = np.linspace(0, TAU, 65)
    R = []
    for i, L in enumerate(Ls):
        w = np.interp(L, K[:, 0], K[:, 1]) / 2; tk = np.interp(L, K[:, 0], K[:, 2]) / 2
        e = 2.6
        cs, sn = np.cos(th), np.sin(th)
        a = w * np.sign(cs) * np.abs(cs) ** (2 / e); b = tk * np.sign(sn) * np.abs(sn) ** (2 / e)
        # 손가락 사이 홈 (손등·손바닥 양면)
        if L > 0.105:
            gf = min(1, (L - 0.105) / 0.02)
            groove = sum(np.exp(-((a - gy) / 0.0035) ** 2) for gy in (-0.019, 0.0, 0.019))
            b = b * (1 - 0.18 * gf * groove)
        R.append(pts[i] + np.outer(a, Sd) + np.outer(b * sx, U))
    P = np.array(R)
    o = grid_mesh('hand', P, FORM, wrap=False)
    keep(o)
    # 끝 막음
    keep(mesh_obj('handTip', list(P[-1]) + [pts[-1] + T * 0.002], [(j, j + 1, len(th)) for j in range(len(th) - 1)], FORM))
    # 엄지: 손바닥 앞쪽에서 아래·앞으로
    base = c0 + T * 0.035 + Sd * 0.03 + U * (-sx * 0.006)
    tp = [base, base + T * 0.03 + Sd * 0.018 - U * sx * 0.006, base + T * 0.058 + Sd * 0.026 - U * sx * 0.01]
    th_ = tube('thumb', catmull(tp, 10), 0.0115, FORM, res=4)
    keep(th_)
for s in (-1, 1): hand(s)

# 다리: 차콜 슬랙스 (무릎·발목 주름)
def leg(sx):
    ctrl = [(sx * 0.092, 0.0, 0.98), (sx * 0.098, -0.004, 0.75), (sx * 0.102, -0.006, 0.5), (sx * 0.108, 0.004, 0.25), (sx * 0.112, 0.012, 0.055)]
    C, L = resample(catmull(ctrl, 30), 0.004)
    T, Sd, U = frames_along(C)
    zc = C[:, 2]
    r = np.interp(zc, [0.055, 0.12, 0.3, 0.5, 0.65, 0.82, 0.98], [0.059, 0.058, 0.061, 0.063, 0.074, 0.087, 0.096])
    th = np.linspace(0, TAU, 97)
    P = np.array([C[i] + np.outer(np.cos(th) * r[i] * 1.05, Sd[i]) + np.outer(np.sin(th) * r[i], U[i]) for i in range(len(C))])
    N = grid_normals(P, outward_hint=lambda PP: PP - C[:, None, :])
    knee = np.exp(-((zc - 0.52) / 0.06) ** 2)[:, None]
    stack = sstep(0.2, 0.06, zc)[:, None]
    d = noise_field(P, 9, 9, 5, (sx * 4, 2, 0)) * 0.004 + noise_field(P, 35, 35, 18, (sx, 3, 7)) * (0.002 + 0.004 * knee + 0.006 * stack)
    d += 0.003 * np.sin(zc * 140)[:, None] * stack
    P = P + N * d[..., None]
    keep(grid_mesh('leg', P, PANTS, wrap=False))
    # 바지 밑단 두께
    keep(tube('pantsHem', list(P[0, :-1]), 0.003, PANTS, res=1, closed=True))
for s in (-1, 1): leg(s)
bpy.ops.mesh.primitive_uv_sphere_add(segments=48, ring_count=24, radius=1, location=(0, 0.004, 0.93))
pel = bpy.context.object; pel.scale = (0.19, 0.135, 0.12); keep(smooth(setmat(pel, PANTS)))

# 스니커즈
def shoe(sx):
    ang = sx * math.radians(7)
    def W(p):  # 발 로컬 → 월드 (살짝 바깥으로 돌림)
        x, y, z = p; c, s_ = math.cos(ang), math.sin(ang)
        return (sx * 0.112 + x * c - y * s_, 0.035 + x * s_ + y * c, z)
    KY = [(0.075, 0.034, 0.095), (0.05, 0.042, 0.105), (0.0, 0.046, 0.098), (-0.06, 0.050, 0.08), (-0.12, 0.052, 0.062),
          (-0.17, 0.048, 0.05), (-0.205, 0.038, 0.042), (-0.222, 0.022, 0.034)]
    th = np.linspace(0, math.pi, 33)
    rings = []
    for y, w, h in KY:
        ring = []
        for t in th:   # 바닥(z=0.028)에서 한쪽 옆 → 위 → 반대쪽 옆
            cx, cz = math.cos(t), math.sin(t)
            ring.append(W((w * np.sign(cx) * abs(cx) ** 0.7, y, 0.028 + (h - 0.028) * abs(cz) ** 0.8)))
        rings.append(ring)
    keep(grid_mesh('shoe', np.array(rings), SHOE))
    # 발목 입구 (뒤꿈치 위): 안쪽 어두운 면 대신 바지가 덮음 / 밑창
    out = [W((w * 1.06 * math.cos(t), y, 0)) for (y, w, h) in KY for t in (0,)]
    sole_pts = [W(((KY[i][1] + 0.004) * sgn, KY[i][0], 0)) for sgn in (1, -1) for i in (range(len(KY)) if sgn > 0 else range(len(KY) - 1, -1, -1))]
    so = mesh_obj('sole', [(*p[:2], 0.0) for p in sole_pts] + [(*p[:2], 0.03) for p in sole_pts],
                  [tuple(range(len(sole_pts)))[::-1], tuple(range(len(sole_pts), 2 * len(sole_pts)))] +
                  [(i, (i + 1) % len(sole_pts), len(sole_pts) + (i + 1) % len(sole_pts), len(sole_pts) + i) for i in range(len(sole_pts))], SOLE)
    md = so.modifiers.new('b', 'BEVEL'); md.width = 0.006; md.segments = 3
    keep(so)
    # 끈 몇 줄
    for k in range(5):
        y = -0.03 - k * 0.018; h = np.interp(-y, [0.0, 0.06, 0.12], [0.098, 0.08, 0.062])
        keep(tube('lace', [W((-0.014, y, h + 0.003)), W((0, y - 0.002, h + 0.006)), W((0.014, y, h + 0.003))], 0.0022, LACE, res=1))
for s in (-1, 1): shoe(s)

# 받침: 원형 스틸 판 + 종아리로 들어가는 봉
bpy.ops.mesh.primitive_cylinder_add(vertices=96, radius=0.3, depth=0.014, location=(0, 0.02, -0.007))
b = bpy.context.object; md = b.modifiers.new('b', 'BEVEL'); md.width = 0.004; md.segments = 3; keep(smooth(setmat(b, STEEL)))
keep(tube('rod', [(0.108, 0.07, 0.0), (0.108, 0.07, 0.34)], 0.007, STEEL, res=3))

# ═══════════════════════════ 정리 · 내보내기 ═══════════════════════════
for p in PARTS: apply_all(p)
by_mat = {}
for p in PARTS: by_mat.setdefault(p.data.materials[0].name, []).append(p)
root = bpy.data.objects.new('MannequinPufferHood', None); scn.collection.objects.link(root)
final = []
for name, objs in by_mat.items():
    bpy.ops.object.select_all(action='DESELECT')
    for o in objs: o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    if len(objs) > 1: bpy.ops.object.join()
    o = bpy.context.object; o.name = 'MPH_' + name; o.data.name = o.name; o.parent = root
    final.append(o)
os.makedirs(os.path.join(ROOT, 'blender', 'renders'), exist_ok=True)
bpy.ops.wm.save_as_mainfile(filepath=os.path.join(ROOT, 'blender', 'real_puffer.blend'))
bpy.ops.object.select_all(action='SELECT')
bpy.ops.export_scene.gltf(filepath=OUT, export_format='GLB', export_apply=True, export_yup=True, use_selection=True,
                          export_draco_mesh_compression_enable=True, export_draco_mesh_compression_level=7, export_draco_position_quantization=14, export_draco_normal_quantization=10)
print('REAL PUFFER OK', OUT, {o.name: len(o.data.polygons) for o in final}, 'total', sum(len(o.data.polygons) for o in final))

# ═══════════════════════════ 확인용 렌더 ═══════════════════════════
if RENDER:
    w = bpy.data.worlds.new('w'); scn.world = w; w.use_nodes = True
    w.node_tree.nodes['Background'].inputs[0].default_value = (1, 1, 1, 1); w.node_tree.nodes['Background'].inputs[1].default_value = 0.35
    def area(loc, rot, size, power):
        l = bpy.data.lights.new('a', 'AREA'); l.size = size; l.energy = power
        o = bpy.data.objects.new('a', l); scn.collection.objects.link(o); o.location = loc; o.rotation_euler = rot
    area((1.6, -2.3, 2.4), (math.radians(55), 0, math.radians(35)), 2.0, 230)
    area((-2.2, -1.2, 1.6), (math.radians(70), 0, math.radians(-60)), 2.0, 70)
    area((0.8, 2.2, 2.4), (math.radians(-55), 0, math.radians(160)), 1.5, 110)
    # 바닥 (그림자 받기)
    bpy.ops.mesh.primitive_plane_add(size=12, location=(0, 0, -0.0141))
    fl = bpy.context.object; setmat(fl, mat('floor', '#f4f3f1', 0.9)); fl.is_shadow_catcher = True
    scn.render.engine = 'CYCLES'
    try:
        prefs = bpy.context.preferences.addons['cycles'].preferences; prefs.compute_device_type = 'METAL'; prefs.get_devices()
        for dv in prefs.devices: dv.use = True
        scn.cycles.device = 'GPU'
    except Exception as e: print('GPU 설정 실패', e)
    scn.cycles.samples = 64; scn.render.film_transparent = True; scn.view_settings.exposure = -0.55; scn.cycles.use_denoising = True
    scn.view_settings.view_transform = 'AgX'; scn.view_settings.look = 'AgX - Medium High Contrast'
    cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam')); scn.collection.objects.link(cam); scn.camera = cam
    def shot(name, loc, target, lens, res):
        cam.location = loc; cam.data.lens = lens
        d = Vector(target) - Vector(loc); cam.rotation_euler = d.to_track_quat('-Z', 'Y').to_euler()
        scn.render.resolution_x, scn.render.resolution_y = res
        scn.render.filepath = os.path.join(ROOT, 'blender', 'renders', name)
        bpy.ops.render.render(write_still=True)
    shot('puffer_front.png', (0, -3.2, 1.25), (0, 0, 1.22), 85, (900, 1300))
    shot('puffer_full.png', (1.6, -4.6, 1.2), (0, 0, 0.93), 70, (900, 1500))
    shot('puffer_34.png', (1.5, -2.4, 1.45), (0, 0, 1.3), 85, (1000, 1200))
