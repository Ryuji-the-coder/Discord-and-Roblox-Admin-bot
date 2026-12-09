# Roblox admin bot: game files

Do this in **Roblox Studio on your PC**, in each game. Every file goes in the same place:

> In the **Explorer**, right-click **ServerScriptService** > **Insert from File…** > pick the file > **Open**.

If a script with the same name is already there, **delete the old one first** (right-click it > **Delete**), then add the new one and fill in its settings again.

| # | File | Needed for | Fill in |
|---|---|---|---|
| 1 | **GameModeration.rbxmx** | Kick, warn, announce, restarts, scheduled restarts, staff-only mode (`/gamelock`) | Nothing |
| 2 | **AdminPanel.rbxmx** | The in-game admin panel (`/admin` or F2) for moderators | Put your Roblox user ID in `OWNER_USER_IDS`, and your group ID in `GROUP_ID` |
| 3 | **ModCall.rbxmx** | Players calling a moderator (posts to Discord with nearby players and recent chat) | `WEBHOOK_URL` (line marked **FILL IN**): a Discord webhook from your mod-call channel |
| 4 | **PointsAndRanks.rbxmx** | Points for till orders, the Rank Shop, double points, tips and loyalty rewards | `RANK_REWARDS` (see POINTS-AND-RANKS-SETUP.md) |
| 5 | **CafeExtras.rbxmx** | Live cafe board, waiting alerts, orders per day, regulars and loyalty stamps, tip jar, practice till, specials board | `STAFF_MIN_RANK` (line marked **FILL IN**): your lowest staff rank number |
| 6 | **BoosterPerks.rbxmx** | "Server Booster" tag for Discord boosters | Nothing |
| 7 | **GroupOnly.rbxmx** | Only your group's members can join that game (for example a quiz or training game) | Your group ID in `GROUP_ID` (optional: `MIN_RANK`, `ALWAYS_ALLOW`) |
| 8 | **CafeStats.rbxmx** | Orders, busiest hours and star ratings for the dashboard's Cafe page and the daily report, plus the dashboard's menu | Nothing |
| 9 | **QuizEditor.rbxmx** | Editing a quiz game's questions on the dashboard. **Goes inside QuizServer:** see below | Nothing |

**4, 5 and 8 need CafeTillSystem** (your till) in ServerScriptService too. It can be inside a folder.

## QuizEditor (quiz game only)

1. In the Explorer, open **ServerScriptService** > **QuizServer**.
2. Right-click **Config** > **Rename** > type `ConfigBuiltIn`.
3. Right-click **QuestionBank** > **Rename** > type `QuestionBankBuiltIn`.
4. Right-click **QuizServer** > **Insert from File…** > pick **QuizEditor.rbxmx** > **Open**.

## Parts to add (optional)

On the **Home** tab, click **Part**, put it where you want, and in **Properties** change its **Name**:
* `TipJar`: on the counter, for the tip jar.
* `SpecialsBoard`: a flat sign; the specials show on its **front** face.

## Finish in each game

1. **Home** > **Game Settings** > **Security** > switch on **Enable Studio Access to API Services** > **Save**.
2. Press **Play** to test (GameModeration shows a test banner in Studio), then **Stop**.
3. **File** > **Publish to Roblox**.

## Which games?

* Your **main cafe game**: 1 to 6 and 8.
* **Other group games** (e.g. a quiz or training game): 1 and 2 at least, plus 7 if only group members should get in. Don't add 4, 5 or 8 to games without the cafe till.
