"""Generates golden data. compute_layer_transforms is copied from
reference/stl_slice_shifter_v3.4.py (lines 853-889), self.* replaced by args."""
import json, os
import numpy as np

def compute_layer_transforms(rules, carry, num_layers):
    offsets = np.zeros((num_layers, 2), dtype=np.float64)
    angles = np.zeros(num_layers, dtype=np.float64)
    for r in rules:
        s = min(r['start'], r['end']); e = max(r['start'], r['end'])
        dx, dy = r['dx'], r['dy']
        cx, cy = r['spiral_cx'], r['spiral_cy']
        path_dth = r['spiral_dth']
        keep_ori, mesh_dth = r['keep_ori'], r['mesh_dth']
        for idx in range(num_layers):
            layer_num = idx + 1
            if s <= layer_num <= e:
                steps = layer_num - s + 1
            elif carry and layer_num > e:
                steps = e - s + 1
            else:
                continue
            ox = steps * dx
            oy = steps * dy
            theta = np.radians(steps * path_dth)
            ox += cx - cx * np.cos(theta) + cy * np.sin(theta)
            oy += cy - cx * np.sin(theta) - cy * np.cos(theta)
            offsets[idx, 0] += ox
            offsets[idx, 1] += oy
            if not keep_ori:
                angles[idx] += steps * path_dth
            angles[idx] += steps * mesh_dth
    return offsets, angles

def R(start, end, dx=0, dy=0, cx=0, cy=0, dth=0, keep=True, mesh=0):
    return dict(start=start, end=end, dx=dx, dy=dy, spiral_cx=cx, spiral_cy=cy,
                spiral_dth=dth, keep_ori=keep, mesh_dth=mesh)

CASES = [
  ("empty", [], True, 10),
  ("linear_only", [R(1,10,dx=5,dy=-3)], True, 10),
  ("default_spiral_keep", [R(1,10,cx=0,cy=20,dth=5)], True, 10),
  ("spiral_follow", [R(1,10,cx=0,cy=20,dth=5,keep=False)], True, 10),
  ("self_rotate", [R(1,10,mesh=2.5)], True, 10),
  ("carry_off", [R(2,6,dx=4,cx=10,cy=-5,dth=7,keep=False)], False, 12),
  ("carry_on", [R(2,6,dx=4,cx=10,cy=-5,dth=7,keep=False)], True, 12),
  ("start_gt_end", [R(8,3,dy=2,cx=5,cy=5,dth=-9,keep=False,mesh=1)], True, 10),
  ("negative_angles", [R(1,10,dx=-1,dy=-2,cx=-30,cy=40,dth=-180,keep=False,mesh=-180)], True, 10),
  ("overlap2", [R(1,5,dx=2,cx=0,cy=20,dth=5,keep=False), R(3,8,dy=3,cx=10,cy=0,dth=-4,keep=False,mesh=1)], True, 10),
  ("overlap3_nocarry", [R(1,5,dx=2,dth=3,cx=1,cy=2,keep=False), R(3,8,dy=3,cx=10,dth=-4,keep=False), R(5,5,mesh=10)], False, 10),
  ("overlap_mixed_keep", [R(1,10,cx=0,cy=20,dth=5,keep=True), R(4,9,cx=15,cy=0,dth=8,keep=False,mesh=0.5)], True, 10),
  ("beyond_n", [R(5,50,dx=1,cx=3,cy=3,dth=2,keep=False)], True, 10),
  ("big_n", [R(10,900,dx=0.1,dy=0.05,cx=0,cy=200,dth=0.5,keep=False,mesh=0.1)], True, 1000),
  ("single_layer", [R(1,1,dx=7,cx=0,cy=20,dth=30,keep=False)], True, 3),
  ("n2", [R(1,2,dx=1,dth=90,cx=10,cy=0,keep=False)], False, 2),
]
out = []
for name, rules, carry, n in CASES:
    o, a = compute_layer_transforms(rules, carry, n)
    out.append(dict(name=name, rules=rules, carry=carry, n=n,
                    offsets=o.tolist(), angles=a.tolist()))
path = os.path.join(os.path.dirname(__file__), "cases.json")
with open(path, "w") as f: json.dump(out, f)
print(len(out), "cases ->", path)
