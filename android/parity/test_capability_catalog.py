import json
import sys
import tempfile
import unittest
from pathlib import Path


REPOSITORY = Path(__file__).resolve().parents[1]
if str(REPOSITORY) not in sys.path:
    sys.path.insert(0, str(REPOSITORY))

from ci import validate_capability_catalog as validator


class CapabilityCatalogValidationTests(unittest.TestCase):
    def current_catalog(self):
        return json.loads((REPOSITORY / "app/src/main/assets/capabilities/bambu-initial-v1.json")
                          .read_text(encoding="utf-8"))

    def validate(self, value):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "catalog.json"
            path.write_text(json.dumps(value), encoding="utf-8")
            validator.validate_catalog(path)

    def assert_rejected(self, value, expected):
        with self.assertRaisesRegex(ValueError, expected):
            self.validate(value)

    def test_current_catalog_is_a_valid_fail_closed_initial_cohort(self):
        self.validate(self.current_catalog())

    def test_what_the_page_lists_has_a_plain_name(self):
        for printer in self.current_catalog()["printers"]:
            for name in [each["name"] for each in printer["materials"]] + [each["title"] for each in printer["feed_routes"]]:
                with self.subTest(printer["name"], name=name):
                    self.assertNotRegex(name, r"[(]|polymer|CF/GF|Third-party|Hub|direct feed")

    def test_the_line_on_the_page_agrees_with_the_source(self):
        for material, change, expected in (("abs", {"fit": "good"}, "only where the source says ideal"), ("pla", {"fit": "care"}, "only where the source says ideal"),
                                           ("abs", {"fit": "unknown"}, "only where the source advises against it"), ("tpu", {"plain": "From any feeder"}, "stays out of the AMS lite"),
                                           ("pla", {"fit": "fine"}, "unknown fit"), ("pla", {"plain": "Exact route qualification is required"}, "not a short plain line"),
                                           ("pla", {"plain": ""}, "non-empty text")):
            value = self.current_catalog()
            next(each for each in value["printers"][0]["materials"] if each["id"] == material).update(change)
            with self.subTest(change):
                self.assert_rejected(value, expected)

    def test_rejects_non_official_capability_source(self):
        value = self.current_catalog()
        value["printers"][0]["source_url"] = "https://example.test/a1-mini"
        self.assert_rejected(value, "direct HTTPS bambulab.com URL")

    def test_rejects_accidental_direct_send_promotion(self):
        value = self.current_catalog()
        value["printers"][0]["alloy_direct_send"] = "Qualified"
        self.assert_rejected(value, "must stay not qualified")

    def test_rejects_p1s_ams2pro_route_without_firmware_and_capacity_caveats(self):
        value = self.current_catalog()
        route = next(route for route in value["printers"][2]["feed_routes"] if route["id"] == "ams-2-pro")
        route["note"] = "Bambu supports this on P1 Series."
        self.assert_rejected(value, "must retain firmware, capacity and Alloy qualification caveats")

    def test_rejects_a1_ams_route_without_hub_requirement(self):
        value = self.current_catalog()
        route = next(route for route in value["printers"][1]["feed_routes"] if route["id"] == "ams-2-pro")
        route["state"] = "Supported"
        self.assert_rejected(value, "must have a sourced hub requirement")

    def test_rejects_a1_mini_ams_route_without_hub_and_official_source(self):
        value = self.current_catalog()
        route = next(route for route in value["printers"][0]["feed_routes"] if route["id"] == "regular-ams")
        route["state"] = "Supported"
        route.pop("source_url")
        self.assert_rejected(value, "must have a sourced hub requirement")

    def test_rejects_a1_mini_ams_route_without_separation_caveats(self):
        value = self.current_catalog()
        route = next(route for route in value["printers"][0]["feed_routes"] if route["id"] == "ams-ht")
        route["note"] = "Supported."
        self.assert_rejected(value, "must distinguish beta introduction from stable firmware and retain route/qualification caveats")

    def test_rejects_missing_a1_mini_spool_form(self):
        value = self.current_catalog()
        value["printers"][0]["spool_forms"] = value["printers"][0]["spool_forms"][:-1]
        self.assert_rejected(value, "must disclose complete, refill, third-party and regular-AMS spool forms")

    def test_rejects_missing_individual_a1_mini_material_class(self):
        value = self.current_catalog()
        value["printers"][0]["materials"] = [
            material for material in value["printers"][0]["materials"]
            if material["id"] != "petg-cf"
        ]
        self.assert_rejected(value, "must disclose each ideal and not-recommended material class separately")

    def test_rejects_unofficial_material_or_spool_sources(self):
        material_source = self.current_catalog()
        material_source["printers"][0]["materials"][0]["source_url"] = "https://example.test/pla"
        self.assert_rejected(material_source, "material.source_url must be a direct HTTPS bambulab.com URL")
        spool_source = self.current_catalog()
        spool_source["printers"][0]["spool_forms"][0]["source_url"] = "https://example.test/spool"
        self.assert_rejected(spool_source, "spool_form.source_url must be a direct HTTPS bambulab.com URL")

    def test_rejects_material_direct_send_promotion(self):
        value = self.current_catalog()
        value["printers"][0]["materials"][0]["alloy_direct_send"] = "Qualified"
        self.assert_rejected(value, "material must stay unavailable for Alloy direct send")

    def test_rejects_broad_a1_mini_pva_ams_lite_compatibility(self):
        value = self.current_catalog()
        pva = next(material for material in value["printers"][0]["materials"]
                   if material["id"] == "pva")
        pva["ams_lite_status"] = "Dry PVA only is listed for AMS Lite."
        self.assert_rejected(value, "must explicitly exclude wet/damp material from AMS Lite")

    def test_rejects_generic_ams_lite_source_for_dry_pva_exception(self):
        value = self.current_catalog()
        pva = next(material for material in value["printers"][0]["materials"]
                   if material["id"] == "pva")
        pva["ams_lite_source_url"] = "https://ca.store.bambulab.com/products/ams-lite"
        self.assert_rejected(value, "must cite Bambu's PVA product guidance")


if __name__ == "__main__":
    unittest.main()
