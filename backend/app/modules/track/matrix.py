"""Engine ma trận Gần – Xa: hàm thuần, không đọc DB (công thức ở docs/tracks_spec.md mục 2.4).

Đầu vào là các môn của một mục tiêu (trọng số, vector) cùng tiến độ người học, cạnh tiên quyết;
đầu ra là khoảng cách tới tâm, vòng (gần / giữa / xa / đã vững) và trạng thái sẵn sàng của
từng môn. Tách riêng để unit test không cần database.
"""

import math
from dataclasses import dataclass, field

COMPLETED_RATIO = 0.70  # vững từ 70% trở lên thì coi như đã xong môn
W_IMPORTANCE = 0.70  # R = 0.70·w + 0.30·sim
W_SIMILARITY = 0.30
PROPAGATION = 0.92  # môn tiên quyết thừa hưởng 92% độ quan trọng của môn nó mở khóa
NEAR_MIN = 0.60  # môn chuyên môn >= 0.63 vào Vòng 1; ENC (~0.55) ở Vòng 2 cả 4 chuyên ngành
MID_MIN = 0.45
RINGS = ("near", "mid", "far", "completed")
TOP_DEG = 270  # góc của môn gốc lớn nhất: đỉnh bản đồ (trục y của SVG hướng xuống)


@dataclass(frozen=True)
class Progress:
    """Tiến độ thật của người học trong một môn (đọc từ tầng học sâu)."""

    mastery_ratio: float = 0.0
    completed_lessons: int = 0
    total_lessons: int = 0
    is_background_known: bool = False
    has_activity: bool = False  # đã mở bài hoặc làm câu nào chưa

    @property
    def is_completed(self) -> bool:
        return self.is_background_known or self.mastery_ratio >= COMPLETED_RATIO


@dataclass(frozen=True)
class CourseIn:
    course_id: int
    weight: float
    vector: list[float]
    position: int
    progress: Progress = field(default_factory=Progress)


@dataclass(frozen=True)
class Prereq:
    course_id: int
    prerequisite_id: int
    min_mastery_ratio: float = COMPLETED_RATIO


@dataclass(frozen=True)
class NodeOut:
    course_id: int
    vector_similarity: float
    effective_importance: float
    distance: float
    ring: str
    readiness: str  # completed | locked | in_progress | ready
    prereq_depth: int
    missing_prerequisites: list[int]
    unlocks: list[int]
    angle_deg: int


@dataclass(frozen=True)
class EdgeOut:
    from_course_id: int
    to_course_id: int
    satisfied: bool


@dataclass(frozen=True)
class MatrixOut:
    nodes: list[NodeOut]  # theo vòng near → mid → far → completed, trong vòng theo độ ưu tiên
    edges: list[EdgeOut]


def cosine(a: list[float], b: list[float]) -> float:
    """Độ tương đồng cosine; vector toàn 0 (hoặc lệch độ dài) thì 0.0."""
    if len(a) != len(b):
        return 0.0
    na = math.sqrt(sum(x * x for x in a))
    nb = math.sqrt(sum(x * x for x in b))
    if na == 0 or nb == 0:
        return 0.0
    return max(0.0, min(1.0, sum(x * y for x, y in zip(a, b, strict=True)) / (na * nb)))


def _satisfied(edge: Prereq, progress: Progress) -> bool:
    return progress.is_background_known or progress.mastery_ratio >= edge.min_mastery_ratio


def slot_angles(course_ids: list[int], dependents: dict[int, list[int]]) -> dict[int, int]:
    """Mỗi môn một góc cố định, chỉ phụ thuộc đồ thị tiên quyết (không phụ thuộc mục tiêu).

    Đổi mục tiêu thì môn chỉ trượt vào gần hay ra xa tâm, không nhảy vòng quanh. Các môn trong
    cùng một chuỗi tiên quyết nằm cạnh nhau: môn gốc ở giữa, các nhánh lớn tỏa sang trái, nhánh
    nhỏ sang phải, nên mũi tên ngắn và ít cắt ngang tâm.
    """
    size: dict[int, int] = {}

    def subtree(cid: int) -> int:
        if cid not in size:
            size[cid] = 1 + sum(subtree(k) for k in dependents[cid])
        return size[cid]

    has_parent = {k for ks in dependents.values() for k in ks}
    roots = sorted((c for c in course_ids if c not in has_parent), key=lambda c: (-subtree(c), c))
    seen: set[int] = set()

    def chain(cid: int) -> list[int]:
        """Môn rồi lần lượt các nhánh con, đi xa dần theo một chiều."""
        if cid in seen:
            return []
        seen.add(cid)
        out = [cid]
        for k in sorted(dependents[cid], key=lambda k: (subtree(k), k)):
            out += chain(k)
        return out

    order: list[int] = []
    pivot = 0
    for i, root in enumerate(roots):
        seen.add(root)
        kids = sorted(dependents[root], key=lambda k: (-subtree(k), k))
        left, right = (
            kids[: len(kids) // 2],
            sorted(kids[len(kids) // 2 :], key=lambda k: (subtree(k), k)),
        )
        left_part = [c for k in left for c in chain(k)][::-1]
        if i == 0:
            pivot = len(left_part)
        order += left_part + [root] + [c for k in right for c in chain(k)]
    order += [c for c in course_ids if c not in set(order)]  # phòng hờ (đồ thị có chu trình)
    step = 360 / max(1, len(order))
    return {cid: round(TOP_DEG + (i - pivot) * step) % 360 for i, cid in enumerate(order)}


def compute(track_vector: list[float], courses: list[CourseIn], prereqs: list[Prereq]) -> MatrixOut:
    by_id = {c.course_id: c for c in courses}
    # Chỉ xét cạnh có cả hai đầu thuộc mục tiêu này
    edges = [e for e in prereqs if e.course_id in by_id and e.prerequisite_id in by_id]
    prereqs_of: dict[int, list[Prereq]] = {cid: [] for cid in by_id}
    dependents: dict[int, list[int]] = {cid: [] for cid in by_id}
    for e in edges:
        prereqs_of[e.course_id].append(e)
        dependents[e.prerequisite_id].append(e.course_id)

    sim = {cid: cosine(track_vector, c.vector) for cid, c in by_id.items()}
    direct = {cid: W_IMPORTANCE * c.weight + W_SIMILARITY * sim[cid] for cid, c in by_id.items()}

    eff: dict[int, float] = {}

    def effective(cid: int, seen: frozenset[int] = frozenset()) -> float:
        if cid not in eff:
            if cid in seen:
                raise ValueError("Đồ thị tiên quyết có chu trình")
            inherited = [PROPAGATION * effective(k, seen | {cid}) for k in dependents[cid]]
            eff[cid] = max([direct[cid], *inherited])
        return eff[cid]

    depth: dict[int, int] = {}

    def prereq_depth(cid: int, seen: frozenset[int] = frozenset()) -> int:
        if cid not in depth:
            if cid in seen:
                raise ValueError("Đồ thị tiên quyết có chu trình")
            unmet = [
                e.prerequisite_id
                for e in prereqs_of[cid]
                if not _satisfied(e, by_id[e.prerequisite_id].progress)
            ]
            depth[cid] = 1 + max(prereq_depth(p, seen | {cid}) for p in unmet) if unmet else 0
        return depth[cid]

    raw: list[dict] = []
    for cid, c in by_id.items():
        p = c.progress
        i_eff = effective(cid)
        d = prereq_depth(cid)
        missing = [
            e.prerequisite_id
            for e in prereqs_of[cid]
            if not _satisfied(e, by_id[e.prerequisite_id].progress)
        ]
        if p.is_completed:
            ring, readiness, distance = "completed", "completed", 0.0
        else:
            readiness = "locked" if d > 0 else ("in_progress" if p.has_activity else "ready")
            # m(u, c) = 1 − mastery: học dở dang thì kéo môn lại gần tâm hơn một chút
            distance = round(
                0.55 * (1 - i_eff) + 0.30 * min(1.0, d / 2) + 0.15 * (1 - p.mastery_ratio), 4
            )
            if d == 0 and i_eff >= NEAR_MIN:
                ring = "near"
            elif i_eff >= MID_MIN or any(effective(k) >= NEAR_MIN for k in dependents[cid]):
                ring = "mid"
            else:
                ring = "far"
        raw.append(
            {
                "course_id": cid,
                "vector_similarity": round(sim[cid], 4),
                "effective_importance": round(i_eff, 4),
                "distance": distance,
                "ring": ring,
                "readiness": readiness,
                "prereq_depth": d,
                "missing_prerequisites": missing,
                "unlocks": list(dependents[cid]),
                "_key": (RINGS.index(ring), distance, -i_eff, c.position),
            }
        )

    raw.sort(key=lambda n: n["_key"])
    angles = slot_angles(list(by_id), dependents)
    nodes = []
    for n in raw:
        del n["_key"]
        nodes.append(NodeOut(**n, angle_deg=angles[n["course_id"]]))

    edge_out = [
        EdgeOut(e.prerequisite_id, e.course_id, _satisfied(e, by_id[e.prerequisite_id].progress))
        for e in edges
    ]
    return MatrixOut(nodes=nodes, edges=edge_out)
