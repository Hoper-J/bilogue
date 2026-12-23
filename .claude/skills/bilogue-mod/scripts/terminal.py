#!/usr/bin/env python3
"""Opens a real Claude Code session with a mod in a terminal and prints the screen each time it changes.

    npm install --prefix <temp folder> @xterm/headless
    python3 terminal.py <mod folder> --modules <temp folder>/node_modules [--option replyLanguage=Spanish] "a prompt" ["another" ...]

Run it from a folder whose trust question was answered before. It uses the signed-in account,
and its session file is kept as for any other session. For anything the command line does
not cover, such as pasting or answering a permission prompt, import Session and write the steps.
"""
import argparse
import base64
import fcntl
import json
import os
import pathlib
import pty
import re
import select
import signal
import struct
import subprocess
import termios
import time
import uuid

from leak_check import option, settings_for

RENDERER = pathlib.Path(__file__).resolve().parent / "terminal_render.js"


class Session:
    def __init__(self, plugins, modules, classic=False, tools="", model="haiku", cols=110, rows=40, options=None, mode="manual", resume=None, extra=()):
        self.id, self.rows, self.count, self.buffer = resume or str(uuid.uuid4()), rows, 0, b""
        argv = ["claude", "--model", model, "--resume" if resume else "--session-id", self.id, "--setting-sources", "project",
                "--strict-mcp-config", "--permission-mode", mode, "--tools", tools, *extra]
        if options:
            # Only the first mod: the others, such as an observer, have no options.
            argv += ["--settings", settings_for(plugins[0], options)]
        for plugin in plugins:
            argv += ["--plugin-dir", str(plugin)]
        self.node = subprocess.Popen(["node", str(RENDERER), str(cols), str(rows)], stdin=subprocess.PIPE,
                                     stdout=subprocess.PIPE, env={**os.environ, "NODE_PATH": str(modules)})
        self.pid, self.fd = pty.fork()
        if self.pid == 0:
            os.environ.pop("DEBUG", None)
            os.environ.update({"TERM": "xterm-256color", **({"CLAUDE_CODE_NO_FLICKER": "0"} if classic else {})})
            os.execvp(argv[0], argv)
        fcntl.ioctl(self.fd, termios.TIOCSWINSZ, struct.pack("HHHH", rows, cols, 0, 0))

    def _tell(self, message):
        self.node.stdin.write((json.dumps(message) + "\n").encode())
        self.node.stdin.flush()

    def _heard(self):
        """Passes the terminal's own answers on to the session, and returns a finished snapshot."""
        self.buffer += os.read(self.node.stdout.fileno(), 1 << 20)
        snap = None
        while b"\n" in self.buffer:
            line, self.buffer = self.buffer.split(b"\n", 1)
            message = json.loads(line)
            if "reply" in message:
                os.write(self.fd, base64.b64decode(message["reply"]))
            else:
                snap = message
        return snap

    def pump(self, seconds):
        end = time.time() + seconds
        while (left := end - time.time()) > 0:
            ready, _, _ = select.select([self.fd, self.node.stdout], [], [], min(left, 0.1))
            if self.fd in ready:
                try:
                    data = os.read(self.fd, 65536)
                except OSError:
                    return
                self._tell({"data": base64.b64encode(data).decode()})
            if self.node.stdout in ready:
                self._heard()

    def snap(self):
        """All lines the terminal holds, those scrolled away included, and where the view starts."""
        self.count += 1
        self._tell({"snap": self.count})
        while True:
            got = self._heard()
            if got and got["snap"] == self.count:
                return got

    def screen(self):
        got = self.snap()
        return "\n".join(got["lines"][got["top"]:got["top"] + self.rows])

    def wait(self, pattern, seconds):
        end = time.time() + seconds
        while time.time() < end:
            self.pump(0.25)
            if re.search(pattern, self.screen()):
                return True
        return False

    def type(self, text):
        os.write(self.fd, text.encode())
        self.pump(0.3)

    def paste(self, text):
        self.type(f"\x1b[200~{text}\x1b[201~")

    def say(self, text):
        # Enter right after the text reads as part of a paste, and the prompt is then not sent.
        self.type(text)
        self.pump(0.8)
        for _ in range(3):
            self.type("\r")
            if self.wait(r"esc to interrupt|done \d+:|Do you want|enter to select", 3):
                return

    def turn_down(self, comment=""):
        """Answers the permission prompt on the screen with "No", and with a comment if one is given. A plan needs one.

        How many choices stand above "No" differs from prompt to prompt, so it goes by the screen. It presses Enter only
        on "No": one line higher can be "Yes, and switch to auto mode".
        """
        for _ in range(8):
            chosen = re.search(r"(?m)^\W*❯ \d+\. (No\b|Tell Claude what to change)?", self.screen())
            if chosen and chosen[1]:
                break
            self.type("\x1b[B")
        else:
            raise RuntimeError('found no "No" to choose. The screen:\n' + self.screen())
        if comment:
            if chosen[1] == "No":
                self.type("\t")  # opens the field, which is open already for a plan
            self.type(comment)
        self.type("\r")

    def close(self):
        for sent in (signal.SIGTERM, signal.SIGKILL):
            try:
                os.kill(self.pid, sent)
                for _ in range(20):
                    if os.waitpid(self.pid, os.WNOHANG)[0]:
                        break
                    self.pump(0.1)
                else:
                    continue
            except (ProcessLookupError, ChildProcessError):
                pass
            break
        self.node.kill()


def main():
    args = argparse.ArgumentParser()
    args.add_argument("mod", type=pathlib.Path)
    args.add_argument("prompts", nargs="+")
    args.add_argument("--modules", type=pathlib.Path, required=True)
    args.add_argument("--classic", action="store_true")
    args.add_argument("--option", action="append", default=[], metavar="KEY=VALUE", help="an option of the mod")
    args.add_argument("--seconds", type=float, default=12, help="how long to watch after each prompt")
    args = args.parse_args()

    options = dict(map(option, args.option))
    session = Session([args.mod.resolve()], args.modules.resolve(), classic=args.classic, options=options)
    try:
        if not session.wait(r"❯", 25):
            print("No input box appeared. The screen:\n" + session.screen())
            return
        for prompt in args.prompts:
            start, seen = time.time(), None
            session.say(prompt)
            while time.time() - start < args.seconds:
                session.pump(0.3)
                lines = [line.rstrip() for line in session.screen().split("\n")]
                shown = "\n".join(line for line in lines if line and not line.startswith("──"))
                # The working line animates; its changes are not worth a new print.
                now = re.sub(r"(?m)^\S \S+…[^\n]*$", "(working)", shown)
                if now != seen:
                    print(f"\n--- {time.time() - start:.1f} s\n{now}", flush=True)
                    seen = now
    finally:
        session.close()


if __name__ == "__main__":
    main()
