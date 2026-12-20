"""Cache-bounded file readers, writers, and recovery tar helpers."""
from __future__ import annotations

from contextlib import contextmanager
import io
import os
import tarfile


class CacheBoundedReader(io.FileIO):
    """Read unchanged file bytes while advising away consumed clean cache pages.

    FileIO preserves fileno/tell/seek and length discovery for HTTP clients.
    Seeked-over ranges are never treated as consumed. Advice is an I/O hint;
    callers still hash every byte and independently verify the private object.
    """
    def __init__(self, path, *, release_bytes=16 * 1024**2):
        if type(release_bytes) is not int or release_bytes <= 0:
            raise ValueError('cache release interval must be a positive byte count')
        super().__init__(path, 'r')
        self.release_bytes = release_bytes
        self._released = self._next = 0

    def _before_read(self):
        position = self.tell()
        if position != self._next:
            self._released = position

    def _after_read(self, eof):
        position = self.tell()
        count = position - self._released
        if count and (count >= self.release_bytes or eof):
            os.posix_fadvise(self.fileno(), self._released, count, os.POSIX_FADV_DONTNEED)
            self._released = position
        self._next = position

    def read(self, size=-1):
        self._before_read()
        value = super().read(size)
        self._after_read(not value)
        return value

    def readinto(self, buffer):
        self._before_read()
        count = super().readinto(buffer)
        self._after_read(not count)
        return count


class CacheBoundedWriter(io.FileIO):
    """Write file bytes in bounded fdatasync + POSIX_FADV_DONTNEED windows."""
    def __init__(self, path, *, window_bytes=16 << 20):
        if type(window_bytes) is not int or window_bytes <= 0:
            raise ValueError('write window must be a positive byte count')
        super().__init__(path, 'x')
        self.window_bytes = window_bytes
        self._released = 0

    def _release(self):
        end = self.tell()
        if end > self._released:
            os.fdatasync(self.fileno())
            os.posix_fadvise(self.fileno(), self._released, end - self._released,
                             os.POSIX_FADV_DONTNEED)
            self._released = end

    def write(self, data):
        view = memoryview(data).cast('B')
        written = 0
        while written < len(view):
            remaining = self.window_bytes - (self.tell() - self._released)
            count = super().write(view[written:written + remaining])
            if not count:
                raise OSError('archive write made no progress')
            written += count
            if self.tell() - self._released >= self.window_bytes:
                self._release()
        return written

    def close(self):
        if not self.closed:
            try:
                self._release()
            finally:
                super().close()


class _CacheBoundedTar(tarfile.TarFile):
    def addfile(self, tarinfo, fileobj=None):
        try:
            fd = fileobj.fileno() if fileobj is not None else None
        except (AttributeError, io.UnsupportedOperation):
            fd = None
        if fd is None:
            return super().addfile(tarinfo, fileobj)
        # The duplicate shares the source offset but owns only its own descriptor.
        with CacheBoundedReader(os.dup(fd)) as reader:
            try:
                return super().addfile(tarinfo, reader)
            finally:
                reader._after_read(True)


@contextmanager
def open_recovery_tar(path):
    """Open a recovery tar archive whose read and write streams release clean page cache."""
    with CacheBoundedWriter(path) as output:
        with _CacheBoundedTar.open(fileobj=output, mode='w', dereference=True) as archive:
            yield archive
