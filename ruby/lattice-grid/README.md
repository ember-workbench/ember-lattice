# lattice-grid

The Lattice grid wire protocol, version 1, for Rails and ActiveRecord. The gem answers the
row requests of a Lattice grid from an ActiveRecord relation. The protocol is in
[ADR 0005](https://ember-workbench.dev/lattice/docs/adr/0005-wire-protocol/index.html).

Part of [Lattice](https://ember-workbench.dev/lattice/). Not released yet.

## Install

```ruby
gem "lattice-grid"
```

The gem needs Ruby 3.2 or later and ActiveRecord 7.1 or later.

## The allow-list

The allow-list is the trust boundary. A request can use only the columns, filter ops and
aggregate functions that the allow-list names. Each column is a column of the table of the model.

```ruby
COLUMNS = [
  { name: "id", type: :number, filter: %i[eq in], sort: true },
  { name: "name", type: :string, filter: %i[eq contains blank], sort: true, search: true },
  { name: "dept", type: :string, filter: %i[eq in], sort: true, group: true, aggregate: %i[count] },
  { name: "salary", type: :number, filter: %i[gt lt between], sort: true, aggregate: %i[sum avg min max] },
  { name: "hired", type: :date, filter: %i[lt gt inRange], sort: true }
].freeze
```

The types are `string`, `number`, `boolean` and `date`. The `key:` option names the unique row
id. Cursor paging needs it.

## A Rails controller

```ruby
class PeopleController < ApplicationController
  include Lattice::Grid::Controller

  def rows
    render_lattice(Person.where(account: current_account), columns: COLUMNS, key: "id")
  end
end
```

`render_lattice` reads the raw JSON body. It renders the response with status 200, or the
errors with status 400. It rejects a body that is larger than 1 MB. Set a different limit
with `max_body:`. The check runs after Rails reads the body, so also limit the body size in
Rack or in the proxy.

Keep the tenant conditions in the relation. The gem adds its conditions to them. It replaces
only the order, the select, the limit and the offset of the relation.

## Without the concern

```ruby
render json: Lattice::Grid.respond(scope, request.raw_post, columns: COLUMNS, key: "id")
```

`respond` accepts a JSON string, a Hash or Rails `params`. Use the raw body if you can.
Rails `params` can add keys, and `wrap_parameters` adds a key. The parser rejects each unknown
key. When the response has `errors`, send it with status 400.

To parse a request only, use `Lattice::Grid::Request.parse(input, columns: COLUMNS)`. It never
raises. It returns a result with `ok?`, `value` and `errors`. The value is a frozen copy that
holds only known keys.

To run a request on a relation, use
`Lattice::Grid::Query.new(scope, columns: COLUMNS, key: "id").call(input)`.

## Security

- The parser is a port of `parseRowsRequest`. It has the same limits and gives the same errors.
- Column names in SQL come from the allow-list, never from the request.
- Every value is a bind parameter: filter values, search terms, group keys, pivot keys and
  cursor values.
- SQL aliases are fixed names such as `a0` and `p1`. The output keys are set in Ruby.
- The gem checks each cursor value against the type of its sort column.
- The parser rejects a string that holds U+0000 or a lone surrogate, with the code `bad_string`.
  In Ruby, a lone surrogate is invalid UTF-8. In a JSON body, `respond` changes a lone `\uD800`
  escape to U+0000 before it parses the body, so the result is the same as in JavaScript.
- Before it builds the pivot SQL, the gem counts the distinct pivot values. Above 200, it rejects
  the request with the code `pivot_too_wide`.

## Semantics

The gem follows the reference evaluator in `packages/protocol/src/evaluate.ts`:

- Strings sort and compare in binary order. On Postgres the gem adds `COLLATE "C"`. On MySQL it
  adds `COLLATE utf8mb4_bin`.
- Nulls are last by default, in both directions. The gem writes `NULLS FIRST` or `NULLS LAST`.
- `contains`, `startsWith` and `endsWith` use `LOWER(column) LIKE LOWER(pattern) ESCAPE '\'`.
  `%`, `_` and `\` in a value are literal characters.
- Dates compare as instants. A date-time without a zone is UTC. Each date field must exist on the
  calendar, and the year is 0001 to 9999.
- A pivot `field` is the compact JSON of the keys and the value key. The gem writes numbers as
  JavaScript does, for example `1e-7` and `1`.
- Pivot cells use `FILTER (WHERE ...)` on Postgres and `CASE` on other databases.
- `first` and `last` use `FIRST_VALUE` window functions in the leaf sort order.
- The gem counts the rows only when the request asks, or when the page is the last page.

## Known differences

- SQLite `LOWER` changes ASCII letters only. JavaScript changes all letters. The conformance
  data is ASCII.
- Strings with characters above U+FFFF can sort in a different order. Databases use code point
  order; JavaScript uses UTF-16 code unit order.
- A date-time column comes back as `2020-01-01T10:00:00.000Z`, not as the text that was stored.
- MySQL is not tested.

## Collaboration (the op log server)

`Lattice::Grid::Collab` is a port of the Node collab server in `packages/server/src/collab`
([ADR 0016](https://ember-workbench.dev/lattice/docs/adr/0016-collaboration/index.html)). It has the same wire format, limits,
conflict rules, tombstones, snapshots, history and presence. Load it on its own:

```ruby
require "lattice/grid/collab"

server = Lattice::Grid::Collab::DocServer.new(
  store: Lattice::Grid::Collab::MemoryStore.new,
  engine: -> { Lattice::Grid::Collab::IronCalc.new }
)
server.create("d1", { "sheets" => [{ "id" => "s1", "name" => "Sheet1", "rows" => ["r1"], "cols" => ["c1"], "cells" => [] }] })
```

For Action Cable, `require "lattice/grid/collab/channel"` and set
`Lattice::Grid::Collab::Channel.collab_server = server`. To use your own
`ApplicationCable::Channel`, include `Lattice::Grid::Collab::ChannelHandler` and define
`collab_server`. Authenticate the connection before it subscribes: the server trusts the client
ID of the join.

The formula engine is the IronCalc WASI module of [ADR 0007](https://ember-workbench.dev/lattice/docs/adr/0007-server-formula-runtime/index.html)
and [ADR 0020](https://ember-workbench.dev/lattice/docs/adr/0020-ironcalc-wasi-module/index.html). It needs the `wasmtime` gem (add
`gem "wasmtime"` to your Gemfile). The gem ships the module in `wasm/ironcalc_wasi.wasm`. Set
`LATTICE_IRONCALC_WASM` or `Lattice::Grid::Collab::WasmBook.path` to use another file. The engine
keeps the workbook between submits and applies each submit with one `ic_apply_batch` call: about
5 ms to 20 ms for each submit at 10,000 cells.

Action Cable can run two messages of one connection on two threads, in a different order. The
channel runs its messages one at a time, and it holds the messages that arrive before the first
join until that join is done.

`spec/fixtures/collab/collab.json` holds client message sequences and the outputs of the Node
server. The cross spec checks that the Ruby server gives the same outputs. Make the file again
after a change to the Node server:

```sh
volta run --node 24.11.1 node ruby/lattice-grid/spec/fixtures/collab/generate.mjs   # from the repo root
```

## Tests

The collab specs need the IronCalc module. Build it first; the specs find it in `target/`:

```sh
(cd ../../wasm/ironcalc-wasi && cargo build --release --target wasm32-wasip1)
bundle config set --local path vendor/bundle
bundle install
bundle exec rspec
LATTICE_PG=1 bundle exec rspec   # Postgres too; PGHOST and PGUSER select the server
bundle exec rubocop
```

`gem build` needs the module in the gem. Copy it there first, as CI does:

```sh
mkdir -p wasm && cp ../../wasm/ironcalc-wasi/target/wasm32-wasip1/release/ironcalc_wasi.wasm wasm/
gem build lattice-grid.gemspec
```

The conformance spec runs every case in `packages/protocol/conformance/cases.v1.json`. The
Postgres tests make and drop the database `lattice_test_ruby`. They skip when the server does
not answer.

## License

MIT
