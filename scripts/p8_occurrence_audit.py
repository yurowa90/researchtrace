"""Bounded, page-local occurrence capacity diagnostic over caller-owned strings.

No normalization, I/O, source authority, or semantic approval is performed. Unit
IDs identify physical text storage: different IDs remain independent capacity.
Returned indices identify sources only; text, IDs and selected intervals are
never returned. ``search_complete`` means exhaustive search: two solutions prove
ambiguity without requiring exhaustion. Counts classify whole conflict components,
not the number of sources that a partial matching could accommodate.
"""

import math
import time


class AuditInputError(ValueError):
    """Invalid input, with a fixed message that cannot reflect caller data."""


_DEFAULTS = {
    "max_sources": 512,
    "max_units": 8192,
    "max_total_chars": 2_000_000,
    "max_string_chars": 200_000,
    "max_candidates": 200_000,
    "max_find_work": 40_000_000,
    "max_search_nodes": 50_000,
    "max_interval_checks": 4_000_000,
    "max_seconds": 5.0,
}
_STATES = ("absent", "capacity_conflict", "unique", "ambiguous", "unknown")


class _WorkCap(Exception):
    def __init__(self, reason):
        self.reason = reason


def _limits(value):
    if value is None:
        return dict(_DEFAULTS)
    if type(value) is not dict or any(key not in _DEFAULTS for key in value):
        raise AuditInputError("INPUT_INVALID")
    result = dict(_DEFAULTS)
    for key, number in value.items():
        if key == "max_seconds":
            try:
                if (
                    type(number) not in (int, float)
                    or not math.isfinite(number)
                    or number <= 0
                ):
                    raise AuditInputError("INPUT_INVALID")
            except OverflowError:
                raise AuditInputError("INPUT_INVALID") from None
        elif type(number) is not int or number <= 0:
            raise AuditInputError("INPUT_INVALID")
        result[key] = number
    return result


def _texts(value, count_limit, limits, source, total):
    if type(value) is not list:
        raise AuditInputError("INPUT_INVALID")
    if len(value) > count_limit:
        raise AuditInputError("INPUT_LIMIT")
    seen = set()
    result = []
    for item in value:
        if type(item) is not dict or len(item) != 2 or set(item) != {"id", "text"}:
            raise AuditInputError("INPUT_INVALID")
        identity, text = item["id"], item["text"]
        if (
            type(identity) is not str
            or not identity
            or type(text) is not str
            or (source and not text)
        ):
            raise AuditInputError("INPUT_INVALID")
        # Bound IDs as well as text before hashing or retaining them.
        if max(len(identity), len(text)) > limits["max_string_chars"]:
            raise AuditInputError("INPUT_LIMIT")
        total += len(identity) + len(text)
        if total > limits["max_total_chars"]:
            raise AuditInputError("INPUT_LIMIT")
        if identity in seen:
            raise AuditInputError("INPUT_INVALID")
        seen.add(identity)
        result.append(text)
    return result, total


class _Budget:
    def __init__(self, limits, clock):
        if not callable(clock):
            raise AuditInputError("INPUT_INVALID")
        self.limits = limits
        self.clock = clock
        self.spent = {}
        self.started = self._now()
        self.last = self.started

    def _now(self):
        try:
            value = self.clock()
            if type(value) not in (int, float) or not math.isfinite(value):
                raise ValueError
            return value
        except Exception:
            raise AuditInputError("INPUT_INVALID") from None

    def check(self):
        now = self._now()
        if now < self.last:
            raise AuditInputError("INPUT_INVALID")
        self.last = now
        if now - self.started >= self.limits["max_seconds"]:
            raise _WorkCap("time")

    def charge(self, name, amount=1):
        self.check()
        current = self.spent.get(name, 0)
        if amount > self.limits["max_" + name] - current:
            raise _WorkCap(name)
        self.spent[name] = current + amount


def _component(indices, status, solutions, enumeration=True, complete=True, reason=None):
    return {
        "source_indices": indices,
        "status": status,
        "solutions_seen": solutions,
        "candidate_enumeration_complete": enumeration,
        "search_complete": complete,
        "cap_reason": reason,
    }


def _result(total, components):
    counts = {"total": total, **{state: 0 for state in _STATES}}
    for component in components:
        counts[component["status"]] += len(component["source_indices"])
    return {"index_unit": "unicode-code-point", "counts": counts, "components": components}


def _enumerate(sources, units, budget):
    candidates = [[] for _ in sources]
    intervals = [[] for _ in units]
    for source_index, needle in enumerate(sources):
        for unit_index, haystack in enumerate(units):
            budget.charge("find_work")
            start = 0
            last_start = len(haystack) - len(needle)
            while start <= last_start:
                # Conservative logical work bound; not a measured CPU count.
                budget.charge("find_work", len(haystack) - start + len(needle))
                found = haystack.find(needle, start)
                if found < 0:
                    break
                budget.charge("candidates")
                end = found + len(needle)
                candidates[source_index].append((unit_index, found, end))
                intervals[unit_index].append((found, end, source_index))
                start = found + 1  # Include overlapping Unicode-code-point matches.
    budget.check()
    return candidates, intervals


def _components(intervals, count, budget):
    parents = list(range(count))
    sizes = [1] * count

    def root(index):
        while parents[index] != index:
            parents[index] = parents[parents[index]]
            index = parents[index]
        return index

    def union(left, right):
        left, right = root(left), root(right)
        if left == right:
            return
        if sizes[left] < sizes[right]:
            left, right = right, left
        parents[right] = left
        sizes[left] += sizes[right]

    for rows in intervals:
        budget.check()
        rows.sort()
        rightmost = -1
        representative = None
        for start, end, source_index in rows:
            budget.charge("interval_checks")
            if start < rightmost:
                union(representative, source_index)
                rightmost = max(rightmost, end)
            else:
                representative = source_index
                rightmost = end
    groups = {}
    for index in range(count):
        budget.check()
        groups.setdefault(root(index), []).append(index)
    return sorted(groups.values(), key=lambda group: group[0])


def _search(indices, candidates, budget):
    if not candidates[indices[0]]:
        return _component(indices, "absent", 0)
    # MRV changes exploration order only, never the permitted intervals.
    order = sorted(indices, key=lambda index: (len(candidates[index]), index))
    next_candidate = [0] * (len(order) + 1)
    chosen = [None] * len(order)
    occupied = {}
    depth = 0
    solutions = 0
    try:
        budget.charge("search_nodes")  # Root is a visited search state.
        while True:
            budget.check()
            if depth == len(order):
                solutions += 1
                if solutions == 2:
                    return _component(indices, "ambiguous", 2, complete=False)
                depth -= 1
                occupied[chosen[depth][0]].pop()
                continue
            options = candidates[order[depth]]
            if next_candidate[depth] == len(options):
                next_candidate[depth] = 0
                if depth == 0:
                    break
                depth -= 1
                occupied[chosen[depth][0]].pop()
                continue
            candidate = options[next_candidate[depth]]
            next_candidate[depth] += 1
            unit, start, end = candidate
            conflict = False
            for other_start, other_end in occupied.get(unit, ()):
                budget.charge("interval_checks")
                if start < other_end and other_start < end:
                    conflict = True
                    break
            if conflict:
                continue
            budget.charge("search_nodes")
            chosen[depth] = candidate
            occupied.setdefault(unit, []).append((start, end))
            depth += 1
            next_candidate[depth] = 0
    except _WorkCap as cap:
        return _component(indices, "unknown", solutions, complete=False, reason=cap.reason)
    return _component(indices, "unique" if solutions == 1 else "capacity_conflict", solutions)


def audit_page(sources, units, *, limits=None, clock=time.monotonic):
    """Classify one page without exposing text or resolving semantic ambiguity.

    Limits count input IDs plus text in Python code points. Work counters are
    shared by the whole page. Enumeration/construction caps invalidate the page;
    search caps preserve components already completed and mark unfinished work
    unknown. No interval is shared by two sources in a complete solution.
    """
    bounds = _limits(limits)
    source_texts, total = _texts(sources, bounds["max_sources"], bounds, True, 0)
    unit_texts, _ = _texts(units, bounds["max_units"], bounds, False, total)
    budget = _Budget(bounds, clock)
    if not source_texts:
        return _result(0, [])
    enumeration_complete = False
    try:
        candidates, intervals = _enumerate(source_texts, unit_texts, budget)
        enumeration_complete = True
        groups = _components(intervals, len(source_texts), budget)
    except _WorkCap as cap:
        return _result(len(source_texts), [_component(
            list(range(len(source_texts))), "unknown", 0,
            enumeration=enumeration_complete, complete=False, reason=cap.reason,
        )])
    return _result(len(source_texts), [_search(group, candidates, budget) for group in groups])
