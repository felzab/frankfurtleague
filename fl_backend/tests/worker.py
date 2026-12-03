"""The database names each xdist worker keeps to itself."""

import os

# xdist's own variable, never a setting, set in every worker process and absent on a serial run and on the controller,
# where a bare name is already this process's alone.
WORKER = os.environ.get("PYTEST_XDIST_WORKER", "")


def worker_database(name: str) -> str:
    """`name` under this worker alone, since the workers share one `mongod`."""

    return f"{name}_{WORKER}" if WORKER else name
