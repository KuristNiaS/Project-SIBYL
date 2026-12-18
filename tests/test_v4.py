"""Numerical checks for the V4 gate, both readouts and ordinal loss."""
from pathlib import Path
import sys
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "training"))
import train_v4 as v4
import numpy as np


class GatedTests(unittest.TestCase):
    def test_continuous_voice_uses_only_observations_in_the_same_clip(self):
        voice = np.zeros((2, 16, 10))
        voice[0, [3, 6], 9] = 1
        voice[0, [3, 6], 0] = [-1, 2]
        voice[1, 8, 9] = 1
        voice[1, 8, 0] = 4
        alt = v4.continuous_voice(voice)
        np.testing.assert_array_equal(alt[0, :, 0], [-1, 2]*8)
        np.testing.assert_array_equal(alt[1, :, 0], [4]*16)
        np.testing.assert_array_equal(alt[:, :, 9], np.ones((2, 16)))

    def test_mixed_gradient(self):
        rng = np.random.default_rng(42)
        params = [x.astype(float) for x in v4.init(rng, 3.5)]
        inputs = [rng.normal(size=(8, 16, d)) for d in (13, 10)]
        inputs.append(rng.normal(size=(8, 23)))
        y = np.array([3.2, 4.1])
        _, grads = v4.forward(params, inputs, y)
        self.assertEqual(len(grads), len(params))
        eps = 1e-5
        for p, grad in zip(params, grads):
            direction = rng.normal(size=p.shape)
            direction /= np.linalg.norm(direction)
            orig = p.copy()
            p[:] = orig + eps*direction
            plus, _ = v4.forward(params, inputs, y)
            p[:] = orig - eps*direction
            minus, _ = v4.forward(params, inputs, y)
            p[:] = orig
            self.assertAlmostEqual(float((plus-minus)/(2*eps)), float((grad*direction).sum()), places=7)

    def test_controls_never_fit_normalization(self):
        rng = np.random.default_rng(12)
        x = [rng.random((5, 16, d)).astype("f") for d in (13, 10)]
        x.append(rng.random((5, 23)).astype("f"))
        y = np.array([3.2, np.nan, np.nan, np.nan, np.nan])
        params, stats = v4.fit(x, y, np.ones(5, bool), np.array([[1, 2, 3]]))
        for src, (mean, _) in zip(x[:2], stats):
            np.testing.assert_allclose(mean, src[:4].reshape(-1, src.shape[-1]).mean(0))
        v4.check_predictions(v4.forward(params, v4.v3.transform(x, stats)))
