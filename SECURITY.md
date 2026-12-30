# Security

## Reporting a problem

Please report security problems privately, not in a public issue.

On GitHub, open the **Security and quality** tab of [evlamo/benchtally](https://github.com/evlamo/benchtally) and choose **Report a vulnerability**, or go straight to the [private report form](https://github.com/evlamo/benchtally/security/advisories/new). Only the maintainer can see it. You need a GitHub account.

Say what you did, what happened, and which browser and version you used. Use made-up records in your example. Never attach a real shop's file or backup.

This is a small project with one maintainer, so there is no promised response time and no bounty.

## Which version is covered

Only the newest version gets fixes.

## What matters most

Benchtally opens files from people's computers and keeps business records in the browser. These would be serious:

- any way for records to leave the browser without the owner choosing it
- a spreadsheet, sales file, backup or shared calculator link that runs code in the page
- buyer names, emails or addresses from a sales file being saved
- a backup that replaces a shop without asking
- a change that lands in another shop than the one its tab shows
- a file that gets past the size limits and freezes the browser

## What it does and doesn't protect

There is no server that receives records, and there are no accounts, so there is no stored copy with us to steal. The built page tells the browser to refuse requests to any address but its own.

Browsers keep saved work per domain, not per folder. Any other page on the same domain as your copy of Benchtally could read it. For the web version that means other pages published under `evlamo.github.io`.

Your records are not encrypted in the browser. Anyone who can use your browser profile can open them, and so could a browser extension that you allow to read pages. Backups and downloaded files are not encrypted either. Keep them somewhere private.

A link made with **Copy a link** in the calculator holds the numbers in the link itself. Anyone you give it to can read them.

`npm start` serves the app to your own computer only, at `127.0.0.1`.

On a shared computer, save a backup and then use **Delete shop** in **Settings** before you leave.
