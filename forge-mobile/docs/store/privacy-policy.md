# Privacy Policy: Alloy Forge

> **Draft for owner review.** Working copy of the hosted page. It describes what the source of
> `claude/default-store-listings-u991hc` (base `f8f43357`) does, read on 2026-11-29. It is not a
> description of a release build and nothing here was run on a device. Re-check it against the
> release you publish and against `play-console.md` (the Data safety answers must agree with this
> page).
>
> Intended hosted URL: **https://asystemofcells.com/alloyforge/privacy**. The page and the mailbox
> below must be created by the owner before submission.
>
> Delete or change the "Backup" paragraph once `allowBackup` is decided.

**Last updated: 29 November 2026**

Alloy Forge (package `com.asoc.alloyforge`) is a parametric 3D design app for Android. It is the
Alloy Forge web app packaged in an Android shell, and it is made by **A System of Cells**.

## The short version

A System of Cells receives nothing from the app. We run no server that the app talks to, and the app
has no account of ours, no advertising, no analytics and no tracking.

The app contacts a service only when you set one up and ask it to: the AI service whose address and
key you enter, an optional Alloy Runner you host yourself, or a web address you type to install an
extension.

## What we collect

What A System of Cells collects: **nothing.**

## What the app stores on your phone

Your design project, your settings and your installed extensions are stored in the app's private
storage, inside the app's web view (local storage and a local database). Saved analysis results are
cached there too, and are not saved in the project file.

- **AI key:** stored only if you tick "Remember" in Settings. It is **not** put in the Android
  Keystore; it sits in the web view's local storage in the app's private storage, in plain text
  as far as the app is concerned. Android's own storage encryption still applies. If you do not
  tick Remember, the key is kept only until you close the app.
- **Runner address and token:** stored in the same way if you set them.

**Backup.** The app allows Android Auto Backup. We have not verified whether the web view's storage
is included in a backup. If it is, your project, settings and a remembered key or token could be
copied to your Google account's backup. If that worries you, do not tick Remember, and turn off
backup for the app in Android settings if your phone allows it.

## The only services the app contacts

| Service | When | What is sent |
|---|---|---|
| The AI service **you** configure (Anthropic's address by default, or any OpenAI-compatible address you enter) | Only when you send a request to the copilot or use "words in a field", and for each round after you start the design loop | Your request; the design as the model sees it (parameters, features, bodies, settings), a summary of the last build and the current selection; the conversation so far; the model name and token limit; and your key. Imported STEP and STL files are not sent as meshes, but the feature list and names that describe them can be. The address and key go to **whatever address you saved**; change or clear the key when you switch service. |
| An **Alloy Runner** you host (optional) | Only after you press Run in the Analyze pane **and** confirm a dialog that shows the address, each body, the triangle counts and the size | The triangle meshes of the bodies, the settings of that run, and your Runner token. An AI tool, the design loop, a check or a cached result can never send geometry to the Runner. Listing a runner's jobs and cancelling or deleting one send no geometry. |
| A web address you type to **install an extension** (optional) | When you tap install on that address | A plain request to fetch the package, with no cookies, no credentials and no referrer. The host can see your IP address. |
| Services an installed extension asks for | Only if you approved that permission when you installed it | Whatever the extension is written to send. Extensions are code from third parties that you choose to install. Read the consent prompt. |

Nothing else is sent. We found no font, script or image address in the app's own source, and its
design engine is part of the app. The app has no analytics, crash reporting, or advertising.

## Files

You can open STEP and STL files through Android's file picker. They are read on the phone and not
uploaded. Saving files out of the app (export) may not work in this Android version; we have not
verified it.

## Crash and usage data

The app has no crash reporter. If your phone is set to share usage and diagnostics, Android and
Google Play may collect crash data about apps, including this one. The app does not control that.

## Keeping and deleting

There is no account to delete, and A System of Cells holds none of your data. Removing the app, or
Android's "Clear storage" for it, deletes the project, settings, remembered key and token,
installed extensions and cached results the app stored. Data sent to an AI service or a Runner is
outside the app, and you must ask that service or your own server to delete it.

## Permissions

| Permission | Why |
|---|---|
| `INTERNET` | To reach the AI service, the Runner or an extension address that you configure |

The app asks for no other permission: no storage, location, contacts, camera, microphone or
notifications. You choose files through Android's own picker. The app shows its pages inside
Android System WebView.

## Licence and source

Alloy Forge is source-available under the PolyForm Noncommercial License 1.0.0. It is not an
open-source licence. It is free for noncommercial use; commercial use needs a licence from the
copyright holder. The source is at https://github.com/mbaliga/Alloy (folder `forge`), where you can
read exactly what the app does. Third-party components keep their own licences, listed in
`forge/THIRD_PARTY.md`.

## Children

Alloy Forge is a design tool and is not directed at children. A System of Cells collects no
personal information from anyone, including children.

## Changes

If this policy changes, the "Last updated" date above changes with it, and the revised policy is
published at this same URL.

## Contact

Alloy Forge is made by **A System of Cells**. Questions about this policy or the app:
alloyforge@asystemofcells.com
