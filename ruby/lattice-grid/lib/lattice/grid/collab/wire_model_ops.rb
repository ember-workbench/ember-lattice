# frozen_string_literal: true

module Lattice
  module Grid
    module Collab
      # The rules of the model ops of the wire parser: notes, frozen panes and sizes. The engine
      # does not get these ops.
      class Wire
        private

        def set_note(input, path)
          o = obj(input, path, %w[type sheet row col note])
          note = nullable(o["note"]) { |x| text(x, "#{path}.note", LIMITS[:maxText]) }
          { "type" => "setNote" }.merge(cell(o.slice("sheet", "row", "col"), path), "note" => note)
        end

        def freeze_op(input, path)
          o = obj(input, path, %w[type sheet rows cols])
          { "type" => "freeze", "sheet" => id(o["sheet"], "#{path}.sheet"),
            "rows" => count(o["rows"], "#{path}.rows"), "cols" => count(o["cols"], "#{path}.cols") }
        end

        def resize_op(input, path)
          o = obj(input, path, %w[type sheet sizes])
          { "type" => o["type"], "sheet" => id(o["sheet"], "#{path}.sheet"),
            "sizes" => sizes(o["sizes"], "#{path}.sizes") }
        end

        # ID to a size in px, or nil. The model clamps and rounds the size.
        def sizes(input, path)
          fail!("#{path} must be an object") unless input.is_a?(Hash)
          fail!("#{path} must have 1 to #{LIMITS[:maxIds]} sizes") unless input.size.between?(1, LIMITS[:maxIds])

          input.each do |key, size|
            id(key, "#{path} key")
            fail!("#{path}.#{key} must be a finite number or null") unless size.nil? || finite_number?(size)
          end
          input.dup
        end

        # A huge Integer is Infinity in JS, so the check is on the Float.
        def finite_number?(input) = input.is_a?(Integer) || input.is_a?(Float) ? input.to_f.finite? : false

        # An integer from 0 to maxIds. A whole Float is an integer, as in JSON.
        def count(input, path)
          ok = input.is_a?(Numeric) && !input.is_a?(Complex) && input.finite? && input == input.to_i
          return input.to_i if ok && input.between?(0, LIMITS[:maxIds])

          fail!("#{path} must be an integer from 0 to #{LIMITS[:maxIds]}")
        end
      end
    end
  end
end
