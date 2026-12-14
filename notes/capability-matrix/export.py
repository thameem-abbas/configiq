"""Export report tables and a compact probe index; validate local evidence links."""
import csv
import hashlib
import json
import pathlib
import re

root = pathlib.Path(__file__).parent
text = (root / "README.md").read_text()
selected = {
    "## 3.": "prediction-matrix.csv",
    "## 4.": "moe-matrix.csv",
    "## 5.": "search-matrix.csv",
    "## 6.": "native-vs-configiq-matrix.csv",
    "## 8.": "ui-vs-api-matrix.csv",
    "## 11.": "final-prediction-fabric-matrix.csv",
    "## 12.": "final-recommendation-fabric-matrix.csv",
}
for heading, filename in selected.items():
    section = text.split(heading, 1)[1].split("\n## ", 1)[0]
    table = re.search(r"(?m)^\|.*(?:\n\|.*)+", section).group(0)
    rows = [[cell.strip() for cell in line.strip("|").split("|")] for line in table.splitlines()]
    with (root / filename).open("w") as stream:
        writer = csv.writer(stream)
        writer.writerow(rows[0])
        writer.writerows(rows[2:])

probes = []
for path in sorted((root / "evidence").glob("*.json")):
    data = json.loads(path.read_text())
    if isinstance(data, dict) and "path" in data and "name" in data:
        probes.append({
            "name": data["name"], "kind": "API", "status": data.get("status"),
            "path": data["path"], "detail": data.get("body", {}).get("detail"),
            "evidence": str(path.relative_to(root)),
        })
for path in sorted((root / "evidence").glob("*.jsonl")):
    for line in path.read_text().splitlines():
        data = json.loads(line)
        probes.append({
            "name": data["name"], "kind": "native", "status": data.get("returncode"),
            "detail": data.get("stderr") if data.get("returncode") else None,
            "evidence": str(path.relative_to(root)),
        })
(root / "probe-index.json").write_text(json.dumps(probes, indent=2) + "\n")
manifest = {
    str(path.relative_to(root)): hashlib.sha256(path.read_bytes()).hexdigest()
    for path in sorted((root / "evidence").iterdir()) if path.is_file()
}
(root / "evidence-sha256.json").write_text(json.dumps(manifest, indent=2) + "\n")
missing = []
for link in re.findall(r"\]\(([^)]+)\)", text):
    if not link.startswith(("http:", "https:", "#")) and not (root / link).exists():
        missing.append(link)
assert not missing, missing
print(f"Exported {len(selected)} CSV matrices; indexed {len(probes)} probes/catalog calls; "
      f"hashed {len(manifest)} evidence files; local links valid.")
