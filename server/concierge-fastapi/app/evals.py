"""G-08 · контрольные операции одной командой: `make evals` или GET /evals.

Размеченные операции (evals/cases.json, те же, что EVALS в concierge/core/data.ts)
проходят через тот же детектор, что и живые платежи. Печатает решение, причину и
итог «совпало N из M».
"""

from __future__ import annotations

import json
import sys
import time
from pathlib import Path
from typing import Any

from .moments import detect

CASES = Path(__file__).resolve().parent.parent / "evals" / "cases.json"


def run(prefs: dict[str, Any] | None = None) -> dict[str, Any]:
    cases = json.loads(CASES.read_text(encoding="utf-8"))
    rows = []
    t0 = time.perf_counter()
    for c in cases:
        d = detect(c["event"], prefs or {})
        rows.append({"id": c["id"], "title": c["title"], "expect": c["expect"], "got": d["kind"], "ok": d["kind"] == c["expect"],
                     "reason": d["reason"], "missing": d["missing"]})
    passed = sum(1 for r in rows if r["ok"])
    return {"total": len(rows), "passed": passed, "accuracy": round(passed / len(rows), 3) if rows else 0.0,
            "ms": max(1, round((time.perf_counter() - t0) * 1000)), "cases": rows}


def main() -> int:
    res = run()
    for r in res["cases"]:
        print(("✓" if r["ok"] else "✗") + " " + r["id"] + "  " + r["expect"] + "→" + r["got"] + "  " + r["title"] + " — " + r["reason"])
    print("Совпало " + str(res["passed"]) + " из " + str(res["total"]) + " · " + str(res["ms"]) + " мс")
    return 0 if res["passed"] == res["total"] else 1


if __name__ == "__main__":
    sys.exit(main())
