"""Guard the Android export/share UI boundary against print-ready bypasses."""

import unittest
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]


class HandoffSafetyTests(unittest.TestCase):
    def test_every_external_share_route_checks_print_readiness_first(self) -> None:
        source = (ROOT / "app/src/main/java/com/mbaliga/alloy/MainActivity.java").read_text(
            encoding="utf-8"
        )
        start = source.index("private void sharePackage(boolean preferBambuHandy)")
        end = source.index("private void openViewExport()", start)
        share_method = source[start:end]

        # The menu offers sharing by the same answer, and the route asks again by itself.
        block_start = source.index("private String shareBlock()")
        block = source[block_start:source.index("\n    }", block_start)]
        self.assertRegex(block, r"return BambuHandyHandoff\.validationBlockReason\(\s*true, slice\.engineVerified, profile != null && profile\.verified,\s*"
                                r"SupportEngineStatus\.physicalPrintReady\(config, slice\)\);")
        self.assertIn('if (shareBlock() == null) {\n                    action("File", "Share"', source)
        gate = share_method.index("String handoffBlock = shareBlock();")
        blocked_return = share_method.index("if (handoffBlock != null)", gate)
        staging = share_method.index("withPackage(", blocked_return)
        package_validation = share_method.index("GcodePackageValidator.validateForPhysicalPrint(", staging)
        uri_creation = share_method.index("ArtifactShareProvider.uriFor(", package_validation)
        branch = share_method.rindex("openShareTarget(")

        self.assertLess(gate, blocked_return)
        self.assertLess(blocked_return, staging)
        self.assertLess(staging, package_validation)
        self.assertLess(package_validation, uri_creation)
        self.assertLess(package_validation, branch)
        # Nothing else opens the share sheet, and the file is only passed on when its check raised nothing.
        self.assertEqual(source.count("openShareTarget("), 2)
        self.assertEqual((source.count("BambuHandyHandoff.targetedShare("), source.count("BambuHandyHandoff.chooserShare(")), (1, 1))
        package_start = source.index("private void withPackage(")
        with_package = source[package_start:source.index("private void cancelPackage()", package_start)]
        made = with_package.index("PackageFile.ready(")
        checked = with_package.index("there.run(ready)", made)
        refused = with_package.index("if (error != null)", checked)
        passed_on = with_package.index("else here.run(artifact)", refused)
        self.assertLess(refused, passed_on)
        self.assertEqual(with_package.count("here.run("), 2)  # "there.run(" and the one above
        self.assertIn("return;", share_method[blocked_return:staging])
        self.assertIn("sharePackage(false)", source)
        self.assertIn("sharePackage(true)", source)


if __name__ == "__main__":
    unittest.main()
