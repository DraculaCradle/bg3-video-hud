"""Produce the standalone Foundry module without fixture or host dependencies."""
import json
from pathlib import Path
from zipfile import ZIP_DEFLATED, ZipFile, ZipInfo


module = Path(__file__).resolve().parents[1]
manifest = json.loads((module / "module.json").read_text(encoding="utf-8"))
module_id, version = manifest["id"], manifest["version"]
files = [module / "module.json", module / "README.md"]
files += sorted((module / "scripts").glob("*.js"))
files += sorted((module / "styles").glob("*.css"))
output = module / "artifacts" / f"{module_id}-v{version}.zip"
output.parent.mkdir(exist_ok=True)

with ZipFile(output, "w", ZIP_DEFLATED, compresslevel=9) as archive:
    for path in files:
        entry = ZipInfo(f"{module_id}/{path.relative_to(module).as_posix()}")
        entry.external_attr = 0o100644 << 16
        archive.writestr(entry, path.read_bytes(), ZIP_DEFLATED, compresslevel=9)

with ZipFile(output) as archive:
    assert archive.testzip() is None
    for name in manifest["esmodules"] + manifest["styles"]:
        assert f"{module_id}/{name}" in archive.namelist(), name
print(f"{output.name}: {len(files)} files, {output.stat().st_size} bytes")
