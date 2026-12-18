"""Download just the paired RAVDESS archives to the project drive."""
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
import hashlib
import subprocess
import sys
import time

DATA = Path(__file__).resolve().parent / "raw"
RATINGS = DATA / "ratings.xlsx"
RATINGS_HASH = "15cf6f28117594918a64a728218d9da9cfdb41755f49648a8ca7644c99dfb8e9"
SOURCE = {
    "face": ("3255102", "FacialTracking_Actors_01-24.zip", 417163019, "5753bbc64a9a790f8a8d3e03cba526ee"),
    "speech": ("1188976", "Audio_Speech_Actors_01-24.zip", 208468073, "bc696df654c87fed845eb13823edef8a"),
    "song": ("1188976", "Audio_Song_Actors_01-24.zip", 225505317, "5411230427d67a21e18aa4d466e6d1b9"),
}


def valid(name):
    path = DATA / (name + ".zip")
    if not path.exists() or path.stat().st_size != SOURCE[name][2]:
        return False
    digest = hashlib.md5()
    with path.open("rb") as src:
        for block in iter(lambda: src.read(1024 * 1024), b""):
            digest.update(block)
    return digest.hexdigest() == SOURCE[name][3]


def fetch(job):
    name, start, end = job
    record, filename, _, _ = SOURCE[name]
    url = f"https://zenodo.org/records/{record}/files/{filename}?download=1"
    path = DATA / f"{name}-{start}.part"
    size = end - start + 1
    for retry in range(5):
        if path.exists() and path.stat().st_size == size:
            return path
        result = subprocess.run(["curl", "-fsSL", "--max-time", "100", "--speed-time", "24",
                                 "--speed-limit", "4096", "--max-filesize", str(size),
                                 "-r", f"{start}-{end}", "-o", str(path), url])
        if result.returncode == 0 and path.stat().st_size == size:
            print(name, start, "OK", flush=True)
            return path
        time.sleep(2 ** retry)
    raise RuntimeError(job)


if __name__ == "__main__":
    DATA.mkdir(parents=True, exist_ok=True)
    if not RATINGS.exists():
        subprocess.run(["curl", "-fsSL", "--retry", "2", "-o", str(RATINGS),
            "https://journals.plos.org/plosone/article/file?type=supplementary&id=10.1371/journal.pone.0196391.s004"], check=True)
    if hashlib.sha256(RATINGS.read_bytes()).hexdigest() != RATINGS_HASH:
        raise ValueError("Check ratings.xlsx")
    chunk = 8 * 1024 * 1024
    with ThreadPoolExecutor(max_workers=4) as pool:
        jobs = {}
        for name, (_, _, size, _) in SOURCE.items():
            if name == "song" and "--song" not in sys.argv:
                continue
            if valid(name):
                continue
            dest = DATA / (name + ".zip")
            start = dest.stat().st_size if dest.exists() else 0
            if start >= size:
                raise ValueError(f"Invalid existing archive: {dest}")
            jobs[name] = [pool.submit(fetch, (name, i, min(i + chunk, size) - 1))
                          for i in range(start, size, chunk)]
        for name, tasks in jobs.items():
            with (DATA / (name + ".zip")).open("ab") as out:
                for future in tasks:
                    part = future.result()
                    out.write(part.read_bytes())
                    out.flush()
                    part.unlink()
            if not valid(name):
                raise ValueError(f"Checksum mismatch: {name}")
            print(name, "verified", flush=True)
