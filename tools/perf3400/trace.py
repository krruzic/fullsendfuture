# A trace of the rig (tools/perf3400.ts --modes=trace) in a table: per thread how long it was at work and what in, per
# frame; collections; the longest tasks.
#   python3 tools/perf3400/trace.py runs/perf3400/<label>-<arena>-0.trace.json
import collections, json, sys

ev = json.load(open(sys.argv[1]))["traceEvents"]
proc, names = {}, {}
for e in ev:
    if e.get("ph") == "M":
        if e["name"] == "process_name":
            proc[e["pid"]] = e["args"]["name"]
        if e["name"] == "thread_name":
            names[(e["pid"], e["tid"])] = e["args"]["name"]
by = collections.defaultdict(list)
for e in ev:
    if e.get("ph") == "X":
        by[(e["pid"], e["tid"])].append(e)
raf = [e for e in ev if e.get("name") == "FireAnimationFrame" and e.get("ph") == "X"]
t0, t1 = min(e["ts"] for e in raf), max(e["ts"] for e in raf)
frames = len(raf) - 1
print(f"{frames} frames, {(t1 - t0) / 1000 / frames:.2f} ms each")
rows = []
for k, list_ in by.items():
    list_ = sorted((e for e in list_ if t0 <= e["ts"] < t1), key=lambda e: (e["ts"], -e.get("dur", 0)))
    top = cpu = end = 0
    self_ = collections.Counter()
    stack = []
    for e in list_:
        d = e.get("dur", 0)
        while stack and stack[-1][1] <= e["ts"]:
            stack.pop()
        if stack:
            self_[stack[-1][0]] -= d
        else:
            top += d
            cpu += e.get("tdur", 0)
        self_[e["name"]] += d
        stack.append((e["name"], e["ts"] + d))
    if top / 1000 / frames > 0.05:
        rows.append((top, cpu, k, self_))
for top, cpu, k, self_ in sorted(rows, key=lambda r: -r[0])[:14]:
    print(f"\n{proc.get(k[0], '?')} / {names.get(k, '?')}: {top / 1000 / frames:.2f} ms a frame at work, {cpu / 1000 / frames:.2f} of CPU")
    for n, d in self_.most_common(12):
        if d / 1000 / frames > 0.03:
            print(f"   {d / 1000 / frames:6.2f}  {n}")
print("\ncollections:")
gc = collections.defaultdict(list)
for e in ev:
    if e.get("ph") == "X" and t0 <= e["ts"] < t1 and e["name"] in ("MinorGC", "MajorGC", "V8.GCScavenger", "V8.GCFinalizeMC", "V8.GCIncrementalMarking"):
        gc[e["name"]].append(e.get("dur", 0) / 1000)
for n, d in gc.items():
    print(f"   {n}: {len(d)} in {(t1 - t0) / 1e6:.1f} s, {sum(d) / len(d):.2f} ms each, worst {max(d):.2f}")
