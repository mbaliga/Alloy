"""Every setting the app writes for the native engine exists there under that name, with values the engine knows."""
import os
import re
import shutil
import subprocess
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
ENGINE = ROOT / "app/src/main/jni/libslic3r/PrintConfig.cpp"
PROFILES = sorted((ROOT / "app/src/main/assets/profiles").glob("*.json"))
DEFAULT = ROOT / "app/src/main/assets/profiles/a1-mini-0.4-pla-basic.json"

# Older names of settings, kept beside the name that the engine reads. It drops them, so the second name has to be there too.
OLDER = {
    "arc_fitting": "enable_arc_fitting", "bed_temperature": "cool_plate_temp", "bottom_fill_pattern": "bottom_surface_pattern",
    "bottom_solid_layers": "bottom_shell_layers", "bottom_solid_min_thickness": "bottom_shell_thickness", "bridge_flow_ratio": "bridge_flow",
    "deretract_speed": "deretraction_speed", "dont_support_bridges": "bridge_no_support",
    "enable_dynamic_overhang_speeds": "enable_overhang_speed", "external_perimeter_acceleration": "outer_wall_acceleration",
    "external_perimeter_extrusion_width": "outer_wall_line_width", "external_perimeter_speed": "outer_wall_speed",
    "extrusion_multiplier": "filament_flow_ratio", "extrusion_width": "line_width", "fan_below_layer_time": "fan_cooling_layer_time",
    "fill_angle": "infill_direction", "fill_density": "sparse_infill_density", "fill_pattern": "sparse_infill_pattern",
    "first_layer_acceleration": "initial_layer_acceleration", "first_layer_bed_temperature": "cool_plate_temp_initial_layer",
    "first_layer_extrusion_width": "initial_layer_line_width", "first_layer_height": "initial_layer_print_height",
    "first_layer_speed": "initial_layer_speed", "first_layer_temperature": "nozzle_temperature_initial_layer",
    "gap_fill_speed": "gap_infill_speed", "infill_acceleration": "sparse_infill_acceleration",
    "infill_extrusion_width": "sparse_infill_line_width", "infill_overlap": "infill_wall_overlap", "infill_speed": "sparse_infill_speed",
    "ironing": "ironing_type", "ironing_flowrate": "ironing_flow", "max_volumetric_speed": "filament_max_volumetric_speed",
    "min_print_speed": "slow_down_min_speed", "overhang_speed_0": "overhang_1_4_speed", "overhang_speed_1": "overhang_2_4_speed",
    "overhang_speed_2": "overhang_3_4_speed", "overhang_speed_3": "overhang_4_4_speed", "perimeter_acceleration": "inner_wall_acceleration",
    "perimeter_extrusion_width": "inner_wall_line_width", "perimeter_generator": "wall_generator", "perimeter_speed": "inner_wall_speed",
    "perimeters": "wall_loops", "retract_before_travel": "retraction_minimum_travel", "retract_layer_change": "retract_when_changing_layer",
    "retract_length": "filament_retraction_length", "retract_lift": "filament_z_hop", "retract_speed": "filament_retraction_speed",
    "skirts": "skirt_loops", "slowdown_below_layer_time": "slow_down_layer_time", "solid_infill_below_area": "minimum_sparse_infill_area",
    "solid_infill_extrusion_width": "internal_solid_infill_line_width", "solid_infill_speed": "internal_solid_infill_speed",
    "spiral_vase": "spiral_mode", "support_material": "enable_support", "support_material_auto": "support_type",
    "support_material_bottom_contact_distance": "support_bottom_z_distance",
    "support_material_bottom_interface_layers": "support_interface_bottom_layers", "support_material_buildplate_only": "support_on_build_plate_only",
    "support_material_contact_distance": "support_top_z_distance", "support_material_extrusion_width": "support_line_width",
    "support_material_interface_layers": "support_interface_top_layers", "support_material_interface_pattern": "support_interface_pattern",
    "support_material_interface_spacing": "support_interface_spacing", "support_material_interface_speed": "support_interface_speed",
    "support_material_pattern": "support_base_pattern", "support_material_spacing": "support_base_pattern_spacing",
    "support_material_speed": "support_speed", "support_material_style": "support_style", "support_material_threshold": "support_threshold_angle",
    "support_material_xy_spacing": "support_object_xy_distance", "support_tree_angle": "tree_support_branch_angle_organic",
    "support_tree_branch_diameter": "tree_support_branch_diameter", "support_tree_branch_diameter_double_wall": "tree_support_wall_count",
    "support_tree_branch_diameter_organic": "tree_support_branch_diameter_organic",
    "support_tree_branch_distance_organic": "tree_support_branch_distance_organic", "temperature": "nozzle_temperature",
    "thin_walls": "detect_thin_wall", "top_fill_pattern": "top_surface_pattern", "top_infill_extrusion_width": "top_surface_line_width",
    "top_one_perimeter_type": "only_one_wall_top", "top_solid_infill_acceleration": "top_surface_acceleration",
    "top_solid_infill_speed": "top_surface_speed", "top_solid_layers": "top_shell_layers", "top_solid_min_thickness": "top_shell_thickness",
    **{f"machine_max_feedrate_{axis}": f"machine_max_speed_{axis}" for axis in "xyze"},
}
# The app hands the engine one object at a time and wants text, so these two say nothing; the third is the printer's own mode.
WITHOUT_EFFECT = {"complete_objects": "0", "binary_gcode": "0", "silent_mode": "0"}


class Engine:
    """The options of the engine as its own source defines them."""

    def __init__(self, text):
        text = re.sub(r"//[^\n]*|/\*.*?\*/", "", text, flags=re.S)
        maps = {name: set(re.findall(r'\{\s*"([^"]*)"\s*,', body))
                for name, body in re.findall(r"s_keys_map_(\w+)\s*=?\s*\{(.*?)\n\s*\};", text, re.S)}
        self.values, self.options = {}, set()
        marks = list(re.finditer(r'add(?:_nullable)?\(\s*"(\w+)"\s*,\s*(\w+)', text))
        for mark, after in zip(marks, marks[1:] + [None]):
            self.options.add(mark[1])
            body = text[mark.end():after.start() if after else mark.end() + 4000]
            keys = re.search(r"enum_keys_map\s*=\s*&(?:ConfigOptionEnum<|s_keys_map_)(\w+)", body)
            if mark[2] in ("coEnum", "coEnums") and keys and maps.get(keys[1]):
                self.values[mark[1]] = maps[keys[1]]
        for axis in "xyze":
            self.options.update(f"machine_max_{what}_{axis}" for what in re.findall(r'add\("machine_max_(\w+)_" \+ axis\.name', text))
        # What a filament may say about pulling back, declared from the printer's own settings.
        for name in re.findall(r'"(\w+)"', re.search(r"filament_extruder_override_keys\s*=?\s*\{(.*?)\};", text, re.S)[1]):
            self.options.add(name)
            if name.removeprefix("filament_") in self.values:
                self.values[name] = self.values[name.removeprefix("filament_")]
        legacy = text[text.index("void PrintConfigDef::handle_legacy("):text.index("void PrintConfigDef::handle_legacy_composite(")]
        self.renamed = {}
        for names, body in re.findall(r"if\s*\(((?:[^{}])*?)\)\s*\{([^{}]*)", legacy):
            to = re.search(r'opt_key\s*=\s*"(\w+)"', body)
            if to and "value" not in names:
                for name in re.findall(r'opt_key\s*==\s*"(\w+)"', names):
                    self.renamed[name] = to[1]
        self.dropped = set(re.findall(r'"(\w+)"', legacy[legacy.index("ignore = {"):legacy.index("};", legacy.index("ignore = {"))]))

    def reads(self, key):
        key = self.renamed.get(key, key)
        return key if key in self.options and key not in self.dropped else None


@unittest.skipUnless(shutil.which("javac") and shutil.which("java"), "needs a Java compiler")
class NativeOptionsTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.engine = Engine(ENGINE.read_text(encoding="utf-8", errors="replace"))
        cls.out = tempfile.TemporaryDirectory()
        cls.env = {k: v for k, v in os.environ.items() if k != "JAVA_TOOL_OPTIONS"}
        source = ROOT / "parity/java"
        done = subprocess.run(["javac", "-nowarn", "-d", cls.out.name, "-sourcepath", os.pathsep.join([str(ROOT / "app/src/main/java"), str(source / "stubs"), str(source)]),
                               str(source / "com/mbaliga/alloy/NativeConfigCheck.java")], capture_output=True, text=True, env=cls.env)
        if done.returncode:
            raise AssertionError(done.stderr)

    @classmethod
    def tearDownClass(cls):
        cls.out.cleanup()

    def written(self, *changes, profile=DEFAULT):
        with tempfile.TemporaryDirectory() as folder:
            target = Path(folder, "config.ini")
            done = subprocess.run(["java", "-cp", self.out.name, "com.mbaliga.alloy.NativeConfigCheck", str(profile), str(target), *changes],
                                  capture_output=True, text=True, env=self.env)
            self.assertEqual(done.returncode, 0, done.stderr)
            return dict(line.split(" = ", 1) for line in target.read_text(encoding="utf-8").splitlines())

    def values(self, settings, key):
        """What the engine makes of a setting that it chooses from a list."""
        name = self.engine.reads(key)
        value = settings[key]
        return name, [v.strip('"') for v in ([value] if value in self.engine.values[name] else value.split(","))]

    def check(self, settings, about):
        for key in settings:
            with self.subTest(profile=about, setting=key):
                if key in WITHOUT_EFFECT:
                    self.assertEqual(settings[key], WITHOUT_EFFECT[key])
                elif key in OLDER:
                    self.assertIn(OLDER[key], settings, "the engine drops this name and nothing says the same under its own")
                    self.assertIsNotNone(self.engine.reads(OLDER[key]), OLDER[key])
                else:
                    name = self.engine.reads(key)
                    self.assertIsNotNone(name, "the engine does not know this setting")
                    if name in self.engine.values:
                        for value in self.values(settings, key)[1]:
                            self.assertIn(value, self.engine.values[name])

    def test_the_engine_was_read(self):
        self.assertGreater(len(self.engine.options), 700)
        self.assertEqual(self.engine.values["seam_position"], {"nearest", "aligned", "aligned_back", "back", "random"})
        self.assertIsNone(self.engine.reads("min_fan_speed"))
        self.assertEqual(self.engine.reads("bed_shape"), "printable_area")

    def test_every_setting_of_every_profile_exists_in_the_engine(self):
        for profile in PROFILES:
            self.check(self.written(profile=profile), profile.stem)

    def test_every_choice_on_the_recipe_screen_exists_in_the_engine(self):
        screen = (ROOT / "app/src/main/java/com/mbaliga/alloy/MainActivity.java").read_text(encoding="utf-8")
        groups = re.findall(r'choiceGroup\(new String\[\]\[\]\{((?:(?!choiceGroup).)*?)\}, nativeSetting\(config, "(\w+)"', screen, re.S)
        groups += [(body, "support_material_style") for body in re.findall(r'choiceGroup\(new String\[\]\[\]\{(.*?)\}, supportStyleValue\)', screen)]
        groups += [(body, "curr_bed_type") for body in re.findall(r'choiceGroup\(new String\[\]\[\]\{((?:(?!choiceGroup).)*?)\}, currentBuildPlate\)', screen, re.S)]
        self.assertEqual({key for _, key in groups}, {"top_fill_pattern", "bottom_fill_pattern", "seam_position", "support_material_style", "curr_bed_type"})
        seen = 0
        for body, key in groups:
            for choice in re.findall(r"\{([^{}]*)\}?", body):
                for value in re.findall(r'"([^"]*)"|BuildPlate\.(DEFAULT)', choice)[1:2]:
                    value = value[0] or "Hot Plate"
                    seen += 1
                    self.check(self.written(f"{key}={value}", "supports=1"), f"{key} {value}")
        self.assertGreaterEqual(seen, 17)

    def test_the_engine_heats_the_plate_that_was_chosen(self):
        for plate, engine, key in (("Hot Plate", "High Temp Plate", "hot"), ("Smooth PEI Plate / High Temp Plate", "High Temp Plate", "hot"), ("Cool Plate", "Cool Plate", "cool"),
                                   ("SuperTack Plate", "Supertack Plate", "supertack"), ("Textured PEI Plate", "Textured PEI Plate", "textured"),
                                   ("Textured Cool Plate", "Textured Cool Plate", "textured_cool"), ("Engineering Plate", "Engineering Plate", "eng")):
            settings = self.written(f"curr_bed_type={plate}", f"{key}_plate_temp=52", f"{key}_plate_temp_initial_layer=57")
            self.assertEqual((settings["curr_bed_type"], settings[f"{key}_plate_temp"], settings[f"{key}_plate_temp_initial_layer"]), (engine, "52", "57"))
            self.assertIn("M190 S57", settings["machine_start_gcode"])

    def test_the_seam_goes_where_the_recipe_says(self):
        for value, engine in (("rear", "back"), ("back", "back"), ("random", "random"), ("aligned", "aligned"), ("nearest", "nearest")):
            self.assertEqual(self.written(f"seam_position={value}")["seam_position"], engine)

    def test_ironing_is_switched_on_and_off(self):
        for value, engine in (("1", "top"), ("0", "no ironing"), ("topmost", "topmost"), ("solid", "solid")):
            self.assertEqual(self.written(f"ironing={value}")["ironing_type"], engine)

    def test_the_fan_range_reaches_the_engine(self):
        settings = self.written("fan=35")
        self.assertEqual((float(settings["fan_min_speed"]), float(settings["fan_max_speed"])), (35, 45))

    def test_the_typed_flow_limit_reaches_the_filament(self):
        self.assertEqual(self.written()["filament_max_volumetric_speed"], "21")
        self.assertEqual(float(self.written("max volumetric speed=9.5")["filament_max_volumetric_speed"]), 9.5)


if __name__ == "__main__":
    unittest.main()
