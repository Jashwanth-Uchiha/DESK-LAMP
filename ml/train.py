"""Train and evaluate the spam model.

    python ml/train.py                         # seed data only
    python ml/train.py --extra ml/data/labels_from_moderators.csv
"""
import argparse
import json
from pathlib import Path

import joblib

from spamml import build_model, evaluate, load_labeled

HERE = Path(__file__).parent


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--data", default=HERE / "data" / "seed_messages.csv")
    ap.add_argument("--extra", action="append", default=[], help="more labelled CSVs (label,text)")
    ap.add_argument("--holdout", default=HERE / "data" / "hard_cases.csv",
                    help="never trained on; tricky messages that show the model's limits")
    ap.add_argument("--threshold", type=float, default=0.5)
    ap.add_argument("--out", default=HERE / "model.joblib")
    args = ap.parse_args()

    texts, labels = load_labeled(args.data)
    for extra in args.extra:
        t, l = load_labeled(extra)
        texts += t
        labels += l
    if len(set(labels)) < 2 or min(labels.count(0), labels.count(1)) < 5:
        raise SystemExit("Need at least 5 spam and 5 ham examples.")

    report = evaluate(texts, labels, threshold=args.threshold)
    print(json.dumps({k: v for k, v in report.items() if k != "mistakes"}, indent=2))
    for m in report["mistakes"]:
        print(f"  wrong: [{m['label']}] p={m['spam_probability']}  {m['text'][:80]}")

    model = build_model().fit(texts, labels)
    if args.holdout and Path(args.holdout).exists():
        ht, hl = load_labeled(args.holdout)
        proba = model.predict_proba(ht)[:, 1]
        right = sum(1 for y, p in zip(hl, proba) if (p >= args.threshold) == bool(y))
        print(f"Hard cases (not trained on): {right}/{len(ht)} right")
        for y, p, t in zip(hl, proba, ht):
            mark = "ok   " if (p >= args.threshold) == bool(y) else "WRONG"
            print(f"  {mark} [{'spam' if y else 'ham '}] p={p:.2f}  {t[:80]}")
    joblib.dump(model, args.out)
    print(f"Saved {args.out}")


if __name__ == "__main__":
    main()
