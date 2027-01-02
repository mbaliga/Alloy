"""What the app does with files, projects and screens, checked without an Android SDK: its own Java on a desktop JDK, and rules its source keeps."""
import os
import re
import shutil
import subprocess
import tempfile
import unittest
from concurrent.futures import ThreadPoolExecutor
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

    def run_check(self, name, check, *options):
        env = {k: v for k, v in os.environ.items() if k != "JAVA_TOOL_OPTIONS"}
        with tempfile.TemporaryDirectory() as folder:
            # 256 MB is what a phone app commonly gets.
            done = subprocess.run(["java", "-Xmx256m", *options, f"-Dprofile={PROFILE}", "-cp", self.out.name, f"com.mbaliga.alloy.{name}", check, folder],
                                  capture_output=True, text=True, env=env, cwd=ROOT)
        self.assertEqual((done.returncode, done.stdout.strip()), (0, "ok"), done.stderr)

    def test_a_long_text_has_a_field_of_several_lines(self):
        # A phone gives a field one line unless it is told otherwise: then breaks cannot be typed, and a long text is a slit to look through.
        screen = (JAVA / "MainActivity.java").read_text(encoding="utf-8")
        long = [name for name, text in re.findall(r'EditText (\w+) = textField\("((?:[^"\\]|\\.)*)"', screen) if "\\n" in text or len(text) > 60]
        self.assertEqual(sorted(long), ["prompt", "sketch"])
        for name in long:
            self.assertIn(f"severalLines({name});", screen)

    def test_archives_are_read_on_android_8_to_13_too(self):
        # Their ZipFile takes names in another way than the one of a desktop, which is also that of Android 14.
        with tempfile.TemporaryDirectory() as old:
            done = subprocess.run(["javac", "-nowarn", "-d", old, "--patch-module", f"java.base={ROOT / 'parity/android8'}",
                                   str(ROOT / "parity/android8/java/util/zip/ZipFile.java")], capture_output=True, text=True)
            self.assertEqual(done.returncode, 0, done.stderr)
            checks = [("AppProjectCheck", check) for check in java_checks("AppProjectCheck")]
            checks += [("AppFilesCheck", check) for check in ("unplacedObjectKeepsItsHeight", "extraFilesInThePackageAreLeftAlone", "objectNumbersMayRepeatInOtherFiles",
                                                              "unsafeNamesAreStillRefused", "macCompanionFilesAreSkipped", "savedProjectsWithLongHistoryOpenAgain")]
            with ThreadPoolExecutor(4) as workers:
                for result in [workers.submit(self.run_check, name, check, "--patch-module", f"java.base={old}") for name, check in checks]:
                    result.result()


# The flag of a build, for the checks that are about that build.
BUILDS = {"thePilotBuildSendsItsOwnPackageAndNoOther": ["-Dalloy.pilot=true"],
          "aSavedRecipeWithAnUnknownNameIsToldBeforeSlicing": ["-Dalloy.native=true"]}

for _name in ("AppFilesCheck", "AppFacesCheck", "AppProjectCheck", "AppHelpersCheck", "AppGeometryCheck", "AppRecipeCheck", "AppLimitsCheck", "AppPlacementCheck", "AppPrintCheck", "AppPrinterCheck", "AppViewCheck", "AppJobsCheck", "AppRouteCheck", "AppImportCheck", "AppSupportCheck", "AppWallCheck", "AppWaitCheck", "AppRoundTripCheck"):
    for _check in java_checks(_name):
        _words = re.sub(r"([A-Z0-9]+)", r"_\1", _check).lower()
        setattr(AppJavaTest, f"test_{_words}", lambda self, name=_name, check=_check: self.run_check(name, check, *BUILDS.get(check, [])))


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


class SourceRulesTest(unittest.TestCase):
    def test_every_window_is_a_sheet(self):
        # One look for all of them: the name, the i, the text and the buttons come from Sheet. The platform's own rows and lists do not.
        sheets = 0
        for path in JAVA.glob("*.java"):
            text = path.read_text(encoding="utf-8")
            self.assertNotIn("new AlertDialog.Builder(", text, path.name)
            self.assertNotRegex(text, r"new (?:CheckBox|RadioButton|RadioGroup|ListView|Spinner|ToggleButton)\(", path.name)
            for line, chain in chains(text, "new Sheet("):
                calls = own_calls(chain)
                sheets += 1
                self.assertFalse({"setItems", "setSingleChoiceItems", "setMultiChoiceItems", "setAdapter"} & set(calls), f"{path.name}:{line}: use Choices for a list")
                # A filled button goes on. A window with nothing to go on to has a quiet one.
                self.assertNotRegex(chain, r'setPositiveButton\("(?:Close|Done|OK|Cancel)"', f"{path.name}:{line}")
        self.assertGreater(sheets, 20)
        # Text comes in the sizes that Look names, apart from the few large ones of a page.
        for path in JAVA.glob("*.java"):
            if path.name not in {"Look.java", "LearningIllustrationView.java"}:
                for size in re.findall(r"(?:look\.text|[^.\w]label)\([^;]*?, (\d+(?:\.\d+)?)f?, look\.", path.read_text(encoding="utf-8")):
                    self.assertIn(float(size), {10, 12, 13}, f"{path.name}: a text of {size} sp")

    def test_saving_over_a_file_empties_it_first(self):
        opened = 0
        for path in JAVA.glob("*.java"):
            for call in re.findall(r"openOutputStream\(([^()]*)\)", path.read_text(encoding="utf-8")):
                opened += 1
                self.assertTrue(call.endswith('"wt"'), f"{path.name}: openOutputStream({call}) keeps the end of a longer file")
        self.assertGreater(opened, 0)

    def test_nothing_waits_in_line_behind_another_app_or_a_server(self):
        text = (JAVA / "MainActivity.java").read_text(encoding="utf-8")
        for call in re.finditer(r"getContentResolver\(\)\.(openInputStream|openOutputStream|openFileDescriptor|query|getType)\(([^,()]*)", text):
            if call[2] == "materialized.uri":  # A file of Alloy's own.
                continue
            before = text[:call.start()]
            self.assertGreater(before.rfind("OtherApps.askFor("), len(before) - 220, call[0])
        for lane in ("importExecutor", "sliceFiles"):
            for block in re.findall(lane + r"\.submit\(\(\) -> \{(.*?)\n        \}\);", text, re.S):
                for server in ("ByokVisualizationProvider(", "inspectCertificateFingerprint("):
                    self.assertNotIn(server, block)
        store = (JAVA / "ModelStore.java").read_text(encoding="utf-8")
        self.assertNotRegex(store, r"synchronized Materialized materialize")
        self.assertNotIn("synchronized (ModelStore.class)", (JAVA / "ModelBundleExtractor.java").read_text(encoding="utf-8"))
        # Whatever is under way can be given up from the bar and with Back.
        methods = dict(java_methods(JAVA / "MainActivity.java"))
        self.assertIn("this::cancelTransfer", methods["refreshActions"])
        self.assertIn("nothingSaved(transferTo)", methods["cancelTransfer"])

    def test_a_tap_finds_what_is_drawn(self):
        surface = dict(java_methods(JAVA / "GlesViewportSurface.java"))
        self.assertRegex(surface["hitTest"], r"toolpathOnly \|\|[^;]*return -1;")
        self.assertIn("partsApart() ? presentationExplodeOffsets(", surface["hitTest"])
        self.assertIn("partsApart() ? presentationExplodeOffsets(", (JAVA / "GlesViewportSurface.java").read_text(encoding="utf-8").split("void uploadMesh(")[1])

    def test_every_view_with_paths_has_the_plate_they_were_made_for(self):
        methods = dict(java_methods(JAVA / "MainActivity.java"))
        shown = [name for name, body in methods.items() if re.search(r"\bscene\.setResult\(", body)]
        self.assertEqual(shown, ["showImmersiveView"])
        for name in shown:
            self.assertIn("scene.setBuildVolume(config.bedX, config.bedY, config.bedZ)", methods[name], name)
        self.assertIn("viewport.setBuildVolume(config.bedX, config.bedY, config.bedZ)", methods["updateRecipeMarkers"])
        self.assertIn("viewport.setNoPrintArea(Slicer.noPrintArea(config))", methods["updateRecipeMarkers"])
        # The plate is drawn anew when only its size has changed.
        self.assertIn("machineBedX != bedX || machineBedY != bedY", (JAVA / "GlesViewportSurface.java").read_text(encoding="utf-8"))

    def test_the_picture_in_a_file_is_painted_from_the_back_to_the_front(self):
        drawing = dict(java_methods(JAVA / "GlesViewportSurface.java"))["drawThumbnail"]
        self.assertEqual(drawing.count("ViewCamera.seenFrom(yaw, pitch,"), 2)
        self.assertIn("order.sort((a, b) -> Float.compare(avgDepth(z, current.triangles, a), avgDepth(z, current.triangles, b)))", drawing)

    def test_pages_that_fill_the_screen_stay_clear_of_its_bars(self):
        text = (JAVA / "MainActivity.java").read_text(encoding="utf-8")
        for full in re.finditer(r"\.setLayout\(-1, -1\)", text):
            method = text[text.rfind("\n    private ", 0, full.start()):full.end() + 120]
            self.assertTrue("clearOfBars(" in method or "enterPresentationMode(window)" in method, method[:80])

    def test_the_field_guide_does_not_read_its_pictures_with_every_letter(self):
        methods = dict(java_methods(JAVA / "MainActivity.java"))
        self.assertNotIn("BitmapFactory", methods["addLearnArtwork"])
        self.assertIn("learnPictures.get(asset)", methods["learnPicture"])

    def test_what_is_saved_about_a_printer_or_a_service_can_be_removed(self):
        methods = dict(java_methods(JAVA / "MainActivity.java"))
        self.assertIn("forgetPrinter(", methods["showPrinterPairing"])
        self.assertIn("credentialStore.clear()", methods["forgetPrinter"])
        self.assertIn("visualizationCredentialStore.clear()", methods["showVisualization"])
        # A saved key is looked at only together with the address it is about to go to.
        reuse = methods["showVisualization"]
        self.assertLess(reuse.index("saved.isFor(endpoint"), reuse.index("key = saved.apiKey"))
        # Another printer does not start with the code and the certificate of the one before.
        for field in ("accessCode", "fingerprint"):
            self.assertIn(f'{field}.setText("")', methods["showDiscoveredPrinters"])

    def test_the_screen_leaves_reading_and_checking_sliced_files_to_other_threads(self):
        text = (JAVA / "MainActivity.java").read_text(encoding="utf-8")
        for heavy in ("SliceResultStore.", "ArtifactStore.stage(", "ArtifactStore.recover(", "ArtifactStore.sha256(", "ArtifactValidator.", "SliceRequestStore.fingerprint("):
            self.assertFalse(re.search(r"\b" + re.escape(heavy), text), heavy)
        for heavy in ("SliceRestore.single(", "SliceRestore.plate(", "PackageFile.ready("):
            before = text[:text.index(heavy)]
            self.assertGreater(before.rfind("sliceFiles.submit("), before.rfind("\n    private "), heavy)
        # The check for the printer runs in the step that withPackage takes to its thread.
        self.assertRegex(text, r'withPackage\("Share[^"]*", "[^"]*", artifact -> \{\s*try \{\s*GcodePackageValidator')

    def test_controls_are_large_enough_to_touch_and_text_to_read(self):
        # ScreensCheck measures what each screen makes of it; here stands that everything comes from one place.
        look = (JAVA / "Look.java").read_text(encoding="utf-8")
        self.assertGreaterEqual(int(re.search(r"TOUCH = (\d+);", look)[1]), 48)
        self.assertGreaterEqual(float(re.search(r"float SMALLEST_TEXT = (\d+)f;", look)[1]), 10)
        self.assertIn("setTextSize(Math.max(SMALLEST_TEXT, size))", look)
        arc = (JAVA / "ArcNavigationBar.java").read_text(encoding="utf-8")
        self.assertIn("int hit = look.dp(Look.TOUCH);", arc)
        self.assertIn("labelSize(size * getResources().getDisplayMetrics().scaledDensity", arc)

    def test_nothing_newer_than_the_oldest_phone_is_called_unasked(self):
        oldest = int(re.search(r"minSdk (\d+)", (ROOT / "app/build.gradle").read_text(encoding="utf-8"))[1])
        since = {"setAccessibilityHeading": 28, "setAccessibilityPaneTitle": 28, "setStateDescription": 30, "WindowInsets.Type": 30, "getInsetsController": 30, "setDecorFitsSystemWindows": 30}
        for path in JAVA.glob("*.java"):
            for name, body in java_methods(path):
                for call, level in since.items():
                    if level > oldest and call in body:
                        self.assertRegex(body[:body.index(call)], r"SDK_INT (?:>=|<) \d+", f"{path.name} {name}: {call}")

    def test_every_view_takes_its_colours_from_the_theme(self):
        # Colours with a number of their own are those of things: what is printed, drawn in a picture or lit in the 3D view.
        things = {"Look.java", "StudioPreviewRenderer.java", "GlesViewportSurface.java"}
        for path in JAVA.glob("*.java"):
            if path.name not in things:
                self.assertNotRegex(path.read_text(encoding="utf-8"), r"Color\.(?:rgb|argb|parseColor|WHITE|BLACK|GRAY)\b|(?:setTextColor|setBackgroundColor|setColor)\(0x(?!22000000)", path.name)
        # Sizes too: a number of pixels is another size on every phone.
        for path in JAVA.glob("*.java"):
            self.assertNotRegex(path.read_text(encoding="utf-8"), r"\.setCornerRadius\(\d", path.name)

    def test_the_3d_view_is_described_whenever_it_changes(self):
        text = (JAVA / "ViewportView.java").read_text(encoding="utf-8")
        for method in ("setModel", "setResult", "setToolpathOnly", "setSelectedLayer", "setMachineStudy"):
            body = text[text.index(f"public void {method}("):]
            self.assertIn("describe()", body[:body.index("\n    }") if "{\n" in body.split("\n", 1)[0] + "\n" else body.index("\n")], method)

    def test_a_job_that_ends_out_of_sight_leaves_a_notification(self):
        for name in ("SliceJobService", "BatchSliceJobService"):
            text = (JAVA / f"{name}.java").read_text(encoding="utf-8")
            self.assertIn("stopWhenIdle(jobId)", text[text.index("} finally {"):])
            ends = dict(java_methods(JAVA / f"{name}.java"))["stopWhenIdle"]
            self.assertLess(ends.index("stopForeground(true)"), ends.index("leaveWord(ended)"), name)
            word = text[text.index("private void leaveWord("):]
            word = word[:word.index("\n    }")]
            self.assertIn("setAutoCancel(true)", word)
            self.assertNotIn("setOngoing", word)

    def test_the_view_uses_the_camera_that_is_checked(self):
        text = (JAVA / "GlesViewportSurface.java").read_text(encoding="utf-8")
        self.assertNotIn("android.opengl.Matrix", text)
        self.assertEqual(text.count("camera.matrix(subject("), 2)
        self.assertEqual(text.count("ViewCamera.fileToModel("), 2)
        self.assertIn("getScaledTouchSlop()", text)

    def test_the_rule_for_windows_sees_what_it_should(self):
        bad = 'new Sheet(this, look).setTitle("a;b").setMessage(text(1)).setItems(x, (d, w) -> { go(); }).show();'
        good = 'new Sheet(this, look).setMessage("a").setPositiveButton("b", (d, w) -> { new Other(c).setItems(x, y).show(); }).show();'
        calls = lambda text: set(own_calls(next(chains(text, "new Sheet("))[1]))
        self.assertTrue(calls(bad) >= {"setMessage", "setItems"})
        self.assertNotIn("setItems", calls(good))

    def test_text_reads_on_every_ground_in_both_themes(self):
        def light(colour):
            parts = [int(colour[i:i + 2], 16) / 255 for i in (0, 2, 4)]
            parts = [c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4 for c in parts]
            return 0.2126 * parts[0] + 0.7152 * parts[1] + 0.0722 * parts[2]

        for folder in ("values", "values-night"):
            named = dict(re.findall(r'<color name="look_(\w+)">#(?:FF)?([0-9A-Fa-f]{6})</color>', (RES / folder / "colors.xml").read_text(encoding="utf-8")))
            pairs = [(text, ground) for text in ("ink", "dim", "accent", "ok", "warn", "bad") for ground in ("ground", "panel")] + [("ink", "control"), ("on_accent", "accent")]
            for text, ground in pairs:
                with self.subTest(f"{folder}: {text} on {ground}"):
                    a, b = sorted((light(named[text]), light(named[ground])))
                    self.assertGreaterEqual((b + 0.05) / (a + 0.05), 4.5)

    def test_dialogs_follow_the_theme(self):
        for folder in ("values", "values-v31"):
            self.assertIn('<item name="android:alertDialogTheme">@style/AlloyDialog</item>', (RES / folder / "styles.xml").read_text(encoding="utf-8"), folder)
        self.assertIn('name="AlloyDialogWindow" parent="android:style/Theme.Material.Light.Dialog.Alert"', (RES / "values/styles.xml").read_text(encoding="utf-8"))
        self.assertIn('name="AlloyDialogWindow" parent="android:style/Theme.Material.Dialog.Alert"', (RES / "values-night/styles.xml").read_text(encoding="utf-8"))

    def test_the_app_stays_open_when_a_file_or_a_keyboard_arrives(self):
        manifest = (ROOT / "app/src/main/AndroidManifest.xml").read_text(encoding="utf-8")
        self.assertIn('android:launchMode="singleTask"', manifest)
        changes = set(re.search(r'android:configChanges="([^"]+)"', manifest)[1].split("|"))
        self.assertLessEqual({"orientation", "screenSize", "smallestScreenSize", "screenLayout", "keyboard", "keyboardHidden", "navigation", "uiMode"}, changes)

    def test_files_from_other_apps_are_offered_under_every_name_phones_use(self):
        manifest = (ROOT / "app/src/main/AndroidManifest.xml").read_text(encoding="utf-8")
        filters = [f for f in re.findall(r"<intent-filter>.*?</intent-filter>", manifest, re.S) if "mimeType" in f]
        self.assertEqual([re.search(r"action\.(\w+)", f)[1] for f in filters], ["VIEW", "SEND", "SEND_MULTIPLE"])
        for one in filters:
            for kind in ("model/stl", "application/vnd.ms-pki.stl", "application/sla", "application/octet-stream", "model/obj", "model/3mf", "application/zip"):
                self.assertIn(f'"{kind}"', one)

    def test_every_change_to_model_or_recipe_drops_the_old_result(self):
        methods = java_methods(JAVA / "MainActivity.java")
        # The recipe of another plate comes with that plate, whose own result then takes the place of the one on screen.
        other_plate = {name for name, body in methods if "takeRecipeOfPlate();" in body}
        self.assertEqual(other_plate, {"switchPlate", "backTo"})
        self.assertIn("hideResult()", dict(methods)["switchPlate"])
        self.assertEqual({name for name, body in methods if "backTo(" in body} - {"backTo"}, {"returnToPlate", "loadUris"})
        changing = {name: body for name, body in methods if re.search(r"\bcopyConfig\(\w+(?:\.\w+)?, (?:this\.)?config\)", body) and name not in ("onCreate", "takeRecipeOfPlate")
                    or re.search(r"\bprepareModelMutation\(", body) and name != "prepareModelMutation"}
        # Every new size, turn, place and layout goes through reshape, and every body made here through generateModel and applyLoadedModel.
        self.assertLessEqual({"useRecipe", "recipeForm", "applyImportedProject", "reshape", "generateModel", "startNativeBoolean", "repairGeometry"}, set(changing))
        self.assertGreaterEqual(len(changing), 7)
        for name, body in changing.items():
            with self.subTest(name):
                self.assertRegex(body, r"discardResults\(OpenForms\.About\.|applyLoadedModel\(|clearLoadedModelForPlate\(")
        self.assertIn("discardResults(OpenForms.About.MODEL)", dict(methods)["clearLoadedModelForPlate"])
        dropped = "".join(dict(methods)[name] for name in ("discardResults", "hideResult", "takeSliceOffScreen"))
        for what in ("slice = null", "stagedArtifact = null", "setResult(null)", "shownSlice.dropped()", "cancelPackage()", "status.setText("):
            self.assertIn(what, dropped)
        # What a batch has of a plate is used only while it is the slice of that plate as it is now, and nothing reads the batch past that.
        self.assertIn("BatchSliceRequestStore.identity(plate, recipeNow(plate.index).config).equals(result.identity)", dict(methods)["slicedInBatch"])
        self.assertEqual({name for name, body in methods if "lastBatch.plates" in body}, {"slicedInBatch", "forgetInBatch", "withPackage", "joinPlates", "restoreForegroundBatchAsync"})
        # A plate that is sliced by itself joins with the identity it has then, and the others go along with theirs.
        self.assertRegex(dict(methods)["joinPlates"], r"if \(other\.plate\.index != plate\.index\) all\.add\(other\);")

    def test_forms_read_their_boxes_through_showForm(self):
        # The button of a window closes it whatever its listener finds, and everything typed is gone.
        text = (JAVA / "MainActivity.java").read_text(encoding="utf-8")
        for line, chain in chains(text, "new Sheet("):
            if "setPositiveButton" in own_calls(chain): self.assertNotRegex(chain, r"typedNumber|typedWhole|typedText|parseFloat|parseInt|new FormMistake", f"MainActivity.java:{line}")
        self.assertGreaterEqual(text.count("showForm(new Sheet(this, look)"), 11)
        self.assertNotIn("Optional SHA-256", text)

    def test_forms_close_when_what_they_show_changes(self):
        text = (JAVA / "MainActivity.java").read_text(encoding="utf-8")
        methods = java_methods(JAVA / "MainActivity.java")
        # Whatever takes another recipe or model says so, or a form from before would write the old one back.
        for name, body in methods:
            if name not in ("onCreate", "copyConfig") and re.search(r"\bcopyConfig\(\w+(?:\.\w+)?, (?:this\.)?config\)|\.applyTo\(config\)", body):
                self.assertRegex(body, r"OpenForms\.About\.RECIPE|closeFormsOfOtherPlate\(\)", name)
            if re.search(r"(?:^|\W)sourceModel = |(?<![.\w])model = (?!null;\s*\n\s*sourceModel = null;\s*\n\s*unmodified)", body) and name not in ("onCreate", "rebuildModel"):
                self.assertRegex(body, r"OpenForms\.About\.MODEL|reshape\(|showEmptyPlate|loadShowcase", name)
        methods = dict(methods)
        self.assertIn("closeForms(changed)", methods["discardResults"])
        for about in ("RECIPE", "MODEL", "SLICE"): self.assertIn(f"OpenForms.About.{about}", methods["closeFormsOfOtherPlate"])
        self.assertIn("closeForms(OpenForms.About.SLICE)", methods["takeSliceOffScreen"])
        self.assertIn("closeForms(OpenForms.About.STOCK)", methods["updateInventorySummary"])
        self.assertIn("openForms.opened(window, about)", methods["showForm"])
        # A form that is about nothing else in the app is named here.
        alone = {"showPrinterPairing", "showAddInventoryItem"}
        forms = 0
        for name, body in methods.items():
            for line, chain in chains(re.sub(r"(?m)^\s*//.*$", "", body), "showForm("):
                if name == "showForm": continue
                forms += 1
                self.assertEqual(bool(re.search(r"\},(?: draft != null,)? OpenForms\.About\.\w+\)$", chain)), name not in alone, name)
        self.assertGreaterEqual(forms, 11)
        # Lists and questions whose buttons act on the recipe, the plate or the slice they were opened for.
        for name in ("showParts", "showPart", "showBundledProfilePicker", "showMaterialRecipePicker", "showProfileReview", "resetImportedProfile",
                     "reviewBeforeSlicing", "beginBatchSliceAfterPermission", "showPlates", "showMirrorModel", "showModelHistory", "showMoreActions", "showPrintPlan",
                     "showInspection", "askIfNotPrintable", "showInventoryItem"):
            body = methods[name]
            self.assertEqual(len(re.findall(r'\.show\((?:"\w+")?\)', body)), body.count("follow(") + body.count("Toast.makeText(") + body.count("bundled fallback profile is unavailable"), name)

    def test_back_gives_up_what_is_short_and_keeps_what_is_long(self):
        methods = dict(java_methods(JAVA / "MainActivity.java"))
        back = methods["onBackPressed"]
        offered = set(re.findall(r'action\("", "Cancel", this::(\w+)\)', methods["refreshActions"]))
        long = {"cancelTransfer", "cancelSlice", "cancelBatchSlice"}
        self.assertLessEqual({"cancelVisualization", "cancelModeling", "cancelGeometryRepair", "cancelImportOnRequest", "stopPackage"} | long, offered)
        for cancel in offered - long | {"cancelProfileImport"}:
            self.assertIn(cancel + "()", back)
        for cancel in long:
            self.assertNotIn(cancel, back)
        for state in ("projectTransferring", "batchTransferring", "batchSlicing", "slicing", "printerBusy"):
            self.assertRegex(back, rf"\b{state}\b[^{{]*\{{\s*moveTaskToBack\(true\);")
        # Every button that ends work asks first.
        for name in ("showMoreActions", "showActiveArcOperation"):
            self.assertIn("askToStop(", methods[name], name)

    def test_a_cancelled_batch_is_not_started_by_its_writer(self):
        methods = dict(java_methods(JAVA / "MainActivity.java"))
        self.assertIn("if (!batchSliceJobStore.begin(jobId, displayName, populated)) return;", methods["saveBatchRequest"])
        for name, body in methods.items():
            if name != "forgetBatch": self.assertNotRegex(body, r"batchSliceJobStore\.clear\(\);\s*activeBatchSliceJobId = null", name)

    def test_a_slip_beside_a_form_does_not_throw_it_away(self):
        form = dict(java_methods(JAVA / "MainActivity.java"))["showForm"]
        self.assertIn("setCanceledOnTouchOutside(false)", form)
        left = form[form.index("setOnCancelListener("):]
        # Back asks first when something was entered, and the form is still there behind the question.
        self.assertLess(left.index(".equals(opened)"), left.index("dialog.show()"))
        self.assertLess(left.index("dialog.show()"), left.index("Leave without your changes?"))

    def test_every_model_is_read_and_sliced_the_same_way(self):
        # Another way to a mesh or to an engine is another way to measure a model.
        load = dict(java_methods(JAVA / "MainActivity.java"))["loadUris"]
        opened = (JAVA / "OpenedFiles.java").read_text(encoding="utf-8")
        self.assertEqual((load.count("opened.add"), opened.count("PlateModel.read("), load.count("PlateModel.read(")), (2, 1, 0))
        batch = (JAVA / "BatchSliceJobController.java").read_text(encoding="utf-8")
        self.assertIn("PlateModel.forEngine(loadPlate(", batch)
        for text in (load, opened, batch):
            for shortcut in ("MeshModel.read(", "MeshModel.combine(", ".repair("):
                self.assertNotIn(shortcut, text)
        starts = {path.name for path in JAVA.glob("*.java") if re.search(r"\bengine\.slice\(", path.read_text(encoding="utf-8"))}
        self.assertEqual(starts, {"BatchSliceJobController.java", "SliceJobController.java", "SliceJobService.java"})
        self.assertIn("SliceRequestStore.read(", (JAVA / "SliceJobService.java").read_text(encoding="utf-8"))
        self.assertNotIn("sliceJobs.start(", (JAVA / "MainActivity.java").read_text(encoding="utf-8"))

    def test_a_restored_plate_does_not_bring_back_the_recipe_of_its_file(self):
        load = dict(java_methods(JAVA / "MainActivity.java"))["loadUris"]
        opened = (JAVA / "OpenedFiles.java").read_text(encoding="utf-8")
        self.assertIn("importConfig, !restoreTransform);", load)
        self.assertIn("Slicer.Config config, boolean readRecipe) {", opened)
        self.assertEqual(opened.count("recipe.add("), 1)
        self.assertEqual(opened.count("if (package3mf && readRecipe) recipe.add("), 1)
        for change in ("writeImportedProfile(", "rememberProfile(", ".applyTo(", "saveRecipe("):
            self.assertNotIn(change, load + opened)

    def test_a_plate_is_laid_out_in_the_width_it_was_made_for(self):
        methods = dict(java_methods(JAVA / "MainActivity.java"))
        load = methods["loadUris"]
        self.assertEqual(load.count("PlateModel.together("), 2)
        self.assertEqual(load.count("layoutWidth)"), 2)
        self.assertRegex(load, r"layoutWidth = restoreTransform \? plateChange\.packingWidth\(")
        self.assertLess(load.index("packingWidth = layoutWidth;"), load.index("applyLoadedModel(combined"))
        for name in ("saveCurrentPlate", "currentPlateSnapshot"):
            self.assertIn("geometryRepairEnabled, packingWidth)", methods[name], name)
        # Plates of an earlier version are for the printer the app starts with, so that is settled before anything can change it.
        start = methods["onCreate"]
        for store in ("plateStore", "modelHistoryStore"):
            at = start.index(f"{store}.fillPackingWidth(PlateStore.packingWidthBefore(config))")
            self.assertLess(start.index("profile.startIn(config)"), at)
            self.assertLess(at, start.index("restoreSavedPlate()"))

    def test_nothing_on_a_plate_changes_while_all_plates_are_sliced(self):
        methods = dict(java_methods(JAVA / "MainActivity.java"))
        wait = methods["editsWait"]
        for state in ("printerBusy", "importing", "slicing", "batchSlicing"):
            self.assertIn(f"!{state}", wait)
        for name in ("showPartTransform", "applyBundledProfile", "resetImportedProfile"):
            self.assertIn("editsWait()", methods[name], name)
        guarded = ("repairGeometry", "restoreOriginalGeometry", "autoArrangeParts", "showPrepare", "switchPlate", "createPlate", "canMutateModel")
        for name in guarded:
            self.assertRegex(methods[name], r"\bbatchSlicing\b", name)
        self.assertIn("profileImporting", methods["beginBatchSliceAfterPermission"])

    def test_an_empty_plate_leaves_the_results_of_the_others(self):
        methods = dict(java_methods(JAVA / "MainActivity.java"))
        self.assertIn("showEmptyPlate()", methods["switchPlate"])
        shown = methods["switchPlate"] + methods["showEmptyPlate"]
        self.assertIn("hideResult()", shown)
        for loss in ("discardResults()", "clearLoadedModelForPlate()", "batchSliceJobStore", "batchSliceJobs", "lastBatch"):
            self.assertNotIn(loss, shown)

    def test_an_answer_that_arrives_before_the_plate_is_back_waits_for_it(self):
        methods = dict(java_methods(JAVA / "MainActivity.java"))
        text = (JAVA / "MainActivity.java").read_text(encoding="utf-8")
        answers = methods["onActivityResult"]
        for request in re.findall(r"int (REQUEST_\w+) =", text):
            if request != "REQUEST_NOTIFICATIONS":
                self.assertIn(request, answers)
        # Android may have closed the app while the picker was open. Nothing in the answer may look at the plate before it is there.
        for call in re.findall(r"\b((?:write|read|import)\w+)\((?:chosen|sources|uris)\b", answers):
            self.assertRegex(answers, r"(whenRestored|whenSliceIsBack)\(\(\) -> (?:\{[^}]*?)?" + call + r"\(", call)
        for needs_slice in ("writeExport", "writeBatchArchive", "writeViewExport"):
            self.assertIn(f"whenSliceIsBack(() -> {needs_slice}(chosen))", answers)
        waits = methods["whenSliceIsBack"]
        self.assertIn("importing || batchRestoring || shownSlice.isReading()", waits)
        self.assertIn("afterRestore.add(() -> whenSliceIsBack(action))", waits)
        # Whether the slice arrives, fails or is no longer wanted, those who wait hear of it.
        self.assertRegex(methods["openFinishedSlice"], r"sliceRead\([^;]*;\s*runAfterRestore\(\);")
        self.assertIn("runAfterRestore()", methods["takeSliceOffScreen"])

    def test_save_to_never_leaves_an_empty_file_without_a_word(self):
        methods = dict(java_methods(JAVA / "MainActivity.java"))
        for name in ("writeExport", "writeBatchArchive", "writeProjectArchive", "writeProfileExport", "writeViewExport", "writeVisualizationExport"):
            body = methods[name]
            self.assertIn("nothingSaved(", body, name)
            for back in re.finditer(r"\breturn;", body):
                before = body[:back.start()].rstrip()
                self.assertTrue(re.search(r"nothingSaved\([^;]*;$|== null\)$|isFinishing\(\)\)$", before), f"{name} gives up in silence: {before[-120:]}")
        self.assertIn("nothingSaved(destination)", methods["withPackage"])
        self.assertIn("nothingSaved(exportingTo)", methods["cancelPackage"])
        empty = (JAVA / "EmptyDocument.java").read_text(encoding="utf-8")
        self.assertRegex(empty, r"== 0L\) DocumentsContract\.deleteDocument\(")

    def test_a_saved_project_can_be_opened_from_the_history_later(self):
        answers = dict(java_methods(JAVA / "MainActivity.java"))["onActivityResult"]
        for request in ("REQUEST_PROJECT_EXPORT", "REQUEST_PROJECT_OPEN"):
            block = answers[answers.index(f"request == {request}"):]
            self.assertIn("rememberUriPermission(chosen, data.getFlags())", block[1:].split("REQUEST_", 2)[1].split("}")[0], request)

    def test_the_open_inventory_follows_every_change(self):
        methods = dict(java_methods(JAVA / "MainActivity.java"))
        self.assertIn("fillInventoryRows()", methods["updateInventorySummary"])
        self.assertIn("removeAllViews()", methods["fillInventoryRows"])
        for name, body in methods.items():
            for change in re.finditer(r"inventoryStore\.(addCustom|addOne|addQuantity|useOne|useQuantity|markServiced|setExactQuantity|delete|restoreSnapshot)\(", body):
                self.assertIn("updateInventorySummary()", body[change.end():], f"{name}: {change[1]}")
        # A second list over the first is how an old amount came back.
        opened = [name for name, body in methods.items() if "showInventory()" in body and name != "showInventory"]
        self.assertTrue(set(opened).isdisjoint({"showAddInventoryItem", "showSetInventoryQuantity", "showInventoryItem"}), opened)

    def test_the_screen_leaves_work_on_models_to_another_thread(self):
        text = (JAVA / "MainActivity.java").read_text(encoding="utf-8")
        methods = dict(java_methods(JAVA / "MainActivity.java"))
        self.assertIn("importExecutor.submit(", methods["modelWork"])
        heavy = (r"\.layFlat\(|\.autoOrient\(|ModelWorkbench\.mirror\(|ModelWorkbench\.createArray\(|MeshModel\.combine\(|MeshModel\.read\(|ModelWorkbench\.toStoredStl\("
                 r"|PlateRoom\.(?:of|plates|staying|turned)\(|ModelWorkbench\.toBinaryStl\(|PartPlacement\.(?:place|carried|arranged)\(|PreparationValidator\.validate\(|\.repair\(")
        found = 0
        for name, body in methods.items():
            for call in re.finditer(heavy, body):
                found += 1
                if name in ("rebuildModel", "of", "loadShowcaseModel", "loadShowcaseWithoutReplacingSavedProject"):
                    continue
                before = body[:call.start()]
                # Inside a step that is handed to the other thread, and not in what comes back on the screen.
                self.assertRegex(before, r"\(\) -> |importExecutor\.submit\(", f"{name}: {call[0]}")
                self.assertGreaterEqual(max(before.rfind("() -> "), before.rfind("submit(() -> ")), before.rfind("mainHandler.post("), f"{name}: {call[0]}")
        self.assertGreater(found, 12)
        self.assertNotIn("Shape.of(", methods["modelWork"])
        for name in ("transformModel", "autoArrangeParts", "showPartTransform", "restoreOriginalGeometry"):
            self.assertRegex(methods[name], r"\(\) -> Shape\.of\(", name)
        # The recipe can be changed while the model is checked, and then that check says nothing about it.
        self.assertRegex(methods["startSlice"], r"if \(asked == changes\) reviewBeforeSlicing\(report\);\s*else startSlice\(\);")
        self.assertIn("changes++;", methods["discardResults"])
        self.assertIn("Cancel", methods["refreshActions"][methods["refreshActions"].index("(modeling)"):][:300])

    def test_long_work_never_lands_on_another_plate(self):
        methods = dict(java_methods(JAVA / "MainActivity.java"))
        opened = methods["stillOpen"]
        for part in ("model == onScreen", "plate == activePlateIndex", "!importing"): self.assertIn(part, opened)
        # Whatever is made of the model on another thread and put on the plate afterwards asks first.
        for name, body in methods.items():
            for block in re.finditer(r"importExecutor\.submit\(\(\) -> \{(.*?)\n        \}\);", body, re.S):
                back = block[1][block[1].find("mainHandler.post("):]
                if re.search(r"\bsourceModel = |\bmodel = |then\.run\(|applyLoadedModel\(", back) and name != "loadUris":
                    self.assertIn("stillOpen(onScreen, ", back, name)
        self.assertIn("modelWork(", methods["startNativeBoolean"])
        self.assertNotIn("importExecutor", methods["startNativeBoolean"])
        self.assertIn("stillOpen(", methods["modelWork"])
        self.assertIn("stillOpen(", methods["repairGeometry"])
        # Another model or an empty plate ends the work on this one, and nothing is sliced while the model is being changed.
        for name in ("loadUris", "showEmptyPlate"):
            for stop in ("cancelModeling();", "cancelGeometryRepair();"): self.assertIn(stop, methods[name], name)
        for name in ("beginSlice", "beginBatchSliceAfterPermission"):
            for busy in ("modeling", "repairingGeometry"): self.assertRegex(methods[name], rf"\|\| {busy}\b", name)

    def test_an_opened_project_has_its_files_for_good(self):
        methods = dict(java_methods(JAVA / "MainActivity.java"))
        loading = methods["loadUris"]
        for store in ("plateStore", "modelHistoryStore"):
            self.assertLess(loading.index(store + ".readdress(moved)"), loading.index("applyLoadedModel(combined"))
        # Until it is opened or turned down, nothing but the question on the screen knows its files.
        self.assertIn("offeredProject = imported;", methods["offerImportedProject"])
        self.assertIn("offeredProject.referencedPlates()", methods["pruneModelCache"])
        self.assertIn("projectTransferring", methods["pruneModelCache"].split("return;")[0])
        self.assertEqual(methods["offerImportedProject"].count("forgetOffer(imported)"), 2)

    def test_files_are_offered_under_the_name_of_the_model(self):
        text = (JAVA / "MainActivity.java").read_text(encoding="utf-8")
        titles = re.findall(r"putExtra\(Intent\.EXTRA_TITLE, (.*)\);", text)
        self.assertGreaterEqual(len(titles), 4)
        for title in titles:
            self.assertRegex(title, r"FileNames\.for|^\"", title)
            self.assertNotIn("currentPlateLabel", title)

    def test_the_recipe_takes_the_layer_heights_of_its_nozzle(self):
        form = (JAVA / "MainActivity.java").read_text(encoding="utf-8")
        for field in ("layerHeight", "firstLayerHeight"):
            self.assertRegex(form, rf"next\.{field} = typedNumber\([^;]*LayerHeights\.least\(opened\), LayerHeights\.most\(opened\)\);")
        self.assertRegex(form, r"next\.supportThresholdDegrees = typedNumber\([^;]*opened\.supportAngle\(\), 1f, 90f\);")
        # What is written into a file is the angle that was used, not the 0 for automatic.
        self.assertNotIn("number(config.supportThresholdDegrees)", (JAVA / "GcodePackageWriter.java").read_text(encoding="utf-8"))

    def test_the_keystore_makes_its_own_iv(self):
        found = 0
        for path in JAVA.glob("*CredentialStore.java"):
            for call in re.findall(r"init\(Cipher\.ENCRYPT_MODE,[^;]*;", path.read_text(encoding="utf-8")):
                found += 1
                self.assertNotIn("GCMParameterSpec", call, path.name)
        self.assertEqual(found, 2)

    def test_a_request_the_printer_never_got_does_not_end_the_print(self):
        methods = dict(java_methods(JAVA / "PrinterJobService.java"))
        self.assertIn("mayBePrinting() ? PrinterTransport.State.RECOVERY_REQUIRED", methods["recordFailure"])
        self.assertNotIn("failJob(", methods["controlJob"])
        self.assertIn("if (state == PrinterTransport.State.FAILED) refused(", methods["controlJob"])
        self.assertIn("if (state == PrinterTransport.State.FAILED) failJob(", methods["cancelJob"])
        self.assertNotIn("finishWorker(", methods["refused"])
        self.assertIn("EXTRA_REFUSED", (JAVA / "MainActivity.java").read_text(encoding="utf-8"))

    def test_no_job_is_a_kind_that_android_closes_the_app_for(self):
        # Android 15 ends data transfers after six hours, and closes an app that has no answer to that.
        manifest = (ROOT / "app/src/main/AndroidManifest.xml").read_text(encoding="utf-8")
        services = re.findall(r'<service\s+android:name="\.(\w+)".*?foregroundServiceType="([\w|]+)"', manifest, re.S)
        self.assertEqual(len(services), 3)
        for name, kind in services:
            text = (JAVA / f"{name}.java").read_text(encoding="utf-8")
            self.assertEqual("dataSync" in kind, "@Override public void onTimeout(int startId, int foregroundServiceType)" in text, name)
            self.assertEqual("dataSync" in kind, "FOREGROUND_SERVICE_TYPE_DATA_SYNC" in text, name)

    def test_jobs_say_so_when_memory_runs_out(self):
        for name in ("SliceJobService", "BatchSliceJobService", "SliceJobController", "BatchSliceJobController"):
            self.assertRegex((JAVA / f"{name}.java").read_text(encoding="utf-8"), r"Exception \| OutOfMemoryError", name)


def java_methods(path):
    """Name and text of each method that starts at the first level of a class."""
    text = path.read_text(encoding="utf-8")
    starts = [(m.start(), m[1]) for m in re.finditer(r"^    (?:@Override )?(?:public |private |protected |static |final |synchronized )*(?:<\w+> )?[\w.<>\[\]]+ (\w+)\([^;=]*?\)(?: throws [\w., ]+)? \{", text, re.M)]
    return [(name, text[at:text.find("\n    }\n", at)]) for at, name in starts]


if __name__ == "__main__":
    unittest.main()
