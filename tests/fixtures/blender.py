# Writes the fixtures only Blender can make. blender --background --factory-startup --python blender.py -- outdir
import bpy, sys
out = sys.argv[sys.argv.index("--") + 1]
bpy.ops.object.select_all(action="SELECT"); bpy.ops.object.delete()
bpy.ops.mesh.primitive_uv_sphere_add(radius=0.5, segments=32, ring_count=16); bpy.context.object.name = "Ball"
bpy.ops.mesh.primitive_cube_add(size=1, location=(1.5, 0, 0)); bpy.context.object.name = "Block"
def attempt(name, f):
    try: f(); print("FIXTURE", name)
    except Exception as e: print("FIXTURE-FAILED", name, e)
attempt("fbx", lambda: bpy.ops.export_scene.fbx(filepath=out + "/pair.fbx"))
attempt("abc", lambda: bpy.ops.wm.alembic_export(filepath=out + "/pair.abc", as_background_job=False))
attempt("usdc", lambda: bpy.ops.wm.usd_export(filepath=out + "/pair.usdc"))
attempt("usda", lambda: bpy.ops.wm.usd_export(filepath=out + "/pair.usda"))
attempt("glb-draco", lambda: bpy.ops.export_scene.gltf(filepath=out + "/draco.glb", export_draco_mesh_compression_enable=True))
attempt("blend", lambda: bpy.ops.wm.save_as_mainfile(filepath=out + "/pair.blend"))
# A rigged, animated column.
bpy.ops.object.select_all(action="SELECT"); bpy.ops.object.delete()
bpy.ops.object.armature_add(location=(0, 0, 0)); arm = bpy.context.object
bpy.ops.mesh.primitive_cylinder_add(radius=0.2, depth=1, location=(0, 0, 0.5)); col = bpy.context.object; col.name = "Figure"
col.select_set(True); arm.select_set(True); bpy.context.view_layer.objects.active = arm
bpy.ops.object.parent_set(type="ARMATURE_AUTO")
b = arm.pose.bones[0]; b.rotation_mode = "XYZ"
b.keyframe_insert("rotation_euler", frame=1); b.rotation_euler = (1.2, 0, 0); b.keyframe_insert("rotation_euler", frame=48)
attempt("rigged", lambda: bpy.ops.export_scene.gltf(filepath=out + "/rigged.glb"))
