"""Synthetic handwritten contracts for the local occurrence diagnostic; no real files."""
import copy
import importlib.util
import json
from pathlib import Path
import unittest

MODULE = Path(__file__).resolve().parents[1] / "scripts" / "p8_occurrence_audit.py"
spec = importlib.util.spec_from_file_location("p8_occurrence_audit", MODULE)
audit = importlib.util.module_from_spec(spec)
spec.loader.exec_module(audit)


def items(texts, prefix):
    return [{"id": f"{prefix}{i}", "text": text} for i, text in enumerate(texts)]


class OccurrenceContracts(unittest.TestCase):
    def check(self, sources, units, expected, **kwargs):
        result = audit.audit_page(items(sources, "s"), items(units, "u"), **kwargs)
        counts = {key: 0 for key in ["absent", "capacity_conflict", "unique", "ambiguous", "unknown"]}
        counts.update(expected)
        self.assertEqual(result["counts"], {"total": len(sources), **counts})
        self.assertEqual(sum(counts.values()), len(sources))
        self.assertEqual(result["index_unit"], "unicode-code-point")
        indices = [i for component in result["components"] for i in component["source_indices"]]
        self.assertEqual(sorted(indices), list(range(len(sources))))
        return result

    def test_01_empty(self):
        self.assertEqual(self.check([], [], {})["components"], [])

    def test_02_one_unique(self):
        r = self.check(["ab"], ["ab"], {"unique": 1})
        self.assertEqual(r["components"][0]["solutions_seen"], 1)
        self.assertTrue(r["components"][0]["search_complete"])

    def test_03_adjacent_ranges_in_one_unit(self):
        self.check(["ab", "cd"], ["abcd"], {"unique": 2})

    def test_04_repeated_source_cannot_reuse_one_slot(self):
        self.check(["ab", "ab"], ["ab"], {"capacity_conflict": 2})

    def test_05_occurrence_swaps_are_ambiguous(self):
        self.check(["ab", "ab"], ["abab"], {"ambiguous": 2})

    def test_06_partial_overlap_causes_capacity_conflict(self):
        self.check(["ab", "bc"], ["abc"], {"capacity_conflict": 2})

    def test_07_overlapping_matches_are_enumerated(self):
        self.check(["aa"], ["aaa"], {"ambiguous": 1})

    def test_08_overlapping_slots_cannot_both_be_used(self):
        self.check(["aa", "aa"], ["aaa"], {"capacity_conflict": 2})

    def test_09_backtrack_not_greedy(self):
        self.check(["ab", "abc"], ["abc", "ab"], {"unique": 2})

    def test_10_absent_is_distinct_from_capacity_conflict(self):
        self.check(["x", "ab"], ["ab"], {"absent": 1, "unique": 1})

    def test_11_independent_components_keep_results(self):
        self.check(["ab", "bc", "z"], ["abc", "z"], {"capacity_conflict": 2, "unique": 1})

    def test_12_do_not_join_unit_boundaries(self):
        self.check(["ab"], ["a", "b"], {"absent": 1})

    def test_13_identical_text_different_units_is_real_capacity(self):
        self.check(["a"], ["a", "a"], {"ambiguous": 1})

    def test_14_code_points_not_utf16(self):
        self.check(["😀", "가"], ["😀가"], {"unique": 2})

    def test_15_no_hidden_normalization(self):
        self.check(["가"], ["가"], {"absent": 1})

    def test_16_duplicate_source_id_rejected(self):
        with self.assertRaises(audit.AuditInputError):
            audit.audit_page([{"id": "same", "text": "a"}, {"id": "same", "text": "a"}], items(["a"], "u"))

    def test_17_duplicate_physical_unit_id_rejected(self):
        with self.assertRaises(audit.AuditInputError):
            audit.audit_page(items(["a"], "s"), [{"id": "same", "text": "a"}, {"id": "same", "text": "a"}])

    def test_18_truncated_candidates_never_unique(self):
        r = self.check(["a"], ["aa"], {"unknown": 1}, limits={"max_candidates": 1})
        self.assertFalse(r["components"][0]["candidate_enumeration_complete"])

    def test_19_one_solution_before_cap_is_unknown(self):
        r = self.check(["a"], ["a", "a"], {"unknown": 1}, limits={"max_search_nodes": 2})
        self.assertEqual(r["components"][0]["solutions_seen"], 1)
        self.assertFalse(r["components"][0]["search_complete"])

    def test_20_two_solutions_suffice(self):
        r = self.check(["a"], ["aaa"], {"ambiguous": 1}, limits={"max_search_nodes": 3})
        self.assertEqual(r["components"][0]["solutions_seen"], 2)

    def test_21_page_scope_does_not_borrow_neighbor(self):
        self.check(["ab"], ["cd"], {"absent": 1})
        self.check(["cd"], ["ab"], {"absent": 1})

    def test_22_clock_cap_is_unknown(self):
        calls = iter([0.0, 2.0])
        r = self.check(["a"], ["a"], {"unknown": 1}, limits={"max_seconds": 1}, clock=lambda: next(calls, 2.0))
        self.assertEqual(r["components"][0]["cap_reason"], "time")

    def test_23_no_raw_text_ids_or_assignment_in_output(self):
        sources = [{"id": "source-sensitive-marker", "text": "PRIVATE_SENTINEL"}]
        units = [{"id": "unit-sensitive-marker", "text": "PRIVATE_SENTINEL"}]
        before = copy.deepcopy((sources, units))
        result = audit.audit_page(sources, units)
        rendered = json.dumps(result)
        for token in ["PRIVATE_SENTINEL", "source-sensitive-marker", "unit-sensitive-marker", "assignment"]:
            self.assertNotIn(token, rendered)
        self.assertEqual((sources, units), before)

    def test_24_invalid_empty_source_and_limits(self):
        for args in [(items([""], "s"), []), (items(["a"], "s"), [{"id": "u", "text": 7}])]:
            with self.assertRaises(audit.AuditInputError):
                audit.audit_page(*args)
        for limits in [{"max_candidates": 0}, {"max_sources": True}, {"max_seconds": float("nan")}, {"max_seconds": 10**1000}, {"typo": 1}]:
            with self.assertRaises(audit.AuditInputError):
                audit.audit_page(items(["a"], "s"), items(["a"], "u"), limits=limits)

    def test_25_find_budget_does_not_claim_absence(self):
        self.check(["x"], ["aaaa"], {"unknown": 1}, limits={"max_find_work": 1})

    def test_26_input_size_is_rejected_without_reflection(self):
        with self.assertRaises(audit.AuditInputError) as caught:
            audit.audit_page(items(["SECRET_SENTINEL"], "s"), [], limits={"max_string_chars": 2})
        self.assertNotIn("SECRET_SENTINEL", str(caught.exception))

    def test_27_completed_component_survives_later_search_cap(self):
        r = self.check(["z", "a"], ["z", "a", "a"], {"unique": 1, "unknown": 1}, limits={"max_search_nodes": 4})
        self.assertEqual(r["components"][0]["status"], "unique")
        self.assertEqual(r["components"][1]["solutions_seen"], 1)

    def test_28_transitive_conflicts_are_one_component(self):
        r = self.check(["ab", "bc", "cd"], ["abcd"], {"capacity_conflict": 3})
        self.assertEqual(r["components"][0]["source_indices"], [0, 1, 2])
        self.assertEqual(len(r["components"]), 1)

    def test_29_component_construction_cap_invalidates_page(self):
        r = self.check(["a", "b"], ["ab"], {"unknown": 2}, limits={"max_interval_checks": 1})
        self.assertEqual(len(r["components"]), 1)
        self.assertTrue(r["components"][0]["candidate_enumeration_complete"])
        self.assertEqual(r["components"][0]["cap_reason"], "interval_checks")


if __name__ == "__main__":
    unittest.main()
