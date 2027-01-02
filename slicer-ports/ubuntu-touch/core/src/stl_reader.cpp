// SPDX-License-Identifier: AGPL-3.0-only
#include "alloycore/stl_reader.hpp"

#include <algorithm>
#include <cmath>
#include <cstring>
#include <limits>

#include "numparse.hpp"

namespace alloy {

MeshBounds TriangleMesh::bounds() const {
    const float inf = std::numeric_limits<float>::infinity();
    MeshBounds b{inf, -inf, inf, -inf, inf, -inf};
    for (std::size_t i = 0; i + 2 < vertices.size(); i += 3) {
        b.minX = std::min(b.minX, vertices[i]);     b.maxX = std::max(b.maxX, vertices[i]);
        b.minY = std::min(b.minY, vertices[i + 1]); b.maxY = std::max(b.maxY, vertices[i + 1]);
        b.minZ = std::min(b.minZ, vertices[i + 2]); b.maxZ = std::max(b.maxZ, vertices[i + 2]);
    }
    return b;
}

namespace {

constexpr std::uint64_t kMaxTriangles = kMaxStlVertices / 3;
constexpr std::size_t kMaxLine = 1u * 1024u * 1024u;

StlResult fail(const std::string& m) { StlResult r; r.error = m; return r; }

std::uint32_t le32(const std::uint8_t* p) {
    return std::uint32_t(p[0]) | std::uint32_t(p[1]) << 8 | std::uint32_t(p[2]) << 16 | std::uint32_t(p[3]) << 24;
}

/// Whether the triangle that starts at `c` has no area to speak of, as MeshModel.zeroArea says it.
bool zeroArea(const float* c) {
    const float ux = c[3] - c[0], uy = c[4] - c[1], uz = c[5] - c[2], vx = c[6] - c[0], vy = c[7] - c[1], vz = c[8] - c[2];
    const float nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    if (!std::isfinite(nx) || !std::isfinite(ny) || !std::isfinite(nz)) return true;
    auto squared = [](double x, double y, double z) { return x * x + y * y + z * z; };
    const double longest = std::max(squared(ux, uy, uz), std::max(squared(vx, vy, vz), squared(double(ux) - vx, double(uy) - vy, double(uz) - vz)));
    return squared(nx, ny, nz) <= longest * longest * 1e-12;
}

/// Without the facets that have no area and lie outside everything that has: some programs leave one behind at the origin, and it would
/// count as the lowest point of the model although nothing is printed there.
void dropStrayFacets(std::vector<float>& vs) {
    const float inf = std::numeric_limits<float>::infinity();
    float low[3] = {inf, inf, inf}, high[3] = {-inf, -inf, -inf};
    std::vector<std::size_t> empty;
    for (std::size_t first = 0; first + 8 < vs.size(); first += 9) {
        if (zeroArea(&vs[first])) { empty.push_back(first); continue; }
        for (std::size_t k = 0; k < 9; ++k) {
            low[k % 3] = std::min(low[k % 3], vs[first + k]);
            high[k % 3] = std::max(high[k % 3], vs[first + k]);
        }
    }
    if (empty.empty() || low[0] > high[0]) return;
    std::size_t kept = 0, next = 0;
    for (std::size_t first = 0; first + 8 < vs.size(); first += 9) {
        bool stray = false;
        if (next < empty.size() && empty[next] == first) {
            ++next;
            for (std::size_t k = 0; k < 9; ++k) stray |= vs[first + k] < low[k % 3] || vs[first + k] > high[k % 3];
        }
        if (stray) continue;
        if (kept != first) std::copy(vs.begin() + static_cast<std::ptrdiff_t>(first), vs.begin() + static_cast<std::ptrdiff_t>(first + 9),
                                     vs.begin() + static_cast<std::ptrdiff_t>(kept));
        kept += 9;
    }
    vs.resize(kept);
}

bool javaSpace(char c) { return c == ' ' || (c >= 0x09 && c <= 0x0D); }  // Java \s

}  // namespace

StlResult readStl(const std::uint8_t* data, std::size_t size) {
    if (size >= 84) {
        std::uint64_t count = le32(data + 80);
        const bool whole = 84 + count * 50 <= size;
        if (count > 0 && !whole && data[83] == 0 && count <= kMaxTriangles)
            return fail("The file breaks off after " + std::to_string((size - 84) / 50) + " of " + std::to_string(count) +
                        " triangles. Save or download it again.");
        // Text holds no zero byte, so with one the four bytes are a number, also when the file is cut off.
        if (count > kMaxTriangles && (whole || data[83] == 0))
            return fail("The model has " + std::to_string(count) + " triangles, and this app opens up to " + std::to_string(kMaxTriangles) +
                        ". Export it with fewer.");
        if (count > 0 && whole) {
            StlResult r;
            r.mesh.vertices.reserve(static_cast<std::size_t>(count) * 9);
            std::size_t p = 84;
            for (std::uint64_t t = 0; t < count; ++t) {
                p += 12;
                for (int k = 0; k < 9; ++k) {
                    std::uint32_t bits = le32(data + p);
                    float f;
                    std::memcpy(&f, &bits, 4);
                    if (!std::isfinite(f)) return fail("Triangle " + std::to_string(t + 1) + " has a corner that is not a number, so the file is damaged.");
                    r.mesh.vertices.push_back(f);
                    p += 4;
                }
                p += 2;
            }
            dropStrayFacets(r.mesh.vertices);
            r.ok = true;
            return r;
        }
    }
    std::vector<float> vs;
    std::size_t lineStart = 0;
    int lineNumber = 0;
    for (std::size_t index = 0; index <= size; ++index) {
        // Lines end with \n, \r\n or, from an old Mac, \r alone.
        if (index < size && data[index] != '\n' && (data[index] != '\r' || (index + 1 < size && data[index + 1] == '\n'))) continue;
        std::size_t lineEnd = index;
        if (lineEnd > lineStart && data[lineEnd - 1] == '\r') --lineEnd;
        if (lineEnd - lineStart > kMaxLine) return fail("Line " + std::to_string(lineNumber + 1) + " is too long, so this is not an STL model.");
        // Java String.trim(): strip code units <= U+0020.
        std::size_t a = lineStart, b = lineEnd;
        while (a < b && data[a] <= 0x20) ++a;
        while (b > a && data[b - 1] <= 0x20) --b;
        ++lineNumber;
        if (b - a >= 7) {
            const char* s = reinterpret_cast<const char*>(data) + a;
            bool vertex = true;
            static const char kPrefix[] = "vertex";
            for (int k = 0; k < 6; ++k) {
                char c = s[k];
                if (c >= 'A' && c <= 'Z') c = static_cast<char>(c + 32);
                if (c != kPrefix[k]) { vertex = false; break; }
            }
            if (vertex && javaSpace(s[6])) {
                std::vector<std::string> p;  // split("\\s+") on the trimmed line
                std::string cur;
                for (std::size_t k = 0; k < static_cast<std::size_t>(b - a); ++k) {
                    if (javaSpace(s[k])) { if (!cur.empty()) { p.push_back(cur); cur.clear(); } }
                    else cur.push_back(s[k]);
                }
                if (!cur.empty()) p.push_back(cur);
                if (p.size() >= 4) {
                    auto x = detail::parseDecimal<float>(p[1]), y = detail::parseDecimal<float>(p[2]),
                         z = detail::parseDecimal<float>(p[3]);
                    if (!x || !y || !z || !std::isfinite(*x) || !std::isfinite(*y) || !std::isfinite(*z))
                        return fail("The corner on line " + std::to_string(lineNumber) + " is not three numbers, so the file is damaged.");
                    vs.push_back(*x); vs.push_back(*y); vs.push_back(*z);
                    if (vs.size() > kMaxStlVertices * 3) return fail("The model has more than " + std::to_string(kMaxTriangles) + " triangles, which is too much for this app. Export it with fewer.");
                }
            }
        }
        lineStart = index + 1;
    }
    std::size_t vertexCount = vs.size() / 3;
    if (vertexCount < 3 || vertexCount % 3 != 0) return fail("There is no whole triangle in it, so it is empty, cut off or not an STL model.");
    dropStrayFacets(vs);
    StlResult r;
    r.ok = true;
    r.mesh.vertices = std::move(vs);
    return r;
}

}  // namespace alloy
