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
var LIBLLAMA_VERSION = "b12106-40e7269";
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
