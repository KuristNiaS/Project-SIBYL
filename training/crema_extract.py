"""Decode synchronized CREMA-D performances, using the same landmark model as the app."""
import base64
from concurrent.futures import ProcessPoolExecutor
import json
from pathlib import Path
import subprocess

import av
import mediapipe as mp
import numpy as np

from crema_download import RAW, VIDEO, selection

ROOT = Path(__file__).resolve().parents[1]
OUT = RAW / "crema-features"
MESH = json.loads(subprocess.check_output(
    ["node", "-e", "console.log(JSON.stringify(require('./web/features.js').mesh))"], cwd=ROOT))
detector = None


def extract(key):
    global detector
    dest = OUT / (key + ".json")
    if dest.exists():
        return True
    if not (VIDEO / (key + ".flv")).exists():
        return False
    if detector is None:
        opts = mp.tasks.vision.FaceLandmarkerOptions(
            base_options=mp.tasks.BaseOptions(model_asset_path=str(ROOT/"web/models/face_landmarker.task")),
            num_faces=1)
        detector = mp.tasks.vision.FaceLandmarker.create_from_options(opts)
    faces, chunks = [], []
    with av.open(str(VIDEO / (key + ".flv"))) as src:
        converter = av.AudioResampler(format="s16", layout="mono", rate=48000)
        start = None
        next_time = 0.
        for frame in src.decode(video=0, audio=0):
            if isinstance(frame, av.AudioFrame):
                if start is None:
                    start = frame.time or 0.
                chunks.extend(f.to_ndarray().ravel() for f in converter.resample(frame))
                continue
            t = frame.time or 0.
            if t + .002 < next_time:
                continue
            next_time += .125
            image = mp.Image(image_format=mp.ImageFormat.SRGB, data=frame.to_ndarray(format="rgb24"))
            result = detector.detect(image).face_landmarks
            if result:
                points = [[result[0][i].x * frame.width, result[0][i].y * frame.height] for i in MESH]
                faces.append((t, points))
        chunks.extend(f.to_ndarray().ravel() for f in converter.resample(None))
    if not chunks:
        return False
    pcm = np.concatenate(chunks).astype("<i2").tobytes()
    return dict(face=[[t-start, p] for t,p in faces], rate=48000, pcm=base64.b64encode(pcm).decode())


def main():
    OUT.mkdir(exist_ok=True)
    keys = selection()
    with subprocess.Popen(["node", "training/extract.cjs", "--sequences"], cwd=ROOT,
                          stdin=subprocess.PIPE, stdout=subprocess.PIPE, text=True) as node,\
            ProcessPoolExecutor(max_workers=2) as pool:
        node.stdout.readline()
        for n, (key, trial) in enumerate(zip(keys, pool.map(extract, keys, chunksize=2)), 1):
            if trial is False:
                print("missing", key, flush=True)
                continue
            if trial is not True:
                node.stdin.write(json.dumps(trial) + "\n")
                node.stdin.flush()
                values = json.loads(node.stdout.readline())
                (OUT / (key + ".json")).write_text(json.dumps(values, separators=(",", ":")))
            if n % 100 == 0 or n in (1, 10, len(keys)):
                print(n, "processed", flush=True)
        node.stdin.close()


if __name__ == "__main__":
    main()
