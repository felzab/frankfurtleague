"""The settings an application under test is built with, the keys its requests carry and the grants its suite holds."""

from datetime import UTC, datetime
from typing import Any

from bson import ObjectId
from pydantic import SecretStr

from app.core.config import INTERNAL_API_KEY_LENGTH, MONGODB_URI_FILE, BackendConfig
from tests.documents import grant_document
from tests.session_headers import StampedHeaders
from tests.worker import worker_database

# The base name of the corpus the pymongo-seeded suites share. What they seed and what the app under
# test reads are both `db_base_name` below, so the scoping applied once here reaches both.
CORPUS_DATABASE = "frankfurtleague_test"

TEST_BASE_URL = "http://testserver"

# Not the configured URI where no database may answer: a developer may run a real `mongod` on 27017, and a database that
# answers gives a control another failure than the one it asserts.
UNANSWERED_URI = "mongodb://localhost:1"

# Positive, as pymongo reads zero as no deadline; nested around a request it caps the app's deadline, which would
# otherwise hold a request to `UNANSWERED_URI` for the whole request deadline.
UNANSWERED_DEADLINE_S = 0.001

# Distinct, since equal keys would let a test that the admin router refuses the base key pass vacuously; padded to the
# length the boot pins.
_KEY_BASE = "test-key-base".ljust(INTERNAL_API_KEY_LENGTH, "0")
_KEY_SYSTEM = "test-key-system".ljust(INTERNAL_API_KEY_LENGTH, "0")
_KEY_ADMIN = "test-key-admin".ljust(INTERNAL_API_KEY_LENGTH, "0")

# Every actor a suite names on an admin-tier route, each seeded a grant lest the guard answer 403 before the case
# reaches what it is about; folded, as a grant is stored.
ADMINISTRATORS = ("admin@example.com", "admin@frankfurtleague.de", "spielorte.admin@example.com", "triage.quillhilde@example.com")

# The header a request carries to reach each tier, built from the keys `build_test_config` configures
# so that no suite spells one of its own: `compare_digest` answers a drifted key 401 and names no side.
BASE_AUTH = {"Authorization": f"Bearer {_KEY_BASE}"}
SYSTEM_AUTH = {"Authorization": f"Bearer {_KEY_SYSTEM}"}
# The admin key alone, for a case about a request naming no actor.
ADMIN_KEY = {"Authorization": f"Bearer {_KEY_ADMIN}"}
# What an administrator's request carries: the admin tier refuses one naming nobody on every method, so the key alone
# reaches no admin-tier handler.
ADMIN_AUTH = StampedHeaders("admin@example.com", ADMIN_KEY)


def build_test_config() -> BackendConfig:
    """Every field with no default supplied here, so any checkout runs the suite."""

    # Not in `conftest.py`: pytest loads that under its own module name, so importing it would duplicate every fixture.
    return BackendConfig(
        # By the file's name, the one the class reads the credential under.
        **{MONGODB_URI_FILE: SecretStr("mongodb://localhost:27017/frankfurtleague_test")},
        db_base_name=worker_database(CORPUS_DATABASE),
        internal_api_key_base=SecretStr(_KEY_BASE),
        internal_api_key_system=SecretStr(_KEY_SYSTEM),
        internal_api_key_admin=SecretStr(_KEY_ADMIN),
    )


# When the suite's grants were written by hand, as the first owner's is.
GRANTED_FROM = datetime(2026, 1, 1, tzinfo=UTC)


def grants_for_the_suite() -> list[dict[str, Any]]:
    """`ADMINISTRATORS` as the `grants` rows a suite seeds, the first as an `owner`, written straight in as no route writes one."""

    return [
        grant_document(
            address,
            "owner" if index == 0 else "administration",
            effective_from=GRANTED_FROM,
            _id=ObjectId(ObjectId.from_datetime(GRANTED_FROM).binary[:4] + index.to_bytes(8, "big")),
        )
        for index, address in enumerate(ADMINISTRATORS)
    ]
