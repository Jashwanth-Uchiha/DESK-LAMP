"""Score a Realtime Database export and write flags.json for moderators to import.

1. Firebase console > Realtime Database > ⋮ > Export JSON (whole database).
2. python ml/scan.py desk-lamp-export.json --out flags.json
3. Desk Lamp > Moderation > Flagged > Import model results, pick flags.json.

Nothing is hidden or deleted: each flag waits for a moderator. Only the newest 200
messages and posts can be imported (that is what the app can read at once).
"""
import argparse
import json
from pathlib import Path

import joblib

from spamml import items_from_export, read_json, scan

HERE = Path(__file__).parent


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("export", help="Realtime Database JSON export")
    ap.add_argument("--model", default=HERE / "model.joblib")
    ap.add_argument("--threshold", type=float, default=0.7, help="spam probability needed to flag (0-1)")
    ap.add_argument("--duplicate-threshold", type=float, default=0.9)
    ap.add_argument("--out", default="flags.json")
    args = ap.parse_args()

    if not Path(args.model).exists():
        raise SystemExit(f"No model at {args.model}. Run: python ml/train.py")
    model = joblib.load(args.model)
    items = items_from_export(read_json(args.export))
    flags = scan(model, items, args.threshold, args.duplicate_threshold)
    Path(args.out).write_text(json.dumps({"flags": flags}, indent=2), encoding="utf-8")
    print(f"Checked {len(items)} messages and posts; {len(flags)} flagged for review -> {args.out}")


if __name__ == "__main__":
    main()
