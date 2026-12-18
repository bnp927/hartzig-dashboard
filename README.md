# Heartzig Band Dashboard

Your band's home base: Home, Events, Calendar (with reminders and the launch plan), Money (gig payments, band fund, prices), Contacts and Docs.

It's online at **https://heartzig.vercel.app**, where you and the people you add sign in.
It also still runs on your own Mac (below). Both show the same entries, because the
entries are kept online in one place.

## Signing in and adding people

- Everyone signs in with a **profile name** and **password**. No email is needed.
- You are the admin. The **Admin** page in the menu is only for you. There you can:
  - **Add a person:** type their profile name and a password (or press "Make one for me"),
    pick **Editor** (can add and change things) or **Viewer** (can only look),
    and tick which sections they see. Then send them the name and password.
  - **Change** what someone sees, **set a new password** if they forget theirs,
    or **remove** them.
  - See the **Activity** log: who signed in, and what each person added, changed or deleted.
- The rules about who sees what are kept on the online database, not just in the page,
  so a Viewer really can't change anything.
- Anyone can change their own password from the bottom of the menu.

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

Your entries are saved online in the app's own database (on Supabase, free plan), so the
website and the Mac version show the same things. The Mac needs internet to sign in and save.

Entries you typed before the online version are still in `data/` on your Mac and are never
deleted. To put them online, sign in on the Mac version, open **Admin**, then
**Copy from this Mac**.

The free database goes to sleep after about a week with nobody using it. Nothing is deleted.
It can be woken up again from the Supabase website.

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
  data/                  Your older entries from before the online version (Mac only).
  supabase/              The online database's helper for adding and removing people.
  vercel.json            Tells the website host which folder to show.
  public/                Everything you see in Safari:
    index.html           The page frame (menu on the left, page on the right).
    css/style.css        Colors and fonts. Change --accent or --bg here to restyle everything.
    js/core.js           The engine. Sign-in, loads sections, builds the menu, saves data online.
    js/config.js         The online database's address (public by design, not a secret).
    vendor/supabase.js   The free helper code that talks to the online database.
    js/sections-list.js  THE LIST of sections. One name per section.
    js/updater.js        The Update button.
    sections/            One file per section:
      home.js            The widget dashboard you land on. "Edit widgets" lets each person pick and order theirs.
      tasks.js           The launch plan (no tab: its checklist is on the Calendar, "Open full plan" opens this page).
      calendar.js        Calendar (events, reminders and dated plan steps, plus one Coming up list to tick things off).
      events.js          Events (each gig: date, time, place, client, phone, price, status, notes).
      reminders.js       Reminders (no tab: added and ticked on the Calendar; overdue ones in red; next few on Home).
      contacts.js        Contacts (people who book the band; each event's client is saved here by itself).
      billing.js         Gig payments and price list (no tab: shown on the Money page).
      money.js           Money page (gig payments, band fund, price list) and the band fund itself.
      docs.js            Docs (upload contracts and other files, download them to attach to an email).
      admin.js           The Admin page (people, activity log, copy from this Mac).
      _template.js       A ready-to-copy example for your next section.
    assets/              Logo files.
```

## Reminders

Reminders live on the **Calendar** page: add them in the Coming up box, tick them off there.
They pop up only while the dashboard is open (at their time, or 9:00 AM on the day if they
have no time). If the app is closed, nothing can pop up, but overdue reminders show in red
on Home and on the Calendar the next time you open it.

## Contacts

When you save an event with a client, the client (and the phone number on the event) is
saved on the **Contacts** page by itself, and stays there after the event. You can add,
edit or delete people by hand too. Contacts has its own Admin checkbox, and new people
don't get it unless you tick it.

## Events and money

- Add each gig on the **Events** page. It shows on the **Calendar** by itself.
- The price you type on an event is that event's charge under **Money → Gig payments**,
  where you mark it paid. The top of Money shows what's owed, what's coming in and the band fund.
- **Money → Price list** is what you charge for each kind of job.
- On the Admin page, "Gig payments and prices" and "Band fund" are separate checkboxes,
  so you choose who sees what clients owe.

## Docs

Files go into a private storage space in Supabase (up to 25 MB each). Only people ticked
for Docs can download them, and only Editors can upload or delete.

## Adding a new section later

Each section is one file, and the list says which ones to show. To add, say, a set list page:

1. Copy `public/sections/_template.js` and name the copy `setlists.js`.
2. In the copy, change `id: 'example'` to `id: 'setlists'` and the title to `'Set lists'`.
3. Open `public/js/sections-list.js` and add `'setlists',` to the list.
4. Refresh Safari. "Set lists" shows in the menu, with its own saved data.
   It also shows up as a checkbox on the Admin page, so you can choose who sees it.

If a section gives the Home page a tile (`homeCards`) or a box (`homePanel`),
Home shows it automatically.
