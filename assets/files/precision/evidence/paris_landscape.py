"""Regenerate the shared cross-entropy contours with Python and NumPy."""
from pathlib import Path
import json
import numpy as np

root = Path(__file__).resolve().parent
data = json.loads((root / "paris-replay.json").read_text())
target = data["target_id"]
check = next(c for c in data["checks"] if c["step"] == 120000)
fp = np.fromfile(root / "paris-120000.f32", "<f4")
assert fp.size == 50304
bits = fp.view("<u4")
bf = ((bits + 32767 + ((bits >> 16) & 1)) & 0xffff0000).view("<f4")
z = fp.astype(float)


def descent(row):
    p = np.exp(row - row.max())
    p /= p.sum()
    p[target] -= 1
    return -p


original = descent(z)
u = original / np.linalg.norm(original)
v = descent(bf.astype(float))
v -= u * (v @ u)
v /= np.linalg.norm(v)
# Both single-sided controls lie in the same plane as the full comparison.
for name, control in [('all', bf), ('target_only', np.where(np.arange(z.size) == target, bf, z)),
                      ('non_target_only', np.where(np.arange(z.size) == target, z, bf))]:
    d = descent(control.astype(float))
    a, b = d @ u, d @ v
    assert np.linalg.norm(d - a*u - b*v) < 1e-12
    ref = check['casts'][name]
    assert abs(np.degrees(np.arctan2(b, a)) - ref['angle_deg']) < 1e-8
    assert abs(np.hypot(a, b) / np.linalg.norm(original) - ref['norm_ratio']) < 1e-10

# SVG origin (32,147), equal axis scales (80 units per logit).
# Solve each contour for x at fixed y. The target logit always gains on
# all other logits as x increases, so the solution is unique.
ys = np.linspace(-72, 236, 45)
x = np.arange(-180, 641, 1)
total = np.zeros((ys.size, x.size))
for start in range(0, z.size, 1024):
    i = slice(start, start + 1024)
    ex = np.exp(np.outer(u[i]-u[target], (x-32)/80) + (z[i]-z[target])[:,None])
    ey = np.exp(np.outer((147-ys)/80, v[i]-v[target]))
    total += ey @ ex
loss = np.log(total)
assert (np.diff(loss, axis=1)<0).all()
levels = [2, 1.5, 1, .7, .45, .28, .16, .09, .05, .025, .012, .006, .003]
parts = ['<svg xmlns="http://www.w3.org/2000/svg" viewBox="-60 -72 580 308">',
         '<title>Cross-entropy in the plane of the two logit gradients (nats)</title>',
         '<rect x="-60" y="-72" width="580" height="308" fill="#f9fbfe"/>']
labels = []
for level in levels:
    xs = [np.interp(level, row[::-1], x[::-1]) for row in loss]
    path = 'M'+' '.join(f'{a:.2f},{b:.1f}' for a,b in zip(xs,ys))
    parts.append(f'<path d="{path} H-60 V-72 Z" fill="#29549b" fill-opacity=".019"/>')
    parts.append(f'<path d="{path}" fill="none" stroke="#94a9c6" stroke-opacity=".66"/>')
    if level in (1.5,.7,.28,.09,.025,.006):
        labels.append(f'<text x="{xs[2]+5:.1f}" y="-54">{level}</text>')
parts += ['<g fill="#455c79" font-family="system-ui,sans-serif" font-size="13">',*labels,'</g></svg>']
(root / "paris-landscape.svg").write_text('\n'.join(parts)+'\n')

# The interactive mesh samples exactly the same coordinates as the SVG.
mesh = loss[:, (x >= -60) & (x <= 520) & ((x + 60) % 10 == 0)]
assert mesh.shape == (45, 59)
(root / "paris-surface.json").write_text(json.dumps(mesh.round(8).tolist(), separators=(',', ':'))+'\n')
