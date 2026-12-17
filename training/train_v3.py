"""Train two small GRUs on paired, time-aligned acting features. CPU only."""
import os
for key in ("OPENBLAS_NUM_THREADS", "MKL_NUM_THREADS", "OMP_NUM_THREADS"):
    os.environ[key] = "1"

import json
from pathlib import Path
import subprocess

import numpy as np
import train as source
import train_v2 as mlp

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent
H = 16
STEPS = 16
SEED = 2026
BATCH = 128
EPOCHS = 24
L2 = .001


def node(filename, data):
    result = subprocess.run(["node", str(HERE / filename)], cwd=ROOT,
                            input=json.dumps(data, separators=(",", ":")), text=True,
                            check=True, capture_output=True)
    return json.loads(result.stdout)


def prepare(rows):
    paired = [r for r in rows if r[2] and r[3]]
    windows = node("windows.cjs", paired)
    arrays = [np.array([s[k] for s in windows], dtype=np.float32)
              for k in ("face", "voice", "summary")]
    assert [a.shape[1:] for a in arrays] == [(STEPS, 13), (STEPS, 10), (23,)]
    assert all(np.isfinite(a).all() for a in arrays)
    return windows, arrays, np.array([r[1] for r in paired]), np.array([r[0] for r in paired])


def init(rng, mean):
    params = []
    for width in (13, 10):
        for dim in (width, H):
            params.append(rng.normal(0, np.sqrt(1/(dim+H)), (dim, 3*H)))
        params.append(np.zeros(3*H))
    params.extend([rng.normal(0, .025, (5*H+23, 1)), np.array([mean])])
    return [a.astype(np.float32) for a in params]


def recurrent(seq, params):
    w, u, b = params
    h = np.zeros((len(seq), H), dtype=seq.dtype)
    cache = []
    states = []
    for x in (seq @ w + b).swapaxes(0, 1):
        hu = h @ u
        gates = 1/(1+np.exp(-(x[:, :2*H]+hu[:, :2*H])))
        z, r = gates[:, :H], gates[:, H:]
        candidate = np.tanh(x[:, 2*H:]+r*hu[:, 2*H:])
        cache.append((h, z, r, candidate, hu[:, 2*H:]))
        h = z*h + (1-z)*candidate
        states.append(h)
    return np.stack(states, axis=1), cache


def backward(dh, cache, seq, u):
    carry = np.zeros_like(dh[:, 0])
    dw_inputs = np.empty((*seq.shape[:2], 3*H), dtype=seq.dtype)
    du = np.zeros_like(u)
    for i in reversed(range(len(cache))):
        prev, z, r, candidate, hn = cache[i]
        g = dh[:, i] + carry
        dz = g*(prev-candidate)*z*(1-z)
        dn = g*(1-z)*(1-candidate*candidate)
        dr = dn*hn*r*(1-r)
        dw_inputs[:, i] = np.concatenate((dz, dr, dn), axis=1)
        drec = np.concatenate((dz, dr, dn*r), axis=1)
        du += prev.T @ drec
        carry = g*z + drec @ u.T
    flat = dw_inputs.reshape(-1, 3*H)
    return [seq.reshape(-1, seq.shape[-1]).T @ flat, du, flat.sum(0)]


def forward(params, inputs, target=None, rng=None):
    face, voice, summary = inputs
    f, fc = recurrent(face, params[:3])
    v, vc = recurrent(voice, params[3:6])
    # Last state, pooled trajectory, synchronous interactions and a summary skip path.
    joined = np.concatenate([f[:, -1], v[:, -1], f.mean(1), v.mean(1),
                             (f*v).mean(1), summary], axis=1)
    mask = (rng.random(joined.shape) >= .1).astype(np.float32)/.9 if rng is not None else 1
    readout = joined*mask
    pred = (readout @ params[6]+params[7]).ravel()
    if target is None:
        return pred.clip(1, 5)
    error = pred-target
    dy = error[:, None]/len(error)
    dj = (dy @ params[6].T)*mask
    df = (dj[:, None, 2*H:3*H] + dj[:, None, 4*H:5*H]*v)/STEPS
    dv = (dj[:, None, 3*H:4*H] + dj[:, None, 4*H:5*H]*f)/STEPS
    df[:, -1] += dj[:, :H]
    dv[:, -1] += dj[:, H:2*H]
    grads = backward(df, fc, face, params[1])+backward(dv, vc, voice, params[4])
    grads.extend([readout.T @ dy, dy.sum(0)])
    return .5*np.mean(error**2), grads


def scales(arrays, train):
    values = []
    for i, a in enumerate(arrays):
        x = np.sqrt(a[train]) if i == 2 else a[train].reshape(-1, a.shape[-1])
        values.append((x.mean(0), np.maximum(x.std(0), 1e-6)))
    return values


def transform(arrays, stats):
    return [np.clip(((np.sqrt(a) if i==2 else a)-m)/s, -3, 3)
            for i, (a, (m, s)) in enumerate(zip(arrays, stats))]


def fit(arrays, y, train):
    rng = np.random.default_rng(SEED)
    stats = scales(arrays, train)
    data = transform(arrays, stats)
    params = init(rng, y[train].mean())
    m, var = [[np.zeros_like(p) for p in params] for _ in range(2)]
    step = 0
    for epoch in range(EPOCHS):
        order = rng.permutation(np.flatnonzero(train))
        lr = .004 if epoch < 16 else .001
        for i in range(0, len(order), BATCH):
            ids = order[i:i+BATCH]
            _, grads = forward(params, [a[ids] for a in data], y[ids].astype(np.float32), rng)
            step += 1
            for j, (p, g) in enumerate(zip(params, grads)):
                if p.ndim == 2:
                    g += L2*p
                m[j] = .9*m[j]+.1*g
                var[j] = .999*var[j]+.001*g*g
                p -= lr*(m[j]/(1-.9**step))/(np.sqrt(var[j]/(1-.999**step))+1e-8)
    return params, stats


def metrics(y, p):
    return dict(mae=float(np.mean(abs(y-p))), rmse=float(np.sqrt(np.mean((y-p)**2))),
                r=float(np.corrcoef(y,p)[0,1]))


def evaluate(arrays, y, actors, raw_summary):
    assert len(y) == 1437 and len(np.unique(actors)) == 24
    p, reversed_p, linear, dense = [np.empty_like(y) for _ in range(4)]
    folds = []
    for k in range(6):
        test = (actors-1)//4 == k
        params, stats = fit(arrays, y, ~test)
        xt = transform([a[test] for a in arrays], stats)
        p[test] = forward(params, xt)
        # Reverse bin order only, preserving the exact same summary features.
        reversed_p[test] = forward(params, [xt[0][:, ::-1], xt[1][:, ::-1], xt[2]])
        ridge = source.fit(raw_summary[~test], y[~test])
        linear[test] = source.predict(ridge, raw_summary[test])
        _, net = mlp.fit(raw_summary[~test], y[~test], actors[~test])
        dense[test] = mlp.predict(net,raw_summary[test])
        folds.append(dict(heldOut=np.unique(actors[test]).tolist(),
                          mlpMAE=float(np.mean(abs(dense[test]-y[test]))),
                          **metrics(y[test],p[test])))
        print(folds[-1], flush=True)
    delta = abs(y-p)-abs(y-dense)
    per_actor = [delta[actors==i].mean() for i in np.unique(actors)]
    boot = np.random.default_rng(SEED).choice(per_actor, (5000, len(per_actor))).mean(1)
    return dict(trials=len(y), actors=len(per_actor), epochs=EPOCHS, hiddenPerBranch=H, steps=STEPS,
                seed=SEED, ridge=metrics(y,linear), mlp=metrics(y,dense), gru=metrics(y,p),
                actorMAEDeltaVsMLPCI95=np.percentile(boot,[2.5,97.5]).tolist(),
                reverseBinsMeanAbsoluteChange=float(np.mean(abs(p-reversed_p))),
                reversedBins=metrics(y,reversed_p), folds=folds)


def export(params, stats):
    def pack(a):
        return [float(f"{i:.8g}") for i in a.ravel()]

    return dict(hidden=H, steps=STEPS,
                scale=[dict(mean=pack(m), std=pack(s)) for m,s in stats],
                params=[pack(p.T) for p in params])


def main(rows):
    windows, arrays, y, actors = prepare(rows)
    report = evaluate(arrays, y, actors, np.array([w['summary'] for w in windows]))
    params, stats = fit(arrays, y, np.ones(len(y),bool))
    report['parameters'] = sum(p.size for p in params)
    model = export(params,stats)
    expected = forward(params, transform(arrays,stats))
    actual = node("verify_v3.cjs", [model,windows])
    report["maxJSDeviation"] = float(np.max(abs(expected-np.array(actual))))
    if not report["maxJSDeviation"] < 1e-4:
        raise ValueError("Python/JavaScript mismatch")
    js = "// RAVDESS acting intensity V3. See training/README.md for credits and license.\n"
    js += "const actingV3="+json.dumps(model,separators=(',',':'),allow_nan=False)+";\n"
    js += "if(typeof module!=='undefined')module.exports=actingV3;\n"
    (ROOT/"web/acting-v3.js").write_text(js,encoding="utf8")
    (HERE/"metrics-v3.json").write_text(json.dumps(report,indent=2)+"\n")
    print({k:v for k,v in report.items() if k!='folds'})


if __name__ == "__main__":
    main(source.extract(sequences=True))
