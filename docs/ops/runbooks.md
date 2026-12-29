# Ops — runbooks

**Purpose:** the recurring procedures that are run rather than read, and the operational facts no
file in this repository states

The services, scripts and gate scopes these procedures rest on are [`spec.md`](spec.md)'s.

**A section keeps its number for good**, so a gap in the run below is a number no procedure holds:
renumbering would repoint every citation of a section, the scripts' own messages among them.

| Section                                                                                                                       | Answers                                                                   |
| ----------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------- |
| [1. Deploying a build, and going back to an earlier one](#1-deploying-a-build-and-going-back-to-an-earlier-one)               | What a deploy does, each way it ends, and how to go back by hand          |
| [2. Before deploying a change to a stored shape or an index](#2-before-deploying-a-change-to-a-stored-shape-or-an-index)      | The order a shape or index change runs in, then the read-back             |
| [3. Granting or revoking admin access](#3-granting-or-revoking-admin-access)                                                  | Who can sign in, and what revoking actually ends                          |
| [4. When the application queue has been flooded](#4-when-the-application-queue-has-been-flooded)                              | What the triage page still shows, and what stops new rows                 |
| [5. When somebody asks for their data, or asks us to change it](#5-when-somebody-asks-for-their-data-or-asks-us-to-change-it) | Where each role's data is read, and how a request is answered             |
| [6. When personal data has been exposed](#6-when-personal-data-has-been-exposed)                                              | The authority, the clock, and what the logs can establish                 |
| [7. The journal's age limit](#7-the-journals-age-limit)                                                                       | The host drop-ins that bound every log line, and how to read one          |
| [9. Checking that the hourly passes have run](#9-checking-that-the-hourly-passes-have-run)                                    | What answers each, what each answer means, and the owner's one-time steps |
| [10. The mail provider's dashboard](#10-the-mail-providers-dashboard)                                                         | The steps no code can carry, and what breaks without them                 |
| [13. After a restore from a snapshot](#13-after-a-restore-from-a-snapshot)                                                    | Who is re-erased, and what the restore took the record of                 |
| [14. The `auth` database's indexes](#14-the-auth-databases-indexes)                                                           | What builds them, and what a boot that could not leaves                   |
| [15. When a sign-in code does not arrive](#15-when-a-sign-in-code-does-not-arrive)                                            | What the person cannot tell apart, and the line that can                  |
| [16. The secret files](#16-the-secret-files)                                                                                  | What each holds, and how each machine makes its own                       |
| [17. When a sign-in answers too many tries](#17-when-a-sign-in-answers-too-many-tries)                                        | Which limit it met, when each lifts, and what lifting the cap costs       |
| [18. A Dependabot pull request or alert](#18-a-dependabot-pull-request-or-alert)                                              | What each asks of the owner, and each hand step                           |
| [19. The database's storage alert](#19-the-databases-storage-alert)                                                           | What fills the tier unseen, and the alert that shows it                   |
| [20. After a hand edit in MongoDB](#20-after-a-hand-edit-in-mongodb)                                                          | What a hand edit leaves cached, and for how long                          |
| [21. The repository's settings](#21-the-repositorys-settings)                                                                 | What must be true in GitHub's settings, and why                           |
| [22. When a monitor alerts](#22-when-a-monitor-alerts)                                                                        | Which service failed, its lines, and when a restart is the step           |
| [23. A sitting against the cluster](#23-a-sitting-against-the-cluster)                                                        | The temporary way in from the owner's machine, and its closing            |
| [24. Setting up a server and its accounts](#24-setting-up-a-server-and-its-accounts)                                          | The once-only steps of a new server, and the checks that then hold        |
| [25. The providers' storage periods](#25-the-providers-storage-periods)                                                       | Where each provider's period is read, once a year                         |
| [26. When the league ends](#26-when-the-league-ends)                                                                          | What to delete once no season follows                                     |
| [27. When the board or the organisers change](#27-when-the-board-or-the-organisers-change)                                    | What to edit, from which source, and how it goes live                     |
| [28. Ending the league's WhatsApp contact with a person](#28-ending-the-leagues-whatsapp-contact-with-a-person)               | When an organiser stops writing to a person and removes them from groups  |
| [29. Match pictures, and taking a picture down](#29-match-pictures-and-taking-a-picture-down)                                 | Whom a match picture may show, and how a reported or illegal picture goes |
| [30. Adding a contact to their Gruppe's WhatsApp group](#30-adding-a-contact-to-their-gruppes-whatsapp-group)                 | When an administrator adds a contact to their Gruppe's group              |
| [31. When the contract changes](#31-when-the-contract-changes)                                                                | How a new version of the agreement is compared with the site              |

---

## 1. Deploying a build, and going back to an earlier one

**The repository records no host and holds no credential**, so getting onto the server is outside
it. `deploy.sh` runs on Linux alone, from the checkout of this repository on the server.

**Before a run, every file [`spec.md`](spec.md#12-mounts-and-secrets) §1.2's table names exists**,
written as [section 16](#16-the-secret-files) says. A service missing one does not start.

**Before the first run on a server, the journal's two drop-ins are in place**
([section 7](#7-the-journals-age-limit)). The run refuses where the settings that hold differ from
that section's, and warns where it cannot read them.

**A change to a stored shape deploys in
[section 2](#2-before-deploying-a-change-to-a-stored-shape-or-an-index)'s order**, which holds the
background jobs from before the new frontend boots until the read-back has passed.

**Put a merge live once its `verify` and `publish` jobs on `main` have succeeded**, in the checkout:

```bash
git pull
./scripts/ops/deploy.sh
```

A bare run deploys `sha-` and the first seven hex digits of the checkout's `HEAD`, the tag the
publish job pushed for that commit; `./scripts/ops/deploy.sh sha-1a2b3c4` deploys a tag named. The
pull is what brings the compose file and `nginx/` up to date. A run does this, in order:

1. **It refuses where the journal's settings differ** from [section 7](#7-the-journals-age-limit)'s,
   the stack unchanged.
2. **It prunes every image no container references**, so the running build stays and the one before
   it goes. The build this run replaces stays on the host until the next deploy.
3. **It pulls every image the tag runs with**, taking an image already on the host as it is. A pull
   that fails is a crash with the stack unchanged: a tag CI never pushed, the registry or the
   network, which Compose answers with the same 1 as a flag it does not hold.
4. **It starts the build and waits up to 180 seconds for every service's healthcheck**
   (`docker compose up --wait`). Compose recreates a service only where its definition or image
   moved, so a deploy moving only the application images recreates those two.
5. **It reads every service's state once more**, since the wait judges each service once and a
   service can fail after it has passed. A service the compose file defines with no running
   container, or with a healthcheck reading anything but healthy, fails the deploy, named, before
   nginx is touched.
6. **It tests nginx's configuration in the running container, then recreates nginx on it** and reads
   every service's state again. A configuration `nginx -t` refuses fails the deploy with nginx
   untouched. Visitors meet Cloudflare's error page for the second or two nginx is down, longer by
   any request it is still answering as it stops, up to the `stop_grace_period` `docker-compose.yml`
   gives it.
7. **It warns of every sign-in index the frontend could not build**, each line's code answered in
   [section 14](#14-the-auth-databases-indexes).
8. **It opens the start page and the season's page** at the public address, as a visitor does, and
   warns where one does not come whole. The build stays live either way.
9. **It pins the tag as `TAG=` in the `.env` beside the compose file**, and names the build now live
   and the build before it.

**A healthy verdict is container health, never a page.** The frontend answers a static file, the
backend its liveness probe, the connector holds a tunnel connection, and nginx answers itself. The
two pages the run opens say whether the site draws the league's data. Where one is warned of, **open
it in a browser**: an error page of the site's own is the build's, and a 502 or 1033 beside a run
that said live means that the tunnel routes somewhere else (below).

**The tunnel's two routes name `nginx:80`.** In the Cloudflare dashboard, the tunnel's published
application routes for `frankfurtleague.de` and `www.frankfurtleague.de` each have the service type
HTTP and the URL `nginx:80` ([`spec.md`](spec.md#18-the-edges-declared-state) §1.8). A route naming
anything else fails every visitor while the run says live: the connector's healthcheck reads its
connection to Cloudflare, never one to nginx. `docker compose logs cloudflared` names the origin it
dialled.

**The pin is the stack's own memory.** The run writes the `.env` beside the compose file itself, its
`TAG` line and any `RESTORE_HOLD` line the file held
([section 2](#2-before-deploying-a-change-to-a-stored-shape-or-an-index)) or `KOSTENBEITRAG_IBAN`
line, and drops every other line. Compose reads `.env` for every command, so `docker compose ps`,
`logs` and `exec` typed in the checkout reach the build that runs. A later run that fails names the
way back: the build it pins, or [Going back by hand](#going-back-by-hand).

**The league's account is a line of that `.env`.** The match requests, their reminders and the
Kostenanteil's mail name the transfer to `KOSTENBEITRAG_IBAN`, written as the mails should print it,
such as `KOSTENBEITRAG_IBAN=DE00 0000 0000 0000 0000 00` with the real digits, and leave the
transfer out where the line is missing. The value never enters the repository. A line added, changed
or removed reaches the frontend at its next start, so after the edit run
`docker compose up -d --wait --force-recreate frontend` in the checkout. The administration's page
of the match request mail then shows the account under „Überweisung an“, and no such row once the
line is removed.

| Ending                             | Exit      | What stands afterwards                                                                                                            |
| ---------------------------------- | --------- | --------------------------------------------------------------------------------------------------------------------------------- |
| Deployed                           | 0         | The new build, pinned; the replaced build's images still on the host                                                              |
| Live, the pin unwritten            | 1         | The new build, under this checkout's nginx configuration; `.env` still pinning the previous build until the tag is deployed again |
| Failed                             | 1         | The stack as Compose left it; `.env` pinning the previous build; the last line names the way back                                 |
| Failed, with no other build pinned | 1         | The stack as Compose left it; the pin unmoved                                                                                     |
| Refused                            | 2         | The stack unchanged                                                                                                               |
| Crashed                            | 3 or more | The stack unchanged; unused images pruned where the run reached that                                                              |
| Interrupted                        | 130       | The stack as far as Compose took it; the pin unmoved                                                                              |

**Every ending's causes are `./scripts/ops/deploy.sh --help`'s**, and the run's last line names the
way back where one is owed.

**Where `nginx -t` refused the configuration**, the checkout still holds the refused files, which
any later start of nginx, a reboot included, loads and fails on.

### When a run fails

1. **Read the run's last lines.** A failed start lists every service's state, then the last 60 lines
   of each service that is not running and healthy. A refused nginx configuration shows nginx's own
   line, and a crash names the command and its exit status.
2. **Find the line among [`spec.md`](spec.md#3-violation--remedy) §3's symptoms and do its remedy.**
   A line naming a secret file is [section 16](#16-the-secret-files)'s.
3. **Run the deploy again with the same tag**, `./scripts/ops/deploy.sh sha-1a2b3c4`. Nothing goes
   back by itself, so the site stays on the failed build, or down, until a run ends 0. To serve
   sooner, take the way back the last line names, never the build pinned before **after a deploy
   whose migration changed the stored data**, which that build cannot read.
4. **Where the fault is in the build itself**, revert its change on `main` or merge its fix, and
   deploy that tag ([below](#going-back-by-hand)). Going back is the section below, never past its
   floor.

### Going back by hand

**Going back moves the images alone.** The compose file and `nginx/` stay as the checkout holds
them, so the build gone back to runs under this checkout's configuration. **Where the run's last
line names this section**, a deploy of the older tag meets the same failure, so the way back is a
new commit on `main`, as the paragraph after the commands below says.

**`./scripts/ops/deploy.sh <older tag>` needs the registry**: its prune removes the older build's
images, which no container references, and its pull fetches them again. **Without the registry**,
start the build the last deploy replaced, whose images are still on the host, read its services,
then pin it:

```bash
docker image ls ghcr.io/felzab/frankfurtleague-backend
TAG=sha-1a2b3c4 docker compose up -d --wait
TAG=sha-1a2b3c4 docker compose ps --format '{{.Service}} {{.State}} {{.Health}}'
sed -i 's/^TAG=.*/TAG=sha-1a2b3c4/' .env
```

The first command lists the tags on the host, the second starts the one named, and the third lists
each running service. Pin with the fourth only once all four read `running` and `healthy`; one still
`starting` is read again a minute later.

**The registry is pruned by hand, if at all, and a prune keeps the build the server's `.env` pins
and the one before it**, the builds a way back pulls.

**Going back leaves the change on `main`**, so the next bare deploy ships it again. Revert it on
`main` through a pull request, or merge its repair, and once its `publish` job has pushed that tag,
`git pull` and deploy it. A revert of a change to a stored shape is itself one, so it deploys in
[section 2](#2-before-deploying-a-change-to-a-stored-shape-or-an-index)'s order, its migration
moving the data back.

**No build from before a deploy whose migration changed the stored data serves again**: the data has
moved past what it reads, so roll forward instead.

## 2. Before deploying a change to a stored shape or an index

**What a stored document may hold is its record model** — the model
`fl_backend/app/readback.py :: RECORD_MODELS` maps its collection to — and nothing in the database
refuses a document of another shape: the boot builds the indexes alone
(`fl_backend/app/core/constraints.py`). So a change to a stored shape lands with the migration that
moves every stored document into it, and the read-back command is what says they all moved:

```bash
docker compose exec -T backend python -m app.readback
```

On the server, from the checkout. It reads every document through its record model, writes nothing,
prints each refused document's collection, id and error location (a rule across fields naming the
record as a whole) and never a value, and exits 0 when every document validates, 1 when any is
refused, 2 when its settings could not be loaded or the database could not be read, and 3 when it
crashed, naming the error's type and the line that raised it and never its message. Its last line
counts the documents read and refused; a 1 without that line is Python's own, a module missing from
the image, say, or Compose's own, a container that is not running, and judged no document.

**It reads only the collections `RECORD_MODELS` names**, so a collection left behind under an old
name is read by nothing, and the new name, never written, reads as an empty collection with nothing
refused. Only the migration's own counts prove that a rename ran.

**Never run it inside the old image**: it judges stored documents against the models of the image it
runs in, so a run there reads the old shape clean. After the migration it runs in the new image:
from its published image before the deploy (step 4 below), and as above after it.

**A file that computes new values from stored ones comes with a read-only count**, which the owner
runs at an earlier [sitting](#23-a-sitting-against-the-cluster) while the site still serves,
settling each case it lists as the instructions handed with it say, until it ends with exit 0, then
once more before step 1. The migration file stops before its first write on the same cases, so a
case left unsettled stops the outage with nothing written.

**A stored name is renamed by a migration file the owner runs with `mongosh --file` in an outage,
after the old release stops and before the new one boots.** The old release reads and writes the old
name, so a rename run beside it breaks every read of the field. A new release booted first reads the
old name as missing. **This repository holds no migration runner and no migration**: the files
belong to the change that needs them, and every migration here is run by hand against the cluster as
a few generated files, each counting what it changes before and after. What is written here is the
order, begun once the change's `publish` job on `main` has succeeded (§1), since a tag never pushed
fails step 4's read-back with the site already stopped at step 2. It runs on the server in the
checkout, the files of step 3 running from the owner's machine at a sitting
([section 23](#23-a-sitting-against-the-cluster)) opened before step 1:

1. **Hold the background jobs**: add the line `RESTORE_HOLD=on` to the `.env` beside the compose
   file. The new frontend reads it as it boots at step 5 ([below](#what-the-hold-stops)).
2. **Stop the old release**, before pulling anything: `docker compose stop frontend backend`. Every
   page answers an error from here until step 5 ends. Then **make the copy**
   ([below](#the-copy-before-a-migration)), which step 3 waits for.
3. **Run the change's migration files** with `mongosh --file`
   ([section 23](#23-a-sitting-against-the-cluster)), in their order, each ending on its own check.
4. **The new build's read-back, from its published image**, `sha-1a2b3c4` standing for the tag of
   `main`'s head, which step 5's pull and deploy put live, so merge nothing between the two steps:

   ```bash
   docker run --rm --group-add 1003 -e DB_BASE_NAME=fl_main \
     --mount "type=bind,src=$PWD/secrets/backend_mongodb_uri,dst=/run/secrets/backend_mongodb_uri,readonly" \
     --mount "type=bind,src=$PWD/secrets/internal_api_key_base,dst=/run/secrets/internal_api_key_base,readonly" \
     --mount "type=bind,src=$PWD/secrets/internal_api_key_system,dst=/run/secrets/internal_api_key_system,readonly" \
     --mount "type=bind,src=$PWD/secrets/internal_api_key_admin,dst=/run/secrets/internal_api_key_admin,readonly" \
     ghcr.io/felzab/frankfurtleague-backend:sha-1a2b3c4 python -m app.readback
   ```

   The group, the database's name and the four secret files are the backend service's in
   `docker-compose.yml`, each file mounted on its own as Compose mounts it, so the `secrets`
   folder's mode, which [section 16](#16-the-secret-files) closes to other users, never reaches the
   container. A file missing on the host stops the command before it starts. **Its exit code alone
   decides**: 0, refusing nothing, lets the deploy go on, and anything else stops it here. A 1
   closing on its count lists each document the files did not move: correct the files, run them
   again, since each is safe to run twice, then the read-back again, until it ends 0. Any other code
   judged no document, as above: put right what its last lines name (a tag not yet published, a
   secret file missing, the database not answering), then run step 4 again, the old release staying
   stopped. A crash naming our code, or a 1 without the count, is the image's own: fix it on `main`,
   and once its `publish` job has pushed that tag, run step 4 with it.

5. **Deploy**: `git pull`, then `./scripts/ops/deploy.sh`. Where it fails, the command its last line
   names is never run, since the build before cannot read the renamed data (§1).
6. **The read-back**: `docker compose exec -T backend python -m app.readback`, exit 0.
7. **Lift the hold**: delete the line `RESTORE_HOLD=on` from that `.env`, then run
   `docker compose up -d --wait --force-recreate frontend`. The first hourly pass runs a minute
   after that boot.

**Where a file stops at step 3, boot nothing.** What it changed before stopping may be what the old
release cannot read, so run it again once its stop is understood: a migration file is written to be
run again. Only where the stop says nothing was changed may the old release start again, with
`docker compose start frontend backend`, nothing having been pulled yet. That starts the stopped
containers as they were created, so the hold's line does not reach them. Delete the line before the
next deploy, which would otherwise boot held.

### The copy before a migration

**The copy is the way back while the site stands still.** The daily snapshot can be a day old and
comes back only onto a cluster ([section 13](#13-after-a-restore-from-a-snapshot)); the copy holds
the minute before the migration and goes back in place. It stands on the server alone, readable by
root alone, and the server deletes it by itself once it is two days old. **Neither command below has
been tried yet**: the first real run is the trial, so step 3 waits until the copy has ended with
exit 0.

Once on each server, the folder and its rule, which systemd's daily clean-up keeps:

```bash
printf '%s\n' 'd /var/backups/frankfurtleague 0700 root root 2d' | sudo install -D -m 644 /dev/stdin /etc/tmpfiles.d/frankfurtleague.conf
sudo systemd-tmpfiles --create /etc/tmpfiles.d/frankfurtleague.conf
```

Then, in the checkout, with both services stopped:

```bash
docker run --rm \
  --mount "type=bind,src=$PWD/secrets/backend_mongodb_uri,dst=/run/secrets/uri,readonly" \
  --mount "type=bind,src=/var/backups/frankfurtleague,dst=/copy" \
  "$(sed -n 's/^    image: \(mongo:.*\)$/\1/p' docker-compose.local.yml)" \
  bash -c 'umask 077; mongodump --config=<(printf "uri: \"%s\"\n" "$(cat /run/secrets/uri)") --db=fl_main --gzip --archive=/copy/before.gz'; echo "exit $?"
```

The tools come from the image the local stack pins. The database's login reaches the tool as a
configuration file, the way [MongoDB's page](https://www.mongodb.com/docs/database-tools/mongodump/)
recommends, so no list of processes shows it. A Flex cluster lets the tool read every database but
`admin` (read 2026-12-30). **A migration of the sign-in store** needs a second run with
`secrets/frontend_mongodb_uri`, `--db=auth` and a file name of its own.

**To put it back**, before any service has started again: the same command, its last line replaced.
It drops each collection the copy holds and writes it anew with its indexes. A collection the
migration itself made stays, and is dropped by hand:

```bash
  bash -c 'mongorestore --config=<(printf "uri: \"%s\"\n" "$(cat /run/secrets/uri)") --nsInclude="fl_main.*" --drop --gzip --archive=/copy/before.gz'; echo "exit $?"
```

**Once the new build has served, the copy no longer goes back**: it would undo every registration,
result and erasure since. From then on the way back is
[section 13](#13-after-a-restore-from-a-snapshot)'s.

### Writing a migration file

**Each change of a stored shape brings its own files, which the owner runs and nobody keeps in this
repository.** Prove each on a throwaway database of production's version and shape first. A file:

- names its database by `db = db.getSiblingDB("<name>")`;
- counts what it will change, changes it, counts again, and stops with `exit(1)` where the second
  count is not 0;
- filters each write on the state that write moves a document out of, so a file that died halfway is
  run again;
- writes an integer as `Int32()` and an id as `ObjectId()`;
- `print`s what it did, as counts and never as names, since `mongosh --file` prints nothing by
  itself;
- drops an index on a name that goes before its first write, asking first whether it is there: a
  unique index reads every moved document as the same missing value and refuses the second;
- renames a path through a block that can be null, such as a contact's seat, in an update of its
  own, filtered on that path's `$exists`: `$rename` refuses the whole document otherwise;
- comes with a second, read-only file where it computes a value from stored ones, which counts each
  value the first would stop on and lists it by `_id`.

A new field reaches every stored document:

```js
db = db.getSiblingDB("fl_main");
const lacking = { hinweise: { $exists: false } };
print(`before: ${db.spielorte.countDocuments(lacking)}`);
db.spielorte.updateMany(lacking, { $set: { hinweise: null } });
const left = db.spielorte.countDocuments(lacking);
print(`after: ${left}`);
if (left !== 0) exit(1);
```

### What the hold stops

**The frontend reads `RESTORE_HOLD` once, as it boots**, so the line takes effect at the frontend's
next start and not before: a deploy's, or the recreate step 7 runs. Without it, the frontend's first
hourly pass runs a minute after its boot (`fl_frontend/src/scheduler.ts :: FIRST_PASS_DELAY_MS`), on
data no read-back has judged yet. While it holds:

- **No hourly pass runs**: no sweep, no pupils' deletion and no fixture confirmation. The frontend
  logs `scheduler.held` at its boot instead, so `docker compose logs frontend | grep scheduler.held`
  printing that line is the hold taking.
- **No mail leaves, a sign-in code included.** Every mail a write owes waits in the Postausgang for
  the first drain after the hold (`fl_frontend/src/core/afterResponse.ts :: drainSoon`). Sign in by
  passkey meanwhile.
- **The heartbeat alerts**, no pass pinging it (§9). That alert is expected until the hold lifts.
- **Nothing else stops**: the site serves, and every write a page or a form makes is stored.

**A change that only adds an index has nothing for the read-back to answer**: no stored document can
be in breach of a read index (`fl_backend/app/core/constraints.py :: SUPPORT_INDEXES`). The next
boot builds it, and fails loudly if it cannot. A new unique index is the exception: one aggregate
grouping the collection by its keys, counting the groups holding more than one document, says before
the deploy whether its build will meet a duplicate, which fails the boot. The boot's refusal,
`db.indexes_failed`, names the collection, the index and the server's code, and never the duplicated
value, which can be a person's name: the same aggregate over the index's keys finds it.

**Two index changes stop the deploy, and both for one reason.** `createIndexes` refuses a name
already held at different options rather than moving it, so `apply_constraints` raises and
`fl_backend/app/core/db.py :: lifespan` fails the boot — the old index still serving, which the
refusal does not say. **A changed retention bound** is moved first by the change's migration file,
setting the `expireAfterSeconds` of the index that bound keeps to the value the checkout about to
deploy declares, or the boot raises on the difference that is left. Each bound of
`fl_backend/app/shared/schemas/bounds.py :: RETENTION_BOUNDS` keeps one index of
`fl_backend/app/core/constraints.py :: TTL_INDEXES`, on `action_log`, `address_changes` and
`mailbox_anchors`.

**A uniqueness rule narrowed or widened by a `partialFilterExpression`** is a different index: the
change's own instructions drop the live one just before the deploy, and the boot builds the new one.
Going back to a build that declares the narrow one builds that again, so drop it again before the
retry.

## 3. Granting or revoking admin access

One thing admits an administrator: a grant in the `grants` collection, which the backend reads on
every admin-tier request and the frontend on every request. A removal takes hold on the next request
of both, an addition at its date, and nothing restarts. A backend that cannot answer admits nobody,
so the administration is shut while it is down.

- **Only the `owner` adds an administrator, removes one or hands the role over, on the
  „Administratoren“ page, each behind the passkey touch.** An addition holds
  `fl_backend/app/shared/schemas/bounds.py :: GRANT_WAIT_HOURS` hours after it, a removal and a
  handover at once; every holder is mailed each. Only the `owner` stops a wait. The new owner signs
  in once more before acting, a session older than the handover holding nothing.
- **Grant an address only where its mailbox is trusted as an administrator's.** A grant admits every
  passkey the address already holds, and the person's next sign-in by mailed code enrols the first
  one, so the mailbox is the authority either rests on. The grant page refuses an address the
  sign-in will not take, an umlaut being the case that turns up; a domain spelled in punycode
  (`xn--`) is taken as typed.
- **A banned address is granted by nobody, and a holder is banned by nobody**, a waiting row
  included: lift the ban, or withdraw or remove the grant, first.
- **`grants` is written by hand for two things alone: the first owner, before anybody can sign in,
  and recovery when the owner cannot sign in.** Write it with a file run by `mongosh --file`
  ([section 23](#23-a-sitting-against-the-cluster)) into the `grants` collection of the application
  database (`DB_BASE_NAME`, which `docker-compose.yml` names), and only into a database a boot of
  the release carrying `grants` has reached, since that boot creates its unique indexes. The row
  holds three fields: `address`, in the form the sign-in stores it
  (`fl_backend/app/shared/folding.py :: sign_in_identifier`), trimmed and lower-case, ASCII
  throughout; `admin_tier`, `owner` or `administration`; and `effective_from`, `new Date()`. A
  recovery first deletes every addition still waiting; it then demotes any other `owner` row, which
  `uniq_grant_owner` otherwise refuses, and writes a new row rather than repointing the old one.
  Removing a row by its folded address removes the grant, and the next hourly pass deletes that
  address's passkeys and sessions ([section 9](#9-checking-that-the-hourly-passes-have-run)). A hand
  write mails nobody and refuses nothing, which is why it serves these two cases alone; the
  statement itself is kept off this public repository.
- **Keep the `owner` grant standing.** No route removes it, and the boot warns `grants.no_grant`
  where no grant is left and `grants.no_owner` where no owner is.
- **A lost passkey is the administrator's own to replace while they hold another**, on Konto's
  „Sicherheit“ page, `/account/security`.
- **An administrator who has lost every passkey is removed and added again** by the `owner`, after a
  call to the person: the removal deletes their passkeys, and once the addition holds, their next
  sign-in by mailed code enrols a new one. For the `owner`, or where that wait is too long, delete
  the person's rows in the `passkey` collection of the `auth` database in the Atlas console instead.
  Until the rows are gone a code sign-in enrols nothing. No control offers a removal to a session a
  mailed code alone made: that would let a stolen mailbox swap the passkey.
- **A device that cannot enrol a passkey is no way in, and no setting here relaxes it.** The
  enrolment asks for a discoverable credential and a verified person (`authenticatorSelection` in
  `fl_frontend/src/core/auth/library.ts`), so an older desktop with no biometric and no PIN offers
  nothing. Give them a FIDO2 key with resident-key and user-verification support, or a second device
  to enrol from.
- **An act behind the passkey touch needs Safari 17.4 or later on a Mac, and iOS or iPadOS 17.4 or
  later on an iPhone or iPad.** On an older one the press can seem to do nothing; the repair is an
  update, or another device.
- **A revocation leaves the person's sessions in the `auth` database**, and they authorize nothing
  in the administration, so deleting them by hand is tidying rather than revocation.

## 4. When the application queue has been flooded

**The Bewerbungen list shows at most `LIST_LIMIT_DEFAULT` rows and says nothing of a cut**
(`fl_backend/app/api/bewerbungen/admin_router.py :: get_bewerbungen_admin`): the newest, and past
them every application with a confirmed seat. A flood therefore reads as a list holding that many
unconfirmed rows, and the oldest unconfirmed ones, where applications sent before the flood sit, are
the ones it hides; its filters narrow the rows it holds and reach no others. A read-only count on
`bewerbungen.saison_id`, run with `mongosh --file`
([section 23](#23-a-sitting-against-the-cluster)), tells how many there are.

1. **Close the window**: pause it in the season editor's „Bewerbungsfenster“ box. The next
   submission is refused, and no row already written is touched. An end moved to today still takes
   applications until midnight.
2. **Read the list for „Nicht gesendet“ within the 15 days.** A mailbox already holding
   `OPEN_LINKS_PER_MAILBOX` unanswered links of the season is mailed nothing for a new seat, and its
   sender is answered alike (`fl_backend/app/api/bewerbungen/public_router.py :: post_bewerbung`),
   so a real school's seat can stand behind a stranger's presses. „Link senden“ reaches it; left
   alone, the sweep erases the application on its day with nobody told. A registration counts the
   same way, and no page shows that it went unmailed: its row lapses on its deadline, and a press
   after that is mailed.
3. **Decide what can be decided.** The Sammel-Zusage takes complete applications alone, so the cut
   costs it nothing, and a marked Dublette keeps its mark though its partner may be among the hidden
   rows. A decided application stays listed, so the list does not shorten, and no route deletes a
   row. Unconfirmed applications go by themselves a day after their earliest outstanding seat's
   deadline.

**The bot check is what stops a script** (`fl_frontend/src/core/action.ts`). The edge's rate limit
on the submission ([`spec.md`](spec.md#13-nginx-routing) §1.3) only buys minutes against a flood
spread across many networks.

## 5. When somebody asks for their data, or asks us to change it

Access, rectification, objection, restriction and portability all arrive the same way and are
answered by one person by hand. The withdrawal of a consent is the person's own write on their
account page, or, where they ask by mail, an administrator's entry of it on „Widerrufe“ (below).
Erasure has its own mechanisms and is
[`../datenschutz.md`](../datenschutz.md#5-erasure-reaches-everyone-who-asks)'s; everything else is
this section.

**Every request by mail arrives in the league's mailbox**, whichever league address it was sent to;
the notice and every message name `fl_frontend/src/core/brand.ts :: KONTAKT_EMAIL`. The mailbox is
at Google Workspace, which a board member reads and which passes each message on to a member of the
association ([`../datenschutz.md`](../datenschutz.md#7-processors-and-third-parties)). There is no
ticket system: the mail thread is the record, and the action log records the writes you make rather
than the request that asked for them. **Once its matter is closed, delete the thread from the
league's mailbox by hand, the copies passed on to a member of the association from that member's,
and the matter's conversation on WhatsApp, Instagram or Threads where it has one**, as the published
notice promises: no setting deletes the league's mail or its messages there. **Every other message
the league exchanges, by mail or on WhatsApp, Instagram or Threads, one to one or in a WhatsApp
group, is deleted the same way once its matter is closed**, by whoever holds it; an organiser
deletes a WhatsApp chat's messages on their own phone.

**Establish who is asking and in which role, because the data sits somewhere different for each.**
One person can hold several: a pupil may also referee, and a contact person can be both.

Where each role's data is read:

- **Pupil.**
  - `/admin/saisons/{saison}/spieler/{spieler}`, in each season the person holds a squad row. Its
    section „Foto“ shows their own photo, or the default picture where they have none. The answer
    includes their own photo, which opens large from the pupil's row on the team's public page. The
    day the league released them (`saison_spieler.released_on`) stands on no page: a read-only query
    on their row finds it, run with `mongosh --file`
    ([section 23](#23-a-sitting-against-the-cluster)).
  - A registration still awaiting its team, which no page of the administration lists: a read-only
    query on `registrierungen.email` finds it, run with `mongosh --file`
    ([section 23](#23-a-sitting-against-the-cluster)).
  - Every match report entry naming them, a goal or a card with its colour and its minute
    (`spielberichte.bericht.scorers.spieler_id`, `spielberichte.bericht.cards.spieler_id`). No page
    lists these by person; a read-only query on those two fields finds them, run with
    `mongosh --file` ([section 23](#23-a-sitting-against-the-cluster)).
  - Every remark describing them by shirt number (`spielberichte.bericht.remarks`), which their
    erasure does not reach and which stands until the season-end strip. Read it in the reports on
    their team's fixtures of each season they played for it, against their number then.
- **Referee.**
  - `/admin/schiedsrichter/{schiedsrichter_id}`, and every fixture booked to them.
  - A fixture confirmation row for every fixture they were booked on and asked about
    (`spielbestaetigungen.party.schiedsrichter_id`). No page renders it; a read-only query on that
    field finds it, run with `mongosh --file` ([section 23](#23-a-sitting-against-the-cluster)).
  - The remarks, until the season-end strip, of every report on a fixture booked to them
    (`spiele.schiedsrichter.schiedsrichter_id`), which a referee booked before them may have
    written. A report names no writer, and its page shows it to the referee booked now alone, so a
    read-only query on that field finds them whole. A report they wrote on a fixture booked to
    somebody else since is found by no field.
- **Contact person.**
  - `/admin/saisons/{saison}/teams/{team_id}` for the season's seats, and
    `/admin/saisons/{saison}/bewerbungen/{bewerbung_id}` for the application it was collected on.
  - The fixture confirmations their seats were asked, which no page renders either (below).
  - The signed contract, on paper, which the league's management keeps.
- **Administrator.**
  - The sign-in store: the `auth` database, holding the address, the sessions, the sign-in codes and
    the passkey.
  - Their address on every log row they wrote (`action_log.by`, `/admin/log`), and on a grant's row
    as the grantee (`action_log.label`).
  - The grants: their own in `grants`, and each notice naming them still owed in `outbox`
    (`data.address`). A read-only query on those fields finds them, run with `mongosh --file`
    ([section 23](#23-a-sitting-against-the-cluster)).
  - Their address on each referee row whose licence they looked at
    (`schiedsrichter.schein_seen_by`), until that licence has run out. The referee editor's
    „Gesehen“ shows it, and a read-only query on that field finds them all, run with
    `mongosh --file` ([section 23](#23-a-sitting-against-the-cluster)).
- **Anyone else.**
  - The `auth` database's `verification` collection, which holds the address of whoever typed it
    into the sign-in form until the retention index removes the row (§14).
  - A pending address change someone typed it into as the new address (`address_changes.email`),
    found as the holder of a pending new address below.
  - An open report of a picture they gave it with, on that report's page under „Meldungen“
    ([section 29](#29-match-pictures-and-taking-a-picture-down)).

**Whatever the role, the answer includes the match pictures a person is recognisable in**, on the
pages of their matches. Nothing stores who is in one.

**Whatever the role, a pending change of their address and its owed notices are read apart.** The
address tool, `/admin/address-changes`, lists every running change with its new address, a holder's
to the owner alone; the editors show only that a change waits. A notice an ended change still owes
either address sits in `outbox` (`to`), and an effect's owed account carry on the change itself
(`address_changes.move.old`, `address_changes.move.new`); no page renders any of these, and a
read-only query on those fields finds them, run with `mongosh --file`
([section 23](#23-a-sitting-against-the-cluster)).

**Anybody who has signed in is in the sign-in store too, and no erasure leaves their account
behind.** A person's first sign-in writes their `user` row and a session in the `auth` database,
whatever their role. Their own deletion and an administrator's erasure delete the account with the
records; after any other erasure the account sweep deletes it within the hour once nothing
references the address ([section 9](#9-checking-that-the-hourly-passes-have-run)), a barred
address's included. While a record still references a barred address, its person cannot sign in to
delete it, so an administrator's erasure on their request is what deletes it. Read the store for an
access request: the `user` row whose `email` is the address as the sign-in box folds it, in lower
case (`fl_frontend/src/core/emailAddress.ts :: asSignInIdentifier`), and the `session` and `passkey`
rows whose `userId` is that row's `_id`.

**A contact person's fixture confirmations are found from the seats they hold.** A seat's answer
stores neither the address nor a name, only the seat it came from (`answer.by.seat`) beside the
reason typed from it (`answer.reason`). Their seats' answers are their club's rows of each season in
which they hold a seat now (`saison_id`, `party.team_id`, `answer.by.seat`), read beside that
season's contact block, which says whose seat it is; a row records the seat and never its holder, so
an answer given before they took the seat reads alike, and an erasure or a Widerspruch of an earlier
holder took the reasons typed from the seat. Send the fixture, the answer, its day and the reason.
**Once the season's contact block is cleared, its rows keep the answers alone**: the reasons go with
the block
([`../datenschutz.md`](../datenschutz.md#6-retention-is-bounded-where-a-bound-was-chosen)), so an
answer for that season names nobody to send.

`/admin/log` holds no person's name or address but an administrator's and a grantee's, so it answers
those two people's requests alone: the who filter finds the rows they wrote (`action_log.by`), and
the search over `label` the rows naming them as grantee, the one way to a person who wrote no row,
whom the who filter does not offer. Each of its rows is gone twelve months after the act it
recorded, which is the period an answer gives for it.

**There is no export route, so an access request is answered by composing what those pages show.**
Send the categories, the values, where each came from, who receives them
([`../datenschutz.md`](../datenschutz.md#3-the-processing-activities)'s recipients and its
[processor list](../datenschutz.md#7-processors-and-third-parties)), how long they are kept, and the
address for a complaint to the supervisory authority. Point at the published notice at
`/datenschutz` for the standing text rather than restating it in the mail.

**A ban is read on its own list.** `/admin/ban-list` shows each barred address, and an answer says
the row's reason, its day and the last season it covers.

**How long a record is kept is answered by its own clock rather than by hand**, as
[`../datenschutz.md`](../datenschutz.md#6-retention-is-bounded-where-a-bound-was-chosen) gives each.

**A rectification is the ordinary admin edit**, made on the page above. Two carry a trap worth
reading before you save: a club's new name shows on the matches of every season that is not `past`
([`../glossary.md`](../glossary.md#team)), and a referee's on every season's, a referee not being
season-scoped. A contact seat on a row whose season has ended or whose club has left it takes no
edit, since the contacts editor refuses such a row. The owner corrects such a seat by a hand write
in [a sitting against the cluster](#23-a-sitting-against-the-cluster), which reaches the site as
[section 20](#20-after-a-hand-edit-in-mongodb) says; its address moves only as the next paragraph
says. An erasure is no rectification: it deletes what the person asked to have corrected.

**An email address is not an ordinary rectification: it is who can sign in as the person.** A change
of an address moves, in one step, every pupil row, confirmed referee row, confirmed contact seat,
registration and grant the address holds, and an open report of a picture, so one sign-in stays
whole.

- **The person can still sign in.** Point them to Konto's „Anmeldung“ page, `/account/signin`, and
  its box „E-Mail-Adresse“. They type the new address under „Neue E-Mail-Adresse“ and press „Link
  senden“, an administrator touching a passkey first, confirm the change by the link mailed to the
  address on file, and then by the link that confirmation mails the new address, each within
  `fl_backend/app/shared/schemas/bounds.py :: ADDRESS_CHANGE_VALID_HOURS` hours; declining at either
  link ends it. Never start a change for a person who can sign in: a request arriving by mail proves
  nothing about who sent it.
- **The address on file is gone**: the school or the provider says the mailbox was deleted. This is
  the one route on which the league hands records to a new mailbox without the old one's consent, so
  establish who is asking through a channel the league already holds and the request did not arrive
  through, never by replying to the requesting mail: for a pupil, a confirmed contact person of
  their current team, the Trainer or the Ansprechperson on the season row, confirming in writing
  from their own confirmed address; for a referee, a call to the telephone number on their record,
  or in person at a fixture; for a contact person, an Ansprechperson, a Stellvertretung or a
  Trainer, another confirmed contact person of the same season row, confirming in writing from their
  own confirmed address. Where none of the three is possible, refuse and say why. Then start the
  change in the address tool, which asks for the two addresses alone. The new address confirms by
  link within `fl_backend/app/shared/schemas/bounds.py :: ADDRESS_CHANGE_VALID_HOURS` hours, and the
  change takes effect `:: ADDRESS_CHANGE_WAITING_PERIOD_DAYS` days later, judged again then: nothing
  left to move ends it, and so does any entry naming the new address, confirmed or not, a grant and
  an account still owed its carry among them, a holder's change taking the next bullet's rule; until
  then the address on file, should it still be read, stops it by the link in its mail. A stopped
  change means the mailbox is not gone: talk to the person before starting again.
- **The address holds a grant of access.** The change waits whole,
  `fl_backend/app/shared/schemas/bounds.py :: GRANT_WAIT_HOURS` hours after the new mailbox
  confirmed, the old address working until the hourly pass switches it, and every holder in effect
  is mailed at each step. That pass judges it on less, an entry nobody confirmed joining no two
  people: nothing left to move ends it, and so do another pupil signing in on the new address where
  a pupil row moves, a grant of the new address, an entry a person confirmed and an account still
  owed its carry. Where the holder keeps a live referee row and an unconfirmed referee entry stands
  at the new address, every pass fails to move it and logs it as passed over
  ([section 9](#9-checking-that-the-hourly-passes-have-run)), until that entry's link lapses or an
  administrator retires the entry. The tool starts a holder's change for the owner alone; the owner
  discards it there, and the old address's stop link ends it too.
- **The mailbox has passed to somebody else**, a school account given to a new pupil say. Whoever
  holds the address on file can sign in as the person, stop every change started here and start one
  of their own, and no administrator's route overrides them. The remedy is outside the site: settle
  it with the school or provider that reassigned the mailbox, and with the person through a channel
  the league already holds.
- **What refuses an administrator's start**: an address holding nothing a change moves, your own
  address, which you change on your own account page, and a new address another pupil signs in on
  where a pupil row moves, or any entry names, confirmed or not, which the confirmation would refuse
  too: where the two addresses are one person's, the league merges their records by hand. A banned
  new address is refused nothing: its link stops at the hand-out.
- **The owner's own mailbox, lost or hijacked.** The address on file answers an owner's own change,
  so whoever holds it can decline or stop every attempt, and this tool refuses it: the way out is
  §3's recovery write.
- **Re-send** a link in the address tool only while the change waits on the new mailbox, and not
  once another entry has taken the new address since the start. **Discard** a change there that
  turns out to be wrong. A change whose step lapses ends within the hour
  ([`../datenschutz.md`](../datenschutz.md#6-retention-is-bounded-where-a-bound-was-chosen)).
- **Once a change takes effect**, the person signs in anew on the new address. Where their account
  did not move with it, the account sweep deletes the replaced address's account within the hour
  once nothing else references it ([section 9](#9-checking-that-the-hourly-passes-have-run)).
- **A referee who has not confirmed.** Correct `kontakt.email` in the referee editor. The save
  itself kills the link that went to the old mailbox, mints a fresh one and mails the corrected
  address, so nothing further is owed and the old link opens nothing. An address change moves no
  unconfirmed referee row: until they confirm, the save is their address's one route.
- **The holder of a pending new address**, a mailbox a change was started for. Until the change
  takes effect, that address reaches nothing of the person's. `/admin/address-changes` names it as
  the change's new address: discard the change there, which takes the address out of the change's
  record. Where the holder asked for their data to be deleted, the erasure itself ends the change
  alone and leaves the records standing, the holders told where it was a holder's confirmed change.
  The link's own „Ablehnen“ ends the change while the link is valid, and the address on file's own
  link does it from the other side.
- **A retired referee who has not confirmed.** Correct `kontakt.email` in the referee editor. The
  save stores the address, mails nothing and kills the old link, since a retired referee takes no
  booking to consent for; reactivating them later mints a fresh link and mails it to the corrected
  address.
- **A contact seat on an application.** Correct it with „Sitz bearbeiten“ on the seat's row of the
  application's review page, which writes the person the seat holds. It mints the fresh link, voids
  the old one and restarts that seat's deadline, and where one person holds two seats it writes
  both. A confirmed seat's answer goes with the old entry, and the person is asked again. It refuses
  a seat an erasure emptied and a decided application, and never reaches a season row.

**A person asking to change their own address is pointed to their account page.** Every account's
address changes there, confirmed by the address on file's link and then by the new mailbox's; an
administrator starts a change only for a lost mailbox, as above. A person holding only contact seats
changes theirs there too. Where they cannot sign in, an administrator may instead seat them afresh
in the contacts editor under the new address, on a row still in its season: the seat is then a new
entry, its consent, media choice and birthdate asked again through the fresh link, and the old
entry's records stay at the old address. A row whose season has ended or whose club has left it
takes no fresh seat: the address change above moves a confirmed seat there, and the hourly pass
empties an unconfirmed one past its own day.

**A consent withdrawn by mail is entered on „Widerrufe“, `/admin/withdrawals`, for the address the
mail came from, and never by an erasure or an edit by hand.** Paste that address, tick exactly what
the mail withdraws, and press „Eintragen“. A name, or photos and videos, have a box for the website
and one for Instagram: tick both where the mail names no place. A mail withdrawing its consent
without naming one ticks every box. Where „WhatsApp“ is ticked, also stop writing to the person on
WhatsApp and take them out of the WhatsApp groups
([section 28](#28-ending-the-leagues-whatsapp-contact-with-a-person)). The entry reaches every
record the address holds, and where the page's question says that nothing of it is granted, tell the
person so. Only the person can consent again, on Konto's „Deine Einträge“, `/account/entries`.

**A mail „Widerruf: …“ or „Konto gelöscht: …“ to every administrator is acted on as this entry is**,
with no entry made: it tells of a person's own withdrawal on „Deine Einträge“, of their own erasure
on Konto, or of a team admitting a registration that answers no to a consent they gave before, and
says what to remove.

**„Widerrufe“ refuses the administrator's own address**, whose consents they withdraw themselves on
„Deine Einträge“, **and any holding a grant, to anyone but the owner**, each before anyone confirms.

- **A mail from another address than the one the records hold**, or written for somebody else, is
  answered by asking the person to write from the address their record holds, or to withdraw on
  „Deine Einträge“ after signing in with it: the entry acts for the typed address alone, and nobody
  withdraws for another person.
- **A mail withdrawing on one record alone**, one season's seat say, is pointed to „Deine Einträge“,
  which withdraws record by record: the page withdraws on every record the address holds.
- **A withdrawn name** leaves the public squad page and the fixture list at the next read, and
  deletes a pupil's own photo in the same step; check the squad page before you answer. A name
  withdrawn for Instagram you take off the league's Instagram by hand. An admission carries a
  registration's withdrawal onto the pupil.
- **A withdrawn media consent**, the website's, deletes a pupil's own photo in the same step. Take
  down by hand, as the privacy notice promises, whatever they are recognisable in at the place they
  withdrew for: every match picture, with „Foto entfernen“ in the match's editor, and every photo,
  video or interview on the league's Instagram.

**A post on Instagram names nobody whom the season's „Spieler“ list shows under „Kein Name auf
Instagram“**, a choice of its filter „Stand“. A post showing a face beside a name also needs „Fotos
und Videos auf Instagram“.

**Taking a contact person off their seat is an erasure, unless the seat's own link still takes their
Widerspruch.** On an application, which of the three cases below you are in is decided by that
seat's own link, not by the person's role; a seat on a team's season row is the fourth:

- **The seat is unanswered and its link still works.** Their own Widerspruch, on the confirmation
  page the link opens, empties the seat at once and tells the Ansprechperson, where one stands, was
  mailed and is not the person objecting, so the school can name somebody else. Send them the link
  again rather than erasing for them; the record then says the person refused rather than that an
  administrator removed them. **A second link to a barred address is never mailed**, though the link
  the address already holds still opens on its form. Once the school has named a replacement, seat
  them with „Sitz bearbeiten“ on that seat's row of the application's review page, which sends the
  new person their own link and restarts that seat's 14 days alone: the application goes once any
  other signatory's own day passes unconfirmed, so re-send that one too where they need longer. It
  is acceptable again once every seat still filled has confirmed. An erased seat offers no such
  control: without a signatory the application takes only the Absage, without its Trainer it stands.
- **The seat has already answered, or the link is over**, its deadline passed or its application
  decided. The link takes no answer, and the route is „Löschungen“ like any other.
- **The application has been decided.** „Löschungen“, as above.
- **The seat is on a team's season row.** Its person's own link takes their Widerspruch while it is
  live, and the Widerspruch empties the seat and mails nobody, an administrator having entered them.
  A lost link is sent again, and a lapsed one until the hourly pass empties its seat, with „Link
  senden“ on that seat's row in the team's editor, which replaces the old link whole; an emptied
  seat is typed in again, which mails its own link. „Link senden“ refuses a row whose season has
  ended or whose team has left it, though a link such a row already holds still takes a Widerspruch.
  Where no live link is left, or the seat has already answered, the route is „Löschungen“.

**A pupil's request by mail to come off the website has two answers**, and which one you give is the
person's to choose:

- **They want off the website and out of the league.** „Löschungen“ on the address their record
  holds, which takes the squad rows with the person and asks no retirement first.
- **They want their name withheld and their place kept.** Enter it on „Widerrufe“ as above, or point
  them to Konto's „Deine Einträge“, `/account/entries`, which they reach by signing in with the
  address their record holds. **Never edit a consent block by hand**, in the console or anywhere
  else: a choice the person did not make is not their consent.

Tell them that the first cannot be undone, and that the second deletes their own photo and is theirs
to change back on „Deine Einträge“.

**Objection, restriction and portability have no mechanism and need none at this scale.** Answer the
person in writing: say what is held, on what basis, and what you have done. Where a restriction is
agreed, the only reliable form it can take here is removing the data, which is the erasure route.

**What to do for a deletion, in this order:**

1. Erase only for the address the request came from, or point the person to deleting their data on
   Konto after signing in with it. The erasure clears every record that address holds, in every
   season and every collection, and reaches a record only where its address is spelled the same once
   capitals are lowered.
2. On `/admin/erasures`, type the request's date and channel into „Referenz der Anfrage“, as „Mail
   vom 04.12.2026“, and no name: it labels the row on `/admin/log`, which outlives the person.
3. Read the counts, then press „Löschen“, also where the page says that nothing stands there: an
   open report of a picture may hold the address.
4. Where the dialog notes that the account may stand, press „Löschen“ again.
5. Where „Eingeteilte Spiele“ was above zero, find those matches a new referee.
6. Stop writing to the person on WhatsApp, delete the league's chats with them and take them out of
   the groups ([section 28](#28-ending-the-leagues-whatsapp-contact-with-a-person)).
7. Take down their name on the league's Instagram, any photo, video or interview of them there, and
   every match picture of them on the website. Their own photo is gone with the erasure.
8. Delete every mail and message they sent the league: in the league's mailbox, in the mailbox of a
   member it was passed on to, and on Instagram, Threads and WhatsApp.
9. Where the person signed a team's contract or stands in it as the third contact, ask the owner
   about the paper copy: how long the league may keep it is put to a Datenschutzexperte
   ([issue 240](https://github.com/felzab/frankfurtleague/issues/240)).

**What to write to the person:** that their data is deleted, and what outlives it for a time:

- the database's backups, by the snapshot window
  ([`../datenschutz.md`](../datenschutz.md#5-erasure-reaches-everyone-who-asks));
- the mails the league sent, at the mail provider, for the period the notice states
  ([`../datenschutz.md`](../datenschutz.md#7-processors-and-third-parties));
- what Google, Meta, WhatsApp and a private mail provider keep of the messages by their own rules,
  and what a group's other members keep.

**The page refuses two kinds of address, and says so before anyone confirms**: the administrator's
own, which goes through their account page or the owner; and any holding a grant, to anyone but the
owner. An address another address's pending change would move to is refused at the final press
alone, where the changing address holds a grant and the administrator is not the owner. **A referee
row whose address a hand edit emptied is reached once the person's own address stands on it again**
([`../datenschutz.md`](../datenschutz.md#5-erasure-reaches-everyone-who-asks)): on a row the person
has not confirmed, save that address in the referee editor, which on a row still in service mails
them a confirmation link first, then erase it; a confirmed row's editor refuses the save and the
address tool finds no row by an empty address, so rewrite it by hand as
[section 9](#9-checking-that-the-hourly-passes-have-run) rewrites a pupil's. The page mails the
person only where an account went, the deletion notice. **Erasing an administrator's address tells
every administrator, as a revoke does**: the grant's end goes out with the other changes of access,
the notice naming no address.

**Answer as soon as what you need is gathered, and where it will take longer say so in the first
reply rather than after it.** Where the answer needs the Datenschutzexperte, the person is told that
in the same reply.

**A false birthdate is found by a person, and the answer is a decision and a ban rather than a
rule.** Everyone enters their own birthdate, at their own confirmation, and nothing verifies it:
what surfaces is somebody recognising the person or the school saying so.

1. **Decline the application**, where the person stands on an open one.
2. **Bar the address at `/admin/ban-list`**, behind the passkey touch, with the reason in your own
   words and no person named in it, since the row outlives that person's erasure
   ([`../glossary.md`](../glossary.md#sperrliste--ban_list)). An address holding a grant, or named
   as the new address of a holder's running change, is refused until that ends
   ([section 3](#3-granting-or-revoking-admin-access)). The write mails the person where the address
   holds a sign-in account and ends its live sign-ins; a press that fails with „Etwas ist
   schiefgelaufen“ is entered again, which also ends a sign-in a failed sign-out left running.
3. **Erase the address on „Löschungen“**, since the ban takes nothing away, with the ban's day as
   the „Referenz der Anfrage“, and do by hand what every erasure asks (above).

**Beyond the sign-in the ban stops the league's mail and nothing else**: a form still takes and
stores a barred address, and a link already mailed still opens. An administrator reads the
applications alone, so only there does a person keep a barred address out: a pupil's registration is
admitted by the team's contact people, whom nothing tells of a ban. It has to be confirmed first,
though, and the link that confirms it is never mailed to a barred address. **A ban ends by itself on
31 December, five years after the year it was entered in**, the day the page and the ban's own mail
name. Lift one earlier from the page, once its reason is gone, as a person who lied about their age
reaching the floor their seat asks for; a lift mails nobody, so a lift on a request is answered in
that mail thread.

## 6. When personal data has been exposed

A personal-data breach is reported to **Der Hessische Beauftragte für Datenschutz und
Informationsfreiheit** in Wiesbaden, through its Art. 33 form at datenschutz.hessen.de, **within 72
hours of becoming aware of it** — requesting the upload link does not stop that clock. That is
mirrored from the authority's own pages, which move without us and were read on 2026-09-02.

The clock starts when a person becomes aware, and nothing here raises an alert, so the first minutes
are yours to spend on the steps below rather than on looking for one.

**The fix can ship at once: a deploy loses no log line.** Every service logs to the host's journal,
which keeps a replaced container's lines ([section 7](#7-the-journals-age-limit)).

**What those logs can and cannot answer.** A line lives between eight and nine days, and a flood can
take one sooner (section 7). The edge's access line carries the visitor's address, the path without
its query and the browser identifier (`nginx/shared/http.conf :: log_format fl_json`), so no mailed
link's token is in it, and a sign-in code travels in a request body rather than a URL. **nginx's
error line repeats the request line whole, its query with it**, on an upstream failure among other
causes; a link page's location writes no error line at all (`nginx/shared/site.conf`). The same
request reached Cloudflare whole, and what Cloudflare keeps is settled in its dashboard rather than
here.

**The durable answer to "what was changed, and by whom" is the action log rather than a container
log.** Every recorded act appends a row carrying who acted, what they did and to which record
([`../glossary.md`](../glossary.md#aktion--action_log_entry)). A row names nobody but an
administrator, so an erasure leaves it standing and takes that address out.

**Then, in this order:** contain it; establish which people and which categories are affected, from
the two records above; report inside the 72 hours with what is established and what is not — a
report may be completed later, and a late one may not; and tell the people affected wherever the
risk to them is high. Write down what you established and when you established it: the authority
asks, and no log above outlives its bound.

## 7. The journal's age limit

**Every production service logs to the host's journal** (`docker-compose.yml :: x-logging`): the
edge's access lines, which name each visitor's address, the application logs and the backend's
`journal.act` lines. **The published notice gives them nine days**
(`fl_frontend/src/core/serverCopy.ts`), and journald ages nothing by default, so the limit is a
drop-in on the host that no file in this repository can install. **It is in place before the first
deploy on a server**, since every service logs to the journal from that deploy on. This writes it,
creating its directory where the host has none:

```bash
printf '%s\n' '[Journal]' 'Storage=persistent' 'MaxFileSec=12h' 'MaxRetentionSec=204h' | sudo install -D -m 644 /dev/stdin /etc/systemd/journald.conf.d/frankfurtleague.conf
```

**Both age settings are needed.** journald deletes an archived file only once its first entry is
older than `MaxRetentionSec`, and never touches the file it is still writing, so `MaxFileSec`
archives that file every twelve hours. Together they give a line between eight and nine days of
life. `Storage=persistent` keeps the journal on disk across a reboot, where a `journal.act` line has
to outlast one ([section 13](#13-after-a-restore-from-a-snapshot)).

**A second drop-in keeps the lines out of the system log**, which would otherwise hold a copy of
each for weeks. Ubuntu's own `syslog.conf` turns the forwarding on, and a file of the same name
under `/etc` replaces it; a line in the league's drop-in would not do, since Ubuntu's file sorts
after it and the last setting of a key wins:

```bash
printf '%s\n' '[Journal]' 'ForwardToSyslog=no' | sudo install -D -m 644 /dev/stdin /etc/systemd/journald.conf.d/syslog.conf
```

Where a drop-in already stands, as when the deploy refuses on it, remove it first with `sudo rm` and
its path, since `install` fails to replace a file ([section 16](#16-the-secret-files)).

Apply both, then read back the settings that hold and the oldest line the journal holds:

```bash
sudo systemctl restart systemd-journald
systemd-analyze --no-pager cat-config systemd/journald.conf | grep -E '^(Storage|MaxFileSec|MaxRetentionSec|ForwardToSyslog)='
sudo journalctl --output=short-iso | head -n 1
```

The second command prints every assignment of the four keys in the order journald reads them, and
the last line of each key is the one that holds: `Storage=persistent`, `MaxFileSec=12h`,
`MaxRetentionSec=204h` and `ForwardToSyslog=no`. Once the drop-ins have stood nine days, the oldest
line the last command prints is at most nine days old. The deploy reads `MaxFileSec`,
`MaxRetentionSec` and `ForwardToSyslog` by these exact spellings, and refuses an equal value spelled
otherwise, such as `false` for `no`.

**Two other bounds can take a line sooner, and neither can keep one longer.** journald deletes the
oldest files once the journal fills its share of the disk. That share is by default a tenth of the
file system, and at most 4 GB. It also drops lines one service writes past its rate limit, by
default 10,000 in 30 seconds. Every container logs through `docker.service`, so all four share that
budget. A flood of access lines can therefore cost `journal.act` lines, which is why a restore reads
the mail threads beside them.

### Reading a service's lines

**Read a service's lines with Compose in the checkout**, or with `journalctl` by the container's
name, which outlives a recreate:

```bash
docker compose logs --since 2h backend
sudo journalctl -t "$(docker compose ps --format '{{.Name}}' backend)" --since "2 hours ago" --output=cat
```

`docker compose logs` reads the current container alone; `journalctl` reads every container that
held the name, so it is the one reaching back past a deploy.

## 9. Checking that the hourly passes have run

**The heartbeat answers it.** After every hourly pass the scheduler
(`fl_frontend/src/scheduler.ts :: armScheduler`) pings Better Stack's heartbeat monitor, with
`/fail` where a job threw, left owed deletions or erasures, or the drain gave a mail up or could
send none, its output naming each: `account failed`, `erasure left 3`, `outbox gave up 2`. The
monitor alerts on a failing ping and on a missing one. **A missing ping means no pass finished**:
the frontend process holds the timer, so the container can be up while the timer inside it is not;
or a drain is stuck, and the drain of every later pass waits on it. Recreating the frontend arms a
fresh timer, and the pass that follows does whatever the missed hours owed, every job selecting on
dates, lapses and season statuses rather than on the hour.

**The monitor is made by hand in Better Stack, and production's frontend refuses to boot without its
address** (`fl_frontend/src/core/config.ts :: PRODUCTION_ONLY_REQUIRED`). So before a server's first
deploy:

1. In Better Stack, create a heartbeat monitor expecting a ping every hour, with a grace period of
   15 minutes, which a slow pass stays inside.
2. Set its alerts to the owner's personal address alone, as every monitor's are
   ([`spec.md`](spec.md#19-the-monitors) §1.9).
3. Copy its address, which begins `https://`.
4. On the server, in the checkout, write it into `secrets/betterstack_heartbeat_url` by
   [section 16](#16-the-secret-files)'s line for a frontend file.
5. Where the stack runs already, recreate the frontend ([section 16](#16-the-secret-files)).

**When it alerts, read the frontend's pass lines, then the backend's at the same time.** Each pass
that did anything writes one `scheduler.pass` line carrying every job's counts, and a job that threw
writes `scheduler.job_failed` naming it:

```bash
docker compose logs --since 2h frontend | grep -E 'scheduler\.(pass|job_failed)|outbox\.given_up|address_change\.(account_not_moved|carry_failed)|account\.(references_failed|passkeys_failed|delete_failed)|grants\.passkeys_not_deleted'
docker compose logs --since 2h backend | grep -E 'transactions\.(row_passed_over|pass_cut)'
```

| Line or count                                                      | What it means                                                                                 | What to do                                                                                                                                                                                                                                                      |
| ------------------------------------------------------------------ | --------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| No ping                                                            | The timer or a drain is stuck                                                                 | Recreate the frontend: `docker compose up -d --wait --force-recreate frontend`                                                                                                                                                                                  |
| `scheduler.job_failed`                                             | That job, or each of its calls that failed, one line apiece; every other job ran              | Read the backend's lines under the line's trace id                                                                                                                                                                                                              |
| A `_failed` count above zero, or `<job> left <n>`                  | Rows passed over; the pass itself finished                                                    | Find each in `transactions.row_passed_over` and repair its record                                                                                                                                                                                               |
| `transactions.row_passed_over`                                     | One row the pass could not write, or a season it passed over whole, named by id; it stays due | Repair the record its error names; the next pass takes it                                                                                                                                                                                                       |
| `transactions.pass_cut`                                            | The pass reached its deadline; what it saved stands                                           | Nothing: the next pass goes on from that row                                                                                                                                                                                                                    |
| `stored_data_invalid` naming pupils left out of the deletion       | A stored address no request matches, which only a hand edit leaves                            | Rewrite the address by hand, as below                                                                                                                                                                                                                           |
| `address_change.carry_failed`                                      | A confirmed change's account was not carried                                                  | Nothing: the next pass carries it                                                                                                                                                                                                                               |
| `address_change.account_not_moved` at `WARN`, `reason: "occupied"` | The new address held an account of its own                                                    | Nothing: the person signs in there anew                                                                                                                                                                                                                         |
| `account.passkeys_failed`                                          | Passkeys at an address holding no grant were not deleted                                      | Nothing: the next pass asks again                                                                                                                                                                                                                               |
| `account left <n>`                                                 | Accounts or passkey holders the pass could not judge or delete                                | Read the `account.` lines; `account.references_failed` carrying `no_owner` takes the row below, and recurs every pass until repaired                                                                                                                            |
| `account.references_failed` carrying `no_owner`                    | The backend reads no live `owner` grant, so the account sweep deletes nothing                 | Repair `DB_BASE_NAME` in `docker-compose.yml`, or write the `owner` grant (section 3)                                                                                                                                                                           |
| `outbox gave up <n>`                                               | The drain gave mails up                                                                       | Read each `outbox.given_up` line: its kind, status and the provider's name. A mail the hand-out finds past its deadline writes none: read its Postausgang row's state and last `delivery_reason`, kept until its `erase_at`                                     |
| `outbox sent none`                                                 | The provider refuses every mail, or answers nothing                                           | In Resend, read the account's state: a spent quota, a suspended or replaced key, a domain no longer verified, an outage. Each waiting mail stays until its deadline, and the next pass sends it once the account sends again. No sign-in code arrives meanwhile |
| `grants.passkeys_not_deleted`                                      | A removal's passkey deletion failed; the grant is gone                                        | Nothing: the account sweep's next pass deletes them                                                                                                                                                                                                             |

**A row passed over stays due, and every later pass names it again** until its record is repaired:
`database_failed` is a write the database refused, `stored_data_invalid` a stored value the answer
cannot carry, with the fields refused, and `unhandled_crash` any other failure, with the file, line
and function it was raised in. A `transactions.pass_cut` carrying `unknown_outcome` names a row
whose commit went unanswered; a later pass meets it again only if it was not written.

**A pupil's stored address no request matches is rewritten by hand**, since no route reaches it: the
address tool and the account page find a pupil by the folded address alone
(`fl_backend/app/api/spieler/services.py :: build_self_pupil_filter`). Rewrite it with a file run by
`mongosh --file` ([section 23](#23-a-sitting-against-the-cluster)): a spelling that differs from its
fold only in case, surrounding spaces or the domain's form to that fold, and an empty one or one the
address rule refuses to the folded address the person is established to hold, as
[section 5](#5-when-somebody-asks-for-their-data-or-asks-us-to-change-it) establishes a lost
mailbox's.

**While no pass runs, the promises the hour carries go unkept**: a lapsed address change keeps its
new address, and a change past its waiting time stands until the next pass
(`fl_frontend/src/features/address-change/sweep.ts :: runAddressChangeSweep`). Nor does the account
sweep, which deletes each sign-in account no record references any longer, and the passkeys and
sessions of every address holding no grant
(`fl_frontend/src/features/account/sweep.ts :: runAccountSweep`), so a grant removed by hand loses
them at the next pass.

**The first passes to meet a running season's unasked fixtures are a burst**, spread over as many
hourly passes as the pass's deadline needs, so a long first pass then is expected.

**The owner's one-time steps, before and in the first season's first weeks:**

- **Once, before the first registration links go out, the mail provider's plan is raised above the
  Free plan's 100 mails a day.** Each pupil is mailed at least twice, at the registration and at the
  admission, so a season's squads need far more than a day's 100. Past them every mail waits for the
  next day, and a sign-in code refused that day is not sent again. The line goes once the plan is
  raised.
- **Once, when a referee first holds a booked fixture and a mail carrying „Widersprechen“ has gone
  out, the referee's match report and that mail's page are each opened on an iPhone and on one other
  phone**, which no automated run reaches. A page failing on either phone is a defect to fix, and
  the line goes once both are opened.

## 10. The mail provider's dashboard

**None of this is in the repository**, and the webhook is inert until it is done. Step 3 is a file
on the server, and it is the one that stops the frontend booting; every other step is read or taken
in the mail provider's console, the last one's record in the zone's DNS.

1. Create an endpoint at `https://<the league's domain>/api/mail/delivery`.
2. Subscribe exactly six events — `email.delivered`, `email.bounced`, `email.complained`,
   `email.suppressed`, `email.failed` and `email.delivery_delayed` — and **neither `email.opened`
   nor `email.clicked`**, which the record says are not subscribed
   ([`../datenschutz.md`](../datenschutz.md#7-processors-and-third-parties)).
3. Copy the signing secret into the server's `secrets/resend_webhook_secret`, owned as §16 says.
   **It begins `whsec_` and must be pasted with that prefix**: the verifier accepts the value either
   way, and the boot check does not, deliberately — refusing at start beats answering 400 to every
   event. The frontend reads it once it is recreated (§16).
4. Confirm open and click tracking are off for the sending domain, which is a second switch from
   step 2.
5. Confirm the API key's permission under API Keys: the frontend's one key holds sending access on
   all domains, not full access (read 2026-11-16). A replacement is written as a new
   `secrets/auth_resend_key` and reaches the frontend once it is recreated (§16). Send one mail and
   see it arrive before the old key is deleted, since a key bound to the wrong domain answers every
   send 403. The webhook's signing secret of step 3 is another secret and stays.
6. Confirm the sending domain: receiving off, the Forge sending engine active, which sends from
   `us-east-1`, its region Ireland, which serves only the provider's fallback engine, and its
   return-path record `mail.frankfurtleague.de`, a CNAME to `send.forge.rmta.net` that Cloudflare
   serves DNS only. The zone's `_dmarc` TXT record reads `v=DMARC1; p=quarantine;`.

**The failure mode is silent and then abrupt.** The provider disables an endpoint that keeps failing
and mails the account; nothing in the product reports it, and re-enabling is done here by hand. A
frontend that boots without the secret crash-loops rather than answering, which is the boot check
doing its job.

**A disabled endpoint shows as every message sent since it went quiet standing at `sent`, with no
delivery event after it**, while the messages before carry a delivered or refused state.

## 13. After a restore from a snapshot

**An erasure, a withdrawal and a picture's removal must hold after a restore too**, which brings
back what each took, so each is run again as this section says
([`../datenschutz.md`](../datenschutz.md#5-erasure-reaches-everyone-who-asks)). A restore is
contemplated for two things: a hand-run migration that succeeded against a mistyped path (§2), and a
mistaken erasure, for which the snapshot window is the only route back. The steps, in the order they
are done, each explained below:

1. **Write down the moment the snapshot to restore was taken.**
2. **Hold the frontend**: add the line `RESTORE_HOLD=on` to the `.env` beside the compose file, then
   run `docker compose up -d --wait --force-recreate frontend` in the checkout.
   `docker compose logs frontend | grep scheduler.held` prints one line once the hold has taken.
3. **Stop the application services too**: `docker compose stop frontend backend`. Atlas asks that
   nothing reads or writes the cluster while it restores.
4. **Restore the snapshot in the Atlas console**, onto the cluster it was taken from, and write down
   the moment the restore completed. Atlas deletes the cluster's data before it restores, and the
   cluster answers nothing meanwhile.
5. **Run the migration files of every deploy the snapshot predates**, where there are any, in their
   order, as §2 runs them. Then start the services with `docker compose up -d --wait`, whose boot
   also builds each index the snapshot lacks, and run §2's read-back: exit 0.
6. **List the `journal.act` lines between the two moments.**
7. **Delete each removed picture again, set each withdrawal again, then run each erasure again**, a
   former owner's only after §3's recovery.
8. **Re-enter the squad rows and registrations written since the snapshot.**
9. **Re-run every grant and ban change made inside the window.**
10. **Activate again each season whose activation the snapshot predates.**
11. **Lift the hold**: delete the line from that `.env`, then run
    `docker compose up -d --wait --force-recreate frontend`.
12. **Write to the clubs and referees the window reached.**

**The two moments bound what the restore undid.** The lines between them are acts the restore took
back, and an act after the second is the restored site's own, which stands as its person made it.

**A migration the snapshot predates is run again before anything reads the restored data.** The
snapshot holds the shape from before that deploy, which the running release cannot read. So the
application services stay stopped until its files have run, as §2's order keeps them. Those files
are the ones the owner kept for that deploy, each written to be run again.

**The hold keeps every hourly pass off the restored state until the steps are done.** The steps run
on the admin pages, so the frontend serves from step 5 on, and what the hold stops is §2's
([What the hold stops](#what-the-hold-stops)). Unheld, a pass would do harm nothing undoes:

- **The pupils' deletion** would delete each pupil due by the date, a returning pupil whose squad
  row the snapshot predates among them, and nothing brings one back.
- **The fixture confirmations** would mail seat holders and referees whose erasure has not run
  again, and the retention sweep would remind the seats of erased people.
- **The drain** would send what the snapshot held unsent.

The heartbeat alerts until step 11, and no sign-in code is mailed meanwhile: sign in by passkey,
which every administrator holds and which the owner's steps ask for anyway.

**The action log cannot be the list, because the restore rolls it back too; the backend's
`journal.act` lines are.** Everything written between the snapshot and the restore is gone, the
log's own rows about it included. Every erasure a person or an administrator asked for left its
lines in the backend's stream. So did every consent a person withdrew, every Widerspruch made
through a seat's link or a referee's, and every removal of a picture by an administrator, its pupil
or a team's contact person, whether its commit landed or lost its answer. A line names its act,
`erasure`, `withdrawal`, `objection` or `removal`, and where its person stood by id, with no address
or name:

- **`records`**, as `collection/id`. On an erasure's line, each record one address alone holds. On a
  withdrawal's or a Widerspruch's, the record the act landed on, which on a seat's row or an
  application holds other people too. On a removal's, the picture.
- **`seats`**: a withdrawal's or a Widerspruch's seats by name. An erasure's are
  `collection/id/seat`, its row holding other people, and a confirmed seat's carries that seat's
  `einwilligung.confirmed_at` as a fourth part.
- **`rows`**: an erasure's every other field that named the address, as `collection/id/path`, so a
  row naming two people says which of them this is.
- **`choices`**: a withdrawal's.
- **`act_id`, `part` and `parts`**: one act across the several lines a long one takes (below).

The season rule's deletions write none, the rule deleting the same pupils again on its own.

**List the lines between the two moments** from the host's journal (§7), each in the `journal.act`
message, every value in a field of its own. Docker cuts a line at 16 KiB, so an act naming more than
a line holds, as a former owner's can, takes several. Each carries the same `act_id` and its `part`
of `parts`, and every step below reads the parts of one `act_id` as one line. A part the command
does not find leaves that act's list short, so read the mail thread for it. The times are UTC, and
the name is every backend container's, across deploys:

```bash
sudo journalctl -t "$(docker compose ps --format '{{.Name}}' backend)" --since "2026-10-15 03:00:00 UTC" --until "2026-10-15 09:40:00 UTC" --output=cat | grep '"journal.act"'
```

**A line outlives its act only as long as the journal keeps it** (§7), so read the mail thread
beside the lines for every request that arrived by mail. A line whose commit lost its answer may
name an act that never landed, and running it again wrongs nobody, the person having asked for it.

**A thread deleted once its matter closed is restored in the league's mailbox** (§5), a club's and a
ban's below as well as a request's. Google keeps a deleted message restorable for 30 days, and the
Workspace's administrator for 25 more
([`../datenschutz.md`](../datenschutz.md#7-processors-and-third-parties)), longer than a snapshot's
about 8 days. Delete each from the mailbox again once the steps that read it are done (§5).

**Each removed picture is deleted again first, since the restored site shows it**, by a file run
with `mongosh --file` ([section 23](#23-a-sitting-against-the-cluster)): the `pictures` documents
whose ids the `removal` lines name. An id the snapshot does not hold needs nothing.

**Each withdrawal and Widerspruch is set again by a file run with `mongosh --file`** too, from the
fields of its line, the person's evidence having gone with the lost window:

- **A withdrawal** is set again on its record; a seat's in the `einwilligung` of each seat its
  `seats` name, and no other. A pupil's withdrawal of either choice for the website also deletes the
  `pictures` document whose `owner_id` is that pupil, as the withdrawal did.
- **A seat's Widerspruch** empties its seats again.
- **A referee's** erases the entry again: its file sets the record's `confirmation.deadline` to the
  day before the run, so the next hourly pass erases it as an objection does, its coming bookings
  with it.

A line names each choice by its field in the `einwilligung` block, and the file sets it to `false`.
A choice granted since by evidence later than the line stands. A person who made one of these acts
and whose record the restore does not hold needs nothing.

**Then run each erasure again on „Löschungen“, with the address its line shows**: keyed on the
address, the erasure reaches every other record it names. Read it in the restored rows, in this
order, never elsewhere on the row, since a seat's row and another person's change hold other people:

- a `records` entry: the address on that record, as §5's list of roles names it;
- a `seats` entry, `collection/id/seat`: `kontakte.<seat>.email` on that row. A seat passes from one
  person to another, so the seat may hold someone else:
  - An entry with a fourth part, the seat's confirmation day, whose day the restored seat's
    `einwilligung.confirmed_at` differs from: read past it, the seat holding someone else. An empty
    stamp is no such difference: the person may have confirmed after the snapshot, so read that
    entry as an unconfirmed one.
  - An entry without one, or read as such: all of a line's entries must give one address, and an
    address they disagree on is read past. A line of unconfirmed seats alone has nothing to agree
    with, so ask the club who sat there first;
- a `rows` entry, `collection/id/path`: the field at that path on that row.

The entries a restored row no longer holds, written after the snapshot, are read past. An address
with no entry the snapshot holds left nothing the restore brought back. A line naming nothing at all
took a sign-in account alone, which goes with the account sweep's first pass after the hold, and
needs nothing. A restored row does not look erased, and each role's guard reads something the
restore took away:

- **A referee.** The whole row is back, with its names, its club, its licence and who looked at it,
  and its contact members. Every booking the erasure had left naming nobody or taken off names them
  again, so nothing reads as erased and they are editable and bookable. The erasure does all of it
  again.
- **A pupil.** The person, their photo and their squad rows are back and standing, and every line-up
  entry, goal and card the erasure had left naming nobody names them again. The erasure takes them
  and clears the entries again, asking no retirement first.
- **A contact seat.** Every seat that address held is back and filled. The erasure is keyed on the
  address, so the matched address is the whole input — and its counts take in records written since
  the snapshot as well, which is why section 5 says to read them before pressing.
- **An administrator.** Every grant the address held, an `owner` grant included, is back and admits
  them. The erasure removes the grants again, where a `DELETE` of the grant would not do: it refuses
  an `owner` grant. **The owner runs it again, behind the passkey touch**: the page refuses a grant
  holder's address to anyone else
  ([section 5](#5-when-somebody-asks-for-their-data-or-asks-us-to-change-it)). **A former owner**
  who handed the role over and was then erased comes back as the `owner` row, the handover being
  undone with everything else, and the person the role passed to is an administrator again or holds
  nothing. Nobody who holds no owner's power can erase that address, and the row's holder is the
  erased person. So §3's recovery write runs first: it demotes that row and writes the true owner's,
  as §3's recovery says; only then does the owner run the erasure. The same applies to a handover
  the restore undid with the old owner still present: that person is the owner again until they hand
  over afresh.
- **A record holding no address.** No erasure reaches one
  ([`../datenschutz.md`](../datenschutz.md#5-erasure-reaches-everyone-who-asks)), so no line names
  it.
- **Anybody who had signed in, whatever their role.** The `auth` database is on the same cluster, so
  a restore of the cluster brings back their `user`, `session` and `passkey` rows with everything
  else. Once the erasure above has run again, the account sweep's first pass after the hold deletes
  each, a barred address's included (section 5).

**Then re-enter the squad rows and registrations written since the snapshot**, from the clubs' mail
threads. The pupils' deletion runs on the state the last steps leave, so a returning pupil whose row
is back by then is no longer due.

**Then re-run every grant and ban change made inside the window**, which the restore undid as it
undid the erasures, and which nothing re-runs:

- **A grant removed, or a handover completed, after the snapshot is back as it was.** A restore
  mails nobody, and the grant admits its holder again; an erased administrator's goes with their
  erasure above. Remove any other again with `DELETE /grants/{grant_id}`, or hand over again
  ([section 3](#3-granting-or-revoking-admin-access)). A grant added after the snapshot is gone and
  is added again, its wait starting anew. The record of each is the mail every change sent every
  holder.
- **A ban entered after the snapshot is gone, and one lifted after it is back.** Enter each again at
  `/admin/ban-list`, which owes the person its notice again, sent once the hold is lifted. Lift the
  others there. The mail thread that asked for each is the record, the log having rolled back with
  it.

**Then activate again each season whose activation the snapshot predates.** The first pass after the
hold runs the pupils' deletion over the state the steps above re-entered. Its deletions follow the
date again: it writes no line.

**Once the hold lifts, the first pass runs a minute after the boot**, pinging the heartbeat, and the
drain sends what waited, so these follow:

- **The Postausgang came back with the snapshot**, so every mail open in it then goes out with the
  first drain, a second time where the lost window had sent it already, beside the mails the steps
  above owed.
- **The retention sweep repairs itself**, its clocks being stored dates, but a deletion notice
  already sent whose stamp the restore took back is sent a second time, that sweep mailing before it
  erases.
- **The fixture confirmations ask once more about what the window asked**, the restore having taken
  back every confirmation row minted and every answer given since the snapshot:
  - **A request mailed inside the window** names a row that is gone; the first pass mints the
    fixture again and mails a fresh request.
  - **An answer given inside the window** is gone, and the fixture reads unconfirmed again: the
    club's Übersicht asks for it once more, from the row the snapshot holds or the one the first
    pass mints.
  - **A referee's answer given inside the window** is gone with their row. Their decline also took
    them off the fixture, so the restore books them onto it again with no row, and the first pass
    mails them a fresh Einteilung; until they agree again the fixture names no referee.

**Write to each club mailed inside the window**, which the mail provider's list of sent messages
names by subject, that an answer given on its Übersicht in those days is to be given again there.
Write the same to each referee booked onto a fixture still to come, at the address their record
holds, a decline included. No record the restore keeps says which of them answered.

**A match report sent or corrected inside the window is gone, and nothing tells its referee**: the
fixture reads as the snapshot left it, open on the referee's Übersicht where no report stood then.
No record names whose report went, the log being rolled back too. A report can be sent or corrected
at any time from the match's kick-off until its season ends. So write to the referees booked on
every fixture played by the restore day in a season the restore leaves running, which the fixture
list names. Ask them to look at their Übersicht and enter again what it lacks. An administrator's
correction made inside the window is gone too.

**Nothing needs running for the caches.** A restore clears no cache tag, so the public pages serve
what they cached before it for at most the lifetime [section 20](#20-after-a-hand-edit-in-mongodb)
states. That includes the people erased again and the publication consents withdrawn again above.

## 14. The `auth` database's indexes

**Every production boot of the frontend builds them, and serves the site whether or not each is
built** (`fl_frontend/src/core/authIndexes.ts :: AUTH_INDEXES`). An index the boot could not build
is one `auth.index_unbuilt` line naming it, and only a line with no `code` is built again before the
next boot, on the first heartbeat the store answers as a writable server. An index the store already
holds builds nothing and succeeds, so a boot leaves one unbuilt only in a release changing the list
or after an index was dropped by hand. A deploy prints any such line as a warning
([section 1](#1-deploying-a-build-and-going-back-to-an-earlier-one)). After every restart below,
read the frontend's log for that event from the container's own start, since a restart keeps the
container and the lines it logged before:

```bash
since="$(docker inspect -f '{{.State.StartedAt}}' "$(docker compose ps -q frontend)")"
docker compose logs --since "$since" frontend | grep auth.index_unbuilt
```

**Read it once nine seconds for each entry of the list have passed since that start, under a minute
for today's list.** Each build waits at most the client's selection, checkout and socket bounds of
three seconds each (`fl_frontend/src/core/db.ts`), and the entries are built one after another, so
the boot's last line comes within that.

**A line with no `code` needs nothing**: the frontend builds that index again on the store's next
heartbeat. For any other, restart the frontend (below), which tries again. Where the line comes
back:

- `85`: an index on the same key stands and serves under another name, so give the list's entry the
  name the Atlas console shows, in a release.
- `11000`: rows share a value the index keeps unique. Group the collection on the key in the Atlas
  console to find them; which row stays is a judgement about those accounts.
- `13`: the sign-in store's database user lacks `readWrite` on `auth`, which the Atlas console
  grants.

**For a release changing an index's key or options, drop the old one in the Atlas console as it
deploys, then restart the frontend**: `createIndex` refuses a name already held at other options and
builds nothing in its place, so the old index would otherwise stand for good. A restart boots the
frontend again, which builds every index:

```bash
docker compose restart frontend
```

**The two expiry indexes are the retention.** The library writes an `expiresAt` on every
`verification` row and every `session` row and deletes neither on a schedule: an expired
verification row goes when some later sign-in reads that collection, and a session row when its own
cookie comes back. With an expiry-after of zero seconds the stored value is the deletion time.
**`verification` is the one that matters**: the sign-in action is public, and the library writes the
row before the send gate is consulted, so the address of anyone who submits the form is held until
the index removes it.

**An index dropped by hand after a boot is reported by nothing until the next one.**

## 15. When a sign-in code does not arrive

**To the person, every reason a code does not arrive looks alike, but the hourly cap**: the page
answers one sentence whether a code went or not, so the frontend's log is the only record, and no
line on this path carries the address. Ask when they tried and read that window:

- `auth.sign_in_gate_failed`: the send gate could not read what the backend holds for the address,
  its ban included, so it sent nothing — the backend unreachable, failing, or answering unreadably.
- `auth.sign_in_gate_address_refused`: the backend refused the address as none its own rule accepts,
  though the sign-in form took it; the two address rules disagree.
- `auth.code_send_failed` or `auth.sign_in_failed`: the gate admitted the address, and owing the
  code to the Postausgang, or the library call around it, failed.
- `outbox.given_up` with `kind: "sign_in_code"`, a warning: the provider refused the code, or its
  one send failed or could not be made. `status` is the provider's answer where one came, and
  `delivery_reason` its own name for the refusal. The code's Postausgang row is erased with the code
  ten minutes after the ask, so this line is the record.
- `auth.code_mail_capped`, an info line: five codes had been asked for the address inside the hour,
  so this one was sent nothing and the person was told there were too many tries. The five count
  every request, a stranger's and one the gate refused included, so an address can be capped with
  nothing mailed; retries during a backend outage spend a person's hour the same way.
- `auth.deletion_link_capped`, an info line: a signed-in person asked for an account deletion link
  past their address's five mails of the hour, codes and links counted together, so nothing was
  minted or mailed and the press read as sent. A link they already hold stands for its day.

**A refusal by the gate writes no line.** It refuses an address that is barred, or that holds no
record of its own (`docs/glossary.md :: Konto`) and none awaiting its confirmation; an address whose
records all await confirmation is mailed, to be told so once signed in, unless it is barred. So a
quiet window means a refusal, or a message the provider accepted and the mailbox never showed, whose
bounce the delivery webhook reports (§10). An administrator's grant is read on that same call
(`fl_frontend/src/core/signInGate.ts :: mayReceiveSignIn`), so an administrator too is mailed
nothing while the backend does not answer.

## 16. The secret files

**Every credential is a file under `secrets/`, beside the compose file**, under one name on the host
and at `/run/secrets/` in its container ([`spec.md`](spec.md#12-mounts-and-secrets) §1.2). Which
service reads which, and each file's owner and mode on the server, is that section's table. **A file
holds its value and nothing else**: no `NAME=`, no quotes, no comment. Each of the three readers,
the two applications and the connector, drops a trailing newline and surrounding blanks, and
everything else in the file is part of the value.

**Each machine has its own.** The internal keys and the sign-in secret authenticate one machine's
processes to each other, so a development machine generates fresh ones and never copies
production's. **A development machine holds no production login outside a sitting**
([section 23](#23-a-sitting-against-the-cluster)): the local stack hands its services an inline
config naming its own database, so the machine holds no database URI file.

**On a development machine, `./scripts/ops/local.sh` writes each file the local stack reads where it
is missing or empty**, from `openssl rand -hex 32`, and prints none. A file holding a key is kept,
so the machine keeps its `auth_secret` and with it its sign-ins.

`openssl rand -hex 32` is the 64 characters every key's floor or length demands. Neither of the
provider's keys is written: nothing outside production sends mail, and the provider sends its
delivery events to production alone. Nor is `turnstile_secret_key`: outside production the bot check
verifies with Cloudflare's published passing secret, so the local stack hands the frontend the site
key that secret passes, `TURNSTILE_SITE_KEY=1x00000000000000000000AA`
([Cloudflare's testing page](https://developers.cloudflare.com/turnstile/troubleshooting/testing/),
read 2026-10-04). **Production holds the widget's own pair**, the site key in `docker-compose.yml`
and the secret in `secrets/turnstile_secret_key`, both from the Cloudflare dashboard's Turnstile
widget, and refuses to boot on either published test key.

**On the server, `secrets/` needs no reader but its owner, the login user**: the Docker daemon,
which runs as root, mounts each file, and every write below runs under `sudo`. A new checkout holds
no `secrets/`, since git ignores it: `mkdir -p secrets` makes it, and `sudo chmod o-rx secrets`
closes it to other users. Each file's own mode guards its value either way.

**On the server, each file is owned by the user that reads it**
([`spec.md`](spec.md#12-mounts-and-secrets) §1.2): a new value is written without ever existing
under another owner or mode, and without passing through the shell's history. Each line writes the
value under a new name and renames it over the old, so the old value stands until the new one is
whole, and Ubuntu 26.04's `install` refuses to replace a file
([Launchpad bug 2146464](https://bugs.launchpad.net/ubuntu/+source/rust-coreutils/+bug/2146464),
read 2026-12-05). For a value its provider's dashboard issues, run the line for its owner, paste the
value from the dashboard, press Enter, then Ctrl-D, which ends the input only on an empty line:

```bash
sudo install -o 65532 -g 65532 -m 400 /dev/stdin secrets/tunnel_token.new && sudo mv secrets/tunnel_token.new secrets/tunnel_token
sudo install -o 1001 -g 1001 -m 400 /dev/stdin secrets/<a frontend file>.new && sudo mv secrets/<a frontend file>.new secrets/<a frontend file>
sudo install -o 1002 -g 1002 -m 400 /dev/stdin secrets/<a backend file>.new && sudo mv secrets/<a backend file>.new secrets/<a backend file>
sudo install -o root -g 1003 -m 440 /dev/stdin secrets/<an internal key>.new && sudo mv secrets/<an internal key>.new secrets/<an internal key>
```

A line stopped before its Ctrl-D can leave `<file>.new` behind, which `install` then fails to
replace: remove it with `sudo rm secrets/<file>.new` and run the line again.

**Each service reads its files once, as it boots**, and Compose recreates a container for a changed
definition or image, never for a file's new content. So a value replaced on a running stack takes
effect only once the services reading it are recreated, which
[`spec.md`](spec.md#12-mounts-and-secrets) §1.2's table names. A wrong
`secrets/turnstile_secret_key` fails every bot check until then. Run this in the checkout, naming
those services. The wait judges each service once, so the second command reads them after it: the
recreate has taken once each is listed `running` and `healthy`.

```bash
docker compose up -d --wait --force-recreate frontend backend
docker compose ps --format '{{.Service}} {{.State}} {{.Health}}' frontend backend
```

- **The three internal keys** are read by both application services, so recreate `frontend backend`
  together.
- **A frontend file** recreates `frontend`, and **`backend_mongodb_uri`** recreates `backend`.
- **`tunnel_token`** is read by the connector alone, so recreate `cloudflared`.

**Where a service refuses to boot naming a file**, its last lines say which fault, and a failed
deploy prints them. A missing file is written, an unreadable one is given the user and mode above,
and a blank one is written again.

**Where it names an `INTERNAL_API_KEY_*`, that key carries a character outside the class or holds
another internal key's value** ([`spec.md`](spec.md#12-mounts-and-secrets) §1.2). Generate all three
again on the server, each with
`openssl rand -hex 32 | tr -d '\r\n' | sudo install -o root -g 1003 -m 440 /dev/stdin secrets/<key>.new && sudo mv secrets/<key>.new secrets/<key>`.
Both containers are recreated by the command above, so the new keys never meet the old.

**After a suspected leak of `internal_api_key_admin`, generate all three the same way.** Its holder,
reaching the backend on the private network, can act as any administrator. So rotating is not
finished until `action_log` has been read for every `grants` write since the leak. Every grant
nobody can account for is then removed on the „Administratoren“ page.

**A new `auth_secret` signs everybody out.**

**No copy of a production value is kept outside the server**, so after a lost server each is issued
again or made anew:

- **Issued again in its provider's dashboard**, then written as above:
  - `tunnel_token`, on the tunnel's page in Cloudflare;
  - `auth_resend_key` and `resend_webhook_secret`, in the mail provider's console
    ([section 10](#10-the-mail-providers-dashboard));
  - `turnstile_secret_key`, on the Turnstile widget in Cloudflare;
  - `betterstack_heartbeat_url`, on the heartbeat monitor in Better Stack
    ([section 9](#9-checking-that-the-hourly-passes-have-run));
  - `frontend_mongodb_uri` and `backend_mongodb_uri`, each user's password reset in the Atlas
    console and set into the connection string its "Connect" dialog gives.
- **Made anew on the server** with `openssl rand -hex 32`: the three internal keys, as above, and
  `auth_secret`, which signs everybody out once.

## 17. When a sign-in answers too many tries

**„Zu viele Versuche“ ("too many tries") on the sign-in page means one of three limits**, and the
step the person was on tells which:

- **On asking for a code, the address's mail cap**: five codes or deletion links had been asked for
  it inside the hour, so nothing was mailed, and §15's `auth.code_mail_capped` line marks it. A
  stranger typing the person's address spends that hour the same way.
- **On typing a code, the code's own tries**: it had been typed wrong three times, which spends it
  for good. A new code starts again at none, so nothing needs lifting; the ask spends one of the
  address's five of the hour.
- **On either step, the edge's limit on requests from one network**, which nginx answers itself
  (`nginx/shared/site.conf`) and which lifts within a minute.

The cap's rows sit in the `auth` database's `verification` collection under `sign-in-mail-`, each
carrying a keyed hash rather than the address, so no row can be picked out for one person:

- **An administrator needs nothing**: a passkey sign-in never meets the cap.
- **Otherwise it lifts by itself**, each row expiring an hour after it was written, removed by the
  `verification` index in §14.

A code typed in a browser that did not ask for it is refused as a wrong one and counted nowhere, the
info line `auth.code_not_asked_here` naming its trace: a person who meets „Falsch oder nicht mehr
gültig“ for a code they just received has typed it in another browser, in one that keeps no cookies,
or in one that has asked since for another address.

## 18. A Dependabot pull request or alert

**Dependabot opens a pull request for each update `.github/dependabot.yml` schedules, and for each
alert a security update can fix.** Each runs the whole of CI, and none merges by itself.

**At the least twice a year, before the applications open and before the first match, merge what
waits, deploy, and open the site.** The site runs for months without a hand, but Cloudflare supports
a release of its connector for one year only
([Cloudflare's page](https://developers.cloudflare.com/cloudflare-one/networks/connectors/cloudflare-tunnel/downloads/),
read 2026-12-29), and the one `docker-compose.yml` pins is the only way in.

- **A green pull request is merged**, and deployed by
  [section 1](#1-deploying-a-build-and-going-back-to-an-earlier-one) once its `publish` job on
  `main` has succeeded.
- **A red one waits on a hand step**, pushed to the bot's branch:
  - a new Node: `fl_frontend/package.json :: devEngines` moved to the image's tag, then
    `pnpm install` to rewrite the lockfile;
  - Playwright or orval: the journeys' Playwright image pin, or `pnpm run contract`;
  - a frontend security update under a day old: nothing but a re-run of its failed job a day on.
- **Any other red one is an update that breaks a check**: repaired on the bot's branch, or closed
  with its reason.
- **A pull request Dependabot cannot update**, its log under Insights, Dependency graph, Dependabot
  naming an error such as "Dependabot can't resolve your JavaScript dependency files", is carried by
  hand: the same releases on a branch of its own. Dependabot closes its pull request once `main`
  holds them
  ([GitHub's troubleshooting page](https://docs.github.com/en/code-security/reference/supply-chain-security/troubleshoot-dependabot/dependabot-errors),
  read 2026-12-05). A package a `patchedDependencies` entry keys is such an update, pnpm refusing it
  with `ERR_PNPM_UNUSED_PATCH`, so its patch is read again and moved to the new version on that
  branch.
- **pnpm's own release moves by hand**, `fl_frontend/package.json :: packageManager` and
  `fl_frontend/Dockerfile :: PNPM_VERSION` together, on the monthly frontend pull request's branch
  where a newer one is out: the image's offline install fails where the two differ.
- **Next and the sign-in library are watched by hand**: on GitHub, `vercel/next.js` and
  `better-auth/better-auth` with Watch, Custom, Security alerts, whose mail comes on the day of a
  release. Next is patched here, so no security update opens for it (`ERR_PNPM_UNUSED_PATCH` above),
  and GitHub's own list named such a release up to two weeks late in November 2026.
- **An alert on a package production runs** is fixed by its security update, merged and deployed as
  above, or by hand where Dependabot opens none.
- **An alert on a development-only package whose fix the package pulling it in does not yet admit**
  is dismissed as a tolerable risk, its comment naming that package, whose own update brings the
  fix. GitHub's preset auto-triage rule is on, and left such an alert open on 2026-12-02.

## 19. The database's storage alert

**Nothing in this repository watches how full the database is, and the production tier has a hard
limit**: 5 GB of documents and indexes together. What a write meets past it is unverified: MongoDB's
page on the limit states the size and not the behaviour, so plan for every save failing at once.
Nothing bounds how much one signed-in person writes: the alert below shows one person writing far
past any legitimate day as surely as many people at once or the growth of the match pictures or the
action log, and the log page shows which team's seats or which referee wrote it, whose address a ban
then stops.

**No alert reads the limit's own measure, documents and indexes together.** The one size condition a
Flex cluster takes a threshold on, `DB Data Size is`, reads documents alone, so it is set low enough
to leave the indexes room. The `Flex metric outside threshold` alert, which would read both, is not
offered for this cluster: the owner read the condition list on 2026-12-05, though MongoDB's list of
alert conditions names it for Flex clusters.

1. In the Atlas console's alert settings for the project, an alert on `DB Data Size is` above 2 GB
   notifies the owner's personal address alone, as every monitor does
   ([`spec.md`](spec.md#19-the-monitors)). A new project adds it.
2. Read it back in the console's list of alert settings.

The condition and the limit are MongoDB's Atlas documentation's, which moves without us:

- the conditions and what each measures:
  <https://www.mongodb.com/docs/atlas/reference/alert-conditions/>
- the limit and what it counts: <https://www.mongodb.com/docs/atlas/reference/flex-limitations/>

**When it fires, find the collection that grew**, from the cluster's collection and index sizes in
the Atlas console. The alert warns in time only while the indexes stay smaller than the documents:
where they outgrow them, lower its threshold below 4 GB times the documents' share of documents and
indexes, which keeps a fifth of the limit in hand.

## 20. After a hand edit in MongoDB

**A hand edit reaches the site within Next's `minutes` lifetime**, and nothing needs running. Every
cached league read keeps that lifetime: the first visit a minute or more after an entry was filled
still gets the entry and refills it behind its answer, and an entry nobody visits for an hour
expires, so the next visit waits for a fresh read. A save made on the site clears every cached entry
at once; a hand edit, a restore and the hourly passes clear none.

## 21. The repository's settings

**GitHub holds them and no file here can read them**, so this is a check the owner makes in the
repository's settings, the two packages' and his own account's, after any change there:

- **Rules, Rulesets: one ruleset targets the default branch, its enforcement Active.**
  - It requires a pull request, with zero approvals: a sole maintainer cannot approve his own.
  - It requires one status check, `verify`, which fails on any other job's failure
    ([`spec.md`](spec.md#16-the-verification-gate) §1.6). A required check no job reports blocks
    every merge.
  - It blocks force pushes and restricts deletions: every published `sha-` tag names a commit of
    `main`, which a rewrite would leave behind.
  - Its bypass list is empty, since an exemption would exempt the force push it refuses.
- **General, Pull Requests: merge commits alone, squash and rebase off.** A merge keeps each commit
  and its body, which carries what the diff cannot
  ([`../writing.md`](../writing.md#commit-messages)).
- **Security and quality, Advanced Security: the dependency graph, Dependabot alerts and Dependabot
  security updates on.** GitHub's alerts are the one source of advisories for both applications, so
  the graph lists the packages of both, the npm ecosystem's and the Python one's.
- **The same page: secret scanning and push protection on**, so a credential pushed by mistake is
  refused or reported.
- **The same page: private vulnerability reporting on**, since `SECURITY.md` sends a reporter to the
  form it opens.
- **The same page: code scanning's default setup on**, chosen as "Default" beside "CodeQL analysis",
  since no workflow file here configures one: it analyses each push to `main` and each pull request
  into it.
- **Actions, General: "Require approval for all external contributors"**, so a stranger's pull
  request runs no workflow unread.
- **Actions, General, Actions permissions: selected actions alone allowed**, the list
  `gh api repos/felzab/frankfurtleague/actions/permissions/selected-actions` prints read against the
  `uses:` lines under `.github/`. A pattern no line uses is removed there, and an action the list
  does not name fails its run with GitHub's own message.
- **Actions, General, Workflow permissions: the read-only token, and "Allow GitHub Actions to create
  and approve pull requests" off**, so no workflow writes beyond the job that declares it.
- **Each package's settings, Manage Actions access: this repository alone**, so no other
  repository's workflow pushes an image under the site's name.
- **The owner's account: no token holds `write:packages` or `delete:packages`**, neither a personal
  token under Developer settings nor the GitHub CLI's login, whose scopes `gh auth status` lists.
  The publish job pushes every image, and a package is deleted from its own settings page
  ([section 26](#26-when-the-league-ends)). `gh auth refresh --remove-scopes delete:packages` takes
  the scope off the CLI's login.
- **The same login holds no `workflow` scope**, which GitHub asks of a push changing a file under
  `.github/workflows/`. Such a push is preceded by `gh auth refresh -s workflow` and followed by
  `gh auth refresh --remove-scopes workflow`.

## 22. When a monitor alerts

**The alert names its monitor, and [`spec.md`](spec.md#19-the-monitors) §1.9 says what that
monitor's failure means.** The heartbeat's alert is
[section 9](#9-checking-that-the-hourly-passes-have-run)'s. Docker restarts a service whose process
exits, never one that only reads unhealthy, so a hung service stays hung until it is restarted. For
the other two monitors, in the checkout on the server:

1. **Find the service that is not healthy**:
   `docker compose ps --format '{{.Service}} {{.State}} {{.Health}}'`. Each service reads `running`,
   and each with a healthcheck `healthy` beside it.
2. **Read its lines since the alert** with [section 7](#reading-a-services-lines)'s commands, the
   `--since` set to the alert's time.
3. **Find the line among [`spec.md`](spec.md#3-violation--remedy) §3's symptoms** and do its remedy.
   Where the readiness probe alone fails and the backend reads healthy, the backend reaches no
   database: read the cluster's state in the Atlas console, since no restart here reaches it.
4. **Where no symptom fits, restart the service**: `docker compose restart <service>`. Compose reads
   the tag `.env` pins, so the restart reaches the build that runs; where no `.env` pins one,
   [`spec.md`](spec.md#3-violation--remedy) §3's row for `deploy through scripts/ops/deploy.sh`
   applies. The restart stops the container as a deploy does, each request it accepted ending inside
   the service's `stop_grace_period` (`docker-compose.yml`), and starts it again as it was created,
   so a changed compose file or image waits for a deploy.
5. **Read the services again** as step 1 does, then the monitor once it next checks. A service that
   fails again after its restart has its fault in the build: [section 1](#when-a-run-fails)'s
   step 4.

## 23. A sitting against the cluster

**Every file run with `mongosh --file` runs from the owner's machine**, a migration, a read-only
query or a hand write alike. The cluster's access list admits the server alone, and its two database
users are the services' own, so a sitting opens a temporary way in and closes it again the same day.
The cluster's address, the user's name and its password stay in the Atlas console and the password
manager, never in a file or in this repository.

1. **The shell answers**: in a terminal in the folder holding the sitting's files,
   `mongosh --version` prints a version. Where it does not, install the MongoDB Shell from MongoDB's
   download page and open the terminal again.
2. **Let the machine in**: in the Atlas console's "Database & Network Access", "IP Access List", add
   the current address as a temporary entry of at most six hours. The list then holds two entries,
   the server's and this one, which reads active before the next step.
3. **Add a temporary user**: on the same page's "Database Users", add a user with an autogenerated
   password, kept in the password manager for the sitting alone. Make it a temporary user of at most
   six hours. Its privileges follow what the sitting's files do:
   - **A sitting whose every file only reads** may give it the built-in role "Only read any
     database" (`readAnyDatabase`). That role reads every database but `local` and `config` and
     writes none, so it costs no data, and it spares mapping each file to its databases.
   - **A sitting with a file that writes** gives it the specific privileges the files need and no
     built-in role: `read` on a database a file only reads, `readWrite` on one it writes, so a write
     aimed at any other database is refused. The application database is the one `DB_BASE_NAME`
     names, and the sign-in store is `auth`.
4. **Run each file** with the address the cluster's "Connect" dialog gives for the shell, which
   holds no password, and the user of step 3:
   `mongosh "<the address>" --username <the user> --file <file> --password`. The password is pasted
   at its prompt. Each file's last line says whether it finished.
5. **Close the way in**: delete the temporary user, then the temporary entry, then the password from
   the password manager. The users' list holds the services' two users again, and the access list
   the server's entry alone.

**Both temporary entries expire by themselves**, so a sitting cut short still closes within six
hours; closing them at its end returns the access list to the server alone at once.

## 24. Setting up a server and its accounts

**Each step is made once, on a new server or a rebuilt one**, in this order, and each section it
links says how and why. The server runs Ubuntu 26.04 LTS, which `lsb_release -d` prints. **Where
only the server is lost**, the accounts below stand, and every secret can be issued anew
([section 16](#16-the-secret-files)). **Where an account is lost too**, it is made first:

- **Atlas**: a Flex cluster in Frankfurt with termination protection on, and the two database users
  [below](#the-host-and-the-accounts). It then holds a snapshot restored onto it
  ([section 13](#13-after-a-restore-from-a-snapshot)), or starts empty: each boot builds the indexes
  it lacks.
- **Cloudflare**: the tunnel, whose token is a secret file, and the Turnstile widget, whose site key
  stands in `docker-compose.yml`, so a new widget needs a commit too.
- **Hetzner**: the firewall in front of the server and an SSH key, both as
  [below](#the-host-and-the-accounts).

1. **Docker Engine, from Docker's own `apt` repository**, as
   [Docker's page](https://docs.docker.com/engine/install/ubuntu/) gives it:
   - On a server holding any of Ubuntu's own Docker packages, first the page's "Uninstall old
     versions" command, since the page calls those packages unofficial and in conflict with its own.
   - Then its "Install using the `apt` repository": step 1 adds the repository and its key, step 2
     installs the "Latest" packages (the engine, its command line, containerd, Buildx and Compose),
     and step 3 runs `hello-world`.
   - Then add the login user to the `docker` group and sign in again, as Docker's
     [post-installation page](https://docs.docker.com/engine/install/linux-postinstall/) says, since
     `scripts/ops/deploy.sh` calls `docker` without `sudo`. That page warns that the group grants
     root-level privileges, which the login user holds through `sudo` already.
   - Then admit Docker's repository to the automatic security updates, which take Ubuntu's own
     origins alone by default: `/etc/apt/apt.conf.d/51unattended-upgrades-docker` holds the one line
     `Unattended-Upgrade::Allowed-Origins { "Docker:${distro_codename}"; };`: Docker's `Release`
     file names its origin `Docker` and its suite the release's own codename, which apt fills in.
   - Then let an update that needs a restart, a kernel's say, restart the server at 04:00 on its own
     clock, the zone `timedatectl` names, since Ubuntu's default is never to restart: a second
     drop-in sets Ubuntu's two settings for it
     ([Ubuntu's page on automatic updates](https://ubuntu.com/server/docs/how-to/software/automatic-updates/)).

     ```bash
     printf '%s\n' 'Unattended-Upgrade::Automatic-Reboot "true";' 'Unattended-Upgrade::Automatic-Reboot-Time "04:00";' | sudo install -D -m 644 /dev/stdin /etc/apt/apt.conf.d/52unattended-upgrades-reboot
     ```

     On a night an update needs it, a visitor meets Cloudflare's error page for about a minute, and
     the monitors may alert.

   The step holds once `apt-cache policy docker-ce` names `download.docker.com` and
   `apt-config dump Unattended-Upgrade::Allowed-Origins` lists `"Docker:${distro_codename}"`, and
   `docker version --format '{{.Server.Version}}'`, `docker compose version --short` and
   `docker buildx version` each print a version, run without `sudo`.

2. **The checkout**, `git clone https://github.com/felzab/frankfurtleague.git`, which every later
   command runs in. The images come from the registry, so nothing is built here.
3. **The secret files**, each written as [section 16](#16-the-secret-files) says, the heartbeat's
   address and the mail provider's signing secret among them, since the frontend refuses to boot
   without either: [section 9](#9-checking-that-the-hourly-passes-have-run)'s steps 1 to 4 and
   [section 10](#10-the-mail-providers-dashboard)'s steps 1 to 3 make them.
4. **The journal's two drop-ins**, as [section 7](#7-the-journals-age-limit) says.
5. **The host's and the accounts' checks** ([below](#the-host-and-the-accounts)), Atlas's access
   list then naming this server's address and no other, since the backend's boot fails at its first
   reach of the cluster otherwise.
6. **The league's account**, the line `KOSTENBEITRAG_IBAN=…` in the `.env` beside the compose file,
   as [section 1](#1-deploying-a-build-and-going-back-to-an-earlier-one) says.
7. **The first deploy** ([section 1](#1-deploying-a-build-and-going-back-to-an-earlier-one)), then
   the tunnel's two routes naming `nginx:80`, read in the dashboard as section 1 says.
8. **The first owner's grant**, written by hand once that deploy has booted
   ([section 3](#3-granting-or-revoking-admin-access)).
9. **The mail provider's remaining steps** ([section 10](#10-the-mail-providers-dashboard), steps 4
   to 6), **the monitors** ([`spec.md`](spec.md#19-the-monitors) §1.9) and **the storage alert**
   ([section 19](#19-the-databases-storage-alert)).
10. **The repository's settings** ([section 21](#21-the-repositorys-settings)), and **the providers'
    periods** read once with their day ([section 25](#25-the-providers-storage-periods)).

### The host and the accounts

The server, at Hetzner, and every provider account are configured outside this repository, so this
is what must be true there, a check the owner makes after the steps above and after any change
there.

- **The server installs its security updates itself.**
  `apt-config dump APT::Periodic::Unattended-Upgrade` prints the value `"1"`.
- **An update that needs a restart restarts the server at 04:00 on its own clock**, the zone
  `timedatectl` names, by step 1's second drop-in:
  `apt-config dump Unattended-Upgrade::Automatic-Reboot` prints `"true"`, and
  `apt-config dump Unattended-Upgrade::Automatic-Reboot-Time` prints `"04:00"`.
- **The server takes an SSH sign-in by key alone.**
  `sudo sshd -T | grep -E '^(passwordauthentication|kbdinteractiveauthentication) '` prints `no` for
  both.
- **Docker Engine updates with the system's packages**, by step 1's two `apt` checks. Each such
  update restarts the engine, so the site is down for seconds at the hour it runs, and the
  containers come back by their `unless-stopped` policy.
- **Hetzner's firewall in front of the server admits SSH alone**: its rules in the Hetzner console
  name port 22 and nothing else.
- **Atlas's access list names the server's address alone** outside a sitting against the cluster, in
  the Atlas console's IP Access List.
- **The cluster's Termination Protection is on**, under its Edit Config, Additional Settings:
  deleting a Flex cluster deletes its snapshots with it.
- **The cluster holds two standing database users**, the backend's with `readWrite` on the
  application database alone and the sign-in store's with `readWrite` on `auth` alone, and outside a
  sitting no user holds an `*AnyDatabase` role: the Atlas console's Database Users list shows it.
- **Every operator account signs in with a second factor that is not its own recovery mailbox**,
  which each account's security settings show:
  - Cloudflare, Hetzner, Resend, Better Stack, the domain's registrar, GitHub and the password
    manager, 1Password, with a code from Proton Authenticator;
  - MongoDB Atlas, with an authenticator app, a security key or a passkey, and no mailed code;
  - the Proton account holding Proton Authenticator, with an authenticator app or a security key.

## 25. The providers' storage periods

**Four periods the published notice states are set by a provider, outside this repository.** Read
each once a year, at the start of a new season's application window, where the table says, and write
the day into its row. Where a figure has changed, correct the notice
(`fl_frontend/src/core/serverCopy.ts`), the notice's date and
[`../datenschutz.md`](../datenschutz.md#7-processors-and-third-parties) in one change.

| Period                                 | The notice says                             | Read in                                                                                                                                     | Last read  |
| -------------------------------------- | ------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- | ---------- |
| Mail at the mail provider              | 30 days, in its backups 7 days longer       | [Resend's GDPR page](https://resend.com/security/gdpr), and the account's plan in its dashboard                                             | 2026-11-28 |
| The database's snapshots               | about 8 days                                | [MongoDB's Flex backup page](https://www.mongodb.com/docs/atlas/backup/cloud-backup/flex-cluster-backup/)                                   | 2026-12-05 |
| The bot check's browser signal         | 7 days                                      | the Turnstile widget in Cloudflare's dashboard                                                                                              | 2026-11-28 |
| Mail deleted from the league's mailbox | restorable 55 days, then deleted within 180 | Google's restore page and its addendum's section 6.1, as [`../datenschutz.md`](../datenschutz.md#7-processors-and-third-parties) links them | 2026-12-05 |

## 26. When the league ends

**Nothing in the site deletes the league's data once no season follows**: a season ends only when
the next one is activated, so the last season's records stay until someone removes them. When the
league ends, take these steps in order. Each account holds what
[`../datenschutz.md`](../datenschutz.md#7-processors-and-third-parties) says reaches it, and each of
that section's entries has its step.

1. **Delete the database with its snapshots, then these accounts**: Hetzner's, with the server;
   Atlas's, with the cluster; the mail provider's, at Resend; Cloudflare's; and the league's
   Instagram account with its Threads profile.
2. **Delete the two public image packages at ghcr.io**, `ghcr.io/felzab/frankfurtleague-frontend`
   and `ghcr.io/felzab/frankfurtleague-backend`, each from its package settings page with "Delete
   this package". GitHub refuses that for a public package any version of which has more than 5,000
   downloads, and such a package is deleted by asking GitHub Support
   (<https://docs.github.com/en/packages/learn-github-packages/deleting-and-restoring-a-package>,
   read 2026-11-28). Every frontend build in them carries the organisers' and the board's names, and
   GitHub's page on deleting a repository names no package.
3. **Move the association's own papers, its minutes among them, out of the league's Google Workspace
   to whoever keeps the association's records, then delete the Workspace.** The Workspace goes after
   the accounts of step 1, since any of them may confirm its deletion or recover its sign-in through
   a league address.
4. **Ask the organisers to remove every member but themselves from each group of the league's
   WhatsApp community, then each to delete the league's WhatsApp chats and the league's mail in
   their private mailbox**, which no account's deletion reaches. With the Workspace gone, nothing
   more is forwarded.
5. **Delete the public repository at GitHub last**, since it holds this runbook. A fork of it keeps
   the public history all the same
   (<https://docs.github.com/en/repositories/creating-and-managing-repositories/deleting-a-repository>,
   read 2026-11-28).

## 27. When the board or the organisers change

**Take away the access of whoever leaves, the same day.** On the „Administratoren“ page the `owner`
removes them, or hands the role over first where the `owner` is the one who leaves
([section 3](#3-granting-or-revoking-admin-access)). Then read the open changes under
`/admin/address-changes`: one the person started runs on after their removal, so stop any whose
owner nobody knows. Last, take them out of every provider account they could sign in to
([section 24](#the-host-and-the-accounts)).

**The Vorstand and the organisers are written in the code and stored nowhere**, so a change of
either is an edit merged into `main` through a pull request, then deployed:

1. **A change of the Vorstand**, once the association's register entry shows it: each member's full
   name, first name and `amt` in `fl_frontend/src/core/brand.ts :: VORSTAND`, the two chairs first,
   and `:: VORSTAND_JOINTLY` where the entry changes how many members act together. The Impressum
   and the landing page's organisers both read the list.
2. **A change of the organisers off the board**, once each person named has agreed by word to appear
   on the landing page: their first names and roles in
   `fl_frontend/src/core/league.ts :: ORGANISERS`.
3. **The deploy**, as [section 1](#1-deploying-a-build-and-going-back-to-an-earlier-one) says, once
   the merge's `publish` job has succeeded.

## 28. Ending the league's WhatsApp contact with a person

**Nothing in the site reaches WhatsApp, so an organiser stops writing to the person on WhatsApp and
removes them from every group of the league's WhatsApp community by hand** when:

- a mail „Widerruf: …“ or „Konto gelöscht: …“ to every administrator names WhatsApp
  ([section 5](#5-when-somebody-asks-for-their-data-or-asks-us-to-change-it));
- „Widerrufe“ takes an entry with „WhatsApp“ ticked (section 5);
- „Löschungen“ erases the person (section 5);
- a team's contacts editor replaces or empties their seat, unless another seat of theirs allows
  WhatsApp;
- no seat holds a member of a group with WhatsApp allowed, from 2027-01-06;
- a season's contact seats are cleared, on 1 January once the year after their season is over. In
  the December before, read that season's seats, and do so for each person there whom no seat of a
  later season holds with WhatsApp allowed.

## 29. Match pictures, and taking a picture down

**In a match picture nobody is recognisable who has not consented to photos and videos for the place
it is shown, the website or Instagram.** A crowd in the background where nobody stands out needs
none. Crop the picture, blur the person or leave the picture out. The card „Fotos“ in the match's
editor lists under „Ohne Einwilligung“ everyone of the match without one of the two consents, saying
where only one place is allowed: both squads, players taken out included, both teams' confirmed
contact people and the referee. Anyone it cannot know, a guest or a spectator say, counts as without
it. Nothing checks an upload, and „Fotos hochladen“ shows the pictures at once.

### Deciding a report

**A reported picture stays on the website until an administrator removes it on „Meldungen“,
`/admin/reports`.** A mail „Bild gemeldet“ tells the owner alone of a picture's first open report,
so before a time without mail the owner asks another administrator to look at „Meldungen“ every day.
Decide it at once, but where the picture may be a crime, follow
[these steps](#when-a-picture-may-be-a-crime) first. A later report of the same picture mails nobody
in the administration. The report's page shows them all, and one decision closes them all. A picture
its uploader removes or replaces meanwhile takes its reports with it. Choose:

- **„Foto entfernen“ or „Logo entfernen“** where the picture breaks its rule. A match picture's is
  the one above. A pupil's own photo and a team's logo are held to the terms, `/terms`: no other
  person, nothing unlawful, sexual, insulting or otherwise unsuitable, and nobody else's picture.
  The removal is for good. It is mailed to each reporter who gave an address, and with the „Grund“
  you choose to the photo's pupil or the team's confirmed contact people.
- **„Meldung ablehnen“** where it does not. The picture stays, and each reporter who gave an address
  is told.

**A reported picture you remove also leaves the league's Instagram**, by hand and at once.

**A person who says that a match picture shows them, by a report or a mail, need not prove it.**
Where you cannot tell, ask once by mail which person they are, and never for an identity card. In
doubt the picture goes. It goes for a person who gave the media consent too, whose other consents
and pictures stay unless they withdraw.

**For a serious or repeated breach by a pupil's own photo, enter the ban before you remove the
photo**, since the report's page goes with it. Write into the ban's „Grund“ that the photo was
removed, and why, since the ban stops the removal's own mail. „Entfernte Fotos“ counts the photos of
theirs the administration removed in the last 12 months, and „Sperre eintragen“ opens the
Sperrliste's dialog with their address, behind the passkey touch.

### Removing a picture nobody reported

- **A match's picture**: „Foto entfernen“ on it, in the card „Fotos“ of the match's editor.
- **A pupil's own photo**: the section „Foto“ of `/admin/saisons/{saison}/spieler/{spieler}`.
- **A team's logo**: the section „Logo“ of `/admin/saisons/{saison}/teams/{team_id}`.

The last two ask a „Grund“, which the pupil or the team's contact people are mailed.

### When a picture may be a crime

**A sexual picture of somebody who is or may be under 18 is a matter for the police**, and even
possessing or forwarding a copy can be an offence. Any other picture that may be a crime, a threat
say, takes the same steps. Steps 1 and 3 follow
[the Bavarian interior ministry's leaflet](https://www.gymnasiale-oberstufe.bayern.de/download/4-24-05/flyer-kinder-und-jugendpornographie-was-tun-final.pdf)
(June 2023, read 2026-12-08):

1. **Take no screenshot, save no copy and send it to nobody**, another administrator included.
2. **Write down the address of the report's page**, or, where nobody reported it, of the page it
   stands on and its place there, and for a pupil's own photo the pupil's e-mail address.
3. **Call the police at once**, on 110 or at the nearest station, and ask whether anything must be
   secured first. Tell them that the database's snapshots, taken daily, hold a removed picture for
   about 8 days, but not one uploaded since the last snapshot.
4. **Remove it during or right after that call**, unless the police say to wait, and from Instagram
   too.

## 30. Adding a contact to their Gruppe's WhatsApp group

**Nothing in the site reaches WhatsApp, so an administrator adds each contact who allowed it by
hand**, after a club's acceptance, after each change of its seats, and after a change of its Gruppe
(the group swap, or the Gruppe on the club's page), moving each such contact from the old Gruppe's
group to the new one. On the club's page, `/admin/saisons/{saison}/teams/{team_id}`, every seat
whose row reads „WhatsApp“ „Ja“ goes into the group of the club's Gruppe in the league's WhatsApp
community. The club area tells such a contact to write in that group when a match day goes wrong, so
a contact left out has nowhere to write. A row shows the answer only once its person has confirmed,
so a seat still „Unbestätigt“ is read again once it reads „Bestätigt“. Taking a person out of the
groups is [section 28](#28-ending-the-leagues-whatsapp-contact-with-a-person)'s.

## 31. When the contract changes

**The participation agreement is the board's Google Doc, and the site follows it**, so every new
version is compared with the site before the teams sign it. The comparison reads the map in
[`../domain.md`](../domain.md#the-contracts-terms-on-the-site), which names each clause the site
acts on and the one place on the site acting on it, and no figure.

1. **Export the version to compare as a PDF from the Doc**, after setting the new version's date in
   its header, so the copy compared is the one the teams will sign.
2. **Compare it with the map, or have it compared, clause by clause.** For each row, read the clause
   in the agreement and the place the row names, and note every clause where the two say different
   things. Note too every clause the site acts on that the map lacks, and every row whose clause the
   new version moved or dropped. Anlage 1 stands on the site word for word, so every change to its
   text is a difference, and its page takes the new version's date.
3. **The owner decides each difference on one side.** Where the site is to follow, the change is an
   edit merged into `main` through a pull request, then deployed as
   [section 1](#1-deploying-a-build-and-going-back-to-an-earlier-one) says. Where the agreement is
   to follow, its new wording goes into the Doc before signing opens; once a team has signed, a
   change needs the agreement of both sides in text form (§ 9(1)). A difference kept on purpose goes
   below the map, as the costs answer's „Generalversammlung“ stands there.
4. **Bring the map up to date in a pull request**, the site change's where there is one, a clause
   renumbered or a home moved included, so the next comparison starts from what is true.
