# frozen_string_literal: true

# A port of packages/protocol/tests/parse.test.ts. The cases are in spec/support/parse_*.rb.
RSpec.describe Lattice::Grid::Request, ".parse" do
  include ParseFixtures

  def parse(input, columns = ParseFixtures::ALLOW)
    described_class.parse(input, columns: columns)
  end

  def codes(input, columns = ParseFixtures::ALLOW)
    parse(input, columns).errors.map(&:code)
  end

  ParseFixtures::ACCEPT.each do |name, input|
    it("accepts #{name}") { expect(parse(input)).to be_ok }
  end

  ParseRejects::ALL.each do |name, (input, code)|
    it("rejects #{name}") { expect(codes(input)).to eq([code]) }
  end

  { "nil" => nil, "a number" => 1, "a string" => "x", "an array" => [], "an Object" => Object.new,
    "a BasicObject" => BasicObject.new, "a symbol" => :v, "Infinity" => 1.0 / 0 }.each do |name, input|
    it("rejects #{name} as the request") { expect(parse(input)).not_to be_ok }
  end

  it "returns a fresh copy that equals the input" do
    expect(parse(ParseFixtures::FULL).value.to_h).to eq(ParseFixtures::FULL)
  end

  it "returns frozen values" do
    value = parse(ParseFixtures::FULL).value
    expect([value, value.filter, value.filter.nodes, value.search, value.sort.fetch(0).column]).to all(be_frozen)
  end

  it "reads a whole float as an integer in a range, as JSON numbers do" do
    expect(parse(with("range", { "start" => 0.0, "end" => 5.0 })).value.range.end).to eq(5)
  end

  it "rejects an op that does not fit the column type, even when allowed" do
    allow_list = [{ name: "n", type: :number, filter: %i[contains inRange] }]
    expect(codes(leaf("n", "contains", "x"), allow_list) + codes(leaf("n", "inRange", [1, 2]), allow_list))
      .to eq(%w[op_not_allowed op_not_allowed])
  end

  it "needs a key column for cursor paging" do
    expect(codes(with("range", { "limit" => 5 }), [{ name: "a", type: :string }])).to eq(["bad_range"])
  end

  it "reports every error with a path" do
    paths = parse(with("sort", [{ "column" => "nope", "dir" => "up" }])).errors.map(&:path)
    expect(paths).to contain_exactly("sort[0].column", "sort[0].dir")
  end

  it "uses the messages of the TypeScript parser" do
    expect(parse(leaf("nope", "eq", 1)).errors.map(&:to_h))
      .to eq([{ path: "filter.column", code: "unknown_column", message: 'unknown column "nope"' }])
  end

  it "caps the number of errors" do
    cap = ParseFixtures::LIMITS[:maxErrors]
    unknown = Array.new(cap + 10) { |i| ["x#{i}", 1] }.to_h
    expect(codes(ParseFixtures::BASE.merge(unknown))).to eq(["unknown_key"] * cap)
  end

  it "never raises on any input" do
    random = Random.new(42)
    inputs = Array.new(500) { RandomJson.value(random) }
    expect { inputs.each { |i| [parse(i), parse(where(i))] } }.not_to raise_error
  end

  Conformance.cases.select { |c| c.key?("error") }.each do |c|
    next if %w[bad_cursor pivot_too_wide].include?(c.fetch("error")) # The query checks these; the parser cannot.

    it "passes the conformance case #{c.fetch('name')}" do
      columns = Conformance.dataset(c.fetch("dataset")).fetch("columns")
      expect(codes(c.fetch("request"), columns)).to include(c.fetch("error"))
    end
  end
end
