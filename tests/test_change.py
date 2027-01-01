"""The model for before and after, tested with a tiny ONNX file instead of the trained network."""
import json

import numpy as np
import pytest

pytest.importorskip("onnxruntime")
onnx = pytest.importorskip("onnx")
from onnx import TensorProto, helper as h

import floodmask as fm

N = 64


@pytest.fixture
def model(tmp_path):
    """Flood = how much darker VV is than before, any water = how dark it is, both on a scale from 0 to 1."""
    ints = {"now": [0], "old": [2]}
    g = h.make_graph(
        [
            h.make_node("Gather", ["levels", "now"], ["a"], axis=1),
            h.make_node("Gather", ["levels", "old"], ["b"], axis=1),
            h.make_node("Sub", ["b", "a"], ["d"]),
            h.make_node("Div", ["d", "full"], ["flood"]),
            h.make_node("Div", ["a", "full"], ["bright"]),
            h.make_node("Sub", ["one", "bright"], ["dark"]),
            h.make_node("Concat", ["flood", "dark"], ["water"], axis=1),
        ],
        "tiny",
        [h.make_tensor_value_info("levels", TensorProto.FLOAT, [1, 6, N, N])],
        [h.make_tensor_value_info("water", TensorProto.FLOAT, [1, 2, N, N])],
        [*(h.make_tensor(k, TensorProto.INT64, [1], v) for k, v in ints.items()), h.make_tensor("full", TensorProto.FLOAT, [], [255.0]), h.make_tensor("one", TensorProto.FLOAT, [], [1.0])],
    )
    m = h.make_model(g, opset_imports=[h.make_opsetid("", 17)], ir_version=8)
    h.set_model_props(m, {"floodmask-change": json.dumps(dict(cut=[0.2, 0.6], limit=-13))})
    onnx.save(m, tmp_path / "tiny.onnx")
    return fm.ChangeModel(tmp_path / "tiny.onnx")


def level(db):
    return np.clip(np.rint((db + 35) / 0.17) + 1, 1, 255)


@pytest.mark.parametrize("shape", [(20, 30), (64, 64), (150, 90)])
def test_tiles_give_the_same_answer_everywhere(model, shape):
    rng = np.random.default_rng(1)
    now, old = rng.normal(-12, 3, shape).astype("f4"), rng.normal(-9, 3, shape).astype("f4")
    now[3, 4] = np.nan
    p = model.probability((now, now - 7), [(old, old - 7)], overlap=8)
    np.testing.assert_allclose(p[0], (level(old) - np.where(np.isnan(now), np.nan, level(now))) / 255, atol=1e-5)
    assert np.isnan(p[:, 3, 4]).all()


def test_flood_is_new_water_and_normal_water_is_not(model):
    now, old = np.full((80, 80), -8.0, "f4"), np.full((80, 80), -8.0, "f4")
    now[:40], old[:20] = -22, -22
    flood, normal = model.map((now, now), [(old, old)])
    assert flood[20:39].all() and not flood[:20].any() and not flood[40:].any()
    assert normal[:20].all() and not normal[20:].any()


def test_one_older_flood_does_not_count_as_normal(model):
    now, dry = np.full((64, 64), -22.0, "f4"), np.full((64, 64), -8.0, "f4")
    flood, _ = model.map((now, now), [(now, now), (dry, dry), (dry, dry)])
    assert flood.all()


def test_flood_must_be_dark_in_itself(model):
    now, old = np.full((64, 64), -11.0, "f4"), np.full((64, 64), 3.0, "f4")  # 14 dB darker than before, but not dark
    flood, _ = model.map((now, now), [(old, old)])
    assert not flood.any()
    now[10:20, 10:20] = -25
    flood, _ = model.map((now, now), [(old, old)])
    assert flood[11:19, 11:19].all() and not flood[30:].any()


def test_wrong_input_is_refused(model):
    a = np.zeros((64, 64), "f4")
    with pytest.raises(ValueError, match="one to three"):
        model.probability((a, a), [])
    with pytest.raises(ValueError, match="same shape"):
        model.probability((a, a), [(a[:10], a[:10])])
