# Run the bot on a Synology NAS (Docker)

This moves the bot from the Mac Mini to your Synology NAS. You get the same private
`https://....ts.net` dashboard address through Tailscale, and no ports are opened on your router.

Takes about 30 minutes. You need DSM 7.2 or newer (Control Panel > Info Center shows the version).

**Never run the bot on the Mac and the NAS at the same time.** Both would answer every command twice.

---

## Part 1: On the Mac Mini

### 1a. Check how Tailscale shares the dashboard now

1. Open **Terminal** (Finder > Applications > Utilities > Terminal).
2. Paste this and press Return:
   ```
   /Applications/Tailscale.app/Contents/MacOS/Tailscale funnel status
   ```
3. Look at the result:
   * If it says **(Funnel on)**: anyone with the link can open it. Use the **Funnel** command in Part 5.
   * If it says **(tailnet only)**: only your Tailscale devices can open it. Use the **Private** command in Part 5.
   * If it says **No serve config**: use the **Private** command.

Write down which one you have.

### 1b. Update the bot on the Mac to v48.2

1. Open the dashboard > **System** > **Update the bot**.
2. Pick `roblox-admin-bot-v48.2.zip` and install it, as usual.

This puts the Docker files into your bot folder.

### 1c. Stop the bot on the Mac

1. Open your bot folder in Finder.
2. Double-click **Stop automatic start.command**.
3. In Discord, check the bot now shows as offline (grey dot). Wait a minute if it doesn't.

---

## Part 2: Install Container Manager on the NAS

1. Log in to your NAS in a browser (DSM).
2. Open **Package Center**.
3. Search for **Container Manager** and click **Install**.

This also makes a shared folder called **docker**.

---

## Part 3: Copy the bot folder to the NAS

1. On the Mac, in Finder, click **Go** > **Connect to Server...**
2. Type `smb://` followed by your NAS's address (for example `smb://192.168.1.50`) and click **Connect**.
3. Log in with your NAS username and password, pick the **docker** folder and click **OK**.
4. Drag your whole bot folder from the Mac into the **docker** folder.
   * You can skip the **node_modules** folder inside it (it's big, and the NAS makes its own).
5. When it's copied, rename the copy on the NAS to exactly `roblox-admin-bot`.

Check that the NAS folder `docker/roblox-admin-bot` has **settings.txt**, **docker-compose.yml**, and the **src**, **data** and **docker** folders in it.

---

## Part 4: Create the project in Container Manager

1. Open **Container Manager**.
2. Click **Project** on the left, then **Create**.
3. **Project name:** `roblox-admin-bot`
4. **Path:** click **Set path**, open **docker**, click **roblox-admin-bot**, then **Select**.
5. **Source:** pick **Use existing docker-compose.yml** (it may be picked for you).
6. Click **Next**. If it asks about **Web portal settings**, leave it switched off and click **Next**.
7. Tick **Start the project once it is created**, then click **Done**.

Container Manager now builds the bot (about 2 to 5 minutes the first time) and starts two containers:
**roblox-admin-tailscale** and **roblox-admin-bot**.

---

## Part 5: Connect it to Tailscale and switch on HTTPS

### 5a. Sign the NAS bot in to Tailscale

1. In Container Manager, click **Container** on the left.
2. Click **roblox-admin-tailscale**, then **Details**, then the **Log** tab.
3. Find the line **To authenticate, visit:** and copy the `https://login.tailscale.com/a/...` link next to it.
4. Open that link in a browser, sign in to Tailscale (the same account as the Mac) and click **Connect**.
5. Go to **login.tailscale.com/admin/machines**. Find **roblox-admin-bot**, click **...** at the end of its row, then **Disable key expiry**. (Otherwise it signs itself out after a few months.)

### 5b. Give the dashboard its HTTPS address

1. In Container Manager > **Container**, click **roblox-admin-tailscale**.
2. Click **Action** > **Open terminal**. (Or **Details** > **Terminal**.)
3. Click **Create** > **Launch with command**, type `sh` and click **OK**. Click the new **sh** tab.
4. Type **one** of these and press Enter, matching what you found in Part 1a:
   * **Private** (only your Tailscale devices):
     ```
     tailscale serve --bg 3000
     ```
   * **Funnel** (anyone with the link):
     ```
     tailscale funnel --bg 3000
     ```
5. It shows the new address, like `https://roblox-admin-bot.tail1234.ts.net`. Copy it.

This is remembered, so you only do it once.

---

## Part 6: Point everything at the new address

1. Open the new address in a browser and log in to the dashboard as usual.
2. Go to **System** > **Settings**. Find **DASHBOARD_URL** and put in the new address from Part 5b.
3. Type your password and click **Save settings** (leave **Restart the bot after saving** ticked).
4. **Android app:** press and hold the app icon > **Change address** > put in the new address.
5. **iPhone home-screen icon:** open the new address in Safari, tap **Share** > **Add to Home Screen**. Delete the old icon.
6. If you use an uptime checker (like UptimeRobot) for the health link, copy the new health link from **System** and update it there.

### Check it works

* In Discord, type `/botstatus`. It should say Roblox login is working.
* On the dashboard, the **Overview** page should load with your servers.

---

## Part 7: Tidy up the Mac (optional)

The Mac still has its old Tailscale address. To stop it showing the old dashboard address:

1. Open **Terminal** on the Mac.
2. Paste this and press Return:
   ```
   /Applications/Tailscale.app/Contents/MacOS/Tailscale serve reset
   ```

Keep the old bot folder on the Mac for a week or two in case you need to go back. To go back: stop the
project on the NAS (Container Manager > **Project** > **roblox-admin-bot** > **Stop**), then double-click
**Start bot automatically.command** on the Mac.

---

## Everyday use on the NAS

| To... | Do this |
|---|---|
| Restart the bot | Dashboard > **System** > **Restart the bot**, as before. |
| Update the bot | Dashboard > **System** > **Update the bot**, as before. |
| See the bot's messages | Container Manager > **Container** > **roblox-admin-bot** > **Details** > **Log**. |
| Stop the bot | Container Manager > **Project** > **roblox-admin-bot** > **Stop**. |
| Start it again | Container Manager > **Project** > **roblox-admin-bot** > **Start**. |
| Edit settings.txt | Dashboard > **System** > **Settings** (or File Station > docker > roblox-admin-bot). |

The bot starts by itself when the NAS turns on, and comes back by itself if it stops.

## Backups on the NAS

* The **Daily backups** add-on still works. Backups go in `docker/roblox-admin-bot/backups`.
* Switch on **Check the newest backup once a month** in Daily backups, so you know they can be restored.
* The **iCloud Drive** and **Google Drive** switches in Daily backups only work on a Mac. Switch them off on the NAS.
* To copy backups off the NAS, use Synology's **Hyper Backup** or **Cloud Sync** (both in Package Center) on the
  `docker/roblox-admin-bot/backups` folder.

## If something goes wrong

| What you see | What to do |
|---|---|
| The project won't build | Check the NAS has internet. Container Manager > **Project** > **roblox-admin-bot** > **Action** > **Build**, and read the message. |
| Bot log says **settings.txt needs fixing** | Fix the line it names in `docker/roblox-admin-bot/settings.txt` (File Station > right-click > **Open with Text Editor**), then restart the project. |
| Bot log says **The bot folder isn't mounted** | The project path is wrong. Delete the project (not the folder) and do Part 4 again, picking the **roblox-admin-bot** folder. |
| The https address doesn't open | Check **roblox-admin-bot** shows as **Connected** at login.tailscale.com/admin/machines, then do Part 5b again. |
| The bot answers twice in Discord | It's running on the Mac too. Do Part 1c on the Mac. |
