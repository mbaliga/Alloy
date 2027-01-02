#!/usr/bin/env python3
"""Linux-capable Alloy model inspection and slicer bridge.

This is intentionally dependency-free. It gives the Linux side of Alloy the
same first useful contract as the Android shell: inspect a model, invoke a
known slicer executable, and validate the resulting project before transport.
The slicer remains an external, user-installed engine until Alloy's native
desktop engine is proven against the Android build.
"""

from __future__ import annotations

import argparse
from dataclasses import asdict, dataclass
import hashlib
import json
import math
import posixpath
from pathlib import Path, PurePosixPath
import re
import shutil
import struct
import subprocess
import tempfile
import unicodedata
from urllib.parse import unquote
from typing import Iterable
from xml.etree import ElementTree
from zipfile import BadZipFile, ZipFile


MAX_INPUT_BYTES = 256 * 1024 * 1024
MAX_TRIANGLES = 2_000_000
MAX_STL_LINE_CHARS = 1 * 1024 * 1024
MAX_OBJ_VERTICES = 6_000_000
MAX_OBJ_LINE_CHARS = 1 * 1024 * 1024
MAX_OBJ_FACE_VERTICES = 100_000
MAX_3MF_ENTRY_BYTES = 128 * 1024 * 1024
MAX_3MF_TOTAL_BYTES = 256 * 1024 * 1024
MAX_PACKAGE_ENTRIES = 4096
MAX_VALIDATION_TEXT_BYTES = 4 * 1024 * 1024
MAX_THUMBNAIL_BYTES = 1 * 1024 * 1024
PNG_SIGNATURE = b"\x89PNG\r\n\x1a\n"
PROJECT_MANIFEST = "alloy/project.json"
PROJECT_THUMBNAIL = "alloy/thumbnail.png"
BATCH_MANIFEST = "alloy-batch.json"
MAX_PROJECT_PLATES = 8
MAX_PROJECT_MODELS_PER_PLATE = 64
MAX_PROJECT_MODEL_BYTES = 100 * 1024 * 1024
PROJECT_MODEL_PATH = re.compile(r"models/[0-9]{4}\.(?:stl|obj|3mf|step)\Z")
BATCH_ARTIFACT_PATH = re.compile(r"plates/plate-[0-9]{2}(?: [^/ ]{1,80})?(?: NOT FOR PRINTING)?\.gcode\.3mf\Z")
MAX_BATCH_BYTES = 512 * 1024 * 1024
MAX_BATCH_ENTRY_BYTES = 256 * 1024 * 1024

FLOAT = r"[-+]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][-+]?\d+)?"
VERTEX_RE = re.compile(r"^\s*vertex\s+(" + FLOAT + r")\s+(" + FLOAT + r")\s+(" + FLOAT + r")\s*$", re.I)
NUMBER_RE = re.compile(FLOAT)

Vertex = tuple[float, float, float]
Triangle = tuple[Vertex, Vertex, Vertex]


class AlloyError(RuntimeError):
    """A user-actionable validation or slicing error."""


@dataclass(frozen=True)
class PartStats:
    name: str
    triangles: int
    size_mm: tuple[float, float, float]


@dataclass(frozen=True)
class ModelStats:
    path: str
    format: str
    bytes: int
    triangles: int
    solids: int
    size_mm: tuple[float, float, float]
    min_mm: tuple[float, float, float]
    max_mm: tuple[float, float, float]
    boundary_edges: int
    non_manifold_edges: int
    degenerate_facets: int
    parts: tuple[PartStats, ...]
    # What a 3MF also holds but does not print, such as a support blocker.
    left_out: tuple[str, ...] = ()


def _finite_vertex(values: Iterable[str], source: str) -> Vertex:
    vertex = tuple(float(value) for value in values)
    if len(vertex) != 3 or not all(math.isfinite(value) for value in vertex):
        raise AlloyError(f"{source}: model contains a non-finite vertex")
    return vertex  # type: ignore[return-value]


def _bounds(triangles: list[Triangle]) -> tuple[tuple[float, float, float], tuple[float, float, float]]:
    if not triangles:
        raise AlloyError("model contains no triangles")
    values = [vertex for triangle in triangles for vertex in triangle]
    minimum = tuple(min(vertex[axis] for vertex in values) for axis in range(3))
    maximum = tuple(max(vertex[axis] for vertex in values) for axis in range(3))
    return minimum, maximum


def _empty(triangle: Triangle) -> bool:
    """Whether a facet has no area."""
    a, b, c = triangle
    u, v = [b[i] - a[i] for i in range(3)], [c[i] - a[i] for i in range(3)]
    normal = (u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0])
    longest = max(sum(x * x for x in side) for side in (u, v, [v[i] - u[i] for i in range(3)]))
    return sum(x * x for x in normal) <= longest * longest * 1e-12


def _stray_facets(triangles: list[Triangle]) -> list[bool]:
    """Which facets have no area and lie outside everything that has. The app leaves them out too: some programs leave one behind at the
    origin, and it would count as the lowest point of the model although nothing is printed there."""
    flat = [_empty(triangle) for triangle in triangles]
    if all(flat) or not any(flat):
        return [False] * len(triangles)
    minimum, maximum = _bounds([triangle for triangle, none in zip(triangles, flat) if not none])
    return [none and not all(minimum[axis] <= corner[axis] <= maximum[axis] for corner in triangle for axis in range(3))
            for triangle, none in zip(triangles, flat)]


def _printed(triangles: list[Triangle], named: Iterable[tuple[str, int, int]] = ()) -> tuple[list[Triangle], list[PartStats]]:
    """The triangles without stray facets, and the parts among them, each given by its name, its first triangle and its end."""
    stray = _stray_facets(triangles)
    parts = []
    for name, start, end in named:
        own = [triangle for triangle, out in zip(triangles[start:end], stray[start:end]) if not out]
        if not all(_empty(triangle) for triangle in own):
            parts.append(_part_stats(name, own))
    return [triangle for triangle, out in zip(triangles, stray) if not out], parts


def _size(minimum: tuple[float, float, float], maximum: tuple[float, float, float], part: bool = False) -> tuple[float, float, float]:
    """How large a model is. One of its parts may be a flat sheet, the whole may not."""
    result = tuple(maximum[index] - minimum[index] for index in range(3))
    if any(not math.isfinite(value) or value < 0 or value == 0 and not part for value in result):
        raise AlloyError("model has a zero-sized or non-finite axis")
    return tuple(round(value, 5) for value in result)


def _key(vertex: Vertex) -> tuple[float, float, float]:
    return tuple(round(value, 6) for value in vertex)


def _connected_groups(triangles: list[Triangle]) -> list[list[int]]:
    parent = list(range(len(triangles)))
    rank = [0] * len(triangles)

    def find(value: int) -> int:
        while parent[value] != value:
            parent[value] = parent[parent[value]]
            value = parent[value]
        return value

    def union(first: int, second: int) -> None:
        first, second = find(first), find(second)
        if first == second:
            return
        if rank[first] < rank[second]:
            first, second = second, first
        parent[second] = first
        if rank[first] == rank[second]:
            rank[first] += 1

    owners: dict[tuple[float, float, float], int] = {}
    for index, triangle in enumerate(triangles):
        for vertex in triangle:
            previous = owners.setdefault(_key(vertex), index)
            union(previous, index)
    groups: dict[int, list[int]] = {}
    for index in range(len(triangles)):
        groups.setdefault(find(index), []).append(index)
    # A facet without area that touches nothing is no solid.
    return [group for group in groups.values() if not all(_empty(triangles[index]) for index in group)]


def _geometry_report(triangles: list[Triangle]) -> tuple[int, int, int, int]:
    """Return connected solids, boundary edges, non-manifold edges, degenerates."""
    edges: dict[tuple[tuple[float, float, float], tuple[float, float, float]], int] = {}
    degenerate = 0
    for index, triangle in enumerate(triangles):
        first, second, third = triangle
        ab = (second[0] - first[0], second[1] - first[1], second[2] - first[2])
        ac = (third[0] - first[0], third[1] - first[1], third[2] - first[2])
        cross = (
            ab[1] * ac[2] - ab[2] * ac[1],
            ab[2] * ac[0] - ab[0] * ac[2],
            ab[0] * ac[1] - ab[1] * ac[0],
        )
        if sum(value * value for value in cross) <= 1e-16:
            degenerate += 1
        points = [_key(vertex) for vertex in triangle]
        for first_point, second_point in zip(points, points[1:] + points[:1]):
            edge = tuple(sorted((first_point, second_point)))
            edges[edge] = edges.get(edge, 0) + 1
    solids = len(_connected_groups(triangles))
    boundary = sum(count == 1 for count in edges.values())
    non_manifold = sum(count > 2 for count in edges.values())
    return solids, boundary, non_manifold, degenerate


def _stats(path: Path, model_format: str, triangles: list[Triangle], parts: list[PartStats] | None = None, left_out: Iterable[str] = ()) -> ModelStats:
    if not triangles or len(triangles) > MAX_TRIANGLES:
        raise AlloyError(f"{path}: expected 1..{MAX_TRIANGLES} triangles")
    minimum, maximum = _bounds(triangles)
    size = _size(minimum, maximum)
    solids, boundary, non_manifold, degenerate = _geometry_report(triangles)
    if parts is None:
        groups = _connected_groups(triangles)
        if len(groups) <= 1:
            parts = [PartStats(path.name, len(triangles), size)]
        else:
            parts = []
            lower_name = path.name.lower()
            for index, group in enumerate(groups):
                group_triangles = [triangles[triangle] for triangle in group]
                group_minimum, group_maximum = _bounds(group_triangles)
                if len(groups) == 2 and "box" in lower_name and "lid" in lower_name:
                    label = ("Box", "Lid")[index]
                else:
                    label = f"Solid {index + 1}"
                parts.append(PartStats(label, len(group), _size(group_minimum, group_maximum, True)))
    return ModelStats(
        path=str(path),
        format=model_format,
        bytes=path.stat().st_size,
        triangles=len(triangles),
        solids=solids,
        size_mm=size,
        min_mm=tuple(round(value, 5) for value in minimum),
        max_mm=tuple(round(value, 5) for value in maximum),
        boundary_edges=boundary,
        non_manifold_edges=non_manifold,
        degenerate_facets=degenerate,
        parts=tuple(parts),
        left_out=tuple(left_out),
    )


def _read_bounded(path: Path) -> bytes:
    if not path.is_file():
        raise AlloyError(f"not a file: {path}")
    size = path.stat().st_size
    if size <= 0:
        raise AlloyError(f"empty model: {path}")
    if size > MAX_INPUT_BYTES:
        raise AlloyError(f"{path}: exceeds the {MAX_INPUT_BYTES // (1024 * 1024)} MB import limit")
    return path.read_bytes()


def _read_stl(path: Path, data: bytes) -> list[Triangle]:
    triangles: list[Triangle] = []
    if len(data) >= 84:
        count = int.from_bytes(data[80:84], "little", signed=False)
        expected = 84 + count * 50
        if 0 < count <= MAX_TRIANGLES and expected <= len(data):
            for index in range(count):
                offset = 84 + index * 50 + 12
                vertices = []
                for vertex_index in range(3):
                    start = offset + vertex_index * 12
                    # STL stores these as IEEE-754 little-endian binary32 values.
                    values = struct.unpack_from("<fff", data, start)
                    vertices.append(_finite_vertex((str(value) for value in values), str(path)))
                triangles.append((vertices[0], vertices[1], vertices[2]))
            return _printed(triangles)[0]

    vertices: list[Vertex] = []
    for line_number, line in enumerate(_iter_stl_lines(path, data), 1):
        match = VERTEX_RE.match(line)
        if match:
            vertices.append(_finite_vertex(match.groups(), str(path)))
            if len(vertices) > MAX_TRIANGLES * 3:
                raise AlloyError(f"{path}: exceeds the supported triangle count")
    if len(vertices) < 3 or len(vertices) % 3:
        raise AlloyError(f"{path}: ASCII STL has no complete triangles")
    return _printed([tuple(vertices[index:index + 3]) for index in range(0, len(vertices), 3)])[0]  # type: ignore[misc]


def _iter_stl_lines(path: Path, data: bytes) -> Iterable[str]:
    """Yield UTF-8 STL lines without slicing a hostile oversized line first."""
    start = 0
    while True:
        # Lines end with \n, \r\n or, from an old Mac, \r alone.
        end = data.find(b"\n", start)
        old = data.find(b"\r", start, len(data) if end < 0 else end)
        if old >= 0 and old + 1 != end:
            end = old
        terminal = end < 0
        if terminal:
            end = len(data)
        if end - start > MAX_STL_LINE_CHARS:
            raise AlloyError(f"{path}: STL line exceeds the 1 MB limit")
        raw = data[start:end]
        if raw.endswith(b"\r"):
            raw = raw[:-1]
        try:
            yield raw.decode("utf-8")
        except UnicodeDecodeError as exc:
            raise AlloyError(f"{path}: not a supported ASCII or binary STL") from exc
        if terminal:
            return
        start = end + 1


def _obj_index(raw: str, vertex_count: int, path: Path, line_number: int) -> int:
    value = raw.split("/", 1)[0]
    if not value:
        raise AlloyError(f"{path}: OBJ face has no vertex index at line {line_number}")
    try:
        index = int(value)
    except ValueError as exc:
        raise AlloyError(f"{path}: OBJ face has an invalid vertex index at line {line_number}") from exc
    if index == 0:
        raise AlloyError(f"{path}: OBJ vertex index cannot be zero at line {line_number}")
    resolved = index - 1 if index > 0 else vertex_count + index
    if resolved < 0 or resolved >= vertex_count:
        raise AlloyError(f"{path}: OBJ face references a missing vertex at line {line_number}")
    return resolved


def _obj_part_name(arguments: list[str], fallback: str, ordinal: int) -> str:
    value = " ".join(arguments).strip()
    if not value:
        value = f"{fallback} · part {ordinal}"
    return value[:120]


def _part_stats(name: str, triangles: list[Triangle]) -> PartStats:
    minimum, maximum = _bounds(triangles)
    return PartStats(name, len(triangles), _size(minimum, maximum, True))


def _read_obj(path: Path, data: bytes) -> tuple[list[Triangle], list[PartStats] | None]:
    try:
        text = data.decode("utf-8-sig")
    except UnicodeDecodeError as exc:
        raise AlloyError(f"{path}: OBJ is not valid UTF-8") from exc
    vertices: list[Vertex] = []
    triangles: list[Triangle] = []
    parts: list[tuple[str, int, int]] = []
    part_name = path.name
    part_start = 0
    has_named_parts = False
    pending = ""
    lines = text.splitlines()
    for line_number, raw_line in enumerate(lines, 1):
        if len(raw_line) > MAX_OBJ_LINE_CHARS:
            raise AlloyError(f"{path}: OBJ line {line_number} exceeds the 1 MB limit")
        line = pending + raw_line.split("#", 1)[0].strip()
        pending = ""
        # The numbers of a vertex or a face may go on in the next line after a backslash.
        if line.startswith(("v", "f")) and line.endswith("\\"):
            pending = line[:-1] + " "
            if len(pending) > MAX_OBJ_LINE_CHARS:
                raise AlloyError(f"{path}: OBJ line {line_number} exceeds the 1 MB limit")
            if line_number < len(lines):
                continue
            line = line[:-1].strip()
        if not line:
            continue
        fields = line.split()
        directive, arguments = fields[0], fields[1:]
        if directive == "v":
            if len(arguments) < 3:
                raise AlloyError(f"{path}: OBJ vertex is incomplete at line {line_number}")
            if len(vertices) >= MAX_OBJ_VERTICES:
                raise AlloyError(f"{path}: exceeds the supported vertex count")
            vertices.append(_finite_vertex(arguments[:3], f"{path}: OBJ line {line_number}"))
        elif directive in ("o", "g"):
            if len(triangles) > part_start:
                parts.append((part_name, part_start, len(triangles)))
            part_name = _obj_part_name(arguments, path.name, len(parts) + 1)
            part_start = len(triangles)
            has_named_parts = True
        elif directive == "f":
            if len(arguments) < 3:
                raise AlloyError(f"{path}: OBJ face is incomplete at line {line_number}")
            if len(arguments) > MAX_OBJ_FACE_VERTICES:
                raise AlloyError(f"{path}: OBJ face has too many vertices at line {line_number}")
            indices = [_obj_index(value, len(vertices), path, line_number) for value in arguments]
            for index in range(1, len(indices) - 1):
                if len(triangles) >= MAX_TRIANGLES:
                    raise AlloyError(f"{path}: exceeds the supported triangle count")
                triangles.append((vertices[indices[0]], vertices[indices[index]], vertices[indices[index + 1]]))
    if not triangles:
        raise AlloyError(f"{path}: OBJ contains no complete faces")
    if len(triangles) > part_start:
        parts.append((part_name, part_start, len(triangles)))
    printed, stats = _printed(triangles, parts)
    return printed, stats if has_named_parts else None


def _likely_obj(data: bytes) -> bool:
    sample = data[:64 * 1024].decode("utf-8", errors="ignore")
    vertex = False
    face = False
    for raw_line in sample.splitlines():
        line = raw_line.strip()
        if line.startswith(("v ", "v\t")):
            vertex = True
        if line.startswith(("f ", "f\t")):
            face = True
        if vertex and face:
            return True
    return False


def _local_name(tag: str) -> str:
    return tag.rsplit("}", 1)[-1]


def _children(element: ElementTree.Element, name: str) -> list[ElementTree.Element]:
    return [child for child in element if _local_name(child.tag) == name]


def _attr_float(element: ElementTree.Element, name: str, source: str, default: float | None = None) -> float:
    raw = element.attrib.get(name)
    if raw is None and default is not None:
        return default
    if raw is None:
        raise AlloyError(f"{source}: 3MF element is missing {name}")
    try:
        value = float(raw)
    except ValueError as exc:
        raise AlloyError(f"{source}: invalid 3MF number {raw!r}") from exc
    if not math.isfinite(value):
        raise AlloyError(f"{source}: non-finite 3MF number")
    return value


def _transform(raw: str | None, source: str) -> tuple[float, ...]:
    if not raw:
        return (1.0, 0.0, 0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 0.0, 1.0, 0.0)
    values = [float(value) for value in NUMBER_RE.findall(raw)]
    if len(values) != 12 or not all(math.isfinite(value) for value in values):
        raise AlloyError(f"{source}: 3MF transform must contain 12 finite values")
    # 3MF stores the 3x4 matrix as columns followed by translation.
    return (values[0], values[3], values[6], values[9], values[1], values[4], values[7], values[10], values[2], values[5], values[8], values[11])


def _multiply(first: tuple[float, ...], second: tuple[float, ...]) -> tuple[float, ...]:
    # Row-major 3x4 affine matrices: first * second.
    result = [0.0] * 12
    for row in range(3):
        for column in range(3):
            result[row * 4 + column] = sum(first[row * 4 + k] * second[k * 4 + column] for k in range(3))
        result[row * 4 + 3] = sum(first[row * 4 + k] * second[k * 4 + 3] for k in range(3)) + first[row * 4 + 3]
    return tuple(result)


def _apply(transform: tuple[float, ...], vertex: Vertex, scale: float) -> Vertex:
    x, y, z = vertex
    return (
        (transform[0] * x + transform[1] * y + transform[2] * z + transform[3]) * scale,
        (transform[4] * x + transform[5] * y + transform[6] * z + transform[7]) * scale,
        (transform[8] * x + transform[9] * y + transform[10] * z + transform[11]) * scale,
    )


UNIT_SCALE = {"micron": 0.001, "millimeter": 1.0, "centimeter": 10.0, "meter": 1000.0, "inch": 25.4, "foot": 304.8}


@dataclass
class _Object:
    name: str
    triangles: list[Triangle]
    components: list[tuple[tuple[str, str], tuple[float, ...]]]
    printed: bool = True


def _safe_zip_names(zf: ZipFile) -> list[str]:
    if len(zf.infolist()) > MAX_PACKAGE_ENTRIES:
        raise AlloyError("3MF contains too many ZIP entries")
    names: list[str] = []
    total = 0
    for info in zf.infolist():
        name = info.filename
        if not name or name.startswith("/") or "\\" in name or ".." in PurePosixPath(name).parts:
            raise AlloyError(f"3MF contains an unsafe ZIP entry: {name!r}")
        if name in names:
            raise AlloyError(f"3MF contains a duplicate ZIP entry: {name}")
        if info.file_size > MAX_3MF_ENTRY_BYTES:
            raise AlloyError(f"3MF entry exceeds the {MAX_3MF_ENTRY_BYTES // (1024 * 1024)} MB limit: {name}")
        total += info.file_size
        if total > MAX_3MF_TOTAL_BYTES:
            raise AlloyError("3MF decompressed content exceeds the 256 MB limit")
        names.append(name)
    return names


def _read_zip_part(zf: ZipFile, name: str) -> bytes:
    try:
        data = zf.read(name)
    except KeyError as exc:
        raise AlloyError(f"3MF is missing {name}") from exc
    if len(data) > MAX_3MF_ENTRY_BYTES:
        raise AlloyError(f"3MF entry exceeds the size limit: {name}")
    # The first bytes tell UTF-8 from UTF-16, whatever a file says of itself: programs keep a text one way and save it another.
    if data[:2] in (b"\xff\xfe", b"\xfe\xff"):
        text = data.decode("utf-16")
    elif data[:2] in (b"<\0", b"\0<"):
        text = data.decode("utf-16-le" if data[:1] == b"<" else "utf-16-be")
    else:
        text = data.decode("utf-8-sig")
    return re.sub(r"^\s*<\?xml.*?\?>", "", text, count=1, flags=re.S).encode("utf-8")


def _package_path(value: str, base: str, names: list[str]) -> str:
    """The ZIP entry a package address names: from the root, or beside the part that holds it. Capitals do not count, and a space may be
    written as %20."""
    path = value[1:] if value.startswith("/") else posixpath.normpath(posixpath.join(posixpath.dirname(base), value))
    if path in names:
        return path
    return next((name for name in names if unquote(name).lower() == unquote(path).lower()), path)


def _model_root(names: list[str], zf: ZipFile) -> str:
    conventional = "3D/3dmodel.model"
    relations = _package_path("/_rels/.rels", "", names)
    conventional = _package_path("/" + conventional, "", names)
    if relations in names:
        try:
            relationships = ElementTree.fromstring(_read_zip_part(zf, relations))
        except ElementTree.ParseError as exc:
            raise AlloyError("3MF root relationships are malformed") from exc
        for relationship in relationships:
            if relationship.attrib.get("Type", "").endswith("/3dmodel"):
                target = _package_path(relationship.attrib.get("Target", ""), "", names)
                if target not in names:
                    raise AlloyError(f"3MF is missing {target}")
                return target
    if conventional not in names:
        raise AlloyError("3MF is missing 3D/3dmodel.model")
    return conventional


def _read_model_part(path: Path, zf: ZipFile, part: str) -> tuple[dict[tuple[str, str], _Object], ElementTree.Element, float]:
    """The objects of one model file of a package, in millimetres. Object numbers count within their own file."""
    try:
        root = ElementTree.fromstring(_read_zip_part(zf, part))
    except ElementTree.ParseError as exc:
        raise AlloyError(f"{path}: invalid 3MF model XML") from exc
    unit = UNIT_SCALE.get(root.attrib.get("unit", "millimeter").lower(), 1.0)
    objects: dict[tuple[str, str], _Object] = {}
    resources = next((child for child in root if _local_name(child.tag) == "resources"), None)
    if resources is None:
        raise AlloyError(f"{path}: 3MF is missing resources")
    for element in resources.iter():
        if _local_name(element.tag) != "object":
            continue
        object_id = element.attrib.get("id")
        if not object_id or (part, object_id) in objects:
            raise AlloyError(f"{path}: duplicate or missing 3MF object id")
        name = element.attrib.get("name") or f"Object {object_id}"
        mesh = next((child for child in element if _local_name(child.tag) == "mesh"), None)
        triangles: list[Triangle] = []
        if mesh is not None:
            vertices_element = next((child for child in mesh if _local_name(child.tag) == "vertices"), None)
            triangles_element = next((child for child in mesh if _local_name(child.tag) == "triangles"), None)
            if vertices_element is None or triangles_element is None:
                raise AlloyError(f"{path}: object {object_id} has an incomplete mesh")
            vertices = [tuple(_attr_float(vertex, axis, str(path)) * unit for axis in "xyz") for vertex in _children(vertices_element, "vertex")]
            for triangle in _children(triangles_element, "triangle"):
                indices = [int(triangle.attrib.get(key, "-1")) for key in ("v1", "v2", "v3")]
                if any(index < 0 or index >= len(vertices) for index in indices):
                    raise AlloyError(f"{path}: object {object_id} contains an invalid triangle index")
                triangles.append(tuple(vertices[index] for index in indices))  # type: ignore[arg-type]
        components_element = next((child for child in element if _local_name(child.tag) == "components"), None)
        components: list[tuple[tuple[str, str], tuple[float, ...]]] = []
        if components_element is not None:
            for component in _children(components_element, "component"):
                component_id = component.attrib.get("objectid")
                if not component_id:
                    raise AlloyError(f"{path}: 3MF component is missing objectid")
                components.append(((_named_part(component, part, zf.namelist()), component_id), _placement(component, unit, path)))
        if not triangles and not components:
            raise AlloyError(f"{path}: 3MF object {object_id} is empty")
        # What cuts a hole or keeps support away is in the file too, but it is not printed.
        printed = element.attrib.get("type", "model") not in ("other", "support", "surface")
        objects[(part, object_id)] = _Object(name, triangles, components, printed)
    return objects, root, unit


def _named_part(element: ElementTree.Element, part: str, names: list[str]) -> str:
    """Slicers that write each object to a file of its own say in p:path which one."""
    for key, value in element.attrib.items():
        if key.startswith("{") and _local_name(key) == "path":
            return _package_path(value, part, names)
    return part


def _placement(element: ElementTree.Element, unit: float, path: Path) -> tuple[float, ...]:
    matrix = _transform(element.attrib.get("transform"), str(path))
    return tuple(value * unit if index % 4 == 3 else value for index, value in enumerate(matrix))


HELPER_KINDS = {
    "negative_part": "a part that cuts a hole", "negativevolume": "a part that cuts a hole",
    "modifier_part": "a settings modifier", "parametermodifier": "a settings modifier",
    "support_blocker": "a support blocker", "supportblocker": "a support blocker",
    "support_enforcer": "a support enforcer", "supportenforcer": "a support enforcer",
}
PRUSA_CONFIG = "Metadata/Slic3r_PE_model.config"
BAMBU_CONFIG = "Metadata/model_settings.config"


def _helper_kind(value: str | None) -> str | None:
    """What to call a part that steers a slicer instead of being printed; None for one that is printed."""
    return HELPER_KINDS.get((value or "").strip().lower())


def _config_objects(path: Path, zf: ZipFile, name: str) -> list[tuple[str, ElementTree.Element]]:
    if name not in zf.namelist():
        return []
    try:
        root = ElementTree.fromstring(_read_zip_part(zf, name))
    except ElementTree.ParseError as exc:
        raise AlloyError(f"{path}: {name} is malformed") from exc
    return [(element.attrib.get("id", ""), element) for element in _children(root, "object")]


def _noted(element: ElementTree.Element, key: str) -> str:
    return next((note.attrib.get("value", "").strip() for note in _children(element, "metadata") if note.attrib.get("key") == key), "")


def _volumes(path: Path, zf: ZipFile) -> dict[str, list[tuple[int, int, str | None]]]:
    """PrusaSlicer keeps all parts of an object in one mesh and notes beside it which triangles are whose: first, last and, for a part
    that is not printed, what it is."""
    result: dict[str, list[tuple[int, int, str | None]]] = {}
    for object_id, element in _config_objects(path, zf, PRUSA_CONFIG):
        volumes = []
        for index, volume in enumerate(_children(element, "volume"), 1):
            try:
                first, last = int(volume.attrib["firstid"]), int(volume.attrib["lastid"])
            except (KeyError, ValueError) as exc:
                raise AlloyError(f"{path}: 3MF model config contains an invalid volume range") from exc
            # Older files only say whether a volume is a modifier.
            kind = _helper_kind(_noted(volume, "volume_type")) if _noted(volume, "volume_type") \
                else HELPER_KINDS["parametermodifier"] if _noted(volume, "modifier") == "1" else None
            volumes.append((first, last, None if kind is None else f"{_noted(volume, 'name') or f'Part {index}'} ({kind})"))
        result[object_id] = volumes
    return result


def _helpers(path: Path, zf: ZipFile) -> dict[tuple[str, str], str]:
    """Bambu Studio and OrcaSlicer list the parts of each object, with what each is for."""
    result = {}
    for object_id, element in _config_objects(path, zf, BAMBU_CONFIG):
        for part in _children(element, "part"):
            kind = _helper_kind(part.attrib.get("subtype"))
            if kind is not None:
                name = _noted(part, "name")
                result[(object_id, part.attrib.get("id", ""))] = f"{name} ({kind})" if name else kind
    return result


def _printed_volumes(path: Path, object_id: str, triangles: list[Triangle], volumes: list[tuple[int, int, str | None]],
                     left_out: list[str]) -> list[Triangle]:
    result: list[Triangle] = []
    after = 0
    for first, last, helper in volumes:
        if first < after or last < first or last >= len(triangles):
            raise AlloyError(f"{path}: 3MF model config volume range does not match object {object_id}")
        # Triangles that no volume claims are still part of the object.
        result.extend(triangles[after:first])
        if helper is None:
            result.extend(triangles[first:last + 1])
        else:
            left_out.append(helper)
        after = last + 1
    return result + triangles[after:]


def _read_3mf(path: Path, data: bytes, left_out: list[str] | None = None) -> tuple[list[Triangle], list[PartStats]]:
    """What a 3MF prints. The names of what it holds beside that go into `left_out`, each once."""
    # ZipFile accepts file-like objects; keeping the bounded bytes avoids a
    # second filesystem race between validation and parsing.
    from io import BytesIO
    try:
        zf = ZipFile(BytesIO(data))
    except BadZipFile as exc:
        raise AlloyError(f"{path}: invalid 3MF ZIP container") from exc
    with zf:
        names = _safe_zip_names(zf)
        model_name = _model_root(names, zf)
        objects, root, unit = _read_model_part(path, zf, model_name)
        loaded = {model_name}
        volumes, helpers = _volumes(path, zf), _helpers(path, zf)
        noted_names = {object_id: _noted(element, "name") for config in (BAMBU_CONFIG, PRUSA_CONFIG) for object_id, element in _config_objects(path, zf, config)}
        skipped: list[str] = []

        def called(key: tuple[str, str]) -> str:
            """What somebody called an object, in the model or in the settings beside it; empty when it only has a number."""
            name = find(key).name
            return name if name != f"Object {key[1]}" else noted_names.get(key[1], "") if key[0] == model_name else ""

        def find(key: tuple[str, str]) -> _Object:
            if key[0] not in loaded:
                loaded.add(key[0])
                objects.update(_read_model_part(path, zf, key[0])[0])
            if key not in objects:
                raise AlloyError(f"{path}: 3MF references unknown object {key[1]}")
            return objects[key]

        build = next((child for child in root if _local_name(child.tag) == "build"), None)
        items = _children(build, "item") if build is not None else []
        if not items:
            # Without a build list, take what the root file holds, but not twice: a part of an assembly comes with the assembly.
            used = {child for current in objects.values() for child, _transform_of in current.components}
            items = [ElementTree.Element("item", {"objectid": key[1]}) for key in objects if key not in used]
        if not items:
            raise AlloyError(f"{path}: 3MF build has no items")
        all_triangles: list[Triangle] = []
        parts: list[tuple[str, int, int]] = []

        def expand(key: tuple[str, str], transform: tuple[float, ...], stack: tuple[tuple[str, str], ...]) -> list[Triangle]:
            if key in stack:
                raise AlloyError(f"{path}: 3MF component graph contains a cycle")
            current = find(key)
            if not current.printed:
                skipped.append(f"{called(key) or 'A part'} (not a printable part)")
                return []
            noted = volumes.get(key[1]) if key[0] == model_name else None
            own = _printed_volumes(path, key[1], current.triangles, noted, skipped) if noted and current.triangles else current.triangles
            output = [_apply(transform, vertex, 1.0) for triangle in own for vertex in triangle]
            result = [tuple(output[index:index + 3]) for index in range(0, len(output), 3)]  # type: ignore[misc]
            for child, child_transform in current.components:
                helper = helpers.get((key[1], child[1])) if key[0] == model_name else None
                if helper is not None:
                    skipped.append(helper)
                    continue
                result.extend(expand(child, _multiply(transform, child_transform), (*stack, key)))
                if len(all_triangles) + len(result) > MAX_TRIANGLES:
                    raise AlloyError(f"{path}: exceeds the supported triangle count")
            return result

        for index, item in enumerate(items):
            object_id = item.attrib.get("objectid")
            if not object_id:
                raise AlloyError(f"{path}: 3MF build item is missing objectid")
            key = (_named_part(item, model_name, names), object_id)
            if item.attrib.get("printable", "1").lower() in ("0", "false"):
                skipped.append(f"{called(key) or f'Part {index + 1}'} (marked not to print)")
                continue
            item_triangles = expand(key, _placement(item, unit, path), ())
            if not item_triangles:
                continue
            if len(all_triangles) + len(item_triangles) > MAX_TRIANGLES:
                raise AlloyError(f"{path}: exceeds the supported triangle count")
            all_triangles.extend(item_triangles)
            named = find(key)
            # A wrapper without a name of its own goes by the one object in it.
            inside = called(named.components[0][0]) if len(named.components) == 1 else ""
            label = item.attrib.get("name") or called(key) or inside or f"Part {index + 1}"
            parts.append((label, len(all_triangles) - len(item_triangles), len(all_triangles)))
        skipped = list(dict.fromkeys(skipped))
        if left_out is not None:
            left_out.extend(skipped)
        if not parts:
            raise AlloyError(f"{path}: nothing in this 3MF is meant to be printed" + (f"; it holds {', '.join(skipped[:6])}" if skipped else ""))
        return _printed(all_triangles, parts)


def inspect_model(path: Path) -> ModelStats:
    data = _read_bounded(path)
    suffix = path.name.lower()
    # A document provider's suffix can be wrong or absent. Prefer bounded
    # content signatures, then use the suffix to choose the strict parser for
    # malformed files that should fail closed instead of being reinterpreted.
    if data[:4] == b"PK\x03\x04" or data[:4] == b"PK\x05\x06" or data[:4] == b"PK\x07\x08":
        left_out: list[str] = []
        triangles, parts = _read_3mf(path, data, left_out)
        return _stats(path, "3mf", triangles, parts, left_out)
    if _likely_obj(data):
        triangles, parts = _read_obj(path, data)
        return _stats(path, "obj", triangles, parts)
    if suffix.endswith(".3mf"):
        left_out: list[str] = []
        triangles, parts = _read_3mf(path, data, left_out)
        return _stats(path, "3mf", triangles, parts, left_out)
    if suffix.endswith(".obj"):
        triangles, parts = _read_obj(path, data)
        return _stats(path, "obj", triangles, parts)
    if suffix.endswith(".stl"):
        return _stats(path, "stl", _read_stl(path, data))
    if _likely_obj(data):
        triangles, parts = _read_obj(path, data)
        return _stats(path, "obj", triangles, parts)
    raise AlloyError(f"{path}: unsupported model format; use .stl, .obj or .3mf")


def _safe_project_entries(zf: ZipFile) -> dict[str, object]:
    """Validate project ZIP names and both compressed/decompressed budgets."""
    infos = zf.infolist()
    if len(infos) > MAX_PACKAGE_ENTRIES:
        raise AlloyError("Alloy project contains too many ZIP entries")
    entries: dict[str, object] = {}
    uncompressed = 0
    compressed = 0
    for info in infos:
        name = info.filename
        if (not name or info.is_dir() or name.startswith("/") or "\\" in name
                or ".." in PurePosixPath(name).parts
                or any(ord(character) < 0x20 or ord(character) == 0x7f for character in name)
                or name in entries):
            raise AlloyError(f"Alloy project contains an unsafe or duplicate ZIP entry: {name!r}")
        if info.file_size > MAX_3MF_ENTRY_BYTES:
            raise AlloyError(f"Alloy project entry exceeds the 128 MB limit: {name}")
        uncompressed += info.file_size
        compressed += info.compress_size
        if uncompressed > MAX_3MF_TOTAL_BYTES or compressed > MAX_INPUT_BYTES:
            raise AlloyError("Alloy project ZIP data exceeds the 256 MB limit")
        entries[name] = info
    return entries


def _project_int(value: object, key: str, minimum: int, maximum: int) -> int:
    if isinstance(value, bool) or not isinstance(value, int) or not minimum <= value <= maximum:
        raise AlloyError(f"Alloy project integer is invalid: {key}")
    return value


def _project_name(value: object, fallback: str) -> str:
    if value is None or (isinstance(value, str) and not value.strip()):
        return fallback
    if not isinstance(value, str) or not value.strip():
        raise AlloyError("Alloy project name is invalid")
    return value.strip()[:150]


def _project_manifest(zf: ZipFile, entries: dict[str, object]) -> tuple[dict[str, object], int]:
    if PROJECT_MANIFEST not in entries:
        raise AlloyError("Alloy project manifest is missing")
    info = entries[PROJECT_MANIFEST]
    if not hasattr(info, "file_size") or info.file_size > MAX_VALIDATION_TEXT_BYTES:  # type: ignore[union-attr]
        raise AlloyError("Alloy project manifest is too large")
    try:
        value = json.loads(zf.read(PROJECT_MANIFEST).decode("utf-8"))
    except (UnicodeDecodeError, json.JSONDecodeError) as exc:
        raise AlloyError("Alloy project manifest is not valid UTF-8 JSON") from exc
    if not isinstance(value, dict) or value.get("format") != "alloy-project":
        raise AlloyError("Alloy project manifest format is invalid")
    version = _project_int(value.get("version"), "version", 1, 3)
    return value, version


def _copy_project_model(zf: ZipFile, info: object, destination: Path) -> tuple[int, str]:
    if not hasattr(info, "file_size"):
        raise AlloyError("Alloy project model entry is invalid")
    expected_size = info.file_size  # type: ignore[union-attr]
    if expected_size <= 0 or expected_size > MAX_PROJECT_MODEL_BYTES:
        raise AlloyError("Alloy project model exceeds the 100 MB limit")
    digest = hashlib.sha256()
    copied = 0
    # The caller has already validated the ZIP name and destination directory.
    with zf.open(info) as source, destination.open("wb") as output:  # type: ignore[arg-type]
        while True:
            chunk = source.read(32 * 1024)
            if not chunk:
                break
            copied += len(chunk)
            if copied > expected_size or copied > MAX_PROJECT_MODEL_BYTES:
                raise AlloyError("Alloy project model decompression exceeded its limit")
            digest.update(chunk)
            output.write(chunk)
    if copied != expected_size:
        raise AlloyError("Alloy project model size does not match its ZIP record")
    return copied, digest.hexdigest()


def _project_models(encoded: dict[str, object], version: int, entries: dict[str, object],
                    references: dict[str, dict[str, object]]) -> list[dict[str, object]]:
    """The models of one plate, or of one step in its history. The same file may be there more than once."""
    encoded_models = encoded.get("models")
    if not isinstance(encoded_models, list) or len(encoded_models) > MAX_PROJECT_MODELS_PER_PLATE:
        raise AlloyError("Alloy project model list is invalid")
    models: list[dict[str, object]] = []
    for encoded_model in encoded_models:
        if not isinstance(encoded_model, dict):
            raise AlloyError("Alloy project model record is invalid")
        model_path = encoded_model.get("path")
        if not isinstance(model_path, str) or not PROJECT_MODEL_PATH.fullmatch(model_path):
            raise AlloyError(f"Alloy project model path is invalid: {model_path!r}")
        if model_path not in entries:
            raise AlloyError(f"Alloy project model entry is missing: {model_path}")
        record = {"path": model_path, "name": _project_name(encoded_model.get("name"), "model.stl")}
        if version >= 2:
            record["declared_bytes"] = _project_int(encoded_model.get("bytes"), "model bytes", 1, MAX_PROJECT_MODEL_BYTES)
            digest = encoded_model.get("sha256")
            if not isinstance(digest, str) or not re.fullmatch(r"[0-9a-fA-F]{64}", digest):
                raise AlloyError(f"Alloy project model digest is invalid: {model_path}")
            record["declared_sha256"] = digest.lower()
        known = references.setdefault(model_path, record)
        if any(known.get(key) != record.get(key) for key in ("declared_bytes", "declared_sha256")):
            raise AlloyError(f"Alloy project names two different files for {model_path}")
        models.append(record)
    return models


def _project_history(manifest: dict[str, object], plates: set[int]) -> list[list[dict[str, object]]]:
    """For each step that Undo can go back to the plate as it was, and the plates that the step made. Their models are in the file too."""
    timelines = manifest.get("history", [])
    if not isinstance(timelines, list) or len(timelines) > MAX_PROJECT_PLATES:
        raise AlloyError("Alloy project history is invalid")
    steps: list[list[dict[str, object]]] = []
    for timeline in timelines:
        entries = timeline.get("entries") if isinstance(timeline, dict) else None
        if not isinstance(entries, list) or not 0 < len(entries) <= 32 or timeline.get("plate") not in plates:
            raise AlloyError("Alloy project history timeline is invalid")
        for entry in entries:
            if not isinstance(entry, dict) or not isinstance(entry.get("snapshot"), dict):
                raise AlloyError("Alloy project history entry is invalid")
            made = entry.get("made", [])
            if not isinstance(made, list) or len(made) > MAX_PROJECT_PLATES or not all(isinstance(plate, dict) for plate in made):
                raise AlloyError("Alloy project history entry is invalid")
            steps.append([entry["snapshot"], *made])
    return steps


def _project_recipe(encoded: dict[str, object], common: dict[str, object] | None) -> dict[str, object] | None:
    """What a plate is sliced with, in short; None where neither the plate nor the project says. A plate without a recipe of its own has the project's."""
    source = encoded if isinstance(encoded.get("recipe"), dict) else common
    recipe = source.get("recipe") if source is not None else None
    if not isinstance(recipe, dict):
        return None
    profile = source.get("profile")
    filament = profile.get("filament") if isinstance(profile, dict) else None
    infill = recipe.get("infill")
    number = isinstance(infill, (int, float)) and not isinstance(infill, bool) and math.isfinite(infill)
    return {
        "printer": _project_name(recipe.get("printer"), "unknown"),
        "material": _project_name(filament.get("name") if isinstance(filament, dict) else recipe.get("filament"), "unknown"),
        "infill_percent": round(infill * 100, 1) if number else None,
        "supports": recipe["supports"] if isinstance(recipe.get("supports"), bool) else None,
    }


def inspect_project(path: Path) -> dict[str, object]:
    """Validate a portable .alloy.zip and inspect every referenced model."""
    if not path.is_file() or path.stat().st_size <= 0:
        raise AlloyError(f"missing or empty Alloy project: {path}")
    if path.stat().st_size > MAX_INPUT_BYTES:
        raise AlloyError("Alloy project exceeds the 256 MB limit")
    try:
        with ZipFile(path) as zf:
            entries = _safe_project_entries(zf)
            manifest, version = _project_manifest(zf, entries)
            active_declared = _project_int(manifest.get("active_plate", 0), "active_plate", 0, MAX_PROJECT_PLATES - 1)
            encoded_plates = manifest.get("plates")
            if not isinstance(encoded_plates, list) or not encoded_plates or len(encoded_plates) > MAX_PROJECT_PLATES:
                raise AlloyError("Alloy project plate list is invalid")

            references: dict[str, dict[str, object]] = {}
            plates: list[dict[str, object]] = []
            seen_indices: set[int] = set()
            for ordinal, encoded in enumerate(encoded_plates, 1):
                if not isinstance(encoded, dict):
                    raise AlloyError("Alloy project plate is invalid")
                index = _project_int(encoded.get("index"), "plate index", 0, MAX_PROJECT_PLATES - 1)
                if index in seen_indices:
                    raise AlloyError("Alloy project contains duplicate plate indices")
                seen_indices.add(index)
                models = _project_models(encoded, version, entries, references)
                plates.append({
                    "index": index,
                    "name": _project_name(encoded.get("name"), f"Plate {ordinal}"),
                    "recipe": _project_recipe(encoded, manifest),
                    "models": models,
                })

            plate_models = set(references)
            steps = 0
            for snapshots in _project_history(manifest, seen_indices):
                for snapshot in snapshots:
                    _project_models(snapshot, version, entries, references)
                steps += 1

            model_entries = {name for name in entries if PROJECT_MODEL_PATH.fullmatch(name)}
            unexpected_entries = set(entries) - model_entries - {PROJECT_MANIFEST, PROJECT_THUMBNAIL}
            if unexpected_entries:
                raise AlloyError(f"Alloy project contains an unexpected entry: {sorted(unexpected_entries)[0]}")
            if version >= 2 and model_entries != set(references):
                raise AlloyError("Alloy project contains an unreferenced or missing model entry")
            if active_declared not in seen_indices:
                active_declared = plates[0]["index"]  # type: ignore[assignment]

            with tempfile.TemporaryDirectory(prefix=".alloy-project-inspect-") as temporary:
                scratch = Path(temporary)
                inspected: dict[str, dict[str, object]] = {}
                for model_path, record in references.items():
                    info = entries[model_path]
                    local = scratch / PurePosixPath(model_path).name
                    actual_bytes, actual_digest = _copy_project_model(zf, info, local)
                    if version >= 2 and (actual_bytes != record["declared_bytes"] or actual_digest != record["declared_sha256"]):
                        raise AlloyError(f"Alloy project model integrity check failed: {model_path}")
                    # Only the native engine reads STEP, so its file is checked against the manifest and no further.
                    model_stats = None if model_path.endswith(".step") else asdict(inspect_model(local))
                    if model_stats is not None:
                        model_stats["path"] = model_path
                    inspected[model_path] = {
                        "path": model_path,
                        "name": record["name"],
                        "bytes": actual_bytes,
                        "sha256": actual_digest,
                        "inspection": model_stats,
                    }

            for plate in plates:
                # A source can be reused on multiple plates with different
                # friendly labels; keep the per-plate manifest name while
                # reusing the expensive geometry inspection.
                plate["models"] = [
                    dict(inspected[model["path"]], name=model["name"])
                    for model in plate["models"]
                ]  # type: ignore[index]
                plate["model_count"] = len(plate["models"])
            thumbnail = PROJECT_THUMBNAIL in entries
            if thumbnail:
                thumbnail_info = entries[PROJECT_THUMBNAIL]
                if thumbnail_info.file_size > MAX_THUMBNAIL_BYTES:  # type: ignore[union-attr]
                    raise AlloyError("Alloy project thumbnail exceeds the 1 MB limit")
                if zf.read(PROJECT_THUMBNAIL)[:8] != PNG_SIGNATURE:
                    raise AlloyError("Alloy project thumbnail is not a PNG")
            return {
                "path": str(path),
                "format": "alloy-project",
                "version": version,
                "bytes": path.stat().st_size,
                "active_plate": active_declared,
                "plates": plates,
                "model_count": len(plate_models),
                "history_steps": steps,
                "total_model_bytes": sum(model["bytes"] for model in inspected.values()),
                "thumbnail": thumbnail,
                "validated": True,
            }
    except (BadZipFile, UnicodeDecodeError) as exc:
        raise AlloyError(f"invalid Alloy project: {path}") from exc


def _artifact_names(zf: ZipFile) -> list[str]:
    names: list[str] = []
    total = 0
    infos = zf.infolist()
    if len(infos) > MAX_PACKAGE_ENTRIES:
        raise AlloyError("G-code package contains too many ZIP entries")
    for info in infos:
        name = info.filename
        if not name or name.startswith("/") or "\\" in name or ".." in PurePosixPath(name).parts:
            raise AlloyError(f"G-code package contains an unsafe entry: {name!r}")
        if name in names:
            raise AlloyError(f"G-code package contains a duplicate entry: {name}")
        if info.file_size > MAX_3MF_ENTRY_BYTES:
            raise AlloyError(f"G-code package entry exceeds the 128 MB limit: {name}")
        total += info.file_size
        if total > MAX_3MF_TOTAL_BYTES:
            raise AlloyError("G-code package decompressed content exceeds the 256 MB limit")
        names.append(name)
    return names


ALLOY_PLATE_FIELDS = ("engine_verified", "printer", "material", "layer_height_mm", "first_layer_height_mm", "infill_percent", "perimeters",
                      "top_layers", "bottom_layers", "supports", "support_threshold_degrees", "nozzle_temperature_c",
                      "first_layer_nozzle_temperature_c", "bed_temperature_c", "first_layer_bed_temperature_c", "extrusion_multiplier",
                      "max_volumetric_speed_mm3_s")
PLATE_GCODE = re.compile(r"Metadata/plate_([1-9][0-9]?)\.gcode\Z")


def validate_gcode_package(path: Path) -> dict[str, object]:
    """
    Check a sliced file of Alloy, OrcaSlicer or Bambu Studio. All three share the layout; Alloy also promises its recipe in the
    plate's JSON and the mesh, while the others may hold several plates and usually leave the mesh out.
    """
    if not path.is_file() or path.stat().st_size <= 0:
        raise AlloyError(f"missing or empty G-code package: {path}")
    if path.stat().st_size > MAX_INPUT_BYTES:
        raise AlloyError("G-code package exceeds the 256 MB limit")
    try:
        with ZipFile(path) as zf:
            names = _artifact_names(zf)
            plates = sorted(int(found[1]) for found in map(PLATE_GCODE.fullmatch, names) if found)
            required = {"[Content_Types].xml", "_rels/.rels", "3D/3dmodel.model", "Metadata/slice_info.config"}
            if not plates:
                required.add("Metadata/plate_1.gcode")
            missing = sorted(required - set(names))
            if missing:
                raise AlloyError(f"G-code package is missing: {', '.join(missing)}")
            for name in names:
                # Pictures elsewhere in the file are the designer's own.
                if name.startswith("Metadata/") and name.lower().endswith(".png"):
                    info = zf.getinfo(name)
                    if info.file_size > MAX_THUMBNAIL_BYTES:
                        raise AlloyError(f"G-code package thumbnail exceeds the 1 MB limit: {name}")
                    with zf.open(info) as thumbnail:
                        if thumbnail.read(8) != PNG_SIGNATURE:
                            raise AlloyError(f"G-code package thumbnail is not a PNG: {name}")
            text = {name: _read_validation_text(zf, name) for name in
                    ("[Content_Types].xml", "_rels/.rels", "3D/_rels/3dmodel.model.rels", "Metadata/slice_info.config",
                     "Metadata/model_settings.config", "Metadata/project_settings.config", "Metadata/print_profile.config") if name in names}
            metadata = {plate: _plate_metadata(zf, names, plate) for plate in plates}
            alloy = any("engine_verified" in values for values in metadata.values()) or "generated by Alloy" in text.get("Metadata/print_profile.config", "")
            _check_package_text(text, metadata, alloy)
            mesh = _check_package_model(zf, names, alloy)
            for plate in plates:
                _check_toolpath(zf, names, plate)
    except (BadZipFile, UnicodeDecodeError) as exc:
        raise AlloyError(f"invalid G-code package: {path}") from exc
    return {"path": str(path), "bytes": path.stat().st_size, "gcode_entry": f"Metadata/plate_{plates[0]}.gcode", "plates": plates,
            "made_by": "alloy" if alloy else "orca-or-bambu", "mesh": mesh, "validated": True}


def _plate_metadata(zf: ZipFile, names: list[str], plate: int) -> dict[str, object]:
    name = f"Metadata/plate_{plate}.json"
    if name not in names:
        return {}
    try:
        value = json.loads(_read_validation_text(zf, name))
    except json.JSONDecodeError as exc:
        raise AlloyError(f"G-code package metadata is not valid JSON: {name}") from exc
    if not isinstance(value, dict):
        raise AlloyError(f"G-code package metadata is malformed: {name}")
    return value


def _check_package_text(text: dict[str, str], metadata: dict[int, dict[str, object]], alloy: bool) -> None:
    content_types, root_relationships = text["[Content_Types].xml"], text["_rels/.rels"]
    model_type = "3dmodel.model" in content_types or 'Extension="model"' in content_types
    gcode_type = "Metadata/plate_" in content_types or 'Extension="gcode"' in content_types
    if not model_type or not gcode_type or "application/vnd.ms-package.3dmanufacturing-3dmodel+xml" not in content_types:
        raise AlloyError("G-code package content types do not describe its model and toolpath")
    if "3dmodel" not in root_relationships or "/3D/3dmodel.model" not in root_relationships:
        raise AlloyError("G-code package root relationship does not target the 3D model")
    for plate, values in metadata.items():
        if alloy:
            for field in ALLOY_PLATE_FIELDS:
                if field not in values:
                    raise AlloyError(f"G-code package metadata is missing {field}")
        elif values and not isinstance(values.get("bbox_all"), list):
            raise AlloyError(f"G-code package metadata does not say where plate {plate} is printed")
    config = text["Metadata/slice_info.config"]
    if "<config" in config:
        listed = _slice_info_plates(config)
        if not set(metadata) <= listed:
            raise AlloyError("G-code package slice info does not list its plate")
        if alloy and not ('key="gcode_file"' in config and "Metadata/plate_1.gcode" in config):
            raise AlloyError("G-code package slice info does not name its toolpath")
    else:
        # The form Alloy wrote before it took over the common one.
        for marker in ("[print]", *(f"{field}=" for field in ALLOY_PLATE_FIELDS if field not in ("printer", "material"))):
            if marker not in config:
                raise AlloyError(f"G-code package config is missing canonical slice-info XML or {marker}")
    model_settings = text.get("Metadata/model_settings.config")
    if model_settings is not None and not ("<config" in model_settings and ("<object" in model_settings and "<part" in model_settings
                                                                             or not alloy and "<plate" in model_settings)):
        raise AlloyError("G-code package model settings are malformed")
    if "Metadata/project_settings.config" in text:
        try:
            settings = json.loads(text["Metadata/project_settings.config"])
        except json.JSONDecodeError as exc:
            raise AlloyError("G-code package project settings are malformed") from exc
        if not isinstance(settings, dict) or not settings.get("printer_model") or alloy and settings.get("type") != "project":
            raise AlloyError("G-code package project settings are malformed")
    print_profile = text.get("Metadata/print_profile.config")
    if print_profile is not None and not all(marker in print_profile for marker in ("layer_height", "nozzle_diameter", "filament_diameter")):
        raise AlloyError("G-code package print profile is incomplete")


def _slice_info_plates(config: str) -> set[int]:
    try:
        root = ElementTree.fromstring(config)
    except ElementTree.ParseError as exc:
        raise AlloyError("G-code package slice info is malformed") from exc
    return {int(item.attrib["value"]) for plate in _children(root, "plate") for item in _children(plate, "metadata")
            if item.attrib.get("key") == "index" and item.attrib.get("value", "").isdigit()}


def _check_package_model(zf: ZipFile, names: list[str], alloy: bool) -> bool:
    """Whether the mesh is in the package, in the model itself or in the files it points to."""
    if not _entry_contains(zf, "3D/3dmodel.model", "<model"):
        raise AlloyError("G-code package model is missing <model")
    holders = ["3D/3dmodel.model"]
    if _entry_contains(zf, "3D/3dmodel.model", "path="):
        relationships = "3D/_rels/3dmodel.model.rels"
        if relationships not in names or "Relationships" not in _read_validation_text(zf, relationships):
            raise AlloyError("G-code package model relationships are malformed")
        holders += [name for name in names if name.startswith("3D/Objects/") and name.endswith(".model")]
    for holder in holders:
        if all(_entry_contains(zf, holder, marker) for marker in ("<object", "<mesh", "<vertices", "<triangles")):
            if not _entry_contains(zf, "3D/3dmodel.model", "<item"):
                raise AlloyError("G-code package model is missing <item")
            return True
    if alloy:
        raise AlloyError("G-code package model is missing its mesh")
    return False


def _check_toolpath(zf: ZipFile, names: list[str], plate: int) -> None:
    gcode = f"Metadata/plate_{plate}.gcode"
    for marker in ("G90", "M104 S0"):
        if not _entry_contains(zf, gcode, marker):
            raise AlloyError(f"G-code package toolpath is missing {marker}: {gcode}")
    if not (_entry_contains(zf, gcode, "M82") or _entry_contains(zf, gcode, "M83")):
        raise AlloyError(f"G-code package toolpath is missing M82 or M83: {gcode}")
    if f"{gcode}.md5" not in names:
        return
    declared = _read_validation_text(zf, f"{gcode}.md5").strip().lower()
    digest = hashlib.md5()
    with zf.open(gcode) as stream:
        for chunk in iter(lambda: stream.read(32 * 1024), b""):
            digest.update(chunk)
    if declared != digest.hexdigest():
        raise AlloyError(f"G-code package MD5 does not match its toolpath: {gcode}")


def _plate_file_name(name: object) -> str:
    """The model in "Plate 2  ·  lid.stl", as the app writes it in the name of that plate's file (FileNames.ofPlate)."""
    model = re.sub(r"^Plate [0-9]+(\s+·\s+)?", "", name.strip(), flags=re.ASCII) if isinstance(name, str) else ""
    if not model:
        return ""
    kept = ""
    for c in model:
        known = c in "._-" or unicodedata.category(c)[0] in "LMN"
        kept += c if known else "\0"
    kept = re.sub("\0+", "_", kept)
    kept = re.sub(r"(?i)(\.(stl|obj|3mf|step|stp|gcode))+$", "", kept)
    kept = re.sub(r"^[._-]+|[_-]+$", "", kept)
    while len(kept.encode("utf-8")) > 80:
        kept = kept[:-1]
    return kept or "Alloy"


def validate_batch_archive(path: Path) -> dict[str, object]:
    """Validate a phone-exported .alloy-batch.zip and each nested artifact."""
    if not path.is_file() or path.stat().st_size <= 0:
        raise AlloyError(f"missing or empty Alloy batch archive: {path}")
    if path.stat().st_size > MAX_BATCH_BYTES:
        raise AlloyError("Alloy batch archive exceeds the 512 MB limit")
    actual: dict[str, dict[str, object]] = {}
    manifest: bytes | None = None
    total = 0
    try:
        with ZipFile(path) as zf:
            infos = zf.infolist()
            if len(infos) > MAX_PROJECT_PLATES + 1:
                raise AlloyError("Alloy batch contains too many ZIP entries")
            names: set[str] = set()
            for info in infos:
                name = info.filename
                if (not name or info.is_dir() or name.startswith("/") or "\\" in name
                        or ".." in PurePosixPath(name).parts or name in names):
                    raise AlloyError(f"Alloy batch contains an unsafe or duplicate entry: {name!r}")
                names.add(name)
                if name == BATCH_MANIFEST:
                    if info.file_size > MAX_VALIDATION_TEXT_BYTES:
                        raise AlloyError("Alloy batch manifest is too large")
                    manifest = zf.read(info)
                    continue
                if not BATCH_ARTIFACT_PATH.fullmatch(name):
                    raise AlloyError(f"Alloy batch contains an unexpected entry: {name}")
                if info.file_size <= 0 or info.file_size > MAX_BATCH_ENTRY_BYTES:
                    raise AlloyError(f"Alloy batch artifact exceeds the 256 MB limit: {name}")
                with tempfile.NamedTemporaryFile(prefix="alloy-batch-", suffix=".gcode.3mf") as temporary:
                    copied = 0
                    digest = hashlib.sha256()
                    with zf.open(info) as source:
                        while True:
                            chunk = source.read(32 * 1024)
                            if not chunk:
                                break
                            copied += len(chunk)
                            total += len(chunk)
                            if copied > MAX_BATCH_ENTRY_BYTES or total > MAX_BATCH_BYTES:
                                raise AlloyError("Alloy batch decompressed data exceeds the 512 MB limit")
                            digest.update(chunk)
                            temporary.write(chunk)
                    temporary.flush()
                    nested = Path(temporary.name)
                    validate_gcode_package(nested)
                    actual[name] = {"bytes": copied, "sha256": digest.hexdigest()}
    except (BadZipFile, UnicodeDecodeError) as exc:
        raise AlloyError(f"invalid Alloy batch archive: {path}") from exc
    if manifest is None:
        raise AlloyError("Alloy batch manifest is missing")
    try:
        encoded = json.loads(manifest.decode("utf-8"))
    except (UnicodeDecodeError, json.JSONDecodeError) as exc:
        raise AlloyError("Alloy batch manifest is not valid UTF-8 JSON") from exc
    if not isinstance(encoded, dict) or encoded.get("format") != "alloy-batch" or encoded.get("version") != 1:
        raise AlloyError("Alloy batch manifest format is invalid")
    plates = encoded.get("plates")
    if not isinstance(plates, list) or not plates or len(plates) > MAX_PROJECT_PLATES:
        raise AlloyError("Alloy batch manifest plate list is invalid")
    seen_indices: set[int] = set()
    referenced: set[str] = set()
    summaries: list[dict[str, object]] = []
    for plate in plates:
        if not isinstance(plate, dict) or isinstance(plate.get("index"), bool) or not isinstance(plate.get("index"), int):
            raise AlloyError("Alloy batch manifest plate is invalid")
        index = plate["index"]
        entry = plate.get("entry")
        if not 0 <= index < MAX_PROJECT_PLATES or index in seen_indices or not isinstance(entry, str):
            raise AlloyError("Alloy batch manifest plate index is invalid")
        plain = f"plates/plate-{index + 1:02d}"
        mark = "" if plate.get("engine_verified") is True else " NOT FOR PRINTING"
        model = _plate_file_name(plate.get("name"))
        # Archives from before the model stood in the name, and from before the mark did, are still good.
        expected = {f"{plain}{' ' + model if model else ''}{mark}.gcode.3mf", f"{plain}{mark}.gcode.3mf", f"{plain}.gcode.3mf"}
        if entry not in expected or entry in referenced or entry not in actual:
            raise AlloyError("Alloy batch manifest artifact reference is invalid")
        seen_indices.add(index)
        referenced.add(entry)
        declared_bytes = plate.get("bytes")
        digest = plate.get("sha256")
        if (isinstance(declared_bytes, bool) or not isinstance(declared_bytes, int)
                or declared_bytes != actual[entry]["bytes"]
                or not isinstance(digest, str) or not re.fullmatch(r"[0-9a-fA-F]{64}", digest)
                or digest.lower() != actual[entry]["sha256"]):
            raise AlloyError(f"Alloy batch artifact integrity check failed: {entry}")
        summaries.append({
            "index": index,
            "name": _project_name(plate.get("name"), f"Plate {index + 1}"),
            "entry": entry,
            "bytes": declared_bytes,
            "sha256": digest.lower(),
            "layers": plate.get("layers"),
            "filament_mm": plate.get("filament_mm"),
            "print_time_seconds": plate.get("print_time_seconds"),
            "engine": plate.get("engine"),
            "engine_verified": plate.get("engine_verified"),
            "printer": plate.get("printer"),
            "material": plate.get("material"),
        })
    if referenced != set(actual):
        raise AlloyError("Alloy batch contains an unreferenced or missing artifact")
    return {
        "path": str(path),
        "format": "alloy-batch",
        "version": 1,
        "bytes": path.stat().st_size,
        "plates": summaries,
        "validated": True,
    }


def _read_validation_text(zf: ZipFile, name: str) -> str:
    info = zf.getinfo(name)
    if info.file_size > MAX_VALIDATION_TEXT_BYTES:
        raise AlloyError(f"G-code package text metadata exceeds the 4 MB validation limit: {name}")
    try:
        return zf.read(name).decode("utf-8")
    except UnicodeDecodeError as exc:
        raise AlloyError(f"G-code package text entry is not UTF-8: {name}") from exc


def _entry_contains(zf: ZipFile, name: str, marker: str) -> bool:
    needle = marker.encode("ascii")
    carry = b""
    with zf.open(name) as stream:
        while True:
            chunk = stream.read(32 * 1024)
            if not chunk:
                return needle in carry
            searchable = carry + chunk
            if needle in searchable:
                return True
            carry = searchable[-len(needle):]


ENGINE_NAMES = {"bambu": "bambu-studio", "orca": "orca-slicer"}


def find_executable(engine: str, requested: Path | None) -> Path:
    if requested is not None:
        if not requested.is_file() or not shutil.which(str(requested)):
            raise AlloyError(f"slicer executable is not runnable: {requested}")
        return requested
    found = shutil.which(ENGINE_NAMES[engine])
    if not found:
        raise AlloyError(f"could not find {ENGINE_NAMES[engine]!r} on PATH; pass --executable")
    return Path(found)


def build_engine_command(
    executable: Path,
    model: Path,
    workdir: Path,
    output_name: str,
    machine: Path | None = None,
    process: Path | None = None,
    filament: Path | None = None,
) -> list[str]:
    command = [str(executable), "--debug", "2", "--arrange", "1", "--slice", "0"]
    if machine or process:
        if not machine or not process:
            raise AlloyError("--machine and --process must be supplied together")
        command.extend(["--load-settings", f"{machine.resolve()};{process.resolve()}"])
    if filament:
        command.extend(["--load-filaments", str(filament.resolve())])
    # The slicer puts the name behind the folder by itself, so a whole path would be taken for a folder in the folder.
    command.extend(["--allow-newer-file", "--outputdir", str(workdir), "--export-3mf", output_name, str(model)])
    return command


def slice_model(args: argparse.Namespace) -> dict[str, object]:
    model = args.model.resolve()
    inspect_model(model)
    if not args.output.name.lower().endswith(".gcode.3mf"):
        raise AlloyError("--output must end with .gcode.3mf")
    executable = find_executable(args.engine, args.executable.resolve() if args.executable else None)
    for profile in (args.machine, args.process, args.filament):
        if profile is not None and not profile.is_file():
            raise AlloyError(f"profile is not a file: {profile}")
    destination = args.output.resolve()
    destination.parent.mkdir(parents=True, exist_ok=True)
    if destination.exists() and not args.overwrite:
        raise AlloyError(f"refusing to overwrite existing artifact: {destination} (use --overwrite)")
    with tempfile.TemporaryDirectory(prefix=".alloy-slice-", dir=str(destination.parent)) as temporary:
        workdir = Path(temporary)
        staged = workdir / destination.name
        command = build_engine_command(executable, model, workdir, destination.name, args.machine, args.process, args.filament)
        try:
            completed = subprocess.run(command, check=False, shell=False, text=True, capture_output=True, timeout=args.timeout)
        except subprocess.TimeoutExpired as exc:
            raise AlloyError(f"slicer timed out after {args.timeout} seconds") from exc
        if completed.returncode != 0:
            detail = (completed.stderr or completed.stdout or "no slicer diagnostics").strip()
            raise AlloyError(f"slicer exited with status {completed.returncode}: {detail[-4000:]}")
        if not staged.is_file():
            candidates = sorted(workdir.glob("*.gcode.3mf"))
            if len(candidates) != 1:
                raise AlloyError("slicer completed but did not produce exactly one .gcode.3mf artifact")
            staged = candidates[0]
        validate_gcode_package(staged)
        staged.replace(destination)
    return {
        "artifact": str(destination),
        "bytes": destination.stat().st_size,
        "sha256": hashlib.sha256(destination.read_bytes()).hexdigest(),
        "engine": args.engine,
        "executable": str(executable),
        "validated": True,
    }


def _print_json(value: object) -> None:
    print(json.dumps(value, indent=2, ensure_ascii=False))


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="alloy-linux", description="Inspect models and safely bridge to a Linux slicer")
    subparsers = parser.add_subparsers(dest="command", required=True)

    inspect_parser = subparsers.add_parser("inspect", help="inspect STL, OBJ or 3MF geometry")
    inspect_parser.add_argument("models", nargs="+", type=Path)
    inspect_parser.add_argument("--json", action="store_true", dest="as_json")

    project_parser = subparsers.add_parser("inspect-project", help="validate and inspect a portable .alloy.zip project")
    project_parser.add_argument("project", type=Path)

    validate_parser = subparsers.add_parser("validate", help="validate a generated .gcode.3mf")
    validate_parser.add_argument("artifact", type=Path)

    batch_parser = subparsers.add_parser("validate-batch", help="validate a phone-exported .alloy-batch.zip")
    batch_parser.add_argument("batch", type=Path)

    slice_parser = subparsers.add_parser("slice", help="invoke an installed Linux slicer and validate its output")
    slice_parser.add_argument("model", type=Path)
    slice_parser.add_argument("--engine", choices=sorted(ENGINE_NAMES), default="orca")
    slice_parser.add_argument("--executable", type=Path)
    slice_parser.add_argument("--machine", type=Path, help="resolved machine JSON profile")
    slice_parser.add_argument("--process", type=Path, help="resolved process JSON profile")
    slice_parser.add_argument("--filament", type=Path, help="resolved filament JSON profile")
    slice_parser.add_argument("--output", type=Path, required=True, help="destination .gcode.3mf")
    slice_parser.add_argument("--timeout", type=int, default=3600)
    slice_parser.add_argument("--overwrite", action="store_true")

    args = parser.parse_args(argv)
    try:
        if args.command == "inspect":
            values = [asdict(inspect_model(model.resolve())) for model in args.models]
            _print_json(values if len(values) > 1 else values[0])
        elif args.command == "inspect-project":
            _print_json(inspect_project(args.project.resolve()))
        elif args.command == "validate":
            _print_json(validate_gcode_package(args.artifact.resolve()))
        elif args.command == "validate-batch":
            _print_json(validate_batch_archive(args.batch.resolve()))
        else:
            if args.timeout <= 0:
                raise AlloyError("--timeout must be positive")
            _print_json(slice_model(args))
        return 0
    except (AlloyError, OSError, ValueError) as exc:
        parser.exit(2, f"alloy-linux: {exc}\n")


if __name__ == "__main__":
    raise SystemExit(main())
