# frozen_string_literal: true

module Lattice
  module Grid
    module Collab
      # `shrinkDeleted` in packages/formula/src/refs.ts.
      module Refs
        # Moves each range end that a delete removes to the nearest row or column that stays in
        # the range, as Excel does. Give the context from before the delete. A single-cell ref and
        # a range that loses all its rows stay as they are.
        def self.shrink_deleted(formula, sheet_id, ctx, deletion)
          scan(formula).map do |kind, text, ref|
            next text if kind == :text || (ref[:sheet] || sheet_id) != deletion["sheet"] || !ref[:end]

            shrink_ref(ref, ctx[deletion["sheet"]], deletion)
          end.join
        end

        def self.shrink_ref(ref, sheet, deletion)
          out = { sheet: ref[:sheet], start: ref[:start].dup, end: ref[:end].dup }
          { row: "rows", col: "cols" }.each do |key, axis_key|
            ids = deletion[axis_key]
            next if ids.nil? || ids.empty? || sheet.nil?

            shrink_axis(out, key, sheet[key == :row ? :rows : :cols], ids.to_set)
          end
          print_stored(out)
        end

        def self.shrink_axis(out, key, axis, gone)
          span = span_of(out, key, axis) or return
          move_end(out[:start], key, pick(axis[:ids], places(*span), gone), gone)
          move_end(out[:end], key, pick(axis[:ids], places(*span.reverse), gone), gone)
        end

        # The positions of the start and the end of a ref on one axis (-1 for an unknown ID).
        def self.span_of(out, key, axis)
          ends = [out[:start][key], out[:end][key]]
          ends.map { |id| axis[:index].fetch(id, -1) } unless ends.include?(nil)
        end

        # The positions from one end of a range to the other. A range can go from the bottom to
        # the top. A range to an unknown ID has no positions.
        def self.places(from, to)
          return [] if to.negative?

          from <= to ? from.upto(to) : from.downto(to)
        end

        def self.move_end(part, key, live, gone)
          part[key] = live if live && gone.include?(part[key])
        end

        def self.pick(ids, positions, gone)
          positions.each do |i|
            id = i.negative? ? nil : ids[i]
            return id if id && !gone.include?(id)
          end
          nil
        end
      end
    end
  end
end
