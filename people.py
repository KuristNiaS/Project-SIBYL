"""Local person profiles. No photos, video paths or frame logs are stored."""
from contextlib import closing
from pathlib import Path
import sqlite3
import threading
import time

import cv2
import numpy as np

MODELS = Path(__file__).resolve().parent / "models"
SIZE = 192
FRAME_BYTES = SIZE * SIZE * 4
MATCH = 0.52
MARGIN = 0.10
UNCERTAIN = 0.34
PROFILE = """
SELECT id, name, tag, first_seen, last_seen,
       (SELECT count(*) FROM visits WHERE person_id=people.id) AS visits
FROM people
"""


class Extractor:
    """Use one CPU thread. Called serially, never per video frame."""
    def __init__(self):
        cv2.setNumThreads(1)
        self.detector = cv2.FaceDetectorYN.create(
            str(MODELS / "face_detection_yunet_2023mar.onnx"), "", (SIZE, SIZE), 0.84)
        self.encoder = cv2.FaceRecognizerSF.create(
            str(MODELS / "face_recognition_sface_2021dec_int8.onnx"), "")

    def extract(self, rgba):
        frame = np.frombuffer(rgba, np.uint8).reshape(SIZE, SIZE, 4)
        image = cv2.cvtColor(frame, cv2.COLOR_RGBA2BGR)
        _, faces = self.detector.detect(image)
        if faces is None or len(faces) != 1:
            return None
        face = faces[0]
        x, y, w, h, ex, ey, fx, fy, nx = face[:9]
        # Reject off-centre, partial, turned and poorly localized faces.
        if (face[-1] < .89 or w < 48 or h < 54 or abs(x+w/2-96) > 34
                or abs(y+h/2-96) > 36 or fx-ex < .36*w or abs(fy-ey) > .35*(fx-ex)
                or abs(nx-(ex+fx)/2) > .38*(fx-ex)):
            return None
        aligned = self.encoder.alignCrop(image, face)
        vector = self.encoder.feature(aligned).flatten()
        norm = np.linalg.norm(vector)
        if not np.isfinite(norm) or norm < 1e-6:
            return None
        return (vector/norm).astype('<f4')


class People:
    def __init__(self, path):
        self.path = Path(path)
        self.path.parent.mkdir(parents=True, exist_ok=True)
        self.lock = threading.Lock()
        self.extractor = None
        self.pending = {}
        with closing(self.connect()) as db:
            db.executescript("""
                CREATE TABLE IF NOT EXISTS people (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    name TEXT NOT NULL DEFAULT '',
                    tag TEXT NOT NULL DEFAULT '',
                    first_seen INTEGER NOT NULL,
                    last_seen INTEGER NOT NULL,
                    feature BLOB NOT NULL CHECK(length(feature)=512)
                );
                CREATE TABLE IF NOT EXISTS visits (
                    person_id INTEGER REFERENCES people(id) ON DELETE CASCADE,
                    source TEXT NOT NULL,
                    PRIMARY KEY(person_id,source)
                ) WITHOUT ROWID;
            """)
            if 'tag' not in {r['name'] for r in db.execute('PRAGMA table_info(people)')}:
                db.execute("ALTER TABLE people ADD COLUMN tag TEXT NOT NULL DEFAULT ''")

    def connect(self):
        db = sqlite3.connect(self.path)
        db.row_factory = sqlite3.Row
        db.execute("PRAGMA foreign_keys=ON")
        db.execute("PRAGMA secure_delete=ON")
        return db

    def manage(self, payload):
        op = payload.get('op')
        with self.lock, closing(self.connect()) as db, db:
            if op in ('delete', 'rename'):
                key = payload.get('id')
                if type(key) is not int or not 0 < key < 2**63:
                    raise ValueError("Invalid profile ID.")
                if op == 'delete':
                    cursor = db.execute("DELETE FROM people WHERE id=?", (key,))
                    self.pending.clear()
                else:
                    name = payload.get('name')
                    if not isinstance(name, str) or len(name.strip()) > 24 or not name.isprintable():
                        raise ValueError("Use up to 24 printable characters.")
                    tag = payload.get('tag')
                    if 'tag' in payload and (not isinstance(tag, str) or len(tag) > 32 or not tag.isprintable()):
                        raise ValueError("Use up to 32 printable characters for a tag.")
                    cursor = db.execute("UPDATE people SET name=?, tag=COALESCE(?,tag) WHERE id=?",
                                        (name.strip(), tag.strip() if tag is not None else None, key))
                if not cursor.rowcount:
                    raise ValueError("Profile no longer exists. Refresh the list.")
            elif op != 'list':
                raise ValueError("Unsupported action.")
            return {'people': [dict(r) for r in db.execute(PROFILE + " ORDER BY last_seen DESC, id")]}

    def scan(self, rgba, source, track, mode):
        with self.lock:
            if self.extractor is None:
                self.extractor = Extractor()
            vector = self.extractor.extract(rgba)
            if vector is None:
                self.pending.pop((source, track), None)
                return {'state':'quality'}
            with closing(self.connect()) as db, db:
                db.execute("BEGIN IMMEDIATE")
                return self._resolve(db, vector, source, track, mode)

    def _resolve(self, db, vector, source, track, mode):
        now = int(time.time())
        tick = time.monotonic()
        # Keep only a short, bounded set of second-look candidates in RAM.
        self.pending = {k:v for k,v in self.pending.items() if tick-v[0] < 5}
        previous = self.pending.pop((source, track), None)
        ranked = sorted(((float(vector @ np.frombuffer(row['feature'], '<f4')), row['id'])
                         for row in db.execute("SELECT id,feature FROM people")), reverse=True)
        best, key = ranked[0] if ranked else (-1, None)
        if best >= MATCH:
            if len(ranked) > 1 and best - ranked[1][0] < MARGIN:
                return {'state':'uncertain'}
            # Keep the original reference fixed. A false match must not train the profile.
            db.execute("UPDATE people SET last_seen=? WHERE id=? AND last_seen<=?",
                       (now, key, now-10))
            state = 'matched'
        elif best >= UNCERTAIN:
            return {'state':'uncertain'}
        elif mode == 'match':
            return {'state':'unknown'}
        else:
            if mode == 'auto':
                if previous is None or float(previous[1] @ vector) < .65:
                    if len(self.pending) >= 64:
                        self.pending.pop(next(iter(self.pending)))
                    self.pending[(source, track)] = (tick, vector)
                    return {'state':'pending'}
                vector = vector + previous[1]
                vector /= np.linalg.norm(vector)
            key = db.execute(
                "INSERT INTO people(first_seen,last_seen,feature) VALUES(?,?,?)",
                (now, now, vector.tobytes())).lastrowid
            state = 'created'
        visit = db.execute("INSERT OR IGNORE INTO visits VALUES(?,?)", (key, source))
        if visit.rowcount and state == 'matched':
            db.execute("UPDATE people SET last_seen=? WHERE id=?", (now, key))
        profile = db.execute(PROFILE + " WHERE id=?", (key,)).fetchone()
        return {'state':state, 'person':dict(profile)}
