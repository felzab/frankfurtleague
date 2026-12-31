# Ops — runbooks

What to do, step by step, for whoever runs the site. What the pieces are is in [`spec.md`](spec.md).
A section keeps its number for good, since scripts print some, so a few are missing.

## Which procedure

### When something fails

- [22. When a monitor alerts](#22-when-a-monitor-alerts)
- [15. When a sign-in code does not arrive](#15-when-a-sign-in-code-does-not-arrive)
- [17. When a sign-in answers too many tries](#17-when-a-sign-in-answers-too-many-tries)
- [4. When the application queue has been flooded](#4-when-the-application-queue-has-been-flooded)
- [6. When personal data has been exposed](#6-when-personal-data-has-been-exposed)
- [13. After a restore from a snapshot](#13-after-a-restore-from-a-snapshot)

### When somebody writes or leaves

- [5. When somebody asks for their data, or asks us to change it](#5-when-somebody-asks-for-their-data-or-asks-us-to-change-it)
- [28. Ending the league's WhatsApp contact with a person](#28-ending-the-leagues-whatsapp-contact-with-a-person)
- [29. Match pictures, and taking a picture down](#29-match-pictures-and-taking-a-picture-down)
- [30. Adding a person to the WhatsApp groups](#30-adding-a-person-to-the-whatsapp-groups)
- [32. Before a referee's first booking](#32-before-a-referees-first-booking)
- [3. Granting or revoking admin access](#3-granting-or-revoking-admin-access)
- [27. When the board or the organisers change](#27-when-the-board-or-the-organisers-change)

### Before and after a change

- [1. Deploying a build, and going back to an earlier one](#1-deploying-a-build-and-going-back-to-an-earlier-one)
- [2. Before deploying a change to a stored shape or an index](#2-before-deploying-a-change-to-a-stored-shape-or-an-index)
- [20. After a hand edit in MongoDB](#20-after-a-hand-edit-in-mongodb)
- [23. A sitting against the cluster](#23-a-sitting-against-the-cluster)
- [31. When the contract changes](#31-when-the-contract-changes)

### From time to time

- [9. Checking that the hourly passes have run](#9-checking-that-the-hourly-passes-have-run)
- [18. A Dependabot pull request or alert](#18-a-dependabot-pull-request-or-alert)
- [19. The database's storage alert](#19-the-databases-storage-alert)
- [25. The providers' storage periods](#25-the-providers-storage-periods)
- [7. The journal's age limit](#7-the-journals-age-limit)

### Once, or to look up

- [24. Setting up a server and its accounts](#24-setting-up-a-server-and-its-accounts)
- [10. The mail provider's dashboard](#10-the-mail-providers-dashboard)
- [14. The `auth` database's indexes](#14-the-auth-databases-indexes)
- [16. The secret files](#16-the-secret-files)
- [21. The repository's settings](#21-the-repositorys-settings)
- [33. Selling tickets through StubPunch](#33-selling-tickets-through-stubpunch)
- [26. When the league ends](#26-when-the-league-ends)

---

## 1. Deploying a build, and going back to an earlier one

**The repository records no host and holds no credential**, so getting onto the server is outside
it. `deploy.sh` runs on Linux alone, from the checkout of this repository on the server.

**Before a run, every file [`spec.md`](spec.md#12-mounts-and-secrets) §1.2's table names exists**,
written as [section 16](#16-the-secret-files) says. A service missing one does not start. The run
itself makes `stubpunch_key` empty where it is missing.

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
8. **It pins the tag as `TAG=` in the `.env` beside the compose file**.
9. **It opens the start page and the season's page** at the public address, as a visitor does, and
   warns where one does not come whole. The build stays live either way, and the last line names it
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
([section 2](#2-before-deploying-a-change-to-a-stored-shape-or-an-index)) and its
`KOSTENBEITRAG_IBAN` and `STUBPUNCH_URL` lines, and drops every other line. Compose reads `.env` for
every command, so `docker compose ps`, `logs` and `exec` typed in the checkout reach the build that
runs. A later run that fails names the way back: the build it pins, or
[Going back by hand](#going-back-by-hand).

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
root alone, and the server deletes it by itself once it is two days old. Both commands were tried on
a made-up database of the pinned version (2026-12-30): each collection and index came back as it
was, and a refused login ended with exit 1. **Neither has run against Atlas yet**, so step 3 waits
until the copy has ended with exit 0.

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
- **Grant only an adult.** Every administrator reads the data of pupils, and nothing on the grant
  page asks an age.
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

A request comes by mail to the league's address. The mail thread is its record, since nothing on the
site records a request.

**First: who is asking, and in which role?** Each role's data lies elsewhere, and one person may
hold several. **Say in the first reply when it will take longer**, and tell the person where the
answer waits for the Datenschutzexperte.

**Last: delete the thread**, once the matter is closed: in the league's mailbox, in that of a member
it was passed on to, and any conversation about it on WhatsApp, Instagram or Threads. No setting
does it, and the published notice promises it, for every other finished conversation too.

| The person wants                                | Go to                                                                                                        |
| ----------------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| to know what the league holds                   | [Answering what is held](#answering-what-is-held)                                                            |
| something corrected                             | [Correcting an entry](#correcting-an-entry)                                                                  |
| to sign in with another address                 | [Changing an address](#changing-an-address)                                                                  |
| their name, photos or WhatsApp withdrawn        | [Entering a withdrawal](#entering-a-withdrawal)                                                              |
| to be deleted                                   | [Deleting a person](#deleting-a-person)                                                                      |
| no longer to be a team's contact                | [Taking a contact off a seat](#taking-a-contact-off-a-seat)                                                  |
| to object, to restrict, or their data as a file | Answer in writing what is held, why, and what you did. A restriction the league agrees to is a deletion here |

### Answering what is held

There is no export: put together what these places show, with a read-only query, run by
`mongosh --file` ([section 23](#23-a-sitting-against-the-cluster)), where a field is named.

- **A pupil**
  - `/admin/saisons/{saison}/spieler/{spieler}`, in each season they stand in, their photo included.
  - The day the league released them: `saison_spieler.released_on`.
  - A registration still waiting for its team: `registrierungen.email`.
  - Goals and cards: `spielberichte.bericht.scorers.spieler_id` and
    `spielberichte.bericht.cards.spieler_id`.
  - Remarks in the reports of their matches that name their shirt number, until the season's end
    clears them. An erasure does not reach these.
- **A referee**
  - `/admin/schiedsrichter/{schiedsrichter_id}`, and each match booked to them.
  - Their answers about matches: `spielbestaetigungen.party.schiedsrichter_id`.
  - Remarks in the reports of those matches, found by `spiele.schiedsrichter.schiedsrichter_id`.
- **A contact person**
  - The team's page of the season and the application they were named on.
  - Their team's answers about matches in each season they hold a seat in:
    `spielbestaetigungen.saison_id`, `party.team_id` and `answer.by.seat`. An answer names the seat
    and never the person. Once the season's contacts are cleared, nothing there leads to anybody.
  - The signed contract, on paper, with the league's management.
- **An administrator**
  - `/admin/log`: what they did by its filter, and what was done to their access by its search.
  - Their access in `grants`, and mails about it still waiting: `outbox.data.address`.
- **Everybody**
  - Match pictures they can be recognised in. Nothing records who is in one.
  - The sign-in's database `auth`, for whoever has signed in once: `user` by its `email` in lower
    case, `session` and `passkey` by its `userId`, and `verification`, where an address stands that
    somebody only typed into the sign-in.
  - A running change of their address: `/admin/address-changes`, a holder's shown to the owner
    alone, and its mails still waiting: `outbox.to`.
  - A picture they reported, on that report's page, and a ban on `/admin/ban-list`: its reason, its
    day and its last day.

**Send** the categories and the values, where each came from, who receives them, how long each is
kept ([`../datenschutz.md`](../datenschutz.md#3-the-processing-activities), its
[periods](../datenschutz.md#6-retention-is-bounded-where-a-bound-was-chosen) and its
[processors](../datenschutz.md#7-processors-and-third-parties)), and the address of the supervisory
authority. For the standing text point to `/datenschutz`.

### Correcting an entry

It is an ordinary edit on the pages above. Four things to know:

- A club's new name shows on the matches of every season not yet past, a referee's on all of them.
- A contact of a past season or a departed team can be edited on no page. The owner corrects it in
  the database ([section 23](#23-a-sitting-against-the-cluster), then
  [section 20](#20-after-a-hand-edit-in-mongodb)).
- An address is no ordinary entry, since it decides who can sign in: see below.
- What somebody wants deleted is not corrected but deleted.

### Changing an address

**Whoever can still sign in does it themselves**: Konto, „Anmeldung“, box „E-Mail-Adresse“, with a
code from the old mailbox and one from the new. Never start it for them, since a mail does not prove
who sent it. A change moves everything at the address at once: squad rows, confirmed seats and
referee rows, registrations, access and an open report of a picture.

**The old mailbox is gone.** Only then an administrator starts the change, and it hands the records
to a mailbox the old one never agreed to. So:

1. **Make sure who is asking, by a way the league knows already**, never by answering the mail:
   - a pupil: a confirmed contact person of their team writes from their own confirmed address;
   - a referee: call the number on their record, or ask them at a match;
   - a contact person: another confirmed one of the same team and season writes;
   - an administrator: the owner calls them on a number the owner already has.

   None of these possible? Refuse, and say why.

2. **Start it on `/admin/address-changes`** with the two addresses. For an address holding access
   only the owner can. It is refused for your own address, for one that holds nothing, and for a new
   address somebody already stands on.
3. **The new mailbox confirms by its link** within 24 hours; send it again there while it waits, and
   start anew once it has lapsed. **Seven days later the change takes effect**, unless the old
   mailbox stops it by the link in its own mail. Stopped means the mailbox is not gone: talk to the
   person before you start again.
4. Afterwards the person signs in anew, an administrator with a new passkey.

**When it is something else:**

- **The mailbox now belongs to somebody else**, such as a new pupil at the school. That person can
  sign in as the old one and stop every change, and no page here overrules them. Settle it with the
  school.
- **The owner's own mailbox is lost or taken over**: section 3's recovery.
- **A referee who has not confirmed**: correct the address in the referee's editor. A new link goes
  out and the old one dies. A retired one is mailed only once reactivated.
- **A contact on an open application**: „Sitz bearbeiten“ on its page, which asks them anew.
- **A contact of a running season who cannot sign in** may also be entered afresh in the team's
  editor. That is a new entry with new consents; the old one's records stay at the old address.
- **A mailbox somebody was wrongly given as the new address** and who wants out: discard the change
  there. It reaches nothing of the other person until it takes effect.
- **A referee entry nobody confirmed stands at a holder's new address**: the hourly pass logs the
  change as passed over until that entry's link lapses or you retire it.

### Entering a withdrawal

1. Open „Widerrufe“, `/admin/withdrawals`, and paste **the address the mail came from**. A mail from
   another address than the record's is answered by asking for one from there, or for the person to
   do it on Konto's „Deine Einträge“.
2. Tick what the mail withdraws. A name and photos have one box for the website and one for
   Instagram: tick both where it names no place, and every box where it names nothing. Press
   „Eintragen“. It reaches every record of the address; for one record alone, point the person to
   „Deine Einträge“.
3. Do by hand what no page can:
   - **the name on Instagram**: take it off there;
   - **photos and videos**: every match picture they can be recognised in, by „Foto entfernen“ in
     the match's editor, or every post, at the place they withdrew for;
   - **WhatsApp**: stop writing to them and take them out of the groups
     ([section 28](#28-ending-the-leagues-whatsapp-contact-with-a-person)).

   A withdrawn name or photo is off the website at the next view, their own photo deleted.

**A mail „Widerruf: …“ or „Konto gelöscht: …“ to every administrator asks for step 3 alone**: the
rest is done, by the person or by whoever entered it on „Widerrufe“ or „Löschungen“. Your own
consents you withdraw on „Deine Einträge“; those of somebody holding access only the owner enters.
Only the person can give a consent again, and **nobody edits one by hand**.

**Before a post on Instagram**, filter the season's „Spieler“ list twice. Name nobody in „Kein Name
auf Instagram“, and show nobody in „Keine Fotos auf Instagram“. The list holds pupils alone, by
their entry as a player: for a match's picture also read „Ohne Einwilligung“ in its editor, which
holds its contact people and its referee too
([section 29](#29-match-pictures-and-taking-a-picture-down)).

### Deleting a person

**Ask a pupil who only wants off the website which of two they mean**: out of the league, which is a
deletion and cannot be undone, or their name withheld and their place kept, which is a withdrawal
they can take back.

1. Erase only for the address the request came from, or point the person to deleting their data on
   Konto after signing in with it. The erasure clears every record that address holds, in every
   season.
2. On „Löschungen“, `/admin/erasures`, type the request's date and channel into „Referenz der
   Anfrage“, as „Mail vom 04.12.2026“, and no name: it stays in the log after the person is gone.
3. Read the counts, then press „Löschen“, also where the page says that nothing stands there: an
   open report of a picture may hold the address.
4. Where the dialog notes that the account may stand, press „Löschen“ again.
5. Where „Einsätze“ was above zero, find those matches a new referee.
6. Stop writing to the person on WhatsApp, delete the league's chats with them and take them out of
   the groups ([section 28](#28-ending-the-leagues-whatsapp-contact-with-a-person)).
7. Take down their name on the league's Instagram, any photo, video or interview of them there, and
   every match picture of them on the website. Their own photo is gone with the erasure.
8. Delete every mail and message they sent the league: in the league's mailbox, in the mailbox of a
   member it was passed on to, and on Instagram, Threads and WhatsApp.
9. Where the person signed a team's contract or stands in it as the third contact, ask the owner
   about the paper copy: how long the league may keep it is put to a Datenschutzexperte
   ([issue 240](https://github.com/felzab/frankfurtleague/issues/240)).

**Write to the person** that their data is deleted, and what outlives it for a time: the database's
backups ([how long](../datenschutz.md#5-erasure-reaches-everyone-who-asks)), the mails the league
sent, at the mail provider ([how long](../datenschutz.md#7-processors-and-third-parties)), and what
Google, Meta, WhatsApp and other people keep of a message by their own rules.

**What the page refuses**: your own address, which goes by your account page, and one holding
access, unless you are the owner. **A referee whose address was emptied by hand** is reached by no
address: give the row its address again first, in the referee's editor where they never confirmed,
else in the database ([section 9](#9-checking-that-the-hourly-passes-have-run)).

### Taking a contact off a seat

- **They have not answered, and their link still works**: they press „Widersprechen“ on its page
  themselves, which shows that they refused. Send the link again where it is lost: „Link senden“ on
  the application's page or in the team's editor.
- **Anything else**, an answered seat, a lapsed link, a decided application, a past season: delete
  the person, as above.

On an application the school may name somebody else after a Widerspruch: enter them with „Sitz
bearbeiten“, which gives that seat 14 days of its own. The other signatory's days run on, so send
that link again too where they need longer. After a deletion the seat takes nobody: without a
signatory the application can only be refused, without its Trainer it stands, and a Trainer found
after the application is entered on the team's page once it is accepted.

### A false birthdate

Nothing verifies a birthdate: it is found by somebody who knows the person.

1. **Decline the application**, where the person stands on an open one.
2. **Bar the address on `/admin/ban-list`**, with the reason and no name in it, since the row
   outlives the person's deletion. It ends their sign-ins. Press again where it fails with „Etwas
   ist schiefgelaufen“. An address holding access is refused until that ends
   ([section 3](#3-granting-or-revoking-admin-access)).
3. **Delete the person**, as above, with the ban's day as the reference.

**The ban stops the sign-in and the league's mail and nothing else.** A form still takes the
address, but its confirming link is never mailed. It ends by itself on 31 December five years on;
lift it earlier on the page, which mails nobody.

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
docker compose logs --since 2h frontend | grep -E 'scheduler\.(pass|job_failed)|outbox\.given_up|account\.(references_failed|passkeys_failed|delete_failed)|grants\.passkeys_not_deleted'
docker compose logs --since 2h backend | grep -E 'transactions\.(row_passed_over|pass_cut)'
```

| Line or count                                                | What it means                                                                                 | What to do                                                                                                                                                                                                                                                                                      |
| ------------------------------------------------------------ | --------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| No ping                                                      | The timer or a drain is stuck                                                                 | Recreate the frontend: `docker compose up -d --wait --force-recreate frontend`                                                                                                                                                                                                                  |
| `scheduler.job_failed`                                       | That job, or each of its calls that failed, one line apiece; every other job ran              | Read the backend's lines under the line's trace id                                                                                                                                                                                                                                              |
| A `_failed` count above zero, or `<job> left <n>`            | Rows passed over; the pass itself finished                                                    | Find each in `transactions.row_passed_over` and repair its record                                                                                                                                                                                                                               |
| `tickets failed`                                             | StubPunch did not take the matches; the ones already announced stay on sale as they were      | Read the lines of the job `tickets`: `key_refused` is another key than StubPunch's, `event_type_unknown` a missing event type (section 33), `field_malformed` the address of one match's ground, the match named by its id after `events/`, any other an outage, which the next pass makes good |
| `transactions.row_passed_over`                               | One row the pass could not write, or a season it passed over whole, named by id; it stays due | Repair the record its error names; the next pass takes it                                                                                                                                                                                                                                       |
| `transactions.pass_cut`                                      | The pass reached its deadline; what it saved stands                                           | Nothing: the next pass goes on from that row                                                                                                                                                                                                                                                    |
| `stored_data_invalid` naming pupils left out of the deletion | A stored address no request matches, which only a hand edit leaves                            | Rewrite the address by hand, as below                                                                                                                                                                                                                                                           |
| `account.passkeys_failed`                                    | Passkeys at an address holding no grant were not deleted                                      | Nothing: the next pass asks again                                                                                                                                                                                                                                                               |
| `account left <n>`                                           | Accounts or passkey holders the pass could not judge or delete                                | Read the `account.` lines; `account.references_failed` carrying `no_owner` takes the row below, and recurs every pass until repaired                                                                                                                                                            |
| `account.references_failed` carrying `no_owner`              | The backend reads no live `owner` grant, so the account sweep deletes nothing                 | Repair `DB_BASE_NAME` in `docker-compose.yml`, or write the `owner` grant (section 3)                                                                                                                                                                                                           |
| `outbox gave up <n>`                                         | The drain gave mails up                                                                       | Read each `outbox.given_up` line: its kind, status and the provider's name. A mail the hand-out finds past its deadline writes none: read its Postausgang row's state and last `delivery_reason`, kept until its `erase_at`                                                                     |
| `outbox sent none`                                           | The provider refuses every mail, or answers nothing                                           | In Resend, read the account's state: a spent quota, a suspended or replaced key, a domain no longer verified, an outage. Each waiting mail stays until its deadline, and the next pass sends it once the account sends again. No sign-in code arrives meanwhile                                 |
| `grants.passkeys_not_deleted`                                | A removal's passkey deletion failed; the grant is gone                                        | Nothing: the account sweep's next pass deletes them                                                                                                                                                                                                                                             |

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
10. **Activate again each season whose activation the snapshot predates**, and where the site sells
    tickets, make each match what StubPunch's list of events shows, which still holds what was last
    announced: called off or not, its day, hour, ground and teams. Remove a Spielplan again that was
    removed since. One drawn since gets new matches when it is drawn again, so cancel the events of
    the old ones in StubPunch, which the site no longer knows. The first pass after the hold
    announces every match as the site then holds it, which mails the buyers of each one that differs
    and pays back those of each one called off.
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

- **A referee.** The whole row is back, with its names, its club, its licence and its contact
  members. Every booking the erasure had left naming nobody or taken off names them again, so
  nothing reads as erased and they are editable and bookable. The erasure does all of it again.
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
- `auth.code_mail_capped`, an info line: five codes or account deletion links had been asked for the
  address inside the hour, so this one was sent nothing and the person was told there were too many
  tries. The five count every request, a stranger's and one the gate refused included, so an address
  can be capped with nothing mailed; retries during a backend outage spend a person's hour the same
  way.

**A refusal by the gate writes no line.** It refuses an address that is barred, or that holds no
record of its own and none awaiting its confirmation; an address whose records all await
confirmation is mailed, to be told so once signed in, unless it is barred. So a quiet window means a
refusal, or a message the provider accepted and the mailbox never showed, whose bounce the delivery
webhook reports (§10). An administrator's grant is read on that same call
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
  - `stubpunch_key`, copied from the league's StubPunch, whose server holds it as
    `secrets/website_key`;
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
  `fl_frontend/Dockerfile :: PNPM_VERSION` together, on the week's frontend pull request's branch
  where a newer one is out: the image's offline install fails where the two differ.
- **Next and the sign-in library are watched by hand**: on GitHub, `vercel/next.js` and
  `better-auth/better-auth` with Watch, Custom, Security alerts, whose mail comes on the day of a
  release, since GitHub's own list, which opens the security updates, named one up to two weeks late
  in November 2026.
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

- a mail „Widerruf: …“ or „Konto gelöscht: …“ to every administrator names WhatsApp, which an entry
  on „Widerrufe“ or „Löschungen“ sends too; where it says that another entry of theirs still allows
  it, only from the groups they are in by the entry it names
  ([section 5](#5-when-somebody-asks-for-their-data-or-asks-us-to-change-it));
- a referee who allowed WhatsApp is retired, unless a seat of theirs allows it;
- a team's contacts editor replaces or empties their seat, unless another seat of theirs allows
  WhatsApp;
- neither a seat nor a referee's record holds a member of a group with WhatsApp allowed, from
  2027-01-06;
- a season's contact seats are cleared, on 1 January once the year after their season is over. In
  the December before, read that season's seats, and do so for each person there whom no seat of a
  later season holds with WhatsApp allowed. A referee last booked in that season is deleted the same
  day, so read „Schiedsrichter“ then too.

## 29. Match pictures, and taking a picture down

**In a match picture nobody is recognisable who has not consented to photos and videos for the place
it is shown, the website or Instagram.** A crowd in the background where nobody stands out needs
none. Crop the picture, blur the person or leave the picture out. The card „Fotos“ in the match's
editor lists under „Ohne Einwilligung“ everyone of the match without one of the two consents, saying
where only one place is allowed: both squads, players taken out included, whoever a line-up or the
report names, both teams' contact people and the referee. Anyone it cannot know, a guest or a
spectator say, counts as without it. Nothing checks an upload, and „Fotos hochladen“ shows the
pictures at once.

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

## 30. Adding a person to the WhatsApp groups

**Nothing in the site reaches WhatsApp, so an administrator adds each contact who allowed it by
hand**, after a club's acceptance, after each change of its seats, and after a change of its Gruppe
(the group swap, or the Gruppe on the club's page), moving each such contact from the old Gruppe's
group to the new one. On the club's page, `/admin/saisons/{saison}/teams/{team_id}`, every seat
whose row reads „WhatsApp“ „Ja“ goes into the group of the club's Gruppe in the league's WhatsApp
community. The club area tells such a contact to write in that group when a match day goes wrong, so
a contact left out has nowhere to write. A row shows the answer only once its person has confirmed,
so a seat still „Unbestätigt“ is read again once it reads „Bestätigt“. Taking a person out of the
groups is [section 28](#28-ending-the-leagues-whatsapp-contact-with-a-person)'s.

**A referee who allowed it is added too**, before their first match and again where one retired is
brought back: on their page, `/admin/schiedsrichter/{id}`, „WhatsApp“ reads „Ja“ once they
confirmed. The referee's area tells them to write in the league's group when a match day goes wrong.
Everyone in a group sees their name and number, and a referee may be 16.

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

## 32. Before a referee's first booking

**A referee can be 16 or 17, and no page of the administration shows it**, so whoever books one for
the first time asks:

1. **How old they are.** Under 18 they need their parents' consent, as the confirmation page and the
   referee's guide tell them. Get it outside the site before the booking, and keep it with the
   league's papers: the site has no place for it.
2. **To see their `Schiedsrichterschein`** in the DFBnet app, never a picture of it. Then enter its
   last day under „Gültig bis“ on their page, `/admin/schiedsrichter/{id}`: the site books nobody
   without one, and the „Protokoll“ keeps who saw whose licence, and when.

---

## 33. Selling tickets through StubPunch

**The site sells nothing itself**: it tells the league's own StubPunch of every match of the running
season, and leads visitors to the ticket page there. Until the steps below are done it shows, sends
and runs nothing of tickets, and its texts say that tickets are sold by the teams and at the gate.
After them no new version of the site is needed.

**Before the first sale:**

1. **In StubPunch, make the event type.** Its name is `Ligaspiel`, since the site announces every
   match under the key `ligaspiel`, which the type's page shows under the name. Enter there: the
   price, 5 €; the number of places, 150; the sale's opening, 4 weeks before the start; its end, 120
   minutes after the start; returns, until 1 day before the start with 0.50 € kept of each ticket.
   As its description enter: „Die Einnahmen gehen an den Frankfurt League e. V., nicht an die Teams.
   Mitglieder des Vereins haben freien Eintritt und brauchen kein Ticket.“ Any of these can be
   changed there later, for every match or for one. Answer there too what StubPunch still asks
   before it takes real money, the type's tax among it: until then the sale stays closed, and the
   site says nothing of tickets.
2. **Tell the teams**, whose own presale goes on beside it.
3. **Write StubPunch's website key** into `secrets/stubpunch_key`, by
   [section 16](#16-the-secret-files)'s line for a frontend file. It is the same value StubPunch's
   server holds as `secrets/website_key`.
4. **Add StubPunch's address** to the `.env` beside the compose file, as
   `STUBPUNCH_URL=https://tickets.example.org` with the real address.
5. **Recreate the frontend**: `docker compose up -d --wait --force-recreate frontend`. A
   `tickets.key_missing` line in its log says that the address is there and the key is not.
6. **After a minute, look at StubPunch's page “Events”**, which lists the season's matches, and at
   the page of a match within the next four weeks, which shows the button „Online-Tickets“.

**What the site tells StubPunch, and when.** Every hour it says each match again, from 13 days
behind on, and after an administrator's save at once what the save changed: the two teams, the
kick-off, the ground with its address, and whether the match is called off. A match without its hour
is announced without a start, and its sale stays closed. Nothing about a person is sent.

- **A match called off pays every online buyer back** two days later, unless it is put right on the
  site before. A match entered as called off after its kick-off waits in StubPunch for an
  administrator's word, who is mailed, and so does one whose day was changed only after it. One
  entered more than 13 days after its kick-off may no longer be told there, so call it off in
  StubPunch too.
- **A match called off and played after all** gets a new ticket page once the refunds have begun,
  and the buyers of the old one have to buy again.
- **A match with another opponent, day, hour or ground** mails its online buyers, who can return
  their tickets for the full price. A corrected club name reads as another opponent, so correct one
  before its matches are on sale.
- **A Spielplan is taken back only once StubPunch has cancelled its matches.** Where it does not,
  „Spielplan löschen“ is refused.
- **While StubPunch does not answer, the pages of the matches say nothing of tickets**, and the
  hourly pass fails ([section 9](#9-checking-that-the-hourly-passes-have-run)), so the monitor
  alerts. The next pass that reaches it makes up for everything missed.

**To stop selling**, first close the sale in StubPunch or cancel the matches there, since its ticket
pages stay open without the site. Then remove the `STUBPUNCH_URL` line and recreate the frontend.
