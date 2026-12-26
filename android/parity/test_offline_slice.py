"""The offline engine's file, read the way a printer would run it. Compiles the app's own Java against small stand-ins, so no Android SDK."""
import json
import os
import re
import shutil
import subprocess
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
CUBE = ROOT / "app/src/main/assets/models/box-20mm.stl"


@unittest.skipUnless(shutil.which("javac") and shutil.which("java"), "needs a Java compiler")
class OfflineSliceTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.out = tempfile.TemporaryDirectory()
        sources = [str(p) for p in (ROOT / "parity/java").rglob("*.java")]
        done = subprocess.run(["javac", "-nowarn", "-d", cls.out.name, "-sourcepath", str(ROOT / "app/src/main/java"), *sources],
                              capture_output=True, text=True)
        if done.returncode:
            raise AssertionError(done.stderr)
        cls.gcode = cls.run_check("gcode")

    @classmethod
    def tearDownClass(cls):
        cls.out.cleanup()

    @classmethod
    def run_check(cls, what, *plates, stdin=""):
        env = {k: v for k, v in os.environ.items() if k != "JAVA_TOOL_OPTIONS"}
        done = subprocess.run(["java", "-cp", cls.out.name, "com.mbaliga.alloy.OfflineSliceCheck", what, str(CUBE), *plates],
                              capture_output=True, text=True, input=stdin, env=env, check=True)
        return done.stdout.strip() if what != "gcode" else done.stdout

    def test_bed_and_nozzle_are_hot_before_the_first_line(self):
        lines = self.gcode.splitlines()
        first = next(i for i, l in enumerate(lines) if re.match(r"G1 X.* E[0-9]", l))
        before = "\n".join(lines[:first])
        self.assertRegex(before, r"M190 S6\d")
        self.assertRegex(before, r"M109 S2\d\d")

    def test_long_moves_pull_the_filament_back_and_push_it_on_again(self):
        x = y = 0.0
        pulled, long_moves, bare = False, 0, 0
        printing = False
        for line in self.gcode.splitlines():
            if line.startswith("G1 E-"):
                pulled = True
            elif re.match(r"G1 E[0-9]", line):
                pulled = False
            m = re.match(r"(G[01]) X([\d.]+) Y([\d.]+)(.*)", line)
            if not m:
                continue
            nx, ny = float(m[2]), float(m[3])
            if m[1] == "G0" and printing and ((nx - x) ** 2 + (ny - y) ** 2) ** 0.5 > 2:
                long_moves += 1
                bare += not pulled
            printing |= " E" in m[4]
            x, y = nx, ny
        self.assertGreater(long_moves, 50)
        self.assertEqual(bare, 0)
        amounts = [float(v) for v in re.findall(r"^G1 E(-?[\d.]+) F1800$", self.gcode, re.M)]
        self.assertAlmostEqual(sum(amounts), -1.0, places=3, msg="every pull but the last is given back")

    def test_the_nozzle_lifts_before_it_parks(self):
        tail = self.gcode[self.gcode.rindex(" E0."):]
        top = max(float(z) for z in re.findall(r"^G1 Z([\d.]+) F720$", self.gcode, re.M))
        lift = re.search(r"G1 Z([\d.]+) F600\nG0 X0 Y0", tail)
        self.assertIsNotNone(lift)
        self.assertGreater(float(lift[1]), top + 5)

    def test_the_first_layer_gets_the_plastic_of_its_own_height(self):
        def per_mm(part):
            x = y = None
            for line in part.splitlines():
                m = re.match(r"G([01]) X([\d.]+) Y([\d.]+)(?: E([\d.]+))?", line)
                if m and m[4] and x is not None:
                    length = ((float(m[2]) - x) ** 2 + (float(m[3]) - y) ** 2) ** 0.5
                    if length > 5:
                        return float(m[4]) / length
                if m:
                    x, y = float(m[2]), float(m[3])
        layers = self.gcode.split(";LAYER:")
        first = float(re.search(r"; first_layer_height = ([\d.]+)", self.gcode)[1])
        rest = float(re.search(r"; layer_height = ([\d.]+)", self.gcode)[1])
        # heights are printed to 0.01 mm; the shipped recipe has the same height throughout or a thicker first layer
        self.assertAlmostEqual(per_mm(layers[1]) / per_mm(layers[3]), first / rest, delta=0.03)

    def test_the_safety_check_catches_a_cold_start_and_a_dragged_top(self):
        self.assertEqual(self.run_check("safety"), "G-code passed safety preflight")
        cold = re.sub(r"M190 S\d+\n", "", self.gcode)
        self.assertIn("before the bed is hot", self.run_check("safety-of", stdin=cold))
        dragged = re.sub(r"G1 Z[\d.]+ F600\n", "", self.gcode)
        self.assertIn("drags the nozzle", self.run_check("safety-of", stdin=dragged))

    def test_the_safety_check_catches_heat_homing_and_flow(self):
        first = self.gcode.index(";LAYER:3")
        end = self.gcode.rindex("M104 S0")
        start = self.gcode.index("G28")
        flood = re.sub(r" E([\d.]+)(?= F|$)", lambda m: f" E{float(m[1]) * 100:.4f}", self.gcode, flags=re.M)
        for changed, said in {
            re.sub(r"M190 S\d+", "M190 S0", self.gcode): "while the bed heater is off",
            re.sub(r"M109 S\d+", "M109 S0", self.gcode): "while the nozzle heater is off",
            self.gcode[:first] + "M104 S0\n" + self.gcode[first:]: "while the nozzle heater is off",
            self.gcode[:first] + "M140 S0\n" + self.gcode[first:]: "while the bed heater is off",
            self.gcode[:first] + "M104 S0\nM104 S220\n" + self.gcode[first:]: "before the nozzle is hot",
            "M104 S0\nM140 S0\n" + self.gcode[:end] + self.gcode[end:].replace("M104 S0\n", ""): "leaves the nozzle heater on",
            "M104 S0\nM140 S0\n" + self.gcode[:end] + self.gcode[end:].replace("M140 S0\n", ""): "leaves the bed heater on",
            self.gcode[:start] + self.gcode[start + 4:end] + "G28\n" + self.gcode[end:]: "prints before the G28",
            re.sub(r"(M10[49]) S2\d\d", r"\1 S390", self.gcode): "limit of 300 °C",
            re.sub(r"(M1[49]0) S6\d", r"\1 S95", self.gcode): "limit of 80 °C",
            flood: "far more plastic",
            re.sub(r" E([\d.]+)(?= F)", " E400", self.gcode, count=1): "far more plastic",
        }.items():
            with self.subTest(said):
                self.assertNotEqual(changed, self.gcode)
                self.assertIn(said, self.run_check("safety-of", stdin=changed))

    def test_the_safety_check_lets_ordinary_files_through(self):
        for name, changed in {
            "machine start code that moves first": "G91\nG1 Z5 F1200\nG90\nG1 X90 Y90 F9000\n" + self.gcode,
            "waiting while it cools": self.gcode.replace("M109 S", "M109 R"),
            "a purge line": self.gcode.replace(";LAYER:0", "G1 X10 Y5 Z0.2 F9000\nG1 X70 Y5 E22 F600\n;LAYER:0"),
            "a warm nozzle to wipe": self.gcode.replace("G28\n", "M109 S140\nG28\n").replace(";LAYER:0", "M109 S220\n;LAYER:0"),
            "a wipe temperature at the end": self.gcode.replace("M104 S0\n", "M104 S140\nM104 S0\n"),
        }.items():
            with self.subTest(name):
                self.assertNotEqual(changed, self.gcode)
                self.assertEqual(self.run_check("safety-of", stdin=changed), "G-code passed safety preflight")

    def test_the_package_names_the_chosen_plate_and_the_file_says_what_it_is(self):
        for chosen, name in [("Cool Plate", "cool_plate"), ("Textured PEI Plate", "textured_plate"), ("Engineering Plate", "eng_plate"),
                             ("Hot Plate", "hot_plate"), ("Textured Cool Plate", "textured_cool_plate"), ("SuperTack Plate", "supertack_plate")]:
            self.assertEqual(json.loads(self.run_check("package", chosen))["bed_type"], name)
        self.assertEqual(json.loads(self.run_check("package"))["bed_type"], "hot_plate")
        self.assertEqual(self.run_check("name"), "cube-plate-1 NOT FOR PRINTING.gcode.3mf")


if __name__ == "__main__":
    unittest.main()
