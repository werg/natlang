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
  "default": "H4sIAAAAAAAAA+S9WXPdRrYuWBFly1LJmimSoiZKoihAkmVxkMpFy6rBdvnUsV3lck1xTt1zM3IDib1RxCQksEk6bjC6I7pf+rH7rX9E/8SOjrVWJpAJJLC3VD63b8R9kbhzLSSmRObKNXzf5z/5yU/+n/s/+cn/dfUnP1kTqQzKuKhExiZ1nFRxxqJSiA/zQpS8ysvNTBz9bDpNE8YneVldT5KUTUtezFiQZ5U4rg4OgsndJOEpZ2keioRNuBQHB0EpeCVYJTKZl2dlFR4cPHv27GaQp2mesX/IPDs4ODV+ef55xoJjzqpZmR+t0988SfIAuhHHgSiqOM9WSACX2DZeoOsLQxanRXJBVmWcTVmUlymv7gZJXKgrS3IeivLgAP5XVyZvO24IHkTIsrxMb6krLMSUFbyUcLR+Mk9WjqZF/Zs4C78q87r4XiSCS3EmFWmQFlfpiST5lMVZJcqMJ3SVU1GxMj+SF1XPoMHD8BIKSyFnvBBsL7zfOzG+Hrr8uBIlTzYHrzzJS87S9ONJnoNW+2r0A4CLOBQnr+pMxtNMhJvxs2fPXn+VJfks5Vl2cABvhPFJzOZ7bGeXPT84mHAZB/imXrVqcNTBAZdSlBWLszkvY55VZ2RVJiI7h7cEl/Yh/pXWCUt5tWW8dDbnSQ2Dpdt0kR5HXgh6pU0H8OsSjQGRhSzgVTB7TxwX0S26z1nBS57Kg4OMiXQSspngITu8M/I0Kz69gi+yjiJRqrdov47d8CKOInzYMN4fLXyyUZLz6vU1utJpzcuQldS11caDN3VcirGLn1+yvhmunmYhyrSu1IOSAh5/UVf2de+HD/BC8evTw/azz14FM14+xVZ4gReaLjKeilXrbM1BN1CJhleUl0dw8eK44Fm4hpJY4puOp3VeSxzge8Yzr7MqTpoP6HRA4vlrzpP//T/+dcmRiTea8uLpJo1Mc4yFQlZlfkJPbx6LI7YbXqF3MRHTOKOx9MgxOk97bZ5/kbHwJONpHLCAy+q8HuuBfj94hr3w1+/4TbUimnxlwBNxvTdMYITQubPJSSXkuvUAjR8rvUPLvLre0c4qHmdy3XkWdjgfm5NkwQPh+Tj7zcor1hiHdePW4GQVRdkZmqofOXROe22ef42m+1IwyVPBcKxfwQ/UnG6v9W4jiu6N3EEpCsGr7cHrjLOC5XXF4lB6/k33Bztn0zd8QHYIsi1H972m/Xkeh/TRMlbBSjfhCc8CwXhUiZLFGcy3r1oFGDJXaRSII7WwsZ1w3Zig4DTNj4fmzBWKIMbnbDd5/v3RR1Hk0vMd89ZxAWtBLUV44x9x9g9+cBDVWcB4OZU0Oxa5vDfaMzytNfaX7CjOQvY5T5LvRCnzjCdxdXIZ75KGC05Xd6ZJLVh1Ughld9i/h1f3YC6C4UH55nB+tT+vjQ0fXuVpHPTewm54d2zM1YlY6R4CS9wVbDSH86q5ArUGyntBLqOzMivKOKuiZefJ7mzjmCdpYalKnskil2LDYUbB26z3do35bj+kxaRMJV7dmTKvszA6MxWVyOY3HLZmiibeb9oRPxdBlZc0uPGK6QoZ4xJsFXYUVzMm4x9ER+XBAhMUXunwaOBVlT0DK+Dg4A+Tf4ig+g2X4hU1fJ6nBV3EaSvz/A9ieubX7OUZr/I9XuWxh4/iSEymRc1SfthcyQQG9hRsRiayqjxZsXsoS37i+TdpweXBIdg5EzROYDTOclldtQ4QWej5G0MTv+evp5yFJYsSHjAwQsD4DXgwE5+Y88yMyxmr+CQRr9oW/ezDnJUCNF5VZS1eD0+S8BzxIz6ce/7ZSD2iNcdUDDPFnf4MITJZl4IFeZ1VX7zjqn/ayjz/g4TG4Io6F45yFuRpwUtBJipsJoaN6TQXsEbRKJfxNM3j8L0kn0YfNvYt2w3PREdlXIk1662p9y1F9Z6Ms+iBGgtFXIgkzsCy6LR4/i/H7jkUFY9hKhfHoux9xFNRef5FsO1ev94M8kxW275tzRW1nOHFXe2PuJvtAyiFrJPq4AA3VGBVoqzKD0UW/yBKViQ8zXfV87kwndYRi2BIHwrTutoJ1QaAy8oe4SItqhPPf0SfV7OB+hK+hYODU7vB8//NpffYmi1aDT1iRVokPBB4t0wm+REreDXrKF6Q1SRmsCXbeZmIey573ppDXi4y+1leMl6q2QsfK5zmV0vMbnEWV4Nz2+bIEoIG9H3r+eL2sMqNrepjz9fjnzbH+L/nrzhs9x2190JziO2HN6Uo56JkFZeHBwenxi/PX3dNUvA5raVVCvuXpBAlLGNT2nZPr/dXsSjKHqjLD2a8Yqmctia3bvH8rXYnU4qpOIatZDCjBwVjnsGD+mXvScdZRTudg8F1JM6qx0834d/X344MNcbqDN5SzJP4BxFq30ResiAvTnDVVu8dBHC29yuezdQ0MeFlGYvyobmViCuRdnYX0OT5Y+9bFNLzz+NjFFmQh2J74V4UFF4PrW6w7XWsbuanMRH/r3FBopBxAn/jhT01r1VWvKxcAhgdjmblyHB2Jd7UAkxehyyY5bFbAoO2isEl5JJy91VkufOaeXaimx+1o5YF+XSe4Gvrtnn+1UoyWU/QZFe7/Q1r2YENjfrL823DAYai51tWXvv3avc7I+P3Ms69+JrnaPM+WjRRsDwTLI+ufvPNt+zrv7YThOd395axZPKIr/ZbSxGUPTN3P7xu+njQmzCLyRUUpIW90cxxnHn+pXZnyyYxl7dHnG3/7bO+jbjEt62+3KOSg4rtHdkJPwhzVtRVcFdNamrlx2/54EDCsxZlmZfzZRZlvGLS33xLfb3M0OVmdZKgwblljR1cTmAEwftW5rP0fO0d0svzg5EhoD+qXeN1bG/a70Y7fDpL0FkG77aK965Y6mGdFjfqLIaJiAVFBVbmVDJlw962boBeO9wBbWDPKYsqqc8yJmdTUQW07YmKvV1W5Swqdl6ObbnIwHtofrOlyLjtYMKm8eWjGR/r1lJn/LhflIIdTWVycPBdKYoyD4SU8N6K5le1zDvHfenyQ6RVb0aIbfTtmVsMOYNpnyXx5ODAbFcmjLYxlbuvTtFLp39NcNDfaIwEXolUZNXBgTgWQV0JWsWqOBWslmQhRHFC/li3k/EIV2X4QuFK36vKOF1Vj1QmeQXvAWdIz28M6TnbDcfGb8rLQ3AT7mgdnJXAC1QkaNScugWe/80/ZVbTx8XIdPJ8GrgYHnDZP3AATD5jQ5eWsB31PEohizyTsGjQyn3qFnj+zXYgfnlclN/AFR8cZOgWe7LMrozF8oh7vrZ1RcVZKOawnOJlF0lcMXz7N7oLVwxbetiijL0hui/Pv2u5nijmUQgwDd/g5nwsrvLfVhkrqhncMgMX9zGrsyQPDle6zdB4CcYVO5rFlUAX5ObIiXGluT2gwGFJkcpNOoHJgcFSAMasmvuivY3eBq4Z7/fdzq7DI15OYVdQ5PLxyD2/euVpKYw63zR/9dp72m/0/HNz7fu54XY7Ss+/oq5NnzSGD7iOyEsGdsQltVHLlNU/an+Ct+Ej9SDCWBb4qEIhg3Y7azV7vumHpCE35wl8Tb66sJLHUoRtPK/fcr1zC+BmDCoyQ2QeVSzlxzgXnVNLfFL3bJQ9tSEFI/5Gfx8C30fJj7Z7ztdSpPlcdNytz1Ft0H8x52ozIGecDviltTF/ugk/6QdtPp5uYsjoqRrARS7Jjk1Fmpcn2+CNHY5vsTThjT0lKvBTF3W10gbRsDGKpKjOUvSIhzocmdRMlNENayZT7xEfzD1Lgq+vM1U8MgcmOgw6gxXbPH+NHnTFp1MRGoNrAzeLrT88zw/rgubcfbrrwzl5rFgo5/tG4DlPC/BGqFAy/d14pRs1eZIFszLP0MK+45jX4jSt0fWl16KCw9irKPQSJDwtbI8JXvdmu+wxJvOy2lNj5POEPGdoZf/59+x33373jdpw31YTe8areC4Y+owY2pxgZpxrQsuPbJ8dD1mGsxH8jkqIesxwRaARDfvMn4rj4k/B7hG9ElxibR9JK1vgI7EV2+ggmAvXrcEQijnOH2MrnQxmIuXPug6KVKKXaMBZ4XB2wxr2XpEfRTcHl7lSqlAYC+NU6u0VGgHKLfHEHJVSSBmbaQhmq+c7XBXzuLrX/MXyooJZ2W7w/Ns4LKz7nYqKNuGefwGNzYJFQZJL8aGsyio/Zjv7Lz55eb2z6NMOZNkAYtcJ2ooeWiNeJUdU3d+XrP1bHLqc9QG6Nm6HQhRSiEM238dxz6o8T5TXUNofCp5j23y+FY66SrAwLmE7wIsiIe+JNY3QsEGjUJQVDCTM74CAyXhaQ9/9dpaxCC43f6JnHtx5aS/nqaPV86+q51IK+kZ4kqwrl0iZH2lTr84kj8Sv3t24lAFMWHsYtErlFP3SicCJvxQwugYknk/zeFCcGG7ovfB6Z9DzABbQse8zE1NeiesqKIamRaPV33KrNUpW4eCWG1VwZQOVVWNzKFlU5imrq+iTMzjwwxs0zR3xOU1yRZDS9CZvmxNgKLCLdvbbgqEx41kGBgUvyHsqK56FEHBWkgtqJaX92dlYMvGm5sm6clHLGK0okVWSvnKa22hmQaMfzQbj8e6HG5YJVuZpAW7yohBZE+ZrfZilyELtVMiqCxQSLwXmN31wRIHy1s22t5uYQQjTBx9BNJVleaiN12Y5bFfC4oQdrtlS2p3yUoyZDnMyHW7GWdWfs+Kseu3516dqntDDEVeyc435sNl3TuGHCHMFDomrGB2QhQhintC6ft2YXSI05o/4oRhL0ylFtMvrKtcWoPl3kCcJzCVFKXAODekk0vN/xnCXEMWJuPkbmsW+rxOIvBi/PL8/0NWVTMkx4BzotsoXpt1IxhFNEtpwlJXqylx2O8KNvisFP5mgqD7qmU3ahcSzk6OZKAX6N8VxVfKgWmq/S9305qTG6GapkJJPxQ7aZ3HKp4IphwdYmAcHp26B5/80yadqrNa4l2oSDOinp81ZM1yLgUl5xMEKgZi3sjxkiquAMleTGtcKZ5xtKqrvjDH82PVC/yHzReaPpfjEuXZNRQa2CvqZcRagLDWaRKclT1NefsjUvhUGX4SjY5mXIo4p3s9wb1DWePFecyRdfCPrvDztyKThb0Rr1Oew1pEXuUTD8qd5Xal8mXke8AlaxSKfDuwpS88/bwSJrjeJjVFcSj1x3h54RYyDPX7D5TkJEsHLy1FeCh7MGOyq4BFvOuyCZlqIeJxs9qbeTgNs4EUaFCcXK6knFohKnZGw/kbr3aeiw6SeEkA+DBiF7XxLX96bWki4QvnTgocvurOvrErBUxUdyqIcXkenyfNpi1HlBTtcaR4j2vr0xGjYh/HcMexBlZw3t3pmuf67FNM9FexmKj1TtqbPgKR1qqLDLxXccD80TWAi29YG/W/6dpRDFlYxeu6+awU97TdCLqBri+75t+yZ376BczBPz8BPPRB0LXhcvhoLujYKNy1npfrMcYR6/v+yzJcM+bBJHDK9w1nq8+8eNOD4vTM0JZMxct36lnVo4HZ/zoWRltFKs4Zr+4xnYUKxgpIinRebIBMvS5aR3SmOi3XX9w0j2/lpw8pcXRcpBB0/xztqgqzaqDLXvipHM3HMIOBh+BEOEXoK0d4u00uNq9m1yLch8cFF3lbpD6p25A4MKlvhy7e2EqIyz6qO9EGzEDW+wU6L53/6jvtGiOjc6U5l9u8b9kgJRTNWzlEyCPhMafF+U14znftq07fh2FuWAg3Gm/3JA64IZ7/F+ex2zOoWLwrTqWj9/BCeZonBFZb0h0aTvh8PDg1b5ZnlNwQbn1GgCU/xymtCT6Ds+b9e2iBAA9CRtXebpgBwrbFgVmeHtHSoVewpXZ2emdXXqN9kp/nO0DM9EvF0VnlDu44m7Zwdsjg8lo+HFJvpu1G933XDgcdJwh8Q5MH80SvWxAPOahUxrESxQWslDpmyLROBPZLtryzFFLvAGZKHYSmktKPpaHZOhKwciyjNXXDq8yrnmGdToZc9igpVOStiEQg9ctUkhD7SekI/r9gyHoZ/sueojq3ayBbZqpbiehsgkaIKIGM4QUfeWQa3XkV7j8DLqBZ58vGh/6PT5vn+aIJuKlI2O5mUcYiBpLGgUzrjg3tW/Gjv9BMM4iwEXwmL6iTZ7A4T+rLawOg5Pc9UH2IsJ4PUERHuGe4Sek3kElc2j0MynnXDM0hYG8qx7Mw7N609A/jG8O5EJUp53R4Jyp64ii8yY2lalPk/0Mi+645Q0FPl8nCKk+EyEwhKJD9mYZ6ygT2fkYzQkRXvdh5wFeJgfesTfqg9pDCQzzOG/iQZV9F55ZL7Rx5nmx2THd69fn2liOLjdZwdm5xFMkFh3P0JBbwO45ylIrE/vFa24MOzFR8leTbdxH96PpRG9Nrzh5NMA15UdSmeLg7hZjl9R57/R3NH/dixeoFkwX3Yio/tIgDy8u4fHFijcBbAI/aXWBPe4EDtJv/OuMSY1EY3SgMTJq1LW51oHw2WGHOGy8Y/31GiIPitXqyTxaHIqjiKRbmmhAEvJMOoKU540l5pQl7xB9ZaAJvOxpKVdVHkZSXC7X5gTKuAtaKTRtf7y8oJTmCDyQNgmp8Rx0W6E70vjovd6PNOWkMhgjqhCFJY8qjqJz50NTz/tj3xnJo/PX/rq6/+8ttvRcUPDr76+q+v2l9tDsThfLUtF8yqNsd4DbLeKhhXFCllc1HCK1p/cySyfXFcsFJglRvkD/wgyvyHdzJN7RHenU8GR7ituOyp7aN+lFPfNrZsetrKGs/MNZROMcsELBmMVtEXQqsUjEqVA1bwErJQKfYSZ3huFWOHFyXSiQjDOJtKFlcz5cIBJ1TjhIMfTQ4I5TqQJQV1XLAnwd1aGys14tunzd+er3Mb22KtpkRrLU6nuPSBzQvWMiviJMmP2i8NUgBgaSFL7k3NswrUIPj05hP2nO0ff0I2V5zuBnli22yYYA4brYeO77T13WvB2MoOcXhppuVutsUwHV/gy/EAVSiKakY1b9aPZkHLC5H1dxrNRzVc6WKr3DayTGUNrkZ4cMEsTsJSZBRZiT6AZJdJFn2+zMrd7N/6gxu3gxSLSYs9HYmhYDTGocXxLixatDaEIqk4y9QcRqVtLsndztxPJhgrRV5SmlN/Fm9S0nQiO07XVVXGk7oSa92hqP643B2Hl60BWO/t2g2yKu2GGDUgYCQCFuYVGOsXmrSTIqklWaCp4Nmldqu7E7Ji9qy7E4klVjg4mz0f2yGUU2MxIg8ODw7UOK5KHlfy1QTcyezNDntOL+coLw9xhJyJoqSWM29knOPbz+p0As+3n2lrmLrB/uBi0li9fdHzoZy8oZS8FWXzqndPE+GdgTIzWJfjrNpCcWNKgMmQxGlcWdOqma09LXkWV2If431gktFoxAdpZGvIOPh1Mv0uT+Lg5OnmMmm3Swah8Rs3rVoshj2rQwMfMCbjLIzg/1kSpx8wFuQyjPp+pr6rquNnshW2RqJFTZAIk7Nn5c+aGOQnq1YCbJPcdrzMJAK1sXnEcIe81H7BPGDAzfm/v5OloAyT0YsY8YDx6lWbnAVNK83aDAZ4KCJeJ9V1M0CN2RCTuJIPhkaE+pDBSnyyrJWdy+rpkrppfCzk075/1y6BhEg/g6rD40KuWnmQYJYm/ESUj5bx9ZR59WxIz93e6fbgALzqTVRE/407JNBTaV5poZ0UEN+WQV5qH7ZT4XB+d9ikwdj/zb5B0wR7zsbyCFNIn0IsXDnysMQVctEwqWgKk7Cd17xA2UZa2JqqGaVXAHaqJZ5vrz8R1tfqKg9xct/M7DbqSWFjnM9FmfBi2KLaV9lt4JLYDc/qGuM7/QA+Be9pTzK4T4FNzFX4IxVhzJnOzr4RxlFEzu2Dg9P2h+frMjUjqtRt+a86pGTsYII8i+KpM5wri4UuMktxr7vwWbEwl8Tz9wzjcBCwpPNGOxW6JZfi6RLpTUUJq1k8F7cH1kFygZgrHGyy9iowCYtDkQVo+cx3QoRGeGDoFXlwKCpUFDwTlVb8L0v7d2LEHoAyt66RaGT926ILDNYakYVhVEW7CLPyBQYsFczKv7kShjulnY3GotJOS7G/grZuzoEV1FYYKElv8nmHy43alN+2C6w20SlynaqTtqfOunNNVlCXoSKCFG+5SjttcHTrErNbRqCS/BkQ8lPlzw/t0iaV8d4tK9i0ywq+My2GX4eh5/+0yI98lbRKG1Q0oQ4OTvuNnr/aLJjkZ1MpWJvGkplPpxPJ2DSH2RJ2EwWfilvtJ2Gkgim4h2uAhpCKBKeGqswhzeLBoL9MZcEWPLthhzympRDhCaatXrUlsOXeGlmnmj9vdJXQ+yiSRDqK6IqmsLi/25F5MheQV6t8ZOgN1rM6bPjVFWr3L6yQvmuJO+03tg4yo+I3zqa+07cGEw8vTywH24ZTEz3hj5UIkxrNENtpp8Xz1/V2LcknPDEsaMsZV+G5sdLo0yblMRN1yRMBrr8syrsJkX2p55N74XBOrwSKVR451stUlGAb62UTDVDyLyQQ7sqgUQUhaMFMdrHa55KRIAgfoLHfg9Dm0d/6DkHLE8gUwg5W+CytCwl4XQ8irLwbvVYV5yrkbdeKDQZcDelcniWllT6ojjUgGmWcgRVwUeGsqDLdKzoxp4lmdFOsYUK9a+33up7JNmeE6hqwJpGVqV0Li7k3vrVgYhgFggp2ck/T/MSxujZbWg2XEhKa2IO+LszQJ2wimhqvNTs+p8Kw9SfbZlhGu7Z0rUbreXvYj97QAodjT4N3fdZWENB+BCPGHaMR4/6Cl7pasSkv/9XQ/nXZrKXPltoAt2Wb9g54lQpajJIWuBuz0BI2sxmm9BV06filYYTMzOFRVSH6TZ5h7IjHsEeOKpEk+VWwGn4d8qJq0Nk+OArKKk8nznQMFdwbTscwFB6aQXsFfMN49Uo9waLEvftNtAzaVIv2l+d/IE8k2KcrtIkuZKh9ZGUiLjc7a2Ucn6fVG7N7firj7FYnjGX9dMW4qFRE+Yw/VgrTOg6xxKeCoddm/dntnv94uMxZu5S1ZXDLqUpJSeIM+Ra3G9PTWOmbyrhmv3jNiEljDnAUB9d7uQuw+D7stjYZpm2T5/+l2+QI4aF0mRBeo7jWMVmmgtb6y9g+iauUQpJoo7hT1lkibrSeUgbzIrgFaKK72c/IajIH7tmZl/iobQ1lH5BRo2KFcIm6HXYG4g2M17AO4mx6zbZssMbihukdsNJZbZwwmGnQPOpjAkDo7nC+2TFntB1Daep5IVVMn9M3i2iUZjrJoyHjodOwYhgIsI5wQL6416z/qi761G7o7p/jl/vu/fDXEGG4qPFPYETzUuW2JTWt7CFs5nFRdKEfSgE55/Yq3BgYKWD+iDKKLEQJymdq7D4RSYQ8pOR1XFuhCA2LXKQ/4qJVgXBVWTAGMFYIcXizXYGlwLQ6BhNUkcdZ5VgKzU0pVknccKVsYg2AztzTyQzGrzMM9/QXGZMA8UXR1ogScaWorlLl2xGf77xUpWznwT8KcDFBWhiAnF/QrDwEXwLbSQd8yX1zYi8FRCRFpzpvvQlbUiQYnPu4YH+gNk++3leB36mJm/YbPX+zaSRbgrZqtOogquR2RyGKBe5RYPw2f3v+NaX2phaExBaJ8mF3NRcyAPQKq5xCXip5BmkX2nxZ1ZMursCTMuch4DDdH9nn/SXjEIXYHnMFtBv9dy1LazE9v/unkTE7Ppc1aysqq7ykrdkd176VkgIAhmrDhCpqFwCY61d7VZhxVu3tPrDhsCZYX6tqCXXzjX4pjwqqPhsOl6kyRhHUJdQlYdLHDdfUjxvF6+aEjlW+sC24YU3mNLStneOi7Lwyr1baYDKkN1YYSF41A8nadBCHHw84ZE+d7f3i3OYZwTC/Pey/leKN3jHCZrHBqq6z4I+6HZ79Y1fYpMoPF1gDtmJ366yyqptAYFNyHu3tqkzXOLuuwEt2XhJ4yd4ubO0/NIOCzpoIqWsiVlw7utVeI2Lj+VZzUNQU+ofAjpm2CBid7vIsKhxwAnjB4r90MHKffd0JRt5QBjCWiqhpk2rhthySXtP1ZqbTtZcwUJ46/MIwCFkGfqC24A0dTSudfSl+eWPL5HSSRc/cgcqhAKa/lFcYEmXcoMafffbxwP721Nnu+R+5SpG66qrZ858tcDerAkjtcHYV2eC+7uDgMDYBJtsim+ZOriigRITzPIY58hxjiZyVVbz3AWOJqKLdbTvBCKuhcYcZhzCxQeiijENBdZFpsQar+58Q0ObbPKwT7TBebV3IqooAh+yAs7aJvg47axuVV20XtMLQt+/YjMOOsuOp/WpoJ90v00DgIJZE6a7a0fESXbJQTSafWvvRvAZrMC8BoWwG12LDtZ+pM8BMutDaMbWcQTJWwrNpDaeUJ+kkT/B7VkFeeRgXaquqHa3Ku2r4lSESkcTZ4Y3OBvRQiIJKvLoSLPDEzdh3RgTZnopbwYKp2Fa8ZdtEJ2gtVTn9ftLZpqY4wE4dreB4In+F7a54T07Kw2vqxTB8XWTinsWl809V+WjEZvomn8YBT34NH8hFsq8BBRImqa9/hMQbZeuFv/txwjOPPf//+P8joN7afMZn83o0M2nE/sPiOTkD6+DIadq1SXUbSqyNPSMu8je1/VfFluD/cPoRKlEu50dQir8a/OITPuesnkGAKAG8pSYh3fzp+U+N/GS1qiHQFkQ+ojipRDnh2SHsYsv4GHBodz9ICOLWhS2uXI8p1J2XsZiLj8aUyFWhEg7B3h3O7i9SyhcYBgkvUjA1eTh+XUGZI6z6eMUBZj8jfJPnP1wC5srzH7dWdsrTCe8lpLWtF6Cx8Xrcc4aLtIUEc/+6rYFotuQa0qa3MANDhIgufdNa15mxzkSOm5YFbwKzNzmbYMNDvKkR6wbPf9Cx8gHvq31QlCTd3QnYOpjGoHa2XU0bfwfjXpIj7M4SiSNz2FssUUw0xwqhUayD+VKlRs6OVDYzbhD5VKciNj4uCMGgta72K0quirpZKdAbHvAsRMtFbjgTb7Gu8qq5YwJftudfNptg+7RiNuAWs+RH6/2tFh2+ObI/wujRxcM4jdnhHqPgvgP0Ny42O3E9wtIy0uQfdRSGElu3jNwXKMCCq2VM45Fh5cP26046y8v91aZB7ScIl+pyiyNtAm9QYogc9uHtX9A+PPwQLyuIr0qURQ6WMLn4glpWecr2FVlGUKeyTlc78TtVnbjucPZhXurdQYwswsa0q7MpGRnmhX78DqaRe71WgHY3N2/9gjRIj4C6SahfVAVpU8gCvzgVacr3mVre3o/SitV3NRJLpyKFqGk8/39yUN+VDiAbmoPXms3noQAHP+xaPxqsJSvKfCIZGQz62X83oP3OKNK3O5tZnHSb6Wd7ZFerUn5h4lioBnffwVKVFW4HDg4k5NDi1VJy/4apRT5t3MLUiXDvde999vcWLAWn0aqMARPcmdNlYK6M53QpxX937pedXRtl2uNdK8XPXHtrSatLF5GxK/Z8DYSgPB2SlgiVm7JqC2HPBcLrGD41PAi4UzYqO9GhC7NiCFHSnzHcOkdJfnSGoG4uqIo52CtW0RqgDh3zSTzfoeXlL998+Zud3U+G3Ol/rEXtcKf/9q1DzRh2fVPnlUDknwRcJvLTBd3Y0UYEFMEihySv5HNlB8E9QtT5MX2xm95j31OoVLB5fuzr/18MnWwUvuyJieuoclbaCmy7HuQW6kYRXfCriCdSPN2sSnyCXzWbdawANAAlHUAUmCAIM8Obuite1x5lZdPIekIbVLWN/0GZjnUUpTy7IGd898VLVhcwO3xvbdPd2/GFnlFb0UbFODV+ef69IThbyGQmHGXniw4Oi4rc65M62nKqYNo8TJY0GK5KMYVaELIFILIuP3tbQOXT9ofn3+ztFFs/3cZAoX2Ry2dL7/ZQ5xfG3o6gYDDVSFZRA6bkFHr+R4bQOtHRLJYFlsg0i4rnf5BOyio/Cm624ehv9ugJS0gJgHjAzV7+eguv9siAV2t8hjqLz4h4vw/bz+hMkk93kIBP78voWcUQuoV9ZC3F8EaylATrMpzKp9gMWRwOIxzbZemwAXxoxk0gD7DZK7VNTTRCNQFGMLjGodROHFc94dQQbrSh967d7844hKls31UeQFFx3HxqXprSRObfsg6CvxVWFu5ZVdaWjaclynZTDEr4zDTrF23yJ3UkDw70j1LwwzA/gqy/BtaireFWJQ+Lt43wqGrZXPKAJqYjNJsZS0lBjxMw6i23gngDeEg3B4VBMXwgD8PuRpWE/QfR3aiSnqNx8R55Frj3yG1wzAby64IiYH5HC4zmwPNrWdfABd/npyM2B0re/JnaXQLLqwrSYQymm6Zqj3twma8msazAd73XfBUwG2/bIA01ZjG2TBf02/PvdzajCPRBUwW4YUKWZw80IDSQVaSwVefVDNYXSngAL51c6+qovFE7sdXMK+m2XOsmtgpx6C45hy/AyInVSo6roqitjOfiUvxm91iS5QKLF1SINMa/XbrbGPtNUsKHKnUAKyqetOCfiOXRgwRtWpETsY4o2Q3NFfAdXLbK2mWl8luqMj6rOQCuNyDZalrFffJZ1TrdMDJewc5EyEjSudKgldWQOMDy4lLTQnPSlV48lM6Go55QBAxyVwhhwuUrXNNc3nPvtnF3TEkkNtCU8ibgvunPb5GJu7Tqq75muwrpQCyWqiAFmdng+VsO5DacVM0N/1pvw0/Tkl3lDE+KQrLmsZ7fw92qNF/c3b6EEDrjaQZm1FXTl0BgdBrvZpry4/cgzHQJYqQMa58CMKnP4gAPqmMXlGdcPXKEek97bZ5/t7+XtFAUrzZbC7y2Q3Eiz2uPTbS3+7WuHypjQDPLQ+Hc91VlvMDKfd2Sz5ohZrjJhvZUQcDNRHCIyVNqGQ6jahG0v4p6wDXc62yx1U2j4wuAIfj0VwvRHhYo3OvIm0h2Y9M+sTW0q9nRumz5k70zumy5AaSoNABSKPR2ZsO9d4YH/tgl6uR9q9ZPHWHrMA9q4i45HZG21WhtRFu5cFjOYzTEqj93VH4Up8Ka2alBZbrqdhfod8VnOQvyEgJjh+2tma2ef8Opm2H+hKNkbCoQxygU6i80SqSono8q7x7xOSjXklBK5zvhPdyK43Kj93zwvwF+s2dmfJvwqTqrutfm+WcZgyQuHr6PZdLnGHuDk0B52XCHYBbAhunmwEW7EmUaZ7wS9wl3ORRBifABrRkACZiYS/M+Vl3f+NtX3/3ldxmgSAfid7jr/BuPq19nJ9fAN6Ilmub9KBjMQMc3EC4ABFQKe20HkhCXLUorJ9Xvp2aWwJA7EYg+g4ZTqvEmvu7SWwwzraJPu3PqR0NOldIEVJsWe0N6I0ySvx4+xtxOFSLjSRUL2XradeTIwmAeJTR13aISD9YEWG6Zy8q4hRwrtGIW+XvQDNanx2Fn+Xsa8RlCBrhhgOoQaoOG1fkArM7DRKwh800iOBYxtQw4q43DyAyOy9WOH4lWM3mXfNRYn4h1SdZvz99yIMb1mj5UljBGoi60yPmCVwrgHL7VOU8u0q9ZPJ1BTv1V9TNErzaeWWlM4gqf0U/lrPypnCVryq9FacNAdU7R/g9VexRnPHlp5J7o6wsgRwyl7fSemVO859+yXFqUMVnFKdVMeJZQVVSoDEfjFxAGmInBcAny/kJ/mPyoUYExnYqOX81qbq+0o01mlaYW0WYKxTrJEej5e4Oe2tMBieefQ5in16+3m6fgqBzBZ9vcYjchhxTRTCqgZBP8R9qt4C5HSXidBTMqZsVJE57T+5jgMDNhp56aga2mzcoH0dAqjRRnV+s77f2Ms2rbv6cGj3qU+sqN9JH1JhQJcITxm32WERfadZuiSs0fH7XV165aGQRvQckRn3v+zWZwmlxPZFgulVY0wDVxGBfGPOH5k2XTihqk8+MTZe51+z51qnn+H368UxyKE89fCs5oOBMK+7hiDRLYx612Pbxkh/arlCBG10XqguX3ElUJYVgejrxqVRPitVwG11uxh6gelEbSFhKhhdAkI11vvLYhkydZBQWXcXm79eV2645KftQpPKIRiHvHS2bRdSEyBHMCH6bM6zIQ3c6upZxpLF69Rb0KbanVBHdDLg7V8B7Mxh/Zqzs5Y8OM99PjWZjxn4+k0Z8Oyjz/42Ff8hHwoBJX3yyOKioCeLa8PkxUIzlPWF4lymEYR8yhqvjjJVKUFBHfcN6ToRpKjv5IV0aT0bLbQLhoxSRKLTX4HQpYiqIoWzHKzpguLrTr1E6NX41TsV+nFv8grrfucLUzgOvvpErhOEf3Qqf0Hr6rjm4w43GGR6y5BDwMr5jtgPugKQwAAVQg3kJ+pPNzOnxqOHY/U6IUngabnRSixFgDPsXm5t1iz3/kTujqeeY/Wi7xK8jTSZzZJOQmVx44B7Ao/XZPA1JOtdTi2lPUlbSNXBZJSPDMQjEKEhE5bkvXmaS8aJPUUl54/rYVZ2irWVrHMr7vu261hrVm15KrwE4cHtuu9YwdIpxNJo6wtGb5Qzz/U5d6axeNSD2/m53WhhggS3rDKcWqnW1XDKDkRx1c5MVqGClYIqIw0F0/lhHKcazm+VIFRJjk1wnO6FiCWbbUyvBGbnVbiReM8hBVPCTOlf0PPk0Ie8A+QDZJkV2WkjmbvuEUDvnITuITCboCXr9WaT+GFRhnlZ7ntDbsXCBpCbdjVhVU+/e9fsaeTuZTJGG3BuqkiPPEzOuDOc9qgLlq25X512/bsktvEYoGDBMZw0dXkkNzr1+fC6hAb5ox35NAWBBCPwaIUBv+2TCiQq1ZhKIVFNmshNJmhdabMm39rHWiRInIptXM8z1ngKaNzTTJZV3sSAVbgoilnyoZZIehkx+Ggc08OihaVcdCuKlFo5Q95EmV6qiDYpM4s4FVmoAVMbrEb3Yp6xEg6FkGseBJXpdPnbmVXBq5lZtYIIJAQaDcqTq60vPGrTlCRKyoypVuQiY4NS61vDSI4tySMQFlThvqAUKmvLhpwfGrYj6W4R3aJWYGF6cNO0bpkpTLimvSukNMhVwDmK8ZHS1d/ZLx6ugX+AGclXYgQBeEHVbBx6cAnG3iM23EpQW8Wyzo6ydwKvBoyfLitiOoQ1wF4AxW8ZcQ1i8KifGJXFe1v4S0rvYWWSbKazitQIi5MXTkOraZaEilQHv4bJjTRutymID2MaxxGAu6ADhcOcQ9YbdzufEIFCcMylEOHAGSfg0erIEa2E/96flPljqU2Ar7wRSjnv2kmuUtE/dCwFMCL2mh+wcVFWP9HWdgpImb3HKKMfG4rc9TDolO1q0dIGmTAxtGVEX3g1vUW47ARZOF9plDaFT2uYIejbhN8XQC5RCMfp1VC7Um4JC519dqpnUqPrUwfODhGxgGiq0RHz+k4Mnfd6ItDLAD3zHk8trzd1tPe7OaqZE5JNkYgN2L9nZvu7mGggQ50U24IEUenoFTzsEzjZXau+G2m98BAls5pE8jUJDn30M1kQWN19Fu0Dy1QXWsZUF17Pl/Nvill0EY0sspgPUJmv3EcdEpc/z+nTr9/ktA0khUNeKP0uWX339prKidLq+YiWXke9GF9TqRfF3V38sCclAgESWfIwzFVSWIEi5nu/jd/KsbpMmGAYVLI4w/XqmMeRGkvBN8Geiqf5eLu3puwiyprJLkBIPkwgm59Mw8AHDpcrS4GFAvgY66CvgX1PctdYxCNUH4OFM57l1IjQeOWR4j0mrCBFfyjhkIxMzbOGQ848mJjBFdqdPk+Q+HaD9P2x+e/8TSgoN/EDStgKL52/M/YKyGlOmLrM2kZkGx1oYVyXtblSfg1oIk6yhhCrA5gY3zOcYi3Isc75uhR4beFkqQIJIaBR2I+F1sImB+CmX1oXnQC0q9/l4gMJdCuvoD2pxw7c52zz97BDmbWZ2eOQpkIrJHakBa3xIYlq9agRvXkk4PdGyDpdK2yhBbFviCBruwVYa6gKl3QRdaZTD0atQPuEOvSmGQ9NWI3Q6Rvvajt6n+4oxQqh29TXnhOAZjEnhnI8cYxelNhPdVu2PWhbGaFNSWOA9u92Ddg23JQLyYsebI0XjxpsV3l5fVi86U0VPY7yh8PB4VtpyRsGTb2bJqDU95UTRQj69fD9cGjNbabJnXGmdVmcMFd66XLU3stqj4G+bnqTAIIhJH0UFV1uLpJpQeIN5uA6gAME+XNKNilSf5kSiv6d9ETIe7pesW47Cm517RrRhpVWSM1wzeCcgYTASPzLaUHwqYOC82oWv0bVxqOVdx+3bH4GBt0m1ZkueHHFZgBDBAIDCFP6PaV9r2MNc+mTOQWLi3+9deRNq2GvvQvwNWo624YeH+WbB/q5ao2R8Q+caxZqoC+/WGAgbMUtYJwK20kqmo1Ns2CcEnYtUF1bDz8j0ZR9VWB4OhATJneGuzHOzs6x0lml1eLAiUI0xoJxXKDoVrnGEKL+tAKVornr/eCaiTjM+FXTxCpO30pXUPgsIBBRrud4PeeeEIkOeF5+t4u4KKgNGX1QUkjGCKBNztTjfYnWvgWreg7bQfOJ/t5lTh5K5q0eUS+OjdVS0qEElxalG+XiJ4DqE78NP1Gj1/23m4YgBosxb18zRCywZkRtsIVV9UZdMtHMJGw/AdLBxCxdeXywQZoMC/hR/+xTIh5xMlb1yHChEEvlPoI/hp99mjIIk5EdnTUdjJTih91YrTV2922XNI++o271DzdasZQfP7rS/Z147WFwOtO85WV7/7zh72nT3sO3vYc/awO9DqeBDZPCr2+83psWq+apvH8AGvWHWJKt1hpYVMwSQldAmMYc/9CaKvnj8GtfK9SDBHgAMKwojet4jZv9Xk/IOrNcci9kk91TV0WVwUoro7qBRigug5xTuXVeqvmTj+mSoMmPHykp72N0MBm6HfjCLnQQE5Vmf0zcQWH+WX79qF+gSXAopZZHfg2/rtP5FnApO3qgIvfnTiyNMxbc8fRRVcHirno9fIB5rJ6n99N8Scd4TKwdvovN3/7Z36+pHRen71jmg9jVWyLGDk0Bv5+3988Y49qCWTFslfvGMnvFpVqzWFIEUGK1bo+Q+tbKIaci1Ou02e78SmLOrqkZ2wlh/J7uHQ5vl3nIltDZbsxcaSwK4vWOSnjuwmmLkf9ZodcMtyEB8TuriuUqEqHSVHw/GenSCle20aPJ+oENtIu/lTn5C8qNC3okuAmO7LsQLaYdmDnojClYoVlljDejquklzPv5XGWQwwd+leWxqko5j3UyHhEUhF1VqmNNFCWFH9fS7l7AipACEBDLK/wrKdxjBgd3sYYlruvDTyxhqMaVmFcd4RULkvCNrksBBI7KgIBzs0CoSxH8Cb1id7abN1KABUoOlQgL2MRzCPakxSVZy426srrnIAoC7z4zhFZsumzBgksMHsw6zWcVZ98mQ8Uw2dMtp7CZXIO8+37Kyxepq2GWXNC/BtJVkYSoAsCkNiEkNYyh9JUAMt2AST5v0+2mu3xYCtaozubpPn/7JbRI1ZYFkDBXY6KsekpLHcLznLywp2k/4iENqm9fEizRYsaaUB0kJHAm2Cbzv8NG0V0IPWLThIcbriqrS+aSeFQfYXakx4Jjvo5xiiuW23NdFhiseqdLRClJGeh5ocKGE8e6ulzXRqdRRyRZnXsEnF/5tSdHJJHSMWtSOhqpdPtpfmLr2trt7uonJw7QVL+A8n+BUhkruV5KVgo5p0sFJIgCKzQMsUlyLDy+oWl3uWZpK+wFJ4x5VZ6WtmghqudMtmqcEMtLuMLkxKGYYu4NVYV0mJbXbPMMXAJ6Ux2BTJkfGrm2VmJK652+8NqWPWB7g7HlkaVJh/2mtrSvMtPWX433KIGg43IxuLQOOQKyCXMNWtuWQ8DO+OFOfDEFpc9A6cVZCRsDOqialQoGZ40QaOMJPaOmyEv1l8xCKNvcVd9HCyHzqOURldeCg4Z8Bv60yGU3AcWZT/156CZppysbq3Dv8FrO5a8W6ve/vh9eT49iDJlcWhbFggOvh53Zw8Sn1rcvLUQW22EX5zGixPZ9ZhvgfN/mrGmjYs8KHGHqdiqbiabfZVWuc8KLhJsKV4c8cpQLAOOO66mb1Ht1Pv7VqpfmSW7O16/v2BRD4DuOLeqAqaeEMaiF/xdEDqbN4aUMbHhDl/PEmGroiI3UFDPaL2C2sSrsq5aPJdHRxmIL/ZkZpGzZqZpQh+SRh+RS5Xuu0wVu670hwpCVSf686ICg/DW/0URhqFMP/7faEz6bFloG6SFNuqtvKuJTs84uUU8C64RGlLm05yLCc7OAAn5pwnIqtuucQctgyAoWQJkae0sn9pjVJUsxJCJ0by4tEMHPVd/EZF/JF1Cd52nXoJYRoD/AMV5ZiHXNYEqjoZ6YpuAAguvP/tJiEyxXrbJlXSTnzUaCBI/0bJvqXgMkf2NRFFQJMcVyKFqOuDlsU74EnAiHVLjYeQsLN/3hLD2VtlmzSuIwOCOC1DU6Wjr9s8f69pUwyKEDTpaNsSz7+o6OjU+OklWkKi3xOToE4i4jlL4onOxcrmu2Hj3n62hG541Kj/3FTHjBbaLmAAZVCGDDom4fnOS0LymCu0CWTGoBYdbQQvMVjvpCiPYkgLDRKeFqolTgDdAxcryr/ELKgTXkI8pQT7PZVXWwFMB7CmEchlKeSMF+KB+oHIF+gYKKo45U0T5FtcUTrt6QzK252QADYyqnhHvBxaXejUWDEsFeqcSfY3j8XRNUIzaZ+UOK6u2HgmuayuN1gmyP+AuCc7L9vWSdSiodh08WHLFFGxHcU1EeRZAFWAAA0J5vEt1Uo5phqcNK0TyBhadwrDurATYtU7x5wXjJQ5KYzgMeyGTtEURXdcIrxQTH3tZO+2aa82lonK+m0/CSVYdWhl4uj+QOqvpjiMfxDbDhX9SzMbRqJ81E32bRxqFIvTogcDejgxqObrXR38sDd6rQ15h53BjDU8Vvaw3SFtoZLEydUBS9vzZQkdmeKaujN+AA11zAjGcAPI34+O4lCsRLL96MEwght9PyrFcbFGaLNGFjrhzJ6JEGLvfXFcpDs3DawYzeCik4+vi5QC0jgoNRvoXfy6DNuqGaDoj1NZzqb8kMzUO4YAjTf7uLWuWB22Qu04n2IOBkB53iC7SYPZGaJbRpK1TntvtjSrhpCMLrDp5fVuM+jKnjKd+h6xQPTzian9tedfgHTuugrYzv6LnU9+FtKuWp6k/5Pj+54NRZDAmtBi+uKXhEm6LawQIKMVsAFpmnZpHc+PpGYlJXQhyp3YGkYDUskQYVQtggyqptUYv5vKclc11Ld7mu1e+clnL7pSw68+JPL8m+Yza1GIkBRmzZRROx7980HYoR50kCHz/K2R45o9v2crqcx6R6POTKfCAao+7Da1CfTk6VHHVznBJz4xPqZhRCOavh4bgs0OB1snTjftZopoolUDs2BIpVEYRydAjOoVay6Iyhz3DaoRtzraB03eyFP0fPnrOvsRscfU+bGMxYmfbLybO5ZCA9VEyXGFvOkWE8qjVSGgneeORkcpAX7MeaQJiP6LVUqgkBl6tB3viMl03epcfy873dYUGQo7NRatoIUz69c7QFFyfLw5LCdK4HuDCnlRYdrYL3pVEiIBEidRdhGpbaHXDBwjtJYJPX84qiROh0Se/36Q5FJcxnoDWUdRfIwT5iNH/YS5LNYKcOGuQw8nRlXDec9dbBGKJnfhRpefuZEY1MvshEsO7nF0ZkEESMPaynGIK/qLDlOG9O5SAFpY+Z5iWl1+5C0BoyUzfig+NRSNEkvBM1Hpqg63FEZcK4XQZFCk8332UnkrARKslaugp5LcMyTafY7OFFUzxtO1fo0KFcFSu1CVenqMnsNmxL9oa1L0XxfB3U6mScEzudWr+8BcdbuS492KWMDI5RXiEbkqTv76Tp1OSrCWq+Gqkz++W7dax1Ft8/t36pEfHerlye7uT+9caTNcvfP5u/TZ6eOChSQ3QIner7ZxUqJ/9461OlQGKeuJ7HT4/T/VYZY7uhy4xoVFQG97jUt26LzGh9ilK4aIDmNxgiXGDwdQ/+yE9YVaCM15a0ALSTpuTHgMCJZpLvaYNVyeL4AV7DXtj5QJIXsmkvskWIKkkOU9/7nrIMW+jNjKPDniJ5IRg3Ho+Y/ggBahD9qNKqvHWGYFd32Rl4KWVfGm5sk1xuYRVXg39fAfQi1FnQVVFEa75wAREbe55xmrEkZYcefwb/jrvFHQdJZhZn609yGDTW+EadLJOfhRZEFxYlQ7lUfI5Um9bfTaq/KkDOGvlVYEmCOUWnyxbfxHHmfnGQsT2ECLsuyxT/yJ2Cde2TVTvXIpnToN2/M4IAmf5FBNJqufL3lwBBWqRj3W2xRqNSfz7IO0TwSRj7AoKFKZO5fgSnJyTMKTvgtokkROSViSvwYGg+8oFf1bXnx4pCIykHF6C+qrgHpD/CH7Uz1J46oS4d/y8vCLPBO3upSXJi3mBghVadjvsij/bSnEtxDiKuUQxQcc7qD4GFL/nZqmO+p/V25ERZGhc86phghwNVTJGD6B5ue3vPg2D8X4Nsf/jJQ/J4PxO+XN/kJxHyF3w6DM8z8bu7KDg9Mxsec/VmKohMfpEiiXAKO/33ruKJAlgIDKe2o9UGsgeEF1HdQR1Zr91dawGEb7iwm6URGlcC7KxKxd0sqPKVvzg7mEbNtoRWX568vE0dKvb0P3GmKCDNa32Sr9Gjv6m5fxUI2drTBAzCrrCUsHr8FWGejC4k9xd9GoDFUbmqH0gWpDrTJYLGjsNIeKBZWKo4veEt3vwrKVPmu7AO+rPJGVSLHcDkKBrG0jXpOOg2KI4rY/AJHi1q4b7RcCdrFqRwsBH1t1fke8AIjPlBdghXQq6Fa6OWFQNjwCKGvmdVUnBQYv0flw3zon4LvVRedcWz0VqEbrKD20cSfxvvEfwxHz2H9gdlXkBSQTdU/3e1OHKowQ3QuZCHFJGobjBS/+q/ZQNCWHHsoQLY21zeuxD3v+E/P6orxkggMWJxXy6JOH4g0We49zFaPh9s3SxZDEUhBXs1TAku+CgNzBzpxBLgwaRknVGpX4uP0ljiA3H5Wh4ryreQQgioVODbR1748pUB9fzOOyqnmyWUHm9KY2AOlTyynu0PvkTy2x5492Eo93EutOzs2jmMzIa0CSgXdP7mjwQb1uHxKkg+pXmNWponMgKdWfljzpPNR/cQAdU0GpIobHN0+4RflhXZCRBYGizmT2kRMxGaDuysYXQKYBTn1O7SUuGjchnzuPHoWItji5YAhcc/TxygQOe4uLwlvasw42d9FYrksYK51jnnWO6USFbGXP33SU/GoyTB6luXhkFPBS6m0pUjB+4WUmmIsBuyJ509BjhJEMyQHo/1k1KnqlgAAjLhBXjOZSAHLmVaslAOtm22iCut4EYvWYsomB/bAOEO/grqHWxuGQixzrkO85i4oBviqPyGe1aWoISFXXgNpMHMeykublUmIa3DPmCgQzTPxTGD2YN7Zq8qxnZEHySpyDDHKEvLjYQJ2m8bEIb3Vwtq2ff2+tLhOszVHEbBlvY0XMjeIfRvt+ezrK+w5AcBX40k7nFbtumkoj3qt4NjuH5SnwPejiZ028jlttVfxc4Fy2r9DB87pi0xjyskNxnZpSHu6BdaSC0Xep9R8Fxtipbh33YlAgy8JgbUC+oWqt46j1HOYlzgdKpMzqAjF84U2X/OiaQig3afduqjaI8UI1DNy/AsaV5yHgBfzbdSZ+IfOi5FnuLF09HRZ6/uOxI9VNYTNULC9UXeuUheuY/u1OOyZa1QXWheTyRkfapvGvdiQKFenzoTpzld7f1h0PaXj+Lxb20WPtwIHo+Z8sfWQHEP6XC8rjBy8a5W3JOMjxiccK1Fj/OawCWdk4q3n+o4Xl9gkHvRWrcF7d0obVaLE02voIyeD5d4cx8Fk1ba+X5JS5XuW0MaVdhNRQA5RzqgHhHzathA4mAM5WZYvCI6P2O0NI+XCS9uwd3Hsa21Qgp0euqv0/NX+24PxKCplaesjSs2yGbL9ZcEjpVM3kDFXJr2ke8iQGKgod11WMAOACyqYmMMSQQpNHuWEqABIewS2Bo3Z3KGjcvNie5FFX0OQEEKWx2nvIuwv0HgzKIUpexjyr5LO344C9Par+fFBqha2RVSuEVJNheIZwhyV8IhJ5b0wFjQU3OgPSG1RI7QafuBvloQQ+NViEIx4nvlOlyAvIdxBqR4uk0W7ugyY7Fb4ghTYe3nWqYrQUR+OOUz6lJGsL83oGn8/M83cHjwDmUui4Zy48GDykZei949RRkAAtO2yPeKJJSrnV1aA4RZLDHLDRFVLZqQV8YeIGst6yoEeeZiMzf+IUgZarYuOEdLkPwLcmjourWNGO7vjyhL0BWwVEySRLrpZJA35Cu2S5rtJRET6iyun/fTZJGgEgSIAA/v/EFLxQghddwb4S7PcFz5Wgc44dJdhRglX14asCVf10rihrH+abOdK5fToKr3E6IvX8Hn6GC7tCYW2suRg0ShHd6LTvseNjYti51EhA+1heNH7vMevnLpPXLGAK2BXx5EZR1pkwIHial/bbtuaYvCeqnHiivL2A71C+XpCfs+2fV8Eb+GQMMAtxXPAs/JYHZS6/1zyRv1MBHkPvO8NXc3Bwav70/IdDeurPP1G55Qg0htVHT/olRKBiADLddGu1f38A7i1eTj8bpzU5HRN7/vb40bRXzbNH42oFxMagUEkhc4Cj4XoL0qFCPPDn2gAj3zf/JGjGaStbkvBkIfIXEaLMRXIyCnqg+xuCytCgGK+W7kSTYxs/Xi9zMGzS8ohiFPavpSBJ3EAiVNUQCsyc9PxRfJXxnk6x2fP//KPDkRyKk//40TsFw0MjF/+X/5TeFdzxp8t0HlY51wt+Gct6lyEb039fYBSXQ3hZTJIeyIrGJPn2HTswE0fbv//vd+rt8VLucesFD7xXRR3selL/5/9IlwaZHtuvlx0+dlfLDp8eDI0DV2d08I/hydRp8a5oNoRFA/+OzosjPSiGeMnqTAFCLTvu7J7+hxp3/10ujcbdE6sEkGI5XcwdavX8dRdqD6QvrnbqCHmIsddLVnMcXrN+k+vtQ9WGrOEat0dZ5fcs3J5SA9A0DRobx6QkA1xFYp5zivqtsMFb67XCWhuHv+u2b1su6FZqoY7hXNoR3jFCkOQVVBwN9OOeW0yPqISd6+uhGKasRLE3BxSvdMrqT2B3Dkb/BKIVUHhPkKAfDR2eJHzOWT0LiWiI2n+xhDamriZQwxIrqFzwoKya6EjzOBQ57ojvuEGT4Nrh590BsS7Mf2TKLdwiwkSdAglFzOVKh4sOvXl0SYQ/r94ujI8rveYNG4bJ/HWVdj8UosfLCleMDRGg32AX/hggU5OJBXg9fQwmQxNRGz3/sz5O0zyH8FPCysoFx2SIPX+1L4aVfm8Q/MnRH0o0QJXrGHBSOU4EzRv9ZnhO4J/82BBZ4wuCJIcCsryPcoiAMNq0fjWkD46vvEzbuWFMx/M/WqKftv2PtPGlt/649+WTZEHwqR03oLhugGVZdD/XeoI8umoha2Gh4pl0UuVHwbl0AplWR4F0YmZVIkmcAkh1WEs5SwrIKrVZFh9CO80YpdDpI5JyIUSjtT0KxcVYKnlYBOn9BWpxyldaFfDxUsKncZyqXsR3A3gX4NoCO2HDUEE4LYWtxMuqA/gFj8FCAjMYJAG7p07EwxbvC91nxR7V1+nLVYw3Npkk9ksuxJVW8s0ei9MwqPZe3jLgu3ooYi9ccGDt+ZiiR1J5l/qxr7uOAmSR+32osCr6BHeJISOe5DUnmtjOy81eu6wndBWEZ9bvmyO5tMAgTxzWPPFMFRV1o7FDcGSN4hVM7aTFjCKsG0ZLZ4ysGCKsIgf9LY1+1nC3NMHS9sh7fSV4r5B5BAgueY3dqJqXYaWPnUroZCdQA2okLiBezXzQ50lAbm1j5ChIOPVBxdkUeEIn8ZsaURQQLxaznRGIhRAUwXVzERsh9s/hL9+V4dFNpUBW+Z+1mh+3lFiieyzm53Q4s+4l+ZSlIsF6xAqQlHnKrEn4IzdX+amrGUnoXNp6vS0q+Wx5dlRYgj/ArLNt/2EfW+602+T5t/pajTUh95yocYfzITy5wznC3Awc0/Q7wpSaS7RPHo4xpQKrJkLKPRrUwnEBmDjgbh8hcgW0xVSkDeUjUqs+WKDOs0U6UJJtPQmHTgCEIsN3MOMhTyHhDJ+YAaYH3LM/t4D0qAXjm2l83FF92VN92agaoH8DzLAE53S7wedr8BgwN4WMulUDqI9h2AcYDjRkk8LvM354vouCgWJcara2j9VcAqii6EPrTFGatT75rqQl6VXwTir/DuwqZeyrQ9Q2TbyhIBbsyO64sAM1uFVW3GvFVpFjM+Tkczu/tBAZhKAB9mVA0GGrJcpbkRa3He2tIX/DIY2zKE6Suw6Jxs+CR77qkIflieswBElUcJ1X+/JOTzjpChHet5uR7KzFjsBEKSdD71RoDMUu6CI8DqZXiHtuHYiSCvqkbro1JmIa6yFRlALwVyD5VTGHKmi2bghU4k290YvPkyGtNzq1KZZad4BIGJ7cHbcI99RZlH/sFLcEw3a7528N6Kt8Shln00ScJ6UMYnYN6W+DQ6kekgUDWb1QwFxIGvJa/bAgEcGsRDvEAdy4bSkCiXSWw954p8FQxP8seEqc0sy+VH1vT+mlQ8mCzewRJ5/S1ftPR7XUMkKFvFG2DBczKcNqt0zXSNAN6ELPl1BuoVIZr7zuAXsDiJk9wM+9t1ZST7R/ys4FwrCZ5JnoPfq9F45zLtBSJ7XGYDGL9/rgodbFZyLNqzLP2MweWNYDbreKfbzPDHZlLOLW5aUiSerUcRMWDCoulgvATVMeZ0PfiIWXqksmT/uNnv/KpWmtb5SI4GxcQ1MWLWCzKqEBCG06bYle7WJOhAQY+W6TKN11TRYPh5SAgKjRsmaK2QmbOwBci1I8WkYtl9VWV881/i3g2FmdndQ8I6r7Ba9zVqbMAC206twthFkNf0s25tAM88nSh7TItHiwNTUZALru2ebxMtr0mJ8sq5rLaqmLCKWyJ59Z2iJNeWtkOV7Ra1OdGBY1UmQKpQuQGAjlKPvuVuutGXC/vQnn2YCidRMts/HOMurA4928sC+WOUKV7hk4sFBLpp03lfh4mU5mgHWYHc7yMnvk1N/prYfPF+h1Bt/+zmPXAbsGEET74TxwqtrzyIato5GXIBPvjimiPQqhITkAsA1xxivItNcJcaV5hg7GzZolapEW1612ui3rahFHqM7A2x2VHHOCtIggoI0fnn/FEpFbw2yZIqtQrgd8B/m5i0k8JN9xi7vY0I3A8z+3BHozHB4bOXcLNNrxM9yHAR8MU9FnCw9ANdwqSIn0MFh9AY0ifPWWR095NWsOfv1uB0Pt+pRXYmfh4Yh2YHSxN3DE8IMdfqCd198Kng0eQJdCPjtGueCe/4lL3T3EbOETh8x9I55/06kL+6Qy3RyUgRsojbMFCvzYcyo4GrecioqlkUlikbpjKRFOopGKfYHE4P6DYBn9avHPKZzYg0VXcOnP2nZE/AZL0/FhgLaB7O5Wp3hoAXWXn3T0wIE1CF1uCm86ZJ334pDZ72VIgR9/3lFAiEJYCrvzyaCG53/q0hg/vjn2iUPqPqZxRnV0jbt92VMYfsSGrAtGP3jpzVXfswU9zd612ojscXis90ytwuGcTK72r/8YUvnPwYzHfPJSKE+c9le18obMoHf3PdR8pdEgx89yWWnYdVquN4Y1Pu6ICOqgecaddnTwOvXN0603OhiYobOpCIAp6J/LaPZ8ZQPMdOFbxqZv+Hqn8XCu6GzUU9D+4aZX3dC4gbSzz0bp1lCb22NKPMFwWiX0LrerppBCJ0i57Q3pIISOaBXXbMUGXb3TjpUB0N45eSgqSLRPRFSR8QIWoprITGx/ciXH1cwhwyIKkN0bkjWsAbf6GopYIK5mbmKAxj98mcQRIsRAZrEa90TE2kDKAjq1g0Og5Ec3zVbC1OFHUBjMI2HJyIxtjtvqyygiqQBoMPniRl+J+BYK9SZ6vnV1P23hXhfWX4cYCU//VkeqWb7Q8ugKLQTjh12h8+lf72hRsKzbSqFRdbNY40Fw8RpqUg0Bm2BAlWjRua53NbCqa73bCtkawETzoCNovs2mpZnCDR18pEhgfygyz/+7W8E1O4POUrOzVrzb61sKRaOBN9C/uE7DRk+hIULzTREVznTuX5dJWmfpEDFgHcS6SwFG6E2XQFXaXdUy8vKDujJDdISmV5zUo3DoaTTcOVoDMbfniL1RrtkiDADB3NUhi0CECgWBCREtdN3QatjRDOYi6F0TNHr+C0wjcldLDIk8/9rhnEHW6cHBqfrL81cbwwMnJ8249aFicmIyrupVypEkNNUq1zPwB4jQ8Npf6XJcgPpVuxGYDx9aTYoIQ33UCsVbev59SyvLMzya8BMQacHzncwXoAm5ME7WDC4peO/5twfEkNXp+TYlBwEZVEam9yUlr3LKq/+b+q1upo8j28oXfJm24kV6tIo009/QDBuUXwAlGfSX5287yTcqIEk2CTeeO9UQYadI4oDSR80D3P2miAlmKD4d5f7IS6vPj0aVIUvG1L7n1I6jlgnksVODh2Hcux3Nw4LcJ7ycSrUpB9IVfasRZoU2LCOn1m/Pv2QyjUxFtdVnHtFcIi0FyXVDCauqEVZ6VbVOYkIl5ynUhclrqpk6i2Iwu87CbiopZvyDGIjreXE2VmP5Uvxm71i2ZpP63ZhLl6F+TaV5I+fLevxmh6GBPYHhkUEMYJLX5e4VnS/VgOg/MGBIAMkBLAPGCCQM4Z8eP3791K2TUe1aJ01mgTLCIOERyyo3PW+PK1Mmz/ZAn1y+xQXYygsuoFHWF/AhvqiUDPjL+KOtlpSXMHABjlqCOLlCFd6APc8JePIbagEbxp5i2vYFU0yr+PqzhmumG2wuxRuTisYh9vxBjpw3Ixw5bzx/28GR46DI6VHpvHFQ6bzx/J2mrbG5u8qWwCTfge8iEXhnnUNsieffmaqloAOKo6abW42Y0Jt0V7wskQEHiXsODtQfd7sNHVCkEXmyQB4vkAduuZYSttxaXw7YTq9v9trb0OH1ngwyzvo90fNZ77UrBorVngCW5NeXG7IjMLPqnZfUgNmKRIe0M8RmdOoWeP4oV1Kc7gZ50lhNK6YuktvnZXrTbAQXsEFq+mCAEQmAhoALCT7F/QEdfVJ0Lc8wsKX9jZ7vDxxElFlzEezrbd3DAU0F8xSKKM6EVPRMsThSG9BrDV+TYl6ClKimDR2deQSoNMcgWW8kUwHKb+o4OGwFlPuIjmbgt4UFaaUrgKWKrqIi6x1Ur1oN+N81kw4KQP8KEV4y23IeEyVTc4GwD4GQl7xA7YLWyIvE6wSpYJAtQp3A9ZE5RxcTS6ZQ9MObugF2kfG0zmvZQL9fscmeMnF0UbWUoTyK5exy+zOepnkcXjO4oCCuB/nCN4w2DS5Hj+hqX0I3ORXpXMEBHH+Cf/Tb93vtiBJA+l/32/d77S8G9F8M6O8P6O8P6j/X+s+77a772h+4r92B8+4M9LNj9LPetqfHUbHfXFBPoI+40QoU1oA+pC/Rx1xRkpZMjL6EzsRxWzXSwEczDjHTGLpc1i0pcS3h2LjtIBRrhz8RYIUnWfNFYW3PzV4zng9JN202siBPJ302MuAfM1tbNrIdJ0xi5/KAvQw2duh+uu/mG4v5lACwor3di0ol2Y1TttMh09Jzs0DUGr1RfurSIRcrE3MkFDzJglmZg/vKJrJSZGKt+JFLjBx9ivNKVYpsDeghWNEiJQRK00obDiW1t3ARk9nTByJK3naoERYbeNDH2M1ile4T1OVv+gRj6hG2HrkFGutDCn5fYHCRaZ8oTNqOq1CaI1dha9gvuPf+dyxxgKMJ8U9UL+gaIcdNPM1gO7jiOGJqnwWZ0rA8hh8jCO/DvrjhVoazZMjgtblI63ZXIVJepRpqP284ONlI58xUVICYR3it8lAiMiutNeeJchJAE+VNheCDrryO3vXpJIu027qsE/JmX8VW5SVORDatZp5yYHg2JLfOM2v/uITH8kA7lX4GExFto96PoOjgvHaSx0ARl+Zhco8o4pzFGYosTmRzlmcfqqoJTNK5on5QeSJMPNdECgjhhIauwM+v2uxxcDFdQrkM/++0hgL/X7FbCfev28izQCSrIoUIw/EJbE6ANC/EupabBp9cKCtdAIgQGEQfpwjmlA6GGBQVnE4RIjB4z38wVsWirO6zYc6qH6SoLoUq1S+JJyUvT1YR/AjBUw4O2r/Pq2olKJe61KTlFCdwoR2CNPQ+vh+cBIk4BzMPjIPkKs5BbaVpXlcPjR0X+Z7J6Y7OMF0CIKeDWhCncbBct/qLGZwMRY2FatCLsSZsA3d5y6GA6eBwPxsOoYqF/ItDBLNbSzfGDhtKqzGlr8d1dLB4CS3P/3ZIC7FHmYS/xzoz1Tz/q3G1tCoWdpVWxcKrEnyaiL2FXZHawt50BuGC3kjN8/91ud6W0brvUKJIKpRaYvjRNdimerA9GBDSOVTW9JAOrsES4xZapVO9ovn2dIUFLggtWzKFLJxKOkJblfF0Kkp511RSy6miE4WvSm7YcgpDUchNP4CW01ktB3DgvSFh03XDatgnUDwdEhlMg4PcjNW02h1WGpJoyjViq1QRaw2VdDos9HzPEA6wPGZ1kiylSJGOMUUK92BIw/O3FylSTOD+iJoiCrtlqBhkkRSHuuMWwnAC7GTNOqjzH3qkglpg/QTaMovTMQ8bqNLrfQkPw/t2K6RzdlvWrAZajGHB0x3qMhvIGQqKVUcrD8O9pbgjbefdVQumGxMTGr5BTT+CGVt3Oq0d3sobHTHmvOGBFmugjouzMC4h0QKjEj83NVREkEZKhzTQkrW8kqaM6qw1L+NdpwYQSJL8mUPeFBlj8Aa+fDX1eP7BuPqY9OmCQ+F7pg9Tev5lMnQbXgf/+fjRqsCS/E1oQm87Dmg+HTTY8Na8MTVdbIAPe7Einf3RYkWMgN536UHiLM/0y3HSbiaJQbtpM1YqVNxSkEWGCMQ9LswWxkHzZSKv7FZXEUsG9m2lj4cJMmkWzEvjQ/N8a1yr+UtPKaeDsnZO0zL4zqgmM0p37wwJ6YqtEd9l4ORhaBGi4rb94AA5vHglbjhkQMBWlS4JPJkstC4HHZpZ3XCayWY1RUardsowOXg1kecsh3QIwF1qTVazUVsmDjLQZuL+jyEdJxErD5ckYlWKRC2pNwkaG+jE3Xx8w8EjesTLtC5uOiT4CoPqeMMhwwjC3u79AVFYp+kJJazcGVDhZQkury2HuNdkXLfm98Qfnr9m8JrWn5BFBT6I7632zqNuRIsetaVI/J9NZiKciZ5dg9L0yNZQ0DYK76LQeO8wxS/mRg3zxtYcVyde1FP9J6wIi9UNUkDAY85kkUuxE340Sqza1d5yauOZsNQeg5IPu3yqpKDKwKKUdvZbi7TApXrLUKKZpak9TNMbJveqQQHr+dfwh8gCjTOWxVW3DfwfF3HBg0yZnf29n788q3/+yzsRgVaiTDsELn95p44KLP/A2QzYFkX5o9CeZnmGNKXff/mjXKR4U8dzniCZPSLIdnr95t16DSAps0f0+t270dwisK2T6vUdeXP1C3F3+u//ZKcj1/tuI5JXeXdEfvtuHUkpyqpP6fuHd+tNJV3H8+5tvtt7/sP3X7DP/+XX3wMVb6fDO8gmOkg6eEDiZcAUqxzflNTuxZ+RsxNWy5UW6ad1J67pUtCCl4eKbQWCPquqHf0ku4oNKC9XjeJsrGGdE2Rhtxlbb/RaoRwD85uRJHbsfhor5bPOo/p4IaMtySC+jZlEo/qQNoLJRC92dutkMcUt5oicnUTEJ3QBLLWX+wrz6Qz9+oXJMVthlJ12Rsg3K2OJqcX9Zs//Ze9IXk5rhDXvHdyXeP7u23Loev6GRYhrZWPvjRDs0g4MDAek2G34dR+NHKPgglD4dKEepgkqDTMVc/vppuvYxgHVaMGb9J+M6trX5I9yA5uaV5hIiaZUZOwkFkl412xRcPUpj5NJfkyILPgpF8xIKIBI0znG5ikDjt/z+Bfx9p5nkKpCEZiWNFhGu+uaHnLCdWBJzuLU888j21owK7M6OQ+QZykr4nw3utz+TbXXP2sb+qzBRA18HVnB5kgD1QLuX2IQT4fqXdggsOQsYylW2V5QKXdoV5UfMPBtRrsfMoVvCfdwhbEIoOdydX8ihBZkL7Rairo6CpqW84ziJJDxCNKpMKVnGQvjeRXt3ekyE3+JQabwuxxTKi0x+m1ncdryBH9qswIXdBBsulSercEoDE6aABPdMyErEf5yGRriGQd8X55OVOpKUU+SOEDlx25G4pRerMVJHLB///ff7/7CCeSV5eQB+0VTevbld1/vKMADSuL/8vdf722x50Hyu+rLL7/g3/2ZHcc7+6QBJYhwvZMf7RzR8DkeApcy8BDDmkRsyqfdJs/f+uqrv/z2WwH4yl99/dfO3Kum+fkLQHjjiF8OTeR/IHScusxaZ4PCn1RYas/f7iggU17uAOVg1WTQiOp4Qf2gN3pe/RLHceUddSpj1FLQhO80fdJ2V1HxmLVZlRgfHlIzI3ZcHj7qqilyIsxV1wHrvJCbA3rESItM1gMKwB5ze0BYipJnh71LVdJOmuuDATUzpfXmgA6s7/cGZBRlh6Gg3w4JNl3JKpSlAPyGZbiu6BwpuzhG62wKXmzFh9vWfb6hpBlk3LPH7j6qqhHSAcHCqCze1qtWAakfMdm74eulGRvj1mQkVnWRCKKkHSEcVdReo6yjpo7nf7eIBHVhf7nd4W9HO4wW9BUtdV3xMtcVv8V1xQvoXuN8uW4W3F7c3N5ZzeB3f4Twk0qDdh+OqeyyWV7GP+TZxrDWNS0KikrH+d+rszBfqaQuD6JRjemQyKBFy5PiRASqzdRqASXk6GBoFTKRhRfapiSfbrW/YsnQQxokNaC+YooFTZ0rrRKhliZ1mhn9iDy60v7i4RxWj0vUAnuAo7wM5Rn6fbGSzMiZuGr93HnJEtFrmiDlaWDd2FNkTJUxQl5g/BTtPcimo8oNMFQyJMjj2d6yyqFoKGTWZQ2BE0ANRcyiJhXtiqzqCWb/6pbz6t3AW7mnElQU9ihLecanmnGPTQNgwkNOSw2OjDnUc7a75miezdmuS33GdjcczbihiIPLJIrDoKIdpOri3z6ffI7G1Pdf/Qb0H43xWSKiOoUlthbqTUX2cFRJT8cPxrRUHHJ7TGfalKCOdqVwz8/KjMrTNclZw7+p33LLf9aSbzZCzQBn8lFWQBfpIqqsKtlysfWOUEWAIxqxZETK+MKhgSu5+7wo8vwHw0c15/5qQIe4DmCdHj5Fq+P5T5fopzmpN6SMPNCGovMOqAy10dly6JAhYyh96lSiPZH7BrW0pbxzH9uc4ncONWULlWIaS4xsus7UUfL8j5bpafQNKm2FPzp6WqXjfoPdfpqTuphiU1GVcTAwJJXQ8x+OHTn6vmi7WnL3CbTU/b7aY5tTuL4pnWYyJHKPSHVU0/OeSyedDHxJIHE/fTqmx63o+c8XKndYdu8vOsD9xA063RGp+4m3x44OGoV8PED0S0L3oGmObPp/5NKySIgpM+ldaI5hu/c2NMftkVyWnr//9ge+zUE8A69TEQdAXr3kQQNP1eBepqf1eoGW+1kxbS3//J0O9/y3Py3lVbzzaYnI+uVbH4fvd/dtDxsh2+4c0rzb5t6WPZkxKlwrruMQtyI5nTvT582+YkPs3CWiTvmhGCai1loRuGnhJom5+iOnOKvTXo0paPuD2m0RJmk+GNSEkkzS6d5Aq6MLWEHrqVsLXY9QGm/8bI08tzJ0d9epQYlsw3JwopPc+Tz1dbQvpUPs3dCAg9XeWlPDWrystH2skzcpmxr3YlpkWw44SoZ4uZshdc3m5cYIhn5snXRZh404yL892823BnUUwhN4dbxBJQK3TDHeVZdie1CxiRfJI1EOE4MD1jx9OAk/4cPnbfX+AW5vfwnFcCdPs3iYqbvRdLNMq9RdtYF45NRpmDOCJKYt3ACnN1j0LReXm1tbUm1VXorNYTmZ896wgj3a3LeGio1X1s0wjjr6obnvqiEhp022+1yNEnK0DHakvw4cyG4+c4URhak09FLGFQmwHt/wvQFFzY7n+e5HDuDESmXbqZA1NRshMbPddKpBVM3z3a9dzQGVKNxjDPEaRV0CLQQFatznoMvs3Afu5S2284bQHEwEDCpLPXutKBGxKzDMtjw5X9aQQowhzhV4mYhgbABNrJZJm86f8CPlgr7UaYbf2n2c5NPibgnophUwatQZTq+Yha9enudvNHJxDKQhJMZoRldkzIAXLY/PzkopAgEvKMurOIoJPckbpRo3PDsPFytORbY1qqW8No9GlVq3zXhnym9z1eIqr97ssufdph32/EqXFf3rXstOr6V71MveUS8cLd1+XvT62e8dtd87ar931F7vqF1HS/eone7jyOZRsW83YZV2nwv+GHzG0TVHe78tS9adnPGliFZ7AmfzLjVvDjGsg6vot3EiBqnaiWf0C8y3j+dia4Rm/bsyTjmwfKwAiTqk92IhoXLRXoVG3LvbTYRmqJuuKf51BiYko5Sdy9iWtPXK/gJ69fbzWkTErr6vBUTsjfP04bie+hC9ca32S1zQnfoUb6r8bnEsgrrKSxOA45axoaLEDCp0TEUY8++zPPvox42B/euiLpcPD41SXC+gf8fmf1+SvR2iNSo8oBK7exdH4JRNQp/8t/+0rpeiJRfHsDiSJ6j52/NfvOWxR7jF/pd3ZALH+KuqCUnEXCQrNpFwjjRVNg8w1TNvdbl+KcJGmIiYjldnh3e6SvbvJ6NiRjZJw3fZ0RXHBSC3JfyHE0X0Kj2/d1UISAF5DGA7HrIiFoG44VLCj2kbJTowwekJ99tud2mGrXBGnzrYEj8Z4uoFVPR6npiMpoO6DYlw2/psKV3AZEOd50PqKQAGTZM47bCrfjJ4QJzFQZHOhyiG997mQMwH0sSvo8egJqMclQXaDIBGduBT6J1o8DHA0oRghuFUmI/hxXIHENhBOVXlD/tvRdC88NrsgxBVb1rG4eAQMA4wHtvg6IKMfxgwxg28XKTbNjY00jwduW91GAJstfp4Lm/koF3zTGO97w4Nx6dDB9FMY9/LsDKAWQVyb6mvVfHomLr+oG6Svpgv9V1HyH0ID8xUH/xyAHSHlI3XOnh/rXbb/PGgsqJSQRzcJa68oXWZv1X3+zvzpd5NkM9EKXbnS81erbJ7uAxd1dCIH3r+7qFu8ayrZAw6FteVqw0/OpAkYyHOXtPUA+AdkHj+ZZM6HTb5t2zm9Ib0EpfHm7YQq87mKip12eRVR+pAg6HbsdjdH2dEh6VpgQqcpM+9bqmgCT1MeQ4nuTMoxYM/H+IZP5rFshhlK1canv9kYR9t67dDus2uXRaHIyc11fQ6sbC3VvTr0QP4ohNzz3+8qIfuhOTijtf7IlP7y8VM84MXp1U8/+niXrrT1KgyDEKdyLI/pI6GExWUoNQ8x+8GD4rTXKsP3lir5PmDV2v21AoGx4apbt7eL4cOUN/L4EWi3PP9Bce3bX8c0tS0c7IQIpiNnNJW9PzdZXvsmhBLHGI+o8HhRanStXWbg3NLUzI5fH+kMTK3NH0s8b01uuatfDWkHeaV3MvySoxcX6OjDfbxftr2wemDQi19q8ChCvTueZnqwmh9Q+uGvqZIx/X2PSC+vJhyXEpDqKIVh8ZPSCpcaX9icgsiit2wGxEAlmJSHXWATslLIKxv+eMbT3Wd4TrKYEHm5bZbCbH9YIut1B641dADpXUeunW0ZaK07ru1zGt65Vah1PE3dVwKveUl84Vceurg58MHayYLXoksONEHfDx8AJ2ko/9kWH8meIHGlNb9bFhXHBciAPRLdVWOW4ExkRZ75hBRP/UQUT/tIWI0doaIIaEhsq4bWycpw3P9f+y9BZQbN9fwP8wzLoSZsxtc24tpkjKmzOzO2rO7zppi2GwKKTMzM2PKkDIzMzMzc/t90oztAUnj9v2f7z3/c/rMeZq17k90dXWlmdFIEXAaSsZMVvN2/4a74Ll+13Mf5Qt1Ze+PYOcPipsqQtNN5J2Vm4lSOZXO+yTg8yXnywSfBJQOLbE/AoOSUbYEFsCX3HCfCKaX7+31R3Hl448CM0JEcRVgPDwrJplPoXriUnOAKM8W4hNIcpDhFBRg77dub1sOcgmHsoX41FCInB84RCexNCS/KkTMrwqB/CaRKZBbGJItxCeHICCnsVgGZEKQZgvxcXgpSLqWvVWsPU2smaPzSQCOgfYXwkCDc5hRLsZn8n6R37RdIpjiQE/JHwVl2kAEe7x9LFc1ZZIcJDOVIK+7lhkhlMvVhCVou57hcLeVUl++Ao4TByfm2CtdZoAP8GpPZF0nPlUX+NeXSEz2opXebJCZSWDAPupwrgCmEz3pwekBFp594wuDx5m5w0oFV5pgRIaHrjZ7IbDhdyA1EAjPOnUH2mdBpnJmPdHlIURTc3NoGlWhr5LdBSuQfnfBgmf/eT+ELC1Nl8H0t/Z2LPCppP1SoFQwq0VGC5uap5Ji1t++kSjwMWrRqpSsjQOU/8ikEqo0AaipeXYjKdVK1xBdK2VbgHbmJKiyOSJ45B8uVv0DDzxTy32snym6a4KU1uIu8EvBfX2rNVhI2PtyksRNzdPJsWtlCOFqpZni5+xlMl6VkKBaSpMCEDhc08q60sEjtVSaUEh3BTzOgAdJ4I25DrqocQgqVFwrTNwvBofrplMo+3ckTc2BOtbi4NVQQ2o5BwqWLZmkckMx3sSyVrZ6wm8/ovBuMcLEvLHxJublaqVZl8DZ58qSCgSIpuYZoWnUihWO1koWcLh1lFgohMN1x8TbqJuqlSLg+LIW0uGD4Kbm8Wi6luc0v9yeFoCvjEsNY3hHlzFJji5jkhxCv30MM0lBzgfxXl9GpGrZBcZX8MVIwj2+YolaGgHl2l+d1FLAyPFNWTuWOBiMaMrqwcS43Gx5Lbe5KHkUk10UnsqI5GsZ4oBajoGWSBbzYOcmr5YCwwXcTQ18w+6CZgagDMqvJjMleGw3gsXnB7eYACugG4Two49nswqSSUIQLnQgdTJI9Q/4vDkZw3v1KoZxom4xwqt7Y+O9upfD926HcyFroBFyeZ3iYnTiLy0Zww9BDgZ3jyKWpkoghqBAGvghKIDih6A6SiwUYghyxwwxVIeqlSKKprAlQNzNVGPgvW2VwHsT+0Qr4FJCO24yY/W4oDl1qPZ2Fb1XGGzL4QBHnBfsnPcKznDtrp6bDDf/QITbR5pU7/GGezfhGCwn7WfJw4LhYBNzBA4/RhrlDS8vK8BzNEGU0WgRjIaRwcqN8MnA0lK4CeRIlAAmNxElqZ0/AhJFxoWScUEJWO7QC7Z+NrPWeLwYZk2Q4zLuxxa6P7TQ/bZkjE9iZQvOYdD5nDUFI/SkjUsB2QRACJOegBB4kkXFhIKxXkHByoEPoKySbXVjcFLQ7tiosEjNOKn7TUrVtZBJWJQpYRToR6FJkeuMMjyXFH4q4TOsbLqYB48/EgMxu5zj8HKE3brFKLt1y1H2UZPbR3dhhCBjXESYK06IMvdsOofp37aE1FVsAtUI8EiHRHfatG1rHFYKM56BFQesa1ooClU3NRQD9hWeGMqEXBiqMzoDQCFRGI0SOB5gDEJWs01UilDXIxGC3qJlpfwtk87BT+SApaAloFVGISWoAccRwer6RHb2dqxJSJFHl+jYUDTaL7K/lYTtGYhmy0D9MCJQQUyKqLGxKoMlmYiR2R9XgXHe10JWtlBehtK2LUA5dVvitsZRKMDO0zcvSMHjeYPTCBAOCoEIBupApAJLhghHGTYMh8XxC9Ilx2P5UwICkDMqAmoQhYJAn59AgGC24wkA0CwpAWRNAYByeLYA6sAnSfaZ6ZxdmhEoCWgWpADhHm1BfaM2ZFZQfVNRkoD+JpIoWOQJJAJokJgE1NQkIoFXGcorOBIYyacb+D0I/G7TLvlYrBhoHC9FqN0lhcrFi2GZx+PFsOCeTgin8jCa00UKRXBAcD6TTi6z7yWc5PyncMPPjoDHmYaUgxdh5WLaGqh++DAXg9k3NE6i9upT8FKyNJPIw53pgaLTqYqZmdoA2z/gWHkhW90hrlrC1f2CbLk4zh/mzTGQVjWTkX5BT0/OPl81EMVZhLunYQtyzj6ievUn/FXbt9mqPtPxBYwOAM7tXrZQ1Yu9XefggFUEuz/ZB+MVk33V0xCmoKjq2SvJPvs2da4bWmoO1F8WpqykO1H70MxSw7xTiDlk3l+c2W58ANwdVz8rjyEK0yDtFKWNRDvPGWu779R82T+KVXukMIsUy19pT3OWzUx/2kJUNoRCNXqV8mfY5IHabIMtIvIMB51sp2NAf84TvRwiSwLh5DXBTxD1CT+NQmUUQjmZNaEo+wEPPHOw9ucUFEhUPNgTpCF9ukB/gs1IDtVXGiDRVa6T/sz9hezOWJksIutQzsl4GpojZwsWY8cSqAYO5ZDZ1jh/tl4sm89ksnFErmGYk+lUJObPc6aXMjOZcl8614/sqw2xTu4z8Cy5CFauZOXy4EOzaGiyHpbciBZYrgmetoY0IoJDNmKN82fr6aVglU4HIs/JCIjY8QDTDhY2oDpeE44MLVt7I2VrDybkZXIpVFNNCjJEN1q0esxkOWzAqVLEEoHqh9XMz6BKbTNEw6ouNkEk1Y7h/O+KC3CjqNp04J9Fq80HZqCjoQaSaWiUaIDwk5yBTDaPmhI04Uiih3PAMA+HwFAeroYRR0RI5eBLk0ByMzEgSoUBG3DYUFuJozUYrDFSfwELRnj0YH3bfHmi3AYSxCrGBhtTTBuyJojMG5j1VMFQu4o1ZjAxlMEEqhBD6y+Uw7VtDKmRQEVRM6eAASC8vEe1ru/jyAaABFFzRRfoz9njPAvImRoJcXKbGECIqipkzGwekRMZQunTgYijFGRQs7IQCjWWVanwDFGjfgiFzTDs9rDQl0bbewiF1GhfGqUrIoNJB6UCIoMa0G3GX33P0Fkwc70Vezs6RI6NoE7GzViU6HAKZiqVseBH8ESzzxfh8wCy2QcglHIdiOhT8wUrh771CsNQrreGEaccgDLTCbQxNkCiJidukqxe/1QHqV7MfGgyAiIO5YAJs28/g7JvmwmtGKovkSFcxRC9yfPILJfPgiObrGIZ044N0qg+VafD7ANNoga3nJXHpRjKoYb7OudXU4sXy+bLxXwu0ZfAzqxmkSIQO1IdDlUUkkR1JDdJ9GdVMFyjQQ6t0SpHztbMdVvp3tB5G4pDZlvjiKquf74fpmo0iVK1myQ+O/FuukR+fINjUc9ZvCxx0gcPRidP+nwIatIHEeIoDf4LzhBDd9VGUJRH8aBEv5YFByGZGftkwNYwv4annVLMItFEO3dg1CwrlHMyj6M5+zEDXNIMvhFw/4QfPIXHcX8GgqJhbZx/pqERcmdL59JZczCBfEraAImaIrtJd/macFBjJQx9Xo4mke7ARTaUeUu00cxbUM/xkOoBZKh6WhCP/Kb5wWQBNV2cjsAasPEgh/LldY44UwKbm4TOlAIQugIQQo3qkxEc8fYsa2UyFZTK5qCoWj7zy8WKtdAVMJeM95iZkoefguL9JV3dA5mFQjrXO8UXlgmdVgcg1OzTgcgtaGa7zfDcfBDqjgVCoXfhQQo5nJr2xu/oF6KNoMixy40SHwmBLUwaeivoAolvWTPOodB2apkM/HJ7GpIIhCETslcH2uZTQiYEPgZ3APvsu1KzfdLxwoXTZk1IbLxFYoONN11/xizPm1xHa+P9CdqbecNtBMDaB49a7b8xN+5TAmSY1ToQsYfDv1FzihAK5a+rFNEgMhkzZWLuz8JBlOW4wDCdpUI7aADCKDYVqth0Fm6gGKLYAIVUrEMRb+vBblVht/V+BnVbbzPEoRRsVoluwTAM5e5qWFj1Qp/K+Rknt5YgY4809ZUu3t9+fYQNkxmzt5JDmVYIhWxrhyJOxPvzmXR3MY2aa4VyqElKnSPeCMHjTO09h8IGEwyKan8P6p7nNWMponXah66GLmZAYNjS9YfNveunuIZNf9Ekau7tJom34ovTOdN+kDWAqnVDLOrtm4tFdb2GWJSJL25kphSAUI7YgYiOY7GZRr2PIjIov2gzxBEGIKGT+ACErhiEiCOpvaNPBunypmNAYvH7liUGUFMBMoQqvgOF5oYywekIKPRmxuGIfbSvkltWMXMJ5CqABkjU9LpKokfDRlDU9NqDEgeCvmI2UfatMEANBCgONRDUOWK2vcX8gNXAi2oUh8q2zhG7cm8xj3rUSWRQXdlm/Fl1eRFnM01nN6HleKHvAZU/JvlpHZ5GDQl+2j1aziKBxGG9DqO8ciMoyog9aEP5ow0Fqa7qbh+NKTdIox6F+mniJKO2QXqIYRfKOSs/GDYXQWCouUgNI/eSQjn03bTNkGsIVnmXUBYRhiGtoYqhXPlEPOn8MxVJEIdHsC19ArP6qgMHhiyX+4fxauvlZmLihS5qcrFkh5zJtmIGoVAONa7VudA1fXWUbJWZLGpuQWSQlgsZf1ae55FwH5v6IX+hPsWPEz8q8dGo6V7DPOphapAnzqIgHjZnC0CoOZsDhVe+NWGWSulS2cyhph0N80izC/BuJxDUkwcl3qLbeNgtepBC3b9UKbL7BFAcdTsYhiE9fxULr2ToW6cqFZ5U6DPoIIXNMMyQezJppD2RIZQhOxBxcOgxM0mwngD1BCUcRN2puECiYm0uTLFBCqXYKkW87bEGzXwuMLlC3fagSdQ81E0Sa2uDYbUNUqjaVilit7MhVEcPw1DdroYRB1+rUsw3so4HxaEmjXWOOG22irm01Zpoa+A2sYqGlhDBIUtY48itb/ZmrND1q0EK1b+qFMzF+8ZwCoojOpsUOE8lzI84ENGPuM4KIPsRJIiqpwskVyFfLqG8FxlC1tOGiC2Z6smYJdTNbAiFGuSrlPPMHW6+V/97FhmNen5Mx8IEC6lyxB5TPcEprMegOFSPqXNke6oeHBX2vNUFht5EuFjiSFE/tSpspECTKKftJrFrONxQQyWMhy5xQZOo2343iVIlsjo1mFSdOGLOg2zEGFyB3ViD+1nU8FxjQ70SCkS9CnCBDZsbovZev2Ml02F3hH4GdUdoM+SsuouoZzBEBpkVZIg9OJnPZsEpn6HfnyNB1IjgAomdwzkXroGJHppEdQ43iWr4JhxMnKQ5YNgkDYGhJmk1jDiCJfO9A8hvCkIolFOrUiGGkLJKfVYG9bYhHEQbQg0kWnsyky6EWbufQVm7zZC1CveLXO4PglvC+ymyh7EZ7L4VDbDuPVT9LNkc+8xyb/j3JggMaY5VjGwdfWbWyljIO8FwEGkddZA4cezO5POoupIh1MTRgYgG0p0u5yzUnVEIhep2VYpo/JgbMSKDrJzvDgGdDvIuYlKQ8Rd5jAcxaxvewK1QmzFCpwiJPjNlZs1iqqkZlwzY9sprHS6hU8paMuPInK80aXBmQwNjDJpEzVbcJPGGtw6i7ikbQVGPfz0oaoybSqZRi1U8VIN1Qg2HjaDkZgrb56TbTCf7KmbolzB1jtjdTdwmFFNQVEhSyXIatWdTCIXyHFWK6BjNYtIKXS4cgFC+w4GIg45ZsIrlCmplShiGGnRqGLmGPQ18ZxiAkDXsQXbXES4GDN4ZK1lOdFd6qnszOoJk0QIn5Nj7nzn7vGWzZqG2ZjdrFjzB9b3C1naC7Y3YilayUixauXJ9e+rlZABugU5OIQexWWEYWBVsb4UGd4Enw3CLt/qsyMeBE3+BQuC5dpi0qoxzolbZnBTOjcMi1pJEMYsvjbXEPkMmnQtnzMEJJKbfsgrjSUAqPUAsZ5Ic3UylZuDkTkh30TL7U/mlOUIDwFXglULKLFtkpqeSycDjaAgMtIqxOAQeIra+R+o6RwVnyQikqXmd8FTCiDYcQChAU3MMHwsnmYqP4lJ+GGWrf0oIBRtgOhJKDfp7+lqhXAjQFJqA0/3RxU4Nevr/5BAIdOzxeAb27IlEOeiSE4hEKj1AziIZkoCZSs3EAsFuiVeMyzRCINsy8NqrG8Y4LAO7JqrmbuWjau4pKAGwC4nOoV5AZ3dOcBhw7bjVTL53W8ty1qj1D9i7aIKjTAIOAyWseSx0TLsjtJMQQtqkaO5RMhQEOq6Uao2IBp2+1BxkkBqoadtLujrcOLwcNPcopBh2M3TK9cGTLDcHx+DkoIeOxglT6QFsmZL4aGYqNQ0lC/ZGJBYMQ9bO1Q3wcrsXIPVe7wQII7CtBDzngSdeNTWPRDGwE6/hkyCHVqS0qXkmQoqOAw9/QrBBZ4ACPM4ABUA9TEHKfYqY7oPA27FE0VyKGesIXAgwOzQBd49vjK52e79/CNLeabQX9NW0k8gQhH7H4o3oLq+/ZbykU1Z/+zuHkdXdj7/93QDwP/4OXT3NDDigsVgZ8CB+91KXptID+GSThIhmKoUyNZQXQbUmUvFoDRG6kAtAdyEXAA3R7y6dA9+An1g3IDJDfIWfQHUqfxohQBwjx2fe1NyCjYMRBK3VDHqrEMgzx8JBdt/HMj7P5Z/RpEgzmpR7RhPsqGiFoeyDPANIkWcAKfwMIBUyA0iFzABSpBlAijADSOFnACnCDCCFngEgi00Y2lMhQ3uKPLSnGhjaU7Wh3Z+4z/H7TRg5MPkr4PfaPh2SHHbgwcwovHxYQAStKJhb3YLwMnNwBEoGLGc4SpBKDyDzT6JxM5Wa5A8PWkqgeC4rQctsCwkoqW4dAf36LGOoXw6tYqI/1H42aT/FhzGdaV06bzdjoi9fqrsYT2htClgLBd/rB1kQCs/sQ7D23/YD1lF4YpJPlKpks8u8sUcTkOaaDJqfv0q1wKbmsSgylS4l4YskXzr+6tYCaz3HS8I/7dKOwMl9EVPWQDppuYqwgy2vHhZULqZ7e8GBY2YZfL04Y0KpnJo3b8BKlvPF+XV0zpw5C+fNSyTgSYNJC56Ykihl8ktBxL75C2sTsGq6BbNYAps6wH8TxUqmaqZIYIRXZp/UAZ5DO41e8xvOme/WEnhsDNiTYhKeMAdsG8Aj8Ok7QPD59OLySfZZVbsvWmYmk08GEoEIPCDHGgRvDkpjfITn51ifEOQMD/EqJdLl6mM2j7T2+UIJfrySA5y/ED4uXa6+H4FOAKx6KZi1krjDHAcPD4yxisHz7OGBOyO8UHIAHM9hn4nXk42biV4rlzArqXQ+UUgXLPBdOdCtVQBnsGcL5UkhVK+Vm0xA6icHYRl4+g6YJWMJoLlEupQoO8MaFgSazFfK5Px6MpVSH+gNWCJlgQUmcxanc4vNefMGzEzFSlRyKasnnbNSCeBXAmFNzRPweHlZwWpqbsIDoNzAS5fTOXA3hQetJZX0gJmxcuUxHqhcAUcD1bIa7hXW/hjmD7fxUf7gfMEqmuV8ccECrGjighF+US6fs5ZUzEwgl3RuIN9vIYJLVrEcKGufWUr0W8vG+cO9ShrtF5ulRKlcTOd6m5pHImRFq1Bsap6MkOSLKQv0m3z3YitZbmoO1MssgQ/HEWoCZxJm8mYZnWN3Pp9BRzKLRXOZv53twgOikksvqViJPhOY6VgMZLfcRIy0bieTMIRLXRPwiK01AmBX0mvatiJd/aQa0NQ8FQN6f0/BUATF1CFbMbgk0iUYHRxB0tQ8DgM5FogrrNcQJ2KoehOMxBCmr3FcknrjzMAjfsOdgEftZvL2GdBd6wqbjJR5qzoeydQrOgEpd1VmmgfoX2oWe11m4vz2l6WGeZp/DJqxKzMBLayX1Nto6VzQvEahCDv1SSgRSVMO4lKE1zx7KrmkSw/2T38+VchTytFIxC4mWmb74vFIWV0/45DymkPwtiP0ge7y27/97VjDCO1YY+wqjEMLqwPNFLSY1D9rkKsxxmMJu9t4swFhrsraP/2NVYUIjVVFUN2vKvPWZAKScVXEmwgcZUL0XWPsUmCEhXwhYZYxqXs86gQ0UzesEWjA9PXIugDXTG7CbiZM3vXxdpYDVHJmEc73i1bJXjC73B9UN70gPJAupcvjsWJbk1OxcmvQSlbK9p531X5kT98y6bJVNDPz5i33/K43iw/zeiOf0J2NXkXyi0v5XHVEKVulslcLvpD6GBtAoQ7G4aTeITggdhetpQYVg60SDKy3MioCLNVEAmAXbDqBcJetOqtxJjz15vEG1NXkB71d2y91ZzXJyyzOg4Ne8/YJwVbWypWt1PAaYpZhkK8VXOHulKt3MaUCfNjg0W8grN7JEDjMbQJebte22slKmXTS8mXnC6p3siDs6WRBsbeTBeWoTlZyXlg5Slru+V33zj4MFmQMWubtgD4hshHsdYBerfjDXI0QxL2NEJTbRZqGB1Cdr2iV+4r5pbmENQjOm7XLFQysN27RTJeslBf3BTU1V+/3CsU8eGrkH2Nqwah+4H025dFsDIlkwQOUoqumCbPYWwG864baF8VMFvP1dKchIRjoNhN0CXvyRReERtKZsqeEdXV6Qfhsp5gu5XMeeBgKrt96OdP9upPyBtSdlB/0Oim/FNU4DoNyUtVMcvl8IdhTqt0g0Fjz5i0PhNW7AQL3dAOE3NsNEIC7XtUB0WcQoFDekLoSA6jHFQek3gExIHYXptrMGWsQtHL1WN2h3uB0KbE0X0yNCISCHe56reI6jqDfWga4Wmfw6pwgbWpubiQJWO0ZjZC2CloaQd3qqKrUqZffbKfgxO40alCPp3HdP+v3e14I1m80UuR9AOOVuXOvWmk6ZeXK6Z40aKjl9R/1Z0duwE58PELiTrpaMI/38Q1ZPpl3yPIJ3WnX4sPbIcyc0yd0x6/6NsftuRXvD6rPA4KwZx4QFHvnAUE5ahAOOOJ6kVDeB4F7vA9C7vU+CMBdrCEOlrJ6zEqmnIC3L1WzAu8I0jn40M1X52YCUUr35kB7LO0DzyanE0iUfsBXtqBLupssEFafiCNwu4RV55Q0CyXgyGo3ck01QSbjzcUTUJ8q+EGo/7EYoXc880tRfh8yHnPwhdT9fgD1+P2A1OukAmKUo4NvlIP1mYYTe9t6Cg5zZ1W17O6MmetHlLdqCN3p4C1ZIKzeURC4p6Mg5N662bfs9RmM53fdGnyY1yP5hO5qR9JLoolSvlhO9FmZglWc1gueE2RLvfY7xqK1ZN68QFBT89De3kpPwn5hDzasB/c9VnEkDIWb19sBtfXJs3p7s5nEUqu7t1ABr+RScFjqdlZdFEpJM2PV3jXNIMJQX1V0NgktVbKJYn5pqUG6lE2UwDqChulkPjdQo+cQ6XxmwALvrBtMPN8DjhQYbJC2yt5qNoXRDSna2ybEEhTzSxO5fDFbo5vJdKGebpRIZkt2utlKphZjJjGGVbDMegVbSOySipkrp/e0Eks6G1NdwUw1ljIobtYsJwasZC1CvJEI6ZQnztwG41T59gb5XrPcB9ZONNIG1Wg9ZqncmJp6M5XGzKbXb7jzSDTclidhlss5qKOilaokrcbU64vakHpdcRqyvGQlC/xNQxpKFpY1mGg+l3SZM5F1RpIqS/S4ZrEX+vwqHGsEzlrFXquxspjFXrf7IrOplNuGh7nZus2Ocgd723M4FIGGTeXLifKSWKIFdOlF/vCoEz7ME76k0w5u8QW3Jxah6DZccBQERwPByLRb0Ym0ohNpRScSRycSwwUjE3F00uLVVW6gp9CKCM8OVsNHeMLTS1oTgyWYbVCQy8AYI32CeGLQiTI8ILHD/TFitRj+TGIJTFKxBDo8ig3PwvBVPeHdPdH21WFIuQ/Ma8DuvYmctdSAYbkKWLaWS5c1+DNdgiGT4Q97mRV4dlWBy7LAWXSgk9rpDIFMEhh0IR5LlPOJdDw2NBAI/h1jhzoJ9eSLS81iCk4oeuKx8VAIpllWLlXrZstyyb5iHjwmmYKUW2VnSV7CBOwEFFS0eqGXzplZx6NhAHu5XiKZr+TKk8LB4RhkBCocZD4RJfBoFxm1p2hZ01ACp7ylSqGQL5ZLiXwBWT0/Br5VR2rTAeEsoZgvlCaHQKBOU0MYezXtjBAqZZWSxTR8uhyGdld6eqxiAtwbkCphDYA715y1lFRAGwL6RSrOlVWtvrMaAcGwUUrv6UynQ2C4ehHisxvD0705cOcXWhI7YTsEqQUHrncikhayVrYOkpLrrVFI+3FRYB8WpGE7DGgY529kx3YwuDQaDTg/4ZpID5CtZMppRD7j8RTMZqxXbpVNt4+ahJD6PBQC6fUho9AIsL5hQREo/JRgcNA3TAuHgGeYisWc1etQgKiG33tMJCKgNpOJhO05ZhMZsMLbbfNNRNrlZcigK8XWIFhf3YsTIXTo7phgXUW+VEY0CMrjzAjHqv5mVjha9zYzG4GRvibAuj1NIhdSYDeMsICAUxqHZeDyYrwWPR4L0UUcDJo1ymG5oXofRZi1z6Xhs3I5GnytoJ8Z4xEnnakOODa6aPWMRwrr07pxSHnOIXzDelVsdoPbI++jLjdTtArgswOUhbY0ArubvTkkQr3ZZoSQrsabikCD87qg7rzUhIDcnqAVMmYOtt8kEmBv+hNUsBuxZ3rBNvJMBCcGxbZfTYJbTfCUdSyS6LHMcqVolYYGpKDswYIFh4mgGsPnjy7KPUgEK+EfI4LKDAwAc0iINVguVjtOCdrZdBLuGgCInMtugx3B4WpdOp+1h6FCGWHXuB4QrHjA9IMNgfJr2ITqHito0j6HFVSxu3KFsq+7B60o6N6wxQJPjexiBQ3Y7QA7gHTevGShAhaxgC4PVnXBSVK5aKbLpfndmXyyH96V299H2dRa/zie73604YzbE4v+Vca1eP8247Z/mXHb/zTj1n+Zcev/PON/18at/9M2jv3LGsf+pzWO/ssaR/+HNQYPx/5NxvV4/zJj8JDt32Rcj+fLOIpIwD1cQJ82b55r5EMVFRHDdbtml2Q18KFZGTxOg6+B06mm5iE9+SJ45Gt/aJcoWkUz1z/UCbSKxTycvBbyuZI1pRpa/0ywKkrkzbT9OaDQky0negojrezS3kJli9wO+WL/evmctW4eLNACS0irku1ySbMApgCp9UE246rhW1tLKlapvB4cvGrRxvvEa9ufEtbktQw3Mwtrg3vTmmR0VWKnuGm+VK7JRtiydeFkaBv4pHyzfKqSsVZzC+yInqB1oJ5HW1l7mLZy4D03+NYVfIwJzocujQnI7NcWcNu5ISmr9joMvM2DT9GDgdFEy+q+QDAaBMLaE4sCYW3IsCgiLJheKyJuKyJuKyJuHBE3hgwLxo0GlQCfjfsD4YPxob5A+6k4KjSXGRYIhc/D/enCh+FBFj4JDyYMHoMHU4glEIFRdGB2fMrKmrlesDtsopIDX/8my1Yq0WfmUhmwLGucS162itl0DnxvXBOvWsmBpRdWakImn+tduHBa84Skbdpg8Slctud8igrXvoCF97tiAO8X3XUo5ItuLzgNrMPJ5xKlgpWsZMxyesACD53KfYmiWbaguwBv5icjsPraBnt/0+EYZjNUeLaQSeTAQt5ECa4DdRYLhWFNzTMbSy1VNHvKG5LZbD4Vmm02n2pqbmogHZhhI2C31ZvONTcAmkmwJnpRCGkWEv3htQBUU/OMhtKCNWkMhXUJaREHtWsTkqyz8wQswUYNoQ1AjeUJqzIbh8IS1YwL3CpbpRK24l4a/tqkMbYRqsFsYYWwdbdZuE+3Uxus7bpQspG7QLKRu0DbLOaSyeqRVLUF/SHtVOWdmjWYenVnsjAFV/lG2rXKNkI1mC1U7azGWFu7IdqqHufUmFVXafirQRYWOY5h8c6rqXkSNk6tsWqaMIHZF51/E+C8F7v2CXCoBfjyIJ3PTQqHh/iQZCafs0Y6gUUrmy/bDyvg0/hceWxNYpbyOTDod1dS9jqrklUeg5OCRx1YIXjUgU0XlgcrhfurjMNKYR2HOeK6e4atNdwTbO/qBDZaGYEIhwtdRjsCsMtqdRVy9RFvtbHB/MVemlzrA/Wg+fX5C5iKzGgoDvhoc+HqrvDahhBOmH9aMsoJBw1WzMM1C+V8Ea7UrM5qwIkj8CarlHDmXPW7o4lBxv7epkaM8hBw1gVmTqAcE9EiexccuPS0zU2AbWWypr0rR71bBERNcM6IidWfzqWamiciAHsddZWIIogiPIsGLWhq7kAI7G960JGq+wugylKNZ5dlEoJwPs2oInEEYuUqWXTWQNLUPB4bx05zFkIOVqxaxTLIOAGXIVf3T5rZEAzu0fM9M0JYZ1IN1DonBHVyB3YJtloKSxl8V2W3c6k52WcWFy6ckMznSuVpsxAmY4tmNKNsEIrQyoWipuapCBHcMsyqnbNVtHpQacPF1ui0nU+uUfbtxLKbDmWLZm5ZIo8xYFuGiQfbDBMPyup3HVBWsHrBxnJp8GY0GwcetADqDH2OWSpHA6wDgIW6ZgbcTQJfZKZzVtF2aqNxMbJmYQJOVs1uuh9wDnb2cy1+rtZYhWXlPjDilZeBzYCqz5pKXdgIdutCP2l7RLDTA7w/TcMdUOL/IGbGLIMoJW817AN27BdwRTNXAn7TrthkHLdkqZWLwyO+ipNwTBa85CwVzGL/FCLSm0lns1YRmxdo/VK5aGYScXxeNQuZQEKShWzbNByQyWQTiwuJPrOYzeeWjcVi6VxvHFvYTE82Zj84KI0jMm3jceL+dDad6I+HyGNYXfTHEn35YnrPfA5bSqeOicFsBptNb6GcyJdK2DR6070mDByIT8Uydu/IWL1mclkTjqoaNFiKOBBPxLDJVc9qhBS2/vWD/Ty2kC31BmYTk31AIpXu6ak/gAa/SqPBwXKJdNbstcDqRvARWMkqpqFvsWX2+95l+Uq5MlA97a6peaRbZpZqR4qDobIuWdqXLhXAl2e5ZE0+ziUfyA9C06+dr9zU7M4UbO8Wd2U62S3LF4pmLl/dKg3O68vFSnY0inHij3LL0r31I/XAMOESWbmSlcsPmIlKFFku6B8w5YKycrmUKBX63dWegWJ6LXBWHig+/MtBm4lobKk5UK01OVGbRFTQiyKUAwETW/eYq+5TXLJCPtlvlRGVx0CWWT9DDkzuUJC7iO5yFNLQdGqyMW6ZWTT7LVfSYz3CVCpjwZNbHekklzQHbsuK4BYhlnDVciIKyWdzaWQV62ODvbEfshHcowOy82Tz3emMlbPKA23IzlMfFZBKcEaEAaT2sulsvla9RDY7CifzZ5nN+6rkdgSZjDlgIg0K7gDZiiwKHHFc+Xmi9WTdoqk+kemyDriN4lJzwNvYfsqbPBhrXMmP9on6Y21IzYL7iWLOFdGdY18lt6xiuqVu8+otmjmwb2ypYFnJvhoyOYi0wtuAfA6p6N5MthXdsPaYNIAsty2rEIXoTm8LTWSFrUEzn3MdQO+NCQ40d/e18T4ZPF49YaLlzoDojj8BLY8hzbV2lvUAsuTJfA681HR1v1Eeqetg2abmIXVRvdtsA26MnHsf+xUK2PoUfC/Vaw3OB8JZMLj6HsUeoF1bhIDXOvPriQBu9aSZS1oZcP+V7kknTTB3WM0JM5PwuVWyPFjS4UvcpelyH/g5FP4q91m5RA+YUPYlymapfyQMdeLaQrD0JVkeHO1InANtPDITPBeZkMvk+7JmLjdvHpxim91pMC+JxhItYPApm+lMdSOQ+XXUrmcJfI0Ea2r3FDPjQ2bBHOD3q/YePs7rJfur2Pm191qlfwJn/gmc/idwsgG43viNwE66fSaAp4TAfflieWETGQJvAO3XgJPIYDpXDssQbqmwcCoZSuUr3Rlr4WQyBZ+wzTAr5Xxtzxh4V5mzd3AFz17hn5az03OLG3X/nbLKYMOXSsneXAF8IGcW+61iW0gEs1RKl8qmvTlALdYUXCy7X9u/vEnnzMyyPe1b2pKz3CJZn9s76ZaamtdoIFZtyxF7n7ha3I5/ErdkgVlOOV9sap73T+KBx8X1LKONRS3VY8wmxHD/tG/85/8TOuEsMck5j2PX/DeRobfKwef7jcR34XDamMlYTtGbmuOo+LUn4WB7AH9YU3NXSBx7ayUrUe5L5/rB83QrB/YtTDU1dzYYs/4ovpTMg40HkCZHjAiGHyuXtJqa56LiOu8jXBV0QpqaZxF5X8B4s1Dw7NDl+d3UPCThWiVTztg3uMM9gXAlOAwfgwiHIxbYdx0VyRpMl0chwpNFs9RnpUYmAkt0ilapnC9aw4MSe+d2d3ixAmw0Abt+upq2J81knwUWnJnpTHd+cLVEYqlZyjrPauCC4VWdIHskLueLJT2RKJVT1bMFtOovMIOp/QDZ1LhkJl+yhicSBadqJSvTUxtzRyS89UjlK2WY1qREIjk4aHanB6KgkzvNAZez5ioF6NOmu5GUVbByKXuLJB8cd3OJxEA2nUhmzFLJ+X4k15MHb1rhmbTdFlg2kiqV/0Ecszs/AE4bKS9sIA7YMrmSM7Pd6d5KvlJKFCrdmXQSLhyOeaOXGihl41FqhVwQHoVQxhne2IU8bEd3ZLBdRhLsvT/Hi/ZUcikT+HYzg8TnevHQqjfI1+o9L4QnVLopJGqtDmMgmOjN5LvNjLOzagq8e+tq6+rACjtbOluxwo6OliheGOsgCKPtXVhhe0ecIGxv7cQL2+IxvDAeJ8SMdbQThO14DbV1RfHJtnW24tXX1kHIs629I04QthGELdEWrLC1vYMkbMUrPt7Rho8Zb4vhY8a62jtGY4VxfKqxWAte79GO9q6xeGFLayte2h6PEhJui8bxUVtbOjrx0nhXrIUg7YyR4nbECfnGOjvxxhKNtUYJUVtbCNnGYh2EIsdi7QQ9xmLtxLhtpArFWolx4zGSlKTIWCxGLDOpiWIxsq5aSDWKdrWTpJ2klKOdpPpG24hx20g1ihJ1FSXqKhol9LFYtKWDIG3pJJWqpZ1Uqhai1bUQra6llViqVlILtsRJ9W2JEVOOtpGkRLtqaSHUN9rVRbCNaBfJrqJdHQSbjHZ1EPxGtKudUN9oVxuxzK3EMseJKZMcYbQrRpRGidpoIWqjhVTmzi5Syp2dJG10kgaNaGcHMW47sVSkvh/tjJPq20nysVHiYBVtJ8ZtI/l20AkJ0haStbd0kuy5pZ2k55b2NoK1t7R24WciQEqIGuvqGIeRzulKdLW3tIzHirsSbR2d8VF4OT5qZ6KtI06I2okXteNFrfgM46CsUXxUQlliI7EibKROfAU627Gl7GxLdLXHCVHbJmBFcWC7nTF8XHwNSbGiuOnvnM6WNoIMrzR89Trw+uzowIvasPrsiAN9xrBK64gnou2xLkK2eKV14I2powVb+Q5sWdvhVJggB70x3oLNtB3f29o7wR0kvnO0dyZisRi+X7V34qN2JLraY3gFtuPbrZ2QYRte1IoX4RurHW/h7fh2bMe3I74PtwFvTejjUN5GkIN2juEV0NaFNee2TnB/GCMDsU5CX2rrxMftgIkT4uJtt609EesiZduOz7YNZkvQB777t7WCbAlpt8K040Qg1tWCN++2VnzcOIxLqDQh3xgsGN4y2/A+rS0KHxIQjCAKC4bvLG2EfPE9At8MrdCi8fOI1i7gfqLYArd2AasleOlWfGVbocV34VuhFe/bWoFvIyiytQOmjTfN1g583HYYN44dQVsJ7rEVb9KtbTBdgjIB0NqKb/1W/ByjtRU+zCE0BH6MaQVDcZTQDoQSxfCpRkGqBE1F8VFbwEPgOEne1t5JsOoW4Fzwfbi1BSoaP/C04ntEHI4h+LJDeRteLXHQ46J4w4x3Ye0u3oGf1cUJc544vmnj+PaJE8qIH+jj+FaLxxLt8Va8hcbx7REnVA7v9vBFicFGaMFqM9aFn1vHuvATvRi+8WKdJFknQYZ9yj0nRpjLxICHbMFPPGMdoDUIKuiIT8TLYuBevY1Qso4YQUZQbgdBufhJTKwdvNnAu/RYO3gQ3kbQcnsXvrbtnbC2+AEh1o6/cYoRmgjcUrYQCkXKso2gKLxnjLWCl0cERbUmoi0dLfjuFsMPIzEwjLQQbCKOd18xwt1TjNCPwRjTQtBwFFSXKI93EOZUhJlPtAuOIfhiR/F9L9oJioUfzKNgZtQax0/4AdDS3oV3w1FC3A4YF+9sCTe6UWix+IE12gZfVuHNNtrWSpDhGyKKN51oHG9y0TghO8KgEiVUMQbfqRHSjeF7dJRwjxYltAjeYUYJT3qiLYSGIDwFig7HSFYD4WaiUClaiYF0sVwxM5odZJbBqp6piQ033WKdtTdNJEqV7sTG9vct4GuWhLMAqTgnWShM3GHDLbezN+/Z2P423BvQ1NzsJ3ZIZzLrFfOFTc1Sef1BexnN1uB7VUjau/6EkBRFUwzFUhzFUwLFUyIlUTLFUzylUDylUhqlUwYVoVaBYTy1KsVTq1GrU0Pgr6EUTw2jhlMjqJHUKGo0xVNjqLHUOIqnxlMTqInUJGoyNYWaSk2jplNNVDPFUzOomdQsajY1h5pLtVBRKkbxVBym1UrxVBvVTnVQnVQXNc/Jbw1qPrWAWkjx1JrUWtTa1DoUT61LrUetT21AbUhtRG1MbUItojalNqM2p7agtqS2oramtqG2pbajtqd2oHakdqJ2psbAlHaheGpXiqd2g6XcnVqLSlB7UCbVTSWpFGU5+VWvHqqX6qPS1GKqn+KpDJWlclSeKlBLqCLFUyWqTFWoAYqnllKD1DJqT2oviqf2pvahllP7UvtR+8M0DqAOpMZQB1EHU4dQh1KHUYdTR1BHUkdRRzt5HEMdSx1HHe/8OsH590TqJOpk6hTqVOo06nSKp86gzqTOcmRnw/+eQ51L8dR51PnUBdSF1EXUDOpi6hLqUuoy6vL/q+ErqCspnrqKupriqWuoFdS11HXU9dQN1I3UTRRP3UzdQt1K3Var50rqduoO6k7qrv+r4bupe6h7qftg+P3UA9SD8K+HKJ562KEfoR6lHqN46nHqCepJ6imKp56mnqF46lnqOep5h3mBepF6iTqOepl6hXqVeo0qUq9Tb1BvQtlb1NvUO1Qr9S71HvU+9QH1IfVRrSQfU59Qn1Kfwb8/p76gvqS+or6mvqF46lvqO+p76gfqR0qleOon6mfqF+pX6jeKp36n/qD+pP6i/qYomqYZmqU52kmPFmiRlmiZVmiV1midNuh660boVehV6dXo1ekh9FB6GD2cHuFIR9Kj6NH0GHosPY4eRo+nJ9ATHckkejI9hZ5KT6OnOyFNdDM9g55Jz3J+z6bn0HPpFtqgonSMjtOtdBvdXsu1g+6ku+h59Br0fHoBvZBek16LXpv+++916HUdZj16fXp9egN6Q3ojemN6E3oRvSm9Gb25q9w8tQW9Jb0VvTW9Db0tvR29Pb0WtQO9I70TvbOL2oXeld6N3p1O0HvQJt1NJ+kUbdHdVA+9guql++g0vZjupzN01pMyuHJ0js7TBXoJXaRLdJmu0AP0UnqQXkbvGWDBtRe9N70PvZzel96P3p8+gD6QPog+mD6EPpQ+LMAfTh9BH0kfRR9NH0MfSx9HH0+fQJ9In0SfTJ9Cn0qfRp9On0H//feZtXhn0WfT59BF6lz6PPp8+gL6Qvoi+mL6EvpS+jL6cvoK+kr6KvrqQC7X0Cvoa+nr6OvpG+gb6ZvoVuos6mb6FvpW+jZ6JX27xwrAdQd9J30XfTd9D30vfR99P/0A/SD9EP0w/Qj9KP0Y/Tj9BP0k/RT9NLL2j1DP0M/Sz9HP0y/QL9Iv0S/Tj9Kv0K3Uq/Rr9Ov0G/Qi6k16Aj2Bfot+mz6Leod+l37Pl8779GT6A/pD+iP6Y/oT+lP6M/pz+gv6S/or+mv6G/pb+jv6e/oH+kf6J/pn+hf6V/o3+nd6Jf0H/SeyPPXrFeovupP+m6YYmmEYluEYnhGYmymRkRiZURiV0RidMZgnqAizCrMqsxqzOrOSHsIMZcjpDmOGMyOYkcwoZjQzhhnLjGPGMxOYicwkZjIzhZnKTGOmM03MDLqZmcHMZGYxs5k5zFymhVlBRZkYE2damTamnelgOhmD7mLmheRmX2sw85nhzAJmIbMmsxZTpNZm1mHWZdZj1mc2YDZkNmI2ZjZhFjGbMpsxmzNbMFsyWzFbM9sw2zLbMdszOzA7MjsxOzO7MLsyBrUbszuTYPZgTKabSTIpxmJ6mF6mj0kzi5mVdH9DpfFeGSbL5Jg8U2CWMEWmxJSZCjPALGUGmWXMnsxezN7MPsxyZl9mP2Z/5gDmQOYg5mDmEOZQ5jDmcOYI5kjmKOZo5hjmWOY45njmBOZE5iTmZOYU5lTmNOZ05gzmTOYs5mzmHOZc5jzmfOYC5gLmQuYi5mLmEuZS5jLmcuYK5sp/UWb3dRVzNXMNs4K5lrmOuZ65gbmRuYm5mbmF+YC+lbmNWcncztzB3MncxdzN3MPcy9zH3M88wDzIPMQ8zDzCPMo8xjzOPME8yTzFPM08wzzLPMc8z7zAvMi8xLzMfEa9wrzKvMa8zmjUCgr0gjeYN5m3mLeZd5h3mfeYlfT7zAfMh/+o/B8xHzOfMJ8ynzGfM18wXzJfMV8z3zDfMt8x3zM/MD8yPzE/M78wvzK/Mb8zfzB/Mn8xfzMUS7MMy7Icy7MCK7ISK7MKq7Iaq7MGG2FXYVdlV2NXZ4ewQ9lh7HB2BDuSHcWOZsewY9lx7Hh2AjuRncROZqewU9mV9ErY+6ax01mDbmKb2Rns/0z/7msmO4udzc5h57ItbJSNsXG2lW1j29kOtpOlqS62i53HrsHOZ+dTC9iF7JrsWuza7Drsuux67PrsBuyG7Ebsxuwm7CJ2U3YzdnN2C3ZLdit2a3Ybdlt2O3Z7dgd2R3Yndmd2F3ZXdjd2dzbB7sGabDebZFOsxfawvWwfm2YXs/1shs2yOTbPFtglbJEtsWW2wg6wS9lBdidmGbsnuxe7N7sPu5zdl92P3Z89gD2QPYg9mD2EPZQ9jD2cPYI9kl1BHcUezR7DHssexx7PngD1diJ7Ensyewp7Knsaezp7xv+HeiNdZ7JnsWez57Dnsuex57MXsBeyF7EXs5ewl7KXsZezV7BXslexV7PXsCvYa9nr2OvZInUDeyN7E3szewt7K3sbu5K9nb2DvZO9i72bvYe9l72PvZ99gH2QfYh9mH2EfZR9jH2cfYJ9kn2KfZp9hn2WfY59nn2BPZZ6kR3LvMS+zL7Cvsq+xr7OvsG+yb7Fvs2+w77Lvse+z37Afsh+xH7MfsJ+yn7Gfs5+wX7JfsV+zX7Dfst+x37P/sD+yP7E/sz+wv7K/sb+zv7B/sn+xf7NUhzNMdwqDMsN0BzHcwInchI3hpU5hVM5jdM5g4twMWYVblVuNW51bgg3lBvGDedGcH87/xvJjeJGc2O4sdw4bjw3gZvITeLeZyZzUziDnspN46ZzTVwzN4Obyc3iZnNzuLlcC/f/pq3+/3hFuRgX51q5Nq6d6+A6uS5uHrcGN59bwC3k1uTW4tbm1uHW5dbj1uc24DbkNuI25jbhFnGbcl8xm3Gbc1twW3JbcVtz23Dbcttx23M7cDtyO3E7c7twu3K7cbtzCW4PzuS6uSSX4iyuh+vl+rg0t5jr5zJclstx9zB5rsAt4YpciStzFW6AW8oNcsu4Pbm9uL25fbjl3L7cftz+3AHcgdxB3MHcIdyh3GHc4dwR3JHcUdzR3O70Mdyx3HHc8dwJ3IncSdzJ3Cncqdxp3OncGdyZ3Fnc2dw53Lncedz53AXchdxF3MXcJdyl3GXc5dwV3JXcVdzV3DXcCu5a7jrueu4G7kbuJu5m7hbuVu42biV3O3cHdyd3F3c3dw93L3cfdz/3APcg9xD3MPcI9yj3GTWDGco+xj3OPcE9yc2gOO4p7mnuWOoZ7lnuOe557gXuRe4l7mXuFe5W6lXuNW4F9Tr3Bvcm9xb3NvcO9y73Hvc+N4f6gPuQ+4j7iPuY+4Sbxn7KDac+4z7nvuC+5L7ivua+4b7lvuO+536Atv8j9xP3M/cL9yv3G/c79wf3J/cX9zdH8TTP8LZfX0mz/KegU/HnMjwPRlyBF3mJl/g/at5rH2oKJ/MGrfAqr/E6b/ARfhV+VX41fnV+CD+UH8YP5+dwc7gR/Eh+FD+aH8P/b1vo//Y1lh/Hj+cn8BP5SfwR9GR+Cj+Vn8ZP55v4Zn4GP5Ofxc/m5/Bz+RuZFj7Kx/g438q38e18B9/Jd/Hz+DX4+fwCfiG/Jr8Wvza/Dr8uvx6/Pr8BvyG/Eb8xvwm/iN+U34zfnN+C35Lfit+a34bflt+O347fnt+B34Hfkd+J35nfhd+V343fnU/we/Am380n+RRv8T18L9/Hp/nFfD+f4bN8js/zBX4JX+RLfJmv8AP8Un6QX8bvye/F783vwy/n9+X34/fnD+AP5IvUQfzB/CH8ofzdzGH84fwR/JH8UfzR/DH8sfxx/PH8CfyJ/En8yfwp/Kn8afzp/Bn8mfxZ/Nn8Ofy5/Hn8+fwF/IX8RfzF/CX8pfxl/OX8FfwV/JX8VfzV/DX8Cv5a/jr+ev4G/kb+Jv5m/hb+Vv4k7jZ+JX87fwd/J38Xfzd/D38vfx9/P/8A/yD/EP8w/wj/KP8Y/zj/BP8k/xT/NP8M/yz/HP88/wJ/Ofci/xL/Mv8KfwX3Kv8a/zr/Bv8m/xb/Nv8O/y7/Hv8+/wH/If8R/zH/Cf8p/xn/Of8F/yX/Ff81/w3/Lf8d/z3/A/8j/xP/M/8L/yv/G/87/wf/J/8X/zdPCbTACMNoVuAEXhAEUZAEWVAEVdAEXTCEiLCKsKqwmrC6MEQYKgwThgsjhJHCKGG0MEYYK9xAjRPGCxOEicIkYbIwRZgqTBOmC01CszBDmCnMEmYLc4S5wipMixAVYkJcaBXahHahQ+gUuoR5whrCfGGBsFBYU1hLWFtYR1hXWE9YX9AojdpA2FDYSNhY2ERYJGwqbCZsLmwhbClsJWwtbCOsoFZQ2wrbCdsLOwg7CjsJOwu7CLsKuwlzqN2FhLCHYArdws10UogxR7EpwRJ6hF6hT0gLi4V+ISNkhZyQFwrCEqEolISyUBEGhKXCoLBM2FPYS9hb2EdYLuwr/MD9wO0nVEfb/YUDhAOFg4SDhUOEQ4XDhMOFI4QjhaOEo4VjhGOF44TjhROEE4WThJOFK+lT4P9PEU4V/uJOE8B1ukDz4zhwnSGspM8UzhTqnojl7etcRuB5/izhbOE8Jsr8QYv8+QzLAy92jnAuvM4TzhcuECS+fp3LTOCmsRcKEzk75iTOjvspd/7/nQlcJFwsXCLcTt9OXypcJlwuXCGczF4pXClcJVwlXC1cI6wQrhWuE64XbhBuEG4UbhJuFm4RbhVuE1YKtwt3CHcKdwl3C/cI9wr3CfcLDwgPCg8JDwsPC48IjwqPCY8Lo/gnhCeF/22v9N/13/X/5npKeFp4RnhWeE54XnhBeFF4SXhZeEV4VXhNeF14Q3hTOIJ+S3hbeEd4V3hPeF/4QPhQ+Ej4WPhE+FT4TPhc+EL4UvhK+Fr4RvhW+Fb4TvhemET/IPwo/CT8LPwi/Cr8Jvwu/CH8KfwlrMP9LVAiLTIiK3IiLwqiKEqiLCqiKmqiLhpiRFxFXFVcTVxdHCIOFYeJw8UR4khxlDhaHCOOFceJ48UJ4kRxkjhZnCJOFaeJ08TpYpPYLM4QZ4qzxNniHHGu2CJGxZgYF1vFNrFd7BA7xS5xnriGOE+cLy4QFzr/ncduya0priUuZNYWv2bWEdcV1xPXF3flNxA3FDcSd+c3FjcRF4mbipuJm4tbiFuKW4lbi8dS24jbituJ24s7iDuKO4k7i7uIu4q7ibuLCXEP0RS7xaSYEi2xR+wV+8S0uFjsFzNiVsyJebEgLhGLYkksixVxQFwqDorLxD3FvcS9xX3E5eK+4n7i/uIB4oHiQeLB4iHioeJh4uHiEeKR4lHi0eIx4rHiceLx4gniieJJ4sniKeKp4mni6eIZ4pniWeLZ4jniidS54nlikjtfvEC8ULxInENfLF4iHkJdKl4mXi7uRF0hXileJV4tXiOuEK8VrxOvF28QbxRvEm8WzxJuEW8VbxNXireLd4h3ineJd4v3iPeK94n3iw+ID4oPiQ+Lj4iPio+Jj4tPiE+KT4lPi8+Iz4rPic+LL4gvii+Jg9zL4sviK+Kr4mvi6+Ib4pviW+Lb4jviu+J74vviB+KH4kfix+In4qfiZ+Jn4ufiF+KX4lfi1+I34rfid+L34g/ij+JP4s/iL+Kv4m/i7+If4p/iX+LfIiXREi0xEitxEi8t5wRJlCRJlhRJlTRJlwzpKyoirSKtKq0mrS4NkYZKw6Th0ghppDQKXqOlMdJYaZw0XpogTZQmSZOlKdJUaZo0XWqSmqUZ0gPsTGmWNFuaI82VWqQNmah0NHcVH5PiUqvUJrVLHVKn1CXNk9aQ5ksLpIXSmtJa0trSOtK60nrS+tIG0obSRtLG0ibSImlTaTNpc2kLaUtpK2lraRtpW2k7aXtpB2lHaSdpZ2kXaVdpN2l3KSHtIZlSt5SUUpIl9Ui9Up+UlhZL/VJGykqPMDkpLxWkJVJRKkllqSINSEulpdKgtEzaU9pL2lvaR1ou7SvtJ+0vHSAdKB0kHSwdIh0qHSaBO/nDpSOkZ/kjpaOko6VjpEu4Y6XjpOOlE6QTpZOkk6VTpFOl06TTpTOkM6WzpLOlc6RzpU+586TzJZkB1wXShdJF0sXSJdKl0mXS5dIV0pXSVdLV0tXSNdI10gpphXStdK10nXSddL10vXSDdIN0o3SjdJN0k3SzdLN0i3SLdKt0q3SbtFK6XbpDulO6S7pbuke6V7pPul96QHpQekh6WHpEelR6THpcekJ6UnpKelp6RnpWek56XnpBelF6SXpZekV6VXpNel16Q3pTekt6W3pHeld6T3pf+kD6UPpI+lj6RPpU+kz6XPpC+lL6Svpa+kb6VvpO+l76QfpR+kn6WfpF+lX6Tfpd+kP6U/pL+luiZFpm4NyPkVmZk3lZkEVZklVWlhVZlTVZlw05Iq8iryqvJq8uD5GHysPk4fIIeaQ8Sh4tj5HHyuPk8fIEeaI8SZ4sT5GnytPk6fIf9B90k9wsz5BnyrPkccLe7N4seJ54AzVW2JsF/7+B+pn9md2bnS3PkefKLXJUjslxeZLQKrfJ7XKH3Cl3yfPkNeT58gJ5obymvJa8tryOvK68nry+vIG8obyRvLG8ibxI3lTeTN5c3kLeUt5K3lreRqa4beXt5O3lHeQd5Z3kneVd5F3lBLOb/Co9g9pdTsh7yMdSptwpdMtJOSVbco/cKx9LHUv1yWl5sdwvZ+SsnJPzckFeIs8XinJJLssVeUBeKg/Ky+Q95b3kveV95OXyvvKLzHrCfvL+8gHyAbJGHSgfJB8sHyIfKh8mHy4fIT9BHykfJR8tHyMfKx8nHy+fIJ8onySfLK+gTpFPlU+TT5fPkM+Uz5LPls+Rz5XPk8+XL5AvlC+SL5YvkS+VL5Mvl6+Qr5Svkq+Wr5E/4ewLzPYE3j/XA/PET7gVMng3ca08jVqLvk6+Xr5BvlG+Sb5ZvkW+Vb5NTgsr5dvlO+RjqTvlu+S75Xvke+X75PvlB+QH5Yfkh+VH5Eflx+TH5SfkJ+Wn5KflZ+Rn5efk5+UX5Bfll+SX5VfkV+XX5NflN+Q3ZTAvfkt+W/4b8b935Hfl9+T35Q/kD+WP5I/lT+RP5c/kz+Uv5C/lr+Sv5W/kb+Xv5O/lH+RfpOOE06kf5c/En+Tb6Z/ln+Vf5F/kX+Vf5d/k3+Tf5d/lP+Q/5D/lP+W/5L/kv2VKoRVGYRVO4RVBERVJkRVFURVN0RVDiSirKKsqqymrK0OUocowZbgyQhmp/G/PGP67/rv+u/67/rv+u/67/rv+u/67/rv+u/67/rv+u/67/rv+u/75NUoZrYxRxirjlPHKq8IEZaIySZmsTFGmKtOU6UqT0qw0KzOUmcosZZYyW5mjzFHmKi1KVIkpcSWutCptSpvSrnQoHUqn0qV0KfOUNZQ1lPnKAmWBslBZU1lTWUtZW1lHWVdZV1lPWV9ZX9lAeUfYUNlIeVfYWNlEWaRsqrwvbKZsrmyhbKlspWytbKNsq2ynbK/soOyozOd2UnZWdlF2VXZTdlcSSkLZQzGVbiWppBRL6VEm0b1Kn5JWFiv9SkY5ks4qOSWvFJQlSlEpKWWlogwoS5VBZZmyp7KXsreyj7Jc2VfZT9lP2V85QDlQOUg5WDlEOVQ5TDlcOUI5UjlKOVqJ88coxyrHKccrJygnKmPEk5STlZuZU5RTldOU05UzlDOVs5SzlXOUc5XzlPOVC5QLlYuUi5VLlEuVy5TLlSuUK5WrlKuVa5QVyrXKdcr1yg3KjcpNys3KLcqtylzxNmWlcrtyh3Kncpdyt3K3co9yr3Kvcp9yn3K/cr/ygPKg8pDysPKI8qjymPK48oTypPKU8rTyjPKs8pzyvPKC8qLykvKy8oryqvKa8rryhvKm8pbytvKO8q7ynvK+8oHyofKR8rHyifKp8pnyufKF8qXylfK18o3yrfKd8r3yg5Lmf1R+Un5WflF+VX5TflfS4h/Kn8pfSr/4t5IRKZVWaZVRWZVVOZVXeVVQRVVSJVVWFVVVNVVTddVQI2pEXUVdVV1VXU1dXR2iDlWHqsPU4eoIdYQ6Uh2lFsTR6hh1rDpOHa9OUCeqk9TJ6hR1qjpNna42qc3qDHWmOkudrc5R56otalSNqXG1VW1T29UOtVPtUuepa6jz1QXqQnVNdS11bXUddV11PXV9dQN1Q3UjdWN1E3WRuqm6mbq5uoW6pbqVurW6jbqtup26vbqDuqO6k7qzuou6q7qburuaUPdQ91BNtVvtVs8Wk2pSTamWaqnniz1qr9qr9qlpdbG6WO1XM2pWzao5Na8W1CVqUS2qJbWsVtQBdak6qC5T91T3UvdW91H3UZer+6r7qfurB6gHqAeqB6kHqwerh6iHqoeph6mHq0eoR6pHqkepR6vHqMeqx6nHqyeoJ6onqSerp6inqqepp6mnq2eoZ6pnqmepZ6vnqOeq56nnqeerF6gXqgfyF6kXq5eol6qXqZepl6tXqBeKV6pXqVepV6vXqCvUFeq16nXq9er16g3qjepN6k3qzeot6q3qberG1Er1dvUO9U71LvVu9R71XvU+9X71AfVB9SH1YfUR9VH1MfVx9Qn1SfUp9Wn1GfVZ9Tn1efUF9UX1JfVl9RX1VfU19XX1DfVN9S31bfUd9V31PfV99QP1Q/Uj9WP1E/VT9TP1c/UL9Uv1K/Vr9Rv1W/U79Xv1B/VH9Sf1Z/UX9Vf1N/V39Q/1T/Uv9W+V0miN0ViN03hN0ERN0mRN0VRN03TN0CLaKtqq2mra6toQbag2TBuujdBGaqO00doYbaw2ThuvTdAmapO0ydoUbao2TZuuNWnN2gxtpjZLm63N0eZqLVpUi2lxrVVr09q1Dq1T69LmaWto87UF2kJtTW0tbW1tHW1dbT1tfW0DbUNtI21jbRNtkbaptpm2ubaFtqW2lba1to22rbadtr22g7ajtpO2s7aLtqu2m7a7ltBeEPfQTK1bS2opzdJ6tF6tT0tri7V+LaNltZyW1wraILdEK2olraxVtAFtqTaoLdP21N4Q99L21vbRlmv7avtp+2sHaAdqB2kHa4doh2qHaYdrR2hHakdpR2vHaMdqx2nHaydoJ2onaSdrp2inaqdpp2tnaGdqZ2lna+do52rnaedrF2gXahdpF2uXaJdql2mXa1doV2pXaVdr12grtGu167TrtRu0G7WbtJu1W7Rbtdu0ldrt2h3andpd2t3aPdq92n3a/doD2oPaQ9rD2iPao9pj2uPaE9qT2lPa09oz2rPac9rz2gvai9pL2svaK9qr2mva69ob2pvam9pb2tvaO9q72nva+9oH2ofaR9rH2ifap9pn2ufaF9qX2lfa19o32rfad9r32ofiD9qP2k/az9ov2q/ab9rv2h/an9pf2t8apdM6o7M6p/O6oIu6pMu6oqu6puu6oUf0VfRV9dX01fUh+lB9mD5cH6GP1Efpo/Ux+lh9nD5en6BP1Cfpk/Up+lR9mj5db9Kb9Rn6TH2WPlufo8/VW/SoHtPjeqveprfrHXqn3qXP09fQ5+sL9IX6mvpa+tr6Ovq6+nr6+vq34gb6hvpG+sb6JvoifVN9M31zfQt9S30rfWt9G31bfTt9e30HfQd9R30nfWd9F31XfTd9dz2h76Gberee1FO6pffovXqfntYX6/16Rs/qp/I5Pa8X9CV6US/pZb2iD+hL9UF9mb6nvpe+t76PvlzfV99P318/QD9QP0g/WD9EP1Q/TD9cP0I/Uj9KP1o/Rj9WP04/Xj9BP1E/ST9ZP0U/VT9NP10/Qz9TP0s/Wz9HP1c/Tz9fv0C/UL9Iv1i/RL9Uv0y/XL9Cv1K/Sr9av0ZfoV+rX6dfr9+g36jfpN+s36L/Lt6q36av1G/X79Dv1O/S79bv0e/V79Pv1x/QGelB/SH9Yf0R/VH9Mf1x/Qn9Sf0p/Wn9Gf1Z/Tn9ef0F/UX9Jf1l/RX9Vf01/XX9Df1N/S39bf0d/V39Pf19/QP9Q/0j/WP9E/1T/TP9M30597n+hf6l/pX+tf6N/q3+nf69/oP+o/6T/rP+i/6r/pv+u/6H/qf+l/63Thm0IUiMwRqcwRuCIRqSIRuKoRqaoRuGETFWMVY1VjNWN4YYQ41hxnBjhDHSGGWMNsYYY41xxnhjgvEbM9GYZEw2phhTjKnGNGO6sYrUZDQbM4yZxixjtjHHmGu0GFEjZsSNVqPNaDc6jA6jE15dRpcxz1jDmG8sMFaVFhprGmsaaxnDpbWNdYx1jfWM9Y0NjA2NjYyNjU2MRcamxkHcaGkzY3NjC2NLYytja2NrYxtjW3htZ2xv7GDsaOxo7GTsbOxi7GrsZuxuJIw9DNPoNpJGyrCMHqPX6DPSRtqYLk2XFhuLjX4jY2SNnDFTyhsFo2AsMYpGyZgllY0KvAaMpcZsadBYZuxp7GXsbexjLDf2NfYz9jcOMA40DjIONg42DoHXocahxmHG4cYRxpHGUcbRxtHGXGmudIxxjHGscZxxvHGCcaJxknGycYpxqnGacbpxhnGmcZZxttEinWOca5xnRKXzjQuMC42LjIuNS4xLjcuMy40rjCuNq4yrjWuMFca1xnXG9cb1xg3GDcaNxk3GzcYtxjzpVuNW4zZjpbHSuN24w1gg3WncZezK3m3cY9xr3GfcbzxgPGg8ZDxsPGI8ajxmPG48YTxpPMQ/ZRSkp41njGeN54znjReMF42XjJeNl41XjFeN14zXjTeMN423jLeNd4x3jfeM940PDLAK40PjI+Nj4xPjU+Mz43PjC+NLY1D6yvja+Mb41vjO+M743vjB+NH4yXiW+tn4xfjV+M25fjf+MP40/jL+NqgIHWEiTISNcBE+IkTEiBSRI0pEiagRLaJHjEgkskpklciqkdUiq0eGRIZGhkWGR4ZHRkRGRkZFRkfGRMZGxkXGRx6jJkQmwmtSZHJkSmRqZGpkWmR6pCnSHGmOzIjMjMyKzI7MjsyJzI20RKKRaCQWiUdaI22Rtkh7pCPSGemKzIusEVkjMj+yILIwsjCyZmStyNqRdSLrRNaNrBdZP7JBZIPIhpGNIhtHNolsElkUWRTZX9o0sllk88gWkS0jW0W2jmwT2TayXWT7yPaRHSI7RnaK7BzZJbJLZNfIbpHdI/+nTbPwykJborgCfvJZe++xu7sbu7u7RVFRFBULCwtRFBSxu7vj2t3dYnd3B7Z3gd637nrvnVm/vWbOmTnzD2xPeKIN2sIL7dAeHeANb3REJ/igM7rAF77oim7oDj/4oQd6IsS9F3qjD/zRF/3QD/0xAAMRgAAMwmAMwVAMQyCGIwhBGIFQ91D3kQhGMEZhNEIQilCMwViEYRzCMR4TMBETMQmTscRtCqZgKqZhOmZgJmZhNuZgLuZhPhZgIRZhMZZgKZZhOVZgJVZhNdZgLdZhPXa6b8Bf2IhN2Iwt2IooP/I2bMcO7MQu7MYe7MU+7McBHMQhHMYRHMUxHMcJnMQpnMYZnMU5nMcFROAiLuEyruAqruE6buAmbuE27uDun7iH+3iAh3iEx3iCp3iGD84Pzud4gZd4hdd4g7d4h/f4gI/4hEh8xhd8xTd8xw/8xC9scIvBmHShK10cboxFB2PTnU7GYVzGY3wmIEiKxoRMxMRMwqRMxuRMwZRMxdRMw7RMx/TMwIzMxMzMwqzMxuzMwZzMxdzMw7zMx/wswIIsxMIswqL0YDEWZwmWZCmWZhmWZTmWZwVWjKYSK0dThVWjqcbq0dRgzf9Qi7VZh3Wjqcf60TRgw2gasTGbsCmbsTlbsCVbsTU92YZt6cV2bM8O9GZHdqIPO7MLfdmV3didfuzBnuzF3uxDf/ZlP/bnAA5kAAdxMIdwKIcxjSOQka5R+g+/q//VKB9PVB7lAA/kf09ddIl6T+OIcPkn/90b8OeH31ORrr+7/n0TpeGOcMdwBnEERzKYoziaIQxhKMdwLMMYxnEM53h6OCdwIiexmHMyp3Aqp7G4czpncCZnsYRzNudwLudxPhdwIUs6F3Exl3Apl3E5V3AlV3E113At13E9N0Tt50Zu4mZuYWuXJK5bWSjGNm7nDu7kLu7mHno49nIv99HLuZ8HeIAHeZCHeJhHeIRHeYzHeYIneYqneYZneJbneI7neYEXGMEIXuQlXuYVXuU1XucN3uQt3uYd3uU93ucDPuQjPuYTPuUzPudzvuBLvqK/8zXf8C3f8T0/8CM/MZKf+YVf+Y3f+YM/+YsxFOaMKRe5yk2x5FAtR2y5y6k4iqt4iq8EgijJVNuRUImUWEmUVMmUXCmUUnUcqZRaaZRW6ZReGZRRmZRZWZRV2ZRdOZRTuZRbeZRX+ZRfBVRQhVRYRVT0T3iomIqrhEqqlEqrjMqqnMqrgiqqkiqril64VZWPo5qqq4ZqaruzlmqrjuqqnuqpvhqooRqpkRqriZqoqZqpuVqopVqptTzVRm3lpXZqrw7yVkd1ko86q4t81VXd1F1+6qGe6qXe6iN/9VU/9dcADVSABmmwhmiohilQwxWkERqpYI3SaIUoVGM0VmEap3CN1wRN1CRN1hRN1TRN1wzN1CzN1hzN1TzN1wIt1CIt1hIt1TIt1wqt1Cqt1hqt1Tqt1wb9pY3apM3aoq3apu3aoZ3apd3ao73ap/06oIM6pMM6oqM6puM6oZM6pdM6o7M6p/O6oAhd1CVd1hVd1TVd1w3d1C3d1h3d1T3d1wM91CM91hM91TM91wu91Cu91hu91Tu91wd91CdF6rO+6Ku+6bt+6Kd+KYbFNBdzNTeLZQ6Lbe7mtDgW1+JZfEtgMJrMLKElssSWxJJaMktuKSylpbLUlsbSWjpLbxkso2WyzJbFslo2y245LKflstyWx/JaPstvBaygFbLCVsSKmocVs+JWwkpaKSttZayslbPyVsEqWiWrbFWsqlWz6lbDalotq211rK7Vs/rWwBpaI2tsTaypNbPm1sJaWitrbZ7Wxtqal7Wz9tbBvK2jdTIf62xdzNe6Wjfrbn7Ww3paL+ttfczf+lo/628DbKAF2CAbbENsqA2zQBtuQTbCRlqwjbLRFmKhNsbGWpiNs//nYfv3CbdwG28T7G/3EmhhuskCAA==",
  "compat": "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"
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
var LIBLLAMA_VERSION = "b12104-6538499";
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
      positionMemory: true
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
        mmproj_path: modelFiles.mmproj ? `/models/${MMPROJ_FILE_NAME}` : void 0,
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
  prepareMultimodalInput(params) {
    const msg = params.messages;
    const msgNew = [];
    const files = [];
    for (const m of msg) {
      if (Array.isArray(m.content)) {
        const newContent = [];
        for (const c of m.content) {
          if (c.type === "text" || c.type === "native_state") {
            newContent.push(c);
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
