"""The Linux tool opens what the app itself writes, and sliced files the way OrcaSlicer and Bambu Studio lay them out."""
import hashlib
import json
import os
import shutil
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock
from zipfile import ZipFile

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from tools import alloy_linux  # noqa: E402

PROFILE = ROOT / "app/src/main/assets/profiles/a1-mini-0.4-pla-basic.json"


def rewritten(source, target, change):
    """A copy of a ZIP file in which `change` has the last word on each entry: other bytes, or None to leave it out."""
    with ZipFile(source) as old, ZipFile(target, "w") as new:
        for info in old.infolist():
            data = change(info.filename, old.read(info))
            if data is not None:
                new.writestr(info.filename, data)
    return target


@unittest.skipUnless(shutil.which("javac") and shutil.which("java"), "needs a Java compiler")
class AppFilesOnLinuxTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.env = {k: v for k, v in os.environ.items() if k != "JAVA_TOOL_OPTIONS"}
        cls.temporary = tempfile.TemporaryDirectory()
        cls.folder = Path(cls.temporary.name) / "files"
        cls.folder.mkdir()
        cls.classes = classes = Path(cls.temporary.name) / "classes"
        sources = [str(p) for p in (ROOT / "parity/java").rglob("*.java")]
        for command in (["javac", "-nowarn", "-d", str(classes), "-sourcepath", str(ROOT / "app/src/main/java"), *sources],
                        ["java", f"-Dprofile={PROFILE}", "-cp", str(classes), "com.mbaliga.alloy.LinuxFiles", str(cls.folder)]):
            done = subprocess.run(command, capture_output=True, text=True, env=cls.env, cwd=ROOT)
            if done.returncode:
                raise AssertionError(done.stderr)

    @classmethod
    def tearDownClass(cls):
        cls.temporary.cleanup()

    def test_a_sliced_file(self):
        sliced = self.folder / "box.gcode.3mf"
        result = alloy_linux.validate_gcode_package(sliced)
        self.assertEqual((result["plates"], result["made_by"], result["mesh"]), ([1], "alloy", True))
        # Its mesh is in a file of its own, which other slicers do as well.
        model = alloy_linux.inspect_model(sliced)
        self.assertEqual((model.triangles, model.solids, model.size_mm), (24, 2, (65.0, 20.0, 10.0)))
        self.assertEqual([part.name for part in model.parts], ["Box & lid"])

    def test_other_slicers_files_are_read_as_the_app_reads_them(self):
        files = other_slicers_files(self.folder)
        done = subprocess.run(["java", "-cp", str(self.classes), "com.mbaliga.alloy.ReadFiles", *map(str, files)],
                              capture_output=True, text=True, encoding="utf-8", env=self.env, cwd=ROOT)
        self.assertEqual(done.returncode, 0, done.stderr)
        app = done.stdout.splitlines()
        self.assertEqual(len(app), len(files))
        for file, said in zip(files, app):
            with self.subTest(file.name):
                try:
                    stats = alloy_linux.inspect_model(file)
                    here = f"{stats.triangles}|{' '.join(f'{value:.3f}' for value in stats.size_mm)}|{', '.join(stats.left_out)}"
                except alloy_linux.AlloyError:
                    here = "refused"
                self.assertEqual(here, said)
        self.assertIn("12|20.000 20.000 20.000|Helper für oben (a support blocker)", app)

    def test_a_damaged_sliced_file_is_refused(self):
        sliced = self.folder / "box.gcode.3mf"
        damages = {
            "no mesh": lambda name, data: None if name.startswith("3D/Objects/") else data,
            "no recipe": lambda name, data: data.replace(b'"perimeters"', b'"walls"') if name.endswith("plate_1.json") else data,
            "no word of the engine": lambda name, data: data.replace(b'"engine_verified"', b'"engine"') if name.endswith("plate_1.json") else data,
            "other toolpath": lambda name, data: data.replace(b"G1", b"G0", 1) if name.endswith("plate_1.gcode") else data,
            "no toolpath": lambda name, data: None if name.endswith("plate_1.gcode") else data,
            "broken JSON": lambda name, data: data[:-5] if name.endswith("project_settings.config") else data,
        }
        for damage, change in damages.items():
            with self.subTest(damage), self.assertRaises(alloy_linux.AlloyError):
                alloy_linux.validate_gcode_package(rewritten(sliced, self.folder / "damaged.gcode.3mf", change))

    def test_all_plates_of_a_project(self):
        batch = self.folder / "plates.alloy-batch.zip"
        result = alloy_linux.validate_batch_archive(batch)
        self.assertEqual([plate["index"] for plate in result["plates"]], [0, 3])
        self.assertEqual([plate["entry"] for plate in result["plates"]],
                         ["plates/plate-01 plate0 NOT FOR PRINTING.gcode.3mf", "plates/plate-04 plate3 NOT FOR PRINTING.gcode.3mf"])
        self.assertEqual([(plate["printer"], plate["material"]) for plate in result["plates"]], [("Bambu Lab A1 Mini", "PLA")] * 2)
        # The mark is no way round the engine's own word.
        claimed = rewritten(batch, self.folder / "claimed.alloy-batch.zip",
                            lambda name, data: data.replace(b'"engine_verified":false', b'"engine_verified":true') if name == "alloy-batch.json" else data)
        with self.assertRaises(alloy_linux.AlloyError):
            alloy_linux.validate_batch_archive(claimed)

    def test_a_project_with_its_history(self):
        result = alloy_linux.inspect_project(self.folder / "project.alloy.zip")
        self.assertEqual((result["version"], result["thumbnail"], result["history_steps"]), (3, True, 2))
        self.assertEqual([plate["model_count"] for plate in result["plates"]], [41, 0, 1])
        self.assertEqual(result["model_count"], 41)
        # Each plate says what it is sliced with, its own or the project's.
        recipes = [plate["recipe"] for plate in result["plates"]]
        self.assertEqual(recipes[0], recipes[1])
        self.assertEqual((recipes[0]["infill_percent"], recipes[0]["supports"]), (15.0, False))
        self.assertEqual(recipes[2], {"printer": "Bambu Lab P1S", "material": "PLA", "infill_percent": 55.0, "supports": True})
        self.assertIn("PLA Basic", recipes[0]["material"])
        wrapped = result["plates"][2]["models"][0]
        self.assertEqual((wrapped["name"], wrapped["inspection"]["triangles"]), ("wrapped.3mf", 24))

        def stray(name, data):
            if name != "alloy/project.json":
                return data
            manifest = json.loads(data)
            manifest["history"] = []
            return json.dumps(manifest)
        with self.assertRaisesRegex(alloy_linux.AlloyError, "unreferenced"):
            alloy_linux.inspect_project(rewritten(self.folder / "project.alloy.zip", self.folder / "stray.alloy.zip", stray))


CONTENT_TYPES = """<?xml version="1.0" encoding="UTF-8"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
 <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
 <Default Extension="model" ContentType="application/vnd.ms-package.3dmanufacturing-3dmodel+xml"/>
 <Default Extension="png" ContentType="image/png"/>
 <Default Extension="gcode" ContentType="text/x.gcode"/>
</Types>"""
RELATIONSHIPS = """<?xml version="1.0" encoding="UTF-8"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
 <Relationship Target="/3D/3dmodel.model" Id="rel-1" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/>
 <Relationship Target="/Metadata/plate_1.png" Id="rel-2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/thumbnail"/>
</Relationships>"""
MODEL = """<?xml version="1.0" encoding="UTF-8"?>
<model unit="millimeter" xml:lang="en-US" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02" xmlns:BambuStudio="http://schemas.bambulab.com/package/2021"{production}>
 <metadata name="Application">BambuStudio-02.03.00.70</metadata>
 <metadata name="BambuStudio:3mfVersion">1</metadata>
 <resources>{resources}</resources>
 <build{uuid}>{items}</build>
</model>"""
PRODUCTION = ' xmlns:p="http://schemas.microsoft.com/3dmanufacturing/production/2015/06" requiredextensions="p"'
CORNERS = ((0, 0, 0), (10, 0, 0), (0, 10, 0), (0, 0, 10))
MESH = "<mesh><vertices>" + "".join(f'<vertex x="{x}" y="{y}" z="{z}"/>' for x, y, z in CORNERS) + "</vertices><triangles>" \
    + "".join(f'<triangle v1="{a}" v2="{b}" v3="{c}"/>' for a, b, c in ((0, 2, 1), (0, 1, 3), (0, 3, 2), (1, 2, 3))) + "</triangles></mesh>"


def solid(*sizes):
    """Boxes in one mesh, each from the origin, as PrusaSlicer writes an object of several volumes."""
    faces = ((0, 2, 1), (1, 2, 3), (4, 5, 6), (5, 7, 6), (0, 1, 4), (1, 5, 4), (2, 6, 3), (3, 6, 7), (0, 4, 2), (2, 4, 6), (1, 3, 5), (3, 7, 5))
    corners = [(x * size[0], y * size[1], z * size[2]) for size in sizes for z in (0, 1) for y in (0, 1) for x in (0, 1)]
    return "<mesh><vertices>" + "".join(f'<vertex x="{x}" y="{y}" z="{z}"/>' for x, y, z in corners) + "</vertices><triangles>" \
        + "".join(f'<triangle v1="{a + base * 8}" v2="{b + base * 8}" v3="{c + base * 8}"/>' for base in range(len(sizes)) for a, b, c in faces) + "</triangles></mesh>"


def other_slicers_files(folder):
    """What PrusaSlicer, Bambu Studio and OrcaSlicer keep in a file beside what is printed, one kind to a file."""
    files = []

    def add(name, resources, items, *more):
        path = folder / f"other-{len(files):02d}-{name}.3mf"
        with ZipFile(path, "w") as archive:
            archive.writestr("[Content_Types].xml", CONTENT_TYPES)
            archive.writestr("_rels/.rels", RELATIONSHIPS)
            archive.writestr("3D/3dmodel.model", MODEL.format(production=PRODUCTION, resources=resources, uuid="", items=items))
            for entry, text in more:
                archive.writestr(entry, text)
        files.append(path)

    cube, wide = (20, 20, 20), (100, 100, 5)
    note = '<metadata type="volume" key="{}" value="{}"/>'
    for kind in ("ModelPart", "NegativeVolume", "ParameterModifier", "SupportBlocker", "SupportEnforcer", "modifier", "none", "too far"):
        marks = "" if kind == "none" else note.format("modifier", 1) if kind == "modifier" else note.format("volume_type", kind)
        volumes = (f'<volume firstid="0" lastid="11">{note.format("volume_type", "ModelPart")}</volume>'
                   f'<volume firstid="12" lastid="{99 if kind == "too far" else 23}">{note.format("name", "Helper für oben")}{marks}</volume>')
        add(f"prusa-{kind}", f'<object id="1" type="model">{solid(cube, wide)}</object>', '<item objectid="1"/>',
            ("Metadata/Slic3r_PE_model.config", f'<config><object id="1">{volumes}</object></config>'))
    # Triangles between and after the volumes belong to the object.
    add("prusa-gaps", f'<object id="1" type="model">{solid(cube, wide, (5, 5, 40))}</object>', '<item objectid="1"/>',
        ("Metadata/Slic3r_PE_model.config", f'<config><object id="1"><volume firstid="12" lastid="23">{note.format("volume_type", "SupportEnforcer")}</volume></object></config>'))
    for kind in ("normal_part", "negative_part", "modifier_part", "support_blocker", "support_enforcer"):
        parts = f'<object id="1" type="model">{solid(cube)}</object><object id="2" type="model">{solid(wide)}</object>'
        config = ("Metadata/model_settings.config", '<config><object id="3"><metadata key="name" value="Case"/><part id="1" subtype="normal_part"/>'
                  f'<part id="2" subtype="{kind}"><metadata key="name" value="Loch"/></part></object></config>')
        whole = '<object id="3" type="model"><components><component objectid="1"/><component objectid="2"/></components></object>'
        add(f"bambu-{kind}", parts + whole, '<item objectid="3" printable="1"/>', config)
        # Each object in a file of its own, as newer versions write it.
        add(f"orca-{kind}", whole.replace("<component ", '<component p:path="/3D/Objects/case_1.model" '), '<item objectid="3" printable="1"/>', config,
            ("3D/Objects/case_1.model", MODEL.format(production=PRODUCTION, resources=parts, uuid="", items="")))
    for kind in ("model", "other", "support", "surface", "solidsupport"):
        add(f"type-{kind}", f'<object id="1" type="model" name="Box">{solid(cube)}</object><object id="2" type="{kind}" name="Wide">{solid(wide)}</object>', '<item objectid="1"/><item objectid="2"/>')
    add("not-printable", f'<object id="1" type="model" name="Box">{solid(cube)}</object><object id="2" type="model" name="Wide">{solid(wide)}</object>', '<item objectid="1"/><item objectid="2" printable="0"/>')
    add("nothing-printable", f'<object id="1" type="model">{solid(cube)}</object>', '<item objectid="1" printable="0"/>')
    add("no-build-list", f'<object id="1" type="model">{solid(cube)}</object><object id="2" type="model"><components><component objectid="1" transform="2 0 0 0 1 0 0 0 1 0 0 0"/></components></object>', "")
    return files


def desktop_sliced(path, plates=(1,), change=lambda name, data: data):
    """A sliced file as Bambu Studio and OrcaSlicer export it: no mesh, settings spread over lines, one set of files for each plate."""
    files = {
        "[Content_Types].xml": CONTENT_TYPES,
        "Metadata/plate_1.png": b"\x89PNG\r\n\x1a\n",
        "3D/3dmodel.model": MODEL.format(production="", resources="\n ", uuid="", items=""),
        "Metadata/project_settings.config": json.dumps({"from": "project", "name": "project_settings", "printer_model": "Bambu Lab A1 mini",
                                                       "printer_settings_id": "Bambu Lab A1 mini 0.4 nozzle", "layer_height": "0.2"}, indent=4),
        "_rels/.rels": RELATIONSHIPS,
    }
    listed, settings = "", ""
    for plate in plates:
        gcode = f"; HEADER_BLOCK_START\n; plate {plate}\n; HEADER_BLOCK_END\nG90\nM83\nG1 X10 E1\nM104 S0 ; turn off hotend\n".encode()
        files[f"Metadata/plate_{plate}.gcode"] = gcode
        files[f"Metadata/plate_{plate}.gcode.md5"] = hashlib.md5(gcode).hexdigest().upper()
        files[f"Metadata/plate_{plate}.json"] = json.dumps({"bbox_all": [80, 80, 100, 100], "bbox_objects": [{"area": 400, "bbox": [80, 80, 100, 100], "id": 87,
                                                            "layer_height": 0.2, "name": "Cube"}], "bed_type": "textured_plate", "filament_colors": ["#FFFFFF"],
                                                            "filament_ids": [0], "first_extruder": 0, "is_seq_print": False, "nozzle_diameter": 0.4, "version": 2})
        listed += (f'  <plate>\n    <metadata key="index" value="{plate}"/>\n    <metadata key="printer_model_id" value="N1"/>\n'
                   f'    <metadata key="prediction" value="1200"/>\n    <object identify_id="87" name="Cube" skipped="false"/>\n'
                   f'    <filament id="1" type="PLA" color="#FFFFFF" used_m="1.2" used_g="3.6"/>\n  </plate>\n')
        settings += (f'  <plate>\n    <metadata key="plater_id" value="{plate}"/>\n    <metadata key="locked" value="false"/>\n'
                     f'    <metadata key="gcode_file" value="Metadata/plate_{plate}.gcode"/>\n  </plate>\n')
    files["Metadata/slice_info.config"] = ('<?xml version="1.0" encoding="UTF-8"?>\n<config>\n  <header>\n    <header_item key="X-BBL-Client-Type" value="slicer"/>\n'
                                           f'  </header>\n{listed}</config>\n')
    files["Metadata/model_settings.config"] = f'<?xml version="1.0" encoding="UTF-8"?>\n<config>\n{settings}</config>\n'
    with ZipFile(path, "w") as archive:
        for name, data in files.items():
            data = change(name, data)
            if data is not None:
                archive.writestr(name, data)
    return path


class DesktopSlicerFilesTest(unittest.TestCase):
    def setUp(self):
        temporary = tempfile.TemporaryDirectory()
        self.addCleanup(temporary.cleanup)
        self.folder = Path(temporary.name)

    def test_a_sliced_file_without_its_mesh(self):
        result = alloy_linux.validate_gcode_package(desktop_sliced(self.folder / "cube.gcode.3mf"))
        self.assertEqual((result["plates"], result["made_by"], result["mesh"]), ([1], "orca-or-bambu", False))

    def test_a_file_with_other_plates(self):
        result = alloy_linux.validate_gcode_package(desktop_sliced(self.folder / "plates.gcode.3mf", (2, 11)))
        self.assertEqual((result["plates"], result["gcode_entry"]), ([2, 11], "Metadata/plate_2.gcode"))

    def test_what_is_still_refused(self):
        damages = {
            "another toolpath on the second plate": lambda name, data: data.replace(b"X10", b"X90") if name == "Metadata/plate_2.gcode" else data,
            "a heater left on": lambda name, data: None if name.endswith("md5") else data.replace(b"M104 S0", b"M104 S1") if name.endswith("plate_2.gcode") else data,
            "a plate the slice info does not know": lambda name, data: data.replace('value="2"', 'value="3"') if name.endswith("slice_info.config") else data,
            "no printer": lambda name, data: data.replace("printer_model", "model") if name.endswith("project_settings.config") else data,
            "no place on the plate": lambda name, data: data.replace("bbox_all", "bbox") if name.endswith("plate_1.json") else data,
        }
        for damage, change in damages.items():
            with self.subTest(damage), self.assertRaises(alloy_linux.AlloyError):
                alloy_linux.validate_gcode_package(desktop_sliced(self.folder / "damaged.gcode.3mf", (1, 2), change))

    def package(self, name, resources, items, parts=(), unit="millimeter"):
        path = self.folder / name
        with ZipFile(path, "w") as archive:
            archive.writestr("[Content_Types].xml", CONTENT_TYPES)
            archive.writestr("_rels/.rels", RELATIONSHIPS)
            archive.writestr("3D/3dmodel.model", MODEL.format(production=PRODUCTION, resources=resources, uuid=' p:UUID="2c7c17d8-22b5-4d84-8835-1976022ea369"', items=items).replace("millimeter", unit))
            for part, objects, own in parts:
                archive.writestr(part, MODEL.format(production=PRODUCTION, resources=objects, uuid="", items="").replace("millimeter", own))
        return path

    def test_a_project_with_a_file_for_each_object(self):
        # Object 1 is in both files, and a cut-out is written beside the body it cuts.
        parts = [("3D/Objects/Cube_1.model", f'<object id="1" p:UUID="0" type="model">{MESH}</object><object id="2" type="other">{MESH}</object>', "millimeter"),
                 ("3D/Objects/Lid_2.model", f'<object id="1" type="model">{MESH}</object>', "inch")]
        resources = ('<object id="3" type="model" name="Cube"><components><component p:path="/3D/Objects/Cube_1.model" objectid="1" transform="1 0 0 0 1 0 0 0 1 0 0 0"/>'
                     '<component p:path="/3D/Objects/Cube_1.model" objectid="2"/></components></object>'
                     '<object id="4" type="model" name="Lid"><components><component p:path="/3D/Objects/Lid_2.model" objectid="1" transform="2 0 0 0 2 0 0 0 2 5 0 0"/></components></object>')
        items = '<item objectid="3" transform="1 0 0 0 1 0 0 0 1 100 90 0" printable="1"/><item objectid="4" printable="1"/><item objectid="4" printable="0"/>'
        stats = alloy_linux.inspect_model(self.package("project.3mf", resources, items, parts))
        self.assertEqual([(part.name, part.triangles, part.size_mm) for part in stats.parts], [("Cube", 4, (10.0, 10.0, 10.0)), ("Lid", 4, (508.0, 508.0, 508.0))])
        self.assertEqual((stats.min_mm, stats.max_mm), ((5.0, 0.0, 0.0), (513.0, 508.0, 508.0)))

    def test_a_file_that_points_nowhere(self):
        resources = '<object id="3" type="model"><components><component p:path="/3D/Objects/Gone.model" objectid="1"/></components></object>'
        with self.assertRaisesRegex(alloy_linux.AlloyError, "Gone.model"):
            alloy_linux.inspect_model(self.package("gone.3mf", resources, '<item objectid="3"/>'))


class LinuxWindowTest(unittest.TestCase):
    def test_a_slice_that_fails_says_why(self):
        """The window hears of it after the slicing thread is through, so the reason has to travel along."""
        box = mock.MagicMock()
        stand_in = mock.MagicMock(messagebox=box)
        stand_in.Canvas = object
        with mock.patch.dict(sys.modules, {"tkinter": stand_in, "tkinter.filedialog": mock.MagicMock(), "tkinter.messagebox": box}):
            sys.modules.pop("tools.alloy_linux_gui", None)
            from tools import alloy_linux_gui
            window, later = mock.MagicMock(current_model=Path("box.stl")), []
            window.root.after = lambda _wait, call: later.append(call)
            with mock.patch.object(alloy_linux, "slice_model", side_effect=alloy_linux.AlloyError("no slicer here")), \
                    mock.patch.object(alloy_linux_gui, "messagebox", box):
                started = mock.patch.object(alloy_linux_gui.threading, "Thread", side_effect=lambda target, **_: mock.MagicMock(start=target))
                with started:
                    alloy_linux_gui.AlloyLinuxApp._run_slice(window, "orca", None, Path("out.gcode.3mf"), False)
                for call in later:
                    call()
            sys.modules.pop("tools.alloy_linux_gui", None)
        self.assertEqual(box.showerror.call_args.args, ("Slice failed", "no slicer here"))


if __name__ == "__main__":
    unittest.main()
