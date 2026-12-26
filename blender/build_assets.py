"""
Iconic Tennis — Blender asset builder (Blender 4.2, headless).
Procedurally models: court (no spectators), ball, two rigged players.
Exports GLB to ../assets/. Run:
  blender -b --python build_assets.py
Character faces +Y in Blender. Court length along Y, width X, Z up.
"""
import bpy, math, os, random
from mathutils import Vector, Euler

random.seed(7)
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ASSETS = os.path.join(ROOT, "assets"); os.makedirs(ASSETS, exist_ok=True)
DOCS = os.path.join(ROOT, "docs"); os.makedirs(DOCS, exist_ok=True)
D = math.radians

# ---------- scene helpers ----------
def clear():
    bpy.ops.object.select_all(action='SELECT'); bpy.ops.object.delete()
    for coll in (bpy.data.meshes, bpy.data.armatures, bpy.data.actions, bpy.data.cameras, bpy.data.lights):
        for x in list(coll):
            if x.users == 0: coll.remove(x)

def mat(name, color, rough=0.85, metal=0.0, alpha=None):
    m = bpy.data.materials.get(name) or bpy.data.materials.new(name)
    m.use_nodes = True
    bsdf = m.node_tree.nodes["Principled BSDF"]
    bsdf.inputs["Base Color"].default_value = (*color, 1)
    bsdf.inputs["Roughness"].default_value = rough
    bsdf.inputs["Metallic"].default_value = metal
    if alpha is not None:
        bsdf.inputs["Alpha"].default_value = alpha
        m.surface_render_method = 'DITHERED'
    return m

def noise_image(name, base, var, size=256, scale=90):
    """Grainy surface texture (hard-court acrylic / felt) as packed image."""
    img = bpy.data.images.get(name) or bpy.data.images.new(name, size, size)
    px = [0.0]*(size*size*4)
    # value-noise via layered random grid
    grids = []
    for cells in (8, 24, 72):
        grids.append((cells, [[random.random() for _ in range(cells+1)] for _ in range(cells+1)]))
    def sample(u, v):
        total, amp = 0.0, 0.55
        for cells, g in grids:
            x, y = u*cells, v*cells
            xi, yi = int(x) % cells, int(y) % cells
            xf, yf = x-int(x), y-int(y)
            xf = xf*xf*(3-2*xf); yf = yf*yf*(3-2*yf)
            a = g[yi][xi]*(1-xf)+g[yi][xi+1]*xf
            b = g[yi+1][xi]*(1-xf)+g[yi+1][xi+1]*xf
            total += (a*(1-yf)+b*yf)*amp; amp *= 0.55
        return total
    for y in range(size):
        for x in range(size):
            n = sample(x/size, y/size)
            grain = (random.random()-0.5)*0.05
            f = 1.0 + (n-0.48)*var + grain
            i = (y*size+x)*4
            px[i]   = min(1, base[0]*f); px[i+1] = min(1, base[1]*f)
            px[i+2] = min(1, base[2]*f); px[i+3] = 1.0
    img.pixels = px; img.pack()
    return img

def tex_mat(name, img, rough=0.9, repeat=(1,1), bump=0.15):
    m = bpy.data.materials.new(name); m.use_nodes = True
    nt = m.node_tree; bsdf = nt.nodes["Principled BSDF"]
    bsdf.inputs["Roughness"].default_value = rough
    tex = nt.nodes.new("ShaderNodeTexImage"); tex.image = img
    tex.extension = 'REPEAT'
    coord = nt.nodes.new("ShaderNodeTexCoord")
    mapping = nt.nodes.new("ShaderNodeMapping")
    mapping.inputs["Scale"].default_value = (*repeat, 1)
    nt.links.new(coord.outputs["UV"], mapping.inputs["Vector"])
    nt.links.new(mapping.outputs["Vector"], tex.inputs["Vector"])
    nt.links.new(tex.outputs["Color"], bsdf.inputs["Base Color"])
    if bump:
        bmp = nt.nodes.new("ShaderNodeBump"); bmp.inputs["Strength"].default_value = bump
        bmp.inputs["Distance"].default_value = 0.02
        nt.links.new(tex.outputs["Color"], bmp.inputs["Height"])
        nt.links.new(bmp.outputs["Normal"], bsdf.inputs["Normal"])
    return m

def finish(obj, material=None, smooth=True):
    if material: obj.data.materials.append(material)
    if smooth and obj.type == 'MESH':
        for p in obj.data.polygons: p.use_smooth = True
    return obj

def box(name, loc, dims, material, rot=(0,0,0), bevel=0.0):
    bpy.ops.mesh.primitive_cube_add(location=loc, rotation=rot)
    o = bpy.context.object; o.name = name; o.dimensions = dims
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    if bevel:
        mod = o.modifiers.new("bev", 'BEVEL'); mod.width = bevel; mod.segments = 3
        bpy.context.view_layer.objects.active = o
        bpy.ops.object.modifier_apply(modifier=mod.name)
    return finish(o, material, smooth=bool(bevel))

def cyl_between(name, p1, p2, r1, r2, material, verts=14):
    p1, p2 = Vector(p1), Vector(p2); d = p2-p1; length = d.length
    bpy.ops.mesh.primitive_cone_add(vertices=verts, radius1=r1, radius2=r2, depth=length,
                                    location=(p1+p2)/2)
    o = bpy.context.object; o.name = name
    o.rotation_mode = 'QUATERNION'
    o.rotation_quaternion = Vector((0,0,1)).rotation_difference(d.normalized())
    return finish(o, material)

def sphere(name, loc, scale, material, seg=20, rings=14, rot=(0,0,0)):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=seg, ring_count=rings, location=loc, rotation=rot)
    o = bpy.context.object; o.name = name; o.scale = scale
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    return finish(o, material)

def capsule(name, p1, p2, r1, r2, material):
    cyl_between(name, p1, p2, r1, r2, material)
    sphere(name+"_a", p1, (r1,)*3, material, 16, 12)
    sphere(name+"_b", p2, (r2,)*3, material, 16, 12)

def lathe(name, profile, material, seg=24):
    """profile: list of (z, rx, ry) rings -> closed-ish surface of revolution (elliptical)."""
    verts, faces = [], []
    for z, rx, ry in profile:
        for i in range(seg):
            a = 2*math.pi*i/seg
            verts.append((rx*math.cos(a), ry*math.sin(a), z))
    for r in range(len(profile)-1):
        for i in range(seg):
            a = r*seg+i; b = r*seg+(i+1)%seg; c = b+seg; d = a+seg
            faces.append((a,b,c,d))
    # caps
    cb = len(verts); verts.append((0,0,profile[0][0]))
    ct = len(verts); verts.append((0,0,profile[-1][0]))
    for i in range(seg):
        faces.append((cb, (i+1)%seg, i))
        base = (len(profile)-1)*seg
        faces.append((ct, base+i, base+(i+1)%seg))
    me = bpy.data.meshes.new(name); me.from_pydata(verts, [], faces); me.update()
    # simple cylindrical UVs
    uv = me.uv_layers.new(name="UVMap")
    for loop in me.loops:
        v = verts[loop.vertex_index]
        uv.data[loop.index].uv = (0.5+math.atan2(v[1], v[0])/(2*math.pi), v[2])
    o = bpy.data.objects.new(name, me); bpy.context.collection.objects.link(o)
    return finish(o, material)

def torus(name, loc, major, minor, material, rot=(0,0,0), scale=(1,1,1)):
    bpy.ops.mesh.primitive_torus_add(major_radius=major, minor_radius=minor,
        major_segments=36, minor_segments=10, location=loc, rotation=rot)
    o = bpy.context.object; o.name = name; o.scale = scale
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    return finish(o, material)

def export_glb(path, draco=True):
    bpy.ops.export_scene.gltf(filepath=path, export_format='GLB',
        export_yup=True, export_apply=True,
        export_draco_mesh_compression_enable=draco,
        export_draco_mesh_compression_level=6,
        export_animations=True, export_animation_mode='ACTIONS',
        export_skins=True, export_def_bones=False,
        export_image_format='AUTO')
    print("EXPORTED", path, os.path.getsize(path))

# ================= COURT =================
def build_court():
    clear()
    blue_img  = noise_image("court_blue",  (0.18,0.50,0.95), 0.16)
    green_img = noise_image("court_green", (0.16,0.64,0.36), 0.16)
    apron_img = noise_image("apron",       (0.20,0.60,0.34), 0.18)
    blue  = tex_mat("HardCourtBlue", blue_img, 0.82, repeat=(5,10), bump=0.18)
    green = tex_mat("HardCourtGreen", green_img, 0.88, repeat=(8,13), bump=0.18)
    apron = tex_mat("Apron", apron_img, 0.95, repeat=(24,28), bump=0.2)
    white = mat("LineWhite", (0.95,0.96,0.95), 0.55)
    dark  = mat("DarkMetal", (0.03,0.05,0.08), 0.45, 0.6)
    steel = mat("Steel", (0.35,0.40,0.45), 0.35, 0.8)

    # ground layers (court length Y: baselines at +-11.885)
    box("Apron", (0,0,-0.06), (120,140,0.1), apron)
    box("OuterCourt", (0,0,-0.015), (21,36.6,0.05), green)
    box("InnerCourt", (0,0,0.005), (13.4,29.5,0.04), blue)

    # lines: width 0.05 (baseline 0.1), z just above surface
    def line(name, x, y, w, l):
        box(name, (x,y,0.032), (w,l,0.012), white)
    HW, HL, DW, SV = 4.115, 11.885, 5.485, 6.4
    for s in (-1,1):
        line(f"Baseline{s}", 0, s*HL, DW*2+0.1, 0.1)
        line(f"Singles{s}", s*HW, 0, 0.05, HL*2)
        line(f"Doubles{s}", s*DW, 0, 0.05, HL*2)
        line(f"Service{s}", 0, s*SV, HW*2, 0.05)
        line(f"CenterMark{s}", 0, s*(HL-0.22), 0.05, 0.35)
    line("CenterService", 0, 0, 0.05, SV*2)

    # net: alpha-grid texture, slight sag via 3 segments
    net_img = bpy.data.images.new("net_grid", 128, 128, alpha=True)
    px = [0.0]*(128*128*4)
    for y in range(128):
        for x in range(128):
            on = (x % 16 < 2) or (y % 16 < 2)
            i = (y*128+x)*4
            px[i:i+4] = [0.02,0.03,0.04, 0.92 if on else 0.0]
    net_img.pixels = px; net_img.pack()
    net_mat = bpy.data.materials.new("Net"); net_mat.use_nodes = True
    bsdf = net_mat.node_tree.nodes["Principled BSDF"]
    tex = net_mat.node_tree.nodes.new("ShaderNodeTexImage"); tex.image = net_img
    tex.extension = 'REPEAT'
    mapping = net_mat.node_tree.nodes.new("ShaderNodeMapping")
    mapping.inputs["Scale"].default_value = (46, 3.4, 1)
    coord = net_mat.node_tree.nodes.new("ShaderNodeTexCoord")
    net_mat.node_tree.links.new(coord.outputs["UV"], mapping.inputs["Vector"])
    net_mat.node_tree.links.new(mapping.outputs["Vector"], tex.inputs["Vector"])
    net_mat.node_tree.links.new(tex.outputs["Color"], bsdf.inputs["Base Color"])
    net_mat.node_tree.links.new(tex.outputs["Alpha"], bsdf.inputs["Alpha"])
    net_mat.surface_render_method = 'DITHERED'
    # net mesh with sag
    verts, faces, uvs = [], [], []
    NX, NZ, NW = 28, 4, DW+1.35
    for iz in range(NZ+1):
        for ix in range(NX+1):
            x = -NW + 2*NW*ix/NX
            top = 1.07 - 0.156*(1-(x/NW)**2)   # 1.07 posts -> 0.914 centre
            z = 0.02 + (top-0.02)*iz/NZ
            verts.append((x, 0, z)); uvs.append((ix/NX, iz/NZ))
    for iz in range(NZ):
        for ix in range(NX):
            a = iz*(NX+1)+ix; faces.append((a, a+1, a+NX+2, a+NX+1))
    me = bpy.data.meshes.new("NetMesh"); me.from_pydata(verts, [], faces); me.update()
    uv = me.uv_layers.new(name="UVMap")
    for loop in me.loops: uv.data[loop.index].uv = uvs[loop.vertex_index]
    net = bpy.data.objects.new("Net", me); bpy.context.collection.objects.link(net)
    net.data.materials.append(net_mat)
    # white top tape following sag (segmented boxes)
    for ix in range(14):
        x0 = -NW + 2*NW*ix/14; x1 = -NW + 2*NW*(ix+1)/14
        def top(x): return 1.07 - 0.156*(1-(x/NW)**2)
        cyl_between(f"Tape{ix}", (x0,0,top(x0)), (x1,0,top(x1)), 0.032, 0.032, white, 8)
    for s in (-1,1):
        cyl_between(f"NetPost{s}", (s*NW,0,0), (s*NW,0,1.12), 0.055, 0.05, dark)
        sphere(f"PostCap{s}", (s*NW,0,1.13), (0.065,)*3, steel, 12, 8)
        box(f"PostBase{s}", (s*NW,0,0.05), (0.42,0.42,0.1), dark, bevel=0.03)
    box("CenterStrap", (0,0,0.46), (0.05,0.02,0.92), white)

    # backdrop fences + windscreens (no stands, no spectators)
    fence_mat = mat("Windscreen", (0.01,0.16,0.22), 0.95)
    fence2 = mat("Windscreen2", (0.02,0.24,0.14), 0.95)
    def fence(name, loc, dims, material):
        box(name, loc, dims, material)
        # posts
        n = int(max(dims[0], dims[1])//4)
        for i in range(n+1):
            t = -0.5 + i/max(n,1)
            if dims[0] > dims[1]:
                cyl_between(name+f"P{i}", (loc[0]+t*dims[0], loc[1], 0), (loc[0]+t*dims[0], loc[1], 3.4), 0.04, 0.04, steel, 8)
            else:
                cyl_between(name+f"P{i}", (loc[0], loc[1]+t*dims[1], 0), (loc[0], loc[1]+t*dims[1], 3.4), 0.04, 0.04, steel, 8)
    fence("FenceBack1", (0,-19.6,1.55), (24,0.12,3.1), fence_mat)
    fence("FenceBack2", (0, 19.6,1.55), (24,0.12,3.1), fence_mat)
    fence("FenceSide1", (-11.6,0,1.3), (0.12,39,2.6), fence2)
    fence("FenceSide2", ( 11.6,0,1.3), (0.12,39,2.6), fence2)

    # ad boards with text
    def board(name, loc, rot_z, text, bg, fg):
        b = box(name, loc, (7.5,0.16,1.0), mat(name+"bg", bg, 0.6), rot=(0,0,rot_z), bevel=0.02)
        from mathutils import Matrix
        facing = Vector((0, 1, 0)) if loc[1] < 0 else Vector((0, -1, 0))
        right = Vector((0,0,1)).cross(facing).normalized()
        bpy.ops.object.text_add(location=loc)
        t = bpy.context.object; t.name = name+"Text"; t.data.body = text
        t.data.align_x = 'CENTER'; t.data.align_y = 'CENTER'; t.data.size = 0.62
        t.data.extrude = 0.012
        basis = Matrix((right, Vector((0,0,1)), facing)).transposed()
        t.rotation_mode = 'QUATERNION'
        t.rotation_quaternion = basis.to_quaternion()
        t.location = Vector(loc) + Vector((0,0,0.02)) + facing*0.10
        bpy.ops.object.convert(target='MESH')
        finish(t, mat(name+"fg", fg, 0.5), smooth=False)
        return b
    lime, navy, pink = (0.72,0.92,0.18), (0.015,0.07,0.16), (0.95,0.30,0.48)
    board("BoardN1", (-4.2,-18.6,0.55), 0, "ICONIC TENNIS", navy, lime)
    board("BoardN2", ( 4.2,-18.6,0.55), 0, "ICONIC KREATION", lime, navy)
    board("BoardS1", (-4.2, 18.6,0.55), D(180), "ICONIC KREATION", pink, (1,1,1))
    board("BoardS2", ( 4.2, 18.6,0.55), D(180), "ICONIC TENNIS", navy, lime)

    # umpire chair (empty)
    chair_m = mat("ChairGreen", (0.02,0.28,0.16), 0.6)
    cx = -(DW+1.9)
    for dx, dy in ((-0.4,-0.4),(0.4,-0.4),(-0.4,0.4),(0.4,0.4)):
        cyl_between("ChairLeg", (cx+dx*1.4, dy*1.4, 0), (cx+dx, dy, 2.5), 0.035, 0.035, steel, 8)
    for i in range(5):
        box(f"ChairStep{i}", (cx-0.75+i*0.16, 0, 0.35+i*0.48), (0.34,0.8,0.05), steel)
    box("ChairSeat", (cx,0,2.55), (0.95,0.95,0.1), chair_m, bevel=0.03)
    box("ChairBack", (cx-0.45,0,3.05), (0.1,0.95,1.0), chair_m, bevel=0.03)
    cyl_between("ChairShadePole", (cx-0.4,0,2.6), (cx-0.4,0,3.9), 0.03, 0.03, steel, 8)
    bpy.ops.mesh.primitive_cone_add(vertices=18, radius1=1.25, radius2=0.06, depth=0.42,
                                    location=(cx-0.15,0,3.95))
    finish(bpy.context.object, mat("ShadeLime", lime, 0.8))
    bpy.context.object.name = "ChairShade"

    # player benches + towels/bags (no people)
    for s in (-1,1):
        bx = DW+2.1
        box(f"Bench{s}", (bx, s*2.2, 0.45), (0.55,2.6,0.09), mat("BenchWood",(0.32,0.19,0.09),0.8), bevel=0.02)
        for dy in (-1.05,1.05):
            box(f"BenchLeg{s}", (bx, s*2.2+dy, 0.21), (0.5,0.09,0.42), dark)
        box(f"Towel{s}", (bx, s*2.2-0.6, 0.53), (0.42,0.7,0.05), mat("Towel",(0.92,0.93,0.95),1), bevel=0.02)
        bag = sphere(f"KitBag{s}", (bx+0.15, s*2.2+0.85, 0.22), (0.30,0.55,0.22),
                     mat("Bag"+str(s), navy if s<0 else pink, 0.85), 18, 12)

    # floodlights (4)
    lamp_m = mat("LampFace", (1.0,0.97,0.82), 0.25)
    for sx in (-1,1):
        for sy in (-1,1):
            x, y = sx*13.5, sy*16.5
            cyl_between("FloodPole", (x,y,0), (x,y,11.5), 0.14, 0.10, dark, 10)
            head = box("FloodHead", (x*0.97,y*0.97,11.8), (2.4,0.22,1.15), dark,
                       rot=(D(18)*sy,0,math.atan2(-x,-y)+D(90)), bevel=0.04)
            for i in range(6):
                lx = x*0.97 + (i%3-1)*0.72*math.cos(math.atan2(-x,-y))
                ly = y*0.97 + (i%3-1)*0.72*math.sin(math.atan2(-x,-y))*-1
                sphere("Lamp", (lx, ly, 11.55+(i//3)*0.5), (0.20,0.20,0.10), lamp_m, 12, 8)

    # trees + hedges + distant low buildings (empty environment)
    trunk_m = mat("Trunk", (0.16,0.09,0.05), 1)
    leaf_m  = tex_mat("Leaves", noise_image("leaves",(0.10,0.42,0.16),0.55), 1, repeat=(3,3), bump=0.4)
    leaf2_m = tex_mat("Leaves2", noise_image("leaves2",(0.16,0.52,0.20),0.55), 1, repeat=(3,3), bump=0.4)
    tree_pos = [(-17,-14),(-18,2),(-16,15),(17,-15),(18,4),(16,16),(-9,-25),(8,-26),(-7,25),(10,26)]
    for i,(x,y) in enumerate(tree_pos):
        h = random.uniform(2.6,3.8)
        cyl_between(f"Trunk{i}", (x,y,0), (x+random.uniform(-.3,.3),y,h), 0.22, 0.13, trunk_m, 8)
        for j in range(4):
            r = random.uniform(1.5,2.5)
            s = sphere(f"Canopy{i}_{j}", (x+random.uniform(-1,1), y+random.uniform(-1,1),
                       h+r*0.75+random.uniform(-.3,.6)), (r, r, r*0.82),
                       leaf_m if j%2 else leaf2_m, 14, 10)
            # jitter verts for organic silhouette
            for v in s.data.vertices:
                v.co += Vector((random.uniform(-.12,.12),)*3) * r
    for s in (-1,1):
        hedge = box(f"Hedge{s}", (s*14.6, 0, 0.55), (1.1,30,1.1), leaf_m, bevel=0.35)
        for v in hedge.data.vertices:
            v.co.x += random.uniform(-.08,.08); v.co.z += random.uniform(-.06,.06)
    win_img = bpy.data.images.new("building_windows", 256, 256)
    px=[0.0]*(256*256*4)
    for y in range(256):
        for x in range(256):
            win = (x%32>6 and x%32<26 and y%32>8 and y%32<24)
            lit = ((x//32)*7+(y//32)*13)%5==0
            c = (0.75,0.82,0.88) if (win and lit) else (0.16,0.22,0.30) if win else (0.52,0.57,0.63)
            i=(y*256+x)*4; px[i:i+4]=[*c,1.0]
    win_img.pixels=px; win_img.pack()
    bld_m = tex_mat("Building", win_img, 0.9, repeat=(4,3), bump=0)
    bld2_m = tex_mat("Building2", win_img, 0.9, repeat=(5,3), bump=0)
    for i,(x,y,w,h) in enumerate([(-30,-34,16,13),(4,-40,20,17),(30,-32,14,10),
                                   (-32,30,15,11),(28,36,18,15)]):
        box(f"Building{i}", (x,y,h/2), (w,10,h), bld_m if i%2 else bld2_m)
    export_glb(os.path.join(ASSETS, "court.glb"))
    return bpy.context.scene

# ================= BALL =================
def build_ball():
    clear()
    # felt texture with curved seams drawn in equirect space
    size = 256
    img = bpy.data.images.new("ball_felt", size, size//2)
    px = [0.0]*(size*(size//2)*4)
    for y in range(size//2):
        v = y/(size//2)
        for x in range(size):
            u = x/size
            # two sine seams (classic tennis ball)
            seam = min(abs(v-(0.5+0.34*math.sin(2*math.pi*u))),
                       abs(v-(0.5-0.34*math.sin(2*math.pi*u))))
            grain = (random.random()-0.5)*0.09
            if seam < 0.022:
                c = (0.94,0.95,0.92)
            else:
                f = 1+grain
                c = (0.72*f, 0.95*f, 0.16*f)
            i = (y*size+x)*4; px[i:i+4] = [*c, 1.0]
    img.pixels = px; img.pack()
    m = tex_mat("BallFelt", img, 0.92, bump=0.0)
    bpy.ops.mesh.primitive_uv_sphere_add(segments=36, ring_count=24, radius=0.11)
    o = bpy.context.object; o.name = "TennisBall"
    finish(o, m)
    export_glb(os.path.join(ASSETS, "ball.glb"))

# ================= CHARACTERS =================
BONES = [
    # name, head, tail, parent
    ("hips",   (0,0,0.96), (0,0,1.14), None),
    ("spine",  (0,0,1.14), (0,0,1.32), "hips"),
    ("chest",  (0,0,1.32), (0,0,1.50), "spine"),
    ("neck",   (0,0,1.50), (0,0,1.60), "chest"),
    ("head",   (0,0,1.60), (0,0,1.86), "neck"),
    ("upper_arm.L", (-0.23,0,1.45), (-0.43,0.01,1.14), "chest"),
    ("forearm.L",   (-0.43,0.01,1.14), (-0.53,0.05,0.86), "upper_arm.L"),
    ("hand.L",      (-0.53,0.05,0.86), (-0.57,0.08,0.72), "forearm.L"),
    ("upper_arm.R", (0.23,0,1.45), (0.43,0.01,1.14), "chest"),
    ("forearm.R",   (0.43,0.01,1.14), (0.53,0.05,0.86), "upper_arm.R"),
    ("hand.R",      (0.53,0.05,0.86), (0.57,0.08,0.72), "forearm.R"),
    ("thigh.L", (-0.115,0,0.94), (-0.135,0.015,0.53), "hips"),
    ("shin.L",  (-0.135,0.015,0.53), (-0.145,-0.01,0.11), "thigh.L"),
    ("foot.L",  (-0.145,-0.01,0.11), (-0.145,0.19,0.035), "shin.L"),
    ("thigh.R", (0.115,0,0.94), (0.135,0.015,0.53), "hips"),
    ("shin.R",  (0.135,0.015,0.53), (0.145,-0.01,0.11), "thigh.R"),
    ("foot.R",  (0.145,-0.01,0.11), (0.145,0.19,0.035), "shin.R"),
]
JOINT = {b[0]: b[1] for b in BONES}
JOINT.update({b[0]+"_end": b[2] for b in BONES})

def skin(obj, armature, bone):
    vg = obj.vertex_groups.new(name=bone)
    vg.add(range(len(obj.data.vertices)), 1.0, 'REPLACE')
    mod = obj.modifiers.new("Armature", 'ARMATURE'); mod.object = armature
    obj.parent = armature
    return obj

def build_player(name, kit):
    clear()
    skin_m  = mat("Skin", kit["skin"], 0.46)
    shirt_m = mat("Shirt", kit["shirt"], 0.82)
    short_m = mat("Shorts", kit["shorts"], 0.85)
    shoe_m  = mat("Shoes", kit["shoes"], 0.5)
    hair_m  = mat("Hair", kit["hair"], 0.92)
    accent  = mat("Accent", kit["accent"], 0.7)
    white   = mat("White", (0.95,0.95,0.95), 0.8)
    dark    = mat("Dark", (0.02,0.02,0.025), 0.4)
    parts = []  # (obj, bone)
    def add(obj, bone): parts.append((obj, bone)); return obj
    def cap(n, p1, p2, r1, r2, m, bone):
        before = set(bpy.data.objects)
        capsule(n, p1, p2, r1, r2, m)
        for o in set(bpy.data.objects)-before: add(o, bone)
    def sph(n, loc, scale, m, bone, seg=20, rings=14, rot=(0,0,0)):
        return add(sphere(n, loc, scale, m, seg, rings, rot), bone)

    female = kit.get("skirt")
    shoulder_w = 0.198 if female else 0.228
    # torso: shirt lathe (waist -> chest -> shoulders -> neck)
    torso = lathe("Torso", [
        (0.88,0.158,0.112),(1.04,0.138,0.100),(1.18,0.152,0.108),
        (1.32,0.182,0.120),(1.43,shoulder_w,0.118),(1.51,0.142,0.100),(1.56,0.072,0.068)], shirt_m)
    add(torso, "chest")
    # chest stripe + collar
    add(torus("Stripe", (0,0,1.24), 0.172, 0.011, accent, scale=(1,0.68,1)), "spine")
    add(torus("Collar", (0,0,1.535), 0.082, 0.022, accent, scale=(1,0.85,1)), "chest")
    # pelvis / shorts / skirt
    pelvis = lathe("Pelvis", [(0.82,0.140,0.102),(0.91,0.165,0.118),(1.00,0.160,0.113),(1.05,0.148,0.104)], short_m)
    add(pelvis, "hips")
    if female:
        bpy.ops.mesh.primitive_cone_add(vertices=26, radius1=0.30, radius2=0.175, depth=0.30,
                                        location=(0,0,0.88))
        skirt = bpy.context.object; skirt.name = "Skirt"; skirt.scale.y = 0.82
        bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
        finish(skirt, shirt_m); add(skirt, "hips")
        add(torus("SkirtHem", (0,0,0.735), 0.298, 0.014, accent, scale=(1,0.82,1)), "hips")
    # neck + head
    cap("Neck", (0,0,1.48), (0,0,1.64), 0.052, 0.048, skin_m, "neck")
    sph("Head", (0,0.005,1.74), (0.098,0.106,0.122), skin_m, "head", 26, 18)
    sph("Jaw", (0,0.030,1.655), (0.074,0.078,0.068), skin_m, "head", 20, 14)
    sph("Nose", (0,0.118,1.715), (0.020,0.026,0.030), skin_m, "head", 12, 8)
    for s in (-1,1):
        sph("Ear", (s*0.096,0,1.735), (0.014,0.024,0.032), skin_m, "head", 10, 8)
        sph("Eye", (s*0.040,0.104,1.755), (0.0135,0.008,0.016), dark, "head", 10, 8)
        brow = box("Brow", (s*0.042,0.108,1.795), (0.042,0.010,0.011), hair_m, rot=(0,0,s*D(-8)))
        add(brow, "head")
    mouth = box("Mouth", (0,0.105,1.655), (0.040,0.008,0.009), mat("Lips",(0.45,0.16,0.14),0.6))
    add(mouth, "head")
    # hair
    if kit.get("cap"):
        sph("HairBack", (0,-0.026,1.78), (0.102,0.104,0.108), hair_m, "head", 22, 16)
        sph("Cap", (0,-0.006,1.82), (0.108,0.110,0.080), accent, "head", 22, 14)
        brim = sphere("CapBrim", (0,0.126,1.80), (0.082,0.074,0.010), accent, 20, 10)
        add(brim, "head")
        sph("CapButton", (0,-0.008,1.90), (0.022,0.022,0.014), shirt_m, "head", 10, 8)
    else:
        sph("Hair", (0,-0.028,1.77), (0.105,0.107,0.118), hair_m, "head", 24, 16)
        # ponytail: tapered chain down the back
        cap("Ponytail1", (0,-0.105,1.80), (0,-0.165,1.58), 0.045, 0.038, hair_m, "head")
        cap("Ponytail2", (0,-0.165,1.58), (0,-0.185,1.34), 0.038, 0.020, hair_m, "chest")
        sph("HairTie", (0,-0.108,1.805), (0.034,0.034,0.030), accent, "head", 12, 8)
        add(torus("Headband", (0,0.01,1.815), 0.108, 0.016, accent,
                  rot=(D(14),0,0), scale=(1,1.02,1)), "head")
    # arms
    for side, s in (("L",-1),("R",1)):
        sh, el, wr = JOINT[f"upper_arm.{side}"], JOINT[f"forearm.{side}"], JOINT[f"hand.{side}"]
        mid_up = Vector(sh).lerp(Vector(el), 0.42)
        cap(f"Sleeve.{side}", sh, tuple(mid_up), 0.066, 0.058, shirt_m, f"upper_arm.{side}")
        cap(f"UpperArm.{side}", tuple(mid_up), el, 0.062, 0.050, skin_m, f"upper_arm.{side}")
        cap(f"Forearm.{side}", el, wr, 0.052, 0.040, skin_m, f"forearm.{side}")
        band_p = Vector(el).lerp(Vector(wr), 0.78)
        cap(f"Wristband.{side}", tuple(Vector(el).lerp(Vector(wr),0.68)),
            tuple(Vector(el).lerp(Vector(wr),0.88)), 0.046, 0.044, accent, f"forearm.{side}")
        sph(f"Hand.{side}", JOINT[f"hand.{side}_end"], (0.034,0.040,0.056), skin_m, f"hand.{side}", 14, 10)
    # legs
    for side, s in (("L",-1),("R",1)):
        hip, knee, ank = JOINT[f"thigh.{side}"], JOINT[f"shin.{side}"], JOINT[f"foot.{side}"]
        shorts_end = Vector(hip).lerp(Vector(knee), 0.52 if not female else 0.30)
        cap(f"ShortLeg.{side}", (hip[0],hip[1],hip[2]+0.06), tuple(shorts_end),
            0.090, 0.080, short_m, f"thigh.{side}")
        cap(f"Thigh.{side}", tuple(shorts_end), knee, 0.078, 0.058, skin_m, f"thigh.{side}")
        cap(f"Shin.{side}", knee, ank, 0.058, 0.038, skin_m, f"shin.{side}")
        cap(f"Sock.{side}", tuple(Vector(knee).lerp(Vector(ank),0.72)),
            tuple(Vector(knee).lerp(Vector(ank),0.97)), 0.042, 0.040, white, f"shin.{side}")
        # shoe: rounded body + toe + sole + accent stripe
        shoe = box(f"Shoe.{side}", (ank[0], 0.028, 0.045), (0.088,0.250,0.072), shoe_m, bevel=0.030)
        add(shoe, f"foot.{side}")
        sph(f"ShoeToe.{side}", (ank[0],0.148,0.036), (0.042,0.042,0.032), shoe_m, f"foot.{side}", 14, 10)
        sole = box(f"Sole.{side}", (ank[0],0.032,0.013), (0.094,0.268,0.024), white, bevel=0.010)
        add(sole, f"foot.{side}")
        stripe = box(f"ShoeStripe.{side}", (ank[0]+s*0.047,0.025,0.055), (0.008,0.18,0.030), accent)
        add(stripe, f"foot.{side}")
    # racket in right hand, head up-forward in rest pose
    hand = Vector(JOINT["hand.R_end"])
    grip_top = hand + Vector((0.015,0.16,0.26))
    cap("RacketHandle", tuple(hand-Vector((0.005,0.02,0.10))), tuple(grip_top),
        0.020, 0.018, dark, "hand.R")
    cap("RacketGrip", tuple(hand-Vector((0.005,0.05,0.08))),
        tuple(hand+Vector((0.008,0.10,0.15))), 0.024, 0.023, accent, "hand.R")
    rim_c = grip_top + Vector((0.01,0.14,0.205))
    for s in (-1,1):
        cap("RacketThroat", tuple(grip_top), tuple(rim_c+Vector((s*0.10,-0.055,-0.175))),
            0.011, 0.011, dark, "hand.R")
    rim_m = mat("RacketFrame", kit["racket"], 0.32, 0.55)
    rim = torus("RacketRim", tuple(rim_c), 0.185, 0.0145, rim_m, rot=(D(52),0,0), scale=(0.88,1.30,1))
    add(rim, "hand.R")
    # strings: alpha grid disc
    s_img = bpy.data.images.new("strings", 128, 128, alpha=True)
    px = [0.0]*(128*128*4)
    for y in range(128):
        for x in range(128):
            on = (x % 9 < 1) or (y % 9 < 1)
            i = (y*128+x)*4; px[i:i+4] = [0.95,0.96,0.97, 0.9 if on else 0.0]
    s_img.pixels = px; s_img.pack()
    s_mat = bpy.data.materials.new("Strings"); s_mat.use_nodes = True
    b = s_mat.node_tree.nodes["Principled BSDF"]
    t = s_mat.node_tree.nodes.new("ShaderNodeTexImage"); t.image = s_img
    s_mat.node_tree.links.new(t.outputs["Color"], b.inputs["Base Color"])
    s_mat.node_tree.links.new(t.outputs["Alpha"], b.inputs["Alpha"])
    s_mat.surface_render_method = 'DITHERED'
    bpy.ops.mesh.primitive_circle_add(vertices=30, radius=0.180, fill_type='NGON',
                                      location=tuple(rim_c), rotation=(D(52),0,0))
    strings = bpy.context.object; strings.name = "RacketStrings"
    strings.scale = (0.88, 1.30, 1)
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    strings.data.materials.append(s_mat); add(strings, "hand.R")

    # ---- armature ----
    arm_data = bpy.data.armatures.new(name+"Rig")
    arm = bpy.data.objects.new(name+"Rig", arm_data)
    bpy.context.collection.objects.link(arm)
    bpy.context.view_layer.objects.active = arm
    bpy.ops.object.mode_set(mode='EDIT')
    for bname, head, tail, parent in BONES:
        eb = arm_data.edit_bones.new(bname)
        eb.head, eb.tail = head, tail
        if parent:
            eb.parent = arm_data.edit_bones[parent]
            eb.use_connect = (Vector(head) == Vector(JOINT[parent+"_end"]))
    bpy.ops.object.mode_set(mode='OBJECT')
    for obj, bone in parts:
        skin(obj, arm, bone)
    make_animations(arm)
    # rest pose = ready stance frame 1 of Ready action handled in game by mixer
    export_glb(os.path.join(ASSETS, name + ".glb"))
    return arm

# Pose keyframes. Bone local axes (measured): limb X+ swings forward/up,
# forearm X+ flexes, thigh X+ forward, shin X- knee bend, torso X- lean
# forward, torso Y twist, arm Z- (R) / Z+ (L) moves arm out to the side.
def make_animations(arm):
    for pb in arm.pose.bones:
        pb.rotation_mode = 'XYZ'
    def action(name, keys, hips_loc=None):
        act = bpy.data.actions.new(name)
        arm.animation_data_create(); arm.animation_data.action = act
        bones = set()
        for f, pose in keys.items(): bones.update(pose.keys())
        for frame, pose in keys.items():
            for bname in bones:
                pb = arm.pose.bones[bname]
                rx, ry, rz = pose.get(bname, (0,0,0))
                pb.rotation_euler = Euler((D(rx), D(ry), D(rz)))
                pb.keyframe_insert("rotation_euler", frame=frame)
            if hips_loc:
                pb = arm.pose.bones["hips"]
                pb.location = hips_loc.get(frame, (0,0,0))
                pb.keyframe_insert("location", frame=frame)
        for fc in act.fcurves:
            for kp in fc.keyframe_points:
                kp.interpolation = 'BEZIER'; kp.handle_left_type = kp.handle_right_type = 'AUTO_CLAMPED'
        return act
    ready = {"upper_arm.R":(14,0,18), "forearm.R":(40,0,0),
             "upper_arm.L":(14,0,-18), "forearm.L":(46,0,0),
             "thigh.R":(24,0,-8), "shin.R":(-36,0,0), "foot.R":(14,0,0),
             "thigh.L":(24,0,8), "shin.L":(-36,0,0), "foot.L":(14,0,0),
             "chest":(-13,0,0), "head":(9,0,0)}
    action("Ready", {1: ready,
                     8: {**ready, "thigh.R":(15,0,-9),"shin.R":(-22,0,0),
                          "thigh.L":(15,0,9),"shin.L":(-22,0,0),
                          "upper_arm.R":(26,0,16),"upper_arm.L":(26,0,-16)},
                     16: ready,
                     24: {**ready, "thigh.R":(15,0,-9),"shin.R":(-22,0,0),
                          "thigh.L":(15,0,9),"shin.L":(-22,0,0)},
                     32: ready},
           hips_loc={1:(0,0,-0.075), 8:(0,0,-0.028), 16:(0,0,-0.075),
                     24:(0,0,-0.028), 32:(0,0,-0.075)})
    idle1 = {**ready, "upper_arm.R":(18,0,-9), "forearm.R":(26,0,0),
             "upper_arm.L":(16,0,11), "forearm.L":(28,0,0),
             "thigh.R":(7,0,-4), "shin.R":(-11,0,0),
             "thigh.L":(7,0,4), "shin.L":(-11,0,0), "chest":(-5,0,0)}
    idle2 = {**idle1, "upper_arm.R":(22,0,-10), "forearm.R":(32,0,0),
             "upper_arm.L":(20,0,12), "forearm.L":(34,0,0),
             "thigh.R":(11,0,-4), "shin.R":(-17,0,0),
             "thigh.L":(11,0,4), "shin.L":(-17,0,0), "chest":(-8,0,0)}
    action("Idle", {1: idle1, 24: idle2, 48: idle1},
           hips_loc={1:(0,0,-0.02), 24:(0,0,-0.055), 48:(0,0,-0.02)})
    def run_pose(ph):
        s = math.sin(ph); c = math.cos(ph)
        return {"hips":(-7, s*10, 0), "spine":(-8,-s*8,0), "chest":(-11,-s*12,0), "head":(13,0,0),
                "thigh.R":(48*s+6,0,-3), "shin.R":(-(max(0,-c)*92+14),0,0), "foot.R":(-s*22+8,0,0),
                "thigh.L":(-48*s+6,0,3), "shin.L":(-(max(0,c)*92+14),0,0), "foot.L":(s*22+8,0,0),
                "upper_arm.R":(-26*s+26,0,-12), "forearm.R":(58+10*s,0,0),
                "upper_arm.L":(44*s+20,0,15), "forearm.L":(66-16*s,0,0)}
    action("Run", {1+i*4: run_pose(i*math.pi/2) for i in range(5)},
           hips_loc={1+i*4: (0,0,-0.03+0.045*abs(math.sin(i*math.pi/2))) for i in range(5)})
    action("Forehand", {
        1: {**ready, "chest":(-8,-36,0), "hips":(-5,-20,0),
            "upper_arm.R":(16,0,-52), "forearm.R":(34,0,0),
            "upper_arm.L":(52,0,26), "forearm.L":(38,0,0),
            "thigh.R":(20,0,-9), "shin.R":(-28,0,0), "thigh.L":(11,0,7), "shin.L":(-18,0,0)},
        7: {**ready, "chest":(-11,8,0), "hips":(-6,5,0),
            "upper_arm.R":(78,0,-24), "forearm.R":(14,0,0),
            "upper_arm.L":(34,0,20), "forearm.L":(50,0,0),
            "thigh.R":(15,0,-7), "shin.R":(-22,0,0), "thigh.L":(18,0,6), "shin.L":(-26,0,0)},
        13: {**ready, "chest":(-13,40,-6), "hips":(-6,24,0),
             "upper_arm.R":(104,0,38), "forearm.R":(72,0,0),
             "upper_arm.L":(20,0,40), "forearm.L":(62,0,0),
             "thigh.R":(9,0,-5), "shin.R":(-14,0,0), "thigh.L":(22,0,8), "shin.L":(-32,0,0)},
        22: ready},
        hips_loc={1:(0,0,-0.07), 7:(0,0,-0.04), 13:(0,0,-0.02), 22:(0,0,-0.045)})
    action("Backhand", {
        1: {**ready, "chest":(-8,38,0), "hips":(-5,20,0),
            "upper_arm.R":(50,0,34), "forearm.R":(28,0,0),
            "upper_arm.L":(46,0,-4), "forearm.L":(32,0,0),
            "thigh.L":(20,0,9), "shin.L":(-28,0,0), "thigh.R":(11,0,-7), "shin.R":(-18,0,0)},
        7: {**ready, "chest":(-11,-6,0), "hips":(-6,-4,0),
            "upper_arm.R":(84,0,12), "forearm.R":(10,0,0),
            "upper_arm.L":(68,0,-18), "forearm.L":(18,0,0),
            "thigh.L":(16,0,7), "shin.L":(-24,0,0), "thigh.R":(16,0,-6), "shin.R":(-24,0,0)},
        13: {**ready, "chest":(-13,-42,6), "hips":(-6,-24,0),
             "upper_arm.R":(98,0,-44), "forearm.R":(54,0,0),
             "upper_arm.L":(90,0,-52), "forearm.L":(42,0,0),
             "thigh.L":(9,0,5), "shin.L":(-14,0,0), "thigh.R":(22,0,-8), "shin.R":(-32,0,0)},
        22: ready},
        hips_loc={1:(0,0,-0.07), 7:(0,0,-0.04), 13:(0,0,-0.02), 22:(0,0,-0.045)})
    action("Serve", {
        1: {**ready, "upper_arm.L":(34,0,12), "forearm.L":(38,0,0),
            "upper_arm.R":(24,0,-14), "forearm.R":(32,0,0), "chest":(-6,0,0)},
        10: {**ready, "upper_arm.L":(172,0,8), "forearm.L":(6,0,0),
             "upper_arm.R":(122,0,-44), "forearm.R":(98,0,0),
             "chest":(10,-26,-7), "hips":(5,-15,0), "head":(28,0,0),
             "thigh.R":(26,0,-8), "shin.R":(-42,0,0), "thigh.L":(20,0,6), "shin.L":(-34,0,0)},
        15: {**ready, "upper_arm.L":(100,0,24), "forearm.L":(56,0,0),
             "upper_arm.R":(182,0,-6), "forearm.R":(8,0,0),
             "chest":(-16,18,4), "hips":(-7,11,0), "head":(9,0,0),
             "thigh.R":(-14,0,-6), "shin.R":(-26,0,0), "thigh.L":(24,0,6), "shin.L":(-18,0,0)},
        21: {**ready, "upper_arm.L":(40,0,32), "forearm.L":(62,0,0),
             "upper_arm.R":(64,0,36), "forearm.R":(68,0,0),
             "chest":(-22,32,0), "hips":(-11,17,0),
             "thigh.R":(34,0,-8), "shin.R":(-48,0,0), "thigh.L":(-10,0,6), "shin.L":(-32,0,0)},
        30: ready},
        hips_loc={1:(0,0,-0.03), 10:(0,0,-0.11), 15:(0,0,0.14), 21:(0,0.16,-0.06), 30:(0,0,-0.045)})
    cel = {**ready, "upper_arm.R":(176,0,-22), "forearm.R":(10,0,0),
           "upper_arm.L":(172,0,24), "forearm.L":(14,0,0),
           "chest":(7,0,0), "head":(18,0,0),
           "thigh.R":(18,0,-7), "shin.R":(-24,0,0), "thigh.L":(18,0,7), "shin.L":(-24,0,0)}
    action("Celebrate", {1: ready, 8: cel,
                         16: {**cel, "upper_arm.R":(164,0,-32), "forearm.R":(28,0,0),
                              "upper_arm.L":(162,0,34), "forearm.L":(30,0,0), "chest":(5,10,0)},
                         24: {**cel, "chest":(7,-10,0)}, 34: ready},
           hips_loc={1:(0,0,-0.04), 8:(0,0,0.10), 16:(0,0,-0.05), 24:(0,0,0.10), 34:(0,0,-0.04)})

KITS = {
    "player_male":   dict(skin=(0.30,0.16,0.07), shirt=(0.24,0.60,0.04), shorts=(0.02,0.06,0.14),
                          shoes=(0.95,0.95,0.95), hair=(0.015,0.012,0.01), accent=(0.02,0.06,0.14),
                          racket=(0.24,0.60,0.04), cap=True),
    "player_female": dict(skin=(0.88,0.62,0.44), shirt=(0.82,0.16,0.33), shorts=(0.96,0.96,0.96),
                          shoes=(1.0,0.80,0.30), hair=(0.10,0.05,0.02), accent=(0.96,0.96,0.96),
                          racket=(0.82,0.16,0.33), skirt=True, ponytail=True),
}

def preview():
    """Render court + both players (Ready/Serve poses) for visual QA."""
    build_court()
    # import player GLBs back in for the preview scene
    for name, x, y, rz in (("player_male", 0.8, 12.4, D(180)), ("player_female", -0.8, -12.4, 0)):
        bpy.ops.import_scene.gltf(filepath=os.path.join(ASSETS, name+".glb"))
        roots = [o for o in bpy.context.selected_objects if o.parent is None]
        for r in roots:
            r.location = (x, y, 0); r.rotation_euler.z += rz
    bpy.ops.import_scene.gltf(filepath=os.path.join(ASSETS, "ball.glb"))
    for o in bpy.context.selected_objects:
        if o.parent is None: o.location = (1.15, 11.9, 0.55); o.scale = (1,1,1)
    scene = bpy.context.scene
    scene.render.engine = 'CYCLES'; scene.cycles.samples = 24
    scene.cycles.device = 'CPU'; scene.cycles.use_denoising = True
    scene.render.resolution_x, scene.render.resolution_y = 960, 640
    world = bpy.data.worlds.new("W"); scene.world = world; world.use_nodes = True
    bg = world.node_tree.nodes["Background"]
    bg.inputs[0].default_value = (0.35,0.55,0.85,1); bg.inputs[1].default_value = 0.85
    bpy.ops.object.light_add(type='SUN', location=(18,10,30))
    sun = bpy.context.object; sun.data.energy = 3.2
    sun.rotation_euler = (D(48), D(12), D(35))
    bpy.ops.object.camera_add(location=(10.5, 21.5, 7.5))
    cam = bpy.context.object; scene.camera = cam
    direction = Vector((0,-2,0.8)) - cam.location
    cam.rotation_euler = direction.to_track_quat('-Z','Y').to_euler()
    cam.data.lens = 42
    scene.render.filepath = os.path.join(DOCS, "blender-court-preview.png")
    bpy.ops.render.render(write_still=True)
    # close-up of male player
    cam.location = (3.4, 16.8, 1.7)
    direction = Vector((0.8,12.4,1.0)) - cam.location
    cam.rotation_euler = direction.to_track_quat('-Z','Y').to_euler()
    cam.data.lens = 55
    scene.render.filepath = os.path.join(DOCS, "blender-player-preview.png")
    bpy.ops.render.render(write_still=True)
    print("PREVIEWS DONE")

if __name__ == "__main__":
    import sys
    args = sys.argv[sys.argv.index("--")+1:] if "--" in sys.argv else []
    build_court(); build_ball()
    for name, kit in KITS.items(): build_player(name, kit)
    if "preview" in args: preview()
    print("ALL ASSETS DONE")
