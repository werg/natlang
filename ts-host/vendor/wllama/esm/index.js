var __defProp = Object.defineProperty;
var __defProps = Object.defineProperties;
var __getOwnPropDescs = Object.getOwnPropertyDescriptors;
var __getOwnPropSymbols = Object.getOwnPropertySymbols;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __propIsEnum = Object.prototype.propertyIsEnumerable;
var __knownSymbol = (name, symbol) => (symbol = Symbol[name]) ? symbol : Symbol.for("Symbol." + name);
var __defNormalProp = (obj, key, value) => key in obj ? __defProp(obj, key, { enumerable: true, configurable: true, writable: true, value }) : obj[key] = value;
var __spreadValues = (a, b) => {
  for (var prop in b || (b = {}))
    if (__hasOwnProp.call(b, prop))
      __defNormalProp(a, prop, b[prop]);
  if (__getOwnPropSymbols)
    for (var prop of __getOwnPropSymbols(b)) {
      if (__propIsEnum.call(b, prop))
        __defNormalProp(a, prop, b[prop]);
    }
  return a;
};
var __spreadProps = (a, b) => __defProps(a, __getOwnPropDescs(b));
var __publicField = (obj, key, value) => __defNormalProp(obj, typeof key !== "symbol" ? key + "" : key, value);
var __async = (__this, __arguments, generator) => {
  return new Promise((resolve, reject) => {
    var fulfilled = (value) => {
      try {
        step(generator.next(value));
      } catch (e) {
        reject(e);
      }
    };
    var rejected = (value) => {
      try {
        step(generator.throw(value));
      } catch (e) {
        reject(e);
      }
    };
    var step = (x) => x.done ? resolve(x.value) : Promise.resolve(x.value).then(fulfilled, rejected);
    step((generator = generator.apply(__this, __arguments)).next());
  });
};
var __await = function(promise, isYieldStar) {
  this[0] = promise;
  this[1] = isYieldStar;
};
var __asyncGenerator = (__this, __arguments, generator) => {
  var resume = (k, v, yes, no) => {
    try {
      var x = generator[k](v), isAwait = (v = x.value) instanceof __await, done = x.done;
      Promise.resolve(isAwait ? v[0] : v).then((y) => isAwait ? resume(k === "return" ? k : "next", v[1] ? { done: y.done, value: y.value } : y, yes, no) : yes({ value: y, done })).catch((e) => resume("throw", e, yes, no));
    } catch (e) {
      no(e);
    }
  }, method = (k) => it[k] = (x) => new Promise((yes, no) => resume(k, x, yes, no)), it = {};
  return generator = generator.apply(__this, __arguments), it[__knownSymbol("asyncIterator")] = () => it, method("next"), method("throw"), method("return"), it;
};
var __forAwait = (obj, it, method) => (it = obj[__knownSymbol("asyncIterator")]) ? it.call(obj) : (obj = obj[__knownSymbol("iterator")](), it = {}, method = (key, fn) => (fn = obj[key]) && (it[key] = (arg) => new Promise((yes, no, done) => (arg = fn.call(obj, arg), done = arg.done, Promise.resolve(arg.value).then((value) => yes({ value, done }), no)))), method("next"), method("return"), it);

// src/glue/messages.ts
var GLUE_VERSION = 1;
var GLUE_MESSAGE_PROTOTYPES = {
  "erro_evt": {
    "name": "erro_evt",
    "structName": "glue_msg_error",
    "className": "GlueMsgError",
    "fields": [
      {
        "type": "str",
        "name": "message",
        "isNullable": false
      }
    ]
  },
  "load_req": {
    "name": "load_req",
    "structName": "glue_msg_load_req",
    "className": "GlueMsgLoadReq",
    "fields": [
      {
        "type": "arr_str",
        "name": "model_paths",
        "isNullable": false
      },
      {
        "type": "str",
        "name": "mmproj_path",
        "isNullable": true
      },
      {
        "type": "bool",
        "name": "n_ctx_auto",
        "isNullable": false
      },
      {
        "type": "bool",
        "name": "use_mmap",
        "isNullable": false
      },
      {
        "type": "bool",
        "name": "use_mlock",
        "isNullable": false
      },
      {
        "type": "int",
        "name": "n_gpu_layers",
        "isNullable": false
      },
      {
        "type": "int",
        "name": "n_ctx",
        "isNullable": false
      },
      {
        "type": "int",
        "name": "n_threads",
        "isNullable": false
      },
      {
        "type": "str",
        "name": "model_alias",
        "isNullable": true
      },
      {
        "type": "int",
        "name": "log_level",
        "isNullable": true
      },
      {
        "type": "bool",
        "name": "embeddings",
        "isNullable": true
      },
      {
        "type": "bool",
        "name": "offload_kqv",
        "isNullable": true
      },
      {
        "type": "int",
        "name": "n_batch",
        "isNullable": true
      },
      {
        "type": "int",
        "name": "n_ubatch",
        "isNullable": true
      },
      {
        "type": "int",
        "name": "n_parallel",
        "isNullable": true
      },
      {
        "type": "str",
        "name": "pooling_type",
        "isNullable": true
      },
      {
        "type": "str",
        "name": "rope_scaling_type",
        "isNullable": true
      },
      {
        "type": "float",
        "name": "rope_freq_base",
        "isNullable": true
      },
      {
        "type": "float",
        "name": "rope_freq_scale",
        "isNullable": true
      },
      {
        "type": "float",
        "name": "yarn_ext_factor",
        "isNullable": true
      },
      {
        "type": "float",
        "name": "yarn_attn_factor",
        "isNullable": true
      },
      {
        "type": "float",
        "name": "yarn_beta_fast",
        "isNullable": true
      },
      {
        "type": "float",
        "name": "yarn_beta_slow",
        "isNullable": true
      },
      {
        "type": "int",
        "name": "yarn_orig_ctx",
        "isNullable": true
      },
      {
        "type": "str",
        "name": "cache_type_k",
        "isNullable": true
      },
      {
        "type": "str",
        "name": "cache_type_v",
        "isNullable": true
      },
      {
        "type": "bool",
        "name": "kv_unified",
        "isNullable": true
      },
      {
        "type": "bool",
        "name": "flash_attn",
        "isNullable": true
      },
      {
        "type": "bool",
        "name": "swa_full",
        "isNullable": true
      },
      {
        "type": "int",
        "name": "n_ctx_checkpoints",
        "isNullable": true
      },
      {
        "type": "int",
        "name": "checkpoint_min_step",
        "isNullable": true
      },
      {
        "type": "str",
        "name": "chat_template",
        "isNullable": true
      },
      {
        "type": "bool",
        "name": "jinja",
        "isNullable": true
      },
      {
        "type": "arr_str",
        "name": "default_template_kwargs_keys",
        "isNullable": true
      },
      {
        "type": "arr_str",
        "name": "default_template_kwargs_vals",
        "isNullable": true
      },
      {
        "type": "bool",
        "name": "reasoning",
        "isNullable": true
      },
      {
        "type": "int",
        "name": "image_min_tokens",
        "isNullable": true
      },
      {
        "type": "int",
        "name": "image_max_tokens",
        "isNullable": true
      },
      {
        "type": "bool",
        "name": "warmup",
        "isNullable": true
      },
      {
        "type": "bool",
        "name": "no_kv_offload",
        "isNullable": true
      },
      {
        "type": "bool",
        "name": "mmproj_offload",
        "isNullable": true
      },
      {
        "type": "bool",
        "name": "cont_batching",
        "isNullable": true
      },
      {
        "type": "int",
        "name": "n_keep",
        "isNullable": true
      },
      {
        "type": "bool",
        "name": "ctx_shift",
        "isNullable": true
      },
      {
        "type": "bool",
        "name": "cache_idle_slots",
        "isNullable": true
      },
      {
        "type": "int",
        "name": "n_cache_reuse",
        "isNullable": true
      },
      {
        "type": "arr_str",
        "name": "lora_paths",
        "isNullable": true
      },
      {
        "type": "arr_float",
        "name": "lora_scales",
        "isNullable": true
      },
      {
        "type": "bool",
        "name": "lora_init_without_apply",
        "isNullable": true
      },
      {
        "type": "bool",
        "name": "lora_per_sequence",
        "isNullable": true
      },
      {
        "type": "arr_str",
        "name": "shared_basis_paths",
        "isNullable": true
      },
      {
        "type": "str",
        "name": "visual_lora_path",
        "isNullable": true
      },
      {
        "type": "str",
        "name": "position_memory_path",
        "isNullable": true
      },
      {
        "type": "str",
        "name": "position_memory_scope",
        "isNullable": true
      },
      {
        "type": "int",
        "name": "position_memory_top_k",
        "isNullable": true
      },
      {
        "type": "float",
        "name": "position_memory_threshold",
        "isNullable": true
      },
      {
        "type": "arr_str",
        "name": "native_state_paths",
        "isNullable": true
      },
      {
        "type": "str",
        "name": "spec_draft_model",
        "isNullable": true
      },
      {
        "type": "int",
        "name": "spec_draft_ngl",
        "isNullable": true
      },
      {
        "type": "int",
        "name": "spec_draft_n_max",
        "isNullable": true
      },
      {
        "type": "int",
        "name": "spec_draft_n_min",
        "isNullable": true
      },
      {
        "type": "float",
        "name": "spec_draft_p_min",
        "isNullable": true
      },
      {
        "type": "int",
        "name": "spec_draft_threads",
        "isNullable": true
      },
      {
        "type": "int",
        "name": "spec_draft_threads_batch",
        "isNullable": true
      },
      {
        "type": "arr_str",
        "name": "kv_overrides_keys",
        "isNullable": true
      },
      {
        "type": "arr_str",
        "name": "kv_overrides_vals",
        "isNullable": true
      },
      {
        "type": "int",
        "name": "reasoning_budget_tokens",
        "isNullable": true
      },
      {
        "type": "str",
        "name": "reasoning_budget_message",
        "isNullable": true
      },
      {
        "type": "str",
        "name": "reasoning_format",
        "isNullable": true
      },
      {
        "type": "bool",
        "name": "skip_chat_parsing",
        "isNullable": true
      },
      {
        "type": "bool",
        "name": "prefill_assistant",
        "isNullable": true
      }
    ]
  },
  "load_res": {
    "name": "load_res",
    "structName": "glue_msg_load_res",
    "className": "GlueMsgLoadRes",
    "fields": [
      {
        "type": "bool",
        "name": "success",
        "isNullable": false
      },
      {
        "type": "int",
        "name": "n_ctx",
        "isNullable": false
      },
      {
        "type": "int",
        "name": "n_batch",
        "isNullable": false
      },
      {
        "type": "int",
        "name": "n_ubatch",
        "isNullable": false
      },
      {
        "type": "int",
        "name": "n_vocab",
        "isNullable": false
      },
      {
        "type": "int",
        "name": "n_ctx_train",
        "isNullable": false
      },
      {
        "type": "int",
        "name": "n_embd",
        "isNullable": false
      },
      {
        "type": "int",
        "name": "n_layer",
        "isNullable": false
      },
      {
        "type": "arr_str",
        "name": "metadata_key",
        "isNullable": false
      },
      {
        "type": "arr_str",
        "name": "metadata_val",
        "isNullable": false
      },
      {
        "type": "int",
        "name": "token_bos",
        "isNullable": false
      },
      {
        "type": "int",
        "name": "token_eos",
        "isNullable": false
      },
      {
        "type": "int",
        "name": "token_eot",
        "isNullable": false
      },
      {
        "type": "arr_int",
        "name": "list_tokens_eog",
        "isNullable": false
      },
      {
        "type": "bool",
        "name": "add_bos_token",
        "isNullable": false
      },
      {
        "type": "bool",
        "name": "add_eos_token",
        "isNullable": false
      },
      {
        "type": "bool",
        "name": "has_encoder",
        "isNullable": false
      },
      {
        "type": "int",
        "name": "token_decoder_start",
        "isNullable": false
      },
      {
        "type": "str",
        "name": "media_marker",
        "isNullable": false
      },
      {
        "type": "bool",
        "name": "has_image_input",
        "isNullable": false
      },
      {
        "type": "bool",
        "name": "has_audio_input",
        "isNullable": false
      }
    ]
  },
  "cmpl_req": {
    "name": "cmpl_req",
    "structName": "glue_msg_completion_req",
    "className": "GlueMsgCompletionReq",
    "fields": [
      {
        "type": "bool",
        "name": "is_chat",
        "isNullable": false
      },
      {
        "type": "str",
        "name": "data_json",
        "isNullable": false
      },
      {
        "type": "arr_raw",
        "name": "files",
        "isNullable": false
      }
    ]
  },
  "cmpl_res": {
    "name": "cmpl_res",
    "structName": "glue_msg_completion_res",
    "className": "GlueMsgCompletionRes",
    "fields": [
      {
        "type": "bool",
        "name": "success",
        "isNullable": false
      },
      {
        "type": "int",
        "name": "req_id",
        "isNullable": false
      }
    ]
  },
  "embd_req": {
    "name": "embd_req",
    "structName": "glue_msg_embedding_req",
    "className": "GlueMsgEmbeddingReq",
    "fields": [
      {
        "type": "str",
        "name": "data_json",
        "isNullable": false
      },
      {
        "type": "arr_raw",
        "name": "files",
        "isNullable": false
      }
    ]
  },
  "embd_res": {
    "name": "embd_res",
    "structName": "glue_msg_embedding_res",
    "className": "GlueMsgEmbeddingRes",
    "fields": [
      {
        "type": "bool",
        "name": "success",
        "isNullable": false
      },
      {
        "type": "int",
        "name": "req_id",
        "isNullable": false
      }
    ]
  },
  "rrnk_req": {
    "name": "rrnk_req",
    "structName": "glue_msg_rerank_req",
    "className": "GlueMsgRerankReq",
    "fields": [
      {
        "type": "str",
        "name": "data_json",
        "isNullable": false
      }
    ]
  },
  "rrnk_res": {
    "name": "rrnk_res",
    "structName": "glue_msg_rerank_res",
    "className": "GlueMsgRerankRes",
    "fields": [
      {
        "type": "bool",
        "name": "success",
        "isNullable": false
      },
      {
        "type": "int",
        "name": "req_id",
        "isNullable": false
      }
    ]
  },
  "sys1_req": {
    "name": "sys1_req",
    "structName": "glue_msg_systemone_req",
    "className": "GlueMsgSystemoneReq",
    "fields": [
      {
        "type": "str",
        "name": "data_json",
        "isNullable": false
      }
    ]
  },
  "sys1_res": {
    "name": "sys1_res",
    "structName": "glue_msg_systemone_res",
    "className": "GlueMsgSystemoneRes",
    "fields": [
      {
        "type": "bool",
        "name": "success",
        "isNullable": false
      },
      {
        "type": "int",
        "name": "req_id",
        "isNullable": false
      }
    ]
  },
  "scor_req": {
    "name": "scor_req",
    "structName": "glue_msg_score_req",
    "className": "GlueMsgScoreReq",
    "fields": [
      {
        "type": "str",
        "name": "data_json",
        "isNullable": false
      }
    ]
  },
  "scor_res": {
    "name": "scor_res",
    "structName": "glue_msg_score_res",
    "className": "GlueMsgScoreRes",
    "fields": [
      {
        "type": "bool",
        "name": "success",
        "isNullable": false
      },
      {
        "type": "int",
        "name": "req_id",
        "isNullable": false
      }
    ]
  },
  "slot_req": {
    "name": "slot_req",
    "structName": "glue_msg_slots_req",
    "className": "GlueMsgSlotsReq",
    "fields": [
      {
        "type": "int",
        "name": "id_slot",
        "isNullable": false
      },
      {
        "type": "str",
        "name": "action",
        "isNullable": false
      },
      {
        "type": "str",
        "name": "filename",
        "isNullable": false
      }
    ]
  },
  "slot_res": {
    "name": "slot_res",
    "structName": "glue_msg_slots_res",
    "className": "GlueMsgSlotsRes",
    "fields": [
      {
        "type": "bool",
        "name": "success",
        "isNullable": false
      },
      {
        "type": "int",
        "name": "req_id",
        "isNullable": false
      }
    ]
  },
  "nsta_req": {
    "name": "nsta_req",
    "structName": "glue_msg_native_state_req",
    "className": "GlueMsgNativeStateReq",
    "fields": [
      {
        "type": "str",
        "name": "action",
        "isNullable": false
      },
      {
        "type": "str",
        "name": "id",
        "isNullable": false
      },
      {
        "type": "str",
        "name": "filename",
        "isNullable": false
      }
    ]
  },
  "nsta_res": {
    "name": "nsta_res",
    "structName": "glue_msg_native_state_res",
    "className": "GlueMsgNativeStateRes",
    "fields": [
      {
        "type": "bool",
        "name": "success",
        "isNullable": false
      },
      {
        "type": "int",
        "name": "req_id",
        "isNullable": false
      },
      {
        "type": "str",
        "name": "meta_json",
        "isNullable": false
      }
    ]
  },
  "ninf_req": {
    "name": "ninf_req",
    "structName": "glue_msg_neuralese_info_req",
    "className": "GlueMsgNeuraleseInfoReq",
    "fields": []
  },
  "ninf_res": {
    "name": "ninf_res",
    "structName": "glue_msg_neuralese_info_res",
    "className": "GlueMsgNeuraleseInfoRes",
    "fields": [
      {
        "type": "bool",
        "name": "success",
        "isNullable": false
      },
      {
        "type": "str",
        "name": "data_json",
        "isNullable": false
      }
    ]
  },
  "nswt_req": {
    "name": "nswt_req",
    "structName": "glue_msg_native_state_write_text_req",
    "className": "GlueMsgNativeStateWriteTextReq",
    "fields": [
      {
        "type": "str",
        "name": "data_json",
        "isNullable": false
      }
    ]
  },
  "nswt_res": {
    "name": "nswt_res",
    "structName": "glue_msg_native_state_write_text_res",
    "className": "GlueMsgNativeStateWriteTextRes",
    "fields": [
      {
        "type": "bool",
        "name": "success",
        "isNullable": false
      },
      {
        "type": "int",
        "name": "req_id",
        "isNullable": false
      }
    ]
  },
  "nscp_req": {
    "name": "nscp_req",
    "structName": "glue_msg_native_state_capture_req",
    "className": "GlueMsgNativeStateCaptureReq",
    "fields": [
      {
        "type": "str",
        "name": "data_json",
        "isNullable": false
      }
    ]
  },
  "nscp_res": {
    "name": "nscp_res",
    "structName": "glue_msg_native_state_capture_res",
    "className": "GlueMsgNativeStateCaptureRes",
    "fields": [
      {
        "type": "bool",
        "name": "success",
        "isNullable": false
      },
      {
        "type": "int",
        "name": "req_id",
        "isNullable": false
      }
    ]
  },
  "pmem_req": {
    "name": "pmem_req",
    "structName": "glue_msg_position_memory_req",
    "className": "GlueMsgPositionMemoryReq",
    "fields": [
      {
        "type": "str",
        "name": "action",
        "isNullable": false
      },
      {
        "type": "str",
        "name": "path",
        "isNullable": true
      },
      {
        "type": "str",
        "name": "scope",
        "isNullable": true
      },
      {
        "type": "int",
        "name": "top_k",
        "isNullable": true
      },
      {
        "type": "float",
        "name": "threshold",
        "isNullable": true
      },
      {
        "type": "bool",
        "name": "enabled",
        "isNullable": true
      }
    ]
  },
  "pmem_res": {
    "name": "pmem_res",
    "structName": "glue_msg_position_memory_res",
    "className": "GlueMsgPositionMemoryRes",
    "fields": [
      {
        "type": "bool",
        "name": "success",
        "isNullable": false
      },
      {
        "type": "str",
        "name": "data_json",
        "isNullable": false
      }
    ]
  },
  "tmpl_req": {
    "name": "tmpl_req",
    "structName": "glue_msg_apply_template_req",
    "className": "GlueMsgApplyTemplateReq",
    "fields": [
      {
        "type": "str",
        "name": "data_json",
        "isNullable": false
      }
    ]
  },
  "tmpl_res": {
    "name": "tmpl_res",
    "structName": "glue_msg_apply_template_res",
    "className": "GlueMsgApplyTemplateRes",
    "fields": [
      {
        "type": "bool",
        "name": "success",
        "isNullable": false
      },
      {
        "type": "str",
        "name": "prompt",
        "isNullable": false
      }
    ]
  },
  "gres_req": {
    "name": "gres_req",
    "structName": "glue_msg_get_result_req",
    "className": "GlueMsgGetResultReq",
    "fields": [
      {
        "type": "int",
        "name": "req_id",
        "isNullable": false
      }
    ]
  },
  "gres_res": {
    "name": "gres_res",
    "structName": "glue_msg_get_result_res",
    "className": "GlueMsgGetResultRes",
    "fields": [
      {
        "type": "bool",
        "name": "success",
        "isNullable": false
      },
      {
        "type": "bool",
        "name": "has_more",
        "isNullable": false
      },
      {
        "type": "bool",
        "name": "is_error",
        "isNullable": false
      },
      {
        "type": "str",
        "name": "data_json",
        "isNullable": false
      }
    ]
  },
  "cncl_req": {
    "name": "cncl_req",
    "structName": "glue_msg_cancel_req",
    "className": "GlueMsgCancelReq",
    "fields": [
      {
        "type": "int",
        "name": "req_id",
        "isNullable": false
      }
    ]
  },
  "cncl_res": {
    "name": "cncl_res",
    "structName": "glue_msg_cancel_res",
    "className": "GlueMsgCancelRes",
    "fields": [
      {
        "type": "bool",
        "name": "success",
        "isNullable": false
      }
    ]
  },
  "tbop_req": {
    "name": "tbop_req",
    "structName": "glue_msg_test_backend_ops_req",
    "className": "GlueMsgTestBackendOpsReq",
    "fields": [
      {
        "type": "arr_str",
        "name": "args",
        "isNullable": false
      }
    ]
  },
  "tbop_res": {
    "name": "tbop_res",
    "structName": "glue_msg_test_backend_ops_res",
    "className": "GlueMsgTestBackendOpsRes",
    "fields": [
      {
        "type": "int",
        "name": "retcode",
        "isNullable": false
      },
      {
        "type": "bool",
        "name": "success",
        "isNullable": false
      }
    ]
  }
};

// src/glue/glue.ts
var GLUE_MAGIC = new Uint8Array([71, 76, 85, 69]);
var GLUE_DTYPE_NULL = 0;
var GLUE_DTYPE_BOOL = 1;
var GLUE_DTYPE_INT = 2;
var GLUE_DTYPE_FLOAT = 3;
var GLUE_DTYPE_STRING = 4;
var GLUE_DTYPE_RAW = 5;
var GLUE_DTYPE_ARRAY_BOOL = 6;
var GLUE_DTYPE_ARRAY_INT = 7;
var GLUE_DTYPE_ARRAY_FLOAT = 8;
var GLUE_DTYPE_ARRAY_STRING = 9;
var GLUE_DTYPE_ARRAY_RAW = 10;
var TYPE_MAP = {
  str: GLUE_DTYPE_STRING,
  int: GLUE_DTYPE_INT,
  float: GLUE_DTYPE_FLOAT,
  bool: GLUE_DTYPE_BOOL,
  raw: GLUE_DTYPE_RAW,
  arr_str: GLUE_DTYPE_ARRAY_STRING,
  arr_int: GLUE_DTYPE_ARRAY_INT,
  arr_float: GLUE_DTYPE_ARRAY_FLOAT,
  arr_bool: GLUE_DTYPE_ARRAY_BOOL,
  arr_raw: GLUE_DTYPE_ARRAY_RAW,
  null: GLUE_DTYPE_NULL
};
function glueDeserialize(buf) {
  let offset = 0;
  const view = new DataView(buf.buffer);
  const readUint32 = () => {
    const value = view.getUint32(offset, true);
    offset += 4;
    return value;
  };
  const readInt32 = () => {
    const value = view.getInt32(offset, true);
    offset += 4;
    return value;
  };
  const readFloat = () => {
    const value = view.getFloat32(offset, true);
    offset += 4;
    return value;
  };
  const readBool = () => {
    return readUint32() !== 0;
  };
  const readString = (customLen) => {
    const length = customLen != null ? customLen : readUint32();
    const value = new TextDecoder().decode(buf.slice(offset, offset + length));
    offset += length;
    return value;
  };
  const readRaw = () => {
    const length = readUint32();
    const value = buf.slice(offset, offset + length);
    offset += length;
    return value;
  };
  const readArray = (readItem) => {
    const length = readUint32();
    const value = new Array(length);
    for (let i = 0; i < length; i++) {
      value[i] = readItem();
    }
    return value;
  };
  const readNull = () => null;
  const readField = (field) => {
    switch (field.type) {
      case "str":
        return readString();
      case "int":
        return readInt32();
      case "float":
        return readFloat();
      case "bool":
        return readBool();
      case "raw":
        return readRaw();
      case "arr_str":
        return readArray(readString);
      case "arr_int":
        return readArray(readInt32);
      case "arr_float":
        return readArray(readFloat);
      case "arr_bool":
        return readArray(readBool);
      case "arr_raw":
        return readArray(readRaw);
      case "null":
        return readNull();
    }
  };
  const magicValid = buf[0] === GLUE_MAGIC[0] && buf[1] === GLUE_MAGIC[1] && buf[2] === GLUE_MAGIC[2] && buf[3] === GLUE_MAGIC[3];
  offset += 4;
  if (!magicValid) {
    throw new Error("Invalid magic number");
  }
  const version = readUint32();
  if (version !== GLUE_VERSION) {
    throw new Error("Invalid version number");
  }
  const name = readString(8);
  const msgProto = GLUE_MESSAGE_PROTOTYPES[name];
  if (!msgProto) {
    throw new Error(`Unknown message name: ${name}`);
  }
  const output = { _name: name };
  for (const field of msgProto.fields) {
    const readType = readUint32();
    if (readType === GLUE_DTYPE_NULL) {
      if (!field.isNullable) {
        throw new Error(
          `${name}: Expect field ${field.name} to be non-nullable`
        );
      }
      output[field.name] = null;
      continue;
    }
    if (readType !== TYPE_MAP[field.type]) {
      throw new Error(
        `${name}: Expect field ${field.name} to have type ${field.type}`
      );
    }
    output[field.name] = readField(field);
  }
  return output;
}
function glueSerialize(msg) {
  const msgProto = GLUE_MESSAGE_PROTOTYPES[msg._name];
  if (!msgProto) {
    throw new Error(`Unknown message name: ${msg._name}`);
  }
  const bufs = [];
  const writeUint32 = (value) => {
    const buf = new ArrayBuffer(4);
    new DataView(buf).setUint32(0, value, true);
    bufs.push(new Uint8Array(buf));
  };
  const writeInt32 = (value) => {
    const buf = new ArrayBuffer(4);
    new DataView(buf).setInt32(0, value, true);
    bufs.push(new Uint8Array(buf));
  };
  const writeFloat = (value) => {
    const buf = new ArrayBuffer(4);
    new DataView(buf).setFloat32(0, value, true);
    bufs.push(new Uint8Array(buf));
  };
  const writeBool = (value) => {
    writeUint32(value ? 1 : 0);
  };
  const writeString = (value) => {
    const utf8 = new TextEncoder().encode(value);
    writeUint32(utf8.byteLength);
    bufs.push(utf8);
  };
  const writeRaw = (value) => {
    writeUint32(value.byteLength);
    bufs.push(value);
  };
  const writeArray = (value, writeItem) => {
    writeUint32(value.length);
    for (const item of value) {
      writeItem(item);
    }
  };
  const writeNull = () => {
  };
  bufs.push(GLUE_MAGIC);
  writeUint32(GLUE_VERSION);
  {
    const utf8 = new TextEncoder().encode(msg._name);
    bufs.push(utf8);
  }
  for (const field of msgProto.fields) {
    const val = msg[field.name];
    if (!field.isNullable && (val === null || val === void 0)) {
      throw new Error(
        `${msg._name}: Expect field ${field.name} to be non-nullable`
      );
    }
    if (val === null || val === void 0) {
      writeUint32(GLUE_DTYPE_NULL);
      continue;
    }
    writeUint32(TYPE_MAP[field.type]);
    switch (field.type) {
      case "str":
        writeString(val);
        break;
      case "int":
        writeInt32(val);
        break;
      case "float":
        writeFloat(val);
        break;
      case "bool":
        writeBool(val);
        break;
      case "raw":
        writeRaw(val);
        break;
      case "arr_str":
        writeArray(val, writeString);
        break;
      case "arr_int":
        writeArray(val, writeInt32);
        break;
      case "arr_float":
        writeArray(val, writeFloat);
        break;
      case "arr_bool":
        writeArray(val, writeBool);
        break;
      case "arr_raw":
        writeArray(val, writeRaw);
        break;
      case "null":
        writeNull();
        break;
    }
  }
  const totalLength = bufs.reduce((acc, buf) => acc + buf.byteLength, 0);
  const output = new Uint8Array(totalLength);
  let offset = 0;
  for (const buf of bufs) {
    output.set(buf, offset);
    offset += buf.byteLength;
  }
  return output;
}

// src/wasm/source-map.ts
var WASM_SOURCE_MAP = {
  "default": "H4sIAAAAAAAAA+S9WXPdRrYuWBFly1LJmimSoiZKoihAkmVxkMpFy6rBdvnUsV3lck1xTt1zM3IDib1RxCQksEk6bjC6I7pf+rH7rX9E/8SOjrVWJpAJJLC3VD63b8R9kbhzLSSmRObKNXzf5z/5yU/+n/s/+cn/dfUnP1kTqQzKuKhExiZ1nFRxxqJSiA/zQpS8ysvNTBz9bDpNE8YneVldT5KUTUtezFiQZ5U4rg4OgsndJOEpZ2keioRNuBQHB0EpeCVYJTKZl2dlFR4cPHv27GaQp2mesX/IPDs4ODV+ef55xoJjzqpZmR+t0988SfIAuhHHgSiqOM9WSACX2DZeoOsLQxanRXJBVmWcTVmUlymv7gZJXKgrS3IeivLgAP5XVyZvO24IHkTIsrxMb6krLMSUFbyUcLR+Mk9WjqZF/Zs4C78q87r4XiSCS3EmFWmQFlfpiST5lMVZJcqMJ3SVU1GxMj+SF1XPoMHD8BIKSyFnvBBsL7zfOzG+Hrr8uBIlTzYHrzzJS87S9ONJnoNW+2r0A4CLOBQnr+pMxtNMhJvxs2fPXn+VJfks5Vl2cABvhPFJzOZ7bGeXPT84mHAZB/imXrVqcNTBAZdSlBWLszkvY55VZ2RVJiI7h7cEl/Yh/pXWCUt5tWW8dDbnSQ2Dpdt0kR5HXgh6pU0H8OsSjQGRhSzgVTB7TxwX0S26z1nBS57Kg4OMiXQSspngITu8M/I0Kz69gi+yjiJRqrdov47d8CKOInzYMN4fLXyyUZLz6vU1utJpzcuQldS11caDN3VcirGLn1+yvhmunmYhyrSu1IOSAh5/UVf2de+HD/BC8evTw/azz14FM14+xVZ4gReaLjKeilXrbM1BN1CJhleUl0dw8eK44Fm4hpJY4puOp3VeSxzge8Yzr7MqTpoP6HRA4vlrzpP//T/+dcmRiTea8uLpJo1Mc4yFQlZlfvLIMfxOe22eT095HosjthteoXc2EdM4ozF3kbHwJONpHLCAy+q8HuuBfj945F7463f8ploRTb4y4Im43hsmMELo3NnkpBJy3XqAxo+V3qFlXl3vaGcVjzO57jwLO5yPzUmy4IHwfJz9ZuUVa4zDunFrcLKKouwMTdWPHDqnvTbPv0bTfSmY5KlgONav4AdqTrfXercRRfdG7qAUheDV9uB1xlnB8rpicSg9/6b7g52z6Rs+IDsE2Zaj+17T/jyPQ/poGatgpZvwhGeBYDyqRMniDObbV60CDJmrNArEkVrY2E64bkxQcJrmx0Nz5gpFEONztps8//7ooyhy6fmOeeu4gLWgliK88Y84+wc/OIjqLGC8nEqaHYtc3hvtGZ7WGvtLdhRnIfucJ8l3opR5xpO4OrmMd0nDBaerO9OkFqw6KYSyO+zfw6t7MBfB8KB8czi/2p/XxoYPr/I0DnpvYTe8Ozbm6kSsdA+BJe4KNprDedVcgVoD5b0gl9FZmRVlnFXRsvNkd7ZxzJO0sFQlz2SRS7HhMKPgbdZ7u8Z8tx/SYlKmEq/uTJnXWRidmYpKZPMbDlszRRPvN+2In4ugyksa3HjFdIWMcQm2CjuKqxmT8Q+io/JggQkKr3R4NPCqyp6BFXBw8IfJP0RQ/YZL8YoaPs/Tgi7itJV5/gcxPfNr9vKMV/ker/LYw0dxJCbTomYpP2yuZAIDewo2IxNZVZ6s2D2UJT/x/Ju04PLgEOycCRonMBpnuayuWgeILPT8jaGJ3/PXU87CkkUJDxgYIWD8BjyYiU/MeWbG5YxVfJKIV22LfvZhzkoBGq+qshavhydJeI74ER/OPf9spB7RmmMqhpniTn+GEJmsS8GCvM6qL95x1T9tZZ7/QUJjcEWdC0c5C/K04KUgExU2E8PGdJoLWKNolMt4muZx+F6ST6MPG/uW7YZnoqMyrsSa9dbU+5aiek/GWfRAjYUiLkQSZ2B4dFo83za/ilrOsLdfjj2KUFQ8hhleHIuy921PReX5F8Hke/16M8gzWW37V/sj7mb7AEoh66Q6OMANFViVKKvyQ5HFP4iSFQlP8131fC5Mp3XEIhjSh+LEmAt2QrUB4LKyR7hIi+rE8x/R59VsoL6Eb+Hg4NRu8Px/c+k9tmaLVkOPWJEWCQ8EPjwmk/yIFbyadRQvyGoSM9iS7bxMxD2XPW/NIS8Xmf0sLxkv1eyFjxVO86slZrc4i6vBuW1zZAlBA/q+9Xxxe1jlxlb1sefr8U+bY/zf81cctvuO2nuhOcT2w5tSlHNRsorLw4ODU+OX56+7Jin4nNbSKoX9S1KIEpaxKW27p9f7q1gUZQ/U5QczXrFUTluLXLd4/la7kynFVBzDVjKY0YOCwc3gQf2y96TjrKKdzsHgOhJn1eOnm/Dv629HhhpjdQZvKeZJ/IMItW8iL1mQFye4aqv3DgI42/sVz2ZqmpjwsoxF+dDcacSVSDubD2jy/LH3LQrp+efxMYosyEOxvXAvCgqvh1Y32PY6Vjfz05iI/9e4IFHIOIG/8cKemtcqK15WLgGMDkezcmQ4uxJvagEmr0MWzPLYLYFBW8XgEnJJufsqstx5zTw70c2P2lHLgnw6T/C1dds8/2olmawnaLKr3f6GtezAhkb95fm24QBDEaZ/08/Q/L3a/c7I+L2Mcy++5jnavI8WTRQszwTLo6vffPMt+/qv7QTh+d29ZSyZPOKr/dZSBGXPzN0Pr5s+HvQmzGJyBQVpYW80cxxnnn+p3dmySczl7RFn23/7rG8jLvFtqy/3qOSgYntHdsIPwpwVdRXcVZOaWvnxWz44kPCsRVnm5XyZ1RevmPQ331JfLzN0uVmdJGhwblljB5cTGEHwvpX5LD1fe4f08vxgZAjoj2rXeB3bm/a70Q6fzhJ0lsG7reK9K5Z6WKfFjTqLYSJiQVGBlTmVTNmwt60boNcOd0Ab2HPKokrqs4zJ2VRUAW17omJvl1U5i4qdl2NbLjLwHprfbCkybjuYsGl8+WjGx7q11Bk/7helYEdTmRwcfFeKoswDISW8t6L5VS3zznFfuvwQadWbEWJbd3vmFkPOYNpnSTw5ODDblQmjbUzl7qtT9NLpXxMc9DcaI4FXIhVZdXAgjkXQ+BmjOCEXrNuveIQLMXyUcHHvVWWcrqqnKJO8gkePk6L2rlVxKlgtG0N6znbDsfGb8vIQ3IQ7WgdnJfACFQkaNaduged/80/Zz/RxMTKdPJ8GLoYHXPYPHACTz9jQpSVsRz2cUsgizyQsGrRyn7oFnn+zHYhfHhflN3DFBwcZusWeLLMrY7E84p6vbV1RcRaKOSyneNlFElcM3/6N7sIVw5Yetihjb4juy/PvWq4ninkUAkzDN7g5H4ur/LdVxopqBrfMwMV9zOosyYPDlW4zNF6CQcaOZnEl0AW5OXJiXGluDyhwWFKkcpNOYHJgsBSAMavmvmhvo7eBawb/fbez6/CIl1PYFRS5fDxyz69eeVoKo843zV+99p72Gz3/3Fz7fm643Y7S86+oa9MnjeVFNBxwegE74pLaqGXK6h+1P8Hb8JF6EGEsC3xUoZBBu521mj3f9EPSkJvzBL4mX11YyWMpwjae12+53rkFcDMGFZkhMo8qlvJjnJjOqSU+qXs2yp7akIIRf6O/D4Hvo+RH2z3naynSfC467tbnqDbov5hztRmQM04H/NLagT/dhJ/0gzYfTzcxZPRUDeAil2THpiLNy5Nt8MYOx7dYmvDGnhIV+KmLulppg2jYGEVSVGcpesRDHY5MaibK6IY1k6n3iA/mniXB19eZKh6ZAxMdBp3Bim2ev0YPuuLTqQiNwbWBm8XWH57nh3VBc+4+3fXhnDxWLJTzfSPwnKcFeCNUKJn+brzSjZo8yYJZmWdoYd9xzGtxmtbo+tILU8Fh7FUUegkSnha2xwSve7NdAxmTeVntqTHyeUKeM7Sy//x79rtvv/tGbbhvq4k941U8Fwx9RgxtTjAzzjWh5Ue2z46HLMPZCH5HJUQ9Zrgi0IiGfeZPxXHxp2D3iF4Jrre2j6SVLfCR2IptdBDMhevWYAjFHOePsZVOBjOR8mddB0Uq0Us04KxwOLthDXuvyI+im4PLXClVKIyFcSr19gqNAOWWeGKOSimkjM00BLPV8x2uinlc3Wv+YnlRwaxsN3j+bRwW1v1ORUWbcM+/gMZmwaIgyaX4UFZllR+znf0Xn3xyvbPo0w5k2QBi1wnaih5aI14lR1Td35es/Vscupz1Abo2bodCFFKIQzbfx3HPqjxPlNdQ2h8KnmPbfL4VjrpKsDAuYTvAiyIh74k1jdCwQaNQlBUMJMzvgIDJeFpD3/12lrEILjd/omce3HlpL+epo9Xzr6rnUgr6RniSrCuXSJkfaVOvziSPxK/e3biUAUxYexi0SuUU/dKJwIm/FDC6BiSeT/N4UJwYbui98Hpn0PMAFtCx7zMTU16J6yoohqZFo9Xfcqs1Slbh4JYbVXBlA5VVY3MoWVTmKaur6JMzOPDDGzTNHfE5TXJFkNL0Jm+bE2AosIt29tuCoTHjWQYGBS/IeyornoUQcFaSC2olpf3Z2Vgy8abmyfWpGvb66eLEvK4c1zJG20pklaRvn2Y8mm9wK4DGhPHQ98MNyzAr87QA53lRiKwJ/rWezVJkoXY1ZNUFCpSXArOePjii8HnrfNvbTczQhOmZjyDGyrI81CZts0i262Nxwg7XbCntWXkpxgyKORkUN+Os6s9kcVa91psgMB82+84p/BBhrsAhcRWjA7IQQcwTWtevG7NLhMb8ET8UY2k6pYh2eV3l2gI0/w7yJIG5pCgFzqEhnUR6/s8Y7hKiOBE3f0Oz2Pd1ApEX45fn9we6upIpOQacA91W+cK0G8k4oklCG46yUl2Zy25HuNF3peAnExTVRz2zSbuQeHZyNBOlQP+mOK5KHlRL7Xepm96c1BjdLBVS8qnYQfssTvlUMOXwAAvz4ODULfD8nyb5VI3KGvdSTYIB/fS0OWuGazEwKY84WCEQ81aWh0xxFVDmalLjWuGMs01F9Z0xWh+7Xug/ZL7I/LEUnzjXrqnIwFZBPzN+75SlRpPotORpyssPmdq3wuCLcHQs81LEMcX7Ge4Nyhov3muOpItvZJ2Xpx2ZNPyNaI36HNY68iKXaFj+NK8rlS8zzwM+QatY5NOBPWXp+eeNINH1JrExikupp8jbA6+IcbDHb7g8J0EieHk5ykvBgxmDXRU84k2HXdBMCxGPk83eJNtpuIemXHMXYMwe8TKtC6b8phK2+CINipOLldRTD8StzkhYoaP17nPTcVlPCSBjBszGdu6lb/NNLSTcg/xpwcMX3ZlYVqXgqYofZVEOL6zT5Pm0Canygh2uNA8adwP0TOnDCOO548MAVXLv3OoZ7vrvUkz3VDicqQRO2RpHA5LW7Yo+vFRww0HRNIERbdsj9L/p/VEuW1jR6Ln7rtX0tN8I2YKuTbzn37LXBvsGzsFMPgNP9kBYtuBx+WosLNso3LR8m2oiwDHs+f/LMt86ZMwmccj0HmipCaJ70IBr+M7QpE2GyXXra9fBg9v9WRlGWkZr0RqaSzOehQlFE0qKhV5swlC8LFlGlqk4LtZdMwCMbOfHD2t3dV2kEJb8HO+oCcNqA8tcHascDckxk4GH4Uc4ROgpRHu7TC9GrmaXGdAGzQfNAFulP6jakTswqGyFL9/ajojKPKs60gfNUtV4Dzstnv/pO+4sIeZzpzuV2b9v2CMlFM1YOUfpIuBVpeX9TXnNdP+rbeGGY/dZCjQpb/YnD7ginP0WZ7zbUa1bvChMt6P180N4miWGX1jSHxpNgn88ODRslWeWZxHsfUahKDzFK68JToGy5/96aZMBTURHXt9tmgLA+caCWZ0d0tKhVrGndHV6ZlZfo36TneY7Q8/0SMTTWeUN7UCaxHR2yOLwWD4eUmym70b1ftdRBz4pCX9AGAgzTK9YEw+4s1VMsRLFBq2VOGTKtpAE9ku2R7MUU+wCZ0gehqWQ0o63o2E6EbJyLKI0d8Gpz6usZJ5NhV72KG5U5ayIRSD0yFWTEHpR6wn9vGLLeBj+yZ6jOtZsI1tkzVqK620IRYoqgJziBF19ZxncehXtPQI/pFrkyQuIHpJOm+f7oym8qUjZ7GRSxiGGmsbCUumMD+5f8aO9009BiLMQvCksqpNksztM6MtqQ6fn9DxTfYjRngySS0S4ZzhU6DWR01zZPA7JeF4OzyClbSgLszPv3LR2FeA9w7sTlSjldXskKHviKr7IjKVpUeb/QDP8rjuGQU+Vy8MpTobLTCAokfyYhXnKBnaFRrpCR1a823nAmYiD9a1P+KH2ocJAPs8YepxkXEXnldPuH3mcbXZMdnj3+vWVIoqP13F2bLIayQSFcfcnFPA6jHOWisT+8FrZgg/PVnyU5Nl0E//p+VMa0WvPH05DDXhR1aV4ujjIm+X0HXn+H80992PH6gWSBfdhKz62ywTID7x/cGCNwlkAj9hfYk14gwO1mx484xKjVhvdOA5MmLQubXXigTRYYswqLhsPfkeJwuS3etFQFociq+IoFuWaEga8kAzjqjjhSXulCXnFH1hrAWxLG0tW1kWRl5UIt/uhM60C1opOK13vLysnOIENpheAaX5GHBfpTvS+OC52o887iQ+FCOqEYkxhyaOqnxrR1fD82/bEc2r+9Pytr776y2+/FRU/OPjq67++an+1WRKH89W2oDCr2nTjNciLq2BcUSyVzUUJr2j9zZHI9sVxwUqBdXCQYfCDKPMf3sk0tUd4dz4ZHOG24rKnto/6UU5929iy6Wkra3w311A6xTwUsGQwnkVfCK1SMCpVlljBS8hTpehMnOG5VRQeXpRIJyIM42wqWVzNlJMH3FSNmw5+NFkilA1BlhRUesGeBHdrbTTViICfNn97vs5+bMu5miKutTid4tIHNi9Yy6yIkyQ/ar80SBKApYUsuTc1zypQg/DUm0/Yc7Z//AnZXHG6G+SJbbNhCjpstB46vtPWj68FYys7ROqlmbi72ZbLdLyFL8dDWKEoqhlVxVk/mgUtL0TW32k0H9VwLYytctvIQ5U1OCPhwQWzOAlLkVHsJfoA0mEmWfT5Mit3s3/rD27cDlK0Ji32dKyGwtUYqRbHu7Bo0doQiqTiLFNzGBW/uSR3O3M/mWCsFHlJiVD9WbxJWtOp7jhdV1UZT+pKrHWHovrjcnccXrYGYL23azfIqrQbYtSA4JEIWJhXYKxfaBJTiqSWZIGmgmeX2q3uTsiK2bPuTiSWWAPhbPZ8bIewTo3lijw4PDhQ47gqeVzJVxNwOLM3O+w5vZyjvDzEEXImipJazryRcY5vP6vTCTzffi6uYeoG+4OLSWP19kXPh7L2hpL2VpTNq949TYR3BgrRYF2Os2qr7+pN4jSurGnVzOeeljyLK7GPsT8wyWg04oM08jlkHPw6mX6XJ3Fw8nRzmcTcJcPU+I2bVi2Wy57VwYMPGJNxFkbw/yyJ0w8YC3IZRn0/U99V1fEz2QpbI/GkJoyE6duz8mdNPPKTVStFtkl/O15mEoHq2TxiuENear9gHjDg5vzf38lSUIbJ6EWMeMB49apN34KmlWZtBgM8FBGvk+q6GcLGfIlJXMkHQyNCfchgJT5Z1srOZfV0Sd00Phbyad+/axdJQi4Ag7rE40KuWpmSYJYm/ESUj5bx9ZR59WxIz93e6fbgALzqTVRE/407JNBTiWBpoZ0UEOuWQV5qH7ZT4XB+d9ikweyAm32Dpgn2nI3lESaZPoW4uHLkYREsZKth2tEUJmE7DXqBso3FsDVVM0qvROxUSzzfXn8irMDVdSDi5L6Z+21UnMLGOJ+LMuHFsEW1r/LfwCWxG57VVch3+iF+Cu/TnmRwnwKbmKvwRyrCmDOdv30jjKOInNsHB6ftD8/XhWxGVKnb8l91SMnYwQR5FsVTZ8BXFgtdZJbiXnfhs2JhLonn7xnG4SCkSeeNdmp4Sy7F0yUSoIoSVrN4Lm4PrIPkAjFXONhk7VVgEhaHIgvQ8pnvhAie8MDQK/LgUFSoKHgmKq34X5b278SITgCFcF0j0SgSsEUXGKw1IgvDqIp2EYjlCwxYKiCWf3OlFHeKPxuNRcWflmJ/BW3dnAMrqK0wULTeZPwOFyS1ScFtF1iPopPoOnUpbU+ddeearKByQ0UEKd5ylXba4OjWRWi3jEAl+TMg5KcKpB/axU8qJ75beLBpFx58Z1oMvw5Dz/9pkR/5Kq2VNqhoQh0cnPYbPX+1WTDJz6aStDaNJTOfTieSsWkOsyXsJgo+FbfaT8JIFlOAENcALyEVCU4NVZlDIsaDQX+ZypMteHbDDnlMSyHCE0xsvWpLYMu9NbJONX/e6Cqh91EkiXSU2RVN6XF/tyPzZC4g81b5yNAbrGd12PCrK9TuX1ghfdcSd9pvbB1kRk1wnE19p28NJh5enlgOtg2nJnrCHysRpj2aIbbTTovnr+vtWpJPeGJY0JYzrsJzYy3Sp01SZCbqkicCXH9ZlHdTJvtSzyf3wuGcXgmUszxyrJepKME21ssmGqDkX0gg3JVBowpC0IKZ7GI90CUjWRA+QGO/B6HNo7/1HYKWJ5ApDB6sAVpa1/P7admw8m70WlWcq5C3XSs2GHA1JHx5lpRW+qA61pBplJMGVsBFhcSiCnmv6NSdJprRTcKGCfWutd/reibbnBGqfMCqRVamdrUs5t741oKJYRQIKtjpP03zE8fq2mxpNaBKSHhjD/q6MEOfsIloqsDW7PicCsPWn2ybYRnt2tLVHK3n7WE/ekMLHI49De/1WVtjQPsRjBh3jEaM+wte6nrGpgD9V0P712Wzlj5bagPcFnbaO+BVKnkxil7gbsxSTNjMZpj0V9Cl45eGETIzh0fVjeg3eYaxIx7DHjmqRJLkV8Fq+HXIi6rBb/vgKCirPJ040zFUcG84HcNQeGgG7RU0DuPVK/UEixL37jfRMmhTLdpfnv+BPJFgn67QJrqQofaRlYm43OyslXF8nlZvzO75qYyzW50wlvXTFeOiYhLlM/5YKUzrOMQioAqGXpsXaLd7/uPhQmjtUtaWwS2nKiUliTPkW9xuTE9jpW9q55r94jUjJo1ZwlEcXO/lLsDi+7Db2uSgtk2e/5dukyOEh9JlQniN4lrHZJkKWusvY/skrlIKSaKN4k5qZ4m40XpKGcyL4Bagie5mPyOryRy4Z+dm4qO2NZR9QEaNihXCJep22BmINzBewzqIs+k127LBKowbpnfASni1kcRgpkHzqI8aAKG7w/lmx5zRdgylrOeFVDF9Tt8s4lWa6SSPhoyHTsOKYSDAOsIBG+Nes/6ryulTu6G7f45f7rv3w19DhOGiRkiBEc1LlduW1LSyh7CZx0XRhY8oBWSl26twY2CkgAokyiiyMCcon6mx+0QkERSR0ttxbYUyNSyDkf6Ii1YFwlWVwRgEWSHE4c12BZYC0+oYTFBFHmeVYyk0N6VYMXHDlbKJZRU6c08nMxi/zjDc019kTAIIGEVbI0rElaK6SrVxR3y+81IVu50H/ygAygRpYUB2fkGz8hDACWwnHQAn982JvRQQkRSd+r31JmxJkWBw7uOC/YHaPPl6XwV+pyZu2m/0/M2mkWwJ2qrRqoN4ktsdhSgWuEeB8dv87fnXlNqbWhBWWyTKh93VXMgA8C2sggt5qeQZpF1o82VVT7q4Ak/KnIeA1HR/ZJ/3l4xDFGJ7zBXQbvTftXCtRf387p/Gzuz4XNasrais8pK2Zndc+1ZKCgCgqg0TzKhdAGCuX+3VacZZtbf7wAbMmmAFrqo21M03+mU9Kqj6bDhcpgodRVCXUKOESR83XFM/bhSvmxM61gHDtuCGNZnT0LZ2jouy88q8WmmDyZDeWGEgedUMJGvTQRx+POCQPXW298t3m2cEw/z2sP9Wijd6xwibxQbNus6CP+p2ePaPXWGTKj9cYA3Yit2ts8qqbgKBTVF6tLerMl3j7LqCN9l5SfAme7uwtf/QDAo6qyakrppYce3oVnuNiJ7nW81BUVPoHwI7ZtoioHi6C7iocMAJ8QWL/9LByH32dScYeUMZwFhMoqZNqovbckh6TdebmU5XZ8JAeerwC8MgZBn4gdriN3Q0rXT2pfjljS2T00kWPXMHKocCmP5SXmFIlHHDHn/22ccD+9tTZ7vnf+QqVuqqq2bPf7bA3ayKIbXD2VWGg/u6g4PD2ISgbMtwmju5oqAUEfDzGObIc4wlclZW8d4HjCWiina37QQjrJfGHWYcwsQGoYsyDgXVSKbFGqzuf0LIm2/zsE60w3i1dSGrKgIcsgPO2ib6OuysbVRetV3QCkPfvmMzDjvKjqf2q6GddL9MA6GFWBKlu2pHx0t0yUK9mXxq7UfzGqzBvAQMsxlciw3ofqbOAFXpQmvH1HIGyVgJz6Y1nFKepJM8we9ZBXnlYVyorap2tCrvquFXhkhEEmeHNzob0EMhCioC+86IE9sTbitYMOHaik86+80UR8qpoxU8SOR4sP0O78lJeXhNPWGGz51s1bO4Bv6pKh+NGD/f5NM44MmvYaRfJEMZAB9htvn6R8igUUZb+LsfJ87y2PP/j/8/IuOt8WaM/9ejKUYjhhxWwckZLPNHThutzY7bUGJttRkBjr+pfbyqqwRHhtMhUIlyOYeAUvzV4Keb8Dln9QwiPQlAKzWZ5eZPz39qJBqr5QkBtiCEEcVJJcoJzw5hO1rGxwA5u/tBQmi2Lhhx5UNMoZi8jMVcfDSmRD4HlTkIhutwmn6RUuB/GA+8SMFm5OH4dQVljgjq46UDmMaMSE2e/3AJRCvPf9yayylPJ7yXWda2XoDGxn1xzxn30aYOTOLrtgYC15KPR9vQwozwEPi59E2zW6e4OjMyblqmuInB3iRfgjEOgaNGrBs8/0HHXAdor/ZBUbZz16S3dTAfQW1Ru5o21A4GsCRHhJ0lMkDmsElYoipojqU+owAG86VqhpwdqbRk3Onxqc4pbJxVEEtBs1ttPJRc1W+zUqBbO+BZiCaI3HBm0GKB5FVz6wNOac+/bDbBPmjFbMC9YsmP1vt7Jjp8c2Sjg2Ggi4dxGrPDPUZRege+b1xsdgJ0BJtl5Ls/6igMZahuGUksUEkFV8uYhh7DEobt1528lJf7q02D2hgQBNXlFjLaRNOgDA857Izbv6CdcfghXlZoXpUoixxMWvLVBbWs8pTtK16MoE5lna52AnGqzHDd4bXDBNO7g3BYBINpl1lTVjHMC/1AHEwj93qtgOJu7sL6lWWQ5wAFkFCIqCrLppDOfXEq0pTvM7W8vR+lFavvatCVTmkJsdB4/v/k+L0rHew1NAevNbvIQwGeeth+fjRYFFaU+UQyMhj0s/9uQPudAaNvd3alOOk208/2yPZU5e7CxLFQDe6+A5sqK7TrDw4kJMPi1VKW/oapRc5p3IvUiXBvWu999vcWFwWn0aqMAf7bmZxlwKuMJ2cpxX93bnydXRv11uNdK8XPXJtkSatLF3yxK/Z8jWigXBaSlgiVZLJqC2HzBMLrGAc1XAG45TVKNNEzC7NiCOHOnzHcA0dJfnSGUG0uqNI32PRV0RpACR3zSTzfoeXlL998+Zud3U+G/OJ/rEXt8Iv/9q1jxhg/fVPnlUCQnwR8H/LTBd3YYUPEDsFqhSSv5HNlB8E9Qvj4MX2xm95j31MAVLALfuzr/18MnWwUqeyJCeGokk/aUmq7sOMW6kYRXfCriCdSPN2sSnyCXzW7bizlM7AjHYgSmOkHM8Obuite165hZdPIekIbVLUf/0GZjnUUpTy7IGd898VLVhcwO3R34ri6YvDze0vi3osvdH7aijbwxanxy/PvDWHaQrIyugNu2TGME4xuVDn9vu8cH8FhUZF7fVJHW04VTJuHOZbG0FUpplALQiYERNblZ28LuXza/vD8m70NZuun2xgotC9y+WzpTSLq/MLYEhIUDKYaySpq4JacQs//yBBaJzqaxbLAEplmLfL8D9JJWeVHwc02HP3NHj1hCSkBEA+42ctfbwHYHhkAbI3PUGfxGRHv92HXGp1J8ukOUvTp7Rw9qxhCt7D9rKUY3n+WkmBdhlP5FN8hi8NhDGS7LB32jQ/NuAnkATZbrLapiUaoJkARBtc4lNqJ46onnBrCjTb03t0uuDMOYQbcd5UHUFQc96yauaY0sfu3rIPgb4WmhVtdlbVlI26Jst1LgxI+M80LRr6BSR3JgwP9oxT8MMyPIOuvgbVoa7hVycPi3SY8qlo2lzygiekIzR7IUlLg5ASdesutIN4AHtLNQWFQDB/Iw7C7vyVh/0F097ek52hcvLWeBe6tdRscs0H9uqAImN/RQqc5sP1aXjZwwfcZ7IjvgZI3f6Y2pcADq4J0GIPppqna4x5c5qtJLCvwXe81XwXMxts2SEONWYwtFwb99vz7nT0sAn3QVAHem5Dl2QMNGQ10Fins8Hk1g8WHEh7AuSfXujoqb9RObDXzSrot17qJrUIcukvO4QswcmK1kuOqKGor47m4FL/ZPZZk8MDiBRUizZ7BLt1t9ghNUsKHKnUAKyqetPCgiOXRAw1tWpE1sY4o2Q2tHHA5XLbK2mWl8luqMj6rWQKuNzDaalrF7fVZ1TrdMDJewTxF+EjSudKgldWQOMDy4lLTQnPSlV48lM6Go55QBAz6VwhhwuUr5NNc3nNv0nFTTUkkNtCUckLgduvPb5GJu7Tqq75muwrpQCyWqiBJmdng+VsO5DacVE0/wVrPT0DTkl3lDE+KQrLmsZ7fw92qNKPc3b6EMDzjaQZm1FXTBUFgdBrvZpry4/cgzHQJYqQMa58CsMTP4gAPqmMX2GdcPXKEek97bZ5/t78FtXAWrzY7Ery2Q3Eiz2tHT7S3+7WuHypjQDPLQ+HcLlZlvMAEft3S05ohZrjJhhhVQcDNRHCIyVNqGQ6jahH4vwqWwDXc6+zM1U2jRQ/AEHz6q4VoDwsU7nXkTSS7sWmf2BraQ+1oXbb8yd5QXba8B1JUGgApFHoXtOHecsMDf+wSdfK+VeunjrB1mAc1sZucjkjbarQ2oq08PyznMRpi1Z87Kj+KL2LN7NQgO111exn0u+KznAV5CfG0w/bWzFbPv+HUzTB/wlEyNhWIYxQK9RcaJVJUz0eVd4/4HJRrSTim853wHu7gcbnRG0L43wC/2TMzvk2AVZ1V3Wvz/LOMQRIXD9/HMulzjL3BSaC8bHhRMAtgw/SO4KJdiTKNM16J+4TBHIqgRPiA1gyABEzMpXkfq65v/O2r7/7yuwxwpgPxO9x1/o3H1a+zk2vgUtESTQR/FAxmoOMbCBcAAiqFvbYDSejLFumVkwz4UzNLYMgLCVSgQcM61TghX3cJMIa5WNEV3jn1oyFfTGkCqk2LvSG9Ea7JXw8fY26nCpHxpIqFbB30OuBkoTSPUp66blGJB2sCLG/OZWXcQo4VWjGL3ERoBuvT47Cz3ESN+AwhA9wwQHUItUHD6nwAVudhItaQGycRHIuYWo6c1cbPZMbU5WrH/USrmbxLrm2sT8S6JOu35285EON6TR8qSxgDWBdabH3BKwV2Dt/qnCcX6dcsns4gp/6q+hmiMxzPrDQmcYXP6KdyVv5UzpI15Q6jtGEgQ6ckgQ9VexRnPHlpZKXo6wsgRwyl7fSemVO859+y/F2UMVnFKdVMeJZQVVSoDEfjF1AKmInBcAny/kJnmfyoUYExnYqO081qbq+0o01mlSYf0WYKhUjJf+j5e4MO3tMBieefQ5in16+3m6fgqBzBZ9vcYjePhxTRTCqgZBP8R9qt4C5HSXidBTMqZsVJE57T+5gXMTNhp56a8bCmzUoj0dAqjRRnV+s77f2Ms2rbv6cGj3qU+sqNrJP1JoIJcITxm32WEXXadZvESs0fH7XV165aGQRvQckRn3v+zWZwmmxQZFgulY00wEZxGBfGPOH5k2WzkRos9OMTZe51+z51qnn+H368UxyKE89fCs5oOIEK+7hiDRLYx612Pbxkh/arlCC010XqguX3ElUJYTQfjrxqVRPitVwG11uxh6gelH3SFhKhhdDkMF1vvLYhkydZBQWXcXm79eV2645KftQpPKIRiHvHS2bRdSEyBHMCH6bM6zIQ3c6upZxpLF69Rb0KbanVBHdDLg7V8B7Mxh/Zqzs5Y8OM99PjWZjxn4+k0Z8Oyjz/42Ff8hEwpRKb3yyOKioCeLa8PkxUI6lSWF4lymEYR0y9qvjjJTKbFFXfcLqUoRpKjv5IVyKU0bLbQLhoxSRKLTX4HQpYiqIoWzHKzpguLrTr1E6NX41TsV+nFv8grrfucLUzgOu/17aa1WDkaYc8E9nJwcIvAR0QneJ8+PI6usGMxxkeseYS8DC8YrYDMoSmQQCMUIGIDPmRTvzpcLLh6P5MiVJ4Xmx2UogSrx+fc/N43GLPf+TOFOv57j9aLqMsyNNJnNlE5ibfHrgPsGz9dk8Dclm11OLrU/SXtNFcFmtI8MzCOQoSETluS1eipLxos99SXnj+thWJaOtdWtczvu+7brWG42bXkqvQTxwe2873jB0i4E0mjrD4ZvlDPP9Tl3prOY1IPb+b9tYGISCPesMpxbqebVeUoORHHeTkxWoYS1gi5jDQXT/aEcpxNOf5UiVGmD3YCd/oaINZ2NTK8EZudVuJW4wSHFXEJM7VDgG8nhAYgZ2CbLItu0wnczZ9wylg8pGdHSgSdBa8fq3yiQw7Mc4qPRNqbdjbQDYUbtisOqn273v9VECdJaiIxm4NVFIRb4qZMAhzntUAc9W2K6Ww37ZlF+ciWA2YLjKGj64kl+dev4IXcIPeNGO+J4HAIQSHDJihNkC0YcSNWsMJRSsospkNpc0srbdt2j5a68SREpFNq5nne84QThu9abLWuuiSCtgEMU0/VTJIO8MwAAwDm710ULSqjoWAVItXKXvYlCqHUofNJnFmQ680IS3ifInf7FI6JYDUswyixZO8Lp86kza5NJI2N7GEBKGEQLlTl3Sl569bcwSRWFGVK91MT3B7XGqZaxDnuSV0AlKdNhgEpE55cdMC7FflfizDO7SL0Aw+TxuYjPIwKUkW16R1h5hKvQZQYTM6Wrr6JfPW0S8wCDhr8UCATgo78IKPT0E82+Rp2sxLC3i3WPLXzwxV8NKS5cVtR9iH2AzAXawiNCGsXxQ04xO5rqqDCYtd7T6yTJTXcFqBIHRj6Mh1bDPxkkqBFvPZMKet2OUwAe1jWOMwWnQBkLpyiIzCfuhy4zMoThjUuRw4Qij9Kj1YAzX0n/rT858sdSgxHvbDLUbF+0k1y1s274WQqARv0oL7Dyoq1vs7ztBJE1m55RRjRnNbwadcFp10XjuE0mYdNqyqihAIN7G3HKGNJr3tM4fQqP1zhUUacZs76oTSIaD9OqsWak3AZXOvr9VM61SeaqH8wMM3UA4U4yM+fsjtk7/vxGMYoAu+Y1Dmtee/aH3x7d5EjcwhkefvDh81JNkYgPOL9nZvuzmMggTZ2E0YIkVbnoGzz8FwjRXgu+G2mzcCAmY5ZHMjAJHnE2mayILGm2k3aIbcoDrWsqA69vw/G8zWyyAX6UUYQAAFzZniuOiUT37/Tp1+/yUgdCSqyvFH6fLL77801uFOl1fMhDXy6eiCfZ3Xvq7q+mUBuS2Q4JLPEd7iqhJECZezXfza/tUN/mTDi8KlEXYgr1QCvwhS3gnqDHTVv8vFXT034ZtUtkpygsF34YRyemYeAHh3OdppDCidQEddBfwL6vuWOka3muB+nKmU+y5UxwPH2oCRbjXNgot6xwwwYiJwHDKe8eRExoja1Gny/IdDhKOn7Q/Pf2JpwcE/CJqMQNH87fkfMFZDBvdF1iZ2s6BYa8OV5BWuyhNwl0HOd5QwBQSdwHb7HGMR7mCO982QJkMvDiVeEPmNgiREXDA2ETCrhbL60DzoBWWCfy8Q8EshaP0BLVW4dme75589glzQrE7PHAUyEdkjNSCtbwnM0VetwI2XSacHmrfBEmxbZYiFC3xMg13YKkNdwNS7oAutMhjSNcoZ3CFdpTBIN2vEhIfoZvtR4VR/cUaI1o4Kp7xwHIOxDryzkWOMovcmcvyq3WfrOl1NR2pLnAe3O7fuwbZkIA7NWHPkaBx60+LRy8vqRWfK6CnsdxQ+Ho82W05OWLLtLFy1hqe8KBoIydevh0sVRkt/tsxrjbOqzOGCO9fLliaMW1SLDvPzVBjEE4mjBqIqa/F0EyohEMe3AWoA+KhLmqmxypP8SJTX9G8ivMM91nWL61gTg6/oVozgKpLHawafBWQiJoJHZlvKDwVMnBebkDh6RC61XK646btjcLs2abwsyfNDDiswAiMgwJjCtVHtK217mGtPzhlIWNzb/Wsv0m3bmn1I4QFb01bcsPAELTjBVUvU7CqI1ONYM2CB1XtDAQ5mKesE9lZayVRU6m2bpOMTseqCgNh5+Z6Mo+p6p9aEJo4XC2LriCzayZ6yo+campgi0jq2ioaI5693YvAk43NhF6MQEzx9RN2DoNZA4Yz73Th5Xjhi6nnh+fftahUYWFldQI4JZlXA3e504+O5xrp1C9pO+7H22W5OtVTuQhhdYYGP3l0Io2KXFNoW5esl4u0Q7QPHXa/R83cH67WghgUZu7v+wW3nIYpnoM2N1K/ACGAbeB5tI5SkUS1Pt3YJGw0zeLB2CRVfXy4T5JkCHxlOAxfLhBxYlCJyHepQEF5PYZzgh97nqIJU6URkT0fBLTsB+1UrG6B6s8ueQ3JZt3mHmq9bzQjN3299yb52tL4YaN1xtrr63Xf2sO/sYd/Zw56zh92BVseDyOZRsd9vTo9V81XbWIZvfsUqmlRJFSstngumQqFbYQzh7k8Q4/X8MRyY70WCmQgcIBpG9L5FZoCtprIA3LU5VthP6qku8MviohDV3UGlENNQzyl2u6xSf83E8c9U+cGMl5f0IrAZCtga/WYUnw+q27EGpG80tuAtv3zXLtQnuBSKzSIrBN/Wb/+JbBaY71WJevGj01Oejml7/ih24fI4Ph+9RtbRTFb/67vB+bwjjg/eRuft/m/v1NePDCX0q3eEEmpIXJaFpRx6I3//jy/esQe1ytK6+ot37IRXq2qBpzCmyGDFCj3/oZWzVENGx2m3yfOdCJhFXT2y0+LyI9k9HNo8/44zfa5BrL3YGB/Y9QWLYtWRQwUz96NeswPUWQ6icEIX11XCVaUj7Whr3rPTsHSvTYPnE+FiG603f+oTkk8VDR4iZYC48MuxMt1h2YOeiEKeinuWuMl6Oq7CX8+/lcZZDGB66V5bgKQjofdTIeERSEUIW6Y00UJoUv19LuXsCAkHIc0McszCsp3GMOh3exjIWu68NLLTGiRrWYVx3hFQUTEI2hS0EKjyqNQHOzTKkLEfQLXWJ3tpc4IomFUgA1GwwIxHMI9q5FNVArnbq16ucoC5LvPjOEX+zKaYGSSw3eyDudZxVn3yZDwfDl002pcJ9c47z7fs3LR6mrZ5a80L8G0lWRhKgF8KQ2ISQ2jLH0mDAy3YEpPm/T6mbLfFwNRqjO5uk+f/sluqjblmWYNTdjoqx8SmsQwzOcvLCvaW/iKo26b18SLNFslppUH5QrcCbYlvO7w2ba3Rg9ZJOEikuuKq575pJ5ZBBhlqTHgmOxjrGLC5bbc1EWaK6T50J5pp9HY12avEt0KUkZ6tmmwrYbwhq6XNqWp11GauzGvY/eL/TVk8ubGOERfbkbrVy1zbS3OX3lZXb3dRabr2nCX8hxP81hBV3konU8hXTeJZKSSgqVm4a4rXkeFldQvdPUszSV9gWb7jyqxEOTMVDtfDZfPhYJ7aXUYXpq4M3zy8GusqKYXO7hkmIvjwNIycIlwyfnXz2YwUOXf7vSF1zC8BP8ojS4NAAk57bQ1MgKWntge3HKKGT87I+yLcO+QtyCVMiGsuGQ/DuyNAATCEFhfgA38W5D7sjGpi0hWoGZ63gSPM9LkOM+JvFh+xSGNvcRc9zO6HjmNU7hgeCl4f8PU60+4UNEgW5f+1p6BZr1wM822QYAHDvFa82+vefng9Ob49SKdlcSgbRooOBGA3+4+S7JrsP3VQm9eE35zG+9M5fJhZQmuEmrGmDSN9qHHQqXArrmabfZXWoQ8KbkJuKd7ccQoQOASOu27mCdLt1Hu7VlIhGS97u55/fyBl0ADRuDeqgobgkAZiaTwdkDqbtwaU8TFhdiFPkqErIpJ50FCPqP3CmtSuci6azFoHnxrIb3akpumzZuZDgvcShl+Ry5VuO4yV+66ESko31ee6M6LCw/BWP1mSRiHM/35f6EyvbNmwm3TItsKuvGvJDo94OQXsDS5R2lK4kxxL2w4OwNU554nIqlsuMYeNBYA9WULkTK3sX1qjFNWshHCLkSZ5NIMIQBeCUpGQZF2yuV2nXkKwzABFQQVC5iGXNZmrTnu6ohsARQzvf7tJvUyx9rdJyrRTLDUyCVLRUVpxKbjMkQlORBFQNseVSCFS+6BlFA94EjBiAFPjISQc75+3JHX2htomsOvIgKxOy9BU6ejrNs/fa9oUmyNEYzratsTzLypqPDV+eimdkFL4xCTLk4i+zpJ4orO+svlu2DjBny2hGx416j831TELhjYVGJkZlCGbj0m+vvOSUEXmCvkCWTqoRUcowZcMNj4pyqMYElCDhKeFaokTQBrBxYoyPTFz6oSXEKgpwcpP5dVWANMBrGmE01kKOeOFeKB+IAoHug+KKk550wQ5GleUTns6g353JySwj4yq7xG7h1YXOjVWL0sFnGcSD85jcXSNkFXaJyWOqys2tkouq+sNrgpyUSAGy87LtnUStcgsNnV92LJWVGxH8V4EeRZARSKgW4J5fEu1UjarxldN6wSyjNadwrAu7NRb9c4xTwZDcE46JXgMu6FTNEXRHZcILxSTbDt5wm2CrY2rovKL209CCVYdWpk4uj+QZKzpFuMfxLZDRf/SLIuRKB9104obtxsF+bTowYAeTgyq+XpXBz/sjV5rQyRi50pjtZCVp2x3SFuoJHHyhsDS9nxZckmmeK/ujB9AQx1zjzEoAfL3o6M4FCuRbD96MIzgRt+PSnFcrBFgrpHvTlC5ZyKE+3tfHBfpzk0Dt0azyeg05+sipUg3DkrNTHoXvy7DtmoGKHrtVD61KT8kM/WOIUDjzT5urStWh61QO86nmLcBaKQ3yG7SwHqG6JaRzq0T7JstzaohJKMLbHp5vdsMurKnTKe+R4wU/cxlan/t+RcgcbyuAraz/2L3+c9C2lXLk/R/cojis6EIElgTWlhi/JIwsbeFOAKUtgI2IE3TLq3j+ZHUDKmEdERJGQ1iUae+cmsYsUhlX4RRtQjWqJpWYxx0Ks9e1Xnf7mm2e+gnn73oSg2v/JDI82+az7JFSkLimjVTRu149M8HoZF68EaGzPO3Ro5rfAGeraRy+x2NOjeeSheo/rHb1KbwkwdIHV/lBPH4xPjIhlGXaFp7bAg2OzxxnSjftJuaoslgDVyFIZVGYRxBAeG3V6w5Iipz3E+oRtwCaQ82eSlP0SPmr+tMSsRHU+fHQhonNLTxbu5YCg2cFCXaFfKmW0xIlFaNgna9OxodxQz4keeRJkn6L1Yxg0KP6DGSvCNu1HWrc/297HRbU2RR7FR5tIIWcq1fcQFl0fHx5rCcaIvvDSrkRYUpaL/o1WmIBIimRNkF27aFXjNwjMBcJv5jqK7C+VyNNNvx56oU3w+SXIrLWOMg6yiKj3HCfeSo2TCX1VqBR9x16OEEqqpN77kLPELRZEjc6HJNNxKDRpqdcMnBvY7OMIgzaYheOQ7XRX/RYcoQ310KDAyr+FPM98uPvCUgwWTGD8WnhqJRDCp4JipdSeKWwshspRAADYp0vs9eKm8nwJu1chVaVZJ7hkS739EZo6rbeLrWr4uhcl1qF6qmUI/lc9iMWB5tHYz+6yK468m0KXgmt3q1Jpgfb1ePvFvhDBjJvEJsJVeVy1/fqdNJCdZ2NVzp8sd361brOCp8fv9OPfKjQ72M2d396Z2re4Yrhj5/lz47fVywUPEG6N37FT5Oevfv3rE+iAo2ZT2RnQ6//6c6zHJHlwPXuLDw6G2vcckOndf4ELt0xSDR4SxOsBj64QCCoZ0kv1ALYUZvDWghT8mNCY8BjTPNxR6zhsvzBRCJvab9kdIkZAJFfqMEy54USr7nP3cdpJikESeaJ0f8RDJiYw49/xEc0KINQrtR2fUYS7vgri/yUtDKLN7UPLnG2DyiWvSmcv9DqN+os6CKwmj3HKA74jb5PGNVwgj37hz+DX+dN4qozjKsBoj2PmSwaY4wfzs5Bz+KLChOjAqr8gh5Sam3jV57VZ6UIfy10ooAHYUSmC+2jf/I4+w8Y2ECuytRlj0Cjj8RAccru06rV6Klc7phex8HJOGTHCrYZPXzJQ+OoJbWqAF7m+Kw5mSefZD2qSCKExYiRSo/6BJcSU6OTXjSdwEZk4g2CRfz18DG8B3lyH/Liw+PVEQH8lpvQU0XsI+IP2R/qidpXFUi/FteHn6RZ+JWl77TpPjcAKEqR/tdFuW/LYX4FkJkpRxiOYHDHSwnQ+q/U9N0R/3vyg2pWEJ0ZjvVLQECiCpTwyfQ/PyWF9/moRjfDvmfkfLnZDB+p7zhXyj6J+ShGJR5/mdjV3ZwcDom9vzHSgw1+zhdAusU8A30W88dBbIEQFN5T60Hag0EL6quvTqi+ra/2hoWW2p/MUE3LCIuzkWZmPVSWvkx5YR+MJeQ0xutqFoCfZk4Wvo1deiew+qEwZo6W6Vf10d/8zIequuzFQZIZmU9YengNdgqA11YFDLuLhqVoQpHMxQ/UOGoVQYLFI0d6VCBolJxdNFbovtdWLbSZ20X4L2VJ7ISKZb4QSiRtW3E0dJxZAzR9fYHINL12rWq/eLDLu7uaPHhY6u28IgXAFea8gKskE7V3ko38wxKlUfAcc3sseqkwOAnOinuW+cErLq66Jxrq6cCFXAdpYc2hibeN/5jOGwe+w/Mroq8gGSk7ul+b+pQ6RPikCEZIy5Jw9DCEAV41R6KpuTQQxmi2LG2eT0mZc9/Yl5flJdMcMAVpXIhffJQvMEC83HeZTTcvlm6AJMYF+JqlgpY8l1wljvYmTNIhkHHKKlaoxIft7/EEeQOpNJXnHc1JwJEwdCpgbbu/TEF6uOLeVxWNU82K8jP3tQGIH1qOcUtep/8qSX2/NFO4vFOYt3JuXkUkxl5DQg/8O7JbQ2+qtftQ4KkU/0KszpV1BQkpZrXkiedh/ovDtBmKmJVJPf45glhKT+sCzKyINDUmcw+cqI/Ayhf2fgCyDTAqc+pvcRF4ybkc+fRo3DXFi0ZDIFrjj5emRBnb3FReEt71sHmLhpLhAkNpnPMs84xnaiSrez5m44yY80HyqM0F4+MomFK8C1FCsYvvMwEczlgVyRvGnqM8J4huQD9P6tGFbEUEKDEBeKK0VwKQAG9arUEYN1sG01QS5xArB9TPjExIKwDxFi4a6i1cTzkVcfa53vOQmYA2soj8lltmhoCEuI1ODgTx7GspHm5lNgG94y5BsEMEwcVmhDmna2anPEZWZC8EucgTx1hNi42sK1pfCzCWx3McOvn31uryywbdRROW8bbWOF0o/iH0b7fnpHzvgPcXAXItHN6xa7VpgKM9yqezc5hEQx8D7rgWnPP41ZbFVwXOJftK6TzvK7YNIa87lBcp6aUh3tgHalg9l1q/UeBMXqqlce9GFTusjBYG5BvqPruOGo9h3mJ84ESKbO6QDxieNMlP7qm0NZN5sGbqg1ixFBzA/evQH7leQiMAQV5nYlfyLwoeZY7C2RPh4We/3jsSHVT2Ayl1AtV1zr16jon4HanHRO16gKrT3K51ZE2FWQMx+EsBydwl3axrShY7UgUXNPnQ1XyqtKgLYEe0vD8Xyzso0dTgqPV8z9Z+sgOAv4vFxT3D140ytuCd5Dja4kVirP+c1gFUr9x6vP8FaucX13qhtVocVHa+ogB4fl3h8H8WTVtr4PklPZe5bQrpS2E1AAIlLCqke0fNq0EYiYAdVelmsKjoPY7Q5D/cJL27B0AfxrYVIOnh61CJDg1f7YsA0oKaV56KFK4sRmK/WbBIR9UNZMnVGXOpnnIkxg4NXTwV1EbgP8nm5pIFEMKTRLmhqkAgH2E7wReWo020IssNy+2J3k0CKVAlM5q4yHvLtB7MCiHUHoZ86ySz96OA/f2qPrzQakV20Z6sBDyVIZBI8IdlvCJSOS9MRW0FNyYEcjTUCFHHXy6buyJEojhYAWOeJz4TpUiLyApQqjtLJJmu0kcmtRW+IIUbHp416mKoVIcjTtO+ZQytK2KqRl8PjPPfzB4REs3fMepoyAEWkLbHh1Gk4Zyq6tBEYckhw96oyukMlWoAW6AMkysQtabu/Uw0hxp5k/83tEGVRyhkDj3AXjJxHFxFSvg0bFenrA3YHWAKJlkydUyafBVaL8r11ViKsJNAB0v/L/PJkkjAMQJEMD/n5iCF0rwoivYV4L9vuC5EnTOsaMEO0qwqr5iVdCqn84VZbfD5DFHkrlPR+E4Tkeknt/D23BhXShsjjUXr0cpohud9j12fEy8P5caCWgfy4vG7z1m/dxl8poFZAH7G57cKMo6EwaAT/PSftvWKJMfRJUfT5TfFvAgytcLMnK2/fMqDAPrmQF+IY4LnoXf8qDM5feavfJ3KlRj6H1neF0ODk7Nn57/cEhP/fknKs8cgdKw+uhJv4RYUgzgqZturfbvD8BRxcvpZ+NkK6djYs/fHj+adp159mhcrYAoF5QsKSQPcBlcb0E9VLAG/lwb4An85p8E2ThtZUvSsCzEDSOalrlITkZBEnR/Q9AaGkTj1dKdaMpu48frZQ6G7VYeUbTB/rUUhIkbeITqG0KBuZKeP4rHMt7TKTZ7/p9/dPiSQ3HyHz96p2BFaLTk//Kf0ruCWP50mc7DKud6wS9jWe8y5Ij67wuk4nLtLoth0gNl0TvQb9+xAzNVtP37/36n3h4v5ei2XvDAe1WExq4n9X/+j3RpkLOx/XrZ4WN3tezw6cHWOHB4Rgf/GP5MnRbvin5D2DXw7+i8ONKD4q2XrM4UgNSy487u6X+ocfff5dJo3D2xigEpKtPF6KFWz193ofxAIuJqp6KQhxhFvWQ1x+E16zc50T5UbchlrnF+lFV+z8L5KTVgTdOgsXRMojSAbiQ+PKeo3wrbwLVeK6y1cfi7bvu25UxupRZKGc6lHeEdI5hIrjvFC0E/7rnF9IhK2Ia+HopGykoUe3NA/UqnrP4Ettpg9E8g7gAl+AQo+tHQ4UnC55zVs5DIjaj9F0toYxJqAtUssQLaBXfIqommNI9DkeOO+I4bZAmuHX7eHRDrEv1HptzCOSJE1SkQX8RcrnQY8tA1R5dE6PXq7cL4uNJr3rBhm8xfV2n3Q8F2vKxwxdgQAVoOduGPATg1OVWA79PHbDI0EeXR8z/r4zrNcwgkJaysXPBNhtjzV/tiWOn3BsGiHP2hRANauY4Bj5PjRNC80W+G5wTOxo8NkTW+INxxKCBf+yiHWAajTetXQ/rgxcrLtJ0bxnQ8/6Ml+mnb/0gbX3rrj3tfPkkWhJHacQOK6wa4lkUxdK0nyKOrFhIXliyeSSdVfhScSyeQM3UUSCfGViWSxCmApIW1lLOkgPxQm/vxIbTTjFEKnQgiKatBNFrbo9BdjKWSh0WQ3l+gFqd8pVUBhy2lbhrHqTpGfDeAfAGuLbATNgwVhN9SWEy8rDoAYfAYLOQwg9cSUHzqRDxs8cHQfVbsUaWdvlzFsmNTXGK/5A9caSXf7LE4DYNq7+UtA+6rhzr2wgUf1p6PKUomlUGpH/u66yjAGLnfhxarok9wlxgyYm9ec6KP7bzc7LXLekJXQfhn/b45Ul4LjMTEYc0Tz1RR8TMaOwRf1ihewSRNWswoVrphtHTGyIohwnpy0N/SaGkNX0wT9myPvNdXgvcKOUSA5ZLX2I2qXhlW+tiphB5zgjegRuIf4tXMB32eBOSjNkaOgpBTH1ScTYG9dBK/qRFPAfFlMW8ZIVkIhAtcNxexEaL4HP7yXbka3aQI5Lr/Wav5cUvDJbrHYqZNh6frXpJPWSoSrECsAKyZp8yahD9yM6ifupqR+M6lrdfbopLPludshSX4A8wf2/Yf9rHoTrtNnn+rr9VYE3LPiTJ3OB/CnzucI+DNwDFNvyP8rblE++ThGH8rMHkiBN2jQS2bwnSYXhbQGVORNjSTSPj6YIE6zxbpQHG29SQcOgHQkQzfwYyHPIXUMXxiBvgeMOL+3ALeoxYMVqbxcUf1ZU/1ZaNqgAQO8NUSsNPtBs+vQWbALBMy6lYNYD+G+R7Aj6DBmxTen/HD810EDhSwUrO1faxmIkAVRVlaZ4pGrfXJdyUtdbACelKZdGBXKWNfHaK2aeINlXzDjuyOC2tQw1xlxXM7D7QQGUSLAd5lQNDhvyUSXZEWtx3trZl+wyGNsyhOkrsOicbJgge66pCH5YnrMIRMVOCdV/vyTk84pQoR3rebkT6txYjAhCYn5+9UaKzELgQjPA6m5/97bh0IaAr6YG66NSZiGusXXpQCcFYgSVVxkT4Zwnd8o5OLYqkXmAHSYXgmd9wi3AtnUf6xU9ySEdvtnr81oK8yGmWcTRNxnpQyiLU1BMENkqS6fQvIsXqhoLWQKuS1+mGBGoI5iPaDA3px21IESuoshz3tToOCiP9ZAJM4FZl9qQrbntJLh5IFfNkjWT6lq/efjmqp6Z9KaaNsGd5mUoZVapmuke4b8IGeL6HcQqIyXnndA/YGMC97kJ17b62knmj/lJ0LhGEzyTPRe/R7LxznXKClTmqNwWIW7/XhP62Lz0SaV2WesZk9sKwH3G7x+oidGeymWMSty0tFktSp4yYsIFNc5BbAk6Y8zoa+EQvxVBctnvYbPf+VS9NalyiBwNm4hiYoWq5mXUAD8dl02pLC2uWUWLw/8t0mUbrrmiweDikB7VCjZc0UsxM2d0CwFqV4tIxaLqutrp5r/FvQr7M6O6k5WIWZXIQ2OytTZsAOWpXmFkasBrAl23Bohvlk6UNabFk82JqaDAhc92zzeBltesxPllXNZbXURYRS2YHPLG2Rprw1jhyv6LWpTryKGusxheIByM6DgpB9d6v11gzA3t6E82xA0bqJlgV5Zxl14PxuXtgXyxyhiucMJFeo5tJOl0p8vEwnM0ArzA5neZk9curv9NbD5wv0OoNvf+ex64BdA4qh/XAeOFXteWTD1tHYSZAOd8cU0d6CcIscENaGOOMV5LrrrLTSPEMHjWbNErVYietWO92WdbWI+FNn4KWOSo65PFpEIM7GD8+/YonIHWG2TJE9KNcDvoPd3EUVHpLvuMVddOdG4PmfWwK9iQ2PjVy5BRrt+BnuwwAAhqnos4UHoBpuAqREGhisf4BGEb56y6OnvJo1B79+t4OhenzKK7Gz8HDEGzC62Bs4YvjBDj/QzutvBc8GD6BLIV8bo7IHz//Epe4eYrbwiUPmvhHPv+nUhX1SmW4OysB9k8bZAgV+7DkVHI1bTkXFzcgksUXdsZQI6dDIh75AYnDbQZCLfrUI5hQG7AGbK8DzZ207YnaDpen4MEDbwGZ3q1Mcs4DKx086euB4GgQfN4U3HbLOe3HI7PcypMCPP+8oIMggLIXd+WRQw/M/dWmMH98c+8QhdR/TOJE6usbdvuwpDD9iQ9aFkx+89Oaq79mCnmbvWm1M9Tg81numVuFwTiZX+9d/DKn856C+Y1J3KZQHTXuiWnlDR9C7+x7uvdJosN9nuaw0cDot1xvDGh93RAQ20DzjTjs6Zp365unWGx0MqNDZlOfeFPTPZTR7vrIBZrr0LGPTN3y903g4V7Q16ilov27Tq25o3EDajWfjbGuwzO0xJZ5gGKwSepfbVVNYnxMk2vaGdBDERrSKa7Zig4/eaceMfmjvnDwUFSTIJyKqyHgBC1FNZCY6P7mA42rmkGElA8juDcka3P9bfQ1FDRBXMze0f+PXvUziCDFaICNYjXuiX21AYQFf2sECUPKjm2YrodrwIyjN5ZGwZGTGNsdt9WUUSVQQMJg0caOvRIwJhXoTPZ+4up+2Kk7NbtYSpjH7rKpNpBbISyG7UP46mEgY+rc6Us3/hbZKV2ihFj/sCp3v63pHi8Ji3VYKgqrHg9UcBBGvYSTVoLFJBVRlFZ3relcDi7HWu62QlwHsMw86guZrblqaSd/QwZeARPeHIvP8v7sVXPM56Cw1n2vFu72+pVDUGXgD/YvrNGz0FBqKNN8UUYlM5/511aJ1lg75AlY8rLsUYEzfdAlUgdxVLSOPP6grw8U5kgPMvjtdoNHw5WgNxNmeI15GuWaLMLoIs12HIAJRJRTyJcSu0NlD62dHM5iLoHdN0Oj5LzBhyF0XMSTy/GuHcwb5pQcHp+ovz19tTBWczjQX14eKvYnJuKpXKRuSkFKrXM/ZHyCqwmt/pctrAepX7UbgRHxoNSnyC/VRK+Ru6fn3La0sz/BowjxAdATPd7JdgCZkvTiZMrikML3n3x4QQ/6m59s0HAQ+UBk53ZeUvMopg/5v6re6mT5GbCtf8GXaihfp0So6TX9Ds2pQJgEUX9Bfnr/tJNyogD7ZJNl47lRDVJwiiQNKFDUPcPebIo6Xofh0lO8jL60+PxpVhnwYU/ueUzuOWvaPx04NHoZx73Y09wrynfByKtU2HohW9K1GmP/ZMIucWr89/5LJLjIV1VafbUTzh7S0I9cNJSyGRsjoVdU6iQmJnKdQASavqWbqLIrBUDsL+6+kmPEPYiC458XZWI3lS/GbvWPZGlrqd2NgXYZKNZXQjTwv6/GbHYYm+QSGRwZRg0lel7tXdGZUA5z/wIAOAfQFsCUYI2AvhGx6/Pj1U7dORlVqnYSYBcoIXYRHLKvc9Lw9rkw5O9sDfXL5FhdgKy+4gEZZX8CH+KJSMvkv44+2LlJewlAHuHYJluQKFWYD3jwnsMhvqAVsGHuKadsXTDGt4uvPGn6Zbni6FG9M+hmH2PMHeXHejPDivPH8bQcvjoMWp0ef88ZBn/PG83eatsZK7ypbApNwB76LROCddQ6xJZ5/Z6qWgg6QjZpubjViQlzSXfGyRNYbJOs5OFB/3O02dICMRuTJAnm8QB645VpKeHBrfTngMb2+2Wtvg43XezLILev3RM9nvdeuWCdWewJYkl9fbgiOwMyqd15SA+YlEgXSzhCD0alb4Pmj/EhxuhvkSWM1rZi6SHufl+lNsxGcxgbd6YMBFiQABwL+I/gU9wd09EnRGT3DUJj2UHq+P3AQ0WTNRbCvN4IPBzQVNFMoojgTUlEyxeJIbVmvNRxNim0Jkp+aNnSN5hEgyRyDZL2RTAUov6nj4LAVUJYjuqaB+RYWpJWuAJYquoqKrHdQvWo14H/XTAooAOorRHjJbMt5TDRMzQXCPgSCZPICtQtaIy8SlxMkfUF+CXUC10fmHF1MLJlCyA9v6gbYRcbTOq9lA9d+xSZ4ysTRRdVShvIolrPL7c94muZxeM3gf4JIIGQG3zDaNCAcPaKrfQnd5FSkc1X4f/wJ/tFv3++1Ix4A6X/db9/vtb8Y0H8xoL8/oL8/qP9c6z/vtrvua3/gvnYHzrsz0M+O0c96254eR8V+c0E9gT7iRitQqAL6kL5EH3NFSVoCMfoSOhPHbdVIAx/NOMQ5Y+ikWbekxK+EY+O2g0SsHf5EehWeZM0XhVU8N3vNeD4k2rQZyII8nfQZyIBzzGxtGch2nNCGncsDxjLY2KHD6r6bYyzmUwKtivZ2LyqVZDdO2U6HQEvPzQLBZvRG+alLh5yyTMyRRPAkC2ZlDg4vm7xKEYi14kcuMfLyKZ4rVROyNaCHGEOLlBDcTCttOJTU3sJFRmZPH4gCeduhRvhp4HMfYzSLVYJQUJe/6ZOKqUfYeuQWaKwPKfh9gcE/pr2oMGk7rkJpjlyFrWG/4N7737HEAY4mRDpRvaBrhBw38TSD7eCK44ipfRZkR8NCGH6MwLkP++KGTxnOkiFr1+YirdtdhUh5lWqo8rzh4GEjnTNTUQHKHWGsykOJaKq01pwnmkkAOpQ3ka2lxDmkq3d9Oski7egu64T831exVfmVE5FNq5mnHBieDaOtM9PaPy7hsTzQTqWfwURE26j3IygvOK/d6jHQwqV5mNwjWjhnGYYiiBPZnOXZh6o+AtN6rqgfVIgIE881kQKqNyGYK8DyqzZjHFxMl0Quw/87raHA/1fsVsLq6zbyLBDJqkghJnF8ApsTIMoLsYLlpsEhF8pKl/oh2AVRxilSOaWDQQlF/6aTigjA3fMfjNWrKKv7bJiz6gcpqkuhSg5M4knJy5NVhDlCmJSDg/bv86ouCQqjLjWJPMUJXGiHFA29j+8HJ0EizsHMA+MguYpzUFtTmtfVQ2PHRb5ncrqjM0wn+8vpoBZEdtwsQkp/MYuQoajxSw3qMNYEeuAubzkUYP7G+9lwCFUs5F8cIpjdWioxdtjQVY0pfT2uo8PLS2h5/rdDWogXyiT8PdaZqeb5X42rpVWxsKu0KhZeleDTROwt7IrUFvamcw4X9EZqnv+vy/W2jNZ9hxLFXqGoEgOWrsE21YPtwYCQzqHyrId0cA0GOotSc+bpqgqc+FsmZApNOJV07LYq4+lUlPKuqaSWTUUVCl+P3LDlFG6i0Jq+0ZavWU37cOC9IWHTdcNM2CdBPB0SGWyBg/yK1bTaHVYakmjaNGKiVLFsDX50Oiz0fM8QDjA1ZnWSLKVIEY0xRQrrYOjC87cXKZLv//6ImiLxumWoGISPFG+64xbCcAJcY80cqDMjesSAWmD9BEoxi5cxDxsk0et9CQ/D+3YrJHp2W9asBlp0YWHTHeoCHAyCF6uOVh6Ge0vxP9pOuqsWhDamLDScgZoaBHO57nRaO9yTNzpizIbDAy3mPx3/ZmFcQgoGRh9+bmqoyB+NlA7xnyVruSFNGVVOa27Fu04NIIEk+TOHvCkbxiANfPlq6vH8g3H1MenTBYfC90wfpvT8y2TQNpwL/vPxo1XJJPmV0FTedhzQfDpomOGteWNqugwBH/ZiRTr7o8WKGOm879KDlFqe6ZfjpM5MEoM602adVKC1pSDLK+HSvj/ks2yBGTTnJXLDbnUVsZhg31b6eJjkkmbBvDQ+NM+3xrWav/SUcjooa+c0LYPvjOowo3T3zpCQrtga8V0WTR6GFqkpbs8PDpBfi1fihkMG5GhV6ZLAk8lC63LQcZnVvOVC1u8Q2abaKcPk0dXEmrMc0h4ASak1Tc1GbYH0CD2NiZuIGbW5rvF4TtzNxzccLJxHvEzr4qZDgg85qI43HDL05e/t3h8QhXWanlDqyJ0BFV6W4Hzacoh7TcZ1a3ZM/OH5awYraP0J2TzgDfjeau/sXRrRor2LpUhUp01WoQKLUQgShYY5hyl2MW9omDe23rg6cYae6j9hRl6sbhDmAVxxJotcip3wo1HS0a72llMbz4TF6xj8e9jlGiUFVaAVpbSD3lqkBa7LW4YSfdlNVWCa3jB5SQ16VM+/hj9EFmjkriyuum3gZ7iICw5kpOzs7/38k7P657+8E0lmJcq0Q27yl3fqqMDCDJxNgIlQlD8KJWiWZ0jh+f2XP8pFijd1POcJEsUjJmun12/erdcA0iV7JKjfvRsFLELFOmlQ35FTVr8Qd6f//k92OnK97zYieZV3R+S379aRlKKs+nS3f3i33lQ6dDzv3ua7vec/fP8F+/xffv090NR2OryDTJuDhHwHJF4GnrDK8U1J7cb7GTkVYS1cabFzWrfdmi7SLHh5qJhIILiyqtrRH7GrmHLyctUom8bq0jmBAHabsfVGrxUKJTDzGAlUx+6nsRI+6zyqjxeyvZIM4siYsTOqD+kZmLTzYme3ThbTv2IuxtlJRFw7F8BSermvUJTO0K9fmPyryGSvdibIxSpjiSm8/WbP/2XvSF5OawQK7x3cl3j+7tvyy3r+hkUWa2U9742Qz9IOCAwHpJ9tuGcfjRyjAHhQ+HShHqbjKQ0z5XH76abr2MYB1GjBm/SfjOra1+SP8uaamleYSInCU2TsJBZJeNdsUQDwKY+TSX5MKCj4KRfMCNxDROccY/OUAf/tefyLOG3PM0gJoUhHS6gro911TZ044TqAI2dx6vnnkYksmJVZnZwHELGUFXG+G11u/6aq6J+1DX1GXaLNvY6MWXOkSGoh7C8xiFtDXS0Y8Sw5y1iK9a8XVGob2lXlBwx8iNHuh0whRsI9XGEsAjC3XN2fCKEFmf2slqKujoKm5TyjeARkFoJ0KkzpWcbCeF5Fe3e6rL1fYjAn/C7H1EVLjP7RWZy2HLqf2oy5BR0Emx6Vz2qw7YKTJMCE8kzISoS/XIaid8YBMZenE5UiUtSTJA5Q+bGbrTelF2vx9Qbs3//997u/cEJjZTl5oH7RFIV9+d3XOwqKgJLlv/z913tb7HmQ/K768ssv+Hd/Zsfxzj5pQHEgXO/kRztHNHyOh8AzDBy9sCYR0/Bpt8nzt7766i+//VYAYvFXX/+1M/eqaX7+AjDTOCKCQxPt/wm3pi6zdrOvEB0VOtnztzsKiIaXO0A5ODVRMuIkXlA/6I2eV7/EcVx5R50KFLUUNGEyzS603VVUHF9t9iLGYYfUzMgYl4ePumqKuwdzwnVgOC/k5oAesbUiy/OAAvCx3B4QlqLk2WHvUpW0k076YEDNTB29OaAD6/u9ARlFs2Eo6LdDgk1XUghlAwD3XxmuK6pDyuKN0TqbghdZccW2FZlvKDkF2ejssbuPqmqEdICnMPqJt/WqVUBaREyqbrhsacbG+DAZiVVdJILoWkfIOBXz1Sgjp6nj+d8tIghd2F9ud/jb0Q6jBX1FS11XvMx1xW9xXfECKtQ4X66bBbcXN7d3VrPb3R8hw6QSnN2HYyq7bJaX8Q95tjGsdU2LgqLS8fT36izMVyqpy3BoVGPaIRJM0fKk+AKBhjK1WkAJWS8YWoVMZOGFtinJp1vtr1gy9FAGSQ04qpjKQFPnSqtEOKBJnWZGPyKPrrS/eDiH1eMStcAe4CgvQ3mGfl+sJDNyE65aP3deskT0miZIBxpYN/YU2URljGAUGL9Eew+y1qhCAgyVDPnjeLa3rHIoGlKWdVlD4AJwOBFNqEn5uiKreoJZtrrlvHo38FbuqUQQhebJUp7xqSakY9MAiOKQ71HDDWOu8pztrjmaZ3O261Kfsd0NRzNuKOLgMoniMKhoB6m6+LfPJ5+jMfX9V78B/UdjXI+IUU5hga2FelORPRxV0tPxgzEtFQfcHtOZNqWeo10pJPGzMqPCcU0b1nBT6rfcMoq1nJONUBOkmTSMVSXd/IxVJVt2s94RqthuRAOqdJGz8IVDA1dy93lR1FKzOY5qzv3VgA6xB8A6PXyKVsfzny7RT3NSb0gZOZINRecdULlno7Pl0CFDxlD61KlEeyL3DWppSyLnPrY5xe8casoWKsU0lhhZdJ2po+T5Hy3T0+gbVNoK83P0tErH/Qa7/TQndRGkpqIq42BgSCqh5z8cO3L0fdF2teTuE2ip+321xzancH1TOs1jSOQekeqopuc9l046GfiSQOJ++nRMj63Q858vVO6Qy95fdID7iRsssiNS9xNvjx0dNApLeIDfloTuQdMc2fT/yKVlce9SZtC7sPvCdu9t2H3bI7ksPX//7Q98m4N4Bl6nIg6A2HnJgwaeqkE5TE/r9QIt97Ni2lr++Tsd7vlvf1rKa3jn0xJ/88u3Pg7f7+7bHjbCMd05pHm3zb0tezJjVLhWXMchbkVyOnemz5t9xYb3uMvTnPJDMczTrLUicNPCTRKx80dOcVanvVpO0PYHtdtiR9J8MKgJpY+k072BVkcXioLWU7cWuh6hBN342Rp5bmXo7q5TgxLJhuXgRCe583nq62hfSof3umHJBqu9taaGtXhZaftYJ09S1jLuxbTIthxwlAzRVjdD6ppNW40RDP3YOumqDhtxkJ56tptvDeoo7CXw6niDSgQ7mWK8qy7F9qBiEy+SR6Ic5s0GfHf6cBJ+wofP2+r9A9ze/hKK4U6eZvEwkXWj6eZtVqmzagPxyKnTcFEESUxbuAHKa7DoW3YrN/W0pBqmvBSbw3Iy571hBXu0uW8NFRuvrJuAG3X0Q3PfVcPRTZts97kaJWQ9GexIfx04kN103wqLCVNp6KWMKxKUPL7hewOKmm/O892PHGCDlcq2UyFraiNC4jq76VSDqJrnu1+7mgMqUbjHGCIpirrkiZAUqHGfgy6zcx8NlX0D4NdQhIOJgEFlqWevFSUiRgOG2Y4n58saUngxxLkCLxOxhQ1Ah9UyadPpE36kXNCXOs3wW7uPk3xa3C0Bd7QCjoo6w+kVs+DVy/P8jUYujoGGg8QYzeiKjBnwouXx2VkpRSDgBWV5FUcxoRR5o+Tdhmfn4WLFqci2RrWU1+bRqFLrthnvTPltrlrs39WbXfa827TDnl/p8ox/3WvZ6bV0j3rZO+qFo6Xbz4teP/u9o/Z7R+33jtrrHbXraOketdN9HNk8KvbtJqyG7rOrH4PPOLrmaO+3Zcm6k4W9FNFqT+Bs3qXmzSHOcnAV/TZOxCD5OTF3foH57vFcbI0Ql39XxikH/o0VoCWH9Fos2FMu2qvQiHt3u4lwBnXTNcVozsCEZJSycxnbkrYu2F9AWN5+XouozdX3tYDavHGePhzXUx+iN67VfokLulOf4k2VXy2ORVBXeWkCXdwyNlSUmEEFhakIY/59lmcf/bgxsH9d1OXy4aFR0ugFhOrY/O9L8qFDtEaFB1Tyde/iCDaySeiT//af1vVSRN/iGBZH8gQ1f3v+i7c89gi32P/yjtzaGH9VNRmJmItkxabmzZH4yWbWpbrhrS57LkXYCHsQ0/Hq7PBOV8n+/WRUzMgmaRgkO7riuACEtIT/cKKoU6Xn964KgR8gjwFsx0NWxCIQN1xK+DFto0QHJjg94X7b7S5xrxXO6JPxWuInQ+y3gFdezxOTI3RQt6HlbVufLaUL2Geo83xIPQVgnmkSpx2+0k8GD4izOCjS+RBp797bHIj5QJpKdfQY1GSUo7JAmwGgxw58Cr0TDT4GWJoQNDCcCvMxvFjuAAIVKKequGH/rSiPF16bfRCi103LOBwcAsYBxmMbHF2Q8Q8DxriBl4t028aGmJmnI/etDkMgq1Yfz+WNHLRrnmms992h4fh06CCaaex7GVYG0KhA7i31tSqGG1PXH9RN0hfzpb7rCNkE4YGZ6oNfDoDbkLLxWgfvr9Vumz8eVFYkJ4g3u8SVN4Qr87fqfn9nvtS7CfKZKMXufKnZq1V2D5ehqxoa8UPP3z3ULeZylYxBx+K6crVhHAfaYSzE2WuaekC3AxLPv2ySkcMm/5bNRd7QSOLyeNMWYk3ZXEWlLptM5UjqZ3BeOxa7++Mc47A0LVCBk/TZzC0VNKGHScThJHcGpXjw50PM3UezWBaj/N9Kw/OfLOyjbf12SLfZtcvicOSkpppeJxb21op+PXoAX3Ri7vmPF/XQnZBcbOx6X2Rqf7mYu33w4rSK5z9d3Et3mhpVhkGoE1n2h9TRcKKCEpSa5/jd4EFxmmv1wRtrlTx/8GrNnlrB4Ngw1c3b++XQAep7GbxIlHu+v+D4tu2PQ5qaEE4WQgSzkVPaip6/u2yPXRNiiUPMZzQ4vChVurZuc3BuaUomh++PNEbmlqaPJb63Rte8la+GtMO8kntZXomR62t0tME+3k/bPjh9UKilbxU4VIEwPS9TXfasb2jd0Nek47jevgeUlBdTjktpKJFq3vgJSYUr7U9MbkHkrht2IwKtUkyqow7QJXkJFPAtI3vjqSZaesZgQebltlsJMfRgi63UHrjV0AOldR66dbRlorTuu7XMa3rlVqHU8Td1XAq95TUp6NXBz4cP1owRvBJZcKIP+Hj4ADpJR//JsP5M8AKNKa372bCuOAb+eRHqq3LcCoyJtNgzh4j6qYeI+mkPEaOxM0QMCQ2Rdd3YOkkZnusS8JQk/x97bwEdt9E1/ItZ2oY5cRyyHfLuGtMkhTRt06TMuJV3ZXvjpSw4TtqmzJQyM2PKlDIzMzMzc75vJO2uYGa07fs/33v+5/TReRrv3N/QnTt3RtJoRo+X83b+Nnebc/yu5j7aE+rI3hvByh8UN5E3TTeWtVduxgrFRDLrkYDPl+wvEzwSUDq4xPoIzJSMtiRmATzJjfCIzPSyPT3eKI58vFHMjCBRHAWYYJ7iEs8mYD1xud6Pladz0TqcHGQ4GQZY+5pb24ODXIKhdC46JRDC5weOt4ktD8ivDGHzK0Mgv3o8BXILQtK56KQABOQ0DsmATDDSdC46Hi0FSVeyN/KVp4kVc7Q/CUAxpv0FMKbB2cxoB+Mxea/Ia9oOkZlif3fBGwVm2kBk9njrwKxyyjg5SGYKRl51LU0BlMPVBCVouZ4R5o4ohd5sCRz0DU6msVa6NIEP8CpPZB1nMZUX+FeXSExyo6WetJ+ZjmHAfuXmXAFMJ7qTA9N8rHnGjCfMPGjMGVbIOdIEI7J5HGqjGwIba/tSA4HmKaTOQOuUxkRGrya6KoBoaGwMTKMs9FSyK2f40u/KGeapfO4PIQvLk0Uw/a28HfN9Kmm9FCjk9HKR4cKGxim4mNW3bzgKfIyaN0oFY5GP8h5NVICVxgc1NM6sJaVK6WqiK6Vs9dH2nARWNltkHsaHilX9wAPNVHIf52XyzppApZW487xScF/fYgzkYtb+lzhxQ+M0fOxKGQK4SmkmezlrmYxbJTioklK9DwLHXhppRzpopJJKAwzpKoHHGeaBDWhjroIOajyEChRXChP1isGxt8kEzP5tSUOjr46VOGg1VJBKzr6CpQs6rtymGG1iaSNdPnu3D1J4pxhiYu7YaBNzc5XSLMBw1omvuAIBoqGxKTCNSrGC0UrJfA63imILBXG4zphoG3VSlVL4HF/agDp8ENzQOAFOV/Kc6pVb0wLwlXGhZgzt6FI6ztGldJxD6LMOSMYpyP4g3u3LsFQlO9/4Cr4YiTnHVyRRScOnXOurk0oKCDm6KSsHBvuDIU1ZPjIYlZslr+Q2GyYPI7ILm6cfQvlKhiigkqOvJeL5LNi5ya0l33Bh7qYGvmF3QNN9UArmV+OpgnmgNoRF52duMQFWQNcIoUcf12YVOJM0QXOhA66TmVRfv8eb4zG0Vy9jCCfqFEO8ujs22qu7OXTvtjkHsj4cwZfXLi5CJ97S4jH0EGRj5u5R2NKUCcgQ5EsDPQT5UPQQVEWxhYIMQc6YAYZqU5VShOEUsgSQu5lyDLS3LRNob2KdHAVcSmDHjaeMbgc0qwpV3q7C9woz23IEwCHn8trnqoKzUrvKJxqbm39Awq2jQ8r3eCPcm3AMFOPWs+Th/nCwiTgENz9GGu0OL67ImedVgihj4CIzGkJmVm6kRwaWlpqbQI6CCczkJsIklXM+QKLQuKZkvF8Cljv0gK2X9bQxAS02s8bIURn3IQvdF1joPksy1iMx0jn70OVsxpiMELrSRqUAbQIgNJOugwhcycJimoJxbkHOyIAPoIyCZXVjUVLQ7sioZpEaUVLnm5Sya8GTZlEmB1GgHwUmha8zzPAcUvNTCY9hpZP5LHj8EeuPWOUcj5ZD7NYphtmtUw6zj4rcOiILIQQZoyKauaKEMHNPJzOI/m1JcF3FImCNYB6pEOtK6pZtjUdKzYybkGKfdU0NRE3VTQnEgH0FJwYzIQcG64z2AJCL5cbABLYHGAuRVWwTlqKp61EQQU/eMBLelklmzE/kgKXAJaBVRkMlsAHHFpnV9Yis7K1Y9VCRS5fw2KZojFdkfStptqcvmiUD9UOIQAURKcLGxrLMLMlEhMz6uAqM854WMtK54gqYti0BzKlbEqc1joYBVp6eeUHCPAbXP40A4aAQkGCgDkgqZskg4TDDNsPN4ngFyYLtsbwpAQHIGRYBNoiaAl+fr8NAZrYTMADQLC4BaE0BAHN4lsDUgUcS79WTGas0I2ES0CxQAcQ9WoLqRm3QrEz1TYFJfPqbiKPMItfhCKBBbBKmpuqxBFplMK9gS8xIHt2Y34OY321aJR+HFAONo6UQtTukpnLRYrPME9Bis+CuTmhO5c1odhfJ5cFBvNlUMr7Cupewk/Oedm1+dgQ8zlSoHLwIK+aTRn/5w4fZCMy6obETtVafgpeShelY3tyZHig6mSjpqSk1sH39tpXn0uUd4solHOIVpIv58d4wd46+tMqZjPIKursz1jmmvij2ItyVmiXI2PuIquWf5q/Kvs1G+ZmOJ2CMD7Bv99K5sl6s7ToH+o082P3JOoAuH+8tn4YwGUaVzz6J91q3qbOd0HK9v/qyMGHEnYlah1MWaubtQszC897izHTi/eDuuPxZeQRSmBppuyitONp+zljZfafiy/5RrMojhRm4WN5Ku5qzqKf6kgaksgEUrNHLlDfDBhfUahlsHpJnMGhnOw0BenOe6OYgWWIIO686L4HVp/lpFCyjAMrOrAFGWQ94zLP9Kn9OhoFYxYM9QWrSpwP0JtgI5WB9pQYSXuUq6c3cW8iulJFKQ7IO5OyMp8I5fLZgMXYkBmvgQA6abYXzZuvG0tlUKh2F5BqE2ZlOgWLePKe7KT2VKvYmM33QvloTa+fehGbxRTAyBSOTBR+ahQOTdbH4RjTAck3wtDWgESEctBErnDdbVy8Fq3TaIXlOgkDYjgeYNrCwAdbxGlBkYNnaailbmz8hN5NJwJqq3s9g3Wje6NbjxaABp0xhSwSqH1QzLwMrtcVgDau82ASSVBuC874rzpkbRVWmA/8sWmU+0ASPBhtIpsJRrAGan+T0p9JZ2JSgAUViPZwNBnk4CAbzcBUMOyKaVMZ8aeJLbjoChKnQZwM2G2grUbgG/TWG6s9nwRCP7q9vqydPmNuAgkjFWGBtimmF1gSSeQ2znjIYaFeR2gwmAjMYXxUicP0Fcqi2jUA14qsobObkMwCIl3ep1vF9HN4AoCBsrugAvTm7nGcOOlPDIXZuE30IVlW5lJ7OQnLCQzB92hB2lDIZ2KwsgIKNZWUqOEPYqB9AITMMuj3M9Sbh9h5AQTXam4TpCssg0oGpAMvABnSL8VbfNXTm9ExPydqODpJjLaidcSMSxTqcnJ5IpAzzI3is2Wfz5vMAvNn7IJhybQjrU7M5IwO/9QrCYK63gmGnHIDSkzG4MdZAwiYnThKvXu9UB6pexHxoEgTCDuWACbJvLwOzb4sJrBisL+EhVMUgvcn1yCyTTYMjm4x8EdGONdKwPlWlg+wDTsIGt4yRRaUYyMGG+yrnVVOzG0tni/lsJtYbQ86sZuAiYDtSFQ5UFJSEdSQnifVnZTBYo34OrtEyh89Wz3QZyZ7AeRuMg2Zb4bCqrn6+H6RqOAlTtZPEPjtxb7qEf3yDYmHPWdwsdtJnHkyOn/R5ENikz0SwozT4LzhDDN5Va0FhHsWFYv1aGhyEpKeskwFbgvwamrZLMQNHY+3chmGzrEDOzjwK56zHDOaSZvCNgPOn+cFTcBznZyAw2qyN/c9UOILvbJUz7gM7G5SETZGdpLN8DSiothIGPi+Hk1B34CBryrw5XGvmzbDneFD1ADJQPc2QR35TvWA8B5suToNgNdi4n4P58iqHnSmBzU0CZ0o+CF4BE4KN6pMgHPb2LG2kUiWYymbBqEo+c4v5kjHfETAbj3frqYKLnwzjvSUd4oL0XC6Z6ZnsCUsFTqt9EGz2aUP4FtTTXXpwbh4IdsdiQoF34X4KOpzq1sbv8BeitaDQscuJYh8JgS1Manor6ACxb1lT9qHQVmqplPnl9lQo4QuDJmStDrTMpwBNCHwMbgPW2XeFRuuk4/nzp86oiy3aOrbpoiULm2a43uTaWpvgTdDazNvcRgCsfXCp1fobceM+2UcGWa0NYXu4+TdsThFAwfx1mcIaRCqlJ3TE/VkwCLMcBxiks0RgB/VBCMUmAhWbTJsbKAYo1kdBFWtT2Nt6sFtV0G29l4Hd1lsMdigFm1XCWzAIg7m7ChZUvcCncl7Gzq3Zz1gjTXWli/u3Vx9Bw2RK7yllYKYVQEHb2qawE/G+bCrZlU/C5lqBHGySUuWwN0LmcabWnkNBgwkChbW/C3XO8xqRFNY6rUNXAxczQDBk6fqC5t7VU1yDpr9wEjb3dpLYW/GlyYxuPcjqh9W6Jhb29s3BwrpeTSzMxJfWMlPyQTBHbENYx7FUT8LeR2EZmF+0GOwIA5DASbwPglfMhLAjqbWjTwrq8qYhQGzxe1fE+mFTATwEK74NBeYGM8FpECjwZsbmsH20t5RZUdIzMegqgBpI2PS6TMJHw1pQ2PTahWIHgt58Olb0rDCADQQwDjYQVDlstj35bL9Rw4tqGAfLtsphu3JPPgt71IllYF3ZYrxZdboRezNNezehVWih5wGVNyb+aR2ahg0JXto5Ws7AgdhhvQrDvHItKMyIXWhN+cMNBaqu8m4ftSnXT8MehXpp7CSjskF6gGHnihkjOxA0F4FgsLlIBcP3klwx8N20xeBrCFZ5F2AWEYRBraGMwVz5RDRp/zMFSmCHR7AtfQyx+qodBQYsl/uH8Srr5aYj4gUuanKweIecSrcgBqFADjauVbnANX1VFG+VqTRsboFloJZrMt6sXM8jzX1sqof8BfoUL479qMRDw6Z7NfOwh6l+HjuLMvGgOZsPgs3ZbCi48i0xvVBIFop6BjbtqJmHmp2PdzoBv55cKPYW3cKDbtH9FOz+pUzh3SeAorDbwSAM6vnLWHAlA986langpAKfQfspZIZBhtydSkLtCQ/BDNmGsINDt56Kg/UEsCcowSDsTsUBYhVrcUGK9VMwxZYp7G2PMaBnM77JFey2B07C5qFOEltbCwyqrZ+C1bZMYbudBcE6ehAG63YVDDv4GqV8tpZ1PDAONmmscthps5HPJI2WWGsNt4llNLCEEA5awgqHb329J2UErl/1U7D+VabMXNxvDCfDOKyzSYDzVIL8iA1h/YjjrAC8H4GCsHo6QHwVssUCzHvhIWg9LQjbkonulF6A3cwGULBBvkzZz9zNzfeqf8/Ao2HXj2lIGGMhZQ7bY8onOAX1GBgH6zFVDm9P5YOjgp63OsDAmwgHix0pqqdWBY0UcBLmtJ0kcg2HE6qphNHAJS5wEnbb7yRhqoRWpwLjqhOFzHmgjRgxV2DX1uBeFjY8V9hArwQDYa8CHGDN5gapvdvvGPFk0B2hl4HdEVoMPquuPOwZDJaBZmUy2B4cz6bT4JTPwO/PoSBsRHCA2M5hnwtXw0QPTsI6h5OENXwDCsZO0mwwaJIGwWCTtAqGHcHi2Z5+6DcFARTMqZWpAENIGIVeIwV72xAMwg2hAmKtPZ5K5oKs3cvArN1i8Fo194tc5Q0yt4T3UngPYzHIfStqYJ17qHpZvDn26sWe4O9NIBjUHMsY3jp69bSRMqB3gsEg1DqqIHbi2JXKZmF1xUOwiaMNYQ2kK1nMGLA7owAK1u3KFNb4ETdiWAZaOc8dAjwd6F1EvZ/xFnmsC9ErG96YW6E2IoR2EWK9ekJP6/lEQyMqGbDtlds6HEK7lJVkxuM5T2mS4MyGGsYYOAmbrThJ7A1vFYTdU9aCwh7/ulDYGDcFT8MWq7ioGusEGw5rQfHNFLTPSZeejPeW9MAvYaoctrvrqE0oJsOogKTixSRsz6YACuY5yhTWMer5uBG4XNgHwXyHDWEHHT1n5Isl2MqUIAw26FQwfA27a/jO0AdBa9gN7a4jHQwYvFNGvBjrKnWX92a0BfG8AU7IsfY/s/d5S6f1XGXNblrPuYKre4VtZAdbG7HljXgpnzcyxer21KvwgLkFOj6FjInNCMLAqmBrKzRzF3g8bG7xVp0VeThw4i9QiHmuHSKtMmOfqFXU64O58UjEWBbLp9GlMZZZZ8gkM8GMPlCHY/oMIzcBBySS/dhyxvHR9USiCSW3Q7ryht6XyC7PYBrAXAVeyiX0ooFnukuplHkcDYYxrWIcCjEPEVvokjrOUUFZMgRpaNw4OJUgohUFYArQ0BhBx0JJpqCjOJQfRFnqnxxAmQ0wDQolBrw9fcNALgBoCEzA7v7wYicGXP1/UgAEOvYENGP27IlYOeiSdVgikezHZxEPSEBPJKYjAX+3RCvGYRoBkGUZaO1VDWM8kjG7JqzmTuXDau4qKAawCgnPoVpAe3dOcBhw5bjVVLZnB8Ow16j19Vu7aIKjTHwOAyaseCx4TKsjtOEQTNq4aM5RMhAEOi4VKo0IB+2+1OhnoBqoaNtNOjrceLQcNPdoqNjsZvCUq4MnXq4PjEXJQQ8dgxImkv3IMsXR0fREYipM5u+NUMwfBq2doxug5VYvgOq92gkgRmBZCXjOY5541dA4CsaYnXh9jwQ6tEKlDY3TIVJ4HPPwJwjrdwYwwOUMYICph8lQuUcR0zwQeDsWy+vLEWMdhgsAZgYm4OzxtdHlbu/1D37aPY12g56admAZjNDrWNwRneX1toybtMvqbX/7MLKq+/G2vxMA/sfbocunmQEHNA4pAx7E616q0kSyH51sHBNRTyRgpgbzIrDWhCoeriFMF3IA8C7kAExD9LpL+8A34CcW+ER6gK/wErBO5U0jAIgi5OjMGxqbkXEQAr+16n5vFQC55lgoyOr7SMbjubwzmgRuRpNwzmj8HRWuMJh94GcACfwMIIGeASQCZgCJgBlAAjcDSGBmAAn0DCCBmQEk4DMAaLExQ3siYGhP4If2RA1De6IytHsT9zh+rwlDByZvBbxe26NDnMP2PZgZjZYP94lMK/LnVrUgtEwfGAmTAcsZARMkkv3Q/ONwXE8k6r3hfkvxFc9hJXCZZSE+JVWtw6dfj2UM88pNq5joDbWeTVpP8c2Y9rQumbWaMdabLVRdjCu0MgWshILv9f0sCDXP7IOw1t/WA9bRaKLeI0qU0ukV7thjMEhjRWaan7dKlcCGxnEwMpEsxM0XSZ50vNWtBFZ6jps0/7RKOxIl90RMGP3JuOEows6WvHxYUDGf7OkBB47pRfD1YlNdoZiYM6ffiBez+blVdNasWfPnzInFzJMG44Z5YkqskMouBxF7586vTMDK6eb0fAFs6mD+G8uXUmUzhQIj3TLrpA7wHNpu9IrfsM98N5aZx8aAPSnq0YTeb9kAGjGfvgMEnU8PKp94r1G2+7yhp1LZuC8REzEPyDEGwJuDwlgP4fo5ziMEOZuHeBViyWL5MZtLWvl8oWB+vJIBnLcQHi5ZLL8fMZ0AWPWS0yslcYbZDt48MMbI+8+zNw/cGemG4v3geA7rTLzudFSP9RiZmF5KJLOxXDJngO/KgW6NHDiDPZ0r1gdQPUZmEgapnhyEZMzTd8AsGUkAzcWShVjRHtaQINBktlTE59edKhV6QW9AEgkDLDCZtTSZWarPmdOvp0pGrJRJGN3JjJGIAb/iC2torEPjxRU5o6GxAQ2AcgMvXUxmwN0UGjSWlZL9esrIFMe6oGIJHA1UyWqEW1j5Y7g33MJHe4OzOSOvF7P5efOQoonzRnpFmWzGWFbSU75ckpn+bJ8BCS4Y+aKvrL16IdZnrBjvDXcraYxXrBdihWI+melpaBwFkeWNXL6hcRJEks0nDNBvsl1LjXixodFXL70APhyHqAmcSZjK6kV4jl3ZbAoeSc/n9RXedrYKD4hSJrmsZMR6dWCm4xCQ1XITEdKqndQjCIe66tCIpTUMYFXSbdqWIh39pBzQ0DgFAbp/T0ZQGMVUIUsxqCSSBTM6OIKkoXE8ArItEFVYtyFORFDVJhiFIHRP4zgk1cZpQiNew61Do1YzufsM6K5VhU2CytxVnQBlqhWtg8odlZnqAvqW6/keh5nYv71lqWCu5h8LZ6zK1MGF1ZK6Gy2Z8ZvXaBhhpV4PE+E0ZSMORbjNs7uUiTv0YP305lOGXKUcA0WsYsJlli+eAJVV9TMeKq84BHc7mj7QWX7rt7cdKximHSuMVYXxcGF5oJkMF+P6ZwVyNMYEJGF1G3c2IMxRWeunt7HKEKaxygis+5Vl7prUQRlHRdyJmKNMgL4rjFUKhDCXzcX0IiJ1l0etgzNVwxoJB3RPj6wKUM3kJKxmQuRdHW9n2EApo+fN+X7eKFgLZld5g6qm54f7k4VkcQJSbGlyClJuDBjxUtHa867cj6zpWypZNPJ6as6cVa7f1WbxYG5v5BE6s1HLSHZpIZspjyhFo1B0a8ETUh1jfaipg/EoqXsI9omdRWuuQHl/q/gDq60Mi2CWaiIGsAo2DUM4y1ae1dgTnmrzuAOqavKC7q7tlTqzqnczS7PgoNesdUKwkTYyRSMxooLoRTPI0wqOcGfK5buYQs582ODSry+s2skguJlbHVpu1bbcyQqpZNzwZOcJqnYyP+zqZH6xu5P55bBOVrBfWNlKWuX6XfXOHswsyFi4zN0BPUJoI1jrAN1a8YY5GsGPuxvBL7eKNBUNwDpf3ij25rPLMzFjAJw3a5XLH1ht3LyeLBgJN+4Jamgs3+/l8lnw1Mg7xlSCYf3A/WzKpdkIFEmDByh5R01jer6nBHjHDbUnih7PZ6vpToVCZqDTTOAl7M7mHRAcSaaKrhJW1ekGzWc7+WQhm3HBw2Fw9dbLnu5XnZQ7oOqkvKDbSXmlsMaxGZiTKmeSyWZz/p5S7ga+xpozZ5UvrNoNILirG0Dk7m4AAZz1Kg+IHoMAhXKHVJXoQ12u2Cd1D4g+sbMw5WZOGQOglcvH6g5zBycLseXZfGKkLxTscNdj5De2BX3GCsBVOoNb5xhpQ2NjLUmY1W6qhbRU0FwL6lRHWaV2vbxmOxkldqZRgbpdjev8Wb3fc0Nm/cZARe4HMG6ZM/eylSYTRqaY7E6ChlpV/VF9duQErMQnQCTOpMsFc3kfz5DlkbmHLI/QmXYlvnk7hJhzeoTO+GXfZrs9p+K9QdV5gB92zQP8Yvc8wC+HDcI+R1wtEsz7QHCX94HI3d4HAjiLNdTGEka3XkoVY+btS9mswDuCZMZ86OapcyOGKCR7MqA9lveCZ5PTMCRMP+ArW9AlnU3mC6tOxCG4VcKyc4rruQJwZJUbuYaKIJVy5+IKqE4VvKCp/3EIoXs880phft9kXObgCan6fR/q8vs+qdtJ+cQwR2e+UfbXZypK7G7rySjMmVXZsrtSeqYPUt6yIXQl/bdkvrBqR4Hgro4CkbvrZt2yV2cwrt9Va/Bgbo/kETqrHUouC8cK2Xwx1mukckZ+ag94TpAu9FjvGPPGsjlzfEENjcN6ekrdMeuFPdiwHtz3GPlRZqi5eb0VUFmfPKOnJ52KLTe6enIl8EouYQ5LXfaqi1whrqeMyrumJixs6quMzsShhVI6ls8uL9RIF9KxAlhHUDMdz2b6K/QsLJ1N9RvgnXWNiWe7wZECAzXSRtFdzYYguiZFu9sEW4J8dnksk82nK3Qjns5V0w1jyXTBSjddSlViTMfGMHKGXq1gM45dVtIzxeRKI7asozbV5fREbSmD4qb1YqzfiFciRGuJkEy44syuMU6Zb6uR79GLvWDtRC1tUI7WrReKtampJ1WqzWx6vIY7B0eb2/LE9GIxY+oobyRKcaM29Xqi1qReR5yaLC9eSgN/U5OG4rkVNSaazcQd5oxl7ZGkzGI9rp7vMX1+GY7UAqeNfI9RW1n0fI/TfeHZRMJpw8OdbNVmRzuD3e05whSBhk1ki7HiskisGXTpxd7wsB0+3BW+rMMKbvYEt8UWw+hWVHAYBId9wdC0W+CJtMATaYEnEoUnEkEFQxOxddLs1lWmvzvXAglPD5TDR7rCk8taYgMFM1u/IJMyY4zyCKKxATvKCJ/ECvfGiFRieDOJxBBJRWLw8DAyPG2GD3KFd3WH24aYIcVeMK8Bu/fGMsZyzQzLlMCytUyyqJg/kwUzZJL5w1pmBZ5dlcxlWeAsOtBJrXSGmkwcGHQuGokVs7FkNDLMFwj+HWuF2gl1Z/PL9XzCnFB0RyMTTCGYZhmZRKWbrcjEe/NZ8JhkMlRuFO0leTEdsHUwKG/0mF46o6dtj4YArOV6sXi2lCnWB4MjEMhIWDjIfCJM4NIuNGp33jCmwgR2eQulXC6bLxZi2Ry0el4MfKsO1aYNmrOEfDZXmBQAgTpNCWCs1bRNAVTCKMTzSfPpchDaVeruNvIxcG+Aq4TRD+5cM8ZyXAEtCOgXqjhHVpX6zqgFBMNGIbnSnk4HwObqRROfWRue7MmAO7/AklgJWyFQLdhwtRPhtJA20lUQl1xPhYLaj4MC+7BADdtmQMPYf0M7to2ZS6PhgP3TXBPpAtKlVDEJyWcCmjKzGeeWG0Xd6aPqIVKPh4IgPR5kNBwB1jfcLwKFn+wP9vuGqcEQ8AxTkJi9et0UQKrh9R4TsQiozSQsYXmOmVgGrPB22nwDlnZ4GTzoSLHFD1ZX96JEEB06OyZYV5EtFCENAvM4TcFY2d/MCEar3mZ6LTDU1/hYp6eJZQIK7IQhFuBzSuORjLm8GK1Fl8eCdBEbM80a5rCcULWPQsza49LQWTkcDbpWpp8Z6xLH7akOODY6b3RPgAqr07rxUHnGJjzDelmsd4HbI/ejLieTN3LgswOYhTbXAjubvTEgQrXZmgJIR+NNgaD+eZ1fd26qzie3Jmi5lJ4x268eB1ib/vgV7ESsmZ6/jVwTwYl+seVX4+BWEzxlHQclug29WMobhWE+KSi7v2D+YcKvxuD5o4NyDhL+SnjHCL8yfQPALBxiDBTz5Y5TMO1sGg53DABYzmG3/o5gc5UunU1bw1CuCLFrVA/wV9xn+v6GgPk1ZEJVj+U3aY/D8qvYWblc0dPd/Vbkd2/IYoGnRlax/AbsdIDtQDpnTjxXAotYQJcHq7rMSVIxryeLhbldqWy8z7wrt76PsqgN/3E8z/1ozRm3xRb/q4wr8f5txq3/MuPW/2nGLf8y45b/ecb/ro1b/qdtHPmXNY78T2sc/pc1Dv8Pawwejv2bjKvx/mXG4CHbv8m4Gs+TcRiSgHO4MH3anDmOkQ9WVEgMx+2aVZLB4EOzInicZr4GTiYaGod2Z/Pgka/1oV0sb+T1TN8wO9DI57Pm5DWXzRSMyeXQ6meCZVEsqyetzwG57nQx1p0bZaSX9+RKW2d2zub7NslmjAVZsEALLCEtS3bMxPUcmAIkFoJsxpfDtzOWlYxCcRNz8KpEm+ARb2R9SliRVzLcUs9tBO5NK5IxZYmV4pJsoViRjbRkC8zJ0Pbmk/Its4lSyhjsFFgRXUEbm3oeY6StYdrIgPfc4FtX8DEmOB+6MNYns15bmNvODU0Ylddh4G2e+RTdHxiONQ/xBILRwBfWFlvsC2uFhoUhYf70WiBxWyBxWyBxo5C4EWiYP27YrwTz2bg30HwwPswTaD0Vh4VmUsN9oebzcG+65sNwP2s+CfcnDB6D+1OIxCCBYXhgekLCSOuZHrA7bKyUAV//xotGItarZxIpsCxrvENeNPLpZAZ8b1wRDyplwNILI1GXymZ65s+f2lgXt0wbLD41l+3Zn6Kaa1/Awvs9EID7i+4qFPBFtxucCtbhZDOxQs6Il1J6MdlvgIdOxd5YXi8aprsAb+YnQbDq2gZrf9MRCGZLWHg6l4plwELeWMFcB2ovFgrCGhqn15ZaIq93FzfDs+lsIjDbdDbR0NhQQzpmhrWAXUZPMtNYA6jHwZroxQGknov1BdcCUA2NTTWlZdakNtSsS0CL2KhVm4Bk7Z0nzBJsXhNaA1RbnmZVZqJQs0QV4wK3ykahgKy4mzZ/bVEbWwtVY7ZmhZB1t1hzn267NkjbdaB4I3eAeCN3gJZZzMaT5SOpKgv6A9qpzNs1qzH18s5kQQou87W0a5mthaoxW1O1M2pjLe0GaKt8nFNtVl2mzV81smaRowgW7bwaGuuRcSqNVdGEDsw+b/8bA+e9WLWPgUMtwJcHyWymPhge6kHiqWzGGGUH5o10tmg9rDCfxmeK4yoSvZDNgEG/q5Sw1lkVjOJYlBQ86kAKwaMOZLpmeZBSc3+V8UipWcfhtrjqns3WGuEKtnZ1AhutjISEmwtdxtgCsMtqeRVy+RFvubHB/MVamlzpA9WgudX5C5iKNNUUB3y0OX+II7yyIYQd5p2WjLbDQYPls+aahWI2b67ULM9qwIkj5k1WIWbPuap3RxP9jPW9TYUY7SLMWReYOYFyTISLrF1wzKWnrU4CbCuT1q1dOardwidqMOeMiFh9yUyioXEiBLDWUZeJMITIm2fRwAUNje0QgfVNDzxSeX8BWFnK8ayy1EMI+9OMMhKFIEamlIZnDSQNjROQcaw0Z0DkYMWqkS+CjGPmMuTy/knTa4LBPXq2uymAtSfVQK2zAlA7d2CXYKuloJTBd1VWOxca4716fv78ung2UyhOnQExGUvU1AizQVMEV64pamicAhGZW4YZlXO28kY3LG1zsTU8bfuTa5h927GspoPZop5ZEcsiDNiSIeKZbYaIZ8qqdx2mLGf0gI3lkuDNaDoKPGgO1Nn0OXqhGPaxNgAW6uopcDcJfJGezBh5y6mNQcVI67k6lKyc3TQvYB/s7OWavVylsXIrir1gxCuuAJsBlZ81FTqREazWNf2k5RHBTg/m/WnS3AEl+g9ipvQiiFJwV8M6YMd6AZfXMwXgN62KTUJxy5Ybmah5xFe+HsWkwUvOQk7P903GIj2pZDpt5JF5gdYvFPN6KhZF51WxkDocEs+lW6eigFQqHVuai/Xq+XQ2s2IcEktmeqLIwqa60xHrwUFhPJZpnYAS9yXTyVhfNEAeQeqiLxLrzeaTK7MZZCntOsYG0ilkNj25YixbKCDT6En26GZgf3QKkrF6R8ro0eMrGlBU2aDBUsT+aCyCTK58VqNJIetfPdjPZQvpQo9vNjHJA8QSye7u6gNo8KswBhwsF0um9R4DrG4EH4EVjHzS9C2WzHrfuyJbKpb6y6fdNTSOcsr0QuVIcTBUViXLe5OFHPjyLBOvyMc75P3ZAdP0K+crNzQ6MwXbu0UdmU5yyrK5vJ7JlrdKM+f1xXwpPQbG2PFHO2XJnuqRemCYcIiMTMHIZPv1WCkMLZfpHxDlMmXFYiFWyPU5q90EY3oMcFYeKL75l402YtHIcr2/XGt8ohYJqaAbhSjHBHRk3SOOuk92yHLZeJ9RhFQeARl69Qw5MLmDQc4iOsuRS5qmU5GNdcr0vN5nOJIe5xImEinDPLnVltY7pBlwW5YHtwiRmKOWE2FINp1JQqtYHRusjf2gjeAcHaCdJ53tSqaMjFHsb4V2nuqoAFWCPSL0Q7WXTqazlerF0unRKJk3y3TWUyWnI0il9H4dalDmDpAt0KKYI44jP1e07rRTNMUj0h3WYW6juFzvdze2l3InD8YaR/JjPKK+SCtUs+B+Ip9xRHTm2FvKrCjpTqnTvHryegbsG1vIGUa8t4JM8iMt5m1ANgNVdE8q3QJvWGtM6oeW25KVsEJ4p7eEOrTCxoCezTgOoHfHBAeaO/vaBI/MPF49psPl9oDojF8Hl0eg5lo5y7ofWvJ4NgNeajq632iX1HGwbEPj0Kqo2m22BzdG9r2P9QoFbH0KvpfqMQbmAuEMM7j8HsUaoB1bhIDXOnOriQBuSFzPxI0UuP9KdifjOpg7DLbD9Lj53CpeHCio5kvc5cliL/g5zPxV7DUysW4woeyNFfVC3ygz1I5rCcHSl3hxYIwtsQ+0ccl08FykLpPK9qb1TGbOHHOKrXclwbwkHIk1g8GnqCdT5Y1A5lZRq54F8DWSWVOrp+gpDzLDzMH8ftXaw8d+vWR9FTu38l6r8E/g1D+Bk/8EjtcAVxu/FthOt1cH8OQAuDebL85vwEPgDaD1GrAeDyYzxaAMzS0V5k/BQ4lsqStlzJ+Ep8wnbE16qZit7Blj3lVmrB1cwbNX80/D3um52Yk6/04YRbDhS6lgba4APpDT831GvjUggl4oJAtF3docoBJrMiqW1a+tX+6kM3pqxUrrlrZgL7eIV+f2drqFhsb1a4hV2XLE2ieuErf9n8QtGGCWU8zmGxrn/JN44HFxNctwbVEL1RgzMTGcP60b/7n/hI7ZS0wy9uPYDf5NZNNbZczn+7XEd+DmtDGVMuyiNzRGYfErT8LB9gDesIbGzoA41tZKRqzYm8z0gefpRgbsW5hoaOyoMWb1UXwhngUbD0BNDhsRDD9GJm40NM6GxbXfRzgqaIc0NM7A8p6ACXou59qhy/W7oXFozLFKppiybnBHuALNleBm+FhIuDligX3XYZGMgWRxNCQ8ntcLvUZiVMy3RCdvFIrZvDHCL7F2bneG50vARmNm10+W03alGe81wIIzPZnqyg4MjsWW64W0/azGXDA8yA6yRuJiNl9QY7FCMVE+W0Ap/wIzmMoPkE2Fi6eyBWNELJazq1YwUt2VMXdkzF2PRLZUNNOqj8XiAwN6V7I/DDq53RzmctZMKWf6tGlOJGHkjEzC2iLJA0edXCzWn07G4im9ULC/H8l0Z8GbVvNM2i4DLBtJFIr/II7ele0Hp40U59cQB2yZXMro6a5kTylbKsRypa5UMm4uHI64oxdqKGXtUSqFnBccBVPGJnfsXNZsR2dksF1GHOy9P8uNdpcyCR34dj0FxWe78cCq18hX6j0ngMdUuiEgaqUOY00w1pPKdukpe2fVBHj31tna2YkUdjR3tCGF7e3NUbQw0o4RhtvDSGFbewtG2NbajBa2RlvQwmgLJmakvQMjbENrqLUzgk62taMFrb7WdkyerW3t6Kq0trVihM1hdIFa2tpxwhZ0PaPtGMVHWyPomJHOtvYxSGEUnWok0tyOFIbb2zrHoYXNLW1oaVs0jC5uuDUcRUdtae5oRkujnZEIRtoRxcVtj7aipZGOjg6MtAXT5kCKiRppxxQ5EmnD6DESacPGbcVVKNKCjRttwUoxioxEItgy45ooEgljU27G1SjciWuicCcu5XAHrr7hNmzcVlyNwlhdhbG6CkdwlhNuxvTASHMHrlTN7bhSNWOtrhlrdc0t2FK14FqwGdtTmiPYlMPtWCm2vs2Y+oY7OzG2Ee7E2VW4sx1jk+HOdoyrC3fiPGy4sxVb5hZsmaPYlHGOMNwZwUux2mjGaqMZW+ZmXModHThtdOAGjXBHOzZuG65UHbi+H+6I4urbgfOxYexgFW7Dxm3F+XbQgTHSZpy1N3fg7Lm5Dafn5rZWjLU3t3RG0EMo1qk0Rzo7xyOkszpjnW3NkQlIcWestb2jdTRajo7aEWttj2KidqBFbWhRCzrDKChrFB0VI4qMQoqQkTrQFehoQ5ayozXW2dbSjI7aWocURYHtdrSg46Jr2BFBi8Ko6e+sjuZWjAytNLRm2tH6bG9Hi1qR+myPxjrboi1IpbVHwYS6OYxOG620dkysZmTl25FlbTMnu+gu0wZ6YxTdUm2YqB2xtmgUbXZtHTEw8UQn3YGO2g5KhVZFG7rd2jAZoj1DG9rC29CN1YbRG6bw6HZEK7PV9OVojZnyVowctHMErbbWTqQ5t3YAc46GsUCkA9PNWjvQcdtB4hFMXLRtt7bFIp2YLtzahs621cwWExfd/VtbQLaYtFvMtNFOFQCRzjDaQlrRvqUVvC/tbMboK4qOGzELhrbn1gg6btiMizGCsFkwdBdrxdQX3SPQzdBiWjR6HtHSCdwPusAtnWaB0aVqQXeJFtPiO9Gt0ILuiS3At+HK1W6mjTbNlnZ03DYzLnoEbcG4xxa0Sbe0mumiTcsEWlrQrd+C7g4tLWbimIZAT8BawFAcxrQD2thbMKYTBqmiZxQtYXTUZvAQGGO1zbHWNsxcraUZOBeMoptNRaOHq5ZmZNpRcwyJ4uWtaGVHQY8Low0z2om0u2g72iajmDlPFJMb2pIxtwBRtOaiGM1EYm1RjAPDTKAws5go2u2hixIxGyGC1GakEz23jnSibwIi6MaLdOBkHRgZ8in3rAimD0SAhwyj+1ikHby6wKigPToRLYuAe/VWTI3acSljlNuOUS56EhNpA2820BOkSBt4EN7WjM63rRNd27YOs7bozhdpQ7u5CKaJwC1lGFOo1ihGhlEU2nNGWsDLI/SYHGmJhZvbm9EOP4L2bBEwjDRjbCKK0WAUUx1MPwZjTDN6mhAJg+pi5dF2jEvCzDDCneYYgvZZmPvFcAcoFnoGEu4w027GAs1tmMctYXRfCLebcdEuPIzuZ2Fgsc3oWUi41XxZhW7ncGsLRoZuiDAmySjaQYajmOwwg0oYPXcIR8x3am3odCNoZx7G3CyFMaaEdphhzJOecDPaf4QxT4HCIxCSwSBcj+VKeSPWn8wXS3pKsYL0IljVMyW22ZKtN95oSSxWKHXFFlnft4CvWWL2AqT8rHguN3HnzbbZ0dq8Z5H1bbg7oKGx0UvsnEylNslnc0v0QnHhgLWMZjvwvapJWrv+BJAEQRIUQRMMwRIcwRI8IRAiwRIsIREsIRMKoRIaESLWM8NYYhDBEoOJIcRQ89cwgiWGEyOIkcQoYjQxhhhLsMQ4YjzBEhOIOmIiUU9MIiYTU4ipxDSigWgkWKKJmE7MIGYSs4jZRDMRJiJmOlGixfy3lWgj2okOopOYY+e3PjGXmEfMJ1hiA2JDYiNiY4IlFhCbEAuJTYnNiM2JRcQWxGJiCbElsRWxNbENsS2xHbE9sQOxI7ETsTOxC7ErsZtZKpbYnWCJPQiW2JNgibHEXsSGRIzYm9CJLiJOJAjDzq98dRM9RC+RJJYSfQRLpIg0kSGyRI5YRuQJligQRaJE9BMssZwYIFYQK4l9CJbYl9iPWEXsTxxAHGimcRBxMDGWOIQ4lDiMOJw4gjiSOIo4mjiGOJY4zs7leGI1cYL994n2vycRJxOnEKcSpxGnE2cQLHEmcRZxti07x/zvucR5BEucT1xAXEhcRFxMNBGXEJcSlxGXE1f8Xw1fSVxFsMTVxDUES1xLrCGuI64nbiBuJG4ibiZY4hbiVuI24nY7vTuItcSdBEvcRdz9fzV8D3EvcR9xvyl5gHiQeMj862GCJR6x+UeJx4jHCZZ4gniSeIp4mmCJZ4hnCZZ4jnieeMFmXiReIl4mjiNeIV4lXiNeJ/LEG8SbxFum7G3iHaKFeJd4j3if+ID4kPiI+Lii8U+IT4nPiM/Nv78gviS+Ir4mviG+JVjiO+J74gfiR+InQiZY4mfiF+JX4jfid4Il/iD+JP4i/ibWEQRJkhRJkwxpp0dyJE8KpEhKpEwqpEpqZLV1Q+R65CByMDmEHEoOI4eTI8iRtnQUOZocQ44lx5HjyeHkBLKOnGhL6slJ5GRyCjmVnGaHNJCNZBM5nZxh/55JziJnk82kRoTJCBklW8hWsq2SazvZQXaSc8j1ybnkPHI+uQG5IbkRuW7dxuQCm9mEXEguJDclNyM3JxeRW5CLySXkluRWjnKzxNbkNuS25Hbk9uQO5I7kTuTO5IbELuSu5G7k7g5uD3JPci8yRu5N6mQXGScTpEF2Ed3kGqKH7CWT5FKyj0yRaVfK4MqQGTJL5shlZJ4skEWyRPaTy8kBcgW50seCax9yX3I/chW5P3kAeSB5EHkweQh5KHkYeTh5BHmkL8ZR5NHkMeSx5HHk8eRq8gTyRPIk8mTyFPJU8jTydPIM8kzyLHLdurMr8c4hzyXPI/PE+eQF5IXkReTF5CXkpeRl5OXkFeSV5FXk1eQ15LW+XNaQ15HXkzeQN5I3kTeTt5AtxNnEreRt5O3kHeRa8k6XHYDrLvJu8h7yXvI+8n7yAfJB8iHyYfIR8lHyMfJx8gnySfIp8mnyGfJZaP0fJZ4jnydfIF8kXyJfJl8hXyUfJ18jW4jXyTfIN8m3yMXE22QdWUe+Q75Lnk28R75PfuBJ50NyEvkR+TH5Cfkp+Rn5OfkF+SX5Ffk1+Q35Lfkd+T35A/kj+RP5M/kL+Sv5G/k7+Qf5J7mW/Iv8G1qe6vUqsY7sIAmKpCiKphiKpTiKp24hBEqkJEqmFEqlNCpEPUmsRw2iBlNDqKHUWnIYNZzCpzuCGkmNokZTY6ix1DhqPDWBqqMmUvXUJGoyNYWaSk2jGqhGqolsoqZTM6iZ1CxqNtVMhak1RISKUi1UK9VGtVMdVCelkXOo9QNys6651DxqJDWf2oDakNqIyhMbUwuoTaiF1KbUZtTm1CJqC2oxtYTaktqK2prahtqW2o7antqB2pHaidqZ2oXaldqN2p3ag9qT0oi9qBi1N6VTXVScSlAG1U31UL1UklpK9VFryVRNpXFfaSpDZakctYzKUwWqSJWofmo5NUCtoFZS+1D7UvtRq6j9qQOoA6mDqIOpQ6hDqcOow6kjqCOpo6ijqWOoY6njqOOp1dQJ1InUSdTJ1CnUqdRp1OnUGdSZ1FnU2dQ51LnUedT51AXUhdRF1EXUxdQl1KXUZdTl1BXUldRV1NX/oszu6xrqWmoNdR11PXUDdSN1E3UzdQt1K3Ub9RF5O3UHtZa6k7qLupu6h7qXuo+6n3qAepB6iHqYeoR6lHqMepx6gnqSeop6mnqGepZ6jnqeeoF6kXqJepl6hXqV+px4jXqdeoN6k1KINQToB29Rb1PvUO9S71HvUx9Qa8kPqY+oj/9BDT6hPqU+oz6nvqC+pL6ivqa+ob6lvqO+p36gfqR+on6mfqF+pX6jfqf+oP6k/qL+ptZRBE3SFE3TDM3SHM3TAi3SEi3TCq3SGh2i16MH0YPpIfRQehg9nB5Bj6RH0aPpMfRYehw9np5A19ET6Xp6Ej2ZnkJPpdeSa83eN41uoDWykW6ip9P/U/1Xrxn0THoWPZtupsN0hI7SLXQr3Ua30yTRQXfQnfQcen16LjGXnkfPpzegN6Q3ojemF9Cb0AvpTenN6M3pRfQW9GJ6Cb0lvRW9Nb0NvS29Hb09vQO9I70TvTO9C70rvRu9O70HvSe9Fx2j96Z1uouO0wnaoLvpHrqXTtJL6T46RafpDJ2lc/QyOk8X6CJdovvp5fRu1AC9gl5J70PvS+9Hr6L3pw+gD6QPog+mD6EPpQ+jD6ePoI+kj6LXEEfTx9DH0sfRx9Or6RNMnZ1In0SfTJ9Cn0qfRp9On/H/oc5w15n0WfTZ9Dn0ufR59Pn0BfSF9EX0xfQl9KX0ZfTl9BX0lfRV9NX0NfS19Br6Ovp6+gb6RjpP3ETfTN9C30rfRt9O30Gvpe+k76Lvpu+h76Xvo++nH6AfpB+iH6YfoR+lH6Mfp5+gn6Sfop+mn6GfpZ+jn6dfoF+kX6JXEy/T46lX6Ffp1+jX6TfoN+m36Lfpd+h36ffo9+kP6A/pj+iP6U/oT+nP6M/pL+gv6a/or+lv6G/p7+jv6R/oH+mf6J/pX+hf6d/o3+k/6D/pv+i/6XU0wZAMxdDMIIph+kmW4RieERiRGUdLjMwojMpoTIhZj4lSg5jBzBBmKDOMGc6MYEYyo5h19v9GM2OYscw4ZjwzgaljJjL1zCTmQ2oyM4XRyKnMNKaBaWSamOnMDGYmM4uZzTQzYeb/TXv9//GKMFGmhWll2ph2poPpZOYw6zNzmXnMfGYDZkNmI2ZjZgGzCbOQ2ZTZjNmcWcRswSxmljBbMt9QWzFbM9sw2zLbMdszOzA7MjsxOzO7MLsyuzG7M3swezJ7MTFmb0Znupg4k2AMppvpYXqZJLOU6WNSTJrJMFnmPirHLGPyTIEpMiWmn1nODDArmJXMPsy+zH7MKmZ/5gDmQOYg5mDmEOZQ5jDmcOYI5kjmKOZo5hjmWOY45ngmRq5mTmBOZE5iTmZOYU5lTmNOZ85gzmTOYs5mzmHOZc5jzmcuYC5kLmIuZi5hLmUuYy5nrmCuZK5irmauYa5l1jDXMdczNzA3MjcxNzO3MLcytzG3M3cwa5k7mbuYu5l7mHuZ+5j7mQeYB5mHmIeZR5hHmceYx5knmM+J6dRw+knmKeZp5hmmiWCZZ5nnmNXE88wLzIvMS8zLzCvMq8xrzOvMG8xtxJvMW8wa4m3mHeZd5j3mfeYD5kPmI+ZjZhbxCfMp8xnzGfM58wUzjf6SGUF8xXzNfMN8y3zHfM/8wPzI/MT8zPxi2v+vzG/M78wfzJ/MX8zfzDqGYEmWYmmWYVnW8u1rSY79kuFZnj2fElgw6oqsxMqszP5V8WL7EVMYhdVIldXYELseO4gdzA5hh7LD2OHsCHYkO4odzc5mZjNj2LHsOHY8O4H937bS/+2rjp3I1rOT2Mns0eQUdio7jW1gG9kmdjo7g53JzmJns81smL2ZirBRtoVtZdvYdraD7WTnsOuzc9l57Hx2A3ZDdiN2Y3YBuwm7kN2U3YzdnF3EbsEuZpewW7JbsVuz27Dbstux27M7sDuyO7E7s7uwu7C7sruxu7G7s3uwe7J7sTF2b1Znu9g4m2ANtpvtYXvZJLuU7WNTbJrNsFk2xy5j82yBLbIltp9dzg6wK9iV7D7svux+7Cp2f/YA9kD2IPZg9hD2UPYwNk8czh7BHskexd5LHc0ewx7LHscez65mT2BPZE9iT2ZPYU9lT2NPZ89gz2TPYs9mz2HPZc9jz2cvYC9kL2IvZi9hL2UvYy9nr2CvZK9ir2avYa9lr2XXsNex17M3sDeyN7E3s7ewt7K3sbezd7Br2TvZU5m72LvZe9h72fvY+9kH2AfZh9iH2UfYR9nH2MfZJ9gn2afYp9ln2GfZ59jn2RfYF9mX2JfZV9hX2auY19jX2TfYN9mrmbfYt9l32HfZ99j32Q/YD9mP2I/ZT9hP2c/Yz9kv2C/Zr9iv2W/Yb9nv2O/ZH9gf2Z/Yn9lf2F/Z39jf2T/YP9m/2L/ZdSzBkRzF0RzDsRzHDSd5TuBETuJkTuFUTuNC3HrcIG4wN4Qbyg3jhnMjuJHcKG40N4Yby43jxnMTuDpuIncjUc9N4iZzU7ip3DSugWvkmrjp3AxuJjeLm801c2EuwkW5Fm4Q1cq1ce1cB9fJzeHW5+Zy87j53AbchtxG3MbcAm4TbiG3KbcZtzm3iNuCUwiFWMwt4bbktuK25rbhtuW247bnduB25HbiduZ24dYQa4hdud243bk9uD25vbgYtzenc13cLCLOJTiD6+Z6uFvJXi5KHU0nuaVcH5fi0lyGy3I5bhmX5wpckStx/dxyboBbwa3k9uH25fbjVnH7cwdwB3IHcQdzh3C/ML8wh3LlUfcw7nDuCO5I7ijuaO4Y7ljuOO54bjV3AncidxJ3MncKdyp3Gnc6dwZ3Jnc1eZb5/7O4szmSPYcD17kcw05gwHUet5Y8nzufq3ojjrWu8ymRFdgLuAu5C6gI9RcpsRdSHAs82UXcxeZ1CXcpdxkns9XrfGoiM42+nKtnrJiTGCvul8yF1GTmCu5K7iruTvJO8mruGu5abg13Mn0ddx13PXc9dwN3I3cTdzN3C3crdxt3G3c7dwe3lruTu4u7m7uHu5e7j7ufe4B7kHuIe5h7hHuUe4x7nHuCe5J7knuKe5p7hnuWG8c+xz3P/W97pv+u/67/N9cL3IvcS9zL3Cvcq9xr3OvcG9yb3Fvc29w73Lvce9z73Afc0eSH3Efcx9wn3KfcZ9zn3Bfcl9xX3NfcN9y33Hfc99wP3I/cT9zP3M/cL9yvXD35G/c79wf3J/cX9ze3jiN4kqd4ml/AgOkLx/O8wIu8xMu8wqu8xof49fhB/GB+CD+UH8YP50fwI/lR/Gh+DD+WH8eP5yfwdfxEvp6fxE/mp/BT+Wl8A9/IN/FN/HR+Bj+Tn8XP5pv5MB/ho3wL38q38e18B9/Jz+HX5+fy8/j5/Ab8fH5DfiN+Y/u/nfS2zAJ+E34DaiH/LbUpvxm/Ob+Ij7Fb8Iv5JbzObslvxW/Nb8Nvy2/Hb8/vwO/I78SvJnbmd+F35Xfjd+f34Pfk9+Jj/N68znfxcT7BG3w338P38kl+Kd/Hp/g0n+GzfI5fxuf5Al/kS3w/v5wf4FfwK/l9+H35/fhV/P78AfyB/EH8wfwh/KH8Yfzh/BH8kfxR/NH8Mfyx/HH88fxq/gT+RP4k/mT+FP5U/jT+dP4M/kz+LP5s/hz+XP48/nz+Av5C/iTiIv5iPsFcwl/KX8Zfzs8ir+Cv5A8jruKv5q/hdyWu5dfw1/HX8zfwN/I38Tfzt/C38rfxt/N38Bdwa/k7+bv4u/l7+Hv5+/j7+Qf4B/mH+If5R/hH+cf4x/kn+Cf5p/in+Wf4Z/nn+Of5F/gX+Zf4l/lX+Ff5lcxr/Gv86/wb/Jv8W/zb/Dv8u/x7/Pv8B/yH/Ef8x/wn/Kf8Z/zn/Bf8l/yX/Ff81/w3/Lf8d/z3/A/8j/xP/M/8L/yv/G/87/wf/J/8X/zf/DqeEEiBEmiBFhiBFTiBFw5gBEEUJEEWFEEVNCEkrCd8TQwSBgtDhKHCMGG4MEIYKYwSRgtjhLHmNU4YL0wQ6oSJQr0wSZgsTBGmCtOEBqFRaBKmCzOEh+iZwixhttAshIWIsDkVFY5nrmNbhFahTWgXOoROYY6wvjBXmCfMFzYQNhQ2EjYWFgibCAuFTYXNhM2FRcIWwmJhibClsJWwtbCNsK2wnbC9sIOwo7CTsLOwi7CrsJuwu7CHsKewlxAT9hZ0oUuICwnBELqFHqFXSApLhT4hJaSFjJAVcsJj1DIhLxSEolAS+oXlwoCwQlgprBT2EfYV9hNWCfsLBwgHCgcJBwuHCIcKhwmHC0cIRwpHCUcL4G7+GOFY4SX2OOF4YbVwgnA5c6JwknCycIpwqnCacLpwhnCmcJZwtnCOcK5wnnC+cIFwofAlc5FwsSBR4LpEuFS4TLhcuEK4UrhKuFq4RrhWWCNcJ1wnXC9cL9wg3CDcKNwo3CTcJNws3CzcItwi3CrcKtwm3CbcLtwu3CHcIawV1gp3CncJdwv3CPcK9wn3Cw8IDwoPCQ8LjwiPCo8JjwtPCE8KTwlPC88IzwrPCc8LLwgvCi8JLwuvCK8KrwmvC28IbwpvCW8L7wjvCu8J7wsfCB8KHwkfC58InwqfCZ8LXwhfCl8JXwvfCN8K3wnfCz8IPwo/CT8Lvwi/Cr8Jvwt/CH8Kfwl/C+sEQiRFSqRFRuTMmR8rciIvCqIoSqIsKrQiqqImhsT1xEHiYHGIOFQcJg4XR4gjxVHiaHGMOFYcJ44XJ4h14kSxXpwkThaniFPFaWKD2Cg2iX+Rf5HTxRniTHGWOFus5/ah96HBE8UbiYncPjT4/43Er/Sv9D50sxgWI2JUbBFbxTZxKtcudoid4hxxfXGuOE+cL24gbihuJG4sLhA3EReKm4qbiZuLi8QtxMXiEnFLcStxa3EbcVtxO3F7cQdxR5FkdhJ3FncRdxV3E3cX9xD3FPcS96Zi4utkE7G3qItd4moiLs7jEqIhdos9Yq+YFFcTq4mlYp+YEtNiRsyKOXGZmBcL4kZcUSyJ/eJycUBcIa4U9xH3FfcTV4n7iweIL1OLuAPFg8SDxYNFhThEPFQ8TDxcPEI8UjxKPFp8ijxGPFY8TjxeXC2eIJ4oniSeLJ4iriFOFU8TTxfPEM8UzxLPFs8RzxXPE88XLxAvFC8SLxYvES8VLxMvF68QrxSvEq8WrxGvFb9grAvM8UTWO8MDs8MvmDUieDNxnTiV2JC8XrxBvFG8SbxZvEW8VbxNvF3McHeIa8U7xdXEXeLd4j3iveJ94v3iA+KD4kPiw+Ij4qPiY+Lj4hPik+JT4tPiM+Kz4nPi8+IL4oviS+LL4iviq+Jr4uviG+Kb4lsimA2/Lb4jroP8713xPfF98QPxQ/Ej8WPxE/FT8TPxc/EL8UvxK/Fr8RvxW/E78XvxB/FH8Q/hFO4M4ifxS/5n8U7yF/EX8VfxV/E38Tfxd/F38Q/xD/FP8U/xL/Ev8W/xb3GdSEikREm0xEisxEm8JEiiJEmypEiqpEkhaT1pkDRYGiINlYZJw6UR0khplPS/PU/47/rv+u/67/rv+u/67/rv+u/67/rv+u/67/rv+u/67/rv+u/659doaYw0VhonjZcmSG9zddJEqV6aJE2WpkhTpWlSg9QoNUpN0nRphjRDminNkmZJs6VmKSxFpKgUlVqkVqlVapPapXapQ+qUOqU50vrS+tJcaZ40T5ovbSBtIG0obSRtLC2QFkibSAulhdKm0sfcZtLm0ifcImkLabG0RPqM21LaStpa2kbaVtpO2l7aQdpR2knaWdpFmsfsKu0m7S7tIe0p7SXFpJi0t6RLXVJcSkiG1C3Vkz1Sr5SUlkp9Uko6hkxLGSkr5aRlUl4qSEWpJPVLy6UBaYW0UtpH2lfaT1ol7S8dIB0gHSgdJB0sHSIdKh0mHS4dIR0pHSUdLR0jHSu1scdJx0urpROkE6WTpDr+ZOkU6VbqVOk06XTpDOlM6SzpbOkc6VzpPOl86QLpQuki6WLpEulS6TLpcukK6UrpKulq6RrpWmmNdJ10vXSDdKN0k3SzdIt0q3SbFOVvl+6Q1kp3SndJd0v3SPdI90r3SfdJ90v3Sw9ID0gPSg9JD0uPSI9Kj0mPS09IT0pPSU9Lz0jPSs9Jz0svSC9KL0kvS69Ir0qvSa9Lb0hvSm9Jb0vvSO9K70nvSx9IH0ofSR9Ln0ifSp9Jn0tfSF9KX0lfS99I30rfSd9LP0g/Sin2J+ln6RfpV+k36XfpDynN/yn9Jf0tZfl1Uo4nZFImZUqmZVpmzKUAnMzLgizIoizJsqzIiqzKmhySQ/J68iB5kDxYHiIPlYfJw+Th8gh5pDxSHiWPlov8GHmsPE4eL0+Q6+SJcr08SZ4sT5GnytPkBrlRbpKnyzPkmfIsebbcLIfliByVW+RWuU1ulzvkTnmOvL48V54nz5c3kDeUN5I3lhfIm8gL5U3lzeTN5UXyFvJieYm8pbyVvLW8jbytvJ28vbyDvKO8k7yzvIu8q7ybvLu8h7ynvJcck/eW95Z1uUvuki/g43JcTsiGbMiX8N1yj9wj98pJeam8VO6TU3JaTssZOSvn5GVyXs7LBbkol+R+ebk8IK+QV8r7yPvK+8n7yavk/eUD5APlg+SD5IPlQ+RD5UPlw+TD5SPkI+Qj5aPko+Wj5WPkY+Xj5OPl1fIJ8onySfLJ8inyqfJp8uny6fIZ8pnyWfJZ8tnyOfK58nny+fL58gXyhfJF8mHsxfIl8qXyZfLl8uXyFfKV8mX8VfLV8tXyNfK18hp5jXydfL18g3yDfKN8k3yzfLN8i3yrfJt8u7yIuENeK98p3yXfLd8j3yvfJ98vPyA/KD8kPyw/Ij8qPyY/Lj8hPyk/JT8tPyM/Kz8nPy+/IL8ovyS/LL8ivyq/Jr8uvyG/Kb8lvy2/I78rvye/L38gfyh/JH8sfyJ/Kn8mfy5/IX8pfyV/LX8jfyt/J38v/yD/KP8k/yz/Iv8q/yb/Lv8h/yn/Jf8tr5MJhVQohVYYhVU4hVcERVQkRVYURVU0JaSspwxSBitDlKHKMGW4MkIZqYxSRitjlLHKOGW8MkGpUyYq9cokZbIyRZmqTFMalEalSZmuzFBmKrOU2UqzElYiSlRpUVqVNqVd6VA6lTnK+spcZZ4yX9lA2VDZSNlYWaBsoixUNlU2UzZXFilbKIuVJcqWylbK1so2yrbKdsr2yg7KjspOys7KLsquym7K7soeyp7KXkpMeZnfW9GVLiWuJBRD6VZ6lF4lqSxV+pSUklYySlbJKSuZZUpeKShFpaT0K8uVAWWFslJ5m99H2VfZT1ml7K8coByoHKQcrByiHKocphyuHKEcqRylHK0coxyrHKccr6xWTlBOVE5STlZOUU5VTlNOV85QzlTOUs5WzlHOVc5TzlcuUC5ULlIuVi5RLlUuUy5XrlCuVK5SrlauUa5V1ijXKdcrNyg3KjcpNyu3KLcqtym3K3coa5U7lbuUu5V7lHuV+5T7lQeUB5WHlIeVR5RHlceUx5UnlCeVp5SnlWeUZ5XnlOeVF5QXlZeUl5VXlFeV15TXlTeUN5W3lLeUt5V3lHeV95T3lQ+UD5WPlI+VT5RPlc+Uz5UvlC+Vr5SvlW+Ub5XvlO+VH5RP+B+Vn5SflV+UX5XflN+VP5Q/lb+Uv5V1CqGSKqXSKqOyKqfyqqCKqqTKqqKqqqaG1PXUQepgdYg6VB2mDldHqCPVUepodYw6Vh2njlcnqHXqRLVenaROVqeoU9VpaoPaqDap09UZ6kx1ljpbbVbDakSNqi1qq9qmtqsdaqc6R11fnavOU+erG6gbqhupG6sL1E3UheoP/KbqZurm6iJ1C3WxukTdUt1K3VrdRt1W3U7dXt1B3VHdSd1Z3VndRd1V3U3dXd1D3VPdS42pe6u62qXG1YRqqN1qj9qrJtWlap+aUtPqWWxGzao5dZmaVwtqUS2p/epydUBdoa5U91H3VfdTV6n7qweoB6oHqQerh6iHqoeph6tHqEeqR6lHq8eox6rHqcerq9UT1BPVk9ST1VPUU9XT1NPVM9Qz1bPUs9Vz1HPV89Tz1QvUC9WL1IvVS9RL1cvUy9Ur1CvVq9Sr1WvUa9U16nXq9eoN6o3qTerN6i3qrepf/G3q7eod6lr1TvUu9W71HvVe9T71fvUB9UGVER5SH1YfUR9VH1MfV59Qn1SfUp9Wn1GfVZ9Tn1dfUF9UX1JfVl9RX1VfU19X31DfVN9S31bfUd9V31PfVz9QP1Q/Uj9WP1E/VT9TP1c/Vw9gvlC/VL9Sv1a/Ub9Vv1O/V39Qf1R/Un9Wf1F/VX9Tf1f/UP9U/1L/VtephEZqgkBptMZorMZpvCZooiZpsqZoqqZpIW09bZA2WBuiDdWGacO1EdpIbZQ2WhujjdXGaeO1CVqd9gc1UavXJmmTtcnaFG2qNk0bLDRojVqTNl2boc3UZmmztWYtrEW0qNaitWptWrvWrnWYV6fWqc3R1tfmavO0IcJ8bQNtA21DbZSwkbaxtkDbRFuobaptpm2uLdK20BZrS7TDmHHCltpW2tbaNtq22nbadtr22g7mtaO2k7aztou2i7artpu2u7aHtqe2lxbT9tZ0rUuLawnN0Lq1Hq1XS2pJrVFoFJZqS7U+LaWltYw2U8hqOS2nLdPyWkGbJRS1knn1a8u12cKAtkJbqe2j7avtp63S9tcO0A7UDtIO1g7RDtUO1Q4zr8O1w7UjtCO1o7SjtWO0Y7VjtbAQFo7TjtOO11ZrJ2gnaidpJ2unaKdqp2mna2doZ2pnaWdr52gR4VztPO18LSpcoF2oXaRdrF2iXapdpl2uXaFdqV2lXa1do12rrdGu067XbtBu0G7UbtRu0m7WbtFu1eYKt2m3abdrd2h3aGu1O7UNhLu0u7Xd6Xu0e7X7tPu1B7QHtYe0h7VHtEe1x7THtSe0J7WntMfZp7WC8Iz2rPac9rz2gvai9pL2svaK9or2qvaa9rr2hvam9pb2tvaO9q72nva+9oH2oQbWX3ykfax9on2qfaZ9rn2hfal9pe0jfK19o32rfad9r32v/aD9qP2k/aw9R/yi/ar9pv1uX39of2p/aX9r6zQiRIaoEBWiQ0yIDXEhPiSExJAUkkJySAmpIS0UCq0XWi80KDQ4NCQ0NDQsNDw0IjQiNDI0KjQ6NCY0NjQuND40IfQ4UReaaF71oUmhyaEpoSmhqaFpoYZQY6gx1BSaHpoRmhmaGZoVmh1qDoVD4VAkFA21hFpDraG2UHuoI9QZmhNaP7R+aG5oXmh+aH5og9CGoY1CG4c2Di0IbRJaGNo0tGlos9DmoUWhLUJbhBaHFocOEZaEtgxtFdo6tE1o29B2oe1DO4R2DO0U2im0c2iX0K6h3UK7h3YP7RHaM7RXKBaKhfYO6aGuUDyU+D9tmoVXFtoSxRXwk8/ae4/dit3dYnd3dydio2AhioIgBnZ317W7u7u7O1Cx7wK9b9313juzfnvNnDNz5h/Y6IhO6ITO6IKu6Ibu6IEe6Akv9II3vNEbfRDi3hf90B8DMBA+8MEgDIYv/OCHIRiKYRiOEfDHSAQgAKMQ6h7qPhqBCMQYjEUQghGMcQhBKMYjDBMwEZMwCZMRjmVuUzAFUzEN0zEDMzELszEHczEP87EAC7EIi7EES7EMy7ECK7EKq7EGa7EO67HHfQP+wkZswmZswVZE+ZC3YTt2YCd2YTf2YC/2YT8O4CAO4TCO4CiO4ThO4CRO4TTO4CzO4Twu4CIu4TKu4Cqu4Tpu4CZu4Tbu4C7u/Yn7eICHeITHeIKneIbniHBGOF/gJV7hNd7gLd7hPT4gAh/xCZ8RiS/4im/4jh/4iV/Y6BaDMelCVzocboxFB2PTnU7GYVzGY3wmIEiKxoRMxMRMwqRMxuRMwZRMxdRMw7RMx/T0YAZmZCZmZhZmZTZmZw7mZC7mZh7mZT7mZwEWZCEWZhEWZTEWZwmWpCdLsTTLsCzLsTwrRFORlaKpzCrRVGW1aKqzxn+oyVqszTrR1GW9aOqzQTQN2YiN2YRN2YzN2YIt2Yqt2YZt2Y7t2YEd2Ymd2YVd2Y3d2YM96cVe9GZv9mFf9mN/DuBA+nAQB9OXfhzCoRzG4RxBD4c/I12j9B9+V/+rUQ6eqDzK+e3P/5667BL17uG45PJP/rvX988Pv6ciXX93/fsmSsMd4Y6RDOAojmYgx3AsgxjEYI5jCEMZyvEM4wSWcE7kJE5mSWc4p3Aqp9HTOZ0zOJOzWMo5m3M4l/M4nwu4kKWdi7iYS7iUy7icK7iSq7iaa7iW67ieG6L2cyM3cTO3sLVLUtetLBhjG7dzB3dyF3dzDz0de7mX+9jBuZ8HeIAHeZCHeJhHeIRHeYzHeYIneYqneYZneJbneI7neYEXeJEXeYmXeYVXeY3XeYM3eYu3eYd3eY/3+YAP+YiP+YRP+YzP+YIv+JKv+Jo+zjd8y3d8zw+M4Ed+4mdG8gu/8hu/8wd/8hdjKNQZUy5ylZtiyaF6jthyl1NxFFfxFF8JBFGSqb4joRIpsZIoqZIpuVIopRo4Uim10iit0im9PJRBGZVJmZVFWZVN2ZVDOZVLuZVHeZVP+VVABVVIhVXkTxRVMRVXCZWUp0qptMqorMqpvCqooiqpst64VZGXo6qqqbpqaLuzpmqptuqoruqqnuqrgRqqoRqpsRqriZqqmZqrhVqqlVqrjdqqndqrgzqqkzqri7qqm7qrh3rKS73krd7qo77qp/4aoIHy0SANlq/8NERDNUzDNUL+GqkAjdJoBWqMxipIwRqnEIVqvMI0QRM1SZMVrimaqmmarhmaqVmarTmaq3marwVaqEVarCVaqmVarhVaqVVarTVaq3Varw36Sxu1SZu1RVu1Tdu1Qzu1S7u1R3u1T/t1QAd1SId1REd1TMd1Qid1Sqd1Rmd1Tud1QRd1SZd1RVd1Tdd1Qzd1S7d1R3d1T/f1QA/1SI/1RE/1TM/1Qi/1Sq/1Rm/1Tu/1QRH6qE/6rEh90Vd903f90E/9UgyLaS7mam4WyxwW29zNaXEsrsWz+JbAYDSZWUJLZIktiSW1ZJbcUlhKS2WpLY2ltXSW3jwsg2W0TJbZslhWy2bZLYfltFyW2/JYXstn+a2AFbRCVtiKWFErZsWthJU0Tytlpa2MlbVyVt4qWEWrZJWtilW1albdalhNq2W1rY7VtXpW3xpYQ2tkja2JNbVm1txaWEtrZa2tjbW1dtbeOlhH62SdrYt1tW7W3XpYT/OyXuZtva2P9bV+1t8G2EDzsUE22HzNz4bYUBtmw22E+dtIC7BRNtoCbYyNtSALtnEWYqE23v6fh+3fJ8zCbIJNtL8BkmRWDcTJAgA=",
  "compat": "H4sIAAAAAAAAA+S9a4/dRpI22ED7IrVs3VUqlW6lOynJsuoitbssq8dtuz2ebnd73JfBTL+DRB4yzzns4k1M8lSVsSjsALtf9uNigQX2Ry32Fy0WEZFJZiaTPEfVfnsbeL9IdSIik2QymRkZlyf+n5/85Cf/FfzkJ//32k9+clVkMqqSshY5mzRJWic5m1ZC/Gw2y1LGJ0VV305TnnGWFbFI2YRLsbcXVYLXgtUil0X1QVGKitdFtZmLg+tRkWVFzv4qi3xv79j4FYQPjF8sqUVmCyApCNcZiw4542laRHARcRiJsk6K/DIx4O464ilZx3t7z549W2MsSnk+YxFPU1aLKktyXov3MpFFWXklTTM2q3g5Z1GR1+Kw3tuLJh/SQ8YxS7IyfU/WVSryd8RhOf14UhTppvngacFjUe3tzUTN9sXRqyaXySwX8Wby7Nmz14/M51jwtBHOsyEtCC/RM8waXsWsEqngUlg0Hr1pkkqcwzurhJzzUrCd+DT+hlt/tPTOpmnB69f3UA5HR7+fzz57Fc159RSpcNdnozQpaVi64ZCiZjnPxJr1Jts+SChrUhyzD9pfGa+v4o9E4n0ms6ZoJKuKA7mjeirFjDV5naSs5JWEWz4e4AThDYOjpfU9PLFHZzs+y1h8lPMsiVjEZW2zd2O6yVJUWVOLizR0aTFjSV6LKufpGeTnk6NayLPqusDncXzFGgR4Lp7k8vM8LeYZz/O9PXy5fJKwxQ7b2mbP9/YmXCYRNnjVicFomyyclvPqBt3MvOQVz+TeXs5ENonZXPCY7T/yzNnjHi0Ir/Q6gfbrXirbX1yiSV8JJnkmGA7SpZ7wdPpOVMjp5R6jKur7nhvrkcYebXHBmvKwyFzDu4IVKGbTojoAhjgseR4/OpiVzd7er5I8/roqmvKrvK6O9vaObUIQXvdfcMFmb/juokhi+hgYq2EBmfCU55FgfFqLiiW5FFX9qhOA97VufGTwgO2PgSvtw5Vori0SccC24wfmZxqLKMEXaJOC0DNSh6WoatZIEZ/RH37E63dkkk/PI2FaVBmn7/Ri/6vb9LwgGtq0qDjLsss048WBWsLxW6YvG1YR+GjfT8oqyevp2XZRSPKyqb9ccerjUGa8fLpJU/+44wXhKZlT5+9VRZPHU2PQduL3ZqIW+WLNXJvo5vOiymhfkhFPxTXP1pXhtnFvyY7F3uwv3uF1kVy0Pm+Rx0G4nnEWV2ya8ojBCl3wmEU8motTUzUin5iTac7lnNV8kopXHYUembG4YJUAiVd11YjXNJR1xXNZFlLQz6ooBQ7/zcGXBs997a9J/le+tzdt8ojxaiZpvS8LeavPEblsKsGioslrY2x342f0Lf1+8lcR1b/iUrwiwhdFVqr31PGC8KI7Tbbid9JiNn1velAltbjqWTVg7t47EJNZ2bAyKUWa5LAVOpQg/OXYPIpFzRP45sShqHqr6EzUQXgWdrLXrzejIpf1w/A6LR882hd5zCbNdApftWTzQtYfzmbNlE2TPIbtkWZ5lUkc1g9lPUkYTPqtl6n4uZoO0ZzXLJMzFos0yZLa3Kr6vCC85/D60kH4yKTgp+RIIS0Ir0tRLUTFai739/aOjV9B+HLZ3s+KivGqoqnIq4ofwZBd9uzLW3d6GyytvtBbJUrB1cyBNmx7cOb8qplOPTPn3Zrnc/VdT3hVJaK6ZH1rMvlBBCEJyGSWFUl8AX+YG/P/a9yjKGWSwt94r083DZaseVX7GDAXPOQU3hpPvV2JN42AfcHDi+ZF4ufAeNUJqKM+LvffRV5475nnR5r8fkrLo1L+uKyv9BfF6TS/DitHXeyLPPlBVKxMeVZsK/79Tg2sxEwcgp4WzWmCwCfE4OUZa8RWfHdkYqiRu1hLJpsJbqRKiTU/pIl41N0ni4rZIkVV36UF4YZau1A7ZvBFqL+CELTxKCtPut/EvOZ7e8fwXxBewEubM+uX3Rq+EFFdVK+SvCbFeE+v3lyChs8OknrOYLqCyOOnm/Dv64dLtXAQeP1+XLCyqaN/OqHC2GrdW/ql4FILmluZJrmx0DiMILxsDW1UZCWv9JaDnzfbVV/ctNzZZnXBpuXWy1OMyflM1NG6tQwZP7bU35WQZZFLmAD04Md+RhCOTShZ8kh0J0P8ACqRc/togCTU8PQOWQnZpPXeHp7dYOG85s6kBBZ42Gns08BW3NvUtuMr5ikGdZ15kten1eKUNu1KuGDb8blOA2GThMurWZ2BXpuWooI5NsMPpZitMVbWcxgEBueOQ9bkaRHt37S0StK2SsGmHGahVEewZoIqwWW3C+ggNDcNvfUe94lBeIrBM9XTnbO4A9ZHpUCN8aq1WapRkKLeHHlRopRBeHqhFbdzaknK1WT6SG3wcSJLWGBYLGTU7fsWOQjP4/3gl7LA2zrXKplFU8Pb7K9zSV6yih98cEDjF4tJM3vYU+srkRUL4Sjy18tKsIOZTPf2vjosq9+CVrG3l+Ph6Z2yOJje8kyeJMsa1Ov0LlUnmWBN+4Yy1JJpMsliWrOMH+JLo2kDygV9bdMkpbPyI1uz5DGDW6Df0wrOYnP8Yu74lhVLf90lif0FaaYslotdw65RZCVsAsr+Qn8H4ZqjrSWSVSKq1OGYw3Gr/qk4LC/+9rffst/8uVt8gvC+NT6oV8AowQtUircMQnWKZnGSSX2USBsmqinp7FHKs/LeyBSj/TUIL1uKAl4tCJ+YE1wKKRPTvmRSgxCf4I+/Y998+91v9/ZkXbVnrHaM5FEezasiRy1k7KYyXu3DInaHZuEiqVlR1vDF2YQg/JCxg4qXbBqlhRTvH9AJ/zlO0UEVfcFTmqxyzmmyrqllVKZFDXs27q5BeM1/5pR6fdOLVxL7jkURHou+ND8XWaZJrTRl/b3ImtO+I7Iy5ZHANcJhPqn5bCaURtOuw8ceahCuK6WgKg60Tt7kkk/FzgwmEmjRMEFTgapTJWBYBzhBSIs0Lf8w85TxsVNSd+LRBQwOd1+99QhMqyKvHS6oJnURX6Pv+YAv6Gsuo4y+Y3nT/NJjERWxMD7z+zAR5zzPBbyykiV5UkPXeQxGD8U5lUgm3jQ8vYIDIutKjw3O53WlsckEl3uR15KG5nJ3qMTldDqVoj6lv3H6IyqP7lhbQCZqjmNKQyJrXotN90RVowROJFSHbviOXNhJ8oPwnN55XeedlriznWqr06KI+ATXI1HMOhskLK9XWpPENKmk553vxleM6T7FTfKA74tt3tSFthuaf0dFmoqoZmUl8EOLSXGWQfgzhtvrNEnF9V/Rd/N9k8Lh1fgFeqmMeD7dwl0/yfhMQF9lVUSwd+3tHfsZQfjTtJipzb+ZwGbYGoPoZxDe7Zst0PwgDzgreQ2aq2vrSyRw1XKbNqQ1tIOG+4saM6b0D3i+X/W0X/wbFdFB7dcWua1VQhw946CqRvOnRVOrdykzVJ1OKz0sbdZ9MwfM+loNxK02E9xQbFpSEI7b5vvHX6UGJTvwh8ii8uhsLfX6ABrbVedZykLi0P205PELe6vF7URweKLyiCX5tIBHd0jduaaz27bW2nenUoj9HaWQswWvEg5fb7uSDnCC0Fb8qiIrXRMCEYPwqld9CsLT8FrnMBSbflV6CiZHlhexuDFojXqzv7jZn6gwXjkscjN5xjhkXPO9avj06isiAwvCF6jXtLbcsRUcHQQfwCpciaoqKpbeq3GZrkWnBzuUzp5C+ymNEItSwUkrGHjI6TSn+Qp2DDomlZWIcGHiUdQ7Q+zGG55ttxK4XO4YWxnOMaXlqpft4QThR/gKaRmZ7mwzvWL4yEG42Z3yGZNFVe+oLeuLlKyRN3hZdk6zvT3rZ+Cok52WpK2+bJ8l8aG8O+auYFnKg3CDFh987qpz4sGUouUgTha4Sq1ZMwPXuYmQ9SkGbpd6uvMIDptqctKOhFqGQwvCO4PvEDYcls35gOpUBSFth+Kw/ADPYTnYf0Q8Zhkj+/UHWtWDff8MY+hxk0k9vQxTup3M35Py9k8rrLaoAwyttVPsYBWDqTgk8wZDs2jV4NWCtiVdreU55oarYNWpebSvTlFsISpQqD9AdeeQbe3+/MXz060TbtheDQMfrjCn3rCMy/1b/S0tyWM4o7Fpk6ab7tmsnoM6iYdZXAZOt2eNS+YxncVJJaLae9adifqeRZfRXLTLk2zKsqhqEa/1VSA4Pr8nDstsa/quOCy3p2OTJRczXosxCTryfOHYcEoRNSmvk4VgccWndd/K40oEoe2oLNAU25leiIrGu7owPKmPg/Ccfdqqb6rf7YJj/AzC+19//adffyvAtvb1b/78qvvVmubZ/uKZdSzH10W2R3xfr4LWGgmNgnCtc6XndWfSP1dXScYO5kkt0Er0oayrJJ8p19duWuQzukaTJ0AD2x4YGuoqmTSwrL0CkdfmOfYJTTVaacE0qM6yJa/qhKe4csLkBM1/bK1b0FqnFhbQqFpdDn7gogQ/cNBoEURbFyjXuPkFocdrc9z+HYRnWwsJryqm9iJZi5LW1zcNz+vkB4FHvjefsOds9/AT2neTbDsq0nXftAcF5WFf8dfTHlZlbWHwRw8coMUY7KRoNVarIPpv6UyU0n/T98E8Nsmn628ORL4rDktWCYxrAJvcD6IqLqOWPBM52nViMeVNWt+iY1NW7uhDExlI0DYiDrdhwaEVJhZpzVkO9gdSkwc4z4ZWIT/95pB4VB6hP95RBdOibnVA/XcQ3nZsDbSls0oUFdpDL1jvFhYy8ukuRMTiooZ9Xb3vN5UyQmaC53vwF9xKgw4aHu3v7akXW1c8qeWrCej37M0We05f40FR7eN+8t50mjZyfi1OplM644FpvP0RhDdjIUrQS9lil76CuihStdPK+6h0tF8CrODo+lJ6CKnNpsl/VvE8qcUuHlBhWaF3g/d322/ao82ay31DcZFJ9Hk6+65Ik+jo6eYqNqh2Yy5KkZ/SR573GZNJHk/h/3maZO8zFhUynt403BiyyTJewScVzZM0rkSODoh59bP2yPrJmmUTb7+LB4rcvnBUJlwr+CVtyZWihvU7mSbRF6vs6VJUCU/Bs9NzD8RNVl4xbQ34CidJPRIBEPGybirxdJmLHLYu1oCWWMpHqyiIVVGrQ5kyR2al1tvg85FRUYmbIwL7C23DR2Im8hoUGhE1tTiVyAPcBJ4mea13FhjmpgTPBRgdZ/AF2AvUEmE7Fur+TM2rnnZ2rDnupws7yCn9pQ4vzLv2YhyLBZsc4XfvPR3h2eSMCtLh+Uzc7Z+KXcpYtNT/tOMyrbOmj4PGTNAl8zie1tPt9w+iqi6yyYethlg2cn6R/gTVXnsBb6pPISfdBKMEWI1WCC73N207/HfqRvHKn8dxEP60LA5erKbntieZgzmvg3BVN2HvCzLdhKG6bZx/tFrt7R33iUF40zDyaKtB3to+rrabG2/ipMD5AlvDpvGpFrPZRDI2K2BGwgCVfCZu0LaxgOCfzpqoNJ57g5803Zosea40EvQCgjWuEiI+QqV1cGtDlU1FcuDU0wsAjEno02OO+8QgfKy+XQzZME+axw4lCD9tTby5aCqeCilweFwDcJ+rP8D9Bd03uPfIuVAXJdv/sHXGlGkje2f0HWX+TIsZ7apw6Lo5cD5gHFwE/9bXliw1iamIQPR/riwbhGNmDp4fBeHjkQ/61atAc9G71Z0NpGBNPf2Ege5UFkle37bODe45oouyVMo+LOfkVoAZdcVmKpvJQ3P/rgSoFxCFRNEPIpuIOE7ymXzQ3+bJA5iJCiyjFIz5T0ObvVpHIEAONIhuutJTvmmEhAvKz1bSFug41FcX1iiIqD1zPEU7SnjftKZERY4W2JL2BVyR0QnA2AFParIpSlH3baptoGkyaFO1RT7vulCGk06366hq4RKyroojopc8qV4B/a558qoEHOCFYwl6YIqoXhivX6kRL6sCJxVaWjqrWvcrCC+TRlTKWKvpVSrOt2oSI5fZGdodIKi7+qlM8nXXyNrIOX4tHyvGrElidFrUMH86i7JNBwM8ni3+1xMFhqgXPWpMGYkq4TVqDdQLkNRGgCpQNG/yfbK7q6d84HJb90BHCsIbg34klopr3ZmIFTkpeJnIiupoWMXLCgEGzLM0u3JWSYhrUnaWpFDbMh1bc4Zhz0HoBvPNuUQ30qZzmqmELNKFUKbiopSqXx7zssYIiIrTd3Ygktm8vpq82abgOzDvsRyIk6Kp7rTrPFoFzIUfCdqU6GpUv4Gj7lkd0QZzgSsTEHgQbL9WJWb4PtAJw+O4ElLe6CtjnfSgTws05HdENZ1aoVoUqaJHpBJTGEftYaoEj+YQQMCqJhVSr6b08mCtfcOq7CxjEmJWGYVVXKRXc8AXWy9VNMAZONBAaEmUlUNBeF+KReIJwhuJ9sw84v0VbIWYKLWQHFToGe13gaZR7GSwCxTBTwqjrjsds0KLTlHTLH9fHsmoyKdq+dF6EilHm87qAu9Mv6lKTJPDULsB4BjSGrf6xCB82BLnIgMLTSJQx4Ip2v4dhHdHlNk/5Rwi0tccPRCmoZDybMb3BXtT0tSWj9CShf9YpriZqF+1rNdBOGxvjRYiejZsHCFqJaKmAkcxOWJBnFfRnAKClNoIzlvxBu4zbqIkn53TKwhQM354Qx8ahTaBwDhTtLp0Lb4JuC0tNRO0ika2drPOkIJvS6SpvO0sQqA9oT1XGfs/Hjg/HnvpXRBcxEvUfjhEMZ3v4oFJM7vSml/aQJ7pzrY62SX5h3qxEVlZH11RMXNbLylmbmcbPNXnbNPzgRExtuXYkTHMclD1lFr1tA3XMEKxWCSRWNkMtMt+45iBnqr5ZZqPQUNl+awC/yW9DDVLr/cXOjA3YAOtNlK7rIjpFcKOEIQfmx5JNCNB9InjqWzpnS5MMTz40ZH7Ym9vP4GgjXt9AdiUj9gEgyEw2vEmqmy97weDMNHvmcp5VSc77zOWinq6fYox9MMW5xjZL1kmpOQz8dA2cGMHqEYmMRyyioWoqiRW4T1Z2V/wWmP2sCfdFum7h1ozSDXgHrIFXnUdkOpCg+LYN3Q3jgJzEp2TPjZ490D/dIkOr5YAnDg0TzCDDwym8uuhtv0gCiFhiqfTbJs6qXmFdjZeJ4Vca/IENdGorCXE7GR4EHqvySGWVZnw5H5SXjJsFuDwTpN8/0M559svXrKmhFd8Sd32m0ZAEl8spqJ64jxKhvPj2EMNwnfkpNpfb7UWcH4kb3ZZTjGAa9oKiMeKSVXwGOK6f/MjGAKZkBEvRfy//f+hGOuz6V/+05hfr0ftmyNWGYykkHOYegf/NDgVUr7grJlD8FwKgfmtU938GYRPsQPagdUShyGZmcDYzFpUE57vg3pZJYfvZ5OqLg6itV6sZpLXO9uQ/bJtRA2QHp/ABgPe/kaKx90+nPFswnsOio56xQp/0vH72oSDNh1lrCXDzB2vcUfvEPBtr9sSuF/h1/YhMfTSboUgmxlpQXhvdBenmNnlO72OaFrBcLwAw/EKEQgLjEBwncWosnThUR6nXZdKBxt7P02QIqgYWl3WTYcerVe1gD3q7H6SJWx/B3f0rfhutwBjED6ceNVtwouNWZGvJ2+2fMee7fuGURrWW7gUYzquGjW+h6+NiONMDp+Ddkku3cZw4/PKqFWLqiwgBmbDiJiEjQt9l1Ej6yI718aIke5woafVqNiItCHRGIznKEpnL+qG7eoExSaTTbbmaEHKB//A42vvLq0Zr/r2s07PVVTQ/5MZZhOaBB2iDb7ToqrfnWY1ay7i6KOrhad0MPgfPJ/ospUzp4xd+lxKTvG6YGUiIvFkJVWRR2DUtZI3YK4XMThHwQWY/AABlrhobPT1Sdy/m1Rc86uTeRDe96TV90hXvYnqf/nPzyyFU8WFSfpO3ZQJlw0BWB72QCuwJHoNqfrJ+LxgUVHBjrdPq+hFtI/mLMvKqvgrCpseVPCb79RwFC73RR5h0M5iK8aU7XuGXFlE+6JGQcFzUWvB04y9QT9utd7lkKDOAYtKDJbLnzFcFKZpcfAehb6CUgzrXfGhCmkCRbWeXrKCmj6P4+/FdCCCFP8etxW0Ir9+a9svasFvmqIW+F2nkOgkn6vtCx4ATLmPaV5vBo/DQBkf4F4fh/r/F0PXHfWBf90q7V3gCeWc0GPVTZkK/eSYeMuaPHnTuOxl/bSmXCCLioNJ3+inZb+PgRZNqqwhP5ByMW+m04znHyiNdprkPL3mmEZwWUTTox0aeWz8CsJ3MfXw0YiR47fFLIl4+jkc0R6OKXpdAEm9iprbRXatFPLWiWsPtqNOfva2vRx3P4LwcJXWRQOR9gx9AyvdtNlg4LZXxZhwNfGOdV15LpNY5HVSH5lv4heGUkzhyxBalch62oawe5lB+JHBtPTxg3kiS5gd8JnSQSUIr3fm69/ukCItwZwPHr3rvciFLkfikZEjoSx95JyAixkW8vcoRfZd0Mun76XFbKuc3h00lJUZqJg8jod9qQoggSXx9b563m6PN0wlHYxjsOBjQFmHfNExZwbT76EFHf3WUEQ72dHvDbGVFgUK031LBv5WGQRo6SNBaWcZiKoL2wQhHJSNDiMFbDSgbOkYrTudpg4Gu/b4oAlBeH/0dMDLMj0Kwk2PkAr8IPfEDb+AeAMBxNcHmVE53JDHsXseISaZ5NmkEnw/Lg7y/gnHTrCDUZ9HHPPqlktGkiTda3fGSjvMzJPiUabCpYJ7Zn+h4FngMuBErCVL6vla/xQDX9cHOnESDCV33Hw4a7LCbr3hSgCdZu1amsgaTDE77SwHY85DO1K3Qdd3l9JNv4PwrhvQC11I+AOPUXBSu+qcr1KRz2o4Tiq69ojHoqznhCJj/bjrB8vYP+DVDCASykJedTM01B/nkjfbh5JMVDB2EEP0WG/TdpxoVqaOb/VJl7wG4DJpL6WtpZo5sBBKJOvqlEIHSU7pDFOVmglayLaKXcjFjA5ZKawJOa7LFCx9zjjsgQZ+oT3hNeCNYEVJlmucdvMI1m4D9SUqG7QgqASxQp4zDdisnNuONZXWqxxk5ADf8JmziXXNx0LD4pWeNw78Eb24qFpjefQcdLVhGr9oHgIpJETHUc0yfqj+hozx+B2wC57CtxzVh++RE8mXSpbUH6ocfra1+/KTrdv9YwytnnB2yXh1Rp9+pzvb58yjVfJDG1ChF386Pt00euzFgkRt9Lib+N/u5U9sCW3V8VABCME8KoHV0LK+G9b6tvtPPeb5uIgais87HuE6mCfwfO2D4ZXga8Rk2Q1TDvFTek9nn6COPdQgfKGphitax+cOsSDdmE5iKkyX1OSnvrPYTCAGWCzUX7iMS1FbyY7d3ztm3uFM5AJt1UYwTo+GKft1AWrSewxPau9i6Oq7GLA65M79A/eC97x3EEHM3iMVE0mnfrWUwRngVcfwu267YPkl8StapO/J6EZ9wJNhCzwaOppVZqbQrNwZkhsBQvl8uI2pkJUi52mdCNnZq7QJcjByxjqYfdj6ipQHAg6m57R/oi7S4kBU14xUm7zJJqLSyTbvw5a3n4rbpHAiWgtGl1m/g/D9usCv+KLKiqgE5SvzNFVJtjCLFjw9S7/myWwOkcEX1c8Y4xqwUyUxSWo8t/5Uzqufynl6VR0iKSQBokQo+tE9T+4LUVJ6bmCdJ1XcjnLQGr+C8KMWKgTGOhPOCdQiB+HNLjQJc/fI9kTemiDcGTQXHA9wgvC21zUl4W3jse+xl5/yJo/meFM0gyEq6ooN0KGmxUedXcZw/7dwWBiNj5wDvgjClbw/fiws8GkZOTJBOFmlL0oEwnWnKg6PyIzW6/vYKxaE//NKl8jxO2A652ilY7HbaOBovDEQdFUW8jycbMod+LMml0gXXIVLT4sAdKU9mcZMHuX1nMEnfLM7r7qxWBU/cIKx6L3j4eGcGdpbihxTWeDIJ4umioTb2aWMM50dqk9WF4GWWSR4GlJFFeEd+AB/bq9yE0z114AYgzwMu3BzflUy0nAoWZnhwfKycRZWpvvD2j4gHxu/2gQondpPrhTrCH3RXnfhKR0SeAEvmCTM7vpMubIyCHFj86NSVLiZp/xIdMHJfnbrkKLDr05O8hySTexHeuBiH4201jE8SsXU01id8bOMl517LeNlOyzo3CCd1YVdeKgl8EjaBe105zAcl21LbH40qeCziQ/to2fO9vH0kIuDIHz2Nk2C8FOfuIlDOsjFUKWBMzhsFhteLro4H/rOyBU/cMLVl4v5ErZ8J27sbjQ2fjGaFLa46sYygU2MV/q83tHxjj7qQicyXjGRYprL69fKGfN000yF1O7IGTkTVGA1nPDv9E/4uMDAEBDAyo2hRBsY5fNmAD+sihYBvsSHvrj/Pm2nH/qJoabt/OhxgnBdHbxnaTHhqRGMHS53jG6Sd/Q6SPZifSB5NAiv4rEal3oMA4ExYmVddcftBRzg62qtJajzKEGlnOvSCTAdrcOwANiP9Q5d5YhXoFFAGlCSSfP0DQFenX8VUDmK8rqVFq+wR1iOmoVKD7KgbzFV0M4bMiCLbnkcqrSG4B2se9i40vva0YaD7ew4NQieRYXwTu+MDidxffgHY/lGT0JF3Za+cNuune0YBhsERbSZMkF40yNFcb1gK7jVtwjQI1EfN102prpisBqfCTJ38Il8Fx1f132IsiLjaTLL1/FbMhNuKiHhrHYqLkg/Oh+nkAhx2Db5EGDPCilISXmkguUxwUIHoPZoQXjfI9cnreSfhRVX56eqP7tMcb3N0v+XHSrOlxa5T2necxHtY16J2vTiad1PVOkO+eVRPYcuVYxeMCKKOiGdhIJwLGOe10WWRH2biZHv9tmzIZuJn37La0BpLRDPrJUGMOolfuID+fT/4TWoPPYdi6N5eyw2AbfghHEAES1zR/Azj7GldY74bTEtOwhfjrcesqXqOFA1E1FdaSb00/F6g2kNpuiFHvmqAVtCG4jIYUZ7cP5wcd2OH/rThMHjXkCsBaYRBeEZFKPO7ui/20OnTYCpD4SoPtS8qD6EIIM2Ys00j9hxkn/sCZGjDYENPKGWlKdEOZSCFlNxWDqdfn+iTr//CqJxUiaPskmROl3+/kRd/uuffv/Hr75kX/zz59//KLf41fdfweNWdPRwurygXjTGWuCq9S9dwpXZu53NC71npHzUKkRHRBl3olQHuurf6PKunptpYMr0nx6h8V94U8KemQ3AbVPgYZMBEhDIqLuAf0H8nmcNRzQPtRK9fv1wCdYV4Mza2cp3UB5VG43LCv8biQRbplUS16ckZjzn6ZFMMNXLIQXhgyEstePuRxA+saSg8Q8C1z/o1PodhM99sqhX5wS+ydMDfiQZpb7EQXgWALHwHIeYeO8z1kDcylnWhbOwqLzqwqXW1REcmCHSZZoyBQWQgjPsNGOEYX64C6UIDvkkWWzBa4P4PYCqlJIgZmj7lALPdxMBK3Ms6w/MRkN22c9j7rPLnjoAV3feZO8dRDIV+RdvEYHdQfeodSoV+G28doFQhwHdEArNAUjdtGARi6redRxbH48bT61jPkzQ+2aHSV5XBfTqdDoYiOOoIuhE5XmMVlX55cro+74HVmy2MqLSsqBr+MJnwgj7TxFuC/ufTpWXEND/n25OeSo9TCCLp5t11WBJltYyjEe1cx1SHWnwBnJd669maVHsc4juhNaUb42r2uX2J5QiAHNwHonTdXVE68w7gLBDiC2H11RSZ54xx6Z4uePMRK2e1wRynIg1X0rW1st3ZDL1ZmYRIoDKljetxrhRS23c1XonPgugiXqQ3CRfiBsOA9LG6iSjdFE7yImwNmliuT1CDLfCQwldS3RReszTRRmEd+10AXhpeVOCGwFO62gi3jATWcGnhyZVfKgt10Rd6Kx5PyMI7w2au/MWMTAYNm9jRFgLTvLab+cG1b6sihls30whJPSJXaac3VzBiHSHBT2YNmB1nxiE56sUgYIgYhpn+RWIqcccSpWxgTP4qemRW2ZcX7NSMeo32+w5ZGq65C0iX7HICODRp75kv/FQXwxQt7xUX7+73h52vT3senvY8fawTVT7kfPFtNztk7NDRb5ob6Xw4Vy2AkmVq2MsD/IP8wRCxsaiCL8XKboYeBqEd0bkvkVYktOkXgI4O/01F4c/o79AqzrXViKLRSpq8eu/wbECq4EK7C5X6QY5kh+yuMi6qClaq/uulTHpIPxmVScO7SBDVQMeB+G/nDCK0Ay4Vi96zQJ1ETl8lnEQPrDwURpIdjl2SUH4yCIBtK8rBjSovgOundaBQWdKWFweuT4f6cmlb7FXXN9QEl/p0cGMfsnB7gfL0J02a1cfI22CRn/pbOHmzyAk7xSdcmctoj05D3qBlRRFpR6TcLR6Mr6ATEANSPIEUlWznQ5ZhCmv8HvZBLKYTmcTielM8nTG2QGiYoFDDLxhcdXNOzwr3ByGIZBbLw0/WotDIOs4KRwGhXgCo3OWxQBsplCwoUMjKBT7AZeQvthLGyNHJV8BOI7Kh1cVu3RmlEr82e7FktYF4yXY5ZIMppeBsl8X6M1+Mu6iQxevPrlBfOnW89B2rsky6xxvoFTBS5wkYIC7N+Ki0+QHndOt3RRdUhD+0k02Q6C0vE1lOx7lYyTjeF54S328TLJLxL7ZZo8rrEzJsuRQqFl/bwWUxQdWjGzJ89Zl0JGC8HKXl945QNacCFpMWhc6XFeTwVWIDSc8l1dtXjTnSQ4N7/roytWq3sBNW6S1ndNzX9J5dWIq4HuHRUw9WouJo3xkOrleLZy3/FIaKkq5QktRTfXK0noehfHuLUoQPuzJqKxbyNyAKAz4PwitunSHiBLjcWP2fKU7WeGTu+/KbXuEdn02DIpsRjO+rlBTmXidoeWFJVBBhjfhRiwHlmSavUBQLc99WNDVpmMX392GyW1V7JRPRGpdgRy/lnUSk+vg47tmCZppQqYdxyz9UkEAOTi8bo8IwJe4ZvHBmYJubZ3PqQDLjF9B+HqZP3mc/8BiT5qp9IVLG/HYFBSOKBKFhBXxqo/H49hN+czkAFrE7ZFQcVizl0dgQ0gJRGBvjUoaZVO6skurtmj/HGhh+pwd0MQHnhbKUYsN4cAl4rtjPuqc7S+st6Ch6vEgBj3d7vHsm+jxcdxgcrEklm2NUZu/f8OlYnS/yv6908/FbetxUiruhu0Np3BY2jeUR3ra1iy6bLq8tbPbinTv/r474Pw20gvujIqgOjQkgVkG9we4OHERTYan6dBFVOEjnupKot3LNPb+q6a/HY7Xkuo9bjp02zEvDuuw73v3OuThBcAuaeQQdsH8G0aMf6v6EusysqLtA5N41Y3qxwQFcXRzAIiNKq7etrgUnw9JIlD0oKw6lGTio11nbw+QhBc8FXl9w8fm4FcARGwniQBMyXl8R1ErgcDUOetBSV5ykgxKIfZDl4ZHzrJKMgit7zwdXakkWzKZWkKBV6iTaNOGrziClH9/Qac3QHojjtSaogBcKmvhU9uMDDCowqLeB1bFA+S9JJuhaR5sYClVdzEKpGAM4M87WEbr1OZANjq8IHzU8nArduQ1LQi7ikAKPRdUMEfa5pgpFBDT0exs24TEJUx3ti+7UR+wwJwmQKBKCEKFV9kN0xSsy6hPN1IgPhA4ZX8+IIMmwkGeLtmjeGBdgE6zbPHGQX/eekmpGwujMApR5EEC0SRYSOtiF4kCawPopR+ouhtY6O6eLsIB5zs8hpZ1kvGWBM99oa3IokHPjYyTrZgQiHKKd0cIBYoHoUuj6V0qNJdLHqQBohmDIA7rC3YKSiHrK236iVmGsKNOph0kgZ2TEh9c0b8jXlP1FdDhbihqVsL81gE1qj7WupcZN6UdRmIAphMakxNSo089RenDNpA9bIPbAwgIyuAsH3r4+heGMdFcsONswKcMOiC+FPsKVNBJBXTis9qJNqQWp6kNMgWdkXJn92YUf0pmOawfzy0+xdtE9aFWstt7hteCaHiq6HiKPhIV5fru9CCJxbvTShyWZ1VBa2Vxe2+KcdjvYqWFKyJDOzrZ2JlauSgex9jS2T5pIbcMBioKGlkLDSfyqstWzS4TnXDjSgUDcAmJoNe1JzV5jfZzDfhiiN8wQoR0iFerGN6Ji2aSin7cGtFfB+E1T+BPBeED1f/guBWnYhGliJPfHsnKIwbut4uasN3WLb/r8ap30FP43q96RGAVa+kw1Q1FSaNQeMKglKMqni6Nlapn9cPlAVAANrNUbIIBumMYwmAMly9cAcNkOcQKQl0Du19qZKwMSQfV4WvXnqdu2ELqIIs4RV0RWAUDgsHTLqmTgpHY7MzUrzoyWLDPW5+ZFLVd6R2f+YZF6oK59sVRENryuMQ+ckjtD8fZvm2wHtrfezsQThP9UOie1MH5jm2oi4uzpGhuH8N/QfgXJaGPVHWVQD1ab/TZrFox+kwJruufmG+pvkP4KnX8nHYDqpdbF5SCrsP+7MqdHqKVLdgPUEPzKsDF3PHIwWpRTDVi4BVTop3jWy41Q2BVt4ZaywjCXzh5iV3Ndxc/xmZ2aDcaO9v49S6mPJ7H+DPZTKfJIa5ba740RHZEoDC22czcW0CNgd3+jr9eWCzaAIabfokoxSrJ12yuEfhgIHmzIy45WPfQMACYUxqkQT5fIWGSmimla3ulDMtGQqwfVv0qDsavsX3AF20TQsH5dBQp53iEG4RGnRIGrpaozBa77KUy98HH2PE1cgyGyasQYZ55qvBhZIdKFxUqWluv2mfBqKjSQXgu/3yiwLtJBTpZPRx8968n61bLeIIY/3DiCMHhKMbvThgQSPHXspm4oVPf/00d5oWny89WjTSk4DGn9cATLo1TfNsnXLFD7xP+N+zyx/FFf/aZw3q6tIonok+/2Npu0tcPBsIa7airpVIIkn1jQArB0Z4vydnukR5BAx2O1uRYfagL9nyM0Z5w1dOMLTLEE7jE2GJKSS1tMuIZBsdrynr5AMLymjyqp/F0+zTkg+Px5gxjdaoKGp3Gv+GvM0YE5CmG1YymO1Qjc4oxSulp+FHmUXlkhEdWB4gRTL1t9Oh1dVTF8JdRgH5fHDEK7TnbEf9aJPkrO4CyFzupQXtA9U4i4vAJ1BeMZf3zFRtPAeXHCM58m6jN9mJ3oREioFRoBetsfxDwgjreObiHgkwmMH63/+3r7/70Kzx8f4OK1ucAFvwdRXd9y8sbEOr5r3Au/X3+h2aSJXUt4n8rqv0vi1wg80tM86Myp3+Yw3z7toibVKy5TLrKBQRbwz9V+UiD8iVFYpzvKITGdhEIn9OJRbXaMEjf5NPi15UQ34ITtRrGEZjz+C1Q5OGp30L8G7W0rygOeHMe8b8o+5nKHtMqJwXFQhqdao2D0/78lpffFrEw0usgFNr5GX7WouODVvWdCij7UlBKECKDDfKC8NvuvhEn76u8ro4edytDh4oVsy7Ol2oGt0gy7dK75fRm3YWHGoR3uqBj9cr39o6NX0H42djY7e0dj7GD8PRBJLEIlPzZQSRz+vOe2kDbvIk0ZbneVR9TMNEdWwae2Kka8GdbwgKx7u/QOGQ5hEQuRJXyskT4A1xy7Qu/v6BS3ZdVRKJ6Psq77cNdoIlJznk1DHdhiwxgIEJ2TDaOgdiKDHRhgQD6u2hF+l30z3e9LmyRQdwOI0HJj9uhBAbvwehg6B6WdWFghwx1oUQ8XfSUn34Xlt6503UhKaXUqn9BTisneP6XXRtSrRRipDPJu6sPXzPjpaOsuNfMKKXAyBnAHIAjWYtsb499x+v5F3/+I+kyeEV0ehkaSXfdIdj4/heHsPE2WswrT9LCq84b52Yr2JxPzRD+oZWxElQ62lkYBzIdGGuvOprp0G8+WOPE1/yxlShxwEtATcl4CVq0k91w282p0F2plI1ezsULp4P7Pt04M9e71691hFQXawVJQyPwOGYsU31UAoAnQ6e9VTkK4vZZU7o31BOB6A+3vJRZw/fpJo4u/mPYwR6HD82uAHtDZcI7nX039CBDmPDWQbxXJSAIn5jXnRYVgxo9TIqZcXEWizd4QLHgftBID9hxeQFhgTPnO91CYa9ziUJ40rprgc8WrtACHbyvv1wkVd3wdLOGuNVNfdygj7Ygt0ZvqTu22EE42kky3kmiOzm9mCZ0cvlnD4wt1XhWmUvtCgS5KU1JyjkEcjir0EdePFxZV6xqszBJUcNlx8RHaOdPkymcO+JRTk7FU+cd7ViNTYMFYjKxCZwxnDaXNXAT4h/VBYI6XQC4QkBlqYqC4K4vGZVkoeIg0B4ZNAqAVGXVYYQg7xgcohWX1w05t+bRmpHuIwWWlQK5Cwa5EnETiYsWJQLV6KFBguwfKDJVQIZdgl7guME8FHnbEOucWojnxFLBp3e8GUcAkFBMyZ61aUoICMfVYFZMHCaylubtUpDP+VqSYxmq6oCn74ImQNgIUloR9EAe1eJDTcACvTAyKc9nDawBOSmqcDbV0bUUkHrDQdGyft5FdU4FFKjQHOXP0TbdDasMnlUFb81itWaOd2qez+/XfDYTsZWeTmYv8IHha4/q04geAJNVZ1ipsy7Vz1MZViV+f7sKtgtwg2fJFAs8XiFSxuMd0GQkQ+yk20T9a4nOYZq6eKCF3B0WR1cH+BsqoSuZtg6htKgwtU6xlBZdAuQkrrwVP7ikoMNM8OnrigbxTlgNULbgsfIXsigrnhfexJ3jYWYQPh5rqR4EyZCStVT0qpOUpjHbbjp0jIShssFlIW+4XPPn/aH6hgx9K/MCbLxXHCFS7jYcKnwDOMRBuOawlLX+C6MStZ7BEcA/qBjrLr9qSCIIP1nah0omoMMWTzBCtw7CXw41xOSykUsjPwhfLmk/cNm7RjN8j6q2OMSZEvxceNnK51P92ESFeHXDzeUjLs2Om3ZO37H5Mwgv2lwIYtE5hjZCnUQE7DWL177BW4pM6p1y+mRFzNME0Ad11qRbFLNdZzSEXT8PkEIG7ntz8zAHELwcNOx+HDx0V+N9bXn5M4pDtOLW5zCO8yDcHmwBFXugYzw+oykvASirStwbbNLVibrllVGJSUF4x63A7pRm6jAEncJ/CnLlotpbVTw6BK68D6YDcVhexEQwtNJWR+wNrM3vUwHSdF2FUmGWYF2oct9s0jEgURAY8P8nJuOFYrxwGbuKsdtnPFcM5xpbirGlGBeUlgFppgtEtz1X8RzSzDQOy6ej6ZPHI9wg7OVH+nITt725iSrD8qqvNFYlptcc+g47PJT4os+1HJA+lGeN3zvM+rnN5CUrSRF0OZ7+ukvJorPD3p6RpEW5ghVYD8fsgw/DM8pqD7PWyGn8zjiB7O0dmz+D8MFITuNXgGWQQOjD+2VRAhzuZ+O4kcdjbMizHG1dglMBwrnfKfP6B5U2CSr5WfoTLPwQtnGlS6hUNnX486pZflqp8KAh//ZvzKI/7nhB+PsfJSWfYCsXIj0aLQuv+xvK0dTZmK9W7kRXkDB+vH77chDmr5UyQf0ZrFQCVRUCD8JfnbwnKuEehCu96uGbIeVbr0Lf/Th+xY9eYyRULuvRYnPLO8Son09X6SOuC653qSqRDRQAbfL4v05Wd++ECbo+yNbRux/pC76aH07U1g4scod0MLDoZLft+9hHv4/RCoOYbSZZkyPUnohXHQC7px9lAJ5YYfMUruqmRxM1CNctKh4h9/YgYOSqjzET9S2LPqEcsbxF37jjJlwf24Qg/JObOW0/c8dd8sy24B3DhKdinVRgWQFJvmUhf7FC4UeMlsFqj4kyNYNJ45aZ1d3thLIWEHaT3x5g64yoDT8fzNT3/ay2/gabJFxlcCshK9nblrts55UTwMslhwhXvW4mmOvwOnWkvmwoMhAgh2/o5Vh1n2FePz3daIawGkH4WT+FfVGAQSNllbd0kMEOwp3BBHhPQ+TobHtfGxibtT4XyBt9MoYPFgfy66ECRlBLsKiy7iMYkwnCi1YCPka5/yyboGf0IJLvZZMqHci2B6hJLwNM11eh8E4JsSk2XvUDoCc5ZAVWosVuJNu2aKUejibxM8iyjMsou7tELMn45U4EDqEEvGW0U0H3OCZQ7QyCEMEBsWGIUFGnCs8evKodqAAYBgtDwMDihmTfJhUPOqQA+Hbgf4wi17dL13ZgubFfOpdetspPJVkc1TsvbxhYAT38gRc+IIHuemyS4EFQhZboYV/3tQKj5d1eHVkwIKNeFiu8y6t9kSSvt15u9uiymdBdEBJCv2+O5QoEWlWSuOFpYIooKxnNHcI3aAUvtJWBKuWR2zAozhy5bLAwiYeWRgWnMFau605fCIspCV5CtmnRYDf9wl+O0MdeIaoFSnBhSKRMAV7PQ5DnKQakC3PmKDAJ9UEl+QwQ1yfJmwbT0hDzBlHnEIKZEvfhAHUWiWBR5/DXR/6yE8c+MibfuzDsxy4pCG/0pdoNSu54QR/2F0NwEJAdfHewTdvv9UEY+Eo+GIOIB6h1xIx4NF5XTepE9+ESbQAJWYKr7uGoCJyRMDF5uJIbiGUCYCTujMpAus34/USAWTj8aHMe8wz8djiIw/eNAw79qWRtGreipJA1tUzC4eiqharX6WobFt3C27ex+A28/eQH4QPpa7H4YZEKPAIQX4I5fiYew02PYCycytVNToXIWXWwv6B7V0DmKhELNmFM6dvZfmJifihIFwcJRFHbi+utD3fHTpm65uEmOQQk3fZwdH4EPIKPj+gh6soX+3ynzjbhhgDjnh8tBAAgWrjhO36ZsiomgibOdb/ERMyS/KmXp2eDQ15v4Ukg2RJc5ypF/8kQRskb7QgDxxwteBt+WXjcj72srgiDm8Bylui5Qghoiyy0aCXqvi2sDVAdcK9ZBj0C8+3nppCCHugJvfQIWZAoXWEIFb1/TCAj4fNRKRcmh/E6cBvsDOCS9EBUdt5aaOhJdl54uloipfqyakWW82Snj7xiVcrAvFMFsP/AZqRpk3nuw6qnkfFswpeAu2Q8yYemg4UXo0NmjvvEILzaAeKasSqhNcLzI7bwvYYnllCTHzUc9r9ceoBptk1ZDWFD9TKceaOyY6b5Jys3AeyrvCaImiNRPbMaiizjHWyS5zHOm+Lga7HGWYfS7HqmxbMBQevmuhoKW6uIQ+2K9nm+XKWFiv80QFIAVUMfN2rx8SqdzAHuIN+fF1X+eEX5shJPVhQF/eORV3art7Z4L79tpBR1k8rqkiC68B3lvIaYCNhLICikMuGMnEzBqz2oIZoV+l05eEBuxZeWYdS0cVtgoWlw331hSfgqz3jLyRgS3co73IeBaAMABp8tbUC1cSAgRUoEfMTQFSCK+NVbtp7xet42fn2yxuB/mfFabC1tjgAyRhc7Ay2GB3a4HJC+OTppMV1m7ROfuB9EymY+8fD899VqsY4saCVVtjnIgwCALMmXCPDDwCvgId73CioYaiYJ1PSWJUT4DIZ/vgd7peCwno3BXnVTGKTh03FLGPVQsnI6LQ1XRG5HzsOzR25IoB05R8BD/MKHfmUVZjpeItEWnhrA3PK2b9s+8XD9bfolqEnWGBYXymvwHtrL37EZPcneRU3AKdiHpkVfwADqSuJD6UXqKiuhjlrypo+/jw4BPhO9O2xPuRoJTEkkhTLwQa2fvT36m7aIjWGJjx0W5Vq04+DQ8fTulTcvt97K4CjR1eDPj2xG/1oGucWSNODIZm/4ukPcXyg0UA1epo72ba+a0EIt6pOkE+aXol2wFlq/dcXQcYGZryzRx52+DOYaik7wqi3YFql2LhKLGqJZUjGtaT8GQ5haIWZtGW86cpr1xPo8MpIl9fxGX6IrOH53kNm23+yLdJD+IHCrEzBqncFhKQf2xjBbQdMRCBxNnIofnDepoEldNwmkCrXC9/s8sqcqvBp0qlzrC1GZsVLde7eMtxW3KkDGuOGw1ZZBO6vLbE1+0NbPVOHiD1ym991ccaSoVI5LtYrC24hzKjSNerzsSsAIXHGJiDi47lJ1daB7DqP9tlpKu0waMri46TK4LSikISDbCAO4yEaP3yIshyaLggudW9ARh9Zd6Cp4qlYjTACx7hNAj52PgcMShGqP1AAzvXi4HlZfT6IFcPUU3pspmFmQc4AAo4WIep0DMQhfdEB/vZijIVYQXtpfIArP3t6x+isIP9hPsoTt7zCZ1M37mAXwOrRBAHV8p3aeXHShA3l91yLlRY70Jk/eNBgiPg9CL/YfSIKfyosbyCXDhIrAuZ+OTcA65xS3Lgiu8LIDJCjrKgivO0QIDKRttOte8xLJGgAUiTCF1cPF/APi3ndRC1MKyJVQbV5fYEPDAkI9BgQIV38F4SMvtGCTuziFD71yNVReMMWee8UwNapMk4hCC5b3m2HmsSG47RWDRQYyknIxoxx7s+ePRptQYP0yHEZwtRpij71CPI6T3nNdcEQTqWfAtMkjiN1TtU0QxFKPwhRxx1rQxWPrdxBebfEZzYKjPNXTP+KlpPQs0GVkkWPWyHRaVPX9vohGbOxkrxhCGA+NCEoa4JJaTRPQVU5hXbvkB3EK1Pi0nPPzMC+n2XaLXvw+EAQvTyXqOzqXvNmBEE00tUOcJv1utZLzEI+pAm0YjNIF/cW3FRI/btN44kRGlaipxm+VTBp4/1jT03RAPF2hRiimamEC17gwZqVhi1WF254fjgtTstjD15dAzICogqf5KMl11hH7phbV70s3cZBQPkH48esPcHAzUk/P448urlde7XA7wY8LoJ1JmhYH58BwiQiLlBz0WYug6RrxK6zVOsYOwkHkzzcjyJ9vPMifbzzIn2+CcKultZqdK2wxTKxQmF2pUAgOVhObE4TXkDPneZxStcM2ivQWcgBwxE29JZSwlk3ZePoivKqC8EIPRuQsUtDxBUZwB6IUsT0NAmw4H7SUfXFE8ugipw7umqihGlQyoeJCygC6ZYpIhJhgaTJx0Eg7RhDuDsCU6q0dTVGu8y8caEQotAsR7Wp9+VILaKoQS6c729daGpbZKKaQGXQInPWWMxMg/KZJov2OQdHcuow1LiyXXUYHQaouCKm5pYjPmbSCJwR32V4cVEIw/kpV5FfQOnaWYFHBewnOIuoErk3qwJX2t1LHG1kXGYG4QtE/UUHFnPi6JsDinsyaopEtWNYFG0E1FwfXDABVnQ5KD3ixz1lviwvDU2h4y+QHcVUxsoVKRjj8BP8w6ZiLQPTf9Om7PfqLAfkXA/K7A/K7g/LPtfxzl+67f6Lv9ujbA9fdGuhny+hnvaNT/SN9Qz2GbnGtY6gUBt2kz9FtLihOB7d7WVWFhnqSbc2Nm1apaNxNMWOQYTW2dYtrFG+m3jWILsDm3vQA8HZznoo9x0c5q42q1PX1HhnvAMIEpI3eGxXZpI/eCxc2qR167wcarbdmW/GWN/HZuVeA/gXVH4/fd/3IvQmfUYrhdGf7rBJJt5OMbcX0VYPJdtpIp060WsawcCQmct3zsXUtMnVYeuqTIfsSEwsE2O5qdNtYvfojFTXbjr2sGbK8lb27Th8NoA1DGhti8KpQwvsDcoidooU2PEJKhVzzsHJx4IMpttcsBEu+O4B2rKtvAxihR4SwcDCGZgQOOVGIyFFT2ZjGgE4H2SzrPaoqSP7HPkQyHeM7uGdVRmlvb2XRsC+pHhO1NSUObTctSc+w2S+NoqGpFI1RDt1+ZngyoParrBsQ1f0mGNjmq9m+tUJBdhsJOuy1QBsdLlhGIxmEnkLteguDGfGgzzbruIOjI+X55jKpdVcAqTwT3kLwM10I/sYQF27+mgftmkTeo4qYlwlqQu5LBJWgjfsMwdVD1r28rjIg0QjlyF2ZTfKpqpmJ+KZ4uxeRqiKpUpHP6nlA1pTNwIat0gEM3R/vTiFI8N1pVsTpFqpndOAAwE6e2icsrdR2et5tatHDqSbJILxAJkRGQemwNF8SGYBPEYyZgpy6aIN2wybi4njn+L9DjQX+f9mmUu65S4RakOmayMBYfXgEGjFgkMcYt3ndgPmOZa2DwDGpihC8Fe63ksEACnmlrdVBZS7FpJkF4am4YPUPUtTnYoogAS264tXRz2JSw+RRBn9iwlcQrsXJdErA7nCu1X+fUfG3EAB8qastBN1hksO70VGUitOwCsLrTb8zjjBk2CRT7IkxxTS8NUYgo2KK/QuNVauhLiIswoJiv1GsukoEzJ9YeKGE6ypZkvzxugPlpb4QH5vxWoMHm1jcuMrQ8eeGhy01jveGh6lijtc9LAB+OPyNhwFjpSCmtd9uBakg/HZIiqp4044x0pkpFoRfj4tldbm0q6wul96V4LNU7CztisSW9hajyra0NxILQh84O31AEPSPPiffG2+R2+8PMLWTAvCXpa+uOu6mRm31m6M1pjUcd2d0mzQxAvZiHHhMCCItvnof8f14iGXgpA+CydezWgNPE6i+8uDp7NLjYWYQPjKYLip8k9dJihp1MQ1H5Mqjeq6NVkEYLJck3PoVBMnAfntMUIj9sY6ocKrKIV0qSCf28VGhbD8A6AnCxz25bmd08p7vGKIczgiVyLkKepocsZrPnjuI+Cr+t0UDd+jG41jo+B7iNRsWv4hbXIsrfQ6PY03V8blUw2rNQ4WCbX7E+s+u+9Dn8Xa6y2LpClIzkh/EBUXtQsRbYHYNLokBKrpnKpYHBh18WEjKl097PDi+2PjxLXnDoiq7NVmkf26yFGi89rEcD/I6zH2TR3k7Gmz+tlcC7pH4Nzx8PMHgAI9j3o9xz5M62IKttYurKQ0fnIACdXQvXuj8NDWg8y20fsTC77LcNF7+IpFJfd8VxIDTXVvooSvUfnX4zqDcF9SkXUEMdOKPB8XU8lJUrDO3O2/Glq/ENDm8M8gvyhqtLdasUQtHW6x1kOe8c/XlUsLCNNveNJmZnNmvOZMza2jxQGyLIEnfPEIfdyUXjE1P74Oml1ghI7df9TVPeYEDXmVNedvDoUImFD1818PHXbbJsiPyfN/3iPRIxh1oSH61qFw1ShI0n5CHH62cbqkC/JqaT/5g0x1NteUtK3phCVL5hTY+SCWUqgy6UgMzBeGzFaoZxEW71o+LUyWDY/0nfJTLxWXO98Xe21VIACi6XJaFFFvxfW81BGyLAEnogzGF2riANoB9mqHt7oYhRItCG9OfZdfMoghGBQZdgQIL4OIrRNs2hrRdQo7IIyMn+iwqTuC639p9sfOLU/rnP5+oGkEtqswBJvzTiTpS5agRMYVHtaicXn93ol7zIsdaCd9/5XT32xN1JyLIDOgVcvjjiTqD1GcO6FT+Sg4n7FQPn7KAOJ3+x9/YKaHaeLs+2QviB/v+7k42HXlduNPx25N1JAFfrl8F5Pcn601FNSYL9zG/O1F/v//+S/bFP3/+PRQDcTrcxOoJFqq4qqfQ5NIVIERwp4dbjoALx0zsVfBe6gKnjtSV2n5GhicwNq31Mjvx1HvFJSP1Wo8aSwKSudXV7sDwJededzs24AGoV4qgwQySociM44QRzFYu3kFHKn7IACRsAAzJQDRyeOXJrtOCHrz1BT8eLRyyL45U7gZ4hruqIGPyEJcx3iu4/zttYnmvqnzJ6ysoZYSAwO/ldUrwBZ6aTAnw9ENQ8V7uqpT7X5gVSlA9VqZjnvP0SCYSgyT75CD8Za8lr2YNFortNe5zgnD7bWujBOGO2QR7+kHgcU1qCyDoUBiVRainkGg90kZlnBNTmcN1+p6vWWvAaaVg6MMno7L2ZUKfLJ5f89qWvMBERvUYRM6OEpHGt02KgqXLeJJOikNUYtbwEy+Z4eIHJ8cZrBVDxVm6ajByur3OGFYtZhOu/RBynmRBeAYhk6N5lTdQS6YCm3hSbE/Pd3+zFKCwf9YR+uVgqObL+Y5OZvcrCEu8wGTsDlPvHAPfNqSbwZGCpacYy5o84+WHKiYKtcbqfQYq3XT7A6bQbyBa6gJjU0DpKNRDihgoCNxtUcqmPohayhlGsSaAyAjcmXC4McZwiKo6xVicLOrpzqd2mRi0s6HSriMSjWox4CiOMGA3F7IW8S9XKTEDUK1NzrOJivAom0maRCgcsf/4j99t/8ILu5AXZEP+RZvd8dV3v9lSuaKUHP3V736zc589j9Jv6q+++pJ/90d2mGztkoQ84HgTkx/tGtPhazyAEjhQvQV2PSqCc+ySgvBaX+rfeFJ/nh/d//rrP/36W1Hzvb2vf/NnZ5HTxdC/w8pyoN/PHBdDx1hycLMFnx0U1T5HYDa4BpkmcJ2umyrvTvqqmltoiisTC9mVKiHLIpdCqrPMBwdqfADR5kP1gwranlG/xGFSBwdOiL1ajlvHj+73tiuIGIYaTScIH7p8hcPcxcShQ3FIzHQicbn/yBXjEfEgzEF7OItSbg7IUaUJrG00IABwrYNMiEq/OcCsRMXz/d5zKK4TmvhgQCwXTcVTIen7fDYkZQYr6lyjw/rJKuIKFeLeCrLXB2RAU7gzwOtqnA+9gvbFD3XRvfKhoSYFdmgMKS5Ym0/1FCfmGkCZshZx9c0nDKPhiaxqbFPkH5DvWmTZTGZQtQh+VFDEDuPoLRGI1qiTVBDvmsVL4q7jKy4HqZeQqgsBE+020ozAIuyDcjiAv+Hyu8tfcVlIvYBUWCK21WUvm5T4gIhXwSNu1vtSdbnWXDpV8LoEZL18qoVzw6R9T6FIyrt+yWZ1dcKooJiiXOwoX4saq5Rd7Bz1uvm5rprYn2D/vtj9/paXn0Nkys2O9LWovwBV6lsMsPwe3OnrVvUxvE26qB2soeKlKFAKahRU8b+P1MxSy79bDWxw+bcF/+j0/KN0esNTYqu1pG6o5+syZ1rWumaBVqwdRaD/PdYxZIksFRSxjPb2fNR/9xGdp2ollj2VJdiv/tTWQWvLWDnVn2yBft2l/vj26i7ZIr/uddGqCZG3C4CJyIU6KGN9Ev+jdBjzA49iC/Q7oL95lQxVwrIFhmqCjZYVs0UG7sGqCea7h1ZgoAPIwKjHOmgFPB20YPNDHVgC/Q76yKhOB7ZAfxhBxSUD4+Aw2iL9e+hSnwfuwRbw3YPbgeceTJH+PbSpZfsD92AL9O+hSw8bvAdbpN/FYMUrZz60Va+89eGUijHwGLaAt7ib04GvuJshMlijzihz569Rt7TI3dhDGAJObbjxOm1q5K53bSoBiIRdjcLX630e2iTdgnCdOdV3IVUQzmlDuU0wF0fafNy16ZKYEkjnBDBdnqrVFc/xbyGfN1nZvJ08e5v7wXJPbyEPp5Wjt5EXUvK3kI/glPw28uAweSt5tap+NlD0T9mEOpoym9oT58u3LBlIOAhOJ69O1gnN68+7xhjl6VRvNpp1n6AtYqgJS0oWqtWkrpJF0rOnGzfSRU2qumV2yGRbY+RV98zP7PqL/h4Yk7LQUOO6CmL3qp8NlVB062Z2jW2O8TaZOs5QRHJP3zB1QIe5pBNjzel34ptXTicuMrjVic18NdgJWvxwu/J0QiHJ98zGUEgDkGIdb8jvTJkCaz4jSh2CoqC5rvfM7SSC8IJXXVP0d5ndYR4XVsp61VF0H6qoGaQdskxUEMqAWeyOqPUM/WKD+F2tW0tFgqIzCPqyKhV289Gauu2U/i0Kr+KvIUdGUs8zAYW7fRUHPl+5szbiyelhF3tQJjUH8BL9emhJedUJQCMq46j0HFWvuLtAF7/2rK2ziV2pZAxMtkATAfpo7o4JqKB3EGnjrpVxHIPO1RbZlGm3BbSCaTKJypLpcyBk0DgL2u/GqjLS4jZemtGUCcLvllWKXNpfYXf469EOp0v6mq50X8kq95W8xX0lS2piJsVq3Sx5vGTalcXkklK/zysMC8h4Qc/uKV1Z7hIF37bBvxB/9rqzhc+L6m3qWeKa8a23dOboaiQqLu0VqF3wvvgbe4NP6ZKnj4lNO2GJErqUxg9wXP0nu4R7JHUuYY/Or+xLmEO0wuvCb319qIunNoM8lUqXT3Knl2dOEVMnScc+lQThp6b4Q7+FJfHsrPA27+mEECrsStsyZTvDUgZGLnl3RIaQYLYfjIlss3lRJT8U+eaIFJ9mhdgYFrjkYZ3XtFRQxsuGkd4iuxhllk/jYVZ0zUmKwTKwhKLh4VwxaRSV6FwZzMkzqTIYy/pan6Ui0Td8hWfpyu80eVyc1TVoqXrZ5VqqvUC5ADF1HAv9kZ9YpRKe70qxUsOLRiXWLJEyyWeXrEKrhOEF9VkzqydoiLWeGLruIS3iw46UFrP73a9EMgxbjdIG6h5gEhY50C53QoTbnzZZbvQjiumF7hePF2ixJgrEbhwUVSzfo98wJEaO1UXr59ZLlooeaYKldCPrwa7WVZIB0gk61w7mSS0wFvgpDrdMECUUV3j07EOuI4GagF86h/zWiOdrbR1a0yEk11syvSXZTCgPZM1hEFVec+rXKmTdKhHvEYD6X9B+2UOIsg3DncwSw7At+PvRvt8+/+y+p95uj/TnHsXzLJZBd+xZWsHLdiFfQqC6ZRGVg7aDlP9opIrv0cFcVFY533XZAPgevEKsitxGOH2gvktclj5UPypRCl6faX/xWP/91yLJ9d+QPHhK1tUUbDDwBx7s76hcRknYRCzjOZ/BzUmAXJ5FUHMUS/DqOjFYUXHBtq96yPMF2/aJz9n2hoeMMT5JpKoMEzA0gNcXstbVPj6ZJPV54idxVFPJKXWJf/9i8gWGX3z/9a+gvzMQrs4qUTe5eDRWthdrN9FHcX+p3EzkD0aFdEDEvTEplVHzcEymyz0b7UrVTjolc/I2n5Fzvv3iJeVhS8TvVJVSqqSokvrolBT1H+eVOHBLA7eoNUF4zWF1WTZuIwPs5nuLZX9aHWvJp2UL6iKx5odb19JfB7iuZVeutddCfZcjEglsc0UZhC88Ehh74L8usoLw3nCr9tpfD8gwyRcCp/zwJTqZIHy6Qj/tRYMhYdRKDUHvExBsYCtz3yND0RWG0KdeIQrb8j+g5sI3Mda2vcQ3HjG1HVZilkhMcfJdyREKwo9W6Wn0DSrprsbIUhn/G3T7aS/6C49wJuoqiQampGIG4YOxlqPviyLqKu6/gOb631fXtr3EdFQM/vUvGHyZw9kW9H26OrV1iOWf+KpV+wA7PplsMvDBAscuK263GR36rv64r2vN9Q9913Z09kBcTlUMFVQnpn/2tC3b/h8tLfZOycfe+/AWhW8rs2NOWhA+XrWlf+02C8AjIodzlYEHNVsRUv1qxeWD8PUSwSVF7H3XocAp56O63hdsi8DfNngaj5FSM0m1+87g/yifni57T/tQza2Nb8Ngts8PP7obJRbaulidZAjCXM+66UV8VbSeNHzjR/exkRwViKiLskT9mCx89l10JmBWF18ZLO9wyLRYMhyvsdg7CcOuScGTVyySjsx80FIhTxbMUfuCqZA5mAlE33SklK0fXVgYTnzLEZhCZDg87d6eWPD0Iy87b7K+gWbB03BQuitoQ5L3BiUJVBNk3CfsZDQsDEg99UthkDRgmho/O83NLzzyCEoC8cmaCRJveyXJ2AU9+fkTBMQEvnfk9R13C4pmQ5P++9Wd6FnRpmyQHnp3iA1HIppdd5aK3BiSACTQKw4TPs08ftxSVaS99dVa1Pt+0fZiaIjZ8AuVjZzf8rMoiNQcAYtNZyBwogShfj7E7dnbw9wIOAXi7w2bOSNARIDFD9cUiw5+LYK2bmHrYjiSmqVWnaO85oekJshNmyVqSFo0178hgdaztG4JYNYKGQ0umwwY2YMkjx0iVGopaz0XNFR/XSWzmaW8PhuS8NO3u8griivH+EtULoY4/znE8K6pRszX+BajBH/v9k7e1hNbja67/VEMMX5ZD1yewssCq0LCU3XKfeRKtQHPlcgBE5XuUN4flCOrD+1hS4T0WMpng4IYZfSmKQD1UZYihYRweXNU/O4gd75dUF/PB0VUXe2WOk1ikUfi4WCDNnNMHohqePQwLxPVmpQf8eGB6eTAtjXyLK3gadiiXr9+/TAcFo63WMonIm2XV6/IpBJ8X6+VGnWEijd4iJ0W64rmsdZj23X4vl8UDveoXiHc0EB/rVAH/yP9/VUpxJVEumzv3XGhKU/ajX9ABCvePhySgQ5wLcUvZ/CW9JILS9adISEFU9ztELaEtnnhpfydlJVQ9vpudXYkYAslkXBAoKSqv2RJR4ipKwo5xU4K9L+q1nwPmqGqqxb7x8UxSPiF0GS6bH50Qsb8eDIsiuj/MJba5rztl+VNHs3J4EUKKkCz57YOYjdJaixBc93PzJN66O1qtR8s1fL2qIgox7qoBI69/w7ozfubR/slucEglMj/MvgEUqhhH6e0JVsIizNVYP4ARe9JjynqHmC6Kpl635Wlt2QLb3iFMEftqcuaea41B31r3ht/rUGZeVCbXhHDMdW7F0TmFJB/ds/HshKHOiOHBrBBxwXrWQo2TDGMLpJat9PKEqYl6o35ok1U1nIkkTYFbpSUH12UYgbJyuB7UWnEv1UkV6VBohEnOKjSoOBmhOfJX/8onb0+L/lUmTUI3PBM1YDvHmsjXIYFGitmxiJKOeVRr1VpCxnDUn6g0mbOOeQ5bpftamYEBbQ0B54fVqjqyKx8isAKXRRC7yeED4QXq1Tj1qmHkmeqFO8sLWblWdhAMH0K3RtwmzqUC9i3K6hXCLpeBcEwmap5rfaBINxo+eIQsGuJjR+EyzJdBcr4ou5LL4WGxFnLg7W1prQ+jPOdteVoPqDgAdIgL1ciEogZWdTJFOucFPm6LviLuNBJhTUAIL4gMKF2xlxXD5YLzkT+cFxKO6/uj4op79WjUaHOfTXemfJfPRkVUrCwshR8X1QX2xxBGPT6zTZ77pK22PMLFgmg23uUrR7FbfWy1+qFh+L286LXz26v1W6v1W6v1U6v1baH4rbacocjX0zLXZuEiPNXLRIgyh9CUMf0kofep+XpukPbYYfUwVqP4SVvE/laWTW5MKIh2gXgktbjMKKX5vkptBD+oa4ugwYH6ZF7exhVgeFxjzqiOCx5Hn/Lo6qQ3xOU5UJ8o0KwHnRy31VCXaaoWs3xD2gwfLxE6huKOvl1kop7S0RB5u6wjP710aAInADxYb4UUzzlFrl8NCRNhsIvk0pgRZfBm8OYDxqim53MV4dl9Z0ZlBCEoZ8LZi1s/lVbzmjTL9n9fRnCqCEUH0GVlVJ5EYhoS7FJVORPky4BCRD7YN9QocznkZamrVBoIYyNLZkPV5CENXOJGEaLFfnjVcQQ01o+WiKql+EH43JqHV5yYZhcUCUJ1alx0W7NXnJltWg/HZeyV+37KjZMHIqoqQsslDNpdEyZzJOyFPXtQaGYqloZiKk6ihKdD4bLiPBTKIAkE3HCr9v+JI1oiJf6Pi/yj37cSOl/Wdbl6kHEvxqLNy2qWED4lC+RSw/TX/7zlyftQmmc/8vJ2o/DX42EyhK2hEP+ZpU0gDYQpZ8SirgXuEF8vkpPY7hR1T/9rT389m/oQBzC2YROaqhiLlbujJbXlRIqDPn2haj8uDTFLInVB0F30x4x6WP5j1U6UNDbKmJNYY32vhoC2WgR+OS//3freqWnxnjS3ouDwM0g/M8fHcuMzAiERf3f/jv1jmHDf/zRO98XR9mP3umY8I8/+ohoo3DAf/zRx4ogFLL9+1U6J4NaQgDwh0ferCoc9iD8dJX+2sVmb++4/TsI/+tEeRYnzc7AsXE2l9HvcKyvRs7RbDC6C4x00G2r356whw6vz/z7n0/YGzq2aAKyVCxE+vXf0pGaPwuRHv1fJ+pnNczLVTAhVaQDzWA7S+Uf6tbsXfEf79baT+Yf6tZs5v/5j3RrbajLw9f/xz/Sfem6r//7P9JNgW/r4evRE8LgLT086YbQrcFGqt7rVTcl+3lOekj5WzalXl9vuym5Hbz9puRVmnqb0r/8CL2pPPHPTtiVwhb5W7IuV91ae+fQk26t3o6MrfW7E/YzyPrFCTvk9aqbgt3yH2qX/7vc2sl2+b/frb31Lv93ubWT7fJ/l1s7wS7/d7mvt93l/y43Rbv8DcvNi3ETqmxKyfOrPmbZ1A6dMtPm4vCW12eMFu0iXYgbA+z9vDjIbzpMHkP9Gx0wsNbjott43SKjYXNeAErvBYsBYQnnLEoSX7J+k03bplGkyIZFw8zEvT2KYbjlY0GkXJ3UR0F4to3uwZH7QP2EoDCpecrcpy+iG5t+bIdleKnX0X+mU/gwIlRl87kM8lLAXd/3szBegmHZgibfZz0hQDmGYDAnp6CTWxLQYAvecvu3fz9w2eTzYyn/4YhNkjrjpQzCa64UxIGjY2DTx4l4vuCSnu9DS+Ah/tJmZk6WkT7t3xT+kErdhtfoGQzkrzIYreBah2uk/EiIY+Uhg3/wSp88E7VHGCqYbbhkSiTEehNeVp+KwMM9KhavxXg/qrzTbweXv+5SDWP+zT7PyDn9xuU+9I30KjBRl9TPRMWGwKpB049KBqmnwOgm9eOJwS4Nvyo7Kpq6WaSmY3dQFryMO7bs66WySTZjzSewYIA3fZKAv41j8vN0Z/uTpc2jqigpSG+Skv0RQZ9/sbQhYQTIFKqSJwo9DBzRz4daZo0UbJYmWSYsP/fgPUJJuKjMFuSM7F9p520aYiXpIPxoeRuUZITRvkSaQeH6LdhRexcaHAZQNQAFXcQzYQ7Di9UaUAnoaqaKlD0bbJXyBWfNHIDYaORAZvDxDfGOvruC9Fs8uN1oAs80q5J4lUcw3sng1wOFwmBiGqPzcplsR2SLJBYFm0JByOHnVs2gf0MerxWMNNpebVRR0D/Xnw41or3FfpZh4VhMk0jurLQazSqeJ7U1R8NB2TR7sTAlB1/qNDmEfITkB6vjwXkZH+VK2Hitg8/XSXfkjweFhSixFki02nJkyRufIfpZZBAOPrJuuLt4q/va3VptRG35lOf4VQ2OUVQApMj2YqVn7oT903LoIYa+rKH37P+kbvWlISYFU1hFHpMCMxcpFPfRbYW4YZJxEy/KWqPuWEyqxlxy2DTrRMg7NlNHsRhhQnf9EjnGektUlgc6gUpc6h42/RJdxM2GX6BTj/osCMKx+iWV11BiJs2UNC6KucbYbsyAXmupES87hWejJZvVKGG2i4uKlbMDvqACjTdbkjpWUVyNeuJLDheeZKelubFCxwOcIKRbVbFEpDOCXnqhR6ab1xhMVNqQUUXKKy4rq4pSPW0bfG7+clhpUexDYhiofddtFg72QmXkb3h4+DxBSOOn3hBGeMXXTVL30rDBeZdnEWAs1w2Cunn6cY7+xoMaCNICrqc1BBYhlJesp3WXKYMf4N2eJFsUAEGUsqqmgLglInCn98ZFcNqu9WXKdjbbZGtS3ewL4FSkm7s1yMWL3u+zSZ3Hkh4oIuKrfSHkfGHQreXyYJ5IrEp8vEQiCJ8s7aOjfjsk2wZKy3J/5KKmmFbQlvbWsT4fbcCXXZgH4eNlPbiagEe0jS80pb8alOYV3xeiHrk5LRKEHy/vBeo2Ab4BYrI+XS7v7tujwl2mahDuDonj8UmWgIGHXPMa3ww2SrJCiw8ORCeklZglPXWMwblkipuP98uhBurjHLxJ5AdhuKR9R/vXIUml10IsqoB8n8FL2oJBuL1qj66uv0ITc4wGpxdVBmusxxxci9qSyMPPRxIja1HbxwrfZytrPsrXQ9JxUcudvKjFyP21MvrYPt5PRx9cbuKtIsuTlR4HEpiLyjFVDC4UhrT5+H8w5DORekx/yFvF9NcKrht9psUM+qUdGyf83h5t/P1LEWeVS2EPdKkkT6A+drbDFOIwmZEv9RjF9K4yS0tUdVt0U0CX0H9/NCgSFXlkxGujufsDwjFHFE95MeNHbCJa8NGsTN/JeJKfzTgqobFkcAYyfsJCfbn7iemEIp/V82s2EcrfaXwFmwN5IkV1P+MamxCurDPNCF8AwLfB3PbQLyTpeCi02D2/GAbva5kHfhmtnCmpu34p855e+UWo8hsmlmlrKZ24KL9CNX4+3FiFy0K2cx4d6QYfDzegizjyT4blAVcfz39a9rNhWXFYiggQDtRdeR4F5kRW7phTRP3UU0T9tKeIQXSmiMGhKbKuiV3GCsNrncs4wO1G+trmb7j4FeN3d/UNh2pc3m1A14fbjSucuqxQ2I9M1nFSOBwohqrOfg4H7s7PoWqylEpMHLwBp7urDgv7K2Yzt4lxHbcJXsjTxLiB28CCk5vvSzzgi1F+Vu5sjvHhgvd9AshWJ2a4ynKhrNx5sFRo/HqY4Hqw5HpaaPR6Wgiud3dcCq62TCQrd+4tEYEr3RyUgYuMcLNy59YwF7puLy+qzrWmp6PC6h6Swfm3RAYnnJK5ZsnAHWjJDYPjfAwuy530BguvtZhKt4lv0gML1wIqd6N7HuNDNw9G+N2i83iJlLEILeuQFqWrAFDH5LxoANwbEJWoTnDoA7V3Ie0RYGxnEAPfJ06gZOecNh/jnxRL4faC4GOvOgFQee5olQqwfWpI8uYZsw5/lzwSp9tK1D+juilQpfMeFIprHcrsoGyhlDun+2NHxsx7dUSd7pqZp7snIzId3jxVhbi/iuyjntDe3nGPFoT9zvb2eiTnCaRvQJyOqoP9RV8o7Av1bguIQfjQJ9mn3bFJZcqzYrtNWgS4/htjEl/YzPnRpEriOOfdnR8vkQjCZ0v7aKHbwaD4PmIxPAw/Wr1ZnPNwZWlHclIaMxIiIwA6bZLA3H/Uk+w97qQUvSmCcj3SJaRQeRys9z4tqptd2XGNaylbNVTe7XNdyp2+CNrA+SHWH5BBeL0vAWXaK9FIYfA0hHtbcdXoWaWuHiSIIdKm7fZqpqvwp5LrWeFnBuGDsZZdWvCYVPsM3/SkXLR96bubnlBA821ZT+3d5atIi3413q7ZkvOqLbjSzbWD8qInrQ4YvqFQrCC8N9yqw3sflmmvftOVqcyB83Lbtp+53BYxpEyF5+5NdhA+Gm/d3sMSufZu7rtyBF9lD8mYUNvT3Z5QIUEJMvoZFml7CXwikwasxwyW/+FvpxM0pG55pJay25vZcdlFA+4e3+emOEHYe8a2zfAwtCLtlXs3lkk+dt/IHp5imcjUfsH2PTdvsj1TzG49PMVsufZuvhiRS+QBH78hkAjCx0v7aG9ruWh7Z731vRMdvSnP+m62HJ6jplR7F72FLxPe/QXIQXjbL91e86HLJ00e9Fq5stjwQpfysYUu5WMLAtSJSab12ACRHdpZy0al2sv1tnMAaGfmdj4o0fbRG1wCeW97GOAPv8pYLnY9rxLInldJ0sNXI357tY99/K2By20F4eaAfHvBIYH2ir03AYAz0h2l3nYBByqWIX55K/SkJ5T61tUolUHYW+5Qdvh6vK7hSA9VclcSGt59UCgv6PA7NiVREGORxz4ylNpfOKv5uNjwqq7FBhZRk+1Z1e3Ww6u6LTf8dSs5Q+RTv8j4/arbHRgT927HxYa3ICUWS77kbrSEZwvq9TG8BfVEh7egTnT0pjxbkNlyyURVUu1dbPmlBu8gCHtrqW4xvNpqieHVBCVwSVn64UapmPqV9jZoR8U4t8r/x4MyaKgg7FfcoSjx5dnq8hgzPyyOLjNrzByJ/4+9s45z3DgfvngvfLyHy3e3PsraXu7l2lDbNEk5TVnVWrJXt7bkk+SFtE2ZmZmZmZlSZmZmZm7ez8wIZqRnRk5+feGPt/tpznqe74wGnwENxGfGBgIC9W5dKxwRED6K5wQf6KBLtALXWaXbqSIUT3GT+KFJM0GoOuhYZycQvhQvUveZApGD8HVq7Pg0R6BPjtRIwPEaN4C2ncZk5YiQZnvA/JzPscQyVPrEmfEnQJJegdi3rMEtI3E1wR06ZlCSI20Hne7v96KjXAR7RL75knZwsjJZDpPmi5/qNFgwsFw2RvkZRKGZ6eYnFIszRpVL9uUfzqfJyh5E4rPKIjwJEsXnmYZRsCtV2U6ENicnxGCqIJe9JHKcPpkBmsM3ktMmac7EB6Z23PUcOltAZ1P0WDnaWEZ3VrYRfSijO1ZnyWJoIsEGYbKUqxGQ8rDd7DAYesZ3HqPuYwlHinGz6d0Bc3huE01JFmemiK6PmakMxMMcK0CnYve66GTZEJn0wCcfi3ekWhd9F270AnRc9u5UumyFzDHK21NNUhJcr7WZHJa86jesJXxv6Hm0IHS6DIC60jtpAZ4gw9c5DdNi/LWl18UnOsZbnQbzenyXitMF5Y4P80t+uI2WN92OGfaaRZnTLcgCQNYNnKIMfazJyTquzaTLkh/uop7jCXDTQbcRwQq0i5BRkGuK0Gw1rtaUhpz+TX3xICtb8NlnR3gkWmPTdR10yr4ffzIbBFjUX9jLyPHh3QG5FRybDUqHr0BCk/jodj7WO+o+R0aeXAiMtXGMe15880X2oep2sQavMc7XlURTWldo8FzymIRqC3kMN7zGcuBT4UxrUqvbM/0m+ppnx+HMJsHTY/JZjXOa7GpE36sLGnxaJNLsy2uSDSjoMtZBWplcVNByoq2xHG+RJZ/aNjMiK1pO4uTEU8NZ8IoHsO/LNGibgUeMHopw6ER7MqXTWXLw1r2QcEOgijh2ve6OTE3WxeOGZziTxufghWRaB20pCJ3Tgxz9ZEHOzr2jxMPz76NFkEwboRzBU0c7i0Rj1WkkbybJZa5HDbJsamdR7lkdB8DxZWh7WHm00XUbVhs72QursDOODreuu3I6dKQtXmy/G1Jg70YhTbLQAXsKusWaoaIGbXpqdSwci2G+Gr9aoOe9eIUb6JXSQK8Qzb6cxul0UR0iHk9wlIzfPB/ALEBK7PUIoGC8hVxixTZWgcvaflbWdTz00d8JiXYfT4vKAtcpDmaFp6UXEiaDcTGJgzJRRqGlLKVe4XTgBhwqjJQWX5wwxVGjb7SgYisrBwp0xw18ZHPN1RqJ6xBfX+Icqg+0Hip3qR6/ey9HiV7Mc4jfylNC1ajjehy7QTSiKkgIKCOz+8dx+RziavGLD3PVhRJ6sBTFSXegFENltNwzqBhSGFbn2gi8jms9auwBxLFl3wWpkA0e4ihiG8pzt7IXUsQ2bJCj2wfI05oCBYQqvND7EjUUSFxQdgOKVuA49sYkqCE3xOETNrpWhJbFhVCaxiCUC3aQL5dknxxq+PG5J4Ug4cu7UP2CNfgEC1ADNf+xCheSnIrEm7gaA1VMCYRdY9XevIokG64FBWdEh+LHUeFNoLAK6qkkOhySUY6OXHKDxhW5ouF0utEGlNpEATWxREPX4VzxtoMNsOeG5OhNgBjFGfAFvx6QQw07luN45hVuGBvzvE9IgTdXAnKo34IVBXM4IoDwa4cFAEo+kQdgTBEAtQVEgdMg17nBscnRjWXL9UgId0EalFU7QAWIA20MUWQ374IBwEE7AGkKKT0qonBERkQESmuhFzhNx4QETlwwHtjxIKix7T2gHMopqLXLjCXYS6XUKM/4WiCLKC3OCL4aB2yYr8aR2Z7TYyFT3/FAje6uoL3ZZujg0wZMfMUAPbzrBk7D7Pptt7FBZkRuSq7cy+6oSk8FPRxfP4UX/R6NS0JuqH2wMgzKyYwAso/jsB7PC6ARLLrqeg/MoOSdAFXpnvLQ9VptZ2sC4Y8xeDonrlLoSwhelZ5+hdmWV3SiYCgvI2N+dECQ3Uu7Nnn1yuruvKLZ9EzbaUdWwUm8MPaaROEEzWQam5TBeMYDzXWgdZaTlXjSzet1LNqqdXwn+TCeE4wVgGTeq0WSGa/aBBH03ztxdPhWV2iaCpHll3pfzfHWdlbdRmGquH9/DySw7bTN9VUnQHPTuNSRCWCy8vQgSBVkIxCGvzXE/0xAQPz1Ab0OQ+fT0Jq1mk1j2k6DDhxZrhv2zceRWSzhBdrDYqd0VI+L0Xykj9H4KppmT657rQFR7pOOIzwrpLm6GZGzeI1NLKC+Zt8gV/TiFb4rOlmFMY9BkrbLaL+8iM5nwRANx0fsxLOWdmh6+0TqA6yyveI6QLaVUFBlS6mCbATCuJUtAfKRZhI+miH2NQDCXg7GwT/KAyHxIQ6cD+YoywHhExBxwIYKBPM8llfjF5+Igp5zMn4Yh5Gm1Q5TZiTP5KPCFAJ8qB0UnRIKKiopVZBNQhj5BtyJutTPES4IlakEEJYpdHtLX0WFBiHxOAemg3eIw+RDWAE5yNL2QcaROc4lQfkED6fjA6ckYLvyEV9qO+0OEJ1SLo7MYQ4HSMdglI7GQRgRRwIdOFIzobpRyoGRyDhAOgaj/EikSD4SLNbx2+1OHYhDGRZHYRLGisJREKTDfwAk8sE/wlJWux0tu94K2CT0xcYRqQlYjuYo30nRNB8rgxkjfZhP5xNkM4OSrY6UAK3d8Hx0WmS1NNYsy9Ec5Duhc/MwHxNXKwcdWYAWKZZUK4ADq1XGAdIxGOVXqxTJR4Ixl3jBEBADEMqLhgGIDtA4oBe2H3ihEdqiBLUfx7kkKC/EIMG5rQINlSbabD+JNgsErpBosyWJNlsMzQ6GQdMraIaBdenZUDUaA5icZKiI0OEDfBD2ywKnaTWish5XShVkIxDG7UglQD5ITNqgPAayT8hA6RczOclQEeGmH1ELzUyyY69sNEpx+Q03aBqKGlfeMGfpwPIwz1lRykGhfnIhOSgUsmsFJF5g3HaO9oGRUWaz6U33DeO1nOQUmmM3yJEoEZglyv0FHS86RVlS6QNebsSLOvshG35nyfUcTjILDTY++2+13fGh0fdxLgnKJ3g412DTkLDzGINlnUcAgzqPGVYUjoIgt/OYEvngFwpPHZ+aCEmLYfPiQ05FY0QahMRHODBUhwuGk2ahXmWRyVXPmf5pqn4WC5zQVcHMxnipOa7D5b2YZ3Bp7/hOwerVCyW9WDLBcl6sNcAbi0UklyhoNnvJ95xiTpbMSWBmJpce0DwXCHIL5gycckhcLJgzWdqVFsyZQjoXCybDlBZMLi0smEJXxQI306eNm4ESDciHPuasGDD+pyYAOFEHsovrpFiWy2YFcG+9P4tdgyx2DbDYtVKLXYMsdiHTanCtKOV41qQG1okaZE1q5dak1p81gabnQCgvGgYg7jCHM+hi8pA6O1hsaUAQsjQ0CInHOTB3mpRi8lFhsqgLTiiKkDj4I0WEFewvAHRgRwtaYf7jA5LKhrkFCCokCZQXDQMQt5DEeuFgEzPQJGEJBQ1JU6ogA7HiRNohPsZMoRWTCmh1ixGA5khKKG40a0A0ayMQRmdPXQAkwzIkpLeE1fp1Q9qQeFtp0Yk4fZZd2PiWUGD6JFRBNp4TQeVOyEBzCjGTk0wUkWJ5y0cOLm35EEHFSMhwQp0vQstubaiIcGdCiFo4DOpaXqtHNsIAYe4HjYM+xUdhxQGuAzo+FS6VjxbbDFm23XbwjTSgeJwD85uhjBHadz/AKwfE9r0AQfY9gfKiYQDi2vdYL+zv+V3Hgz/HlWFQtzDDisJREOR2C1NCOF2CKMs1YdvUBwlNrDAkKJ/g4dyJFRoSF6H81A9YhDjzQyCUFw0DEL8IwXNBBabM5OUZyOTFTE4yVES4Jo+oS9MXMtBiiJe+tWJ4awcAqNi0HORS/LYlxoTLszy/4zbMJSeIOJWiTxqaEC/QXF0FVpXVUZiE6ihDgnLGgHuOzwtAKQeNHikOkI7BKHf0mCH5rGWT3+n4UeB75jKQ/IxuSuQMmqc4KnIgNMAZXJq5IAlmLk2C8gkeTqcx10+mc4zW8+JO8XRfONrR4+Flysl5DLAj4WRGApYXxyIHF8eUA6RjMCoojgkijoTlLTluq3RGBuLASGQcIB2DUX4kUiQfiS0MZoZr1nZWQsK2mxWSOTW8h3wboNnJyvABeH4vgsSu191aFO9gRY12iNwzFSi766isqsEkVNUYEpRP8HBuX4eGhEt42LtvxUt4eCy0mCXHcjQH+U7oqB3mY8IpqU4Xam1ECDQlRRBWsL8AcKeksFY4BET/DTxe49gPCg0BWRRWHOA64M6IQFRy3BJZOo1XVle4boRdp44b4jv42mj99HRZ14lPQ12nAs3VTYqc0SlzVASK85zAcDCmDwFCaCKmlIOMPMUB0jqMktUT+LhLdH4s/YhPKyt3k67UmOqHpp/GYAfcdidDhN2m7KqoUlsOkqAtp0lQPsHD6ehMlUDUgVyd0DKb1iTPQX8pULqyGSaFKVDjpEANTgHRGjYa6itCU9V+IzQFrScDIzRVhSM0VQUjNFXtI0JTwDqzg3mw0S2d88mwovAQIOvDlhQ52JakHCAdg1FBxU0Q4fwBusKxdP6gAEHzBwmUFx0CIGjMNszjoKmDWC/cutJxIgtdXIeOTjOXNkzXs531XQVixUFbk4P9oCJxtrOgxbePsW2+0273oOJ1EKQKsuMQliYPM9uCBOeLcWbaBUnAUJR8k2Ix/jephBMXNQsfxF1S1PIQWNRiKC8aBiB+ESL6kiB3lqzyIOcgOMgEyouGAYg7h0wORCz7alWkwHKYUAUZa5Qs1AvlbVTrBwX70wwKKw5wHXA/qTCUcK0AulWyr51SNAiJxzkw99sLxQjHWyhYCIpvcTTXHLe1zK51ThD6bMJRCCBRbLfxPV4nQALL4jt5yKtA4UG+Y1oGxgQfIYPOCV5cXLbCMsSybTAu5CAbq9tFJ92BwSHX/mAgvld0nIfhtEdHDeCz4/kMPhO/qG6iRfWx+0kIsH0PHxcY4T3+QF1NwMay01hJktp2O2GFnHFw8uTBoyPmZbcxb37ZFZcePsp+cMeltTKc94+cF4ov6UP71vfw9UydJL+Bz5yUosJ1IDSj+HeZhUygvOgAAJV8f2Ao/veHGBMuFMC/ocFzCQWZ3JQqyECspG1mMX7bnHBCe9huW7bF+cJSDkKGkwYhcT4nEphrOCmmrLDZpW12AeKUSLtYIm22zY4hbjcj1osLmdtxo9LVKEUKLGQJVZCNQBgd7gkIEH4qRfexl30qzTPQp9KYyUkmikjJmhYaYmoE8DbhWLHd7HBWZ5Zh0JAyw4rCfPjhZZf5FC1dk5NnOKleK4ZpqoiQMUR2lAT7PFPuAJjUXKAzkU6t9FifbLtRPJFMFJV8sQC/Ry8y2X+D/C/kSF8lqmzFWdtq9TzILpVQYB1PqIJsBML4dTwGhN/FVvy2uxS40CxQKQdNc1AcIB2DUe40R4YIp4hX3I4brzcvG8ZwUGgYw6Kw4gDXAXcYw1BCM4XJldI97wAGmakMKwrHQTCOQuCEaDfZqIgpfi7LE/Gh/+14HejRchbfNo8XaPTh8Yode1zMkZWyyd2VmrnsB+414CfuPkhoLpQhQfkED6eTtFoCxRc0+L3IsdFsWI89/4d2Ify4ecr1LLIeZhUqb32x0MfNHMvR8LyH2sG+2JKg1LhBYafcT/UzQVSAoM7mqeIE0anCBNGp4gTROKAX9h5OWS60Q0LIQL2HmMlJhooIHVrAB2FnHiGl09MFCE5fAuVFwwAkSF+sFw6lyNXxbbD7dZQHQuJxDswdIVGMMFGXN8xVaEgrhqBETaC8aBiAuE04q083HXcD51A/mB9G/XCoz3msjMtWQ9mhVembHgfI0hyALCMI5UWF2CYtneiDCs1BJTvWC1vB5Z630bM8E9wn3QcJtYIMCconeDgdl8MQBA/g+kGhzh6LwooDXAfczh5D5ZN/GiLxHUZwELCKLR9Bx4xyu72h3jvEQb13igOkYzDK/XZbQEgChJHVWDkIg/kkYkY86A6l5I685GKRwTwQH3xXkNtO8Zi8VuCvOn1s04Q4KPkoDpCOwSjXcmaIsMVvBT60xE7IQC1+zOQkQ0WE2+ITdT6wCyxieS66iWfNjRrL+GZJnjK3WCbvUrzeiU9D650KND9QImd0wtT6AHN7y+f7dpJb1ntU5FA4cM5gqJvbDwrZUhaFFQe4DuhUPL+MEm3P5/O59KtwXfWVeH20LiwKK8Dym1wT3l9pL9Ki0p7SXB1Y2hNndD6BJTABhXMcMVw2eZFhReEoCPLNajfyHH+9bFYFwMCApVhROAqC3O//KSE2992odOo3ZnKSoSLCN+VYLc45dAZwCNmNMgxMxxQrCisgCHWKR/kkmOIJIRzytdqdGZNzps4cDyw5g+sGuksP4TrKdQeIj3BgKOXGRWz8zzExk5uI64tOT7U63A9Nxo3CaOXGjn0FAl0Rm1xDCtLCGfRWuzPNGYyUcmAnMuMAKQeFsnRMgIKGMUXEBqjdgaYXhAxopAiTkwwVEb6Rwmrh4YhoiQe+DPM4K+0kaxvQlYpASOfFOF9ZETrk16Y8mY/V+QIamkLrm4eO8gd4gfaw2CkdZ1Gy5s+BwGfjoZvAUM0UZV/ZhBjGyybEChA0Z5NAedEwAHHnYmJ9eQZPm1YYumFkedD4vm+em8EsL9AWM5hxSse0mE8MKvyGSvCyb6hFCvqGmlIFWR3C4ih0A/8UuoM7LXakFWY3OeXc4H+mBABQmicrxWIFWLJijOrQF6oyDOxupVhROA2CJUk0KnJUnBcrEFYvDF0L3ZzcXamKSDA5hX5b7ajXRR0H221EfZANPwicRlQsdXXgKxpA9VU261DSgxh+DX+hGIvxF4olXHkESpcgFyluNKGmo1asTrlmohhwwMYzO2PxWk3GWbPtgnZTDEFWP4HyomEA4lr9WC8caDStdgOtn4EWY5SD0EcoGoTE4xyY+xGKYoQFiXBlBalIQQUppQqyEQjjFqQEEH4FcdYttKq3jyNaYBL6CsKQoHyCh3Pn1mlImBMELMuJIgXlREoVZCMQxs2JBBA2eASC+gNlGNTgZVhReAgEi3YX9hAwvEDSAs07+9pe4Pdz5gfEQaNIigOkYzDKHRpmSD4SzDy3E3iuM23OAEWd0hzkO+F+9GMxcUrGaGlKAhyYkhkHSMdglJ+SKSKutVar7ZQeZFikwFqbUAUZiBXL/UwplnXK8KERjteYrBziu+L3UhJOOKCzA8eCduKBUF40DEDcVjvWC1tt24/CuueDK7zLQajVpkFIPM6Bua02xYgT1o9CqPMhhsDUj6G8aBiA+KlP9MJtoHazbYXLZui08Y2N5KbuA0WirCoVKagqpVRBdhLC4qk46FiEnPQw37kdpktT8O+jYrTKPIChL6nhIFZaw1lX/BqecEIbbjtON3Qc6Lt2KQfZcIoDpGMwyrXhGSI2DDEGdWGO8kBIfIQDl87j59n4H6F/uQl0XkDzbMddd8J+PUartWr9sNmHWrTXDcx6oGNVAbnSgw5gEurQMyQon+Dh5flQzaWB46FL3qf6YtP0mq7CBaG6uEj8Q2tiOMUVMLlgOtVLz8KASVGK1mtwitZrYEGsc04bAJO/Ljo4g4aEK6UTsEZObBUuT+ax0PLkHMvRgGGG8qEcBHseFAiJ4djdAEskWuBKMfkcYLsNZCUXvsUxMvFtwLl3NdyyD1R5BvpAFTM5yVAR4X6gImrh1zR7KYCWIggZMLCEyUmGigg/sFidDyxz+FsjcKyI3WHQ8Dsdy7PN0otuQRAqgzQIicc5MLdcUYzQrjX8ZSdwOBsD+yAhu8aQoPwoDy+1awUYsms0JJxuicGy6RYAg6ZbMqwoHAVBOgYHQEI4YG74rVXwYOgSCurlp1RBNgJh3GmuBBD2EpEtC5edNrTquhyEK1AGQuJxDiyoQCkjtGWNttsts2V5BrJlMZOTAIi4RLSdZm6BKRJNVsaLVFl4MJOTHCki3Kvcp8pZ9rkPz9M1QUNFlvttklHTiyepK3sqfTsAUpLt6juWXfZ6/GI0rmxYvdBqT1aApBcbrmUrapWfCQ9goOFKsaJwFAT5hishxPV/2eo4bQf8WFIOgvWfAiHxOAfm1/+MEU4fLbV9H8oHMQRNHyVQXjQMQNzpo1gvNBJLbuQ50KR7CQU1GylVkI1AGLfZSAChreV8KxAykG0rfiNAkqEiwk/m3GQsHBJwwnYMYHKSoSLC7cEugZO1+xjECpM+G14WVuEo40iYy5ZtdazAzp0gVCR5bwkjKwp5buNkyAXCbbteq49eKExCvVCGBOUTPJzbsaQh4TL5DIS+Z/SDQivqWRRWHOM6gPrWB8Q0tIqFofpMBKiH3Q8qToQaLxFqnGjV+ooW0Os+lCMbyz2r9Mh3igOkYzDKnX/NEKFtt3iXmx8EqYJsBMK4VtviXHCeC1IjchtlzU2RgpqblCrIRiBMEHACCJt2K2g4pac7FiCoaU+gvGgYgLhtTqwX9gutrhNEPWgzfBkG9QszrCgcBUFuvzAlxCne7ONqnQIEpnizYPixaBiA+CneBC39XopZXIxPuAu7bTearOxmdFiIHyYru1gN/nZnLvWaEeuEPvlwkNF4Pjrw0G9MVtgAeGar2yMDlDD/GrR/dtVtOCE7AsTHFSZn8/mrThC4NmL2MAyZ+TI7TscPNlh/SZLg1GAVOJXI8YGJZx2ru7jY8zpW12wGVqvjeOmlC1iV/WbE6OMH+W/iUdtvZB+z0MNkZQujQgcpbmckrcBfMyM/STAcE9w96YXJFeDbWJ1z2gw6uwqyrh+aHWv9QkYROI1eEKDzWhq+R/byXisGJisHy3zwMHa0DEOL/HtLFt4zergfOHSvcbLPl2LUbPflZRCa1/TpZdCnl56JCnFfKBpo9/F2q9ttb2SHWea4xUVUGhxzLcA7Ep3I6gtEp46O9wFyQpcw6FxQ7NdYOTfERXCR5YcmKb2uV85Y6yMiZsVx0jMYQMB2V4XhbIidW7bN1XcDp2sFDqdoLC7GkqXAsVZsf82brBznobCcmzr4fNZe17ayVSgw0+y1qbkcmMFVdj8PabQdK7iU0ZIdpaYbrlk8MwMgk5WLyn0pI2Z4gCAAk5Ua3xVPc4DvhEr8Mook/0QJhTPgEAjZ63kzfLNSrgQ4XOoBMmWuvZ63UBAamzI4hvY6Y3nGSyBkUsoYO/Bz9ZVhsN0ZFeqRwRgREra7Kn5Fo8QDy7aPcIGiUZjishwFP7WpolkCkZLJT+6sYA5xGWwaoKSicxRKKiagAoAEEn5DFsCtjB4HaicrsjwzXHab0R5GvNRrhouLTqfbthrOPkCF+7bod9Kns9aTzus5RNL2W2boJP1l9NSw2u0lq7GCHu7oJF25lVWz4bTbIf4WsTMvCxzUE1rIxFZj2cH3pOStK6RMzTvskliNWREi8FvkjO7vjYvA2EhUigwYsTTHWZKyJEN8PSpye0A1tg2wz1l/RKy31vfx9Mis7OUpbXeVG6YG35ll2wchXdGEgFhRBsaOqop8PamJYLpnFREoBKSUpBUwHY2yDK6zN8lpwO4FqJ2szAvdCpRHAB38svR0+hxbtGQQwFgyCMAJOAHqcyl4KAehBaZmYK1xOgoCrgQ4VuoBbQGm+qK7gbNK1gqF+aSHHXjmymragROw6cJYdFqDGfhR/QY6ce31MG/uim5iU5Yv6RjMpX++TLKMQJm3k6xDPBrG0wXFal8kA2utH6zt2v1gyw1rsrIixBp+p2t225Z3eCSM7MXFVbwe/ETm5vjx4ycXF00zbndN3FiGbX/N7FrRcg7MVwj2XXFmXARDnW5ZamcEWFhYLwoFLF/byQJxqpXK13YaQM1U3u7HetxO7efqUEOTb4Uyre2u8r1tCBxatg0ZFqixgWoJmMRwCgkMJgXABpMCsNnJt6pEj5uTiwsqq6RJyROQCc37UQIUy5XFaWISDWRILWasWlAUK4lVbJtKIGY4wIOIpecyuXYq35+1Rf1Zm+7P5jurtqCzSumKdhNOZ6hYifuXtrh/afP7l3ZJ/9Iu6V/aov6lLehf2vz+pS3oX9r99S9toH9pF/uXdkn/0i7pX9ps/7JoFONS12lbkxWuFjduQNEu7Zvaad80H7BcU5+vXGAHKW9eef2ifDEGW6BV1AId7o9EPZu+PF3p21PSXcpnZ75hzpn34sS2EECT0HsFwDCswxPYyHORHvm9h6+fKKjaPvkCRv0UQX7XCazIDy64Jxf6r/SPdha8x1aomGyZBeLrrOTeRlaHLM8gpLDdVfD9DRi3bHssLy9amqE8wj4XfFhZJd8Zs1/34CH/lRQvJB9l3mAdMW2F0sbtxNDfxgplWGyxFhebrmejsEc78hpsxwoVLrm4oOsQL+NBmevHlXDZD7PWmpFOVvIsuuysyCJpemNejiW/yUffPXxiLKeye53OBut6rwCppDpc9/NRSoVpE8KSths28NKznD/56KbCNNtYEv8kod3F0+cckslGKghxrpJyhS6Yw9+446RLTphaRPfNd1CepiFJVR6u6ujIHrR/NP02T+njo3z2FhR4w6nfiyBPsQ7vSvUaXLeu100TMdW5oRmrV83WaXSVbOBaSygRB4skbuevJnK0e65jBWYUuK2WE6C6ig7mhyo5Qksq+cnJyu368dc0ex5Kfddqu9c4Nln+gCy92fC7Gycwg2XofcOsj4GDj2xqWJ7tInORLA9J9F0rCPFNk+hf9Im/53iNZIwEQ0GvnVgdEBhkdbjcoPULOTeWvWp5DYccCb4rp2s0nG5kNpaTOoatk9Xpth2b9FhMN1renOmYxRlIkJ4QF6JIDYGK9AyrbZm6Ea2bfrTsBDsoGV6djlern0mkzcBxYjPY9IOOFSWLSMJlq+vEVYPsTsdr3NPbJGNfaUvUq9e20tLIQaabERG7vJMW4araq9fSgk+J0eRRzwutpsM4yVaSxDnkhA2r65hry27khF2rkexHyiYicO8kaQ5zYosH85o9RPbV7CVgnL+2g3PcvSb5XhJ3+UzbaVq9dmQyC4rT/iDpWaFOQGitEtPOR/AqKhBpLDvxCh9kHlEtGwURVBVNZx2t7wr354hu4DecMIx75Xn3fi9C3dvACf32qmMG/lrefUY4wWouFZLciR/zSlx+4zVtyXgkVTrrUWA1IuYwt705pmF1o16AgxWem+g6HWqRF9rrYOLetxnhfI2cuPQmvXe0iCtekIRTwES5h+rQ3XLCxUWc1VDpQUxfpScBx2i/ccYFi4skB5KUHBEgeAHakACwbHs/pCaL3ULn9DBf65zuWe1RSI/yy++hT+FhOpYpEp7ZC51sgAkBpMyEqSVBaeV4NjbHORHKibhZiG9WQHYscGy0Xt1FK8QCB7srhZBPe1iIvqt9jFW1/QBN4zD+7IOQpAUZ5CghOQrKEVaO7/zFSrTrCO0BwMcLMCPgIlsgD6BbJlHL4JlWz3Z9s+t2HbR9ChkUB5026He60VgJ1UI7l/lIsnvsoIDB7SFaTNhxRsqwUT6AKkOEZli5BJpwQBlFZspqfJCnmeA7iQt8txcJgths90I8m8En0BiE5M9kZWc6O4AbXtxpDaNg56nQ90xkrtHl137S2yBiXGucML1LLTx+yvVOWYuL+MnsebbTdD3U/VhcvLYgm6yM8HEUiMnKJB9A70a2MnJR6Cf4ILoxfNVqO160j4GiHioJ6av2skofRR7fme10g+15HYr9ICtMf+zMy4n/e/LidOrhAq5q9IJdeZXne9gQFt6CqtyKA4hDtD8pL2ZTb29ebYVx9CcruwEdSpPJyjig8QPbQXbJX0Jd6MlKIfxWiC7mApLDCs1m27ci+I1Lvt+GHVlBYG1MVg4wqjjvovzzBIfqee7pnkPO+Kjs50AkH3kvYlN0lENlhXGMQ1BJP8JHSA4IAJJgbP0hmUJVxkSQj1UGss8THEqQfBlEko/nhRti52REOcSB0MrzFWeDF1hRFmRUlgW7OYSVyxxKk2XOYT6SrwQjfJRkE1v/UBXPEmwc1LFRHQaZLKIjoJ6KzEEGWFmzghZVTOLnfFhSjMn+fTBDIjMCK7OQspmGtjPk/d8DEcT3MUglSqkYoRKCLZ7Nnteg0oE85ktWAtFPYyDBxGMviEBtUaIjFn4Y1GUpOATqU5PB5jS2uHQMyXM+p1OMeeQwgtKQMiSaQ7AyaeImYLWolqcQlaXDXIJUPvY1SEYlCHnMF60EEmRogkCVONGxMRkBGSoirCe43StJ75QhoRiGld1euIzHNZwXMKZ5BGay8rcLBqxc1c4UvJyiCZJTnHdnnYCjMdDzrABPLAROSA5/uDYvykpfEV51Qzca5qrZfkBR76w7jV7k4NFXUt1IZ7PtRk5gtRcXr2Wes2zLYaxZyynp1yR90QgvicUlClf9cxK5j3qsSZMVOWHEpk5OkjXiBRSnzRBPy7bxBTUd5KkUCoq5VRRmuQ85wKEaFQAkYIcEBB22q2Mu7lF1rSBip1cyfcn0CgtOsv5mxYEVZMmfB1lrktfSURhjmVO+65meT6YEHLSPzrH3MMjiYq/bdYKGFVKDlUQVuVHbIartORX6t7sDEHqtvC9tfy15wd6cqmF13QhP1U9WBlOdFeGg5kodJadjnIw9wy6e0GXKU0GWGRsAx28b4etJLiTGJmy7DSf3upwoMzZFmDE2RTVrbIp6yNiE8crDOJGuZZ6ptGcxHJB9sI41RDklmAlkjyqbKnkZlQlFnM2Eop4E6SAfoIOV1Jig50VuB82gWOh7hUlV8HAwz8QeJIYqcKLlwF/zTGcdfWghcSoKJyvHBA6KsqQYBZYbOjbreU40Walw4bwkmQjoBj6asknSa19eTKfS1kTpWCtm6PeChpO8kHysol+Yl4wxZPZxjCoqNRDpoK9LAZV1phW0eoin5nVyTqxG4Gf+HgWhtt9yG1bb9AOmyB0EYSykK8khAUZ7NwpybjPzC06Yph9kyF4QsYJWmJninM7bmKzshFRZ/U7EaLY4edO+os610RGoTdcJRnJK9GWmEVHADhDYRUvJxGE8qRgr4hFv1tyxgqy5y4Nsc5fXQs1dzEDN3U1iJCemyzRXtT9163eLdjExeoWSvLh4bUGWGT0AZ4weoGeNHgDQaZJ093K1BQWKlWQZUECZhregZbt7BTUdmKQ+tZ111o7kBDtpLv605V7j7GDF+J/JSk7qhuaaH9i7ClLXi5yWE1wUK1acDcSldobNMYE2M8BCL3CiHe6HJAk41Q9KJ2aSIXG88hVmgqem/UihJlM06MfM+LAQjt9eUEUCMArq6LcnZTyzLejd6UM2CUwD7CiW1tBeb4v1ZEWph1Y7trdTMiuKAnepFzlJCgB9AbKvOnRXncRg4okUZJHj8XIz8DO7nVeiQcDmRIfsIRp9pTBt+XPdrpyO7XbllHScU/d4doMzfswpafdJC9p025HDvOXavCjryxZhpi9bVLN92aIe6kjGFFNDC7KsUAA4Y1MBPWtTAYAOVlKQkmUUeCoiKe7o+7/r4Zn4XJwrAiJ0Wx7Kj7Vli+p3QCSUPmhdATIVdJYVZNngGcBJCJPeb8PqhmaEx8b4ZYycHDCDj2g7j5a3nLQTgJ6R2U4ndSZTRbvNhpIRZF3TPIjzbz9HyfYQ8lqoNcQMU5xykqw1LKBMa1jQssa3oIYMOF5PW4zPQZ6aLSsTPIx+VVIzltqWtwKEN2lwl9DHYLzoxYmcIP2Su+QWZ2cKsqz+AThT/wB9LspFABriksm/rEfJPGdlKYex9jCnpF9znnu6aoZ+gE6KaXedYNz1omRdIVpHiJaGmWYYNiyveWLVd+3Dh08eBRkrxJWmeaLte60R2+8ttdFMUAnsetHREeyiXzj1+aAYxpxz8OQZKbbZ7bTMCF+bTfa3n5sJGoHfPW8ZXxizbNVmZs1lZ/3sZcuz22jcZrvWWa2ea5NPj90t5LftNNpWgBd/XEEk6Dxkdv4sk5fMn2XgyaEW/uiLFieQIyHZ5/PwY2CtxQORWfzcCVumZ0XuamxI0Sqm2CWkmqwcTHV4eRuLJ6LJSi2V4c2bTogaAxZmFZOVkVTjBIEfUCR+nqxsbpFvUku9JlmUOIgFJLnRMignIKtZSUpYQXAiS1OSjjjmOTVaItSg1DtTNe4QJOLNrVavaa6sLi7GP4bzghM9D9kfxx4J8aJZvr5dondL9A1Yn2iXLaQfLOqX/SA6ubcgxxUJ/efkjoLO9SLAJ5IyuwpyUntO7iwo0AeKk1fET7myToRHSaoJyjqbW9uwu2wBOVpoSfII39FttU13dpoVNGent6eCeHEtWkC7NRV6yal451CildXd+Am9AS9nd4L0dIwzW61O21x3nXbvEP655iyhI+Ni3ztO0EKr0FzPxmtlLK/lHKe5cBl713aXUFpB8no/eHycXLJ06SjXDdrG1Q2R1Uvhw0IYtzYJekyEhr0OXtDZJx12TNQ89E83fG81pfmJiGi85jUK3D4995sRPhKlPxqZLTqak2V0XwnN5okwBOjcPc8POildEdPdzN+qkOyExN9Or526OCJ04XQdK4vglIg93bO8yL3GMU/P95d0Xcvuz2cUXLRcftVppA74tYZy4NqMm/P7dJPws33y8fi5rzxInDWtMOovD9xOreG3+0vSVrvXXxFr5Qv5tJC20GSg7bQjy/SoAs+xaMQRtZMBZULg2L2G019eUE77ym+KX2qv9JesjV4HGbS+krXR3ejTU99brdn9GbGYtdf69rph9Vlk4jFEX60FmrVB/fwErvUD42avv7BYQYs2vWLWtun6t51mE6O4kxZmlZDJv461kmy3w02z2Qr8HtryFQUbe2kwV7D30Dq2/B7gqNB8go9OikXLbcPNmFp1nbX49YNE4DTQ3ZRmdLpmTiH7eHleXo3lOxn56XkinsqJZ83LIXqGJ64icbUgBv2ehj2Zhj2Zhj2pw57UeGLQkzhNpti08lab3WlA3llP5LsYuXt62lwP8WuLCq+NXezOKermeuxksKAh8ryLWuoi/5KayfGqZsLyKlfewfItjHypWZ2N081q4816uKagbeNnY3HcG9xKHrBd8Lu4V3wuFuHxIx71Zo9IS+pJtIz6w120FovsB8Id8m15neeskcpKHYuMjpgl9SEim0wQtZUR4H9IfMI1FzVeeKfLJiLpLcWqpPvmrEfnMJJY77Z7aN8DGlLEEtStj098PiuVVG3iGqUPivCZ8VPPs8+Lf3YdZFIi95zs2VmPzkifYido7wNJg7TT01jueSvEGdqJ0w38+G1+l+xaOjt+wolL/PFQC0xe7aUW49z4mXyDC0ladHpt4t4NsXXZkjwk77dJcMhMBRl3O9G5sSywwzU3XN6cPbqtju/Gbsg2Nbxbo+fa45QMbdDr4b1uDd+zUckhWU6yGo+xUGmJAsuNwnNSYRbBpt91PJJ6TbfdJqGOY4azgMTO7nXjH+4q8buBjGy3XkNbDdx6bUdBiP4lZQmPGqqkHV3eF4tIuJt+sGYFNh4oNOs1UmfJ9rJERZZNkIRaaqPRqHtNXIhQzUpeNUwk8danpPXa8BrLgY++zk2A+mwQaiF2BIICp5Um2qQIIDuszYbf86KxcnCQg+yC5Ojlo5CCKQegU1S0D0KKOLxhr9v10QclvwtGL4+hQ93B1IxBcgSJ3w3HSyAUpwMlDNkAfLiEsp2wEbj442wZutRrNp0AVwtRJJxVVAE8Z00UQAKh9AVLHynH2Frt5urBJKcCmabU0X5AZINR/TjeD0yOJEX4sf5wt+XhtSxldHrWadMJwPSL4az6iVKh43QyUORdNqUEljyKQpOxYJWIGZSl8W/QJMQYOQYDBKhdmWwxI7uKUYQcNB+WTGINA1C8mxXnEKQnU2MNv+s64SCgR7E4xMgDp4WuKN9Ac7folxMkqnEOh6eTY/FxDgOKJyt3y8tJ7z4/85gwZbPsDLiF8btoSHClA3JzmE/hzDzI19OFej+Loa2wVFMzBmhzDQ2AtHLIHhhBcd1ZVOG9vkVx0cQfLIeQgT/AxeKzZrACiEa+ERgVIig240KCNADHhAw6W4U2QJNCmmosxCDl40VcMNuRX0Ls4gHTRYXA01jlCRwl0obvNd3Wf6W+AcWBNvho+4UfRkDZglqyw+VY0o4dLUezVuxIP3Dchl0hZgUZAGAloaQth+mVxJ6GgZpRaDmHuAweYPCzhGlWAdMRY7i6Q60qDbX68IiywkBtSoxwabrHBD/a2I6z/S1isjZwArMtBwoU6xXp01HWfDegDpyGH9g7AY3nrA0CYvSefYzcdlZpS7SzoMTDiAMFcZqafofYvW4UsD434oENOrkpcJrDoDKbGRgC9V5M5DrxidpaQnOMSeflaIFBl5k0VsDaP9UPTNeCSomDrBQfLiGpslxMFXZwth3SjxSEZPSFjijGWTwmAsgHwmJ60ggZxhWzhBnljRbVpLVtoOlZtCZlP0g0HQsd+RLuKGhR2IsBK3YeDpQyxcEhRdFdh2Ik8j2HYmIWugXHRQg+BSfO+hAXq0MinKqMQo4qpsVyH3NQJS0WY16BL1ZniiymSqEaFHMJMvlcjzJjXizvuTFUMf3pmHejXNUvFrFi28ANFvrCQ4JVLN206WdfktT8kOnMD4NMZh128fRsP5RkGjpaLLlbFscb1QFy5mK/9JAYJNOC+NMLmUPdlAjm0I/FxUa3h4Z0yNalN/aROb8TS+imODyFTjp8hLrZDXaXm7Hr+8Wz5uU36sWpuxv74pkb+eKZ/+mLp2/ki6f/5y++cXk8/T/N49qNjHHtfxrj6o2McfV/GGP0JevGvDhzdyNfjL6I3ZgXZ+5yL64CHtANJzbgi4tUHwAKKuCCms4gITFaTtRYs7eS1tt20RVIwQraR7EVHfyEFnPiDiX6Ulw5t+V0OtZ0co7RttaS10yOZIxXw56HZY1lC9l9KwzJs9VIjn/a3gyzD25o3Rhqgc5KjnV0O87O+HfgBGjZcXLG3fZYTI77irUTsZA6ZTJwwq7vhY7pWy5KVCva0vQDx0JnzCVLlDcnErT7AvUsjGYnMpvdUbx4L1kC6/U6pH+GhPG6vkFC4COs8AL+ZL1ffLgjOfKKbAdxPc8JBhxvFfUBDPSv753teGhFqhn5XXNlt9NZa3V7t/Gu9oOVS3zPudhHO8gixx5MNFd58YGA9qVopedQIr89Ojk0jC7B/ZrU2XBOfSE5XS3Vpy+80upeiMZSqWZvoiE+XuGHUarbRXQX437yHfDCgyt9u9d2ttIK4pARXYQL3l6nQ3pwjkcOH8VdorbbcaNwX0FHFpjgewnPtTe8i1HJWz11ynXds9NH95R7FvVwXvbbPeWeOnUu80y7Y1n31Cl3B/3snsL/c90teal7Xk7CPrundrHP2f92gIrtkHQbINxalG0piApQ092cF+UC7J7LPrPqZk7dPId5pFOUIZtNxqNms8mwTfrBprKQzs4m9ds+M/t9RvozfeMplykXp+hycYrK61Mkj85hns+mnyhn7pnZ7/SdmVtcaugnyieXDoDrntqW/XZJwaISOpZtYZ/pBCUS1oFLv9vNOcfRZPR02NxTm6kH/LJzGQHj1D21nX5KqsZ5OeEe9jkFT7nuLp4q5wcbCvfUDuaROKIKdCLNC9wtOUEzF1j3VI5wT7nDOQlO4WZa1Zpb83r31ERBVHDmNvdBUPK/vQLlHr5uN1e1i6fZCSsGQXHT3QHKQU+a7nZIvA0QFtMQCEAT/6+INvN5BryjCcmaxXBz3tFsbs6LcgUnX/ia+Qg0k7xni3Lusck+2kx1Y9/ZzD83WcfNJl2xmfc02XLfzDltNpvnMI+0R8yDTZkyOgVIZM+hBbS7ZpN6ve3SxtWlDDotblK+Id/Ppp/oh2bmvJna5syjpnvq7Ow35U/TdTOnzcyBTTmw6VjacXWmyKxdsCkuzvhhfCw3fbNJckB5FDhWJ9yJ9WThATm8G53SHO7Ii9FsYxEmJ0WPkx0kcO803l1yNs0M2O1G2w+d7baTLrbCF9OjZYNFYdWc2pYTommGgmzWvLwgmwFlVUBW9G8acDsNuJ0G3NYBtzVQVnRbLSYCXiGZF+LlkTtyQrI2EpJ67Z0FKV4VmfcXL4kssng9ZNFjtBiy6EPNBIRVWNjZazt47IFvYsBnWJPhIF4Wl23AQpudTh6sbLWdhovPVMHrllecDRSqWBQ45OMk+uRzXirtbqDyvi19xosU8MnBmWzFWTUDx7OdIHsBOmWki05r2IpPdW+RwUDkoPWAIw0yDEnPg45PL8YbhdFo6wAXCNE8p28ubUROeIxLdQN/KTTJZ9hkXNsS0sDVPhlf8vmWBbfFa6CjwHWS83Z3JbL0S1BILpIZiRVh12n02mT3YbrmFCX8QQAIN7xo2QzQTRTJifeHAAzPsZIdh4uL+L6RyUqljEvvcjtZTor04zw1ma3Gi2cHOcyVkLzTbZsemm4wQ3wkS7yvvQybrBzpzzc7sJrRrfpj+6FuIYY6vl0ag45vT1Ym+/AHh/2SPsDy9/XhyZLTcj2wIOVAcgPJ5SWk1TVXypMCUZOVw335hZPjln2hfUD9vRMnSklRi1GSLCXextc89ROV5J6ocqi/d+KoHOOhOERpTYhv5eBGnKXFdYxl+6H6fC2OEDfuhO1E3TQ23EpAoeIqR4GlSD9vE1c5CiRl63wx6VittlOnzu0ryeyEj5OnT99bie8luZTw/RSOhO2H6vO1OGmP9seS1C1JLRtvh+q3aiR0P7FP2H6oPl+LY1/nsHyrPFkZAzTZig58hu89AQRaJpdh5f0sCtwFeI+jMwoorMAxyYcDd6nt7IYInLcTiQZd+IHm+9GH4G68ODi5HAOEctePhcM0FH+pib9Co76dSI++s4R7AH18DcXRnCq+xMRCn7PJpV9efGcZOoexHD6QQwLHCn0PRWypZ+PhqB80nG05Cl+Ck5O1nCiPoeUGeRkaEWzPy9q+5+QiTUwUOrgxCpM8C5yOH5GyhvuqXrQv1STBjj8g4X0cPGWaE/sLRBxrvKav6HmsRU65SpQ2xTfHytQwcp2jNJvnKRvRemoCICU3PjiFuVp8+dQQV4uLSjJaiT/XNZadxkrXd8lJROio3hof4GkOCJygJSamje7LTALWdVrxRXlkLgUfA2e1KgJ1/OEuLizjIhLvAvdLGHK736iIwbfjDAsIdP2fKEqB0zwoUOMPkuS0R9Fb0EfaMYGe7IkRpq1l2/sKauqumsMC5YkTk8kRJshe7xegRy6o5bXU7WkczZ0pBTo+wCscK5QB/bUsMbg357EVOJ6VnMwH6+xep8umJKVEzQMK3CCtJipyAk9RjvzbVxTj1gin3c0SJdmGSrdkuIXPko0DTHP1Aqe7GA1VDoZyCuYxSxhqcIgMBpnGmazsgtVZL6M4hE0lOcTq5hGre1VeAJYSr1V2eDsL7mZ8JVdlkeuEBwENuj9xFyDHRwdADtA8G+QAZ15SNPCsTpJPkW/i+9eS1pYs2yTzTFtiWdtvmR3LRcfnUxI8YegES37oRmhXq4/Mwl4KSI43TBYhJz3GbMlEmurUKgr2/Kb+3LAnWN0AN+lBSZW+3KBzno70RZK1IP2FJJOgkBzuyw0+KopGR9I5VLL+JBe/Fu6LBmZK4VUhru+dPDnS8L0wOnh0hIekADMzXHhEQaoco4NE/cYju1xMJytbGQLHbCcjSg9C3cuKsUX3fBOfgz7P6BLrMpIlQLwM5wTqIh/FcvL6QdDh6AW7GLmb3S1SUKSXM+UVXg+fqhwfngu4JMBkZWdRgW6h3ZsXx5dCo7snd+d1KOUdy8tHyE2vNNnGyvHs8nZGhk+izWeIE1ihw3JOpxtt5KNDPezhKSYrrEd40JUPGcrpvMwKUSljA4ajdVtKBNrmuJiV2+YYTPoa8NT2QViblw3SImraOrGlTTe5NnczJcH96CTt0CsDv518iUA2fTelQocM4EvhndNm0EmGlfguWHTkKmp4k/uqkxVz4wyEPiQk3zeytXGjRYZUs5Q4lCfMxrKPFtPnuKvyHJg78QF85bkTg8cYX+OIhcm+BtPx0NVCZrTseiuu19rHofF9BHtgJcqyIViFR0JWN9wLq3H2HYF06BOWQ86xTAYr+ATS/lgYs90AHU9PLv5Fvo2WYochIi2+jJSJYpgcn9p0PTdc3g3rHMeeYTTxRZ895otLQZWZTcDViuvZk5VRAEhueyFEFSACpwm/NnCak5V7AQq0ncUJoo3/SkmdA15AGgo4VEkjAkU2cUciOwYQcROTIHUAcbxeB3410kxWhrluiJ/jgB4dGeIEEXoxHuLcXMz0vLiiOmgsEqG7k0DhcbE38TRMPG02WTkqxvG8ADkZNZyslPht4nig46k7Lhq2lPid4CTcR/qC0UIRv3m4hE3vI3eaZUGO346sOZodKPMZXU1Bqk9YK0FjW4SuwcWf+XttZ6rECVmnEl+egRyUpSCZJo2TG7IguOMJl1ysmqwcAlTUhEiakAdFXDxb2bHSeSUuRvZ8llFL6DwkyLilVNNy25MigCQmySzh+wiILFs5RfIGKqs5EE084KalUs7GBkiYE4TE3TbImOQnl6CygB3DZSHu5UIJHrsidgwyzJa3Yfqc5oLoOO5wVea4wzrQoKfXDqOJ+8nKfohAgcUzxXentXHvoXiN3I1spXYXPcfTnrl0TDTJOp+2FbLdkgQoyvZAmNXtOp7NFEE0VdVxPRcdKdCpo6mWLq4iqPNshVG1wMYAOskQd3Rxt9hyPScgo+O9PBcdqzvC0yWvO5QH4o0uee5onqPmji100pdNOti4Kz3Fhbsb0TLeKLKBeq/JFpuwEMzMgRN0ehFrLhmA1LXs3cnl6mjd1kL/rpINMWhN1oqzUb8BLtsWWSXGJmV29B3ab+SFcZe307HGedzpNcer44PbgzEe00G76MOuFaxMCJFW2+10nID7LlQCwyiw2mad/660lI6IkEa3M3OQB7TbHfNUFx0h1/G9jf1czPVadW5g281OLf6uOCRkZoZ56hW345or9RJ9jZsWKzVz2Q/ca3yPG8o4juZ6p819TasbmX4Ycv1ouS0LC1frB7gMqaFtp2U1NrjpQahJnjop7+iIvtW6WeO+zXacbug4K5jiJk/DX3YCp9bxHaAk5KwlljE+dcIWMEQfKSC5kfd4DjBtt9nMdhSip/AuEPNfaVFu/V/0+WSu9cTeOXirmBOE6ELNthsNiwjLtqe5ejYDGNU9uZr/SiJZee/jT4z/vYY9X5DS9bFZOSki+NQBaoNnmE9b1APw7OR4Fy+6Y07/Xwk602PAa93N5O62vQUVuqi4h85zdnYDurC3FEZB0UO0xMZBXRDIEemcDNIaalXAHkDurONFB4zRiW9diidyUA1NAo+XWuNNj9c4yS132xkdGj34nnNnWhhfYAem8JIV9ZfCMZiYP2vZNxt+gGbHswWNtDAZH1pk46jZ9gMLL3fO6LzmHjwFGHLL7rNsxODORtvtmsn667jxM9f3YjH5pOXhSSwfteH4C9n5lA7NoqZrQ9rWqmX2lvEBfmgu1cZ7kMMah0cjnMBbbZv2cpBzMgw4wYvdl4lV3wvoSfsQre8BdPg6iXptP0cVX4nM0br1Gk/VrNeGOCorwN8pROpmvXYGVqOg35786lgtx+zN5/I2VZXlLQPuorxs1mvxIkNc63MK20kvsBnFuuWkRUVO1qyg00OFhJQO4pqczLPh96LeajsdYu6mdVZo1VLNMKVZW3bDLrrJzWtQKx8y/aq/jruMQZSq6ZeGkdOtUy8dp3V+N7A8H0UJ78VA8/ZR0OvshZjY/R5a57babjdVjdAqxwsdz0dlvAqGC/erqXBN5HVRhL7gr+Boh46JjygYF0GBE9Y8JxIy8cumRAyaz/LS65RCE+16OAQ5aDn4+5LtkF8opQ/3wXUDB52i3A8aB7ciRGtr1mqShdU+SDT9hY+Jxkla78eF1QstckQzPqFZHHTiBigTLAqUJwxY3OJSo4rLcUrX9RsrTkRnYdTsmG1rA63iIydYTAhxoGpQkGN5DrqLDp+VIGZIJhwTMvigazz67PqhU+UFLabjoI2CEJ2OdGJ1XWwSUt0+WmcF1opDeb2fUdp22/Eb2TTYGKX10ArGAH3/r5lUVoxCiN/xXLBuZ2NlshkLLCn0aDkFjtKAv4QO63Ci1Zlk9J+K8IUO54thl8wA49bXtXtW+4iYd+yWk7LDQpa1ztlwHcyNeKi+CmZjx+34aTqbnc4eni7/yo6fS1u6pcE9D7D64UU402BQ8FQA9T7GWbNDqw7kVBZVTJGAVMyJMgpVk/0CKBcppAVDh+YQqNDtzalWajNgxiT9LbCaLPe8jZ5Fa+lq0gosD226DbuOg3rOMVItItP4m4yfxtvyNlDXzgpDp7PU3hgvdcEmQqvdmYZLEpl3WAVjSnQ9oRK2yURpgUnkrFu+50ybM6BL249C2soM53R1Dy2VtmB9PPdBux+B9TWwfiQAlR50yNFKfz+gDc8eRttabXdS1Y5MlWTiqhttL0o7nc1EiE4iJv3Fs1NBw+puix+Szaaol0v6u2QdOvrleI1Yi2RbsYwsqo5/XYVWF5GlUofptUeB03LWc0uPUMeYTN04p3vuqtVGi4PJIUknMm8Qedsb5Sv2KVkIxnp48Y3xMOfHOUyfZFvD8hpo9OWji7QbeNi7NZZZDbKBI1oPz8EzC2tutIwed+CnaNlB61/Q0gIzssKV3VgauyVKdO5gI1rfG2vISkJWt71htfFaUzLDRe4/uUOjthZnWNj28zMrqa5smMKAg6Q4RVYL3VeYLUnenHyD6zqRi6K/JS53rofPSXa96BwiiT9c7yJPNmmK0Slb/qqJ7noZZBTxkWRWuLIzluMNOLX4xg0/2MqKUX7siE8LSKbpSQgn0BIxkgQ4o9GFT434skjTXAvwCHs8g9IluhecMM3OUpYEF2QMXW7W8ClfEXU9ZehYQfIGfFwinvzCrr22v9yxPC9ekm4tuWgqtVozp1AnLrLcdrzCLziRocTfEN2ChYs4aSOsdg6ZxW/AjSkwll1xNkx0ensQ5K4RrfbrDF+TO91r9/8ivBL06MhMtYZedH6Zs9z9qGKeiUi7P55dF3q0lI/DX++1Tx7AML7mk9zwSW6YzXm5j0PhJatHWWVa78gNybnI9wu3bwjs3hC40QcMJSgfZm6fnSiB8VW0k2Iou5d2TAyixcslLySrlg+IofiAkXExhXPbQEfQzk7vXrJc1Int+E7dZNqOw1Yv8pN9HeRjq0csDyqA8QoUot9Ho3gaO3DMVStwLS8K99LK2Eons9kTtK7IkadJHmR5VnvjGiddHreHUeIleIlqBnRHjm3A5y82sq9M8dGK4WRlug9X8aR85ugmfTiyglYPXxJFVhykbuduiNvQQf2lCN0sDScLxx0+iSJ9ZbU/p2Hm4qjARXz7VM9rxJl3TADTj+TT+okbQqfz//FC45veGMe4mSO3hNdvhPt+3km9As8ytNtOHN3JCvjOdLMeuvc+L5usLJS4SSpgst42Xn9rT1bm+3SZ7RYMG37X4ZRpoUO8xdZrOJOV8yG38ZcqKoKxhJMkKR8vlsInjVtt1D3qdh0bF8nkzCXcpUHGCR136lhhlOvpDFvdrumso/2PeMR4LfM8WdlmNSP8MQ1/4gh7zaa7vt2kzsCM2uRD8iAjxCfBYPk+QI47xOjWQsiRs+5GewB5I7DCZcdmnTidbkAuZt5tFg7mDJww8gNnsKjB0R+l5UEP1RsTGzw3eSfjJ1mj2bHc9pK/vtU016ywEy+lwFuRtsQiMgCI0LXjphlGtuuT87XOTp7QsDJ9QK9JOXz21aBpduMoh067mXYgDdPsdKzuLpONjo1uIERe1k2zsb5uLbmrVZTxqx03Hl6Re1XwFzHS2TWXHDRwsMPoBrixlny0uS6MTvbhZtkK0fWTnSW31fN7odntLbXdBj7ovcY6D/sIZf9O0kBeUO5EEMbDrGu8YTe9oIZ8WkRXLKChyXEWbfY820INi9UG8fNZvDTqffJpvBdLeEGkJ0ucpnHIpQ6+CMdBbT4+bB4PnJvx+HcSRnH9Z8B9GDRbbX/JapPFkKaNNpUszM3McpXztekqVzk3P7PAV07X5vnKeo3/ztn5BZFyaoavnJ3nB2h2emFaoKzXBcqaQDk1J/B2aoqffDML9RpfOV+bEyinBMrqLD9A0/O1Kb5yboGffPWFqam9XOUcP8fqs3MCX6tVfkxqdUHJrC5U5/ZzlXPVeX6WVWdna3yns9PzM3ztdG16SqCdmhf4XF9YELitzwvKZ7U+Py9wOjU9zdfWZmYFEapN16sibU3otiZ0WxWFanpK5La+UBdp5xeEWlGY6/PC984KfZ4Vxag+IyiRtfq00OdpYXyrQrdVUYxqwrSqCdOqNi8osLXarKBM1mrTwlDVhKESlrqasNTVpoShmhLlYG1KFN+qqA7WqnOzIq2wXFWFNbQ6IyobVWG5qtZFZbJaF5irWrUmjG9VGOYpUZinFkQ+Ty2I8mhqXqidE6XG1KwoNaZmhWGeEfo8LUqNqbrQbV3otiYMlajuVxcWBPGtLohsbHVB0JeqVhcEQa7OCT2emxIUump9VlCNqrUZQeZXp+qCYjU1L9ZWBVV/anZa5HZ6ZmaIoz2+gDrYC8Nc9QLqBy7s4ev5TufNmfn5eb5TgWqWr5rmv7COwjrHd1rnq2q7uSquo/lZblDmZ8yFuYW5EYG+Ojs9N833e4bvto4K6bTALT+e8zW+qsrrPh+fn5oR6PhJx8/gOX6qzvEzcG6Gm+BzdZTgVb5TfprMVblJPTeFs2mK73aKG/k5blhnUZ93jl+OZ1GdnOen0Cy/zs3Oo3HklEhfq8/N8L2e5zudQ6HiZ+ksP99m+dV5VhAWfgmf5efmLL+Ez1a5mcWvyTPI9k6X6Kv8zJzBmcmPyswCt/TNzKOhU52fQjP83JjhF7+ZWbNerfFza2aWHyJstgQ5PcOvoTPT6LUCv6dRbAVFZWaa77aO3QpSmV9gZmp8b6vYW371n+EbnBm+ZeCn0TQqLHP86j29gKrvFDfA0wsowDP8NJzml7ZpXNpm+Gk4zbcN08g2zM3z/Z7DfvOr5jS/qZyexW65kzvHpwVlZppf3qZn8MSEINAzZrU2O8XP/Wl+Gz2NC/O0IGB8izGNmrI5gdM6/7U1VD8X+E3HdI3/2ip6Ld/YTFf5TqfMuflZoX5mvi4o1lPINAiihZthQXcKAbUZUbz5TWIdG3h+4LG+KtDjOsuvNnV+lavP43jxO1f1OX6VqfOToz6L/a3z/Z3ltxx1fsmr8wt8fRq/km8P64IUqvMTt2bOzkwJXosLvKCvVOdb93oVu+U3ZnVBbPjWnR+ZGiopswvcXKkt8LvgtQW+HaoJvJwX6eYFujmBjt8bqqGGQNCJrM2h/uks3++5+ihfVzOr1fmqINRzNYFOkLiCHn6N35GqzSKzxh891FDLtVAV5ICoMMwK4inoNdcEmYMGpbOCjBU00DV+p6U2jb4j8TtntWlkQWcFyT/Nr781fjtZQ+3krKAs1acFOkGOC2owaiNnBUlRRUkhdF9fmOKblRq/MFUXcBPHt1ZVfvtanUfB4lvC6jz2m29mETA1L+gbVvndqOocdssvWlV+DaviEisI+Az+psWvDVV+21qt82tCtc4vVlVBsarW+W1uVdCcVPl9n2oNf3oTxKPGb8urglTn18fqFN8sVQVTQVXBVFB1kKPZiuSW2e2hNZJuEPWs9hgRuV4jcPASvXQ1Ejo8Cp9rNUgQtPI3U3aj4DwiT1cqbDPNRnyzQA8dimO2/QYla/trRLYzkeEbpZfQbb5oPfzo1be47VXkkuDLyIURrGCyUskTV7vt9iWB373CCqNL18nCndujw/wwSW4XLiF3XXHFleYdb21eduVtr1hcpB7ORb8vvxORXX4nSZIlRVIlTdIlQxqQNklnSGdKm6SzpE3S2dIm6RzpXOk8abO0RdoqbZK2SdulHdJOaVDaJe2W9kh7pX3SfmlI2iQNSyPSJmlUGpPGpU3ShHRAOigdkialinRYOiIdlY5Jx6XzpSmpKtWkujQtzUiz0py0SZqXFqRF6SbSCWmTdIG0STop3VS6mXShdJG0SbpYukS6VLq5tAn/3UK6pXSZtEm6lXS5dIV0pXRr6TbSbaXbSZuk20t3kO4oXSXdSbpaurN0F+mumL+btEm6u3QP6Z6SiZ/vJVmxT0v4vw1pk2RLjrRJakotaRnLXOmUtCJtktpSR/IkX+pKp6VNUiCFUoT1PWlVWpM2SevShrRJuka6t3Qf6b7SJula6X6x3/fH/32A9EDpQdIm6cH46SHSQ6WHSQ+XHiE9UnoUljxaeoz0WOlx0uOlJ0hPlJ4kPVl6ivRUrHka/u/TpWdIz5SeJT1beo703Njn50nPl14gvVDaJL1IenEse4n0Uull0sulV8TPr5ReJb1aeo30Wul10uulN8TSN0pvkt4svUV6q/Q26e1Y8g7pndK7pHdL75HeK71Pen/MbZIOSR+QPih9SPqw9BHpulS6Sfqo9DHp49InpE9Kn8LPn5Y+I31W+pz0eekL0hex5EvSl6WvSF+VviZ9XfqG9E3pW9K3pe9I35W+F/vwfekH0g+lH0k/ln4i/VT6mfRzynfy9wvpl9KvpF9Lv5F+K/1O+r30B+mPOeJP0p+lv0h/lf4m/V36h/RP6V/Svxn9f6TrJUmWZUVWZU3WZUO+/nqiGZA3yWfIZ8pnyWfL58jnyufJiZvN8hZ5q7xN3i7vkHfKQ9KgvEveJe+O9XvkvfI+eb88JJ+ShuUROR9m8jcqj8nj8oR8ALs9JR2UD8mTckU+LB+Rj+bcHJOPy+fLU3JVrsl1eVqekWflOXleXpAX5ZvIJ+QL5JPyTeWbyRfK10kXyRfLl4DvvFS+uXwL+ZbyZfL9pFvJl8tXyFfKt5ZvI99Wvp18e/lC+Q7yHTlhvUq+k3y1fGf5LvJd5bvJd5fvId9TNuV7yZa8JDdkW3bkk3JTbsnLsiufklfkttyRPRwaX75E7nJ83SSdlgM5lCO5J/fkVXlNXpc35Gvke8v3ke8rXyvfT76//AD5gfKD5AfLD5EfKj9Mfrj8CPmR8qPkC+VHc/0kf4+RHys/Tn68/AT5ifKT5CfLT5GfKj9Nfrr8DPmZ8rPkZ8vPkZ8rP09+vvwC+YXyi+QXyy+RXyq/TH65/Ar5lfKr5FfLr5FfK79Ofr38BvmN8hvlN8lvlq+//i3yW+W3yW+X31Hybt7fO+V3ye+W3yO/V36f/H75A/IH5Q/JH5Y/Il8nf1T+mPxx+RPyJ+VPyZ+WPyN/Vv6c/Hn5C/IX5S/JX5a/In8Vl5GvyV+XvyF/U/6W/G35O/J35e8Jw/F9+QfyD+UfyT+WfyL/VP6Z/HP5F/Iv5V/Jv5Z/I/9W/p38e/kP8h/lP8l/lv8i/1X+m/x3+R/yP+V/yf+W/yNfL0uKrCiKqmiKrhjKgLJJOUM5UzlLOVs5RzlXOU+5UL5I3qxsUa6TtirblBuXHv38bVd2KDuVQWWXslvZo+xVVOmYvE/Zp+xXhpRhZUQZVcaUcWVCOaAcVA4pk0pFOawcUY4qx5TjyvnKlFJVakpdmVZmlFllTplXFpRF5SbKCeUC5aRyU+VmyoXKRcrFyiXKt6VLlZsrt1BuqVym3Eq5XLlCuVK5tXIb5bbK7ZTbK3dQ7qhcpdxJuVq5s3IX5a7K3ZS7K/dQ7qmYyr2UC+ULZUtZUhrK22RbcZTm/8bUQH8tZVlxlVPKitJWOkpH8RRf6SqnlUAJlUjpKavKmrKubCjXKPdW7qMcl++rXKvcT7m/8gDlgcqDlAcrD1EeqjxMebjyCOWRyqOURyuPUR6rPE55vPIE5YnKk5QnK09Rnqo8TXm68gzlmcqzlGcrz1GeqzxPeb7yAuWFyouUFysvUV6qvEx5ufIK5ZXKq5RXK69RXqu8Tnm98gbljcqblDcrb1HeqrxNebvyDuWdyruUdyvvUS5X3qu8T3m/8gHlg8qHlA8rH1GuUz6qfEz5uPIJ5ZPKp5RPK59RPqt8Trn++s8rd5W+JX9B+aLyJeXLyleUrypfU76uXCd9Q/mm8i3l28p3lO8q31O+/785hf9f+PuB8kPlR8qPlZ8oP1V+pvxc+YXyS+VXyq+V3yi/VX6n/F75g/JH5U/Kn5W/KH9V/qb8XfmH8k/lX8q/lf8o1yuSKquKqqrHZU3VVUMdUDepZ6hnqmepZ6vnqOeq56mb1S3qVnWbul3doe5UB9Vd6m51j7pX3afuV4fUYXVEHVXH1HF1Qj2gHlQPqZNqRT2sHlGPqsfU4+r56pRaVWtqXZ1WZ9RZdU6dVxfURfUm6gn1AvWkelP1ZuqF6kXqxeol6qXqzdVbqLdUL1NvpV6uXqFeqb5PubU6JN1Gva16O/X26h3UO6pXqXdSr1YfKN1ZvYt6V/Vu6t3Ve6j3VE31XqqlLqkNdadkq47aVJtqS92iLKuuekpdUdtqR/VUX+2qp9VADdVI7amr6pq6rm6o16j3Vu+jopqJ/pbV+6r3VV8nX6sie34/9X7qsnp/Ff17kWwpm3HdvYP0APXrygPV66QHqQ9WH6I+VH2Y+nD1Eeoj1Uepj1b/b5eG/1N/j1Efqz5Ofbz6BPWJ6pPUJ6tPUZ+qPk19uvoM9Znqs9Rnq89Rn6s+T32++gL1heqL1BerL1Ffqr5Mfbn6CvWV6qvUV6uvUV+rvk59vfoG9Y3qm9Q3q29R36q+TX27+g71neq71Her71bfo75Hfa96SHqf+n71A+oH1Q+pH1Y/ol6nflT9mPpx9RPqJ9VPqZ9WP6N+Vv2c+nn1C+oX1S+pX1a/on5V/Zr6dfUb6jfVb6nfVo/L31G/q35PNdTvqz9Qf6j+SP2x+hP1p+rP1J+rv1B/qf5K/bX6G/W36u/U36t/UP+o/kn9s/oX9a/q39S/q/9Q/6n+S/23+h/1elXSZE3RVE3TdM3QBrQBbZN2hnamdpZ2tnaOdq52nrZZ26Jt1bZp27Ud2k5tUNul7db2aHu1T8r7tP3akDasjWij2pg2rk1oB7SD2iFtUqtoh7Uj2lHtmHZcO1+b0qpaTatr09qMNqvNafPagrao3UQ7oV2gndRuqt1Mu1C7SLtYu0S7VLu5dgvtltpl2q20y7UrtCu1W2u30W6r3U67vXYH7dvSHbWrtDtpV2t31u6i3VW7m3Z37R7aPTVTu5dmaUtaQ7M1R2tqLW1ZiyRXO6WtaG2to3mar3W101qghVqk9bRVbU1b1za0a7R7a/fR7qtdq91Pu7/2AO2B2oO0B2sP0R6qPUx7uPYI7ZHadcqjtEdrj9Eeqz1Oe7z2BO2J2pO0J2tP0Z6qPU17uvYM7Znas7Rna8/Rnqs9T9spPV97gfZC7UXai7WXaC/R/iG9VHuZ9nLtFdortVdpr9Zeo71We532eu0N2hu1N2lv1t6ivVV7m/Z27R3aO7V3ae/W3qOtqWvqe7X3adfH/3u/9gHtg9qHtA9rH9Gu0z6qfUz7uPYJ7ZPap7RPaZ/WPqN9Vvuc9nntC9oXtS9pX9a+on1V+5r2de0b2je1b2nf1r6jfUf7rvY97fvaD7Qfaj/Sfqz9RPup9lPtZ9rPtV9oF8q/1H6poR7MkvIr7dfU3+vk32jXqr/Vfqe9Xnbli+T7q2+Qf60h+/F77Q/aH7Q/an/S7qeSv9fJX1G2KH/WfqN9VSFuvqYQV2+Q/6L9Vfub9ndtSfmH9g/tn9o/tX9p/9b+o12vSbqsK7qqa7quG/qAvkk/Qz9TP0s/Wz9HP1c/T9+sb9G36tv07foOfac+qO/Sd+t79P/bluH///3/P+hvr75P368P6cP6iD6qj+nj+oR+QD+oH9In9Yp+WD+iv1c+qh/Tj+vn61N6Va/pj5bq+rQ+o8/qc/q8Pq8v6Iv6TfQT+gX6Sf2m+s30C/WL9Iv1S/RL9Zvrt9BvqV+m30q/XL9Cv1K/tX4b/bb67fTb63fQ76hfpd9Jv1q/s34X/a763fS76/fQ76mb+r10S1/SG7qtO3pTb+nLuquf0lf0tt7RPd3XO3pXP60Heqh/QI7000pPX9XX9HV9Q79Gv7d+H/2++rX6/fT76w/QH6g/SH+w/hD9ofrD9Ifrj9AfqT9Kf7T+GP2x+uP0x+tP0J+oP0l/sv4U/an60/Sn68/Qn6k/S3+2/hz9ufrz9OfrL9BfqL9If7H+Ev2l+sv0l+uv0F+pv0p/tf4a/bX66/TX62/Q36i/SX+z/hb9rbqsvk1/u/4O/Z36u/R369fJ79Hfq79Pf7/+Af2D+of0D+vH5ePyR/T7KtfpH9U/pn9c/4T+Sf1T+m+1T+uf0T+rf07/vP4F/Yv6l/Qv61/Rv6p/Tf+6/g39m/q39G/r39G/q39P/75+lvoD/Qf6D/Uf6T/Wf6L/VP+Z/nP9F/ov9V/pv9Z/o/9W/63+O/33+h/0P+p/0v+s/0X/q/43/e/6P/R/6v/S/63/W/+Pfo56vS4ZsqEYqqEZumEYA8Ym4wzjTOMs42zjbOMc41zjPGOzscXYamwzths7jJ3GoLHL2G3sMfYa+4z9xpAxbIwYo8aYMW5MGAeMg8YhY9KoGIeNI8ZR45hx3DjfmDKqRs2oG9PGjDFrzBnzxoKxaNzEOGFcYJw0bmrczLjQuMi42LjEuNS4uXEL45bGZcatjMuNK4wrjVsbtzFua9zOuL1xB+OOxlXGnYyrjTsbdzHuatzNuLtxD+Oehmncy7CMJaNh2IZjNI2WsWy4xiljxWgbHcMzfKNrnDYCIzQio2esGmvGurFhXGPc27iPcV/jWuN+xv2NBxgPNB5kPNh4iLGsPtR4mPFw4xHGI41HGY82HmM81nic8XjjCcYTjScZTzKebDzFeKrxNOPpxjOMZxrPMp5tPMd4rvE84/nGC4wXGi8yXmy8xHip8TLj5cYrjFcarzJebbzGeK3xOuP1xhuMNxpvMt5svMV4q/E24+3GO4x3Gu8y3m28x3iv8T7j/cYHjA8aHzI+bHzEuM74qPEx4+PGJ4xPGp8yPm18xvis8Tnj88YXjC8aXzK+bHzF+KrxNePrxjeMbxrfMr5tfMf4rvE94/vGD4wfGj8yfmz8xPip8TPj58YvjF8avzJ+bfzG+K3xO+P3xh+MPxp/Mv5s/MX4q/E34+/GP4x/Gv8y/m38x7jekAbkAWVAHdAG9AFj4CJ5YGDTwBkDZw6cNXD2gKtdplymoBmLSFrWLlPQ/yPpXcq7lMuUcwbOHThvYPPAloGtA9sGtg/sGNg5MDiwa2DXwO6BPQN7B/YN7B8YGhgeGBkYHRgb+F/t3GOsJl27J/DtZaNt27Ztu3fbtm3btm3btm3bfbJ3P+/Je86ZmWQ+TSbp9ct/Zd1VteprXXdSVyUACUEikBgkAUlBMpAcpAApQSqQGqQBacGeoDLB6UB6kAFkBJlAZlA2KAvoFZIVZAPZQQ6QE+QCucHAkDwgL8gH8oMCIDygICgECoMiYGhIUVAMFAclQElQCpQGZUBZUA6UBxXAyJCKoBKoDKqAqqAaqA5qgBqgJqgFaoM6oC4IB/VAfdAANAQ1gv9oBBqDJqApaAaagxagJWgFWoM2oC1oB9qDDqAj6AQ6gy6gK+gGuoMeoCfoCXr9m4jK4X9WDRG1Ri/QG/QGfUAfIAL6gn7ABfQHA8BAMAgMBkPAUDAMDAcjwEgwCowGY8BYMA6MBxPARDAJTAZTwFQwDUwHM8BMMAvMBnPAXDAPzAcLwEKwCCwGS8BSsAwsBxGV1gqwEvz+L2MVWA3WgLVgHVgPNoCNYBPYDLaArWAb2A52gJ1gF9gN9oC9YB/YDw6Ag+AQOAyOgKPgGDgOToCT4BQ4Dc6As+AcOA8ugIvgErgMroCr4Bq4Dm6Am+AWuA3ugLvgHrgPHoCzYVdDHoJH4DF4Ap6CZ+A5eAFeglfgNagb9Aa8BTdC3oF34D34AD7+4xPYGPgZfAFfwTfwHfwAP8Ev8BtE1HkBMBAGwWAYDENg6D/CYBgEEMCIgf4bDDEkkEAKKWT/hkcSUEIFNTTQwO7BFkZUjQ46+CTkf+3Pf8zwoPpBHkaBUWE0GB3GgDFh3+C+wbFgbPg6NA6MA+NGivdvkgfGh/FhApgQJoKJYWKYBCaFSWEymAwmh8lhCpgCpoQpYSqYCqaGaWBamA6mhxlgRpgRZoKZYRaYFWaD2WEOmBPmgrlhHpgX5oP5YQFYEBaChWERWBQWg8VhCVgSloKlYRlYFpaD5WEFWBFWgpVhFVgVVoPVYQ1YE9aCtWEdWBeGw3qwPmwAbWhD2Ag2hk1g00jNYHMYJbQFbAlbwdawDWwL28H2sAPsCDvB/9f1x19//fXXX3/99ddff/31119//fXXX3/99ddf/3/pDLvArrAb7A57wJ6wF0wU2hv2gX1hP9gfDoAD4SA4GA6BQ+GuwGFwOBwBR8KRcBQcDcfAMXAsHAfHwfFwApwIJ8HJcDKcAqfCqXAanA6nwxlwJpwJZ8HZcDacA+fCeXAenA8XwAVwIVwEF8HFcAlcApfCNKHL4HK4AqYLXQlXwdVwDVwL18H1cAPcCDfBzXAL3Aq3we1wB9wBd8JdcDfcA/fCfXA/PAAPwoPwEDwMj8Cj8Bg8Dk/Ak/AUPA3PwLPwHDwPL8CL8BK8DK/AUYGjAq/CHKHX4HV4A96Et+BteAfehffgffgAPoSP4GP4BD6FT+Ez+By+gC/hK/gavoFv4Tv4Dr6HH+BH+Am+CvoMv8Cv8Bv8Dn/An/AX/A0DUCAKQsEoBIWiMAQQRAhhhBFBFDHEkUASKaSRQRY55FEUFBVFQ9FRDBQTxUKxURwUF8VD8VEClBAlQolREjQ3OClKhpKjFCglSoVSozQoLUqH0qMMKCPKhMqHZkZZUFaUFWVD2VEOlBPlQrlRHpQX5UP5UQFUEBVChVERVBQVQ8VRCVQSlUKlURlUFpVD5VEFVBFVQpVRzdAqqCqqhqqjGqgmqoVqozqoLgpH9VB91AA1RI1QY9QEhYc2Rc1Qc9QCtUStUGvUBrVF7VB71AF1RJ1QZ9QFdUFdUVfUDXVHPVBP1BP1Qr1Rn3/mvqgf6o8GoIFoIBqEBqMhaCgahob/l/UItDO4behINAqNRmMijUXj0Hg0AU1Ek9BkNAVNRdPQdDQDzUSzIs1Gc9BcNA/NRwvQQrToH4vRErQULUPL0Qq0Eq1Cq9EatBatQ+vRBrQRbUKb0Ra0FW1D29EOtBPtQrvRHrQX7UPhAfvRAXQQHUL7gg+jI+goOoaOoxPoJDqFTqMz6Cw6h86jC+giuoQuoyvoKrqGrqMb6Ca6hW6jO+guuofuowfoIXqEHqMn6Cl6hp6jF+gleoVeozfoLXqH3qMP6CP6hD6jL+gr+oa+ox/oJ/qFfqMAHIiDcDAOwaE4DAMMMcIYE0wwxQxzLLDECmtssMUOexwFR8XRcHQcA8fEsXBsHBvHwXHxiNB4OD5OgBPiRHhkaGI8KjQJToqT4eQ4OU6BU+KUOBVOjVPjNDgtTofT4fQ4A86IM+HMODPOgrPibDgbzo5z4Bw4J86Fc+M8OA/Oi/Ph/Dg/LoAL4rGhhXBhXAQXxcVwcVwCl8SlcGlcBpfF5XB5XAFXxJVwZVwFV8XVcHVcA9fEtXBtXAfXxeG4Hq6PG+CGuBFujJvgprgZbo5b4Ja4FW6N2+C2uB1ujzvgjrgT7oy74K64G+6Oe+CeuBfujfvgvrgf7o8H4IF4EB6Mh+CheBgejkfgkXgUHo3H4LF4HB6PJ+CJeBKejKfgqXgano5n4Jl4Fp6FZ+M5eC6eh+fh+XhT6AK8EHcJWIQX4cV4CV6Kl+HleAVegVfiVXhz6Gq8Bq/F6/B6vAFvxBvxJrwZb8Fb8Fa8DW/HO/AOvBPvwrvxHrwX78X78H58AB/Eh/BhfAQfxcfwcXwCn8An8Sl8Gp/BZ/FZfA6fxxfwBXwRX8KX8WV8BV/F1/A1fB3fwDfxLXwb38F38T18Hz/AD/Ej/Bg/xk/wU/wMP8PP8Qv8Er/Cr/Fr/Aa/xe/wzeD3+AP+iD/hz/gz/oK/4q2h3/B3/B3/wD/xL/wL/8YBJJAEkiASTEJICAklYQQQSJIHIIIJIZRsD4WBjHAiiCSKaGKIJY54EoVEJdHI3tDoJAaJSWKR2CQOiUvikfgkAUlIEpHUgYlJEpKUJCPJSQqSkqQiqUlqkoakJelIepKBZCSZSGaShWQl2Uh2koPkJLlIbpKH5CX5SH5SgCQOKkgKkcKkCClKipHipAQpSUqR0qQMKUvKkfKkAqlIKpHKpAqpSqqR6qQGqUlqkdqkDqlLwkk9Up80IA1JI9KYNCFNSTPSnLQgLUkr0pq0IW1JO9KedCAdSSfSmXQhXUk30p30ID1JL9Kb9CF9ST/SnwwgA8kgMpgMIUPJMDKcjCAjySgymowhY8k4Mp5MIBPJJDKZTCFTyTQyncwgM8ksMpvMIXPJPDKfLCALySKymCwhS8kyspysICvJKrKarCFryTqynmwgG8kmsplsIVvJNrKd7CA7yS6ym+whe8k+sp8cIAfJIXKYHCFHyTFynJwgJ8kpcpqcIWfJOXKeXCAXySVymVwhV8k1cp3cIDfJLXKb3CF3yT1ynzwgD8kj8pg8IU/JM/KcvCAvySvymrwhb8k78p58IB/JJ/KZfCFfyTfynfwgP8kv8psE0EAaRINpCA2lYRRQSBHFlFBKGeVUUEkV1dRQSx31NAqNSqPR6DQGjUlj0dg0Do1L49H4NAFNSBPRxDQJTUqT0eQ0BU1JU9HUNA1NS9PR9DQDzUgz0cw0C81Ks9HsNAfNSXPR3DQPzUPz0nw0Py1AC9JCtDAtQovSYrQ4LUFL0lK0NC1Dy9JytDytQCvSSrQyrUKr0mq0Oq1Ba9JatDatQ0lwXRpO69H6tAFtSBvRxrQJbUqb0ea0BW1JW9HWtA1tS9vR9rQD7Ug70c60C30Q2pV2o91pD9qT9qK9aR/al/aj/ekAOpAOooPpEDqUDqPD6Qg6ko6io+kYOpaOo+PpBDqRTqKT6RQ6lU6j0+kMOpPOorPpHDqXzqPz6QK6kC6ii+kSupQuo8vpCrqSrqKr6Rq6lq6j6+kGupFuopvpFrqVbqPb6Q66k+6iu+keupfuo/vpAXqQHqKH6RF6lB6jx+kJepKeoqfpGXqWnqPn6QV6kV6il+kVepVeo9fpDXqT3qK36R16l96j9+kD+pA+oo/pE/qUPqPP6Qv6kr6ir+kb+pa+o+/pB/qRfqKf6Rf6lX6j3+kP+pP+or9pAAtkQSyYhbBQFsYAgwwxzAijjDHOBJNMMc0Ms8wxz6KwqCwai85isJgsFovN4rC4LB6LzxKwhCwRS8ySsKQsGUvOUrCULBVLzdKwtCwdS88ysIwsE8vMsrCsLBvLxrKzHCwny8VyszwsL8vH8rMCrCArxAqzIqwoK8aKsxKsJCvFSrMyrCwrx8qzCqwiq8QqsyqsKqvGqrMarCarxWqz56F1WF0Wzuqx+qwBa8gascasCWvKmrHmrAVryVqx1qwNa8vasfasA+vIOrHOrAvryrqx7qwH68l6sd6sD+vL+rH+bAAbyAaxwWwIG8qGseFsBBvJRrHRbAwby8ax8WwCm8gmsclsCpvKprHpbAabyWax2WwOm8vmsflsAVvIFrFFbDFbwpayZWw5W8FWslVsNVvD1rJ1bD3bwDayTWwz28K2sm1sO9vBdrJdbDfbw/ayfWw/O8AOskPsMDvCjrJj7Dg7wU6yU+w0O8POsnPsPLvALrJL7DK7wq6ya+w6u8FuslvsNrvD7rJ77D57wB6yR+wxe8KesmfsOXvBXrJX7DV7w96yd+w9+8A+sk/sM/vCvrJv7Dv7wd6E/mS/2G8WwAN5EA/mITyUh3HAIUccc8IpZ5xzwSVXXHPDLXfc8yg8Ko/Go/MYPCaPxWPzODwOj8vj8fg8AU/IE/HEPAlPypPx5DwFT8lT8dQ8DU/L0/H0PAPPyDPxzDwLz8qz8ew8B8/Jc/HcPA/Py/Px/LwAL8gL8cL8Q3ARXpQX48V5CV6Sl+KleRlelpfj5XkFXpFX4pV5FV6VV+PVeQ1ek9fitXkdXpeH83q8Pm/AG/JGvDFvwpvyZrw5b8Fb8la8NW/D2/J2vD3vwDvyTrwz78K78m68O+/Be/JevDfvw/vyfrw/H8AH8kF8MB/Ch/JhfDgfwUfyUXw0H8PH8nF8PJ/AJ/JJfDKfwqfyaXw6n8Fn8ll8Np/D5/J5fD5fwBfyRXwxX8KX8mV8OV/BV/JVfDVfw9fydXw938A38k18M9/Ct/JtfDvfwXfyXXw338P38n18Pz/AD/JD/DA/wo/yY/w4P8FP8lP8ND/Dz/Jz/Dy/wC/wi/wSv8yv8Kv8Gr/Ob/Cb/Ba/ze/wu/wev88f8If8EX/Mn/Cn/Bl/zl/wl/wVf8Vf8zf8LX/H3/MP/CP/xD/zL/wr/8a/8x/8J//Ff/MAESiCRLAIEaEiTAABBRJYEEEFE1wIIYUSWhhhhRNeRBFRRTQRXcQQMUUsEVvEEXFFPBFfJBAJRSKRWCQRSUUykVwkFyw4hUgpUonUIo1IK9KJ9CKDyCgyicwii8gqsonsIofIKXKJ3CKPyCvyifyigCgoConCoogoKoqJ4qKEKClKidKijCgryonyooKoKCqJSqKyqCKqimqiuqghaopaoraoI+qKcFFP1BcNREPRSDQWTURT0Uw0Fy1ES9FKtBZtRFvRTrQXHURH0Ul0Fl1EV9FNdBc9RE/RS/QWfURf0U/0FwPEQDFIDBaDxRAxVAwTw8UIMVKMEqPFGDFWjBPjxQQhgiNMFJPEZDFFTBFTxTQxXcwQM8UsMVvMEXNFUNg8MV8sEAvFIrFYLBFLxTKxXKwQK8UqsVqsEWvFOrFebBAbxUaxKdJmsVlsEVvFNrFdhITtEDsj7RK7BQ7bI/aKfWK/OCAOikPisDgijopj4rg4IU4KE/znPeBT4rQ4I86Kc+K8uCAuikvisrgiropr4rq4Lm6Im5Fuidvijrgj7op74r54IB6KR+KxeCKeimfiuXghXopX4rV4I96Kt+JdpPfivYge9kF8FJ/EZxEj7Iv4Gumb+C5+iJ/il/gtYoYFyMBIQTJYhshQGSaBhBLJWGFYEkklk1wKKaWSWhpppZNeRpFRZNRI0WQ0GV3GkDFlLBlbxpFxZNxI8WQ8GV8mkAllIplYJpFJZTKZXKaQKWUqmVqmkWllOpleZpBxwjLK6oGZZGaZRWaV2WR2mUPGDcspc8ncMo/MK/NJFJJfFpAFZUFZSBaWRWRRWUwWlyVkjOCSspQsLcvIMrKsLCfLywqyoqwkK8sqsqqsKqvJarK6rCFryloyaVhtWVvWkXVlXRku68kUYfVlA9lQNpKNZRPZVDaTzWUL2VK2kq1lG9lWtpPtZQfZUXaSnWUX2VV2k91lD9lT9pS9ZG/ZR/aV/WR/qUMGyIFykBwsh8ihcpgcLkfIkfJY4Cg5Wo6RY+U4OV5OkBPlJDlZTpFT5TQ5Xc6QM+UsOVvOkXPlPDlfLpAL5SK5WC6RS+RSuUwulytk5bCVcpVcLdfItXKdXC83yI1yk9wst8itcqvcJrfL7XKH3Cl3yd1yj9wr98n98oA8KA/Jw/KIPCprhNUIOyaPyxPypDwlT8sz8qw8J8/LC/KCvCgvycvyirwqr8pr8rq8IW/KuCG35G15R979xz15Xz6QD+Uj+Vg+kU/lU/lMPpcv5Ev5Sr6Wb+Rb+Va+k+/ke/lBfpSf5Gf5RX6RX+U3+V3+kD/lL/k74kMWKlAFqWAVokJVmAIKqq0BSOFIRFHFFFdcCSWVUlppZZRVTnkVRUVRUVU0FV3FUDFUTBVLxVZxVFwVV8VT8VUClVAlUolVEpVEJVXJVHKVQqVUKVUqlVqlUWlUWpVOpVcZVAaVUWVSmVUWlUVlVdlUdpVD5VS5VC6VW+VReVRe1Sgsn8qvCqiCqpAqrIqooqqYKq5KqJKqlCqtyqiyqpwqryqoiqqSqqQqqyqqqqqmqqsaqoaqqWqp2qqOqqPqqnBVT9VX4QHhAQ1UQ9VINVZNVBPVVDVTzVUL1VK1Uq1Ua9VGtVXtVDvVXnVQHVUn1Vl1Vl1UV9VNtQ3rrnqonipFSC/VW/VRfVRf1U/1VwPUADVQDVKD1RA1VA1Tw9XMoBFqhBqpRqnRaowao8aqcWqcGq8mqIlqkpqkJqspaqqapqarGWqmmqVmq9lqjpqr5kWar+arBWqhCg9YpBarJWqpWqaWqxVqaFiElWqVWq3WqLVqnVqvNqiNapParLaorWqb2q52qJ1qlxoftlvtVnvUHrVX7VX71D61X+1XB9QBdVAdVIfUIXVYHVZH1BF1VB1Vx9Qxdfx/64Q6qU6p0+qMOqvOqfPqgrqoLqnL6oq6qq6p6+qGuqluqdvqjrqr7qn76oF6qB6px+qJeqqeqefqhXqhXqpX6rV6o96qd+q9+qA+qo/qk/qkPqsv6qv6pr6rH+qn+qV+qwAdqIN0sA7RoTpMAw010lgTTTXTXAsttdJaG221015H0VF1NB1dx9AxdSwdW8fRcXU8HV8n0Al1Ir2ZbWWJdRKdVCfTyXUKnVKn0ql1Gp1Wp9PpdQadUWfSmXUWnVVn09l1Dp1T59K5dR6dV+fT+XUBXVAX0oV1EV1UF9PFdQldUpfSpf9RRpfV5XR5XUFX1JV0ZV1FV9XVdHX9ANTQNXUtXVvX0XV1uK6n6+sGuqFupBvrJrqpbqab6xa6pW6lW+s2uq3OENxOt9cddEfdSXfWXXRX3U131z10T91L99YVQiL00TcD/k/66n66vx6gB+pBerAeoofqYXq4HqFH6JF6lB6tx+ixepweryfoiXqSnqyn6Kl6mp6uZ+iZepaerefouXqenq8X6IV6kV6sl+ileplerlfolXqVXq3X6LV6nV6vN+iNepPerLfoLfpp2Fa9TW/XO/ROvUvv1rv1Hr1X79P79QF9UB/Sh/URfVQf08f1CX1Sn9Kn9Rl9Vp/T5/UFfVFfisxlfSUyV/W1yFzXNyJzU9/6z9zWd/RdfS8y9/WDyDzUjyLzWD/RT/Uz/Uw/1y/0S/1Kv9Zv9Fv9Tr/XH/RH/Ul/1l/0V/1Nf9c/9E/9S//WASbQBJlgE2JCTZgBBhpksCGGGma4EUYaZbQxxhpnvIlioppoJrqJYWKaWCa2iWPimngmvklgEppEJrFJYpKaZCa5SWFSmlQmtUlj0pp0Jr3JYDKaTCazyWKymmwmu8lhcppcJrfJY/KafCa/KWAKmkKmsCliippiprgpYUqaUqa0KWPKmnKmvKlgKppKprKpYqqaaqa6qWFqmlqmtqlj6ppwU8/UNw1MQ9PINDZNTFPTzDQ3LUxL08q0Nm1MW9POtDcdTEfTyXQ2XUxX0810Nz1MT9PL9DZ9TF/Tz/Q3A8xAM8gMNkPMUDPMDDcjzEgzyow2Y8xYkz9wnBlvJpiJZpKZbKaYqWaamW5mmJlmlplt5pi5Zp6ZbxaYhWaRWWyWmKVmmVluVpiVZpVZbZqG/LHGbA+KmP+VP7/+5xzRRxOxjujrXWP++65LgRHnm4ZcDPzX+s+1xf65w59d24P+XPXvRyLmtWadWW82mI1mk7kacjVks9litpptZrvZYXaYnUE7zS6z2+wxe80+s98cMAfNIXPYHDFHzFFzzBw3J8xJc9KcMqfNGXPWRAPnzHlzwUQHF80lc9lcMTHAVXPNXDc3zE0TE9wyt80dc9fcM/fNAxMLPDSPzGPzxDw1z8xz88K8NK/Ma/PGFARvzTvz3nwwH80n89l8MV/NN/Pd/DA/zS/z2wTYQBtkg22IDbVhFlhokcWWWGqZ5VZYYaWVVllltTXW2uyB2QOd9TaKjWqj2eg2ho1pY9nYNo6Na+PZ+DaBTWgT2cQ2iU1qk9nkNoVNaVPZ1DaNTWvT2fQ2g81oywaVDcpkM9ssNovNarPabDa7zWFz2lw2t81j89q8Np8tFxQhvy1gC9pCtrAtYovaYra4LWFL2lK2tC1ty9iy/yhny9sKtoLNHZg7sKKtZCvbyraKrWqr2eq2hs0OatpatratY+vacFvP1rcNbHhAQ9vINrZNbFPbzDa3LWxL28oODGltW9s2Ng9oa9vZdra97WA72I62k+1sO9sutqvtZrvbHran7WV72z424ukeHtDX9rP97QA70A6yg+xgO8QOtcPscDvCjrSj7Gg7xo614+x4O95OsBPtRDvJTrKT7RQ71U6z0+0MO9POsrPtHDvXzrPz7QK70C6yi+0Su9Qus8vtCrvSrrKr7Rq71q6z6+0Gu9FuspvtFrvVbrPb7Q670+6yu+0eu9fus/vtAXvQHrKH7RF71B6zx+0Je9KesqftGXvWlgPn7Dl73l6wF+0le9lesVftVXvNXreXAm/Ym7YiuGVv20rgjzv2rr1n79sH9qF9ZB/bJ/apfWaf2xf2pX1lX9s39q19Z9/bD/aj/WQ/2y/2q/1mv9sf9qetDX7Z3zbABbogF+xCXKgLc5NDgIMOOeyIo4457oSTTjntjLPOOe+iuKhuSkg0F93FcDFdLBfbxXFxXTwX3yVwCVxCl8gldklcUtc4MJlL7lK4lC6VS+3SuLQunUvvMriMLpPL7LK440FZXTaX3eVwOV0u969Os9wuj8vr8rn8roAr6Aq5wq6IK+qKueKuhCvpSrnSrowr68q58q6Cq+gqOR9Q2UX0m1VxVf9RzVV3NVxN1zS4HxgQUMtF6A8i1HbfAr4F1HFLQuq6cFfP1XcNXEPXyDV2TVxT18w1dy1cS9fKtXZtXFvXzrV3HVxH1zK4k+scqYvr6rq57m4E6OF6ul4uPKC36+P6un6un+vvBriBbpAb5Aa7IW6IG+qGumFuuBvhRrpRbrQb48a6cW68m+Amukluspviprppbrqb4Wa6WW62m+PmunluvlvgFrpFbrFb4pa6ZW65i+he6xy8wq10q9xqt8atdevcerfBbXSb3Ga3xW1129x2t8PtdLvcbrfH7XX73H53wB10h9xhd8QddcfccXfCnXSn3Gl3xp1159x5d8FddJfcZXfFXXXX3HV3w910t9xtd8fddffcfffAPXSP3GP3xD11z9xz98K9dK/ca/fGvXXv3Hv3wX10n9xn98V9dd/cd/fD/XS/3G8X4AN9kA/2IT7Uh3ngoUcee+KpZ5574aVXXnvjrXfe+yg+qo/mo/sYPqaP5WP7OD6uj+fj+wQ+oU/kE/skPqlP5pP7FD6lT+VT+zQ+rU/n0/sMPqPP5DP7LD6rz+az+xw+p8/lc/s8Pq/P5/P7Ar6gL+QL+yK+qC/mi/sSvqQv5Uv7Mr6sL+fL+wq+oq/kK/sqvqqv5qv7Gr6mr+Vr+zq+rg/39Xx938A39I18Y9/EN/XNfHPfwrf0rXxr38a39e18e9/Bd/SdfGffxXf13Xx338P39L18b9/H9/X9fH8/wA/0g/xgP8QP9cP8cD/Cj/Sj/Gg/xo/14/x4P8FP9JP8ZD/FT/XT/HQ/w8/0s/xsP8fP9fP8fL/AL/SL/GK/xC/1y/xyv8Kv9Kv8ar/Gr/Xr/Hq/wW/0m/xmv8Vv9dv8dr/D7/S7/G6/x+/1+/x+f8Af9If8YX/E//6/Hkf9UX/MH/cn/Mn/3P0fjM0X2n9qAwA="
};

// src/debug.ts
var cache = /* @__PURE__ */ new Map();
function loadMap(buildKey) {
  return __async(this, null, function* () {
    if (cache.has(buildKey)) return cache.get(buildKey);
    const b64 = WASM_SOURCE_MAP[buildKey];
    if (!b64) throw new Error(`No source map for build "${buildKey}"`);
    const gzipped = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
    const ds = new DecompressionStream("gzip");
    const writer = ds.writable.getWriter();
    writer.write(gzipped);
    writer.close();
    const buf = yield new Response(ds.readable).arrayBuffer();
    const dv = new DataView(buf);
    const bytes = new Uint8Array(buf);
    const firstId = dv.getUint32(0, true);
    const funcCount = dv.getUint32(4, true);
    const numNames = dv.getUint32(8, true);
    const td = new TextDecoder();
    const names = [];
    let pos = 12;
    for (let i = 0; i < numNames; i++) {
      const len = bytes[pos++];
      names.push(td.decode(bytes.subarray(pos, pos + len)));
      pos += len;
    }
    const funcNames = [];
    for (let i = 0; i < funcCount; i++) {
      const idx = dv.getUint16(pos, true);
      pos += 2;
      funcNames.push(idx === 65535 ? null : names[idx]);
    }
    const entry = { firstId, funcNames };
    cache.set(buildKey, entry);
    return entry;
  });
}
var Debug = {
  /**
   * Resolves a list of wasm function indices to their cleaned symbol names.
   */
  decodeFuncIds: (funcIds, isCompatBuild) => __async(void 0, null, function* () {
    const buildKey = isCompatBuild ? "compat" : "default";
    const { firstId, funcNames } = yield loadMap(buildKey);
    return funcIds.map((funcId) => {
      const i = funcId - firstId;
      const name = i >= 0 && i < funcNames.length && funcNames[i] ? funcNames[i] : "(unknown)";
      return { funcId, name };
    });
  }),
  /**
   * Annotates a wasm stack trace string with resolved function names.
   *
   * Example input from Chrome:
   *   at http://localhost:8080/esm/wasm/wllama.wasm:wasm-function[775]:0x74251
   *   at async blob:http://localhost:8080/53a863cc-7227-45cc-8594-ddbbf5257f20:317:28
   *
   * Example input from Firefox:
   *   @http://localhost:8080/esm/wasm/wllama.wasm:wasm-function[796]:0x7dfe2
   *       at wModuleInit/WebAssembly.promising/< (9b6a2acd-d909-44e2-b021-d42fb9087cfb:15:32) index.js:1433:45
   *
   * Example input from Safari:
   *   2441@wasm-function[2441]
   *       at wrapper (d746f19e-4523-4f36-ba06-d0969acc0b05:22:126009)
   *
   * Example output:
   *   wasm-func[775] (server_response::send)
   */
  decodeStackTrace: (stack, isCompatBuild) => __async(void 0, null, function* () {
    const re = /wasm-function\[(\d+)\]/g;
    const funcIds = [
      ...new Set([...stack.matchAll(re)].map((m) => parseInt(m[1])))
    ];
    if (funcIds.length === 0) return stack;
    const resolved = yield Debug.decodeFuncIds(funcIds, isCompatBuild);
    return resolved.map((r) => {
      if (r.name === "(unknown)") {
        return `    wasm-func[${r.funcId}] (unknown)`;
      }
      return `    wasm-func[${r.funcId}] (${r.name})`;
    }).join("\n");
  })
};

// src/utils.ts
var textDecoder = new TextDecoder();
var URL_PARTS_REGEX = /-(\d{5})-of-(\d{5})\.gguf(?:\?.*)?$/;
var parseShardNumber = (fnameOrUrl) => {
  const matches = fnameOrUrl.match(URL_PARTS_REGEX);
  if (!matches) {
    return {
      baseURL: fnameOrUrl,
      current: 1,
      total: 1
    };
  } else {
    return {
      baseURL: fnameOrUrl.replace(URL_PARTS_REGEX, ""),
      current: parseInt(matches[1]),
      total: parseInt(matches[2])
    };
  }
};
var sortFileByShard = (blobs) => {
  const isFiles = blobs.every((b) => !!b.name);
  if (isFiles && blobs.length > 1) {
    const files = blobs;
    files.sort((a, b) => {
      const infoA = parseShardNumber(a.name);
      const infoB = parseShardNumber(b.name);
      return infoA.current - infoB.current;
    });
  }
};
var isMmproj = (blob) => __async(void 0, null, function* () {
  const META_NAME = "general.architecture";
  const META_VAL = "clip";
  const tmp = blob.slice(0, 128 * 1024);
  const header = yield tmp.arrayBuffer();
  const buf = new Uint8Array(header);
  const nameBytes = new TextEncoder().encode(META_NAME);
  const valBytes = new TextEncoder().encode(META_VAL);
  let offset = -1;
  outer: for (let i = 0; i <= buf.length - nameBytes.length; i++) {
    for (let j = 0; j < nameBytes.length; j++) {
      if (buf[i + j] !== nameBytes[j]) continue outer;
    }
    offset = i;
    break;
  }
  if (offset === -1) return false;
  if (offset + 8 * 4 + 4 > buf.length) return false;
  const view = new DataView(header);
  const valLen = view.getBigUint64(offset + 8 * 3, true);
  if (valLen !== /* @__PURE__ */ BigInt("4")) return false;
  for (let i = 0; i < valBytes.length; i++) {
    if (buf[offset + 8 * 4 + i] !== valBytes[i]) return false;
  }
  return true;
});
var absoluteUrl = (relativePath) => typeof document === "undefined" ? new URL(relativePath, self.location.href).href : new URL(relativePath, document.baseURI).href;
var padDigits = (number, digits) => {
  return Array(Math.max(digits - String(number).length + 1, 0)).join("0") + number;
};
var sumArr = (arr) => arr.reduce((prev, curr) => prev + curr, 0);
var isString = (value) => !!(value == null ? void 0 : value.startsWith);
var MMPROJ_FILE_NAME = "mmproj.gguf";
var prepareBlobs = (blobsInp) => __async(void 0, null, function* () {
  const blobs = [];
  let blobMmproj = null;
  for (const blob of blobsInp) {
    if (yield isMmproj(blob)) {
      blobMmproj = blob;
    } else {
      blobs.push(blob);
    }
  }
  sortFileByShard(blobs);
  const result = blobs.map((blob, i) => ({
    blob,
    name: `model-${padDigits(i + 1, 5)}-of-${padDigits(blobs.length, 5)}.gguf`
  }));
  if (blobMmproj) {
    result.push({
      blob: blobMmproj,
      name: MMPROJ_FILE_NAME
    });
  }
  return {
    llm: result.filter((f) => f.name !== MMPROJ_FILE_NAME),
    mmproj: blobMmproj ? { blob: blobMmproj, name: MMPROJ_FILE_NAME } : null,
    all: result
  };
});
var isSupportMultiThread = () => ((e) => __async(void 0, null, function* () {
  try {
    return "undefined" != typeof MessageChannel && new MessageChannel().port1.postMessage(new SharedArrayBuffer(1)), WebAssembly.validate(e);
  } catch (e2) {
    return false;
  }
}))(
  new Uint8Array([
    0,
    97,
    115,
    109,
    1,
    0,
    0,
    0,
    1,
    4,
    1,
    96,
    0,
    0,
    3,
    2,
    1,
    0,
    5,
    4,
    1,
    3,
    1,
    1,
    10,
    11,
    1,
    9,
    0,
    65,
    0,
    254,
    16,
    2,
    0,
    26,
    11
  ])
);
var isSupportExceptions = () => __async(void 0, null, function* () {
  return WebAssembly.validate(
    new Uint8Array([
      0,
      97,
      115,
      109,
      1,
      0,
      0,
      0,
      1,
      4,
      1,
      96,
      0,
      0,
      3,
      2,
      1,
      0,
      10,
      8,
      1,
      6,
      0,
      6,
      64,
      25,
      11,
      11
    ])
  );
});
var isSupportSIMD = () => __async(void 0, null, function* () {
  return WebAssembly.validate(
    new Uint8Array([
      0,
      97,
      115,
      109,
      1,
      0,
      0,
      0,
      1,
      5,
      1,
      96,
      0,
      1,
      123,
      3,
      2,
      1,
      0,
      10,
      10,
      1,
      8,
      0,
      65,
      0,
      253,
      15,
      253,
      98,
      11
    ])
  );
});
var isSupportJSPI = () => {
  return !!WebAssembly.Suspending;
};
var isSupportWebGPU = () => {
  return !!navigator.gpu;
};
var isSupportMem64 = () => {
  try {
    new WebAssembly.Memory({
      address: "i64",
      initial: /* @__PURE__ */ BigInt("1")
      // 1 page (64 KiB)
    });
    return true;
  } catch (e) {
    return false;
  }
};
var checkEnvironmentCompatible = () => __async(void 0, null, function* () {
  if (!(yield isSupportExceptions())) {
    throw new Error("WebAssembly runtime does not support exception handling");
  }
  if (!(yield isSupportSIMD())) {
    throw new Error("WebAssembly runtime does not support SIMD");
  }
});
var isFirefox = () => {
  return !!navigator.userAgent.match(/Firefox\/([0-9\.]+)(?:\s|$)/);
};
var GGUF_FILE_REGEX = /^.*\.gguf(?:\?.*)?$/;
var isValidGgufFile = (path) => {
  return GGUF_FILE_REGEX.test(path);
};
var isSafariMobile = () => {
  return !!navigator.userAgent.match(/Version\/([0-9\._]+).*Mobile.*Safari.*/);
};
var createWorker = (workerCode) => {
  const workerURL = URL.createObjectURL(
    isString(workerCode) ? new Blob([workerCode], { type: "text/javascript" }) : workerCode
  );
  return new Worker(workerURL, { type: "module" });
};
var cbToAsyncIter = (fn) => (...args) => {
  let values = [];
  let resolve;
  let reject;
  values.push(
    new Promise((res, rej) => {
      resolve = res;
      reject = rej;
    })
  );
  fn(...args, (val, done, err) => {
    if (err) {
      reject(err);
      return;
    }
    resolve([val, done]);
    values.push(
      new Promise((res, rej) => {
        resolve = res;
        reject = rej;
      })
    );
  });
  return function() {
    return __asyncGenerator(this, null, function* () {
      let val;
      for (let i = 0, done = false; !done; i++) {
        [val, done] = yield new __await(values[i]);
        delete values[i];
        if (val !== void 0) yield val;
      }
    });
  }();
};
var canUseAsyncFileRead = (compat) => isSupportJSPI() || compat;
var needCompat = () => !isSupportJSPI() || !isSupportMem64();

// src/workers-code/generated.ts
var LIBLLAMA_VERSION = "b12105-9cbf65e";
var LLAMA_CPP_WORKER_CODE = "// Start the main llama.cpp\nlet wllamaMalloc;\nlet wllamaStart;\nlet wllamaAction;\nlet wllamaExit;\nlet wllamaDebug;\n\nlet Module = null;\nlet isCompat = false;\nlet lastStack = '';\nlet isAborted = false;\nlet hasMultithread = false;\n\n//////////////////////////////////////////////////////////////\n// UTILS\n//////////////////////////////////////////////////////////////\n\n// send message back to main thread\nconst msg = (data, transfer) => postMessage(data, transfer);\n\n// Convert CPP log into JS log\nconst cppLogToJSLog = (line) => {\n  const matched = line.match(/@@(DEBUG|INFO|WARN|ERROR)@@(.*)/);\n  return !!matched\n    ? {\n        level: (matched[1] === 'INFO' ? 'debug' : matched[1]).toLowerCase(),\n        text: matched[2],\n      }\n    : { level: 'log', text: line };\n};\n\nconst getHeapU8 = () => {\n  const buffer = Module.wasmMemory.buffer;\n  return new Uint8Array(buffer);\n};\n\nconst toSizeT = (num) => {\n  return isCompat ? Number(num) : BigInt(num);\n};\n\n// Get module config that forwards stdout/err to main thread\nconst getWModuleConfig = (_argMainScriptBlob) => {\n  var pathConfig = RUN_OPTIONS.pathConfig;\n  var pthreadPoolSize = RUN_OPTIONS.nbThread;\n  var argMainScriptBlob = _argMainScriptBlob;\n\n  isCompat = RUN_OPTIONS.compat;\n  hasMultithread = pthreadPoolSize > 1;\n\n  msg({\n    verb: 'console.debug',\n    args: [\n      `Multithread enabled: ${hasMultithread}, pthreadPoolSize: ${pthreadPoolSize}`,\n    ],\n  });\n\n  if (!pathConfig['wllama.wasm']) {\n    throw new Error('\"wllama.wasm\" is missing in pathConfig');\n  }\n  return {\n    noInitialRun: true,\n    print: function (text) {\n      if (arguments.length > 1)\n        text = Array.prototype.slice.call(arguments).join(' ');\n      msg({ verb: 'console.log', args: [text] });\n    },\n    printErr: function (text) {\n      if (arguments.length > 1)\n        text = Array.prototype.slice.call(arguments).join(' ');\n      if (text.startsWith('@@STACK@@')) {\n        lastStack = text.slice('@@STACK@@'.length);\n        return;\n      }\n      const logLine = cppLogToJSLog(text);\n      msg({ verb: 'console.' + logLine.level, args: [logLine.text] });\n    },\n    locateFile: function (filename, basePath) {\n      const p = pathConfig[filename];\n      const truncate = (str) =>\n        str.length > 128 ? `${str.substr(0, 128)}...` : str;\n      if (filename.match(/wllama\\.worker\\.js/)) {\n        msg({\n          verb: 'console.error',\n          args: [\n            '\"wllama.worker.js\" is removed from v2.2.1. Hint: make sure to clear browser\\'s cache.',\n          ],\n        });\n      } else {\n        msg({\n          verb: 'console.debug',\n          args: [`Loading \"${filename}\" from \"${truncate(p)}\"`],\n        });\n        return p;\n      }\n    },\n    mainScriptUrlOrBlob: hasMultithread\n      ? argMainScriptBlob\n      : 'throw new Error(\"Multithreading is not enabled\")',\n    pthreadPoolSize: hasMultithread ? pthreadPoolSize : 0,\n    wasmMemory: hasMultithread ? getWasmMemory() : null,\n    onAbort: function (message) {\n      isAborted = true;\n      msg({ verb: 'signal.abort', args: ['abort', message, lastStack, null] });\n    },\n    onExit: function (code) {\n      isAborted = true;\n      const callstack = new Error().stack.toString();\n      msg({\n        verb: 'signal.abort',\n        args: ['abort', 'exit(' + code + ')', callstack, null],\n      });\n    },\n  };\n};\n\n// Get the memory to be used by wasm. (Only used in multi-thread mode)\n// Because we have a weird OOM issue on iOS, we need to try some values\n// See: https://github.com/emscripten-core/emscripten/issues/19144\n//      https://github.com/godotengine/godot/issues/70621\nconst getWasmMemory = () => {\n  let minBytes = 128 * 1024 * 1024;\n  let maxBytes = 4096 * 1024 * 1024;\n  let stepBytes = 128 * 1024 * 1024;\n  while (maxBytes > minBytes) {\n    try {\n      const wasmMemory = new WebAssembly.Memory({\n        initial: toSizeT(minBytes / 65536),\n        maximum: toSizeT(maxBytes / 65536),\n        shared: true,\n        address: isCompat ? undefined : 'i64',\n      });\n      return wasmMemory;\n    } catch (e) {\n      maxBytes -= stepBytes;\n      continue; // retry\n    }\n  }\n  throw new Error('Cannot allocate WebAssembly.Memory');\n};\n\n//////////////////////////////////////////////////////////////\n// HEAPFS PATCH\n//////////////////////////////////////////////////////////////\n\n/**\n * By default, emscripten uses memfs. The way it works is by\n * allocating new Uint8Array in javascript heap. This is not good\n * because it requires files to be copied to wasm heap each time\n * a file is read.\n *\n * HeapFS is an alternative, which resolves this problem by\n * allocating space for file directly inside wasm heap. This\n * allows us to mmap without doing any copy.\n *\n * For llama.cpp, this is great because we use MAP_SHARED\n *\n * Ref: https://github.com/ngxson/wllama/pull/39\n * Ref: https://github.com/emscripten-core/emscripten/blob/main/src/library_memfs.js\n *\n * Note 29/05/2024 @ngxson\n * Due to ftell() being limited to MAX_LONG, we cannot load files bigger than 2^31 bytes (or 2GB)\n * Ref: https://github.com/emscripten-core/emscripten/blob/main/system/lib/libc/musl/src/stdio/ftell.c\n */\n\nconst fsNameToFile = {}; // map Name => File\nconst fsIdToFile = {}; // map ID => File\nlet currFileId = 0;\n\n// Patch and redirect memfs calls to wllama\nconst patchHeapFS = () => {\n  const m = Module;\n  // save functions\n  m.MEMFS.stream_ops._read = m.MEMFS.stream_ops.read;\n  m.MEMFS.stream_ops._write = m.MEMFS.stream_ops.write;\n  m.MEMFS.stream_ops._llseek = m.MEMFS.stream_ops.llseek;\n  m.MEMFS.stream_ops._allocate = m.MEMFS.stream_ops.allocate;\n  m.MEMFS.stream_ops._mmap = m.MEMFS.stream_ops.mmap;\n  m.MEMFS.stream_ops._msync = m.MEMFS.stream_ops.msync;\n\n  const patchStream = (stream) => {\n    const name = stream.node.name;\n    if (fsNameToFile[name]) {\n      const f = fsNameToFile[name];\n      const ptr = Number(f.ptr);\n      stream.node.contents = getHeapU8().subarray(ptr, ptr + f.size);\n      stream.node.usedBytes = f.size;\n    }\n  };\n\n  // replace \"read\" functions\n  m.MEMFS.stream_ops.read = function (\n    stream,\n    buffer,\n    offset,\n    length,\n    position\n  ) {\n    patchStream(stream);\n    return m.MEMFS.stream_ops._read(stream, buffer, offset, length, position);\n  };\n  m.MEMFS.ops_table.file.stream.read = m.MEMFS.stream_ops.read;\n\n  // replace \"llseek\" functions\n  m.MEMFS.stream_ops.llseek = function (stream, offset, whence) {\n    patchStream(stream);\n    return m.MEMFS.stream_ops._llseek(stream, offset, whence);\n  };\n  m.MEMFS.ops_table.file.stream.llseek = m.MEMFS.stream_ops.llseek;\n\n  // replace \"mmap\" functions\n  m.MEMFS.stream_ops.mmap = function (stream, length, position, prot, flags) {\n    patchStream(stream);\n    const name = stream.node.name;\n    if (fsNameToFile[name]) {\n      const f = fsNameToFile[name];\n      const mmapPtr = f.ptr + toSizeT(position);\n      return {\n        ptr: mmapPtr,\n        allocated: false,\n      };\n    } else {\n      return m.MEMFS.stream_ops._mmap(stream, length, position, prot, flags);\n    }\n  };\n  m.MEMFS.ops_table.file.stream.mmap = m.MEMFS.stream_ops.mmap;\n\n  // mount FS\n  m.FS.mkdir('/models');\n  m.FS.mount(m.MEMFS, { root: '.' }, '/models');\n  // slot save files (action \"slots\"), moved to and from the main thread as bytes\n  m.FS.mkdir('/slots');\n};\n\n// Allocate a new file in wllama heapfs, returns file ID\nconst heapfsAlloc = (name, size, allocBuffer) => {\n  if (size < 1) {\n    throw new Error('File size must be bigger than 0');\n  }\n  const m = Module;\n  const ptr = toSizeT(allocBuffer ? m.mmapAlloc(size) : 0);\n  const file = {\n    ptr: ptr,\n    size: size,\n    id: currFileId++,\n  };\n  fsIdToFile[file.id] = file;\n  fsNameToFile[name] = file;\n  return file.id;\n};\n\n// Add new file to wllama heapfs, return number of written bytes\nconst heapfsWrite = (id, buffer, offset) => {\n  if (fsIdToFile[id]) {\n    const { ptr, size } = fsIdToFile[id];\n    const afterWriteByte = offset + buffer.byteLength;\n    if (afterWriteByte > size) {\n      throw new Error(\n        `File ID ${id} write out of bound, afterWriteByte = ${afterWriteByte} while size = ${size}`\n      );\n    }\n    getHeapU8().set(buffer, Number(ptr) + offset);\n    return buffer.byteLength;\n  } else {\n    throw new Error(`File ID ${id} not found in heapfs`);\n  }\n};\n\n//////////////////////////////////////////////////////////////\n// ASYNC FILE READ\n//////////////////////////////////////////////////////////////\n\nlet isAwaitReading = false;\nlet pendingReadPromise = null;\nlet pendingReadResolve = null;\nlet pendingReadReject = null;\n\nconst _stripModelsPrefix = (path) => path.replace(/^\\/?models\\//, '');\n\n// Called from EM_ASYNC_JS stub in wllama-fs.h (path is already a JS string)\nconst _wllama_js_file_read = async (path, offset, req_size, out_ptr) => {\n  const name = _stripModelsPrefix(path);\n\n  pendingReadPromise = new Promise((res, rej) => {\n    pendingReadResolve = res;\n    pendingReadReject = rej;\n  });\n  isAwaitReading = true;\n\n  postMessage({ verb: 'fs.read_req', args: [name, offset, req_size] });\n\n  let data;\n  try {\n    data = await pendingReadPromise;\n  } finally {\n    isAwaitReading = false;\n    pendingReadResolve = null;\n    pendingReadReject = null;\n  }\n\n  const bytes = new Uint8Array(data);\n  getHeapU8().set(bytes, out_ptr);\n  return toSizeT(bytes.length);\n};\n\n//////////////////////////////////////////////////////////////\n// MAIN CODE\n//////////////////////////////////////////////////////////////\n\nconst callWrapper = (name, ret, args, isAsync) => {\n  const fn = Module.cwrap(\n    name,\n    ret,\n    args,\n    isAsync ? { async: true } : undefined\n  );\n  return async (action, req) => {\n    // console.log(`Calling ${name} with action:`, action, 'and req:', req);\n    let result;\n    try {\n      if (args.length === 2) {\n        result = isAsync ? await fn(action, req) : fn(action, req);\n      } else {\n        result = fn();\n      }\n    } catch (ex) {\n      console.error(ex);\n      throw ex;\n    }\n    return result;\n  };\n};\n\n// re-entering the wasm while a call is suspended (JSPI / asyncify) corrupts its state, so only one call runs at a time and the rest wait in the queue\nlet wasmCallBusy = false;\nconst wasmCallQueue = [];\n\nconst runWasmCall = async (callbackId, fn) => {\n  if (isAborted) {\n    // the wasm is dead, fail fast instead of calling into it\n    msg({ callbackId, err: 'wllama has crashed, please reload the module' });\n    return;\n  }\n  if (wasmCallBusy) {\n    wasmCallQueue.push({ callbackId, fn });\n    return;\n  }\n  wasmCallBusy = true;\n  try {\n    await fn();\n  } finally {\n    wasmCallBusy = false;\n    if (isAborted) {\n      // do not touch the wasm again after it aborted; the main thread already rejected the queued tasks\n      wasmCallQueue.length = 0;\n    } else {\n      const next = wasmCallQueue.shift();\n      if (next) runWasmCall(next.callbackId, next.fn);\n    }\n  }\n};\n\nconst runAction = async (data) => {\n  const { args, callbackId } = data;\n  const argAction = args[0];\n  const argEncodedMsg = args[1];\n  try {\n    const inputPtr = await wllamaMalloc(toSizeT(argEncodedMsg.byteLength), 0);\n    // copy data to wasm heap\n    const inputBuffer = new Uint8Array(\n      getHeapU8().buffer,\n      Number(inputPtr),\n      argEncodedMsg.byteLength\n    );\n    inputBuffer.set(argEncodedMsg, 0);\n    const outputPtr = await wllamaAction(argAction, inputPtr);\n    // length of output buffer is written at the first 4 bytes of input buffer\n    const outputLen = new Uint32Array(\n      getHeapU8().buffer,\n      Number(inputPtr),\n      1\n    )[0];\n    // copy the output buffer to JS heap\n    const outputBuffer = new Uint8Array(outputLen);\n    const outputSrcView = new Uint8Array(\n      getHeapU8().buffer,\n      Number(outputPtr),\n      outputLen\n    );\n    outputBuffer.set(outputSrcView, 0); // copy it\n    msg({ callbackId, result: outputBuffer }, [outputBuffer.buffer]);\n  } catch (err) {\n    handleError(err);\n  }\n};\n\nfunction handleError(err) {\n  // If WASM already aborted, onAbort already sent signal.abort; skip to avoid\n  // re-reporting the resulting WebAssembly.RuntimeError as a JS exception.\n  if (isAborted) return;\n\n  const message = err ? err.message || String(err) : 'Unknown error';\n  const stack = err ? err.stack || String(err) : '';\n  msg({\n    verb: 'signal.abort',\n    args: ['exception', message, stack, err],\n  });\n}\n\nonmessage = async (e) => {\n  if (!e.data) return;\n  const { verb, args, callbackId } = e.data;\n\n  // fs.read_res arrives while wasm is JSPI-suspended; resolve the pending promise.\n  if (verb === 'fs.read_res') {\n    if (pendingReadResolve) {\n      pendingReadResolve(args[0]);\n    }\n    return;\n  }\n\n  // Guard: while awaiting a file read, reject any other incoming task.\n  if (isAwaitReading) {\n    if (callbackId) {\n      msg({\n        callbackId,\n        err: 'Worker is suspended waiting for file data (JSPI)',\n      });\n    }\n    return;\n  }\n\n  if (!callbackId) {\n    msg({ verb: 'console.error', args: ['callbackId is required', e.data] });\n    return;\n  }\n\n  if (verb === 'module.init') {\n    const argMainScriptBlob = args[0];\n    const argUseAsyncFile = args[1];\n    try {\n      Module = getWModuleConfig(argMainScriptBlob);\n      Module.preRun = () => {\n        if (argUseAsyncFile) {\n          Module.ENV['USE_ASYNC_FILE'] = '1';\n        }\n      };\n      Module.onRuntimeInitialized = () => {\n        // async call once module is ready\n        // init FS\n        patchHeapFS();\n        // init cwrap\n        const pointer = isCompat ? 'number' : 'bigint';\n        // TODO: note sure why emscripten cannot bind if there is only 1 argument\n        wllamaMalloc = callWrapper('wllama_malloc', pointer, [\n          'number',\n          pointer,\n        ]);\n        wllamaStart = callWrapper('wllama_start', 'string', [], true);\n        wllamaAction = callWrapper(\n          'wllama_action',\n          pointer,\n          ['string', pointer],\n          true\n        );\n        wllamaExit = callWrapper('wllama_exit', 'string', []);\n        wllamaDebug = callWrapper('wllama_debug', 'string', []);\n        msg({ callbackId, result: null });\n      };\n      wModuleInit();\n    } catch (err) {\n      handleError(err);\n    }\n    return;\n  }\n\n  if (verb === 'fs.alloc') {\n    const argFilename = args[0];\n    const argSize = args[1];\n    const argAllocBuffer = args[2];\n    try {\n      // create blank file\n      const emptyBuffer = new ArrayBuffer(0);\n      Module['FS_createDataFile'](\n        '/models',\n        argFilename,\n        emptyBuffer,\n        true,\n        true,\n        true\n      );\n      // alloc data on heap\n      const fileId = heapfsAlloc(argFilename, argSize, argAllocBuffer);\n      msg({ callbackId, result: { fileId } });\n    } catch (err) {\n      handleError(err);\n    }\n    return;\n  }\n\n  if (verb === 'fs.write') {\n    const argFileId = args[0];\n    const argBuffer = args[1];\n    const argOffset = args[2];\n    try {\n      const writtenBytes = heapfsWrite(argFileId, argBuffer, argOffset);\n      msg({ callbackId, result: { writtenBytes } });\n    } catch (err) {\n      handleError(err);\n    }\n    return;\n  }\n\n  if (verb === 'fs.slot_read') {\n    const argFilename = args[0];\n    try {\n      const path = '/slots/' + argFilename;\n      const data = Module.FS.readFile(path);\n      Module.FS.unlink(path);\n      msg({ callbackId, result: data }, [data.buffer]);\n    } catch (err) {\n      msg({ callbackId, err: `cannot read slot file ${argFilename}: ${err}` });\n    }\n    return;\n  }\n\n  if (verb === 'fs.slot_write') {\n    const argFilename = args[0];\n    const argData = args[1];\n    try {\n      Module.FS.writeFile('/slots/' + argFilename, argData);\n      msg({ callbackId, result: null });\n    } catch (err) {\n      msg({ callbackId, err: `cannot write slot file ${argFilename}: ${err}` });\n    }\n    return;\n  }\n\n  if (verb === 'fs.slot_remove') {\n    try {\n      Module.FS.unlink('/slots/' + args[0]);\n    } catch (err) {\n      // already removed\n    }\n    msg({ callbackId, result: null });\n    return;\n  }\n\n  if (verb === 'wllama.start') {\n    await runWasmCall(callbackId, async () => {\n      try {\n        const result = await wllamaStart();\n        msg({ callbackId, result });\n      } catch (err) {\n        handleError(err);\n      }\n    });\n    return;\n  }\n\n  if (verb === 'wllama.action') {\n    await runWasmCall(callbackId, () => runAction(e.data));\n    return;\n  }\n\n  if (verb === 'wllama.exit') {\n    await runWasmCall(callbackId, async () => {\n      try {\n        const result = await wllamaExit();\n        msg({ callbackId, result });\n      } catch (err) {\n        handleError(err);\n      }\n    });\n    return;\n  }\n\n  if (verb === 'wllama.debug') {\n    await runWasmCall(callbackId, async () => {\n      try {\n        const result = await wllamaDebug();\n        msg({ callbackId, result });\n      } catch (err) {\n        handleError(err);\n      }\n    });\n    return;\n  }\n};\n";
var OPFS_UTILS_WORKER_CODE = "let accessHandle;\nlet abortController = new AbortController();\n\nasync function openFile(filename) {\n  const opfsRoot = await navigator.storage.getDirectory();\n  const cacheDir = await opfsRoot.getDirectoryHandle('cache', { create: true });\n  const fileHandler = await cacheDir.getFileHandle(filename, { create: true });\n  accessHandle = await fileHandler.createSyncAccessHandle();\n  accessHandle.truncate(0); // clear file content\n}\n\nasync function writeFile(buf) {\n  accessHandle.write(buf);\n}\n\nasync function closeFile() {\n  accessHandle.flush();\n  accessHandle.close();\n}\n\nasync function writeTextFile(filename, str) {\n  await openFile(filename);\n  await writeFile(new TextEncoder().encode(str));\n  await closeFile();\n}\n\nconst throttled = (func, delay) => {\n  let lastRun = 0;\n  return (...args) => {\n    const now = Date.now();\n    if (now - lastRun > delay) {\n      lastRun = now;\n      func.apply(null, args);\n    }\n  };\n};\n\nconst assertNonNull = (val) => {\n  if (val === null || val === undefined) {\n    throw new Error('OPFS Worker: Assertion failed');\n  }\n};\n\n// respond to main thread\nconst resOK = () => postMessage({ ok: true });\nconst resProgress = (loaded, total) =>\n  postMessage({ progress: { loaded, total } });\nconst resErr = (err) => postMessage({ err });\n\nonmessage = async (e) => {\n  try {\n    if (!e.data) return;\n\n    /**\n     * @param {Object} e.data\n     *\n     * Fine-control FS actions:\n     * - { action: 'open', filename: 'string' }\n     * - { action: 'write', buf: ArrayBuffer }\n     * - { action: 'close' }\n     *\n     * Simple write API:\n     * - { action: 'write-simple', filename: 'string', buf: ArrayBuffer }\n     *\n     * Download API:\n     * - { action: 'download', url: 'string', filename: 'string', options: Object, metadataFileName: 'string' }\n     * - { action: 'download-abort' }\n     */\n    const {\n      action,\n      filename,\n      buf,\n      url,\n      options,\n      metadataFileName,\n      metadataAdditional,\n    } = e.data;\n\n    if (action === 'open') {\n      assertNonNull(filename);\n      await openFile(filename);\n      return resOK();\n    } else if (action === 'write') {\n      assertNonNull(buf);\n      await writeFile(buf);\n      return resOK();\n    } else if (action === 'close') {\n      await closeFile();\n      return resOK();\n    } else if (action === 'write-simple') {\n      assertNonNull(filename);\n      assertNonNull(buf);\n      await openFile(filename);\n      await writeFile(buf);\n      await closeFile();\n      return resOK();\n    } else if (action === 'download') {\n      assertNonNull(url);\n      assertNonNull(filename);\n      assertNonNull(metadataFileName);\n      assertNonNull(options);\n      assertNonNull(options.aborted);\n      abortController = new AbortController();\n      if (options.aborted) abortController.abort();\n      const response = await fetch(url, {\n        ...options,\n        signal: abortController.signal,\n      });\n      const contentLength = response.headers.get('content-length');\n      const etag = (response.headers.get('etag') || '').replace(\n        /[^A-Za-z0-9]/g,\n        ''\n      );\n      const total = parseInt(contentLength, 10);\n      const reader = response.body.getReader();\n      await openFile(filename);\n      let loaded = 0;\n      const throttledProgress = throttled(resProgress, 100);\n      while (true) {\n        const { done, value } = await reader.read();\n        if (done) break;\n        loaded += value.byteLength;\n        await writeFile(value);\n        throttledProgress(loaded, total);\n      }\n      resProgress(total, total); // 100% done\n      await closeFile();\n      // make sure this is in-sync with CacheEntryMetadata\n      await writeTextFile(\n        metadataFileName,\n        JSON.stringify({\n          originalURL: url,\n          originalSize: total,\n          etag,\n          ...metadataAdditional,\n        })\n      );\n      return resOK();\n    } else if (action === 'download-abort') {\n      if (abortController) {\n        abortController.abort();\n      }\n      return;\n    }\n\n    throw new Error('OPFS Worker: Invalid action', e.data);\n  } catch (err) {\n    return resErr(err);\n  }\n};\n";
var WLLAMA_EMSCRIPTEN_CODE = 'var Module=typeof Module!="undefined"?Module:{};var ENVIRONMENT_IS_WEB=!!globalThis.window;var ENVIRONMENT_IS_WORKER=!!globalThis.WorkerGlobalScope;var ENVIRONMENT_IS_NODE=globalThis.process?.versions?.node&&globalThis.process?.type!="renderer";var ENVIRONMENT_IS_PTHREAD=ENVIRONMENT_IS_WORKER&&self.name?.startsWith("em-pthread");if(ENVIRONMENT_IS_NODE){var worker_threads=require("worker_threads");global.Worker=worker_threads.Worker;ENVIRONMENT_IS_WORKER=!worker_threads.isMainThread;ENVIRONMENT_IS_PTHREAD=ENVIRONMENT_IS_WORKER&&worker_threads["workerData"]=="em-pthread"}var arguments_=[];var thisProgram="./this.program";var quit_=(status,toThrow)=>{throw toThrow};var _scriptName=globalThis.document?.currentScript?.src;if(typeof __filename!="undefined"){_scriptName=__filename}else if(ENVIRONMENT_IS_WORKER){_scriptName=self.location.href}var scriptDirectory="";function locateFile(path){if(Module["locateFile"]){return Module["locateFile"](path,scriptDirectory)}return scriptDirectory+path}var readAsync,readBinary;if(ENVIRONMENT_IS_NODE){var fs=require("fs");scriptDirectory=__dirname+"/";readBinary=filename=>{filename=isFileURI(filename)?new URL(filename):filename;var ret=fs.readFileSync(filename);return ret};readAsync=async(filename,binary=true)=>{filename=isFileURI(filename)?new URL(filename):filename;var ret=fs.readFileSync(filename,binary?undefined:"utf8");return ret};if(process.argv.length>1){thisProgram=process.argv[1].replace(/\\\\/g,"/")}arguments_=process.argv.slice(2);if(typeof module!="undefined"){module["exports"]=Module}quit_=(status,toThrow)=>{process.exitCode=status;throw toThrow}}else if(ENVIRONMENT_IS_WEB||ENVIRONMENT_IS_WORKER){try{scriptDirectory=new URL(".",_scriptName).href}catch{}if(!ENVIRONMENT_IS_NODE){if(ENVIRONMENT_IS_WORKER){readBinary=url=>{var xhr=new XMLHttpRequest;xhr.open("GET",url,false);xhr.responseType="arraybuffer";xhr.send(null);return new Uint8Array(xhr.response)}}readAsync=async url=>{if(isFileURI(url)){return new Promise((resolve,reject)=>{var xhr=new XMLHttpRequest;xhr.open("GET",url,true);xhr.responseType="arraybuffer";xhr.onload=()=>{if(xhr.status==200||xhr.status==0&&xhr.response){resolve(xhr.response);return}reject(xhr.status)};xhr.onerror=reject;xhr.send(null)})}var response=await fetch(url,{credentials:"same-origin"});if(response.ok){return response.arrayBuffer()}throw new Error(response.status+" : "+response.url)}}}else{}var defaultPrint=console.log.bind(console);var defaultPrintErr=console.error.bind(console);if(ENVIRONMENT_IS_NODE){var utils=require("util");var stringify=a=>typeof a=="object"?utils.inspect(a):a;defaultPrint=(...args)=>fs.writeSync(1,args.map(stringify).join(" ")+"\\n");defaultPrintErr=(...args)=>fs.writeSync(2,args.map(stringify).join(" ")+"\\n")}var out=defaultPrint;var err=defaultPrintErr;var wasmBinary;var wasmModule;var ABORT=false;var EXITSTATUS;function assert(condition,text){if(!condition){abort(text)}}var isFileURI=filename=>filename.startsWith("file://");function growMemViews(){if(wasmMemory.buffer!=HEAP8.buffer){updateMemoryViews()}}if(ENVIRONMENT_IS_NODE&&ENVIRONMENT_IS_PTHREAD){var parentPort=worker_threads["parentPort"];parentPort.on("message",msg=>global.onmessage?.({data:msg}));Object.assign(globalThis,{self:global,postMessage:msg=>parentPort["postMessage"](msg)});process.on("uncaughtException",err=>{postMessage({cmd:"uncaughtException",error:err});process.exit(1)})}var startWorker;if(ENVIRONMENT_IS_PTHREAD){var initializedJS=false;self.onunhandledrejection=e=>{throw e.reason||e};async function handleMessage(e){try{var msgData=e["data"];var cmd=msgData.cmd;if(cmd==="load"){let messageQueue=[];self.onmessage=e=>messageQueue.push(e);startWorker=()=>{postMessage({cmd:"loaded"});for(let msg of messageQueue){handleMessage(msg)}self.onmessage=handleMessage};for(const handler of msgData.handlers){if(!Module[handler]||Module[handler].proxy){Module[handler]=(...args)=>{postMessage({cmd:"callHandler",handler,args})};if(handler=="print")out=Module[handler];if(handler=="printErr")err=Module[handler]}}wasmMemory=msgData.wasmMemory;updateMemoryViews();wasmModule=msgData.wasmModule;createWasm();run()}else if(cmd==="run"){establishStackSpace(msgData.pthread_ptr);__emscripten_thread_init(msgData.pthread_ptr,0,0,1,0,0);PThread.threadInitTLS();__emscripten_thread_mailbox_await(msgData.pthread_ptr);if(!initializedJS){initializedJS=true}try{await invokeEntryPoint(msgData.start_routine,msgData.arg)}catch(ex){if(ex!="unwind"){throw ex}}}else if(msgData.target==="setimmediate"){}else if(cmd==="checkMailbox"){if(initializedJS){checkMailbox()}}else if(cmd){err(`worker: received unknown command ${cmd}`);err(msgData)}}catch(ex){__emscripten_thread_crashed();throw ex}}self.onmessage=handleMessage}var HEAP8,HEAPU8,HEAP16,HEAPU16,HEAP32,HEAPU32,HEAPF32,HEAPF64;var HEAP64,HEAPU64;var runtimeInitialized=false;function updateMemoryViews(){var b=wasmMemory.buffer;HEAP8=new Int8Array(b);HEAP16=new Int16Array(b);Module["HEAPU8"]=HEAPU8=new Uint8Array(b);HEAPU16=new Uint16Array(b);HEAP32=new Int32Array(b);HEAPU32=new Uint32Array(b);HEAPF32=new Float32Array(b);HEAPF64=new Float64Array(b);HEAP64=new BigInt64Array(b);HEAPU64=new BigUint64Array(b)}function initMemory(){if(ENVIRONMENT_IS_PTHREAD){return}if(Module["wasmMemory"]){wasmMemory=Module["wasmMemory"]}else{var INITIAL_MEMORY=Module["INITIAL_MEMORY"]||134217728;wasmMemory=new WebAssembly.Memory({initial:BigInt(INITIAL_MEMORY/65536),maximum:65536n,shared:true,address:"i64"})}updateMemoryViews()}function preRun(){if(Module["preRun"]){if(typeof Module["preRun"]=="function")Module["preRun"]=[Module["preRun"]];while(Module["preRun"].length){addOnPreRun(Module["preRun"].shift())}}callRuntimeCallbacks(onPreRuns)}function initRuntime(){runtimeInitialized=true;if(ENVIRONMENT_IS_PTHREAD)return startWorker();if(!Module["noFSInit"]&&!FS.initialized)FS.init();TTY.init();wasmExports["__wasm_call_ctors"]();FS.ignorePermissions=false}function preMain(){}function postRun(){if(ENVIRONMENT_IS_PTHREAD){return}if(Module["postRun"]){if(typeof Module["postRun"]=="function")Module["postRun"]=[Module["postRun"]];while(Module["postRun"].length){addOnPostRun(Module["postRun"].shift())}}callRuntimeCallbacks(onPostRuns)}function abort(what){Module["onAbort"]?.(what);what="Aborted("+what+")";err(what);ABORT=true;what+=". Build with -sASSERTIONS for more info.";if(runtimeInitialized){___trap()}var e=new WebAssembly.RuntimeError(what);throw e}var wasmBinaryFile;function findWasmBinary(){return locateFile("wllama.wasm")}function getBinarySync(file){if(file==wasmBinaryFile&&wasmBinary){return new Uint8Array(wasmBinary)}if(readBinary){return readBinary(file)}throw"both async and sync fetching of the wasm failed"}async function getWasmBinary(binaryFile){if(!wasmBinary){try{var response=await readAsync(binaryFile);return new Uint8Array(response)}catch{}}return getBinarySync(binaryFile)}async function instantiateArrayBuffer(binaryFile,imports){try{var binary=await getWasmBinary(binaryFile);var instance=await WebAssembly.instantiate(binary,imports);return instance}catch(reason){err(`failed to asynchronously prepare wasm: ${reason}`);abort(reason)}}async function instantiateAsync(binary,binaryFile,imports){if(!binary&&!isFileURI(binaryFile)&&!ENVIRONMENT_IS_NODE){try{var response=fetch(binaryFile,{credentials:"same-origin"});var instantiationResult=await WebAssembly.instantiateStreaming(response,imports);return instantiationResult}catch(reason){err(`wasm streaming compile failed: ${reason}`);err("falling back to ArrayBuffer instantiation")}}return instantiateArrayBuffer(binaryFile,imports)}function getWasmImports(){assignWasmImports();if(!wasmImports.__instrumented){wasmImports.__instrumented=true;Asyncify.instrumentWasmImports(wasmImports)}var imports={env:wasmImports,wasi_snapshot_preview1:wasmImports};return imports}async function createWasm(){function receiveInstance(instance,module){wasmExports=instance.exports;wasmExports=Asyncify.instrumentWasmExports(wasmExports);wasmExports=applySignatureConversions(wasmExports);registerTLSInit(wasmExports["_emscripten_tls_init"]);assignWasmExports(wasmExports);wasmModule=module;removeRunDependency("wasm-instantiate");return wasmExports}addRunDependency("wasm-instantiate");function receiveInstantiationResult(result){return receiveInstance(result["instance"],result["module"])}var info=getWasmImports();if(Module["instantiateWasm"]){return new Promise((resolve,reject)=>{Module["instantiateWasm"](info,(inst,mod)=>{resolve(receiveInstance(inst,mod))})})}if(ENVIRONMENT_IS_PTHREAD){var instance=new WebAssembly.Instance(wasmModule,getWasmImports());return receiveInstance(instance,wasmModule)}wasmBinaryFile??=findWasmBinary();var result=await instantiateAsync(wasmBinary,wasmBinaryFile,info);var exports=receiveInstantiationResult(result);return exports}class ExitStatus{name="ExitStatus";constructor(status){this.message=`Program terminated with exit(${status})`;this.status=status}}var terminateWorker=worker=>{worker.terminate();worker.onmessage=e=>{}};var cleanupThread=pthread_ptr=>{var worker=PThread.pthreads[pthread_ptr];PThread.returnWorkerToPool(worker)};var callRuntimeCallbacks=callbacks=>{while(callbacks.length>0){callbacks.shift()(Module)}};var onPreRuns=[];var addOnPreRun=cb=>onPreRuns.push(cb);var runDependencies=0;var dependenciesFulfilled=null;var removeRunDependency=id=>{runDependencies--;Module["monitorRunDependencies"]?.(runDependencies);if(runDependencies==0){if(dependenciesFulfilled){var callback=dependenciesFulfilled;dependenciesFulfilled=null;callback()}}};var addRunDependency=id=>{runDependencies++;Module["monitorRunDependencies"]?.(runDependencies)};var spawnThread=threadParams=>{var worker=PThread.getNewWorker();if(!worker){return 6}PThread.runningWorkers.push(worker);PThread.pthreads[threadParams.pthread_ptr]=worker;worker.pthread_ptr=threadParams.pthread_ptr;var msg={cmd:"run",start_routine:threadParams.startRoutine,arg:threadParams.arg,pthread_ptr:threadParams.pthread_ptr};if(ENVIRONMENT_IS_NODE){worker.unref()}worker.postMessage(msg,threadParams.transferList);return 0};var runtimeKeepaliveCounter=0;var keepRuntimeAlive=()=>noExitRuntime||runtimeKeepaliveCounter>0;var stackSave=()=>_emscripten_stack_get_current();var stackRestore=val=>__emscripten_stack_restore(val);var stackAlloc=sz=>__emscripten_stack_alloc(sz);var proxyToMainThread=(funcIndex,emAsmAddr,sync,...callArgs)=>{var serializedNumCallArgs=callArgs.length*2;var sp=stackSave();var args=stackAlloc(serializedNumCallArgs*8);var b=args/8;for(var i=0;i<callArgs.length;i++){var arg=callArgs[i];if(typeof arg=="bigint"){(growMemViews(),HEAP64)[b+2*i]=1n;(growMemViews(),HEAP64)[b+2*i+1]=arg}else{(growMemViews(),HEAP64)[b+2*i]=0n;(growMemViews(),HEAPF64)[b+2*i+1]=arg}}var rtn=__emscripten_run_js_on_main_thread(funcIndex,emAsmAddr,serializedNumCallArgs,args,sync);stackRestore(sp);return rtn};function _proc_exit(code){if(ENVIRONMENT_IS_PTHREAD)return proxyToMainThread(0,0,1,code);EXITSTATUS=code;if(!keepRuntimeAlive()){PThread.terminateAllThreads();Module["onExit"]?.(code);ABORT=true}quit_(code,new ExitStatus(code))}function exitOnMainThread(returnCode){if(ENVIRONMENT_IS_PTHREAD)return proxyToMainThread(1,0,0,returnCode);_exit(returnCode)}var exitJS=(status,implicit)=>{EXITSTATUS=status;if(ENVIRONMENT_IS_PTHREAD){exitOnMainThread(status);throw"unwind"}_proc_exit(status)};var _exit=exitJS;var PThread={unusedWorkers:[],runningWorkers:[],tlsInitFunctions:[],pthreads:{},init(){if(!ENVIRONMENT_IS_PTHREAD){PThread.initMainThread()}},initMainThread(){var pthreadPoolSize=Module["pthreadPoolSize"];while(pthreadPoolSize--){PThread.allocateUnusedWorker()}addOnPreRun(async()=>{var pthreadPoolReady=PThread.loadWasmModuleToAllWorkers();addRunDependency("loading-workers");await pthreadPoolReady;removeRunDependency("loading-workers")})},terminateAllThreads:()=>{for(var worker of PThread.runningWorkers){terminateWorker(worker)}for(var worker of PThread.unusedWorkers){terminateWorker(worker)}PThread.unusedWorkers=[];PThread.runningWorkers=[];PThread.pthreads={}},returnWorkerToPool:worker=>{var pthread_ptr=worker.pthread_ptr;delete PThread.pthreads[pthread_ptr];PThread.unusedWorkers.push(worker);PThread.runningWorkers.splice(PThread.runningWorkers.indexOf(worker),1);worker.pthread_ptr=0;__emscripten_thread_free_data(pthread_ptr)},threadInitTLS(){PThread.tlsInitFunctions.forEach(f=>f())},loadWasmModuleToWorker:worker=>new Promise(onFinishedLoading=>{worker.onmessage=e=>{var d=e["data"];var cmd=d.cmd;if(d.targetThread&&d.targetThread!=_pthread_self()){var targetWorker=PThread.pthreads[d.targetThread];if(targetWorker){targetWorker.postMessage(d,d.transferList)}else{err(`Internal error! Worker sent a message "${cmd}" to target pthread ${d.targetThread}, but that thread no longer exists!`)}return}if(cmd==="checkMailbox"){checkMailbox()}else if(cmd==="spawnThread"){spawnThread(d)}else if(cmd==="cleanupThread"){callUserCallback(()=>cleanupThread(d.thread))}else if(cmd==="loaded"){worker.loaded=true;if(ENVIRONMENT_IS_NODE&&!worker.pthread_ptr){worker.unref()}onFinishedLoading(worker)}else if(d.target==="setimmediate"){worker.postMessage(d)}else if(cmd==="uncaughtException"){worker.onerror(d.error)}else if(cmd==="callHandler"){Module[d.handler](...d.args)}else if(cmd){err(`worker sent an unknown command ${cmd}`)}};worker.onerror=e=>{var message="worker sent an error!";err(`${message} ${e.filename}:${e.lineno}: ${e.message}`);throw e};if(ENVIRONMENT_IS_NODE){worker.on("message",data=>worker.onmessage({data}));worker.on("error",e=>worker.onerror(e))}var handlers=[];var knownHandlers=["onExit","onAbort","print","printErr"];for(var handler of knownHandlers){if(Module.propertyIsEnumerable(handler)){handlers.push(handler)}}worker.postMessage({cmd:"load",handlers,wasmMemory,wasmModule})}),async loadWasmModuleToAllWorkers(){if(ENVIRONMENT_IS_PTHREAD){return}let pthreadPoolReady=Promise.all(PThread.unusedWorkers.map(PThread.loadWasmModuleToWorker));return pthreadPoolReady},allocateUnusedWorker(){var worker;var pthreadMainJs=_scriptName;if(Module["mainScriptUrlOrBlob"]){pthreadMainJs=Module["mainScriptUrlOrBlob"];if(typeof pthreadMainJs!="string"){pthreadMainJs=URL.createObjectURL(pthreadMainJs)}}worker=new Worker(pthreadMainJs,{workerData:"em-pthread",name:"em-pthread"});PThread.unusedWorkers.push(worker)},getNewWorker(){if(PThread.unusedWorkers.length==0){PThread.allocateUnusedWorker();PThread.loadWasmModuleToWorker(PThread.unusedWorkers[0])}return PThread.unusedWorkers.pop()}};var onPostRuns=[];var addOnPostRun=cb=>onPostRuns.push(cb);function establishStackSpace(pthread_ptr){var stackHigh=Number((growMemViews(),HEAPU64)[(pthread_ptr+88)/8]);var stackSize=Number((growMemViews(),HEAPU64)[(pthread_ptr+96)/8]);var stackLow=stackHigh-stackSize;_emscripten_stack_set_limits(stackHigh,stackLow);stackRestore(stackHigh)}var wasmTableMirror=[];var getWasmTableEntry=funcPtr=>{funcPtr=Number(funcPtr);var func=wasmTableMirror[funcPtr];if(!func){wasmTableMirror[funcPtr]=func=wasmTable.get(BigInt(funcPtr));if(Asyncify.isAsyncExport(func)){wasmTableMirror[funcPtr]=func=Asyncify.makeAsyncFunction(func)}}return func};var invokeEntryPoint=async(ptr,arg)=>{runtimeKeepaliveCounter=0;noExitRuntime=0;var result=(a1=>WebAssembly.promising(getWasmTableEntry(ptr)).call(null,BigInt(a1)))(arg);function finish(result){if(keepRuntimeAlive()){EXITSTATUS=result;return}__emscripten_thread_exit(result)}result=await result;finish(result)};invokeEntryPoint.isAsync=true;var noExitRuntime=true;var registerTLSInit=tlsInitFunc=>PThread.tlsInitFunctions.push(tlsInitFunc);var wasmMemory;function pthreadCreateProxied(pthread_ptr,attr,startRoutine,arg){if(ENVIRONMENT_IS_PTHREAD)return proxyToMainThread(2,0,1,pthread_ptr,attr,startRoutine,arg);return ___pthread_create_js(pthread_ptr,attr,startRoutine,arg)}var _emscripten_has_threading_support=()=>!!globalThis.SharedArrayBuffer;var INT53_MAX=9007199254740992;var INT53_MIN=-9007199254740992;var bigintToI53Checked=num=>num<INT53_MIN||num>INT53_MAX?NaN:Number(num);function ___pthread_create_js(pthread_ptr,attr,startRoutine,arg){pthread_ptr=bigintToI53Checked(pthread_ptr);attr=bigintToI53Checked(attr);startRoutine=bigintToI53Checked(startRoutine);arg=bigintToI53Checked(arg);if(!_emscripten_has_threading_support()){return 6}var transferList=[];var error=0;if(ENVIRONMENT_IS_PTHREAD&&(transferList.length===0||error)){return pthreadCreateProxied(pthread_ptr,attr,startRoutine,arg)}if(error)return error;var threadParams={startRoutine,pthread_ptr,arg,transferList};if(ENVIRONMENT_IS_PTHREAD){threadParams.cmd="spawnThread";postMessage(threadParams,transferList);return 0}return spawnThread(threadParams)}var syscallGetVarargP=()=>{var ret=Number((growMemViews(),HEAPU64)[SYSCALLS.varargs/8]);SYSCALLS.varargs+=8;return ret};var syscallGetVarargI=()=>{var ret=(growMemViews(),HEAP32)[+SYSCALLS.varargs/4];SYSCALLS.varargs+=4;return ret};var PATH={isAbs:path=>path.charAt(0)==="/",splitPath:filename=>{var splitPathRe=/^(\\/?|)([\\s\\S]*?)((?:\\.{1,2}|[^\\/]+?|)(\\.[^.\\/]*|))(?:[\\/]*)$/;return splitPathRe.exec(filename).slice(1)},normalizeArray:(parts,allowAboveRoot)=>{var up=0;for(var i=parts.length-1;i>=0;i--){var last=parts[i];if(last==="."){parts.splice(i,1)}else if(last===".."){parts.splice(i,1);up++}else if(up){parts.splice(i,1);up--}}if(allowAboveRoot){for(;up;up--){parts.unshift("..")}}return parts},normalize:path=>{var isAbsolute=PATH.isAbs(path),trailingSlash=path.slice(-1)==="/";path=PATH.normalizeArray(path.split("/").filter(p=>!!p),!isAbsolute).join("/");if(!path&&!isAbsolute){path="."}if(path&&trailingSlash){path+="/"}return(isAbsolute?"/":"")+path},dirname:path=>{var result=PATH.splitPath(path),root=result[0],dir=result[1];if(!root&&!dir){return"."}if(dir){dir=dir.slice(0,-1)}return root+dir},basename:path=>path&&path.match(/([^\\/]+|\\/)\\/*$/)[1],join:(...paths)=>PATH.normalize(paths.join("/")),join2:(l,r)=>PATH.normalize(l+"/"+r)};var initRandomFill=()=>view=>view.set(crypto.getRandomValues(new Uint8Array(view.byteLength)));var randomFill=view=>{(randomFill=initRandomFill())(view)};var PATH_FS={resolve:(...args)=>{var resolvedPath="",resolvedAbsolute=false;for(var i=args.length-1;i>=-1&&!resolvedAbsolute;i--){var path=i>=0?args[i]:FS.cwd();if(typeof path!="string"){throw new TypeError("Arguments to path.resolve must be strings")}else if(!path){return""}resolvedPath=path+"/"+resolvedPath;resolvedAbsolute=PATH.isAbs(path)}resolvedPath=PATH.normalizeArray(resolvedPath.split("/").filter(p=>!!p),!resolvedAbsolute).join("/");return(resolvedAbsolute?"/":"")+resolvedPath||"."},relative:(from,to)=>{from=PATH_FS.resolve(from).slice(1);to=PATH_FS.resolve(to).slice(1);function trim(arr){var start=0;for(;start<arr.length;start++){if(arr[start]!=="")break}var end=arr.length-1;for(;end>=0;end--){if(arr[end]!=="")break}if(start>end)return[];return arr.slice(start,end-start+1)}var fromParts=trim(from.split("/"));var toParts=trim(to.split("/"));var length=Math.min(fromParts.length,toParts.length);var samePartsLength=length;for(var i=0;i<length;i++){if(fromParts[i]!==toParts[i]){samePartsLength=i;break}}var outputParts=[];for(var i=samePartsLength;i<fromParts.length;i++){outputParts.push("..")}outputParts=outputParts.concat(toParts.slice(samePartsLength));return outputParts.join("/")}};var UTF8Decoder=globalThis.TextDecoder&&new TextDecoder;var findStringEnd=(heapOrArray,idx,maxBytesToRead,ignoreNul)=>{var maxIdx=idx+maxBytesToRead;if(ignoreNul)return maxIdx;while(heapOrArray[idx]&&!(idx>=maxIdx))++idx;return idx};var UTF8ArrayToString=(heapOrArray,idx=0,maxBytesToRead,ignoreNul)=>{var endPtr=findStringEnd(heapOrArray,idx,maxBytesToRead,ignoreNul);if(endPtr-idx>16&&heapOrArray.buffer&&UTF8Decoder){return UTF8Decoder.decode(heapOrArray.buffer instanceof ArrayBuffer?heapOrArray.subarray(idx,endPtr):heapOrArray.slice(idx,endPtr))}var str="";while(idx<endPtr){var u0=heapOrArray[idx++];if(!(u0&128)){str+=String.fromCharCode(u0);continue}var u1=heapOrArray[idx++]&63;if((u0&224)==192){str+=String.fromCharCode((u0&31)<<6|u1);continue}var u2=heapOrArray[idx++]&63;if((u0&240)==224){u0=(u0&15)<<12|u1<<6|u2}else{u0=(u0&7)<<18|u1<<12|u2<<6|heapOrArray[idx++]&63}if(u0<65536){str+=String.fromCharCode(u0)}else{var ch=u0-65536;str+=String.fromCharCode(55296|ch>>10,56320|ch&1023)}}return str};var FS_stdin_getChar_buffer=[];var lengthBytesUTF8=str=>{var len=0;for(var i=0;i<str.length;++i){var c=str.charCodeAt(i);if(c<=127){len++}else if(c<=2047){len+=2}else if(c>=55296&&c<=57343){len+=4;++i}else{len+=3}}return len};var stringToUTF8Array=(str,heap,outIdx,maxBytesToWrite)=>{if(!(maxBytesToWrite>0))return 0;var startIdx=outIdx;var endIdx=outIdx+maxBytesToWrite-1;for(var i=0;i<str.length;++i){var u=str.codePointAt(i);if(u<=127){if(outIdx>=endIdx)break;heap[outIdx++]=u}else if(u<=2047){if(outIdx+1>=endIdx)break;heap[outIdx++]=192|u>>6;heap[outIdx++]=128|u&63}else if(u<=65535){if(outIdx+2>=endIdx)break;heap[outIdx++]=224|u>>12;heap[outIdx++]=128|u>>6&63;heap[outIdx++]=128|u&63}else{if(outIdx+3>=endIdx)break;heap[outIdx++]=240|u>>18;heap[outIdx++]=128|u>>12&63;heap[outIdx++]=128|u>>6&63;heap[outIdx++]=128|u&63;i++}}heap[outIdx]=0;return outIdx-startIdx};var intArrayFromString=(stringy,dontAddNull,length)=>{var len=length>0?length:lengthBytesUTF8(stringy)+1;var u8array=new Array(len);var numBytesWritten=stringToUTF8Array(stringy,u8array,0,u8array.length);if(dontAddNull)u8array.length=numBytesWritten;return u8array};var FS_stdin_getChar=()=>{if(!FS_stdin_getChar_buffer.length){var result=null;if(ENVIRONMENT_IS_NODE){var BUFSIZE=256;var buf=Buffer.alloc(BUFSIZE);var bytesRead=0;var fd=process.stdin.fd;try{bytesRead=fs.readSync(fd,buf,0,BUFSIZE)}catch(e){if(e.toString().includes("EOF"))bytesRead=0;else throw e}if(bytesRead>0){result=buf.slice(0,bytesRead).toString("utf-8")}}else if(globalThis.window?.prompt){result=window.prompt("Input: ");if(result!==null){result+="\\n"}}else{}if(!result){return null}FS_stdin_getChar_buffer=intArrayFromString(result,true)}return FS_stdin_getChar_buffer.shift()};var TTY={ttys:[],init(){},shutdown(){},register(dev,ops){TTY.ttys[dev]={input:[],output:[],ops};FS.registerDevice(dev,TTY.stream_ops)},stream_ops:{open(stream){var tty=TTY.ttys[stream.node.rdev];if(!tty){throw new FS.ErrnoError(43)}stream.tty=tty;stream.seekable=false},close(stream){stream.tty.ops.fsync(stream.tty)},fsync(stream){stream.tty.ops.fsync(stream.tty)},read(stream,buffer,offset,length,pos){if(!stream.tty||!stream.tty.ops.get_char){throw new FS.ErrnoError(60)}var bytesRead=0;for(var i=0;i<length;i++){var result;try{result=stream.tty.ops.get_char(stream.tty)}catch(e){throw new FS.ErrnoError(29)}if(result===undefined&&bytesRead===0){throw new FS.ErrnoError(6)}if(result===null||result===undefined)break;bytesRead++;buffer[offset+i]=result}if(bytesRead){stream.node.atime=Date.now()}return bytesRead},write(stream,buffer,offset,length,pos){if(!stream.tty||!stream.tty.ops.put_char){throw new FS.ErrnoError(60)}try{for(var i=0;i<length;i++){stream.tty.ops.put_char(stream.tty,buffer[offset+i])}}catch(e){throw new FS.ErrnoError(29)}if(length){stream.node.mtime=stream.node.ctime=Date.now()}return i}},default_tty_ops:{get_char(tty){return FS_stdin_getChar()},put_char(tty,val){if(val===null||val===10){out(UTF8ArrayToString(tty.output));tty.output=[]}else{if(val!=0)tty.output.push(val)}},fsync(tty){if(tty.output?.length>0){out(UTF8ArrayToString(tty.output));tty.output=[]}},ioctl_tcgets(tty){return{c_iflag:25856,c_oflag:5,c_cflag:191,c_lflag:35387,c_cc:[3,28,127,21,4,0,1,0,17,19,26,0,18,15,23,22,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0]}},ioctl_tcsets(tty,optional_actions,data){return 0},ioctl_tiocgwinsz(tty){return[24,80]}},default_tty1_ops:{put_char(tty,val){if(val===null||val===10){err(UTF8ArrayToString(tty.output));tty.output=[]}else{if(val!=0)tty.output.push(val)}},fsync(tty){if(tty.output?.length>0){err(UTF8ArrayToString(tty.output));tty.output=[]}}}};var zeroMemory=(ptr,size)=>(growMemViews(),HEAPU8).fill(0,ptr,ptr+size);var alignMemory=(size,alignment)=>Math.ceil(size/alignment)*alignment;var mmapAlloc=size=>{size=alignMemory(size,65536);var ptr=_emscripten_builtin_memalign(65536,size);if(ptr)zeroMemory(ptr,size);return ptr};var MEMFS={ops_table:null,mount(mount){return MEMFS.createNode(null,"/",16895,0)},createNode(parent,name,mode,dev){if(FS.isBlkdev(mode)||FS.isFIFO(mode)){throw new FS.ErrnoError(63)}MEMFS.ops_table||={dir:{node:{getattr:MEMFS.node_ops.getattr,setattr:MEMFS.node_ops.setattr,lookup:MEMFS.node_ops.lookup,mknod:MEMFS.node_ops.mknod,rename:MEMFS.node_ops.rename,unlink:MEMFS.node_ops.unlink,rmdir:MEMFS.node_ops.rmdir,readdir:MEMFS.node_ops.readdir,symlink:MEMFS.node_ops.symlink},stream:{llseek:MEMFS.stream_ops.llseek}},file:{node:{getattr:MEMFS.node_ops.getattr,setattr:MEMFS.node_ops.setattr},stream:{llseek:MEMFS.stream_ops.llseek,read:MEMFS.stream_ops.read,write:MEMFS.stream_ops.write,mmap:MEMFS.stream_ops.mmap,msync:MEMFS.stream_ops.msync}},link:{node:{getattr:MEMFS.node_ops.getattr,setattr:MEMFS.node_ops.setattr,readlink:MEMFS.node_ops.readlink},stream:{}},chrdev:{node:{getattr:MEMFS.node_ops.getattr,setattr:MEMFS.node_ops.setattr},stream:FS.chrdev_stream_ops}};var node=FS.createNode(parent,name,mode,dev);if(FS.isDir(node.mode)){node.node_ops=MEMFS.ops_table.dir.node;node.stream_ops=MEMFS.ops_table.dir.stream;node.contents={}}else if(FS.isFile(node.mode)){node.node_ops=MEMFS.ops_table.file.node;node.stream_ops=MEMFS.ops_table.file.stream;node.usedBytes=0;node.contents=null}else if(FS.isLink(node.mode)){node.node_ops=MEMFS.ops_table.link.node;node.stream_ops=MEMFS.ops_table.link.stream}else if(FS.isChrdev(node.mode)){node.node_ops=MEMFS.ops_table.chrdev.node;node.stream_ops=MEMFS.ops_table.chrdev.stream}node.atime=node.mtime=node.ctime=Date.now();if(parent){parent.contents[name]=node;parent.atime=parent.mtime=parent.ctime=node.atime}return node},getFileDataAsTypedArray(node){if(!node.contents)return new Uint8Array(0);if(node.contents.subarray)return node.contents.subarray(0,node.usedBytes);return new Uint8Array(node.contents)},expandFileStorage(node,newCapacity){var prevCapacity=node.contents?node.contents.length:0;if(prevCapacity>=newCapacity)return;var CAPACITY_DOUBLING_MAX=1024*1024;newCapacity=Math.max(newCapacity,prevCapacity*(prevCapacity<CAPACITY_DOUBLING_MAX?2:1.125)>>>0);if(prevCapacity!=0)newCapacity=Math.max(newCapacity,256);var oldContents=node.contents;node.contents=new Uint8Array(newCapacity);if(node.usedBytes>0)node.contents.set(oldContents.subarray(0,node.usedBytes),0)},resizeFileStorage(node,newSize){if(node.usedBytes==newSize)return;if(newSize==0){node.contents=null;node.usedBytes=0}else{var oldContents=node.contents;node.contents=new Uint8Array(newSize);if(oldContents){node.contents.set(oldContents.subarray(0,Math.min(newSize,node.usedBytes)))}node.usedBytes=newSize}},node_ops:{getattr(node){var attr={};attr.dev=FS.isChrdev(node.mode)?node.id:1;attr.ino=node.id;attr.mode=node.mode;attr.nlink=1;attr.uid=0;attr.gid=0;attr.rdev=node.rdev;if(FS.isDir(node.mode)){attr.size=4096}else if(FS.isFile(node.mode)){attr.size=node.usedBytes}else if(FS.isLink(node.mode)){attr.size=node.link.length}else{attr.size=0}attr.atime=new Date(node.atime);attr.mtime=new Date(node.mtime);attr.ctime=new Date(node.ctime);attr.blksize=4096;attr.blocks=Math.ceil(attr.size/attr.blksize);return attr},setattr(node,attr){for(const key of["mode","atime","mtime","ctime"]){if(attr[key]!=null){node[key]=attr[key]}}if(attr.size!==undefined){MEMFS.resizeFileStorage(node,attr.size)}},lookup(parent,name){if(!MEMFS.doesNotExistError){MEMFS.doesNotExistError=new FS.ErrnoError(44);MEMFS.doesNotExistError.stack="<generic error, no stack>"}throw MEMFS.doesNotExistError},mknod(parent,name,mode,dev){return MEMFS.createNode(parent,name,mode,dev)},rename(old_node,new_dir,new_name){var new_node;try{new_node=FS.lookupNode(new_dir,new_name)}catch(e){}if(new_node){if(FS.isDir(old_node.mode)){for(var i in new_node.contents){throw new FS.ErrnoError(55)}}FS.hashRemoveNode(new_node)}delete old_node.parent.contents[old_node.name];new_dir.contents[new_name]=old_node;old_node.name=new_name;new_dir.ctime=new_dir.mtime=old_node.parent.ctime=old_node.parent.mtime=Date.now()},unlink(parent,name){delete parent.contents[name];parent.ctime=parent.mtime=Date.now()},rmdir(parent,name){var node=FS.lookupNode(parent,name);for(var i in node.contents){throw new FS.ErrnoError(55)}delete parent.contents[name];parent.ctime=parent.mtime=Date.now()},readdir(node){return[".","..",...Object.keys(node.contents)]},symlink(parent,newname,oldpath){var node=MEMFS.createNode(parent,newname,511|40960,0);node.link=oldpath;return node},readlink(node){if(!FS.isLink(node.mode)){throw new FS.ErrnoError(28)}return node.link}},stream_ops:{read(stream,buffer,offset,length,position){var contents=stream.node.contents;if(position>=stream.node.usedBytes)return 0;var size=Math.min(stream.node.usedBytes-position,length);if(size>8&&contents.subarray){buffer.set(contents.subarray(position,position+size),offset)}else{for(var i=0;i<size;i++)buffer[offset+i]=contents[position+i]}return size},write(stream,buffer,offset,length,position,canOwn){if(buffer.buffer===(growMemViews(),HEAP8).buffer){canOwn=false}if(!length)return 0;var node=stream.node;node.mtime=node.ctime=Date.now();if(buffer.subarray&&(!node.contents||node.contents.subarray)){if(canOwn){node.contents=buffer.subarray(offset,offset+length);node.usedBytes=length;return length}else if(node.usedBytes===0&&position===0){node.contents=buffer.slice(offset,offset+length);node.usedBytes=length;return length}else if(position+length<=node.usedBytes){node.contents.set(buffer.subarray(offset,offset+length),position);return length}}MEMFS.expandFileStorage(node,position+length);if(node.contents.subarray&&buffer.subarray){node.contents.set(buffer.subarray(offset,offset+length),position)}else{for(var i=0;i<length;i++){node.contents[position+i]=buffer[offset+i]}}node.usedBytes=Math.max(node.usedBytes,position+length);return length},llseek(stream,offset,whence){var position=offset;if(whence===1){position+=stream.position}else if(whence===2){if(FS.isFile(stream.node.mode)){position+=stream.node.usedBytes}}if(position<0){throw new FS.ErrnoError(28)}return position},mmap(stream,length,position,prot,flags){if(!FS.isFile(stream.node.mode)){throw new FS.ErrnoError(43)}var ptr;var allocated;var contents=stream.node.contents;if(!(flags&2)&&contents&&contents.buffer===(growMemViews(),HEAP8).buffer){allocated=false;ptr=contents.byteOffset}else{allocated=true;ptr=mmapAlloc(length);if(!ptr){throw new FS.ErrnoError(48)}if(contents){if(position>0||position+length<contents.length){if(contents.subarray){contents=contents.subarray(position,position+length)}else{contents=Array.prototype.slice.call(contents,position,position+length)}}(growMemViews(),HEAP8).set(contents,ptr)}}return{ptr,allocated}},msync(stream,buffer,offset,length,mmapFlags){MEMFS.stream_ops.write(stream,buffer,0,length,offset,false);return 0}}};var FS_modeStringToFlags=str=>{var flagModes={r:0,"r+":2,w:512|64|1,"w+":512|64|2,a:1024|64|1,"a+":1024|64|2};var flags=flagModes[str];if(typeof flags=="undefined"){throw new Error(`Unknown file open mode: ${str}`)}return flags};var FS_getMode=(canRead,canWrite)=>{var mode=0;if(canRead)mode|=292|73;if(canWrite)mode|=146;return mode};var asyncLoad=async url=>{var arrayBuffer=await readAsync(url);return new Uint8Array(arrayBuffer)};var FS_createDataFile=(...args)=>FS.createDataFile(...args);var getUniqueRunDependency=id=>id;var preloadPlugins=[];var FS_handledByPreloadPlugin=async(byteArray,fullname)=>{if(typeof Browser!="undefined")Browser.init();for(var plugin of preloadPlugins){if(plugin["canHandle"](fullname)){return plugin["handle"](byteArray,fullname)}}return byteArray};var FS_preloadFile=async(parent,name,url,canRead,canWrite,dontCreateFile,canOwn,preFinish)=>{var fullname=name?PATH_FS.resolve(PATH.join2(parent,name)):parent;var dep=getUniqueRunDependency(`cp ${fullname}`);addRunDependency(dep);try{var byteArray=url;if(typeof url=="string"){byteArray=await asyncLoad(url)}byteArray=await FS_handledByPreloadPlugin(byteArray,fullname);preFinish?.();if(!dontCreateFile){FS_createDataFile(parent,name,byteArray,canRead,canWrite,canOwn)}}finally{removeRunDependency(dep)}};var FS_createPreloadedFile=(parent,name,url,canRead,canWrite,onload,onerror,dontCreateFile,canOwn,preFinish)=>{FS_preloadFile(parent,name,url,canRead,canWrite,dontCreateFile,canOwn,preFinish).then(onload).catch(onerror)};var FS={root:null,mounts:[],devices:{},streams:[],nextInode:1,nameTable:null,currentPath:"/",initialized:false,ignorePermissions:true,filesystems:null,syncFSRequests:0,readFiles:{},ErrnoError:class{name="ErrnoError";constructor(errno){this.errno=errno}},FSStream:class{shared={};get object(){return this.node}set object(val){this.node=val}get isRead(){return(this.flags&2097155)!==1}get isWrite(){return(this.flags&2097155)!==0}get isAppend(){return this.flags&1024}get flags(){return this.shared.flags}set flags(val){this.shared.flags=val}get position(){return this.shared.position}set position(val){this.shared.position=val}},FSNode:class{node_ops={};stream_ops={};readMode=292|73;writeMode=146;mounted=null;constructor(parent,name,mode,rdev){if(!parent){parent=this}this.parent=parent;this.mount=parent.mount;this.id=FS.nextInode++;this.name=name;this.mode=mode;this.rdev=rdev;this.atime=this.mtime=this.ctime=Date.now()}get read(){return(this.mode&this.readMode)===this.readMode}set read(val){val?this.mode|=this.readMode:this.mode&=~this.readMode}get write(){return(this.mode&this.writeMode)===this.writeMode}set write(val){val?this.mode|=this.writeMode:this.mode&=~this.writeMode}get isFolder(){return FS.isDir(this.mode)}get isDevice(){return FS.isChrdev(this.mode)}},lookupPath(path,opts={}){if(!path){throw new FS.ErrnoError(44)}opts.follow_mount??=true;if(!PATH.isAbs(path)){path=FS.cwd()+"/"+path}linkloop:for(var nlinks=0;nlinks<40;nlinks++){var parts=path.split("/").filter(p=>!!p);var current=FS.root;var current_path="/";for(var i=0;i<parts.length;i++){var islast=i===parts.length-1;if(islast&&opts.parent){break}if(parts[i]==="."){continue}if(parts[i]===".."){current_path=PATH.dirname(current_path);if(FS.isRoot(current)){path=current_path+"/"+parts.slice(i+1).join("/");nlinks--;continue linkloop}else{current=current.parent}continue}current_path=PATH.join2(current_path,parts[i]);try{current=FS.lookupNode(current,parts[i])}catch(e){if(e?.errno===44&&islast&&opts.noent_okay){return{path:current_path}}throw e}if(FS.isMountpoint(current)&&(!islast||opts.follow_mount)){current=current.mounted.root}if(FS.isLink(current.mode)&&(!islast||opts.follow)){if(!current.node_ops.readlink){throw new FS.ErrnoError(52)}var link=current.node_ops.readlink(current);if(!PATH.isAbs(link)){link=PATH.dirname(current_path)+"/"+link}path=link+"/"+parts.slice(i+1).join("/");continue linkloop}}return{path:current_path,node:current}}throw new FS.ErrnoError(32)},getPath(node){var path;while(true){if(FS.isRoot(node)){var mount=node.mount.mountpoint;if(!path)return mount;return mount[mount.length-1]!=="/"?`${mount}/${path}`:mount+path}path=path?`${node.name}/${path}`:node.name;node=node.parent}},hashName(parentid,name){var hash=0;for(var i=0;i<name.length;i++){hash=(hash<<5)-hash+name.charCodeAt(i)|0}return(parentid+hash>>>0)%FS.nameTable.length},hashAddNode(node){var hash=FS.hashName(node.parent.id,node.name);node.name_next=FS.nameTable[hash];FS.nameTable[hash]=node},hashRemoveNode(node){var hash=FS.hashName(node.parent.id,node.name);if(FS.nameTable[hash]===node){FS.nameTable[hash]=node.name_next}else{var current=FS.nameTable[hash];while(current){if(current.name_next===node){current.name_next=node.name_next;break}current=current.name_next}}},lookupNode(parent,name){var errCode=FS.mayLookup(parent);if(errCode){throw new FS.ErrnoError(errCode)}var hash=FS.hashName(parent.id,name);for(var node=FS.nameTable[hash];node;node=node.name_next){var nodeName=node.name;if(node.parent.id===parent.id&&nodeName===name){return node}}return FS.lookup(parent,name)},createNode(parent,name,mode,rdev){var node=new FS.FSNode(parent,name,mode,rdev);FS.hashAddNode(node);return node},destroyNode(node){FS.hashRemoveNode(node)},isRoot(node){return node===node.parent},isMountpoint(node){return!!node.mounted},isFile(mode){return(mode&61440)===32768},isDir(mode){return(mode&61440)===16384},isLink(mode){return(mode&61440)===40960},isChrdev(mode){return(mode&61440)===8192},isBlkdev(mode){return(mode&61440)===24576},isFIFO(mode){return(mode&61440)===4096},isSocket(mode){return(mode&49152)===49152},flagsToPermissionString(flag){var perms=["r","w","rw"][flag&3];if(flag&512){perms+="w"}return perms},nodePermissions(node,perms){if(FS.ignorePermissions){return 0}if(perms.includes("r")&&!(node.mode&292)){return 2}else if(perms.includes("w")&&!(node.mode&146)){return 2}else if(perms.includes("x")&&!(node.mode&73)){return 2}return 0},mayLookup(dir){if(!FS.isDir(dir.mode))return 54;var errCode=FS.nodePermissions(dir,"x");if(errCode)return errCode;if(!dir.node_ops.lookup)return 2;return 0},mayCreate(dir,name){if(!FS.isDir(dir.mode)){return 54}try{var node=FS.lookupNode(dir,name);return 20}catch(e){}return FS.nodePermissions(dir,"wx")},mayDelete(dir,name,isdir){var node;try{node=FS.lookupNode(dir,name)}catch(e){return e.errno}var errCode=FS.nodePermissions(dir,"wx");if(errCode){return errCode}if(isdir){if(!FS.isDir(node.mode)){return 54}if(FS.isRoot(node)||FS.getPath(node)===FS.cwd()){return 10}}else{if(FS.isDir(node.mode)){return 31}}return 0},mayOpen(node,flags){if(!node){return 44}if(FS.isLink(node.mode)){return 32}else if(FS.isDir(node.mode)){if(FS.flagsToPermissionString(flags)!=="r"||flags&(512|64)){return 31}}return FS.nodePermissions(node,FS.flagsToPermissionString(flags))},checkOpExists(op,err){if(!op){throw new FS.ErrnoError(err)}return op},MAX_OPEN_FDS:4096,nextfd(){for(var fd=0;fd<=FS.MAX_OPEN_FDS;fd++){if(!FS.streams[fd]){return fd}}throw new FS.ErrnoError(33)},getStreamChecked(fd){var stream=FS.getStream(fd);if(!stream){throw new FS.ErrnoError(8)}return stream},getStream:fd=>FS.streams[fd],createStream(stream,fd=-1){stream=Object.assign(new FS.FSStream,stream);if(fd==-1){fd=FS.nextfd()}stream.fd=fd;FS.streams[fd]=stream;return stream},closeStream(fd){FS.streams[fd]=null},dupStream(origStream,fd=-1){var stream=FS.createStream(origStream,fd);stream.stream_ops?.dup?.(stream);return stream},doSetAttr(stream,node,attr){var setattr=stream?.stream_ops.setattr;var arg=setattr?stream:node;setattr??=node.node_ops.setattr;FS.checkOpExists(setattr,63);setattr(arg,attr)},chrdev_stream_ops:{open(stream){var device=FS.getDevice(stream.node.rdev);stream.stream_ops=device.stream_ops;stream.stream_ops.open?.(stream)},llseek(){throw new FS.ErrnoError(70)}},major:dev=>dev>>8,minor:dev=>dev&255,makedev:(ma,mi)=>ma<<8|mi,registerDevice(dev,ops){FS.devices[dev]={stream_ops:ops}},getDevice:dev=>FS.devices[dev],getMounts(mount){var mounts=[];var check=[mount];while(check.length){var m=check.pop();mounts.push(m);check.push(...m.mounts)}return mounts},syncfs(populate,callback){if(typeof populate=="function"){callback=populate;populate=false}FS.syncFSRequests++;if(FS.syncFSRequests>1){err(`warning: ${FS.syncFSRequests} FS.syncfs operations in flight at once, probably just doing extra work`)}var mounts=FS.getMounts(FS.root.mount);var completed=0;function doCallback(errCode){FS.syncFSRequests--;return callback(errCode)}function done(errCode){if(errCode){if(!done.errored){done.errored=true;return doCallback(errCode)}return}if(++completed>=mounts.length){doCallback(null)}}for(var mount of mounts){if(mount.type.syncfs){mount.type.syncfs(mount,populate,done)}else{done(null)}}},mount(type,opts,mountpoint){var root=mountpoint==="/";var pseudo=!mountpoint;var node;if(root&&FS.root){throw new FS.ErrnoError(10)}else if(!root&&!pseudo){var lookup=FS.lookupPath(mountpoint,{follow_mount:false});mountpoint=lookup.path;node=lookup.node;if(FS.isMountpoint(node)){throw new FS.ErrnoError(10)}if(!FS.isDir(node.mode)){throw new FS.ErrnoError(54)}}var mount={type,opts,mountpoint,mounts:[]};var mountRoot=type.mount(mount);mountRoot.mount=mount;mount.root=mountRoot;if(root){FS.root=mountRoot}else if(node){node.mounted=mount;if(node.mount){node.mount.mounts.push(mount)}}return mountRoot},unmount(mountpoint){var lookup=FS.lookupPath(mountpoint,{follow_mount:false});if(!FS.isMountpoint(lookup.node)){throw new FS.ErrnoError(28)}var node=lookup.node;var mount=node.mounted;var mounts=FS.getMounts(mount);for(var[hash,current]of Object.entries(FS.nameTable)){while(current){var next=current.name_next;if(mounts.includes(current.mount)){FS.destroyNode(current)}current=next}}node.mounted=null;var idx=node.mount.mounts.indexOf(mount);node.mount.mounts.splice(idx,1)},lookup(parent,name){return parent.node_ops.lookup(parent,name)},mknod(path,mode,dev){var lookup=FS.lookupPath(path,{parent:true});var parent=lookup.node;var name=PATH.basename(path);if(!name){throw new FS.ErrnoError(28)}if(name==="."||name===".."){throw new FS.ErrnoError(20)}var errCode=FS.mayCreate(parent,name);if(errCode){throw new FS.ErrnoError(errCode)}if(!parent.node_ops.mknod){throw new FS.ErrnoError(63)}return parent.node_ops.mknod(parent,name,mode,dev)},statfs(path){return FS.statfsNode(FS.lookupPath(path,{follow:true}).node)},statfsStream(stream){return FS.statfsNode(stream.node)},statfsNode(node){var rtn={bsize:4096,frsize:4096,blocks:1e6,bfree:5e5,bavail:5e5,files:FS.nextInode,ffree:FS.nextInode-1,fsid:42,flags:2,namelen:255};if(node.node_ops.statfs){Object.assign(rtn,node.node_ops.statfs(node.mount.opts.root))}return rtn},create(path,mode=438){mode&=4095;mode|=32768;return FS.mknod(path,mode,0)},mkdir(path,mode=511){mode&=511|512;mode|=16384;return FS.mknod(path,mode,0)},mkdirTree(path,mode){var dirs=path.split("/");var d="";for(var dir of dirs){if(!dir)continue;if(d||PATH.isAbs(path))d+="/";d+=dir;try{FS.mkdir(d,mode)}catch(e){if(e.errno!=20)throw e}}},mkdev(path,mode,dev){if(typeof dev=="undefined"){dev=mode;mode=438}mode|=8192;return FS.mknod(path,mode,dev)},symlink(oldpath,newpath){if(!PATH_FS.resolve(oldpath)){throw new FS.ErrnoError(44)}var lookup=FS.lookupPath(newpath,{parent:true});var parent=lookup.node;if(!parent){throw new FS.ErrnoError(44)}var newname=PATH.basename(newpath);var errCode=FS.mayCreate(parent,newname);if(errCode){throw new FS.ErrnoError(errCode)}if(!parent.node_ops.symlink){throw new FS.ErrnoError(63)}return parent.node_ops.symlink(parent,newname,oldpath)},rename(old_path,new_path){var old_dirname=PATH.dirname(old_path);var new_dirname=PATH.dirname(new_path);var old_name=PATH.basename(old_path);var new_name=PATH.basename(new_path);var lookup,old_dir,new_dir;lookup=FS.lookupPath(old_path,{parent:true});old_dir=lookup.node;lookup=FS.lookupPath(new_path,{parent:true});new_dir=lookup.node;if(!old_dir||!new_dir)throw new FS.ErrnoError(44);if(old_dir.mount!==new_dir.mount){throw new FS.ErrnoError(75)}var old_node=FS.lookupNode(old_dir,old_name);var relative=PATH_FS.relative(old_path,new_dirname);if(relative.charAt(0)!=="."){throw new FS.ErrnoError(28)}relative=PATH_FS.relative(new_path,old_dirname);if(relative.charAt(0)!=="."){throw new FS.ErrnoError(55)}var new_node;try{new_node=FS.lookupNode(new_dir,new_name)}catch(e){}if(old_node===new_node){return}var isdir=FS.isDir(old_node.mode);var errCode=FS.mayDelete(old_dir,old_name,isdir);if(errCode){throw new FS.ErrnoError(errCode)}errCode=new_node?FS.mayDelete(new_dir,new_name,isdir):FS.mayCreate(new_dir,new_name);if(errCode){throw new FS.ErrnoError(errCode)}if(!old_dir.node_ops.rename){throw new FS.ErrnoError(63)}if(FS.isMountpoint(old_node)||new_node&&FS.isMountpoint(new_node)){throw new FS.ErrnoError(10)}if(new_dir!==old_dir){errCode=FS.nodePermissions(old_dir,"w");if(errCode){throw new FS.ErrnoError(errCode)}}FS.hashRemoveNode(old_node);try{old_dir.node_ops.rename(old_node,new_dir,new_name);old_node.parent=new_dir}catch(e){throw e}finally{FS.hashAddNode(old_node)}},rmdir(path){var lookup=FS.lookupPath(path,{parent:true});var parent=lookup.node;var name=PATH.basename(path);var node=FS.lookupNode(parent,name);var errCode=FS.mayDelete(parent,name,true);if(errCode){throw new FS.ErrnoError(errCode)}if(!parent.node_ops.rmdir){throw new FS.ErrnoError(63)}if(FS.isMountpoint(node)){throw new FS.ErrnoError(10)}parent.node_ops.rmdir(parent,name);FS.destroyNode(node)},readdir(path){var lookup=FS.lookupPath(path,{follow:true});var node=lookup.node;var readdir=FS.checkOpExists(node.node_ops.readdir,54);return readdir(node)},unlink(path){var lookup=FS.lookupPath(path,{parent:true});var parent=lookup.node;if(!parent){throw new FS.ErrnoError(44)}var name=PATH.basename(path);var node=FS.lookupNode(parent,name);var errCode=FS.mayDelete(parent,name,false);if(errCode){throw new FS.ErrnoError(errCode)}if(!parent.node_ops.unlink){throw new FS.ErrnoError(63)}if(FS.isMountpoint(node)){throw new FS.ErrnoError(10)}parent.node_ops.unlink(parent,name);FS.destroyNode(node)},readlink(path){var lookup=FS.lookupPath(path);var link=lookup.node;if(!link){throw new FS.ErrnoError(44)}if(!link.node_ops.readlink){throw new FS.ErrnoError(28)}return link.node_ops.readlink(link)},stat(path,dontFollow){var lookup=FS.lookupPath(path,{follow:!dontFollow});var node=lookup.node;var getattr=FS.checkOpExists(node.node_ops.getattr,63);return getattr(node)},fstat(fd){var stream=FS.getStreamChecked(fd);var node=stream.node;var getattr=stream.stream_ops.getattr;var arg=getattr?stream:node;getattr??=node.node_ops.getattr;FS.checkOpExists(getattr,63);return getattr(arg)},lstat(path){return FS.stat(path,true)},doChmod(stream,node,mode,dontFollow){FS.doSetAttr(stream,node,{mode:mode&4095|node.mode&~4095,ctime:Date.now(),dontFollow})},chmod(path,mode,dontFollow){var node;if(typeof path=="string"){var lookup=FS.lookupPath(path,{follow:!dontFollow});node=lookup.node}else{node=path}FS.doChmod(null,node,mode,dontFollow)},lchmod(path,mode){FS.chmod(path,mode,true)},fchmod(fd,mode){var stream=FS.getStreamChecked(fd);FS.doChmod(stream,stream.node,mode,false)},doChown(stream,node,dontFollow){FS.doSetAttr(stream,node,{timestamp:Date.now(),dontFollow})},chown(path,uid,gid,dontFollow){var node;if(typeof path=="string"){var lookup=FS.lookupPath(path,{follow:!dontFollow});node=lookup.node}else{node=path}FS.doChown(null,node,dontFollow)},lchown(path,uid,gid){FS.chown(path,uid,gid,true)},fchown(fd,uid,gid){var stream=FS.getStreamChecked(fd);FS.doChown(stream,stream.node,false)},doTruncate(stream,node,len){if(FS.isDir(node.mode)){throw new FS.ErrnoError(31)}if(!FS.isFile(node.mode)){throw new FS.ErrnoError(28)}var errCode=FS.nodePermissions(node,"w");if(errCode){throw new FS.ErrnoError(errCode)}FS.doSetAttr(stream,node,{size:len,timestamp:Date.now()})},truncate(path,len){if(len<0){throw new FS.ErrnoError(28)}var node;if(typeof path=="string"){var lookup=FS.lookupPath(path,{follow:true});node=lookup.node}else{node=path}FS.doTruncate(null,node,len)},ftruncate(fd,len){var stream=FS.getStreamChecked(fd);if(len<0||(stream.flags&2097155)===0){throw new FS.ErrnoError(28)}FS.doTruncate(stream,stream.node,len)},utime(path,atime,mtime){var lookup=FS.lookupPath(path,{follow:true});var node=lookup.node;var setattr=FS.checkOpExists(node.node_ops.setattr,63);setattr(node,{atime,mtime})},open(path,flags,mode=438){if(path===""){throw new FS.ErrnoError(44)}flags=typeof flags=="string"?FS_modeStringToFlags(flags):flags;if(flags&64){mode=mode&4095|32768}else{mode=0}var node;var isDirPath;if(typeof path=="object"){node=path}else{isDirPath=path.endsWith("/");var lookup=FS.lookupPath(path,{follow:!(flags&131072),noent_okay:true});node=lookup.node;path=lookup.path}var created=false;if(flags&64){if(node){if(flags&128){throw new FS.ErrnoError(20)}}else if(isDirPath){throw new FS.ErrnoError(31)}else{node=FS.mknod(path,mode|511,0);created=true}}if(!node){throw new FS.ErrnoError(44)}if(FS.isChrdev(node.mode)){flags&=~512}if(flags&65536&&!FS.isDir(node.mode)){throw new FS.ErrnoError(54)}if(!created){var errCode=FS.mayOpen(node,flags);if(errCode){throw new FS.ErrnoError(errCode)}}if(flags&512&&!created){FS.truncate(node,0)}flags&=~(128|512|131072);var stream=FS.createStream({node,path:FS.getPath(node),flags,seekable:true,position:0,stream_ops:node.stream_ops,ungotten:[],error:false});if(stream.stream_ops.open){stream.stream_ops.open(stream)}if(created){FS.chmod(node,mode&511)}if(Module["logReadFiles"]&&!(flags&1)){if(!(path in FS.readFiles)){FS.readFiles[path]=1}}return stream},close(stream){if(FS.isClosed(stream)){throw new FS.ErrnoError(8)}if(stream.getdents)stream.getdents=null;try{if(stream.stream_ops.close){stream.stream_ops.close(stream)}}catch(e){throw e}finally{FS.closeStream(stream.fd)}stream.fd=null},isClosed(stream){return stream.fd===null},llseek(stream,offset,whence){if(FS.isClosed(stream)){throw new FS.ErrnoError(8)}if(!stream.seekable||!stream.stream_ops.llseek){throw new FS.ErrnoError(70)}if(whence!=0&&whence!=1&&whence!=2){throw new FS.ErrnoError(28)}stream.position=stream.stream_ops.llseek(stream,offset,whence);stream.ungotten=[];return stream.position},read(stream,buffer,offset,length,position){if(length<0||position<0){throw new FS.ErrnoError(28)}if(FS.isClosed(stream)){throw new FS.ErrnoError(8)}if((stream.flags&2097155)===1){throw new FS.ErrnoError(8)}if(FS.isDir(stream.node.mode)){throw new FS.ErrnoError(31)}if(!stream.stream_ops.read){throw new FS.ErrnoError(28)}var seeking=typeof position!="undefined";if(!seeking){position=stream.position}else if(!stream.seekable){throw new FS.ErrnoError(70)}var bytesRead=stream.stream_ops.read(stream,buffer,offset,length,position);if(!seeking)stream.position+=bytesRead;return bytesRead},write(stream,buffer,offset,length,position,canOwn){if(length<0||position<0){throw new FS.ErrnoError(28)}if(FS.isClosed(stream)){throw new FS.ErrnoError(8)}if((stream.flags&2097155)===0){throw new FS.ErrnoError(8)}if(FS.isDir(stream.node.mode)){throw new FS.ErrnoError(31)}if(!stream.stream_ops.write){throw new FS.ErrnoError(28)}if(stream.seekable&&stream.flags&1024){FS.llseek(stream,0,2)}var seeking=typeof position!="undefined";if(!seeking){position=stream.position}else if(!stream.seekable){throw new FS.ErrnoError(70)}var bytesWritten=stream.stream_ops.write(stream,buffer,offset,length,position,canOwn);if(!seeking)stream.position+=bytesWritten;return bytesWritten},mmap(stream,length,position,prot,flags){if((prot&2)!==0&&(flags&2)===0&&(stream.flags&2097155)!==2){throw new FS.ErrnoError(2)}if((stream.flags&2097155)===1){throw new FS.ErrnoError(2)}if(!stream.stream_ops.mmap){throw new FS.ErrnoError(43)}if(!length){throw new FS.ErrnoError(28)}return stream.stream_ops.mmap(stream,length,position,prot,flags)},msync(stream,buffer,offset,length,mmapFlags){if(!stream.stream_ops.msync){return 0}return stream.stream_ops.msync(stream,buffer,offset,length,mmapFlags)},ioctl(stream,cmd,arg){if(!stream.stream_ops.ioctl){throw new FS.ErrnoError(59)}return stream.stream_ops.ioctl(stream,cmd,arg)},readFile(path,opts={}){opts.flags=opts.flags||0;opts.encoding=opts.encoding||"binary";if(opts.encoding!=="utf8"&&opts.encoding!=="binary"){abort(`Invalid encoding type "${opts.encoding}"`)}var stream=FS.open(path,opts.flags);var stat=FS.stat(path);var length=stat.size;var buf=new Uint8Array(length);FS.read(stream,buf,0,length,0);if(opts.encoding==="utf8"){buf=UTF8ArrayToString(buf)}FS.close(stream);return buf},writeFile(path,data,opts={}){opts.flags=opts.flags||577;var stream=FS.open(path,opts.flags,opts.mode);if(typeof data=="string"){data=new Uint8Array(intArrayFromString(data,true))}if(ArrayBuffer.isView(data)){FS.write(stream,data,0,data.byteLength,undefined,opts.canOwn)}else{abort("Unsupported data type")}FS.close(stream)},cwd:()=>FS.currentPath,chdir(path){var lookup=FS.lookupPath(path,{follow:true});if(lookup.node===null){throw new FS.ErrnoError(44)}if(!FS.isDir(lookup.node.mode)){throw new FS.ErrnoError(54)}var errCode=FS.nodePermissions(lookup.node,"x");if(errCode){throw new FS.ErrnoError(errCode)}FS.currentPath=lookup.path},createDefaultDirectories(){FS.mkdir("/tmp");FS.mkdir("/home");FS.mkdir("/home/web_user")},createDefaultDevices(){FS.mkdir("/dev");FS.registerDevice(FS.makedev(1,3),{read:()=>0,write:(stream,buffer,offset,length,pos)=>length,llseek:()=>0});FS.mkdev("/dev/null",FS.makedev(1,3));TTY.register(FS.makedev(5,0),TTY.default_tty_ops);TTY.register(FS.makedev(6,0),TTY.default_tty1_ops);FS.mkdev("/dev/tty",FS.makedev(5,0));FS.mkdev("/dev/tty1",FS.makedev(6,0));var randomBuffer=new Uint8Array(1024),randomLeft=0;var randomByte=()=>{if(randomLeft===0){randomFill(randomBuffer);randomLeft=randomBuffer.byteLength}return randomBuffer[--randomLeft]};FS.createDevice("/dev","random",randomByte);FS.createDevice("/dev","urandom",randomByte);FS.mkdir("/dev/shm");FS.mkdir("/dev/shm/tmp")},createSpecialDirectories(){FS.mkdir("/proc");var proc_self=FS.mkdir("/proc/self");FS.mkdir("/proc/self/fd");FS.mount({mount(){var node=FS.createNode(proc_self,"fd",16895,73);node.stream_ops={llseek:MEMFS.stream_ops.llseek};node.node_ops={lookup(parent,name){var fd=+name;var stream=FS.getStreamChecked(fd);var ret={parent:null,mount:{mountpoint:"fake"},node_ops:{readlink:()=>stream.path},id:fd+1};ret.parent=ret;return ret},readdir(){return Array.from(FS.streams.entries()).filter(([k,v])=>v).map(([k,v])=>k.toString())}};return node}},{},"/proc/self/fd")},createStandardStreams(input,output,error){if(input){FS.createDevice("/dev","stdin",input)}else{FS.symlink("/dev/tty","/dev/stdin")}if(output){FS.createDevice("/dev","stdout",null,output)}else{FS.symlink("/dev/tty","/dev/stdout")}if(error){FS.createDevice("/dev","stderr",null,error)}else{FS.symlink("/dev/tty1","/dev/stderr")}var stdin=FS.open("/dev/stdin",0);var stdout=FS.open("/dev/stdout",1);var stderr=FS.open("/dev/stderr",1)},staticInit(){FS.nameTable=new Array(4096);FS.mount(MEMFS,{},"/");FS.createDefaultDirectories();FS.createDefaultDevices();FS.createSpecialDirectories();FS.filesystems={MEMFS}},init(input,output,error){FS.initialized=true;input??=Module["stdin"];output??=Module["stdout"];error??=Module["stderr"];FS.createStandardStreams(input,output,error)},quit(){FS.initialized=false;for(var stream of FS.streams){if(stream){FS.close(stream)}}},findObject(path,dontResolveLastLink){var ret=FS.analyzePath(path,dontResolveLastLink);if(!ret.exists){return null}return ret.object},analyzePath(path,dontResolveLastLink){try{var lookup=FS.lookupPath(path,{follow:!dontResolveLastLink});path=lookup.path}catch(e){}var ret={isRoot:false,exists:false,error:0,name:null,path:null,object:null,parentExists:false,parentPath:null,parentObject:null};try{var lookup=FS.lookupPath(path,{parent:true});ret.parentExists=true;ret.parentPath=lookup.path;ret.parentObject=lookup.node;ret.name=PATH.basename(path);lookup=FS.lookupPath(path,{follow:!dontResolveLastLink});ret.exists=true;ret.path=lookup.path;ret.object=lookup.node;ret.name=lookup.node.name;ret.isRoot=lookup.path==="/"}catch(e){ret.error=e.errno}return ret},createPath(parent,path,canRead,canWrite){parent=typeof parent=="string"?parent:FS.getPath(parent);var parts=path.split("/").reverse();while(parts.length){var part=parts.pop();if(!part)continue;var current=PATH.join2(parent,part);try{FS.mkdir(current)}catch(e){if(e.errno!=20)throw e}parent=current}return current},createFile(parent,name,properties,canRead,canWrite){var path=PATH.join2(typeof parent=="string"?parent:FS.getPath(parent),name);var mode=FS_getMode(canRead,canWrite);return FS.create(path,mode)},createDataFile(parent,name,data,canRead,canWrite,canOwn){var path=name;if(parent){parent=typeof parent=="string"?parent:FS.getPath(parent);path=name?PATH.join2(parent,name):parent}var mode=FS_getMode(canRead,canWrite);var node=FS.create(path,mode);if(data){if(typeof data=="string"){var arr=new Array(data.length);for(var i=0,len=data.length;i<len;++i)arr[i]=data.charCodeAt(i);data=arr}FS.chmod(node,mode|146);var stream=FS.open(node,577);FS.write(stream,data,0,data.length,0,canOwn);FS.close(stream);FS.chmod(node,mode)}},createDevice(parent,name,input,output){var path=PATH.join2(typeof parent=="string"?parent:FS.getPath(parent),name);var mode=FS_getMode(!!input,!!output);FS.createDevice.major??=64;var dev=FS.makedev(FS.createDevice.major++,0);FS.registerDevice(dev,{open(stream){stream.seekable=false},close(stream){if(output?.buffer?.length){output(10)}},read(stream,buffer,offset,length,pos){var bytesRead=0;for(var i=0;i<length;i++){var result;try{result=input()}catch(e){throw new FS.ErrnoError(29)}if(result===undefined&&bytesRead===0){throw new FS.ErrnoError(6)}if(result===null||result===undefined)break;bytesRead++;buffer[offset+i]=result}if(bytesRead){stream.node.atime=Date.now()}return bytesRead},write(stream,buffer,offset,length,pos){for(var i=0;i<length;i++){try{output(buffer[offset+i])}catch(e){throw new FS.ErrnoError(29)}}if(length){stream.node.mtime=stream.node.ctime=Date.now()}return i}});return FS.mkdev(path,mode,dev)},forceLoadFile(obj){if(obj.isDevice||obj.isFolder||obj.link||obj.contents)return true;if(globalThis.XMLHttpRequest){abort("Lazy loading should have been performed (contents set) in createLazyFile, but it was not. Lazy loading only works in web workers. Use --embed-file or --preload-file in emcc on the main thread.")}else{try{obj.contents=readBinary(obj.url)}catch(e){throw new FS.ErrnoError(29)}}},createLazyFile(parent,name,url,canRead,canWrite){class LazyUint8Array{lengthKnown=false;chunks=[];get(idx){if(idx>this.length-1||idx<0){return undefined}var chunkOffset=idx%this.chunkSize;var chunkNum=idx/this.chunkSize|0;return this.getter(chunkNum)[chunkOffset]}setDataGetter(getter){this.getter=getter}cacheLength(){var xhr=new XMLHttpRequest;xhr.open("HEAD",url,false);xhr.send(null);if(!(xhr.status>=200&&xhr.status<300||xhr.status===304))abort("Couldn\'t load "+url+". Status: "+xhr.status);var datalength=Number(xhr.getResponseHeader("Content-length"));var header;var hasByteServing=(header=xhr.getResponseHeader("Accept-Ranges"))&&header==="bytes";var usesGzip=(header=xhr.getResponseHeader("Content-Encoding"))&&header==="gzip";var chunkSize=1024*1024;if(!hasByteServing)chunkSize=datalength;var doXHR=(from,to)=>{if(from>to)abort("invalid range ("+from+", "+to+") or no bytes requested!");if(to>datalength-1)abort("only "+datalength+" bytes available! programmer error!");var xhr=new XMLHttpRequest;xhr.open("GET",url,false);if(datalength!==chunkSize)xhr.setRequestHeader("Range","bytes="+from+"-"+to);xhr.responseType="arraybuffer";if(xhr.overrideMimeType){xhr.overrideMimeType("text/plain; charset=x-user-defined")}xhr.send(null);if(!(xhr.status>=200&&xhr.status<300||xhr.status===304))abort("Couldn\'t load "+url+". Status: "+xhr.status);if(xhr.response!==undefined){return new Uint8Array(xhr.response||[])}return intArrayFromString(xhr.responseText||"",true)};var lazyArray=this;lazyArray.setDataGetter(chunkNum=>{var start=chunkNum*chunkSize;var end=(chunkNum+1)*chunkSize-1;end=Math.min(end,datalength-1);if(typeof lazyArray.chunks[chunkNum]=="undefined"){lazyArray.chunks[chunkNum]=doXHR(start,end)}if(typeof lazyArray.chunks[chunkNum]=="undefined")abort("doXHR failed!");return lazyArray.chunks[chunkNum]});if(usesGzip||!datalength){chunkSize=datalength=1;datalength=this.getter(0).length;chunkSize=datalength;out("LazyFiles on gzip forces download of the whole file when length is accessed")}this._length=datalength;this._chunkSize=chunkSize;this.lengthKnown=true}get length(){if(!this.lengthKnown){this.cacheLength()}return this._length}get chunkSize(){if(!this.lengthKnown){this.cacheLength()}return this._chunkSize}}if(globalThis.XMLHttpRequest){if(!ENVIRONMENT_IS_WORKER)abort("Cannot do synchronous binary XHRs outside webworkers in modern browsers. Use --embed-file or --preload-file in emcc");var lazyArray=new LazyUint8Array;var properties={isDevice:false,contents:lazyArray}}else{var properties={isDevice:false,url}}var node=FS.createFile(parent,name,properties,canRead,canWrite);if(properties.contents){node.contents=properties.contents}else if(properties.url){node.contents=null;node.url=properties.url}Object.defineProperties(node,{usedBytes:{get:function(){return this.contents.length}}});var stream_ops={};for(const[key,fn]of Object.entries(node.stream_ops)){stream_ops[key]=(...args)=>{FS.forceLoadFile(node);return fn(...args)}}function writeChunks(stream,buffer,offset,length,position){var contents=stream.node.contents;if(position>=contents.length)return 0;var size=Math.min(contents.length-position,length);if(contents.slice){for(var i=0;i<size;i++){buffer[offset+i]=contents[position+i]}}else{for(var i=0;i<size;i++){buffer[offset+i]=contents.get(position+i)}}return size}stream_ops.read=(stream,buffer,offset,length,position)=>{FS.forceLoadFile(node);return writeChunks(stream,buffer,offset,length,position)};stream_ops.mmap=(stream,length,position,prot,flags)=>{FS.forceLoadFile(node);var ptr=mmapAlloc(length);if(!ptr){throw new FS.ErrnoError(48)}writeChunks(stream,(growMemViews(),HEAP8),ptr,length,position);return{ptr,allocated:true}};node.stream_ops=stream_ops;return node}};var UTF8ToString=(ptr,maxBytesToRead,ignoreNul)=>ptr?UTF8ArrayToString((growMemViews(),HEAPU8),ptr,maxBytesToRead,ignoreNul):"";var SYSCALLS={DEFAULT_POLLMASK:5,calculateAt(dirfd,path,allowEmpty){if(PATH.isAbs(path)){return path}var dir;if(dirfd===-100){dir=FS.cwd()}else{var dirstream=SYSCALLS.getStreamFromFD(dirfd);dir=dirstream.path}if(path.length==0){if(!allowEmpty){throw new FS.ErrnoError(44)}return dir}return dir+"/"+path},writeStat(buf,stat){(growMemViews(),HEAPU32)[buf/4]=stat.dev;(growMemViews(),HEAPU32)[(buf+4)/4]=stat.mode;(growMemViews(),HEAPU64)[(buf+8)/8]=BigInt(stat.nlink);(growMemViews(),HEAPU32)[(buf+16)/4]=stat.uid;(growMemViews(),HEAPU32)[(buf+20)/4]=stat.gid;(growMemViews(),HEAPU32)[(buf+24)/4]=stat.rdev;(growMemViews(),HEAP64)[(buf+32)/8]=BigInt(stat.size);(growMemViews(),HEAP32)[(buf+40)/4]=4096;(growMemViews(),HEAP32)[(buf+44)/4]=stat.blocks;var atime=stat.atime.getTime();var mtime=stat.mtime.getTime();var ctime=stat.ctime.getTime();(growMemViews(),HEAP64)[(buf+48)/8]=BigInt(Math.floor(atime/1e3));(growMemViews(),HEAPU64)[(buf+56)/8]=BigInt(atime%1e3*1e3*1e3);(growMemViews(),HEAP64)[(buf+64)/8]=BigInt(Math.floor(mtime/1e3));(growMemViews(),HEAPU64)[(buf+72)/8]=BigInt(mtime%1e3*1e3*1e3);(growMemViews(),HEAP64)[(buf+80)/8]=BigInt(Math.floor(ctime/1e3));(growMemViews(),HEAPU64)[(buf+88)/8]=BigInt(ctime%1e3*1e3*1e3);(growMemViews(),HEAP64)[(buf+96)/8]=BigInt(stat.ino);return 0},writeStatFs(buf,stats){(growMemViews(),HEAPU32)[(buf+8)/4]=stats.bsize;(growMemViews(),HEAPU32)[(buf+72)/4]=stats.bsize;(growMemViews(),HEAP64)[(buf+16)/8]=BigInt(stats.blocks);(growMemViews(),HEAP64)[(buf+24)/8]=BigInt(stats.bfree);(growMemViews(),HEAP64)[(buf+32)/8]=BigInt(stats.bavail);(growMemViews(),HEAP64)[(buf+40)/8]=BigInt(stats.files);(growMemViews(),HEAP64)[(buf+48)/8]=BigInt(stats.ffree);(growMemViews(),HEAPU32)[(buf+56)/4]=stats.fsid;(growMemViews(),HEAPU32)[(buf+80)/4]=stats.flags;(growMemViews(),HEAPU32)[(buf+64)/4]=stats.namelen},doMsync(addr,stream,len,flags,offset){if(!FS.isFile(stream.node.mode)){throw new FS.ErrnoError(43)}if(flags&2){return 0}var buffer=(growMemViews(),HEAPU8).slice(addr,addr+len);FS.msync(stream,buffer,offset,len,flags)},getStreamFromFD(fd){var stream=FS.getStreamChecked(fd);return stream},varargs:undefined,getStr(ptr){var ret=UTF8ToString(ptr);return ret}};function ___syscall_fcntl64(fd,cmd,varargs){if(ENVIRONMENT_IS_PTHREAD)return proxyToMainThread(3,0,1,fd,cmd,varargs);varargs=bigintToI53Checked(varargs);SYSCALLS.varargs=varargs;try{var stream=SYSCALLS.getStreamFromFD(fd);switch(cmd){case 0:{var arg=syscallGetVarargI();if(arg<0){return-28}while(FS.streams[arg]){arg++}var newStream;newStream=FS.dupStream(stream,arg);return newStream.fd}case 1:case 2:return 0;case 3:return stream.flags;case 4:{var arg=syscallGetVarargI();stream.flags|=arg;return 0}case 5:{var arg=syscallGetVarargP();var offset=0;(growMemViews(),HEAP16)[(arg+offset)/2]=2;return 0}case 6:case 7:return 0}return-28}catch(e){if(typeof FS=="undefined"||!(e.name==="ErrnoError"))throw e;return-e.errno}}function ___syscall_fstat64(fd,buf){if(ENVIRONMENT_IS_PTHREAD)return proxyToMainThread(4,0,1,fd,buf);buf=bigintToI53Checked(buf);try{return SYSCALLS.writeStat(buf,FS.fstat(fd))}catch(e){if(typeof FS=="undefined"||!(e.name==="ErrnoError"))throw e;return-e.errno}}var stringToUTF8=(str,outPtr,maxBytesToWrite)=>stringToUTF8Array(str,(growMemViews(),HEAPU8),outPtr,maxBytesToWrite);function ___syscall_getcwd(buf,size){if(ENVIRONMENT_IS_PTHREAD)return proxyToMainThread(5,0,1,buf,size);buf=bigintToI53Checked(buf);size=bigintToI53Checked(size);try{if(size===0)return-28;var cwd=FS.cwd();var cwdLengthInBytes=lengthBytesUTF8(cwd)+1;if(size<cwdLengthInBytes)return-68;stringToUTF8(cwd,buf,size);return cwdLengthInBytes}catch(e){if(typeof FS=="undefined"||!(e.name==="ErrnoError"))throw e;return-e.errno}}function ___syscall_getdents64(fd,dirp,count){if(ENVIRONMENT_IS_PTHREAD)return proxyToMainThread(6,0,1,fd,dirp,count);dirp=bigintToI53Checked(dirp);count=bigintToI53Checked(count);try{var stream=SYSCALLS.getStreamFromFD(fd);stream.getdents||=FS.readdir(stream.path);var struct_size=280;var pos=0;var off=FS.llseek(stream,0,1);var startIdx=Math.floor(off/struct_size);var endIdx=Math.min(stream.getdents.length,startIdx+Math.floor(count/struct_size));for(var idx=startIdx;idx<endIdx;idx++){var id;var type;var name=stream.getdents[idx];if(name==="."){id=stream.node.id;type=4}else if(name===".."){var lookup=FS.lookupPath(stream.path,{parent:true});id=lookup.node.id;type=4}else{var child;try{child=FS.lookupNode(stream.node,name)}catch(e){if(e?.errno===28){continue}throw e}id=child.id;type=FS.isChrdev(child.mode)?2:FS.isDir(child.mode)?4:FS.isLink(child.mode)?10:8}(growMemViews(),HEAP64)[(dirp+pos)/8]=BigInt(id);(growMemViews(),HEAP64)[(dirp+pos+8)/8]=BigInt((idx+1)*struct_size);(growMemViews(),HEAP16)[(dirp+pos+16)/2]=280;(growMemViews(),HEAP8)[dirp+pos+18]=type;stringToUTF8(name,dirp+pos+19,256);pos+=struct_size}FS.llseek(stream,idx*struct_size,0);return pos}catch(e){if(typeof FS=="undefined"||!(e.name==="ErrnoError"))throw e;return-e.errno}}function ___syscall_ioctl(fd,op,varargs){if(ENVIRONMENT_IS_PTHREAD)return proxyToMainThread(7,0,1,fd,op,varargs);varargs=bigintToI53Checked(varargs);SYSCALLS.varargs=varargs;try{var stream=SYSCALLS.getStreamFromFD(fd);switch(op){case 21509:{if(!stream.tty)return-59;return 0}case 21505:{if(!stream.tty)return-59;if(stream.tty.ops.ioctl_tcgets){var termios=stream.tty.ops.ioctl_tcgets(stream);var argp=syscallGetVarargP();(growMemViews(),HEAP32)[argp/4]=termios.c_iflag||0;(growMemViews(),HEAP32)[(argp+4)/4]=termios.c_oflag||0;(growMemViews(),HEAP32)[(argp+8)/4]=termios.c_cflag||0;(growMemViews(),HEAP32)[(argp+12)/4]=termios.c_lflag||0;for(var i=0;i<32;i++){(growMemViews(),HEAP8)[argp+i+17]=termios.c_cc[i]||0}return 0}return 0}case 21510:case 21511:case 21512:{if(!stream.tty)return-59;return 0}case 21506:case 21507:case 21508:{if(!stream.tty)return-59;if(stream.tty.ops.ioctl_tcsets){var argp=syscallGetVarargP();var c_iflag=(growMemViews(),HEAP32)[argp/4];var c_oflag=(growMemViews(),HEAP32)[(argp+4)/4];var c_cflag=(growMemViews(),HEAP32)[(argp+8)/4];var c_lflag=(growMemViews(),HEAP32)[(argp+12)/4];var c_cc=[];for(var i=0;i<32;i++){c_cc.push((growMemViews(),HEAP8)[argp+i+17])}return stream.tty.ops.ioctl_tcsets(stream.tty,op,{c_iflag,c_oflag,c_cflag,c_lflag,c_cc})}return 0}case 21519:{if(!stream.tty)return-59;var argp=syscallGetVarargP();(growMemViews(),HEAP32)[argp/4]=0;return 0}case 21520:{if(!stream.tty)return-59;return-28}case 21537:case 21531:{var argp=syscallGetVarargP();return FS.ioctl(stream,op,argp)}case 21523:{if(!stream.tty)return-59;if(stream.tty.ops.ioctl_tiocgwinsz){var winsize=stream.tty.ops.ioctl_tiocgwinsz(stream.tty);var argp=syscallGetVarargP();(growMemViews(),HEAP16)[argp/2]=winsize[0];(growMemViews(),HEAP16)[(argp+2)/2]=winsize[1]}return 0}case 21524:{if(!stream.tty)return-59;return 0}case 21515:{if(!stream.tty)return-59;return 0}default:return-28}}catch(e){if(typeof FS=="undefined"||!(e.name==="ErrnoError"))throw e;return-e.errno}}function ___syscall_lstat64(path,buf){if(ENVIRONMENT_IS_PTHREAD)return proxyToMainThread(8,0,1,path,buf);path=bigintToI53Checked(path);buf=bigintToI53Checked(buf);try{path=SYSCALLS.getStr(path);return SYSCALLS.writeStat(buf,FS.lstat(path))}catch(e){if(typeof FS=="undefined"||!(e.name==="ErrnoError"))throw e;return-e.errno}}function ___syscall_newfstatat(dirfd,path,buf,flags){if(ENVIRONMENT_IS_PTHREAD)return proxyToMainThread(9,0,1,dirfd,path,buf,flags);path=bigintToI53Checked(path);buf=bigintToI53Checked(buf);try{path=SYSCALLS.getStr(path);var nofollow=flags&256;var allowEmpty=flags&4096;flags=flags&~6400;path=SYSCALLS.calculateAt(dirfd,path,allowEmpty);return SYSCALLS.writeStat(buf,nofollow?FS.lstat(path):FS.stat(path))}catch(e){if(typeof FS=="undefined"||!(e.name==="ErrnoError"))throw e;return-e.errno}}function ___syscall_openat(dirfd,path,flags,varargs){if(ENVIRONMENT_IS_PTHREAD)return proxyToMainThread(10,0,1,dirfd,path,flags,varargs);path=bigintToI53Checked(path);varargs=bigintToI53Checked(varargs);SYSCALLS.varargs=varargs;try{path=SYSCALLS.getStr(path);path=SYSCALLS.calculateAt(dirfd,path);var mode=varargs?syscallGetVarargI():0;return FS.open(path,flags,mode).fd}catch(e){if(typeof FS=="undefined"||!(e.name==="ErrnoError"))throw e;return-e.errno}}function ___syscall_stat64(path,buf){if(ENVIRONMENT_IS_PTHREAD)return proxyToMainThread(11,0,1,path,buf);path=bigintToI53Checked(path);buf=bigintToI53Checked(buf);try{path=SYSCALLS.getStr(path);return SYSCALLS.writeStat(buf,FS.stat(path))}catch(e){if(typeof FS=="undefined"||!(e.name==="ErrnoError"))throw e;return-e.errno}}var __abort_js=()=>abort("");function __emscripten_init_main_thread_js(tb){tb=bigintToI53Checked(tb);__emscripten_thread_init(tb,!ENVIRONMENT_IS_WORKER,1,!ENVIRONMENT_IS_WEB,5242880,false);PThread.threadInitTLS()}var handleException=e=>{if(e instanceof ExitStatus||e=="unwind"){return EXITSTATUS}quit_(1,e)};var maybeExit=()=>{if(!keepRuntimeAlive()){try{if(ENVIRONMENT_IS_PTHREAD){if(_pthread_self())__emscripten_thread_exit(EXITSTATUS);return}_exit(EXITSTATUS)}catch(e){handleException(e)}}};var callUserCallback=func=>{if(ABORT){return}try{func();maybeExit()}catch(e){handleException(e)}};function __emscripten_thread_mailbox_await(pthread_ptr){pthread_ptr=bigintToI53Checked(pthread_ptr);if(Atomics.waitAsync){var wait=Atomics.waitAsync((growMemViews(),HEAP32),pthread_ptr/4,pthread_ptr);wait.value.then(checkMailbox);var waitingAsync=pthread_ptr+228;Atomics.store((growMemViews(),HEAP32),waitingAsync/4,1)}}var checkMailbox=()=>callUserCallback(()=>{var pthread_ptr=_pthread_self();if(pthread_ptr){__emscripten_thread_mailbox_await(pthread_ptr);__emscripten_check_mailbox()}});function __emscripten_notify_mailbox_postmessage(targetThread,currThreadId){targetThread=bigintToI53Checked(targetThread);currThreadId=bigintToI53Checked(currThreadId);if(targetThread==currThreadId){setTimeout(checkMailbox)}else if(ENVIRONMENT_IS_PTHREAD){postMessage({targetThread,cmd:"checkMailbox"})}else{var worker=PThread.pthreads[targetThread];if(!worker){return}worker.postMessage({cmd:"checkMailbox"})}}var proxiedJSCallArgs=[];function __emscripten_receive_on_main_thread_js(funcIndex,emAsmAddr,callingThread,numCallArgs,args){emAsmAddr=bigintToI53Checked(emAsmAddr);callingThread=bigintToI53Checked(callingThread);args=bigintToI53Checked(args);numCallArgs/=2;proxiedJSCallArgs.length=numCallArgs;var b=args/8;for(var i=0;i<numCallArgs;i++){if((growMemViews(),HEAP64)[b+2*i]){proxiedJSCallArgs[i]=(growMemViews(),HEAP64)[b+2*i+1]}else{proxiedJSCallArgs[i]=(growMemViews(),HEAPF64)[b+2*i+1]}}var func=proxiedFunctionTable[funcIndex];PThread.currentProxiedOperationCallerThread=callingThread;var rtn=func(...proxiedJSCallArgs);PThread.currentProxiedOperationCallerThread=0;if(typeof rtn=="bigint"){rtn=bigintToI53Checked(rtn)}return rtn}function __emscripten_thread_cleanup(thread){thread=bigintToI53Checked(thread);if(!ENVIRONMENT_IS_PTHREAD)cleanupThread(thread);else postMessage({cmd:"cleanupThread",thread})}function __emscripten_thread_set_strongref(thread){thread=bigintToI53Checked(thread);if(ENVIRONMENT_IS_NODE){PThread.pthreads[thread].ref()}}var isLeapYear=year=>year%4===0&&(year%100!==0||year%400===0);var MONTH_DAYS_LEAP_CUMULATIVE=[0,31,60,91,121,152,182,213,244,274,305,335];var MONTH_DAYS_REGULAR_CUMULATIVE=[0,31,59,90,120,151,181,212,243,273,304,334];var ydayFromDate=date=>{var leap=isLeapYear(date.getFullYear());var monthDaysCumulative=leap?MONTH_DAYS_LEAP_CUMULATIVE:MONTH_DAYS_REGULAR_CUMULATIVE;var yday=monthDaysCumulative[date.getMonth()]+date.getDate()-1;return yday};function __localtime_js(time,tmPtr){time=bigintToI53Checked(time);tmPtr=bigintToI53Checked(tmPtr);var date=new Date(time*1e3);(growMemViews(),HEAP32)[tmPtr/4]=date.getSeconds();(growMemViews(),HEAP32)[(tmPtr+4)/4]=date.getMinutes();(growMemViews(),HEAP32)[(tmPtr+8)/4]=date.getHours();(growMemViews(),HEAP32)[(tmPtr+12)/4]=date.getDate();(growMemViews(),HEAP32)[(tmPtr+16)/4]=date.getMonth();(growMemViews(),HEAP32)[(tmPtr+20)/4]=date.getFullYear()-1900;(growMemViews(),HEAP32)[(tmPtr+24)/4]=date.getDay();var yday=ydayFromDate(date)|0;(growMemViews(),HEAP32)[(tmPtr+28)/4]=yday;(growMemViews(),HEAP64)[(tmPtr+40)/8]=BigInt(-(date.getTimezoneOffset()*60));var start=new Date(date.getFullYear(),0,1);var summerOffset=new Date(date.getFullYear(),6,1).getTimezoneOffset();var winterOffset=start.getTimezoneOffset();var dst=(summerOffset!=winterOffset&&date.getTimezoneOffset()==Math.min(winterOffset,summerOffset))|0;(growMemViews(),HEAP32)[(tmPtr+32)/4]=dst}function __mmap_js(len,prot,flags,fd,offset,allocated,addr){if(ENVIRONMENT_IS_PTHREAD)return proxyToMainThread(12,0,1,len,prot,flags,fd,offset,allocated,addr);len=bigintToI53Checked(len);offset=bigintToI53Checked(offset);allocated=bigintToI53Checked(allocated);addr=bigintToI53Checked(addr);try{var stream=SYSCALLS.getStreamFromFD(fd);var res=FS.mmap(stream,len,offset,prot,flags);var ptr=res.ptr;(growMemViews(),HEAP32)[allocated/4]=res.allocated;(growMemViews(),HEAPU64)[addr/8]=BigInt(ptr);return 0}catch(e){if(typeof FS=="undefined"||!(e.name==="ErrnoError"))throw e;return-e.errno}}function __munmap_js(addr,len,prot,flags,fd,offset){if(ENVIRONMENT_IS_PTHREAD)return proxyToMainThread(13,0,1,addr,len,prot,flags,fd,offset);addr=bigintToI53Checked(addr);len=bigintToI53Checked(len);offset=bigintToI53Checked(offset);try{var stream=SYSCALLS.getStreamFromFD(fd);if(prot&2){SYSCALLS.doMsync(addr,stream,len,flags,offset)}}catch(e){if(typeof FS=="undefined"||!(e.name==="ErrnoError"))throw e;return-e.errno}}var __tzset_js=function(timezone,daylight,std_name,dst_name){timezone=bigintToI53Checked(timezone);daylight=bigintToI53Checked(daylight);std_name=bigintToI53Checked(std_name);dst_name=bigintToI53Checked(dst_name);var currentYear=(new Date).getFullYear();var winter=new Date(currentYear,0,1);var summer=new Date(currentYear,6,1);var winterOffset=winter.getTimezoneOffset();var summerOffset=summer.getTimezoneOffset();var stdTimezoneOffset=Math.max(winterOffset,summerOffset);(growMemViews(),HEAPU64)[timezone/8]=BigInt(stdTimezoneOffset*60);(growMemViews(),HEAP32)[daylight/4]=Number(winterOffset!=summerOffset);var extractZone=timezoneOffset=>{var sign=timezoneOffset>=0?"-":"+";var absOffset=Math.abs(timezoneOffset);var hours=String(Math.floor(absOffset/60)).padStart(2,"0");var minutes=String(absOffset%60).padStart(2,"0");return`UTC${sign}${hours}${minutes}`};var winterName=extractZone(winterOffset);var summerName=extractZone(summerOffset);if(summerOffset<winterOffset){stringToUTF8(winterName,std_name,17);stringToUTF8(summerName,dst_name,17)}else{stringToUTF8(winterName,dst_name,17);stringToUTF8(summerName,std_name,17)}};var _emscripten_get_now=()=>performance.timeOrigin+performance.now();var _emscripten_date_now=()=>Date.now();var nowIsMonotonic=1;var checkWasiClock=clock_id=>clock_id>=0&&clock_id<=3;function _clock_time_get(clk_id,ignored_precision,ptime){ignored_precision=bigintToI53Checked(ignored_precision);ptime=bigintToI53Checked(ptime);if(!checkWasiClock(clk_id)){return 28}var now;if(clk_id===0){now=_emscripten_date_now()}else if(nowIsMonotonic){now=_emscripten_get_now()}else{return 52}var nsec=Math.round(now*1e3*1e3);(growMemViews(),HEAP64)[ptime/8]=BigInt(nsec);return 0}var _emscripten_check_blocking_allowed=()=>{};var runtimeKeepalivePush=()=>{runtimeKeepaliveCounter+=1};var _emscripten_exit_with_live_runtime=()=>{runtimeKeepalivePush();throw"unwind"};var jsStackTrace=()=>(new Error).stack.toString();var getCallstack=flags=>{var callstack=jsStackTrace();var lines=callstack.split("\\n");callstack="";var firefoxRe=new RegExp("\\\\s*(.*?)@(.*?):([0-9]+):([0-9]+)");var chromeRe=new RegExp("\\\\s*at (.*?) \\\\((.*):(.*):(.*)\\\\)");for(var line of lines){var symbolName="";var file="";var lineno=0;var column=0;var parts=chromeRe.exec(line);if(parts?.length==5){symbolName=parts[1];file=parts[2];lineno=parts[3];column=parts[4]}else{parts=firefoxRe.exec(line);if(parts?.length>=4){symbolName=parts[1];file=parts[2];lineno=parts[3];column=parts[4]|0}else{callstack+=line+"\\n";continue}}if(symbolName=="_emscripten_log"||symbolName=="_emscripten_get_callstack"){callstack="";continue}if(flags&24){if(flags&64){file=file.substring(file.replace(/\\\\/g,"/").lastIndexOf("/")+1)}callstack+=`    at ${symbolName} (${file}:${lineno}:${column})\\n`}}callstack=callstack.replace(/\\s+$/,"");return callstack};function _emscripten_get_callstack(flags,str,maxbytes){str=bigintToI53Checked(str);var callstack=getCallstack(flags);if(!str||maxbytes<=0){return lengthBytesUTF8(callstack)+1}var bytesWrittenExcludingNull=stringToUTF8(callstack,str,maxbytes);return bytesWrittenExcludingNull+1}var getHeapMax=()=>4294967296;var _emscripten_get_heap_max=()=>BigInt(getHeapMax());var _emscripten_has_asyncify=()=>2;var _emscripten_num_logical_cores=()=>ENVIRONMENT_IS_NODE?require("os").cpus().length:navigator["hardwareConcurrency"];var growMemory=size=>{var oldHeapSize=wasmMemory.buffer.byteLength;var pages=(size-oldHeapSize+65535)/65536|0;try{wasmMemory.grow(BigInt(pages));updateMemoryViews();return 1}catch(e){}};function _emscripten_resize_heap(requestedSize){requestedSize=bigintToI53Checked(requestedSize);var oldSize=(growMemViews(),HEAPU8).length;if(requestedSize<=oldSize){return false}var maxHeapSize=getHeapMax();if(requestedSize>maxHeapSize){return false}for(var cutDown=1;cutDown<=4;cutDown*=2){var overGrownHeapSize=oldSize*(1+.2/cutDown);overGrownHeapSize=Math.min(overGrownHeapSize,requestedSize+100663296);var newSize=Math.min(maxHeapSize,alignMemory(Math.max(requestedSize,overGrownHeapSize),65536));var replacement=growMemory(newSize);if(replacement){return true}}return false}var stringToUTF8OnStack=str=>{var size=lengthBytesUTF8(str)+1;var ret=stackAlloc(size);stringToUTF8(str,ret,size);return ret};var writeI53ToI64=(ptr,num)=>{(growMemViews(),HEAPU32)[ptr/4]=num;var lower=(growMemViews(),HEAPU32)[ptr/4];(growMemViews(),HEAPU32)[(ptr+4)/4]=(num-lower)/4294967296};var stringToNewUTF8=str=>{var size=lengthBytesUTF8(str)+1;var ret=_malloc(size);if(ret)stringToUTF8(str,ret,size);return ret};var readI53FromI64=ptr=>(growMemViews(),HEAPU32)[ptr/4]+(growMemViews(),HEAP32)[(ptr+4)/4]*4294967296;var WebGPU={Internals:{jsObjects:[],jsObjectInsert:(ptr,jsObject)=>{WebGPU.Internals.jsObjects[ptr]=jsObject},bufferOnUnmaps:[],futures:[],futureInsert:(futureId,promise)=>{WebGPU.Internals.futures[futureId]=new Promise(resolve=>promise.finally(()=>resolve(futureId)))}},getJsObject:ptr=>{if(!ptr)return undefined;return WebGPU.Internals.jsObjects[ptr]},importJsAdapter:(obj,parentPtr=0)=>{var ptr=_emwgpuCreateAdapter(parentPtr);WebGPU.Internals.jsObjects[ptr]=obj;return ptr},importJsBindGroup:(obj,parentPtr=0)=>{var ptr=_emwgpuCreateBindGroup(parentPtr);WebGPU.Internals.jsObjects[ptr]=obj;return ptr},importJsBindGroupLayout:(obj,parentPtr=0)=>{var ptr=_emwgpuCreateBindGroupLayout(parentPtr);WebGPU.Internals.jsObjects[ptr]=obj;return ptr},importJsBuffer:(buffer,parentPtr=0)=>{assert(buffer.mapState==="unmapped");var bufferPtr=_emwgpuCreateBuffer(parentPtr);WebGPU.Internals.jsObjectInsert(bufferPtr,buffer);return bufferPtr},importJsCommandBuffer:(obj,parentPtr=0)=>{var ptr=_emwgpuCreateCommandBuffer(parentPtr);WebGPU.Internals.jsObjects[ptr]=obj;return ptr},importJsCommandEncoder:(obj,parentPtr=0)=>{var ptr=_emwgpuCreateCommandEncoder(parentPtr);WebGPU.Internals.jsObjects[ptr]=obj;return ptr},importJsComputePassEncoder:(obj,parentPtr=0)=>{var ptr=_emwgpuCreateComputePassEncoder(parentPtr);WebGPU.Internals.jsObjects[ptr]=obj;return ptr},importJsComputePipeline:(obj,parentPtr=0)=>{var ptr=_emwgpuCreateComputePipeline(parentPtr);WebGPU.Internals.jsObjects[ptr]=obj;return ptr},importJsDevice:(device,parentPtr=0)=>{var queuePtr=_emwgpuCreateQueue(parentPtr);var devicePtr=_emwgpuCreateDevice(parentPtr,queuePtr);WebGPU.Internals.jsObjectInsert(queuePtr,device.queue);WebGPU.Internals.jsObjectInsert(devicePtr,device);return devicePtr},importJsExternalTexture:(obj,parentPtr=0)=>{var ptr=_emwgpuCreateExternalTexture(parentPtr);WebGPU.Internals.jsObjects[ptr]=obj;return ptr},importJsPipelineLayout:(obj,parentPtr=0)=>{var ptr=_emwgpuCreatePipelineLayout(parentPtr);WebGPU.Internals.jsObjects[ptr]=obj;return ptr},importJsQuerySet:(obj,parentPtr=0)=>{var ptr=_emwgpuCreateQuerySet(parentPtr);WebGPU.Internals.jsObjects[ptr]=obj;return ptr},importJsQueue:(obj,parentPtr=0)=>{var ptr=_emwgpuCreateQueue(parentPtr);WebGPU.Internals.jsObjects[ptr]=obj;return ptr},importJsRenderBundle:(obj,parentPtr=0)=>{var ptr=_emwgpuCreateRenderBundle(parentPtr);WebGPU.Internals.jsObjects[ptr]=obj;return ptr},importJsRenderBundleEncoder:(obj,parentPtr=0)=>{var ptr=_emwgpuCreateRenderBundleEncoder(parentPtr);WebGPU.Internals.jsObjects[ptr]=obj;return ptr},importJsRenderPassEncoder:(obj,parentPtr=0)=>{var ptr=_emwgpuCreateRenderPassEncoder(parentPtr);WebGPU.Internals.jsObjects[ptr]=obj;return ptr},importJsRenderPipeline:(obj,parentPtr=0)=>{var ptr=_emwgpuCreateRenderPipeline(parentPtr);WebGPU.Internals.jsObjects[ptr]=obj;return ptr},importJsSampler:(obj,parentPtr=0)=>{var ptr=_emwgpuCreateSampler(parentPtr);WebGPU.Internals.jsObjects[ptr]=obj;return ptr},importJsShaderModule:(obj,parentPtr=0)=>{var ptr=_emwgpuCreateShaderModule(parentPtr);WebGPU.Internals.jsObjects[ptr]=obj;return ptr},importJsSurface:(obj,parentPtr=0)=>{var ptr=_emwgpuCreateSurface(parentPtr);WebGPU.Internals.jsObjects[ptr]=obj;return ptr},importJsTexture:(obj,parentPtr=0)=>{var ptr=_emwgpuCreateTexture(parentPtr);WebGPU.Internals.jsObjects[ptr]=obj;return ptr},importJsTextureView:(obj,parentPtr=0)=>{var ptr=_emwgpuCreateTextureView(parentPtr);WebGPU.Internals.jsObjects[ptr]=obj;return ptr},errorCallback:(callback,type,message,userdata)=>{var sp=stackSave();var messagePtr=stringToUTF8OnStack(message);((a1,a2,a3)=>getWasmTableEntry(callback).call(null,a1,BigInt(a2),BigInt(a3)))(type,BigInt(messagePtr),userdata);stackRestore(sp)},iterateExtensions:(root,handlers)=>{for(var ptr=Number((growMemViews(),HEAPU64)[root/8]);ptr;ptr=Number((growMemViews(),HEAPU64)[ptr/8])){var sType=(growMemViews(),HEAP32)[(ptr+8)/4];var handler=handlers[sType](ptr)}},setStringView:(ptr,data,length)=>{(growMemViews(),HEAPU64)[ptr/8]=BigInt(data);(growMemViews(),HEAPU64)[(ptr+8)/8]=BigInt(length)},makeStringFromStringView:stringViewPtr=>{var ptr=Number((growMemViews(),HEAPU64)[stringViewPtr/8]);var length=Number((growMemViews(),HEAPU64)[(stringViewPtr+8)/8]);return UTF8ToString(ptr,length)},makeStringFromOptionalStringView:stringViewPtr=>{var ptr=Number((growMemViews(),HEAPU64)[stringViewPtr/8]);var length=Number((growMemViews(),HEAPU64)[(stringViewPtr+8)/8]);if(!ptr){if(length===0){return""}return undefined}return UTF8ToString(ptr,length)},makeColor:ptr=>({r:(growMemViews(),HEAPF64)[ptr/8],g:(growMemViews(),HEAPF64)[(ptr+8)/8],b:(growMemViews(),HEAPF64)[(ptr+16)/8],a:(growMemViews(),HEAPF64)[(ptr+24)/8]}),makeExtent3D:ptr=>({width:(growMemViews(),HEAPU32)[ptr/4],height:(growMemViews(),HEAPU32)[(ptr+4)/4],depthOrArrayLayers:(growMemViews(),HEAPU32)[(ptr+8)/4]}),makeOrigin3D:ptr=>({x:(growMemViews(),HEAPU32)[ptr/4],y:(growMemViews(),HEAPU32)[(ptr+4)/4],z:(growMemViews(),HEAPU32)[(ptr+8)/4]}),makeTexelCopyTextureInfo:ptr=>({texture:WebGPU.getJsObject(Number((growMemViews(),HEAPU64)[ptr/8])),mipLevel:(growMemViews(),HEAPU32)[(ptr+8)/4],origin:WebGPU.makeOrigin3D(ptr+12),aspect:WebGPU.TextureAspect[(growMemViews(),HEAP32)[(ptr+24)/4]]}),makeTexelCopyBufferLayout:ptr=>{var bytesPerRow=(growMemViews(),HEAPU32)[(ptr+8)/4];var rowsPerImage=(growMemViews(),HEAPU32)[(ptr+12)/4];return{offset:readI53FromI64(ptr),bytesPerRow:bytesPerRow===4294967295?undefined:bytesPerRow,rowsPerImage:rowsPerImage===4294967295?undefined:rowsPerImage}},makeTexelCopyBufferInfo:ptr=>{var layoutPtr=ptr+0;var bufferCopyView=WebGPU.makeTexelCopyBufferLayout(layoutPtr);bufferCopyView["buffer"]=WebGPU.getJsObject(Number((growMemViews(),HEAPU64)[(ptr+16)/8]));return bufferCopyView},makePassTimestampWrites:ptr=>{if(ptr===0)return undefined;return{querySet:WebGPU.getJsObject(Number((growMemViews(),HEAPU64)[(ptr+8)/8])),beginningOfPassWriteIndex:(growMemViews(),HEAPU32)[(ptr+16)/4],endOfPassWriteIndex:(growMemViews(),HEAPU32)[(ptr+20)/4]}},makePipelineConstants:(constantCount,constantsPtr)=>{if(!constantCount)return;var constants={};for(var i=0;i<constantCount;++i){var entryPtr=constantsPtr+32*i;var key=WebGPU.makeStringFromStringView(entryPtr+8);constants[key]=(growMemViews(),HEAPF64)[(entryPtr+24)/8]}return constants},makePipelineLayout:layoutPtr=>{if(!layoutPtr)return"auto";return WebGPU.getJsObject(layoutPtr)},makeComputeState:ptr=>{if(!ptr)return undefined;var desc={module:WebGPU.getJsObject(Number((growMemViews(),HEAPU64)[(ptr+8)/8])),constants:WebGPU.makePipelineConstants(Number((growMemViews(),HEAPU64)[(ptr+32)/8]),Number((growMemViews(),HEAPU64)[(ptr+40)/8])),entryPoint:WebGPU.makeStringFromOptionalStringView(ptr+16)};return desc},makeComputePipelineDesc:descriptor=>{var desc={label:WebGPU.makeStringFromOptionalStringView(descriptor+8),layout:WebGPU.makePipelineLayout(Number((growMemViews(),HEAPU64)[(descriptor+24)/8])),compute:WebGPU.makeComputeState(descriptor+32)};return desc},makeRenderPipelineDesc:descriptor=>{function makePrimitiveState(psPtr){if(!psPtr)return undefined;return{topology:WebGPU.PrimitiveTopology[(growMemViews(),HEAP32)[(psPtr+8)/4]],stripIndexFormat:WebGPU.IndexFormat[(growMemViews(),HEAP32)[(psPtr+12)/4]],frontFace:WebGPU.FrontFace[(growMemViews(),HEAP32)[(psPtr+16)/4]],cullMode:WebGPU.CullMode[(growMemViews(),HEAP32)[(psPtr+20)/4]],unclippedDepth:!!(growMemViews(),HEAPU32)[(psPtr+24)/4]}}function makeBlendComponent(bdPtr){if(!bdPtr)return undefined;return{operation:WebGPU.BlendOperation[(growMemViews(),HEAP32)[bdPtr/4]],srcFactor:WebGPU.BlendFactor[(growMemViews(),HEAP32)[(bdPtr+4)/4]],dstFactor:WebGPU.BlendFactor[(growMemViews(),HEAP32)[(bdPtr+8)/4]]}}function makeBlendState(bsPtr){if(!bsPtr)return undefined;return{alpha:makeBlendComponent(bsPtr+12),color:makeBlendComponent(bsPtr+0)}}function makeColorState(csPtr){var format=WebGPU.TextureFormat[(growMemViews(),HEAP32)[(csPtr+8)/4]];return format?{format,blend:makeBlendState(Number((growMemViews(),HEAPU64)[(csPtr+16)/8])),writeMask:(growMemViews(),HEAPU32)[(csPtr+24)/4]}:undefined}function makeColorStates(count,csArrayPtr){var states=[];for(var i=0;i<count;++i){states.push(makeColorState(csArrayPtr+32*i))}return states}function makeStencilStateFace(ssfPtr){return{compare:WebGPU.CompareFunction[(growMemViews(),HEAP32)[ssfPtr/4]],failOp:WebGPU.StencilOperation[(growMemViews(),HEAP32)[(ssfPtr+4)/4]],depthFailOp:WebGPU.StencilOperation[(growMemViews(),HEAP32)[(ssfPtr+8)/4]],passOp:WebGPU.StencilOperation[(growMemViews(),HEAP32)[(ssfPtr+12)/4]]}}function makeDepthStencilState(dssPtr){if(!dssPtr)return undefined;return{format:WebGPU.TextureFormat[(growMemViews(),HEAP32)[(dssPtr+8)/4]],depthWriteEnabled:!!(growMemViews(),HEAPU32)[(dssPtr+12)/4],depthCompare:WebGPU.CompareFunction[(growMemViews(),HEAP32)[(dssPtr+16)/4]],stencilFront:makeStencilStateFace(dssPtr+20),stencilBack:makeStencilStateFace(dssPtr+36),stencilReadMask:(growMemViews(),HEAPU32)[(dssPtr+52)/4],stencilWriteMask:(growMemViews(),HEAPU32)[(dssPtr+56)/4],depthBias:(growMemViews(),HEAP32)[(dssPtr+60)/4],depthBiasSlopeScale:(growMemViews(),HEAPF32)[(dssPtr+64)/4],depthBiasClamp:(growMemViews(),HEAPF32)[(dssPtr+68)/4]}}function makeVertexAttribute(vaPtr){return{format:WebGPU.VertexFormat[(growMemViews(),HEAP32)[(vaPtr+8)/4]],offset:readI53FromI64(vaPtr+16),shaderLocation:(growMemViews(),HEAPU32)[(vaPtr+24)/4]}}function makeVertexAttributes(count,vaArrayPtr){var vas=[];for(var i=0;i<count;++i){vas.push(makeVertexAttribute(vaArrayPtr+i*32))}return vas}function makeVertexBuffer(vbPtr){if(!vbPtr)return undefined;var stepMode=WebGPU.VertexStepMode[(growMemViews(),HEAP32)[(vbPtr+8)/4]];var attributeCount=Number((growMemViews(),HEAPU64)[(vbPtr+24)/8]);if(!stepMode&&!attributeCount){return null}return{arrayStride:readI53FromI64(vbPtr+16),stepMode,attributes:makeVertexAttributes(attributeCount,Number((growMemViews(),HEAPU64)[(vbPtr+32)/8]))}}function makeVertexBuffers(count,vbArrayPtr){if(!count)return undefined;var vbs=[];for(var i=0;i<count;++i){vbs.push(makeVertexBuffer(vbArrayPtr+i*40))}return vbs}function makeVertexState(viPtr){if(!viPtr)return undefined;var desc={module:WebGPU.getJsObject(Number((growMemViews(),HEAPU64)[(viPtr+8)/8])),constants:WebGPU.makePipelineConstants(Number((growMemViews(),HEAPU64)[(viPtr+32)/8]),Number((growMemViews(),HEAPU64)[(viPtr+40)/8])),buffers:makeVertexBuffers(Number((growMemViews(),HEAPU64)[(viPtr+48)/8]),Number((growMemViews(),HEAPU64)[(viPtr+56)/8])),entryPoint:WebGPU.makeStringFromOptionalStringView(viPtr+16)};return desc}function makeMultisampleState(msPtr){if(!msPtr)return undefined;return{count:(growMemViews(),HEAPU32)[(msPtr+8)/4],mask:(growMemViews(),HEAPU32)[(msPtr+12)/4],alphaToCoverageEnabled:!!(growMemViews(),HEAPU32)[(msPtr+16)/4]}}function makeFragmentState(fsPtr){if(!fsPtr)return undefined;var desc={module:WebGPU.getJsObject(Number((growMemViews(),HEAPU64)[(fsPtr+8)/8])),constants:WebGPU.makePipelineConstants(Number((growMemViews(),HEAPU64)[(fsPtr+32)/8]),Number((growMemViews(),HEAPU64)[(fsPtr+40)/8])),targets:makeColorStates(Number((growMemViews(),HEAPU64)[(fsPtr+48)/8]),Number((growMemViews(),HEAPU64)[(fsPtr+56)/8])),entryPoint:WebGPU.makeStringFromOptionalStringView(fsPtr+16)};return desc}var desc={label:WebGPU.makeStringFromOptionalStringView(descriptor+8),layout:WebGPU.makePipelineLayout(Number((growMemViews(),HEAPU64)[(descriptor+24)/8])),vertex:makeVertexState(descriptor+32),primitive:makePrimitiveState(descriptor+96),depthStencil:makeDepthStencilState(Number((growMemViews(),HEAPU64)[(descriptor+128)/8])),multisample:makeMultisampleState(descriptor+136),fragment:makeFragmentState(Number((growMemViews(),HEAPU64)[(descriptor+160)/8]))};return desc},fillLimitStruct:(limits,limitsOutPtr)=>{var nextInChainPtr=Number((growMemViews(),HEAPU64)[limitsOutPtr/8]);function setLimitValueU32(name,basePtr,limitOffset,fallbackValue=0){var limitValue=limits[name]??fallbackValue;(growMemViews(),HEAPU32)[(basePtr+limitOffset)/4]=limitValue}function setLimitValueU64(name,basePtr,limitOffset,fallbackValue=0){var limitValue=limits[name]??fallbackValue;writeI53ToI64(basePtr+limitOffset,limitValue)}setLimitValueU32("maxTextureDimension1D",limitsOutPtr,8);setLimitValueU32("maxTextureDimension2D",limitsOutPtr,12);setLimitValueU32("maxTextureDimension3D",limitsOutPtr,16);setLimitValueU32("maxTextureArrayLayers",limitsOutPtr,20);setLimitValueU32("maxBindGroups",limitsOutPtr,24);setLimitValueU32("maxBindGroupsPlusVertexBuffers",limitsOutPtr,28);setLimitValueU32("maxBindingsPerBindGroup",limitsOutPtr,32);setLimitValueU32("maxDynamicUniformBuffersPerPipelineLayout",limitsOutPtr,36);setLimitValueU32("maxDynamicStorageBuffersPerPipelineLayout",limitsOutPtr,40);setLimitValueU32("maxSampledTexturesPerShaderStage",limitsOutPtr,44);setLimitValueU32("maxSamplersPerShaderStage",limitsOutPtr,48);setLimitValueU32("maxStorageBuffersPerShaderStage",limitsOutPtr,52);setLimitValueU32("maxStorageTexturesPerShaderStage",limitsOutPtr,56);setLimitValueU32("maxUniformBuffersPerShaderStage",limitsOutPtr,60);setLimitValueU32("minUniformBufferOffsetAlignment",limitsOutPtr,80);setLimitValueU32("minStorageBufferOffsetAlignment",limitsOutPtr,84);setLimitValueU64("maxUniformBufferBindingSize",limitsOutPtr,64);setLimitValueU64("maxStorageBufferBindingSize",limitsOutPtr,72);setLimitValueU32("maxVertexBuffers",limitsOutPtr,88);setLimitValueU64("maxBufferSize",limitsOutPtr,96);setLimitValueU32("maxVertexAttributes",limitsOutPtr,104);setLimitValueU32("maxVertexBufferArrayStride",limitsOutPtr,108);setLimitValueU32("maxInterStageShaderVariables",limitsOutPtr,112);setLimitValueU32("maxColorAttachments",limitsOutPtr,116);setLimitValueU32("maxColorAttachmentBytesPerSample",limitsOutPtr,120);setLimitValueU32("maxComputeWorkgroupStorageSize",limitsOutPtr,124);setLimitValueU32("maxComputeInvocationsPerWorkgroup",limitsOutPtr,128);setLimitValueU32("maxComputeWorkgroupSizeX",limitsOutPtr,132);setLimitValueU32("maxComputeWorkgroupSizeY",limitsOutPtr,136);setLimitValueU32("maxComputeWorkgroupSizeZ",limitsOutPtr,140);setLimitValueU32("maxComputeWorkgroupsPerDimension",limitsOutPtr,144);setLimitValueU32("maxImmediateSize",limitsOutPtr,148);if(nextInChainPtr!==0){var sType=(growMemViews(),HEAP32)[(nextInChainPtr+8)/4];var compatibilityModeLimitsPtr=nextInChainPtr;setLimitValueU32("maxStorageBuffersInVertexStage",compatibilityModeLimitsPtr,16,limits.maxStorageBuffersPerShaderStage);setLimitValueU32("maxStorageBuffersInFragmentStage",compatibilityModeLimitsPtr,24,limits.maxStorageBuffersPerShaderStage);setLimitValueU32("maxStorageTexturesInVertexStage",compatibilityModeLimitsPtr,20,limits.maxStorageTexturesPerShaderStage);setLimitValueU32("maxStorageTexturesInFragmentStage",compatibilityModeLimitsPtr,28,limits.maxStorageTexturesPerShaderStage)}},fillAdapterInfoStruct:(info,infoStruct)=>{(growMemViews(),HEAPU32)[(infoStruct+88)/4]=info.subgroupMinSize;(growMemViews(),HEAPU32)[(infoStruct+92)/4]=info.subgroupMaxSize;var strs=info.vendor+info.architecture+info.device+info.description;var strPtr=stringToNewUTF8(strs);var vendorLen=lengthBytesUTF8(info.vendor);WebGPU.setStringView(infoStruct+8,strPtr,vendorLen);strPtr+=vendorLen;var architectureLen=lengthBytesUTF8(info.architecture);WebGPU.setStringView(infoStruct+24,strPtr,architectureLen);strPtr+=architectureLen;var deviceLen=lengthBytesUTF8(info.device);WebGPU.setStringView(infoStruct+40,strPtr,deviceLen);strPtr+=deviceLen;var descriptionLen=lengthBytesUTF8(info.description);WebGPU.setStringView(infoStruct+56,strPtr,descriptionLen);strPtr+=descriptionLen;(growMemViews(),HEAP32)[(infoStruct+72)/4]=2;var adapterType=info.isFallbackAdapter?3:4;(growMemViews(),HEAP32)[(infoStruct+76)/4]=adapterType;(growMemViews(),HEAPU32)[(infoStruct+80)/4]=0;(growMemViews(),HEAPU32)[(infoStruct+84)/4]=0},AddressMode:[,"clamp-to-edge","repeat","mirror-repeat"],BlendFactor:[,"zero","one","src","one-minus-src","src-alpha","one-minus-src-alpha","dst","one-minus-dst","dst-alpha","one-minus-dst-alpha","src-alpha-saturated","constant","one-minus-constant","src1","one-minus-src1","src1-alpha","one-minus-src1-alpha"],BlendOperation:[,"add","subtract","reverse-subtract","min","max"],BufferBindingType:[,,"uniform","storage","read-only-storage"],BufferMapState:[,"unmapped","pending","mapped"],CompareFunction:[,"never","less","equal","less-equal","greater","not-equal","greater-equal","always"],CompilationInfoRequestStatus:[,"success","callback-cancelled"],ComponentSwizzle:[,"0","1","r","g","b","a"],CompositeAlphaMode:[,"opaque","premultiplied","unpremultiplied","inherit"],CullMode:[,"none","front","back"],ErrorFilter:[,"validation","out-of-memory","internal"],FeatureLevel:[,"compatibility","core"],FeatureName:{1:"core-features-and-limits",2:"depth-clip-control",3:"depth32float-stencil8",4:"texture-compression-bc",5:"texture-compression-bc-sliced-3d",6:"texture-compression-etc2",7:"texture-compression-astc",8:"texture-compression-astc-sliced-3d",9:"timestamp-query",10:"indirect-first-instance",11:"shader-f16",12:"rg11b10ufloat-renderable",13:"bgra8unorm-storage",14:"float32-filterable",15:"float32-blendable",16:"clip-distances",17:"dual-source-blending",18:"subgroups",19:"texture-formats-tier1",20:"texture-formats-tier2",21:"primitive-index",22:"texture-component-swizzle",327692:"chromium-experimental-unorm16-texture-formats",327729:"chromium-experimental-multi-draw-indirect"},FilterMode:[,"nearest","linear"],FrontFace:[,"ccw","cw"],IndexFormat:[,"uint16","uint32"],InstanceFeatureName:[,"timed-wait-any","shader-source-spirv","multiple-devices-per-adapter"],LoadOp:[,"load","clear"],MipmapFilterMode:[,"nearest","linear"],OptionalBool:["false","true"],PowerPreference:[,"low-power","high-performance"],PredefinedColorSpace:[,"srgb","display-p3"],PrimitiveTopology:[,"point-list","line-list","line-strip","triangle-list","triangle-strip"],QueryType:[,"occlusion","timestamp"],SamplerBindingType:[,,"filtering","non-filtering","comparison"],Status:[,"success","error"],StencilOperation:[,"keep","zero","replace","invert","increment-clamp","decrement-clamp","increment-wrap","decrement-wrap"],StorageTextureAccess:[,,"write-only","read-only","read-write"],StoreOp:[,"store","discard"],SurfaceGetCurrentTextureStatus:[,"success-optimal","success-suboptimal","timeout","outdated","lost","error"],TextureAspect:[,"all","stencil-only","depth-only"],TextureDimension:[,"1d","2d","3d"],TextureFormat:[,"r8unorm","r8snorm","r8uint","r8sint","r16unorm","r16snorm","r16uint","r16sint","r16float","rg8unorm","rg8snorm","rg8uint","rg8sint","r32float","r32uint","r32sint","rg16unorm","rg16snorm","rg16uint","rg16sint","rg16float","rgba8unorm","rgba8unorm-srgb","rgba8snorm","rgba8uint","rgba8sint","bgra8unorm","bgra8unorm-srgb","rgb10a2uint","rgb10a2unorm","rg11b10ufloat","rgb9e5ufloat","rg32float","rg32uint","rg32sint","rgba16unorm","rgba16snorm","rgba16uint","rgba16sint","rgba16float","rgba32float","rgba32uint","rgba32sint","stencil8","depth16unorm","depth24plus","depth24plus-stencil8","depth32float","depth32float-stencil8","bc1-rgba-unorm","bc1-rgba-unorm-srgb","bc2-rgba-unorm","bc2-rgba-unorm-srgb","bc3-rgba-unorm","bc3-rgba-unorm-srgb","bc4-r-unorm","bc4-r-snorm","bc5-rg-unorm","bc5-rg-snorm","bc6h-rgb-ufloat","bc6h-rgb-float","bc7-rgba-unorm","bc7-rgba-unorm-srgb","etc2-rgb8unorm","etc2-rgb8unorm-srgb","etc2-rgb8a1unorm","etc2-rgb8a1unorm-srgb","etc2-rgba8unorm","etc2-rgba8unorm-srgb","eac-r11unorm","eac-r11snorm","eac-rg11unorm","eac-rg11snorm","astc-4x4-unorm","astc-4x4-unorm-srgb","astc-5x4-unorm","astc-5x4-unorm-srgb","astc-5x5-unorm","astc-5x5-unorm-srgb","astc-6x5-unorm","astc-6x5-unorm-srgb","astc-6x6-unorm","astc-6x6-unorm-srgb","astc-8x5-unorm","astc-8x5-unorm-srgb","astc-8x6-unorm","astc-8x6-unorm-srgb","astc-8x8-unorm","astc-8x8-unorm-srgb","astc-10x5-unorm","astc-10x5-unorm-srgb","astc-10x6-unorm","astc-10x6-unorm-srgb","astc-10x8-unorm","astc-10x8-unorm-srgb","astc-10x10-unorm","astc-10x10-unorm-srgb","astc-12x10-unorm","astc-12x10-unorm-srgb","astc-12x12-unorm","astc-12x12-unorm-srgb"],TextureSampleType:[,,"float","unfilterable-float","depth","sint","uint"],TextureViewDimension:[,"1d","2d","2d-array","cube","cube-array","3d"],ToneMappingMode:[,"standard","extended"],VertexFormat:[,"uint8","uint8x2","uint8x4","sint8","sint8x2","sint8x4","unorm8","unorm8x2","unorm8x4","snorm8","snorm8x2","snorm8x4","uint16","uint16x2","uint16x4","sint16","sint16x2","sint16x4","unorm16","unorm16x2","unorm16x4","snorm16","snorm16x2","snorm16x4","float16","float16x2","float16x4","float32","float32x2","float32x3","float32x4","uint32","uint32x2","uint32x3","uint32x4","sint32","sint32x2","sint32x3","sint32x4","unorm10-10-10-2","unorm8x4-bgra"],VertexStepMode:[,"vertex","instance"],WGSLLanguageFeatureName:[,"readonly_and_readwrite_storage_textures","packed_4x8_integer_dot_product","unrestricted_pointer_parameters","pointer_composite_access","uniform_buffer_standard_layout","subgroup_id","texture_and_sampler_let","subgroup_uniformity","texture_formats_tier1"]};var emwgpuStringToInt_DeviceLostReason={undefined:1,unknown:1,destroyed:2};var runtimeKeepalivePop=()=>{runtimeKeepaliveCounter-=1};function _emwgpuAdapterRequestDevice(adapterPtr,futureId,deviceLostFutureId,devicePtr,queuePtr,descriptor){adapterPtr=bigintToI53Checked(adapterPtr);futureId=bigintToI53Checked(futureId);deviceLostFutureId=bigintToI53Checked(deviceLostFutureId);devicePtr=bigintToI53Checked(devicePtr);queuePtr=bigintToI53Checked(queuePtr);descriptor=bigintToI53Checked(descriptor);var adapter=WebGPU.getJsObject(adapterPtr);var desc={};if(descriptor){var requiredFeatureCount=Number((growMemViews(),HEAPU64)[(descriptor+24)/8]);if(requiredFeatureCount){var requiredFeaturesPtr=Number((growMemViews(),HEAPU64)[(descriptor+32)/8]);desc["requiredFeatures"]=Array.from((growMemViews(),HEAPU32).subarray(requiredFeaturesPtr/4,(requiredFeaturesPtr+requiredFeatureCount*4)/4),feature=>WebGPU.FeatureName[feature])}var limitsPtr=Number((growMemViews(),HEAPU64)[(descriptor+40)/8]);if(limitsPtr){var nextInChainPtr=Number((growMemViews(),HEAPU64)[limitsPtr/8]);var requiredLimits={};function setLimitU32IfDefined(name,basePtr,limitOffset,ignoreIfZero=false){var ptr=basePtr+limitOffset;var value=(growMemViews(),HEAPU32)[ptr/4];if(value!=4294967295&&(!ignoreIfZero||value!=0)){requiredLimits[name]=value}}function setLimitU64IfDefined(name,basePtr,limitOffset){var ptr=basePtr+limitOffset;var limitPart1=(growMemViews(),HEAPU32)[ptr/4];var limitPart2=(growMemViews(),HEAPU32)[(ptr+4)/4];if(limitPart1!=4294967295||limitPart2!=4294967295){requiredLimits[name]=readI53FromI64(ptr)}}setLimitU32IfDefined("maxTextureDimension1D",limitsPtr,8);setLimitU32IfDefined("maxTextureDimension2D",limitsPtr,12);setLimitU32IfDefined("maxTextureDimension3D",limitsPtr,16);setLimitU32IfDefined("maxTextureArrayLayers",limitsPtr,20);setLimitU32IfDefined("maxBindGroups",limitsPtr,24);setLimitU32IfDefined("maxBindGroupsPlusVertexBuffers",limitsPtr,28);setLimitU32IfDefined("maxBindingsPerBindGroup",limitsPtr,32);setLimitU32IfDefined("maxDynamicUniformBuffersPerPipelineLayout",limitsPtr,36);setLimitU32IfDefined("maxDynamicStorageBuffersPerPipelineLayout",limitsPtr,40);setLimitU32IfDefined("maxSampledTexturesPerShaderStage",limitsPtr,44);setLimitU32IfDefined("maxSamplersPerShaderStage",limitsPtr,48);setLimitU32IfDefined("maxStorageBuffersPerShaderStage",limitsPtr,52);setLimitU32IfDefined("maxStorageTexturesPerShaderStage",limitsPtr,56);setLimitU32IfDefined("maxUniformBuffersPerShaderStage",limitsPtr,60);setLimitU32IfDefined("minUniformBufferOffsetAlignment",limitsPtr,80);setLimitU32IfDefined("minStorageBufferOffsetAlignment",limitsPtr,84);setLimitU64IfDefined("maxUniformBufferBindingSize",limitsPtr,64);setLimitU64IfDefined("maxStorageBufferBindingSize",limitsPtr,72);setLimitU32IfDefined("maxVertexBuffers",limitsPtr,88);setLimitU64IfDefined("maxBufferSize",limitsPtr,96);setLimitU32IfDefined("maxVertexAttributes",limitsPtr,104);setLimitU32IfDefined("maxVertexBufferArrayStride",limitsPtr,108);setLimitU32IfDefined("maxInterStageShaderVariables",limitsPtr,112);setLimitU32IfDefined("maxColorAttachments",limitsPtr,116);setLimitU32IfDefined("maxColorAttachmentBytesPerSample",limitsPtr,120);setLimitU32IfDefined("maxComputeWorkgroupStorageSize",limitsPtr,124);setLimitU32IfDefined("maxComputeInvocationsPerWorkgroup",limitsPtr,128);setLimitU32IfDefined("maxComputeWorkgroupSizeX",limitsPtr,132);setLimitU32IfDefined("maxComputeWorkgroupSizeY",limitsPtr,136);setLimitU32IfDefined("maxComputeWorkgroupSizeZ",limitsPtr,140);setLimitU32IfDefined("maxComputeWorkgroupsPerDimension",limitsPtr,144);setLimitU32IfDefined("maxImmediateSize",limitsPtr,148,true);if(nextInChainPtr!==0){var sType=(growMemViews(),HEAP32)[(nextInChainPtr+8)/4];var compatibilityModeLimitsPtr=nextInChainPtr;if("maxStorageBuffersInVertexStage"in GPUSupportedLimits.prototype){setLimitU32IfDefined("maxStorageBuffersInVertexStage",compatibilityModeLimitsPtr,16);setLimitU32IfDefined("maxStorageTexturesInVertexStage",compatibilityModeLimitsPtr,20);setLimitU32IfDefined("maxStorageBuffersInFragmentStage",compatibilityModeLimitsPtr,24);setLimitU32IfDefined("maxStorageTexturesInFragmentStage",compatibilityModeLimitsPtr,28)}}desc["requiredLimits"]=requiredLimits}var defaultQueuePtr=Number((growMemViews(),HEAPU64)[(descriptor+48)/8]);if(defaultQueuePtr){var defaultQueueDesc={label:WebGPU.makeStringFromOptionalStringView(defaultQueuePtr+8)};desc["defaultQueue"]=defaultQueueDesc}desc["label"]=WebGPU.makeStringFromOptionalStringView(descriptor+8)}runtimeKeepalivePush();WebGPU.Internals.futureInsert(futureId,adapter.requestDevice(desc).then(device=>{runtimeKeepalivePop();callUserCallback(()=>{WebGPU.Internals.jsObjectInsert(queuePtr,device.queue);WebGPU.Internals.jsObjectInsert(devicePtr,device);devicePtr=BigInt(devicePtr);WebGPU.Internals.futureInsert(deviceLostFutureId,device.lost.then(info=>{callUserCallback(()=>{device.onuncapturederror=ev=>{};var sp=stackSave();var messagePtr=stringToUTF8OnStack(info.message);_emwgpuOnDeviceLostCompleted(deviceLostFutureId,emwgpuStringToInt_DeviceLostReason[info.reason],BigInt(messagePtr));stackRestore(sp)})}));device.onuncapturederror=ev=>{var type=5;if(ev.error instanceof GPUValidationError)type=2;else if(ev.error instanceof GPUOutOfMemoryError)type=3;else if(ev.error instanceof GPUInternalError)type=4;var sp=stackSave();var messagePtr=stringToUTF8OnStack(ev.error.message);_emwgpuOnUncapturedError(BigInt(devicePtr),type,BigInt(messagePtr));stackRestore(sp)};_emwgpuOnRequestDeviceCompleted(futureId,1,BigInt(devicePtr),0n)})},ex=>{runtimeKeepalivePop();callUserCallback(()=>{var sp=stackSave();var messagePtr=stringToUTF8OnStack(ex.message);_emwgpuOnRequestDeviceCompleted(futureId,3,BigInt(devicePtr),BigInt(messagePtr));if(deviceLostFutureId){_emwgpuOnDeviceLostCompleted(deviceLostFutureId,4,BigInt(messagePtr))}stackRestore(sp)})}))}function _emwgpuBufferDestroy(bufferPtr){bufferPtr=bigintToI53Checked(bufferPtr);var buffer=WebGPU.getJsObject(bufferPtr);var onUnmap=WebGPU.Internals.bufferOnUnmaps[bufferPtr];if(onUnmap){for(var i=0;i<onUnmap.length;++i){onUnmap[i]()}delete WebGPU.Internals.bufferOnUnmaps[bufferPtr]}buffer.destroy()}var warnOnce=text=>{warnOnce.shown||={};if(!warnOnce.shown[text]){warnOnce.shown[text]=1;if(ENVIRONMENT_IS_NODE)text="warning: "+text;err(text)}};var _emwgpuBufferGetConstMappedRange=function(bufferPtr,offset,size){bufferPtr=bigintToI53Checked(bufferPtr);offset=bigintToI53Checked(offset);size=bigintToI53Checked(size);var ret=(()=>{var buffer=WebGPU.getJsObject(bufferPtr);if(size==-1)size=undefined;var mapped;try{mapped=buffer.getMappedRange(offset,size)}catch(ex){return 0n}var data=_memalign(16,mapped.byteLength);(growMemViews(),HEAPU8).set(new Uint8Array(mapped),data);WebGPU.Internals.bufferOnUnmaps[bufferPtr].push(()=>_free(data));return data})();return BigInt(ret)};var _emwgpuBufferMapAsync=function(bufferPtr,futureId,mode,offset,size){bufferPtr=bigintToI53Checked(bufferPtr);futureId=bigintToI53Checked(futureId);mode=bigintToI53Checked(mode);offset=bigintToI53Checked(offset);size=bigintToI53Checked(size);var buffer=WebGPU.getJsObject(bufferPtr);WebGPU.Internals.bufferOnUnmaps[bufferPtr]=[];if(size==-1)size=undefined;runtimeKeepalivePush();WebGPU.Internals.futureInsert(futureId,buffer.mapAsync(mode,offset,size).then(()=>{runtimeKeepalivePop();callUserCallback(()=>{_emwgpuOnMapAsyncCompleted(futureId,1,0n)})},ex=>{runtimeKeepalivePop();callUserCallback(()=>{var sp=stackSave();var messagePtr=stringToUTF8OnStack(ex.message);var status=ex.name==="AbortError"?4:ex.name==="OperationError"?3:0;_emwgpuOnMapAsyncCompleted(futureId,status,BigInt(messagePtr));delete WebGPU.Internals.bufferOnUnmaps[bufferPtr]})}))};function _emwgpuBufferUnmap(bufferPtr){bufferPtr=bigintToI53Checked(bufferPtr);var buffer=WebGPU.getJsObject(bufferPtr);var onUnmap=WebGPU.Internals.bufferOnUnmaps[bufferPtr];if(!onUnmap){return}for(var i=0;i<onUnmap.length;++i){onUnmap[i]()}delete WebGPU.Internals.bufferOnUnmaps[bufferPtr];buffer.unmap()}function _emwgpuDelete(ptr){ptr=bigintToI53Checked(ptr);delete WebGPU.Internals.jsObjects[ptr]}function _emwgpuDeviceCreateBuffer(devicePtr,descriptor,bufferPtr){devicePtr=bigintToI53Checked(devicePtr);descriptor=bigintToI53Checked(descriptor);bufferPtr=bigintToI53Checked(bufferPtr);var mappedAtCreation=!!(growMemViews(),HEAPU32)[(descriptor+40)/4];var desc={label:WebGPU.makeStringFromOptionalStringView(descriptor+8),usage:(growMemViews(),HEAPU32)[(descriptor+24)/4],size:readI53FromI64(descriptor+32),mappedAtCreation};var device=WebGPU.getJsObject(devicePtr);var buffer;try{buffer=device.createBuffer(desc)}catch(ex){return false}WebGPU.Internals.jsObjectInsert(bufferPtr,buffer);if(mappedAtCreation){WebGPU.Internals.bufferOnUnmaps[bufferPtr]=[]}return true}function _emwgpuDeviceCreateShaderModule(devicePtr,descriptor,shaderModulePtr){devicePtr=bigintToI53Checked(devicePtr);descriptor=bigintToI53Checked(descriptor);shaderModulePtr=bigintToI53Checked(shaderModulePtr);var nextInChainPtr=Number((growMemViews(),HEAPU64)[descriptor/8]);var sType=(growMemViews(),HEAP32)[(nextInChainPtr+8)/4];var desc={label:WebGPU.makeStringFromOptionalStringView(descriptor+8),code:""};switch(sType){case 2:{desc["code"]=WebGPU.makeStringFromStringView(nextInChainPtr+16);break}}var device=WebGPU.getJsObject(devicePtr);WebGPU.Internals.jsObjectInsert(shaderModulePtr,device.createShaderModule(desc))}var _emwgpuDeviceDestroy=devicePtr=>{const device=WebGPU.getJsObject(devicePtr);device.onuncapturederror=null;device.destroy()};function _emwgpuInstanceRequestAdapter(instancePtr,futureId,options,adapterPtr){instancePtr=bigintToI53Checked(instancePtr);futureId=bigintToI53Checked(futureId);options=bigintToI53Checked(options);adapterPtr=bigintToI53Checked(adapterPtr);var opts;if(options){opts={featureLevel:WebGPU.FeatureLevel[(growMemViews(),HEAP32)[(options+8)/4]],powerPreference:WebGPU.PowerPreference[(growMemViews(),HEAP32)[(options+12)/4]],forceFallbackAdapter:!!(growMemViews(),HEAPU32)[(options+16)/4]};var nextInChainPtr=Number((growMemViews(),HEAPU64)[options/8]);if(nextInChainPtr!==0){var sType=(growMemViews(),HEAP32)[(nextInChainPtr+8)/4];var webxrOptions=nextInChainPtr;opts.xrCompatible=!!(growMemViews(),HEAPU32)[(webxrOptions+16)/4]}}if(!("gpu"in navigator)){var sp=stackSave();var messagePtr=stringToUTF8OnStack("WebGPU not available on this browser (navigator.gpu is not available)");_emwgpuOnRequestAdapterCompleted(futureId,3,BigInt(adapterPtr),BigInt(messagePtr));stackRestore(sp);return}runtimeKeepalivePush();WebGPU.Internals.futureInsert(futureId,navigator.gpu.requestAdapter(opts).then(adapter=>{runtimeKeepalivePop();callUserCallback(()=>{if(adapter){WebGPU.Internals.jsObjectInsert(adapterPtr,adapter);_emwgpuOnRequestAdapterCompleted(futureId,1,BigInt(adapterPtr),0n)}else{var sp=stackSave();var messagePtr=stringToUTF8OnStack("WebGPU not available on this browser (requestAdapter returned null)");_emwgpuOnRequestAdapterCompleted(futureId,3,BigInt(adapterPtr),BigInt(messagePtr));stackRestore(sp)}})},ex=>{runtimeKeepalivePop();callUserCallback(()=>{var sp=stackSave();var messagePtr=stringToUTF8OnStack(ex.message);_emwgpuOnRequestAdapterCompleted(futureId,4,BigInt(adapterPtr),BigInt(messagePtr));stackRestore(sp)})}))}var _emwgpuQueueOnSubmittedWorkDone=function(queuePtr,futureId){queuePtr=bigintToI53Checked(queuePtr);futureId=bigintToI53Checked(futureId);var queue=WebGPU.getJsObject(queuePtr);runtimeKeepalivePush();WebGPU.Internals.futureInsert(futureId,queue.onSubmittedWorkDone().then(()=>{runtimeKeepalivePop();callUserCallback(()=>{_emwgpuOnWorkDoneCompleted(futureId,1)})}))};var _emwgpuWaitAny=function(futurePtr,futureCount,timeoutMSPtr){futurePtr=bigintToI53Checked(futurePtr);futureCount=bigintToI53Checked(futureCount);timeoutMSPtr=bigintToI53Checked(timeoutMSPtr);return Asyncify.handleAsync(async()=>{var promises=[];if(timeoutMSPtr){var timeoutMS=(growMemViews(),HEAP32)[timeoutMSPtr/4];promises.length=futureCount+1;promises[futureCount]=new Promise(resolve=>setTimeout(resolve,timeoutMS,0))}else{promises.length=futureCount}for(var i=0;i<futureCount;++i){var futureId=readI53FromI64(futurePtr+i*8);if(!(futureId in WebGPU.Internals.futures)){return futureId}promises[i]=WebGPU.Internals.futures[futureId]}const firstResolvedFuture=await Promise.race(promises);delete WebGPU.Internals.futures[firstResolvedFuture];return firstResolvedFuture})};_emwgpuWaitAny.isAsync=true;var ENV={};var getExecutableName=()=>thisProgram||"./this.program";var getEnvStrings=()=>{if(!getEnvStrings.strings){var lang=(typeof navigator=="object"&&navigator.language||"C").replace("-","_")+".UTF-8";var env={USER:"web_user",LOGNAME:"web_user",PATH:"/",PWD:"/",HOME:"/home/web_user",LANG:lang,_:getExecutableName()};for(var x in ENV){if(ENV[x]===undefined)delete env[x];else env[x]=ENV[x]}var strings=[];for(var x in env){strings.push(`${x}=${env[x]}`)}getEnvStrings.strings=strings}return getEnvStrings.strings};function _environ_get(__environ,environ_buf){if(ENVIRONMENT_IS_PTHREAD)return proxyToMainThread(14,0,1,__environ,environ_buf);__environ=bigintToI53Checked(__environ);environ_buf=bigintToI53Checked(environ_buf);var bufSize=0;var envp=0;for(var string of getEnvStrings()){var ptr=environ_buf+bufSize;(growMemViews(),HEAPU64)[(__environ+envp)/8]=BigInt(ptr);bufSize+=stringToUTF8(string,ptr,Infinity)+1;envp+=8}return 0}function _environ_sizes_get(penviron_count,penviron_buf_size){if(ENVIRONMENT_IS_PTHREAD)return proxyToMainThread(15,0,1,penviron_count,penviron_buf_size);penviron_count=bigintToI53Checked(penviron_count);penviron_buf_size=bigintToI53Checked(penviron_buf_size);var strings=getEnvStrings();(growMemViews(),HEAPU64)[penviron_count/8]=BigInt(strings.length);var bufSize=0;for(var string of strings){bufSize+=lengthBytesUTF8(string)+1}(growMemViews(),HEAPU64)[penviron_buf_size/8]=BigInt(bufSize);return 0}function _fd_close(fd){if(ENVIRONMENT_IS_PTHREAD)return proxyToMainThread(16,0,1,fd);try{var stream=SYSCALLS.getStreamFromFD(fd);FS.close(stream);return 0}catch(e){if(typeof FS=="undefined"||!(e.name==="ErrnoError"))throw e;return e.errno}}var doReadv=(stream,iov,iovcnt,offset)=>{var ret=0;for(var i=0;i<iovcnt;i++){var ptr=Number((growMemViews(),HEAPU64)[iov/8]);var len=Number((growMemViews(),HEAPU64)[(iov+8)/8]);iov+=16;var curr=FS.read(stream,(growMemViews(),HEAP8),ptr,len,offset);if(curr<0)return-1;ret+=curr;if(curr<len)break;if(typeof offset!="undefined"){offset+=curr}}return ret};function _fd_read(fd,iov,iovcnt,pnum){if(ENVIRONMENT_IS_PTHREAD)return proxyToMainThread(17,0,1,fd,iov,iovcnt,pnum);iov=bigintToI53Checked(iov);iovcnt=bigintToI53Checked(iovcnt);pnum=bigintToI53Checked(pnum);try{var stream=SYSCALLS.getStreamFromFD(fd);var num=doReadv(stream,iov,iovcnt);(growMemViews(),HEAPU64)[pnum/8]=BigInt(num);return 0}catch(e){if(typeof FS=="undefined"||!(e.name==="ErrnoError"))throw e;return e.errno}}function _fd_seek(fd,offset,whence,newOffset){if(ENVIRONMENT_IS_PTHREAD)return proxyToMainThread(18,0,1,fd,offset,whence,newOffset);offset=bigintToI53Checked(offset);newOffset=bigintToI53Checked(newOffset);try{if(isNaN(offset))return 61;var stream=SYSCALLS.getStreamFromFD(fd);FS.llseek(stream,offset,whence);(growMemViews(),HEAP64)[newOffset/8]=BigInt(stream.position);if(stream.getdents&&offset===0&&whence===0)stream.getdents=null;return 0}catch(e){if(typeof FS=="undefined"||!(e.name==="ErrnoError"))throw e;return e.errno}}var doWritev=(stream,iov,iovcnt,offset)=>{var ret=0;for(var i=0;i<iovcnt;i++){var ptr=Number((growMemViews(),HEAPU64)[iov/8]);var len=Number((growMemViews(),HEAPU64)[(iov+8)/8]);iov+=16;var curr=FS.write(stream,(growMemViews(),HEAP8),ptr,len,offset);if(curr<0)return-1;ret+=curr;if(curr<len){break}if(typeof offset!="undefined"){offset+=curr}}return ret};function _fd_write(fd,iov,iovcnt,pnum){if(ENVIRONMENT_IS_PTHREAD)return proxyToMainThread(19,0,1,fd,iov,iovcnt,pnum);iov=bigintToI53Checked(iov);iovcnt=bigintToI53Checked(iovcnt);pnum=bigintToI53Checked(pnum);try{var stream=SYSCALLS.getStreamFromFD(fd);var num=doWritev(stream,iov,iovcnt);(growMemViews(),HEAPU64)[pnum/8]=BigInt(num);return 0}catch(e){if(typeof FS=="undefined"||!(e.name==="ErrnoError"))throw e;return e.errno}}function _random_get(buffer,size){buffer=bigintToI53Checked(buffer);size=bigintToI53Checked(size);try{randomFill((growMemViews(),HEAPU8).subarray(buffer,buffer+size));return 0}catch(e){if(typeof FS=="undefined"||!(e.name==="ErrnoError"))throw e;return e.errno}}function _wgpuAdapterGetInfo(adapterPtr,info){adapterPtr=bigintToI53Checked(adapterPtr);info=bigintToI53Checked(info);var adapter=WebGPU.getJsObject(adapterPtr);WebGPU.fillAdapterInfoStruct(adapter.info,info);return 1}function _wgpuAdapterGetLimits(adapterPtr,limitsOutPtr){adapterPtr=bigintToI53Checked(adapterPtr);limitsOutPtr=bigintToI53Checked(limitsOutPtr);var adapter=WebGPU.getJsObject(adapterPtr);WebGPU.fillLimitStruct(adapter.limits,limitsOutPtr);return 1}function _wgpuAdapterHasFeature(adapterPtr,featureEnumValue){adapterPtr=bigintToI53Checked(adapterPtr);var adapter=WebGPU.getJsObject(adapterPtr);return adapter.features.has(WebGPU.FeatureName[featureEnumValue])}var _wgpuBufferGetSize=function(bufferPtr){bufferPtr=bigintToI53Checked(bufferPtr);var ret=(()=>{var buffer=WebGPU.getJsObject(bufferPtr);return buffer.size})();return BigInt(ret)};var _wgpuCommandEncoderBeginComputePass=function(encoderPtr,descriptor){encoderPtr=bigintToI53Checked(encoderPtr);descriptor=bigintToI53Checked(descriptor);var ret=(()=>{var desc;if(descriptor){desc={label:WebGPU.makeStringFromOptionalStringView(descriptor+8),timestampWrites:WebGPU.makePassTimestampWrites(Number((growMemViews(),HEAPU64)[(descriptor+24)/8]))}}var commandEncoder=WebGPU.getJsObject(encoderPtr);var ptr=_emwgpuCreateComputePassEncoder(0n);WebGPU.Internals.jsObjectInsert(ptr,commandEncoder.beginComputePass(desc));return ptr})();return BigInt(ret)};function _wgpuCommandEncoderCopyBufferToBuffer(encoderPtr,srcPtr,srcOffset,dstPtr,dstOffset,size){encoderPtr=bigintToI53Checked(encoderPtr);srcPtr=bigintToI53Checked(srcPtr);srcOffset=bigintToI53Checked(srcOffset);dstPtr=bigintToI53Checked(dstPtr);dstOffset=bigintToI53Checked(dstOffset);size=bigintToI53Checked(size);var commandEncoder=WebGPU.getJsObject(encoderPtr);var src=WebGPU.getJsObject(srcPtr);var dst=WebGPU.getJsObject(dstPtr);commandEncoder.copyBufferToBuffer(src,srcOffset,dst,dstOffset,size)}var _wgpuCommandEncoderFinish=function(encoderPtr,descriptor){encoderPtr=bigintToI53Checked(encoderPtr);descriptor=bigintToI53Checked(descriptor);var ret=(()=>{var commandEncoder=WebGPU.getJsObject(encoderPtr);var ptr=_emwgpuCreateCommandBuffer(0n);WebGPU.Internals.jsObjectInsert(ptr,commandEncoder.finish());return ptr})();return BigInt(ret)};function _wgpuComputePassEncoderDispatchWorkgroups(passPtr,x,y,z){passPtr=bigintToI53Checked(passPtr);var pass=WebGPU.getJsObject(passPtr);pass.dispatchWorkgroups(x,y,z)}function _wgpuComputePassEncoderEnd(passPtr){passPtr=bigintToI53Checked(passPtr);var pass=WebGPU.getJsObject(passPtr);pass.end()}function _wgpuComputePassEncoderSetBindGroup(passPtr,groupIndex,groupPtr,dynamicOffsetCount,dynamicOffsetsPtr){passPtr=bigintToI53Checked(passPtr);groupPtr=bigintToI53Checked(groupPtr);dynamicOffsetCount=bigintToI53Checked(dynamicOffsetCount);dynamicOffsetsPtr=bigintToI53Checked(dynamicOffsetsPtr);var pass=WebGPU.getJsObject(passPtr);var group=WebGPU.getJsObject(groupPtr);if(dynamicOffsetCount==0){pass.setBindGroup(groupIndex,group)}else{pass.setBindGroup(groupIndex,group,(growMemViews(),HEAPU32),dynamicOffsetsPtr/4,dynamicOffsetCount)}}function _wgpuComputePassEncoderSetPipeline(passPtr,pipelinePtr){passPtr=bigintToI53Checked(passPtr);pipelinePtr=bigintToI53Checked(pipelinePtr);var pass=WebGPU.getJsObject(passPtr);var pipeline=WebGPU.getJsObject(pipelinePtr);pass.setPipeline(pipeline)}var _wgpuComputePipelineGetBindGroupLayout=function(pipelinePtr,groupIndex){pipelinePtr=bigintToI53Checked(pipelinePtr);var ret=(()=>{var pipeline=WebGPU.getJsObject(pipelinePtr);var ptr=_emwgpuCreateBindGroupLayout(0n);WebGPU.Internals.jsObjectInsert(ptr,pipeline.getBindGroupLayout(groupIndex));return ptr})();return BigInt(ret)};var _wgpuDeviceCreateBindGroup=function(devicePtr,descriptor){devicePtr=bigintToI53Checked(devicePtr);descriptor=bigintToI53Checked(descriptor);var ret=(()=>{function makeEntry(entryPtr){var bufferPtr=Number((growMemViews(),HEAPU64)[(entryPtr+16)/8]);var samplerPtr=Number((growMemViews(),HEAPU64)[(entryPtr+40)/8]);var textureViewPtr=Number((growMemViews(),HEAPU64)[(entryPtr+48)/8]);var externalTexturePtr=0;WebGPU.iterateExtensions(entryPtr,{327681:ptr=>{externalTexturePtr=Number((growMemViews(),HEAPU64)[(ptr+16)/8])}});var resource;if(bufferPtr){var size=readI53FromI64(entryPtr+32);if(size==-1)size=undefined;resource={buffer:WebGPU.getJsObject(bufferPtr),offset:readI53FromI64(entryPtr+24),size}}else{resource=WebGPU.getJsObject(samplerPtr||textureViewPtr||externalTexturePtr)}return{binding:(growMemViews(),HEAPU32)[(entryPtr+8)/4],resource}}function makeEntries(count,entriesPtrs){var entries=[];for(var i=0;i<count;++i){entries.push(makeEntry(entriesPtrs+56*i))}return entries}var desc={label:WebGPU.makeStringFromOptionalStringView(descriptor+8),layout:WebGPU.getJsObject(Number((growMemViews(),HEAPU64)[(descriptor+24)/8])),entries:makeEntries(Number((growMemViews(),HEAPU64)[(descriptor+32)/8]),Number((growMemViews(),HEAPU64)[(descriptor+40)/8]))};var device=WebGPU.getJsObject(devicePtr);var ptr=_emwgpuCreateBindGroup(0n);WebGPU.Internals.jsObjectInsert(ptr,device.createBindGroup(desc));return ptr})();return BigInt(ret)};var _wgpuDeviceCreateCommandEncoder=function(devicePtr,descriptor){devicePtr=bigintToI53Checked(devicePtr);descriptor=bigintToI53Checked(descriptor);var ret=(()=>{var desc;if(descriptor){desc={label:WebGPU.makeStringFromOptionalStringView(descriptor+8)}}var device=WebGPU.getJsObject(devicePtr);var ptr=_emwgpuCreateCommandEncoder(0n);WebGPU.Internals.jsObjectInsert(ptr,device.createCommandEncoder(desc));return ptr})();return BigInt(ret)};var _wgpuDeviceCreateComputePipeline=function(devicePtr,descriptor){devicePtr=bigintToI53Checked(devicePtr);descriptor=bigintToI53Checked(descriptor);var ret=(()=>{var desc=WebGPU.makeComputePipelineDesc(descriptor);var device=WebGPU.getJsObject(devicePtr);var ptr=_emwgpuCreateComputePipeline(0n);WebGPU.Internals.jsObjectInsert(ptr,device.createComputePipeline(desc));return ptr})();return BigInt(ret)};function _wgpuInstanceHasWGSLLanguageFeature(instance,featureEnumValue){instance=bigintToI53Checked(instance);if(!("wgslLanguageFeatures"in navigator.gpu)){return false}return navigator.gpu.wgslLanguageFeatures.has(WebGPU.WGSLLanguageFeatureName[featureEnumValue])}var _wgpuQueueSubmit=function(queuePtr,commandCount,commands){queuePtr=bigintToI53Checked(queuePtr);commandCount=bigintToI53Checked(commandCount);commands=bigintToI53Checked(commands);var queue=WebGPU.getJsObject(queuePtr);var cmds=Array.from((growMemViews(),HEAP64).subarray(commands/8,(commands+commandCount*8)/8),id=>WebGPU.getJsObject(id));queue.submit(cmds)};function _wgpuQueueWriteBuffer(queuePtr,bufferPtr,bufferOffset,data,size){queuePtr=bigintToI53Checked(queuePtr);bufferPtr=bigintToI53Checked(bufferPtr);bufferOffset=bigintToI53Checked(bufferOffset);data=bigintToI53Checked(data);size=bigintToI53Checked(size);var queue=WebGPU.getJsObject(queuePtr);var buffer=WebGPU.getJsObject(bufferPtr);var subarray=(growMemViews(),HEAPU8).subarray(data,data+size);queue.writeBuffer(buffer,bufferOffset,subarray,0,size)}var Asyncify={instrumentWasmImports(imports){var importPattern=/^(invoke_.*|__asyncjs__.*)$/;for(let[x,original]of Object.entries(imports)){if(typeof original=="function"){let isAsyncifyImport=original.isAsync||importPattern.test(x);if(isAsyncifyImport){imports[x]=original=new WebAssembly.Suspending(original)}}}},instrumentFunction(original){var wrapper=(...args)=>original(...args);return wrapper},instrumentWasmExports(exports){var exportPattern=/^(wllama_start|wllama_action|main|__main_argc_argv)$/;Asyncify.asyncExports=new Set;var ret={};for(let[x,original]of Object.entries(exports)){if(typeof original=="function"){let isAsyncifyExport=exportPattern.test(x);if(isAsyncifyExport){Asyncify.asyncExports.add(original);original=Asyncify.makeAsyncFunction(original)}var wrapper=Asyncify.instrumentFunction(original);ret[x]=wrapper}else{ret[x]=original}}return ret},asyncExports:null,isAsyncExport(func){return Asyncify.asyncExports?.has(func)},handleAsync:async startAsync=>{runtimeKeepalivePush();try{return await startAsync()}finally{runtimeKeepalivePop()}},handleSleep:startAsync=>Asyncify.handleAsync(()=>new Promise(startAsync)),makeAsyncFunction(original){return WebAssembly.promising(original)}};var getCFunc=ident=>{var func=Module["_"+ident];return func};var writeArrayToMemory=(array,buffer)=>{(growMemViews(),HEAP8).set(array,buffer)};var ccall=(ident,returnType,argTypes,args,opts)=>{var toC={pointer:p=>BigInt(p),string:str=>{var ret=0;if(str!==null&&str!==undefined&&str!==0){ret=stringToUTF8OnStack(str)}return BigInt(ret)},array:arr=>{var ret=stackAlloc(arr.length);writeArrayToMemory(arr,ret);return BigInt(ret)}};function convertReturnValue(ret){if(returnType==="string"){return UTF8ToString(Number(ret))}if(returnType==="pointer")return Number(ret);if(returnType==="boolean")return Boolean(ret);return ret}var func=getCFunc(ident);var cArgs=[];var stack=0;if(args){for(var i=0;i<args.length;i++){var converter=toC[argTypes[i]];if(converter){if(stack===0)stack=stackSave();cArgs[i]=converter(args[i])}else{cArgs[i]=args[i]}}}var ret=func(...cArgs);function onDone(ret){if(stack!==0)stackRestore(stack);return convertReturnValue(ret)}var asyncMode=opts?.async;if(asyncMode)return ret.then(onDone);ret=onDone(ret);return ret};var cwrap=(ident,returnType,argTypes,opts)=>{var numericArgs=!argTypes||argTypes.every(type=>type==="number"||type==="boolean");var numericRet=returnType!=="string";if(numericRet&&numericArgs&&!opts){return getCFunc(ident)}return(...args)=>ccall(ident,returnType,argTypes,args,opts)};var FS_createPath=(...args)=>FS.createPath(...args);var FS_unlink=(...args)=>FS.unlink(...args);var FS_createLazyFile=(...args)=>FS.createLazyFile(...args);var FS_createDevice=(...args)=>FS.createDevice(...args);PThread.init();FS.createPreloadedFile=FS_createPreloadedFile;FS.preloadFile=FS_preloadFile;FS.staticInit();{initMemory();if(Module["noExitRuntime"])noExitRuntime=Module["noExitRuntime"];if(Module["preloadPlugins"])preloadPlugins=Module["preloadPlugins"];if(Module["print"])out=Module["print"];if(Module["printErr"])err=Module["printErr"];if(Module["wasmBinary"])wasmBinary=Module["wasmBinary"];if(Module["arguments"])arguments_=Module["arguments"];if(Module["thisProgram"])thisProgram=Module["thisProgram"];if(Module["preInit"]){if(typeof Module["preInit"]=="function")Module["preInit"]=[Module["preInit"]];while(Module["preInit"].length>0){Module["preInit"].shift()()}}}Module["ENV"]=ENV;Module["mmapAlloc"]=mmapAlloc;Module["wasmMemory"]=wasmMemory;Module["addRunDependency"]=addRunDependency;Module["removeRunDependency"]=removeRunDependency;Module["ccall"]=ccall;Module["cwrap"]=cwrap;Module["FS_preloadFile"]=FS_preloadFile;Module["FS_unlink"]=FS_unlink;Module["FS_createPath"]=FS_createPath;Module["FS_createDevice"]=FS_createDevice;Module["FS"]=FS;Module["FS_createDataFile"]=FS_createDataFile;Module["FS_createLazyFile"]=FS_createLazyFile;Module["MEMFS"]=MEMFS;var proxiedFunctionTable=[_proc_exit,exitOnMainThread,pthreadCreateProxied,___syscall_fcntl64,___syscall_fstat64,___syscall_getcwd,___syscall_getdents64,___syscall_ioctl,___syscall_lstat64,___syscall_newfstatat,___syscall_openat,___syscall_stat64,__mmap_js,__munmap_js,_environ_get,_environ_sizes_get,_fd_close,_fd_read,_fd_seek,_fd_write];function __asyncjs__js_file_read(path_ptr,offset,req_size,out_ptr){return Asyncify.handleAsync(async()=>await _wllama_js_file_read(UTF8ToString(Number(path_ptr)),Number(offset),Number(req_size),Number(out_ptr)))}__asyncjs__js_file_read.sig="jjjjj";var _wllama_malloc,_wllama_start,_wllama_action,_wllama_exit,_wllama_debug,_main,_malloc,_free,_emwgpuCreateBindGroup,_emwgpuCreateBindGroupLayout,_emwgpuCreateCommandBuffer,_emwgpuCreateCommandEncoder,_emwgpuCreateComputePassEncoder,_emwgpuCreateComputePipeline,_emwgpuCreateExternalTexture,_emwgpuCreatePipelineLayout,_emwgpuCreateQuerySet,_emwgpuCreateRenderBundle,_emwgpuCreateRenderBundleEncoder,_emwgpuCreateRenderPassEncoder,_emwgpuCreateRenderPipeline,_emwgpuCreateSampler,_emwgpuCreateSurface,_emwgpuCreateTexture,_emwgpuCreateTextureView,_emwgpuCreateAdapter,_emwgpuCreateBuffer,_emwgpuCreateDevice,_emwgpuCreateQueue,_emwgpuCreateShaderModule,_emwgpuOnDeviceLostCompleted,_emwgpuOnMapAsyncCompleted,_emwgpuOnRequestAdapterCompleted,_emwgpuOnRequestDeviceCompleted,_emwgpuOnWorkDoneCompleted,_emwgpuOnUncapturedError,__emscripten_tls_init,_pthread_self,_emscripten_builtin_memalign,__emscripten_thread_init,__emscripten_thread_crashed,__emscripten_run_js_on_main_thread,__emscripten_thread_free_data,__emscripten_thread_exit,__emscripten_check_mailbox,_memalign,___trap,_emscripten_stack_set_limits,__emscripten_stack_restore,__emscripten_stack_alloc,_emscripten_stack_get_current,__indirect_function_table,wasmTable;function assignWasmExports(wasmExports){_wllama_malloc=Module["_wllama_malloc"]=wasmExports["wllama_malloc"];_wllama_start=Module["_wllama_start"]=wasmExports["wllama_start"];_wllama_action=Module["_wllama_action"]=wasmExports["wllama_action"];_wllama_exit=Module["_wllama_exit"]=wasmExports["wllama_exit"];_wllama_debug=Module["_wllama_debug"]=wasmExports["wllama_debug"];_main=Module["_main"]=wasmExports["main"];_malloc=wasmExports["malloc"];_free=wasmExports["free"];_emwgpuCreateBindGroup=wasmExports["emwgpuCreateBindGroup"];_emwgpuCreateBindGroupLayout=wasmExports["emwgpuCreateBindGroupLayout"];_emwgpuCreateCommandBuffer=wasmExports["emwgpuCreateCommandBuffer"];_emwgpuCreateCommandEncoder=wasmExports["emwgpuCreateCommandEncoder"];_emwgpuCreateComputePassEncoder=wasmExports["emwgpuCreateComputePassEncoder"];_emwgpuCreateComputePipeline=wasmExports["emwgpuCreateComputePipeline"];_emwgpuCreateExternalTexture=wasmExports["emwgpuCreateExternalTexture"];_emwgpuCreatePipelineLayout=wasmExports["emwgpuCreatePipelineLayout"];_emwgpuCreateQuerySet=wasmExports["emwgpuCreateQuerySet"];_emwgpuCreateRenderBundle=wasmExports["emwgpuCreateRenderBundle"];_emwgpuCreateRenderBundleEncoder=wasmExports["emwgpuCreateRenderBundleEncoder"];_emwgpuCreateRenderPassEncoder=wasmExports["emwgpuCreateRenderPassEncoder"];_emwgpuCreateRenderPipeline=wasmExports["emwgpuCreateRenderPipeline"];_emwgpuCreateSampler=wasmExports["emwgpuCreateSampler"];_emwgpuCreateSurface=wasmExports["emwgpuCreateSurface"];_emwgpuCreateTexture=wasmExports["emwgpuCreateTexture"];_emwgpuCreateTextureView=wasmExports["emwgpuCreateTextureView"];_emwgpuCreateAdapter=wasmExports["emwgpuCreateAdapter"];_emwgpuCreateBuffer=wasmExports["emwgpuCreateBuffer"];_emwgpuCreateDevice=wasmExports["emwgpuCreateDevice"];_emwgpuCreateQueue=wasmExports["emwgpuCreateQueue"];_emwgpuCreateShaderModule=wasmExports["emwgpuCreateShaderModule"];_emwgpuOnDeviceLostCompleted=wasmExports["emwgpuOnDeviceLostCompleted"];_emwgpuOnMapAsyncCompleted=wasmExports["emwgpuOnMapAsyncCompleted"];_emwgpuOnRequestAdapterCompleted=wasmExports["emwgpuOnRequestAdapterCompleted"];_emwgpuOnRequestDeviceCompleted=wasmExports["emwgpuOnRequestDeviceCompleted"];_emwgpuOnWorkDoneCompleted=wasmExports["emwgpuOnWorkDoneCompleted"];_emwgpuOnUncapturedError=wasmExports["emwgpuOnUncapturedError"];__emscripten_tls_init=wasmExports["_emscripten_tls_init"];_pthread_self=wasmExports["pthread_self"];_emscripten_builtin_memalign=wasmExports["emscripten_builtin_memalign"];__emscripten_thread_init=wasmExports["_emscripten_thread_init"];__emscripten_thread_crashed=wasmExports["_emscripten_thread_crashed"];__emscripten_run_js_on_main_thread=wasmExports["_emscripten_run_js_on_main_thread"];__emscripten_thread_free_data=wasmExports["_emscripten_thread_free_data"];__emscripten_thread_exit=wasmExports["_emscripten_thread_exit"];__emscripten_check_mailbox=wasmExports["_emscripten_check_mailbox"];_memalign=wasmExports["memalign"];___trap=wasmExports["__trap"];_emscripten_stack_set_limits=wasmExports["emscripten_stack_set_limits"];__emscripten_stack_restore=wasmExports["_emscripten_stack_restore"];__emscripten_stack_alloc=wasmExports["_emscripten_stack_alloc"];_emscripten_stack_get_current=wasmExports["emscripten_stack_get_current"];__indirect_function_table=wasmTable=wasmExports["__indirect_function_table"]}var wasmImports;function assignWasmImports(){wasmImports={__asyncjs__js_file_read,__pthread_create_js:___pthread_create_js,__syscall_fcntl64:___syscall_fcntl64,__syscall_getcwd:___syscall_getcwd,__syscall_getdents64:___syscall_getdents64,__syscall_ioctl:___syscall_ioctl,__syscall_openat:___syscall_openat,__syscall_stat64:___syscall_stat64,_abort_js:__abort_js,_emscripten_init_main_thread_js:__emscripten_init_main_thread_js,_emscripten_notify_mailbox_postmessage:__emscripten_notify_mailbox_postmessage,_emscripten_receive_on_main_thread_js:__emscripten_receive_on_main_thread_js,_emscripten_thread_cleanup:__emscripten_thread_cleanup,_emscripten_thread_mailbox_await:__emscripten_thread_mailbox_await,_emscripten_thread_set_strongref:__emscripten_thread_set_strongref,_localtime_js:__localtime_js,_mmap_js:__mmap_js,_munmap_js:__munmap_js,_tzset_js:__tzset_js,clock_time_get:_clock_time_get,emscripten_check_blocking_allowed:_emscripten_check_blocking_allowed,emscripten_date_now:_emscripten_date_now,emscripten_exit_with_live_runtime:_emscripten_exit_with_live_runtime,emscripten_get_callstack:_emscripten_get_callstack,emscripten_get_heap_max:_emscripten_get_heap_max,emscripten_get_now:_emscripten_get_now,emscripten_has_asyncify:_emscripten_has_asyncify,emscripten_num_logical_cores:_emscripten_num_logical_cores,emscripten_resize_heap:_emscripten_resize_heap,emwgpuAdapterRequestDevice:_emwgpuAdapterRequestDevice,emwgpuBufferDestroy:_emwgpuBufferDestroy,emwgpuBufferGetConstMappedRange:_emwgpuBufferGetConstMappedRange,emwgpuBufferMapAsync:_emwgpuBufferMapAsync,emwgpuBufferUnmap:_emwgpuBufferUnmap,emwgpuDelete:_emwgpuDelete,emwgpuDeviceCreateBuffer:_emwgpuDeviceCreateBuffer,emwgpuDeviceCreateShaderModule:_emwgpuDeviceCreateShaderModule,emwgpuDeviceDestroy:_emwgpuDeviceDestroy,emwgpuInstanceRequestAdapter:_emwgpuInstanceRequestAdapter,emwgpuQueueOnSubmittedWorkDone:_emwgpuQueueOnSubmittedWorkDone,emwgpuWaitAny:_emwgpuWaitAny,environ_get:_environ_get,environ_sizes_get:_environ_sizes_get,exit:_exit,fd_close:_fd_close,fd_read:_fd_read,fd_seek:_fd_seek,fd_write:_fd_write,memory:wasmMemory,random_get:_random_get,wgpuAdapterGetInfo:_wgpuAdapterGetInfo,wgpuAdapterGetLimits:_wgpuAdapterGetLimits,wgpuAdapterHasFeature:_wgpuAdapterHasFeature,wgpuBufferGetSize:_wgpuBufferGetSize,wgpuCommandEncoderBeginComputePass:_wgpuCommandEncoderBeginComputePass,wgpuCommandEncoderCopyBufferToBuffer:_wgpuCommandEncoderCopyBufferToBuffer,wgpuCommandEncoderFinish:_wgpuCommandEncoderFinish,wgpuComputePassEncoderDispatchWorkgroups:_wgpuComputePassEncoderDispatchWorkgroups,wgpuComputePassEncoderEnd:_wgpuComputePassEncoderEnd,wgpuComputePassEncoderSetBindGroup:_wgpuComputePassEncoderSetBindGroup,wgpuComputePassEncoderSetPipeline:_wgpuComputePassEncoderSetPipeline,wgpuComputePipelineGetBindGroupLayout:_wgpuComputePipelineGetBindGroupLayout,wgpuDeviceCreateBindGroup:_wgpuDeviceCreateBindGroup,wgpuDeviceCreateCommandEncoder:_wgpuDeviceCreateCommandEncoder,wgpuDeviceCreateComputePipeline:_wgpuDeviceCreateComputePipeline,wgpuInstanceHasWGSLLanguageFeature:_wgpuInstanceHasWGSLLanguageFeature,wgpuQueueSubmit:_wgpuQueueSubmit,wgpuQueueWriteBuffer:_wgpuQueueWriteBuffer}}function applySignatureConversions(wasmExports){wasmExports=Object.assign({},wasmExports);var makeWrapper___PP=f=>(a0,a1,a2)=>f(a0,BigInt(a1?a1:0),BigInt(a2?a2:0));var makeWrapper_pp=f=>a0=>Number(f(BigInt(a0)));var makeWrapper__p=f=>a0=>f(BigInt(a0));var makeWrapper_p=f=>()=>Number(f());var makeWrapper_ppp=f=>(a0,a1)=>Number(f(BigInt(a0),BigInt(a1)));var makeWrapper__p_____=f=>(a0,a1,a2,a3,a4,a5)=>f(BigInt(a0),a1,a2,a3,a4,a5);var makeWrapper___p_p_=f=>(a0,a1,a2,a3,a4)=>f(a0,BigInt(a1),a2,BigInt(a3),a4);var makeWrapper__pp=f=>(a0,a1)=>f(BigInt(a0),BigInt(a1));wasmExports["main"]=makeWrapper___PP(wasmExports["main"]);wasmExports["malloc"]=makeWrapper_pp(wasmExports["malloc"]);wasmExports["free"]=makeWrapper__p(wasmExports["free"]);wasmExports["pthread_self"]=makeWrapper_p(wasmExports["pthread_self"]);wasmExports["emscripten_builtin_memalign"]=makeWrapper_ppp(wasmExports["emscripten_builtin_memalign"]);wasmExports["_emscripten_thread_init"]=makeWrapper__p_____(wasmExports["_emscripten_thread_init"]);wasmExports["_emscripten_run_js_on_main_thread"]=makeWrapper___p_p_(wasmExports["_emscripten_run_js_on_main_thread"]);wasmExports["_emscripten_thread_free_data"]=makeWrapper__p(wasmExports["_emscripten_thread_free_data"]);wasmExports["_emscripten_thread_exit"]=makeWrapper__p(wasmExports["_emscripten_thread_exit"]);wasmExports["memalign"]=makeWrapper_ppp(wasmExports["memalign"]);wasmExports["emscripten_stack_set_limits"]=makeWrapper__pp(wasmExports["emscripten_stack_set_limits"]);wasmExports["_emscripten_stack_restore"]=makeWrapper__p(wasmExports["_emscripten_stack_restore"]);wasmExports["_emscripten_stack_alloc"]=makeWrapper_pp(wasmExports["_emscripten_stack_alloc"]);wasmExports["emscripten_stack_get_current"]=makeWrapper_p(wasmExports["emscripten_stack_get_current"]);return wasmExports}async function callMain(){var entryFunction=_main;var argc=0;var argv=0;try{var ret=entryFunction(argc,BigInt(argv));ret=await ret;exitJS(ret,true);return ret}catch(e){return handleException(e)}}function run(){if(runDependencies>0){dependenciesFulfilled=run;return}if(ENVIRONMENT_IS_PTHREAD){initRuntime();return}preRun();if(runDependencies>0){dependenciesFulfilled=run;return}async function doRun(){Module["calledRun"]=true;if(ABORT)return;initRuntime();preMain();Module["onRuntimeInitialized"]?.();var noInitialRun=Module["noInitialRun"]||false;if(!noInitialRun)await callMain();postRun()}if(Module["setStatus"]){Module["setStatus"]("Running...");setTimeout(()=>{setTimeout(()=>Module["setStatus"](""),1);doRun()},1)}else{doRun()}}var wasmExports;if(!ENVIRONMENT_IS_PTHREAD){createWasm();run()}\n';

// src/worker.ts
var FILE_READ_REQ_EVENT = "fs.read_req";
var JSPI_STUB = `
if (!WebAssembly.Suspending) {
  // JSPI not available - stubs that keep the import/export tables valid.
  // Suspending wraps imports: identity is fine since async imports won't be called.
  WebAssembly.Suspending = function (fn) {
    // console.log(fn.toString());
    return fn;
  };
  // promising wraps exports: must return a Promise so ccall's ret.then() works.
  WebAssembly.promising = function (fn) {
    return function (...args) {
      try {
        return Promise.resolve(fn(...args));
      } catch (e) {
        return Promise.reject(e);
      }
    };
  };
}
`;
var ProxyToWorker = class {
  // filename -> Blob for async reads
  constructor(resources, nbThread, suppressNativeLog, logger) {
    __publicField(this, "resources");
    __publicField(this, "logger");
    __publicField(this, "suppressNativeLog");
    __publicField(this, "taskQueue", []);
    __publicField(this, "taskId", 1);
    __publicField(this, "resultQueue", []);
    __publicField(this, "busy", false);
    // is the work loop is running?
    __publicField(this, "worker");
    __publicField(this, "multiThread");
    __publicField(this, "nbThread");
    __publicField(this, "useAsyncFile");
    __publicField(this, "fileBlobs", /* @__PURE__ */ new Map());
    this.resources = resources;
    this.nbThread = nbThread;
    this.multiThread = nbThread > 0;
    this.logger = logger;
    this.suppressNativeLog = suppressNativeLog;
    this.useAsyncFile = canUseAsyncFileRead(resources.compat);
  }
  getModuleCode() {
    return __async(this, null, function* () {
      if (!this.resources.jsPath) {
        if (this.resources.compat) {
          throw new Error(
            "compat mode is enabled but no jsPath was provided. Pass a worker JS via setCompat() or install @wllama/wllama-compat."
          );
        }
        return WLLAMA_EMSCRIPTEN_CODE;
      } else if (this.resources.jsPath.code) {
        return this.resources.jsPath.code;
      } else if (isString(this.resources.jsPath)) {
        const response = yield fetch(this.resources.jsPath);
        if (!response.ok) {
          throw new Error(
            `Failed to fetch worker code from ${this.resources.jsPath}`
          );
        }
        return yield response.text();
      } else {
        throw new Error("No JS code provided for worker");
      }
    });
  }
  moduleInit(ggufFiles) {
    return __async(this, null, function* () {
      let moduleCode = JSPI_STUB + (yield this.getModuleCode());
      if (this.resources.noWebGPU) {
        moduleCode = 'try{Object.defineProperty(WorkerNavigator.prototype,"gpu",{get:()=>({requestAdapter:async()=>null})});}catch(e){}' + moduleCode;
      }
      let mainModuleCode = moduleCode.replace("var Module", "var ___Module");
      const runOptions = {
        pathConfig: {
          "wllama.wasm": this.resources.wasmPath
        },
        nbThread: this.nbThread,
        compat: this.resources.compat
      };
      const completeCode = [
        `const RUN_OPTIONS = ${JSON.stringify(runOptions)};`,
        `function wModuleInit() { ${mainModuleCode}; return Module; }`,
        LLAMA_CPP_WORKER_CODE
      ].join(";\n\n");
      this.worker = createWorker(completeCode);
      this.worker.onmessage = this.onRecvMsg.bind(this);
      this.worker.onerror = this.logger.error;
      const res = yield this.pushTask({
        verb: "module.init",
        args: [
          new Blob([moduleCode], { type: "text/javascript" }),
          this.useAsyncFile
        ],
        callbackId: this.taskId++
      });
      const nativeFiles = [];
      for (const file of ggufFiles) {
        const needAllocBuffer = !this.useAsyncFile;
        const id = yield this.fileAlloc(
          file.name,
          file.blob.size,
          needAllocBuffer
        );
        nativeFiles.push(__spreadValues({ id }, file));
        if (this.useAsyncFile) {
          this.fileBlobs.set(file.name, file.blob);
        }
      }
      if (!this.useAsyncFile) {
        yield Promise.all(
          nativeFiles.map((file) => {
            return this.fileWrite(file.id, file.blob);
          })
        );
      }
      return res;
    });
  }
  wllamaStart() {
    return __async(this, null, function* () {
      const result = yield this.pushTask({
        verb: "wllama.start",
        args: [],
        callbackId: this.taskId++
      });
      const parsedResult = this.parseResult(result);
      return parsedResult;
    });
  }
  wllamaAction(name, body) {
    return __async(this, null, function* () {
      const encodedMsg = glueSerialize(body);
      const result = yield this.pushTask({
        verb: "wllama.action",
        args: [name, encodedMsg],
        callbackId: this.taskId++
      });
      const parsedResult = glueDeserialize(result);
      if (parsedResult._name === "erro_evt") {
        throw new WllamaRuntimeError(parsedResult.message, "");
      }
      return parsedResult;
    });
  }
  /** Take a slot save file out of the worker's in-memory FS (the file is removed) */
  slotFileRead(fileName) {
    return __async(this, null, function* () {
      return yield this.pushTask({
        verb: "fs.slot_read",
        args: [fileName],
        callbackId: this.taskId++
      });
    });
  }
  /** Put a slot save file into the worker's in-memory FS */
  slotFileWrite(fileName, data) {
    return __async(this, null, function* () {
      yield this.pushTask({
        verb: "fs.slot_write",
        args: [fileName, data],
        callbackId: this.taskId++
      });
    });
  }
  slotFileRemove(fileName) {
    return __async(this, null, function* () {
      yield this.pushTask({
        verb: "fs.slot_remove",
        args: [fileName],
        callbackId: this.taskId++
      });
    });
  }
  wllamaExit() {
    return __async(this, null, function* () {
      if (this.worker) {
        this.worker.terminate();
      }
    });
  }
  wllamaDebug() {
    return __async(this, null, function* () {
      const result = yield this.pushTask({
        verb: "wllama.debug",
        args: [],
        callbackId: this.taskId++
      });
      return JSON.parse(result);
    });
  }
  ///////////////////////////////////////
  /**
   * Allocate a new file in heapfs
   * @returns fileId, to be used by fileWrite()
   */
  fileAlloc(fileName, size, allocBuffer) {
    return __async(this, null, function* () {
      const result = yield this.pushTask({
        verb: "fs.alloc",
        args: [fileName, size, allocBuffer],
        callbackId: this.taskId++
      });
      return result.fileId;
    });
  }
  /**
   * Write a Blob to heapfs
   */
  fileWrite(fileId, blob) {
    return __async(this, null, function* () {
      const reader = blob.stream().getReader();
      let offset = 0;
      while (true) {
        const { done, value } = yield reader.read();
        if (done) break;
        const size = value.byteLength;
        yield this.pushTask(
          {
            verb: "fs.write",
            args: [fileId, value, offset],
            callbackId: this.taskId++
          },
          // @ts-ignore Type 'ArrayBufferLike' is not assignable to type 'ArrayBuffer'
          [value.buffer]
        );
        offset += size;
      }
    });
  }
  fileReadResponse(name, offset, size) {
    return __async(this, null, function* () {
      var _a;
      try {
        const blob = this.fileBlobs.get(name);
        if (!blob) {
          throw new Error(`blob not found for name="${name}"`);
        }
        const chunk = blob.slice(offset, offset + size);
        const buffer = yield chunk.arrayBuffer();
        this.worker.postMessage(
          { verb: "fs.read_res", args: [buffer] },
          { transfer: [buffer] }
        );
      } catch (err) {
        this.logger.error("fileReadResponse failed, terminating worker:", err);
        (_a = this.worker) == null ? void 0 : _a.terminate();
        this.worker = void 0;
        this.abort(`File read failed: ${err}`, err.stack || "");
      }
    });
  }
  /**
   * Parse JSON result returned by cpp code.
   * Throw new Error if "__exception" is present in the response
   *
   * TODO: get rid of this function once everything is migrated to Glue
   */
  parseResult(result) {
    const parsedResult = JSON.parse(result);
    if (parsedResult && parsedResult["error"]) {
      throw new WllamaRuntimeError("Unknown error, please see console.log", "");
    }
    return parsedResult;
  }
  /**
   * Push a new task to taskQueue
   */
  pushTask(param, buffers) {
    return new Promise((resolve, reject) => {
      this.taskQueue.push({ resolve, reject, param, buffers });
      this.runTaskLoop();
    });
  }
  /**
   * Main loop for processing tasks
   */
  runTaskLoop() {
    return __async(this, null, function* () {
      var _a;
      if (this.busy) {
        return;
      }
      this.busy = true;
      while (true) {
        const task = this.taskQueue.shift();
        if (!task) break;
        this.resultQueue.push(task);
        this.worker.postMessage(
          task.param,
          isSafariMobile() ? void 0 : {
            transfer: (_a = task.buffers) != null ? _a : []
          }
        );
      }
      this.busy = false;
    });
  }
  /**
   * Handle messages from worker
   */
  onRecvMsg(e) {
    if (!e.data) return;
    const { verb, args } = e.data;
    const isCompatBuild = this.resources.compat;
    if (verb && verb.startsWith("console.")) {
      if (this.suppressNativeLog) {
        return;
      }
      if (verb.endsWith("debug")) this.logger.debug(...args);
      if (verb.endsWith("log")) this.logger.log(...args);
      if (verb.endsWith("warn")) this.logger.warn(...args);
      if (verb.endsWith("error")) this.logger.error(...args);
      return;
    } else if (verb === "signal.abort") {
      const [signalType, message, rawStack, originalErr] = args;
      if (originalErr) {
        this.logger.error(originalErr);
      }
      (() => __async(this, null, function* () {
        let stack = "";
        let newMsg = message.replace(
          "Build with -sASSERTIONS for more info.",
          ""
        );
        if (signalType === "abort") {
          newMsg = `(ABORT) ${newMsg}`;
          stack = rawStack.replace(/\|/g, "\n");
        } else if (signalType === "exception") {
          stack = rawStack;
        }
        const decoded = yield Debug.decodeStackTrace(stack, isCompatBuild);
        this.logger.error(`Stack trace (${signalType}):
` + decoded);
        this.abort(newMsg, decoded);
      }))();
      return;
    }
    if (verb === FILE_READ_REQ_EVENT) {
      const [name, offset, size] = args;
      this.fileReadResponse(name, offset, size).catch(() => {
      });
      return;
    }
    const { callbackId, result, err } = e.data;
    if (callbackId) {
      const idx = this.resultQueue.findIndex(
        (t) => t.param.callbackId === callbackId
      );
      if (idx !== -1) {
        const waitingTask = this.resultQueue.splice(idx, 1)[0];
        if (err) waitingTask.reject(err);
        else waitingTask.resolve(result);
      } else {
        this.logger.error(
          `Cannot find waiting task with callbackId = ${callbackId}`
        );
      }
    }
  }
  abort(text, stack) {
    const error = new WllamaRuntimeError(
      text.length == 0 ? "(unknown error)" : text,
      stack
    );
    while (this.resultQueue.length > 0) {
      const waitingTask = this.resultQueue.pop();
      if (!waitingTask) break;
      waitingTask.reject(error);
    }
    while (this.taskQueue.length > 0) {
      const pendingTask = this.taskQueue.pop();
      if (!pendingTask) break;
      pendingTask.reject(error);
    }
  }
};

// src/huggingface.ts
var HF_BASE = "https://huggingface.co";
var DEFAULT_QUANTS = ["Q4_K_M", "Q8_0"];
function fetchRepoFiles(repo, token) {
  return __async(this, null, function* () {
    var _a;
    const url = `${HF_BASE}/api/models/${repo}/tree/main?recursive=true`;
    const headers = { Accept: "application/json" };
    if (token) {
      headers["Authorization"] = `Bearer ${token}`;
    }
    const res = yield fetch(url, { headers });
    if (!res.ok) {
      let msg = res.statusText;
      try {
        msg = (_a = (yield res.json()).error) != null ? _a : msg;
      } catch (e) {
      }
      throw new Error(`HF API error (${res.status}): ${msg}`);
    }
    return res.json();
  });
}
function firstShardPath(files, path) {
  const m = path.match(/^(.+)-(\d{5})-of-(\d{5})\.gguf$/i);
  if (!m) return path;
  const first = `${m[1]}-00001-of-${m[3]}.gguf`;
  return files.some((f) => f.path === first) ? first : path;
}
function selectFile(files, quant, mmprojOnly) {
  const candidates = files.filter((f) => {
    if (f.type !== "file" || !f.path.toLowerCase().endsWith(".gguf"))
      return false;
    const ismmproj = f.path.toLowerCase().includes("mmproj");
    return mmprojOnly ? ismmproj : !ismmproj;
  });
  if (candidates.length === 0) return null;
  if (quant) {
    const upper = quant.toUpperCase();
    const match = candidates.find((f) => f.path.toUpperCase().includes(upper));
    if (match) return firstShardPath(candidates, match.path);
    return null;
  }
  for (const q of DEFAULT_QUANTS) {
    const match = candidates.find((f) => f.path.toUpperCase().includes(q));
    if (match) return firstShardPath(candidates, match.path);
  }
  return firstShardPath(candidates, candidates[0].path);
}
function getHFModelSource(config) {
  return __async(this, null, function* () {
    const { repo, file, quant, mmprojFile, mmprojQuant, hfToken } = config;
    const files = yield fetchRepoFiles(repo, hfToken);
    const modelPath = file != null ? file : selectFile(files, quant, false);
    if (!modelPath) {
      throw new Error(`No GGUF file found in repo "${repo}"`);
    }
    const source = {
      url: `${HF_BASE}/${repo}/resolve/main/${modelPath}`
    };
    if (mmprojFile || mmprojQuant !== void 0) {
      const mmpath = mmprojFile != null ? mmprojFile : selectFile(files, mmprojQuant, true);
      if (mmpath) {
        source.mmprojUrl = `${HF_BASE}/${repo}/resolve/main/${mmpath}`;
      }
    }
    if (hfToken) {
      const params = new URLSearchParams({ token: hfToken });
      source.url += `?${params}`;
      if (source.mmprojUrl) {
        source.mmprojUrl += `?${params}`;
      }
    }
    return source;
  });
}
function getHFFileSHA256(url, headers) {
  return __async(this, null, function* () {
    if (!url.includes("/resolve/")) return void 0;
    const rawUrl = url.replace("/resolve/", "/raw/");
    try {
      const text = yield fetch(rawUrl, { headers }).then((r) => r.text());
      const match = text.match(/^oid sha256:([0-9a-f]{64})$/m);
      return match ? match[1] : void 0;
    } catch (e) {
      return void 0;
    }
  });
}

// src/storage/opfs.ts
var OPFSBackend = class {
  isSupported() {
    var _a;
    return typeof navigator !== "undefined" && "storage" in navigator && !!((_a = navigator.storage) == null ? void 0 : _a.getDirectory);
  }
  read(key) {
    return __async(this, null, function* () {
      try {
        const cacheDir = yield getCacheDir();
        const fileHandle = yield cacheDir.getFileHandle(key);
        return yield fileHandle.getFile();
      } catch (e) {
        return null;
      }
    });
  }
  write(key, stream) {
    return __async(this, null, function* () {
      const writable = yield openWritable(key);
      yield writable.truncate(0);
      const reader = stream.getReader();
      try {
        while (true) {
          const { done, value } = yield reader.read();
          if (done) break;
          yield writable.write(value);
        }
      } finally {
        yield writable.close();
      }
    });
  }
  getSize(key) {
    return __async(this, null, function* () {
      try {
        const cacheDir = yield getCacheDir();
        const fileHandle = yield cacheDir.getFileHandle(key);
        const file = yield fileHandle.getFile();
        return file.size;
      } catch (e) {
        return -1;
      }
    });
  }
  list() {
    return __async(this, null, function* () {
      const cacheDir = yield getCacheDir();
      const result = [];
      try {
        for (var iter = __forAwait(cacheDir.entries()), more, temp, error; more = !(temp = yield iter.next()).done; more = false) {
          const [name, handle] = temp.value;
          if (handle.kind === "file") {
            const file = yield handle.getFile();
            result.push({ key: name, size: file.size });
          }
        }
      } catch (temp) {
        error = [temp];
      } finally {
        try {
          more && (temp = iter.return) && (yield temp.call(iter));
        } finally {
          if (error)
            throw error[0];
        }
      }
      return result;
    });
  }
  delete(key) {
    return __async(this, null, function* () {
      try {
        const cacheDir = yield getCacheDir();
        yield cacheDir.removeEntry(key);
      } catch (e) {
        if ((e == null ? void 0 : e.name) !== "NotFoundError") throw e;
      }
    });
  }
};
function getCacheDir() {
  return __async(this, null, function* () {
    const opfsRoot = yield navigator.storage.getDirectory();
    return opfsRoot.getDirectoryHandle("cache", { create: true });
  });
}
function openWritable(fileName) {
  return __async(this, null, function* () {
    const worker = createWorker(OPFS_UTILS_WORKER_CODE);
    let pResolve;
    let pReject;
    worker.onmessage = (e) => {
      if (e.data.ok) pResolve(null);
      else if (e.data.err) pReject(e.data.err);
    };
    worker.onerror = (e) => {
      var _a;
      return pReject == null ? void 0 : pReject((_a = e.message) != null ? _a : e);
    };
    const workerExec = (data) => new Promise((resolve, reject) => {
      pResolve = resolve;
      pReject = reject;
      worker.postMessage(
        data,
        isSafariMobile() ? void 0 : { transfer: "buf" in data && data.buf ? [data.buf.buffer] : [] }
      );
    });
    yield workerExec({ action: "open", filename: fileName });
    return {
      truncate: () => __async(this, null, function* () {
      }),
      write: (value) => workerExec({ action: "write", buf: value }),
      close: () => __async(this, null, function* () {
        yield workerExec({ action: "close" });
        worker.terminate();
      })
    };
  });
}

// src/storage/cos.ts
function makeHash(key) {
  return { algorithm: "SHA-256", value: key };
}
var COSInternalBackend = class {
  isSupported() {
    return typeof navigator !== "undefined" && "crossOriginStorage" in navigator;
  }
  // IMPORTANT: key must be SHA-256 hash of the data
  read(key) {
    return __async(this, null, function* () {
      try {
        const handle = yield navigator.crossOriginStorage.requestFileHandle(
          makeHash(key)
        );
        return handle.getFile();
      } catch (e) {
        return null;
      }
    });
  }
  // IMPORTANT: key must be SHA-256 hash of the data
  write(key, stream) {
    return __async(this, null, function* () {
      const handle = yield navigator.crossOriginStorage.requestFileHandle(
        makeHash(key),
        { create: true }
      );
      const writable = yield handle.createWritable();
      const reader = stream.getReader();
      try {
        while (true) {
          const { done, value } = yield reader.read();
          if (done) break;
          yield writable.write(value);
        }
      } finally {
        yield writable.close();
      }
    });
  }
  // IMPORTANT: key must be SHA-256 hash of the data
  getSize(key) {
    return __async(this, null, function* () {
      try {
        const handle = yield navigator.crossOriginStorage.requestFileHandle(
          makeHash(key)
        );
        const file = yield handle.getFile();
        return file.size;
      } catch (e) {
        return -1;
      }
    });
  }
  list() {
    return __async(this, null, function* () {
      throw new Error("not implemented");
    });
  }
  delete(_key) {
    return __async(this, null, function* () {
      throw new Error("not implemented");
    });
  }
};
var COSBackend = class {
  constructor() {
    __publicField(this, "cos", new COSInternalBackend());
    __publicField(this, "priv", new OPFSBackend());
  }
  isSupported() {
    return this.priv.isSupported();
  }
  read(key, hint) {
    return __async(this, null, function* () {
      if ((hint == null ? void 0 : hint.sha256) && this.cos.isSupported()) {
        const blob = yield this.cos.read(hint.sha256);
        if (blob) return blob;
      }
      return this.priv.read(key);
    });
  }
  write(key, stream, hint) {
    return __async(this, null, function* () {
      if ((hint == null ? void 0 : hint.sha256) && this.cos.isSupported()) {
        yield this.cos.write(hint.sha256, stream);
      } else {
        yield this.priv.write(key, stream);
      }
    });
  }
  getSize(key, hint) {
    return __async(this, null, function* () {
      if ((hint == null ? void 0 : hint.sha256) && this.cos.isSupported()) {
        const size = yield this.cos.getSize(hint.sha256);
        if (size !== -1) return size;
      }
      return this.priv.getSize(key);
    });
  }
  list() {
    return __async(this, null, function* () {
      return this.priv.list();
    });
  }
  delete(key) {
    return __async(this, null, function* () {
      return this.priv.delete(key);
    });
  }
};

// src/cache-manager.ts
var PREFIX_METADATA = "__metadata__";
var POLYFILL_ETAG = "polyfill_for_older_version";
function hintFromMetadata(metadata) {
  if (!metadata) return void 0;
  if (metadata.sha256) return { sha256: metadata.sha256 };
  return void 0;
}
var CacheManager = class {
  /**
   * @param backends Array of storage backends to use, in order of preference ; if first is available, use it, otherwise try the next one.
   */
  constructor(backends = [new COSBackend()]) {
    __publicField(this, "sb");
    for (const backend of backends) {
      if (backend.isSupported()) {
        this.sb = backend;
        return;
      }
    }
    throw new Error("No supported storage backend found");
  }
  /**
   * Convert a given URL into a storage key.
   *
   * Format: `${hashSHA1(fullURL)}_${fileName}`
   */
  getNameFromURL(url) {
    return __async(this, null, function* () {
      return urlToFileName(url, "");
    });
  }
  /**
   * @deprecated Use `download()` instead
   *
   * Write a new file to cache. This will overwrite existing file.
   *
   * @param name The file name returned by `getNameFromURL()` or `list()`
   */
  write(name, stream, metadata) {
    return __async(this, null, function* () {
      yield this.sb.write(name, stream);
      yield this.writeMetadata(name, metadata);
    });
  }
  download(_0) {
    return __async(this, arguments, function* (url, options = {}) {
      var _a, _b, _c, _d;
      const fileKey = yield urlToFileName(url, "");
      const sha256 = yield getHFFileSHA256(url, (_a = options.headers) != null ? _a : {});
      const hint = sha256 ? { sha256 } : void 0;
      const cachedSize = yield this.sb.getSize(fileKey, hint);
      if (cachedSize !== -1) {
        const metadata2 = yield this.readMetadata(fileKey);
        if ((metadata2 == null ? void 0 : metadata2.originalURL) === url && metadata2.originalSize === cachedSize) {
          return;
        }
        const head = yield fetch(url, __spreadValues({
          method: "HEAD"
        }, options.headers ? { headers: options.headers } : {}));
        const originalSize = parseInt(
          (_b = head.headers.get("content-length")) != null ? _b : "0",
          10
        );
        const etag2 = (head.headers.get("etag") || "").replace(
          /[^A-Za-z0-9]/g,
          ""
        );
        if (originalSize > 0 && originalSize === cachedSize) {
          yield this.writeMetadata(fileKey, __spreadValues({
            originalURL: url,
            originalSize,
            etag: etag2,
            sha256
          }, (_c = options.metadataAdditional) != null ? _c : {}));
          return;
        }
        yield this.sb.delete(fileKey);
        yield this.sb.delete(`${PREFIX_METADATA}${fileKey}`);
      }
      const response = yield fetch(url, __spreadValues(__spreadValues({}, options.headers ? { headers: options.headers } : {}), options.signal ? { signal: options.signal } : {}));
      if (!response.ok || !response.body) {
        throw new Error(`Failed to fetch ${url}: HTTP ${response.status}`);
      }
      const contentLength = response.headers.get("content-length");
      const etag = (response.headers.get("etag") || "").replace(
        /[^A-Za-z0-9]/g,
        ""
      );
      const total = parseInt(contentLength != null ? contentLength : "0", 10);
      const progressCallback = options.progressCallback;
      let loaded = 0;
      let lastProgressAt = 0;
      const progressStream = new TransformStream({
        transform(chunk, controller) {
          loaded += chunk.byteLength;
          if (progressCallback) {
            const now = Date.now();
            if (now - lastProgressAt > 100) {
              lastProgressAt = now;
              progressCallback({ loaded, total });
            }
          }
          controller.enqueue(chunk);
        },
        flush() {
          progressCallback == null ? void 0 : progressCallback({ loaded, total: total || loaded });
        }
      });
      const metadata = __spreadValues({
        originalURL: url,
        originalSize: total,
        etag
      }, (_d = options.metadataAdditional) != null ? _d : {});
      if (sha256) {
        metadata.sha256 = sha256;
      }
      yield this.sb.write(
        fileKey,
        response.body.pipeThrough(progressStream),
        hint
      );
      yield this.writeMetadata(fileKey, metadata);
    });
  }
  /**
   * Open a file in cache for reading
   *
   * @param nameOrURL The file name returned by `getNameFromURL()` or `list()`, or the original URL of the remote file
   * @returns Blob, or null if file does not exist
   */
  open(nameOrURL) {
    return __async(this, null, function* () {
      const hint1 = hintFromMetadata(yield this.getMetadata(nameOrURL));
      const direct = yield this.sb.read(nameOrURL, hint1);
      if (direct) return direct;
      const key = yield urlToFileName(nameOrURL, "");
      const hint2 = hintFromMetadata(yield this.getMetadata(key));
      return this.sb.read(key, hint2);
    });
  }
  /**
   * Get the size of a file in stored cache
   *
   * NOTE: in case the download is stopped mid-way (i.e. user close browser tab), the file maybe corrupted, size maybe different from `metadata.originalSize`
   *
   * @param name The file name returned by `getNameFromURL()` or `list()`
   * @returns number of bytes, or -1 if file does not exist
   */
  getSize(name) {
    return __async(this, null, function* () {
      const hint = hintFromMetadata(yield this.getMetadata(name));
      return this.sb.getSize(name, hint);
    });
  }
  /**
   * Get metadata of a cached file
   */
  getMetadata(name) {
    return __async(this, null, function* () {
      const metadata = yield this.readMetadata(name);
      if (metadata) return metadata;
      const cachedSize = yield this.sb.getSize(name);
      return cachedSize > 0 ? (
        // files created by older version of wllama don't have metadata; polyfill it
        {
          etag: POLYFILL_ETAG,
          originalSize: cachedSize,
          originalURL: ""
        }
      ) : (
        // cached file not found
        null
      );
    });
  }
  /**
   * Same as `getMetadata()`, but without polyfill. Returns null if the file has no metadata.
   */
  readMetadata(name) {
    return __async(this, null, function* () {
      const blob = yield this.sb.read(`${PREFIX_METADATA}${name}`);
      if (!blob) return null;
      try {
        return yield new Response(blob).json();
      } catch (e) {
        return null;
      }
    });
  }
  /**
   * List all files currently in cache
   */
  list() {
    return __async(this, null, function* () {
      const all = yield this.sb.list();
      const metadataMap = {};
      for (const { key } of all) {
        if (key.startsWith(PREFIX_METADATA)) {
          const blob = yield this.sb.read(key);
          if (blob) {
            const meta = yield new Response(blob).json().catch(() => null);
            metadataMap[key.slice(PREFIX_METADATA.length)] = meta;
          }
        }
      }
      const result = [];
      for (const { key, size } of all) {
        if (!key.startsWith(PREFIX_METADATA)) {
          result.push({
            name: key,
            size,
            metadata: metadataMap[key] || {
              originalSize: size,
              originalURL: "",
              etag: ""
            }
          });
        }
      }
      return result;
    });
  }
  /**
   * Clear all files currently in cache
   */
  clear() {
    return __async(this, null, function* () {
      yield this.deleteMany(() => true);
    });
  }
  /**
   * Delete a single file in cache
   *
   * @param nameOrURL Can be either an URL or a name returned by `getNameFromURL()` or `list()`
   */
  delete(nameOrURL) {
    return __async(this, null, function* () {
      const name2 = yield this.getNameFromURL(nameOrURL);
      yield this.deleteMany(
        (entry) => entry.name === nameOrURL || entry.name === name2
      );
    });
  }
  /**
   * Delete multiple files in cache.
   *
   * @param predicate A predicate like `array.filter(item => boolean)`
   */
  deleteMany(predicate) {
    return __async(this, null, function* () {
      const list = yield this.list();
      for (const item of list) {
        if (predicate(item)) {
          yield this.sb.delete(item.name);
          yield this.sb.delete(`${PREFIX_METADATA}${item.name}`);
        }
      }
    });
  }
  /**
   * Write the metadata of the file to disk.
   */
  writeMetadata(name, metadata) {
    return __async(this, null, function* () {
      const blob = new Blob([JSON.stringify(metadata)], { type: "text/plain" });
      yield this.sb.write(`${PREFIX_METADATA}${name}`, blob.stream());
    });
  }
};
var cache_manager_default = CacheManager;
function urlToFileName(url, prefix) {
  return __async(this, null, function* () {
    const hashBuffer = yield crypto.subtle.digest(
      "SHA-1",
      new TextEncoder().encode(url)
    );
    const hashArray = Array.from(new Uint8Array(hashBuffer));
    const hashHex = hashArray.map((b) => b.toString(16).padStart(2, "0")).join("");
    return `${prefix}${hashHex}_${url.split("/").pop()}`;
  });
}

// src/model-manager.ts
var DEFAULT_PARALLEL_DOWNLOADS = 3;
var ModelValidationStatus = /* @__PURE__ */ ((ModelValidationStatus2) => {
  ModelValidationStatus2["VALID"] = "valid";
  ModelValidationStatus2["INVALID"] = "invalid";
  ModelValidationStatus2["DELETED"] = "deleted";
  return ModelValidationStatus2;
})(ModelValidationStatus || {});
var Model = class {
  constructor(modelManager, url, mmprojUrl, savedFiles) {
    __publicField(this, "modelManager");
    /**
     * URL to the GGUF file (in case it contains multiple shards, the URL should point to the first shard)
     *
     * This URL will be used to identify the model in the cache. There can't be 2 models with the same URL.
     */
    __publicField(this, "url");
    /**
     * URL to mmproj file, if exists
     */
    __publicField(this, "mmprojUrl");
    /**
     * Size in bytes (total size of all shards).
     *
     * A value of -1 means the model is deleted from the cache. You must call `ModelManager.downloadModel` to re-download the model.
     */
    __publicField(this, "size");
    /**
     * List of all shards in the cache, sorted by original URL (ascending order)
     */
    __publicField(this, "files");
    this.modelManager = modelManager;
    this.url = url;
    this.mmprojUrl = mmprojUrl;
    if (savedFiles) {
      this.files = this.getAllFiles(savedFiles);
      this.size = sumArr(this.files.map((f) => f.metadata.originalSize));
    } else {
      this.files = [];
      this.size = 0;
    }
  }
  /**
   * Open and get a list of all shards as Blobs
   */
  open() {
    return __async(this, null, function* () {
      if (this.size === -1) {
        throw new WllamaError(
          `Model is deleted from the cache; Call ModelManager.downloadModel to re-download the model`,
          "load_error"
        );
      }
      const blobs = [];
      for (const file of this.files) {
        const blob = yield this.modelManager.cacheManager.open(file.name);
        if (!blob) {
          throw new Error(
            `Failed to open file ${file.name}; Hint: the model may be invalid, please refresh it`
          );
        }
        blobs.push(blob);
      }
      return blobs;
    });
  }
  /**
   * Validate the model files.
   *
   * If the model is invalid, the model manager will not be able to use it. You must call `refresh` to re-download the model.
   *
   * Cases that model is invalid:
   * - The model is deleted from the cache
   * - The model files are missing (or the download is interrupted)
   */
  validate() {
    let nbShards = ModelManager.parseModelUrl(this.url).length;
    if (this.mmprojUrl) {
      nbShards += 1;
    }
    if (this.size === -1) {
      return "deleted" /* DELETED */;
    }
    if (this.size < 16 || this.files.length !== nbShards) {
      return "invalid" /* INVALID */;
    }
    for (const file of this.files) {
      if (!file.metadata || file.metadata.originalSize !== file.size) {
        return "invalid" /* INVALID */;
      }
    }
    return "valid" /* VALID */;
  }
  /**
   * In case the model is invalid, call this function to re-download the model
   */
  refresh() {
    return __async(this, arguments, function* (options = {}) {
      var _a;
      const urls = ModelManager.parseModelUrl(this.url);
      if (this.mmprojUrl) {
        urls.push(this.mmprojUrl);
      }
      const works = urls.map((url, index) => ({
        url,
        index
      }));
      this.modelManager.logger.debug("Downloading model files:", urls);
      const nParallel = (_a = this.modelManager.params.parallelDownloads) != null ? _a : DEFAULT_PARALLEL_DOWNLOADS;
      const totalSize = yield this.getTotalDownloadSize(urls);
      const loadedSize = [];
      const worker = () => __async(this, null, function* () {
        while (works.length > 0) {
          const w = works.shift();
          if (!w) break;
          yield this.modelManager.cacheManager.download(w.url, __spreadProps(__spreadValues({}, options), {
            metadataAdditional: {
              originalURL: w.url,
              mmprojURL: this.mmprojUrl
            },
            progressCallback: ({ loaded }) => {
              var _a2;
              loadedSize[w.index] = loaded;
              (_a2 = options.progressCallback) == null ? void 0 : _a2.call(options, {
                loaded: sumArr(loadedSize),
                total: totalSize
              });
            }
          }));
        }
      });
      const promises = [];
      for (let i = 0; i < nParallel; i++) {
        promises.push(worker());
        loadedSize.push(0);
      }
      yield Promise.all(promises);
      this.files = this.getAllFiles(yield this.modelManager.cacheManager.list());
      this.size = this.files.reduce((acc, f) => acc + f.metadata.originalSize, 0);
    });
  }
  /**
   * Remove the model from the cache
   */
  remove() {
    return __async(this, null, function* () {
      this.files = this.getAllFiles(yield this.modelManager.cacheManager.list());
      yield this.modelManager.cacheManager.deleteMany(
        (f) => !!this.files.find((file) => file.name === f.name)
      );
      this.size = -1;
    });
  }
  getAllFiles(savedFiles) {
    const allUrls = new Set(ModelManager.parseModelUrl(this.url));
    if (this.mmprojUrl) {
      allUrls.add(this.mmprojUrl);
    }
    const allFiles = [];
    for (const url of allUrls) {
      const file = savedFiles.find((f) => f.metadata.originalURL === url);
      if (!file) {
        throw new Error(`Model file not found: ${url}`);
      }
      allFiles.push(file);
    }
    allFiles.sort(
      (a, b) => a.metadata.originalURL.localeCompare(b.metadata.originalURL)
    );
    return allFiles;
  }
  getTotalDownloadSize(urls) {
    return __async(this, null, function* () {
      const responses = yield Promise.all(
        urls.map((url) => fetch(url, { method: "HEAD" }))
      );
      const sizes = responses.map(
        (res) => Number(res.headers.get("content-length") || "0")
      );
      return sumArr(sizes);
    });
  }
};
var ModelManager = class _ModelManager {
  constructor(params = {}) {
    // The CacheManager singleton, can be accessed by user
    __publicField(this, "cacheManager");
    __publicField(this, "params");
    __publicField(this, "logger");
    this.cacheManager = params.cacheManager || new cache_manager_default();
    this.params = params;
    this.logger = params.logger || console;
  }
  /**
   * Parses a model URL and returns an array of URLs based on the following patterns:
   * - If the input URL is an array, it returns the array itself.
   * - If the input URL is a string in the `gguf-split` format, it returns an array containing the URL of each shard in ascending order.
   * - Otherwise, it returns an array containing the input URL as a single element array.
   * @param modelUrl URL or list of URLs
   */
  static parseModelUrl(modelUrl) {
    var _a;
    if (Array.isArray(modelUrl)) {
      return modelUrl;
    }
    const urlPartsRegex = /-(\d{5})-of-(\d{5})\.gguf(?:\?.*)?$/;
    const queryMatch = modelUrl.match(/\.gguf(\?.*)?$/);
    const queryParams = (_a = queryMatch == null ? void 0 : queryMatch[1]) != null ? _a : "";
    const matches = modelUrl.match(urlPartsRegex);
    if (!matches) {
      return [modelUrl];
    }
    const baseURL = modelUrl.replace(urlPartsRegex, "");
    const total = matches[2];
    const paddedShardIds = Array.from(
      { length: Number(total) },
      (_, index) => (index + 1).toString().padStart(5, "0")
    );
    return paddedShardIds.map(
      (current) => `${baseURL}-${current}-of-${total}.gguf${queryParams}`
    );
  }
  /**
   * Get all models in the cache
   */
  getModels() {
    return __async(this, arguments, function* (opts = {}) {
      const cachedFiles = yield this.cacheManager.list();
      let models = [];
      for (const file of cachedFiles) {
        if (!file.metadata.originalURL) continue;
        const shards = _ModelManager.parseModelUrl(file.metadata.originalURL);
        const mmprojUrl = file.metadata.mmprojURL;
        const isFirstShard = shards.length === 1 || shards[0] === file.metadata.originalURL;
        if (isFirstShard) {
          models.push(
            new Model(this, file.metadata.originalURL, mmprojUrl, cachedFiles)
          );
        }
      }
      if (!opts.includeInvalid) {
        models = models.filter(
          (m) => m.validate() === "valid" /* VALID */
        );
      }
      return models;
    });
  }
  /**
   * Download a model from the given URL.
   *
   * The URL must end with `.gguf`
   */
  downloadModel(_0) {
    return __async(this, arguments, function* (sourceOrURL, options = {}) {
      const source = isString(sourceOrURL) ? { url: sourceOrURL } : sourceOrURL;
      if (!isValidGgufFile(source.url)) {
        throw new WllamaError(
          `Invalid model URL: ${source.url}; URL must ends with ".gguf"`,
          "download_error"
        );
      }
      const model = new Model(this, source.url, source.mmprojUrl);
      const validity = model.validate();
      if (validity !== "valid" /* VALID */) {
        yield model.refresh(options);
      }
      return model;
    });
  }
  /**
   * Get a model from the cache or download it if it's not available.
   */
  getModelOrDownload(_0) {
    return __async(this, arguments, function* (source, options = {}) {
      var _a;
      const models = yield this.getModels();
      const model = models.find((m) => m.url === source.url);
      if (model) {
        (_a = options.progressCallback) == null ? void 0 : _a.call(options, { loaded: model.size, total: model.size });
        return model;
      }
      return this.downloadModel(source, options);
    });
  }
  /**
   * Remove all models from the cache
   */
  clear() {
    return __async(this, null, function* () {
      yield this.cacheManager.clear();
    });
  }
};

// src/types/types.ts
var LogLevel = /* @__PURE__ */ ((LogLevel2) => {
  LogLevel2[LogLevel2["DEBUG"] = 1] = "DEBUG";
  LogLevel2[LogLevel2["INFO"] = 2] = "INFO";
  LogLevel2[LogLevel2["WARN"] = 3] = "WARN";
  LogLevel2[LogLevel2["ERROR"] = 4] = "ERROR";
  return LogLevel2;
})(LogLevel || {});

// src/wasm-from-cdn.ts
var WasmCompatFromCDN = {
  worker: "https://cdn.jsdelivr.net/npm/@wllama/wllama-compat@3.12.0/wasm/wllama.js",
  wasm: "https://cdn.jsdelivr.net/npm/@wllama/wllama-compat@3.12.0/wasm/wllama.wasm"
};

// src/wllama.ts
var LoggerWithoutDebug = __spreadProps(__spreadValues({}, console), {
  debug: () => {
  }
});
var WllamaError = class extends Error {
  constructor(message, type = "unknown_error") {
    super(message);
    __publicField(this, "type");
    this.type = type;
  }
};
var WllamaAbortError = class extends Error {
  constructor() {
    super("Operation aborted");
    __publicField(this, "name", "AbortError");
  }
};
var WllamaRuntimeError = class extends Error {
  constructor(message, stack) {
    super(message);
    __publicField(this, "name", "RuntimeError");
    __publicField(this, "stack");
    this.stack = stack;
  }
};
var Wllama = class {
  constructor(pathConfig, wllamaConfig = {}) {
    // The CacheManager and ModelManager are singleton, can be accessed by user
    __publicField(this, "cacheManager");
    __publicField(this, "modelManager");
    /** Feature detection: `loraBlobs` means `lora_adapters` accepts GGUF blobs, `nativeStates` means `native_states` loads natlang native state spans, `natlangScore` means `createNatlangScore` is available, `slotState` means `saveSlot` / `restoreSlot` / `eraseSlot` / `applyTemplate` are available and completions accept `id_slot`, `nativeStateStore` means `putNativeState` / `getNativeState` are available, `nativeStateWrite` means `writeTextNativeState` / `captureNativeState` are available, `neuraleseInfo` means `getNeuraleseInfo` is available, `sharedBasisLora` means `shared_basis_adapters` and per-request `shared_basis_cores` are available, `positionMemory` means `position_memory`, `loadPositionMemory`, `setPositionMemoryEnabled` and `x_natlang_position_memory` are available. */
    __publicField(this, "capabilities", {
      loraBlobs: true,
      nativeStates: true,
      natlangScore: true,
      slotState: true,
      nativeStateStore: true,
      nativeStateWrite: true,
      neuraleseInfo: true,
      sharedBasisLora: true,
      positionMemory: true,
      images: true,
      mmproj: true,
      visualLora: true
    });
    __publicField(this, "slotFileId", 0);
    __publicField(this, "compat", null);
    __publicField(this, "proxy", null);
    __publicField(this, "config");
    __publicField(this, "pathConfig");
    __publicField(this, "useMultiThread", false);
    __publicField(this, "nbThreads", 1);
    __publicField(this, "useEmbeddings", false);
    __publicField(this, "useRerank", false);
    // available when loaded
    __publicField(this, "loadedContextInfo", null);
    __publicField(this, "seed");
    __publicField(this, "bosToken", -1);
    __publicField(this, "eosToken", -1);
    __publicField(this, "eotToken", -1);
    __publicField(this, "eogTokens", /* @__PURE__ */ new Set());
    __publicField(this, "addBosToken", false);
    __publicField(this, "addEosToken", false);
    __publicField(this, "mediaMarker");
    __publicField(this, "chatTemplate");
    __publicField(this, "metadata");
    __publicField(this, "hasEncoder", false);
    __publicField(this, "decoderStartToken", -1);
    // the defaults are also the server's own (default_template_kwargs_keys/vals at load, as JSON texts), which is what
    // scoring renders with; the overlay keeps them on chat requests, whose own kwargs win
    __publicField(this, "chatTemplateKwargs", {});
    var _a, _b, _c;
    checkEnvironmentCompatible();
    if (!pathConfig) throw new WllamaError("AssetsPathConfig is required");
    this.pathConfig = pathConfig;
    this.config = wllamaConfig;
    this.cacheManager = (_a = wllamaConfig.cacheManager) != null ? _a : new cache_manager_default();
    this.modelManager = (_c = wllamaConfig.modelManager) != null ? _c : new ModelManager({
      cacheManager: this.cacheManager,
      logger: (_b = wllamaConfig.logger) != null ? _b : console,
      parallelDownloads: wllamaConfig.parallelDownloads,
      allowOffline: wllamaConfig.allowOffline
    });
    this.setCompat("default");
  }
  logger() {
    var _a;
    return (_a = this.config.logger) != null ? _a : console;
  }
  checkModelLoaded() {
    if (!this.isModelLoaded()) {
      throw new WllamaError(
        "loadModel() is not yet called",
        "model_not_loaded"
      );
    }
  }
  /**
   * Get the libllama version string, e.g. "b6327-4d74393".
   *
   * @returns version string embedded at build time.
   */
  static getLibllamaVersion() {
    return LIBLLAMA_VERSION;
  }
  /**
   * Set compatibility options for Wllama.
   * @param compat Set to null to disable compatibility, or 'default' to use the default compat resources from CDN.
   * @param mode 'safari' by default; If set to 'firefox_safari', the compat mode will **also** be enabled on Firefox, which will significantly degrade the performance but allow using WebGPU on Firefox.
   */
  setCompat(compat, mode = "safari") {
    if (mode === "safari") {
      if (isFirefox()) {
        this.compat = null;
        return;
      }
    }
    this.compat = compat === "default" ? WasmCompatFromCDN : compat;
  }
  /**
   * Check if the model is loaded via `loadModel()`
   */
  isModelLoaded() {
    return !!this.proxy && !!this.metadata;
  }
  /**
   * Get token ID associated to BOS (begin of sentence) token.
   *
   * NOTE: This can only being used after `loadModel` is called.
   *
   * @returns -1 if the model is not loaded.
   */
  getBOS() {
    return this.bosToken;
  }
  /**
   * Get token ID associated to EOS (end of sentence) token.
   *
   * NOTE: This can only being used after `loadModel` is called.
   *
   * @returns -1 if the model is not loaded.
   */
  getEOS() {
    return this.eosToken;
  }
  /**
   * Get token ID associated to EOT (end of turn) token.
   *
   * NOTE: This can only being used after `loadModel` is called.
   *
   * @returns -1 if the model is not loaded.
   */
  getEOT() {
    return this.eotToken;
  }
  /**
   * Check if a given token is end-of-generation token (e.g. EOS, EOT, etc.)
   *
   * @param token the token ID to be checked
   * @returns true if the token is EOS, EOT, or any other end-of-generation tokens
   */
  isTokenEOG(token) {
    return token === this.eosToken || token === this.eotToken || this.eogTokens.has(token);
  }
  /**
   * Get token ID associated to token used by decoder, to start generating output sequence(only usable for encoder-decoder architecture). In other words, encoder uses normal BOS and decoder uses this token.
   *
   * NOTE: This can only being used after `loadModel` is called.
   *
   * @returns -1 if the model is not loaded.
   */
  getDecoderStartToken() {
    return this.decoderStartToken;
  }
  /**
   * Get model hyper-parameters and metadata
   *
   * NOTE: This can only being used after `loadModel` is called.
   *
   * @returns ModelMetadata
   */
  getModelMetadata() {
    this.checkModelLoaded();
    return this.metadata;
  }
  /**
   * Check if we're currently using multi-thread build.
   *
   * NOTE: This can only being used after `loadModel` is called.
   *
   * @returns true if multi-thread is used.
   */
  isMultithread() {
    this.checkModelLoaded();
    return this.useMultiThread;
  }
  /**
   * Get number of threads used in the current context.
   *
   * NOTE: This can only being used after `loadModel` is called.
   *
   * @returns number of threads
   */
  getNumThreads() {
    this.checkModelLoaded();
    return this.useMultiThread ? this.nbThreads : 1;
  }
  /**
   * Check if the current model uses encoder-decoder architecture
   *
   * NOTE: This can only being used after `loadModel` is called.
   *
   * @returns true if multi-thread is used.
   */
  isEncoderDecoderArchitecture() {
    this.checkModelLoaded();
    return this.hasEncoder;
  }
  /**
   * Must we add BOS token to the tokenized sequence?
   *
   * NOTE: This can only being used after `loadModel` is called.
   *
   * @returns true if BOS token must be added to the sequence
   */
  mustAddBosToken() {
    this.checkModelLoaded();
    return this.addBosToken;
  }
  /**
   * Must we add EOS token to the tokenized sequence?
   *
   * NOTE: This can only being used after `loadModel` is called.
   *
   * @returns true if EOS token must be added to the sequence
   */
  mustAddEosToken() {
    this.checkModelLoaded();
    return this.addEosToken;
  }
  /**
   * Get the jinja chat template comes with the model. It only available if the original model (before converting to gguf) has the template in `tokenizer_config.json`
   *
   * NOTE: This can only being used after `loadModel` is called.
   *
   * @returns the jinja template. null if there is no template in gguf
   */
  getChatTemplate() {
    var _a;
    this.checkModelLoaded();
    return (_a = this.chatTemplate) != null ? _a : null;
  }
  /**
   * Check if WebGPU is supported by the current environment.
   * @returns true if WebGPU is supported
   */
  isSupportWebGPU() {
    return isSupportWebGPU();
  }
  /**
   * Load model from a given URL (or a list of URLs, in case the model is splitted into smaller files)
   * - If the model already been downloaded (via `downloadModel()`), then we will use the cached model
   * - Else, we download the model from internet
   * @param modelSourceOrURL
   * @param params
   */
  loadModelFromUrl(_0) {
    return __async(this, arguments, function* (modelSourceOrURL, params = {}) {
      var _a;
      const source = isString(modelSourceOrURL) ? { url: modelSourceOrURL } : modelSourceOrURL;
      const useCache = (_a = params.useCache) != null ? _a : true;
      const model = useCache ? yield this.modelManager.getModelOrDownload(source, params) : yield this.modelManager.downloadModel(source, params);
      const blobs = yield model.open();
      return yield this.loadModel(blobs, params);
    });
  }
  /**
   * Load model from a given Hugging Face model ID and file path.
   *
   * @param hfOptions
   * @param params
   */
  loadModelFromHF(_0) {
    return __async(this, arguments, function* (hfOptions, params = {}) {
      const source = yield getHFModelSource(hfOptions);
      return yield this.loadModelFromUrl(source, params);
    });
  }
  /**
   * Load model from a given list of Blob.
   *
   * You can pass multiple buffers into the function (in case the model contains multiple shards).
   *
   * @param ggufBlobsOrModel Can be either list of Blobs (in case you use local file), or a Model object (in case you use ModelManager)
   * @param params LoadModelParams
   */
  loadModel(_0) {
    return __async(this, arguments, function* (ggufBlobsOrModel, params = {}) {
      var _a, _b, _c, _d, _e, _f, _g, _h, _i, _j, _k, _l, _m, _n, _o;
      const blobs = ggufBlobsOrModel instanceof Model ? yield ggufBlobsOrModel.open() : [...ggufBlobsOrModel];
      if (blobs.some((b) => b.size === 0)) {
        throw new WllamaError(
          "Input model (or splits) must be non-empty Blob or File",
          "load_error"
        );
      }
      if (!this.pathConfig["default"]) {
        throw new WllamaError(
          '"default" is missing from pathConfig',
          "load_error"
        );
      }
      if (this.proxy) {
        throw new WllamaError("Module is already initialized", "load_error");
      }
      const supportMultiThread = yield isSupportMultiThread();
      const hwConccurency = Math.floor((navigator.hardwareConcurrency || 1) / 2);
      const nbThreads = (_a = params.n_threads) != null ? _a : hwConccurency;
      this.nbThreads = nbThreads;
      this.useMultiThread = supportMultiThread && nbThreads > 1;
      const workerResources = this.getWorkerResources();
      if (params.n_gpu_layers === 0) {
        workerResources.noWebGPU = true;
      }
      this.proxy = new ProxyToWorker(
        workerResources,
        this.useMultiThread ? nbThreads : 0,
        // 0 means disable pthread
        (_b = this.config.suppressNativeLog) != null ? _b : false,
        this.logger()
      );
      let logLevel = (_c = params.log_level) != null ? _c : 2 /* INFO */;
      if (this.config.suppressNativeLog) {
        logLevel = 9999;
      }
      const modelFiles = yield prepareBlobs(blobs);
      const loraPaths = [];
      const sideFiles = [];
      for (const [i, adapter] of ((_d = params.lora_adapters) != null ? _d : []).entries()) {
        if (adapter.blob) {
          if (adapter.blob.size === 0) {
            throw new WllamaError(
              `LoRA adapter ${i} is an empty Blob`,
              "load_error"
            );
          }
          const name = `lora-${padDigits(i + 1, 5)}.gguf`;
          sideFiles.push({ name, blob: adapter.blob });
          loraPaths.push(`models/${name}`);
        } else if (adapter.path) {
          loraPaths.push(adapter.path);
        } else {
          throw new WllamaError(
            `LoRA adapter ${i} needs a path or a blob`,
            "load_error"
          );
        }
      }
      const sharedBasisPaths = [];
      for (const [i, basis] of ((_e = params.shared_basis_adapters) != null ? _e : []).entries()) {
        if (basis.blob) {
          if (basis.blob.size === 0) {
            throw new WllamaError(
              `Shared-basis adapter ${i} is an empty Blob`,
              "load_error"
            );
          }
          const name = `shared-basis-${padDigits(i + 1, 5)}.gguf`;
          sideFiles.push({ name, blob: basis.blob });
          sharedBasisPaths.push(`models/${name}`);
        } else if (basis.path) {
          sharedBasisPaths.push(basis.path);
        } else {
          throw new WllamaError(
            `Shared-basis adapter ${i} needs a path or a blob`,
            "load_error"
          );
        }
      }
      let mmprojPath = modelFiles.mmproj ? `/models/${MMPROJ_FILE_NAME}` : void 0;
      if (params.mmproj) {
        if (params.mmproj.blob) {
          if (params.mmproj.blob.size === 0) {
            throw new WllamaError("mmproj is an empty Blob", "load_error");
          }
          const name = modelFiles.mmproj ? "mmproj-explicit.gguf" : MMPROJ_FILE_NAME;
          sideFiles.push({ name, blob: params.mmproj.blob });
          mmprojPath = `models/${name}`;
        } else if (params.mmproj.path) {
          mmprojPath = params.mmproj.path;
        } else {
          throw new WllamaError("mmproj needs a path or a blob", "load_error");
        }
      }
      let visualLoraPath;
      if (params.visual_lora) {
        if (params.visual_lora.blob) {
          if (params.visual_lora.blob.size === 0) {
            throw new WllamaError("visual_lora is an empty Blob", "load_error");
          }
          const name = "visual-lora.gguf";
          sideFiles.push({ name, blob: params.visual_lora.blob });
          visualLoraPath = `models/${name}`;
        } else if (params.visual_lora.path) {
          visualLoraPath = params.visual_lora.path;
        } else {
          throw new WllamaError(
            "visual_lora needs a path or a blob",
            "load_error"
          );
        }
      }
      let positionMemoryPath;
      if (params.position_memory) {
        if (params.position_memory.blob) {
          if (params.position_memory.blob.size === 0) {
            throw new WllamaError(
              "Position-Memory bundle is an empty Blob",
              "load_error"
            );
          }
          const name = "position-memory.gguf";
          sideFiles.push({ name, blob: params.position_memory.blob });
          positionMemoryPath = `models/${name}`;
        } else if (params.position_memory.path) {
          positionMemoryPath = params.position_memory.path;
        }
      }
      const statePaths = [];
      for (const [i, state] of ((_f = params.native_states) != null ? _f : []).entries()) {
        if (state.blob) {
          if (state.blob.size === 0) {
            throw new WllamaError(
              `Native state ${i} is an empty Blob`,
              "load_error"
            );
          }
          const name = `native-state-${padDigits(i + 1, 5)}.gguf`;
          sideFiles.push({ name, blob: state.blob });
          statePaths.push(`models/${name}`);
        } else if (state.path) {
          statePaths.push(state.path);
        } else {
          throw new WllamaError(
            `Native state ${i} needs a path or a blob`,
            "load_error"
          );
        }
      }
      yield this.proxy.moduleInit([...modelFiles.all, ...sideFiles]);
      this.logger().debug("Calling wllamaStart...");
      const startResult = yield this.proxy.wllamaStart();
      if (!startResult.success) {
        throw new WllamaError(
          `Error while calling start function, result = ${startResult}`
        );
      }
      this.logger().debug("Loading model...");
      const loadResult = yield this.proxy.wllamaAction("load", {
        _name: "load_req",
        log_level: logLevel,
        // if async read is not supported, use mmap; refer to README-dev.md for more details
        use_mmap: !canUseAsyncFileRead(workerResources.compat),
        use_mlock: false,
        n_gpu_layers: (_g = params.n_gpu_layers) != null ? _g : 99999,
        n_ctx: (_h = params.n_ctx) != null ? _h : 1024,
        n_threads: this.useMultiThread ? nbThreads : 1,
        n_ctx_auto: false,
        // not supported for now
        mmproj_path: mmprojPath,
        model_paths: modelFiles.llm.map((f) => `models/${f.name}`),
        embeddings: params.embeddings,
        offload_kqv: params.offload_kqv,
        n_batch: params.n_batch,
        n_ubatch: params.n_ubatch,
        pooling_type: params.pooling_type,
        rope_scaling_type: params.rope_scaling_type,
        rope_freq_base: params.rope_freq_base,
        rope_freq_scale: params.rope_freq_scale,
        yarn_ext_factor: params.yarn_ext_factor,
        yarn_attn_factor: params.yarn_attn_factor,
        yarn_beta_fast: params.yarn_beta_fast,
        yarn_beta_slow: params.yarn_beta_slow,
        yarn_orig_ctx: params.yarn_orig_ctx,
        cache_type_k: params.cache_type_k,
        cache_type_v: params.cache_type_v,
        // with unified KV, all sequences share one n_ctx cache, so each request can still use the full context
        n_parallel: (_i = params.n_parallel) != null ? _i : 4,
        kv_unified: (_j = params.kv_unified) != null ? _j : true,
        flash_attn: params.flash_attn,
        swa_full: params.swa_full,
        chat_template: params.chat_template,
        jinja: params.jinja,
        reasoning: params.reasoning,
        image_min_tokens: params.image_min_tokens,
        image_max_tokens: params.image_max_tokens,
        warmup: params.warmup,
        no_kv_offload: params.no_kv_offload,
        mmproj_offload: params.mmproj_offload,
        cont_batching: params.cont_batching,
        n_keep: params.n_keep,
        ctx_shift: params.ctx_shift,
        cache_idle_slots: params.cache_idle_slots,
        n_cache_reuse: params.n_cache_reuse,
        lora_paths: params.lora_adapters ? loraPaths : void 0,
        lora_scales: (_k = params.lora_adapters) == null ? void 0 : _k.map((a) => {
          var _a2;
          return (_a2 = a.scale) != null ? _a2 : 1;
        }),
        lora_init_without_apply: params.lora_init_without_apply,
        lora_per_sequence: params.lora_per_sequence,
        shared_basis_paths: sharedBasisPaths.length ? sharedBasisPaths : void 0,
        visual_lora_path: visualLoraPath,
        position_memory_path: positionMemoryPath,
        position_memory_scope: (_l = params.position_memory) == null ? void 0 : _l.scope,
        position_memory_top_k: (_m = params.position_memory) == null ? void 0 : _m.top_k,
        position_memory_threshold: (_n = params.position_memory) == null ? void 0 : _n.threshold,
        native_state_paths: params.native_states ? statePaths : void 0,
        spec_draft_model: params.spec_draft_model,
        spec_draft_ngl: params.spec_draft_ngl,
        spec_draft_n_max: params.spec_draft_n_max,
        spec_draft_n_min: params.spec_draft_n_min,
        spec_draft_p_min: params.spec_draft_p_min,
        spec_draft_threads: params.spec_draft_threads,
        spec_draft_threads_batch: params.spec_draft_threads_batch,
        kv_overrides_keys: params.kv_overrides ? Object.keys(params.kv_overrides) : void 0,
        kv_overrides_vals: params.kv_overrides ? Object.values(params.kv_overrides) : void 0,
        // the server's own defaults too, so every request it renders gets them (natlang's /v1/natlang/score items as
        // well as chat), as llama-server's --chat-template-kwargs does; each value travels as its JSON text, which is
        // how the server stores them
        default_template_kwargs_keys: params.default_template_kwargs ? Object.keys(params.default_template_kwargs) : void 0,
        default_template_kwargs_vals: params.default_template_kwargs ? Object.values(params.default_template_kwargs).map((value) => JSON.stringify(value)) : void 0,
        reasoning_budget_tokens: params.reasoning_budget_tokens,
        reasoning_budget_message: params.reasoning_budget_message,
        reasoning_format: params.reasoning_format,
        skip_chat_parsing: params.skip_chat_parsing,
        prefill_assistant: params.prefill_assistant
      });
      const loadedCtxInfo = __spreadProps(__spreadValues({}, loadResult), {
        metadata: {}
      });
      for (let i = 0; i < loadResult.metadata_key.length; i++) {
        loadedCtxInfo.metadata[loadResult.metadata_key[i]] = loadResult.metadata_val[i];
      }
      this.seed = params.seed;
      this.bosToken = loadedCtxInfo.token_bos;
      this.eosToken = loadedCtxInfo.token_eos;
      this.eotToken = loadedCtxInfo.token_eot;
      this.useEmbeddings = !!params.embeddings;
      this.useRerank = params.pooling_type == "rank";
      this.metadata = {
        hparams: {
          nVocab: loadedCtxInfo.n_vocab,
          nCtxTrain: loadedCtxInfo.n_ctx_train,
          nEmbd: loadedCtxInfo.n_embd,
          nLayer: loadedCtxInfo.n_layer
        },
        meta: loadedCtxInfo.metadata
      };
      this.hasEncoder = !!loadedCtxInfo.has_encoder;
      this.decoderStartToken = loadedCtxInfo.token_decoder_start;
      this.addBosToken = loadedCtxInfo.add_bos_token;
      this.addEosToken = loadedCtxInfo.add_eos_token;
      this.chatTemplate = loadedCtxInfo.metadata["tokenizer.chat_template"];
      this.loadedContextInfo = loadedCtxInfo;
      this.eogTokens = new Set(loadedCtxInfo.list_tokens_eog);
      this.mediaMarker = loadedCtxInfo.media_marker;
      this.chatTemplateKwargs = (_o = params.default_template_kwargs) != null ? _o : {};
      this.logger().debug({ loadedCtxInfo });
    });
  }
  getLoadedContextInfo() {
    this.checkModelLoaded();
    if (!this.loadedContextInfo) {
      throw new WllamaError("Loaded context info is not available");
    }
    return __spreadValues({}, this.loadedContextInfo);
  }
  //////////////////////////////////////////////
  // High level API
  /**
   * Calculate embedding vector for a given text.
   * By default, BOS and EOS tokens will be added automatically. You can use the "skipBOS" and "skipEOS" option to disable it.
   * @param options OAI-compatible embedding creation options
   * @returns OAI-compatible embedding response
   */
  createEmbedding(options) {
    return __async(this, null, function* () {
      this.checkModelLoaded();
      if (!this.useEmbeddings) {
        throw new WllamaError(
          "Embeddings is not enabled. Please set it via LoadModelParams.embeddings"
        );
      }
      const result = yield this.proxy.wllamaAction(
        "embedding",
        {
          _name: "embd_req",
          data_json: JSON.stringify(options),
          files: []
          // TODO: support file input
        }
      );
      if (!result.success) {
        throw new WllamaError(
          "Model failed to start inference",
          "inference_error"
        );
      }
      return yield this.getResponse(options, false, result.req_id);
    });
  }
  /**
   * Rerank a list of documents against a query.
   * Requires the model to be loaded with embeddings: true and pooling_type: 'rank'.
   * @param options Reranking options (query, documents, top_n)
   * @returns Reranking response with relevance scores sorted highest first
   */
  createRerank(options) {
    return __async(this, null, function* () {
      var _a, _b;
      this.checkModelLoaded();
      if (!this.useEmbeddings || !this.useRerank) {
        throw new WllamaError(
          "Rerank is not enabled. Please set it via LoadModelParams: embeddings = true and pooling_type = rank"
        );
      }
      const top_n = (_a = options.top_n) != null ? _a : options.documents.length;
      let totalTokens = 0;
      const rawResults = [];
      for (let i = 0; i < options.documents.length; i++) {
        const result = yield this.proxy.wllamaAction("rerank", {
          _name: "rrnk_req",
          data_json: JSON.stringify({
            query: options.query,
            document: options.documents[i]
          })
        });
        if (!result.success) {
          throw new WllamaError(
            "Model failed to start reranking",
            "inference_error"
          );
        }
        const { score, tokens_evaluated } = yield this.getSingleResult(result.req_id, "reranking");
        totalTokens += tokens_evaluated;
        rawResults.push({ index: i, score });
      }
      rawResults.sort((a, b) => b.score - a.score);
      return {
        model: (_b = this.getModelMetadata().meta["general.name"]) != null ? _b : "",
        object: "list",
        usage: { prompt_tokens: totalTokens, total_tokens: totalTokens },
        results: rawResults.slice(0, top_n).map(({ index, score }) => ({
          index,
          relevance_score: score
        }))
      };
    });
  }
  /**
   * Answer typed questions about a state, using a decision model (TypeSafe-compatible System One API).
   * Image input is not supported yet.
   * @param options The state and the questions
   * @returns The answer of each question
   */
  createSystemOne(options) {
    return __async(this, null, function* () {
      this.checkModelLoaded();
      const result = yield this.proxy.wllamaAction(
        "systemone",
        {
          _name: "sys1_req",
          data_json: JSON.stringify(options)
        }
      );
      if (!result.success) {
        throw new WllamaError(
          "Model failed to start systemone",
          "inference_error"
        );
      }
      return yield this.getSingleResult(
        result.req_id,
        "systemone"
      );
    });
  }
  /**
   * Score candidate replies to chat messages (natlang decision readout): the log-probability of each reply as the closed final assistant message, summed over its tokens after the chat prompt. The replies of an item share the prompt.
   * @param options The items to score
   * @returns Per item, the log-probability and token count of each reply, or the error of an item that could not be rendered
   */
  createNatlangScore(options) {
    return __async(this, null, function* () {
      this.checkModelLoaded();
      const result = yield this.proxy.wllamaAction("score", {
        _name: "scor_req",
        data_json: JSON.stringify(options)
      });
      if (!result.success) {
        throw new WllamaError("Model failed to start scoring", "inference_error");
      }
      return yield this.getSingleResult(
        result.req_id,
        "score"
      );
    });
  }
  /**
   * Render chat messages (and tools) with the chat template, as the server's POST /apply-template does.
   * @param options OAI-compatible chat completion options (messages, tools, add_generation_prompt, ...)
   * @returns The prompt text
   */
  applyTemplate(options) {
    return __async(this, null, function* () {
      this.checkModelLoaded();
      const result = yield this.proxy.wllamaAction(
        "apply_template",
        { _name: "tmpl_req", data_json: JSON.stringify(options) }
      );
      if (!result.success) {
        throw new WllamaError("Failed to apply chat template", "inference_error");
      }
      return result.prompt;
    });
  }
  /**
   * Save the state of a slot (its KV cache, tokens and context checkpoints), as the server's POST /slots/:id?action=save does. The slot must be idle.
   * @param idSlot The slot
   * @returns The saved state, to give to `restoreSlot` of an engine with the same model, build and context settings
   */
  saveSlot(idSlot) {
    return __async(this, null, function* () {
      const filename = `wllama-slot-${++this.slotFileId}.bin`;
      const res = yield this.slotAction(
        idSlot,
        "save",
        filename
      );
      const state = yield this.proxy.slotFileRead(filename);
      return { state, n_saved: res.n_saved, n_written: res.n_written };
    });
  }
  /**
   * Restore a slot from a state of `saveSlot`, as the server's POST /slots/:id?action=restore does. A state that does not fit leaves the slot empty and throws.
   * @param idSlot The slot
   * @param state The saved state
   * @returns The number of restored tokens and bytes read
   */
  restoreSlot(idSlot, state) {
    return __async(this, null, function* () {
      const filename = `wllama-slot-${++this.slotFileId}.bin`;
      const data = state instanceof Uint8Array ? state : new Uint8Array(yield state.arrayBuffer());
      yield this.proxy.slotFileWrite(filename, data);
      try {
        return yield this.slotAction(idSlot, "restore", filename);
      } finally {
        yield this.proxy.slotFileRemove(filename);
      }
    });
  }
  /**
   * Clear the cached prompt of a slot, as the server's POST /slots/:id?action=erase does.
   * @param idSlot The slot
   */
  eraseSlot(idSlot) {
    return __async(this, null, function* () {
      return yield this.slotAction(idSlot, "erase", "");
    });
  }
  slotAction(idSlot, action, filename) {
    return __async(this, null, function* () {
      this.checkModelLoaded();
      const result = yield this.proxy.wllamaAction("slots", {
        _name: "slot_req",
        id_slot: idSlot,
        action,
        filename
      });
      if (!result.success) {
        throw new WllamaError(`Failed to ${action} slot`, "inference_error");
      }
      return yield this.getSingleResult(result.req_id, `slot ${action}`);
    });
  }
  /**
   * Store a natlang native state (natlang's store-file format, natlang.native-state/1) after the model is loaded, as the
   * server's PUT /v1/neuralese/native-states/:id does: the bytes are verified (layout, finite values, content ID), kept as
   * received and, for a state of this model's identity, registered so prompts consume it exactly.
   * @param state The state's bytes
   * @param id The ID the state must have (its content ID); omit to accept any
   * @returns The consumption mode and the state's metadata ({id, ...metadata})
   */
  putNativeState(state, id = "") {
    return __async(this, null, function* () {
      this.checkModelLoaded();
      const filename = `wllama-native-state-${++this.slotFileId}.nzs`;
      const data = state instanceof Uint8Array ? state : new Uint8Array(yield state.arrayBuffer());
      yield this.proxy.slotFileWrite(filename, data);
      try {
        const result = yield this.proxy.wllamaAction(
          "native_state",
          { _name: "nsta_req", action: "put", id, filename }
        );
        if (!result.success) {
          throw new WllamaError("Failed to put native state", "inference_error");
        }
        return yield this.getSingleResult(result.req_id, "native state put");
      } finally {
        yield this.proxy.slotFileRemove(filename);
      }
    });
  }
  /**
   * Read a stored native state (one this engine produced, or one put or loaded), as the server's
   * GET /v1/neuralese/native-states/:id does: its bytes exactly as stored, natlang's store-file format.
   * @param id The state's ID
   * @returns The state's bytes and its metadata ({id, ...metadata})
   */
  getNativeState(id) {
    return __async(this, null, function* () {
      this.checkModelLoaded();
      const filename = `wllama-native-state-${++this.slotFileId}.nzs`;
      const result = yield this.proxy.wllamaAction(
        "native_state",
        { _name: "nsta_req", action: "get", id, filename }
      );
      if (!result.success) {
        throw new WllamaError("Failed to get native state", "inference_error");
      }
      const state = yield this.proxy.slotFileRead(filename);
      return { state, meta: JSON.parse(result.meta_json) };
    });
  }
  /**
   * Read this engine's `/v1/neuralese/info` metadata (native_state identity, role_marker_ids, capabilities).
   */
  getNeuraleseInfo() {
    return __async(this, null, function* () {
      this.checkModelLoaded();
      const result = yield this.proxy.wllamaAction(
        "neuralese_info",
        { _name: "ninf_req" }
      );
      if (!result.success) {
        throw new WllamaError("Failed to read neuralese info", "inference_error");
      }
      return this.jsonDecode(result.data_json);
    });
  }
  /**
   * Force supplied text through the model's native producer adapter (as POST /v1/neuralese/native-states/write-text)
   * and return the stored state's ID, safetensors bytes, metadata and source capture receipt.
   */
  writeTextNativeState(req) {
    return __async(this, null, function* () {
      var _a;
      this.checkModelLoaded();
      const payload = Object.keys(this.chatTemplateKwargs).length > 0 || req.chat_template_kwargs ? __spreadProps(__spreadValues({}, req), {
        chat_template_kwargs: __spreadValues(__spreadValues({}, this.chatTemplateKwargs), (_a = req.chat_template_kwargs) != null ? _a : {})
      }) : req;
      const result = yield this.proxy.wllamaAction(
        "native_state_write_text",
        { _name: "nswt_req", data_json: JSON.stringify(payload) }
      );
      if (!result.success) {
        throw new WllamaError(
          "Failed to start native state text write",
          "inference_error"
        );
      }
      const produced = yield this.getSingleResult(result.req_id, "native state write-text");
      const { state } = yield this.getNativeState(produced.id);
      return {
        id: produced.id,
        state,
        meta: produced.native_state,
        source_text: produced.source_text,
        source_text_sha256: produced.source_text_sha256,
        source_capture: produced.source_capture
      };
    });
  }
  /**
   * Capture a sampled reply span (or selected substring) in its own context (as POST /v1/neuralese/native-states/capture)
   * and return the stored state's ID, safetensors bytes, metadata and source capture receipt.
   */
  captureNativeState(req) {
    return __async(this, null, function* () {
      var _a;
      this.checkModelLoaded();
      const payload = Object.keys(this.chatTemplateKwargs).length > 0 || req.chat_template_kwargs ? __spreadProps(__spreadValues({}, req), {
        chat_template_kwargs: __spreadValues(__spreadValues({}, this.chatTemplateKwargs), (_a = req.chat_template_kwargs) != null ? _a : {})
      }) : req;
      const result = yield this.proxy.wllamaAction(
        "native_state_capture",
        { _name: "nscp_req", data_json: JSON.stringify(payload) }
      );
      if (!result.success) {
        throw new WllamaError(
          "Failed to start native state capture",
          "inference_error"
        );
      }
      const produced = yield this.getSingleResult(result.req_id, "native state capture");
      const { state } = yield this.getNativeState(produced.id);
      return {
        id: produced.id,
        state,
        meta: produced.native_state,
        source_text: produced.source_text,
        source_text_sha256: produced.source_text_sha256,
        source_capture: produced.source_capture
      };
    });
  }
  /**
   * Stage a Shared-Basis LoRA core file (`.safetensors` or `.gguf`) into the in-memory WASM filesystem
   * and return its virtual path for passing in `x_natlang_adapters` / `lora` `shared_basis_cores`.
   */
  putSharedBasisCore(coreBytes, filename) {
    return __async(this, null, function* () {
      this.checkModelLoaded();
      const bytes = coreBytes instanceof Uint8Array ? coreBytes : new Uint8Array(yield coreBytes.arrayBuffer());
      const name = filename != null ? filename : `sb-core-${++this.slotFileId}.safetensors`;
      yield this.proxy.slotFileWrite(name, bytes);
      return `/slots/${name}`;
    });
  }
  /**
   * Load (or replace) a Position-Memory GGUF artifact bundle dynamically after model load.
   * Pass `null` to detach Position-Memory. Returns the live `position_memory` health payload or `null`.
   */
  loadPositionMemory(source, opts) {
    return __async(this, null, function* () {
      this.checkModelLoaded();
      let path = "";
      if (typeof source === "string") {
        path = source;
      } else if (source !== null) {
        const bytes = source instanceof Uint8Array ? source : new Uint8Array(yield source.arrayBuffer());
        const name = `position-memory-${++this.slotFileId}.gguf`;
        yield this.proxy.slotFileWrite(name, bytes);
        path = `/slots/${name}`;
      }
      const result = yield this.proxy.wllamaAction(
        "position_memory",
        {
          _name: "pmem_req",
          action: "load",
          path,
          scope: opts == null ? void 0 : opts.scope,
          top_k: opts == null ? void 0 : opts.top_k,
          threshold: opts == null ? void 0 : opts.threshold
        }
      );
      if (!result.success) {
        throw new WllamaError(
          "Failed to load Position-Memory bundle",
          "load_error"
        );
      }
      return this.jsonDecode(result.data_json);
    });
  }
  /**
   * Toggle Position-Memory globally on/off for this loaded wllama instance.
   * Per-request overrides are also supported via `x_natlang_position_memory` on completions.
   */
  setPositionMemoryEnabled(enabled) {
    return __async(this, null, function* () {
      this.checkModelLoaded();
      const result = yield this.proxy.wllamaAction(
        "position_memory",
        {
          _name: "pmem_req",
          action: "set_enabled",
          enabled
        }
      );
      if (!result.success) {
        throw new WllamaError(
          "Failed to toggle Position-Memory (is Position-Memory loaded?)",
          "inference_error"
        );
      }
      return this.jsonDecode(result.data_json);
    });
  }
  createChatCompletion(options) {
    return __async(this, null, function* () {
      var _a;
      if (Object.keys(this.chatTemplateKwargs).length > 0) {
        options = __spreadProps(__spreadValues({}, options), {
          chat_template_kwargs: __spreadValues(__spreadValues({}, this.chatTemplateKwargs), (_a = options.chat_template_kwargs) != null ? _a : {})
        });
      }
      if (options.stream && options.onData) {
        yield this.createCompletionImpl(options);
      } else if (options.stream) {
        return yield this.createCompletionGenerator(options);
      } else {
        return yield this.createCompletionImpl(__spreadProps(__spreadValues({}, options), { stream: false }));
      }
    });
  }
  createCompletion(options) {
    return __async(this, null, function* () {
      if (options.stream && options.onData) {
        yield this.createCompletionImpl(options);
      } else if (options.stream) {
        return yield this.createCompletionGenerator(options);
      } else {
        return yield this.createCompletionImpl(__spreadProps(__spreadValues({}, options), { stream: false }));
      }
    });
  }
  /**
   * Private implementation of createCompletion
   */
  createCompletionImpl(options) {
    return __async(this, null, function* () {
      this.checkModelLoaded();
      const isStream = !!options.stream;
      const isChat = !!options.messages;
      const customOpt = {};
      if (this.seed !== void 0) {
        customOpt.seed = this.seed;
      }
      let files = [];
      if (isChat) {
        const tmp = this.prepareMultimodalInput(
          options
        );
        options = tmp.params;
        files = tmp.files;
      }
      const result = yield this.proxy.wllamaAction(
        "completion",
        {
          _name: "cmpl_req",
          is_chat: isChat,
          data_json: JSON.stringify(__spreadValues(__spreadValues({}, options), customOpt)),
          files: files.map((f) => new Uint8Array(f))
        }
      );
      if (!result.success) {
        throw new WllamaError(
          "Model failed to start inference",
          "inference_error"
        );
      }
      return yield this.getResponse(
        options,
        isStream,
        result.req_id
      );
    });
  }
  /**
   * Same with `createCompletion`, but returns an async iterator instead.
   * Only called when stream=true and no onData is provided.
   */
  createCompletionGenerator(options) {
    return new Promise((resolve) => {
      const createGenerator = cbToAsyncIter(
        (callback) => {
          this.createCompletionImpl(__spreadProps(__spreadValues({}, options), {
            onData: (chunk) => callback(chunk)
          })).then(() => callback(void 0, true)).catch((err) => callback(void 0, false, err));
        }
      );
      resolve(createGenerator());
    });
  }
  /**
   * Whether the currently loaded model supports a specific input modality (e.g. image or audio).
   * @param modality
   * @returns
   */
  supportInputModality(modality) {
    this.checkModelLoaded();
    if (modality === "image") {
      return !!this.loadedContextInfo.has_image_input;
    } else if (modality === "audio") {
      return !!this.loadedContextInfo.has_audio_input;
    } else {
      throw new WllamaError(
        "Unsupported modality: " + modality,
        "unknown_error"
      );
    }
  }
  /**
   * Unload the model and free all memory.
   *
   * Note: This function will NOT crash if model is not yet loaded
   */
  exit() {
    return __async(this, null, function* () {
      var _a;
      yield (_a = this.proxy) == null ? void 0 : _a.wllamaExit();
      this.proxy = null;
    });
  }
  /**
   * [FOR DEBUGGING ONLY] Run ggml backend ops tests without loading any model.
   *
   * Initializes the wasm runtime, executes `test-backend-ops` with the given args, then shuts down.
   *
   * For more info, please refer to guides/debug.md
   *
   * @param args Arguments forwarded to test-backend-ops (e.g. ["-o", "ADD"])
   * @returns retcode (0 = all tests passed) and success flag
   */
  testBackendOps() {
    return __async(this, arguments, function* (args = []) {
      var _a;
      if (!this.pathConfig["default"]) {
        throw new WllamaError(
          '"default" is missing from pathConfig',
          "load_error"
        );
      }
      if (!(yield isSupportMultiThread())) {
        throw new WllamaError(
          "Multi-threading is required to run backend ops tests, but it is not supported in the current environment."
        );
      }
      const tmpProxy = new ProxyToWorker(
        this.getWorkerResources(),
        0,
        // single-thread; no model needed
        (_a = this.config.suppressNativeLog) != null ? _a : false,
        this.logger()
      );
      try {
        yield tmpProxy.moduleInit([]);
        const startResult = yield tmpProxy.wllamaStart();
        if (!startResult.success) {
          throw new WllamaError(
            `Error while calling start function, result = ${startResult}`
          );
        }
        const result = yield tmpProxy.wllamaAction(
          "test_backend_ops",
          { _name: "tbop_req", args: ["test-backend-ops", ...args] }
        );
        return { retcode: result.retcode, success: result.success };
      } finally {
        yield tmpProxy.wllamaExit();
      }
    });
  }
  //////////////////////////////////////////////
  // Low level API
  // TODO: add back
  /**
   * get debug info
   */
  _getDebugInfo() {
    return __async(this, null, function* () {
      this.checkModelLoaded();
      return yield this.proxy.wllamaDebug();
    });
  }
  //////////////////////////////////////////////
  // Utils
  jsonDecode(data_json) {
    try {
      return JSON.parse(data_json);
    } catch (e) {
      this.logger().error("Failed to parse JSON:", data_json);
      throw new WllamaError("Failed to parse model output", "inference_error");
    }
  }
  decodeDataUrlBase64(url) {
    const comma = url.indexOf(",");
    const b64 = comma >= 0 ? url.slice(comma + 1) : url;
    if (typeof atob === "function") {
      const bin = atob(b64);
      const out = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) {
        out[i] = bin.charCodeAt(i);
      }
      return out.buffer;
    }
    const buf = globalThis.Buffer.from(b64, "base64");
    return buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
  }
  prepareMultimodalInput(params) {
    const msg = params.messages;
    let hasRawBinaryMedia = false;
    for (const m of msg) {
      if (Array.isArray(m.content)) {
        for (const c of m.content) {
          if (c.type === "image" || c.type === "audio") {
            hasRawBinaryMedia = true;
            break;
          }
        }
      }
      if (hasRawBinaryMedia) break;
    }
    if (!hasRawBinaryMedia) {
      return { params, files: [] };
    }
    const msgNew = [];
    const files = [];
    for (const m of msg) {
      if (Array.isArray(m.content)) {
        const newContent = [];
        for (const c of m.content) {
          if (c.type === "text" || c.type === "native_state") {
            newContent.push(c);
          } else if (c.type === "image_url") {
            if (!this.mediaMarker) {
              throw new WllamaError(
                "Media marker is undefined",
                "inference_error"
              );
            }
            files.push(this.decodeDataUrlBase64(c.image_url.url));
            newContent.push({
              type: "text",
              text: this.mediaMarker
            });
          } else {
            if (!this.mediaMarker) {
              throw new WllamaError(
                "Media marker is undefined",
                "inference_error"
              );
            }
            files.push(c.data);
            newContent.push({
              type: "text",
              text: this.mediaMarker
            });
          }
        }
        msgNew.push(__spreadProps(__spreadValues({}, m), {
          content: newContent
        }));
      } else {
        msgNew.push(m);
      }
    }
    return {
      params: __spreadProps(__spreadValues({}, params), {
        messages: msgNew
      }),
      files
    };
  }
  // release the slot occupied by the request; cancelling an already-finished request is a no-op
  cancelRequest(reqId) {
    return __async(this, null, function* () {
      try {
        yield this.proxy.wllamaAction("cancel", {
          _name: "cncl_req",
          req_id: reqId
        });
      } catch (e) {
        this.logger().warn("Failed to cancel request", reqId, e);
      }
    });
  }
  getSingleResult(reqId, task) {
    return __async(this, null, function* () {
      let completed = false;
      try {
        while (true) {
          const chunk = yield this.proxy.wllamaAction(
            "get_result",
            { _name: "gres_req", req_id: reqId }
          );
          const jsonString = chunk.data_json;
          if (jsonString && jsonString.length > 0) {
            if (chunk.is_error) {
              const jsonData = this.jsonDecode(jsonString);
              throw new WllamaError(
                jsonData.message || `Unknown ${task} error`,
                "inference_error"
              );
            }
            completed = true;
            return this.jsonDecode(jsonString);
          }
          if (!chunk.has_more) {
            completed = true;
            break;
          }
        }
        throw new WllamaError(`No ${task} result received`, "inference_error");
      } finally {
        if (!completed) {
          yield this.cancelRequest(reqId);
        }
      }
    });
  }
  getResponse(options, isStream, reqId) {
    return __async(this, null, function* () {
      var _a, _b;
      let finalResult = null;
      let completed = false;
      try {
        while (true) {
          if ((_a = options.abortSignal) == null ? void 0 : _a.aborted) {
            throw new WllamaAbortError();
          }
          const result_chunk = yield this.proxy.wllamaAction(
            "get_result",
            {
              _name: "gres_req",
              req_id: reqId
            }
          );
          const jsonString = result_chunk.data_json;
          if (!jsonString || jsonString.length === 0) {
            if (!result_chunk.has_more) {
              completed = true;
              break;
            } else {
              continue;
            }
          }
          if (jsonString == "null") {
            continue;
          }
          let jsonData = this.jsonDecode(jsonString);
          finalResult = jsonData;
          if (result_chunk.is_error) {
            this.logger().error("Model returned an error:", jsonData);
            throw new WllamaError(
              jsonData.message || "Unknown inference error",
              "inference_error"
            );
          }
          if (isStream) {
            if (!Array.isArray(jsonData)) {
              jsonData = [jsonData];
            }
            for (const chunk of jsonData) {
              (_b = options.onData) == null ? void 0 : _b.call(options, chunk);
              finalResult = chunk;
            }
          }
          if (!result_chunk.has_more) {
            completed = true;
            break;
          }
        }
      } finally {
        if (!completed) {
          yield this.cancelRequest(reqId);
        }
      }
      return finalResult;
    });
  }
  getWorkerResources() {
    const workerResources = {
      wasmPath: absoluteUrl(this.pathConfig["default"]),
      compat: false
    };
    if (needCompat()) {
      if (!this.compat) {
        this.logger().warn(
          "Not using compat mode" + (isFirefox() ? " (expected on Firefox - WebGPU will be disabled)" : "")
        );
      } else {
        const isUsingDefault = this.compat.worker === WasmCompatFromCDN.worker && this.compat.wasm === WasmCompatFromCDN.wasm;
        if (isUsingDefault) {
          this.logger().warn(
            "Compatibility mode is activated, using resources from CDN. To use local resources, please refer to @wllama/wllama-compat package."
          );
          this.logger().warn(
            "IMPORTANT: Performance will be significantly degraded in compatibility mode."
          );
        }
        workerResources.wasmPath = absoluteUrl(this.compat.wasm);
        workerResources.jsPath = this.compat.worker;
        workerResources.compat = true;
      }
    }
    if (isFirefox()) {
      if (workerResources.compat) {
        this.logger().warn(
          'Using compat mode on Firefox, performance will be significantly degraded; Consider enabling "javascript.options.wasm_js_promise_integration" in "about:config".'
        );
      } else if (!isSupportJSPI()) {
        this.logger().warn(
          'WebGPU is disabled on Firefox due to missing JSPI support. Please consider enabling compat mode, or enabling "javascript.options.wasm_js_promise_integration" in "about:config".'
        );
      }
    }
    return workerResources;
  }
};
export {
  CacheManager,
  LogLevel,
  LoggerWithoutDebug,
  Model,
  ModelManager,
  ModelValidationStatus,
  POLYFILL_ETAG,
  Wllama,
  WllamaAbortError,
  WllamaError,
  WllamaRuntimeError,
  getHFFileSHA256,
  getHFModelSource,
  isValidGgufFile
};
