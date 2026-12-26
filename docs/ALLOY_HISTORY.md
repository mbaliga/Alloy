# Alloy history: versions, branches, clones and Git

One history for the whole family, in [`packages/history`](../packages/history/README.md). Alloy Plan and Alloy Build use it now. Forge is a proposal at the end. The saved format carries no Alloy name, so any other asoc app can use the same history: [FORMAT.md](../packages/history/FORMAT.md).

## What a person gets

- **Versions.** Type a name and press Keep. Alloy also keeps one by itself after ten minutes of work and a pause, after 80 changes, and before anything that would replace the design. Each lists what was done. A request to an AI model is a version of its own, named by the request.
- **Looking back.** Tap a version and the canvas shows it, with what is different; tap a difference and it is picked out. "Go on from here" puts the old state on top as a new version, so nothing is lost.
- **Branches.** A second line of work on the same design. Bringing one into another works wall by wall and step by step. Only what was changed on both sides in different ways is asked about. In Build walls stay joined: two pushed walls meet where both pushes lead, a partition reaches the wall the other side moved, a window stays at its place in the building, and a room that opens on the way is named.
- **Clones.** A second design with the same past, free to go its own way.
- **Git, when wanted.** A folder on the computer, GitHub, a Git server or a file. Nothing is sent until Sync is pressed, and Sync never writes over anything.

## How it is made

A design is written as a few text files with one wall, street or step to a line. Those files are kept as real Git objects in the browser's database, with the same names Git would give them. So there is one history, not a private one plus an export: `git clone`, `git log` and `git diff` work on it, and `git fsck --strict` finds nothing wrong.

| Question | Choice | Why |
| --- | --- | --- |
| A Git library or our own code | Our own, 78 KB in the built app with its panel (30 KB as downloaded), no dependency | The usual library (isomorphic-git) needs a file system and Node's Buffer in the page and cannot reach GitHub from one. Every format is tested against Git itself |
| Words on screen | Version, branch, clone, bring in, sync | They are the owner's words and people learn them once. No HEAD, detached, rebase or merge conflict |
| Many automatic versions | Folded into one line in the picture | Thinning them out would rewrite a history others may hold |
| Large data | Each file is stored once by its content | A new version of a plan does not store its map again. 6,000 building elements take about 40 ms and 23 KB a version |
| Two windows on one design | The second goes on beside the first, on a branch | Nothing is overwritten |
| Files from other people in the repository | Left where they are, carried into each version | A team can keep a brief or a PDF next to the design |

**Where the designer's view and Git's pull apart.** Git joins text by line, Alloy by wall and step. Two people who each add a wall get both in Alloy; Git alone may call that a conflict, and it cannot see that a door no longer fits its wall. Chosen: the files stay readable and joinable with plain Git, and bringing branches together is best done in Alloy. A joined history made in either place opens in both.

**Plan's options and branches.** They stay two things. Options sit side by side in one plan, over the same map and the same traffic, so that they can be compared. A branch is a whole plan. If one option was changed in two ways that do not add up, like one street set to 20 km/h in yours and 60 in theirs, theirs is kept as an option beside yours, and a note names the street. A junction that was set comes to the same corner in the merged plan, or is left out and named when that corner is not there. Corrections of the map, under Today, come together the same way and are run before the options.

**One small change in Build's document.** An id is never handed out twice (`last` in the file). Before, a new window could take the name of a removed one, and a comparison would have called it "moved".

## Shared with other apps

The names in a repository can't be changed once people have files, so they are neutral from the start.

| What | Name | Why this one |
| --- | --- | --- |
| The file that says whose files these are | `made-with.json`, with the app's id, its name and its file version | A person who opens the folder understands it at once. `app.json` and `project.json` are taken by other tools. The house name is not in it either: a brand can change, and a file format should not have to |
| The line in a commit that says how a version came about | `Version-Kind: auto` | A normal Git trailer, so Git's own commands read it |
| Which apps there are | No list | The marker carries the name, so an app can say "This was made with Alloy Build" without having heard of it |
| Words on screen | Handed in by the app | "Design" here, "image" or "project" elsewhere |

Ordinary Git is the common ground. An app with Git code of its own, as Fonebrew has on Android, does not need this package. To make a history that opens here it commits its files and the marker. To read one it needs Git, the marker, and the trailer if it wants the kinds. A test writes a history with nothing but the `git` command, opens it here, goes on, and takes the result back with `git fetch`.

The first draft wrote `alloy.json` and `Alloy-Kind`. Only test files were made with it, so reading them is dropped.

**Where it lives.** The source is `web/version-history` in Shared-Libraries-asoc, under Apache 2.0, by the owner's decision of 25 Dec 2026. `packages/history` here is an identical copy under the same licence: change it there first, then copy it here, and `diff -r` shows any difference. The adapters and the rest of Alloy stay under the paid licence. A test here keeps Alloy's name out of the copy.

## Connecting: what really works from a web page

A browser lets a page talk to another site only if that site allows it. Checked on 24 Dec 2026.

| Where | Works | What the person does |
| --- | --- | --- |
| Folder on the computer | Yes, in Chrome and Edge on a computer | Picks a folder. It becomes an ordinary repository for GitHub Desktop, VS Code or any Git tool. Safari, Firefox and phones do not offer this |
| GitHub | Yes, through GitHub's web interface. github.com itself does not let pages speak Git | Makes an empty private repository and a token for that one repository with "Contents: read and write" |
| GitLab.com, Bitbucket | No. Their Git addresses do not allow it | Uses a folder with their usual Git tool, or a file |
| Own server (Forgejo, Gitea and others) | Yes, if its administrator lets web pages in (CORS) | Address, and a token if it is private |
| A file | Everywhere | Saves one `.bundle`; `git clone house.bundle` opens it, and so does Alloy |

A relay of our own would open the rest, but every design and token would pass through it. That goes against "no backend", so it is not built.

**The token** stays in this browser, or only until the page closes if the box is unticked. It goes to that host and nowhere else, never into a version, a file or a folder. A repository that anyone can see is named as public before anything is sent, with the OpenStreetMap licence for plans that hold its data.

## What the two reviews asked for

| Asked | State |
| --- | --- |
| Named versions, going back, author and time, who or what made a step | Done |
| Compare by element, by level, with the acts and their effects apart | Done as a list that picks things out on the canvas. Not yet: both versions drawn over each other in tones and dashes, areas and counts side by side |
| Join by element and field, a person decides real clashes, checks run after | Done. Checks: doors and windows still fit, no wall or roof missing under something |
| Large data outside the design's text | Done for maps and traced drawings. Next: a version that holds only a fingerprint for terrain or rain results, and still opens without them |
| Issues and submissions that cannot be changed, with the PDF and the results | Next. The place for it is there (a Git tag and files in the version) |
| Options in Build, alive side by side over one shared site | Next, and its own piece of work. A branch is not that: a change to the site would need bringing in everywhere |
| Undo one old step, a layer kept off remotes, pinned engine versions | Not started |

## Forge

`docs/BUILD_PLAN.md` has "FG-3 local version history" as session CC-18, not started. This does what that row asks: a variant can be branched, compared and brought back with no server. Proposal: CC-18 becomes the Forge side only.

1. `forge/src/history.js`, like the other two: the features, parameters and bodies as sets, one to a line, and words for them.
2. The history button in the header and the calls where Forge changes, undoes and opens.
3. STEP files as files of their own beside the design, so that they are stored once. Forge's automatic save drops large ones today, and this would end that.
4. A loop's run as a version with its request and result.

About two sessions, after the split of the shared core. Draft can take the same from its start.

## Not tried

A real GitHub account (a stand-in with the behaviour of GitHub's real answers was used), a real phone or iPad, a history of thousands of versions on a slow machine. Safari can clear a site's data after seven days of use without a visit, unless the app is on the home screen, so a history that matters should also be in a folder, a repository or a file.
