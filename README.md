<div align="center">

<img src="src/logo.svg" width="88" alt="Taskstint logo">

# Taskstint

**A task board with a timer on every task, for Windows and Linux.**

No account, no server, no subscription. Your tasks and time log stay on your computer.

[![Build](https://github.com/TicketBan/taskstint/actions/workflows/build.yml/badge.svg)](https://github.com/TicketBan/taskstint/actions/workflows/build.yml)
[![Release](https://img.shields.io/github/v/release/TicketBan/taskstint)](https://github.com/TicketBan/taskstint/releases/latest)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

[**Download**](https://github.com/TicketBan/taskstint/releases/latest) · [Getting started](#getting-started) · [Your data](#where-your-data-is) · [Changelog](CHANGELOG.md)

<img src="docs/screenshots/board.png" alt="Taskstint board: tasks in four columns, one of them with a running timer">

</div>

Taskstint is for freelancers, students and small teams who want to plan tasks and see where the time went, without setting up a heavy service.

## Features

- **A timer on every task.** Start it from the card. It keeps counting when the app is closed.
- **Kanban board, backlog and list.** Drag cards between columns, filter by type, priority and assignee, search with <kbd>Ctrl</kbd>+<kbd>K</kbd>.
- **Epics, stories, tasks, bugs and subtasks**, with estimates, due dates, labels and comments.
- **Weekly timesheet.** Time per task and per day. Forgot the timer? Log time by hand.
- **Import from JSON and Jira.** You see what will change before anything is imported. Export everything at any time.
- **Shared projects without a server.** Computers connect directly and the traffic is encrypted. You approve every person.
- **Light and dark theme.**
- **Speaks your language.** English, Ukrainian, Russian, German, Spanish, French, Polish and Chinese, chosen from the system language.

## Download

Get the latest version from the [**Releases page**](https://github.com/TicketBan/taskstint/releases/latest).

| System | File | How to install |
| --- | --- | --- |
| Windows 10 / 11 | `Taskstint-Setup-1.0.0.exe` | Run it. No administrator rights needed. |
| Windows, no installation | `Taskstint-1.0.0-portable.zip` | Unpack the archive and run `Taskstint.exe`. |
| Ubuntu 22.04+, Debian 12+ | `taskstint_1.0.0_amd64.deb` | `sudo apt install ./taskstint_1.0.0_amd64.deb` |
| Fedora and other distributions | `taskstint-1.0.0-linux-x64.tar.gz` | See below |

All packages are for 64-bit Intel and AMD processors.

```sh
tar xzf taskstint-1.0.0-linux-x64.tar.gz
./taskstint-1.0.0-linux-x64/install.sh
```

`install.sh` installs Taskstint for the current user. It asks for `sudo` only if system libraries are missing or the system needs it for the application sandbox.

> **Windows SmartScreen** may say "Windows protected your PC", because the installer is not code-signed.
> Click **More info → Run anyway**. You can check the download against `SHA256SUMS.txt` on the Releases page.

**To update**, install the new version over the old one. **To uninstall**, use *Settings → Apps* on Windows, `sudo apt remove taskstint`, or `./install.sh --uninstall`. Your tasks and time log are kept in every case. They are deleted only if you ask for it: tick the box in the Windows uninstaller, or run `./install.sh --uninstall --delete-data`.

## Getting started

1. Open Taskstint and click **Create project**, or **Show an example** to look around first.
2. Type a task into the field below the board and press <kbd>Enter</kbd>.
3. Click ▶ on the card. The timer starts and the task moves to *In progress*.
4. Click the timer again to stop it. The time goes to the task's log.
5. Open **Time** on the left to see the week.

### Working together

1. Open a project, click **Share** and send the code to one person in a private message. It works once, for 24 hours.
2. They click **Join with a code**. You see the request and accept it.
3. From then on, tasks, comments and time are synchronized while Taskstint is open on both computers.

Edits made offline are merged the next time you both are online. If two people changed the same field, the later edit wins.

## Screenshots

| Task | Weekly timesheet |
| --- | --- |
| ![Task panel with timer, estimate and details](docs/screenshots/task.png) | ![Timesheet: time per task and day](docs/screenshots/timesheet.png) |
| **Dark theme** | **Sharing a project** |
| ![Task list in the dark theme](docs/screenshots/dark.png) | ![Dialog that explains how sharing works](docs/screenshots/share.png) |
| **Spanish interface** | |
| ![Taskstint in Spanish](docs/screenshots/spanish.png) | |

## Where your data is

| System | Folder |
| --- | --- |
| Windows, including the version without installation | `%APPDATA%\Taskstint` |
| Linux | `~/.config/Taskstint` |

`data.json` holds your tasks and time log, `data.json.bak` is the previous version. To make a backup, copy the folder or click **Export**.

Taskstint has no telemetry and does not go online until you share or join a project.

**What sharing reveals.** Computers find each other through the public [HyperDHT](https://github.com/holepunchto/hyperdht) network and then connect directly, using the encrypted Noise protocol. Nodes of that network see IP addresses but not your tasks. Members of a project see each other's IP addresses. A person you remove keeps what they already received.

## Troubleshooting

| Problem | What to do |
| --- | --- |
| Windows says "Windows protected your PC" | Click **More info → Run anyway**. See the note under [Download](#download). |
| "Not enough space" in the installer | About 320 MB is needed. Free some space or click **Change** and choose another drive. |
| A timer ran all night | Open the task, stop the timer, delete the entry in **Time log** and log the right time by hand. |
| A shared project does not connect | Taskstint must be open on both computers. Allow it in the firewall if Windows asks. Some company and mobile networks block direct connections: try another network. |
| "The date or time on … computer is wrong" | Turn on automatic time in that computer's system settings. |
| The `.deb` does not install with a double click | Use the `apt install` command from the table above. |
| "The data file is damaged" | Taskstint kept a copy and shows its path. The previous version is in `data.json.bak`. |

Something else? [Open an issue](https://github.com/TicketBan/taskstint/issues).

## Importing JSON

An array of tasks, an object with an `issues` or `tasks` field, a Jira REST API response, or a Taskstint export. See [examples/tasks.json](examples/tasks.json).

| Field | Value |
| --- | --- |
| `title` or `summary` | the only required field |
| `key` | `WEB-12`; the project `WEB` is created if needed |
| `project` | key or name, if there is no `key` |
| `type` | task, story, bug, epic, subtask |
| `status` | backlog, to do, in progress, in review, done |
| `priority` | highest, high, medium, low, lowest |
| `assignee`, `reporter`, `description`, `labels`, `due` | `due` looks like `2027-01-20` |
| `estimate`, `timeSpent` | `"1d 2h 30m"` (a day is 8 hours) or a number of seconds |
| `parent` | key or `id` of the parent |
| `comments` | `[{ "author", "text", "created" }]` |
| `worklog` | `[{ "author", "start", "timeSpent", "note" }]` |

Type, status and priority names are also accepted in every interface language.

## Run from source

You need [Node.js](https://nodejs.org) 20 or newer.

```sh
git clone https://github.com/TicketBan/taskstint.git
cd taskstint
npm ci
npm start
```

## Build and test

```sh
npm test               # unit tests
npm run test:e2e       # opens the app and goes through the main scenarios
npm run dist           # the application for the current system, in dist/
npm run installer      # Windows: setup program and portable archive
npm run linux          # Linux: .deb and .tar.gz
```

| Path | What is there |
| --- | --- |
| `main.js`, `preload.js` | Electron main process: files, windows, system dialogs |
| `src/core.js` | tasks, timers, import and export, without any UI |
| `src/share.js`, `net.js` | merging edits, members and invitations; network connections |
| `src/app.js`, `src/style.css` | interface |
| `locales/` | translations |
| `installer/` | Windows setup program and packaging |
| `packaging/linux/` | `.deb` and archive |
| `test/` | unit tests, app scenarios, installer checks |

<details>
<summary>Optional: Google sign-in in your own build</summary>

Sign-in lets the owner of a shared project see the confirmed email address of a person who joins. The published version does not include it, and everything works without it.

1. In the Google Cloud Console, create an OAuth client of the type *Desktop app* and publish the app under *Audience*.
2. Put its Client ID and Client secret into `google.json`. Do not commit this file.
3. Build the app again. All members need a build with the same Client ID.

</details>

## Contributing

Bug reports, translations and pull requests are welcome. See [CONTRIBUTING.md](CONTRIBUTING.md).

## License

[MIT](LICENSE). Third-party software is listed in [THIRD_PARTY_LICENSES.txt](THIRD_PARTY_LICENSES.txt).
Taskstint is not affiliated with Atlassian. Jira is a trademark of Atlassian.
