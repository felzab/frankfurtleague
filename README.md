<div align="center">

<img src="fl_frontend/public/icons/manifest/icon-512.png" alt="Frankfurt League logo" width="104" height="104">

# Frankfurtleague

The software behind [frankfurtleague.de](https://frankfurtleague.de), the website of the Frankfurt
League, _die Oberstufenliga der Frankfurter Schulen_.

[![verify](https://github.com/felzab/frankfurtleague/actions/workflows/verify.yml/badge.svg)](https://github.com/felzab/frankfurtleague/actions/workflows/verify.yml)
[![License: Elastic-2.0](https://img.shields.io/badge/license-Elastic--2.0-blue)](LICENSE)

[Website](https://frankfurtleague.de) · [About](https://frankfurtleague.de/about) ·
[Contact](https://frankfurtleague.de/contact)

</div>

## About

The Frankfurt League is a football league for Frankfurt's schools. Each team is one school's
graduating year group (_Abi-Jahrgang_), and every match raises money for both teams' graduation
celebrations (_Abibälle_): its takings from tickets and sales on site are split between them after
the match, usually half each. The league is run by Frankfurt League e. V., an association of pupils
and volunteers.

This repository holds the league's website: its public pages and the tools the league runs its
seasons with. The site is in German; the code and its documentation are in English.

## What the site does

| Who                    | What they do on the site                                                                                          |
| ---------------------- | ----------------------------------------------------------------------------------------------------------------- |
| **Visitors**           | Fixtures and results, group tables, the knockout bracket, top scorers, teams and squads, and a match search       |
| **Schools**            | Apply to play a season                                                                                            |
| **Contact people**     | Keep their team's squad, answer its fixtures, enter its line-ups, and accept or decline its pupils' registrations |
| **Pupils**             | Register through their team's link, and choose what is published about them                                       |
| **Referees**           | Confirm the details the league holds for them, answer their bookings, and write each match's report               |
| **Everyone signed in** | Manage their details, sign-ins and consents, or delete their account                                              |
| **Administrators**     | Run the season, its draw and results, and the clubs, referees, venues, applications and access                    |

## Built with

| Part         | Technology                                               |
| ------------ | -------------------------------------------------------- |
| **Frontend** | Next.js, TypeScript, React Aria Components, Tailwind CSS |
| **Backend**  | FastAPI, Pydantic, MongoDB                               |
| **Sign-in**  | Better Auth                                              |
| **Hosting**  | Docker Compose behind nginx on one server                |

Every change reaches `main` through a pull request. `./scripts/gate/verify.sh` runs every check but
the end-to-end journeys, from formatting to the database tests and both Docker images, and CI runs
the same checks and the journeys on every pull request and every push to `main`;
[`docs/ops/spec.md`](docs/ops/spec.md#16-the-verification-gate) lists them.

## Run it locally

With Docker running, at the repository's root on Windows, in Git Bash:

```bash
./scripts/ops/local.sh --seed-made-up
```

It builds the production images from this tree, starts them behind nginx with a database of their
own holding a made-up league, and serves the site at `http://localhost:3000`. The local stack sends
no mail, so a sign-in code lands in `.tmp-mail/`. The made-up league's owner signs in as
`inhaber@example.com`. [`docs/ops/spec.md`](docs/ops/spec.md#15-the-environments) says what the
local stack holds and how a sign-in reaches the administration there.

On Linux, `./scripts/ops/e2e_stack.sh --build` starts the same site with the same league, its mails
in `.tmp-e2e/mail/`. [`docs/changing.md`](docs/changing.md) goes on from there to a first change.

## Who builds it

I'm [@felzab](https://github.com/felzab), a member of Frankfurt League e. V., and this software is
my own project. I work closely with AI: Anthropic's
[Claude Code](https://claude.com/product/claude-code) writes code under my direction, and I design
the site, decide what gets built, review the work and merge every change. The agents' working rules
are in `.claude/`.

## Documentation

Start with [`docs/README.md`](docs/README.md), which says where each answer lives. The league's
vocabulary in the code is German (`Spiel`, `Spieltag`, `Saison`, `Kader`), and
[the glossary](docs/glossary.md) explains each term.

## Feedback

Found a bug, or have an idea for the site? I'd be glad to hear about it through the
[issues](https://github.com/felzab/frankfurtleague/issues/new/choose). I work on this alongside
other things, so a reply can take a few days, and I'm not taking pull requests for now. Questions
about the league itself go to [the contact page](https://frankfurtleague.de/contact).

## Security

Please don't report a suspected vulnerability in a public issue. [`SECURITY.md`](SECURITY.md) says
how to report one privately.

## License

I hold the copyright in the code and publish it under the Elastic License 2.0 (`Elastic-2.0`). That
makes it source-available, not open source: you may use, copy, change and share it, but not offer it
to others as a hosted or managed service. [`LICENSE`](LICENSE) has the full terms.

The league's name and logo belong to Frankfurt League e. V. and, like the league's data, are not
licensed at all ([`NOTICE`](NOTICE) lists them). To ask about using any of it, get in touch through
[the contact page](https://frankfurtleague.de/contact).
