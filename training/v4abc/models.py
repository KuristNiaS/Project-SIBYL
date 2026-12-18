"""The production optimizer is shared. The extra MLP has a separate RNG."""
from pathlib import Path
import sys

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent))
import train_v4 as base
import numpy as np

H = base.H
WIDTH = 4*H+23


class Trial:
    def __init__(self, name, seed):
        if name not in ("A", "B", "C"):
            raise ValueError(name)
        self.name = name
        self.seed = seed
        self.extra = np.random.default_rng(seed+10000)

    def initialize(self, rng, mean):
        p = base.init(rng, mean)
        if self.name == "A":
            return p
        if self.name == "B":
            # Only the auxiliary score, no dead gate parameters.
            p[6:] = [a[..., :1].copy() for a in p[6:]]
        for fan_in, fan_out in [(WIDTH,64), (64,32), (32,1)]:
            std = .025 if fan_out == 1 else np.sqrt(2/fan_in)
            bias = mean if fan_out == 1 and self.name == "B" else 0
            p.extend([self.extra.normal(0, std, (fan_in,fan_out)).astype("f"),
                      np.full(fan_out, bias, dtype="f")])
        return p

    def fit(self, arrays, y, train, triples):
        return base.fit(arrays, y, train, triples, seed=self.seed,
                        initialize=self.initialize, step_fn=self.forward)

    def forward(self, p, inputs, target=None, rng=None):
        if self.name == "A":
            return base.forward(p, inputs, target, rng)
        heads, cache = [], []
        for i, summary in enumerate((inputs[2][:,:12], inputs[2][:,12:])):
            h, c = base.v3.recurrent(inputs[i], p[3*i:3*i+3])
            x = np.concatenate([h[:,-1], h.mean(1), summary], 1)
            mask = 1 if rng is None else (rng.random(x.shape) >= .1).astype("f")/.9
            cache.append((x*mask, mask, c))
            heads.append(cache[-1][0] @ p[6+2*i] + p[7+2*i])
        f, v = heads
        z = np.concatenate([cache[0][0], cache[1][0]], 1)
        h1 = np.maximum(0, z @ p[10]+p[11])
        drop = 1 if rng is None else (self.extra.random(h1.shape) >= .2).astype("f")/.8
        h2 = np.maximum(0, (h1*drop) @ p[12]+p[13])
        mlp = (h2 @ p[14]+p[15]).ravel()
        a, b = f[:,0], v[:,0]
        if target is None:
            a, b = a.clip(1,5), b.clip(1,5)
        if self.name == "B":
            joint = mlp
        else:
            s = 1/(1+np.exp(v[:,1]-f[:,1]-mlp))
            weight = .15+.70*s
            joint = weight*a+(1-weight)*b
        pred = np.stack([a,b,joint], 1)
        if target is None:
            return pred.clip(1,5)
        loss, g = base.mixed_loss(pred, target)
        if self.name == "B":
            dmlp = g[:,2:3]
            dheads = [g[:,:1], g[:,1:2]]
        else:
            dg = g[:,2]*(a-b)*.70*s*(1-s)
            dmlp = dg[:,None]
            dheads = [np.stack([g[:,0]+weight*g[:,2],dg],1),
                      np.stack([g[:,1]+(1-weight)*g[:,2],-dg],1)]
        dh2 = (dmlp @ p[14].T)*(h2>0)
        dh1 = (dh2 @ p[12].T)*drop*(h1>0)
        dense = [z.T@dh1, dh1.sum(0), (h1*drop).T@dh2, dh2.sum(0),
                 h2.T@dmlp, dmlp.sum(0)]
        dz = np.split(dh1 @ p[10].T, [2*H+12], axis=1)
        core, read = [], []
        for i, dy in enumerate(dheads):
            x, mask, c = cache[i]
            read.extend([x.T@dy,dy.sum(0)])
            dx = (dy @ p[6+2*i].T + dz[i])*mask
            dh = np.repeat(dx[:,None,H:2*H]/base.v3.STEPS,base.v3.STEPS,axis=1)
            dh[:,-1] += dx[:,:H]
            core.extend(base.v3.backward(dh, c, inputs[i], p[3*i+1]))
        return loss, core+read+dense

    def predict(self, params, stats, inputs):
        x = base.v3.transform(inputs, stats)
        pred = self.forward(params, x)[:,:3]
        if not np.isfinite(pred).all():
            raise ValueError("Non-finite output")
        if self.name != "B":
            base.check_predictions(pred)
        return pred
