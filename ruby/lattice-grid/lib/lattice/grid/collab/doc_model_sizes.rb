# frozen_string_literal: true

module Lattice
  module Grid
    module Collab
      # The column widths and row heights of `DocModel`: the `resizeCols` and `resizeRows` ops.
      class DocModel
        # The limits of a column width and a row height in px: `SIZE_LIMITS` of
        # `@ember-lattice/sheet`. Keep them in step with the TypeScript and Python servers.
        SIZE_LIMITS = { "col" => 20..2000, "row" => 16..400 }.freeze

        # Clamps and rounds a size as JS `Math.round` does. The size is in the limits, so it is
        # positive, and a half goes up as in JS.
        def self.fit_size(axis, size) = size.clamp(SIZE_LIMITS.fetch(axis)).round

        private

        def resize_axis(operation) = operation["type"] == "resizeCols" ? "col" : "row"

        def fit_resize(operation)
          s = sheet(operation["sheet"])
          sizes = s && fit_sizes(resize_axis(operation), operation["sizes"], s)
          sizes && operation.merge("sizes" => sizes)
        end

        # The sizes for live IDs only, clamped and rounded; nil when no live ID is left.
        def fit_sizes(axis, sizes, sheet)
          live = axis == "col" ? sheet.cols : sheet.rows
          out = sizes.select { |id, _| live.has?(id) }.transform_values { |v| v && DocModel.fit_size(axis, v) }
          out unless out.empty?
        end

        def apply_sizes(operation, _read)
          s = sheet(operation["sheet"])
          set_sizes(resize_axis(operation) == "col" ? s.col_sizes : s.row_sizes, operation["sizes"])
        end

        def set_sizes(old, sizes)
          sizes.each { |id, size| size.nil? ? old.delete(id) : old[id] = size }
        end

        def load_sizes(sheet, data)
          set_sizes(sheet.col_sizes, fit_sizes("col", data["colSizes"] || {}, sheet) || {})
          set_sizes(sheet.row_sizes, fit_sizes("row", data["rowSizes"] || {}, sheet) || {})
        end

        # Only when set, so a doc without sizes keeps the form of wire version 1.
        def sizes_out(sheet)
          out = {}
          out["colSizes"] = sheet.col_sizes.dup unless sheet.col_sizes.empty?
          out["rowSizes"] = sheet.row_sizes.dup unless sheet.row_sizes.empty?
          out
        end
      end
    end
  end
end
