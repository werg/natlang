"""The Natlang Compiler (`plans/NATLANG_COMPILER.md`).

``compiled_site``: a site compiles to the program tuner's stack (header native state + xs cores; Mode P), served as
stored by every engine. ``unified_head``: hindsight-kb's MemoryKVBank + AdapterReader over Z (Mode W, dynamic Stage-C
HKB research on the hindsight-kb decoder; imports hindsight-kb, so it is not imported here).
"""
from .collapse import COLLAPSE_SCHEMA, provenance_key
from .compiled_site import (COMPILED_SITE_SCHEMA, CompiledSite, CompiledSiteConfig, CompiledSiteHead,
                            compile_release, site_header, site_loss)
from .header_encoder import HeaderEncoder, HeaderEncoderConfig, default_lfm3_tap_layers
from .kb_distill import (
    KB_DISTILL_TEACHER_SCHEMA,
    KBDistillConfig,
    KBDistillEvalReport,
    KBDistillItem,
    KBDistillResult,
    KBDistillStepTelemetry,
    KBTeacherLogitSample,
    distill_compiled_site_from_kb_teacher,
    evaluate_kb_distillation,
    kb_teacher_distill_step,
    kb_teacher_kl_loss,
    load_kb_teacher_cache,
    save_kb_teacher_cache,
    validate_decoder_identity,
    validate_kb_teacher_sample,
)
from .librarian import LibrarianDecision, NatlangLibrarian, bayesian_merge_gaussians
from .native_query import (
    NativeExperienceProjector,
    NativeQueryProjector,
    distill_native_experience_projector,
    distill_native_query_projector,
)
from .variational_kb import (
    VariationalKBConfig,
    gaussian_log_prob,
    kl_divergence,
    plackett_luce_log_prob,
    precision_confidence,
    reparameterize,
    sample_stochastic_retrieval,
)

__all__ = [
    "COLLAPSE_SCHEMA", "COMPILED_SITE_SCHEMA", "CompiledSite", "CompiledSiteConfig", "CompiledSiteHead",
    "HeaderEncoder", "HeaderEncoderConfig", "KB_DISTILL_TEACHER_SCHEMA", "KBDistillConfig",
    "KBDistillEvalReport", "KBDistillItem", "KBDistillResult", "KBDistillStepTelemetry", "KBTeacherLogitSample",
    "LibrarianDecision", "NatlangLibrarian", "NativeExperienceProjector",
    "NativeQueryProjector", "VariationalKBConfig", "bayesian_merge_gaussians", "compile_release",
    "default_lfm3_tap_layers", "distill_compiled_site_from_kb_teacher", "distill_native_experience_projector",
    "distill_native_query_projector", "evaluate_kb_distillation",
    "gaussian_log_prob", "kb_teacher_distill_step", "kb_teacher_kl_loss", "kl_divergence",
    "load_kb_teacher_cache", "plackett_luce_log_prob", "precision_confidence", "provenance_key",
    "reparameterize", "sample_stochastic_retrieval", "save_kb_teacher_cache", "site_header", "site_loss",
    "validate_decoder_identity", "validate_kb_teacher_sample",
]
