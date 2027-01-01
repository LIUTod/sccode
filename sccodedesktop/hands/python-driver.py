"""The Python session behind the `python` hand (hands/README.md).

One namespace for the whole session. Each request is one line of JSON on file descriptor 3 (stdin is left empty for
the code: `input()` gets end of file, never the next request): {"code": "..."}. The code runs as a script; the value of
a last expression is printed. Output goes to stdout and stderr as it happens. When a request is
done, the token is written to stderr, then the token and a JSON status to stdout, so the caller knows both streams are
drained: {"ok": bool, "figures": [paths]}.

Figures left open by matplotlib are saved as PNG to the folder given, then closed, so the model sees what it drew.
An interrupt (SIGINT) stops the code and keeps the namespace; one that comes before the code has begun stops it as it
begins (`Interrupts`). Where no other process can send one (Windows), or it would
end the program this one runs inside and all with it (bwrap), it comes only as a line of its own among the requests,
{"interrupt": number}, and a thread that reads them passes it on (`messages`).
"""

import ast
import importlib.machinery
import json
import os
import select
import signal
import sys
import time
import traceback
import types

TOKEN = sys.argv[1]
FIGURES = sys.argv[2]
MESSAGES = sys.argv[3:] == ["messages"]
HERE = os.path.abspath(__file__)
SESSION = os.getpid()
# As in an interactive Python: the working folder (the project) first, not this driver's folder; and a `__main__`
# that is the session's own, so pickling what it defines works and `import __main__` finds the session, not this file.
sys.path[0] = ""
session = types.ModuleType("__main__")
session.__dict__["__builtins__"] = __builtins__
sys.modules["__main__"] = session
namespace = session.__dict__
# Lines end as the code writes them, on every system.
for stream in (sys.stdout, sys.stderr):
    stream.reconfigure(newline="\n")
# An interrupt that comes just as the code begins to wait is noted, and the wait goes on. This signal, which passes by
# every program that did not ask for it, follows it: a wait it wakes looks at what was noted, and goes on where that is nothing.
if sys.platform != "win32":
    signal.signal(signal.SIGURG, lambda _signal, _frame: None)
# How many requests' code has begun, and how many of them are over.
begun = 0
over = 0


class Library:
    """`sccode` in the session: the library the `sccode` command reaches, called from Python without a process.

    Each call opens its own connection, so calls from several threads run at the same time. It runs inside the request
    running now (SCCODE_CALL and SCCODE_TOKEN, set for each request): after that request ends, the session refuses it.
    """

    def _ask(self, request):
        address = os.environ.get("SCCODE_SOCKET")
        if address is None:
            raise RuntimeError("this is not running inside an sccode session")
        request = dict(request, token=os.environ.get("SCCODE_TOKEN", ""), parent=os.environ.get("SCCODE_CALL", ""))
        line = (json.dumps(request) + "\n").encode("utf-8")
        if sys.platform == "win32":
            channel = open(address, "r+b", buffering=0)
            channel.write(line)
            read = channel.read
        else:
            import socket

            channel = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM)
            channel.connect(address)
            channel.sendall(line)
            read = lambda size: channel.recv(size)
        held = b""
        try:
            while True:
                chunk = read(65536)
                if not chunk:
                    raise RuntimeError("the session closed the channel without an answer")
                held += chunk
                while b"\n" in held:
                    one, held = held.split(b"\n", 1)
                    if not one:
                        continue
                    message = json.loads(one.decode("utf-8"))
                    if "refused" in message:
                        raise RuntimeError(message["refused"])
                    if "list" in message:
                        return message["list"]
                    if "result" in message:
                        return message["result"]
        finally:
            channel.close()

    def list(self, which=None):
        """What there is, or what is named or begins so ("mcp.tracker"): each with its name, description and parameters."""
        return self._ask({"list": True} if which is None else {"list": True, "which": which})

    def call(self, name, args=None):
        """Uses one; its result as a dict: ok, text, and parts, file or data when there are any."""
        return self._ask({"name": name, "args": {} if args is None else args})


library = namespace["sccode"] = Library()


class Imported:
    """`import sccode` gives the library that is there already.

    A module of that name comes before it, the project's own or one installed: code run here imports what it would
    import as a script of the project. A plain folder of that name is no such module; what is in it can be imported as
    before (`sccode.part`).
    """

    def find_spec(self, name, path=None, target=None):
        if name != "sccode":
            return None
        others = (finder.find_spec(name, path, target) for finder in sys.meta_path if finder is not self and hasattr(finder, "find_spec"))
        found = next((spec for spec in others if spec is not None), None)
        if found is not None and found.loader is not None:
            return found
        spec = importlib.machinery.ModuleSpec(name, self)
        if found is not None:
            spec.submodule_search_locations = found.submodule_search_locations
        return spec

    def create_module(self, _spec):
        return library

    def exec_module(self, _module):
        pass


sys.meta_path.insert(0, Imported())


def report(error):
    """The traceback from the person's code down, without this driver's frames."""
    frames = error.__traceback__
    while frames is not None and os.path.abspath(frames.tb_frame.f_code.co_filename) == HERE:
        frames = frames.tb_next
    traceback.print_exception(type(error), error, frames)


def run(code):
    tree = ast.parse(code, "<python>", "exec")
    last = None
    if tree.body and isinstance(tree.body[-1], ast.Expr):
        last = ast.Expression(tree.body.pop().value)
    exec(compile(tree, "<python>", "exec"), namespace)
    if last is not None:
        value = eval(compile(last, "<python>", "eval"), namespace)
        if value is not None:
            print(repr(value))


def leave(error):
    """Ends a process the code forked where the code ends, as a script ends: only the session answers requests."""
    code = 0
    try:
        if isinstance(error, SystemExit):
            code = error.code if isinstance(error.code, int) else 0 if error.code is None else 1
            if code == 1 and error.code != 1:
                print(error.code, file=sys.stderr)
        elif error is not None:
            code = 1
            report(error)
        sys.stdout.flush()
        sys.stderr.flush()
    except BaseException:
        pass
    os._exit(code & 0xFF)


def figures(number):
    pyplot = sys.modules.get("matplotlib.pyplot")
    if pyplot is None:
        return []
    saved = []
    for index, figure in enumerate(pyplot.get_fignums()):
        path = os.path.join(FIGURES, "%d-%d.png" % (number, index))
        pyplot.figure(figure).savefig(path, dpi=100, bbox_inches="tight")
        saved.append(path)
    pyplot.close("all")
    return saved


def in_console():
    """The processes in this one's console (Windows): what the code starts, but for programs with a window or a console of their own."""
    import ctypes

    ids = (ctypes.c_uint32 * 4096)()
    count = ctypes.windll.kernel32.GetConsoleProcessList(ids, len(ids))
    return set(ids[:count]) if count <= len(ids) else set()


def over_within(number, seconds):
    """Waits so long at most for the code of a request to be over; whether it is."""
    until = time.monotonic() + seconds
    while over < number and time.monotonic() < until:
        time.sleep(0.01)
    return over >= number


def interrupt(number, before):
    """Stops the code of a request, from another thread: once it has begun, and not when it is over. `before`: not to be ended."""
    while begun < number:
        time.sleep(0.001)
    if over >= number:
        return
    if sys.platform != "win32":
        # What the code started and waits for has it too, as it would from a terminal.
        os.killpg(os.getpgrp(), signal.SIGINT)
        for seconds in (0.05, 0.45):
            if over_within(number, seconds):
                return
            os.killpg(os.getpgrp(), signal.SIGURG)
        return
    signal.raise_signal(signal.SIGINT)
    # This does not wake code that waits for a process it started. A Ctrl+C in the console the two share ends that one,
    # and the wait with it; nothing else is in that console.
    if over_within(number, 0.5):
        return
    try:
        os.kill(0, signal.CTRL_C_EVENT)
    except OSError:
        pass
    # One that does not heed it, or takes long to go, is ended: else the session would be, and its variables with it.
    if over_within(number, 1):
        return
    for process in in_console() - before:
        try:
            os.kill(process, signal.SIGTERM)
        except OSError:
            pass


class Interrupts:
    """The requests, and SIGINT while no code runs, where it is sent to this process itself (not `messages`).

    The caller says which request it interrupts in a line of its own, {"interrupt": number}, and then sends the signal.
    While no code runs the signal is let go: raised while a line is read it would lose the line, and it may be for the
    request just over. The line is looked for where the code begins, so one that came before is not lost. While the
    code runs, what answers the signal is Python's own way, or what the code has set.
    """

    def __init__(self):
        self.theirs = signal.getsignal(signal.SIGINT)
        self.mine = lambda _signal, _frame: None
        self.held = b""
        signal.signal(signal.SIGINT, self.mine)

    def line(self, wait):
        """The next line; nothing at the end, and None where none is there and it is not waited for."""
        while b"\n" not in self.held:
            if not wait and not select.select([3], [], [], 0)[0]:
                return None
            chunk = os.read(3, 65536)
            if not chunk:
                return ""
            self.held += chunk
        line, self.held = self.held.split(b"\n", 1)
        return line.decode("utf-8")

    def following(self, _number):
        while True:
            line = self.line(True)
            # Of a request that is over.
            if not line or "interrupt" not in json.loads(line):
                return line

    def begin(self, number):
        signal.signal(signal.SIGINT, self.theirs)
        line = self.line(False)
        if line and json.loads(line).get("interrupt") == number:
            # Its signal may be still to come: once is enough.
            signal.signal(signal.SIGINT, self.mine)
            raise KeyboardInterrupt

    def end(self):
        now = signal.getsignal(signal.SIGINT)
        if now is self.mine:
            return
        if now is not None:
            self.theirs = now
        signal.signal(signal.SIGINT, self.mine)


def reader():
    """How each request is had, by its number: its line, or nothing when there are no more."""
    requests = os.fdopen(3, "r", encoding="utf-8")
    import threading

    # A group of its own, so that an interrupt goes to this and to what the code starts, not to what this runs inside.
    if sys.platform != "win32" and os.getpgrp() != os.getpid():
        os.setpgid(0, 0)
    # What is there before any code runs: this one, and a launcher it runs under.
    before = in_console() if sys.platform == "win32" else set()

    lines = {}
    arrived = threading.Condition()

    def read():
        number = 0
        while True:
            line = requests.readline()
            if line and "interrupt" in json.loads(line):
                interrupt(number, before)
                continue
            number += 1
            with arrived:
                lines[number] = line
                arrived.notify()
            if not line:
                return

    def following(number):
        with arrived:
            # An interrupt may come as it is given out, and it is asked for again: it stays until the next one is.
            lines.pop(number - 1, None)
            arrived.wait_for(lambda: number in lines)
            return lines[number]

    threading.Thread(target=read, daemon=True).start()
    return following


def ended(number, error, interrupts):
    """The code of a request is over. What it forked ends here; the rest is this session's again."""
    global begun, over
    begun = over = number
    if os.getpid() != SESSION:
        leave(error)
    if interrupts is not None:
        interrupts.end()


def main():
    global begun
    interrupts = None if MESSAGES else Interrupts()
    following = reader() if interrupts is None else interrupts.following
    number = 0
    while True:
        try:
            line = following(number + 1)
        except KeyboardInterrupt:
            continue
        if not line:
            return
        number += 1
        saved = []
        error = None
        try:
            try:
                request = json.loads(line)
                # What `sccode` reports as the call it runs inside, for this request and whatever it starts.
                os.environ["SCCODE_CALL"] = request.get("call", "")
                if "token" in request:
                    os.environ["SCCODE_TOKEN"] = request["token"]
                # A server may have been joined since it began.
                ahead, path = request.get("ahead"), os.environ.get("PATH", "")
                if ahead and ahead not in path.split(os.pathsep):
                    os.environ["PATH"] = ahead + os.pathsep + path
                begun = number
                if interrupts is not None:
                    interrupts.begin(number)
                run(request["code"])
            except BaseException as raised:  # noqa: B036 - an interrupt, an exit and an error all end this request only
                error = raised
            ended(number, error, interrupts)
        except BaseException as late:  # noqa: B036 - an interrupt that came as the code ended, by itself or with an error
            error = late if error is None else error
            ended(number, error, interrupts)
        ok = error is None
        if not ok:
            try:
                report(error)
            except BaseException:
                pass
            # Nothing is kept of what the code's frames hold.
            error = None
        try:
            saved = figures(number)
        except BaseException as error:
            print("(the figures could not be saved: %s)" % error, file=sys.stderr)
        # To the streams the session started with, whatever the code did to sys.stdout; each written once.
        ended_errors = False
        while True:
            try:
                for stream in (sys.stdout, sys.stderr):
                    try:
                        stream.flush()
                    except Exception:
                        pass
                if not ended_errors:
                    sys.__stderr__.write(TOKEN + "\n")
                    sys.__stderr__.flush()
                    ended_errors = True
                sys.__stdout__.write(TOKEN + json.dumps({"ok": ok, "figures": saved}) + "\n")
                sys.__stdout__.flush()
                break
            except KeyboardInterrupt:
                continue


if __name__ == "__main__":
    main()
