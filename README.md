# Heartzig Band Dashboard

Your band's home base: a dashboard, a launch plan, and a money tracker.
It runs on your own Mac and opens in Safari. Nothing goes on the internet.

## Start it

1. Open **Terminal** (press Command + Space, type `Terminal`, press Return).
2. Type this and press Return (it moves Terminal into the app's folder):

   ```
   cd ~/Documents/heartzig-dashboard
   ```

3. Start the app:

   ```
   python3 server.py
   ```

   Safari opens by itself at **http://localhost:8000**. If it doesn't, open Safari and type that address.

The first time, your Mac may say `python3` needs the "command line developer tools" and offer to install them.
That's Apple's own free install, done through the pop-up. Click **Install**, wait for it to finish, then run step 3 again.

## Stop it

Click on the Terminal window and press **Control + C**. Closing Terminal also stops it.

## Where your data lives

Everything you type is saved in `data/heartzig-data.json` inside this folder.
A backup copy is kept each day in `data/backups/`.
To move the app to another computer, copy the whole folder, data included.

The app only saves while the Terminal window is running. If you open the page without it,
a yellow note appears at the top, and changes stay only in that browser.

## Getting updates

At the bottom of the menu you'll see the app's version. When a newer version is ready,
an **Update** button shows up there. Press it, say OK, and the app downloads the new
version from GitHub, restarts itself and reloads the page. Nothing else to download.

- Your entries are never touched by an update, and they are never put on GitHub.
- Before each update, a copy of the old version is kept in `code-backups/` (the 5 newest).
- If GitHub can't be reached, it says so and the app keeps working as before.

## How the app is built (plain English)

```
heartzig-dashboard/
  server.py              The little server. Shows the app, saves your data, runs updates.
  version.json           Which version this is.
  update.json            Where updates come from (the GitHub page).
  data/                  Your saved data and daily backups.
  public/                Everything you see in Safari:
    index.html           The page frame (menu on the left, page on the right).
    css/style.css        Colors and fonts. Change --accent or --bg here to restyle everything.
    js/core.js           The engine. Loads sections, builds the menu, saves data.
    js/sections-list.js  THE LIST of sections. One name per section.
    js/updater.js        The Update button.
    sections/            One file per section:
      home.js            The widget dashboard you land on (sections add widgets with homeWidgets).
      tasks.js           Launch Plan (steps, dates, who's on it, timeline, paste a timeline).
      calendar.js        Calendar (bookings and reminders).
      money.js           Money Tracker (who chipped in, what was spent, what's left).
      _template.js       A ready-to-copy example for your next section.
    assets/              Logo files.
```

## Reminders

Reminders pop up only while the dashboard is open in Safari (at their
time, or 9:00 AM on the day if they have no time). If the app is closed,
nothing can pop up, but late reminders show in red on Home and in
Calendar the next time you open it.

## Adding a new section later

Each section is one file, and the list says which ones to show. To add, say, a contacts list:

1. Copy `public/sections/_template.js` and name the copy `contacts.js`.
2. In the copy, change `id: 'example'` to `id: 'contacts'` and the title to `'Contacts'`.
3. Open `public/js/sections-list.js` and add `'contacts',` to the list.
4. Refresh Safari. "Contacts" shows in the menu, with its own saved data.

If a section gives the Home page a tile (`homeCards`) or a box (`homePanel`),
Home shows it automatically.
