"""Fit actor-disjoint performance-intensity baselines. No identity features."""
import base64
import io
import json
from pathlib import Path
import subprocess
import wave
import xml.etree.ElementTree as ET
import hashlib
from zipfile import ZipFile

import numpy as np
from download import DATA, valid, RATINGS, RATINGS_HASH

HERE = Path(__file__).resolve().parent
OUTPUT = HERE.parent / "web" / "acting-model.js"
REGULARIZATION = 30.0


def ratings(channel="01"):
    if hashlib.sha256(RATINGS.read_bytes()).hexdigest() != RATINGS_HASH:
        raise ValueError("Ratings checksum mismatch")
    with ZipFile(RATINGS) as sheet:
        strings = ["".join(x.itertext()) for x in ET.fromstring(sheet.read("xl/sharedStrings.xml"))]
        rows = ET.fromstring(sheet.read(f"xl/worksheets/sheet{int(channel)}.xml")).findall(".//{*}row")
        assert strings[int(rows[1][11].findtext("{*}v"))] == "Intensity(M)"
        labels = {}
        for row in rows[2:]:
            if not len(row) or row[0].get("t") != "s":
                continue
            key = strings[int(row[0].findtext("{*}v"))]
            if key.startswith(f"01-{channel}-"):
                labels[Path(key).stem] = float(row[11].findtext("{*}v"))
        assert len(labels) == {"01": 1440, "02": 1012}[channel]
        return labels


def read_points(raw, indices):
    lines = raw.decode().splitlines()
    header = lines[0].split(",")
    keys = [(header.index(f"x_{i}"), header.index(f"y_{i}")) for i in indices]
    faces = []
    # About 7.5 Hz, close to the 8 Hz preview. Node keeps the last 3.2 s.
    for line in lines[1::4]:
        fields = line.split(",")
        t = float(fields[1])
        if float(fields[2]) < 0.85:
            continue
        points = [[float(fields[x]), float(fields[y])] for x, y in keys]
        faces.append([t, points])
    return faces


def extract(*, sequences=False, with_keys=False, channel="01"):
    name = {"01": "speech", "02": "song"}[channel]
    if not (valid("face") and valid(name)):
        raise RuntimeError("Run python training/download.py first")
    dataset = []
    labels = ratings(channel)
    command = ["node", str(HERE / "extract.cjs")]
    if sequences:
        command.append("--sequences")
    with ZipFile(DATA / "face.zip") as tracks, ZipFile(DATA / (name + ".zip")) as audio, \
            subprocess.Popen(command, stdin=subprocess.PIPE,
                             stdout=subprocess.PIPE, text=True) as node:
        indices = json.loads(node.stdout.readline())
        files = {Path(k).stem: k for k in tracks.namelist() if k.endswith(".csv")}
        for key in sorted(audio.namelist()):
            if not key.endswith(".wav") or Path(key).name.startswith("."):
                continue
            code = Path(key).stem.split("-")
            if code[1] != channel:
                continue
            actor = int(code[-1])
            paired = "-".join(["01", *code[1:]])
            label = labels[paired]
            with wave.open(io.BytesIO(audio.read(key))) as f:
                assert f.getsampwidth() == 2 and f.getnchannels() in (1, 2)
                rate = f.getframerate()
                pcm = f.readframes(f.getnframes())
                if f.getnchannels() == 2:
                    pcm = np.frombuffer(pcm, "<i2").reshape(-1, 2).mean(1).astype("<i2").tobytes()
            points = read_points(tracks.read(files[paired]), indices)
            trial = {"rate": rate, "face": points, "pcm": base64.b64encode(pcm).decode()}
            node.stdin.write(json.dumps(trial) + "\n")
            node.stdin.flush()
            values = json.loads(node.stdout.readline())
            row = [actor, label, *values]
            dataset.append((paired, row) if with_keys else row)
            if len(dataset) % 240 == 0:
                print(len(dataset), "paired trials", flush=True)
        node.stdin.close()
    assert len(dataset) == len(labels)
    return dataset


def fit(x, y):
    x = np.sqrt(x)
    center, scale = x.mean(0), np.maximum(x.std(0), 1e-8)
    z = np.clip((x-center)/scale, -3, 3)
    penalty = np.eye(z.shape[1]) * REGULARIZATION
    beta = np.linalg.solve(z.T @ z + penalty, z.T @ (y-y.mean()))
    return {"center": center.tolist(), "scale": scale.tolist(),
            "bias": float(y.mean() - z.mean(0) @ beta), "weights": beta.tolist()}


def predict(model, x):
    z = np.clip((np.sqrt(x)-model["center"])/model["scale"], -3, 3)
    return np.clip(z @ model["weights"] + model["bias"], 1, 5)


def evaluate(x, y, groups):
    estimates = np.empty_like(y, dtype=float)
    baseline = np.empty_like(y, dtype=float)
    folds = []
    for fold in range(6):
        test = (groups-1)//4 == fold
        model = fit(x[~test], y[~test])
        estimates[test] = predict(model, x[test])
        baseline[test] = y[~test].mean()
        folds.append(float(np.mean(np.abs(estimates[test] - y[test]))))
    return dict(trials=len(y), actors=len(set(groups)),
                baselineMAE=float(np.mean(np.abs(baseline-y))),
                mae=float(np.mean(np.abs(estimates-y))),
                r=float(np.corrcoef(estimates,y)[0,1]),
                rmse=float(np.sqrt(np.mean((estimates-y)**2))), foldMAE=folds)


def main():
    dataset = extract()
    paired = [row for row in dataset if row[2] and row[3]]
    models, report = {}, {"pairs": len(dataset), "usableFace": sum(bool(r[2]) for r in dataset),
                          "usableVoice": sum(bool(r[3]) for r in dataset)}
    for name, columns in [("face", [2]), ("voice", [3]), ("both", [2, 3])]:
        def arrays(rows):
            return (np.array([sum([r[i] for i in columns], []) for r in rows]),
                    np.array([r[1] for r in rows]), np.array([r[0] for r in rows]))
        # Identical evaluation subset for all three variants.
        report[name] = evaluate(*arrays(paired))
        x, y, _ = arrays([r for r in dataset if all(r[i] for i in columns)])
        models[name] = fit(x, y)
    print(json.dumps(report, indent=2))
    (HERE / "metrics.json").write_text(json.dumps(report, indent=2) + "\n")
    js = "// RAVDESS acted speech intensity. See training/ for method, credits and license.\n"
    js += "const actingModel=" + json.dumps(models, indent=2) + ";\n"
    js += "if(typeof module!=='undefined')module.exports=actingModel;\n"
    OUTPUT.write_text(js)


if __name__ == "__main__":
    main()
