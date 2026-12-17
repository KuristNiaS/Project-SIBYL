"""Check both GRU branches and the joint readout using numerical gradients."""
from pathlib import Path
import sys
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "training"))
import train_v3 as v3
import numpy as np


class RecurrentTests(unittest.TestCase):
    def setUp(self):
        self.rng = np.random.default_rng(302)
        self.x = [self.rng.normal(size=(3, v3.STEPS, width)) for width in (13, 10)]
        self.x.append(self.rng.normal(size=(3, 23)))
        self.params = [a.astype(float) for a in v3.init(self.rng, 3.5)]

    def test_gradients(self):
        target = np.array([2.7, 3.4, 4.1])
        _, grad = v3.forward(self.params, self.x, target)
        eps = 1e-5
        for p, g in zip(self.params, grad):
            for _ in range(2):
                direction = self.rng.normal(size=p.shape)
                direction /= np.linalg.norm(direction)
                original = p.copy()
                p[:] = original + eps * direction
                plus, _ = v3.forward(self.params, self.x, target)
                p[:] = original - eps * direction
                minus, _ = v3.forward(self.params, self.x, target)
                p[:] = original
                self.assertAlmostEqual(float((plus-minus)/(2*eps)),float((g*direction).sum()),places=7)

    def test_no_scaling_from_held_out_actors(self):
        subset = np.array([True, True, False])
        inputs = [abs(x) for x in self.x]
        expected = v3.scales(inputs, subset)
        for x in inputs:
            x[2] = 1e8
        for a,b in zip(expected,v3.scales(inputs,subset)):
            np.testing.assert_allclose(a,b)
