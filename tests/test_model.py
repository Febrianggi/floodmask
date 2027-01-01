"""Model wrapper, tested with a tiny ONNX file instead of the trained network."""
import json

import numpy as np
import pytest

pytest.importorskip("onnxruntime")
onnx = pytest.importorskip("onnx")
from onnx import TensorProto, helper as h

import floodmask as fm


@pytest.fixture
def model(tmp_path):
    """Probability = sigmoid of minus the scaled VH value: dark means water."""
    g = h.make_graph(
        [
            h.make_node("Slice", ["image", "one", "two", "axis"], ["vh"]),
            h.make_node("Squeeze", ["vh", "axis"], ["vh2"]),
            h.make_node("Neg", ["vh2"], ["n"]),
            h.make_node("Sigmoid", ["n"], ["water"]),
        ],
        "tiny",
        [h.make_tensor_value_info("image", TensorProto.FLOAT, [None, 3, None, None])],
        [h.make_tensor_value_info("water", TensorProto.FLOAT, [None, None, None])],
        [h.make_tensor(n, TensorProto.INT64, [1], [v]) for n, v in (("one", 1), ("two", 2), ("axis", 1))],
    )
    m = h.make_model(g, opset_imports=[h.make_opsetid("", 17)], ir_version=8)
    settings = dict(mean=[-10, -17, 7], std=[4, 5, 3], filter=0, cut=0.6, min_pixels=20)
    h.set_model_props(m, {"floodmask": json.dumps(settings)})
    onnx.save(m, tmp_path / "tiny.onnx")
    return fm.Model(tmp_path / "tiny.onnx")


@pytest.mark.parametrize("shape", [(100, 700), (512, 512), (1100, 530)])
def test_tiles_give_the_same_answer_everywhere(model, shape):
    vh = np.random.default_rng(1).normal(-17, 5, shape).astype("f4")
    vh[3, 4] = np.nan
    p = model.probability(vh + 7, vh)
    np.testing.assert_allclose(p, 1 / (1 + np.exp(np.clip((vh + 17) / 5, -6, 6))), atol=1e-5)
    assert np.isnan(p[3, 4])


def test_water_uses_stored_settings(model):
    vh = np.full((200, 200), -10.0, "f4")
    vh[50:100, 50:100] = -25
    vh[10:12, 10:12] = -25  # 4 pixels, below min_pixels
    m = model.water(vh + 7, vh)
    assert m.sum() == 2500 and not m[10, 10]
    assert model.water(vh + 7, vh, min_pixels=0).sum() == 2504


def test_other_onnx_file_is_refused(model, tmp_path):
    m = onnx.load(tmp_path / "tiny.onnx")
    del m.metadata_props[:]
    onnx.save(m, tmp_path / "other.onnx")
    with pytest.raises(ValueError, match="not a floodmask model"):
        fm.Model(tmp_path / "other.onnx")


def test_shapes_must_match(model):
    with pytest.raises(ValueError, match="differ"):
        model.probability(np.zeros((4, 4)), np.zeros((4, 5)))
