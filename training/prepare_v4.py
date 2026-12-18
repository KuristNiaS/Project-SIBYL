"""Cache only time-varying descriptors and trial metadata on the data drive."""
import json
from train import DATA, extract


if __name__ == "__main__":
    for channel, name in [("02", "song"), ("01", "speech")]:
        rows = extract(channel=channel, sequences=True, with_keys=True)
        (DATA / f"{name}-v4.json").write_text(json.dumps(dict(rows), separators=(",", ":")))
        print(name, sum(bool(r[2] and r[3]) for _, r in rows), "usable", flush=True)
