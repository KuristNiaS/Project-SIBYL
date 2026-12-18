"""Rebuild predictions from every saved checkpoint. No training, no selection."""
import csv
import hashlib
import json
import subprocess
from run import HERE, CACHE, SEEDS, NAMES, Trial, load_data, base, digest, np


def prepare():
    windows, x, y, actors, folds, kind, triples, keys = load_data()
    (CACHE/"windows.json").write_text(json.dumps(windows,separators=(",",":")))
    subprocess.run(["node",str(HERE/"windows.cjs")], check=True)
    js = np.array(json.loads((CACHE/"js-check.json").read_text()))
    records = {}
    for j,name in enumerate(NAMES):
        with np.load(CACHE/f"{name}-full.npz") as check:
            assert np.array_equal(check["train"], np.flatnonzero(kind!="control"))
            gap = float(np.max(np.abs(js[j]-check["pred"])))
            if not gap < 1e-4:
                raise ValueError((name, gap))
        file = CACHE/f"full-{name}.json"
        data = json.loads(file.read_text())
        records[name] = dict(parameters=sum(map(len,data["params"])),
                             maxJSDeviation=gap, sha256=digest(file))
    (CACHE/"parity.json").write_text(json.dumps(records))
    print(records, flush=True)


def stats(y,p):
    return base.v3.metrics(y,p)


def stability(a,valid_steps):
    face,voice,joint=a.T
    d=np.abs(np.diff(joint))[valid_steps]
    low=(face<3.95)&(voice<3.95)
    return dict(windows=len(a), adjacent=len(d), jumpMean=float(d.mean()),
                jumpP95=float(np.percentile(d,95)), aboveBoth=int(sum(joint>np.maximum(face,voice)+1e-6)),
                lowWindows=int(sum(low)), crossed=int(sum(low&(joint>=3.95))))


def intervals(y, actors, predictions):
    ids=np.unique(actors)
    counts=np.array([sum(actors==i) for i in ids])
    idx=np.random.default_rng(6404).integers(0,len(ids),(20000,len(ids)))
    errors=np.abs(predictions-y[None,None,:]).mean(axis=1)
    result={}
    for i, name in enumerate(NAMES[1:],1):
        delta=errors[i]-errors[0]
        totals=np.array([delta[actors==a].sum() for a in ids])
        boot=totals[idx].sum(1)/counts[idx].sum(1)
        result[name+"-A"]=dict(delta=float(delta.mean()), CI97_5=np.percentile(boot,[1.25,98.75]).tolist(),
                               actorsImproved=int(sum(totals<0)),actors=len(ids))
    return result


def evaluate():
    meta=json.loads((CACHE/"complete.json").read_text())
    assert json.loads((CACHE/"manifest.json").read_text())==meta
    assert meta["protocol"]==digest(HERE/"PROTOCOL.md")
    assert all(digest((HERE if (HERE/k).exists() else HERE.parent)/k)==v for k,v in meta["scripts"].items())
    _,x,y,actors,folds,kind,triples,keys=load_data()
    h=hashlib.sha256(json.dumps(keys).encode())
    for a in x+[y,actors,folds,kind,triples]:
        h.update(a.tobytes())
    assert meta["data"]==h.hexdigest()
    speech=kind=="speech"
    song=kind=="song"
    ctrl=kind=="control"
    assert list(np.flatnonzero(speech))==list(range(1437))
    row=np.fromfile(CACHE/"prefixes.f32",dtype="<f4").reshape(-1,393)
    ix=row[:,0].astype(int)
    step=row[:,1].astype(int)
    valid=(np.diff(ix)==0)&(np.diff(step)==-1)
    features=[row[:,2:210].reshape(-1,16,13),row[:,210:370].reshape(-1,16,10),row[:,370:]]
    # Only past observations enter a prefix. At the final timestamp the feature
    # extractor must agree with the unmodified stored window.
    for a,b in zip(features,x):
        np.testing.assert_allclose(a[step==0],b[ix[step==0]],atol=2e-5,rtol=1e-5)
    parity=json.loads((CACHE/"parity.json").read_text())
    report={"manifest":meta,"fullModels":parity,"runs":{},"summary":{},
            "prefixClips":int(len(np.unique(ix))),"folds":[]}
    predictions=np.full((3,len(SEEDS),len(y),3),np.nan)
    for fold in range(6):
        test=folds==fold
        report["folds"].append(dict(fold=fold,testActors=np.unique(actors[test]).tolist(),
                                     testSpeech=int(sum(test&speech)),train=int(sum(~test & ~ctrl))))
    for j,name in enumerate(NAMES):
        runs=[]
        for s,seed in enumerate(SEEDS):
            pred=predictions[j,s]
            sequence=np.full((len(ix),3),np.nan)
            parts=[]
            for k in range(6):
                test=folds==k
                train=~test & ~ctrl
                idx=np.flatnonzero(test)
                assert not np.isfinite(pred[idx]).any()
                with np.load(CACHE/f"{name}-{seed}-{k}.npz") as f:
                    assert np.array_equal(f["idx"],idx)
                    assert np.array_equal(f["train"],np.flatnonzero(train))
                    params=[f["p"+str(i)] for i in range(10 if name=="A" else 16)]
                    scales=[f[f"s{i}"] for i in range(3)]
                    for r,ref in zip(scales,base.v3.scales(x,train)):
                        np.testing.assert_array_equal(r,np.stack(ref))
                    trial=Trial(name,seed)
                    pred[idx]=trial.predict(params,scales,[a[idx] for a in x])
                    np.testing.assert_allclose(pred[idx],f["pred"],atol=1e-6)
                    sel=test[ix]
                    sequence[sel]=trial.predict(params,scales,[a[sel] for a in features])
                parts.append(stats(y[test&speech],pred[test&speech,2]))
            assert np.isfinite(pred).all() and np.isfinite(sequence).all()
            joint=pred[:,2]
            trip=joint[triples]
            entry=dict(seed=seed,speech=stats(y[speech],joint[speech]),song=stats(y[song],joint[song]),
                       foldSpeech=parts, highAboveLow=int(sum(trip[:,2]>trip[:,0])),
                       allOrdered=int(sum(np.all(np.diff(trip,axis=1)>0,axis=1))),
                       controlAt100=int(sum(joint[ctrl]>=3.95)),
                       prefix=stability(sequence,valid))
            runs.append(entry)
            print(name,seed,round(entry["speech"]["mae"],6),entry["prefix"],flush=True)
        report["runs"][name]=runs
        summary={}
        for field in ["speech","song","prefix"]:
            summary[field]={m:float(np.mean([r[field][m] for r in runs])) for m in runs[0][field]}
        for field in ["highAboveLow","allOrdered","controlAt100"]:
            summary[field]=float(np.mean([r[field] for r in runs]))
        summary["seedSD"]=float(np.std([r["speech"]["mae"] for r in runs],ddof=1))
        report["summary"][name]=summary
    report["paired"]=intervals(y[speech],actors[speech],predictions[:,:,speech,2])
    # One row per public dataset clip. Do not write personal video or feature data.
    with (HERE/"out-of-fold.csv").open("w",newline="") as dest:
        writer=csv.writer(dest)
        writer.writerow(["sample","actor","fold","task","rating"]+
                        [f"{name}_{seed}" for name in NAMES for seed in SEEDS])
        for i,key in enumerate(keys):
            writer.writerow([key,actors[i],folds[i],kind[i],y[i] if np.isfinite(y[i]) else ""]+
                            list(predictions[:,:,i,2].ravel()))
    (HERE/"metrics.json").write_text(json.dumps(report,indent=2,allow_nan=False)+"\n")
    print(report["paired"])


if __name__=="__main__":
    prepare()
    evaluate()
