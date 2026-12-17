"""Small CPU-only MLP for the performance-intensity effect. Run from repo root."""
import os
for key in ("OPENBLAS_NUM_THREADS", "MKL_NUM_THREADS", "OMP_NUM_THREADS"):
    os.environ[key] = "1"

import json
import subprocess

import numpy as np
import train as ridge

HERE = ridge.HERE
OUT = HERE.parent / "web" / "acting-v2.js"
SEED = 2026
CHECKPOINTS = (10, 20, 30, 45, 60, 80)
BATCH = 64
KEEP = .8
L2 = .001


def features(x, center, scale):
    return np.clip((np.sqrt(x)-center)/scale, -3, 3)


def forward(z, params, mask=1):
    w, b, u, c, v, d = params
    hidden = np.maximum(0, z @ w + b) * mask
    last = np.maximum(0, hidden @ u + c)
    return hidden, last, last @ v + d


def predict(model, x):
    center, scale, params = model
    return forward(features(x, center, scale), params)[2].ravel().clip(1, 5)


def checkpoints(x, y, epochs):
    """Minibatch Adam for half squared error. No external DL runtime."""
    rng = np.random.default_rng(SEED)
    center = np.sqrt(x).mean(0)
    scale = np.maximum(np.sqrt(x).std(0), 1e-8)
    z = features(x, center, scale)
    params = []
    for ni, no in [(23, 32), (32, 16), (16, 1)]:
        params.extend([rng.normal(0, np.sqrt(2/(ni+no)), (ni, no)), np.zeros(no)])
    params[-1][:] = y.mean()
    m = [np.zeros_like(p) for p in params]
    s = [np.zeros_like(p) for p in params]
    step = 0
    for epoch in range(1, max(epochs)+1):
        order = rng.permutation(len(y))
        for i in range(0, len(y), BATCH):
            ids = order[i:i+BATCH]
            a = z[ids]
            mask = (rng.random((len(ids), 32)) < KEEP)/KEEP
            h, last, pred = forward(a, params, mask)
            w, _, u, _, v, _ = params
            dy = (pred-y[ids, None])/len(ids)
            dl = (dy @ v.T)*(last > 0)
            dh = (dl @ u.T)*(h > 0)*mask
            grads = [a.T @ dh + L2*w, dh.sum(0), h.T @ dl + L2*u,
                     dl.sum(0), last.T @ dy + L2*v, dy.sum(0)]
            step += 1
            for j, g in enumerate(grads):
                m[j] = .9*m[j] + .1*g
                s[j] = .999*s[j] + .001*g*g
                params[j] -= .003*(m[j]/(1-.9**step))/(np.sqrt(s[j]/(1-.999**step))+1e-8)
        if epoch in epochs:
            yield epoch, (center, scale, [p.copy() for p in params])


def fit(x, y, actors):
    # Inner validation chooses the epoch without inspecting the outer actors.
    errors = {epoch: [] for epoch in CHECKPOINTS}
    for group in np.array_split(np.unique(actors), 3):
        val = np.isin(actors, group)
        for epoch, model in checkpoints(x[~val], y[~val], CHECKPOINTS):
            errors[epoch].append(np.mean(np.abs(y[val]-predict(model, x[val]))))
    epoch = min(CHECKPOINTS, key=lambda k: np.mean(errors[k]))
    return next(checkpoints(x, y, [epoch]))


def evaluate(x, y, actors):
    mlp, baseline = np.empty_like(y), np.empty_like(y)
    folds = []
    for fold in range(6):
        test = (actors-1)//4 == fold
        train = ~test
        epoch, model = fit(x[train], y[train], actors[train])
        mlp[test] = predict(model, x[test])
        baseline[test] = ridge.predict(ridge.fit(x[train], y[train]), x[test])
        folds.append(dict(heldOut=np.unique(actors[test]).tolist(), epoch=epoch,
                          ridgeMAE=float(np.mean(abs(baseline[test]-y[test]))),
                          mlpMAE=float(np.mean(abs(mlp[test]-y[test])))))
        print(folds[-1], flush=True)

    def stats(p):
        return dict(mae=float(np.mean(abs(p-y))), rmse=float(np.sqrt(np.mean((p-y)**2))),
                    r=float(np.corrcoef(p, y)[0, 1]))

    # Paired differences by actor. Resample performers rather than individual trials.
    delta = abs(mlp-y)-abs(baseline-y)
    per_actor = np.array([delta[actors == i].mean() for i in np.unique(actors)])
    boot = np.random.default_rng(SEED).choice(per_actor, (5000, len(per_actor))).mean(1)
    return dict(trials=len(y), actors=len(per_actor), ridge=stats(baseline), mlp=stats(mlp),
                actorMAEDeltaCI95=np.percentile(boot, [2.5, 97.5]).tolist(), folds=folds)


def export(model):
    center, scale, params = model
    # Neuron-major flat arrays. Round once at export and check predictions in Node.
    def pack(v):
        return [float(f"{a:.8g}") for a in v.ravel()]
    layers = [dict(w=pack(w.T), b=pack(b)) for w,b in zip(params[::2], params[1::2])]
    data = dict(center=pack(center), scale=pack(scale), layers=layers)
    js = "// RAVDESS acting intensity V2. See training/README.md for license and evaluation.\n"
    js += "const actingV2=" + json.dumps(data, separators=(',', ':')) + ";\n"
    return js + "if(typeof module!=='undefined')module.exports=actingV2;\n"


def main(dataset):
    rows = [r for r in dataset if r[2] and r[3]]
    x = np.array([r[2]+r[3] for r in rows])
    y = np.array([r[1] for r in rows])
    actors = np.array([r[0] for r in rows])
    assert x.shape == (1437, 23) and np.isfinite(x).all() and np.all(x >= 0)
    report = evaluate(x, y, actors)
    epoch, model = fit(x, y, actors)
    report.update(seed=SEED, finalEpoch=epoch, architecture=[23,32,16,1],
                  parameters=sum(p.size for p in model[2]))
    js = export(model)
    # Verify the exact serialized weights with the same JS used by the page.
    script = js + """
const {predictMLP}=require('./web/mlp.js');
const rows=JSON.parse(require('fs').readFileSync(0,'utf8'));
console.log(JSON.stringify(rows.map(x=>predictMLP(actingV2,x))));
"""
    result = subprocess.run(['node', '-e', script], cwd=HERE.parent, check=True,
                            input=json.dumps(x.tolist()), capture_output=True, text=True)
    report['maxJSDeviation'] = float(np.max(abs(predict(model,x)-json.loads(result.stdout))))
    if not report['maxJSDeviation'] < 1e-5:
        raise ValueError("JavaScript inference failed the parity check")
    OUT.write_text(js,encoding='utf8')
    (HERE/"metrics-v2.json").write_text(json.dumps(report, indent=2)+"\n")
    print({k:v for k,v in report.items() if k!='folds'})


if __name__ == "__main__":
    main(ridge.extract())
