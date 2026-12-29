// All codecs as an addon for Node, for ingest/src/node.mjs: call(name, bytes, numbers) gives a promise of { bytes, numbers }. The work is done on
// Node's thread pool, so several calls run at the same time.
#define NAPI_VERSION 8
#include <node_api.h>

#include <cstring>
#include <memory>
#include <new>

#include "codec.h"

#define CODECS                                                                              \
  CODEC(htj2k_from_pixels) CODEC(htj2k_from_j2k) CODEC(jxl_from_jpeg) CODEC(jpeg_from_jxl) \
  CODEC(pixels_from_jpeg) CODEC(pixels_from_jpegls) CODEC(pixels_from_j2k) CODEC(pixels_from_jxl)
#define CODEC(name) bool name(Job&);
CODECS
#undef CODEC

namespace {
struct Named {
  const char* name;
  Codec* codec;
};
#define CODEC(name) {#name, name},
constexpr Named codecs[] = {CODECS};
#undef CODEC

struct Call {
  Codec* codec = nullptr;
  std::vector<uint8_t> in;  // a copy, because JavaScript goes on running meanwhile
  Job job{};
  bool done = false;
  napi_async_work work = nullptr;
  napi_deferred promise = nullptr;
};

void run(napi_env, void* data) {
  Call& call = *static_cast<Call*>(data);
  call.job.in = call.in.data();
  call.job.size = call.in.size();
  try {
    call.done = call.codec(call.job);
  } catch (const std::bad_alloc&) {
    call.job.error = "out of memory";
  } catch (const std::exception& e) {
    call.job.error = e.what();
  } catch (...) {
    call.job.error = "unknown error";
  }
}

void finish(napi_env env, napi_status, void* data) {
  std::unique_ptr<Call> call(static_cast<Call*>(data));
  Job& job = call->job;
  napi_value result, bytes, numbers, buffer;
  void* to;
  if (call->done && napi_create_arraybuffer(env, job.out.size(), &to, &buffer) == napi_ok) {
    if (!job.out.empty()) memcpy(to, job.out.data(), job.out.size());
    napi_create_typedarray(env, napi_uint8_array, job.out.size(), buffer, 0, &bytes);
    napi_create_arraybuffer(env, sizeof job.say, &to, &buffer);
    memcpy(to, job.say, sizeof job.say);
    napi_create_typedarray(env, napi_uint32_array, 8, buffer, 0, &numbers);
    napi_create_object(env, &result);
    napi_set_named_property(env, result, "bytes", bytes);
    napi_set_named_property(env, result, "numbers", numbers);
    napi_resolve_deferred(env, call->promise, result);
  } else {
    if (call->done) napi_get_and_clear_last_exception(env, &result);
    const std::string why = call->done ? "out of memory" : job.error;
    napi_value message;
    napi_create_string_utf8(env, why.data(), why.size(), &message);
    napi_create_error(env, nullptr, message, &result);
    napi_reject_deferred(env, call->promise, result);
  }
  napi_delete_async_work(env, call->work);
}

napi_value start(napi_env env, napi_callback_info info) {
  napi_value args[3], promise, label;
  size_t count = 3, length = 0, numbers = 0;
  char name[32] = {};
  void *bytes = nullptr, *ask = nullptr;
  napi_typedarray_type type, wide;
  auto call = std::make_unique<Call>();
  napi_get_cb_info(env, info, &count, args, nullptr, nullptr);
  if (count == 3 && napi_get_value_string_utf8(env, args[0], name, sizeof name, nullptr) == napi_ok)
    for (const Named& c : codecs) if (!strcmp(c.name, name)) call->codec = c.codec;
  if (!call->codec || napi_get_typedarray_info(env, args[1], &type, &length, &bytes, nullptr, nullptr) != napi_ok || type != napi_uint8_array ||
      napi_get_typedarray_info(env, args[2], &wide, &numbers, &ask, nullptr, nullptr) != napi_ok || wide != napi_uint32_array || numbers != 8) {
    napi_throw_type_error(env, nullptr, "call(name, Uint8Array, Uint32Array of 8)");
    return nullptr;
  }
  const uint8_t* from = static_cast<const uint8_t*>(bytes);
  try {
    if (length) call->in.assign(from, from + length);
  } catch (const std::bad_alloc&) {
    napi_throw_range_error(env, nullptr, "out of memory");
    return nullptr;
  }
  memcpy(call->job.ask, ask, sizeof call->job.ask);
  napi_create_promise(env, &call->promise, &promise);
  napi_create_string_utf8(env, "ingest", NAPI_AUTO_LENGTH, &label);
  napi_create_async_work(env, nullptr, label, run, finish, call.get(), &call->work);
  napi_queue_async_work(env, call.release()->work);
  return promise;
}
}  // namespace

NAPI_MODULE_INIT() {
  napi_value function;
  napi_create_function(env, "call", NAPI_AUTO_LENGTH, start, nullptr, &function);
  napi_set_named_property(env, exports, "call", function);
  return exports;
}
