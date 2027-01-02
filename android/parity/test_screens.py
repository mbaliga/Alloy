"""Every page and service of the Android app, run without an Android SDK.

The app's own screens run on stand-ins for the Android classes (parity/screens), whose rows, stages, scrolling pages and text take the room
the real ones take. ScreensCheck opens each page on small, large and sideways screens and with large letters, and names what is cut off,
squeezed, covered or too small to tap. LookCheck draws them in the light and in the dark theme and names what cannot be read against its
ground, what a screen reader could not name and what stays empty. Neither says anything about the 3D view or a real phone's own letters.
UseCheck uses the app: the next step, the places of the bar, parts, plates, history, Back, the recipe and the theme. KeepCheck looks that what
a person set, sliced or saved stays until that person changes it, and that help is found in everyday words. PlatesCheck works with several
plates, each with its recipe, and fills them part by part. StartCheck opens it
again after it was closed, with an empty plate and with a slice that still runs. ServicesCheck gives the services that slice and that watch
a print their commands in awkward orders. PlateJobsCheck looks that what is finished, answered or sliced later belongs to the plate it was begun for.
SaidCheck looks that what the app says and counts is so and can be found.
"""
import os
import shutil
import subprocess
import sys
import tempfile
import unittest
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
ASSETS, RES = str(ROOT / "app/src/main/assets"), str(ROOT / "app/src/main/res")
# Width and height in dp, and how much larger than usual the letters are.
SCREENS = [["320,568,1", "360,640,1"], ["360,640,1.3", "411,891,1"], ["320,568,1.3", "411,891,1.3"], ["360,800,2", "411,891,2"],
           ["568,320,1.3", "640,360,1"], ["640,360,1.5", "640,360,2"], ["740,360,1", "891,411,1"], ["915,412,2", "320,480,1"], ["600,960,1.5", "1280,800,1"],
           # Half a screen, beside or above another app.
           ["360,320,1", "411,380,1", "411,330,1.3"]]


@unittest.skipUnless(shutil.which("javac") and shutil.which("java"), "needs a Java compiler")
class ScreensTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.env = {k: v for k, v in os.environ.items() if k != "JAVA_TOOL_OPTIONS"}
        cls.out = tempfile.TemporaryDirectory()
        parity, app = ROOT / "parity", ROOT / "app/src/main"
        made = Path(cls.out.name) / "made"
        subprocess.run([sys.executable, str(parity / "make_resources.py"), str(made)], check=True, env=cls.env)
        sources = [str(p) for p in made.rglob("*.java")]
        sources += [str(p) for folder in (parity / "screens", app / "java") for p in folder.rglob("*.java")]
        sources += [str(parity / f"java/com/mbaliga/alloy/{name}.java") for name in ("BuildConfig", "MemoryPreferences")]
        done = subprocess.run(["javac", "-nowarn", "-d", cls.out.name, "-sourcepath", os.pathsep.join(map(str, (parity / "screens", parity / "java/stubs", app / "java"))), *sources],
                              capture_output=True, text=True, env=cls.env)
        if done.returncode:
            raise AssertionError(done.stderr)

    @classmethod
    def tearDownClass(cls):
        cls.out.cleanup()

    def run_check(self, name, *arguments):
        with tempfile.TemporaryDirectory() as folder:
            return subprocess.run(["java", "-Dstdout.encoding=UTF-8", "-Xmx512m", "-Djava.awt.headless=true", "-cp", self.out.name, f"com.mbaliga.alloy.{name}", folder, *arguments],
                                  capture_output=True, text=True, encoding="utf-8", env=self.env, timeout=600)

    def test_every_page_fits_every_screen(self):
        with ThreadPoolExecutor(4) as workers:
            for screens, done in zip(SCREENS, workers.map(lambda screens: self.run_check("ScreensCheck", ASSETS, RES, *screens), SCREENS)):
                with self.subTest(screens):
                    self.assertEqual(done.returncode, 0, done.stderr)
                    *faults, count = done.stdout.strip().split("\n")
                    self.assertEqual(faults, [])
                    self.assertGreaterEqual(int(count.split()[0]), 90)

    def test_every_page_can_be_read_in_both_themes(self):
        done = self.run_check("LookCheck", ASSETS, RES)
        self.assertEqual(done.returncode, 0, done.stderr)
        *faults, count = done.stdout.strip().split("\n")
        self.assertEqual(faults, [])
        self.assertGreaterEqual(int(count.split()[0]), 140)

    def test_the_app_does_what_is_tapped(self):
        done = self.run_check("UseCheck", ASSETS, RES)
        self.assertEqual((done.returncode, done.stdout.strip()), (0, "ok"), done.stderr)

    def test_what_a_person_set_stays(self):
        done = self.run_check("KeepCheck", ASSETS, RES)
        self.assertEqual((done.returncode, done.stdout.strip()), (0, "ok"), done.stderr)

    def test_every_plate_has_its_recipe_and_its_room(self):
        done = self.run_check("PlatesCheck", ASSETS, RES)
        self.assertEqual((done.returncode, done.stdout.strip()), (0, "ok"), done.stderr)

    def test_what_comes_later_belongs_to_its_plate(self):
        done = self.run_check("PlateJobsCheck", ASSETS, RES)
        self.assertEqual((done.returncode, done.stdout.strip()), (0, "ok"), done.stderr)

    def test_what_it_says_is_so(self):
        done = self.run_check("SaidCheck", ASSETS, RES)
        self.assertEqual((done.returncode, done.stdout.strip()), (0, "ok"), done.stderr)

    def test_a_service_ends_its_own_job_and_no_other(self):
        done = self.run_check("ServicesCheck")
        self.assertEqual((done.returncode, done.stdout.strip()), (0, "ok"), done.stderr)

    def test_the_app_starts_with_what_was_left(self):
        done = self.run_check("StartCheck", ASSETS, RES)
        self.assertEqual((done.returncode, done.stdout.strip()), (0, "ok"), done.stderr)


if __name__ == "__main__":
    unittest.main()
