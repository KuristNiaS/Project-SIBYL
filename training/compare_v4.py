"""Measure the effect of architecture and data expansion on identical speech folds."""
import json
import train_v4 as v4
import numpy as np

v3 = v4.v3


def main():
    _, arrays, y, actors, folds, kind, triples, keys = v4.dataset()
    speech = kind == "speech"
    # Reproduce the actor-folder order of the original V3 speech archive.
    order = sorted(np.flatnonzero(speech), key=lambda i:(actors[i], keys[i]))
    versions = {"v3":speech, "v4Speech":speech, "v4SpeechSong":np.isfinite(y),
                "v4NoAugmentation":kind != "control", "v4All":kind != "control"}
    errors, report = {}, {}
    for name, allowed in versions.items():
        out = np.full(len(y), np.nan)
        for k in range(6):
            train = (folds != k) & allowed
            test = (folds == k) & speech
            if name == "v3":
                params, stats = v3.fit([a[order] for a in arrays], y[order], train[order])
            else:
                params, stats = v4.fit(arrays, y, train, triples,
                                       0 if name == "v4NoAugmentation" else v4.DENSE_PROB)
            x = v3.transform([a[test] for a in arrays], stats)
            out[test] = v3.forward(params,x) if name=="v3" else v4.forward(params,x)[:, 2]
        report[name] = v3.metrics(y[speech], out[speech])
        errors[name] = np.abs(out-y)
        print(name,report[name],flush=True)
    for name in ("v3", "v4Speech", "v4SpeechSong", "v4NoAugmentation"):
        delta = errors["v4All"] - errors[name]
        d = [np.mean(delta[speech & (actors == i)]) for i in np.unique(actors[speech])]
        sample = np.random.default_rng(v4.SEED).choice(d,(5000,len(d))).mean(1)
        report[name]["v4AllMinusThisActorMAE95"] = np.percentile(sample,[2.5,97.5]).tolist()
    (v3.HERE/"comparison-v4.json").write_text(json.dumps(report,indent=2)+"\n")


if __name__ == "__main__":
    main()
