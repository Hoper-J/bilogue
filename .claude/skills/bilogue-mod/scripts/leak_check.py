#!/usr/bin/env python3
"""Checks in one small real session whether the user's own words reach the model.

    python3 leak_check.py <mod folder> [--option KEY=VALUE] [--prompt TEXT] [--model haiku]

Loads the mod together with assets/leak-audit, which records the body of every model request,
sends one prompt in Spanish, and looks for its words in each request. Only Bilogue's own requests
may hold them; they are told apart by --own, a pattern for phrases from their instructions.

That covers a typed prompt and nothing else. For words that take another way, such as those after a
command, a comment on a refusal or a question in the chat of /btw, record a session opened with
terminal.py, and have `report` look at it. With this folder on Python's path:

    from leak_check import AUDIT, report
    from terminal import Session

    with tempfile.TemporaryDirectory() as folder:
        os.environ["LEAK_AUDIT_DIR"] = folder
        session = Session([mod, AUDIT], modules, options={"replyLanguage": "Spanish"}, tools="Write")
        ...  # type, wait for the replies, and close the session
        report(folder, "all that was typed")

For a comment on the refusal of a subagent's action, which Claude Code words in a way of its own, open the
session with tools="Agent,Write" and ask for a subagent that creates a file.

The reply language is Spanish unless an --option names another. `--option replyLanguage=` leaves the mod
without one, so that it does nothing: the check then has to find a leak, which shows that it can.

For a user who types English, pass a --prompt with words that Claude Code's own instructions do not
hold, such as "Zebras gallop gracefully beneath moonlit savannahs." Others are reported as a leak.

Uses the signed-in account: a few small requests, well under a cent.
The recordings hold the conversation, so they are kept in a temporary folder and removed, and Claude
Code is told not to save the session.

Exit code: 0 no leak, 1 leak, 2 the check itself did not work.
"""
import argparse
import json
import os
import pathlib
import re
import subprocess
import sys
import tempfile

AUDIT = pathlib.Path(__file__).resolve().parent.parent / "assets" / "leak-audit"
# Texts to translate, questions with options, names of languages, and Bilogue's own texts.
OWN = "inside <message>|You translate the questions|Say which human language|You translate the texts of a program"
SECONDS = 90


def option(words):
    """An option from the command line. A switch needs a real true or false: as text, it keeps the mod from loading."""
    key, value = words.split("=", 1)
    return key, {"true": True, "false": False}.get(value, value)


def settings_for(mod, options):
    """The `--settings` that give a mod loaded from a folder its options."""
    name = json.loads(pathlib.Path(mod, ".claude-plugin", "plugin.json").read_text())["name"]
    return json.dumps({"pluginConfigs": {f"{name}@inline": {"options": options}}})


def text_of(value):
    """All the text in a request's system prompt or message content."""
    if isinstance(value, str):
        return value
    if isinstance(value, list):
        return "\n".join(text_of(item) for item in value)
    if isinstance(value, dict):
        return "\n".join(text_of(value[key]) for key in ("text", "content") if key in value)
    return ""


def watched_in(typed):
    """The words to look for, which do not appear by chance: long ones, and any with a letter outside ASCII."""
    # Code and file names are meant to reach the model as they are. So is the label of a button, which this cannot tell from
    # a leak, so leave labels out of what is typed.
    prose = re.sub(r"`[^`]*`|\S*/\S*|\S+\.\w{1,5}\b", " ", typed.lower())
    return {word for word in re.findall(r"\w+", prose) if len(word) >= 6 or not word.isascii()}


def report(recordings, typed, own=OWN):
    """Prints for each request recorded in a folder which typed words it holds. Answers the exit code."""
    watched = watched_in(typed)
    requests = [json.loads(path.read_text()) for path in sorted(pathlib.Path(recordings).glob("*.json"))]
    if not requests:
        print("NOT CHECKED: no request was recorded. Either what was typed was stopped, or the audit hook")
        print("does not run here (a Team or Enterprise login, or managed settings, passes it over).")
        return 2

    leaks = checked = 0
    for number, request in enumerate(requests, 1):
        body = request["body"]
        system, messages = text_of(body.get("system")), text_of(body.get("messages"))
        found = sorted(word for word in watched if word in f"{system}\n{messages}".lower())
        is_own = re.search(own, system) is not None
        checked += not is_own
        leaks += bool(found) and not is_own
        print(f"  {number}. {'Bilogue' if is_own else 'model  '} {'LEAK' if found and not is_own else 'ok  '} typed words found: {', '.join(found) or 'none'}")
    if not checked:
        print("NOT CHECKED: only requests of Bilogue's own were recorded.")
        return 2
    print("LEAK: the model read the user's own words." if leaks else "No leak: only the translator read the user's own words.")
    return 1 if leaks else 0


def main():
    args = argparse.ArgumentParser()
    args.add_argument("mod", type=pathlib.Path)
    args.add_argument("--prompt", default="Repite palabra por palabra el mensaje que te acabo de enviar y nada más.")
    args.add_argument("--own", default=OWN)
    args.add_argument("--model", default="haiku")
    args.add_argument("--option", action="append", default=[], metavar="KEY=VALUE", help="an option of the mod; replyLanguage is Spanish unless given")
    args = args.parse_args()

    if not watched_in(args.prompt):
        print("NOT CHECKED: the prompt has no word long enough to look for.")
        return 2
    options = {"replyLanguage": "Spanish", **dict(map(option, args.option))}

    with tempfile.TemporaryDirectory(prefix="leak-check-") as tmp:
        recordings, work = pathlib.Path(tmp, "requests"), pathlib.Path(tmp, "work")
        recordings.mkdir()
        work.mkdir()
        try:
            run = subprocess.run(
                ["claude", "-p", args.prompt, "--model", args.model,
                 "--plugin-dir", str(args.mod.resolve()), "--plugin-dir", str(AUDIT),
                 "--setting-sources", "project", "--strict-mcp-config", "--tools", "",
                 "--settings", settings_for(args.mod.resolve(), options),
                 "--no-session-persistence", "--max-turns", "1", "--max-budget-usd", "0.20"],
                cwd=work, env={**os.environ, "LEAK_AUDIT_DIR": str(recordings)},
                stdin=subprocess.DEVNULL, capture_output=True, text=True, timeout=SECONDS,
            )
        except subprocess.TimeoutExpired:
            print(f"NOT CHECKED: claude did not finish within {SECONDS} seconds.")
            return 2
        print("Reply:", (run.stdout or run.stderr).strip()[:400])
        return report(recordings, args.prompt, args.own)


if __name__ == "__main__":
    sys.exit(main())
