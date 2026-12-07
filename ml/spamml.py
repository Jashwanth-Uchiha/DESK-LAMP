"""Spam and duplicate detection for Desk Lamp (M7).

Flags for human review only. Nothing here writes to the database: scan.py writes a
flags.json that a moderator imports in Moderation > Flagged, where every flag still
waits for a person to decide.
"""
from __future__ import annotations

import csv
import json
import re
from pathlib import Path

from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import confusion_matrix, precision_recall_fscore_support
from sklearn.metrics.pairwise import cosine_similarity
from sklearn.model_selection import StratifiedKFold, cross_val_predict
from sklearn.pipeline import FeatureUnion, Pipeline

ID_RE = re.compile(r"^[-_A-Za-z0-9]{1,40}$")
FEEDS = (("chat", ("rooms", "general", "messages")), ("post", ("posts",)))


def load_labeled(path: str | Path) -> tuple[list[str], list[int]]:
    """CSV with columns label (spam|ham) and text. Returns texts and labels (1 = spam)."""
    texts, labels = [], []
    with open(path, newline="", encoding="utf-8") as f:
        for row in csv.DictReader(f):
            label = (row.get("label") or "").strip().lower()
            text = (row.get("text") or "").strip()
            if label in ("spam", "ham") and text:
                texts.append(text)
                labels.append(1 if label == "spam" else 0)
    return texts, labels


def build_model() -> Pipeline:
    """Word and character n-gram TF-IDF into a class-balanced logistic regression."""
    features = FeatureUnion([
        ("words", TfidfVectorizer(lowercase=True, ngram_range=(1, 2), min_df=1, sublinear_tf=True)),
        ("chars", TfidfVectorizer(lowercase=True, analyzer="char_wb", ngram_range=(3, 5), min_df=1, sublinear_tf=True)),
    ])
    return Pipeline([
        ("features", features),
        ("clf", LogisticRegression(class_weight="balanced", max_iter=2000, C=4.0)),
    ])


def evaluate(texts: list[str], labels: list[int], threshold: float = 0.5, folds: int = 5, seed: int = 7) -> dict:
    """Stratified k-fold cross-validation. Returns precision/recall/F1 for the spam class."""
    cv = StratifiedKFold(n_splits=folds, shuffle=True, random_state=seed)
    proba = cross_val_predict(build_model(), texts, labels, cv=cv, method="predict_proba")[:, 1]
    pred = [1 if p >= threshold else 0 for p in proba]
    p, r, f1, _ = precision_recall_fscore_support(labels, pred, average="binary", zero_division=0)
    tn, fp, fn, tp = confusion_matrix(labels, pred, labels=[0, 1]).ravel()
    mistakes = [
        {"text": t, "label": "spam" if y else "ham", "spam_probability": round(float(q), 3)}
        for t, y, q, yhat in zip(texts, labels, proba, pred) if y != yhat
    ]
    return {
        "examples": len(texts), "spam": int(sum(labels)), "threshold": threshold, "folds": folds,
        "precision": round(float(p), 3), "recall": round(float(r), 3), "f1": round(float(f1), 3),
        "confusion": {"true_ham": int(tn), "false_spam": int(fp), "missed_spam": int(fn), "true_spam": int(tp)},
        "mistakes": mistakes,
    }


def items_from_export(data: dict) -> list[dict]:
    """Chat messages and posts from a Realtime Database JSON export (the whole database)."""
    items = []
    for kind, path in FEEDS:
        node = data
        for key in path:
            node = node.get(key, {}) if isinstance(node, dict) else {}
        if not isinstance(node, dict):
            continue
        for item_id, v in node.items():
            if not (isinstance(v, dict) and isinstance(v.get("text"), str) and ID_RE.match(str(item_id))):
                continue
            items.append({
                "kind": kind, "id": str(item_id), "text": v["text"],
                "createdAt": v.get("createdAt") if isinstance(v.get("createdAt"), (int, float)) else 0,
                "hidden": bool(v.get("hidden")),
            })
    items.sort(key=lambda i: i["createdAt"])
    return items


def near_duplicates(texts: list[str], threshold: float = 0.9, min_length: int = 20) -> dict[int, int]:
    """For each text that closely repeats an EARLIER one, the index of that earlier text."""
    if len(texts) < 2:
        return {}
    # No IDF: with few texts, IDF would down-weight exactly the n-grams two copies share.
    vec = TfidfVectorizer(analyzer="char_wb", ngram_range=(3, 5), lowercase=True, use_idf=False)
    try:
        m = vec.fit_transform(texts)
    except ValueError:  # all empty
        return {}
    sims = cosine_similarity(m)
    out = {}
    for i in range(1, len(texts)):
        if len(texts[i].strip()) < min_length:
            continue
        j = max(range(i), key=lambda k: sims[i, k])
        if sims[i, j] >= threshold:
            out[i] = j
    return out


def scan(model: Pipeline, items: list[dict], threshold: float = 0.7, dup_threshold: float = 0.9) -> list[dict]:
    """Flags in the shape Moderation > Flagged imports. Hidden items are skipped."""
    visible = [i for i in items if not i["hidden"]]
    if not visible:
        return []
    texts = [i["text"] for i in visible]
    proba = model.predict_proba(texts)[:, 1]
    dups = near_duplicates(texts, dup_threshold)
    flags = []
    for idx, item in enumerate(visible):
        reasons, score = [], 0
        if proba[idx] >= threshold:
            reasons.append("model")
            score = proba[idx] * 100
        if idx in dups:
            reasons.append("duplicate")
            score = max(score, 60)
        if reasons:
            flags.append({"kind": item["kind"], "targetId": item["id"], "score": int(round(score)), "reasons": reasons})
    flags.sort(key=lambda f: -f["score"])
    return flags


def labels_from_export(data: dict) -> list[tuple[str, str]]:
    """Moderator decisions on flags, as training rows: actioned = spam, marked fine = ham."""
    rows = []
    for flag in (data.get("autoFlags") or {}).values():
        if not isinstance(flag, dict) or not isinstance(flag.get("text"), str):
            continue
        outcome = (flag.get("resolution") or {}).get("outcome")
        if outcome == "actioned":
            rows.append(("spam", flag["text"]))
        elif outcome == "dismissed":
            rows.append(("ham", flag["text"]))
    return rows


def read_json(path: str | Path) -> dict:
    with open(path, encoding="utf-8") as f:
        return json.load(f)
