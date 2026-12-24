# frozen_string_literal: true

module Lattice
  module Grid
    module Collab
      # The op and value rules of the wire parser.
      class Wire
        OPS = {
          "setCell" => :set_cell, "insertRows" => :insert, "insertCols" => :insert,
          "deleteRows" => :delete, "deleteCols" => :delete, "setFormat" => :set_format,
          "setStyle" => :set_style, "merge" => :merge, "unmerge" => :merge, "setName" => :set_name,
          "addSheet" => :add_sheet, "removeSheet" => :remove_sheet, "renameSheet" => :rename_sheet,
          "setNote" => :set_note, "freeze" => :freeze_op,
          "resizeCols" => :resize_op, "resizeRows" => :resize_op
        }.freeze

        private

        def op(input, path)
          fail!("#{path} must be an object") unless input.is_a?(Hash)
          type = input["type"]
          fail!("#{path}.type is not a known op") unless type.is_a?(String) && OPS.key?(type)
          send(OPS.fetch(type), input, path)
        end

        def set_cell(input, path)
          o = obj(input, path, %w[type sheet row col], %w[value formula])
          out = { "type" => "setCell" }.merge(cell(o.slice("sheet", "row", "col"), path))
          out["value"] = value(o["value"], "#{path}.value") if o.key?("value")
          out["formula"] = formula(o["formula"], "#{path}.formula") if o.key?("formula")
          out
        end

        def formula(input, path)
          f = text(input, path, LIMITS[:maxText])
          fail!("#{path} must start with =") unless f.start_with?("=") && f.length >= 2
          f
        end

        def insert(input, path)
          o = obj(input, path, %w[type sheet ids before])
          { "type" => o["type"], "sheet" => id(o["sheet"], "#{path}.sheet"), "ids" => ids(o["ids"], "#{path}.ids"),
            "before" => nullable(o["before"]) { |x| id(x, "#{path}.before") } }
        end

        def delete(input, path)
          o = obj(input, path, %w[type sheet ids])
          { "type" => o["type"], "sheet" => id(o["sheet"], "#{path}.sheet"), "ids" => ids(o["ids"], "#{path}.ids") }
        end

        def set_format(input, path)
          o = obj(input, path, %w[type range format])
          format = nullable(o["format"]) { |x| short(x, "#{path}.format") }
          { "type" => "setFormat", "range" => range(o["range"], "#{path}.range"), "format" => format }
        end

        def set_style(input, path)
          o = obj(input, path, %w[type range style])
          style = nullable(o["style"]) { |x| style(x, "#{path}.style") }
          { "type" => "setStyle", "range" => range(o["range"], "#{path}.range"), "style" => style }
        end

        def merge(input, path)
          o = obj(input, path, %w[type range])
          { "type" => o["type"], "range" => range(o["range"], "#{path}.range") }
        end

        def set_name(input, path)
          o = obj(input, path, %w[type name ref])
          name = text(o["name"], "#{path}.name", 255)
          fail!("#{path}.name is not a valid name") unless NAME.match?(name)
          { "type" => "setName", "name" => name,
            "ref" => nullable(o["ref"]) { |x| text(x, "#{path}.ref", LIMITS[:maxText]) } }
        end

        def add_sheet(input, path)
          o = obj(input, path, %w[type id name rows cols])
          { "type" => "addSheet", "id" => id(o["id"], "#{path}.id"), "name" => sheet_name(o["name"], "#{path}.name"),
            "rows" => ids(o["rows"], "#{path}.rows"), "cols" => ids(o["cols"], "#{path}.cols") }
        end

        def remove_sheet(input, path)
          o = obj(input, path, %w[type id])
          { "type" => "removeSheet", "id" => id(o["id"], "#{path}.id") }
        end

        def rename_sheet(input, path)
          o = obj(input, path, %w[type id name])
          { "type" => "renameSheet", "id" => id(o["id"], "#{path}.id"),
            "name" => sheet_name(o["name"], "#{path}.name") }
        end

        def sheet_name(input, path)
          s = text(input, path, 31)
          fail!("#{path} is not a valid sheet name") unless SHEET_NAME.match?(s)
          s
        end

        def value(input, path)
          case input
          when nil, true, false then input
          when Integer, Float then finite(input, path)
          when String then text(input, path, LIMITS[:maxText])
          else error_value(input, path)
          end
        end

        def error_value(input, path)
          o = obj(input, path, %w[error])
          fail!("#{path}.error is not known") unless ERRORS.include?(o["error"])
          { "error" => o["error"] }
        end

        def finite(input, path)
          fail!("#{path} must be finite") unless input.finite?
          input
        end
      end
    end
  end
end
