# frozen_string_literal: true

# S6: server cold start with a precompiled module (Module#serialize / Module.deserialize).
# Run: bundle exec ruby s6/ruby_cached_load.rb
require "wasmtime"

def now
  Process.clock_gettime(Process::CLOCK_MONOTONIC)
end

# The result of the block, and its time in ms.
def timed
  start = now
  result = yield
  [result, ((now - start) * 1000).round(1)]
end

WASM = File.join(__dir__, "../../../wasm/ironcalc-wasi/target/wasm32-wasip1/release/ironcalc_wasi.wasm")

engine = Wasmtime::Engine.new
mod, compile_ms = timed { Wasmtime::Module.from_file(engine, WASM) }
bytes, serialize_ms = timed { mod.serialize }
_, deserialize_ms = timed { Wasmtime::Module.deserialize(engine, bytes) }
puts({ compileMs: compile_ms, serializeMs: serialize_ms, serializedBytes: bytes.bytesize,
       deserializeMs: deserialize_ms }.inspect)
