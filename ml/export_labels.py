"""Turn moderators' decisions on flags into training data.

    python ml/export_labels.py desk-lamp-export.json --out ml/data/labels_from_moderators.csv
    python ml/train.py --extra ml/data/labels_from_moderators.csv

"Actioned" flags become spam and "Looks fine" flags become ham. The CSV holds real
students' messages: keep it out of git (ml/.gitignore already does) and delete it when done.
"""
import argparse
import csv

from spamml import labels_from_export, read_json


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("export")
    ap.add_argument("--out", default="labels_from_moderators.csv")
    args = ap.parse_args()
    rows = labels_from_export(read_json(args.export))
    with open(args.out, "w", newline="", encoding="utf-8") as f:
        w = csv.writer(f)
        w.writerow(["label", "text"])
        w.writerows(rows)
    print(f"Wrote {len(rows)} labelled rows to {args.out}")


if __name__ == "__main__":
    main()
