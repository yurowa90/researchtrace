"""Synthetic summary-address pretests for the chief's offline diagnostic.

Only the current summary statements (or their future pure function) are compiled.
No main(), fitz, argument parser, document input, or diagnostic output is run.
"""

import ast
from collections import Counter
from decimal import Decimal
from pathlib import Path
import re
import unittest


SOURCE_PATH = Path(__file__).resolve().parents[1] / "scripts" / "p8_grade_source_audit.py"
TREE = ast.parse(SOURCE_PATH.read_text(encoding="utf8"))
BLOCK = "synthetic-block"


def _one(nodes, code):
    if len(nodes) != 1:
        raise AssertionError(code)
    return nodes[0]


def _summary_assignment(node):
    return (
        isinstance(node, ast.Assign)
        and len(node.targets) == 1
        and isinstance(node.targets[0], ast.Name)
        and node.targets[0].id == "summary"
        and isinstance(node.value, ast.Call)
        and isinstance(node.value.func, ast.Attribute)
        and isinstance(node.value.func.value, ast.Name)
        and node.value.func.value.id == "table"
        and node.value.func.attr == "get"
        and len(node.value.args) == 1
        and isinstance(node.value.args[0], ast.Constant)
        and node.value.args[0].value == "summary"
        and not node.value.keywords
    )


def _load_seam():
    need = _one([node for node in TREE.body
                 if isinstance(node, ast.FunctionDef) and node.name == "need"], "NEED_SEAM")
    main = _one([node for node in TREE.body
                 if isinstance(node, ast.FunctionDef) and node.name == "main"], "MAIN_SEAM")
    functions = [node for node in TREE.body
                 if isinstance(node, ast.FunctionDef) and node.name == "audit_summary_value"]
    namespace = {"Counter": Counter, "Decimal": Decimal, "re": re}
    if functions:
        function = _one(functions, "PURE_SUMMARY_SEAM")
        _one([node for node in ast.walk(main)
              if isinstance(node, ast.Call) and isinstance(node.func, ast.Name)
              and node.func.id == "audit_summary_value"], "PURE_SUMMARY_WIRING")
        module = ast.Module(body=[need, function], type_ignores=[])
        exec(compile(ast.fix_missing_locations(module), str(SOURCE_PATH), "exec"), namespace)
        return "pure-function", namespace["audit_summary_value"]

    seams = []
    for owner in ast.walk(main):
        statements = getattr(owner, "body", None)
        if not isinstance(statements, list):
            continue
        for index, node in enumerate(statements[:-1]):
            if _summary_assignment(node) and isinstance(statements[index + 1], ast.If):
                seams.append([node, statements[index + 1]])
    statements = _one(seams, "INLINE_SUMMARY_SEAM")
    module = ast.Module(body=[need, *statements], type_ignores=[])
    code = compile(ast.fix_missing_locations(module), str(SOURCE_PATH), "exec")

    def inline(field, block_id, raw, rects):
        env = {**namespace, "table": {"blockId": block_id, "summary": {"credits": field}},
               "raw": raw, "rects": rects, "stats": Counter()}
        exec(code, env)
        return env["stats"]

    return "current-inline", inline


SEAM_KIND, AUDIT = _load_seam()


def sample():
    raw = [
        ["학기", "교과", "과목", "학점", "원점수/과목평균", "성취도",
         "성취도별분포비율", "석차등급", "수강자수", "비고"],
        ["1", "가상 교과", "가상 과목", "2", "85/70", "A", "", "3", "20", ""],
        ["이수학점합계", "", "", "5", "", "", "", "", "", ""],
    ]
    rects = [[[col * 10, row * 10, (col + 1) * 10, (row + 1) * 10]
              for col in range(10)] for row in range(3)]
    field = {"state": "value", "value": 5, "raw": "5", "rule": "synthetic-summary",
             "inputs": [{"blockId": BLOCK, "row": 2, "col": 3}]}
    return field, raw, rects


def call(data):
    field, raw, rects = data
    return AUDIT(field, BLOCK, raw, rects)


class SummaryAddressContracts(unittest.TestCase):
    def rejected(self, data, code=None):
        # TypeError/IndexError are not the required fixed-code input rejection.
        with self.assertRaises(ValueError) as caught:
            call(data)
        self.assertRegex(str(caught.exception), r"^[A-Z_]+$")
        self.assertNotIn(BLOCK, str(caught.exception))
        self.assertNotIn("PRIVATE_SENTINEL", str(caught.exception))
        if code is not None:
            self.assertEqual(str(caught.exception), code)

    def test_positive_first_summary_value(self):
        out = call(sample())
        self.assertEqual(out["summaryValuesExact"], 1)
        self.assertTrue(all(type(value) is int for value in out.values()), "COUNTERS_ONLY")
        self.assertNotIn(BLOCK, str(out))

    def test_zero_and_second_closed_label_are_valid(self):
        data = sample()
        data[1][2][0] = "이수 단위\n합계"
        data[1][2][3] = " \n0\t "
        data[0].update(value=0, raw="0")
        self.assertEqual(call(data)["summaryValuesExact"], 1)

    def test_negative_row_cannot_alias_last_summary(self):
        data = sample()
        data[0]["inputs"][0]["row"] = -1
        self.rejected(data, "SUMMARY_ADDRESS")

    def test_boolean_row_cannot_alias_first_body_row(self):
        data = sample()
        data[1][1], data[1][2] = data[1][2], data[1][1]
        data[0]["inputs"][0]["row"] = True
        self.rejected(data, "SUMMARY_ADDRESS")

    def test_noninteger_rows_are_fixed_rejections(self):
        for value in (2.0, "2", None, False):
            with self.subTest(kind=type(value).__name__):
                data = sample()
                data[0]["inputs"][0]["row"] = value
                self.rejected(data, "SUMMARY_ADDRESS")

    def test_header_row_zero_is_not_summary_address(self):
        data = sample()
        data[0]["inputs"][0]["row"] = 0
        self.rejected(data, "SUMMARY_ADDRESS")

    def test_out_of_bounds_rows_are_fixed_rejections(self):
        for value in (3, 100, -4):
            with self.subTest(case="bounds"):
                data = sample()
                data[0]["inputs"][0]["row"] = value
                self.rejected(data, "SUMMARY_ADDRESS")

    def test_columns_are_exact_integer_three(self):
        for value in (2, 4, -7, True, False, 3.0, "3", None):
            with self.subTest(kind=type(value).__name__):
                data = sample()
                data[0]["inputs"][0]["col"] = value
                code = "SUMMARY_COLUMN" if type(value) is int and value >= 0 else "SUMMARY_ADDRESS"
                self.rejected(data, code)

    def test_wrong_block_is_not_a_source_reference(self):
        data = sample()
        data[0]["inputs"][0]["blockId"] = "PRIVATE_SENTINEL"
        self.rejected(data, "SUMMARY_REF")

    def test_later_duplicate_summary_cannot_replace_first(self):
        data = sample()
        data[1][1] = ["이수단위합계", "", "", "7", "", "", "", "", "", ""]
        self.rejected(data, "SUMMARY_NOT_FIRST")

    def test_first_summary_still_valid_when_later_duplicate_exists(self):
        data = sample()
        data[1][1] = ["이수단위합계", "", "", "7", "", "", "", "", "", ""]
        data[0].update(value=7, raw="7")
        data[0]["inputs"][0]["row"] = 1
        self.assertEqual(call(data)["summaryValuesExact"], 1)

    def test_unknown_summary_label_is_rejected(self):
        data = sample()
        data[1][2][0] = "합계"
        self.rejected(data, "SUMMARY_LABEL")

    def test_none_captions_are_fixed_rejections(self):
        for row, col in ((0, 3), (2, 0)):
            with self.subTest(case="none-caption"):
                data = sample()
                data[1][row][col] = None
                self.rejected(data, "SUMMARY_HEADER" if row == 0 else "SUMMARY_LABEL")

    def test_missing_rectangle_is_rejected(self):
        data = sample()
        data[2][2][3] = None
        self.rejected(data, "SUMMARY_COLUMN")

    def test_non_singleton_reference_is_rejected(self):
        for refs in ([], [{"blockId": BLOCK, "row": 2, "col": 3}] * 2):
            with self.subTest(case="ref-count"):
                data = sample()
                data[0]["inputs"] = refs
                self.rejected(data, "SUMMARY_REF")

    def test_malformed_field_and_source_shapes_are_fixed_rejections(self):
        for index in range(9):
            with self.subTest(case=index):
                field, raw, rects = sample()
                if index == 0:
                    field = None
                elif index == 1:
                    field = []
                elif index == 2:
                    raw = None
                elif index == 3:
                    raw = []
                elif index == 4:
                    raw[0] = None
                elif index == 5:
                    raw[1].pop()
                elif index == 6:
                    rects = None
                elif index == 7:
                    rects.pop()
                else:
                    rects[1].pop()
                self.rejected((field, raw, rects), "SUMMARY_SHAPE")

    def test_nonvalue_and_unknown_states_are_rejected(self):
        for state in ("missing", "invalid", "ambiguous", "not-applicable", "unknown", None):
            with self.subTest(kind=type(state).__name__):
                data = sample()
                data[0].update(state=state, value=None)
                self.rejected(data, "SUMMARY_STATE")

    def test_reference_structure_and_missing_address_keys_are_distinct(self):
        for refs in (None, (), {}, [None], [[]]):
            with self.subTest(case="reference-shape"):
                data = sample()
                data[0]["inputs"] = refs
                self.rejected(data, "SUMMARY_REF")
        data = sample()
        del data[0]["inputs"]
        self.rejected(data, "SUMMARY_REF")
        for key, code in (("blockId", "SUMMARY_REF"),
                          ("row", "SUMMARY_ADDRESS"), ("col", "SUMMARY_ADDRESS")):
            with self.subTest(key=key):
                data = sample()
                del data[0]["inputs"][0][key]
                self.rejected(data, code)

    def test_source_number_requires_an_unrepaired_ascii_token(self):
        for token in ("５", "٥", "5\n0", "5 0", "5e0", "+5", "5.", "", "NaN", "Infinity"):
            with self.subTest(case="source-token"):
                data = sample()
                data[1][2][3] = token
                # A DTO's repaired token must never repair the source literal.
                if token in ("5\n0", "5 0"):
                    data[0].update(value=50, raw="50")
                self.rejected(data, "SUMMARY_NUMBER")

    def test_value_requires_finite_matching_json_number(self):
        for value in (True, False, "5", None, [], {}, float("nan"),
                      float("inf"), float("-inf"), 4, 10 ** 5000):
            with self.subTest(kind=type(value).__name__):
                data = sample()
                data[0]["value"] = value
                self.rejected(data, "SUMMARY_VALUE")
        data = sample()
        del data[0]["value"]
        self.rejected(data, "SUMMARY_VALUE")

    def test_external_whitespace_and_fractional_numbers_are_valid(self):
        for token, value in ((" \n5.0\t ", 5.0), ("0.5", 0.5)):
            with self.subTest(case="valid-decimal"):
                data = sample()
                data[1][2][3] = token
                data[0].update(raw=token.strip(), value=value)
                self.assertEqual(call(data)["summaryValuesExact"], 1)


if __name__ == "__main__":
    unittest.main()
