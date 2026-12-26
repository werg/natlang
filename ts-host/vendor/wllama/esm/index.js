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
  "default": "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",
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
var LIBLLAMA_VERSION = "b12107-8ff093d";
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
