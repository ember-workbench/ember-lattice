# frozen_string_literal: true

# S6: run the shared fixture on the WASI shim with the wasmtime gem.
# Run: bundle exec ruby s6/ruby_run.rb
require "digest"
require "json"
require "wasmtime"

WASM = File.join(__dir__, "../../../wasm/ironcalc-wasi/target/wasm32-wasip1/release/ironcalc_wasi.wasm")

def now
  Process.clock_gettime(Process::CLOCK_MONOTONIC)
end

# The WASI shim, with Ruby strings. Each call has the handle of one workbook.
class Shim
  def initialize
    engine = Wasmtime::Engine.new
    mod = Wasmtime::Module.from_file(engine, WASM)
    linker = Wasmtime::Linker.new(engine)
    Wasmtime::WASI::P1.add_to_linker_sync(linker)
    store = Wasmtime::Store.new(engine, wasi_p1_config: Wasmtime::WasiConfig.new)
    @instance = linker.instantiate(store, mod)
    @memory = @instance.export("memory").to_memory
    @functions = {}
  end

  def open
    @handle = call("ic_new")
  end

  def add_sheet(name)
    with_string(name) { |ptr, size| check("add #{name}", "ic_add_sheet", @handle, ptr, size) }
  end

  def define_name(name, formula)
    with_string(name) do |ptr, size|
      with_string(formula) do |formula_ptr, formula_size|
        check("name #{name}", "ic_define_name", @handle, ptr, size, formula_ptr, formula_size)
      end
    end
  end

  def set(sheet, row, col, value)
    with_string(value) do |ptr, size|
      check("set #{sheet},#{row},#{col}", "ic_set", @handle, sheet + 1, row, col, ptr, size)
    end
  end

  def evaluate
    check("eval", "ic_evaluate", @handle)
  end

  def get(sheet, row, col)
    take_string(call("ic_get", @handle, sheet + 1, row, col))
  end

  def get_raw(sheet, row, col)
    take_string(call("ic_get_raw", @handle, sheet + 1, row, col))
  end

  private

  def call(name, *args)
    (@functions[name] ||= @instance.export(name).to_func).call(*args)
  end

  def check(what, name, *args)
    code = call(name, *args)
    raise "#{what}: rc=#{code} #{take_string(call('ic_last_error'))}" unless code.zero?
  end

  def with_string(string)
    bytes = string.encode("UTF-8").b
    ptr = call("ic_alloc", bytes.bytesize)
    @memory.write(ptr, bytes)
    begin
      yield ptr, bytes.bytesize
    ensure
      call("ic_free", ptr, bytes.bytesize)
    end
  end

  # The pointer is in the high 32 bits, the size in the low ones.
  def take_string(packed)
    packed &= 0xFFFF_FFFF_FFFF_FFFF
    ptr = packed >> 32
    size = packed & 0xFFFF_FFFF
    string = @memory.read(ptr, size).force_encoding("UTF-8")
    call("ic_free", ptr, size)
    string
  end
end

fixture = JSON.parse(File.read(File.join(__dir__, "fixture.json")))

started = now
shim = Shim.new
load_ms = (now - started) * 1000

shim.open
fixture["sheets"].each { |name| shim.add_sheet(name) }
fixture["names"].each { |name, formula| shim.define_name(name, formula) }
fixture["cells"].each { |cell| shim.set(*cell) }
generated = fixture["generated"]
rows = 1..generated["rows"]
rows.each { |row| shim.set(generated["sheet"], row, generated["col"], generated["formula"]) }

started = now
shim.evaluate
eval_ms = (now - started) * 1000

read = lambda do |cells|
  cells.map { |sheet, row, col, _| [sheet, row, col, shim.get(sheet, row, col), shim.get_raw(sheet, row, col)] }
end
before = read.call(fixture["expect"])
raws = rows.map { |row| shim.get_raw(generated["sheet"], row, generated["col"]) }
shim.set(*fixture["edit"])
shim.evaluate
after = read.call(fixture["expectAfterEdit"])

out = {
  host: "ruby #{RUBY_VERSION} wasmtime-rb #{Wasmtime::VERSION}",
  loadMs: load_ms.round(1),
  evalMs: eval_ms.round(1),
  generatedSha256: Digest::SHA256.hexdigest(raws.join("\n")),
  before:,
  after:
}
File.write(File.join(__dir__, "../results/s6-ruby.json"), JSON.pretty_generate(out))
puts JSON.generate(out.merge(before: before.size, after: after.size))
