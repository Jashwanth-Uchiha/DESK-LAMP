"""python -m unittest discover -s ml"""
import json
import tempfile
import unittest
from pathlib import Path

from spamml import (build_model, evaluate, items_from_export, labels_from_export, load_labeled,
                    near_duplicates, scan)

HERE = Path(__file__).parent


class SpamModelTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.texts, cls.labels = load_labeled(HERE / "data" / "seed_messages.csv")
        cls.model = build_model().fit(cls.texts, cls.labels)

    def test_seed_data_loads_with_commas_intact(self):
        self.assertGreaterEqual(len(self.texts), 100)
        self.assertIn("Anyone up for badminton at 6?", self.texts)
        self.assertTrue(any("," in t for t in self.texts))

    def test_cross_validation_reports_metrics(self):
        r = evaluate(self.texts, self.labels, folds=3)
        self.assertEqual(r["examples"], len(self.texts))
        self.assertGreaterEqual(r["precision"], 0.8)
        self.assertGreaterEqual(r["recall"], 0.8)

    def test_scan_flags_spam_and_repeats_only_for_review(self):
        export = {
            "posts": {
                "p1": {"uid": "a", "text": "Does anyone have the DBMS notes from Tuesday?", "createdAt": 1},
                "p2": {"uid": "b", "text": "EARN 5000 DAILY from home click here www.cash.xyz", "createdAt": 2},
                "p3": {"uid": "c", "text": "Free recharge, telegram me", "createdAt": 3, "hidden": {"by": "m"}},
                "bad/id": {"uid": "c", "text": "x", "createdAt": 4},
            },
            "rooms": {"general": {"messages": {
                "m1": {"uid": "d", "text": "Selling my old mechanics textbook, message me", "createdAt": 5},
                "m2": {"uid": "d", "text": "Selling my old mechanics textbook!! message me", "createdAt": 6},
            }}},
        }
        items = items_from_export(export)
        self.assertEqual([i["id"] for i in items], ["p1", "p2", "p3", "m1", "m2"])
        flags = {f["targetId"]: f for f in scan(self.model, items, threshold=0.6)}
        self.assertIn("p2", flags)
        self.assertIn("model", flags["p2"]["reasons"])
        self.assertIn("duplicate", flags["m2"]["reasons"])
        self.assertNotIn("p1", flags)
        self.assertNotIn("p3", flags)  # hidden already
        for f in flags.values():
            self.assertTrue(0 <= f["score"] <= 100)
            self.assertIn(f["kind"], ("chat", "post"))

    def test_near_duplicates_ignores_short_texts(self):
        self.assertEqual(near_duplicates(["ok", "ok", "ok"]), {})
        self.assertEqual(near_duplicates(["Is the lab open on Sunday afternoon?", "Is the lab open on Sunday afternoon??"]), {1: 0})

    def test_labels_from_moderator_decisions(self):
        rows = labels_from_export({"autoFlags": {
            "post_a": {"text": "spammy", "resolution": {"outcome": "actioned"}},
            "post_b": {"text": "fine", "resolution": {"outcome": "dismissed"}},
            "post_c": {"text": "open"},
        }})
        self.assertEqual(rows, [("spam", "spammy"), ("ham", "fine")])

    def test_scan_output_round_trips_as_json(self):
        with tempfile.TemporaryDirectory() as d:
            p = Path(d) / "flags.json"
            p.write_text(json.dumps({"flags": scan(self.model, [])}))
            self.assertEqual(json.loads(p.read_text()), {"flags": []})


if __name__ == "__main__":
    unittest.main()
