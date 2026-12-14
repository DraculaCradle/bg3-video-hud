"""Package the module for the Foundry installer and for manual extraction."""
import json
from pathlib import Path
from urllib.parse import urlsplit
from zipfile import ZIP_DEFLATED, ZipFile, ZipInfo


module = Path(__file__).resolve().parents[1]
manifest_path = module / "module.json"
manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
module_id, version = manifest["id"], manifest["version"]
files = [manifest_path, module / "README.md"]
files += sorted((module / "scripts").glob("*.js"))
files += sorted((module / "styles").glob("*.css"))
files += sorted((module / "fonts").glob("*"))
files += sorted((module / "icons").glob("*"))
output = module / "artifacts"
output.mkdir(exist_ok=True)


def package(path, prefix=""):
    with ZipFile(path, "w", ZIP_DEFLATED, compresslevel=9) as archive:
        for source in files:
            entry = ZipInfo(prefix + source.relative_to(module).as_posix())
            entry.external_attr = 0o100644 << 16
            archive.writestr(entry, source.read_bytes(), ZIP_DEFLATED, compresslevel=9)

    with ZipFile(path) as archive:
        assert archive.testzip() is None
        assert archive.read(prefix + "module.json") == manifest_path.read_bytes()
        for name in manifest["esmodules"] + manifest["styles"]:
            assert prefix + name in archive.namelist(), name
    print(f"{path.name}: {len(files)} files, {path.stat().st_size} bytes")


installer = output / f"{module_id}-foundry-v{version}.zip"
download_url = urlsplit(manifest["download"])
assert download_url.scheme == "https" and Path(download_url.path).name == installer.name
package(installer)
package(output / f"{module_id}-v{version}.zip", prefix=f"{module_id}/")
