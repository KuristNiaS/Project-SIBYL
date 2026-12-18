"""Fixed six-fold comparison. Save cross-fit and full-fit weights separately."""
import hashlib
import json
import platform
import time
from models import HERE, Trial, base, np

SEEDS = tuple(range(2026,2031))
CACHE = base.RAW/"abc"
NAMES = "ABC"


def digest(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def load_data():
    windows, arrays, y, actors, folds, kind, triples, keys = base.dataset()
    assert len(keys)==len(set(keys))==3929
    assert np.array_equal(np.unique(actors, return_counts=False).shape, (115,))
    assert [int((kind==k).sum()) for k in ("speech","song","ordered","control")] == [1437,1012,1302,178]
    assert np.array_equal(np.isfinite(y),np.isin(kind,["speech","song"]))
    assert np.array_equal(np.sort(triples.ravel()),np.flatnonzero(kind=="ordered"))
    assert (actors[triples]==actors[triples[:,:1]]).all()
    assert all([keys[i][-2:] for i in row]==["LO","MD","HI"] for row in triples)
    assert all(len(set(folds[actors==i]))==1 for i in np.unique(actors))
    assert set(folds)==set(range(6))
    assert np.all((1<=y[np.isfinite(y)]) & (y[np.isfinite(y)]<=5))
    return windows, arrays, y, actors, folds, kind, triples, keys


def fit_one(name,seed,k,data):
    _,arrays,y,actors,folds,kind,triples,_ = data
    test = folds==k
    train = ~test & (kind!="control")
    assert set(actors[test]).isdisjoint(actors[train])
    t = time.perf_counter()
    m = Trial(name,seed)
    p,stats = m.fit(arrays,y,train,triples)
    if k==-1:
        candidate = dict(version=4, **base.v3.export(p,stats))
        if name=="A":
            prod = (base.v3.ROOT/"web/acting-v4.js").read_text(encoding="utf8")
            assert json.loads(prod.split("const actingV4=")[1].split(";")[0]) == candidate
        else:
            candidate["variant"] = name
        (CACHE/f"full-{name}.json").write_text(json.dumps(candidate,separators=(",",":"),allow_nan=False))
        test = np.ones_like(train)
    pred = m.predict(p,stats,[a[test] for a in arrays])
    fold = "full" if k==-1 else f"{seed}-{k}"
    path = CACHE/f"{name}-{fold}.npz"
    np.savez(path,pred=pred,idx=np.flatnonzero(test),train=np.flatnonzero(train),
             **{f"p{i}":v for i,v in enumerate(p)},
             **{f"s{i}":np.stack(s) for i,s in enumerate(stats)})
    print(name,fold,int(train.sum()),round(time.perf_counter()-t,2),flush=True)


def main():
    CACHE.mkdir(exist_ok=True)
    data = load_data()
    _,x,y,actors,folds,kind,triples,keys = data
    h = hashlib.sha256(json.dumps(keys).encode())
    for a in x+[y,actors,folds,kind,triples]:
        h.update(a.tobytes())
    info = dict(protocol=digest(HERE/"PROTOCOL.md"),data=h.hexdigest(),
                python=platform.python_version(),numpy=np.__version__,seeds=SEEDS,
                scripts={f.name:digest(f) for f in [HERE/"models.py",HERE/"run.py",
                         HERE.parent/"train_v4.py",HERE.parent/"train_v3.py"]})
    (CACHE/"manifest.json").write_text(json.dumps(info,indent=2))
    print(info,flush=True)
    for name in NAMES:
        fit_one(name,SEEDS[0],-1,data)
    for seed in SEEDS:
        for k in range(6):
            for name in NAMES:
                fit_one(name,seed,k,data)
    (CACHE/"complete.json").write_text(json.dumps(info,indent=2))


if __name__=="__main__":
    main()
