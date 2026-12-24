# frozen_string_literal: true

module Lattice
  module Grid
    module Collab
      # The join, submit, presence and close rules of `DocServer`. `Connection` calls them with
      # the lock of the doc held.
      class DocServer
        # The ops that change only the model. The engine does not get them.
        MODEL_OPS = %w[setNote freeze resizeCols resizeRows].freeze

        def join(conn, doc, message)
          conn.attach(doc, message["clientId"], message["name"] || message["clientId"])
          doc.conns << conn unless doc.conns.include?(conn)
          catch_up(conn, doc, message["sinceSeq"])
          send_peers(conn, doc)
        end

        def submit(conn, doc, message)
          seen = doc.done[message.values_at("clientId", "opId")]
          return conn.send_message(msg("ack", doc.id, "opId" => message["opId"], "seq" => seen)) if seen

          reason = sequence(doc, message)
          conn.send_message(reject(doc.id, message["opId"], reason)) if reason
        end

        def presence(conn, doc, message)
          state = message.slice("cursor", "selection", "editing")
          doc.presence[conn.client_id] = { name: conn.name, state: state, conn: conn }
          broadcast(doc, presence_message(doc, conn.client_id, conn.name, state), except: conn.client_id)
        end

        def leave(conn, doc)
          doc.conns.delete(conn)
          doc.presence.delete(conn.client_id) if doc.presence.dig(conn.client_id, :conn).equal?(conn)
          broadcast(doc, msg("leave", doc.id, "clientId" => conn.client_id))
        end

        def reject(doc_id, op_id, reason) = msg("reject", doc_id, "opId" => op_id, "reason" => reason)

        private

        def msg(type, doc_id, rest = {}) = { "v" => 1, "type" => type, "docId" => doc_id }.merge(rest)

        def presence_message(doc, client_id, name, state)
          msg("presence", doc.id, "clientId" => client_id, "name" => name).merge(state)
        end

        def catch_up(conn, doc, since)
          missed = missed(doc, since)
          return missed.each { |e| conn.send_message(msg("ops", doc.id, e)) } if missed

          conn.send_message(msg("snapshot", doc.id, "seq" => doc.seq, "doc" => doc.model.to_doc))
        end

        # The entries after `since`, or nil when the client needs a snapshot. A store can drop old
        # entries: then the client loads a snapshot.
        def missed(doc, since)
          return if since.nil? || since > doc.seq

          entries = @store.entries(doc.id, since)
          entries if entries.size == doc.seq - since
        end

        def send_peers(conn, doc)
          doc.presence.each do |client_id, peer|
            next if client_id == conn.client_id

            conn.send_message(presence_message(doc, client_id, peer[:name], peer[:state]))
          end
        end

        def broadcast(doc, message, except: nil)
          doc.conns.each { |c| c.send_message(message) unless except && c.client_id == except }
        end

        # Applies a new submit. Gives the reject reason, or nil.
        def sequence(doc, message)
          ops = fit(doc, message["ops"])
          return "conflict" if ops.empty?

          changes = recalc(doc, ops) or return "invalid"
          record(doc, message.slice("clientId", "opId").merge("seq" => doc.seq + 1, "ops" => ops, "changes" => changes))
          nil
        end

        def fit(doc, ops)
          read = {}
          ops.filter_map do |operation|
            fitted = doc.model.normalize(operation)
            doc.model.apply(fitted, read) if fitted
            fitted
          end
        end

        # The changes, or nil when the engine refused an op. Then the model goes back to the log.
        def recalc(doc, ops)
          engine_changes(doc, ops)
        rescue StandardError
          doc.model = rebuild(doc.id)[0]
          doc.engine.load(doc.model.sheet_doc)
          doc.model.take(doc.engine.values)
          nil
        end

        # Notes, panes and sizes are model ops only: the engine does not know them.
        def engine_changes(doc, ops)
          engine_ops = ops.reject { |o| MODEL_OPS.include?(o["type"]) }
          engine_ops.empty? ? [] : doc.engine.apply(engine_ops)
        end

        def record(doc, entry)
          doc.model.take(entry["changes"])
          doc.seq = entry["seq"]
          doc.done[entry.values_at("clientId", "opId")] = doc.seq
          @store.append(doc.id, entry)
          broadcast(doc, msg("ops", doc.id, entry))
          save_snapshot(doc)
        end

        def save_snapshot(doc)
          return unless (doc.seq % @snapshot_every).zero?

          @store.save_snapshot(doc.id, { "seq" => doc.seq, "doc" => doc.model.to_doc, "axes" => doc.model.axes })
        end
      end
    end
  end
end
