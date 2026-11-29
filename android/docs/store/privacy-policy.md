# Privacy Policy: Alloy Slicer

> **Draft for owner review.** Working copy of the hosted page. It describes what the source of
> `claude/default-store-listings-u991hc` (base `f8f43357`) does, read on 2026-11-29. It is not
> a description of a release build and nothing here was run on a device. Re-check it against the
> build you publish and against `play-console.md` (the Data safety answers must agree with this
> page).
>
> Intended hosted URL: **https://asystemofcells.com/alloy/privacy**. The page and the mailbox
> below must be created by the owner before submission.
>
> This policy is written for the default build (no native engine). If a native-enabled build is
> published, re-read it.

**Last updated: 29 November 2026**

Alloy Slicer (package `com.mbaliga.alloy`) is an Android app for preparing and slicing 3D models.
It is made by **A System of Cells**.

## The short version

A System of Cells receives nothing from the app. We run no server that the app talks to. The app
has no account of ours, no advertising, no analytics and no tracking.

The app contacts only two kinds of address, and only when you use the feature:

1. a Bambu Lab printer on your own network, if you pair one;
2. an HTTPS address you type in yourself, if you use the optional Visualize action.

## What we collect

What A System of Cells collects: **nothing.**

## Your files and projects

Models you import, projects, plates, settings, your workshop inventory and printer job records are
stored in the app's private storage on your phone. Imported models are copied into a private cache
so a saved project still opens if the original file or cloud document disappears.

The app does not upload your models. Android's cloud backup is turned off for the app, so Android
Auto Backup does not copy this data to your Google account. The app does not add encryption of its
own to models and projects beyond Android's storage encryption. The credentials below are
encrypted.

Files leave the phone only by something you do: **Export .3mf**, **Save project archive**,
**Export all plates** and the Visualize result save use Android's file picker, and **Share
package** opens Android's share sheet for the app you choose. Once a file is in another app or
place, that app's or place's rules apply.

## Credentials the app stores

- **Printer access code** (and the printer's address, serial number, model code and certificate
  fingerprint if you pair one). Stored encrypted with a key held in the Android Keystore.
- **Visualize address, model name and API key**, if you enter them. Stored encrypted the same way.

None of these is sent to us.

## The only services the app contacts

| Service | When | What is sent |
|---|---|---|
| A Bambu Lab printer on your local network | When you scan for printers, pair one, or read its status. (Sending a job exists in the code but is locked in this release.) | A scan sends a multicast UDP search on your Wi-Fi (addresses 239.255.255.250, ports 1900, 1990 and 2021) and listens for replies; it learns each printer's address, serial number and model and never learns an access code. Pairing and status use encrypted connections (MQTT over TLS on port 8883, and FTPS on port 990) with the user name `bblp` and your printer's access code. If sending is ever unlocked, the job file goes over the same encrypted connection to the printer you paired, only after you tap send. |
| An HTTPS address **you** enter (optional), for example an image-editing service | Only when you open Visualize and tap "Visualize with BYOK" | The model name you entered, your prompt, and **one small rendered picture of the model you have open**, together with your key. The picture is an image of its shape, so the provider can see what the part looks like. The original STL, OBJ or 3MF file, the project, your printer credentials and your inventory are not sent. The app only accepts an `https` address, refuses redirects, and will download a result only from an `https` link. What the provider does with the picture and prompt is up to them. |
| Another app you pick | When you tap Share package or Try Bambu Handy | The package file, handed to that app through Android. The app looks for Bambu Handy to offer it; it does not contact Bambu. |
| Your web browser | When you tap a link to a model's original page or to an official Bambu Lab page | The browser opens the page. Alloy sends nothing. |

The app contains no Bambu cloud client and no Bambu networking plug-in.

If you use Visualize with a provider's address that logs requests, they log yours; we have no
visibility of this.

## Notifications and background work

While a slice, a batch of plates or a printer session runs, the app shows an ongoing Android
notification with its progress, and keeps working if you leave the app. The notification stays on
your phone. The app does not send marketing or other notifications.

## Crash and usage data

The app has no crash reporter and no usage reporting. If your phone is set to share usage and
diagnostics, Android and Google Play may collect crash data about apps, including this one. The
app does not control that.

## Keeping and deleting

There is no account to delete. The app never uploads your data, so there is nothing for us to
delete. Removing the app, or Android's "Clear storage" for it, deletes everything it stored,
including the encrypted credentials. Some items can be removed from inside the app (for example
inventory items and the saved model). Files you exported or shared, and anything a
Visualize provider received, are outside the app and are not removed by deleting it.

## Permissions, and why each exists

| Permission | Why |
|---|---|
| `INTERNET` | To reach your printer and, if you use Visualize, your chosen address |
| `ACCESS_NETWORK_STATE` | Declared by the app. We found no feature that uses it |
| `CHANGE_WIFI_MULTICAST_STATE` | Lets the app receive printer replies while scanning your Wi-Fi |
| `CHANGE_NETWORK_STATE` | Declared by the app. We found no feature that uses it |
| `FOREGROUND_SERVICE`, `FOREGROUND_SERVICE_DATA_SYNC`, `FOREGROUND_SERVICE_CONNECTED_DEVICE` | Keeps a slice, a batch or a printer session running when the app is in the background |
| `POST_NOTIFICATIONS` | Shows that progress notification. You can refuse it |

The app does not ask for location, contacts, storage, camera, microphone or Bluetooth access. You
choose files through Android's own picker.

## Open source

The source code of Alloy Slicer is published under the GNU Affero General Public License v3.0 at
https://github.com/mbaliga/Alloy (folder `android`). You can read there exactly what it does.

## Trademarks

Alloy is independent. It is not affiliated with, endorsed by or sponsored by Bambu Lab. Bambu
Lab, A1 Mini, A1, P1S and Bambu Handy are trademarks of their owners.

## Children

Alloy Slicer is a tool for people who operate heated 3D printers and is not directed at children.
A System of Cells collects no personal information from anyone, including children.

## Changes

If this policy changes, the "Last updated" date above changes with it, and the revised policy is
published at this same URL.

## Contact

Alloy Slicer is made by **A System of Cells**. Questions about this policy or the app:
alloy@asystemofcells.com
