# frozen_string_literal: true

require "json"
require "monitor"

module Lattice
  module Grid
    # The collab op log server (ADR 0016): a port of packages/server/src/collab. Load it with
    # `require "lattice/grid/collab"`. The formula engine needs the `wasmtime` gem.
    module Collab
      VERSION = 1

      # The same limits as COLLAB_LIMITS in packages/server/src/collab/wire.ts.
      LIMITS = {
        maxOps: 1000,
        maxIds: 10_000,
        maxText: 32_767,
        maxShort: 256,
        maxId: 64
      }.freeze
    end
  end
end

require_relative "collab/wire"
require_relative "collab/wire_ops"
require_relative "collab/wire_model_ops"
require_relative "collab/wire_style"
require_relative "collab/refs"
require_relative "collab/refs_shrink"
require_relative "collab/wasm_book"
require_relative "collab/iron_calc"
require_relative "collab/iron_calc_ops"
require_relative "collab/iron_calc_sheets"
require_relative "collab/axis"
require_relative "collab/doc_model"
require_relative "collab/doc_model_normalize"
require_relative "collab/doc_model_apply"
require_relative "collab/doc_model_doc"
require_relative "collab/doc_model_sizes"
require_relative "collab/memory_store"
require_relative "collab/connection"
require_relative "collab/doc_server"
require_relative "collab/doc_server_messages"
require_relative "collab/channel_handler"
