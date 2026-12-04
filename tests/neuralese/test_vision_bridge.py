"""CPU-only unit tests for the projector-only Vision Bridge, alignment trainer, and data prep."""
from __future__ import annotations

import json
import math
import sys
from pathlib import Path
from types import SimpleNamespace

import pytest
import torch
import torch.nn.functional as F
from torch import nn

from natlang_neuralese.common.code_provenance import SCHEMA as PROVENANCE_SCHEMA
from natlang_neuralese.vision import (
    IMAGE_TOKEN_ID,
    VISION_BRIDGE_SCHEMA,
    VISION_END_TOKEN_ID,
    VISION_START_TOKEN_ID,
    Lfm3VisionBridge,
    Lfm3WithVisionBridge,
    count_image_tokens,
    load_image_tensor,
    patchify_image,
    preprocess_images,
    smart_resize,
    splice_image_features,
)
from natlang_neuralese.vision.align_projector import (
    AlignConfig,
    build_visual_chat_tokens,
    compute_alignment_loss,
    evaluate_visual_alignment,
    measure_text_invariance,
    render_bitmap_text_image,
    run_projector_alignment,
)


# ---- tiny CPU mocks --------------------------------------------------------------------------------------------------


class _TinyVisionLayer(nn.Module):
    def __init__(self, hidden: int) -> None:
        super().__init__()
        self.proj = nn.Linear(hidden, hidden, bias=False)

    def forward(self, x: torch.Tensor) -> torch.Tensor:
        return x + self.proj(x) * 0.1


class _TinyVisionTower(nn.Module):
    def __init__(self, patch_dim: int, hidden: int = 32, num_layers: int = 2) -> None:
        super().__init__()
        self.spatial_merge_size = 2
        self.patchifier = nn.Linear(patch_dim, hidden, bias=False)
        self.layers = nn.ModuleList([_TinyVisionLayer(hidden) for _ in range(num_layers)])

    def forward(self, pixel_values: torch.Tensor, grid_thw: torch.Tensor, return_dict: bool = True):
        h = self.patchifier(pixel_values.to(self.patchifier.weight.dtype))
        for layer in self.layers:
            h = layer(h.to(layer.proj.weight.dtype))
        return SimpleNamespace(last_hidden_state=h)


class _TinyProjector(nn.Module):
    def __init__(self, vision_hidden: int = 32, merge_size: int = 2, proj_hidden: int = 48, text_hidden: int = 64):
        super().__init__()
        self.downsample_factor = merge_size
        self.layer_norm = nn.LayerNorm(vision_hidden, eps=1e-6)
        self.linear_1 = nn.Linear(vision_hidden * (merge_size**2), proj_hidden, bias=True)
        self.act = nn.GELU()
        self.linear_2 = nn.Linear(proj_hidden, text_hidden, bias=True)

    def forward(self, image_features: torch.Tensor) -> torch.Tensor:
        h = self.layer_norm(image_features).reshape(-1, self.linear_1.in_features)
        return self.linear_2(self.act(self.linear_1(h)))


class _TinyCausalLM(nn.Module):
    def __init__(self, vocab_size: int = 256, hidden_size: int = 64) -> None:
        super().__init__()
        self.embed_tokens = nn.Embedding(vocab_size, hidden_size)
        self.block = nn.Linear(hidden_size, hidden_size, bias=False)
        self.lm_head = nn.Linear(hidden_size, vocab_size, bias=False)

    def get_input_embeddings(self) -> nn.Module:
        return self.embed_tokens

    def forward(
        self,
        input_ids: torch.LongTensor | None = None,
        inputs_embeds: torch.Tensor | None = None,
        attention_mask: torch.Tensor | None = None,
        position_ids: torch.Tensor | None = None,
        past_key_values=None,
        labels: torch.LongTensor | None = None,
        use_cache: bool | None = None,
        **kwargs,
    ):
        if inputs_embeds is None:
            inputs_embeds = self.embed_tokens(input_ids)
        h = F.silu(self.block(inputs_embeds.to(self.block.weight.dtype)))
        logits = self.lm_head(h)
        return SimpleNamespace(logits=logits)

    @torch.no_grad()
    def generate(self, input_ids=None, inputs_embeds=None, max_new_tokens: int = 4, **kwargs):
        cur_embeds = inputs_embeds if inputs_embeds is not None else self.embed_tokens(input_ids)
        generated: list[torch.Tensor] = []
        for _ in range(max_new_tokens):
            logits = self.forward(inputs_embeds=cur_embeds).logits[:, -1, :]
            next_tok = logits.argmax(dim=-1, keepdim=True)
            generated.append(next_tok)
            cur_embeds = torch.cat([cur_embeds, self.embed_tokens(next_tok)], dim=1)
        return torch.cat(generated, dim=1)


class _TinyTokenizer:
    bos_token_id = 1
    eos_token_id = 2
    pad_token_id = 0
    _specials = {
        "<|im_start|>": 3,
        "<|im_end|>": 2,
        "<think>": 4,
        "</think>": 5,
        "<|vision_start|>": 6,
        "<|vision_end|>": 7,
        "<|image|>": 8,
    }

    def convert_tokens_to_ids(self, tok: str) -> int:
        return self._specials.get(tok, -1)

    def encode(self, text: str, add_special_tokens: bool = False) -> list[int]:
        return [16 + (b % 200) for b in text.encode("utf-8")]

    def decode(self, ids, skip_special_tokens: bool = True) -> str:
        return " ".join(str(int(i)) for i in ids if not skip_special_tokens or int(i) >= 16)


def _make_tiny_bridge(
    *,
    image_token_id: int = 8,
    trainable_mode: str = "projector_only",
    train_vision_top_layers: int = 0,
    vision_dtype: torch.dtype = torch.bfloat16,
    projector_dtype: torch.dtype = torch.float32,
) -> tuple[Lfm3WithVisionBridge, _TinyTokenizer]:
    torch.manual_seed(7)
    patch_dim = 3 * 2 * 16 * 16
    cfg = SimpleNamespace(
        image_token_id=image_token_id,
        vision_start_token_id=6,
        vision_end_token_id=7,
        video_token_id=9,
        vision_config=SimpleNamespace(patch_size=16, spatial_merge_size=2, temporal_patch_size=2),
        text_config=SimpleNamespace(hidden_size=64),
    )
    vt = _TinyVisionTower(patch_dim=patch_dim, hidden=32, num_layers=2).to(dtype=vision_dtype)
    proj = _TinyProjector(vision_hidden=32, merge_size=2, proj_hidden=48, text_hidden=64).to(dtype=projector_dtype)
    bridge = Lfm3VisionBridge(
        vt,
        proj,
        cfg,
        base_vl_model="mock/LFM3-VL-tiny",
        trainable_mode=trainable_mode,
        train_vision_top_layers=train_vision_top_layers,
        projector_dtype=projector_dtype,
    )
    lm = _TinyCausalLM(vocab_size=256, hidden_size=64).to(dtype=torch.bfloat16)
    return Lfm3WithVisionBridge(lm, bridge), _TinyTokenizer()


def _write_ppm(path: Path, rgb_chw: torch.Tensor) -> None:
    assert rgb_chw.dtype == torch.uint8 and rgb_chw.ndim == 3 and rgb_chw.shape[0] == 3
    _, h, w = rgb_chw.shape
    header = f"P6\n{w} {h}\n255\n".encode("ascii")
    payload = rgb_chw.permute(1, 2, 0).contiguous().numpy().tobytes()
    path.write_bytes(header + payload)


# ---- 1. smart_resize & patchify_image --------------------------------------------------------------------------------


def test_smart_resize_matches_lfm3_vl_formula():
    def reference_smart_resize(h: int, w: int, factor: int = 32, min_p: int = 65_536, max_p: int = 16_777_216):
        h_bar = round(h / factor) * factor
        w_bar = round(w / factor) * factor
        if h_bar * w_bar > max_p:
            beta = math.sqrt((h * w) / max_p)
            h_bar = max(factor, math.floor(h / beta / factor) * factor)
            w_bar = max(factor, math.floor(w / beta / factor) * factor)
        elif h_bar * w_bar < min_p:
            beta = math.sqrt(min_p / (h * w))
            h_bar = math.ceil(h * beta / factor) * factor
            w_bar = math.ceil(w * beta / factor) * factor
        return h_bar, w_bar

    cases = [
        (64, 64, 32, 65_536, 16_777_216),       # upscaled to min_pixels
        (480, 640, 32, 65_536, 16_777_216),     # in range
        (5000, 4000, 32, 65_536, 512 * 512),    # downscaled to max_pixels
        (1013, 463, 32, 65_536, 512 * 512),     # receipt aspect ratio
        (320, 1280, 32, 65_536, 256 * 256),     # wide banner
    ]
    for h, w, factor, min_p, max_p in cases:
        got = smart_resize(h, w, factor=factor, min_pixels=min_p, max_pixels=max_p)
        exp = reference_smart_resize(h, w, factor=factor, min_p=min_p, max_p=max_p)
        assert got == exp
        assert got[0] % factor == 0 and got[1] % factor == 0

    with pytest.raises(ValueError, match="aspect ratio"):
        smart_resize(10, 3000)
    with pytest.raises(ValueError, match="positive"):
        smart_resize(0, 100)


def test_patchify_image_exact_layout_and_normalization():
    # Use a 64x96 image already divisible by factor=32 so resize is a no-op and values match analytically.
    torch.manual_seed(0)
    img_u8 = torch.randint(0, 256, (3, 64, 96), dtype=torch.uint8)
    pv, grid = patchify_image(img_u8, do_resize=False)

    assert grid.tolist() == [[1, 4, 6]]
    assert pv.shape == (4 * 6, 3 * 2 * 16 * 16)
    assert count_image_tokens(grid, merge_size=2) == [6]

    # Compare bit-exact against the reference formula in image_processing_lfm3_vl.py.
    x = (img_u8.unsqueeze(0).float() * (1.0 / 255.0) - 0.5) / 0.5
    ref = x.reshape(1, 3, 2, 2, 16, 3, 2, 16).permute(0, 2, 5, 3, 6, 1, 4, 7)
    ref = ref.unsqueeze(6).expand(-1, -1, -1, -1, -1, -1, 2, -1, -1).reshape(24, 1536)
    assert torch.equal(pv, ref)

    # Heterogeneous multi-image preprocessing concatenates patches and stacks grids cleanly.
    img_a = torch.randint(0, 256, (3, 64, 64), dtype=torch.uint8)
    img_b = torch.randint(0, 256, (3, 96, 64), dtype=torch.uint8)
    pv_cat, grid_cat = preprocess_images([img_a, img_b], do_resize=False)
    assert grid_cat.tolist() == [[1, 4, 4], [1, 6, 4]]
    assert pv_cat.shape == (16 + 24, 1536)
    assert count_image_tokens(grid_cat) == [4, 6]


def test_load_image_tensor_ppm_and_bitmap_renderer(tmp_path: Path):
    bitmap = render_bitmap_text_image(["INVOICE #4821", "TOTAL: $1250.00"], height=128, width=256)
    assert bitmap.shape == (3, 128, 256) and bitmap.dtype == torch.uint8
    assert (bitmap == 0).any() and (bitmap == 255).any()

    ppm_path = tmp_path / "invoice.ppm"
    _write_ppm(ppm_path, bitmap)
    loaded = load_image_tensor(ppm_path)
    assert torch.equal(loaded, bitmap)


# ---- 2. splice_image_embeddings & zero-change text invariance --------------------------------------------------------


def test_splice_image_embeddings_exact_and_none_identity():
    torch.manual_seed(1)
    hidden = 16
    input_ids = torch.tensor(
        [
            [10, VISION_START_TOKEN_ID, IMAGE_TOKEN_ID, IMAGE_TOKEN_ID, VISION_END_TOKEN_ID, 20],
            [11, IMAGE_TOKEN_ID, 21, 22, 23, 24],
        ],
        dtype=torch.long,
    )
    inputs_embeds = torch.randn(2, 6, hidden, dtype=torch.bfloat16)
    image_features = torch.randn(3, hidden, dtype=torch.float32, requires_grad=True)

    # Bit-exact identity when image_features is None.
    unchanged = splice_image_features(input_ids, inputs_embeds, None, image_token_id=IMAGE_TOKEN_ID)
    assert unchanged is inputs_embeds
    assert (unchanged - inputs_embeds).abs().max().item() == 0.0

    # Exact replacement at IMAGE_TOKEN_ID positions, bit-exact elsewhere, with gradient flow.
    spliced = splice_image_features(input_ids, inputs_embeds, image_features, image_token_id=IMAGE_TOKEN_ID)
    mask = input_ids == IMAGE_TOKEN_ID
    assert torch.equal(spliced[~mask], inputs_embeds[~mask])
    assert torch.equal(spliced[mask], image_features.to(dtype=inputs_embeds.dtype))
    spliced.float().sum().backward()
    assert image_features.grad is not None and image_features.grad.abs().sum().item() > 0.0

    # Strict mismatch rejection.
    with pytest.raises(ValueError, match="placeholder count"):
        splice_image_features(input_ids, inputs_embeds, torch.randn(2, hidden), image_token_id=IMAGE_TOKEN_ID)
    with pytest.raises(ValueError, match="hidden dim"):
        splice_image_features(input_ids, inputs_embeds, torch.randn(3, hidden + 2), image_token_id=IMAGE_TOKEN_ID)


def test_bridge_splice_identity_and_text_invariance():
    wrapped, tok = _make_tiny_bridge()
    input_ids = torch.tensor([[1, 20, 21, 22, 23]], dtype=torch.long)
    embeds = wrapped.language_model.get_input_embeddings()(input_ids)

    out_embeds = wrapped.vision_bridge.splice_image_embeddings(input_ids, embeds, None, None)
    assert out_embeds is embeds

    with pytest.raises(ValueError, match="image_grid_thw"):
        wrapped.vision_bridge.splice_image_embeddings(input_ids, embeds, None, torch.tensor([[1, 4, 4]]))
    with pytest.raises(ValueError, match="without image_grid_thw"):
        wrapped.vision_bridge.splice_image_embeddings(input_ids, embeds, torch.randn(16, 1536), None)

    inv = measure_text_invariance(wrapped, tok, device="cpu", use_bf16_autocast=False)
    assert inv["bit_exact"] is True
    assert inv["max_text_logit_diff"] == 0.0


# ---- 3. Frozen-parameter & FP32 master-weight checks -----------------------------------------------------------------


def test_projector_only_freezing_and_fp32_master_weights():
    wrapped, _ = _make_tiny_bridge(trainable_mode="projector_only", train_vision_top_layers=0)
    wrapped.train(True)

    # Language backbone: 100% frozen & eval.
    assert not any(p.requires_grad for p in wrapped.language_model.parameters())
    assert wrapped.language_model.training is False

    # Vision tower: 100% frozen & eval.
    assert wrapped.vision_bridge.vision_tower_frozen is True
    assert not any(p.requires_grad for p in wrapped.vision_bridge.vision_tower.parameters())
    assert wrapped.vision_bridge.vision_tower.training is False

    # Projector: 100% trainable in FP32 master weights.
    proj_params = list(wrapped.vision_bridge.multi_modal_projector.parameters())
    assert len(proj_params) == 6
    assert all(p.requires_grad for p in proj_params)
    assert all(p.dtype == torch.float32 for p in proj_params)

    # Opt-in top vision layer unfreezing keeps earlier layers & language backbone frozen.
    wrapped_top, _ = _make_tiny_bridge(trainable_mode="projector_and_vision_top", train_vision_top_layers=1)
    assert not any(p.requires_grad for p in wrapped_top.language_model.parameters())
    assert not any(p.requires_grad for p in wrapped_top.vision_bridge.vision_tower.layers[0].parameters())
    assert all(p.requires_grad and p.dtype == torch.float32 for p in wrapped_top.vision_bridge.vision_tower.layers[1].parameters())
    assert wrapped_top.vision_bridge.trainable_mode == "projector_and_vision_top_1"


# ---- 4. 1-step alignment update, KL distillation, resume & language weight invariance --------------------------------


def test_one_step_projector_alignment_moves_projector_not_language(tmp_path: Path):
    wrapped, tok = _make_tiny_bridge()
    img_path = tmp_path / "sample.ppm"
    _write_ppm(img_path, render_bitmap_text_image(["TOTAL: $10.00"], height=64, width=64, scale=1, margin_x=4, margin_y=8))

    manifest_rows = [
        {"image_path": "sample.ppm", "prompt": "What is the total?", "answer": "$10.00", "task_type": "receipt_total_qa"},
        {"image_path": "sample.ppm", "prompt": "Read the amount.", "answer": "$10.00", "task_type": "receipt_total_qa"},
    ]
    train_manifest = tmp_path / "train.jsonl"
    eval_manifest = tmp_path / "eval.jsonl"
    train_manifest.write_text("\n".join(json.dumps(r) for r in manifest_rows) + "\n", encoding="utf-8")
    eval_manifest.write_text(json.dumps(manifest_rows[0]) + "\n", encoding="utf-8")

    lang_before = {k: v.detach().clone() for k, v in wrapped.language_model.state_dict().items()}
    vis_before = {k: v.detach().clone() for k, v in wrapped.vision_bridge.vision_tower.state_dict().items()}
    proj_before = {k: v.detach().clone() for k, v in wrapped.vision_bridge.multi_modal_projector.state_dict().items()}

    out_dir = tmp_path / "run"
    cfg = AlignConfig(
        train_manifest=str(train_manifest),
        eval_manifest=str(eval_manifest),
        out_dir=str(out_dir),
        max_steps=1,
        grad_accum=1,
        lr=1e-2,
        warmup_steps=0,
        eval_every=1,
        save_every=1,
        min_pixels=4096,
        max_pixels=64 * 64,
        max_seq_len=512,
        eval_max_examples=2,
        eval_gen_limit=1,
        max_new_tokens=4,
        device="cpu",
        no_bf16_autocast=True,
    )
    summary = run_projector_alignment(cfg, wrapped=wrapped, tokenizer=tok, target_policy_sha256="a" * 64)
    assert summary["final_step"] == 1
    assert summary["last_eval"]["text_invariance"]["bit_exact"] is True
    assert summary["last_eval"]["text_invariance"]["max_text_logit_diff"] == 0.0
    assert summary["last_eval"]["held_visual"]["evaluated"] == 1
    assert len(summary["last_eval"]["synthetic_invoice_sanity"]["cases"]) == 3

    # Language weights stayed bit-identical (max_diff == 0.0).
    for name, before in lang_before.items():
        after = wrapped.language_model.state_dict()[name]
        assert torch.equal(before, after), f"language parameter mutated: {name}"

    # Frozen vision tower weights stayed bit-identical (max_diff == 0.0).
    for name, before in vis_before.items():
        after = wrapped.vision_bridge.vision_tower.state_dict()[name]
        assert torch.equal(before, after), f"vision tower parameter mutated: {name}"

    # Projector weights actually updated.
    proj_diffs = [
        (wrapped.vision_bridge.multi_modal_projector.state_dict()[k] - v).abs().max().item()
        for k, v in proj_before.items()
    ]
    assert max(proj_diffs) > 0.0

    # Resume to step 2 succeeds on matching policy SHA and refuses mismatched policy SHA.
    cfg_resume = AlignConfig(**{**cfg.__dict__, "resume": True, "max_steps": 2, "eval_every": 2, "save_every": 2})
    summary2 = run_projector_alignment(cfg_resume, wrapped=wrapped, tokenizer=tok, target_policy_sha256="a" * 64)
    assert summary2["final_step"] == 2

    with pytest.raises(ValueError, match="refusing resume across target policies"):
        run_projector_alignment(cfg_resume, wrapped=wrapped, tokenizer=tok, target_policy_sha256="b" * 64)


def test_alignment_loss_ce_online_kl_and_offline_topk_kl():
    torch.manual_seed(3)
    student = torch.randn(1, 8, 32, requires_grad=True)
    teacher = torch.randn(1, 8, 32)
    labels = torch.tensor([[-100, -100, -100, -100, 5, 7, 9, 2]], dtype=torch.long)

    # CE + online full KL
    loss_on, m_on = compute_alignment_loss(
        student, labels, teacher_logits=teacher, ce_weight=1.0, kl_weight=0.5, kl_temperature=2.0, kl_topk=0
    )
    assert m_on["ce_loss"] > 0.0 and m_on["kl_loss"] > 0.0 and m_on["supervised_tokens"] == 4.0
    loss_on.backward()
    assert student.grad is not None and student.grad.abs().sum().item() > 0.0

    # CE + offline top-K KL
    student2 = student.detach().clone().requires_grad_(True)
    shift_t = teacher[:, :-1, :][labels[:, 1:] != -100]
    topk_lp, topk_ids = torch.topk(F.log_softmax(shift_t, dim=-1), k=8, dim=-1)
    loss_off, m_off = compute_alignment_loss(
        student2,
        labels,
        teacher_topk_ids=topk_ids,
        teacher_topk_logprobs=topk_lp,
        ce_weight=1.0,
        kl_weight=0.5,
        kl_temperature=1.0,
    )
    assert m_off["kl_loss"] >= 0.0
    loss_off.backward()
    assert student2.grad is not None and student2.grad.abs().sum().item() > 0.0


def test_build_visual_chat_tokens_masks_prompt_and_empty_think():
    tok = _TinyTokenizer()
    input_ids, labels, prompt_len = build_visual_chat_tokens(
        tok,
        prompt="Read total",
        num_image_tokens=4,
        answer="$42.00",
        image_token_id=8,
        vision_start_token_id=6,
        vision_end_token_id=7,
    )
    assert input_ids.count(8) == 4
    assert all(lbl == -100 for lbl in labels[:prompt_len])
    assert labels[prompt_len:] == input_ids[prompt_len:]
    # Empty <think></think> tokens (4, 5) sit strictly in the masked prompt, never in targets.
    assert input_ids[prompt_len - 2 : prompt_len] == [4, 5]
    assert 4 not in labels[prompt_len:] and 5 not in labels[prompt_len:]


# ---- 5. vision-bridge.pt save/load provenance round-trip -------------------------------------------------------------


def test_vision_bridge_checkpoint_provenance_roundtrip(tmp_path: Path):
    wrapped_a, _ = _make_tiny_bridge()
    wrapped_b, _ = _make_tiny_bridge()

    # Mutate bridge A projector weights so A != B before save.
    with torch.no_grad():
        for p in wrapped_a.vision_bridge.multi_modal_projector.parameters():
            p.add_(0.25)

    ckpt_path = tmp_path / "vision-bridge.pt"
    policy_sha = "0123456789abcdef" * 4
    saved_meta = wrapped_a.vision_bridge.save_checkpoint(
        ckpt_path,
        target_policy_sha256=policy_sha,
        step=123,
        save_dtype=torch.float32,
        extra_metadata={"note": "unit-test"},
    )
    assert saved_meta["schema"] == VISION_BRIDGE_SCHEMA
    assert saved_meta["code_provenance"]["schema"] == PROVENANCE_SCHEMA
    assert saved_meta["base_vl_model"] == "mock/LFM3-VL-tiny"
    assert saved_meta["target_policy_sha256"] == policy_sha
    assert saved_meta["trainable_mode"] == "projector_only"
    assert saved_meta["step"] == 123

    # Strict policy SHA refusal works.
    with pytest.raises(ValueError, match="target_policy_sha256 mismatch"):
        wrapped_b.vision_bridge.load_checkpoint(
            ckpt_path, expected_policy_sha256="f" * 64, strict_policy_sha=True
        )

    # Matching load restores exact weights while preserving FP32 master dtype.
    loaded_meta = wrapped_b.vision_bridge.load_checkpoint(
        ckpt_path, expected_policy_sha256=policy_sha, strict_policy_sha=True
    )
    assert loaded_meta["step"] == 123
    assert loaded_meta["metadata"] == {"note": "unit-test"}
    for name, pa in wrapped_a.vision_bridge.multi_modal_projector.named_parameters():
        pb = dict(wrapped_b.vision_bridge.multi_modal_projector.named_parameters())[name]
        assert pb.dtype == torch.float32
        assert torch.equal(pa, pb)


def test_vision_bridge_encode_image_serving_payload(tmp_path: Path):
    wrapped, _ = _make_tiny_bridge(trainable_mode="frozen")
    bridge = wrapped.vision_bridge

    img_a = tmp_path / "a.ppm"
    img_b = tmp_path / "b.ppm"
    _write_ppm(img_a, render_bitmap_text_image(["TOTAL: $10.00"], height=64, width=64, scale=1, margin_x=4, margin_y=8))
    _write_ppm(img_b, render_bitmap_text_image(["PAID: $99.50"], height=64, width=64, scale=1, margin_x=4, margin_y=8))

    out_a = bridge.encode_image(
        img_a.read_bytes(),
        mime_type="image/x-portable-pixmap",
        min_pixels=4096,
        max_pixels=64 * 64,
    )
    out_b = bridge.encode_image(
        img_b.read_bytes(),
        mime_type="image/x-portable-pixmap",
        min_pixels=4096,
        max_pixels=64 * 64,
    )

    assert out_a["kind"] == "vision_embeddings"
    assert out_a["vision_start_token_id"] == 6
    assert out_a["vision_end_token_id"] == 7
    assert out_a["image_token_id"] == 8
    assert out_a["grid_thw"] == (1, 4, 4)
    assert out_a["mime_type"] == "image/x-portable-pixmap"
    assert isinstance(out_a["embeddings"], torch.Tensor)
    assert out_a["embeddings"].shape == (4, 64)
    assert out_a["embeddings"].requires_grad is False
    assert torch.isfinite(out_a["embeddings"]).all()
    assert (out_a["embeddings"] - out_b["embeddings"]).abs().max().item() > 0.0

    with pytest.raises(ValueError, match="non-empty raw image bytes"):
        bridge.encode_image(b"")


# ---- 6. Dataset prep license enforcement & row builders (offline) ----------------------------------------------------


def test_prepare_data_license_gate_and_row_builders():
    scripts_vision = str(Path(__file__).resolve().parents[2] / "scripts" / "vision")
    if scripts_vision not in sys.path:
        sys.path.insert(0, scripts_vision)
    import prepare_projector_align_data as prep

    assert prep.detect_image_extension(b"\x89PNG\r\n\x1a\nrest") == ".png"
    assert prep.detect_image_extension(b"\xff\xd8\xff\xe0rest") == ".jpg"
    assert prep.detect_image_extension(b"RIFF0000WEBPrest") == ".webp"

    class _FakeApi:
        def __init__(self, lic, shards):
            self._lic = lic
            self._shards = shards

        def dataset_info(self, repo_id, files_metadata=False):
            return SimpleNamespace(
                gated=False,
                card_data=SimpleNamespace(to_dict=lambda: {"license": self._lic}),
                siblings=[SimpleNamespace(rfilename=s) for s in self._shards],
            )

    spec = prep.SOURCES["docvqa"]
    lic, tr, ev = prep.inspect_source_metadata(
        spec, _FakeApi("mit", ["data/train-00000.parquet", "data/validation-00000.parquet"])
    )
    assert lic == "mit" and len(tr) == 1 and len(ev) == 1

    with pytest.raises(RuntimeError, match="not in permissive allowlist"):
        prep.inspect_source_metadata(
            spec, _FakeApi("gpl-3.0", ["data/train-00000.parquet", "data/validation-00000.parquet"])
        )
    with pytest.raises(RuntimeError, match="declares no license"):
        prep.inspect_source_metadata(
            spec, _FakeApi(None, ["data/train-00000.parquet", "data/validation-00000.parquet"])
        )

    doc_rows = prep._rows_from_docvqa(
        {
            "question_id": 42,
            "question": "What is the date?",
            "answers": ["2021-01-01", "Jan 1, 2021"],
            "other_metadata": {"ucsf_document_id": "abcd0001"},
        },
        image_sha="a" * 64,
        rel_path="images/docvqa/aaaa.png",
        split_name="train",
        row_idx=0,
        verified_license="mit",
    )
    assert len(doc_rows) == 1 and doc_rows[0]["source_doc_id"] == "docvqa:abcd0001"
