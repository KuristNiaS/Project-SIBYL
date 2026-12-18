"""Paired out-of-fold comparison on the existing 1,437 rated performances.

Run from the project root after training/v4abc/run.py and assess.py.
Only writes analysis results. Never exports deployed weights.
"""
import csv
import hashlib
import json
from pathlib import Path
import sys

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE/"v4abc"))
from run import CACHE, SEEDS, Trial, base, load_data, np, digest

v3 = base.v3
v2 = v3.mlp
v1 = v3.source
VERSIONS = ("V1","V2","V3","V4-A","V4-speech")
OUT = HERE/"versions"


def evaluate():
    OUT.mkdir(exist_ok=True)
    windows,arrays,y,actors,folds,kind,triples,keys = load_data()
    meta = json.loads((CACHE/"complete.json").read_text())
    assert meta == json.loads((CACHE/"manifest.json").read_text())
    assert list(SEEDS) == meta["seeds"]
    assert all(digest((HERE/"v4abc"/k if (HERE/"v4abc"/k).exists() else HERE/k))==v
               for k,v in meta["scripts"].items())
    h = hashlib.sha256(json.dumps(keys).encode())
    for a in arrays+[y,actors,folds,kind,triples]:
        h.update(a.tobytes())
    assert h.hexdigest()==meta["data"]
    speech=kind=="speech"
    n=int(speech.sum())
    assert n==1437 and speech[:n].all() and np.unique(actors[:n]).size==24
    order=np.array(sorted(range(n),key=lambda i:(actors[i],keys[i])))
    x=[a[order] for a in arrays]
    summary=np.array([windows[i]["summary"] for i in order],dtype=float)
    ys=y[order]
    groups=actors[order]
    raw=np.fromfile(CACHE/"prefixes.f32",dtype="<f4").reshape(-1,393)
    ix=raw[:,0].astype(int)
    step=raw[:,1].astype(int)
    adjacent=(np.diff(ix)==0)&(np.diff(step)==-1)
    prefixes=[raw[:,2:210].reshape(-1,16,13),raw[:,210:370].reshape(-1,16,10),raw[:,370:]]
    assert set(ix)==set(range(n))
    for a,b in zip(prefixes,arrays):
        np.testing.assert_allclose(a[step==0],b[ix[step==0]],atol=2e-5,rtol=1e-5)
    p=np.full((len(VERSIONS),len(SEEDS),n),np.nan)
    q=np.full((len(VERSIONS),len(SEEDS),len(ix)),np.nan)
    heads=np.full((len(SEEDS),len(ix),2),np.nan)
    old_heads=np.full((len(ix),2),np.nan)
    epochs=[]
    for s,seed in enumerate(SEEDS):
        v2.SEED=v3.SEED=seed
        epoch=[]
        for k in range(6):
            test=folds[order]==k
            train=~test
            assert set(groups[train]).isdisjoint(groups[test])
            ids=order[test]
            assert np.isin(ids, np.flatnonzero(folds[:n]==k)).all()
            at=folds[ix]==k
            z=[a[at] for a in prefixes]
            u=z[2].astype(float)
            if s==0:
                ridge=v1.fit(summary[train],ys[train])
                p[0,:,ids]=v1.predict(ridge,summary[test])[:,None]
                q[0,:,at]=v1.predict(ridge,u)[:,None]
                for j,cols in enumerate([slice(0,12),slice(12,None)]):
                    single=v1.fit(summary[train,cols],ys[train])
                    old_heads[at,j]=v1.predict(single,u[:,cols])
            rounds,net=v2.fit(summary[train],ys[train],groups[train])
            epoch.append(rounds)
            p[1,s,ids]=v2.predict(net,summary[test])
            q[1,s,at]=v2.predict(net,u)
            params,stats=v3.fit(x,ys,train)
            p[2,s,ids]=v3.forward(params,v3.transform([a[test] for a in x],stats))
            q[2,s,at]=v3.forward(params,v3.transform(z,stats))
            m=Trial("A",seed)
            with np.load(CACHE/f"A-{seed}-{k}.npz") as cp:
                used=(folds!=k)&(kind!="control")
                np.testing.assert_array_equal(cp["train"],np.flatnonzero(used))
                np.testing.assert_array_equal(cp["idx"],np.flatnonzero(folds==k))
                assert set(actors[used]).isdisjoint(groups[test])
                params=[cp[f"p{j}"] for j in range(10)]
                stats=[cp[f"s{j}"] for j in range(3)]
                full=m.predict(params,stats,[a[ids] for a in arrays])
                np.testing.assert_allclose(full,cp["pred"][np.searchsorted(cp["idx"],ids)],atol=1e-6)
                p[3,s,ids]=full[:,2]
                output=m.predict(params,stats,z)
                q[3,s,at]=output[:,2]
                heads[s,at]=output[:,:2]
            params,stats=base.fit(arrays,y,speech&(folds!=k),triples,seed=seed)
            p[4,s,ids]=m.predict(params,stats,[a[ids] for a in arrays])[:,2]
            q[4,s,at]=m.predict(params,stats,z)[:,2]
            print(seed,"fold",k+1,"ok",flush=True)
        epochs.append(epoch)
    assert all(np.isfinite(a).all() for a in (p,q,heads,old_heads))
    refs=json.loads((HERE/"metrics-v3.json").read_text())
    v4=json.loads((HERE/"comparison-v4.json").read_text())
    for i,ref in enumerate([refs["ridge"],refs["mlp"],refs["gru"],v4["v4All"],v4["v4Speech"]]):
        assert abs(abs(p[i,0]-y[:n]).mean()-ref["mae"]) < 1e-6
    np.savez(CACHE/"version-results.npz",p=p,q=q,heads=heads,old_heads=old_heads,adjacent=adjacent,
             y=y[:n],actors=actors[:n],folds=folds[:n],keys=np.array(keys[:n]),epochs=epochs)


def summarize():
    data=np.load(CACHE/"version-results.npz")
    p,q,y,actors,folds,keys,adjacent=[data[k] for k in ("p","q","y","actors","folds","keys","adjacent")]
    result=dict(seeds=list(SEEDS),clips=len(y),actors=len(set(actors)),windows=q.shape[-1],
                adjacent=int(adjacent.sum()),v2Epochs=data["epochs"].tolist(),models={},paired={})
    for i,name in enumerate(VERSIONS):
        runs=[]
        for s,seed in enumerate(SEEDS):
            pred=p[i,s]
            delta=abs(np.diff(q[i,s]))[adjacent]
            r=dict(seed=seed,**v3.metrics(y,pred),meanJump=float(delta.mean()),
                   p95Jump=float(np.percentile(delta,95)),
                   foldMAE=[float(abs(pred[folds==k]-y[folds==k]).mean()) for k in range(6)])
            if i<4:
                a=data["old_heads"] if i<3 else data["heads"][s]
                low=a.max(1)<3.95
                r.update(lowWindows=int(low.sum()),crossed=int((low&(q[i,s]>=3.95)).sum()))
            runs.append(r)
        average={k:float(np.mean([r[k] for r in runs])) for k in
                 ("mae","rmse","r","meanJump","p95Jump")}
        result["models"][name]=dict(mean=average,maeSD=float(np.std([r["mae"] for r in runs],ddof=1)),
                                    runs=runs)
    errors=abs(p-y[None,None,:]).mean(1)
    ids=np.unique(actors)
    idx=np.random.default_rng(6404).integers(0,len(ids),(20000,len(ids)))
    sizes=np.array([sum(actors==a) for a in ids])
    for i in (0,1,2,4):
        d=errors[3]-errors[i]
        sums=np.array([d[actors==a].sum() for a in ids])
        boot=sums[idx].sum(1)/sizes[idx].sum(1)
        result["paired"]["V4-A minus "+VERSIONS[i]]=dict(delta=float(d.mean()),
            relativeReductionPct=float(-100*d.mean()/errors[i].mean()),
            actorsImproved=int((sums<0).sum()),ci98_75=np.percentile(boot,[.625,99.375]).tolist())
    (OUT/"metrics.json").write_text(json.dumps(result,indent=2,allow_nan=False)+"\n")
    with (OUT/"predictions.csv").open("w",newline="") as fp:
        writer=csv.writer(fp)
        writer.writerow(["clip","actor","fold","rating","V1"]+
                        [f"{m}_{seed}" for m in VERSIONS[1:] for seed in SEEDS])
        for j,key in enumerate(keys):
            writer.writerow([key,actors[j],folds[j],y[j],p[0,0,j],*p[1:,:,j].ravel()])
    for name,record in result["models"].items():
        print(name, record["mean"],flush=True)
    print(result["paired"])


if __name__=="__main__":
    evaluate()
    summarize()
