"""The database names each xdist worker keeps to itself."""

import os

# xdist's own variable, never a setting: `xdist/remote.py` sets it in every worker process; it is
# absent on a serial run and on the xdist controller, where a bare name is already this process's alone.
WORKER = os.environ.get("PYTEST_XDIST_WORKER", "")


def worker_database(name: str) -> str:
    """`name` under this worker alone.

    Workers share one `mongod` and are separate processes, so a name is only isolating while it
    carries the worker that chose it.
    """

    return f"{name}_{WORKER}" if WORKER else name
