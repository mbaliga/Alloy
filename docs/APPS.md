# Alloy on iPhone, iPad and Android

The Alloy web apps install from the browser. There is no store and no second version: the same build runs in a tab and from its own icon. The shared setup is [`packages/pwa`](../packages/pwa/README.md); Forge, Draft, Build and Plan are on it.

Sources were read on 22 December 2026 and are listed at the end.

## What a web app can and cannot do

| | iPhone and iPad | Android (Chrome) |
|---|---|---|
| Install | By hand: Share, then Add to Home Screen. A page cannot offer a button [1][2] | A button in the app opens Chrome's install dialog [3] |
| Storage in a browser tab | Deleted after 7 days of browser use without a visit [4] | Kept; may go when the device runs out of space [5] |
| Storage once installed | Exempt from the 7 days [4]. Separate from Safari: projects and licence do not move over [4][6]. Deleting the app deletes it all [3] | Shared with Chrome; removing the app keeps it [3] |
| Save a file | Share sheet (Save to Files, AirDrop). A plain download strands the app [7] | Normal download |
| Open a STEP file from Files or Mail into the app | No. Import from inside the app [8] | Not by opening it [8]. "Share to Forge" is possible and not built [9] |
| Fast analysis (WebGPU) | iOS and iPadOS 26 [10] | Chrome 121 on Android 12 or later, with a Qualcomm or ARM GPU [10] |
| Memory | The tightest limit. Reports of a page getting 300 to 500 MB after a reload, on phones with 4 to 6 GB [11] | The same test reached 4 GB on a mid-range phone [11] |
| Work in the background, USB, Bluetooth | No [2] | Partly |

What this means for a customer:

- **Install first, then work.** On an iPhone or iPad, work started in Safari does not follow into the installed app. Forge says so in the install steps and offers the project as a file.
- **The project file is the only copy nothing can delete.** Settings shows where the project is kept and when it was last saved to a file.
- **The licence file must be loaded again** after installing on an iPhone or iPad, after deleting the app, or after Safari has cleared an unused tab. The trial starts again in the same cases.
- **Large boards** are the main unknown on an iPhone. If one closes Forge twice, Forge opens without it and offers it as a file.

## How Figma does it

Figma is not a web app on phones. It ships **store apps**, and they do not edit designs: "It's not possible to edit Figma Design files or Figma Slides decks using the mobile app." The apps view, comment, present and mirror; on iPad, FigJam boards can be edited [12]. In a phone browser Figma is view-only, and its requirements page describes tablets as able to view design files [13]. Editing happens in the browser or desktop app on a computer.

So "like Figma" could mean two things here. Alloy takes the browser route on every device, which lets a phone or tablet do the full job, more than Figma offers there. The part of Figma's approach Alloy does not have is a store listing.

## Store listings, if wanted

Neither is needed to install the apps. Each is the owner's choice.

| | Google Play | Apple App Store |
|---|---|---|
| How | The installed web app in a thin Android package (a Trusted Web Activity). Updates still come from the website [14] | A native shell around the same build. `forge/ios` is one |
| Cost | US$25, once [15] | US$99 a year [16] |
| Needed from the owner | A Play account, a signing key, a small proof file on the site [14], store text and pictures. A personal account opened after 13 November 2023 must first run a closed test with 12 testers for 14 days [17] | An Apple Developer account, a Mac build, privacy and export answers, a review |
| Main risk | An app may use a licence bought elsewhere, but may not sell or link to a purchase inside unless it uses Play's billing [18] | Two rules. An app must be more than "a repackaged website" (4.2). It may not unlock features with its own licence keys and must use in-app purchase (3.1.1) [19], so Alloy's licence files would not be allowed as they are, except for direct sales to organisations (3.1.3(c)) |

**Suggestion:** install from the browser everywhere now. Play is cheap to add later for people who search there. The App Store would mean a second way of selling, so it is worth it only if customers ask.

## The native shells already in the repository

`forge/ios` and `forge/android` are Capacitor shells: the same web build inside a native window ([FORGE_NATIVE.md](FORGE_NATIVE.md)). CI compiles them and has never run them on a device. Installing from the browser does not need either. They stay useful for an App Store listing, or for a model that runs on the phone. `.github/workflows/ios.yml` is something else: the Slicer's companion app.

**Open question for the owner:** keep building them on every change, build them only on request, or remove them. Suggested: only on request. The iOS job needs a Mac machine, and on 22 December it waited 39 minutes for one on a change that did not touch the app.

## Tested, and not

- Tested in CI: Forge with the screens, touch and names of three iPhones, three iPads, an Android phone and an Android tablet, in WebKit and Chromium built for Linux (`forge/test_ui_devices.mjs`). The share sheet, the install dialog and "opened from the Home Screen" are stand-ins there.
- Tested in CI, in Chromium: load once, network off, reload, design, analyse and export; and an update that waits until it is asked for (`forge/test_ui_offline.mjs`).
- Tested in CI, in Chromium: Plan loaded once, network off, opened again on the plan that was left, and its 3D view turned (`plan/test/ui.mjs`).
- **Not tested on any real iPhone, iPad or Android device.** One phone, a Redmagic 11 Pro, was timed on 19 December ([FORGE_ROADMAP.md](FORGE_ROADMAP.md)): the starter board built in about 2.4 s in Chrome.

## What each app needs the web for

Once its copy is on the device, each app opens and works with no connection. What still has to be fetched:

| App | Needs a connection for |
|---|---|
| Forge, Draft | The AI model you set |
| Build | The AI model you set, a Git host you connect, and the free heights around a building |
| Plan | The same, and a new area: the city map on the first page, the streets, and the free heights. Get them before you go to the site. The plan you left opens by itself |

## Look at every screen

Each web app can be looked at screen by screen from the log of a GitHub job. In Actions, start `Forge`, `Alloy Build`, `Alloy Plan` or `Alloy Draft` by hand and tick `pictures`; `picture_words` picks some of them ("phone dark, tablet"). Only that job runs then. It opens the built app on a desktop, a phone and a tablet screen of Chromium, in the light and dark themes, and prints every main screen as text, with a line for each screen it could not reach. `node .github/workflows/page-pictures.mjs --from job.log --out folder` turns a saved log back into pictures. The screens, the format of the lines and how to add a screen are at the top of that script.

Start it on a branch whose own checks are not being waited for: the jobs it skips are reported on that commit too.

## Try it on real devices

Ten minutes per device. Note the model and the system version.

**iPhone and iPad**

1. Open the site in Safari and wait for "Ready offline".
2. Settings, Install: follow the steps. Does the icon look right on the Home Screen?
3. Open it from the icon. Is it full screen, with nothing under the notch or the home bar? Turn the device.
4. Load the Pi Zero example, ask for "compact enclosure, 1.2 mm walls", and time it.
5. Orbit with one finger, zoom with two, tap a part, hold for the menu. On an iPad, do it with a Pencil and rest your palm on the glass.
6. Export STEP. Does the share sheet open, and does Save to Files keep the name? Are you still in Forge afterwards?
7. Import that STEP file from Files. Can you select it?
8. Tap the prompt. Does it stay above the keyboard?
9. Turn on Aeroplane Mode, close Forge, open it again. Is the design there?
10. Import your largest board. Does Forge stay open?

**Android**

1. Open the site in Chrome and wait for "Ready offline".
2. Tap Install. Does the icon fill its shape?
3. Repeat steps 3 to 10 above. In step 6 the file goes to Downloads.
4. Open the Model sheet and press Back. The sheet should close and Forge should stay open.

## Sources

1. [WebKit features in Safari 26.0](https://webkit.org/blog/17333/webkit-features-in-safari-26-0/)
2. [firt.dev: iOS PWA compatibility](https://firt.dev/notes/pwa-ios/) (13 October 2026)
3. [How PWA installation works on each platform](https://progressivewebapps.com/installation/platforms/)
4. [WebKit: Tracking Prevention](https://webkit.org/tracking-prevention/)
5. [MDN: storage quotas and eviction](https://developer.mozilla.org/docs/Web/API/Storage_API/Storage_quotas_and_eviction_criteria)
6. [Safari storage and cookies in Home Screen apps](https://openpwa.net/lab/behaviour/storage-isolation-and-cookie-copy/) (measured on iOS 18.6.2)
7. [WebKit bug 290847](https://bugs.webkit.org/show_bug.cgi?id=290847) (open)
8. [Can I use: file handlers](https://caniuse.com/mdn-manifests_webapp_file_handlers)
9. [web.dev: OS integration](https://web.dev/learn/pwa/os-integration)
10. [web.dev: WebGPU in major browsers](https://web.dev/blog/webgpu-supported-major-browsers)
11. [WebKit bug 269777](https://bugs.webkit.org/show_bug.cgi?id=269777) (one developer's measurements, iOS 17)
12. [Figma: guide to the mobile app](https://help.figma.com/hc/en-us/articles/1500007537281-Guide-to-the-Figma-mobile-app)
13. [Figma: system requirements](https://help.figma.com/hc/en-us/articles/360039827194-What-are-the-system-requirements-for-Figma)
14. [Google: adding a web app to Google Play](https://developers.google.com/codelabs/pwa-in-play)
15. [Play Console: get started](https://support.google.com/googleplay/android-developer/answer/6112435?hl=en)
16. [Apple Developer Program](https://developer.apple.com/programs/whats-included/)
17. [Play: testing for new personal accounts](https://support.google.com/googleplay/android-developer/answer/14151465?hl=en)
18. [Play: payments policy](https://support.google.com/googleplay/android-developer/answer/10281818?hl=en)
19. [App Review Guidelines](https://developer.apple.com/app-store/review/guidelines/)
