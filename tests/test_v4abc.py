import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]/"training"/"v4abc"))
from models import Trial, base, np


class ArchitectureTests(unittest.TestCase):
    def test_both_mlp_gradients(self):
        for name in "BC":
            model = Trial(name,2026)
            rng = np.random.default_rng(15)
            x = [rng.normal(size=(9,16,d)) for d in (13,10)] + [rng.normal(size=(9,23))]
            y = np.array([2.6,3.4,4.5])
            p = [z.astype(float) for z in model.initialize(rng,3.6)]
            _, grads = model.forward(p,x,y)
            self.assertEqual(len(p),len(grads))
            eps = 1.e-6
            for j,(a,grad) in enumerate(zip(p,grads)):
                for _ in range(2):
                    d = rng.normal(size=a.shape)
                    d /= np.linalg.norm(d)
                    orig = a.copy()
                    a[:] = orig+eps*d
                    plus = model.forward(p,x,y)[0]
                    a[:] = orig-eps*d
                    minus = model.forward(p,x,y)[0]
                    a[:] = orig
                    self.assertAlmostEqual((plus-minus)/(2*eps), (d*grad).sum(), places=6,
                                           msg=f"{name} parameter {j}")

    def test_shared_rng_and_heads(self):
        x = [np.ones((5,16,d)) for d in (13,10)] + [np.ones((5,23))]
        probes = []
        for name in "ABC":
            rng = np.random.default_rng(55)
            m = Trial(name,55)
            p = m.initialize(rng,3.6)
            m.forward(p,x,np.array([3.,4.]),rng)
            probes.append((m.forward(p,x)[:,:2],rng.random()))
        for head, next_draw in probes[1:]:
            np.testing.assert_allclose(probes[0][0],head)
            self.assertEqual(next_draw,probes[0][1])
