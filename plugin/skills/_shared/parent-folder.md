# Planning from a folder that is no repository

The session was opened in a folder that holds several repositories and is no git repository of its own. The flow is the same as inside a repository, with these rules:

- **The folder is never armed.** Every `oso-state` call names its repository with `--repo <path>`, a path from the folder: `oso-state --repo backend verify`. In the folder itself the arming writes, `verify` and the plan verbs are refused.
- **Every slice names its `Repo`**, even when the change touches one repository. A `Repo` is a relative path that stays inside the folder; a symlink inside it counts as inside. A plan with a slice that names none, or one that leaves the folder, is refused at publish.
- **Readiness and git-path commands** run in each named repository, never in the folder.
- **Publishing** writes the plan into each repository a slice names and publishes it there, its capture recording the folder as the planning root (`--root <the folder>`), as the reference file's **Publishing the plan** states for every other repository. Nothing is published in the folder.
- **A roadmap** planned from the folder names each child's repositories on a `Repo:` line of its own (`Repo: backend, frontend`), under the same rules as a slice's; it holds its approval in each repository its children name, published there with `--root <the folder>`; each child publishes with `oso-state --repo <repository> child-plan <sha256>` in every repository it touches.
