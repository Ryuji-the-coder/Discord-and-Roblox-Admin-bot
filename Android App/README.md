# Android app (optional)

A small Android app that opens your staff dashboard full screen, with its own icon. It's the same dashboard you'd open in a browser, so it always has the newest features when you update the bot. It doesn't replace the bot: the computer running the bot must stay on.

iPhone can't install app files like this. On iPhone, open the dashboard in **Safari** > **Share** > **Add to Home Screen** instead.

## Install it on an Android phone

1. On the phone, open this repo's **Releases** (on the main page, on the right) and tap **Android app**.
2. Tap **StaffPanel.apk** to download it.
3. Open the download. If Android asks, tap **Settings** > turn on **Allow from this source** > go back > **Install**.
4. Open **Staff Panel**. Type your dashboard address (the `DASHBOARD_URL` in settings.txt, usually ending in `.ts.net`) and tap **Open dashboard**.
5. Log in as normal.

The phone needs the **Tailscale** app switched on to reach the dashboard.

## Good to know

* **Change the address:** press and hold the app icon > **Change address**.
* **Shortcuts:** press and hold the app icon to jump straight to **Search**, **Team space**, **Toolbox** or **Bot log** (some phones only show the first four).
* **Log in on a computer with your phone:** on the computer's login page tap **Log in with my phone instead**, then on your phone open **My account > Log in another device** and type the numbers.
* **Downloads** (like exports) save to the phone's **Downloads** folder.
* **Pull down** at the top of a page to reload it.
* **Pictures** (like evidence on a player's page) can come from the camera or your gallery.
* **Other files** (like a bot update zip, or a .rbxl game file for **System > Publish a game update**) are picked from the phone's files.
* **Share** buttons open Android's share menu (Gmail, WhatsApp, Messages...).
* **Notifications:** the dashboard's phone notifications don't work inside the app. Use Discord notifications, or the dashboard in Chrome, for those.
* **Updating the app:** you only need a new APK if the app itself changes (not the dashboard). Each APK is signed with a new key, so **uninstall the old app first**, then install the new one. You'll just need to log in again.

## Change the name or colours

* Name under the icon: `app/src/main/res/values/strings.xml` (`app_name`).
* Colours: `app/src/main/res/values/themes.xml`.

Push the change to GitHub and the **Build Android app** workflow makes a new APK.
