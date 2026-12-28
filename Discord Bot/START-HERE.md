# Roblox admin bot: setup

Takes about 15 minutes. You need your Mac, your Discord server, and the login for your Roblox **bot** account.

There are 4 things to paste into `settings.txt`. Everything else is optional.

Every gap you need to fill in is marked `<<< FILL IN`.

---

## Step 1: Download and check Node.js

1. On this project's GitHub page, click the green **Code** button, then **Download ZIP**.
2. Double-click the zip in **Downloads**. Inside the folder you get, find the **Discord Bot** folder. This is your bot folder.
3. Drag the bot folder somewhere permanent, e.g. **Documents**.
4. In the bot folder, rename `settings-template.txt` to `settings.txt`: click its name once, press Return, type `settings.txt`, press Return. If the Mac asks, click **Use .txt**.
5. Open **Terminal** (press Cmd+Space, type `Terminal`, press Return).
6. Type `node -v` and press Return.
   - It shows `v18` or higher: carry on to Step 2.
   - It shows "command not found" or a lower number: go to https://nodejs.org, click the **LTS** download, run the installer, then quit and reopen Terminal.

---

## Step 2: Discord bot token and server ID

### 2A. Create the bot

1. Go to https://discord.com/developers/applications and log in.
2. Click **New Application** (top right).
3. Type a name, e.g. `My Group Staff`. Tick the box. Click **Create**.
4. Left menu: click **Installation**. Under **Install Link**, choose **None**. Click **Save Changes**.
5. Left menu: click **Bot**. Switch **Public Bot** OFF. Click **Save Changes**.
   (This stops anyone else adding your bot to their server.)
6. Still on the **Bot** page: click **Reset Token**, then **Yes, do it!**. Enter your password if asked. Click **Copy**.
7. In the bot folder, double-click `settings.txt`. It opens in TextEdit.
8. Click right after `DISCORD_TOKEN=` and paste (Cmd+V).

> Reusing a bot application from an older bot? That works, but stop the old bot program first. Two programs on one token overwrite each other's slash commands.

### 2B. Copy your server ID

1. In the Discord app: click the **gear** next to your name (User Settings).
2. Click **Advanced**. Switch **Developer Mode** ON. Close settings.
3. Right-click your server's icon in the left bar. Click **Copy Server ID**.
4. In `settings.txt`, paste right after `DISCORD_SERVER_ID=`.

---

## Step 3: Roblox bot account

### 3A. Turn on 2-Step Verification

Roblox will not let an account kick group members without it.

1. Go to https://www.roblox.com and log in as the **bot account**.
2. Click the **gear** (top right), then **Settings**.
3. Click **Security**.
4. Turn on **2-Step Verification** (Authenticator App or Email) and follow the prompts.

### 3B. Give the bot account's rank the right permissions

1. Log in to roblox.com as the **group owner**.
2. Left menu: **Communities**. Click your group.
3. Click the **⋯** button, then **Configure Community**, then **Roles**.
4. Click the rank the bot account holds.
5. Switch on the permissions for: **changing members' ranks**, **kicking (removing) members**, **banning members**, **accepting join requests** and **viewing the audit log**. (Roblox's exact wording changes from time to time.)
6. Save.

The bot can only manage members ranked **below** its own rank, so put the bot account in a high rank.

### 3C. Copy the bot account's login cookie

1. Open **Chrome**. In the menu bar click **File**, then **New Incognito Window**.
2. In that window go to https://www.roblox.com and log in as the **bot account**.
3. In the menu bar click **View**, then **Developer**, then **Developer Tools**.
4. At the top of the panel that opens, click **Application**. (Can't see it? Click the **»** arrows and pick it from the list.)
5. On the left of the panel: under **Storage**, click the arrow next to **Cookies**, then click **https://www.roblox.com**.
6. In the table, find the row named **.ROBLOSECURITY**.
7. Double-click the long text in its **Value** column so it is all highlighted. Press Cmd+C.
8. In `settings.txt`, click right after `ROBLOX_COOKIE=` and paste. It is one very long line starting with `_|WARNING:`.
9. In TextEdit click **File**, then **Save**.
10. Close the incognito window with the red button. **Do not click Log Out.** Logging out cancels the cookie.

> **Treat the cookie like a password.** Anyone who has it can use the bot account. Never post `settings.txt` or a screenshot of it.
>
> The cookie stops working if you log that session out, change the bot account's password, or run the bot from a different country or VPN than the one you copied it in. When that happens the bot says "The Roblox login has expired". Fix: repeat 3C and restart the bot.

### 3D. Copy your group ID

1. Go to https://www.roblox.com and open your group's page.
2. Look at the web address at the top. The number in it is your group ID, e.g. `roblox.com/communities/1234567/My-Group`.
3. In `settings.txt`, paste it right after `ROBLOX_GROUP_ID=`.
4. In TextEdit click **File**, then **Save**.

---

## Step 4 (optional): Staff roles, log channel, protected ranks

If you skip this step, only Discord server **Administrators** can use the Roblox commands.

**Let a staff role use the ranking commands**
1. Discord: click your server name, then **Server Settings**, then **Roles**.
2. Right-click the role. Click **Copy Role ID**.
3. In `settings.txt`, paste after `RANKING_ROLE_IDS=`. For more than one role, separate with commas.

**Let a senior role kick and ban from the group**
Same steps, but paste after `GROUP_MOD_ROLE_IDS=`. These roles can use the ranking commands too.

**Set the channel `/announce` posts to**
1. Right-click your announcements channel. Click **Copy Channel ID**.
2. Paste after `ANNOUNCEMENT_CHANNEL_ID=`.

**Log every action to a channel**
1. Right-click the channel. Click **Copy Channel ID**.
2. Paste after `LOG_CHANNEL_ID=`.

**Protect your senior ranks**
Type the rank numbers after `PROTECTED_RANKS=`, separated by commas (e.g. `200,254,255`). Members holding one of those exact ranks can't be changed, kicked or banned through the bot, and nobody can be promoted or set to one of them. Ranks you don't list stay manageable, even ones in between.

> This copy already has `GROUP_MOD_ROLE_IDS`, `LOG_CHANNEL_ID` and `PROTECTED_RANKS` filled in for you. Change them here any time, then restart the bot.

Save the file (**File**, then **Save**).

---

## Step 5: Start the bot

1. Open **Terminal**.
2. Type `cd ` (the letters c, d, then a space). Do not press Return yet.
3. Drag the bot folder from Finder onto the Terminal window. Now press Return.
4. Type `npm install` and press Return. Wait for it to finish (first time only).
5. Type `npm start` and press Return.
6. You should see a line starting `Roblox:  logged in as` with your bot account's name and rank.
7. The first time, it prints a long link. Hold Cmd and click it (or copy it into your browser). Click **Authorise**.
8. Terminal now says `65 slash commands are ready` (more appear when you switch on add-ons in Step 10).
9. In Discord: **Server Settings**, then **Roles**. Drag the bot's role **above** the roles of the members it should be able to kick, ban or time out.
10. If you want `/announce` to ping roles: click the bot's role, click **Permissions**, and switch on **Mention @everyone, @here and All Roles**. Also make sure the bot's role can see and post in your announcements channel.

**Test it before using it on real staff:**
1. In Discord type `/botstatus` and press Return. It should say "Roblox login is working".
2. Type `/whois` and a Roblox username.
3. Try `/promote`, `/demote` and `/groupkick` on your alt account first.

The bot runs for as long as that Terminal window stays open. To stop it, click the window and press Ctrl+C. To start it again, repeat 1, 2, 3 and 5.

Once it works, you can make it start by itself instead: see Step 11.

---

## Step 6 (optional): Game commands

Do this step if you want `/gameban`, `/gameunban`, `/gamekick`, `/gamebans`, `/gamewarn`, `/gameannounce` and `/gameshutdown`. Skip it and every other command still works.

You need two things from Roblox (a Universe ID and an API key) and one script in your game.

### 6A. Copy your experience's Universe ID

1. Go to https://create.roblox.com and log in with the account that owns or manages the game.
2. If the game belongs to your group: click the creator name at the top left and choose your group.
3. Click **Creations**.
4. Hover over your experience, click the **⋯** button, then **Copy Universe ID**.
5. In `settings.txt`, paste right after `ROBLOX_UNIVERSE_ID=`.

This is not the place ID from the game's web address, and not the group ID.

### 6B. Create the API key

1. Still on https://create.roblox.com, with the same creator selected as in 6A: in the left menu click **Open Cloud**, then **API Keys**.
2. Click **Create API Key**. Name it `Discord bot`.
3. Under **Access Permissions**, add these two (Roblox's wording changes from time to time):
   - The one for **user restrictions** (game bans). Select your experience. Tick **read** and **write**.
   - **messaging-service**. Select your experience. Tick **publish**.
   - For `/addmoderator` (Step 7) and the Rank Shop (Step 9): **universe-datastores.objects**. Tick **list**, **read**, **create** and **update**.

   Add **every** group game to each permission, not just one (click **Add Experience** inside each permission).
4. Under **Security**, in **Accepted IP Addresses**, type `0.0.0.0/0` and add it. (That lets the key work from your home connection even when its address changes.)
5. Click **Save & Generate Key**, then copy the key. Roblox only shows it once.
6. In `settings.txt`, paste right after `ROBLOX_API_KEY=`. It is one long line.
7. In TextEdit click **File**, then **Save**.

> Treat the API key like a password. Anyone who has it can ban players from your game.

### 6C. Add the GameModeration script to your game

Needed for kick, warn, announce and shutdown. (Bans work without it.)

1. Open your game in **Roblox Studio**.
2. In the **Explorer** panel, right-click **ServerScriptService**, then click **Insert from File…**
3. Choose `GameModeration.rbxmx` and click **Open**. A script called **GameModeration** appears, with **GameModerationClient** inside it. Leave it there.
4. Press **Play**. After about 3 seconds a blue **Announcement** banner appears at the top of the screen, then a **Message from a moderator** box. Those are Studio-only tests showing it is installed. Click **OK**, then press **Stop**.
5. Click **File**, then **Publish to Roblox**.

### 6D. Restart the bot and test

1. In Terminal, click the bot's window and press Ctrl+C. Type `npm start` and press Return.
2. Look for the line `Game:    API key works for experience ... The /game commands are on.`
3. Join the real game on your alt. In Discord run `/gamewarn` on the alt, then `/gamekick`.
4. Run `/gameban` on the alt for **1 hour**, check it can't rejoin, then run `/gameunban`.

Commands sent from Discord reach running servers within a few seconds. They do not reach a Studio test session.

---

## Step 7 (optional): In-game moderators and the admin panel

`/addmoderator` makes someone a moderator in **all** your group games. Moderators open the admin panel in game by typing **/admin** in chat (or pressing **F2**). It has kick, warn, ban, unban and announcements.

### 7A. List your games

1. For each of your other group games, copy its Universe ID (Step 6A, numbers 2 to 4).
2. In `settings.txt`, paste them after `ROBLOX_GAME_UNIVERSE_IDS=`, separated by commas. Example: `ROBLOX_GAME_UNIVERSE_IDS=1111111,2222222`
   (The game in `ROBLOX_UNIVERSE_ID` is included automatically.)
3. Make sure the API key has all three permissions for every game (Step 6B, number 3).

### 7B. Add the AdminPanel script to each game

Do this in **every** game listed above.

1. Open the game in **Roblox Studio**.
2. Right-click **ServerScriptService**, click **Insert from File…**, choose `AdminPanel.rbxmx`.
3. Double-click **AdminPanel**. Put your Roblox user ID inside the brackets on the line `local OWNER_USER_IDS = { }`, e.g. `{ 123456789 }`, and your group ID after `local GROUP_ID =`. (You always get the panel.)
4. Make sure the game also has **GameModeration** (Step 6C). Warnings and announcements need it.
5. **File**, then **Game Settings**, then **Security**: switch on **Enable Studio Access to API Services** (so you can test in Studio). Click **Save**.
6. Press **Play**. A blue **ADMIN** button appears on the middle-left. Click it to see the panel, then press **Stop**.
7. **File**, then **Publish to Roblox**.

### 7C. Add and remove moderators

1. Restart the bot (Ctrl+C, then `npm start`).
2. In Discord: `/addmoderator` with their Roblox username. The reply lists each game with ✅ or ❌.
3. They get the panel within a few seconds if they are playing, otherwise the next time they join.
4. `/removemoderator` takes it away. `/moderators` lists everyone; `/moderators resync:True` copies the list into every game again (use it after adding a new game).

Only Discord server **Administrators** can add or remove moderators.

---

## Step 8 (optional): Web dashboard

A page in your browser with buttons for the bot's main actions: look up a player, promote, demote, set rank, group kick and ban, game ban, kick and warn, strikes, notes, moderators, announcements, and recent activity.

1. In `settings.txt`, type a password (8 or more characters) after `DASHBOARD_PASSWORD=`. Save.
2. Restart the bot. Terminal shows `Dashboard: open http://localhost:3000`.
3. On the **same computer**, open Chrome or Safari and go to `http://localhost:3000`.
4. Type the username from `DASHBOARD_USERNAME` (empty means `admin`) and the password, then click **Log in**.

**Staff logins:** in **Staff accounts**, use **Invite someone from Discord**: type their Discord username or user ID, pick their starting access and click **Send invite on Discord**. The bot DMs them a private one-time link (it runs out after 48 hours). They must have linked their Discord account to Roblox with `/verify` first (the message and the setup page tell them how, and the account form stays locked until they have). Then they choose their own username and password, and they're in. Their Roblox username is saved on the account automatically. If their DMs are off, the dashboard shows you the link to send them yourself. Set `DASHBOARD_URL` in settings.txt to the address staff should use (for example your Tailscale Funnel link) so the link works for them. You can still add an account yourself with a username and password. Then click **Edit access** next to anyone to tick exactly what they can do, or untick **Can log in to the dashboard** to switch their account off without deleting it. To switch it off later by itself, tick **Switch this account off automatically on:**, pick the date and time (UK time) and click **Save access**. At that time they're logged out and can't log in, and the Admin log shows "Account switched off". Tick **Can log in to the dashboard** again to give access back. Every action shows in the log channel with the name of who did it.

**Photo:** the dashboard shows your group icon and your game's thumbnail. To use your own photo instead, put it in the bot folder (next to settings.txt) named `dashboard-photo.jpg` or `dashboard-photo.png`, and restart the bot.

Each phone or computer stays logged in for 30 days, even if the bot restarts. To log every device out, change `DASHBOARD_PASSWORD` and restart.

What's on it: a sidebar with 14 sections. **Overview** (numbers, a 14-day activity chart, bot health, sessions running now and for how long, booked sessions coming up), **Players** (lookup with avatar, account age, previous names, whether they're in game now, Quiz Centre result, watchlist, staff notes you can remove, and every action), **Group & ranks** (details, ranks with member counts, join requests with accept/decline all, bulk rank change, group bans, Roblox audit log), **Games & servers** (stats for each game, who's in each server right now by username, restart servers per game, game bans), **Quiz Centre** (blacklist, people waiting for a promotion with a Promote button, check any player's quiz result, let someone retake straight away), **Cafe points** (leaderboard, Rank Shop claims), **In-game moderators**, **Shifts & training** (host now, book several shift or training slots at once, repeat them every day or every week, staff claim host, co-host and helper spots, 20-minute reminder pings, Conclude shift and Conclude training buttons, recent sessions, top hosts), **Announcements** (game, group shout, any Discord channel, saved messages), **Moderation** (history search, CSV download, watchlist, temp bans, most strikes, Discord warnings), **Discord** (lock, unlock, slowmode, linked accounts), **Lists & records**, **Staff accounts** (access, last seen, log out everywhere, dashboard activity) and **My account** (devices, light or dark theme). Press `/` anywhere to find a player.

**To use it on your phone:** put `yes` after `DASHBOARD_ON_NETWORK=` (the password must then be 12+ characters) and restart. Terminal lists the addresses to open on your phone, such as `http://192.168.1.20:3000` (same Wi-Fi) or `http://100.x.x.x:3000` (Tailscale, works anywhere). If your Mac asks whether **node** may accept incoming connections, click **Allow**. Don't forward the port on your router.

**Quiz Centre page:** put the Quiz Centre's Universe ID in `ROBLOX_GAME_UNIVERSE_IDS`. The dashboard finds the game with "Quiz" in its name by itself; if your Quiz Centre is named differently, put its Universe ID after `QUIZ_UNIVERSE_ID=` too. Staff accounts made before this update need the new **Quiz Centre** tick in **Edit access** to blacklist players or let them retake.

**Booked slots** are announced by the bot, so they only go out while the bot is running. If nobody has claimed the host spot an hour before, the bot warns your log channel; if still nobody has by announcement time, it's skipped. If the bot was off at the time, a slot more than 20 minutes late is skipped too (and noted in the log channel). **Repeats:** pick **Every day** or **Every week** when you book. The bot keeps slots ready 7 days ahead (14 for weekly), so staff can claim tomorrow's or Friday's early. **Cancel this one** skips one day; **Stop repeating** ends it.

**Reminders:** 20 minutes before a slot starts, everyone who claimed it gets a Discord DM. To also ping them in a staff channel, put that channel's ID after `SESSION_REMINDER_CHANNEL_ID=`. Staff need to have used `/verify` so the bot knows their Discord account.

Staff claim spots with their Roblox account: in Discord that's the one they linked with `/verify`, on the dashboard it's the Roblox username in **My account**. Only admins (people who can manage staff accounts) can take someone else off a slot.

Without that setting, the dashboard only works on the computer running the bot. Every action is logged to your log channel as "Web dashboard". If port 3000 is busy, put another number after `DASHBOARD_PORT=` (for example `3100`).

---

## Step 9 (optional): Points and the Rank Shop

Staff earn points for till orders, then spend them in the in-game **Rank Shop** to claim a group rank. The bot promotes them automatically, usually within 30 seconds.

1. Make sure the API key's **universe-datastores.objects** permission has **list**, **read**, **create** and **update** ticked (Step 6B).
2. Add `PointsAndRanks.rbxmx` to the game, following `POINTS-AND-RANKS-SETUP.md`.
3. Restart the bot. That's all on the bot side: it checks for claims every 30 seconds while it's running.

Each promotion is posted in your log channel and shows in `/history`. If the player linked their Discord with `/verify`, they also get a DM. Claims made while the bot is off wait, and go through when it starts.

---

## Step 10 (optional): Add-ons

Add-ons are extra features you switch on in the dashboard. They are all **off** until you turn them on. You need the dashboard (Step 8) and an account that can manage staff accounts (you, the owner, can).

1. Open the dashboard and click **Add-ons** (under Admin).
2. On the add-on you want, click **Settings**, fill in the boxes, and click **Save settings**.
3. Click its switch so it says **On**. Its slash command shows in Discord straight away.

| Add-on | What it does | Before you switch it on |
|---|---|---|
| Roblox rank → Discord role sync | Gives verified members the Discord role for their Roblox rank, and takes old ones away. Can also give a moderator role and a senior role by rank number. Works in each of your servers. `/update` | Give the bot **Manage Roles** and **Manage Nicknames**, and drag its role above every role it gives (Server Settings > Roles) |
| Shift attendance and quotas | Notes which staff are in the game during each shift or training; weekly quota. `/activity` | Needs the newest **GameModeration** in each game |
| Leave of absence | Staff ask for time off with `/loa`; managers press Approve or Deny | Make a channel only managers can see, and pick it in Settings |
| Staff applications | `/apply` opens a form; answers go to a review channel with Accept and Deny | Pick a review channel; edit the questions |
| Tickets | `/ticket` makes a private channel for support, ban appeals or reports | Give the bot **Manage Channels**. Switch on **Message Content Intent** (below) |
| Welcome messages | Welcome post, optional DM and a starter role for new members | Switch on **Server Members Intent** (below) |
| Weekly highlights | Posts top hosts, most time on shift, top points and promotions once a week | Pick a channel, a day and a time |
| Cafe points for working shifts | Gives cafe points to staff who worked a shift, when it's concluded | Replace **PointsAndRanks** in your cafe game with the new one, and switch on shift attendance too |
| Daily backups (built in, on) | Copies the `data` folder into `backups` once a day, keeping the newest 14 | Nothing |
| Health alerts (built in, on) | Tells you in the log channel (and by DM) if the Roblox cookie or API key stops working | Optional: put your Discord user ID in Settings to get a DM |

**Changing roles and channels without editing settings.txt:** log in as the owner (the DASHBOARD_USERNAME account), open **Add-ons**, and use **Roles and channels** for the server picked at the top of the menu. You can change the mod, ranking and host roles, the log and announcement channels, the session reminder channel and the shift and training ping roles. Once you save, the dashboard's values are used straight away (no restart) and those lines in settings.txt are ignored. **Go back to settings.txt** undoes it. Your token, cookie and API key always stay in settings.txt.

**Using the bot in a second server (e.g. an HR server):**
1. On the dashboard, open **Add-ons**. In the **Discord servers** card, click **Add the bot to another server**. Pick your HR server and click **Authorise**.
2. Press **Refresh**. Switch the HR server **On** in the list.
3. A **Discord server** picker appears at the top of the menu. Pick your HR server.
4. In **Roles and channels for** your HR server, tick the HR server's moderator roles (and ranking/host roles), pick a log channel and an announcement channel, and click **Save roles and channels**.
5. Turn on the add-ons you want there (each server has its own). For moderator and senior roles, use **Roblox rank → Discord role sync**: type the rank number where moderators start, pick the role, and do the same for seniors.
6. In the HR server: **Server Settings > Roles**, drag the bot's role above the roles it gives.

The picker changes the **Add-ons**, **Discord**, **Announcements** (Discord part), **Staff activity** (leave) and **Applications & tickets** pages. Roblox pages, points and shifts are the same for both servers. Shift and training announcements always go to your main server. Shift attendance, shift points, backups and health alerts are shared: set them with the main server picked. Only admins (people who can manage staff accounts) see the picker.

**Switching on a Discord "intent"** (only for Welcome messages and Tickets):
1. Go to https://discord.com/developers/applications and click your bot.
2. Click **Bot** on the left.
3. Scroll to **Privileged Gateway Intents**. Switch on **Server Members Intent** (welcome) and/or **Message Content Intent** (tickets). Click **Save Changes**.
4. Restart the bot.

If you switch an add-on on before doing this, the bot still starts; the dashboard shows a red note saying what's missing.

---

## Step 11 (optional): Start the bot automatically

So the bot starts by itself when the Mac turns on, and restarts if it crashes:

1. Stop the bot in Terminal if it's running (click the window, press Ctrl+C), then close Terminal.
2. In Finder, open the bot folder.
3. Double-click **Start bot automatically.command**.
4. If macOS says it can't be opened: right-click it, click **Open**, then **Open** again. (Or System Settings > Privacy & Security, scroll down, click **Open Anyway**.)
5. A window says `Done!`. Press any key to close it.

From now on:
- **Don't** also run `npm start`. Only one copy can run; a second one stops straight away and tells you why.
- To see what the bot is saying, double-click **Show bot messages.command**. Closing that window does not stop the bot.
- After changing `settings.txt`, double-click **Start bot automatically.command** again to restart the bot.
- To go back to starting it yourself, double-click **Stop automatic start.command**.
- Keep these files inside the bot folder. If you move the folder, double-click **Start bot automatically.command** again.

---

## Step 12 (optional): Two-step login, phone app and the new staff pages

**Two-step login** (recommended, because the dashboard is on the internet):
1. Dashboard > **My account** > **Turn on two-step login**.
2. On your iPhone, open the **Passwords** app (or Google/Microsoft Authenticator) and scan the code. Or, on the phone, tap **Add to my authenticator**.
3. Type the 6-digit code and press **Turn on**. Save the 8 **backup codes** somewhere safe (screenshot them).
From then on, logging in asks for the code. If someone loses their phone, an admin can press **Turn off (lost phone)** on their account in **Staff accounts**.

**New-device alerts:** when an account logs in on a new device, the bot DMs that person on Discord (from their invite or `/verify`). **My account > Your devices** shows where you're logged in, with **Sign out**.

**Install on your iPhone (with notifications):**
1. Open your `https://….ts.net` dashboard link in **Safari** (it must be the https link).
2. Tap **Share** > **Add to Home Screen** > **Add**.
3. Open it from the new **Staff** icon, go to **My account**, and press **Turn on notifications on this device**. Tap **Allow**.
4. Untick anything you don't want (new tickets, leave requests, applications, promotion requests, new logins). **Send a test** checks it works.

**New pages:**
- **Staff profiles:** type a staff member's Roblox username to see their rank history, shifts hosted and attended, quota, training, strikes, leave, notes and promotion requests.
- **Promotion requests:** any staff account can suggest someone (with a reason). People who can change ranks press **Approve** (the rank changes straight away) or **Deny**.
- **Staff training:** record who passed which training. Admins can edit the list of trainings and pick one that's **needed to host** (then only those people can host, or claim the Host spot).
- **Stats:** players by time of day (to pick the best shift times), the busiest moment each day, visits per day, shifts and promotions per week. It fills in as the bot runs.
- **Staff activity > Inactivity review** (needs the Shift attendance add-on): staff below this week's quota who aren't on leave, with **Warn (strike)** and **Demote** buttons.
- **Announcements > Scheduled announcements:** write it now, pick a day and time, and tick Discord, in game and/or the group shout.
- **Undo:** after a rank change, strike, group ban or game ban on the dashboard, the message has an **Undo** button for 5 minutes.

---

## Step 13 (optional): More add-ons, spreadsheets and Needs attention

These add-ons are all **off** until you switch them on (Dashboard > **Add-ons**):

| Add-on | What it does | Do this first |
|---|---|---|
| Daily backups (built in) | New settings: **Also copy each backup to iCloud Drive**, or to another folder (like a USB drive) | iCloud Drive on: **System Settings > your name > iCloud > iCloud Drive** |
| Dashboard security | Make admins (or everyone) use two-step login, and **log out after X minutes** unused | Turn on two-step login on **your own** account first |
| Join request screening | Every 5 minutes: accepts group join requests from accounts old enough and not on the watchlist; declines or flags the rest (posted in the log channel) | The bot account needs permission to accept join requests |
| Ban sync | Group ban → banned from your Discord servers too (if they did `/verify`), group unban → unbanned. Optionally Discord ban → group ban | Give the bot **Ban Members** in each Discord server |
| New account warnings | Warns staff when a brand-new Discord account joins, and can stop very new Roblox accounts from using `/verify` | For the join warnings: **Server Members Intent** on (Step 10), then restart |

**Download as a spreadsheet:** **Lists & records** has a **Download as a spreadsheet** card (history, strikes, shifts and training, weekly activity, watchlist, promotion requests, training). **Staff activity** has two download buttons too. The files open in Excel, Numbers or Google Sheets.

**Needs attention:** the top of the **Overview** lists anything waiting (promotion requests, leave, applications, tickets, flagged join requests, announcements that didn't post, a broken cookie or API key) with an **Open** button.

**Each staff row's ⋯ button** gives quick options (open, profile, promote, strike, watchlist, copy username, Roblox profile).

---

## Step 14 (optional): Staff features (v25)

Nine new add-ons. All start **off**. Turn on only the ones you want.

1. Open the dashboard and log in as the owner.
2. Click **Add-ons** on the left.
3. Make sure **Shift attendance** is on and its staff ranks are right. Most new features use that staff list.
4. Find each add-on below, click its switch, fill the boxes, then click **Save**.

| Add-on | What it does | What to fill in |
|---|---|---|
| **Staff care** | `/staff mynext` (checklist for the next rank), `/staff stats`, burnout check, anniversaries | **What each rank needs**, one line per rank, e.g. `60: days=14, quotaweeks=2, trainings=Cashier+Kitchen, maxstrikes=0, kudos=3`. Optional: a managers' channel and a celebrations channel. |
| **Kudos** | `/kudos give` and `/kudos board` | Optional: a kudos channel. |
| **Suggestion box** | `/suggest`, with upvotes and anonymous ideas | A channel only staff can see. |
| **Mentors and onboarding** | New staff get a mentor and a first-steps checklist by DM | **New staff up to rank** and **Mentors from rank** (rank numbers). |
| **Shift tools** | `/shift handover`, `/shift notes`, `/shift calendar`, `/shift swap`, missed shifts, ghost shifts, day-before reminders | Optional: a swap channel. Leave **Ghost shift** at 3 or set 0 to turn it off. |
| **Polls, events, notices** | `/poll`, `/event`, `/notice`, staff of the month | Optional: staff of the month channel and points. |
| **Rules and knowledge checks** | `/rule` and a weekly question | A channel, day and time for the question. Rules and questions go on the **Staff hub** page. |
| **Moderation helpers** | Next-step suggestions on strikes, strikes that expire, daily digest, `/reply`, ticket ratings, leaver feedback | Ladder lines like `3: Warning from a manager`. For the digest: a time and your Discord user ID (right-click your name > **Copy User ID**; turn on Developer Mode in Discord settings > Advanced if you can't see it). |
| **Staff directory** | `/staff languages`, `/staff timezone`, `/staff availability`, `/staff oncall`, `/staff whospeaks` | Nothing. |

5. Click **Staff hub** on the left. It shows kudos, suggestions, who has read notices, polls, events, handover notes, missed shifts, ratings, the staff directory, mentors, and boxes for rules, questions and saved replies.
6. On the Staff hub, click **Refresh the staff list now** once. (It also refreshes by itself every hour.)
7. Optional: in the **Staff since** column, set the real date each person joined the staff team, so anniversaries are right.

**Calendar links (`/shift calendar`):** these need `DASHBOARD_URL` in settings.txt and Tailscale Funnel on, so phones can reach them. The link only shows that person's shifts, but it does contain your .ts.net address. If you'd rather not share that address with staff, leave **Shift tools** on and just don't tell people about `/shift calendar`.

**Quiet hours:** **My account** > **Phone app and notifications** > **Quiet hours**. No phone notifications between those times.

## Step 15 (optional): Community, safety and owner add-ons (v31)

Fifteen more add-ons. They all start **off**. On the dashboard, click **Add-ons**, find the add-on, switch it on, fill the boxes and click **Save**.

**Some need a switch in the Discord Developer Portal first:**
1. Go to discord.com/developers/applications, click your bot, then **Bot** on the left.
2. Under **Privileged Gateway Intents**, turn on:
   - **Message Content Intent** for the **Scam link blocker**
   - **Server Members Intent** for the **Invite tracker**, **Raid protection** and **Booster perks**
3. Click **Save Changes**.
4. Restart the bot after switching any of these add-ons on: double-click **Stop automatic start.command**, then **Start bot automatically.command**.

**Some need extra permissions for the bot**, in your Discord server: **Server Settings** > **Roles** > the bot's role.
- **Manage Server**: Invite tracker and Raid protection
- **Timeout Members** and **Manage Messages**: Scam link blocker and Raid protection
- **Manage Channels**: Live player count

| Add-on | What to do |
|---|---|
| **Scam link blocker** | Pick an alert channel if you like. Add any websites your community uses to **Websites that are always fine**. |
| **Live player count** | Make a voice channel, open its settings > **Permissions** > @everyone > untick **Connect**, then pick it here. |
| **Game update posts** | Pick a channel. It posts whenever you publish a game update. |
| **Giveaways** | Use `/giveaway start` in Discord. |
| **Invite tracker** | Optional channel. Members use `/invites`. |
| **Birthdays** | Pick a channel and a time. Members use `/birthday set`. |
| **Customer reviews** | Pick a channel. Players use `/review`. Mods can press **Remove** on a review. |
| **Milestones** | Pick a channel and the steps (e.g. every 1,000 group members). |
| **Booster perks** | For the in-game tag, add **BoosterPerks.rbxmx** to each game (right-click **ServerScriptService** > **Insert from File…**), then publish. Boosters need to have used `/verify`. |
| **Raid protection** | The defaults are fine. Mods can use `/raid lock` and `/raid unlock` too. |
| **Rank watch** | Put your own Roblox username in **Roblox usernames to ignore**, so it doesn't report you. The bot's Roblox rank needs **View audit log** permission. |
| **"Staff needed" ping** | Pick a channel. Staff join the on-call list with `/staff oncall` (Staff directory add-on). |
| **Translation** | Get a free key at deepl.com/pro-api (Free plan). In settings.txt, find the line `DEEPL_API_KEY=` and paste the key after the = sign. If your settings.txt is from before v31 and doesn't have that line, add it on a new line. Restart the bot. |
| **Sales tracker** | The bot's Roblox rank needs **View group funds** (Roblox group > Configure Group > Roles > the bot's rank). Sales appear on the **Stats** page. |
| **Owner alerts** | Make sure your owner account's Roblox account is linked (My account) and that you've used `/verify` in Discord. |

## Step 16 (optional): Owner tools and more add-ons (v32)

### Owner tools (always there, owner only)
Log in as the owner and click **Admin log**. At the top:
- **🚨 Panic button:** if a staff account is hacked, press it. Everyone except you is logged out of the dashboard and can't log back in. Ranks, bans, removals, join requests and moderation commands are paused until you press **Turn it off**. You can also type `/panic on` or `/panic off` in Discord.
  - `/panic` needs the bot to know your Discord: link your owner account's Roblox account on **My account**, and use `/verify` in Discord.
- **🟢 Online now:** which dashboard accounts are on right now.
- **🩺 "Bot is offline" alert:**
  1. Copy the address shown there.
  2. Make a free account at uptimerobot.com.
  3. Click **New monitor**, choose **HTTP(s)**, and paste the address.
  4. Set the interval to 5 minutes.
  5. Under alert contacts, tick your email or the UptimeRobot phone app.
  6. Click **Create**.
  It tells you if the Mac Mini, the bot, Discord or the Roblox cookie stops working. Keep Tailscale Funnel on.
- **💾 Restore a backup:** click **Restore** next to a day. A safety copy of today is kept, and the bot restarts by itself. If you start the bot by hand, start it again afterwards.

**Bulk actions** (Group & ranks page): paste up to 25 usernames and choose **Set their rank**, **Give a strike**, **Add a note**, **Send a Discord DM**, **Kick from the game** or **Remove from the group**.

### New add-ons (all start off)
On the dashboard, click **Add-ons**, find the add-on, switch it on, fill the boxes and click **Save**.

| Add-on | What to do |
|---|---|
| **Discord logs** | Pick a staff-only channel and tick what to log. Message text needs **Message Content Intent**. Joins, leaves and role changes need **Server Members Intent** (Developer Portal > Bot). Restart the bot. |
| **Group wall guard** | The bot's Roblox rank needs **Delete group wall posts**. |
| **Temporary ranks and roles** | Use `/temp rank`, `/temp role`, `/temp list` and `/temp end`. |
| **Role buttons** | Type `/rolepanel roles:@Game Updates @Events` in the channel where you want the buttons. The bot's role must be above those roles. |
| **Sticky messages** | Type `/sticky set` in the channel. |
| **FAQ answers** | Edit the questions and answers. Needs **Message Content Intent**. |
| **Starboard** | Pick a channel and how many ⭐ are needed. |
| **Chat levels** | Optional roles, e.g. `5: Regular`. Members use `/level me` and `/level top`. |
| **Spam guard** | The defaults are fine. Needs **Message Content Intent**. |
| **Question of the day** | Pick a channel and a time, and edit the questions. |
| **Reminders** | Members use `/remindme`. |
| **Channel opening hours** | `/channelhours set channel:#applications open:18:00 close:21:00` |
| **Ticket reminders** | How many hours, and a role to ping. |
| **Upcoming shifts board** | Pick a channel. The bot keeps one message there up to date. |
| **Stat channels** | Make voice channels nobody can join and pick them. |
| **Points boosts** | e.g. `sat 18:00-22:00 x2`. `/doublepoints start for:2h` starts one now. The game needs the newest **PointsAndRanks**. |
| **Weekly owner report** | Pick the day and time. It's DMed to you. |
| **Public cafe status page** | Its address is shown on the Admin log page. Share it anywhere. It doesn't show or link to the dashboard. |
| **My data** | Members use `/mydata`. |

## Step 17 (optional): Cafe extras in the game (v33)

This adds a live board, "customers waiting" alerts, orders per day, regulars, loyalty stamps, a tip jar and a practice till. Everything is in one new game file, **CafeExtras.rbxmx**. It needs **CafeTillSystem** in the game, and the tip jar and stamp rewards need **PointsAndRanks**.

### 17A. Replace the updated game scripts

In Roblox Studio on your Windows PC, for each game:

1. Open the game. In the **Explorer**, open **ServerScriptService**.
2. Right-click **PointsAndRanks**, click **Delete**. Right-click **ServerScriptService**, click **Insert from File…**, choose the new `PointsAndRanks.rbxmx`, click **Open**. Fill in its settings again (they're at the top, same as before).
3. Do the same for **ModCall** (new `ModCall.rbxmx`), and **BoosterPerks** if you use it.

### 17B. Add CafeExtras

1. Right-click **ServerScriptService**, click **Insert from File…**, choose `CafeExtras.rbxmx`, click **Open**. A script called **CafeExtras** appears, with **CafeExtrasClient** inside. Leave that inside it.
2. Double-click **CafeExtras**. Near the top, find `local STAFF_MIN_RANK = 0` (marked **FILL IN**) and change `0` to your lowest staff rank number (from your group's **Configure > Roles** page).
3. Optional, in the same settings: change `PRACTICE_MIN_RANK` and `PRACTICE_MAX_RANK` to say who sees the practice till (e.g. `1` and `5` for trainees only), and change `PRACTICE_MENU` to your real menu.
4. Optional, tip jar: click **Part** on the **Home** tab, move it to the counter, and in **Properties** change its **Name** to `TipJar`. (Make it look like a jar however you like.)
5. Click **Home > Game Settings > Security**, make sure **Enable Studio Access to API Services** is on, click **Save**.
6. Click **File > Publish to Roblox**.

### 17C. Turn it on in the bot

1. Restart the bot (you need the data store permission on your API key, which you already set up in Step 6B).
2. On the dashboard, click **Add-ons**, find **Live cafe board and waiting alerts**, switch it on.
3. Pick a **Live board channel** and/or a channel for **"Customers waiting" alerts**. Optionally pick a role to ping. Staff marked on-call (`/staff oncall`) are always pinged. Click **Save**.

Orders per day show on the **Stats** page by themselves once the game has had some orders. `/staff stats` also shows each person's orders this week and their best practice till score.

### Good to know

* Tips use cafe points, not Robux.
* The practice till is a pretend till. Nothing it does touches real orders or points.
* The Regular tag shows above the player's head. It doesn't change chat.
* ModCall reports now include who was nearby and the last few chat messages. You can switch either off at the top of ModCall (`ADD_NEARBY_PLAYERS`, `ADD_RECENT_CHAT`).

## Step 18 (optional): Ban appeals

Members appeal in Discord. Each appeal shows in a staff channel **and** on the dashboard's **Ban appeals** page. Accept or deny in either place, and the other updates by itself.

1. In Discord, make a private staff channel for appeals (e.g. `#appeals-review`). Optionally make a public channel (e.g. `#appeal-a-ban`) for the appeal buttons.
2. On the dashboard, click **Add-ons**, find **Ban appeals**, and switch it on.
3. Pick the **Staff channel for new appeals**. Optionally pick a role to ping, and the public channel for the **Appeal a ban** buttons.
4. Tick which bans can be appealed (game, group, Discord). Leave **Unban them automatically when an appeal is accepted** ticked. Click **Save**.
5. Within 5 minutes the bot posts the **Appeal a ban** message in the public channel. Members can also type `/appeal`.

**Deciding:**
* **In Discord:** press **Accept** or **Deny** on the appeal. Type an optional message to them and press **Submit**. Only people with the group moderator roles (or Administrators) can press these.
* **On the dashboard:** click **Ban appeals** on the left (under Moderation), then **Accept** or **Deny**. You need the matching ban permission (game, group or Discord channel tools) on your account.

Either way, the person gets a DM with the answer and your message, the bot unbans them if you accepted, and it's saved in the log channel and the Admin log. If someone is denied, they can't appeal the same ban again for 14 days (you can change this).

**Phone alerts:** in **My account**, under notifications, tick **Ban appeals**.

**Good to know:**
* For game and group bans, the person must have linked their Roblox account with `/verify`, so nobody can appeal for someone else.
* People banned from your Discord server can't see it, so they can only appeal a Discord ban from another server the bot is in.
* While the panic button is on, accepting is paused.

## Step 19 (optional): The v35 add-ons

Everything here starts **off**. To switch one on: dashboard > **Add-ons** > find it > switch it on > fill in its boxes > **Save**.

### 19A. Update two game scripts first (for staff-only mode and the specials board)

In Roblox Studio, for each game:

1. In **ServerScriptService**, right-click **GameModeration** > **Delete**. Right-click **ServerScriptService** > **Insert from File…** > `GameModeration.rbxmx` > **Open**. (Nothing to fill in.)
2. Do the same for **CafeExtras** with the new `CafeExtras.rbxmx`, then set `STAFF_MIN_RANK` again (and your other settings).
3. For the specials board: click **Part** on the **Home** tab, make it flat like a sign, and in **Properties** set its **Name** to `SpecialsBoard`. The specials show on its **front** face (if they're on the back, turn the part around).
4. **File** > **Publish to Roblox**.

### 19B. What each add-on does and what to fill in

| Add-on | What to fill in | Where you use it |
|---|---|---|
| **Case numbers** | Nothing. | Bans, kicks, strikes, warnings and timeouts get "Case #N" in the log channel. `/case number:142` or `/case user:Bob`. |
| **Two-person approval** | Tick which actions need a second person. | When someone bans on the dashboard, it waits on the **Approvals** page until someone else with the same permission approves it. |
| **Inactive staff check** | Day, time, how many days. | A weekly list in your managers channel. |
| **Promotion suggestions** | Day and time. Needs **Staff care** with rank requirements. | Staff who meet their next-rank checklist get a promotion request on **Promotion requests**. |
| **Mac Mini health** | Low disk space limit (GB). | Log channel post and a DM to you. |
| **Advent calendar** | The channel. Points per door. | A message with an **Open door** button, 1 to 24 December. |
| **Specials board** | A Discord channel (optional). | Dashboard > **Games & servers** > **Specials board**. |
| **Partnerships** | Channel for ads, and for reminders. | Dashboard > **Partners**. |
| **New member check** | The welcome channel and the member role. | See 19C. |
| **Bug reports** | Staff channel. | `/bug` in Discord, then **Fixed** / **Close** in Discord or on the dashboard's **Bug reports** page. |
| **Modmail** | A category for modmail channels. | Members DM the bot. Staff reply in the channel the bot makes (start a message with `=` for a staff-only note). Needs **Message Content Intent** (Developer Portal > Bot), then restart. |
| **Scheduled restarts** | Optional Discord channel. | Dashboard > **Games & servers** > **Scheduled restarts**. |
| **Staff-only mode** | The lowest staff rank number. | `/gamelock on` / `/gamelock off`, or the buttons on **Games & servers**. |

**Also new in add-ons you already have:**
* **Shift tools**: tick **Swaps need a manager to approve them**.
* **Tickets**: **Close tickets nobody has written in for this many days**. Closed tickets now have a **Read** button on **Applications & tickets**.
* **Polls, events, notices and staff of the month**: **How staff of the month is picked** can be **Automatically**.
* **New account warnings**: warns when someone links a new Roblox account while their old one is banned (and can stop it).
* **Weekly highlights** (your weekly leaderboard): now includes most orders and most kudos.
* **Daily backups** already copies to iCloud Drive if you tick it. **Mac Mini health** tells you if that copy stops working.

### 19C. New member check (do this carefully, or new people can't see anything)

1. In Discord, **Server Settings** > **Roles** > **Create Role**, name it `Member`, **Save Changes**.
2. Make sure the bot's role is **above** `Member` in the list (drag it).
3. For each channel members should see: **Edit Channel** > **Permissions** > take **View Channel** away from `@everyone` and give it to `Member`.
4. Keep one channel (e.g. `#welcome`) that `@everyone` can see.
5. Dashboard > **Add-ons** > **New member check**: pick `#welcome` and the `Member` role > **Save**. Within 10 minutes the bot posts the **I'm not a bot** button there.
6. Give the `Member` role to everyone already in the server (Server Settings > Roles > Member > **Manage Members** > **Add Members**), or they'll lose access too.

## Step 20: Dashboard extras (v36)

These only change the dashboard. Nothing changes in Discord and there are no new commands. Nothing to switch on.

**For everyone:**
* **My look:** **My account** > **My look**. Pick dark, light or "match my phone", an accent colour, text size and compact mode. Pin (⭐), hide (👁) or move (↑↓) pages in your menu, hide or move cards on your home page, and pick your 4 phone bottom bar buttons. It's saved to your account, so it follows you to every device, and nobody else's dashboard changes. **Reset my look** puts it back.
* **Auto-lock:** in **My look**, pick how long until the dashboard locks when you're not using it. If the **Dashboard security** add-on has a team limit, the shorter one wins.
* **🔔 Bell** (top right): what needs you now, such as appeals, approvals, bugs, promotion requests, tickets and your to-dos. Tap one to go there.
* **Quick jump:** press **Ctrl + K** (or **⌘ + K** on Mac, or tap **⌕**), type a page or a player's name, then press **Enter**. Hidden pages can still be opened this way.
* **Team to-do:** a shared task list. Click **I'll do it** to take one, and tick it when it's done.
* **Calendar:** shifts, events, leave, game restarts, partner renewals and to-dos on one month view.
* **Trends:** cases, appeals, bugs and tickets per week, and whether they're going up or down.
* **Player profile:** look up a player and scroll down to **Everything else** for their cases, appeals, tickets, bug reports, orders and practice score.
* **Saved searches:** on the Admin log and Moderation pages, set your filters, then click **☆ Save this search**.

**Saved reasons and replies** (**My account**, shared by the whole team, added by people with Staff accounts or Announcements permission): reasons pop up as suggestions when typing a reason. DM messages appear in a list above the DM box. Appeal or bug replies appear when accepting or denying.

**Owner only** (**My account** > **Owner tools**):
* **Team notice:** type a message and click **Post notice**. Everyone sees it once, until they press **Got it**.
* **Help guide:** tick **Let staff read the help guide** to show this guide (START-HERE) as a searchable **Help guide** page for staff. It's always there for you.
* **Download everything:** one zip of spreadsheets. It never includes settings.txt, passwords, logins, the cookie or API keys.

## Step 21: Profiles, sign-ins and more (v37)

Again, dashboard only. Nothing to switch on.

**For everyone:**
* **Profile picture:** **My account** > **My look** > **Profile picture**. Pick **My own picture** (choose one from your phone or computer; it's shrunk and cleaned of hidden photo details like location) or **My Roblox picture** (link your Roblox account first). Everyone with a dashboard account sees it.
* **Status:** the box at the bottom of the menu, next to your picture. Pick Available, Busy or Away and add a short message.
* **Team** (in the menu): everyone with an account, their picture and status, and 🟢 if they used the dashboard in the last 5 minutes.
* **My notes** (**My account**): a private notepad. It saves as you type. Only you can see it (not even the owner).
* **My activity** (**My account**): everything you've done on the dashboard.
* **Starred players:** on a player's page, press **☆ Star**. They show on your home page.
* **Player page tools:** copy their Roblox ID, username or profile link, and **🖨 Print report**.
* **Accessibility** (**My look**): high contrast, easy-to-read font, and less movement.
* **Keyboard shortcuts:** press **?** to see them all.
* **What's new:** after an update, a banner lists what changed until you press **Got it**.

**Owner only:**
* **Sign-ins** (bottom of the **Admin log** page):
  * **Signed in now** lists each account's devices, with a **Sign out** button.
  * **History** shows who signed in or out, when, the device, whether it was a new device, whether two-step was used, and failed attempts (wrong password, wrong code, switched off). You can filter it by account, type and date. It's kept for 90 days.
  * **IP addresses** (since v44): each sign-in, failed attempt and sign-out shows the IP address it came from. Only the owner sees them, and they're deleted with the rest of the history after 90 days.
* **My account** > **Owner tools**:
  * **Who has seen the team notice.**
  * **Login page message.**
  * **Useful links** on everyone's home page (up to 12, https:// only).
  * **The bot and the Mac Mini:** uptime, free disk space, data size, backups and memory.
* **Download everything** now also includes the sign-in log.

## Step 22: Search, comments, online times and the tour (v38)

Dashboard only, nothing to switch on.

* **Search everything:** press **Ctrl + K** (**⌘ + K** on Mac) or tap **⌕** at the top, then type at least 2 letters. It finds pages, players, cases, ban appeals, bug reports, tickets, to-dos and partners (and, for the owner, the Admin log). You only see what your permissions allow. Click a result to go to it.
* **Staff comments:** under each ban appeal, bug report and ticket there's **💬 Staff comments**. Talk it over with the team before deciding. Comments stay on the dashboard and are **never** sent to Discord or to the member. You can remove your own; the owner can remove any.
* **When is the team online:** **Team** page, at the bottom. It shows how many people usually use the dashboard at each hour of each day (UK time) over the last 8 weeks. Darker means busier, and you can pick one person. It's visible to the owner and accounts with Staff accounts, Shifts or Ranks permission. It only counts from this update onwards.
* **Welcome tour:** the first time someone logs in, a banner offers a 1-minute tour of the dashboard. Anyone can take it again from **My account** > **Take the tour again**.

## Step 23: Temporary passwords and welcome emails (v39)

Dashboard only, nothing to switch on.

**Add someone with a temporary password:**

1. Log in as the owner. Click **Staff accounts** on the left (on your phone: **More** > **Staff accounts**).
2. Under **Add an account**, type their **Username** and pick their permissions.
3. Leave **Password** empty. Click **Add account**.
4. A box opens with a ready-made message: their username, a temporary password (like `cafe-Hk7p-Qm3x`) and the dashboard link. You can change the wording.
5. Send it:
   * **Share…** (iPhone): pick Mail, Messages, WhatsApp or anything else.
   * **Email**: opens your email app with the message filled in. Type their email address and send.
   * **Copy**: copy it and paste it anywhere.
6. Click **Done**. The password is only shown this once.

**What they see:** when they log in with the temporary password, they must choose their own password straight away. They can't do anything else until they do. The temporary password stops working after **7 days**.

**On the Staff accounts list** you'll see "⏳ hasn't chosen a password yet" until they do, or "⌛ temporary password ran out".

**Someone forgot their password (or it ran out):** on their row, click **Send new login details**, then **OK**. Their old password stops working, they're logged out, and you get a new message to send.

Everything is in the **Admin log**, and failed logins with an expired temporary password show in **Sign-ins**.

> The link in the message comes from `DASHBOARD_URL` in settings.txt. Make sure it's your Tailscale address (the one that starts `https://` and ends `.ts.net`). If it isn't set, the box warns you. People need Tailscale on their device to open it.

**Require two-step login (authenticator app):**

* **New account:** on **Staff accounts** > **Add an account**, tick **Require two-step login**. The welcome message tells them to install an authenticator app first, such as **Microsoft Authenticator** or Google Authenticator.
* **Existing account:** on their row, click **Edit access**, then tick or untick **Require two-step login**.
* The first time they log in, after choosing their password, they can only use **My account** until they scan the code with their app. The list shows "🔐 must set up two-step login" until they've done it.
* This works without the Dashboard security add-on.
* If they lose their phone, click **Turn off (lost phone)** in **Edit access**. Because it's still required, they set it up again on their next login.

## Step 24: Pick which Discord server to announce in (v39)

If you've switched on more than one Discord server (for example your HR server) on the **Add-ons** page:

1. Open **Announcements**.
2. Under **Discord server**, pick the server, for example your HR server.
3. **Discord: post in** now lists that server's channels. Pick one.
4. Type the message and tap **Post in chosen channel**. The "Are you sure?" message names the server.

Anyone with the **Announcements** permission can do this. With only one server, the choice doesn't show.

## Step 25: Make Discord roles for your Roblox ranks (v40)

The bot can make a Discord role for every Roblox group rank, so your server matches the group.

**Before you start (once):** in Discord, go to **Server Settings** > **Roles**. Drag the bot's role to the **top** (or as high as it can go), and make sure it has **Manage Roles** turned on.

1. Log in to the dashboard as the owner (or an account with the Staff accounts permission).
2. Click **Add-ons**. Open **Roblox rank → Discord role sync**.
3. Under **"Create missing roles" button: which ranks**, pick one:
   * **Every rank except Guest and the owner rank (255)** (the default)
   * **Every rank except Guest**
   * **Every rank, Guest included**
4. Optional: tick **Show the new roles separately in the member list**.
5. Click **Save**.
6. Click **Create missing roles**, then **OK**.

What it does:
* It makes one role per rank, named the same as the rank, in the same order (highest rank at the top).
* It skips ranks that already have a role (one with the same name, or one you picked in **Rank → Discord role**).
* New roles have **no permissions**. Add permissions yourself in Discord if you want.
* It links each new role to its rank in the add-on settings.
* It's logged in the Admin log and your Discord log channel.
* Pressing it again only makes roles for new ranks.

Then switch the add-on **on** and click **Sync everyone now**. Members who've used **/verify** get the role for their rank, and it keeps matching automatically every 10 minutes.

To do this in your HR server, pick that server at the top of the dashboard first.

## Step 26: Roblox outage alerts (v41)

Nothing to set up. The health alerts (Add-ons > **Health alerts**) now tell apart two kinds of problem:

* **Your cookie or API key is broken** (deleted, expired or missing a permission): you're told straight away with **⚠️ … has stopped working** and how to fix it. Same as before.
* **Roblox itself is down** (Roblox errors like "Exception was thrown by handler", or the bot can't reach Roblox): the bot waits. If it fixes itself within 30 minutes, which it usually does, you get **no message**. If it lasts longer, you get one **⏳ Roblox is having problems** message, and **✅ Roblox is working again** when it's back. There's nothing for you to fix.

## Step 27: The big update (v42)

Everything here starts switched off or only shows on the dashboard. Nothing changes for members until you use it.

### System page (owner only): fewer trips to the Mac Mini

On the dashboard, click **System** (under Admin).

* **What's broken?** Click **Check now**. Every ❌ says how to fix it.
* **Restart the bot:** the button next to it. The page reconnects by itself.
* **Update the bot (from now on):**
  1. Download the new bot zip (on your phone or computer).
  2. **System** > **Update the bot** > tap the file box and pick the zip.
  3. Check the version it shows, then tap **Install and restart** and type your password.
  4. The page reconnects in about 20 seconds. Your settings.txt and data are never touched.
  5. Something wrong? Pick the older version under **Go back to an older version** > **Go back**.
* **Settings:** the same as settings.txt. Secret values are never shown: leave them empty to keep them, or type a new one. Type your password and click **Save settings**. If something is wrong, it isn't saved, and you're told why.
* **Error log:** problems from the bot's log, in plain English. Secrets are hidden.
* **Storage:** see what's using space, and trim the log, old backups and old ticket copies.

### Cafe page

Click **Cafe** (under Roblox).

* **Orders, busiest hour, ratings and top staff** need the new **CafeStats** game script (see the game files: ServerScriptService, nothing to fill in). After each order, customers get a small "How was your order?" pop-up with 1 to 5 stars.
* **Players over time** and **Busiest times:** go to **Add-ons** > **Player count history** > switch it **on** > **Save**.
* **Goals:** type a goal, pick what to count and the target, then **Add goal**.
* **Order mistakes:** type the staff member, pick what went wrong, then **Log it**.
* **Daily cafe report:** **Add-ons** > **Daily cafe report** > pick the channel and time > switch it **on** > **Save**.

### Game editors page

Click **Game editors** (under Roblox).

* **Quiz Centre questions** (needs the Quiz editor files, below): one question per line, like `What do you say first? | Welcome! | What? | Go away`. Pick the pass mark and how many questions each attempt has. Click **Save**. New Quiz Centre servers use it. **Go back to the game's own questions** undoes it.
* **Rank Shop:** one rank per line, like `4 = 200`. Click **Save**. The game picks it up within 2 minutes. Leave it empty and save to go back to the ranks in the script.
* **Menu:** one item per line, like `Latte | 5 | Drinks`. The practice till uses it (CafeExtras), and your own scripts can read it from ReplicatedStorage > CafeMenu.
* **Give or take points:** type the username and the points (put a minus in front to take them away, e.g. `-20`). They get it the next time they're in the game. Points never go below 0.
* **Points leaderboard:** click **Start a new season** to start counting points earned from today. Nobody loses their points.
* **Game script versions:** click **Check** (with at least one server open) to see which game scripts each game runs, and which are old.

**Quiz editor files (only for the Quiz Centre, only if you want to edit questions on the dashboard):**
1. Open the Quiz Centre in Studio. In the Explorer, open **ServerScriptService** > **QuizServer**.
2. Right-click **Config** > **Rename** > type `ConfigBuiltIn`.
3. Right-click **QuestionBank** > **Rename** > type `QuestionBankBuiltIn`.
4. Right-click **QuizServer** > **Insert from File…** > pick **QuizEditor.rbxmx** > **Open**. Three scripts appear inside QuizServer: QuizEditorLoader, Config and QuestionBank.
5. **File** > **Publish to Roblox**.

### Handbook & feedback page

Everyone can see it (under Staff tools).

* **Staff handbook:** admins open **Add or edit a page**, type a title and the text, then **Save page**. Lines starting with `-` become bullet points.
* **Feedback about a team member:** anyone can send praise, a tip or a concern. Only admins see it, and the person it's about never sees who sent it.
* **Demotion suggestions** (Promote/demote permission): pick 30 to 90 days > **Show**. Nothing happens unless you press **Demote one rank**.

### Moderation page

* **Needs a look:** repeat offenders and temporary bans ending in the next 3 days.
* **Ban templates:** add one (name, reason, ban length). On a player's page, tap the template to fill in the reason, message and length, then press the button you want.
* **Evidence:** on a player's page, under **Evidence**, pick a picture, add a note, then **Add picture**.
* **Discord word filter:** one word per line > **Save**. It uses Discord's own AutoMod (the bot needs the **Manage Server** permission). Empty the list and save to switch it off.
* **Mass action (owner):** pick the action, paste up to 50 usernames, give a reason, type your password, then **Do it**.
* **Moderation alerts:** **Add-ons** > **Moderation alerts** > switch it on to post ban-ending reminders and repeat offender alerts.

### Discord page: embed builder

Pick the channel, fill in the title and text (and colour, pictures, footer, extra boxes). The preview updates as you type. Click **Post it**.

### Staff accounts

* **View only:** tick **View only** when adding an account, or in **Edit access**. They can open every page but can't change anything.
* **Log in with your phone:** on a computer's login page, tap **Log in with my phone instead**. On your phone (already logged in), go to **My account** > **Log in another device**, type the 6 numbers, then **Log it in**. You can also scan the code with your phone's camera.

### Game files in this update

* **New: CafeStats.rbxmx** (cafe game, ServerScriptService): order numbers, ratings pop-up and the menu.
* **New: QuizEditor.rbxmx** (Quiz Centre, inside QuizServer: see above).
* **Updated:** GameModeration (reports script versions), PointsAndRanks (dashboard Rank Shop, taking points, seasons), CafeExtras (dashboard menu). AdminPanel, ModCall, BoosterPerks and GroupOnly only got a version tag, so updating them is optional.

## Step 28: Customise, Team space, Toolbox and Analytics (v43)

**Fixed:** on iPhone, a brand-new account that has to set up two-step login could not scroll down to the code box. It can now.

### Customise (everyone, only changes your own view)

Click **Customise** in the menu (near My account).

* **Ready-made looks:** tap one to try it.
* **Colours:** background, cards, side menu, text and faint text. **Normal** puts one back. **Background pattern:** dots, grid, glows or a night sky.
* **Shapes and spacing:** rounded corners, space between cards, shadows, borders, button shape, bigger buttons.
* **Text:** font, card title style, striped lists, and a home page greeting (`{hello}, {name}!`).
* **Layout:** page width, cards side by side, side menu width, side menu on the right, a hidden side menu that slides out, and which page opens when you log in.
* **✎ Arrange cards on every page:** on each card, ↑ ↓ move it, ⤒ moves it to the top, ▁ folds it, 👁 hides it. Tick **Show hidden cards** to get one back. Press **Done**.
* **Top bar:** hide parts of it, show a clock (12 or 24 hour), and choose where messages pop up.
* **Menu names and icons:** rename any page and give it your own emoji. Tap a group name in the menu (like ROBLOX) to fold it.
* **Share your layout:** **Copy my layout code** and send it. The other person pastes it and taps **Use this code**.
* **Your own CSS** (advanced).
* Changes show straight away. Press **Save** to keep them, **Undo changes** to go back, or **Reset everything**.

### Team space (everyone)

Click **Team space** (under Staff tools). Pick a section at the top, then a list.

* **Board:** Noticeboard (admins post, everyone sees, with read receipts), Countdowns, Staff polls, Ideas board (with votes), Awards.
* **Records:** Incident reports and Requests to admins (private: only you and admins see them), Shift handover, Meeting notes, Interview notes (admins only), Dashboard problems (for the owner).
* **Library:** Training resources, Glossary, Staff FAQ, Logos and pictures, Game update log, Planned maintenance.
* **Planner:** Post planner, Event plans, Staff availability (one entry each).
* **Money:** Robux ledger (admins only, with totals) and Prize payouts.

Fill in the form on the left, then press **Add**. Admins can change the status of reports and requests. Every list has **Download (CSV)**. The menu shows a red number for unread notices (and, for admins, things waiting), and the home page shows a short summary.

### Toolbox (everyone)

Click **Toolbox** (under Staff tools): Discord time stamps, Discord message preview with the 2,000-character limit, colour codes, random picker and team maker, coin and dice, time zones, QR code maker, points calculator, Robux calculator, Roblox username to ID, giveaway codes, days between dates, a stopwatch and a timer.

### Analytics (admins)

Click **Analytics** (under Admin): actions and logins per day, failed logins, most common actions, most active staff, most common reasons and when the dashboard is busiest.
For **group and Discord member growth**, go to **Add-ons** > **Player count history** and switch it **on**. It notes the member counts once a day.

## Step 29: Search, account lock and IP addresses (v44)

### Search (everyone)

Click **Search** at the top of the menu (or press **Ctrl+K**, or tap **⌕** at the top, on any page).

1. Type what you're looking for, for example `two-step`, `ban`, `colours`, a player's name or a case number.
2. Results show straight away, grouped: **Players**, **Pages**, **Settings, buttons and help**, then saved things (cases, appeals, bug reports, tickets, Team space, handbook, staff accounts, your notes).
3. Tap a result. For a setting or button, the dashboard opens that page and flashes it yellow so you can see it.
4. The chips under the box (**Pages & settings**, **Players**, **Cases & reports**, **Team & staff**, **My things**) narrow it down.

Everyone only sees what their account is allowed to see.

### Account lock (staff accounts)

* If someone types the wrong password **5 times in a row** for a staff account, that account is **locked**. Wrong two-step codes count too.
* While it's locked, even the right password won't work. The login page says: *"This account is locked after too many wrong passwords. Ask <owner name> (the owner) to unlock it."* (with your DASHBOARD_USERNAME)
* A right password before the 5th try starts the count again.
* **Your owner login (the one in settings.txt) is never locked.** It still has the 10-minute wait after 5 wrong passwords.

**To unlock an account (owner only):**

1. You get a notification (🔔 at the top: **Locked staff accounts**).
2. Click it, or go to **Staff accounts**. The locked account has **🔒 Locked**.
3. Press **🔓 Unlock**, then **OK**.
4. If they've forgotten their password, press **Send new login details** as well. (When you do this, it also unlocks the account.)

Admins can see that an account is locked, but only you can unlock it.

### IP addresses (owner only)

**Admin log** > **Sign-ins** (at the bottom) has an **IP address** column again, for every sign-in, failed attempt and sign-out. **Signed in now** shows it too. On Tailscale, these are the `100.x.x.x` addresses of each device. Like the rest of the sign-in history, they're deleted after 90 days.

## Step 30: Using the bot in two Discord servers (v45)

The bot can work in your main server **and** a second server (for example an HR server), with its slash commands in both.

### 1. Add your second server's ID

1. In Discord, right-click the second server's icon > **Copy Server ID**. (Turn on Developer Mode first if you don't see it: User Settings > Advanced > Developer Mode.)
2. On the dashboard, go to **System** > **Settings**.
3. Find **EXTRA_SERVER_IDS** (just under DISCORD_SERVER_ID). Paste the ID. For more than one server, separate them with commas.
4. Leave **Restart the bot after saving** ticked, type your password and press **Save settings**.

(Or open settings.txt on the bot computer and add the line `EXTRA_SERVER_IDS=` followed by the ID, under `DISCORD_SERVER_ID=`, then restart the bot.)

If the bot isn't in that server yet, the bot's window shows a link. Open it, pick nothing (it's already chosen) and press **Authorise**. The server switches on by itself as soon as the bot joins.

### 2. Choose who can use the bot there (do this once)

1. Press the **⇄ server button** at the top of the dashboard so it shows your second server. The top bar turns **purple** so you always know which server you're on.
2. Go to **Add-ons**. At the top is **Roles and channels for (your second server)**.
3. Tick the **Moderator**, **Ranking** and **Host** roles from that server, choose a **Log channel** and **Announcement channel** if you want, and press **Save roles and channels**.

Until you do this, only people with **Administrator** in that server can use the bot's staff commands there.

### 3. Switching between servers

* **On the dashboard:** tap the **⇄** button at the top. It swaps to the next server, and the choice is remembered. On a phone it shows a short name (**Main** / **HR**). The side menu also has a **Discord server** list.
* The server you pick is used by **Add-ons**, **Discord**, **Announcements**, **Activity** and **Applications**. Roblox pages (group, games, points, shifts) are the same for both servers.
* **In Discord:** just use the commands in whichever server you're in. Each server uses its own roles, channels and add-ons. Type **/servers** to see which servers the bot works in, which one you're in, and which roles can use it there.

Good to know:

* Discord bans, kicks, timeouts and channel locks only happen in the server you use the command in.
* The Roblox group, games, points, shifts and training are shared by both servers.
* A server listed in EXTRA_SERVER_IDS is always on (its switch on Add-ons > Discord servers is greyed out). To turn it off, take it out of that line.

## Step 31: The Bot log, and copying every log to your HR server (v46)

### The Bot log page

Click **Bot log** in the menu (under **Admin**). Anyone with the **See lists** permission can open it.

It shows everything the bot logs, from **every** Discord server and the dashboard, newest first:
* Bans, kicks, warnings, timeouts and strikes (Discord, the Roblox group and the game)
* Promotions, demotions and rank changes
* Shifts and training: hosted, claimed, unclaimed and concluded
* Game actions, raid lockdowns, staff-only mode, points boosts, the panic button, temporary ranks, giveaways and more

Each entry says **what** happened, **who** it was about, **who did it**, the **reason**, which **server** it happened in and the **case number** (if cases are on).

* **Filters:** Server, Kind, Search (a name, reason or case number), Done by, From and To. Press **Clear filters** to see everything again.
* New entries appear by themselves while the page is open (every 20 seconds).
* **Download (CSV)** gives a spreadsheet of what's shown.
* Kept for 180 days.

Anything the bot does that changes something is now logged. Commands that didn't post a log entry before (for example /raid, /gamelock, /doublepoints, /panic, /temp, /channelhours and /giveaway) now always do. Look-only commands (like /ranks or /userinfo) aren't logged.

### Copy every log into the HR server's log channel

1. Do Step 30 first (the HR server in EXTRA_SERVER_IDS).
2. Tap the **⇄** button at the top so it shows **HR**.
3. Go to **Add-ons**. In **Roles and channels for (your HR server)**:
   * Pick the HR **Log channel**.
   * Tick **Copy every log from all your servers into this log channel**.
4. Press **Save roles and channels**.

From then on, every log entry from your main server also goes into the HR log channel, with a **Server** line saying where it came from. Things done in the HR server go into the HR log channel as before. Your main server's log channel works the same as always.

## Step 32: Publish a game update from the dashboard (v47)

You can publish a new version of a game from the dashboard (and the Android app), without opening Studio again to publish. Owner only.

### One time: let the API key publish

1. Go to **create.roblox.com** > **Open Cloud** > **API Keys** and click your bot's key > **Edit**.
2. Under **Access Permissions**, add **universe** (also called **Universes**). Pick each game you want to publish to and tick **publish**.
3. Add **universe-places** too, pick the same games and tick **write**. This lets you save a version without publishing it.
4. Press **Save**. The key itself doesn't change, so you don't need to touch settings.txt.

### Each time you update a game

1. In Roblox Studio, open the game and make your changes.
2. Click **File** > **Save to File** and save the **.rbxl** file (somewhere you can find it, or iCloud/Google Drive to use your phone).
3. On the dashboard, go to **System** > **Publish a game update**.
4. Pick the **Game**. The **Place ID** fills in by itself for the game's start place.
5. Under **Place file**, pick the .rbxl file.
6. Leave **Publish it for players** ticked (untick it to only save a version that players don't see yet).
7. Press **Publish**, then **OK**, and type your password.
8. When it says **Published**, press **Restart this game's servers now** so players already in the game rejoin into the new version. (New servers get it straight away.)

Good to know:
* It replaces the **whole place** with the file, so always upload the file you just saved from your newest Studio copy.
* The most Roblox accepts this way is 100 MB. Bigger games: publish from Studio.
* Each publish is in the **Admin log** and the **Bot log**.
* If it says the API key **isn't allowed to publish this game**, do the one-time steps above for that game.

## Step 33: Staff tick-boxes in Discord, short menus and the welcome setup (v48)

Everything here starts **off**, so nothing changes until you switch it on. No commands were removed.

### Make Discord commands follow each account's tick-boxes

1. On the dashboard, go to **Staff accounts**.
2. At the top, in the owner box, switch on **Discord commands follow these tick-boxes**.
3. Find a staff member and press **Edit access**.
4. In **Discord user ID**, paste their Discord ID (in Discord: Settings > Advanced > Developer Mode on, then right-click their name > **Copy User ID**). Press **Link**.
   * If their staff account is already linked to their Roblox account and they've used **/verify**, you can skip this: the bot finds them that way.
5. Tick the permissions they should have and press **Save**. For Discord bans, kicks, timeouts and warnings, tick **Discord bans, kicks, timeouts and warnings**.

Good to know:
* Linked staff can now use a command only if its tick-box is ticked, even if they have the role.
* Anyone **not** linked works exactly as before (their Discord roles decide).
* Commands without a tick-box (like /servers) still use roles.
* Accounts made before v48 don't have the new **Discord bans, kicks, timeouts and warnings** tick-box. Tick it for anyone who should keep using /ban, /kick, /timeout and /warn.
* Discord still hides /ban, /kick and the other Discord commands from people without the matching Discord permission.

### Give someone a short menu

1. **Staff accounts** > **Edit access** on their row.
2. Open **Short menu**, tick the pages they use most, and press **Save short menu**.
3. To undo it, press **Full menu again**.

They can still tap **Show all pages** at the bottom of their menu.

### The welcome setup

* Every new staff account sees it once, the first time they log in.
* To show it to everyone again (for example after this update), go to **Staff accounts** and press **Show the welcome setup to everyone once**.

### Two-step login for powerful accounts

1. Go to **Add-ons** > **Dashboard security**.
2. In **Who must use two-step login**, pick **Admins and anyone who can change ranks, ban, restart game servers, do bulk actions or manage in-game moderators**.
3. Press **Save**. Turn on two-step login on your own account (**My account**) first.

### Backups to iCloud or Google Drive

1. Go to **Add-ons** > **Daily backups**.
2. Switch on **Also copy each backup to iCloud Drive** or **Also copy each backup to Google Drive** (or both).
   * Google Drive needs **Google Drive for desktop** installed and signed in on the Mac Mini (google.com/drive/download).
3. Press **Save**.

### In-game panel actions in the Bot log

The in-game admin panel posts to Discord with a webhook. To have those posts in the **Bot log** (and copied to the HR log channel):
1. In the AdminPanel script in Studio, make sure **LOG_WEBHOOK_URL** is a webhook for your **log channel** (the one in LOG_CHANNEL_ID).
2. In the Discord Developer Portal > your bot > **Bot**, switch on **Message Content Intent** and press **Save Changes**.
3. On the dashboard, go to **Add-ons** > **In-game panel actions in the Bot log**, switch it on and press **Save**.
4. Restart the bot (**System** > **Restart the bot**).

## Step 34: Run the bot on a NAS with Docker (optional, v48.2)

The bot can run on a Synology NAS instead of the Mac Mini, with the same private Tailscale HTTPS address.
Follow **docker/DOCKER-NAS.md** in the bot folder. Never run it on both at once.

## Step 35: v49 changes (all optional, everything starts off)

### Rank changes and join requests with the API key (no more surprise cookie problems)

The bot can now change ranks and accept or decline join requests with your **ROBLOX_API_KEY** instead of the
cookie. The key doesn't expire. Until you do this, everything keeps using the cookie exactly as before.

1. Go to **create.roblox.com/dashboard/credentials** and click **API Keys**.
2. Find the key that's in your settings.txt and click **...** > **Edit API Key** (or click its name).
3. Under **Access Permissions**, open **Select API System**, pick **groups**, and click **Add API System**.
4. Pick your group, and tick **Read** and **Write** (group:read and group:write).
5. Click **Save Changes** at the bottom. You don't need a new key or a restart.
6. On the dashboard, the **Overview** page shows **Rank changes and join requests: API key** within a few minutes.

Good to know:
* In Roblox's group audit log, rank changes made with the key show as made by **the key's owner** (you), not the bot account.
* If the key can't do something, the bot uses the cookie instead, so nothing breaks. Kicking someone out of the group
  and group bans still always use the cookie (Roblox has no key option for those yet).
* **Health alerts** (Add-ons) now also DM the owner (new **DM the owner too** switch, on), send the owner a phone
  notification, and copy the alert into the Bot log and the HR log channel.

### /channel instead of /lock, /unlock, /slowmode and /purge

They're now `/channel lock`, `/channel unlock`, `/channel slowmode` and `/channel purge`. They work exactly as before.
This leaves room for new commands (Discord allows 100). Discord updates the list when the bot restarts.

### Let the tick-boxes fully decide /ban, /kick, /timeout, /warn and /channel

1. Go to **Staff accounts** and switch on **Discord commands follow these tick-boxes** (Step 33).
2. Switch on **Show Discord moderation commands to everyone, so the tick-boxes fully decide**.

Everyone in the server then sees those commands in the list. The bot checks who can use them: linked staff need the
tick-box, and everyone else needs the Discord permission, as before. Switch it off to go back to Discord hiding them.

### settings.txt is now private

When the bot starts it makes settings.txt (and its saved copies) and the data folder readable by its own account only.
The **Overview** page shows **settings.txt: only the bot can read it**. If it says other accounts can read it:
* **Mac:** in Finder, right-click settings.txt > **Get Info** > **Sharing & Permissions**: set **everyone** to **No Access**.
* **Synology:** Control Panel > **Shared Folder** > **docker** > **Edit** > **Permissions**: only your own account
  (and administrators) should have **Read/Write**. Set everyone else to **No access** and click **Save**.

### Backups: check one, and a monthly check

* **System** > backups list: press **Check** next to any backup to check every file in it can be read (nothing is changed).
* **Add-ons** > **Daily backups** > switch on **Check the newest backup once a month**. The result is posted in the log
  channel and DMed to you.

### Game health check

**Add-ons** > **Game health check** > switch it on > **Save**. Every 3 hours the bot checks each game: Roblox can find it,
the API key can still read its data stores and bans, and (when people are playing) its servers are reporting in. It posts
in the log channel and DMs you only when something stops (or starts) working. Press **Check now** to try it.

### Pictures in message previews

The message preview on the dashboard now shows pictures from Discord and Imgur links (before, only Roblox pictures showed).

## Step 36: v50 changes

### Two copies of the bot

If a red bar says **Two copies of the bot are running**, one copy was started by hand (a Terminal window) while
automatic start runs another, or the Mac and the NAS both use one folder.
1. Close any Terminal window running the bot (click it, press **Control + C**, close it).
2. Double-click **Show bot messages.command**: the warning goes away within a minute.

If the Overview says **iCloud syncs** the bot folder, move it out of the Desktop:
1. Double-click **Stop automatic start.command**.
2. In Finder, move the bot folder into your home folder (**Go** > **Home**).
3. In the moved folder, double-click **Start bot automatically.command**.

### Player timeline

**Players** > look someone up > open **Full timeline** (under History).

### Staff scorecards

**Staff activity** > **Staff scorecards (last 30 days)**: sessions hosted, moderation actions, dashboard actions and last
active, with **💤 Gone quiet** for anyone with nothing for 14 days and no approved leave.

### Book staff-only mode

**Cafe game** > **Staff-only mode** > **Book it for later**: pick **Staff only** or **Open to everyone**, the time and how
often, then **Book it**. Needs the Staff-only mode add-on.

The time is UK time, even on a phone set to another time zone. Daily and weekly bookings stay at that time when the
clocks change (the same goes for **Scheduled restarts**).

### Approval for Discord commands

**Add-ons** > **Two-person approval** > switch on **Discord commands need approval too** > **Save**. Then /groupban,
/grouptempban, /gameban, /groupkick and /setrank (to the rank you set or higher) wait on the **Approvals** page for a
second person with the same permission. The person who asked can't approve their own request.
The person who asked gets a Discord DM when it's approved or turned down.

### Undo from the Bot log

**Bot log** > **↶ Undo** next to a rank change, ban or strike (up to 7 days, needs the matching permission). It works for
Discord commands too, and the undo is logged.

Undo won't run if the player's rank has changed again since, so it can't wipe out a newer change. If Roblox was down,
press it again later.

### A damaged data file

If a file in the **data** folder gets damaged (for example the Mac lost power while saving), the bot starts that part
fresh and keeps the damaged file in **data/damaged**. To get the old data back: log in as the owner > **Admin log** >
**💾 Restore a backup** > **Restore** next to the newest day.

### Weekly report

The **Weekly report** add-on now ends with **Needs a look** (or **Nothing needs fixing**).

## Step 37: v51 changes

### Ban messages

When someone is banned from the group or the game on the dashboard, the bot tells them in a Discord DM: what they're
banned from, how long for, and your message to them. It never mentions the dashboard. It's on from the start.

* It only reaches people who linked their Roblox account with **/verify**, are in your server and have their DMs open.
  The result on the dashboard says whether they were told.
* A **group ban's** message includes your reason (the same as /groupban). A **game ban's** reason stays staff-only: they
  see **Message the player sees** instead.
* If **Ban sync** is on, the bot sends the message first, then bans them from Discord.
* **Add-ons** > **Ban messages**: switch it off, leave out the reason, show which staff member banned them, or add a
  line at the end (for example how to appeal). Press **Save**.

### Bulk bans

1. Go to **Group & ranks** > **Bulk bans** (under **Bulk actions**).
2. Type or paste up to 50 usernames, one per line.
3. Pick what to do: ban or unban from the group, the game or both. For a ban, pick **How long**.
4. Fill in the **Reason**, and **Message they see** if you want one.
5. Press **Ban everyone listed**, check the names, then press **OK**. Each player's result shows as it goes, and
   **Stop** stops it after the next player or two. Anyone it didn't work for stays in the box.

Someone banned from both gets one message. Each ban is logged as normal and can be undone from the **Bot log**. With
**Two-person approval** on, the whole list waits as one request.

Only the owner can use it at first. To let staff use it: **Add-ons** > switch on **Bulk bans for staff**. They also need
the **Bulk actions** tick-box and the matching ban tick-box (**Staff accounts** > **Edit access**).

## Step 38: v52 changes (bug fixes)

Nothing to set up. Every file was checked, and these were fixed:

* **Game check** no longer posts that a game is broken (and then that it's fixed) when Roblox itself is down or busy.
  **Check now** says Roblox isn't answering instead.
* **Temp bans**: if one can't be lifted, the others still are. It keeps trying the stuck one.
* **Daily backups** now include ban evidence pictures, saved ticket chats and profile pictures. Backups made before v52
  don't have them.
* **Two copies running**: the bot no longer warns about a copy that has already stopped or crashed, and two copies
  can't start at the same moment.
* **Start bot automatically.command** waits for the old copy to stop, and tries again, instead of showing
  "Bootstrap failed: 5: Input/output error". The bot updates this file itself the first time v52 starts, and keeps the
  old one in backups/old-start-files.
* **Updates**: if Roblox, Discord or your internet is down just after an update, the bot no longer blames the new
  version and puts the old one back. It keeps trying until they answer.
* If the bot can't reach Discord, it says so. It used to say the bot token was wrong.
* **Two-person approval**: a request that was being carried out when the bot stopped goes back on the list.
* The **Admin log**, logins and **Bot log** can't be left half-saved by a crash or a power cut.
* Very long names or reasons no longer stop an entry from being posted in the log channel.

## Step 39: v52.1 changes (more bug fixes)

Nothing to set up. A second check of every command, page and add-on found these. Most only showed when Roblox or Discord
didn't answer for a moment:

* **Rank Shop**: if Roblox dropped out just after a promotion, the player kept the rank and got their points back too.
* **/temp rank and /temp role**: if Roblox or Discord was down at the minute it ended, the person kept it for good. The
  bot now keeps trying.
* **Bulk bans**: a temporary ban no longer shortens a longer or permanent ban. That player is left as they were, and the
  result says so.
* **Giveaways** no longer end with "Nobody entered" because Discord didn't answer.
* **Leave** and **Birthdays**: the role is always taken away afterwards.
* **Raid protection** posts one alert, not several.
* **Tickets**: if a ticket's channel was deleted by hand, that person can open another ticket.
* **Ban appeals**: a group appeal can be accepted when the person is already unbanned.
* **Booked shifts**: if nothing could be announced, the bot tries again for 10 minutes. If only part of it went out, the
  log says so.
* **API key**: one person who hadn't asked to join, or Roblox being busy, no longer stops the key being used for an hour.
* **Weekly report**: unbans and undone bans aren't counted as bans.
* **System** > updating the bot: warns you if the file is older than the version you have.

## Step 40: v52.2 changes (more bug fixes)

Nothing to set up. A third check broke every Roblox and Discord call on purpose, one at a time, and looked at what went wrong:

* **Nothing gets lost any more**: if Discord is down when the bot posts something, it keeps it and sends it when Discord is
  back. That covers log entries, reports, reminders, birthdays, giveaway winners and alerts. Cafe points that can't be given
  are kept for up to 3 days too.
* **Staff-only mode**: a booked "open to everyone" that failed used to leave the game shut to customers. It now tries again
  for 15 minutes, and the log says so if it still didn't work. If only some of your games got it, you're told.
* **Raid protection**: the server's verification level is always put back afterwards.
* **Booked restarts** and **scheduled announcements** try again if Roblox or Discord doesn't answer.
* **New season**: the winners are saved before the leaderboard is cleared. If Roblox isn't answering, nothing changes.
* **Quiz Centre**: the waiting list can't be wiped by Roblox not answering.
* **Double points** can run past midnight, e.g. `fri 22:00-02:00 x2`. If a game doesn't get the message, it's told again.
* **Mass action** (Moderate) no longer shortens a longer or permanent game ban, like Bulk bans.
* **Repeat offenders** no longer counts strikes or bans that were undone, ended or expired.
* **Staff of the month** and **Inactive staff** count a full month and 14 days of orders. They only counted 7 days before.
* **Inactive staff**, **Staff needed** and the **Live cafe board** wait if Roblox can't say who's there, instead of guessing.
* **Boards** (shifts, live cafe, ban appeals, advent) aren't posted twice after a Discord problem.
* **Word filter**: never makes a second rule, and never says it's off when it's still on.
* **Tickets**: if Discord doesn't answer, the ticket stays open instead of leaving its channel behind.
* **/verify**: Roblox accounts that are too new can't link just because Roblox couldn't be checked.
* **Staff anniversaries**: people who joined on the 29th, 30th or 31st get theirs in shorter months.
* **Applications**: an accepted person gets their role once Discord is back. For leave and applications you're told if the DM
  didn't reach them.
* **Weekly report** and the **staff quota report** wait for Roblox if it isn't answering.
* **Staff invite DM**: now says "staff panel".

## Step 41: v52.3 changes (who a message is from)

Messages sent with `/dm`, or from **Players** > **Discord message**, no longer say "Message from the staff team":

* **Staff:** the message says **Message from** and their Roblox username, once they've linked it with `/verify`. Until then it
  shows their Discord username (or their staff account name, if sent from the Players page).
* **You (the owner):** no title at all. The person just gets your message. This works for the owner login on the Players page,
  and in Discord for the account that owns the server, or that owns the bot in the Discord Developer Portal.
* **If your own messages still show your name in Discord:** log in with the owner account, link your Roblox account in
  **My account**, then use `/verify` in Discord with the same Roblox account.
* Staff can still type their own title on the Players page. If it doesn't have their name in it, their name is shown in small
  text under the message.
* The staff log always shows who sent every message, including yours.

## Admin log (owner only)

See everything every dashboard account has done:

1. Log in to the dashboard with the owner account (the username and password in settings.txt).
2. Click **Admin log** on the left, under **Admin**.
3. **Every account at a glance** shows when each account was last active, how much it did this week, and how many things failed (wrong passwords, blocked actions). Click a name to see just that account.
4. Use **Account**, **Type**, **What was done**, **From date** / **To date**, **From time** / **To time** (UK time, e.g. 18:00 to 21:00), **Search** and **Only things that failed** to narrow it down.
5. Click **Download as a spreadsheet** to save what's shown as a file you can open in Numbers or Excel.

Nobody else can open this page, not even accounts with the Staff accounts permission. Entries are kept for 180 days.

## Using the dashboard on your phone

- The buttons at the bottom of the screen go straight to **Home**, **Players**, **Shifts** and **Moderate**. **More** opens the full menu.
- On **Add-ons**, each add-on is folded up. Tap its name to open it. Use **All / On / Off** or **Find an add-on** to get to one quickly.
- Tables show as one card per row.
- On **Stats**, tap a bar to see its number.
- Tip: in Safari, tap **Share** > **Add to Home Screen**, so the dashboard opens like an app.

## Commands

### Roblox group

| Command | What it does | Who can use it |
|---|---|---|
| `/promote user [reason]` | Up one rank | Ranking roles |
| `/demote user [reason]` | Down one rank | Ranking roles |
| `/setrank user rank [reason]` | Set an exact rank (pick from the list) | Ranking roles |
| `/whois user` | Rank, user ID, account age, ban status, strike count | Ranking roles |
| `/ranks` | List all ranks | Ranking roles |
| `/botstatus` | Check the Roblox login still works | Ranking roles |
| `/groupkick user [reason]` | Kick from the group (asks you to confirm) | Group mod roles |
| `/groupban user [reason] [notify]` | Ban from the group (asks you to confirm) | Group mod roles |
| `/grouptempban user duration [reason] [notify]` | Ban for 1 hour up to 30 days, then unban automatically | Group mod roles |
| `/groupunban user [reason]` | Lift a group ban (permanent or temporary) | Group mod roles |
| `/groupbans` | Show the latest 25 group bans | Group mod roles |
| `/strike user reason [notify]` | Give a strike (a saved warning against their Roblox account) | Ranking roles |
| `/strikes user` | Show a user's strikes | Ranking roles |
| `/clearstrikes user [reason]` | Delete all of a user's strikes | Group mod roles |
| `/history user` | Everything the bot has done to a user, newest first | Ranking roles |
| `/joinrequests` | Show who is waiting to join the group | Ranking roles |
| `/acceptjoin user` | Accept a join request | Ranking roles |
| `/declinejoin user [reason]` | Decline a join request | Ranking roles |
| `/groupshout message` | Post the group shout (asks you to confirm) | Group mod roles |
| `/groupinfo` | Member count, owner, current shout, the bot's rank | Ranking roles |
| `/rankmembers rank` | List who holds a rank | Ranking roles |
| `/note user note` | Private staff note on a Roblox user (shows in `/history`) | Ranking roles |
| `/removenote user note` | Remove a staff note: type the username, then pick the note from the list | Same as /note |
| `/modstats [period] [moderator]` | How many actions each mod has done through the bot | Group mod roles |
| `/grouplog [staff] [action]` | Roblox's own audit log: who did what in the group | Group mod roles |

For `user`, type the Roblox username. A user ID works too.

### Roblox game

These need Step 6.

| Command | What it does | Who can use it |
|---|---|---|
| `/gameban user duration [reason] [message] [ban_alts] [notify]` | Ban from the game, permanently or for 1 hour up to 90 days. Kicks them if they are playing. | Group mod roles |
| `/gameunban user [reason]` | Lift a game ban | Group mod roles |
| `/gamebans` | Show who is banned from the game right now | Group mod roles |
| `/gamekick user [reason]` | Kick from the game right now (they can rejoin) | Group mod roles |
| `/gamewarn user message` | Pop a warning up on the player's screen | Group mod roles |
| `/gameannounce message` | Show an announcement to every player in every server | Group mod roles |
| `/gameshutdown [message] [custom_message] [countdown] [reason]` | Restart every server: players see a message with a countdown, then rejoin fresh servers | Discord Administrators only |
| `/host type [starts_in] [note] [host]` | Host a shift or training session: announces it in the main game and in ANNOUNCEMENT_CHANNEL_ID (pinging SHIFT_PING_ROLE_ID / TRAINING_PING_ROLE_ID if set) | HOST_ROLE_IDS, or ranking and mod roles if that's empty |
| `/sessions [type]` | What's running now (and for how long), booked shift and training slots, and who has claimed host, co-host and helper | HOST_ROLE_IDS, or ranking and mod roles if that's empty |
| `/ingame [player]` | Who is in your games right now, server by server, by username. Add a player to find where they are. Needs the latest GameModeration in each game | Same as /host |
| `/claim session [spot]` | Claim a booked slot as Host (default), Co-host or Helper. Pick the slot from the list. Needs `/verify` first | Same as /host |
| `/unclaim session` | Give up a spot you claimed | Same as /host |
| `/concludeshift [note] [host]` | Conclude the shift: tells the game and the announcements channel it has finished, and how long it lasted | Same as /host |
| `/concludetraining [note] [host]` | Conclude the training session the same way | Same as /host |
| `/addmoderator user` | Make them a moderator in all your group games (in-game admin panel) | Discord Administrators only |
| `/removemoderator user` | Remove them as moderator from all your group games | Discord Administrators only |
| `/moderators [resync]` | List in-game moderators; resync copies the list to every game again | Group mod roles |
| `/points user` | A player's cafe points, and any rank claim in progress | Ranking roles |
| `/quizblacklist user [reason]` | Quiz Centre: stop them taking the Trainee quiz (kicks them within seconds if they're in the Quiz Centre now) | Group mod roles |
| `/quizunblacklist user` | Quiz Centre: let them take the quiz again | Group mod roles |
| `/quizblacklisted [resync]` | Quiz Centre: list everyone blacklisted from the quiz | Group mod roles |
| `/quizpending [clear]` | Quiz Centre: people who passed but whose automatic promotion failed (rank them with /setrank) | Ranking roles |
| `/gamestatus` | Players online now, visits, favourites | Ranking roles (needs only `ROBLOX_UNIVERSE_ID`) |

`/whois` also shows whether the player is banned from the game, and their Discord account if they used `/verify`.

### Add-ons (only show when switched on, Step 10)

| Command | What it does | Who can use it |
|---|---|---|
| `/update` | Update your Discord roles (and nickname) to match your Roblox rank | Everyone (needs `/verify` first) |
| `/activity [user]` | This week's quota report, or one staff member's last 7 days | Same as /host |
| `/loa request from until reason` | Ask for leave, e.g. from `24/12` until `2/1` | Same as /host |
| `/loa end` / `/loa status` | End your leave early, or see your leave | Same as /host |
| `/apply` | Apply to join the staff team | Everyone |
| `/ticket type` | Open a support, ban appeal or report ticket | Everyone |
| `/staff mynext` / `/staff stats` / `/staff onboarding` | Next-rank checklist, your numbers, your first steps | Same as /host |
| `/staff languages`, `timezone`, `availability`, `oncall`, `whospeaks` | Staff directory | Same as /host |
| `/kudos give who for` / `/kudos board` | Thank someone / this week's kudos | Same as /host |
| `/suggest idea [anonymous]` | Suggestion box | Same as /host |
| `/shift handover`, `notes`, `calendar`, `swap` | Handover notes, calendar link, offer your spot | Same as /host |
| `/rule [find]` | Look up a cafe rule | Same as /host |
| `/reply name [to]` | Post a saved reply (tickets) | Same as /host |
| `/poll`, `/event`, `/notice` | Polls, events with RSVP, notices with read receipts | Ranking or mod roles |
| `/giveaway start`, `end`, `reroll` | Giveaways | Ranking or mod roles |
| `/invites [who]` | Invite counts and top inviters | Everyone |
| `/birthday set`, `remove`, `upcoming` | Birthdays | Everyone |
| `/review stars comment` | Review the cafe | Everyone |
| `/raid lock`, `unlock`, `status` | Raid lockdown | Group mod roles |
| `/translate text to` | Translate your reply (only you see it) | Same as /host |
| Message menu > **Apps** > **Translate to English** | Translate any message (only you see it) | Same as /host |
| `/panic on`, `off`, `status` | Panic button | Owner only |
| `/temp rank`, `role`, `list`, `end` | Temporary ranks and roles | Ranking roles |
| `/rolepanel roles` | Post role buttons | Group mod roles |
| `/sticky set`, `remove` | Sticky message | Group mod roles |
| `/level me`, `top` | Chat levels | Everyone |
| `/remindme in about` | DM reminder | Everyone |
| `/channelhours set`, `remove`, `list` | Channel opening hours | Group mod roles |
| `/doublepoints start`, `stop`, `status` | Points boost | Ranking roles |
| `/mydata` | See and delete your optional data | Everyone |
| `/appeal` | Appeal a game, group or Discord ban | Everyone |
| `/bug` | Report a bug in the game (with an optional screenshot) | Everyone |
| `/case` | Look up a moderation case by number, or someone's cases | Ranking and mod roles |
| `/gamelock on` / `off` | Staff-only mode: only staff can join the game | Group mod roles |

### Discord moderation

| Command | What it does | Discord permission needed |
|---|---|---|
| `/kick member [reason]` | Kick from the Discord server | Kick Members |
| `/ban user [reason] [delete_messages]` | Ban from the Discord server. They get a DM first saying who banned them and why. | Ban Members |
| `/unban user_id [reason]` | Lift a Discord ban | Ban Members |
| `/timeout member duration [reason]` | Mute for 1 minute up to 1 week | Timeout Members |
| `/untimeout member [reason]` | End a timeout early | Timeout Members |
| `/warn member reason` | Save a warning. They get a DM saying who warned them and the warning. | Timeout Members |
| `/warnings member` | Show saved warnings | Timeout Members |
| `/clearwarnings member` | Delete saved warnings | Timeout Members |
| `/channel purge amount [user]` | Bulk-delete up to 100 recent messages (was `/purge`) | Manage Messages |
| `/channel slowmode seconds` | Set slowmode in the channel, 0 = off (was `/slowmode`) | Manage Channels |
| `/channel lock [reason]` | Stop @everyone posting in the channel (was `/lock`) | Manage Channels |
| `/channel unlock` | Undo `/channel lock` (was `/unlock`) | Manage Channels |
| `/userinfo member` | Join date, warnings, timeout, linked Roblox account | Timeout Members |
| `/verify username` | Anyone: link their Discord to their Roblox account (via a code in their profile) | Everyone |
| `/unverify [member]` | Unlink yourself, or (mods) unlink someone else | Everyone / mod roles |
| `/dm member message` | Send a member a direct message through the bot. It says who sent it, except for the owner | Your mod roles in `settings.txt` |
| `/announce message [channel] [title] [ping]` | Post an announcement in the announcements channel, or any channel you pick | Your mod roles in `settings.txt` |

In `/dm` and `/announce`, type `\n` where you want a new line.

To change who sees a Discord moderation command: **Server Settings**, then **Integrations**, click the bot, click the command.

---

## If something goes wrong

| What you see | What to do |
|---|---|
| `STOPPED: settings.txt needs fixing` | It lists exactly which lines. Fix them, save, run `npm start` again. |
| `The Roblox login has expired or is invalid` | Repeat Step 3C, save, restart. |
| `The Roblox cookie belongs to "..."` | You copied the cookie while logged in as the wrong account. Repeat 3C as the bot account. |
| `Roblox needs 2-Step Verification` | Do Step 3A. |
| `Roblox refused: the bot account isn't allowed to manage this member` | The member's rank is not below the bot's, or a permission from Step 3B is missing. |
| `Discord rejected the bot token` | Repeat Step 2A from number 6 and paste the new token. |
| Commands don't appear in Discord | Check Terminal says `65 slash commands are ready` (or more, with add-ons on). If it shows the invite link instead, open it. |
| `I can't kick them. My bot role must be above...` | Step 5, number 9. |
| `The game commands aren't set up yet` | Do Step 6, or paste the two lines into `settings.txt` and restart. |
| `Roblox rejected the API key` | Make a new key (Step 6B) and paste it after `ROBLOX_API_KEY=`. |
| `The API key isn't allowed to do this` | The key is missing a permission, or it was made under the wrong creator. If the game is group-owned, the key must be made with the group selected (Step 6A, number 2). |
| `/addmoderator` shows ❌ for a game | The API key is missing the **universe-datastores.objects** permission for that game (Step 6B), or the Universe ID is wrong. Fix it, then run `/moderators resync:True`. |
| A moderator has no ADMIN button | The game is missing the AdminPanel script, or wasn't published after adding it (Step 7B). |
| `Dashboard: couldn't start on port 3000` | Put another number after `DASHBOARD_PORT=` and restart. |
| `Roblox accepted the request but the ban did not change` | The key's user-restrictions permission needs **write** ticked (Step 6B). |
| `/gamekick`, `/gamewarn` or `/gameannounce` does nothing | The player must be in the real game, and the published game must contain the GameModeration script (Step 6C). |
| `The bot is already running (process ...)` | It's already started automatically (Step 11). Close this window. To restart it, double-click **Start bot automatically.command** again. |
| `This feature is turned off` in Discord | Switch the add-on on in the dashboard (Step 10). |
| Role sync says `the bot's role must be above ...` | Server Settings > Roles: drag the bot's role above the roles it gives. |
| Tickets say the bot needs **Manage Channels** | Server Settings > Roles > the bot's role > Permissions: switch on **Manage Channels**. |
| `settings.txt was saved as Rich Text` | In TextEdit click **Format**, then **Make Plain Text**, then save. |

---

## Good to know

- **Direct messages** only reach people who are in your Discord server and have DMs switched on. If one can't be delivered, the bot tells the moderator and carries on.
- **Linked accounts:** once a member has used `/verify`, `/strike`, `/groupban`, `/grouptempban` and `/gameban` DM them automatically, no `notify` needed. Links are saved in `data/links.json`.
- **The `notify` option:** `/strike`, `/groupban`, `/grouptempban` and `/gameban` take a Roblox username, so the bot can't know that person's Discord account. Pick their Discord account in **notify** and they get a DM saying who did it and why. Leave it empty for no DM.
- **Reasons** are saved by the bot (in your Discord log channel and in `/history`). Roblox has nowhere to store them.
- **Temporary bans** are lifted by the bot, so it has to be running. It checks once a minute. If the bot was off when a ban ran out, the ban is lifted as soon as you start it again.
- **Strikes and history** only cover what was done through this bot, from the day you set it up. `/grouplog` shows Roblox's own record, which also covers things done on the website.
- **Promote and demote** move one step along your ranks by rank number. Guest and Owner are skipped.
- **Multiple roles:** Roblox now lets communities give one member several roles. This bot works with the classic one-rank-per-member setup. If you start stacking roles on members, test `/promote` on your alt again.
- **No Roblox library is used.** The bot talks to Roblox's website API directly, so there is nothing extra to update. (noblox.js was retired in March 2026.)
- **Why a cookie:** Roblox has no API-key way to kick or ban from a group yet, so those need the bot account's login. Roblox says cookie-based endpoints can change without notice. If one breaks, the bot shows Roblox's error message.
- **Game bans are Roblox's own bans.** They also show in the Creator Hub, and Roblox enforces them even when the bot is off. They are separate from the group bans, and from any ban list an in-game admin panel keeps.
- **Game ban changes are limited by Roblox** to twice a minute for the same player.
- **Text players see is filtered.** Kick reasons, warnings and announcements go through Roblox's text filter inside the game, so some words may show as `###`. If the filter is unavailable, players see a standard message instead.
- **In-game panel bans are Roblox's own bans**, the same as `/gameban`, so `/gamebans` and `/gameunban` see them. Moderators can't use the panel on other moderators or on you.
- **Backups:** a copy of the `data` folder is saved in the `backups` folder once a day (the newest 14 are kept). To restore one, stop the bot, copy the files from a backup folder into `data`, and start it again.
- **Roblox accounts must be proven.** `/verify` in Discord and **My account** on the dashboard both give a one-time code to paste into the Roblox profile's About, so nobody can claim someone else's account. Staff who already did `/verify` can press **Use my Discord /verify** in My account. Admins can remove someone's Roblox account but can't type one in for them.
- **The dashboard stays hidden:** nothing the bot posts in Discord, DMs or the games mentions it. Actions done on the dashboard show the person's Roblox username (from My account), or their dashboard username if they haven't added one.
- **Add-on settings** are saved in `data/addons.json`, so they survive restarts and updates.
- **Files the bot creates:** a `data` folder holding your Discord warnings, Roblox strikes, history, temporary-ban timers, linked accounts and the moderator list. Keep that folder when you update the bot, and back it up if you move the bot.
