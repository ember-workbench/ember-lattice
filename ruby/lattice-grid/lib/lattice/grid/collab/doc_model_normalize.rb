# frozen_string_literal: true

module Lattice
  module Grid
    module Collab
      # `DocModel#normalize`: the only transform. Every op names IDs, so the server checks each op
      # against the current state.
      class DocModel
        NORMALIZE = {
          "setCell" => :fit_set_cell, "insertRows" => :fit_insert, "insertCols" => :fit_insert,
          "deleteRows" => :fit_delete, "deleteCols" => :fit_delete, "setFormat" => :fit_area,
          "setStyle" => :fit_area, "merge" => :fit_area, "unmerge" => :fit_area, "setName" => :itself_op,
          "addSheet" => :fit_add_sheet, "removeSheet" => :fit_remove_sheet, "renameSheet" => :fit_rename_sheet,
          "setNote" => :fit_note, "freeze" => :fit_freeze,
          "resizeCols" => :fit_resize, "resizeRows" => :fit_resize
        }.freeze

        # The op as the server applies it now, or nil when it must drop.
        def normalize(operation) = send(NORMALIZE.fetch(operation["type"]), operation)

        private

        def itself_op(operation) = operation

        def fit_set_cell(operation)
          s = sheet(operation["sheet"])
          return unless s&.rows&.has?(operation["row"]) && s.cols.has?(operation["col"])

          formula = operation["formula"]
          formula ? operation.merge("formula" => late_formula(formula, operation["sheet"])) : operation
        end

        def fit_note(operation)
          s = sheet(operation["sheet"])
          operation if s&.rows&.has?(operation["row"]) && s.cols.has?(operation["col"])
        end

        def fit_freeze(operation) = sheet(operation["sheet"]) && operation

        def axis_of(operation)
          s = sheet(operation["sheet"])
          s && (operation["type"].end_with?("Rows") ? s.rows : s.cols)
        end

        def unique?(ids) = ids.uniq.size == ids.size

        def fit_insert(operation)
          axis = axis_of(operation)
          ids = operation["ids"]
          return if axis.nil? || !unique?(ids) || ids.any? { |id| axis.known?(id) }

          before = operation["before"]
          return operation if before.nil?

          operation.merge("before" => axis.next_live(before)) if axis.known?(before)
        end

        def fit_delete(operation)
          axis = axis_of(operation)
          ids = operation["ids"].uniq.select { |id| axis&.has?(id) }
          return if ids.empty?

          ids.size == operation["ids"].size ? operation : operation.merge("ids" => ids)
        end

        def fit_area(operation)
          s = sheet(operation["range"]["sheet"])
          range = s && late_area(s, operation["range"])
          range && operation.merge("range" => range)
        end

        def fit_add_sheet(operation)
          return if sheet(operation["id"]) || @removed_sheets.include?(operation["id"]) || name_used?(operation["name"])

          operation if unique?(operation["rows"]) && unique?(operation["cols"])
        end

        def fit_remove_sheet(operation) = sheet(operation["id"]) && @sheets.size > 1 ? operation : nil

        def fit_rename_sheet(operation)
          operation if sheet(operation["id"]) && !name_used?(operation["name"], operation["id"])
        end

        # Moves the range ends of a late formula off deleted rows and columns.
        def late_formula(formula, sheet_id)
          deletions = @sheets.filter_map { |s| dead_of(s) }
          return formula if deletions.empty?

          context = ctx(true)
          deletions.reduce(formula) { |f, deletion| Refs.shrink_deleted(f, sheet_id, context, deletion) }
        end

        def dead_of(sheet)
          return if sheet.rows.dead.empty? && sheet.cols.dead.empty?

          { "sheet" => sheet.id, "rows" => sheet.rows.dead.to_a, "cols" => sheet.cols.dead.to_a }
        end

        # Moves dead range ends inward in the full order; nil when no live row or column is left.
        def late_area(sheet, range)
          out = deep(range)
          { "row" => sheet.rows, "col" => sheet.cols }.each do |key, axis|
            live = live_span(axis, range, key) or return nil
            move_ends(out, key, axis, live)
          end
          out
        end

        def move_ends(out, key, axis, live)
          out["start"][key] = live.first if axis.dead.include?(out["start"][key])
          out["end"][key] = live.last if axis.dead.include?(out["end"][key])
        end

        def live_span(axis, range, key)
          live = span(axis.all, range, key)&.reject { |id| axis.dead.include?(id) }
          live unless live.nil? || live.empty?
        end
      end
    end
  end
end
