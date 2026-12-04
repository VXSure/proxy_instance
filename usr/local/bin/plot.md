# VxSure Performance Log Plotter (`plot.sh`)

`plot.sh` analyzes VxSure's `performance.log` and renders an optimized, multi-panel PNG graph covering 17 critical performance indicators (concurrent connections, active requests, memory consumption, DNS metrics, thread utilization, system load, etc.).

---

## Synopsis

```bash
plot.sh [-p <logfile_path>] [-t <timestamp>] [-b <duration>] [-a <duration>] [-o <output_path>] [-h]
```

---

## Options

| Option | Argument | Description | Default | Supported Formats |
| :--- | :--- | :--- | :--- | :--- |
| **`-p`** | `<path>` | Path to VxSure `performance.log` | Auto-detected / `/var/log/vxsure/performance/performance.log` | Any valid path to a `performance.log` file |
| **`-t`** | `<timestamp>` | Anchor reference timestamp | `now` | `YYYYMMDDhhmmss`, `YYYYMMDDhh`, `"YYYY-MM-DD HH:MM:SS"` |
| **`-b`** | `<duration>` | Time window **before** `-t` | `1 hour` | `2h`, `2 hours`, `30m`, `1d`, or integer (hours) |
| **`-a`** | `<duration>` | Time window **after** `-t` | `1 hour` | Same units as `-b` (`h`, `m`, `d`) |
| **`-o`** | `<path>` | Output PNG image file path | `./performance.png` | Any writable `.png` path |
| **`-h`** | — | Display help message and exit | — | — |

---

## Time Window Behavior

- **When `-t` is `now` (default)**:  
  Log data only exists up to the present moment, so the window is automatically capped at current time:  
  `[now - b, now]`

- **When `-t` is historical**:  
  The time window spans both before and after the anchor timestamp:  
  `[t - b, t + a]`

---

## Examples

### 1. Default Quick Check (Last 1 hour up to current time)
```bash
plot.sh
```

### 2. View Last 2 Hours
```bash
plot.sh -b 2h
```

### 3. Incident Investigation Around a Timestamp
Plot 2 hours before and 1 hour after an incident that occurred at `2026-10-27 12:00:00`:
```bash
plot.sh -t 20261027120000 -b 2h -a 1h -o /tmp/incident_report.png
```

### 4. Custom Log File and Full Day Window
```bash
plot.sh -p /var/log/vxsure/performance/performance.log -b 24h -o /var/www/html/daily.png
```

### 5. Backward-Compatible Positional Syntax
```bash
# Last 1 hour
plot.sh 1 h

# Last 24 hours
plot.sh 24 h

# Fixed timestamp range [start] [end]
plot.sh 20261027100000 20261027120000
```
