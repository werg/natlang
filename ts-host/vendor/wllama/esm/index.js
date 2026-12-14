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
  "default": "H4sIAAAAAAAAA+S9WZPdNrYuWBFly1LJmnNSakpJKYmUZFk5SOVKy6py2S6fOrarfFxTnOkisElwb1ZyEkHuzHTcyOiO6H7px37sH9vRsdYCSIAEubdUPrdvxH2RcmMtghMILKzh+7742c9+9pd7P/sZv/qzn62LVAZlXFQiY5M6Tqo4Y1EpxId5IUpe5eVWJo5+MZ2mCeOTvKxWkyRl05IXMxbkWSWOq4ODYHInSXjKWZqHImETLsXBQVAKXglWiUzm5VlZhQcHz549uxHkaZpn7O8yzw4OTo1fnn+eseCYs2pW5kcb9DdPkjyAbsRxIIoqzrMVEsAlto0X6PrCkMVpkVyQVRlnUxblZcqrO0ESF+rKkpyHojw4gP/VlclbjhuCBxGyLC/Tm+oKCzFlBS8lHK2fzJOVo2lR/zbOwq/LvC5+EIngUpxJRRqkxVV6Ikk+ZXFWiTLjCV3lVFSszI/kRdUzaPAwvITCUsgZLwTbC+/1Toyvhy4/rkTJk63BK0/ykrM0/XiS56DVvhr9AOAiDsXJqzqT8TQT4Vb87Nmz119nST5LeZYdHMAbYXwSs/ke29llzw8OJlzGAb6pV60aHHVwwKUUZcXibM7LmGfVGVmVicjO4S3BpX2If6V1wlJebRsvnc15UsNg6TZdpMeRF4JeadMB/LpEY0BkIQt4Fcxu0i3OCl7yVB4cZEykk5DNBA/Z4e2RB1nx6XviuIiu4Iuso0iU6i3ar2M3vIijCB82jPdHC59slOS8en2NrnRa8zJkJXVttfHgTR2XYuwO5vT0ClGmdaUejBTwuIu6sq9zP7zQiDOeikvW18arNeu3Hsef3ce7wU+0afvsVTDj5VNshbd8HTum4RXl5RFcvDgueBauoySW+KbjaZ3XEgf4nvHg66yKk+YDOh2QeP4/LzkC8VpTXjzdohFojqVQyKrMT9ad9/rv/0lPcx6LI3itjIUnGU/jgAVcVlfo1UzENM5oaJ3XYzjg1SPHwD3ttXm+cYa9kKZOGfBErPZeMrzfz9/xo2tFdI3Z5KQScqV3jjKvNqxHYfzYcF4RO5yPzT6y4IHwfJznZuVqp++s4nEmr1hjHNaNm4OTVRRljxzC016b55+hKf0aTfelYJKnguHYv4IfqDndXuvdXBTdHbmvUhSCVw8HrzPOCpbXFYtD6fk33B/snE3f8AHZIci2Hd33mvbneRzS98hYBSvdhCc8CwTjUSVKFmcw375qFWBEXKVRII7UwsZ2wg1jgoLTND8emDNXKIIYH7fd5Pn3Rh9FkUvPd8xbxwWsBbUU4fW/x9nf+cFBVGcB4+VU0uxY5PLuaM/wtNbZX7KjOAvZFzxJvhelzDOexNXJZbxLGgY4xQ0v38FcBMOj7s3hfGww8CpP4+D2NKkFq04KoYwa+3fvke+Gd8YGWJ2oQ6zJ8go2mSN3pdsvLHpr5grUGijvBbmMzsqsKOOsipadP7uTiWP+pIWmKnkmi1yKTYcZBW+z3ts15ju9AJWpxKs7U+Z1FkbXHUZmirbd/QWGI7ynM1NRiWz+2/armIugykv6APCu6C4Y4xLsGXYUVzMm4x9FR2V4sPCqyp6BFXBw8MfJ30VQ/ZZL8YoavsjTgk5w2so8/4OYnvk1e5HFK3iPV3ns4aM4EpNpUbOUHzb3NIGBPQWbkYmsKk9W7B7Kkp94/kbKWViyKOEBA9MBTNaABzMxPEPBTeAXdDj3/LORur6rVu8iCz1/3TE1wpd7gxZ5HhyCbTVBgwgG6yyX1e3+1ywyWZeCBXmdVV++48p92so8f3NoofL8DxIaSivqMnCwsiBPC16KYUs4zQUsMDREZTxN8zgkuxR2EO8l+TT6sDFT2W54Jjoq40p8Ys7AMy5nrOKTRLxqW/SIC3NWCtB4VZW1eL1uPUH1vqWo3pNxFt1XY6GIC5HEGZgPnRbP//XYcwxFxWOYysWxKHsf8VRUnn8RzLbXr7eCPJPVQ/9qf2jdaB9WKWSdVAcHuHMCc9I2EItazvBe8JAqPxRZ/KMoWZHwNN9Vj9j4+nfUowVTyh7TIi2qE89/RB9Us2X6Ckb/wcGp3eD5/+rSe2x9+62GfhMiLRIeCLxgJpP8iBW8mnUUL8hqEjPYhO28TMRdlwVvzT8vFxn6LC8ZL9VchM8XTvObJeaqOIurwZlqa2QdQZNZfwe018X/PX/FYYrv3LPeBG4dq9zYxj72fLXbQgOI7Yc3pCjnomQVl4cHB6fGL8/fcE0R8C2tp1UKO5akECWsZlPaaE9X++tWFGX31UUFM16xVE5bS1q3eP52uy0pxVQcw+YxmNGDglHO4EF9NzJUGKszeMoxT+IfRai9CXnJgrw4wVVVvTcQQG8fqrsry1iUD0zbPq5E2jH3ocnzf9171XFW0b7pYHBZirPq8dMt+Pf1+xXPZtHY+xaF9Pzz+BhFFuSheLhw9wkKr4fWM9joOtYz89OYiP/XuCBRyDiBv/HCnprXKiteVi4BjA5Hs3JdOLsSb2oBRq5DFszy2C2BQVvF4ARySbn7KrLcec08O9HNj9pRy4J8Ok/w5XfbPP9qJZmsJ2ikq/39prVCwU5G/eX5tqkAI8HzLbuu/Xut+52Rufto0bzA8kywPLr67bffsW/+2n7lnt/dfsaSySO+1m8tRVD2TNv9cNV04qCLYRaTrydIiwvTaR2xCAybQ3FibwpzHGSef6ndCrNJzOWtEd/af//M9mzshH3zb4nvTE0DRyUHlQ/CnBV1FcyXWWPxipgoS3CBvp2+XkPo9FmdJGg/blsDA9cKGB7wzSqjWHq+dtno1fb+yAvXX8yu8bgfbtnPXvtzOuvLWQZvsor3rtdZDHMKC4oKjM2pZMoAvaPmfWVR4XQJ58xCustb1u3QS4b7od3pOWVxJfUV64LCOi3OMiZnU1EFNN1WcSqY3gdFxd4uq3IWFTsvxzZoZBU+ML/eUmTcdi5h0/hC0gyODWvRM37cK0rBjqYyOTj4vhRFmQdCSnjJRfOrWmaA4LZx+fHUqjfDyTb49szthZzBAsCSeHJwYLYrY0bbl8o9WKfoodO/JvhurzcWBa9EKrLq4EAci6DxOUZxQu5Xt7vwCJdk+CLh4t6ryjhdU09RJnkFjx6nR+0fC/JsznbDsfGd8vIQvII7WgfnKHD6FAkaPaduged/+w9Z0fTxMTKtPP8yzm24tM5x809jG8MDLmsINGH2GRu+tKDtqAdUClnkmYQlhNbxU7fA82+0g/Gr46L8Fm7h4CBD79iTZTaGLJZH3PO15SsqzkIxh8UVL7tI4orhCLjeXcZi2NLDFmXsldF9ef4dy/VEMY9CgKH4Brf5Y3GV/77GWFHN4JYZuLyPWZ0leXC40m2Gxksw0NjRLK4EOia3Rk6MS8+tAQUOa4r2n05ggmAw64FpqybLaG+zt4FrPoB7bmfX4REvp7BHKHL5eOSeX73ytBSGoW8aw3ppPu03ev65ufb9XHe7HaXnX1HXpk8ay4s4pHGKwTiB2rZlag8wao2CA+Ej9SDCWBb4qEIhg3Y7azV7vumHpCE35wl8Xr66sJLHUoRtPK/fstq5BXAzBhVZKTKPKpbyY5yczimzIanpL7D/r/e3IPAxlPzoYc/TWoo0n4uOb/U5qg06QOZc7SPkjNMB98YiUixNeGMNiQqcykVdrbQRL2yMIimqsxT64WHPHtsLdTgxqZkoo+vWTKTeA97rXUuCj7/zqa/TM6n4dCpC46Vv4pau9VPn+WFd0OS4Tzd4OCefFAvlfN8ICOdpAV4CFeKlvxtvcaMmT7JgVuYZ2sG3HfNNnKY1Ol70olFwGBMVBVWChKeF7eDA635kfifo1uh8O9jm+VvtOsaYzMtqT732LxLy76AR/ec/sN9/9/23aod9S03MGa/iuWDoLGJoHoGpcK4JDT+yvXc8ZBnOJvA7KiFqMcMZnQYpbAF/Lo6LPwW7R/RKcM20PR6tbIHHw1ZsI4Kw5K9agyEUc/z+x1YqGcxEyp91nQipRJ/PgEPB4ayGNei9Ij+KbgwuU6VUoSwWxqnUmyVc1ZWT4Yn5GqWQMjbTCMxWz3c4HuZxdbf5i+VFBbOq3eD5H8qqrPJjtrO/v/tytbMQkwG8bMyu6+xsRQ+s0a4SFqru70vWlisOXX70AJ0Xt0IhCinEIZvv41hmVZ4nysEn7Y8Ez/HQfGYVjqRKsDAuwYrnRZGQf8T6lmgooOUmygoGB+ZcQFxjPNWg7yB7oicb3DVpP+Spo9XzN5RjosyPtIlVZ5JH4jfvbuXJACakPYznpHKKjuREoBuhFDAqBiSeT1NyUJwYfuO9cLUzWHkAC9fYd5WJKa/EqopV4ZLeaJ1lLIKXmfc3vZhXgNvewU0vqqADGFTWjA2eZFGZp6yuok/O4CgPr6qhVgqaSniSXKep64jPaeIqgpSmLHnLnNRCgb22M9o2DI0ZzzJY5HlB/k1Z8SyEILCSXKAhovZNZ2PJxJuaJxvKiSxjtGxEVkn6cmm+otkCLXNc/YxHvx9uWmZRmacFeLSLQmRNNK71MpYiC/WeNqtu4ai1Po6pqMh75vkXKIhdCsxI+uCIAt6tm2xvNzEjD6YzPYL4J8vyUJubzULZrpHFCTtct6W0p+SlGLMf5mQ/nGuW/62+qwg/OpgXcERcRb+MLEQQ84TW71VjJonQmD7ih2IsV6YU0S6vq1xbYObfQZ4kMG8UpcD5MqSTSM//BUMrPYoTceO3NGP9UCcQ+TB+eX5/nKsrmdLm3DnObZUvTVOOjBuaLLQtJyvVlblsdoSbfW8IfjFBUX3UM4+0z4dnJ0czUQr0NorjquRBtdQGlLrpzU2N0ctSISWfih20w+KUTwVTTgcwGg8OTt0Cz/95kk/VyKtxL9ME+OknBve7gVcMMcojDlYEBKKV5SBTnPGVuZnUuC58b3w0j10v7u8yX2SmWIpPnOvRVGRgU6B3F79sygajSXNa8jTl5YdM7Q9hkEU4CpZ5+OKYgu0MI2VljRfvNUfSxTeyzkvSvjEa5kaMRA379Y68yCUagD/P60rlpczzgE/QyhX5dGDvVnr+eSM0c8sVXMRPHSxpZ+hxKqrrLh9FkAheXo7yUvBgxmBLAw95y7HaNxNAxONkqzehdhouoD+tYFGQ5BI3ziINipOLldQTCsSGzkhYf6ON7lPS8UZPCSAPBYy5dtakL+5NLSRcr/x5wcMX3TlUVqXgqYrxZFEOr6fT5Pm0hajygh3SyA7jOQ4u+zHC0yX/yM2e5az/LsV0TwWimcqAlK1JMyBpfZfo/kwFN3b4TRNYsbZhQf+b7hPl94Rlhx6x71oQT/uNnr/u3Bh7/k17crdv4BxMxTPwHQ9EOQsel6/GopyNwv+2zIcKaaVJHDK90Vjq6+4eNOBDvT00s5L9sGp9qtolf6s/dcK3ndGCsdpk+UZxKbXFQlajOC42XF8pjEvnZwrrabUqUgjcfYE30AQ6tdljrlhVjrbd2DLOw/AjfOt009HeLtMLhKvZtTS3kefBpdlW6Y+TdjAOjBNb4au3XtujMs+qjvR+s6w0HrVOi+d/+o47Owhr3O5ORPbvG3FW9W3NOKtee/7qVG379M4DnQ3r+OeMZ2FC4Z6SItkXG4c0L0uW0diSb8qVZuihs4EG1zXT2642eJuOfWQp0GC80Z9Z4N5walycT24HmfpDp0mKjweHjq3yzHLQgR3OKISDkZFXXhPUAWXP/3zp5R/NOkcu3C2aEcBDxIJZnR3S81Rr1FO6Oj0Zq69Vv+lO8+2hJ3Uk4ums8oZ2Bk1yNztkcXgsHw8pNjN2o3qv60QDP5CEPyCWQlmZ9qAKRTOsrljDqg10yEoUmzS0cIiUbVkG7HBs/2IpptgFTqU8DEshpR3LRjNzImTlWFFp1oNTn1c5vjybCr0GUlimylkRi0DokaqmL/Rp1hP6ecWW8TD8kz27dWzWRrbIZrUUb/KiMJ3W1s8PYd4pcZiyZKMNXUhRBZDLm6CL7iyDh1RFe4/Af6hsA/LeoTuk0+b5/mjqbCpSNjuZlHGIIZ6xcFA644N7U/ycb/czA+IsBG8Ki+ok2eoONfo627DlOUoJKIUeRm/K6kOMt2SQ7CHCsSgDzyBdbCgdsDPP3LD2DuD3wmsWlSjlqj0S0O71/Kv4IjOWpkWZ/x2N7TvuIAE9Ky4Ppzj5LTO1oETyYxbmKRvY4xnZAh1Z8W7nATcgDta3PuF5xtBjJOMqOq/cQX/P42yrY53Dq9NvrBRRfHzDCu+q/Zl6wBs4jTYpg2SewuD6Ewp4HcY5S0Vif4etbMF3aCs+SvJsuoX/9NbXRvTa84fTRANeVHUpni6OoGY5fSye/y/mhvqxY5kDyYL7sBUf2zn45NDdPziwBuUsgMfvL7F4vMFx2831nXGJUabNbjAG5k9awLY7wTYaOzGmCJeNe72jRDHom71QI4tDkVVxFItyXQkDXkiGQUuc1eR9ayGAfWdjAMu6KPKyEuHDfhRLq4BpovM1N/prygnOSYORejDgz4jjIt2J3hfHxW70RSepoBBBnVC4Jyx5VPXTDroann/LnnVOzZ+e/6HeJMOCsP3113/53Xei4gcHX3/z11ftrzYd4XC+1hbqZVWb3bsO2WcVDCkKW7K5KOHtbLw5Etm+OC5YKbC+DCL3P4oy//GdzFt7cHdnlsHBbSsue2r7qJ/k1LeMXZ6ezbLGV3MNpVNM+ACbBuNM9HGQwRHyiqt0rYKXkE1KEZY4w3Or6Da8KJFORBjG2VSyuJrdNXMJyHKC6inYveC+ro15GiHl0+Zvz9eZhG1NVFMJtR6nU1zqwPoFu5kVcZLkR7YNB1dOltubmmcVqEEg6c0n7DnbP/6EbKw43Q3yxLbRMJ0btmQPHJ9m64fXgj0jSELPjGLayv3hkHj+2OoPqUTSTL/dagtUOn7Dl+MBqlAU1Yzq0Kwf/a1J84UNF5PYKreM1E9ZgycSnm8wi5OwFBnFV6IPIOdkkkVfLLOgN5Z4f6Tj/pLCL2mxp4MvFFPGcLI43oXFi9aIUCQVZ5ma3ajCzCW501kD6N2wUuQlZRv1Z/MmO0wnoONYq6oyntSVWO+OWPXH5e5wpTquuQhYmFdgkF9oUjmKpJZkMaaCZ5fa7etOyIrZs+5uI5ZYQ+Bs9nxsh2BLjQV+PDg8OFBjtyp5XMlXE3Adszc77Dk96aO8PMTXfSaKklrOvJFxiq8yq9MJPKx+Oqthzgb7g2tGY9n2Rc+HEt+G8t5WlF2rXiRNcbcHSrdghoizahvFjX0AdkASp3FlTZhmPvS05FlciX2M14GdRUMLH6SRQSHj4PNk+n2exMHJ061lcl+XDCLjB4vZ+modxQLTszoM8AFjMs7CCP6fJXH6AWNBLsOo74XqO7I6XihbYXskAtQEfjAfelb+ookSfrJmJZY2CWPHy8wIUG+aRwx3wUvtCcwDBnye/+c72QDK5Bi9iBH/GK+wnpx6gaaVZtUFqzoUEa+TatUMMGM2wySu5P2hEaE+ZDAGnyxrOueyerqkbhofC/m07+y1CxQhis+gku+4kGtWbiFYnwk/EeWjZTw9ZV49G9Jztz/q+hthI9ZEPPTfuO0BPZWilRbavQARaBnkpXZoOxUO53eGzRiM3d/oGzFNIOdsLI8wLfMpOD+VGw/LRiGPDBN9pjAJ28nDC5RtYIIP2+xccXLPzH02qi1hT5vPRZnwYtge2lc5ZuBA2A3P6rLc2/3wOoXWaRMxuLGAXcdV+CMVYcyZTma+HsZRRE7sg4PT9ofn60ItIyDUbflvOhpkbDmCPIviqTMIK4uFDi1Lca+7hFlhLJfE8/cMM20QzqPjsOmUpJZciqdLJBoVJaxL8VzcGljRyHthrlWwEdqrwFIrDkUWoEEy3wkROOC+oVfkwaGoUFHwTFRa8T+W9sbEWJkPJWVd281IkrdFzT4wL0R2gcESIrIwjKpoFxFJvsTAo0Ik+VdXbm2nJrLRWFQTaSn2F8bW7ziwMNoKA5XZTTbscGlOo2JU0WFxhs5c6xRptD11lpNrsoIyBhX1I+/2Vdoag49a12bdNFxW5HuAsJ4qMX5gF7yo5PBuBv6WnYH/vWkIfB6Gnv/zIj/yVX4o7SjRMjo4OO03ev5asw6ST0xlRm0ZK2E+nU4kY9McJkGw+As+FTfb78PI0FLICNcATSAVCc4TVZlDpsT9Qd+WSjgteHbdjmNMSyHCE8wQvWpLYI+8PbL8NH9e7yqhF1EkiXSUoxVNRW5/RyLzZC4ghVX5s9DPqKd42OeqK9SeW1j4fNfKddpvbJ1ZRjVtnE19px8MZiFenljOsE2nJjqxHysR5iGa0YLTTovnb+gtVZJPeGIYxpbjrMJzY2HO9lRZ073y4lMt8fxHjjUxFSVYsnppRHORPAAJhKYyaFTOfloUk12sd7lkpOPBd2XsziC4ePS3vpfOcs8xBRCDNS5L60J8tOvWg9V1s9eqIk+FvOValcHcqiGhyrOktJoH1bGGBKOcL1jpLyqkEVW2ekUnzDTxhW6SMsyTd6zdWddd2KZ0pCLNYesqxRtWptYCiEEMcOnbCTZN8xPHatlsNjU4SEjYWff7ujDJnrCJaEqc1u3omAqP1p88NIMi2tGUS6q3bb1dD/qxE1qjcJxp6KrP2nx72ilgJLdjzmG8XvBS1+c1pdm/GdpZLpsr9NlSW9O2jtHem64RrkLje32K1QNmaSFsMzNMoCvo0vGrwviUmU6jai30mzzD2BGPYfcaVSJJ8quw8H8e8qJqsMg+OArKKk8nzjQK5VwbTqMwFB6YwXQF88J49Uo9waLEXfUNXNzbFIn2l+d/IE8k2JsrtL0tZKhdUWUiLjd7XmXsnqcFGJNwfi7j7GYnomT9dIWbqLBC+Wk/VgrTOg6xRqaCodfm3tntnv94uH5Vu3H14n7TqUq5Q+IMufAeNqaksVg3dWDNTu6aEefFjNsoDlZ7OQWwfj7otjb5nG2T5/+l2+SImKF0mYhZo7jesTqmgpbry9g+iauUwhNoZriTwVkirrcOSQZzIGzYaVK70U+cauL2d+38R3zUtoZa4skuUaE5uETdDpa+eAPjNayDOJtes40TrF64bu7braRSGxULZhq0cPoF8hApO5yrjiC5tDEe4Eezr27mG22kUPJ3XkgVQef0NSMqo5kA8mjIMug0rBirP6wmHPAg7jYFCqpG+NRu8Hz3RvcbcPxf1DghMLS5Tk5LahfInxSQ2m0vtY0VkQK0jSgjC79CpQ01NpuIwITROeK4gEJNF9aNSH/Ea6qC0SpZfwxaqxDi8Ea7zEqBeXAMZqYij7PKBl7AFFPfsS6aO04sRrjuSqXE3CydfqfzCoxfZxhu2C8yJgHkiiKdEeXCSlFdpaKxIz7feamqwM7DNhBwU4K0MLAov6QpegjHA7aHDhyPe+YsXwoICYpOYdtGEzekKCz44HH1/kBthny9TwL3UBPF7Dd6/lbTSIYFbb1oCUIExYcdhSgWuOeAIdv87fnXlNqbWhAIWSTKB92lXcgAwCCsSgZ5qeQZZEBoW2ZNz8C4HE/KnIcASHRvZN/2l4xDsODh2D6/3cW/a/VXi0H5/T+M+dgx+NetraWs8pK2Wrdd+1AKyAMe06aJ2dOuBjDxr/UKGOOs2tu9byNBTbBaVZXh6ebr/ZoYFe98NhyiUhWAIqhLKP/BhIvrrnUAN36r5uyONbOwH7huzew0tK2d4KIUujKvVtpoLuQgVhjJXTPXAG1HiMOPB/ymp872fv1r84xgmN8adrNK8UbvAGHz18A011nwL7odnv1jV3Sjyg8XmAa2YncrTJnQFFc+nNP6BSgAq00Er6m/jvZ2VS5qnK0qNI+dl4TmsbcLm3faL4bg0LULuSC65yxvkLq8YcW12VvrNSIYnW81B0VN0XmI0Jg5hgBg6a6dopR/J9YV2ApLRxX32TedqOJ1ZS9jfYeaWKkobdsh6TWtNnOhrtiDofTU4RaGYcoy8Py0tWXoWlrpbFnx2xxbXKeTLHrmjjgORSL9pZzCkMvihun97LOPB7bDp852z//IVT/UVVfNnv9sgbdZVSJqf7OrLga3gQcHhzHgIVg1iFgX09zJFQVEiJCXxzCLnmMskbOyivc+YCwRVbT70M4BwvpD3JDGIUx9ELko41BQCWJarMP6/ydEfPkuD+tEu4jXWqexKhbAITvgnm3CqMPu2UblVdsFrUE0Ozj27rAB7fhmvx7aePeLLxBZhyVRuqs2gLxEJyyUgMmn1vY1r8GGzEsA85rBtdhY5mfqDBCGLrSWTi1nkC+V8GxawynlSTrJE/yeVbRWHsaF2tlq16rypxqeZAhEJHF2eL2zXz0UoqCSj64Eqy9x7/a9EQq2J+tWsGCythVv2lbTCdpTVU6/n3R2tSkOsFNHK/ikyL1hezfek5Py8Jp6MQxfFxnBZ3Fx/VNVPhqxqr7Np3HAk8/hA7lIVjkAJsIk9c1PkA6jrMHw9z9NdOax5/9f/39Exlur0PhsXo/mC41YiFjhJmdgPxw5jb82721TibU5aERC/qa8BapCEtwlTrdDJcrl3A5K8TeDX3zC55zVMwgJJQBG1OSPmT89/6mRPaxWNYSlglhHFCeVKCc8O4S9bhkfA7rr7ni+PKb1IiyQ5z9YAj7J8x+3JmzK0wnvZVi1rRegsfEv3HXGVrRxAdPmhq2BmKnkhNF2rTCjKIS0LX3TFNZ5n85khhuWeWwCfjd4UGAgQ3CmEesGz7/fMaEBR6p9UJT92zWzbR0M5attY1fTxo/BIJHkCBuzRPLEHAz3Jcpp5lgjM1qRP1+q2MbZkcrVxd0Xn+rcusabBIENNHTVZkDJVREzKwX6nQOehbjoy01nWikWGl41tyPgNW4glswdCgm2RrYVGG25eBinMTvcYxTwduDKxsVWJ7xF6EtGZvejjsJQ2uW2kdkBJURwtYxpBCtM1n/4+tPGk5WJuuSJgOTzLMq7yBx9qYnVpiCmrlgNsKoZoIOpHHaS7V/QTjL8EC8rNKlKlEUORqRihqhTWadrnTCYKrPbcLjTMLPyziBYE6Ey2jXIlHULE0E/DAbzxt1eK+B1mxudfqUVJA9AASAUKqlKqykkNV+cijTl+0wtBe9HacXqOxpRpFNbQRwnnv+/OFbsigW5rUyna81G7VCA7xx2eB8NpkkXZT6RjBZX/ey/H9B+Z3DjW52NH86yzXzzcGQHqPJcYT5ZqAZ33wHmlBWazgcHEhJH8Wopi33T1CKvMZr7dSLc+8K7n/17i/qB82ZVxgA17Ux/MsBDxtOflOK/OfeWzq6NyuXxrpXiZ659qKTlpAvt1xV7vi73V14BSWuCytxYs4WwPwHhKkYmjd027iqNQkR0j8I0GEIA8hcMt5lRkh+dIcyWC6ouDPZVVbQOYDjHfBLPd8BhwcO/fPvVb3d2PxlyTv9LLWqHc/p3bx3FxYjmmzqvBELYJOBekJ8u6MYO5GExPqbpJ3klnyvDB+4RArqP6Yvd8h77nkJXgo3mY1///2LoZKOYW09MzECV0dEWHdtFDDdRN4rogl9FPJHi6VZV4hP8utnYYi2bAVbogFvAXDqYGd7UXfGG9s8qI0bWE9rMqS3vj8pWrKMo5dkFOeO7L16yuoDZ4QdrS+veui70M9qKdvXgqfHL8+8O4aJC+i6B8jpfdHBYVOSsntTRtlMFc8VhsqTBcFWKKVQz0OIPQWv52dui8562Pzz/Rm9X1fq0Ngdqy4tcPlt6Z4Q6vzL2QYRtghk7sooaVCCn0PM/MoTWiY5msSywyKNZVDz/g3RSVvlRcKON9H67R09YQrQdDK8bvaTtFhPskYEJ1vjXdI6bEUw+Q+we78OOLTqT5NOdIjK4e+iRxRACBcdnLcVwcXMpCcNkON9NseOxOBxGzLWLqWHj98AMRkCyXLNHapsaF79qAsxZ8CZDAZk4rnrCqSHcbIPbXXvfnZYHM9q+KzWeosu46dQEKaUJBL9tHQR/K+wn3KuqHCgbH0qU7WYYlPCZaRYpjPjDFycPDvSPUvDDMD+C1LgG0KGtUVbp/ou3i/Coatlc8oAmBvybrY6lpOCsCajzpltBvAHwnxuDwqAYPpCHYXeDSsL+g+huUEnP0bh4bzwL3HvjNuJkw8x1S/kxg6IF+nKgzbUsXuC17vOdEXkAZTj+Qu09gTVURb4wbNHN5bTHPXiZ15JYVuDu3Wu+CpiUH9rQAjXmBLY8CvTb8+91tqoIcUFTBbhfQpZn9zXAMHAjpLBF59UMlhnKLADHllzv6qjkSjv708zP6LZc62Z/CnHorqGGL8BIHNVKjquiUKiM5+JS/Gb3WJIBA2vYNdhDd6IoUDHR7AvsItVmH9BE/z9UMXqsS3jSAl0iKkUP/rJp9fxruJdGgwwtGfA2XLYKTmWlkkmqMj6rseZXG+xiNdXWssrTs6p1umnklIIJiiCHpHOlAbSpIULP8uJS00LzFPWN454K4w26UIj7wcUqxM5c3nVvu3GbTLkZ110hSNxA/fktMluXVn3V12zXIR29xPIOJMoyGzx/2wFUhtOqufNf7+38aWKy63rhSVEc0zzW83uYVJVmA7vTlxDmZDzNwJ66ajoVCGZNI7pMU378HsRmLkFgkWHlTwC29Vkc4kF17AKnjKtHjvjoaa/N8+/0N5UWXuDVZo+B13YoTuR57bqJ9na/0TU3ZQzAXnkonBvAqowXmLuvMempF5eFm2zoNRVmxkwEh5inpBbiMKoWgcWrUAFcw93OXlvdNIadAP2AT3+zENJggcLdjrwJ/zbG7RNbQzuZHa3LlgzZW6TLlj9AikpD/IRC72s23ZtoeOCPXaJObrVq/dQR6w3zoCZGjNMRaVvB1YaBlS+H5TxGU6z6c0flJ/EurJudGuSYa26/gX5XfJazIC8hmnTY3prZ6vnXnboZJh04yqymApF6QqH+QrNEiur5qPLuEZ+Dci0Jj3O+E97FPTkuLnrzB/8beC57Zla1CRSqM5d7bZ5/ljHIjeLh+1gkfI6xNzgJlJcNvwiGzjdNfwcu25Uo0zjjlbhHuMChCEqshG8NAch1xASU97Hm+Prfvv7+L7/PAAM5EL/H7effeFx9np1cAyeJlmji8KNgMMsb30C4ACxPKey1HUgCmLNYkpzksZ+aofUhvyKQUAYNrVHjVnzd5VAY5uVE53bn1I+GvCulCRk2LfaG9Ea4CT8fPsbcUBUi40kVC9m63HXMyEIVHiWCdN2iEg/m3Vv+mcvKvIXEJLRiFjl+0BDWp8dhZzl+GvEZqou/boDFEGaBhov5AOzOw0SsI5dKIjgWBbWcKmuN58iMKMu1jkOJVjN5h5zVWMaHdT7Wb8/fdiCd9Zo+VLYwRqoutCDlglcKgBu+1TlPLtKvWTydQd76VfUzRPc2nllpTOIKn9HP5az8uZwl68rBRdm4QJ5NIfIPVXsUZzx5aSRs6OsLILEKpe30nplTvOfftHxblIhYxSnVJXiWUFUtqMRB45fnX7XybeES5L2FjjH5UaMCYzoVHQeb1dxeaUebzCpNdqHNFIpykkfQ8/cGXbanAxLPP4fwRa9fP2yegqM6A59tc4vdLBZSRDOpgMpGcCRpx4K75CPhdRbMqOYTJ014Tu+jw2lmwik9NSNcTZuVRKGBRRopzq7Wd9r7GWfVQ/+uGjzqUeorN3IuNpogJMDoxW/2WUZ0W6s26ZGaPz5qK5Zd9SgIXYKSIz73/BvN4DTZg8iwXCoXZ4BF4TAujHnC8yfL5uI0mN7HJ8rc6/Z96lTz/D/+dKc4FCeevxQyz3D6EPZxxRoksI9b67p6yQ7tVwJBsK6LQAXL7yWqxMGwPRx51arYw2u5DM63Yg8xLSiBpC3WQQuhyeBZbdy3IZMnWQUFjHF5q3Xqdmt7Sn7UKe6hEYh7x0tmbXIhMsQlAi+mzOsyEN3OrqWcaXRZvUW9Cm2p1QR3Q04O1fAezMYf2as7uWPDjPezzlmY8V+OZKefDso8/+Nhb/IRcL4RHdwsjirKrX+2vD5MVMPOaiphEuXjJXKPFHPbcEKToRpKjg5HV6qS0bLb4JNoxSRKLTX4HQpYaaIoWzEqt5iuz7NLvU6NX43XsF/qFf8oVlt/tzL84fo7OVA4jNF70ClAh8+moxvMeJzhEesuAQ/DK2Y7oB9oLH7AsxSIOpAfyUfuhKqeh/yj5RKvgjydxJlNNW1yoMEWHUutb/U0IFtSSy0ONcVRSJu5ZdFsBM8sJJ0gEZHjtnQRRcqLNkks5YXnP7T8/W2pRuvgxddyx63WcJvsWnIVYInDY9vFnbFDBGLJxBHWjSx/iOd/6lJvrZMRqed3s8NaVz8k+G46pViS8tDliy/5UQdVd7EaeuyX8OwPdNePKYRyHOl3vlR1DCbZdYIk2qdv1uS0MryRm91W4paiPEAVl4hzZYWDZxHCD2CNyyYpscuKMWfTN5zCEh/ZSXQiwQ3569cqC8ewxeKs0tOR1ob9A+QQ4abosplAB5/QitmAS1rJj6xCoPbvu/3sO32Eoqq6OVAqRDwcZo4eTGBWA6yJD11ZfP22TYynGFg2bUxl0wi1tJYGilZQZFPPSZvdV+9ztEGx3gm9JCKbVjPP95xRjzbg0SRudZEFFWAGwl5+qmSQeYV+c3inNj3koGhNHQsxnBarUPZwCVVCoI40TeLMhvRookDECRK/2SVya8AtZxkEWCd5XT51pjNyaaQzbmGhAtiKV3rOLDtZMdrbXWkadDXRSQG4HHYjUUNebhm3qf1Sy2iCwL8tfQ+QrbSBE6DwyYsbFqC7qkFjGd6uZmJua7fsSiiDt9EGx6JMRcouxfVnwyGmeqMBXNGMjpaufslcdPQLmPPOgjAQ4KbfDmSgVaFwgW3yLG1XpQW8eqw76+dOKkxiyfLiliOMQvj34H5VEY8Q1ioKQvGJ3FBFrITeraz5LBPlNZwcIKzbQGzIDWwzYXpKgRbo2TCnrc3lMAHtY1jPMPpyAQCicog1wv7icrMHL04YVE0cOEIS/VIxWO80kJz60/OfLHUoMd/1wxdGsfZJNctbeuWFAJuaP/7RIkVFXH7bGYpoIhU3nWJM8m3LyJQLoJPwaock2ry8hhVTcc3gpvCmI1TQJIB95hAaBWiuMEMjbrMrnfAvhNNeZ9VCrQm4QO72tZpZn2okLWQaePhGgb5i98PHD9lv8g+d+AYDhLt3DHK89vzd1rfdYCiokTkk2RwAh4v2dm+5mW+CBHmtTRAcRQCdgRvMQR+MJce74UM3ZwCEknLIXEb4G8+/i2oiCxo/n92guUqD6ljLgurY8//cFgQ9XgY3R6+2gCInaPYTx0WnGu+Hd+r0h6+gajdRRXM/SZdf/fCVseB2urxiJnORt0NXiOsc7g1VSC4LyPuA5I98jngKV5UgSric7eJ3889u6CEbdhIujcDneKWS1UWQ8k64Y6Cr/l0u7uq5CR6ksjaSEwxLCyeQ0DPzAABMy9EgY0DfAzrqKuBfUN+31DHu04S940yll3exIe47ZnmMAasJE5y3D4aIIE/bH57/xNLKeHLyo6BJAhTN357/AWM15B5fZG1KMguK9S7le1WegFsIspWjhCm43wTs9XOMRbiLON43Q3cM3RmUYEDkJAqhDjGm2ETAbBPK6kPzoBeUw/yDQPAohcb0RzQw4dqd7Z5/9giSH7M6PXMUyERkj9Twsr4MMNhetQI3fCKdHqi+ButzbZUhpiVwtgx2YasMdQET6YIutMpg6NJIxHeHLpXCIA2oEfscogHtRz9T/f0YoUg7+pnywnEM+vTxzkaOMSqimwjpq3avq6sxNX2kLXEe3G64ugfbkoF4K2PNkaPx1i2LSy0vqxedCaCnsN9R+Hg8qmp5+2ABtvNN1Yqc8qJooAdfvx5Osh8tWtk2rzXOqjKHC+5cL1uaFGxRxTHMtlNhcAUkjuz9qqzF0y3I4QfhhaaKHxCJLmm2vipP8iNRXtO/idQM9z6rFget5mte0a0YqVREf9cMCgLIr0sEj8y2lB8KmDgvNqFf9Ddcatk4cTN222DnbBJWWZLnhxzWU6yaR0gqBYui2lfa9jDX3pQzsGPc2/1rL6Jr24B9hNkBG9BW3LSw6SxoujVL1Fj7xMNwrImNwBq9rsDrspR1AlgrrWQqKvW2TcLniVhz4QPsvHxPxlG13Sn8b2CwGd7aLAerebWjRLPLiwWBZoSt7KQSATO6g4FJ8rmwiyuIiZs+oO5BkFGv8Kf9biw4Lxxx47zwfB2GVrADMKiyuoA8CswcgJvY6caAcw176ha0nfbjybPdnCqA3FUfupwAn6i76kPF5yh8K8rXS8SUIaIFzuJeo+c/dBefECx8m8ynn6cRcTXgF9pGqIqiKpRuYQ02GtbpYGENKr6+XCZI+AM+KvyeL5ZYFi8Y5TSsQukEQq8pJAv8YvtkQZDJm4js6SjiYSfCvGaFr6s3u+w5ZEN1m3eoedVqRvz1futL9o2j9cVA646z1dXvvrOHfWcP+84e9pw97A60Oh5ENo+K/X5zeqyar9pWL3zAK1bdnsoCWGnhNzB3B/ftY0hnf4KgpOePwXb8IBIMnXOABRjR+w7h37ebZHhwl+ZY+z2pp7rGLIuLQlR3BpVCzJs8pxjGskr9NRPHv1AZ8zNeXtKz+VYoYMfy21GcNiiwxrKFvvXXYm38+l27UJ/gUqAji8wJfFu/+wfSL2DyVlXSxU/OGHg6pu35oxh2y8OufPQaqaAyWf3v74a+8o6wK3gbnbf7f7xTXz8x8stv3hH5pTE2loUnHHoj//6fX75jD2rJpEXyV+/YCa/W1GpNMUGRwYoVev4DK8mmhhyF026T5zuREIu6emTnceVHsns4tHn+bWe+V4NmerGxJLDrCxbNpSPpB2buR71mB9KvHERjhC5WVYZQpcPWaA/etfOGdK9Ng+cT810b+jZ/6hOSqxP6VmD7EGR9OVZgOiy73xNRyFHxfxKVVE/HVbLq+TfTOIsBMi3daytmdCTyXiokPAKpSDnLlCZaCA2qv8+lnB0htQbkRUFSVFi20xgG4m4NoxvLnZdGOlUDbyyrMM47AiqHBUGbMxUCsxnVpmCHRgEt9gNQx/pkL22uBwW3CSQPCh6W8QjmUY2Aqar2dnt1t1UO2MdlfhynSGTYlOGCBPaNfVDPOs6qT56MJ3Chr0W7GKFEd+f5tp1MVU/TNtGqeQG+rSQLQwlwLGFITGKIHfkjeVugBXtb0rzXxxbtthg4To3R3W3y/F93q4sxeyprYKVOR+WevyBnSs7ysoJNor8I8rRpfbxIs0UPWmmQpdA/QHvbWw73S1scc7/19g0yWq64SpBv2MlUkDWFGhOeyQ7wNsZRbtltTQiXgqYqjasQZaTnoSYpSRjP3mppU49aHYXsUOY1bFLx/6ZGmzxNx4h87Mhw6iV47aW5S2+7q7e7qE5aO7cS/uMJfkUIIm5lXSm0pSY/qxQSsLksFC9FsMfwsrpV156lmaQvsEbccWVWPpmZMYYr3bJpYzAD7S6jC5NShvEFeDXWVVKmmd0zTDHwSWlQMkWRY/zqpn0ZmWTu9rtD6pgkAe6OR5YGVayf9tqamnVLTxn+Nx2ihg7MSI8iFDWEqc8lTHXrLhkPwzsjVeswhBZXgwPjEaQN7IxqYtYRqBnOsYEjzCyzDkXdbxcfsUhjb3EXPVTmB45jVPIUHgrOGXDHOrPTFFxFFuX/raegeYpc/N2tH38Bf7dWvNPr3n54PTm+PcjAZXEoGwKCDqBcN0mOssyaJDl1UFuVjd+cRo/TqW6YlEGzv5qxpg3fd6iRrqmGKK5mW32V1ucOCm7OYyne3HYKEMUCjls1E+Xoduq9XSurjsySvV3PvzeQM2cgOtwdVUETb0gDgR2eDkidzdsDyviYsEaHJ8nQFRGPN2jc7sIiNFlR5Vw0CagOBiyQ3+hITaNm3UwIBL8kDL8ilyvddhgr91wZhZSVqc91e0SFh3pistktTvuNLY1wk0vY1nOVdyzZ4REvp4D1ACT1oihbimySYyHVwQH4Kec8EVl10yXmsCsAGCFLiPyUlf1La5SimpUQ9DByDI9m4GLvIhsqdomsywC269RLCAIXYA6oHMU85LImztRJQVd0A6BQ4f0/bPIWU6w0bTIa7fxEjYSB/GCUYFsKLnPk8RJRBPS4cSVSiJfeb6mYA54EjDid1CsPCWr5ly3Gor0btvEXOzKgGtMytEY6+rrN8/eaNkWxB+GOjrYt8fyLCoFejR87d7Le27UbYkcyJaTkPTHJ0CRCaLMknuisqWy+GzY+7mdL6IZHjfovTXXMPaE9A0ZRBmUIWWlSYe+8pPTLuUJiQDIGatGRRHAVgwlPivIohpTOIOFpoVripG7Y6bEF85VOeAlBFeCFj1N5tRXAnAAL231qIiAIdAgUVZzypgnSJ64onfYMBmvqTkh4ExkVgCOADK0qdDYsoJUKjc3kkgO++WuUddo+HHFcXbHhPXJZrTbQHsgpgPmpOy/b1knUZq3a3OHhUcM2ULGdcFX/CKAoDiATwSy+qVopAVSDdqZ1Auk8G05hWBd2tqp6zZjCghEyJ3kOPIbd0Cmaoui2S4QXinmpndTaNifVhvZQKbntV6AEaw6tTBzdG8jL1Qx68Y/ioUNF/9LEeZEoHw0QtesYnBbdH9DD2UI1r3Z18Fve7LU2BBB2ejEW01ipvXaHtHVKEiffAyyWz5flC2SK5ej2+AE01DFdF8MMIH8/OopDsRLJ9jsHgwhu9P2oFMfFmQgh5m4Y4CiaCUTn/q6KlCLIOOw0S+Qd/H4Mq6kZguhpU0nGpvyQDNDbhgDNMvu49a5YHbZC7ThJYtIEgFheJ4tI47cZoptGjrPOQ282K2uGkMwpsNblarcZdGVPmU59l7gC+um81P7a8y9ANnVdBWxnf+/FJ78Iab8sT9L/xZFtz4YiSGDWb9Fs8VvBHNkWRwfAwArYWjRNu7R850dSM28RnA4lO2wPw99QcTkA4CzCyKmm1Rh3mEoyV0XDt3qa7S74yWcvulLDYz4k8vwb5jNrYXeQOmTdlFE7Hv3LQZydHlaOIfP87ZHjmt28ZyupxHZHo04Mp7x9KvTrNrX56+TDUcdXOSEGPjE+pmEIHwKIfmwItjpcXp0I3LSbA6LZO40i/SGVRmG8HB/RmVesuSAqc9wuqEbcSmvvMvkZT9Gn5W/odEUE21LnxyoSJ3Kw8W5uWwoNNhFlsxXyhltMwIZWgr52izsaHZn8+DHnkaap+Q8rk19BEfTIHd4RhGjV6lx/Lzvd1hSZ7jolDq2gxe/qlxtAmW58vDUsJ57Zu4MKeVFhntevekUKIgGqH1F2sZhtodcMHCNolon3gySX4jIm7ss6iuJjKiR2FCKYC1ytsALuOPRwilOFj3fdVQuhaPILrnfpexuJwczLTrjk4MJGhxNEaTQ0qxxHZ6K/6DBl9O4uhf2EVd0pZrTlR94SCFAy44fiU0PRKGUUPBOVLo9wS2HstFIIHwZFOt9nL5VHEdCsWrkKTCrJXUOiXdzo8FDFVzxd7xd7YE7lGrULVfKmR9s5bEbohra4Q/91EVziZGQUPJPbvQIKTBO3SyLerRoEDFJeIZSOq3Tjr+/U6aQEy7YaLt/4l3frVus4ylb+8E498qNDvdDY3f3pnUtWhstgvniXPjt9XLBA0AYYs/tlK07G7O/fseiF6gllPZGdDn/4hzrMckeXA9e4sJrmba9xyQ6d1/gAu3TF+dCpK04QgvXBAGCdnSu+UAtRJW8OaCHRxPUJjwF8Mc3FHrOGy/MFiHi9pv2RCh1kS0RGmiRhcajR0T3/uesgxdGLwMA8OeInkhGnbej5j+CAFlwO2o1ypcdYrwR3fZGXgsr4xJuaJ9cYm0dUSd3UnX8IZQx1FlRRGO2eAzA/3LCeZ6xKGMGcncO/4a/zRi3RWYZJ8dHehwy2rxGmMifn4EeRBcWJUWhUHiF3I/W22WuvypMyhL9WWhEAdVD678W28e95nJ1nLExgKyzKsseg8CdiUHhllyv1KpV0ejNstOOAJHySQ1mWrH655MERlHoapVBvUyPVnMyzD9L+CwTtwXqcSGXXXIIrycmJCE/6DgAhEhkhwSB+Dij831O6+He8+PBIRU0gK/QmlDYBfYT4Y/anepLGVSXCv+Xl4Zd5Jm52KQ5NGsRNEKqqrN9nUf67UojvIAxVyiGaCjjcQVMxpP57NU131P9dufwUzYPOC6fyHQCjUNVa+ASan9/x4rs8FOMbFv8zUv6CDMbvlbP5S8Xfg/wDgzLP/2zsyg4OTsfEnv9YiaGkHKdLoA0CgPl+67mjQJaAXynvqvVArYHgsdQlSEdU5vVXW8NilOwvJujyRIC9uSgTs2xIKz+mjMoP5hIyYqMVlYmvLxNHS782jf7mZTxUm2YrDLBoynrC0sHaNFtloAuLwMPdRaMyVKVnxqoHqvS0ymCRnbHhGyqyUyqOLnrra78Ly9D5rO0C3JzyRFYixTI1CMSxto2INTp+giE+0v7oQT5Su96yX0DXxUgdLaB7bNXHHfECoCVTXoAJ0ak8W+kmXUHx7AiQqZk4VZ0UGDpEH4DF6Q6lRqwuOufa7qlAFVdH6YGNd4j3jf8Y/pDH/n2zqyIvIFune7o/mDpUwoN4Vsh9h+vJMAwsuMtftYeiHTj0UIZ4Uaw9Wo8q1vOfmNcX5SUTHDAgqVJGnzwUb7DkeZxYFq2ub5cuIiQs/LiapQLWaxf04A525owmYUAuSqrWIsTH7S9xBHnbqHwTJ02NXw/hIvRIoKF6b0yB+vhyHpdVzZOtClKTt7T1Rp9aTu7/3id/aok9f7STeLyTWHdybh7FZANeA3oGvHvyCoMr6HX7kCDfUr/CrE4VaQBJqW6z5Ennof6TA2CXCjEVize+eQL3yQ/rgiwkiMh0JrOPnEi9AO5WNht5Wtdx6nNqL3HRuIP4wnn0KDSxRQoFQ+Cao49XJlTWW1wU3tKedbC5BcYyV0Ia6RzzrHNMJzhjK3v+lqNUVtFEMB6luXhkFL5SbmspUrBc4WUmmAkBWxp5w9BjhM0LgXd03qwZlbBSQCQPF4grRnMpALHxqtUSgGny0GiCetgEguKYE4kR9LAOECfgjqHWhsOQOBrrd+86i3EB1imPyOG0ZWoIyAXXQM5MHMeykublUuYX3DMG5YMZZtYppBpMzFozSbEzMv94Jc5BijYCP1xsIDbT+FiENzv4ztbPew5wZxXT0f7UFbuGl/L5z2E5BQwvXYOrSadx26lqcAucGvYVyHNeV2waQx5xKFapKeXhHhgbKoh6h1r/XmBsmMqncV8CBZ0sDNYH5Juq5DeOWi9aXuLnpUTKxCwQihUeXMmPrimgaZNG7YZqg8glVG/ArSt8U3kewjisFFWdiV/JvCh5ljtLLU+HhZ7/eOxIdVPYDBW2C1XXO9XJOhZ9q9OOWUN1gXUMuewynrdp52sdiYLa+WKo3Fmlo7d1skManv+rhX30yBdwDHr+J0sf2cH1/vWCKu3Bi0Z5W+IMcnziscKm1X8Oq0AWMU4Snv/IKODGb0w235iK6SQc9FasQm91S5tWo8W6Z+sjMoDn3xmGMmfVtL1eklOmdZXTJo2Mcqkr3ilHUuN6P2haCXJKQNqWym6ER0btt4cAz+Ek7dk78OU0tqmgS49cVat+av5sMdaVFDKM9JClZ9kM2X6z4JCfqJrJMaiSNdM85EkMjAI6WqmA3cEdkk1NfIIhhSYpcNNUAHg1wvABp+XuUCi0ebE9yaOuoIl0E0WtMuXlnQV69wflEPstY55V8tnbcXreGlV/Pii1grFIjhRCAsUwnEC4wxI+EYm8O6aCa68bTQBR6ivk6IJP3I1KUAIJFgRNIx4nvlOlyAuI4gu1QUQSYDeEfZNqCV+QAo0O7zhVMXKIo/G+U26Tod526qjq8paIswft32RB3OxqkDs9yeHz3OwKqYLRwlAwceJYb8bWg0LzPZk/8etFG00xHkIG1gfgAhLHxVUsjkavcXnC3oAZAaJkkiVXy0RPlGo/KDdUhiMiEVQ5/b/PJkkjADACEMD/n5iCF0rwoivYV4L9vuC5EnTOsaMEO0qwpr5JVeuon84VZdfCVDBHwqxPR5EaTkeknt+DYnDBICjYhnUXR0Epouud9j12fEwcJpcaCWgfy4vG7z1m/dxl8pqFcQD2P0+uF2WdCQOkpXlpv2vLV8lPoCpTJ8opCVAB5esFCSEP/fMqxgCrk4GLII4LnoXf8aDM5Q+ai+/3Kg5h6H1veCUODk7Nn57/YEhP/fknqtwbQVmw+uhJv4JASQzAlVturfbvD8CRw8vpZ+PEEadjYs9/OH407cry7NG4WgEhHKh5USAPsKVebfEeVCQC/lwf4Dz79h/EXzhtZUtSSizEhiLKiblITkbr53V/Q6gLGl/h1dKdaB5i48frZQ6G/VMekSvd/rUUuoUbk4Jy40OBqXqePwrVMd7TKTZ7/p9/cmSLQ3Hynz95p2ATaKTa//gv6V3B2366TOdhlXO94JexrHcZ8t38j8XYcLk+l4W36OF1aHiL796xAzNTsf37/3mn3h4v5Qi2XvDAe1VUrK4n9X//z3RpkJDw8PWyw8fuatnh00M0cUC0jA7+MWiSOi3eFRiFYE3g39F5caQHxcItWZ0pbKFlx53d0/9U4+5/yKXRuHtilZpR1KIL30Ktnr/hAoCBLLu1Tr0aDzHKeMlqjsNr1m/yin2o2pCZWUPAKKv8rgUBU2osk6ZBw6yYpE8A0UfcXk5RvxU2deu9Vlhr4/D33faHVmS2lVoAVjiXdoS3jWAbOewUJj/9uOsW0yMqwQ/4eihaJytR7M0BECqdsvoT2DiD0T8BvzzUcBNo5EdDhycJn3NWz0IikaH2Xy2hjRmWCRRNxApMFZwbaybQzjwORY474ttu/B24dvh5Z0Csa7wfmXILAodQM6dAOhBzudJh+0JHG10S4Y2rt4tMDL3mTRvRx/x1lXY/FIzGywpXjA0RAKlgF/4Ytk+TMATQL304H0MTAQA9/7M+5M88h0BLwsrKhexjiD1/rS+GlX5vEEfI0R9KNNaR6xjwHzlOBM2b/WZ4TuA6/NgQWeMLQheHApKRj3IITjDatH49pA8+qbxM27lhTMfzP1qin7b9X2jjS2/9ce/LJ8mCPP523IDihoG7ZLG/XOsJ8uiqBdKEtW9n0kmVHwXn0gkkBB0F0gm/VIkkcQogqL+ecpYUkPxo89g9gHaaMUqhEyUkRf1Fo/VwFNWJsVTysAjSewvU4pSvtCrgfqW8ROM4VS6H7wagE8C1BXbCpqGCyEwKpoeXVQc7Ch6DBSplcPQBDEydiActdBS6z4o9KujSl6sYTmy6PuyXQEpWWsm3eyxOw6Dae3nTQILqAVK9cCFLtedjii1HpQfqx77hOgpAKu71Uaeq6BPcJYaMmGjXncBUOy+3eu2yntBVEDRWv2+O9L0C4y9xWPPEM1VUQIzGDiFbNYpXMAORFjPiQN40WjpjZMUQYWEy6G9rIK2Gq6OJY7ZH3u0rwXuFHBsAA8lr7EaVZgwrfexUQv83Fc9TI3G/8Grmgz5PAvI4GyNHoYupDyrOpsDEOInf1Fitj9CjmJSLmB4Exgeum4vYCFFuDn/5rlyGbtIA8nb/otX8uGVIEt1jMROlQ6F0N8mnLBUJFsBVAMrLU2ZNwh+52aBPXc1IMObS1uttUclny/NPwhL8AeZXPfQf9GHKTrtNnn+zr9VYE3LPCUB2OB+CJjucI2LKwDFNvyNclLlE++TRoAa+cQBOAUf6CAkmQPKlIm2I+pC38v4CdZ4t0oHqXuseHToBkEkM38GMhzyFpCl8FgbiGvB2/tJCW6MWDCqm8XFH9WVP9WWjaiDDDdBuEubPrQbErSnex/wKMtfWDDQ3KLCFGylzjeujQN6MH57vgt+nwJKah+1jNY48qijSxzpT5FStt70raQlOFQaQyiEDi0mZ8eoQtQETb6hmGPZat10AcxoBKSvutmKL1acZcvK5nSPZELfrR9ETdKhAiU9UpMUtR3trol93SOMsipPkjkOiQZbgka855GF54joMkfQUpuPVvrzTE06nQoT37GakrWqBBjDZx0l/OhUaaK+LzAePg+m5/65bB0KTgj6pG26NiZjGekgUpQCwDkjgVHyP50mQQbCqYTJtsPxUHxaUXvVCgRshn8Jr9cOClQN7ChdgB/jdQ0sRCGyzHDaFOw0OHf5nQfzhF2/2peove0ovHUoW9GCPDfaUrt5/OqqlZlkqtIyyZQhmSRmm+WW6RnJgQGp5voRyCzfJeOV1D9gbQB3sgSbuvbWSeqL9U3YuEIbNJM9E79HvvXCcc4GWOqk1BotZvNcHYLQuPhNpXpV5xmb2wLIecLtH6mMmZrAdYRG3Li8VSVKnjpuwoCRxLVkAEJnyOBv6RizMSV3Sdtpv9PxXLk1r+qcIvLNxHW04NP3MxPMGZLHplHZJsE7YxXZYfD3y3SZRuuuaLB4MKQE3S6NlzRSzEzZ3gGAWpXi0jFouq+2unmv8W+Cbszo7qXlGNNsLXuesTJkB/GbVIVsonRpClEywoRnmk6UPadE98WBrajJASN2zzeNltOkxP1lWNZfVUhcRSmVuPbO0RZry1gZxvKLXpjpRyWm0vRSy0yFZDSoO9t2t1lszIFN7E86zAUXrJlpS151l1IF2uHlhXy5zhCqtMrA0oVxIey0q8fEyncwATC47nOVl9sipv9NbD58v0OsMvv2dx64Ddo1C/fbDue9UteeRTVtHY9xAdthtU0QmPOHOOECEDXHGK0im1klapXmGDprIuiVqgeo2rHa6LetqEbGlzsDNG5Uck2G0iGB0jR+ef8US0X7ebJkiM0uuB/wgu/u4fMct7uLrNgLP/8ISuEjdnUzthkY7fob7MCBYYSr6bOEBRDsPlrSUSLGBCfbQKMJXb3n0lFez5uDX73Yw1BZPeSV2Fh6O1ehGF3sDRww/2OEH2nn9reDZ4AF0KeSsYpSf7PmfuNTdQ8wWPnHI3DfiaZ73ji7sIst0a1AG/o80zhYo8GPPqeBo3HYqKgI7JomJ57alRJhzRnrwBRKD3wuiRG0lJ2FIUxytBy2tIKefte2ImgyWpuPDAG0DHdutToHAAkrrPunogX9nEP7ZFN5wyDrvxSGz38uQAj/+oqOAYHCwFHbnk0ENz//UpTF+fHPsE4fUfUzjq+noGnf7sqcw/IgNWRfQe/DSm6u+awt6mr1rtVGt4/BY75lahcM5mVztX/85pPJfg7sNg7UohXJUaXdOK28A4Xt330MeVxoN+vYsl5WGrqblenNY4+OOiErRm2fcaUf/p1PfPN1Go4MRCTqbcn2bgv65jGbPVzbATNdhZWz6hm90Gg/nihJEPQXtPm161Q2eryY77QuzYZA1qOHDMSWeYBypEnqX21VTmIyTHPBIvCEdhDgRreK6rUi+vLRIOu2YEg/tnZOHooIM80REFRkvYCGqiczERydPa1zNHDJM7AfZ3SFZg7x+s6+hwNnjauYGV2/cp5dJHCGCB6TUqnFPHJUNeOeMF8KBw17yoxtmK2Ge8COo/eSRsGRkxjbHbfdlFIpTACGYdXC9r0SY9YV6Ez3Xs7qftpisC42uY2uESX6zI9VMSWh5dIUWGuyDrtD59Fc7WhQl6rZSTFDdLBY3EB63BvVTQ8AGaVdlQ3Su1a4GVhptdFshTQHYPO53BM232bQ0U7ihg4/04OAU//f8f3cruGZn0FlqdtaKd3p9S6GoCPAG+hfXadjsKTRkUr4pooqRzv3r0j3rLB0weywA2HApwAi94RKo6q+rWkZOcIwZU5MOYCD28ByhEcqbtghjG935yBLCpNSB2Ud0AXUkRHLQJ0PLXEczmIugB8gPjZ7/AhNj3Pn/QyLPv3Y4Z5BHeXBwqv7y/LXGosBZR9MRfahobpiMq3qNsv4IkLLK9dT6AVbXv/ZXuuwAoH7VbgRauAdWk6IQUF+rAkKWnn/P0sryDI+m2neskvd8J2cAaEJ2h5NvgEsKR3v+rQEx5Cl6vk1mQEXolZG7fEnJq5wyxf+mfqub6UNxtvIFn5yteJEerWIU9Dc1NwFFzKHIgP7y/IdO2oIKGGRNqoLnTjVERymSOKCESPMAd78pgjEZik9HWRPy0urzo1FlyPswte86teOo5VB47NTgYRj3bkczWCBrBC+nUu22ga5C32qEeY4NP8Op9dvzL5kcDVNRbfc5GzQLQ0vesGooYQkvIvOuqdZJTMDOPIVKJ3lNNVNnUQz21FnYJiXFjH8QA1k3L87Gaixfit/sHct2/lG/GzvoMlRkqcRlZMvYiN/sMLScJzA8MnDuT/K63L2iM4AaHPL7BoQE0NvDks8YoTMhdM/jx6+funUyqsbqJH4sUEYIGzxiWeWm54fjypSb8nCgTy7f4gJs5QUX0CjrC/gQX1RKlvll/NHW/8lLGJEADyzBU1yhcmKA7+aE+PcttYBxYk8xbfuCKaZVfD3ID/JmhB/kjec/dPCDOOhBejQibxw0Im88f6dpa8zhrrIlMIlHYGQnAlfPziG2xPNvT9Vk3oEkURPGzUZM2Dm6K16WyO2BpCUHB+qPO92GDiTNiDxZII8XyAO3XEsJ2Wu9Lwdkndc3eu1tVG+1J4MsqH5P9Hw2eu0Khn+tJ4BFVfXT0lshn3nRI4DZeUkNmFlHFDE7Q/wtp26B54+yw8TpbpAnjT20Yuoip3depjfMRvDaGlyO9wc4YAD+Bdhf4CPbH9DRJ0Vv8AxjUdpF6Pn+wEFEIzQXwb7eiT0Y0FTgO6GI4kxIRUgTiyO1Z7zWMNQorhlI8mna0DeZRwBucgySjUYyFaD8po6Dw1ZAeXroGwZaT1hqVroCWIToKioyuEH1qtWA/10zCXAAiq0Q4SWzLecxMdI0FwhbB4hSyQvULmj1u0i0NpDcBAkeHyqWG9wsU49wsWS10ZXFkim88fCGboBdYDyt81o20NpXbOKbTBxdVC1lKI9iObvc/oynaR6H1wxeHIjLQaLrdaNN43/R87ral9AdT0U6V3Xsx5/gH/32/V47lreT/jf99v1e+4sB/RcD+vsD+vuD+s+1/vNuu+u+9gfua3fgvDsD/ewY/Wy07elxVOw3F9QT6COutwJVJK8P6Uv0MVeUpCVWos+iM4vcUo30FaC1hrBWDF0mG5aUeGdwbNxykCu13wKRAYUnWfN5YVHKjV4zng+JB21mpiBPJ31mJuBiMltbZqYdJ5Jd5/KAyQn2b+g+uufmXor5lECVor3di0ol2Y1TttMhFtITtUAkFL0ffurSIRcpE3NkXDvJglmZg/vJJvVRxEqt+JFLjCRmiv9HlThsD+ghAM4iJYTt00qbDiW1hXCRNNnTB4L+3XKo4SnQAz7G9BSrdJ2gLn/bJ1tSj7D1qC3Q2BhS8PsCg5dJ+zRhBndchdIcuQpbw37Bvfe/Y4kDHE0I3KF6QQ8I+WfiaQa7vhXHEVP7LMgahXUd/BhxUh/0xQ2/LJwlQ66jrUVat7oKkXIeIXP8dQc/FemcmYoKUNgIUlMeSgTPpLXmPHHyAa6dvIHcFyXOIV291ekki7TbuawT8kZfxVbl5U1ENq1mnvJTeDbksc4Ta/+4hMfyQPuOfgETEe2W3o8gW/68dnLHQJeV5mFyF80fd1UBWaJnRDZnefahSvfHJJsr6gfV1cHEc02kgMBMaNMKXPqqzbMFF9Ol3srw/05rKPD/FbuVsOS6jTwLRLImUogQHJ/ADgYIxEIsyLhhMG+FstKVa4jdQERbiopL6WCIQJFm6RQfAtv2/Ptj5RfKND8b5qz6UYrqUqhS9ZJ4UvLyZA1RexD14+Cg/fu8KrOBOp9LTVpNcQIX2qGSQifj+8FJkIhzMPPAOEiu4hzUlkjmdfXA2JaR75ic5ujz0hnucjqoBXEWB9Nvq7+Y68ZQ1HCVBhETa8Iu6Op1KMD8jfez6RCqWMY/OUQwu7XETOywIf8ZU/pmXEcHe5fQ8vzvhrQQHpJJ+HusM1PN878eV0urYmFXaVUsvCrBp4nYW9gVqS3sTWcALuiN1Dz/n5frbRmtew4lioRCjSCGD12DbaoH2/0BIZ1DZT0P6eAaDNQDpWY06xZnaGYyXUCAC0JLJ0uRCaeSjrBWZTydilLeMZXUcqqoFeGrkpu2nMJIFDLTD6AlvVXLARx4d0jYdN3wv/Wp5k6HRAYn2yCLXTWtdoeVhiSanIp4/VTEWWP8nA4LPd8zhAN8eFmdJEspUkBjTJGiOhi58PyHixTJ9X9vRE0RMd00VAxaPQo33XYLYTgBvK3mZ9P5Cz36NS2wfgItlMV+l4cN/OVqX8LD8J7dCumY3ZZ1q4EWY1jwdIcUndY85GuOVh6Ge0ux7NkevqsWkjImFjTMbJreATOubndaOwx/1ztizFnDAy1+NR3XZmFcQqIEBh9+aWqowB+NlA69miVrGfhMGRUIawa7O04NoNoj+TOHvKmOxRgNfPlq6vH8g3H1MenTBYfC90wfpvT8y2ToNtD7/vPxo1X9IPmb0IR+6Dig+XTQYMNb88bUdLEAPuzFinT2R4sVMdB5z6UHia880y/HSVCYJAZBoc3tp5BWS0EWGaLa9lgDW/wBzSyIDJzbXUVM+d+3lT4ephKkWTAvjQ/N861xreYvPaWcDsraOU3L4DujksMo3b09JKQrtkZ8l6uQh6FFHYnb9oMD5EjilbjukAHBVVW6JPBkstC6HHRoZjVvmWX1O0TGoHbKMNlKlQaf5YCpCIBBrclqNuplt5MPAcxDp0Miz78/fFQz3RMlnzb+NVjNibv5+LqDf/GIl2ld3HBI8NUE1fGmQ4Zhgr3dewOisE7TE0okuT2gwssSXFnbDnGvybhuzYuIPzx/3eCDrD8hSwl8Cz9Y7Z2dUCNatBOyFIk3sckYhDPRs2tggx7ZGgprRQEwFBobHKbuxZySYd7YkOPqxCd5qv+EmX6xukGmBti9mSxyKXbCj0YJKbva205tPBNWiGNE8kGXh5IUVHlWlNKOfXuRFrhKbxpKNGM0NYFpet3krDSoMz3/Gv4QWaCBr7K46raBX+MiLmSQ6LKzv7vz8qz++U/vRKBYiTLtcGf85Z06KrAsA2cpYKkT5U9CF5nlGdI7/vDVT3KR4k0dz3mCdN4Iadrp9dt36zWAZMkeQeb370YPikirTorMd+Qb1S/E3em//YOdjlzvu41IXuXdEfndu3Ukgdq8T4X6x3frTSVDx/Pubb7be/7jD1+yL/7p8x+AwrTT4W1kYRwkazsg8TLoflWOb0pqt+EvyIkJq+VKCz3TugnXdYlmwctDxcwBwZw11Y7+j11FxJKXa0bRNNaWzglDr9uMrdd7rVAmgXnHSK45dj+NHfFZ51F9vJAJlGQQxMZEoFF9yBnBXKAXO7t1spgaFBNEzk4ionK5ABbYy30FQnSGfu2Y3JzIQx4DIhJPTmQsMd3XbvL8X/WOUHuk7lGdZs//de9IXk5rRObuHdyXeP7u27KVev6mRT1q5VXvjVCZ0l4MTA0kM22YTB+NHKMwcVD4dKEe5gUqDTP38uHTLdexjSuq0UJW+iejuvY1+aMsrKbmFSZSIoQUGTuJRRLeMVsU4nrK42SSHxP0CH78BTNSCyDmdI6xecqATfU8/kUMqecZZLBQLKalZ5XR7obm8ptwHWKSszj1/PNIjRXMyqxOzgNqV8qKON+NLrd/UxX1L9qGPj8rkbCuIoXTHPmFWsz4Swwi61CHCxsDlpxlLMV62Qsqxw4tsfIDBl7OaPdDpiAa4R6uMBYBelqu7k+E0IJUc1ZLUVdHQdNynlHEBFIcQToVpvQsY2E8r6K9210O2K8w3BR+n2MOpSVGD+4sTltG1k9t/tWCDoLtl0qsNbhbwV0TYMp6JmQlwl8vQ/g64wBRy9OJSmIp6kkSB6j82M39mtKLtdhfA/Zv//aH3V85saiynHxhv2qKyL76/psdBV1A6fhf/eGbvW32PEh+X3311Zf8+z+z43hnnzSgmBCud/KTnSMaPscDYK0FxldYxYi39rTb5PnbX3/9l999JwAi+Otv/tqZrdXCMH8BIGUcIbihiTwRhHNTl1nrdlAQigoO7PnbHQW0tcsdoFytmnYXgQkvqB/0Rs+rX+I4rryjTo2LWgqaQJ4m53nYVVQsWW0SJkaKh9TM2B2Xh4+6aor6BpPTdeg6L+TWgB7RhyJn8IACEKDcGhCWouTZ4f0BqZnaemNAB5b6uwMyCqTDO9aPnQRbrnwUSkQAlrky3FCkepQnHKOhNgVHtWIlbUsz31BeDFg8nUG5j6rq1XdgnDDwirf1qlVAAj5M225YU2kqxtA02YtVXSSCiEFHaB8VI9Qo96Op4/nfL6KiXNhfbnf4u9EOowV9RUtdV7zMdcVvcV3xAtLNOF+umwW3Fze3d1YTv90boV2kIp/dB2Mqu2yWl/GPebY5rHVNi4Ki0qH89+oszFcqqQt9aFRjxiMSL9G6o6j0gPAwtVpACfkjGJp7TGThhbYpyafb7S+grIfPJkhqQCTFLAqaE1daJULUTOo0M/oReXSl/cXDOSwLl6gFtgNHeRnKM/T7YiWZkRZx1fq585Ilotc0QeLJwLqxp8hbKWNEpcAQKRpykDBHNRhggWTIq8azvWWVQ9HQm2zIGmIjgGiJsEJNttkVWdUTzPbVLefVu4G3clfloChcTJbyjE81URubBkCghlSIGrgXc6bnbHfd0Tybs12X+oztbjqacacQB5dJFIdBRZtJ1cW/fjH5Aq2kH77+Leg/GqNBRLRvijxsL9SbiuzBqJKeju+PaalQ48MxnWlTJTralcLkPiszqiDXBFwNbaN+yy03V8vZ2Ah3HDSGFbAMuvgNq0q2PGG9I1Q534hGLBlx+b1waOAS7T4vijz//vBRzbm/HtAhHH5Yp4dP0ep4/tMl+mlO6g0pIxuvoei8gwBpCxqdbYcOWSiG0qdOJdrsuG9QS1s6NvexzSl+71BTtlApprHE4KXrTB0lz/9omZ5G36DSVgiao6dVOu432O2nOamLYDQVVRkHA0NSCT3/wdiRo++L9qEld59AS93vqz22OYXrm9KZJEMi94hURzU977l00snAlwQS99OnY3q8f57/fKFyh5z13qID3E/cYGEdkbqfeHvs6KBR2L0D/LAkdA+a5sim/0cuLYu7lpKP3oUdF/Zxb8OO2x7JZen5+29/4NscxDNwJxVxAJzHSx408FQNyl56Wq8XaLmfFdPW8i/f6XDPf/vTUurEO5+W+I9fvvVx+H533/awEY7mziHNu23ubdmTGaPCteI6DnErkje5M33e6Cs2fMBd/uKUH4ph/mKtFYH/FW6SCI8/coqzOu3VmoK2P6jdFmOS5v1BTSjNJJ3uDbQ6upAVtJ66tdCnCEXuxs/WyHMrQ3d3nBqUqzYsB+84yZ3PU19H+1I6fNANezRY7a01NazFy0rbxzo/kxKmcS+mRbblgKNkiM65GVLXbDpnDE3ox9bJiHXYiIO0zbPdfHtQR4EwgVfHG1Qi/MkUQ191KR4OKjaBIHkkymE+aUBLpw8n4Sd8+Lyt3t/Bn+0voRju5GkWDxM8N5puBmSVnas2EI+cOg2rQ5DEtIUboIIGi77liXJTMksqn8pLsTUsJ3PeG1awR5v71lCxcbe6ialRRz8091013NW0yXafq1FC/pDBjvTXgQPZTYOtYJwwq4ZeyriijLNpQt/b3QFFzdzm+e5HDvjBSuWhUyFryjJCYg274VSDcJnnu1+7mgMqUbjHGEIqiroEYgOKwLjPQZfZuY+G4r1B8mvItsFEwPiy1LPXihIRPwDDhMqT82UNWcIYu1yBl4kgwwZkxFqZtBn7CT9SLuhLnWb4rd3HST4t7pQAQFoBJ0Sd4fSKifbq5Xn+ZiMXx0B7QWIMU3RFxgx40fL47KyUIhDwgrK8iqOYcJC8URpsw7PzYLHiVGTbo1rKa/NoVKl124x3pvw2Vy0e7erNLnvebdphz690Gbu/6bXs9Fq6R73sHfXC0dLt50Wvn/3eUfu9o/Z7R+31jtp1tHSP2uk+jmweFft2ExZi93nKj8FnHF1ztPfbsmTDyWdeimitJ3A271Lz1hD7N7iKfhcnYpBGnDgwv8SU+ngutkcowL8v45SXJ56/AgTfkMGLtYLKRXsVGnHvbjcR4KBuuqa4wRmYkIyydy5jW9KWJPsLqL/bz2sRSbj6vhaQhDfO0wfjeupD9Ma12i9xQXfqU7yhUrjFsQjqKi9NwI2rGnmq5Lqg/Kaxx6IkDCpvTEUY8x+yPPvopw2L/fOiLpePGI0yMi9gK8fmf1uSbBwCOCpioJK3exdHkJJNup/81/+yrpdi0RbHsF6Sc6j52/NfvOWxR7jr/qd3JK7GkKyqBEnEXCQrNu9tjtxLNm0tVTFvd6lpKehGSIaYrFdnh7e7SvbvJ6NiRmZKQ8/Y0RXHBcCyJfzHE8VLKj2/d1UIQwE5C2BOHrIiFoG47lLCj+khSnSsgtMT7rfd6rLiWhGOPtOtJX4yRC0LWOb1PDEJOAd1G87btvXZUroAuIY6z4fUU8AMmiZx2iED/WTwgDiLgyKdDzHi7r3NgZj7o3lKR49BTWKeP1igzQBeZAc+hd6JBh8DrFaIVBhOhfkYXix3AEEclFNVHLH/VnzCC6/NPggh86ZlHA4OAeMA47ENji6oB4ABY9zAy0W6bWPDeszTkftWhyHGVquP5/JGDto1zzTW++7QcHw6dBDNNPa9DCsDnlUg95b6WhX7janrD+om6Yv5Ut91hIR+8MBM9cEvB6B2SNl4rYP312q3zR8PKisCFESvXeLKGzKW+Vt1v78zX+rdBPlMlGJ3vtTs1Sq7h8vQVQ2N+KHn7x7qFi24ys+gY3FdudrQeQOnL5bp7DVNPXTdAYnnXzaZvmHff9Mm+m6YHHF5vGELsSZtrgJVl00acJDcNgilHYvdvXECb1iaFqjASfpU4ZYKWtXDDN1wktuDUjz4iyFa7KNZLItRcm2l4flPFvbRtn43pNts5GVxOHJSU02vEwt7a0Wfjx7AF52Ye/7jRT10JyQX1bneKpnaXy0mRh+8OK3i+U8X99KdpkaVYRDq3Jb9IXU0nKjcBKXmOX4/eFCc5lp98MZaJc8fvFqzp1YwODZMdfP2fj10gPpeBi8S5Z7vLzi+wy7v0tRkcbIQIpiNnNJW9PzdZXvsmhBLHGI+o8HhRWnRtXWbg3NLU1A5fH+kMTK3NH0s8b01uuatfD2kHeaV3MvySoxcX6OjDfbxftr2wemDoi99q8ChCmzkeZnqsml9QxuGvmb0xvX2PaCrvJhyXEpDiTzuxk/IM1xpf2K+C+KIXbcbEQOWwlQddQBMyUvgV2/pzhvnNXG+MwYLMi8fupUQ0Q+22ErtvlsNnVJa54FbR1smSuueW8u8plduFcomf1PHpdBbXpPfXR38fPhgzT/BK5EFJ/qAj4cPoJN09J8M6yNvPRhTWvezYV1xDOTuItRX5bgVGBNpsWcOEfVTDxH10x4iRmNniBgSGiIburH1mzI81yXgMEl4oM9t/kbsO+N3e/bNTqtx+u4BdH643LDEoctylczJZBXGeUcCpUoKNqYjgatzS6jgCyWbJMEL6HS33hFhf/l02j3EOE/3EDyR4xDjAu4gw0uQh64v8YjPR+Vpsbc1JocTbrsUCEydCGLgLIuV0mLvwUKl8fMhcvXRgvNppdHzaSU4371xLTjbIpW02Lu/QAXOdGtQB04yIk2LvdvDUui6Ob0oG29iMxxVlcCQDo6/BTo44JTOpqHTGfJdUXdoGyLscR7J7iGuoQ0i/OKJTEv3PCaHbh6MyNup5fECLWOqWdQhTT3rGNeQs7wGEnDguaHkl8dQbNd4ZA2eJp3z32ZN3LdV62na13kyogNQ6mgrgDkRxcePerpIbNNpQxIys00WRp+wIiNVqm8rAeZ3rzdoRIZSs5EYHMOMt52eLtDwfH9hH1rYuclJIXr9TwqBjH120aM8iiswf5uAWa8skoICsuD6kt3C/4+9t4By22gbf8UMbZiz4d3g2l4vpEmapJimzOxqbe2us6YYNpu0TZkhZWbGlFJmZqaUmZm5+f9Hkm1Jnhm5/e6937nntDrvm/U8v6FnnnlmJI1mGpsm4WJWX8jhKPDhad4sFcxoDeWM9rAyOCLrCDxUrOrXFGimkvtoP5MvuFKASitx5/ql4I65xezPxex9LnHixqYp+NiVMgRwldJM9HP2mhSvSnBQJaXGGihbiHWWwC2+de4CuoGroIsaA6ECxZXCRPxicExsMlGA6NeRNDaNR8ap5IpGKjnXFCxdMHDltsRo40ib6fJZtb2QwrvFEOPwxkYbh5erlGYjDGefkIorECAam6YGplEpVjBaKVmNE6qi2EJBnJA7JtpG3VSlFDNqKagTBMGNTWPhdCXPyX65PVSCj3ELdWNoF5UycC4q5dZujZn32gcK4xTkfBDu9UJYqpJdzZgDPqyIucccJFFJo0a59scZlRQQcnRTVg7YrQ2GNGX5iF1Ubra8ktssmDyEyC5knS8I5SsZooBKjjUtEc9nwV5HXi3VOHpr/zHwqbcLmlYDpWB+NZ4qWAdQQ1h0ftYWC2ChcJ0QevTxbNaAM0kLtF7+4zqZRfX2+bw5HkN79TKGcKJuMcSre2OjvbqXQ/duh3MhG8ARfHmd4iJ04i8tHkMPQQ5m7beELU2ZgAxBNWmgh6AaFD0EVVFsoSBDkDtmgKE6VKUUITiFLAFkhl+Ogfa2ZQLtTeyDnoBLCey48ZTZ5YJmVqHKG0f47lpWWw4FOOTkW+eAU3BoaWf5BGBrjwxIuH24R/m+Z6h3r4r+Ytx+vjqkNhxs5w3BrW92RnjDi8tz1sGRIMpIuMiKhpBZlRvmk4EVmNa2icNhAiu5cTBJ5SQOkCg0riUZUysBSwC6wSbIRtocixZbWWPkqIx7kYXuDSx0ry0Z5ZOY6ZxzrHE2Y05ECD1po1KANgEQWkk3QASeZGExLcForyBnZsB3QmbBtrpRKClod2RUq0hNKKn77ULZteBJqygTgyjQjwKTwtcZZnguqfVFgc+w0sl8FjwSiPWF7XKOQcshdusWw+zWLYfZR0VuH2KFEIKMURGtXFFCmLmnkxlE/7YluK5iE7BGsA43iHUmDdu2xiClVsZTkeIa65ociFqqmxSIAfsKTgxmQi4M1hmdASAXy42ECRwPMAoiq9gmLEVL18Mhgu68aSb8LZPMWF+SAUuBS0CrjIBKYAOOI7Kq6xPZ2duxxkNFHl3CY1uikX6R/Umh1Z410WwZqB9CBCqISBE2NpZlVknGIWT2N0hgnPe1kJnOFZfDtG0LYE7dlkCOX/cCdp6+eUEivxw6jQDhoBCQYKAOSCpWySDhMMO2wq3i+AXJguOx/CkBAcgZFgE2iFqCmj7fgIGsbMdiAKBZXALQmgIA5vBsgaUDnyTeYyQzdmmGwSSgWaACiHu0BdX9zKBZWeqbBJPU6G8cjrKK3IAjgAaxSViaGo8l0CqDeQVHYkXy6cb6RsL6vNEu+WikGGgcLYWo3SW1lIsWW2UeixZbBfd0Qmsqb0VzukguD87NzaaS8eX2vYRmh2ecbR7V8k/rV2UjXrP8yMEXMLIGcO5G0rnUpLIM7KbY32fmwR4+9glm+XhPeXv7iTCqfEhGvMe+i5rlhpYZfdX3Owkz7k7UPt2wUDfvFGImnvcXZ4Yb7wM3b+WPg8OQwtRJO0WJ4mjnMVhlD5VKV/tHsSp3vNNxsfyV9jRn0Uj1Jk1IZQMoWKOXKX+GjR4oai/0zUPyDAadbKcgQH/O47wcJEsM4eTV4Cew+rS+ZoFlFEA5mTXCKPv5g3U4XOXPiTAQq3iws0Nd+nSB/gSboBysr9RBwqtcJf2Z+wvZmTJTaUjWgZyT8WQ4h88WrJ8Nx2ANHMhBs61w/my9WDqbSqUjkFyDMCfTSVDMn+c0L2WkUsWeZKYX2lfrYp3cp6JZfBHMTMHMZMG3QaHAZD0svhFNsMIOPAwMaEQIB23ECufP1tNLwcKKNkieEyAQtuMBphW8MYd1vEYUGVi21nrK1lqbkJfJJGBNNb6WwbrRvNllxItBA06ZwpYIVD+oZn4GVmqbwRpWeRUDJKlWBOd/lZmztvupTAf+WbTKfGAqPBpsIJkMR7EGaH1F0ZdKZ2FTgkYUifVwDhjk4SAYzMNVMOyIaFEZ65l+TXLTECBMhTU24LCBthKBa7C2xlD91VgwxKPX1jfqyxPmNqAgUjE2WJ9iotCaQDKvY9ZTBgPtKlyfwYRhBlNThTBcf4Ecqm3DUI3UVBQ2c6oxAIiX96jW9UkT3gCgIGyu6AL9OXucZw46U8MhTm7jahCsqnIpI52F5ISHYPp0IOwoZTGwWVkABRvLylRwhrBRP4BCZhh0e5jrScLtPYCCarQnCdMVlkGkA1MBloEN6Dbjr75n6MwZme6SvakYJMd6UCfjJiSKdTg5I5FImdZ3y1izz+at5wF4s6+BYMp1IKxPzebMDPzWKwiDud4Khp1yAMpIxuDGWAcJm5y4Sbx6/VMdqHoR86EJEAg7lAMmyL79DMy+bSawYrC+hIdQFYP0Js8js0w2DU7UMfNFRDvWScP6VJUOsg84CRvcMmYWlWIgBxvuq5xfTc1eLJ0t5rOZWE8MObOajouA7UhVOFBRUBLWkdwk1p+VwWCN1nJwjZY5fLZGptNMdgfO22AcNNsKh1V19YvrIFXDSZiq3ST22Yl3nxz84xsUC3vO4mWxkz7rBGv8pM+HwCZ9FoIdpcH/gyOe4F21HhTmUTwo1q+lwXE2Rso+uK0lyK+haacU03E01s4dGDbLCuSczCNwzn7MYK24BUvY3T8bm2DVq4nj/koBRlu1cf6ZDEfwna1yGHpgZ4OSsCmym3SXrxEF1VfCwOflcBLqDlxkXZk3h+rNvBn2HA+qHkAGqqcZ8shvsh+M52DTxSkQrA4br+VgvrzKYWdKYD+KwJlSDQSvgAXBRvUJEA57e5Y2U6kSTGUzYVQlnznFfMmc5wqYhce7jFTBw0+E8f6SDvRARi6XzHRP9IWlAqfVNRBs9ulA+BY00p1GcG4+CHbHYkGBd+G1FHQ4Neztu+EvROtBoWOXG8U+EgK7TtT1VtAFYt+yppxTfu3UUinrY9vJUKImDJqQvXjNNp8CNCHw/a4D2CeYFZrsg2jnzZs8vSG2aJvYpou23GTqdM+bXEdrY/0J2lsyW19+g7UPHrXafyNu3CfWkEFW60DYHm79DZtTBFAwf12msAaRShkJA3F/FgzCLMcFBuksEdhBayCEYhOBik2mrT3vAhRbQ0EV61DY23qwwVDQbb2fgd3W2wx2KAX7C8JbMAiDubsKFlS9wKdyfsbJrbmWsUea6koX72+/PoKGyZTRXcrATCuAgra1Q2En4r3ZVLIzn4TNtQI52CSlymFvhKxDKe1tYoIGEwQKa38P6p7nNSEprHXaR2cGLmaAYMjS9QbNvatncQZNf+EkbO7tJrG34kuSGcN+kNUHq3VdLOztm4uFdb26WJiJL6lnplQDwRyxA2EdxxIjCXsfhWVgftFmsCMMQAIn8TUQvGIWhB1J7U1YUlCXNwUBYovfszzWB5sK4CFY8R0oMDeYCU6BQIE3Mw6H7aM9pczykpGJQVcB1EHCptdlEj4a1oPCptceFDsQ9OTTsaJvhQFsIIBxsIGgymGz7c5n+8w6XlTDOFi2VQ7blbvzWdijTiwD68o248+qw4s4+x86G8CsRAt9D6j8MfFP69A0bEjw0+7RcjoOxA7rVRjmletBYUbsQevKH24oUHWVN6OoT7m1NOxRqJ/GTjIqe1oHGHaumDGz/UFzEQgGm4tUMHwvyRUD303bDL6GYJV3AWYRQRjUGsoYzJWPQ5POP5OgBHZ4BDuJxxCrr9pQYMByuX8Yr7JebhoiXuCiJheLd8ipdAtiEArkYONalQtc01dF8VaZSsPmFlgGarkW48/K8zzS2malelRboE/x49iPSnw0bLpXNw97mFrLY2dRFh40Z6uBYHM2BwqufEvMKBSShaKRgU076uahZlfDu51ArZ48KPYW3caDbtFrKdj9S5nCu08ARWC3g0EY1POXseBKBr51KlPBSQU+g66lkBkGGXJXKgm1JzwEM2QHwg4OXUYqDtYTwJ6gBIOwOxUXiFWszQUptpaCKbZMYW97zH4jm6mZXMFue+AkbB7qJrG1tcGg2tZSsNqWKWy3syFYRw/CYN2ugmEHX7OUz9azjgfGwSaNVQ47bTbzmaTZEovWcZtYRgNLCOGgJaxw+NY3ulNm4PrVWgrWv8qUlYv3jeFEGId1NglwBEaQH3EgrB9xbe+O9yNQEFZPF4ivQrZYgHkvPAStpw1hWzLRlTIKsJvZAAo2yJcp55m7tTdc9e/peDTk+TEFCWMspMxhe0z50J2gHgPjYD2myuHtqXzWT9DzVhcYeBPhYrEjRfWgoaCRAk7CnLabRK7hcEN1lTASuMQFTsJu+90kTJXQ6lRgXHUikDkPtBHD1grs+hrcz8KG5wob6JVgIOxVgAus29wgtff6HTOeDLoj9DOwO0KbwWfVmYc9g8Ey0KwsBtuD49l0GhzMGPj9ORSEjQguENs5nKO86pjowUlY53CTsIZvRMHYSZoDBk3SIBhsklbBsCNYPNvdB/2mIICCObUyFWAICbPQY6ZgbxuCQbghVECstcdTyVyQtfsZmLXbDF6r1naGK/1B1l7jfgrvYWwGuW9FHax7i08/izfHHqPYHfy9CQSDmmMZw1tHj5E2Uyb0TjAYhFpHFcROHDtT2SysrngINnF0IKyBdCaLGRN2ZxRAwbpdmcIaP+JGDMtAK+e7Q4CnA72LGF/L+Is8yoMYlQ1vrJ06mxBCpwixHiNhpI18orEJlQzYlclrHS6hU8pKMmPwnK80SXAYQB1jDJyEzVbcJPaGtwrC7inrQWGPfz0obIybhKdhi1U8VJ11gg2H9aD4Zgra56TTSMZ7SkbglzBVDtvdDdQmFBNhVEBS8WIStmdTAAXzHGUK6xiNfNwMXC5cA8F8hwNhBx0jZ+aLJdjKlCAMNuhUMHwNu+r4zrAGgtawC9pdh7kYMHinwMHqnaWu8taBjiCeN8GhJvZRPs42ZOm0kaus2U0bOU9wda+wBU6wfSpU3oyX8nkzU6zunrwSD1g7dONTyFjY9CAMrAq2t0KzNinHw9bOatVZkY8Dh7QChVhHkSHSKjPOIUhFY3wwNwaJmEtj+TS6NOZS61iSdDITzBj9DTim1zRzY3FAItmHLWccH91IJKai5E5IZ940ehPZZRlMA1irwEu5hFE08UxXKZWyTkvBMJZVjEYh1rlPm3ikrmM+UJYMQRqbFganEkREUQCmAI1NYXQslGQSOopL+UGUrf6JAZTVAFOgUKLf39PnB3IBQGNgAk73hxc70e/p/xMCINCxx6IZq2ePw8pBl2zAEolkHz6LeEACRiIxDQnUdku0YlymEQDZloHWXtUwxiAZq2vCau5WPqzmnoJiALuQ8ByqBXT2IQXnt1ZOyExlu3c0TWeNWm+fvYsmOGmjxmHAhBWPBY9pd4RWHIJJGxfNPUoGgkDHpUKlEeGg05eaahmoBira9pKuDjcGLQfNPQIqtroZPOXq4ImXG/2jUHLQQ0eihIlkH7JMcXQ0I5GYDJPV9kYoVhsGrZ2rG6Dldi+A6r3aCSBGYFsJeM5jHcjU2DQcxlideAOfBDq0QqWNTdMgUngc62wiCFvrDGCAxxnAAEsPE6FynyKm+CDwdiyWN5YhxjoMFwDMCEzA3ePro8vd3u8famnvNNoL+mrajmUwQr9j8UZ0l9ffMl7SKau//Z2zsqrux9/+bgD4H3+HLh+2BRzQaKQMeBC/e6lKE8k+dLJxTEQjkYCZGsyLwFoTqni4hjBdyAXAu5ALsAzR7y6d88iAn9ioRmQE+Ao/AetU/jQCgAhCjs68sakZGQchqLVWo9ZbBUCeORYKsvs+kvF5Lv+MJoGb0STcM5rajgpXGMw+8DOABH4GkEDPABIBM4BEwAwggZsBJDAzgAR6BpDAzAAS8BkAtNiYoT0RMLQn8EN7oo6hPVEZ2v2J+xy/34ShA5O/An6v7dMhzmHXPJgZgZYPqRFZVlSbW9WC0DKjfxhMBixnKEyQSPZB84/DcSORGO8Pr7WUmuK5rAQusy2kRklV66jRr88yBvvlllWM84fazybtp/hWTGdal8zazRjryRaqLsYTWpkCVkLB9/q1LAi1jpSDsPbf9gPWEWhivE+UKKXTy72xR2KQporMMj9/lSqBjU2jYWQiWYhbL5J86firWwms9Bwvaf1pl3YYSu6LmDD7knHTVYRdbHn5LJtiPtndDc7DMorg68WpDYViYvbsPjNezObnVNGZM2fOmz07FrMOwoub1oEesUIquwxE7JkzrzIBK6ebM/IFsKmD9W8sX0qVzRQKDPPK7FP3wHNop9ErfsM5pttcap1qAvakGI8mjD7bBtCI9fQdIOh8ulH5xHvMst3nTSOVysZrErEQ6/wWsx+8OSiM8hGen6N9QpCzdcZUIZYslh+zeaSVzxcK1scrGcD5C+HjksXy+xHLCYBVLzmjUhJ3mNMm1nkm4CyWPnDyhn0aW1c6YsS6zUzMKCWS2VgumTPBJ+NAbWYOnNudzhXHB1DdZmYCBqmeWYNkrHNfwAQYSQClxJKFWNEZsZAgUFK2VMTn15UqFXqAoSOJhAnWjsxckswsMWbP7jNSJTNWyiTMrmTGTMSAy6gJa2xqQOPF5TmzsakRDYByAwdcTGbAjRIaNJeWkn1GyswUR3mgYgkcSlPJaqhXWPljiD/cxkf4g7M5M28Us/m5c5GicXOH+UWZbMZcWjJSNbkkM33ZXhMSXDDzxZqy9hiFWK+5fIw/3KukkX6xUYgVivlkpruxaThEljdz+camCRBJNp8w8+DIgM4lZrzY2FRTL6MAvgmHqAmchpfKGkV4jp3ZbAoeycjnjeX+drYLD4hSJrm0ZMZ6DGCmoxGQ3XLjENKqnYxHEC51NaARW2sYwK6k17RtRbr6STmgsWkSAvT+noigMIqpQrZiUEkkC1Z0cLpIY9MYBORYIKqwXkMch6CqTTAcQRi+xnFJqo0zFY34DbcBjdrN5O0zoLtWFTYBKvNWdSyUqVa0ASp3VWayB+hdZuS7XWbi/PaXpYJ5mn8UnLEr0wAXVkvqbbRkpta8RsAIO/XxMBFOUw7iUoTXPLtKmbhLD/ZPfz5lyFPKkVDELiZcZvvisVBZVT9joPKKQ/C2o+UD3eW3f/vbsYJh2rHC2FUYAxeWB5qJcDGuf1YgV2OMRRJ2t/FmA8JclbV/+hurDGEaq4zAul9Z5q1JA5RxVcSbiDXKBOi7wtilQAhz2VzMKCJS93jUBjhTNaxhcMDw9ciqANVMbsJuJkTe1fF2ugOUMkbemsrnzYK9FnalP6hqerVwX7KQLI5Fim1NTkLKzX4zXira29mV+5E9fUsli2beSM2evdLzu9osPszrjXxCdzZqGckuKWQz5RGlaBaKXi34QqpjbA1q6WAMSuodgmvE7qI1V6B8bavUBlZbGRbBKtU4DGAXbAqGcJetPKtxJjzV5vEGVNXkB71d2y91ZzXeyyzJgiNGs/bZtGbazBTNxNAKYhStIF8ruMLdKZfvYgo56zmCR781YdVOBsGt3BrQcru25U5WSCXjpi87X1C1k9XCnk5WK/Z2slo5rJMVnHdRjpJWen5XvbMPswoyCi7zdkCfENoI9hI/r1b8Ya5GqMW9jVArt4s0GQ3AOl/eLPbks8syMbMfnHRql6s2sNq4eSNZMBNe3BfU2FS+38vls+CBkH+MqQTD+oH3sZNHs2EokgbPRvKumsaMfHcJ8K4bal8UI57PVtOdDIWsQLeZwEvYlc27IDiSTBU9Jayq0wtaj23yyUI244GHwODqrZcz3a86KW9A1Un5Qa+T8kthjeMwMCdVziSTzeZqe0q5G9Q01uzZK2vCqt0Agnu6AUTu7QYQwF2v8oDoMwhQKG9IVYk1qMcV10i9A2KN2F2YcjOnzH7QyuUTcwd7g5OF2LJsPjGsJhRsXtdt5hc6gl5zOeAqncGrc4y0sampniSsak+th7RV0FwP6lZHWaVOvfxmOxEldqdRgbo8jev+Wb3f80JW/UZCRd4HMF6ZO/eylSYTZqaY7EqChlpZ/VF9duQG7MTHQiTupMsF83gf35Dlk3mHLJ/QnXYlvnU7hJhz+oTu+GXf5rg9t+L9QdV5QC3smQfUir3zgFo5bBCuccTVIsG8DwT3eB+I3Ot9IIC7WIMcLGF2GaVUMWbdvpTNCjz+T2ash26+OjdhiEKyOwPaY1kPeDY5BUPC9AM+oAVd0t1kNWHViTgEt0tYdk5xI1cAjqxyI9dYEaRS3lw8AdWpgh+09D8aIfSOZ34pzO9bjMccfCFVv1+Devx+jdTrpGrEMEdnvSyurc9klNjb1hNRmDursmV3poxML6S8ZUPoTNbektWEVTsKBPd0FIjcWzf7lr06g/H8rlqDD/N6JJ/QXW09uTQUK2TzxViPmcqZ+cnd4DlButBtvz7Mm0tnz64Jamwa3N1d6orZ7+LBXvTgvsfMD7dCrX3p7YDK0uPp3d3pVGyZ2dmdK8UKPZYslex0FlTkCnEjZVbeNU3Fwpa+yugMHFoopWP57LJCnXQhHSuAJQJ10/Fspq9Cz8TS2VSfCV5H15l4tgucFtBfJ20WvdVsDKLrUrS3TbAlyGeXxTLZfLpCN+HpXDXdEJZMF+x006VUJcY0bAwzZxrVCjbj2KUlI1NMrjBjS9vrU13OSNSXMihu2ijG+sx4JUKkngjJhCfOrDrjlPnWOvluo9gDlkXU0wblaF1GoVifmrpTpfrMpttvuLNxtLXjTswoFjOWjvJmohQ361OvL2pd6nXFqcvy4qU08Dd1aSieW15notlM3GXOWNYZScos1uMa+W7L55fhcD1w2sx3m/WVxch3u90Xnk0k3DY8xM1WbXaEO9jbnkMtEWjYRLYYKy4Nx5pBl17sDw854UM84Uvb7eBmX3BrbDGMjqKCQyA4VBMMTbsFnkgLPJEWeCIReCJhVDA0EUcnzV5dZfq6ci2Q8HR/OXyYJzy5tCXWX7CyrRVkUlaM4T5BJNbvRBlaI7HD/THClRj+TMIxRFLhGDw8hAxPW+Hre8I7u0KtA62QYg+Y14CNeWMZc5lmhWVKYEVaJllUrJ/JghUywfphr6ACz65K1oorcMwc6KR2OoMsJg4MOhcJx4rZWDISHlwTCP4dZYc6CXVl88uMfMKaUHRFwmMtIZhmmZlEpZstz8R78lnwmGQiVG4WndV2MQOwDTAob3ZbXjpjpB2PhgDslXixeLaUKY4PBocikGGwcJD5OJjAo11o1K68aU6GCZzyFkq5XDZfLMSyOWj1/Bj4DB2qTQe0Zgn5bK4wIQACdZoUwNgLZacGUAmzEM8nrafLQWhnqavLzMfAvQGuEmYfuHPNmMtwBbQhoF+o4lxZVeo7vR4QDBuF5ApnOh0AWwsTLXxGfXiyOwPu/AJLYidsh0C14MDVToTTQtpMV0Fcct0VCmo/LgpssQI1bIcBDeP8De3YDmateoYDzk9rTaQHSJdSxSQkn7FoyspmtFduFg23jxoPkfo8FATp9iEj4AiwviG1IlD4ibXBtb5hcjAEPMMkJOYsTLcEkGr4vcc4LAJqMwFL2J5jBpYBi7fdNt+IpV1eBg+6UmypBasLd1EiiA7dHROsq8gWipAGgXmcqcFY2d9MD0ar3mZaPTDU19Swbk8TywQU2A1DLKDGKY1BMtbyYrQWPR4L0kUczDJrmMNyQ9U+CjFrn0tDZ+VyNOhaWX5mlEccd6Y64ETovNk1FiqsTuvGQOUZh/AN62Wx0Qluj7yPutxM3syBLwpgFtpcD+xu9qaACNVmmxpAuhpvEgStndfV6s5LNdTI7QlaLmVkrPYbjwPs/XxqFexG7JlebRt5JoLjasW2X42DW03wlHU0lOgyjWIpbxYG10hB2WsLVjtM1KoxeP7ootyDRG0l/GNErTJrBoCZOMTsL+bLHadg2dkUHO4aALCcy25rO4LDVbp0Nm0PQ7kixK5RPaC24jWmX9sQML+GTKjqsWpN2uewalXsrlyu6OvutVZU696QxQJPjexi1Rqw2wG2Aens2fFcCSxiAV0erOqyJknFvJEsFuZ0prLxXuuu3P70yabm/+N4vvvRujNujS3+VxlX4v3bjKP/MuPo/zTjln+Zccv/PON/18Yt/9M2Dv/LGof/pzUO/csah/6HNQYPx/5NxtV4/zJj8JDt32RcjefLOARJwD1cWD5t9mzXyAcrKiSG63bNLskA8KFZETxOs14DJxONTYO6snnwyNf+0C6WN/NGpnewE2jm81lr8prLZgrmxHJo9QvAsiiWNZL2l35cV7oY68oNN9PLunOlbTK7ZPO9G2cz5kZZsEALLCEtS3bKxI0cmAIkNgHZjCmHb28uLZmF4sbW4FWJNtYnXmB/SliRVzLcysgtAPemFcnIssROcctsoViRDbNlG1mToR2sJ+VbZROllDnALbAjeoIWWnoeaabtYdrMgPfc4DNW8J0lOPq5MKpGZr+2sHaUG5QwK6/DwNs86yl6bWAo1jzQFwhGg5qw1tjimrAoNCwECatNrwUStwUStwUSNwKJG4aG1cYN1SrBejbuD7QejA/2BdpPxWGhmdSQmlDrebg/XetheC1rPQmvTRg8Bq9NIRyDBIbggemxCTNtZLrBxq+xUgZ82BsvmolYj5FJpMCyrDEuedHMp5MZ8ClxRbx+KQOWXpiJhlQ20z1v3uSmhrht2mDxqbVsz/kU1Vr7Ahbe74kAvB9rV6GAj7W94GSwDiebiRVyZryUMorJPhM8dCr2xPJG0bTcBXgzPwGCVdc22FuXDkUwW8HC07lULAMW8sYK1jpQZ7FQENbYNK2+1BJ5o6u4GZ5NZxOB2aazicamxjrSsTKsB+w0u5OZpjpAIw7WRC8OII1crDe4FoBqbJpaV1pWTepDrboEtIiD2rUJSNbZVMIqweZ1oXVA9eVpVWUGCrVKVDEucKtsFgrIintp69cW9bH1UHVma1UIWXebtbbgdmqDtF0XijdyF4g3chdom8UsPFk+baqyoD+gncq8U7M6Uy9vOhak4DJfT7uW2XqoOrO1VDu9PtbWboC2yic11WfVZdr6VSdrFTmCYNHOq7FpPDJOpbEqmjCA2eedf2PgKBe79jFwXgX48iCZzYwPhgf5kHgqmzGHO4F5M50t2g8rrKfxmeLoisQoZDNg0O8sJex1VgWzOAolBY86kELwqAOZrlUepNTaOmUMUmrVcYgjrrpnq7WGeoLtDZvAHirDIOHWQpeRjgBsoFpehVx+xFtubDB/sZcmV/pANWhOdf4CpiJT64oDPtqcN9AVXtkQwgnzT0tGOOGgwfJZa81CMZu3VmqWZzXgMBHrJqsQc+Zc1bujcbWM/b1NhRjhIaxZF5g5gXKMg4vsDW6spadRNwF2jEkb9q4c1W5RI2q05oyIWL3JTKKxaRwEsNdRl4kQhMhbx8zABY1NbRCB/U0PPFJ5fwFYWcrx7LKMhxDOpxllJAJBzEwpDc8aSBqbxiLj2GlOh8jBilUzXwQZx6xlyOWtkabVBYN79GzX1ADWmVQDtc4MQJ3cgV2CXZSCUgbfVdntXGiK9xj5efMa4tlMoTh5OsRkbNHUJpgNWiK4ci1RY9MkiMjaDcysHKGVN7tgaVuLreFpO59cw+zbiWU3HcwWjczyWBZhwLYMEc9qM0Q8S1a967BkObMb7BmXBG9G0xHgQXOgzpbPMQrFUA3rAGChrpECd5PAFxnJjJm3ndpIVIy0kWtAycrZTfEDzpnNfq7Zz1UaK7e82ANGvOJysBlQ+VlToQMZwW5dy0/aHhHs9GDdnyatHVAi/yBmyiiCKAVvNeyzc+wXcHkjUwB+067YBBS3dJmZiVind+XHo5g0eMlZyBn53olYpDuVTKfNPDIv0PqFYt5IxSLovCoW0oBD4rl0dDIKACfeL8nFeox8OptZPhqJJTPdEWRhU13psP3goDAGy0THosS9yXQy1hsJkIeRuugNx3qy+eSKbAZZSqeOsf50CplNd64YyxYKyDS6k92GFdgXmYRk7N6RMruN+PJGFFU2aLAUsS8SCyOTKx/DaFHI+lfP7PPYQrrQXTObmOADYolkV1f1ATT4VRgJzoyLJdNGtwlWN4KPwApmPmn5Fltmv+9dni0VS33lg+wam4a7ZUahclo4GCqrkmU9yUIOfHmWiVfkY1zyvmy/ZfqVo5Mbm9yZgu3dIq5MJ7hl2VzeyGTLW6VZ8/pivpQeCWOc+CPcsmR39bQ8MEy4RGamYGayfUasFIKWy/IPiHJZsmKxECvket3Vngpjuk1wDB4ovvWXgzZh0fAyo69ca3yiNgmpoBeFKMcCDGTdw666T3TJctl4r1mEVB4BmUb1eDgwuYNB7iK6y5FLWqZTkY1yy4y80Wu6kh7tESYSKdM6lNWRjndJM+C2LA9uEcIxVy3HwZBsOpOEVrE6Ntgb+0EbwT06QDtPOtuZTJkZs9gXhXae6qgAVYIzIvRBtZdOprOV6sXS6REomT/LdNZXJbcjSKWMPgNqUNYOkC3Qolgjjis/T7SutFs0yScyXNZhbaO4zOjzNraf8iYPxhpX8iN9ot5wFKpZcD+Rz7giunPsKWWWlwy31G1e3XkjA7aELeRMM95TQSbUIi3WbUA2A1V0dyrdAm9Ye0zqg5bblpWwQnint4UGtMJmv5HNuM6W98YEZ5W7+9pYn8w6OT1mwOXOgOiO3wCXh6HmWjmmug9a8ng2A15qurrfCI/UdWZsY9OgqqjabXYAN0bOvY/9CqXTKCTB91LdZv8cIJxuBZffo9gDtGuLEPBaZ041EcANjBuZuJkC91/JrmTcAHOHAU6YEbeeW8WL/QXVeom7LFnsAT8HW7+KPWYm1gUmlD2xolHoHW6FOnFtIVj6Ei/2j3Qkzlk1HpkBnos0ZFLZnrSRycyebU2xjc4kmJeEwrFmMPgUjWSqvBHInCpq17MAvkayamr3FCPlQ6ZbOVjfr9p7+Divl+yvYudU3msV/gmc+idw8p/A8TrgauPXAzvp9hgAnhgA92TzxXmNeAi8AbRfA47Hg8lMMShDa0uFeZPwUCJb6kyZ8ybgKesJ21SjVMxW9oyx7ioz9g6u4Nmr9afpbOLc7EbdfyfMItjwpVSwN1cAH8gZ+V4zHw2IYBQKyULRsDcHqMSaiIpl92v7lzfpjJFavsK+pS04yy3i1bm9k26hsWmDOmJVthyx94mrxG37J3ELJpjlFLP5xqbZ/yQeeFxczTJUX9RCNcYMTAz3T/vGf84/oWPOEpOM8zh2w38T2fJWGev5fj3xXbg1bUylTKfojU0RWPzKk3CwPYA/rLGpIyCOvbWSGSv2JDO94Hm6mQH7FiYam9rrjFl9FF+IZ8HGA1CTw0YEw4+ZiZuNTbNgcZ33Ea4KOiGNTdOxvC9grJHLeXbo8vxubBoUc62SKabsG9yhnkBrJbgVPgoSbo1YYEt1WCSzP1kcAQmP541Cj5kYHqtZopM3C8Vs3hxaK7E3ZXeH50vARmNW10+W0/akGe8xwYIzI5nqzPYPiMWWGYW086zGWjC8vhNkj8TFbL6gxmKFYqJ8bIBS/gVmMJUfIJsKF09lC+bQWCznVK1gproqY+6wmLceiWypaKU1PhaL9/cbncm+EOjkTnNYy1kzpZzl06a4kYSZMzMJe4skHxxxc7FYXzoZi6eMQsH5fiTTlQVvWq3jZjtNsGwkUSj+gzhGZ7YPHCRSnFdHHLBlciljpDuT3aVsqRDLlTpTybi1cDjsjV6oo5T1R6kUcm5wFEwZp3pj57JWO7ojg+0y4mBb/ZletKuUSRjAtxspKD7LiwdWvU6+Uu/ZATym0o0BUSt1GGWBse5UttNIOTurJsC7t46W9haksK2jLYQWRtvb0cJQFCNsbkUn29ra1owWRts60MKW9ja0MNyBE0aiGGG4FSmMtnfghOEwWtgWRSs+2hpFKyHaGsEIm5vRwpbWVrQSWlpb0FWJtLWgY0aiGA2FO1pbRiKFmJqEw81oBYXaWltHI4Wt7W0dGGkIo/lQNNSMjhrpCGESjrS1RjDS1rYQRhptw1Qo3IZRVCjcgkk4HI6GMdJQqAUnbW7HSnFxmzvacNJ2bFysMprbcDVqbsWVubkVmy9WV80t2Bq1YAwn3BzBphzG1rcZEzfU0YGpUagDp6tQB05XoQ6cOYc6ohirC3WEsaUKYUuFs7pQB87qQu0duFK1t2NaMNTejqtvO677htqjGMcQasfZVai9BVff9gjGNkLtOLsKtYcxNhlqD0WxUlx92zpwZW5rx5W5rR2bchuujdpa8VKcNtqiOG20tWDL3IJNOYzVRhgbN4SN24wrVSu277e24+rbivOxoVas32jBxo3gfHuoGWftzR04a29uw9lzcxSn5+aWDvQcD0gxUSMRTIWaQy2hMQjpzA4wwW4bixR3xKJtraERaDk6anss2hbCRG1Hi1rRohZ0hhEwZ+1AR42gReHhSBEyUju6Au2tyFK2R2Md0XAUHTXagBRFgGWH0cppR9ewPYwWhVDT35ntzVGMDK00tGba0Ppsa0OLokh9tkViHdFQB1JpbREwoY6gldaGVlob2nrbmpGVR/emVjDbbQ2h5R2gLmg1tKJ7W2t7LBwOo6vS2o6O2gZyRVtsaxu4OcUkjSkwWu2t6C7Q2oIWYYqBtnCMA2tFtyNaI1HgyyPNeHkzRm61M7q8UbQ5R9uBObe2YoFwWxhd42g7Om6blTha/VG0bUdbY+GONkxUTJGjVrYYfaC7f7QFZBtBp91ipd2MBcJtUbRdRVvQcSNWXIyuMQULWzf6aE8ZDaPjhqy4GI2GQMFa0B0TV2Z0j0A3Qwuw6Ga0dbR0xMLhENryWjqsAqNboQXdJVosi29B16gF7ftagO9rRiuypc16toEetFra0HFbrbhtyBG0BeMeWzBlilrpoucJFhBuR7d+Cyau1R0imIZAT8BawFDcjHYBuOYNo1MNgVQxUdHjaUtzrC3agfbDLc2xaGtrBCcPd7ShfUdLs6VoTCui845Y9wPoHhWx5vzoMShi9Ti0z4x0IO0u0oae1UUwc54I2qIw86sIeqCPoG0lgm6VSDjWGmlGO84IRimYyqHdHrooYXD71IHu4eEO9Nw63NGMLEwY3XjhdpysHSPDFBNzvxJuA1XEylvDHZgytUUwsvA4tCwUC4Wizc2Y2BjltmGUix6mwq3gzQZ6wA+3gsfkzZh8WzvQNWptB/dvOHNpRVt1GNMEUdBE6D4djmKaIIpRFNo7hVvAyyP0MBJuAe6tBd31w+hhJBwB1UG+k5kZjmCqGsFUB9OPQyBLrDzajityCLyAwjReCKmpUIc1hqA9YQh90xdqB8VCzzFD7Vba6IkkAJqjEXTBMVO2UJsVF+34Q+h+FrIsFj2whqLWy6pWZDuHomj7CGEmtyG06YQwM7VQBJMdZlAJYdombL1Tw+QZRjvzUBg9FGPuK0NoxxXCPOkJNaP9RwjzFCg0FCEZAMKNWK6UN2N9yXyxZKQUO8goglU9k2KbbbnNwgVbxmKFUmdskf19C/iaJeYsQMrPjOdy43bZbNud7M17FtnfhnsDGpua/MQuyVRq43w2t6VRKG7Sby+j2R58r2qR9q4/ASRBkARF0ARDsARHsARPCIRIsARLSARLyIRCqIRG6ARLrGeFrk8MIAYSLDHI+jWYYIkhxFBiGDGcGEGMJEYRowmWGEOwxFiigRhHjCcmEBOJScRkYgrRSDQRLDGVmEZMJ2YQM4lZRDMRIsJExEqJJVqIKNFKtBHtRAcx2wnbgGCJOcRcgiXmERsS84kFxEJiI2JjYhNiU2IzYnNiEbEFsZhgiS2JrYitiW2IbYntiO2JHYgdiZ2InYldiF2J3QiW2J0YRexhpbcnwRKjCJbYi1hA7E3EiH0Ig+gk4kSCMJ0c7auL6CZ6iCSxhGCJXoIlUkSayBBZIkcsJfJEgSgSJaKPYIllRD/BEsuJFcS+xH7E/sRKgiUOsFI4kDiIOJgYRRxCHEocRhxOHEEcSRxFHE0cQxxLHOfkcjyxijihkueJxEnWvycTpxCnEqcRpxNnECxxJnEWcbYVfg7BEuc67HnE+cQFxIXERcTFxEziEuJS4jLicoIlriBY4sr/q+WriKuJa4hridXEdcT1xA3EjcRNxBriZuIW4lbiNieN24k7iDuJu6y/7ybuIe4l7iPut349QDxo/fsQ8TDxiPXXo8RjBEs8TjxBPEk8ZYU8TbDEM8SzxHPE88QLToovEi8RLxOvECcRrxJrideI14k88QbxJvGWI3+beIeIEu8S7xHvEx8QHxIfOeEfE58QnxKfEZ9bv74gviS+Ir4mviG+JVjiO+J74gfiR+InQrakPxO/EL8SvxG/EyzxB/En8Rfx9//V+TqCIEmSImmSIR19khzJkwIpkhIpkwqpktXW1UidXI9cnxxADiQHkYPJIY5sKDmMHE6OIEeSo8jB5GhyDDmWbLBk48jx5ARyIjmJnGz9nkI2kk3kVHJaJdXp5AxyJjmL1IhmMkSGyUhF0kJGyVayjWwnO8jZ5AbkHHIuOc+RbkjOJ+eTC8iF5EbkxuQm5KbkZuTm5CJyC3JxJf6W5Fbk1uQ25LbkduT25A7kjuRO5M7kLuSurhrtRu5O7kHuSe5F7k3GyH1IgzSITnI1EScTpEl2kd1kD5l08fa1hFxC9pIpMk1myCyZI5eSebJAFslSDQmuPnIZ2U8uJ1eQ+5L7kfuTK8kDyAXEgeRB5MHkIeShkDiHkYeTR5BHkkeRR5PHkMeSx5HHk6vIE8gTyZPIk8lTyFPJdetO88Q7nTyDzBNnkmeRZ5PnkOeS55HnkxeQF5IXkReTl5CXkpfV5HI5eQV5JXkVeTV5DXktuZq8jryevIGMEmcTN5I3kWvImz0tfwt5K3kbeTt5B3kneRd5N3kPeS95H3k/+QD5IPkQ+TD5CPko+Rj5OPkE+ST5FFQLzxBPk8+Qz5LPkc+TL5Avki+RD5Evk1HiFfJVci35GrmYeJ0cS44l3yDfJM8m3iLfrknlHfJdcjz5Hvk++QH5IfkR+TH5Cfkp+Rn5OfkF+SX5Ffk1+Q35Lfkd+T35A/kj+RP5M/kL+Su5hvyN/B1aIve1lviDjJJ/kn+Rf5PrSIIiKYq6maAphmIpjuIpgRIpiZKpJwiFUimN0qk15HrU+hQ+1QHUQGoQNZgaQg2lhlHDqRHUSGoUNZoaQ42lGqhxVBM5nppATaQmUZOpKVQj1UStJqZS06jp1AxqJjWLaqZClEqGqUhAPizRQkWpgVQr1Ua1Ux1UnphNbUDNoeZS86gNqfnUAmohtRG1MbUJtSm1GbU5tYjaglpMbUltRW1NbUNtS21HbU/tQGnEjtRO1M7ULtSu1G7U7tQe1J7UXtTeVIzahzKoTmoNGQ8sR+2VoEyqi+qmeqgktYTqpVJUmspQWSpHLaXyVIEqUiWqj1pG9VPLqRXUvtR+1P7USuoA6kDqIOpg6hDqUOow6nDqCOpI6ijqaOoY6ljqOOp4ahV1AnUidRJ1MnUKdSp1GnU6dQZ1BnUmdRZ1NnUOdS51HnU+dQF14b8ob/W6iLqYuoS6lLqMupy6grqSuoq6mrqGupZ6j1xNXUddT91A3UjdRK2hbqZuoW6lbqNup+6g7qTuou6m7qHupe6j7qceoB6kHqIeph6hHqUeox6nnqCepJ6iPieepp6hnqWeo56nFGI1Aaz+BepF6iXqZeoV6lVqLbWGfI16nXrjH5X+Teot6m3qHepd6j3qfeoD6kPqI+pj6hPqU+oz6nPqC+pL6ivqa+ob6lvqO+p76gfqR+on6mfqF+pX6jfqd+oP6k/qL+pvah1F0CRN0TTN0CzN0Twt0CIt0TKt0Cqt0Tq9Hr0+PYAeSA+iB9ND6KH0MHo4PYIeSY+iR9NryDVWfxtDj6VVsoEeR4+n/yct4L8m0BPpSfRkegrdSDfRU+lp9HR6Bj2TnkU30yQRokN0mI7QLfQ8Ikq30m10O91Bz6Y3oOfQc+l59Ib0fHoBvZDeiN6Y3oTelN6M3pxeRG9BL6a3pLeit6a3obelt6O3p3egd6R3onemd6F3pXejd6f3oPek96L3pmP0PrRBd9JxOkGbdBfdTW9L9dBJegndS6foNJ2hs3SOXkrn6QJdpEt0H72M7qeX0yvo1cS+9H70/vRK+gD6QPogS08H04fQh9KH0YfTR9BH0kf9P6on1HU0fQx9LH0cfTy9ij6BPpE+iT6ZPoU+lT6NPp0+gz6TPos+mz6HPpc+jz6fvoC+kL6IzhMX05fQl9KX0ZfTV9BX0lfRV9PX0NfSq+nr6OvpG+gb6ZvoNfTN9C30rfRt9O30HfSd9F303fQ99L30ffT99AP0g/RD9CriYXo49Qj9KP0Y/Tj9BP0k/RT9NP0M/Sz9HP08/QL9Iv0S/TL9Cv0qvZZ+jX6dfoN+k36Lfpt+h36Xfo9+n/6A/pD+iP6Y/oT+lP6M/pz+gv6S/or+mv6G/pb+jv6eVqkf6KXkj/RP9M/0L/Sv9CD6N/p3+g/6T/ov+m96HT2NIhiSoRiaYRiW4RieEZh169atExmJkRmFURmN0Zn1mPWZAcxr1EBmEKOSg5khzFBmGDOcGcGMZEYxo5kxzFimgfn/op3+/3iNY8YzE5iJzCRmMjOFaWSamKnMNGY6M4OZycximpkQE2YiTAsTZVqZNqad6WBmMxswc5gPqbnMPGZDZj6zgFnIbMRszGzCbMpsxmzOLGK2YBYzWzJbMVsz2zDbMtsx2zM7MDsyOzE7M7swuzK7MbszezB7Mnsxt1B7MzFmH8ZgOpk4k2BMpovpZnqYJLOE6WVSTJrJMFkmxyxl8kyBKTIlpo9ZxvQzy5kVzJ7kvsx+zP7MSuYA5kDmIOZg5hDmUOYw5nDmCOZI5ijmaOYY5ljmOOZ4ZhVzAnMicxJzMnMKcypzGnM6cwZzJnMWczZzDnMucx5zPnMBcyFzEXMxcwlzKXMZczlzBXMlcxVzNXMNcy2zmrmOuZ65gbmRuYlZw9zM3MLcytzGfE5MoFT6duYO5k7mLmYm8SN9N3MPs4q4l7mPuZ95gHmQeYh5mHmEeZS5lXiMeZxZTTzBPMk8xTzNPMM8yzzHPM+8wDQTLzIvMS8zLzOvMK8yY+i1zFDiNeZ15g3mTeYt5m3mHeZd5j3mfeYD5kPmI+Zj5hPmU+Yz5nPmC+ZL5ivma+Yb5lvG9txryO+Ytcz3zPfMqdQPDBhVf2R+Yn5mfmZ+q/iro4lBzC+MSv7K/Mb8zvzB/Mn8xfzNrGMIlmQplmYZlmXHMGMYjuVZgRVZif3ftsz/zUtmFVZlNVZn12MPJ9dnB7AD2UHsYHYIO5Qdxg5nR7Aj2VHsVdRodgw7lm1gx7Hj2QnsRHYSO5mdwjayTexUdho7nZ3BzmRnsc1siA2zEbaFjbKtbBvbznaws9kN2DnsXHYeuyE7n13ALmQXshuxG7Mbs5uwm7KbsZuzi9gt2MXsluxW7NbsNuy27Hbs9uwO7I7sTuzO7C7sruxu7O7sHuye7F7s3myM3Yc12E42ziZYk+1iu9keNskuYXvZFJtmM2yWzbF5YimbZwtskb2ZKrF97DK2n13OrmD3Zfdj92dXsgewB7IHsQezh7CHsoexh7NHsEeyR7FHs8ewx7LHscezq9gT2BPZk9iT2VPYU9nT2NPZ09kz2DPZs9iz2XPYc9nz2PPZC9gL2YvYi9lL2EvZy9jL2SvYK9mr2KvZa9hr2dXsdez17A3sjexN7Br2ZvYW9lb2NvZ29g72TvYu9m72HvZe9j72Ufp+9gH2QfYh9jTmYfYR9lH2MfZx9gn2SfYp9mn2GfZZ9jn2efYF9kX2JfZl9hX2VXYt+xr7OvsG+yb7Fvs2+w77Lvse+z77Afsh+xH7MfsJ+yn7Gfs5+wX7JfsV+zX7DTuY/Jb9jv2e/YH9kf2J/Zn9hf2V/Y39nf2D/ZP9i/2bXccSHMlRHM0xHMtxHM8J3I2EyEmczCmcymmczq3Hrc8N4AZyg7jB3BBuKDeMG86N4FRqJDeKG82N4cZyDdw4bjw3gZvITeImc1O4Rq6Jm8pN46ZzM7iZ3CxOIRSimQtxYS7CtXBRrpVr49q5Dm42twE3h5vLrSZWE/O4Dbn53AJuIbcRtzG3CbcptxnXTGzOLeK24BZzW3I3kltx06h96a25bbhtue247bkduB25nbiduV24XbnduN25Pbg9ub24vbkYtw9ncJ1cnEtwJtfFdXM9XJJ7n3mfWcKtc/7r5VJcmstwWS7HLeXyXIErciWuj1vG9XPLuRXcvtx+3P7cSu4S8gDrfwdwB3JfMgdx4DqY+4bRrOsQbg15KHcoV/U83zH2dSr1I/MDcxh3OHcaNZX6jfyJOZ36zvJaR3BHWtdR3NHcMdzPTPU6lVqPGUMfy63vxBzA2HHXMqdTA5njuOO5VdzN5M3kCdyJ3Encydyh9CncKdyp3Kncadzp3BncmdxZ3NncOdw53Lncedz53AXchdxF3MXcJdyl3GXc5dwV3JXcVdzV3DXctdxq7jrueu567gbuRk5gb+L+t33Qf9d/1/8b1xruZu4W7lbuNu527g7uTu4u7m7uHu5e7j7ufu4B7kHucPIh7mHuEe5R7jHuce4J7knuKe5p7hnuWe457nnuBe5F7iXuZe4V7lXuVW4t9xo3jnyde4N7k3uLe5t7h3uXe497n/uA+5ALMx9xH3OfcJ9yn3Gfc19wX3JfcV9z33Dfct9x33M/cD9yP3E/c79wv3K/cb9zf3B/cn9xf3PrOIIneYqneYZneY7neYEXeYmXeJlXeJXXeJ1fj1+fH8AP5Afxg/kh/FB+GD+cH8GP5Efxo/kx/Fh+DN/Aj+PHO/8fpuczE/iJfBs1if+ImsxP4Rv5Jn4RO5Wfxk/nF7Mz+Jn8LL6ZD/FhPsK38FG+lV9FtPHtfAc/m9+An8PP5efxG/Lz+QX8Qn4jfmN+E35TfjN+c34RvwW/mN+S34rfmt+G35bfjt+e34Hfkd+J35nfhd+V343fnd+D35Pfi9+bj/H78Abfycf5BG/yXXw338Mn+SV8L5/i03yGz/I5fimf5wt8kS/xffwyvp9fzq/g9+X34/fnV/IH8AfyB/EH8ycTh/CH8jswh/GH80fwR/IzyKP4Q4mj+WP4Y/ndiOP44/lV/An8ifxJ/Mn8Kfyp/Gn86fwZ/Jn8YdxZ/Nn8Ofy5/Hn8+fwF/IX8RfzF/CX8pfxl/OX8FfyV/FX81fw1/LX8av46/nr+Bv5G/ibeZNbwa/ib+Vv4W/nb+Nv5O/g7+bv4u/l7+Hv5+/j7+Qf4B/mH+If5R/hH+Uf5x/jH+Sf4J/mn+Kf5Z/hn+ef45/kX+Bf5l/iX+Vf4V/m1/Gv86/wb/Jv8W/zb/Nv8O/y7/Hv8+3wv8wH/If8R/zH/Cf8p/xn/Of8F/zXxJf8V/zX/Df8t/x3/Pf8D/yP/E/8z/4t1/cr/xv/O/8H/yf/F/82v4wmBFCiBFhiBFTiBF9bQgiAKkiALiqAK8ylNWMGcyerCesL6wgBhoDBIGCwMEYYKw4ThwghhpDBKGC2MEcYKDcI4YbwwQZgoTBImC1OERqFJmCpME6YLM4SZwiyhWQgJYSEitAhRoVVoE9qFDmG2sIEwR5grzBM2FOYLC4SFwkbCxsImwqbCZsLmwiJhC2GxsKWwlbC1sI2wrbCdsL2wg7CjsKOwk7CzsIuwq7CbsLuwh7CnsJewtxAT9hEMoVOICwnBFMD9d5fQLdzN9ghJYYnQK5zMpIS0kBGyQk5YKuSFglAUSkKfsEzoF5YLK4R9hf2Etcz+wkqBpcB1gHCgcJBwsHCIcKhwmHC4cIRwpHCUcJRwtHC0cIxwjHCscKxwnHCccLxwvLBKWCWcIJwgnCicKJwknCScLJwsnCKcIpwqnCacLpwhnCmcJZwtnCOcK5wnnC9cIFwoXCRcLFwiXCpcJlwuXCFcKVwlXC1cI1wrrBauE64XbhBuFG4S1gg3C7cItwq3CbcLdwh3CncJdwv3CPcK9wn3Cw8IDwoPCQ8LjwiPCo8JjwtPCE8KTwlPC88IzwrPCc8LLwgvCi8JLwuvCK8Ka4XXhNeFN4Q3hbeEt4V3hG+smdy7wnvC+8IHwofCR8LHAk1/InwqfCZ8LnwhfCl8JXwtfCN8K3wnfC/8IPwo/CT8LPwi/Cr8Jvwu/CH8Kfwl/C2sEwiRFCmRFhmRFX8jfyM5kRcFURQlUeR66V4aPP27kRC4Xhr870biE/oTupeWRUVURU3UxfXE9UWVGyAOFAeJg8Uh4lBxmDhcHCGOFEeJo8Ux4lixQRwnjhcniBPFSeJkcYrYKDaJU8Vp4nRxhjhTnCU2iyHxWzosRsQWMSq2im1iu9ghzhZ3pjYQXyFnEnPEueI8cRWxoTiBmy8uEBeKG4kbi5uIq4hVxKbiZuLm4iJxC3GxuKW4lbi1uI04hdtW3E7cXtxB3FHcSdxZ3EXcVdxN3F3cQ9xT3Et8gprJ7S3GxH3EfUSFMMROMS4mRFPsErvFHvFRMikuEXvFlJgWM2JWzIlLxbxYEFcTRbEk9onLxH5xubhC3FfcT9xfXCkeIB4oHiQeLB4iHioeJh4uHiEeKR4lHi0eIx4rvsrYF5jD/cj4Z3Bg9vcqc5wI3hscL04m5pKrxBPEE8WTxJPFU8RTxdPE08UzxB24M8WzxLPFVcQ54rnieeL54gXiheJF4sXiJeKl4mXi5eIV4pXiVeLV4jXiteJq8TrxevEG8UbxJnGNeLN4i3ireJt4u3iHeKd4lwhmu3eL94jrPP/dK94n3i8+ID4oPiQ+LD4iPio+Jj4uPiE+KT4lPi0+Iz4rPic+L74gviKs4M4gXhQf5V8SbyZfFl8WXxFfEV8VXxXXimvF18TXxNfF18U3xDfEN8U3xbfEt8V3xHfF98T3xQ/ED8WPxI/FT8RPxc/Ez8UvxC/Fr8SvxW/Eb8XvxO/FH8QfxZ/En8VfxP/tmcF/13/Xf9d/13/Xf9d/13/Xf9d/13/Xf9d/13/Xf9d/13/Xfxfu+lX8Tfxd/EP8U/xLvJf7W1wnEhIpURItMRIrceAljiRIogT+kyVFUiRV0iRdWk9aX1pfGiANlAZKg6TB0mBpiDRUGioNk4ZLw6UR0khppDRKGi2NlsZIY6UGaZw0ThovTZAmSBOlR7hJ0mTpUW6K1Cg1SVOlx7lp0nRphjRTmiU1SyEpLEWkFikqtUrTmTapXeqQZksbSHOkudJcaZ60oTRfWiAtlDaSNpbGkZtIm0qbSZtLi6QtpCPIxdKW0lbS1tI20rbSdtL20g7SjtJO0s7SLtKu0m7S7tIe0p7SXtLe0t5STNpHMqROKS4lJFPqkrqlHikpLZF6pQY2JaWljJSVctJSieDzUkG6hipKJalPWib1S8ulFdK+0n7S/tJK6QDpQOkg6WDpEOlQ6TDpcOkI6UjpKOlo6RjpWOk46XhplXSCdKJ0knSydIp0qnSaNJA/XTpDOlM6SzpbOkc6VzpXOk86X7pAukC6ULpQuki6SLpYukS6VLpMuly6QrpSukq6WrpGulZaLV0nXS/dIN0o3SStkW6WbpFulW6TbpfukO6U7pLulu6R7pXuk+6XHpAelB6SHpYekR6VHpMel56QnpSekp6WnpGelZ6TnpdekF6UdmZfkl6WXpFeldZKr0mvS1vxb0hvSm9J2/BvS9vy70jvSu9K70nvS+9LH0gfSh9KH0kfS59In0ifSp9Jn0tfSF9IX0pfSV9LX0vfSN9K30rfSd9LP0g/Sj9KP0k/S79Iv0i/Sr9JO/K/S39If0p/SX9L6yRCJmVKpmVGZmVO5mVBFmVJlmVFVmVN1uX15PXlAfJAeZA8WB4iD5WHycPlEfJIeZQ8Wh4jj5Ub5HHyeHmCPFGeJE+Wp8iNcpM8VZ4mT5dnyDPlWXKzHJLDckRukaNyq9wmt8sd8mx5A3mOPFeeJ28obyjPlxfIC+SD+IXyQnkjeWN5Y/kwfhN5U3lTeTN5c3mRvEjeQl4sbylvJW8tby1vI28rbydvL+8g7yjvJO8s7yLvIu8q7ybvLu8h7ynvKe8l7y3H5Ji8j2zInXKnHJcTsimbcpfcLffISXmJ3Cun5LSckbNyTl4q5+W8XJCLckkuyX3yMrlfXi6vkFfI+8r7yfvLOXalfIB8oHyQfLB8sHyIfKh8BH+YfLh8uHyEfKR8lHyUfLR8jHysfKx8nHy8vEpeJZ8gnyifJJ8sb06cIp8qnyafLp8hnymfJZ8tnyOfK58nny9fIF8oXyRfLF8iXypfJl8uXyFfKV8lXy1fI18rr5avk6+Xb5BvlG+S18g3y7fIt8q3ybfLd8h3ynfJd8v3yPfK98n3yw/ID8oPyQ/Lj8iPyo/Jj8tPyE/KT8lPy8/Iz8rPyc/LL8gvyi/JL8uvyK/Ka+XX5NflN+Q35bfkt+V35Hfl9+T35Q/kD+WP5I/lT+RP5c/kz+Uv5C/lr+Sv5W/kb+Xv5O/lH+Qf5Z/kn+Vf5F/l3+Tf5T/kP+W/5L/ldTKhkAql0AqjsAqn8IqgiIqkyIqiqIqm6Mp6yvrKAGWgMkgZrAxRhirDlOHKCGWkMkoZrYxRxioNyjhlvDJBmahMUiYrU5RGpUmZqkxTpiszlJnKDfwspVkJKWElorQoUaVVaVPalQ5ltrKBMkeZq8xTNlRMZr6yQFmobKRsrGyibKpspmyuLFJu57dQFitbKlspWyvbKNsq2ynbKzsoOyo7KTsruyi7Krspuyt7KHsqeyl7KzFlH8VQOpW4klBMpUvpVnqUpLJE6VVSSlrJKFklpyxV8kpBKSolpU9ZpvQry5UVyr7Kfsr+ykrlAOVA5SDlYOUQ5VDlMOVw5QjlSOUo5WjlGOVY5TjleGWVcoJyonKScrJyinKqcppyunKGcqZylnK2co5yrnKecr5ygXKhcpFysXKJcqlymXK5coVypXKVcrVyjXKNcq2yWrlOuV65QblRuUlZo9ys3KLcqtym3K7codyp3KXcrdyj3Kvcp9yvPKA8wD+oPKQ8rDyiPKo8pjyuPKE8qTylPK08ozyrPKc8r7ygvKi8pLysvKK8qqxVXlNeV95Q3lTeUt5W3lHeVd5T3lc+UD5UPlI+Vj5RPlU+Uz5XvlC+VL5Svla+Ub5VvlO+V35QflR+Un5WflF+VX5Tflf+UP5U/lL+VtYphEqqlEqrjMqqnMqrgiqqkiqriqqqmqqr66nrqwPUgeog9Rl+sDpEHaoOU4erI9SR6ih1tDpGHas2qOPU8eoEdaI6SZ2sTlanqI1qkzpVnaZOV2eoM9VZarMaUsNqRG1Ro2qr2qa2qx3qbHUDdY56KDtXnaduqM5XF6gL1Y3UjdVN1E3VzdTN1UXqFupidUt1K3VrdRt1W3U7dXt1B3VHdSd1Z3UXdVd1N3V3dQ91T3UvdW81pu6jGmqnGlcTqql2qd1qj5pUl6i9akpNqxk1q+bUpWpeLahFtaT2qcvUfnW5ukLdV91P3V9dqR6gHqgepB6sHqIeqh6mHq6u5Y9Qj1SPUo9Wj1GPVY9Tj1dXqSeoJ6onqSer7/CnqKeqp6mnq2eoZ6pnqWer56jnquep56sXqBeqF6kXq5eol6qXqZerV6hXqlepV6vXqNeqq9Xr1OvVG9Qb1ZvUNerN6i3qrept6u3q7Wovc4d6p3qXerd6j3qvep96v/qA+qD6kPqw+oj6qPqY+rj6hPqk+pT6tPqM+qz6nPoB/7z6gvqi+pL6svqK+qq6Vn1NfV19Q31TfUt9W31HfVd9T31f/UD9UP1I/Vj9RP1U/Uz9XP1C/VL9Sv1a/Ub9lvpW/U79Xv1B/UH9Uf1J/Vn9iv9F/VX9Tf1d/UP9U/1L/VtdpxIaqVEarTEaq3Eap/HWJWiCJmqSJmuK9jWvauA/XfuRX09bXxugDdQGaYO1IdpQbZg2XBuhjdSWMr/yo7TR2hhtrNagjdPGaeO1CdY1UZukTdamaFO0Rq1Jm6pN06ZrM7SZ2iytWQtpYS2itWhRrVVr09q1do0RGKFD69Bmaxtoc7S5miDM0zbUNtTmawu0hZoobKRtbF2baJtqkrCZtrm2SNtCW6xtqW2lba1to22rbadtr+2g7ajtqO1kXTtrO2u7aLtqu2m7a3toe2p7aoqgCHtpe2l7azFtH83QOrW4ltBMrUvr1nq0pLZE69VSmiqktYyW1TQhpy3V8lpBK2olrU9bpvVry7UV2r7aftr+2krtAO1A7SDtIO1g7WDtEO1Q7TDtcG2ocIR2hHakdpR2lHa0dow2QjhWO07bmj5eW6WdoJ2onaSdrJ2inaqdpp2unaGdqZ2lna0tEs7RthLO1c7Tztcu0C7ULtIu1i7RLtUu1S7TLteu0K7UrtKu1q7RrtVWa9dp12s3aDdqYCXFTdoa7WbtFu1W7Tbtdu0O7U5tJ+Eu7W7tHu1e7T7tPu1+7QHtQe0h7VniYe0R7VHtMed6XHtCe1J7Sntae0Z7VntOe057XntBe1F7SXtZe0V7VVurrdVe017X3tDe1N7S3tbe1t7R3tXe097XPtA+1D7SPtI+1j7RPtU+0z7XvtC+1L7SHiO+1r6xrm+177TvtR+0H7QftZ+0n7VftF+0X7XftN+1P7Q/tD+1v7S/tXXaOo3QSZ3SaZ3WGZ3VOZ3XBV3URV3SZV3RFV3VNV3X19PX09fXB+gD9UH6IH2wPkQfqg/Th+nD9eH63sIIfaQ+Sh+tj9HH6g36OH28PkGfqE/UJ+mT9Sl6o96kN+lT9Wn6dH2GPkOfqc/Sm/WQHtYjeoveokf1Vr1Nb9c79Nn6bH0DfY4+V5+nz9M31Ofr3cICfaG+kb6xvom+qb6pvpm+ub5I30LfQl+sb6lvpW+tb6Nvq2+nb69vr++g9wg9wo76TvpO+s76Lvqu+m76bvru+h76nvpe+t56TN9HN3RD79Tj+slMQk/opt6ld+s9elJfovfqKT2tZ/SsntOX6nm9oBf1kt6nL9P79eX6Cn1ffT99f32lfoB+pnCgfpB+sH6Ifqh+mH64DlYHH6EfqR+lH60fox+rH6cfr6/ST9BP1E/ST9ZP0U/VT9NP18/Qz9TP0s/Wz9HP1c/Tz9cv0C/UL9Iv1i/RL9Uv0y/Xr9Cv1K/Sr9av0a/VV+vXOdf1+g36jfpN+hr9Zv0W/Vb9Nv0F8QXxdv0O/U79Lv1u/R79Xv0+/X79Af1B/SH9Yf0R/VH9Mf1x/Qn9Sf0p/Wn9QuYZ/Vn9Of15/Rv2Bf1F/SX9Zf0V/VV9rf6a/rr+hv6m/pb+tv6O/q7+nv6+/oH+of6R/rH+if5/+jQLJi0LKIzCLnzwUe85l+5Yuru7u7tNVBC7sLtRUFRURDDABFvsVrCwFRXbpbvT2UUdR2e8d84zt3/BXZOsTdYl65MNycZkU7I52ZJsTbYl25Mdyc5kV7I72ZPsTfYl+5MDycHkUHI4yUNeMsgkH/lJUYCCpClEYYpQlGIkgEQuxSmRS0lK5VKaMrmUpdzflKcCFamUS2Wq5FKVarlkUZ0a1KQWtalDXepRnwY0pBGNaUJTmtGcFrSkFa1pQ1va0Z4OdKQTnelCV7rRnR70pBe96UNf+tGfAQxkEOnUYLIzc/QvjmT/1ZxPnJw45yt7MP/eWpGR00+nlmf8FR+ZnfrnhSNb2ZlHpv5ZydEZqRmpIQxlGMMZwUhGMZrRjGEs4xjPeCYwkUmUSk/mKI6mdPoYjuU4jqdMegoncCInUTY9lWmczHRO4VROo1z6dM7gTM7ibM7hXM5jBudzARdyERdzCdmZl3IZl3MFVzIio1jmVbTIczXXcC3XcT03cCNZqZnM5CY6p29mFrOYzWxu4VbmMIfbuJ07mMud3MXdzGMe9zCf+dzLAhawkIXcx/08wIMsYjEP8TCP8CiP8ThLWMoTPMlTPM0zPMtzPM8ylvECL/ISw9Mv8wqv8hqv8wZv8hZv8w7v8h7LWcH7fMCHfMS09Mes5BM+5TM+p1XqC77kK77mG1bxLd/xPav5gR9pnfqJn/mFX/mN38lmDWtpk1rHejawkU1sZgtb2cZ2drCTXexmD3vZx34OcJBDHCaPec0w03zm/9NTFrCgaQtZ2CIWtZiJqGFxS1jSVflKOSxV2jKWtZxz0+WtYEUrWdnKVrGq1cwyy+rWsIY1rWVt61jXeta3gQ1tZGOb2NRmNreFLW1la9vY1na2t4Md7WRnu9jVbna3hz3tZW/72Nd+9neAAx3kYIc41GEOd4QjHeVoxzjWcY53ghOd5GSP8miP8ViP83ineIInepJTnebJTvcUT/U0T/cMz/Qsz/Ycz/U8Z3i+F3ihF3mxl3ipl3m5V3ilV3m113it13m9N3ijM73Jm53lbG/xVud4m7d7h3O907u823ne43zvdYELvc/7fcAHXeRiH/JhH/FRH/Nxl7jUJ3zSp3zaZ3zW53zeZb7gi77ky77iq77m677hm77l277ju77nclf4vh/4oR/5sSv9xE/9zM/9wi/9yq/9xlV+63d+72p/8Ed/8md/8Vd/83ezXeNa17neDW50k5vd4la3ud0d7nSXu93jXve53wMe9JCHzRN5IyMyI1/kj1QUiIKRjkJROIpE0SgWSRBGRPEoESWjVJSOMlE2ykX5qBAVo1JUjipRNapFVlSPGlEzakXtqBN1o17UjwbRMBpF42gSTaNZNI8W0TJaRetoE22jXbSPDtExOkXn6BJdo1t0jx7RM3pF7+gTfaNf9I8BMTAGxeAYEkNjWAyPETEyRsXoGBNjY1yMjwlx+H9sYkyMSTE5/gBBOuye+cACAA==",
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
var LIBLLAMA_VERSION = "b12101-20ea0aa";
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
    /** Feature detection: `loraBlobs` means `lora_adapters` accepts GGUF blobs, `nativeStates` means `native_states` loads natlang native state spans, `natlangScore` means `createNatlangScore` is available, `slotState` means `saveSlot` / `restoreSlot` / `eraseSlot` / `applyTemplate` are available and completions accept `id_slot`, `nativeStateStore` means `putNativeState` / `getNativeState` are available, `nativeStateWrite` means `writeTextNativeState` / `captureNativeState` are available, `neuraleseInfo` means `getNeuraleseInfo` is available. */
    __publicField(this, "capabilities", {
      loraBlobs: true,
      nativeStates: true,
      natlangScore: true,
      slotState: true,
      nativeStateStore: true,
      nativeStateWrite: true,
      neuraleseInfo: true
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
      var _a, _b, _c, _d, _e, _f, _g, _h, _i, _j, _k;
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
      const statePaths = [];
      for (const [i, state] of ((_e = params.native_states) != null ? _e : []).entries()) {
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
        n_gpu_layers: (_f = params.n_gpu_layers) != null ? _f : 99999,
        n_ctx: (_g = params.n_ctx) != null ? _g : 1024,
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
        n_parallel: (_h = params.n_parallel) != null ? _h : 4,
        kv_unified: (_i = params.kv_unified) != null ? _i : true,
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
        lora_scales: (_j = params.lora_adapters) == null ? void 0 : _j.map((a) => {
          var _a2;
          return (_a2 = a.scale) != null ? _a2 : 1;
        }),
        lora_init_without_apply: params.lora_init_without_apply,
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
      this.chatTemplateKwargs = (_k = params.default_template_kwargs) != null ? _k : {};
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
