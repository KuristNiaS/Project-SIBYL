"""V4 dual GRU with independent intensity heads and a learned convex gate."""
import json
import train_v3 as v3  # sets single-thread BLAS before importing numpy
import numpy as np
from crema_download import RAW, selection

H = v3.H
EPOCHS = 20
BATCH = 128
SEED = 2026
# A weak within-take ordering loss. No absolute CREMA-D rating is synthesized.
MARGIN = .25
AUX = .35
DENSE_PROB = .45


def dataset():
    rows, groups, kinds, keys = [], [], [], []
    for kind in ["speech", "song"]:
        for key, row in sorted(json.loads((RAW/f"{kind}-v4.json").read_text()).items()):
            if row[2] and row[3]:
                rows.append(row)
                keys.append(key)
                groups.append(row[0])
                kinds.append(kind)
    assert len(rows) == 2449
    crema = {}
    for key in sorted(selection()):
        value = json.loads((RAW/"crema-features"/(key+".json")).read_text())
        if value[0] and value[1]:
            crema[key] = value
    triplets = []
    for key in crema:
        if key.endswith("_XX"):
            members = [key]
        elif key.endswith("_LO"):
            members = [key[:-2]+level for level in ("LO", "MD", "HI")]
            if not all(k in crema for k in members):
                continue
            triplets.append([len(rows)+i for i in range(3)])
        else:
            continue
        for k in members:
            actor = int(k[:4])
            rows.append([actor, None, *crema[k]])
            keys.append(k)
            groups.append(actor)
            kinds.append("control" if len(members) == 1 else "ordered")
    windows, arrays, _, _ = v3.prepare(rows)
    actors = np.array(groups)
    folds = np.where(actors < 1000, (actors-1)//4, (actors-1001)%6)
    y = np.array([r[1] for r in rows], dtype=float)
    return windows, arrays, y, actors, folds, np.array(kinds), np.array(triplets), keys


def init(rng, mean):
    params = v3.init(rng, mean)[:6]
    for dim in (12, 11):
        params.extend([rng.normal(0, .025, (2*H+dim, 2)).astype("f"),
                       np.array([mean, 0], dtype="f")])
    return params


def forward(params, inputs, target=None, rng=None):
    # Each head reads only its own branch. The second output is a gate logit.
    summary = inputs[2]
    caches, heads = [], []
    for i, stat in enumerate((summary[:, :12], summary[:, 12:])):
        states, cache = v3.recurrent(inputs[i], params[3*i:3*i+3])
        x = np.concatenate((states[:, -1], states.mean(1), stat), 1)
        mask = 1 if rng is None else (rng.random(x.shape) >= .1).astype("f")/.9
        w, b = params[6+2*i:8+2*i]
        heads.append((x*mask) @ w + b)
        caches.append((x*mask, mask, cache))
    f, v = heads
    s = 1/(1+np.exp(v[:, 1]-f[:, 1]))
    weight = .15+.70*s
    if target is None:
        face, voice = f[:, 0].clip(1, 5), v[:, 0].clip(1, 5)
        return np.stack([face, voice, weight*face+(1-weight)*voice, weight], 1)

    joint = weight*f[:, 0]+(1-weight)*v[:, 0]
    pred = np.stack((f[:, 0], v[:, 0], joint), 1)
    loss, grad = mixed_loss(pred, target)
    gate = grad[:, 2]*(f[:, 0]-v[:, 0])*.70*s*(1-s)
    core, read = [], []
    for i, mix in enumerate((weight, 1-weight)):
        x, mask, cache = caches[i]
        dy = np.stack((grad[:, i]+mix*grad[:, 2], gate if i == 0 else -gate), 1)
        read.extend((x.T @ dy, dy.sum(0)))
        dx = (dy @ params[6+2*i].T)*mask
        dh = np.repeat(dx[:, None, H:2*H]/v3.STEPS, v3.STEPS, axis=1)
        dh[:, -1] += dx[:, :H]
        core.extend(v3.backward(dh, cache, inputs[i], params[3*i+1]))
    return loss, core+read


def mixed_loss(pred, target):
    factor = np.array([AUX, AUX, 1], dtype=pred.dtype)
    # Labeled AV examples use squared error. Ordered examples are complete
    # LO/MD/HI triplets at the end of the batch, compared only within a take.
    n = len(target)
    error = pred[:n]-target[:, None]
    grad = np.zeros_like(pred)
    grad[:n] = error*factor
    loss = (error**2*factor).sum()
    if n < len(pred):
        triples = pred[n:].reshape(-1, 3, 3)
        diff = np.maximum(0, MARGIN-np.diff(triples, axis=1))
        loss += (diff**2*factor).sum()
        g = grad[n:].reshape(-1, 3, 3)
        g[:, :-1] += diff*factor
        g[:, 1:] -= diff*factor
    grad /= len(pred)
    return loss/(2*len(pred)), grad


def continuous_voice(voice):
    """Repeat observed bins in order within each clip. Do not cross clips."""
    active = voice[:, :, 9].astype(bool)
    order = np.argsort(~active, axis=1, kind="stable")
    index = np.arange(len(voice))[:, None]
    slot = np.arange(v3.STEPS)[None, :] % np.maximum(active.sum(1, keepdims=True), 1)
    return voice[index, order[index, slot]]


def fit(arrays, y, train, triplets, dense_prob=DENSE_PROB, *,
        seed=SEED, initialize=init, step_fn=forward):
    rng = np.random.default_rng(seed)
    ids = np.flatnonzero(train & np.isfinite(y))
    ordered = triplets[train[triplets].all(1)]
    used = np.zeros_like(train)
    used[ids] = used[ordered] = True
    stats = v3.scales(arrays, used)
    data = v3.transform(arrays, stats)
    # Training only. Keep the original summary and rating. The voice branch
    # learns that a full window of speech need not mean a stronger delivery.
    runs = np.random.default_rng(seed+1)
    # The presence bit is binary only before standardization.
    mean, std = stats[1]
    alternate = np.clip((continuous_voice(arrays[1])-mean)/std, -3, 3)
    params = initialize(rng, y[ids].mean())
    m, var = [[np.zeros_like(p) for p in params] for _ in range(2)]
    step = 0
    for epoch in range(EPOCHS):
        lr = .0035 if epoch < 14 else .001
        chunks = (len(ids)+BATCH-1)//BATCH
        for rated, ordered_batch in zip(np.array_split(rng.permutation(ids), chunks),
                                        np.array_split(rng.permutation(ordered), chunks)):
            batch = np.concatenate((rated, ordered_batch.ravel()))
            x = [a[batch] for a in data]
            selected = runs.random(len(batch)) < dense_prob
            x[1][selected] = alternate[batch[selected]]
            _, grads = step_fn(params, x, y[rated].astype("f"), rng)
            step += 1
            for j, (p, g) in enumerate(zip(params, grads)):
                if p.ndim == 2:
                    g += v3.L2*p
                m[j] = .9*m[j]+.1*g
                var[j] = .999*var[j]+.001*g*g
                p -= lr*(m[j]/(1-.9**step))/(np.sqrt(var[j]/(1-.999**step))+1e-8)
    return params, stats


def check_predictions(out):
    low = out[:, :2].min(1)
    high = out[:, :2].max(1)
    assert np.isfinite(out).all()
    assert (out[:, 2] >= low-1e-5).all() and (out[:, 2] <= high+1e-5).all()


def main():
    windows, arrays, y, actors, folds, kind, triples, keys = dataset()
    out = np.zeros((len(actors), 4))
    speech, song = kind == "speech", kind == "song"
    control = kind == "control"
    report = dict(epochs=EPOCHS, seed=SEED, continuousProbability=DENSE_PROB,
                  usableByType={str(k):int(sum(kind == k)) for k in np.unique(kind)},
                  trainClips=int(sum(~control)), actors=int(len(np.unique(actors[~control]))), folds=[])
    print(report, flush=True)
    for k in range(6):
        test = folds == k
        assert not set(actors[test]) & set(actors[~test])
        params, stats = fit(arrays, y, ~test, triples)
        out[test] = forward(params, v3.transform([a[test] for a in arrays], stats))
        t = test & speech
        report["folds"].append(dict(fold=k, heldOut=np.unique(actors[test]).tolist(),
                                    **v3.metrics(y[t], out[t, 2])))
        print("fold", k, report["folds"][-1]["mae"], flush=True)
    check_predictions(out)
    for name, mask in [("speech", speech), ("song", song)]:
        report[name] = {head:v3.metrics(y[mask], out[mask, j])
                        for j, head in enumerate(("face", "voice", "joint"))}
    report["highAboveLow"] = float(np.mean(out[triples[:, 2], 2] > out[triples[:, 0], 2]))
    quiet = speech & np.array([k.split("-")[2] in ("01","02") if "-" in k else False for k in keys])
    for name, mask in [("neutralCalmSpeech", quiet), ("neutralCrema", control)]:
        val = out[mask, 2]
        report[name] = dict(n=len(val), median=float(np.median(val)), atLeast100=int(sum(val >= 3.95)))
    params, stats = fit(arrays, y, ~control, triples)
    model = dict(version=4, **v3.export(params, stats))
    expected = forward(params, v3.transform(arrays, stats))
    actual = np.array(v3.node("verify_v4.cjs", [model, windows]))
    check_predictions(actual)
    report["parameters"] = sum(p.size for p in params)
    report["maxJSDeviation"] = float(np.max(abs(actual-expected)))
    if report["maxJSDeviation"] >= 1e-4:
        raise ValueError("JS mismatch")
    code = "// V4 acted intensity. RAVDESS and CREMA-D. See training/README.md for attribution.\n"
    code += "const actingV4="+json.dumps(model, separators=(",", ":"), allow_nan=False)+";\n"
    code += "if(typeof module!=='undefined')module.exports=actingV4;\n"
    (v3.ROOT/"web/acting-v4.js").write_text(code, encoding="utf8")
    (v3.HERE/"metrics-v4.json").write_text(json.dumps(report, indent=2)+"\n")
    print({k:v for k,v in report.items() if k != "folds"})


if __name__ == "__main__":
    main()
