"""progress.py — timestamped log lines and a one-line progress bar with percentage and time remaining."""
import sys
import time

_bar = None
_logfile = None


def set_logfile(path):
    """Everything printed with log() is also appended to this file (the progress bar is not)."""
    global _logfile
    _logfile = open(path, 'a', encoding='utf-8') if path else None


def hms(sec):
    sec = max(0, int(sec))
    h, r = divmod(sec, 3600)
    m, s = divmod(r, 60)
    return f'{h}:{m:02d}:{s:02d}' if h else f'{m}:{s:02d}'


def log(msg):
    line = f'[{time.strftime("%H:%M:%S")}] {msg}'
    if _bar:
        _bar.clear()
    print(line, flush=True)
    if _logfile:
        _logfile.write(line + '\n')
        _logfile.flush()


class Bar:
    """label [██████░░░░]  42%  elapsed 0:41  left ~0:55  extra
    With no total it shows the count and elapsed time only. Without a terminal (output sent to a file) it prints a plain
    line every 10 seconds instead of redrawing."""

    def __init__(self, label, total=None, width=26):
        global _bar
        self.label, self.total, self.width = label, total, width
        self.t0 = time.time()
        self.tty = sys.stdout.isatty()
        self._last = 0.0
        self._shown = False
        _bar = self

    def _line(self, done, extra):
        el = time.time() - self.t0
        if self.total:
            frac = min(done / self.total, 0.99 if done < self.total else 1.0)
            n = int(frac * self.width)
            left = f'  left ~{hms(el / frac - el)}' if frac > 0.02 and el > 2 else ''
            return f'{self.label} [{"█" * n}{"░" * (self.width - n)}] {frac * 100:3.0f}%  elapsed {hms(el)}{left}  {extra}'
        return f'{self.label}  elapsed {hms(el)}  {extra}'

    def update(self, done, extra='', force=False):
        now = time.time()
        if not force and now - self._last < (0.25 if self.tty else 10):
            return
        self._last = now
        line = self._line(done, extra)
        if self.tty:
            sys.stdout.write('\r' + line[:shutil_width() - 1].ljust(shutil_width() - 1))
            sys.stdout.flush()
            self._shown = True
        else:
            print(line, flush=True)

    def clear(self):
        if self.tty and self._shown:
            sys.stdout.write('\r' + ' ' * (shutil_width() - 1) + '\r')
            self._shown = False

    def close(self, extra=''):
        global _bar
        if self.total:
            self.update(self.total, extra, force=True)
        if self.tty and self._shown:
            sys.stdout.write('\n')
            self._shown = False
        _bar = None


def shutil_width():
    import shutil
    return shutil.get_terminal_size((100, 20)).columns
