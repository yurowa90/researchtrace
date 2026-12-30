"""Reproducible small synthetic oracle; no files, network or student input.

The oracle uses direct slices, pairwise interval edges, graph traversal and
Cartesian products. It does not reuse the core's find, sweep, DSU or DFS.
Only component source indices, classifications and capped solution counts are
compared, so assertion output cannot contain text, IDs or selected intervals.
"""

import importlib.util
import itertools
from pathlib import Path
import random
import unittest


MODULE = Path(__file__).resolve().parents[1] / "scripts" / "p8_occurrence_audit.py"
SPEC = importlib.util.spec_from_file_location("p8_occurrence_audit", MODULE)
AUDIT = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(AUDIT)

SEED = 61103
CASES = 1200


def overlap(left, right):
    return left[0] == right[0] and left[1] < right[2] and right[1] < left[2]


def oracle(sources, units):
    options = [
        [
            (unit_index, start, start + len(source))
            for unit_index, text in enumerate(units)
            for start in range(len(text) - len(source) + 1)
            if text[start:start + len(source)] == source
        ]
        for source in sources
    ]
    graph = [set() for _ in sources]
    for left in range(len(sources)):
        for right in range(left):
            if any(overlap(a, b) for a in options[left] for b in options[right]):
                graph[left].add(right)
                graph[right].add(left)

    pending = set(range(len(sources)))
    result = []
    while pending:
        first = min(pending)
        stack = [first]
        members = {first}
        while stack:
            for neighbor in graph[stack.pop()]:
                if neighbor not in members:
                    members.add(neighbor)
                    stack.append(neighbor)
        pending -= members
        indices = sorted(members)
        if not options[first]:
            status, solutions = "absent", 0
        else:
            # Exhaust every combination, including conflicts. The public core
            # only reports up to two solutions, so cap after complete counting.
            solutions = sum(
                1
                for slots in itertools.product(*(options[index] for index in indices))
                if all(
                    not overlap(slots[left], slots[right])
                    for left in range(len(slots))
                    for right in range(left)
                )
            )
            solutions = min(solutions, 2)
            status = ("capacity_conflict", "unique", "ambiguous")[solutions]
        result.append((indices, status, solutions))
    return result


class ExhaustiveOccurrenceOracle(unittest.TestCase):
    def test_fixed_1200_small_synthetic_cases(self):
        rng = random.Random(SEED)
        for case in range(CASES):
            sources = [
                rng.choice(("a", "b", "aa", "ab", "ba", "bb", "aba"))
                for _ in range(rng.randrange(1, 5))
            ]
            units = [
                "".join(rng.choice("ab") for _ in range(rng.randrange(6)))
                for _ in range(rng.randrange(4))
            ]
            with self.subTest(case=case):
                result = AUDIT.audit_page(
                    [{"id": str(index), "text": text} for index, text in enumerate(sources)],
                    [{"id": str(index), "text": text} for index, text in enumerate(units)],
                )
                actual = [
                    (
                        component["source_indices"],
                        component["status"],
                        component["solutions_seen"],
                    )
                    for component in result["components"]
                ]
                self.assertEqual(actual, oracle(sources, units))


if __name__ == "__main__":
    unittest.main()
