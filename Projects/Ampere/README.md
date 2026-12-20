# Ampere

A fast, customisable new tab page for Chrome. It replaces the blank new tab with a clock, a search bar, your shortcuts and whatever extras you switch on, with **no sign-in or browsing-activity tracking**. Ampere reports a random installation ID and version for an aggregate installation count.

Made by [ProElectricCoder](https://proelectriccoder.pages.dev/Projects/Ampere/). Website, downloads and live preview: <https://proelectriccoder.pages.dev/Projects/Ampere/>

## What you get

- **Backgrounds that look good.** A smooth *CubicGradient*, a *FireStorm* glow, or a picture of your own or from the built-in gallery. An optional animated layer can sit on top of any of them.
- **Search that gets out of the way.** Many search engines (or add your own); type a web address and it goes straight there.
- **Shortcuts.** Add, edit and drag them into the order you like. Icons are found for you.
- **An apps button** in the top right, like Chrome's own: one tab for Google apps (Gmail, Calendar, Drive, Maps, YouTube and more) and one for Microsoft apps (Outlook, Word, Teams, OneDrive and more).
- **Clock, date, weather and news** if you want them, in light or dark themes. The clock can be 12 or 24-hour, with or without seconds, in any size.
- **Add-ons**, optional extras that are downloaded only when you press *Install* (list below).
- **Safe updates and one-file backup** of your settings.

## Install

Ampere is not on the Chrome Web Store yet, so you load it yourself. It takes about two minutes.

1. Open the [download page](https://proelectriccoder.pages.dev/Projects/Ampere/). Either press **Download ZIP** and unzip it into a folder you will keep, or press **Choose Folder** to let the page write the files into a folder for you (this also links the folder for updates).
2. In Chrome, open `chrome://extensions` and switch on **Developer mode** (top right).
3. Press **Load unpacked** and choose that folder.
4. Open a new tab.

Keep the folder where it is: Chrome reads the extension from it every time it starts. To stop using Ampere, remove it on the same `chrome://extensions` page.

## Make it yours

Press the gear in the top right to open **Settings**.

| Where | What you can do |
| --- | --- |
| **Appearance** | Light or dark theme, colours and fonts (one font for the clock and search area, another for everything else) |
| **Show on page** | Show or hide the logo, clock, date, search bar, shortcuts and news button |
| **Clock** | 12 or 24-hour time, seconds on or off, and the clock size |
| **Background** | Choose *CubicGradient*, *FireStorm* or *Picture*. CubicGradient has direction, power and smoothness; FireStorm uses your two colours and direction. Turn on *Animated background on top* for moving dots and lines over any of them. Under *Picture*, upload your own image or pick one from the gallery |
| **Logo**, **Weather**, **News** | Your own logo, the weather location, and which news sources to read |
| **Search engines** | Pick the engine, or add your own |
| **Add-ons** | Install, update or remove add-ons |
| **Backup** | Export or import all your settings (add-on data too) as one file |
| **Auto-Updates** | Link the extension folder once and Ampere keeps itself up to date |

Shortcuts are added with the **+** on the page itself, and dragged into the order you like.

## Add-ons

Open **Settings → Add-ons** and press **Install**. The add-on is downloaded into an `addons/` folder inside your extension folder and checked first. Nothing is downloaded for add-ons you never install, and **Remove** deletes the file again.

| Add-on | What it does |
| --- | --- |
| **ChatRooms** | Your [ChatRooms](https://proelectriccoder.pages.dev/Projects/Chat/App/) chats in every new tab, kept connected in the background, with notifications. Install it, then press *Connect to Ampere* in ChatRooms |
| **Prayer Times** | Daily prayer times, a countdown to the next prayer, and the Hijri date |
| **Notes, To-do & Focus** | Sticky notes you can pin to the page, a to-do list and a focus timer |
| **Planner** | A daily, weekly and monthly planner with repeating items |
| **Break Reminder** | Gentle eye-rest, stretch and water reminders |
| **Extra Themes** | Eighteen ready-made colour presets |
| **Exam Master** | Pick board, level, subject, year and paper step by step, then open a search for that exact exam paper |
| **GitHub Activity** | A public GitHub profile's recent activity and repositories |
| **Wallpapers** | A new background each day from NASA, Wikipedia, the Art Institute of Chicago, Picsum or Unsplash |

Add-ons run with the same permissions as the extension itself, so only install add-ons you trust. Every add-on in this repository is reviewed by hand before it is accepted.

## Updates

Open **Settings → Auto-Updates** and link the same folder you loaded Ampere from. After that Ampere checks for new versions in the background, downloads every file of the new version, **checks them all**, and only then installs them. If anything looks wrong, nothing is changed and your current version keeps working. The *Updating…* card shows progress. After an update, reload Ampere on the `chrome://extensions` page if Chrome asks.

### Going back, and update errors

Before an update replaces anything, Ampere saves the version you have (`previous-version.json` in your folder) and reads the copy back to be sure it is complete. If writing the new files fails, the saved version is put back at once. If the new version cannot start its new tab page after an update, Ampere goes back to the saved version by itself and does not install that version again automatically. You can also go back by hand from **Settings → About → Updates**. If an update, install or going back fails, Ampere sends a short error report (see *Your data and privacy*); the switch is on the same page.

## Your data and privacy

Shortcuts, settings, notes and plans are stored **in your browser** and are never uploaded. Ampere has no account system and does not collect browsing activity.

**Installation counting:** Ampere creates a random installation ID and stores it in `chrome.storage.local`. On first installation, and at most once per day while Chrome is running, it sends that ID and the installed Ampere version to the project server. The server stores a SHA-256 hash of the ID, the version, first/last-seen timestamps, and a coarse browser and system family (for example "Chrome 131" and "Windows") read from the request's User-Agent; the full User-Agent is not kept. The server also keeps how many different days the ID has checked in on. The number on the Ampere page counts an installation as a **user** only once it has checked in on at least two different days and was seen in the last 30 days, so one-off installs, test copies and made-up IDs are not counted; an ID that never comes back within a week is deleted, and no address can start more than 5 new IDs a day (the limit uses a hash of the address, which is not stored with the ID). It does **not** identify a real person: separate browser profiles or devices count separately, and clearing extension data or reinstalling can still create a new installation ID, which counts once it has been in use on two days. No browsing history, searches, shortcuts, notes or other extension activity is sent.

**Download counting:** the website records the selected method (`zip` or `folder`), Ampere version, timestamp and a random one-time event ID used only to prevent duplicate submissions. ZIP events are recorded when the browser download is triggered (the page cannot tell whether the user later cancels it); folder events are recorded after all files have been written successfully. These download actions are counted separately from confirmed extension installations.

**Error reports:** if an update, add-on install or going back fails, Ampere sends one short report: the step that failed, the Ampere version(s), an error message with file paths removed, a file name, and the same random installation ID (stored hashed). Nothing about your settings, searches, shortcuts, notes or files is sent. Reports are limited to 30 a day per address and only the newest 1,000 are kept. Turn them off with **Report update errors** on the Updates page.

**Removal feedback:** when Ampere is removed, Chrome opens a short page asking what made you remove it. Ampere only gives Chrome a link containing its version and the day it was installed. Nothing is sent unless you answer; then the reason you pick, the optional note, the optional email you type, the version and the number of days are stored (no installation ID). Skip it and nothing is sent.

Some features contact other websites to work, and each is explained in Settings next to its switch:

- search suggestions, when you turn them on (they are on for a new install): what you type goes to the engine you are searching with, and to nobody else;
- weather, prayer times and news, when you turn them on;
- website icons for shortcuts, from Google's favicon service;
- the apps button's icons and the picture gallery, from this project's website;
- the ChatRooms add-on, to your chat servers, only after you link it;
- add-ons such as Wallpapers or GitHub Activity, only to the service they are named after.

## Troubleshooting

| Problem | Try this |
| --- | --- |
| Chrome says *Disable developer mode extensions* at start-up | That notice appears for every unpacked extension. Choose to keep the extension; it does not mean anything is wrong |
| A new tab is blank or shows Chrome's page | Open `chrome://extensions`, check Ampere is switched on, and press its reload button |
| Updates do not install | Open Settings → Auto-Updates and link the extension folder again; Chrome asks permission to write to it |
| Antivirus removes a file such as `updater.js` | These files download and save other files, which some antivirus programs mistake for malware. Restore it, report it to your antivirus as a false positive, and tell us the detection name by email so we can reduce it |
| An add-on says it needs a newer Ampere | Update Ampere first (Settings → Auto-Updates) |
| Something looks stuck after an update | Reload Ampere on `chrome://extensions`, then open a new tab |

## Contributing

The full release history is on the [changelog page](https://proelectriccoder.pages.dev/Projects/Ampere/changelog/). It is built from `Changelog.json` (`node tools/build-changelog-page.js`; a workflow rebuilds it when that file changes).

News posts and add-ons from the community are welcome, and using AI to help is fine. See [CONTRIBUTING.md](CONTRIBUTING.md).

## Feedback

Found a bug or glitch, or have a suggestion? Email [proelectriccoder@gmail.com](mailto:proelectriccoder@gmail.com), or leave a review on the Ampere page.
