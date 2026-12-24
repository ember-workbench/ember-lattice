# frozen_string_literal: true

module Lattice
  module Grid
    module Collab
      # The server copy of the sheet model: a port of `DocModel` in
      # packages/server/src/collab/model.ts. It applies the `SheetOp` rules of `Workbook` and keeps
      # tombstones, so a late op can find where a deleted row was. A cell is a Hash with the keys
      # "value", "formula", "computed", "format", "style" and "note"; a key that is not there is the
      # TypeScript `undefined`, and nil is the JSON null.
      class DocModel
        # The TypeScript `undefined` in a change to a cell: the key goes away.
        UNSET = Object.new.freeze

        # One sheet of the model.
        Sheet = Struct.new(:id, :name, :rows, :cols, :cells, :merges, :frozen, :col_sizes, :row_sizes)

        NO_PANES = { "rows" => 0, "cols" => 0 }.freeze

        attr_reader :sheets, :names

        def initialize(doc, axes = {})
          @sheets = []
          @names = {}
          @removed_sheets = Set.new
          styles = doc["styles"] || {}
          doc["sheets"].each { |s| @sheets << load_sheet(s, axes[s["id"]], styles) }
          (doc["names"] || []).each { |n| @names[n["name"]] = n["ref"] }
        end

        def sheet(id) = @sheets.find { |s| s.id == id }

        def cell(sheet_id, row, col)
          sheet(sheet_id)&.cells&.dig(row, col)
        end

        # Sets the computed values that the engine gives. A change for an empty cell is skipped.
        def take(changes)
          changes.each do |c|
            s = sheet(c["sheet"])
            current = s&.cells&.dig(c["row"], c["col"])
            put(s, c["row"], c["col"], current.merge("computed" => c["value"])) if current
          end
        end

        def axes
          @sheets.to_h { |s| [s.id, { "rows" => s.rows.all.dup, "cols" => s.cols.all.dup }] }
        end

        private

        def load_sheet(data, axes, styles)
          sheet = Sheet.new(data["id"], data["name"], axis(data, axes, "rows"), axis(data, axes, "cols"), {},
                            deep(data["merges"] || []), NO_PANES.merge(data["frozen"] || {}), {}, {})
          load_sizes(sheet, data)
          data["cells"].each { |c| load_cell(sheet, c, styles) }
          sheet
        end

        def axis(data, axes, key) = Axis.new(data[key], axes&.dig(key))

        def load_cell(sheet, data, styles)
          cell = data.except("row", "col", "style")
          # As `Workbook.load`: a plain value is its own computed value.
          cell["computed"] = cell["value"] if !cell["formula"] && !cell.key?("computed") && cell.key?("value")
          style = data.key?("style") && styles[data["style"]]
          cell["style"] = style if style
          put(sheet, data["row"], data["col"], cell)
        end

        def deep(value) = Marshal.load(Marshal.dump(value))

        def put(sheet, row, col, cell)
          if cell.empty?
            sheet.cells[row]&.delete(col)
            return
          end
          (sheet.cells[row] ||= {})[col] = cell
        end

        def update(sheet, row, col, change)
          cell = (sheet.cells.dig(row, col) || {}).dup
          change.each { |k, v| v.equal?(UNSET) ? cell.delete(k) : cell[k] = v }
          put(sheet, row, col, cell)
        end

        def ctx(full)
          Refs.context(@sheets.map do |s|
            { "id" => s.id, "name" => s.name, "rows" => full ? s.rows.all : s.rows.live,
              "cols" => full ? s.cols.all : s.cols.live }
          end)
        end

        def name_used?(name, except = nil)
          @sheets.any? { |s| s.id != except && s.name.downcase == name.downcase }
        end
      end
    end
  end
end
