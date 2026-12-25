"""Measure the gap and loss and keep both scores after each operation."""
import json
import math
import struct
import sys


def bf16(value):
    word, = struct.unpack("<I", struct.pack("<f", value))
    bits = (word + 0x7FFF + ((word >> 16) & 1)) & 0xFFFF0000
    return struct.unpack("<f", struct.pack("<I", bits))[0]


def measure(params):
    delta = 1 / params["denominator"]
    for shift in range(33):
        inputs = (shift + delta, float(shift))
        center = lambda z: tuple(v - max(z) for v in z)
        store = lambda z: tuple(bf16(v) for v in z)
        first, last = (center, store) if params["center"] else (store, center)
        middle = first(inputs)
        final = last(middle)
        gap = final[0] - final[1]
        yield shift, gap, math.log1p(math.exp(-gap)), [inputs, middle, final]


if __name__ == "__main__":
    run = json.load(sys.stdin)
    rows = list(measure(run["params"]))
    points, frames = {}, {}
    for figure in run["figures"]:
        points[str(figure)] = {run["id"]: [
            [x, loss if figure == 1 else gap] for x, gap, loss, _ in rows
        ]}
        frames[str(figure)] = {run["id"]: [stages for *_, stages in rows]}
    print(json.dumps({"points": points, "frames": frames}, allow_nan=False))
