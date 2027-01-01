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
var LIBLLAMA_VERSION = "b12108-aead839";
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
