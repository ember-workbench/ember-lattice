# frozen_string_literal: true

module Lattice
  module Grid
    module Collab
      # The row and column delete of `DocModel`, and the doc forms for the engine and the clients.
      class DocModel
        # The doc for the engine.
        def sheet_doc
          doc = to_doc
          sheets = doc["sheets"].map do |s|
            s.slice("id", "name", "rows", "cols").merge("cells" => engine_cells(s["cells"]))
          end
          { "sheets" => sheets, "names" => doc["names"] }
        end

        # The doc for the clients, with the computed values. Equal styles share one ID.
        def to_doc
          styles = {}
          sheets = @sheets.map { |s| sheet_out(s, styles) }
          { "sheets" => sheets, "names" => @names.map { |name, ref| { "name" => name, "ref" => ref } },
            "styles" => styles.values.to_h }
        end

        private

        def engine_cells(cells)
          cells.filter_map { |c| c.slice("row", "col", "value", "formula") if c.key?("value") || c.key?("formula") }
        end

        def sheet_out(sheet, styles)
          cells = sheet.cells.flat_map { |row, cols| cols.map { |col, cell| cell_out(row, col, cell, styles) } }
          { "id" => sheet.id, "name" => sheet.name, "rows" => sheet.rows.live.dup, "cols" => sheet.cols.live.dup,
            "cells" => cells, "merges" => deep(sheet.merges) }.merge(extras(sheet))
        end

        def extras(sheet) = panes(sheet).merge(sizes_out(sheet))

        # Only when set, so a doc without panes keeps the form of wire version 1.
        def panes(sheet) = sheet.frozen == NO_PANES ? {} : { "frozen" => sheet.frozen.dup }

        def cell_out(row, col, cell, styles)
          out = { "row" => row, "col" => col }.merge(cell.except("style"))
          return out unless cell.key?("style")

          # The key is the JSON text of the style, as in the TypeScript server.
          id, = styles[cell["style"].to_json] ||= ["st#{styles.size + 1}", cell["style"]]
          out.merge("style" => id)
        end

        def apply_delete(operation, _read)
          s = sheet(operation["sheet"])
          key = operation["type"] == "deleteRows" ? "row" : "col"
          shrink_formulas({ "sheet" => s.id, "#{key}s" => operation["ids"] })
          remove_ids(s, key, operation["ids"].to_set)
        end

        def remove_ids(sheet, key, gone)
          axis = key == "row" ? sheet.rows : sheet.cols
          sheet.merges = shrink_merges(sheet.merges, axis.live, key, gone)
          drop_cells(sheet, key, gone)
          gone.each { |id| (key == "row" ? sheet.row_sizes : sheet.col_sizes).delete(id) }
          axis.remove(gone)
        end

        def drop_cells(sheet, key, gone)
          return gone.each { |id| sheet.cells.delete(id) } if key == "row"

          sheet.cells.each_value { |cols| gone.each { |id| cols.delete(id) } }
        end

        def shrink_formulas(deletion)
          context = ctx(false)
          @sheets.each { |s| s.cells.each_value { |cols| shrink_row(cols, s.id, context, deletion) } }
          @names.transform_values! { |ref| Refs.shrink_deleted(ref, deletion["sheet"], context, deletion) }
        end

        def shrink_row(cols, sheet_id, context, deletion)
          cols.each do |col, cell|
            next unless cell["formula"]

            formula = Refs.shrink_deleted(cell["formula"], sheet_id, context, deletion)
            cols[col] = cell.merge("formula" => formula) if formula != cell["formula"]
          end
        end

        def shrink_merges(merges, ids, key, gone)
          merges.filter_map do |area|
            keep = (span(ids, area, key) || []).reject { |id| gone.include?(id) }
            next if keep.empty?

            { "start" => area["start"].merge(key => keep.first), "end" => area["end"].merge(key => keep.last) }
          end
        end
      end
    end
  end
end
