"""Unit tests for pinned student tokenizer loading in scripts/neuralese_data/student_tokenizers.py."""
import json

from scripts.neuralese_data.student_tokenizers import load_pinned_tokenizer


def test_tokenizers_backend_snapshot_fallback_preserves_serialized_fast_tokenizer(tmp_path):
    from tokenizers import Tokenizer, models, pre_tokenizers
    from transformers import PreTrainedTokenizerFast

    backend = Tokenizer(models.WordLevel({"[UNK]": 0, "hello": 1}, unk_token="[UNK]"))
    backend.pre_tokenizer = pre_tokenizers.Whitespace()
    original = PreTrainedTokenizerFast(tokenizer_object=backend, unk_token="[UNK]",
                                       bos_token="[BOS]", eos_token="[EOS]", pad_token="[PAD]",
                                       chat_template="{{ messages[0]['content'] }}")
    original.save_pretrained(tmp_path)
    config_path = tmp_path / "tokenizer_config.json"
    config = json.loads(config_path.read_text())
    config["tokenizer_class"] = "TokenizersBackend"
    config["clean_up_tokenization_spaces"] = False
    config["padding_side"] = "left"
    config["truncation_side"] = "left"
    config["model_max_length"] = 12345
    config_path.write_text(json.dumps(config))

    loaded = load_pinned_tokenizer(tmp_path)
    assert loaded.get_vocab() == original.get_vocab()
    assert loaded.all_special_tokens == original.all_special_tokens
    assert loaded.chat_template == original.chat_template
    assert loaded.encode("hello") == original.encode("hello")
    assert loaded.clean_up_tokenization_spaces is False
    assert loaded.padding_side == "left"
    assert loaded.truncation_side == "left"
    assert loaded.model_max_length == 12345


def test_tokenizers_backend_fallback_requires_exact_class_and_serialized_backend(tmp_path):
    from tokenizers import Tokenizer, models
    from transformers import PreTrainedTokenizerFast

    backend = Tokenizer(models.WordLevel({"[UNK]": 0, "hello": 1}, unk_token="[UNK]"))
    original = PreTrainedTokenizerFast(tokenizer_object=backend, unk_token="[UNK]")
    original.save_pretrained(tmp_path)
    config_path = tmp_path / "tokenizer_config.json"
    config = json.loads(config_path.read_text())
    config["tokenizer_class"] = "OtherBackend"
    config_path.write_text(json.dumps(config))
    try:
        load_pinned_tokenizer(tmp_path)
    except ValueError as exc:
        assert "OtherBackend" in str(exc)
    else:
        raise AssertionError("unknown tokenizer classes must not enter the compatibility fallback")

    config["tokenizer_class"] = "TokenizersBackend"
    config_path.write_text(json.dumps(config))
    (tmp_path / "tokenizer.json").unlink()
    try:
        load_pinned_tokenizer(tmp_path)
    except ValueError as exc:
        assert "TokenizersBackend" in str(exc)
    else:
        raise AssertionError("missing serialized backend must fail instead of falling back loosely")


def test_pinned_tokenizer_class_and_backend_are_checked_after_auto_load_success(tmp_path, monkeypatch):
    from tokenizers import Tokenizer, models
    from transformers import AutoTokenizer, PreTrainedTokenizerFast

    backend = Tokenizer(models.WordLevel({"[UNK]": 0, "hello": 1}, unk_token="[UNK]"))
    loaded = PreTrainedTokenizerFast(tokenizer_object=backend, unk_token="[UNK]")
    loaded.save_pretrained(tmp_path)
    config_path = tmp_path / "tokenizer_config.json"
    config = json.loads(config_path.read_text())
    config["tokenizer_class"] = "OtherBackend"
    config_path.write_text(json.dumps(config))
    monkeypatch.setattr(AutoTokenizer, "from_pretrained",
                        staticmethod(lambda *_args, **_kwargs: loaded))
    try:
        load_pinned_tokenizer(tmp_path)
    except ValueError as exc:
        assert "OtherBackend" in str(exc)
        assert "class mismatch" in str(exc)
    else:
        raise AssertionError("AutoTokenizer success must not bypass the exact configured class")

    config["tokenizer_class"] = "TokenizersBackend"
    config_path.write_text(json.dumps(config))
    other_backend = Tokenizer(models.WordLevel({"[UNK]": 0, "different": 1}, unk_token="[UNK]"))
    tmp_backend = tmp_path / "other-tokenizer.json"
    other_backend.save(str(tmp_backend))
    (tmp_path / "tokenizer.json").write_bytes(tmp_backend.read_bytes())
    try:
        load_pinned_tokenizer(tmp_path)
    except ValueError as exc:
        assert "differs from pinned tokenizer.json" in str(exc)
    else:
        raise AssertionError("matching wrapper class must not bypass a changed serialized backend")


def test_pretrained_fast_alias_is_held_to_the_exact_serialized_backend(tmp_path, monkeypatch):
    """Transformers 5.x aliases PreTrainedTokenizerFast to TokenizersBackend (Mellum's snapshot declares the former)."""
    from tokenizers import Tokenizer, models
    from transformers import AutoTokenizer, PreTrainedTokenizerFast

    backend = Tokenizer(models.WordLevel({"[UNK]": 0, "hello": 1}, unk_token="[UNK]"))
    loaded = PreTrainedTokenizerFast(tokenizer_object=backend, unk_token="[UNK]")
    loaded.save_pretrained(tmp_path)
    config_path = tmp_path / "tokenizer_config.json"
    config = json.loads(config_path.read_text())
    config["tokenizer_class"] = "PreTrainedTokenizerFast"
    config_path.write_text(json.dumps(config))
    assert load_pinned_tokenizer(tmp_path)("hello", add_special_tokens=False)["input_ids"] == [1]

    if PreTrainedTokenizerFast.__name__ == "TokenizersBackend":
        monkeypatch.setattr(AutoTokenizer, "from_pretrained", staticmethod(lambda *_args, **_kwargs: loaded))
        other_backend = Tokenizer(models.WordLevel({"[UNK]": 0, "different": 1}, unk_token="[UNK]"))
        other_backend.save(str(tmp_path / "tokenizer.json"))
        try:
            load_pinned_tokenizer(tmp_path)
        except ValueError as exc:
            assert "differs from pinned tokenizer.json" in str(exc)
        else:
            raise AssertionError("the alias must not bypass a changed serialized backend")
