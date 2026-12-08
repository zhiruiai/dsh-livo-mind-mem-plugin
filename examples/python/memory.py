"""A local, structured memory policy for a conversational role.

The caller authenticates participant IDs, supplies the full human audience,
extracts the subject and slot, and decides what the current turn requests.
Decisions are for the trusted dialogue controller. In particular, "adapt"
allows a behavioral adjustment but does not authorize quoting the evidence.
"""

import hashlib
import json
import re
import sqlite3
import unicodedata
from itertools import groupby


def _text(name, value):
    if not isinstance(value, str) or not value.strip():
        raise ValueError(f"{name} must be a non-empty string")
    return value


def _time(name, value):
    if type(value) is not int or not -(2**63) <= value < 2**63:
        raise ValueError(f"{name} must be a signed 64-bit integer")
    return value


def _audience(people):
    if isinstance(people, (str, bytes)):
        raise ValueError("audience must be a collection of participant IDs")
    members = sorted({_text("participant", p) for p in people})
    if not members:
        raise ValueError("audience must contain at least one participant")
    return members


def _digest(parts):
    encoded = json.dumps(parts, ensure_ascii=False, separators=(",", ":"))
    return hashlib.sha256(encoded.encode("utf-8")).hexdigest()


def _decision(action, reason, value=None, ids=()):
    return dict(action=action, value=value, evidence_ids=list(ids), reason=reason)


_WORDS = re.compile(r"[\u3400-\u4dbf\u4e00-\u9fff]+|[a-z0-9]+")
_STOP = frozenset("a an and are as at be do for from i in is it me my of on or the to you".split())


def _terms(text):
    terms = set()
    for word in _WORDS.findall(unicodedata.normalize("NFKC", text).casefold()):
        if word.isascii():
            if word not in _STOP:
                terms.add(word)
        else:
            terms.update(word[i:i + 2] for i in range(len(word) - 1))
    return terms


def _resolve(rows, members):
    # The latest assertions have equal precedence. Combining their permissions
    # could widen a restriction. Require all to allow this audience.
    if not rows or any(not members.issubset(json.loads(r["audience"])) for r in rows):
        return _decision("skip", "no_usable_evidence")
    ids = [r["event_id"] for r in rows]
    if len({r["value"] for r in rows}) != 1:
        return _decision("clarify", "conflicting_evidence", ids=ids)
    action = "adapt" if any(r["mode"] == "adapt" for r in rows) else "explicit"
    return _decision(action, "supported_memory", rows[0]["value"], ids)


class Memory:
    """SQLite store. Timestamps use one caller-defined integer time scale."""

    def __init__(self, path):
        self._db = sqlite3.connect(path, timeout=10)
        self._db.row_factory = sqlite3.Row
        self._db.execute("PRAGMA secure_delete=ON")
        self._db.executescript("""
            CREATE TABLE IF NOT EXISTS receipts (
                event_id TEXT PRIMARY KEY, digest TEXT
            );
            CREATE TABLE IF NOT EXISTS assertions (
                event_id TEXT PRIMARY KEY,
                role TEXT NOT NULL, subject TEXT NOT NULL, slot TEXT NOT NULL,
                speaker TEXT NOT NULL, value TEXT NOT NULL, evidence TEXT NOT NULL,
                audience TEXT NOT NULL, mode TEXT NOT NULL,
                recorded INTEGER NOT NULL, effective INTEGER NOT NULL
            );
            CREATE INDEX IF NOT EXISTS assertion_lookup
                ON assertions(role, subject, slot, effective DESC, recorded);
            CREATE TABLE IF NOT EXISTS erasures (
                role TEXT NOT NULL, subject TEXT NOT NULL, slot TEXT NOT NULL,
                cutoff INTEGER NOT NULL, PRIMARY KEY (role, subject, slot)
            );
        """)

    def close(self):
        self._db.close()

    def _new_event(self, event_id, digest):
        """Call within an immediate transaction, before recording any changes."""
        row = self._db.execute(
            "SELECT digest FROM receipts WHERE event_id = ?", (event_id,)
        ).fetchone()
        if row is None:
            self._db.execute("INSERT INTO receipts VALUES (?, ?)", (event_id, digest))
            return True
        if row["digest"] is not None and row["digest"] != digest:
            raise ValueError(f"event ID {event_id!r} already has a different payload")
        return False

    def remember(self, event_id, *, role, subject, key, value, speaker, audience,
                 evidence, at, mode="explicit", effective_at=None):
        """Store a first-person assertion. Return True only for a new live record.

        Each slot has one effective value at a time. Record a correction with
        a later effective time. A backdated assertion uses effective_at. Equal
        effective times with distinct values represent unresolved disagreement.
        """
        parts = [_text("event_id", event_id), _text("role", role),
                 _text("subject", subject), _text("key", key)]
        _text("speaker", speaker)
        _text("value", value)
        _text("evidence", evidence)
        _time("at", at)
        effective = at if effective_at is None else _time("effective_at", effective_at)
        members = _audience(audience)
        if mode not in ("explicit", "adapt"):
            raise ValueError("mode must be explicit or adapt")
        if speaker != subject or subject not in members:
            return False
        digest = _digest(["remember", *parts, value, speaker, members, evidence,
                          at, mode, effective])
        with self._db:
            self._db.execute("BEGIN IMMEDIATE")
            if not self._new_event(event_id, digest):
                return False
            erasure = self._db.execute("""
                SELECT cutoff FROM erasures WHERE role=? AND subject=? AND slot=?
            """, (role, subject, key)).fetchone()
            if erasure is not None and at <= erasure["cutoff"]:
                self._db.execute("UPDATE receipts SET digest=NULL WHERE event_id=?", (event_id,))
                return False
            self._db.execute("""
                INSERT INTO assertions
                    (event_id, role, subject, slot, speaker, value, evidence,
                     audience, mode, recorded, effective)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """, (event_id, role, subject, key, speaker, value, evidence,
                  json.dumps(members), mode, at, effective))
        return True

    def forget(self, event_id, *, role, subject, key, speaker, at):
        """Remove slot evidence recorded through at, including delayed replays.

        A subsequent, independently recorded assertion can repopulate the slot.
        Erasure applies to historical reads as well as present-day decisions.
        """
        params = (_text("role", role), _text("subject", subject), _text("key", key))
        _text("event_id", event_id)
        _text("speaker", speaker)
        _time("at", at)
        if speaker != subject:
            return False
        digest = _digest(["forget", event_id, *params, speaker, at])
        with self._db:
            self._db.execute("BEGIN IMMEDIATE")
            if not self._new_event(event_id, digest):
                return False
            self._db.execute("""
                INSERT INTO erasures VALUES (?, ?, ?, ?)
                ON CONFLICT(role, subject, slot) DO UPDATE
                    SET cutoff=MAX(cutoff, excluded.cutoff)
            """, (*params, at))
            rows = self._db.execute("""
                SELECT event_id FROM assertions
                WHERE role=? AND subject=? AND slot=? AND recorded<=?
            """, (*params, at)).fetchall()
            self._db.executemany(
                "UPDATE receipts SET digest=NULL WHERE event_id=?",
                [(r["event_id"],) for r in rows],
            )
            self._db.execute("""
                DELETE FROM assertions
                WHERE role=? AND subject=? AND slot=? AND recorded<=?
            """, (*params, at))
        return True

    def _active_slots(self, role, subject, key, at, as_of):
        # One SQLite statement supplies a consistent snapshot, even across
        # concurrent corrections. Retain all ties when taking the newest state.
        query = """
            WITH ranked AS (
                SELECT slot, event_id, evidence, audience, value, mode,
                       DENSE_RANK() OVER (PARTITION BY slot ORDER BY effective DESC) AS rank
                FROM assertions WHERE role=? AND subject=? AND recorded<=? AND effective<=?
        """
        params = [role, subject, at, as_of]
        if key is not None:
            query += " AND slot=?"
            params.append(key)
        query += ") SELECT * FROM ranked WHERE rank=1 ORDER BY slot, event_id"
        return self._db.execute(query, params).fetchall()

    def decide(self, *, role, subject, key, audience, at, instruction=None, as_of=None):
        """Resolve one requested slot for a present audience.

        'at' limits what has been recorded. 'as_of' specifies when the state
        applies. A per-turn instruction comes from the trusted current turn,
        bypasses recall, and is never persisted by this method.
        """
        _text("role", role)
        _text("subject", subject)
        _text("key", key)
        members = set(_audience(audience))
        _time("at", at)
        effective = at if as_of is None else _time("as_of", as_of)
        if instruction is not None:
            return _decision("explicit", "current_instruction", _text("instruction", instruction))
        if subject not in members:
            return _decision("skip", "no_usable_evidence")
        return _resolve(self._active_slots(role, subject, key, at, effective), members)

    def recall(self, *, role, subject, audience, at, utterance, instruction=None, as_of=None):
        """Match utterance to current authorized slots by lexical overlap.

        Compare against each slot name or evidence quote independently. Require
        at least 60% query coverage and two shared terms for multi-term queries.
        If two slots are within ten percentage points, request clarification.
        """
        _text("role", role)
        _text("subject", subject)
        _time("at", at)
        effective = at if as_of is None else _time("as_of", as_of)
        members = set(_audience(audience))
        if instruction is not None:
            return _decision("explicit", "current_instruction", _text("instruction", instruction))
        query = _terms(_text("utterance", utterance))
        empty = _decision("skip", "no_usable_evidence")
        if subject not in members or not query:
            return empty
        matches = []
        rows = self._active_slots(role, subject, None, at, effective)
        for slot, group in groupby(rows, key=lambda r: r["slot"]):
            assertions = list(group)
            decision = _resolve(assertions, members)
            if decision["action"] == "skip":
                continue
            texts = [slot, *(r["evidence"] for r in assertions)]
            hits = max(len(query & _terms(text)) for text in texts)
            if hits >= min(2, len(query)) and 5 * hits >= 3 * len(query):
                matches.append((hits, decision))
        if not matches:
            return empty
        best = max(hits for hits, _ in matches)
        tied = [d for hits, d in matches if 10 * (best - hits) <= len(query)]
        if len(tied) > 1:
            return _decision("clarify", "ambiguous_topic",
                             ids=[i for decision in tied for i in decision["evidence_ids"]])
        return tied[0]
