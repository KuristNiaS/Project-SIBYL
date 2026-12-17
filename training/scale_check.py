"""Compare both HUD scales on actor-disjoint speech predictions, without saving weights."""
import json
import train_v3 as gru
import numpy as np


def main():
    samples = gru.source.extract(sequences=True, with_keys=True)
    keys, rows = zip(*((key, row) for key, row in samples if row[2] and row[3]))
    _, arrays, y, actors = gru.prepare(rows)
    predictions = np.empty((len(rows), 3))
    for fold in range(6):
        test = (actors - 1) // 4 == fold
        params, stats = gru.fit(arrays, y, ~test)
        predictions[test, 0] = gru.forward(params, gru.transform([x[test] for x in arrays], stats))
        for i in (1, 2):
            x = np.array([row[i+1] for row in rows])
            model = gru.source.fit(x[~test], y[~test])
            predictions[test, i] = gru.source.predict(model, x[test])

    # RAVDESS filename fields 3 and 4 identify the acted expression and intensity.
    codes = np.array([key.split("-")[2:4] for key in keys])
    neutral, calm = codes[:, 0] == "01", codes[:, 0] == "02"
    groups = {"neutral": neutral, "calm": calm, "reference": neutral | calm,
              "strong": codes[:, 1] == "02"}
    report = {"trials": len(rows), "actors": len(set(actors)), "folds": 6,
              "gruMAE": float(np.mean(np.abs(predictions[:, 0] - y)))}
    scores = gru.node("scales.cjs", predictions.tolist())
    for name, mask in groups.items():
        group = report[name] = {"clips": int(mask.sum())}
        for i, branch in enumerate(("gru", "face", "voice")):
            group[branch] = {"ratingP95": round(float(np.percentile(predictions[mask, i], 95)), 3)}
            for scale, values in scores.items():
                s = np.array(values)[mask, i]
                group[branch][scale] = {"median": round(float(np.median(s)), 2),
                                        "atLeast100": int(sum(s >= 100)),
                                        "atLeast300": int(sum(s >= 300))}
    target = gru.HERE / "scale-report.json"
    target.write_text(json.dumps(report, indent=2) + "\n", encoding="utf-8")
    print(target)


if __name__ == "__main__":
    main()
