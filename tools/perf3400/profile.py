# V8's profile of the rig (tools/perf3400.ts --modes=profile, a readable build) as a list: own time a frame by function,
# and with a name as the second argument, who calls it.
#   python3 tools/perf3400/profile.py runs/perf3400/<label>-<arena>-0.cpuprofile [frames] [function]
import collections, json, sys

p = json.load(open(sys.argv[1]))
frames = int(sys.argv[2]) if len(sys.argv) > 2 else 1500
nodes = {n["id"]: n for n in p["nodes"]}
up = {c: n["id"] for n in p["nodes"] for c in n.get("children", [])}
own = collections.Counter()
for s, d in zip(p["samples"], p["timeDeltas"]):
    own[s] += d / 1000


def name(i):
    f = nodes[i]["callFrame"]
    return f"{f['functionName'] or '(anonymous)'} {f['url'].split('/')[-1].split('?')[0][:18]}:{f['lineNumber'] + 1}"


self_, total, callers = collections.Counter(), collections.Counter(), collections.Counter()
want = sys.argv[3] if len(sys.argv) > 3 else None
for i, ms in own.items():
    self_[name(i)] += ms
    seen, j = set(), i
    while j is not None:
        n = name(j)
        if n not in seen:
            seen.add(n)
            total[n] += ms
            if want and n.split(" ")[0] == want and j in up:
                callers[name(up[j])] += ms
        j = up.get(j)
if want:
    for n, ms in callers.most_common(15):
        print(f"{ms / frames:7.3f}  {n}")
else:
    print("    own    with what it calls (ms a frame)")
    for n, ms in self_.most_common(60):
        print(f"{ms / frames:7.3f} {total[n] / frames:7.3f}  {n}")
