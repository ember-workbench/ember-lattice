# frozen_string_literal: true

module Lattice
  module Grid
    module Collab
      # `DocModel#apply`: applies a normalized op with the same rules as `Workbook.apply`.
      class DocModel
        APPLY = {
          "setCell" => :apply_set_cell, "insertRows" => :apply_insert, "insertCols" => :apply_insert,
          "deleteRows" => :apply_delete, "deleteCols" => :apply_delete, "setFormat" => :apply_format,
          "setStyle" => :apply_format, "merge" => :apply_merge, "unmerge" => :apply_unmerge,
          "setName" => :apply_name, "addSheet" => :apply_add_sheet, "removeSheet" => :apply_remove_sheet,
          "renameSheet" => :apply_rename_sheet, "setNote" => :apply_note, "freeze" => :apply_freeze,
          "resizeCols" => :apply_sizes, "resizeRows" => :apply_sizes
        }.freeze

        # Give one `read` Hash to all the ops of a batch. It keeps the computed value of each cell
        # before the batch (the last value that the engine read). A formula keeps that value until
        # the engine reports a change.
        def apply(operation, read = {})
          send(APPLY.fetch(operation["type"]), operation, read)
        end

        private

        def apply_set_cell(operation, read)
          s = sheet(operation["sheet"])
          at = operation.values_at("sheet", "row", "col")
          read[at] = computed_of(s, operation) unless read.key?(at)
          given = operation.fetch("value", UNSET)
          formula = operation["formula"]
          change = { "value" => formula ? UNSET : given, "formula" => formula || UNSET,
                     "computed" => formula ? read[at] : given }
          update(s, operation["row"], operation["col"], change)
        end

        def computed_of(sheet, operation)
          current = sheet.cells.dig(operation["row"], operation["col"])
          current ? current.fetch("computed", UNSET) : UNSET
        end

        def apply_insert(operation, _read)
          s = sheet(operation["sheet"])
          (operation["type"] == "insertRows" ? s.rows : s.cols).insert(operation["ids"], operation["before"])
        end

        def apply_format(operation, _read)
          s = sheet(operation["range"]["sheet"])
          key = operation["type"] == "setFormat" ? "format" : "style"
          change = { key => operation[key].nil? ? UNSET : operation[key] }
          cells_of(s, operation["range"]).each { |row, col| update(s, row, col, change) }
        end

        def apply_merge(operation, _read)
          sheet(operation["range"]["sheet"]).merges += [deep(operation["range"].slice("start", "end"))]
        end

        def apply_unmerge(operation, _read)
          area = operation["range"].slice("start", "end")
          s = sheet(operation["range"]["sheet"])
          s.merges = s.merges.reject { |m| m == area }
        end

        def apply_name(operation, _read)
          operation["ref"].nil? ? @names.delete(operation["name"]) : @names[operation["name"]] = operation["ref"]
        end

        def apply_add_sheet(operation, _read)
          rows, cols = operation.values_at("rows", "cols").map { |ids| Axis.new(ids) }
          @sheets << Sheet.new(operation["id"], operation["name"], rows, cols, {}, [], NO_PANES, {}, {})
        end

        def apply_remove_sheet(operation, _read)
          @sheets.reject! { |s| s.id == operation["id"] }
          @removed_sheets << operation["id"]
        end

        def apply_rename_sheet(operation, _read)
          sheet(operation["id"]).name = operation["name"]
        end

        def apply_note(operation, _read)
          note = operation["note"].nil? ? UNSET : operation["note"]
          update(sheet(operation["sheet"]), operation["row"], operation["col"], { "note" => note })
        end

        def apply_freeze(operation, _read)
          sheet(operation["sheet"]).frozen = operation.slice("rows", "cols")
        end

        def cells_of(sheet, area)
          rows = span(sheet.rows.live, area, "row")
          cols = span(sheet.cols.live, area, "col")
          rows && cols ? rows.product(cols) : []
        end

        # The IDs from the start to the end of an area on one axis, or nil when an end is not there.
        def span(ids, area, key)
          from = ids.index(area["start"][key])
          to = ids.index(area["end"][key])
          ids[from..to] if from && to
        end
      end
    end
  end
end
