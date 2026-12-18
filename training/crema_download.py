"""CREMA-D: all explicitly directed intensity triplets and two neutral controls per actor."""
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
import csv
import hashlib
import re
import time
import urllib.request

RAW = Path(__file__).resolve().parent / "raw"
VIDEO = RAW / "crema"
TABLE = RAW / "crema.csv"
HASH = "fb0e382700d32c0d9adc0c6815292215a36bcf912f2657048862c91e3bd2b317"
REPO = "CheyneyComputerScience/CREMA-D/master/"


def selection():
    if hashlib.sha256(TABLE.read_bytes()).hexdigest() != HASH:
        raise ValueError("Unexpected CREMA-D metadata checksum")
    with TABLE.open(encoding="utf8") as f:
        keys = [r["FileName"] for r in csv.DictReader(f)]
    # The upstream errata identify 1064_IEO_DIS_MD as a montage of many takes.
    chosen = [k for k in keys if k.endswith(("_LO", "_MD", "_HI", "_IEO_NEU_XX", "_DFA_NEU_XX"))
              and k != "1064_IEO_DIS_MD"]
    assert len(chosen) == len(set(chosen)) == 1546
    assert all(re.fullmatch(r"10[0-9]{2}_[A-Z]{3}_[A-Z]{3}_[A-Z]{2}", k) for k in chosen)
    return sorted(chosen, key=lambda k: hashlib.sha256(k.encode()).digest())


def fetch(key):
    path = VIDEO / (key + ".flv")
    if path.exists() and path.stat().st_size > 10000:
        return True
    for attempt in range(3):
        try:
            url = "https://media.githubusercontent.com/media/" + REPO + "VideoFlash/" + path.name
            with urllib.request.urlopen(url, timeout=25) as response:
                data = response.read(4_000_000)
                if not data.startswith(b"FLV") or not 10000 < len(data) < 4_000_000:
                    raise ValueError("invalid FLV")
            path.write_bytes(data)
            return True
        except Exception as exc:
            if attempt == 2:
                print(key, exc, flush=True)
                return False
            time.sleep(2**attempt)


if __name__ == "__main__":
    VIDEO.mkdir(parents=True, exist_ok=True)
    if not TABLE.exists():
        urllib.request.urlretrieve("https://raw.githubusercontent.com/" + REPO +
                                   "processedResults/summaryTable.csv", TABLE)
    keys = selection()
    done = 0
    with ThreadPoolExecutor(max_workers=6) as pool:
        for i, ok in enumerate(pool.map(fetch, keys), 1):
            done += ok
            if i % 100 == 0 or i == len(keys):
                print(done, "of", i, "downloaded", flush=True)
            if i == 12 and not done:
                raise RuntimeError("No connection")
    if done != len(keys):
        raise SystemExit("Some files unavailable. Run again to retry.")
