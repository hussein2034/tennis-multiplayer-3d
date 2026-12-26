import bpy, os, math
from mathutils import Vector
ROOT=os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
def clear():
    bpy.ops.object.select_all(action='SELECT'); bpy.ops.object.delete()
for idx,(clip,frame) in enumerate([("Ready",8),("Forehand",10),("Serve",13),("Run",5)]):
    clear()
    bpy.ops.import_scene.gltf(filepath=os.path.join(ROOT,"assets","player_male.glb"))
    arm=[o for o in bpy.context.scene.objects if o.type=='ARMATURE'][0]
    act=bpy.data.actions.get(clip)
    arm.animation_data_create(); arm.animation_data.action=act
    bpy.context.scene.frame_set(frame)
    # ground + light + camera (player faces +Y)
    bpy.ops.mesh.primitive_plane_add(size=8, location=(0,0,0))
    g=bpy.context.object; m=bpy.data.materials.new("g"); m.use_nodes=True
    m.node_tree.nodes["Principled BSDF"].inputs["Base Color"].default_value=(0.05,0.2,0.5,1)
    g.data.materials.append(m)
    bpy.ops.object.light_add(type='SUN', location=(4,5,7))
    bpy.context.object.data.energy=3.5
    bpy.context.object.rotation_euler=(math.radians(50),math.radians(10),math.radians(30))
    bpy.ops.object.camera_add(location=(2.6,3.6,1.55))
    cam=bpy.context.object; bpy.context.scene.camera=cam
    cam.rotation_euler=(Vector((0,0,0.95))-cam.location).to_track_quat('-Z','Y').to_euler()
    cam.data.lens=55
    sc=bpy.context.scene; sc.render.engine='CYCLES'; sc.cycles.samples=16
    sc.render.resolution_x,sc.render.resolution_y=520,620
    w=bpy.data.worlds.new("W"); sc.world=w; w.use_nodes=True
    w.node_tree.nodes["Background"].inputs[0].default_value=(0.4,0.6,0.9,1)
    sc.render.filepath=os.path.join(ROOT,"docs",f"blender-pose-{clip.lower()}.png")
    bpy.ops.render.render(write_still=True)
    print("POSE",clip)
