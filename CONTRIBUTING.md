# Contributing

## Reporting a bug

Open an [issue](https://github.com/TicketBan/taskstint/issues) with your operating system, the Taskstint version and the steps that lead to the problem.
Please do not attach your `data.json`: it contains your tasks, names and time log.

## Changing the code

1. Fork the repository and create a branch.
2. Run `npm test` and `npm run test:e2e` before opening a pull request. Tests use temporary folders and never touch your own data.
3. If you change text in the interface, update every file in `locales/`. For the Windows installer, update `installer/strings.txt`. The tests list what is missing.
4. After changing dependencies, run `npm run licenses`.

To try the app without touching your own tasks, set `TASKSTINT_DATA` to an empty folder and run `npm start`.

`node tools/screenshots.js` takes the README screenshots, using made-up data.

## Adding a language

1. Copy `locales/de.json` to `locales/<code>.json` and translate the values. The keys are the English text and stay as they are.
2. Keep placeholders such as `{name}`.
3. Add the language to `LANGS` and to the list of files in `src/i18n.js`, and to `PAK` in `installer/pack.js`.
4. Add a column to `installer/strings.txt` and the code to `Langs` in `installer/Setup.cs`.
5. Run the tests. `node test/e2e/languages.js` finds texts that do not fit.
