# One look at the machine for tools/perf3400/device.ts: CPU seconds per thread of the rig's Chromium and the desktop's
# compositor, the GPU's clock, temperatures, memory.
import glob, json, os, time

HZ = os.sysconf("SC_CLK_TCK")
threads, rss = {}, 0
for d in glob.glob("/proc/[0-9]*"):
    try:
        cmd = open(d + "/cmdline").read().replace("\0", " ")
        comm = open(d + "/comm").read().strip()
    except OSError:
        continue
    if ".rbperf/profile" in cmd or "--type=" in cmd and "chromium" in cmd:
        kind = cmd.split("--type=")[1].split()[0] if "--type=" in cmd else "browser"
        if kind == "utility":
            kind = cmd.split("utility-sub-type=")[-1].split()[0].split(".")[0]
        try:
            rss += int(open(d + "/statm").read().split()[1]) * 4096
        except OSError:
            pass
    elif comm in ("gnome-shell", "Xwayland", "pulseaudio", "pipewire"):
        kind = comm
    else:
        continue
    for t in glob.glob(d + "/task/*"):
        try:
            s = open(t + "/stat").read()
        except OSError:
            continue
        name, rest = s[s.index("(") + 1 : s.rindex(")")], s[s.rindex(")") + 2 :].split()
        k = f"{kind}/{name}#{os.path.basename(t)}"
        threads[k] = (int(rest[11]) + int(rest[12])) / HZ


def num(pattern, scale=1):
    for f in glob.glob(pattern):
        try:
            return float(open(f).read()) / scale
        except (OSError, ValueError):
            pass
    return 0


def hwmon(name, what, scale):
    for f in glob.glob("/sys/class/hwmon/*/name"):
        if open(f).read().strip() == name:
            return num(os.path.dirname(f) + "/" + what, scale)
    return 0


print(
    json.dumps(
        {
            "at": time.time(),
            "threads": threads,
            "sclk": hwmon("amdgpu", "freq1_input", 1e6),
            "temp": {"gpu": hwmon("amdgpu", "temp1_input", 1000), "cpu": hwmon("k10temp", "temp1_input", 1000)},
            "rss": rss,
        }
    )
)
