# frozen_string_literal: true

require_relative "lib/lattice/grid/version"

# The IronCalc module of the collab server (ADR 0020). It is not in git: CI builds it in
# wasm/ironcalc-wasi, and the gem build copies it here. Bundler also reads this file, so only
# `gem build` checks that the file is there.
wasm = "wasm/ironcalc_wasi.wasm"
if defined?(Gem::Commands::BuildCommand) && !File.file?(File.join(__dir__, wasm))
  raise "lattice-grid: #{wasm} is missing. Run `cargo build --release --target wasm32-wasip1` in " \
        "wasm/ironcalc-wasi and copy target/wasm32-wasip1/release/ironcalc_wasi.wasm to #{wasm}."
end

Gem::Specification.new do |spec|
  spec.name = "lattice-grid"
  spec.version = Lattice::Grid::VERSION
  spec.authors = ["Joe Gaudet"]
  spec.email = ["joe@joegaudet.com"]

  spec.summary = "The Lattice grid wire protocol for Rails and ActiveRecord."
  spec.homepage = "https://ember-workbench.dev/lattice/"
  spec.license = "MIT"
  spec.required_ruby_version = ">= 3.2"

  spec.metadata["source_code_uri"] = "https://github.com/ember-workbench/ember-lattice/tree/main/ruby/lattice-grid"
  spec.metadata["bug_tracker_uri"] = "https://github.com/ember-workbench/ember-lattice/issues"
  spec.metadata["rubygems_mfa_required"] = "true"

  spec.files = Dir["lib/**/*.rb", "LICENSE", "README.md"] + [wasm]
  spec.require_paths = ["lib"]

  spec.add_dependency "activerecord", ">= 7.1"
end
