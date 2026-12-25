"""What the app does with files, projects and screens, checked without an Android SDK: its own Java on a desktop JDK, and rules its source keeps."""
import os
import re
import shutil
import subprocess
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
JAVA = ROOT / "app/src/main/java/com/mbaliga/alloy"
RES = ROOT / "app/src/main/res"
PROFILE = ROOT / "app/src/main/assets/profiles/a1-mini-0.4-pla-basic.json"


def java_checks(name):
    text = (ROOT / f"parity/java/com/mbaliga/alloy/{name}.java").read_text(encoding="utf-8")
    return re.findall(r"^    static void (\w+)\(\) throws Exception", text, re.M)


@unittest.skipUnless(shutil.which("javac") and shutil.which("java"), "needs a Java compiler")
class AppJavaTest(unittest.TestCase):
    """Every check in the App...Check classes becomes one test here."""

    @classmethod
    def setUpClass(cls):
        cls.out = tempfile.TemporaryDirectory()
        sources = [str(p) for p in (ROOT / "parity/java").rglob("*.java")]
        done = subprocess.run(["javac", "-nowarn", "-d", cls.out.name, "-sourcepath", str(ROOT / "app/src/main/java"), *sources],
                              capture_output=True, text=True)
        if done.returncode:
            raise AssertionError(done.stderr)

    @classmethod
    def tearDownClass(cls):
        cls.out.cleanup()

    def run_check(self, name, check):
        env = {k: v for k, v in os.environ.items() if k != "JAVA_TOOL_OPTIONS"}
        with tempfile.TemporaryDirectory() as folder:
            # 256 MB is what a phone app commonly gets.
            done = subprocess.run(["java", "-Xmx256m", f"-Dprofile={PROFILE}", "-cp", self.out.name, f"com.mbaliga.alloy.{name}", check, folder],
                                  capture_output=True, text=True, env=env, cwd=ROOT)
        self.assertEqual((done.returncode, done.stdout.strip()), (0, "ok"), done.stderr)


for _name in ("AppFilesCheck", "AppHelpersCheck", "AppGeometryCheck", "AppRecipeCheck", "AppLimitsCheck", "AppPlacementCheck", "AppPrintCheck", "AppPrinterCheck"):
    for _check in java_checks(_name):
        _words = re.sub(r"([A-Z0-9]+)", r"_\1", _check).lower()
        setattr(AppJavaTest, f"test_{_words}", lambda self, name=_name, check=_check: self.run_check(name, check))


def chains(text, opening):
    """Each builder call chain that starts with `opening`, up to the end of its statement."""
    for found in re.finditer(re.escape(opening), text):
        depth, at, quote = 0, found.start(), None
        while at < len(text):
            c = text[at]
            if quote:
                if c == "\\":
                    at += 1
                elif c == quote:
                    quote = None
            elif c in "\"'":
                quote = c
            elif c in "({[":
                depth += 1
            elif c in ")}]":
                depth -= 1
            if depth < 0 or c == ";" and depth == 0:
                break
            at += 1
        yield text.count("\n", 0, found.start()) + 1, text[found.start():at]


def own_calls(chain):
    """The names called on the builder itself, not inside the arguments."""
    calls, depth, at, quote = [], 0, 0, None
    while at < len(chain):
        c = chain[at]
        if quote:
            if c == "\\":
                at += 1
            elif c == quote:
                quote = None
        elif c in "\"'":
            quote = c
        elif c in "({[":
            depth += 1
        elif c in ")}]":
            depth -= 1
        elif c == "." and depth == 0:
            calls.append(re.match(r"\.\s*(\w*)", chain[at:])[1])
        at += 1
    return calls


LISTS = {"setItems", "setSingleChoiceItems", "setMultiChoiceItems", "setAdapter", "setCursor"}


class SourceRulesTest(unittest.TestCase):
    def test_no_dialog_has_both_a_message_and_a_list(self):
        # AlertDialog shows only one of the two, and the list is the one that goes missing.
        checked = 0
        for path in JAVA.glob("*.java"):
            for line, chain in chains(path.read_text(encoding="utf-8"), "new AlertDialog.Builder("):
                calls = set(own_calls(chain))
                checked += 1
                self.assertFalse("setMessage" in calls and calls & LISTS, f"{path.name}:{line}: use ListDialog for text with a list")
        self.assertGreater(checked, 20)

    def test_the_dialog_rule_sees_what_it_should(self):
        bad = 'new AlertDialog.Builder(this).setTitle("a;b").setMessage(text(1)).setItems(x, (d, w) -> { go(); }).show();'
        good = 'new AlertDialog.Builder(this).setMessage("a").setPositiveButton("b", (d, w) -> { new ListDialog(c).setItems(x, y).show(); }).show();'
        calls = lambda text: set(own_calls(next(chains(text, "new AlertDialog.Builder("))[1]))
        self.assertTrue(calls(bad) >= {"setMessage", "setItems"})
        self.assertNotIn("setItems", calls(good))

    def test_text_in_dialogs_reads_on_their_background(self):
        colours = {}
        for name, r, g, b in re.findall(r"int ([A-Z]+) = Color\.rgb\((\d+), (\d+), (\d+)\)", (JAVA / "MainActivity.java").read_text(encoding="utf-8")):
            colours[name] = tuple(int(v) for v in (r, g, b))
        named = dict(re.findall(r'<color name="(\w+)">#([0-9A-Fa-f]{6})</color>', (RES / "values/colors.xml").read_text(encoding="utf-8")))
        for name in ("alloy_light_acc", "alloy_light_dim"):
            colours[name] = tuple(int(named[name][i:i + 2], 16) for i in (0, 2, 4))

        def light(rgb):
            parts = [c / 255 / 12.92 if c / 255 <= 0.04045 else ((c / 255 + 0.055) / 1.055) ** 2.4 for c in rgb]
            return 0.2126 * parts[0] + 0.7152 * parts[1] + 0.0722 * parts[2]

        # The light dialog of the platform is white.
        for name in ("TEXT", "MUTED", "INK", "GOLD", "GREEN", "AMBER", "RED", "alloy_light_acc", "alloy_light_dim"):
            with self.subTest(name):
                self.assertGreaterEqual(1.05 / (light(colours[name]) + 0.05), 4.5)

    def test_every_dialog_is_light(self):
        for folder in ("values", "values-v31"):
            self.assertIn('<item name="android:alertDialogTheme">@style/AlloyDialog</item>', (RES / folder / "styles.xml").read_text(encoding="utf-8"), folder)
        self.assertIn('name="AlloyDialog" parent="android:style/Theme.Material.Light.Dialog.Alert"', (RES / "values/styles.xml").read_text(encoding="utf-8"))

    def test_the_app_stays_open_when_a_file_or_a_keyboard_arrives(self):
        manifest = (ROOT / "app/src/main/AndroidManifest.xml").read_text(encoding="utf-8")
        self.assertIn('android:launchMode="singleTask"', manifest)
        changes = set(re.search(r'android:configChanges="([^"]+)"', manifest)[1].split("|"))
        self.assertLessEqual({"orientation", "screenSize", "smallestScreenSize", "screenLayout", "keyboard", "keyboardHidden", "navigation", "uiMode"}, changes)

    def test_files_from_other_apps_are_offered_under_every_name_phones_use(self):
        manifest = (ROOT / "app/src/main/AndroidManifest.xml").read_text(encoding="utf-8")
        filters = [f for f in re.findall(r"<intent-filter>.*?</intent-filter>", manifest, re.S) if "mimeType" in f]
        self.assertEqual(len(filters), 2)
        for one in filters:
            for kind in ("model/stl", "application/vnd.ms-pki.stl", "application/sla", "application/octet-stream", "model/obj", "model/3mf", "application/zip"):
                self.assertIn(f'"{kind}"', one)

    def test_every_change_to_model_or_recipe_drops_the_old_result(self):
        methods = java_methods(JAVA / "MainActivity.java")
        changing = {name: body for name, body in methods if "projectStore.saveRecipe(" in body
                    or re.search(r"\bprepareModelMutation\(", body) and name != "prepareModelMutation"}
        self.assertGreaterEqual(len(changing), 9)
        for name, body in changing.items():
            with self.subTest(name):
                self.assertRegex(body, r"discardResults\(\)|applyLoadedModel\(|installGeneratedModel\(")
        dropped = dict(methods)["discardResults"] + dict(methods)["hideResult"]
        for what in ("slice = null", "stagedArtifact = null", "lastBatch = null", "setResult(null)"):
            self.assertIn(what, dropped)

    def test_forms_read_their_boxes_through_showForm(self):
        # The button of an AlertDialog closes it whatever its listener finds, and everything typed is gone.
        text = (JAVA / "MainActivity.java").read_text(encoding="utf-8")
        for line, chain in chains(text, "new AlertDialog.Builder("):
            if "setPositiveButton" in own_calls(chain): self.assertNotRegex(chain, r"typedNumber|typedWhole|typedText|parseFloat|parseInt|new FormMistake", f"MainActivity.java:{line}")
        self.assertGreaterEqual(text.count("showForm(new AlertDialog.Builder(this)"), 11)
        self.assertNotIn("Optional SHA-256", text)

    def test_a_restored_plate_does_not_bring_back_the_recipe_of_its_file(self):
        load = dict(java_methods(JAVA / "MainActivity.java"))["loadUris"]
        self.assertIn("readSettings = !restoreTransform", load)
        self.assertEqual(load.count("BambuFilamentSlots.read("), load.count("if (readSettings) embeddedProjectSettings"))
        for change in ("writeImportedProfile(", "rememberProfile(", ".applyTo(", "saveRecipe("):
            self.assertNotIn(change, load)

    def test_the_keystore_makes_its_own_iv(self):
        found = 0
        for path in JAVA.glob("*CredentialStore.java"):
            for call in re.findall(r"init\(Cipher\.ENCRYPT_MODE,[^;]*;", path.read_text(encoding="utf-8")):
                found += 1
                self.assertNotIn("GCMParameterSpec", call, path.name)
        self.assertEqual(found, 2)

    def test_jobs_say_so_when_memory_runs_out(self):
        for name in ("SliceJobService", "BatchSliceJobService", "SliceJobController", "BatchSliceJobController"):
            self.assertRegex((JAVA / f"{name}.java").read_text(encoding="utf-8"), r"Exception \| OutOfMemoryError", name)


def java_methods(path):
    """Name and text of each method that starts at the first level of a class."""
    text = path.read_text(encoding="utf-8")
    starts = [(m.start(), m[1]) for m in re.finditer(r"^    (?:@Override )?(?:public |private |protected |static |final |synchronized )*[\w.<>\[\]]+ (\w+)\([^;=]*?\)(?: throws [\w., ]+)? \{", text, re.M)]
    return [(name, text[at:text.find("\n    }\n", at)]) for at, name in starts]


if __name__ == "__main__":
    unittest.main()
