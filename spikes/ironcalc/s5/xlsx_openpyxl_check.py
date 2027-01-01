"""S5 Q5: read IronCalc's xlsx output with a third-party reader (openpyxl).

Run: .venv/bin/python -I s5/xlsx_openpyxl_check.py
"""

import pathlib

import openpyxl

path = pathlib.Path(__file__).resolve().parent.parent / "results/synthetic.xlsx"
ws = openpyxl.load_workbook(path).active  # formulas, not cached values
checks = {
    "B4 formula": ws["B4"].value == "=SUM(B2:B3)",
    "B5 formula (XLOOKUP is stored with _xlfn.)": ws["B5"].value
    in ('=XLOOKUP("West",A2:A3,C2:C3)', '=_xlfn.XLOOKUP("West",A2:A3,C2:C3)'),
    "A1 bold": ws["A1"].font.b is True,
    "B4 fill FFFF00": (ws["B4"].fill.fgColor.rgb or "").upper().endswith("FFFF00"),
    "B2 num_fmt": ws["B2"].number_format == "#,##0.00",
    "merge A6:C6": "A6:C6" in [str(r) for r in ws.merged_cells.ranges],
}
cached = openpyxl.load_workbook(path, data_only=True).active
checks["B4 cached value 180"] = cached["B4"].value == 180
for k, v in checks.items():
    print(("PASS " if v else "FAIL ") + k)
print("B5 raw:", ws["B5"].value)
raise SystemExit(0 if all(checks.values()) else 1)
