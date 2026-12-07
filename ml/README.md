# Spam model (optional, Milestone 7)

A small Python + scikit-learn model that finds likely spam and near-duplicate messages in
Desk Lamp. It **only flags things for a moderator to review**. It never hides, deletes or
mutes anything, and it never writes to the database itself.

The website does not need this folder. Without it, moderators still get flags from the app
(scored when a message is sent, and from **Moderation → Flagged → Scan recent**). The model
is a second opinion you can run now and then.

## Why it runs offline

Desk Lamp is on Firebase's free Spark plan, which has no server code (Cloud Functions need
the Blaze plan). So the model runs on a moderator's or admin's computer against a database
export, and the results go back through the app, where the security rules check them like
any other moderator action.

## Use it

```bash
python -m venv .venv && source .venv/bin/activate     # Windows: .venv\Scripts\activate
pip install -r ml/requirements.txt
python ml/train.py                                    # prints the evaluation, saves ml/model.joblib
```

Then, every so often:

1. Firebase console → Realtime Database → ⋮ → **Export JSON**.
2. `python ml/scan.py path/to/export.json --out flags.json`
3. In Desk Lamp: **Moderation → Flagged → Import model results**, pick `flags.json`.
4. Review each flag: Looks fine, Hide, Delete or Mute author.
5. Delete the export and `flags.json` afterwards. They contain everyone's messages.

Only the newest 200 messages and 200 posts can be imported; older ones are skipped and
the app says how many.

### Make it better with your own decisions

Every "Looks fine" and every action on a flag is a labelled example.

```bash
python ml/export_labels.py path/to/export.json --out ml/data/labels_from_moderators.csv
python ml/train.py --extra ml/data/labels_from_moderators.csv
```

`ml/.gitignore` keeps that CSV, the model, exports and `flags.json` out of git, because they
hold real students' messages.

## How it works

* **Spam:** word 1–2-grams and character 3–5-grams (TF-IDF) into a class-balanced logistic
  regression. A message is flagged when its spam probability is at least 0.7 (`--threshold`).
* **Duplicates:** character n-gram cosine similarity against earlier messages; 0.9 or more
  is a repeat (`--duplicate-threshold`). Texts under 20 characters ("thanks", "ok") are never
  duplicates.
* Output: `{"flags": [{"kind": "chat"|"post", "targetId", "score": 0-100, "reasons": [...]}]}`.

## Evaluation

Run with `python ml/train.py` (5-fold stratified cross-validation, threshold 0.5).

| Data | Result |
|---|---|
| `data/seed_messages.csv`: 105 messages (60 normal, 45 spam), written for this project | precision 1.00, recall 1.00 |
| `data/hard_cases.csv`: 12 tricky messages, never trained on | 7 of 12 right |

Mistakes on the hard cases:

* "Join our coding club channel…" and "Selling my cycle…, whatsapp me" were called spam.
  Club promotions and small sales look a lot like spam.
* "hey bro check this out… tinyurl.com/…", "selling previous internal answer keys, ping me"
  and "I made 40k last month with this one simple trick" were missed. Casual spam without
  the usual phrases gets through.

## Limits (read before relying on it)

* **The perfect cross-validation score means nothing about real use.** The seed data is
  small and written by hand, so spam and normal messages are easy to tell apart. The hard
  cases show what happens on realistic messages: about 6 in 10 right. Expect false flags
  and misses until it is retrained on your moderators' decisions.
* **English only.** Hinglish, Telugu, Hindi and other languages are scored poorly.
* **It can be gamed.** Spelling tricks ("fr33 m0ney"), images and new link shorteners get
  past it. Reports from students remain the main signal.
* **Flags are a to-do list, not a verdict.** A flag never affects the student until a
  moderator acts, and every action is in the audit log.
* **Privacy.** Exports contain all messages. Keep them on your own machine, don't upload them
  to other services, and delete them when you're done.
* Recommendations and semantic search are not part of this milestone.
