# Points and Rank Shop: setup

Takes about 10 minutes. You need Roblox Studio, the file `PointsAndRanks.rbxmx`, and your till system (**CafeTillSystem**) already in the game.

**How it works**
- A **cashier** gets 1 point when a customer pays for an order at the till.
- A **kitchen staff member** gets 1 point when they press **Finish Order** on the Kitchen Tablet.
- Points show on the leaderboard (top right), with a "+1 Points" pop-up.
- Everyone gets a gold **RANK SHOP** button (middle-left, under Mod Call). It lists the ranks, what each costs, and a **Claim** button once they have enough points.
- After **Claim**, your Discord bot promotes them (usually within 30 seconds) and they get a "Rank claimed!" pop-up. If the bot can't promote them, they get their points back and a reason.

There is one gap to fill: which ranks are in the shop and what they cost.

---

## Step 1: Find your rank numbers

1. Go to your group's page on roblox.com and log in as the group owner.
2. Click the **⋯** button, then **Configure Community**, then **Roles**.
3. Click each role you want in the shop and note its **Rank** number (1 to 254).

Only pick ranks **below** your bot account's rank, and not your protected ranks (the ones in `PROTECTED_RANKS`). The bot refuses those.

## Step 2: Add the script

1. Open your game in **Roblox Studio**.
2. Right-click **ServerScriptService**, click **Insert from File…**, choose `PointsAndRanks.rbxmx`, and click **Open**.
3. It must sit next to **CafeTillSystem** (both directly in ServerScriptService).

## Step 3: Fill in the shop

1. Double-click **PointsAndRanks**.
2. Find the list that starts `local RANK_REWARDS = {`.
3. Replace the three example lines with your ranks and costs, one per line, keeping the commas. Example:

```
local RANK_REWARDS = {
	{ Rank = 10, Cost = 50 },
	{ Rank = 20, Cost = 150 },
	{ Rank = 30, Cost = 400 },
}
```

The rank names are read from your group automatically.

**Optional settings (just below the list):**

| Line | What it does |
|---|---|
| `POINTS_FOR_PAID_ORDER = 1` | Points for the cashier per paid order |
| `POINTS_FOR_FINISHED_ORDER = 1` | Points for the kitchen staff member per finished order |
| `SPEND_POINTS = true` | `true`: claiming spends the points. `false`: points are a milestone and are kept. |
| `ONE_RANK_AT_A_TIME = true` | `true`: ranks must be claimed in order. `false`: they can skip ahead if they have enough points. |
| `MIN_SECONDS_BETWEEN_POINTS = 15` | Stops point farming with fake orders |

## Step 4: Switch on the settings it needs

1. **File**, then **Game Settings**, then **Security**.
2. Switch on **Enable Studio Access to API Services**. Click **Save**.

## Step 5: If you have an old points script, remove it

If the game already has a points script from before (anything else that adds **Points** to the leaderboard), delete or disable it. Otherwise the Output shows `Another script already adds "Points"`.

## Step 6: Test it

1. Press **Play**. The leaderboard shows **Points** and the gold **RANK SHOP** button appears.
2. Ring up an order at the till. In Studio you can serve yourself and still get points (in the real game, ordering for yourself gives nothing).
3. Open the Rank Shop. Rows say **Owned**, **Claim** or **Locked**.
4. Press **Stop**, then **File**, then **Publish to Roblox**.
5. To test the promotion, join the **real game** on your alt with the bot running, earn the points, and press **Claim**. Check `/points` in Discord, and the log channel.

---

## If something goes wrong

Open **View**, then **Output** and look for lines starting `[PointsAndRanks]`.

| What you see | What to do |
|---|---|
| `RANK_REWARDS is not filled in yet` | Do Step 3. |
| `Rank ... doesn't exist in your group` | That rank number isn't on your Roles page. Fix it in `RANK_REWARDS`. |
| `Couldn't find "CafeTillSystem"` | The till script must be in ServerScriptService with that exact name. |
| `Could not load points` | Switch on **Enable Studio Access to API Services** (Step 4). |
| Claim stays "Waiting" for minutes | The bot isn't running, or its API key is missing **list/read/update** for this game (bot guide, Step 6B). |
| "Claim refused: ... can't be given automatically" | That rank is at or above the bot's rank, or protected. Choose a lower rank. |

Points are saved per player across all servers. Use `/points username` in Discord to check anyone's total.

## Only staff see the Rank Shop (optional)

Near the top of the script, change `local SHOP_MIN_RANK = 0` to the lowest group rank number that should see the **RANK SHOP** button (for example `2` for Barista and above). Everyone below that rank doesn't get the button and can't claim ranks. `0` means everyone. People who get promoted to that rank see it the next time they join.

## Points for working shifts (bot add-on)

This version can also receive points the bot gives out (the **Cafe points for working shifts** add-on in the dashboard). The bot saves them in the `CafePointGifts_v1` data store; the game adds them to the player's total as soon as they're in a server, and removes the gift so it's only counted once. Nothing to set up here beyond using this version of the script, and the API key having **create** ticked for data store entries (bot guide, Step 6B).
