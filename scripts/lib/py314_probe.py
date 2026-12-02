"""A probe that never lands: a self-reference only 3.14's deferred annotations allow."""


class Link:
    """A chain link naming its own class, unquoted, in its class body."""

    following: Link | None
