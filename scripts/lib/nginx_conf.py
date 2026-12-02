"""nginx's configuration as a tree of directives, the one parser every check of the edge reads it through.

A construct outside the subset this reader parses raises `NginxSyntax` rather than answering, as does each
query below where the file does not say what it asks, and its caller refuses: a reader guessing past a
spelling it cannot read would grade the edge on a figure nobody wrote.
"""

from __future__ import annotations

from collections.abc import Iterator
from dataclasses import dataclass
from pathlib import Path


class NginxSyntax(Exception):
    """A construct outside the subset this reader parses, named with the line that carries it."""


@dataclass(frozen=True)
class Directive:
    """One nginx directive: its name, its arguments, and the block under it where it opens one."""

    name: str
    args: tuple[str, ...]
    block: tuple[Directive, ...] | None
    line: int


def lex(text: str, source: str) -> list[tuple[str, str, int]]:
    """The configuration as `(kind, value, line)` tokens: a word, or one of `{`, `}` and `;`."""
    tokens: list[tuple[str, str, int]] = []
    line = 1
    index = 0
    while index < len(text):
        char = text[index]
        if char == "\n":
            line += 1
            index += 1
        elif char in " \t\r":
            index += 1
        elif char == "#":
            while index < len(text) and text[index] != "\n":
                index += 1
        elif char in "{};":
            tokens.append((char, char, line))
            index += 1
        elif char in "\"'":
            value, index, line = _quoted(text, index, line, source)
            tokens.append(("word", value, line))
        else:
            start = index
            while index < len(text) and text[index] not in " \t\r\n{};#":
                index += 1
            tokens.append(("word", text[start:index], line))
    return tokens


def _quoted(text: str, index: int, line: int, source: str) -> tuple[str, int, int]:
    """One quoted string, answering its content and where the scan resumes.

    A `log_format` string spans lines, so the line counter travels with the scan rather than being
    recovered afterwards.
    """
    quote = text[index]
    opened = line
    index += 1
    out: list[str] = []
    while index < len(text) and text[index] != quote:
        # The escape is consumed whole, or a `\"` inside a regex would close the string here.
        if text[index] == "\\" and index + 1 < len(text):
            out.append(text[index])
            index += 1
        if text[index] == "\n":
            line += 1
        out.append(text[index])
        index += 1
    if index >= len(text):
        raise NginxSyntax(f"{source}:{opened}: a quoted string that never closes")
    # The advanced counter, not `opened`: every line the string spanned is a line the scan passed,
    # and handing back the opening one makes each refusal below it name a line too low.
    return "".join(out), index + 1, line


def parse(text: str, source: str) -> tuple[Directive, ...]:
    """The configuration as a tree of directives."""
    tree, _ = _block(lex(text, source), 0, source, top=True)
    return tree


def _block(tokens: list[tuple[str, str, int]], index: int, source: str, *, top: bool) -> tuple[tuple[Directive, ...], int]:
    """The directives from `index` to the closing brace, and the index of the token after it."""
    out: list[Directive] = []
    words: list[str] = []
    opened = 0
    while index < len(tokens):
        kind, value, line = tokens[index]
        if kind == "word":
            if not words:
                opened = line
            words.append(value)
            index += 1
        elif kind == ";":
            if not words:
                raise NginxSyntax(f"{source}:{line}: a semicolon with no directive in front of it")
            out.append(Directive(words[0], tuple(words[1:]), None, opened))
            words = []
            index += 1
        elif kind == "{":
            if not words:
                raise NginxSyntax(f"{source}:{line}: a block with no directive naming it")
            nested, index = _block(tokens, index + 1, source, top=False)
            out.append(Directive(words[0], tuple(words[1:]), nested, opened))
            words = []
        else:
            if top:
                raise NginxSyntax(f"{source}:{line}: a block closes without opening")
            if words:
                raise NginxSyntax(f"{source}:{opened}: a directive that never ends in a semicolon")
            return tuple(out), index + 1
    if not top:
        raise NginxSyntax(f"{source}: a block that never closes")
    if words:
        raise NginxSyntax(f"{source}:{opened}: a directive that never ends in a semicolon")
    return tuple(out), index


def read(path: Path) -> tuple[Directive, ...]:
    """A file's directives. Bytes, so no platform's newline translation reaches a value a reader compares."""
    return parse(path.read_bytes().decode("utf-8"), path.name)


def walk(tree: tuple[Directive, ...]) -> Iterator[Directive]:
    """Every directive of the tree at every depth, in the order the file writes them."""
    for directive in tree:
        yield directive
        if directive.block is not None:
            yield from walk(directive.block)


def location(tree: tuple[Directive, ...], spelled: str, source: str) -> Directive:
    """The `location` block whose arguments read `spelled`, such as `/` or `= /api/client-error`."""
    found = [one for one in tree if one.name == "location" and " ".join(one.args) == spelled and one.block is not None]
    if len(found) != 1:
        raise NginxSyntax(f"{source}: {len(found)} blocks read `location {spelled}`, where this reader wants one")
    return found[0]


def headers(sent: tuple[Directive, ...], source: str) -> list[tuple[str, str]]:
    """Each `add_header` of the set as its name, lower-cased, and its value as written.

    A value naming a variable refuses: it can differ per request, so no one value is what every
    response carries.
    """
    found: list[tuple[str, str]] = []
    for directive in sent:
        if directive.name != "add_header":
            continue
        if len(directive.args) != 3 or directive.args[2] != "always" or "$" in directive.args[1]:
            raise NginxSyntax(f"{source}:{directive.line}: an add_header whose name and value this reader cannot read")
        name, value, _ = directive.args
        found.append((name.lower(), value))
    if not found:
        raise NginxSyntax(f"{source}: no add_header to compare")
    return found


def figure(block: Directive, zone: str, source: str) -> int:
    """The burst of a block's `limit_req` on `zone`."""
    for child in block.block or ():
        if child.name == "limit_req" and f"zone={zone}" in child.args:
            bursts = [arg.removeprefix("burst=") for arg in child.args if arg.startswith("burst=")]
            if len(bursts) == 1 and bursts[0].isdigit():
                return int(bursts[0])
    raise NginxSyntax(f"{source}:{block.line}: `location {' '.join(block.args)}` declares no limit_req figure on {zone} this reader can read")


def returned(block: Directive, status: str, source: str) -> str:
    """What a block's `return <status>` answers, its text as the file writes it."""
    found = [child.args[1] for child in block.block or () if child.name == "return" and len(child.args) == 2 and child.args[0] == status]
    if len(found) != 1:
        raise NginxSyntax(f"{source}:{block.line}: `location {' '.join(block.args)}` returns no single {status} body")
    return found[0]
