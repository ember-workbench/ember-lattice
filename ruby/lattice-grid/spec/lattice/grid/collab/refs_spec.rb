# frozen_string_literal: true

require "lattice/grid/collab"

# The parts of packages/formula/src/refs.ts that the collab server uses.
RSpec.describe Lattice::Grid::Collab::Refs do
  let(:ctx) do
    described_class.context([{ "id" => "s1", "name" => "Sheet1", "rows" => %w[r1 r2 r3 r4], "cols" => %w[c1 c2] },
                             { "id" => "s2", "name" => "My Data", "rows" => %w[q1], "cols" => %w[k1] }])
  end

  it "prints a stored formula as A1, with a lost ref as #REF!" do
    formula = '=SUM({{c1,r1:$c2,$r3}})+{{s2!k1,q1}}+{{c1,gone}}&"{{c1,r1}}"+{{c1,:c2,}}+{{,r2:,r4}}'
    expect(described_class.to_a1(formula, "s1", ctx)).to eq("=SUM(A1:$B$3)+'My Data'!A1+#REF!&\"{{c1,r1}}\"+A:B+2:4")
  end

  it "moves a range end that a delete removes inward" do
    formula = "=SUM({{c1,r1:c1,r3}})+{{c1,r1}}+SUM({{c1,r2:c1,r3}})"
    deletion = { "sheet" => "s1", "rows" => %w[r1 r3] }
    expect(described_class.shrink_deleted(formula, "s1", ctx, deletion))
      .to eq("=SUM({{c1,r2:c1,r2}})+{{c1,r1}}+SUM({{c1,r2:c1,r2}})")
  end

  it "moves the ends of a range that goes from the bottom to the top" do
    deletion = { "sheet" => "s1", "rows" => %w[r4 r1], "cols" => %w[c2] }
    expect(described_class.shrink_deleted("=SUM({{c2,r4:c1,r1}})", "s1", ctx, deletion))
      .to eq("=SUM({{c1,r3:c1,r2}})")
  end

  it "keeps a range on another sheet as it is" do
    formula = "=SUM({{s2!k1,q1:k1,q1}})"
    expect(described_class.shrink_deleted(formula, "s1", ctx, { "sheet" => "s1", "rows" => %w[r1] })).to eq(formula)
  end

  it "knows when a formula holds a range" do
    expect([described_class.range?("={{c1,r1}}"), described_class.range?("=SUM({{c1,r1:c1,r2}})")]).to eq([false, true])
  end

  it "prints the column labels after Z" do
    expect([0, 25, 26, 701, 702].map { |i| described_class.column_label(i) }).to eq(%w[A Z AA ZZ AAA])
  end
end
