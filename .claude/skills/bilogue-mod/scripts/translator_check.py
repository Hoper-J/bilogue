#!/usr/bin/env python3
"""Runs sample texts through a mod's own translator and lists every answer that looks wrong.

    python3 translator_check.py <mod folder> [--prompt-translator sonnet] [--reply-translator MODEL] [--times 1] [--only WORDS] [--judge opus]

The mod's code checks neither whether an answer is in its target language nor whether paths, links and
quotations are as they should be. So run this after changing the translator's instructions, when a model
has a new version, or before recommending another translator.
The samples are in assets/translator-check/samples.json. Those to the user are for a Chinese reader,
unless a sample names another language.

A sample can ask for more than a translation: what has to stay (keeps), what must not be there (gone),
and what has to be said (says, a pattern). It can also come with what was said before it.

That says little about the meaning, so a second model, the judge, reads all answers and names those that
change it. The wrong translations in mistakes.json are planted among them, and the result tells how many of
those the judge found. Read what it objects to yourself: it can be wrong as well.

Uses the signed-in account: about 220 small requests for each time, and a handful of
larger ones to the judge, in about a minute.

Exit code: 0 all right, 1 something to look at, 2 the check itself did not work.
"""
import argparse
import json
import os
import pathlib
import re
import shutil
import subprocess
import sys
import tempfile

CHECK = pathlib.Path(__file__).resolve().parent.parent / "assets" / "translator-check"
NEEDED = ("translator.ts", "protect.ts", "fences.ts", "writing-systems.ts", "dialog.ts", "answers.ts", "split.ts")
# Unless a sample names another one.
LANGUAGE = {"to the model": "English", "to the user": "简体中文", "questions to the user": "简体中文"}


def words(text):
    return re.findall(r"[^\W\d_]+", text.lower())


def flaw(group, kind, sample, said):
    """What looks wrong with an answer, or None."""
    if "failed" in said:
        return said["failed"]
    if kind == "left as they are":
        return None if said["isLeft"] else "changed"
    for one in sample.get("keeps", []):
        if one not in said["text"]:
            return f"lost {one}"
    for one in sample.get("gone", []):
        if one in said["text"]:
            return f"holds {one}"
    if not re.search(sample.get("says", ""), said["text"], re.IGNORECASE):
        return f"does not say {sample['says']}"
    if kind.startswith("keeping"):
        return None
    if said["isLeft"]:
        return "not translated"
    if "to" in sample or "dialog" in sample:
        return None
    text = sample["text"]
    if group == "to the user":
        return "another writing system is left" if re.search(r"[\u3040-\u30ff\uac00-\ud7af]", said["text"]) else None
    if re.search(r"[^\u0000-\u024f\u2000-\u206f]", said["text"]):
        return "another writing system is left"
    before, after = set(words(text)), words(said["text"])
    is_latin = not re.search(r"[^\u0000-\u024f\u2000-\u206f]", text)
    return "hardly changed" if is_latin and len(after) > 1 and sum(w in before for w in after) >= len(after) * 0.7 else None


def main():
    args = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    args.add_argument("mod", type=pathlib.Path)
    args.add_argument("--prompt-translator", default="sonnet", metavar="MODEL", help="as the setting: for what the user writes")
    args.add_argument("--reply-translator", metavar="MODEL", help="as the setting: for what the user reads; without it haiku for replies and sonnet for questions")
    args.add_argument("--times", type=int, default=1, help="how often to ask for each sample")
    args.add_argument("--only", default="", metavar="WORDS", help='only the samples whose group and kind hold these words, such as "to the model, translated"')
    args.add_argument("--judge", default="opus", metavar="MODEL", help="the model that looks for changed meaning, or '' for none")
    args = args.parse_args()

    mistakes = json.loads((CHECK / "mistakes.json").read_text()) if args.judge else []
    samples = json.loads((CHECK / "samples.json").read_text())
    # As in the mod: the user decides by a question, so it goes to Sonnet unless a reply translator is named.
    translator = {"to the model": args.prompt_translator, "to another prompt language": args.prompt_translator,
                  "to the user": args.reply_translator or "haiku", "questions to the user": args.reply_translator or "sonnet"}
    asks = [(group, kind, one if isinstance(one, dict) else {"text": one})
            for group, kinds in samples.items() for kind, ones in kinds.items() if args.only in f"{group}, {kind}" for one in ones for _ in range(args.times)]

    with tempfile.TemporaryDirectory(prefix="translator-check-") as tmp:
        mod, work = pathlib.Path(tmp, "mod"), pathlib.Path(tmp, "work")
        shutil.copytree(CHECK, mod, ignore=shutil.ignore_patterns("types", "tsconfig.json"))
        work.mkdir()
        for name in NEEDED:
            shutil.copy(args.mod / "hooks" / name, mod / "hooks" / name)
        wanted = [{"to": LANGUAGE.get(g), "translator": translator[g], **s} for g, _, s in asks]
        pathlib.Path(tmp, "asks.json").write_text(json.dumps({"asks": wanted, "judge": args.judge, "mistakes": mistakes}))
        seconds = 120 * args.times + 60
        try:
            run = subprocess.run(
                ["claude", "-p", "go", "--model", "haiku", "--plugin-dir", str(mod), "--setting-sources", "project",
                 "--strict-mcp-config", "--tools", "", "--no-session-persistence", "--max-turns", "1", "--max-budget-usd", "2"],
                cwd=work, env={**os.environ, "TRANSLATOR_CHECK_DIR": tmp}, stdin=subprocess.DEVNULL,
                capture_output=True, text=True, timeout=seconds,
            )
        except subprocess.TimeoutExpired:
            print(f"NOT CHECKED: claude did not finish within {seconds} seconds.")
            return 2
        answers = pathlib.Path(tmp, "said.json")
        if not answers.exists():
            print("NOT CHECKED: the samples did not run.\n" + (run.stdout + run.stderr).strip()[:600])
            return 2
        result = json.loads(answers.read_text())
        said = result["said"]

    wrong, count = [], {}
    for (group, kind, sample), one in zip(asks, said):
        what = flaw(group, kind, sample, one)
        right, total = count.get((group, kind), (0, 0))
        count[group, kind] = (right + (what is None), total + 1)
        if what:
            wrong.append(f"  {group}: {what}: {sample.get('text') or sample['dialog']['question']}  ->  {one.get('text', '')}")
    for (group, kind), (right, total) in count.items():
        print(f"{group} ({translator[group]}), {kind}: {right} of {total}")
    missed = []
    if "objections" in result:
        why = {one["n"]: one["why"] for one in result["objections"]}
        missed = [one for n, one in enumerate(mistakes, len(asks)) if n not in why]
        doubted = [n for n in sorted(why) if n < len(asks)]
        wrong += [f"  the judge: {why[n]}: {asks[n][2].get('text') or asks[n][2]['dialog']['question']}  ->  {said[n].get('text', '')}" for n in doubted]
        print(f"meaning, judged by {args.judge}: objects to {len(doubted)} of {len(asks)}; found {len(mistakes) - len(missed)} of {len(mistakes)} planted mistakes")
    if wrong:
        print("Look at these:\n" + "\n".join(wrong))
    if missed:
        print("Planted mistakes that the judge missed:\n" + "\n".join(f"  {one['original']}  ->  {one['translation']}" for one in missed))
    if "unjudged" in result:
        print(f"NOT JUDGED: nobody has looked at the meaning. {result['unjudged']}")
        return 2
    return 1 if wrong or missed else 0


if __name__ == "__main__":
    sys.exit(main())
