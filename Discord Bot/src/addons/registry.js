'use strict';

/**
 * Optional add-ons, switched on and off on the dashboard (Add-ons page).
 * Their on/off state and settings live in data/addons.json.
 *
 * Each field has a type the dashboard knows how to show:
 *   channel, category, role, roles, number, text, textarea, toggle, select, time, rolemap, lines
 */

const path = require('node:path');
const { DATA_DIR } = require('../listStore');
const { readJson, writeJson } = require('../jsonFile');
const { UserError } = require('../errors');

const DAYS = [
  ['0', 'Sunday'], ['1', 'Monday'], ['2', 'Tuesday'], ['3', 'Wednesday'], ['4', 'Thursday'], ['5', 'Friday'], ['6', 'Saturday'],
];

const ADDONS = {
  rolesync: {
    title: 'Roblox rank → Discord role sync',
    about: 'Gives verified members the Discord role that matches their Roblox group rank, and takes away the others. Can also give a moderator role and a senior role by rank number. Each Discord server has its own settings. Runs every 10 minutes, when someone uses /verify, and when they type /update.',
    needs: 'The bot\'s role must be above every role it gives (Server Settings > Roles: drag it up), with Manage Roles (and Manage Nicknames for nicknames).',
    commands: ['update'],
    defaults: { matchByName: true, ranks: {}, verifiedRoleId: '', nickname: 'off', modMinRank: 0, modMaxRank: 255, modRoleId: '', seniorMinRank: 0, seniorMaxRank: 255, seniorRoleId: '', createSkip: 'both', createHoist: false },
    fields: [
      { key: 'matchByName', type: 'toggle', label: 'Match roles by name', help: 'Gives the Discord role with the same name as their Roblox rank (e.g. "Barista"). Ranks you pick below win over names.' },
      { key: 'ranks', type: 'rolemap', label: 'Rank → Discord role', help: 'Pick a Discord role for any Roblox rank. Leave a rank empty to skip it.' },
      { key: 'verifiedRoleId', type: 'role', label: 'Verified role (optional)', help: 'Given to everyone who has linked their Roblox account.' },
      { key: 'nickname', type: 'select', label: 'Nicknames', options: [['off', "Don't change nicknames"], ['username', 'Roblox username'], ['display', 'Display name (@username)']] },
      { key: 'modMinRank', type: 'number', min: 0, max: 255, label: 'Moderator role: from Roblox rank number', help: 'Everyone at this rank number or above gets the moderator roles. 0 = off.' },
      { key: 'modMaxRank', type: 'number', min: 1, max: 255, label: 'Moderator role: up to Roblox rank number', help: 'Leave at 255 so seniors keep the moderator role too. Set it below the senior rank to give seniors only the senior role.' },
      { key: 'modRoleId', type: 'role', label: 'Moderator role' },
      { key: 'seniorMinRank', type: 'number', min: 0, max: 255, label: 'Senior role: from Roblox rank number', help: '0 = off.' },
      { key: 'seniorMaxRank', type: 'number', min: 1, max: 255, label: 'Senior role: up to Roblox rank number' },
      { key: 'seniorRoleId', type: 'role', label: 'Senior role' },
      { key: 'createSkip', type: 'select', label: '"Create missing roles" button: which ranks', options: [['both', 'Every rank except Guest and the owner rank (255)'], ['guest', 'Every rank except Guest'], ['none', 'Every rank, Guest included']], help: 'The button makes a Discord role for each Roblox rank that has no role yet, named the same and in the same order. Roles that already exist are left alone. New roles have no permissions.' },
      { key: 'createHoist', type: 'toggle', label: 'Show the new roles separately in the member list', help: 'Only affects roles made by the button.' },
    ],
  },
  attendance: {
    shared: true, // one setting for every Discord server
    title: 'Shift attendance and quotas',
    about: 'While a shift or training is running, the bot notes which staff are in the game (every 2 minutes). The Staff activity page and /activity show who attended, and who met the weekly quota. Staff on approved leave are excused.',
    needs: 'Needs the latest GameModeration in your games (it reports who is in each server).',
    commands: ['activity'],
    defaults: { minMinutes: 10, staffMinRank: 2, staffMaxRank: 253, weeklyQuota: 2, reportChannelId: '' },
    fields: [
      { key: 'minMinutes', type: 'number', min: 1, max: 240, label: 'Minutes to count as attending' },
      { key: 'staffMinRank', type: 'number', min: 1, max: 255, label: 'Staff start at Roblox rank', help: 'Only people at this rank number or above count as staff.' },
      { key: 'staffMaxRank', type: 'number', min: 1, max: 255, label: 'Up to Roblox rank', help: 'People above this (e.g. owners) are left out of quotas.' },
      { key: 'weeklyQuota', type: 'number', min: 0, max: 50, label: 'Sessions each week (quota)', help: 'Attended or hosted, in the last 7 days. 0 turns the quota off.' },
      { key: 'reportChannelId', type: 'channel', label: 'Weekly quota report channel (optional)', help: 'Posted at the same time as the weekly highlights.' },
    ],
  },
  loa: {
    title: 'Leave of absence',
    about: 'Staff ask for leave with /loa. It appears in your LOA channel with Approve and Deny buttons, and on the Staff activity page. Staff on approved leave are excused from quotas.',
    needs: 'Pick a channel only staff managers can see.',
    commands: ['loa'],
    defaults: { channelId: '', roleId: '', maxDays: 60 },
    fields: [
      { key: 'channelId', type: 'channel', label: 'Channel for leave requests', required: true },
      { key: 'roleId', type: 'role', label: 'Role while on leave (optional)', help: 'Given when leave starts and taken away when it ends.' },
      { key: 'maxDays', type: 'number', min: 1, max: 365, label: 'Longest leave (days)' },
    ],
  },
  applications: {
    title: 'Staff applications',
    about: 'People apply with /apply and fill in a short form. Applications appear in your review channel with Accept and Deny buttons, and on the Applications & tickets page. The applicant gets a DM with the result.',
    needs: '',
    commands: ['apply'],
    defaults: {
      channelId: '',
      open: true,
      title: 'Staff application',
      questions: ['How old are you?', 'Why do you want to join the staff team?', 'What would you do if a customer was being rude?', 'How active can you be each week?', 'Anything else we should know?'],
      acceptRoleId: '',
      cooldownDays: 7,
    },
    fields: [
      { key: 'channelId', type: 'channel', label: 'Review channel', required: true },
      { key: 'open', type: 'toggle', label: 'Applications are open' },
      { key: 'title', type: 'text', max: 45, label: 'Form title' },
      { key: 'questions', type: 'lines', max: 5, maxLength: 45, label: 'Questions (up to 5, one per line, 45 characters each)' },
      { key: 'acceptRoleId', type: 'role', label: 'Role to give when accepted (optional)' },
      { key: 'cooldownDays', type: 'number', min: 0, max: 90, label: 'Days before someone denied can apply again' },
    ],
  },
  tickets: {
    title: 'Tickets (support, ban appeals, reports)',
    about: 'Members type /ticket and pick Support, Ban appeal or Report a player. The bot makes a private channel for them and your staff. Close it with the button; a copy of the chat is saved to your transcript channel and can be read on the Applications & tickets page.',
    needs: 'The bot needs Manage Channels. For the saved copy to include the messages, turn on Message Content Intent in the Discord Developer Portal (Bot page) and restart the bot.',
    commands: ['ticket'],
    defaults: { categoryId: '', staffRoleIds: [], transcriptChannelId: '', autoCloseDays: 0 },
    fields: [
      { key: 'categoryId', type: 'category', label: 'Category for ticket channels (optional)' },
      { key: 'autoCloseDays', type: 'number', min: 0, max: 30, label: 'Close tickets nobody has written in for this many days (0 = never)', help: 'They get a warning 24 hours before.' },
      { key: 'staffRoleIds', type: 'roles', label: 'Staff who can see tickets', help: 'Leave empty to use your mod and ranking roles from settings.txt.' },
      { key: 'transcriptChannelId', type: 'channel', label: 'Channel for saved copies (optional)', help: 'Leave empty to use your log channel.' },
    ],
  },
  welcome: {
    title: 'Welcome messages',
    about: 'Greets new members in a channel (and/or by DM), and can give them a role straight away.',
    needs: 'Turn on Server Members Intent in the Discord Developer Portal (Bot page), then restart the bot.',
    commands: [],
    defaults: { channelId: '', message: 'Welcome {user} to {server}! ☕ Link your Roblox account with /verify to get your roles.', dm: false, autoRoleId: '' },
    fields: [
      { key: 'channelId', type: 'channel', label: 'Welcome channel (optional)' },
      { key: 'message', type: 'textarea', max: 1000, label: 'Message', help: '{user} becomes a mention, {name} their name, {server} the server name, {count} the member count.' },
      { key: 'dm', type: 'toggle', label: 'Also send it as a DM' },
      { key: 'autoRoleId', type: 'role', label: 'Role to give new members (optional)' },
    ],
  },
  highlights: {
    title: 'Weekly highlights',
    about: 'A weekly leaderboard: the top hosts, most active staff, top cafe points, most orders, most kudos and new promotions from the last 7 days.',
    needs: '',
    commands: [],
    defaults: { channelId: '', day: '0', time: '18:00', orders: true, kudos: true },
    fields: [
      { key: 'channelId', type: 'channel', label: 'Channel', required: true },
      { key: 'day', type: 'select', label: 'Day', options: DAYS },
      { key: 'time', type: 'time', label: 'Time (UK)' },
      { key: 'orders', type: 'toggle', label: 'Include most orders (needs the CafeExtras game script)' },
      { key: 'kudos', type: 'toggle', label: 'Include most kudos' },
    ],
  },
  shiftpoints: {
    shared: true, // one setting for every Discord server
    title: 'Cafe points for working shifts',
    about: 'When a shift or training is concluded, staff who were in the game for long enough get cafe points. Points reach them the next time they are in the cafe (straight away if they are in it now).',
    needs: 'Needs the new PointsAndRanks in your cafe game and the shift attendance add-on.',
    commands: [],
    defaults: { shiftPoints: 10, trainingPoints: 10, hostBonus: 5, minMinutes: 15, staffOnly: true },
    fields: [
      { key: 'shiftPoints', type: 'number', min: 0, max: 1000, label: 'Points for a shift' },
      { key: 'trainingPoints', type: 'number', min: 0, max: 1000, label: 'Points for a training session' },
      { key: 'hostBonus', type: 'number', min: 0, max: 1000, label: 'Extra points for the host' },
      { key: 'minMinutes', type: 'number', min: 1, max: 240, label: 'Minutes in game needed' },
      { key: 'staffOnly', type: 'toggle', label: 'Staff only', help: 'Uses the staff ranks from the attendance add-on. Turn off to reward everyone who was there.' },
    ],
  },
  backups: {
    shared: true, // one setting for every Discord server
    title: 'Daily backups',
    builtIn: true,
    about: 'Copies the data folder (strikes, history, logins, linked accounts, slots, ban evidence pictures, ticket chats...) into the backups folder once a day, and keeps the newest ones.',
    needs: '',
    commands: [],
    defaults: { keep: 14, icloud: false, gdrive: false, copyTo: '', monthlyCheck: false },
    fields: [
      { key: 'keep', type: 'number', min: 1, max: 90, label: 'Backups to keep' },
      { key: 'icloud', type: 'toggle', label: 'Also copy each backup to iCloud Drive', help: 'Into a "Roblox admin bot backups" folder in iCloud Drive, so the backups survive if this Mac breaks. iCloud Drive must be on (System Settings > your name > iCloud > iCloud Drive).' },
      { key: 'gdrive', type: 'toggle', label: 'Also copy each backup to Google Drive', help: 'Into a "Roblox admin bot backups" folder in your Google Drive. Needs Google Drive for desktop installed and signed in on this Mac (google.com/drive/download).' },
      { key: 'copyTo', type: 'text', max: 300, label: 'Or copy them to this folder (optional)', help: 'The full path of another folder, e.g. a USB drive: /Volumes/MyDrive/Bot backups. Leave empty if you only want iCloud or Google Drive. On a NAS, use the NAS\'s own backup app (Hyper Backup on Synology) on the backups folder instead.' },
      { key: 'monthlyCheck', type: 'toggle', label: 'Check the newest backup once a month', help: 'On the 1st of each month the bot checks the newest backup could be restored (every file can be read), and posts the result in the log channel and DMs the owner. Nothing is changed.' },
    ],
  },
  security: {
    shared: true,
    title: 'Dashboard security',
    about: 'Make staff turn on two-step login before they can use the dashboard, and log people out when they leave it alone.',
    needs: 'Turn on two-step login on your own account first (My account), or you may lock yourself out of the pages it covers.',
    commands: [],
    defaults: { require2fa: 'off', idleMinutes: 0 },
    fields: [
      { key: 'require2fa', type: 'select', label: 'Who must use two-step login', options: [['off', 'Nobody has to (it stays optional)'], ['admins', 'Admins (people who manage staff accounts)'], ['powerful', 'Admins and anyone who can change ranks, ban, restart game servers, do bulk actions or manage in-game moderators'], ['everyone', 'Everyone']], help: "Until they turn it on, they only see My account, with a message telling them how." },
      { key: 'idleMinutes', type: 'number', min: 0, max: 1440, label: 'Log out after this many minutes of not using it (0 = never)', help: 'Every device, every account. 60 is a good choice.' },
    ],
  },
  joinscreen: {
    shared: true,
    title: 'Join request screening',
    about: 'Checks Roblox group join requests every 5 minutes. Accepts accounts that are old enough and not on the watchlist, and declines or flags the rest for staff. Everything it does is posted in your log channel.',
    needs: 'The bot account needs permission to accept join requests in your group.',
    commands: [],
    defaults: { minDays: 7, accept: true, young: 'flag', watchlisted: 'flag', channelId: '' },
    fields: [
      { key: 'minDays', type: 'number', min: 0, max: 3650, label: 'Roblox accounts must be at least this many days old' },
      { key: 'accept', type: 'toggle', label: 'Accept everyone who passes the checks' },
      { key: 'young', type: 'select', label: 'Accounts that are too new', options: [['flag', 'Leave them for staff (and say so in the log channel)'], ['decline', 'Decline them']] },
      { key: 'watchlisted', type: 'select', label: 'People on the watchlist', options: [['flag', 'Leave them for staff (and say so in the log channel)'], ['decline', 'Decline them']] },
      { key: 'channelId', type: 'channel', label: 'Post flagged requests here (empty = the log channel)' },
    ],
  },
  bansync: {
    shared: true,
    title: 'Ban sync (Roblox group ↔ Discord)',
    about: 'When someone is banned from the Roblox group, they are banned from your Discord servers too (if they linked with /verify), and unbanned when the group ban is lifted. Can also work the other way.',
    needs: 'Give the bot the Ban Members permission in each Discord server.',
    commands: [],
    defaults: { toDiscord: true, toGroup: false, unban: true },
    fields: [
      { key: 'toDiscord', type: 'toggle', label: 'Group ban → ban from the Discord servers' },
      { key: 'unban', type: 'toggle', label: 'Group unban → unban from the Discord servers' },
      { key: 'toGroup', type: 'toggle', label: 'Discord ban → ban from the Roblox group too', help: 'Off by default: a Discord ban for chat reasons may not need a group ban.' },
    ],
  },
  altcheck: {
    title: 'New account warnings',
    about: 'Warns staff when a brand-new Discord account joins (a common sign of an alt), when someone links a new Roblox account while their old one is banned, and can stop very new Roblox accounts from using /verify.',
    needs: 'Warnings for people joining need Server Members Intent switched on in the Discord Developer Portal (Bot page), then a restart.',
    commands: [],
    defaults: { discordDays: 7, robloxDays: 0, channelId: '', reverify: true, blockReverify: false },
    fields: [
      { key: 'discordDays', type: 'number', min: 0, max: 365, label: 'Warn when a Discord account younger than this many days joins (0 = off)' },
      { key: 'channelId', type: 'channel', label: 'Post warnings here (empty = the log channel)' },
      { key: 'robloxDays', type: 'number', min: 0, max: 3650, label: '/verify refuses Roblox accounts younger than this many days (0 = off)' },
      { key: 'reverify', type: 'toggle', label: 'Warn when someone links a new Roblox account while their old one is banned (ban dodging)' },
      { key: 'blockReverify', type: 'toggle', label: 'Also stop them linking it' },
    ],
  },
  staffcare: {
    shared: true,
    title: 'Staff care (next rank, my stats, burnout guard, anniversaries)',
    about: '/staff mynext shows a checklist of what someone needs for their next rank. /staff stats shows their own numbers. Gently checks on people who work far more than usual, and celebrates staff anniversaries.',
    needs: 'Uses the staff ranks from Shift attendance (set them there).',
    commands: ['staff'],
    defaults: { requirements: '', burnoutDays: 6, burnoutHours: 15, managerChannelId: '', celebrateChannelId: '' },
    fields: [
      { key: 'requirements', type: 'textarea', max: 2000, label: 'What each rank needs (one rank per line)', help: 'Rank number, then what is needed. Example:  60: days=14, quotaweeks=2, trainings=Cashier+Kitchen, maxstrikes=0, kudos=3   (days at their current rank; weeks meeting the quota out of the last 4; trainings; strikes allowed in the last 30 days; kudos received in the last 30 days). Also: sessions=8 (shifts in 30 days), hosted=2, note=Ask a manager for a review.' },
      { key: 'burnoutDays', type: 'number', min: 0, max: 30, label: 'Burnout guard: days in a row working (0 = off)' },
      { key: 'burnoutHours', type: 'number', min: 0, max: 100, label: 'Burnout guard: hours in game on shifts in 7 days (0 = off)' },
      { key: 'managerChannelId', type: 'channel', label: 'Tell managers here (burnout notes, no-shows, ghost shifts). Empty = the log channel' },
      { key: 'celebrateChannelId', type: 'channel', label: 'Celebrate staff anniversaries here (empty = off)' },
    ],
  },
  kudos: {
    title: 'Kudos',
    about: '/kudos @someone reason: staff thank each other. Posted in a channel, counted weekly, and shown on staff profiles and in /staff mynext.',
    needs: '',
    commands: ['kudos'],
    defaults: { channelId: '' },
    fields: [{ key: 'channelId', type: 'channel', label: 'Post kudos here (empty = reply where it was used)' }],
  },
  suggestions: {
    title: 'Suggestion box',
    about: '/suggest: staff send ideas or concerns, with their name hidden if they want. Posted with an upvote button; admins mark them planned, done or declined on the dashboard.',
    needs: 'Pick a channel only staff can see.',
    commands: ['suggest'],
    defaults: { channelId: '', anonymous: true },
    fields: [
      { key: 'channelId', type: 'channel', label: 'Post suggestions here', required: true },
      { key: 'anonymous', type: 'toggle', label: 'Allow anonymous suggestions' },
    ],
  },
  mentors: {
    shared: true,
    title: 'Mentors and onboarding',
    about: 'New staff get a mentor (an experienced staff member with the fewest mentees) and an onboarding checklist: /verify, read the rules, first shift, trainings, meet your mentor. Both get a DM.',
    needs: 'Uses the staff ranks from Shift attendance.',
    commands: ['staff'],
    defaults: { newMaxRank: 0, mentorMinRank: 0, autoPair: true },
    fields: [
      { key: 'newMaxRank', type: 'number', min: 0, max: 254, label: 'New staff: ranks up to this rank number get a mentor' },
      { key: 'mentorMinRank', type: 'number', min: 0, max: 254, label: 'Mentors: staff at this rank number or above' },
      { key: 'autoPair', type: 'toggle', label: 'Pair new staff with a mentor automatically' },
    ],
  },
  shifttools: {
    shared: true,
    title: 'Shift tools (handover, calendar, swaps, no-shows, ghost shifts)',
    about: '/shift handover leaves a note for the next host; /shift calendar gives a personal calendar link for claimed shifts; /shift swap offers your spot to someone else; spots out who claimed but never showed up; flags "ghost" shifts with almost nobody there (no shift points for them); optional reminder a day before.',
    needs: 'No-shows and ghost shifts use Shift attendance. Calendar links need DASHBOARD_URL in settings.txt.',
    commands: ['shift'],
    defaults: { swapChannelId: '', ghostMinPlayers: 3, noShows: true, reminder24h: false, swapApproval: false },
    fields: [
      { key: 'swapChannelId', type: 'channel', label: 'Post /shift swap offers here (empty = the session reminder channel)' },
      { key: 'swapApproval', type: 'toggle', label: 'Swaps need a manager to approve them', help: 'Approve / Deny buttons go to the managers channel (Staff care add-on) or the log channel.' },
      { key: 'ghostMinPlayers', type: 'number', min: 0, max: 50, label: 'Ghost shift: fewer players than this in the game (0 = off)' },
      { key: 'noShows', type: 'toggle', label: 'Track no-shows (claimed a spot but was not in the game)' },
      { key: 'reminder24h', type: 'toggle', label: 'Also remind people the day before their shift' },
    ],
  },
  community: {
    title: 'Polls, events, notices and staff of the month',
    about: '/poll with buttons; /event with Going / Maybe / Can\'t buttons and a reminder; /notice with an "I\'ve read this" button (the dashboard shows who hasn\'t read it); staff of the month vote on the 1st.',
    needs: '',
    commands: ['poll', 'event', 'notice'],
    defaults: { staffOfMonth: false, sotmChannelId: '', sotmPoints: 0, sotmMode: 'vote' },
    fields: [
      { key: 'staffOfMonth', type: 'toggle', label: 'Staff of the month on the 1st of each month' },
      { key: 'sotmMode', type: 'select', label: 'How staff of the month is picked', options: [['vote', 'Staff vote (3 days)'], ['auto', 'Automatically: most shifts, kudos and orders']] },
      { key: 'sotmChannelId', type: 'channel', label: 'Staff of the month channel' },
      { key: 'sotmPoints', type: 'number', min: 0, max: 100000, label: 'Cafe points for the winner (0 = none)' },
    ],
  },
  knowledge: {
    shared: true,
    title: 'Rules and knowledge checks',
    about: '/rule shows the cafe rules (edit them on the Staff hub page). Knowledge checks: a quick question for staff each week with buttons; scores show on profiles.',
    needs: 'Add rules and questions on the Staff hub page.',
    commands: ['rule'],
    defaults: { quizChannelId: '', quizDay: '3', quizTime: '18:00' },
    fields: [
      { key: 'quizChannelId', type: 'channel', label: 'Post the weekly question here (empty = no questions)' },
      { key: 'quizDay', type: 'select', label: 'Day', options: [['1', 'Monday'], ['2', 'Tuesday'], ['3', 'Wednesday'], ['4', 'Thursday'], ['5', 'Friday'], ['6', 'Saturday'], ['0', 'Sunday']] },
      { key: 'quizTime', type: 'time', label: 'Time' },
    ],
  },
  modtools: {
    shared: true,
    title: 'Moderation helpers',
    about: 'Suggested next step when giving strikes; strikes that expire; a daily digest DM for managers; saved replies for tickets (/reply); "How did we do?" ratings after tickets; exit feedback when staff leave.',
    needs: '',
    commands: ['reply'],
    defaults: { ladder: '', strikeDays: 0, digestTime: '', digestIds: '', ticketRatings: true, exitFeedback: true },
    fields: [
      { key: 'ladder', type: 'textarea', max: 1000, label: 'Next step for each strike count (one per line)', help: 'Example:  2: Talk to them in DMs   3: Warning from a manager   5: Demotion' },
      { key: 'strikeDays', type: 'number', min: 0, max: 3650, label: 'Strikes expire after this many days (0 = never)' },
      { key: 'digestTime', type: 'time', label: 'Daily digest time (UK, empty = off)', optional: true },
      { key: 'digestIds', type: 'text', max: 300, label: 'Send the daily digest to these Discord user IDs', help: 'Right-click a name > Copy User ID. Separate with commas.' },
      { key: 'ticketRatings', type: 'toggle', label: 'Ask "How did we do?" after a ticket is closed' },
      { key: 'exitFeedback', type: 'toggle', label: 'Ask staff who leave the team for optional feedback' },
    ],
  },
  directory: {
    shared: true,
    title: 'Staff directory (languages, time zones, on call)',
    about: '/staff languages, /staff timezone and /staff availability let staff fill in their details; /staff whospeaks finds someone who speaks a language; /staff oncall lets them say they are happy to be pinged when the cafe needs help.',
    needs: '',
    commands: ['staff'],
    defaults: {},
    fields: [],
  },
  scamguard: {
    title: 'Scam link blocker',
    about: 'Deletes fake Roblox links (look-alike websites) and "free Robux" scam messages, times out whoever posted them and tells your mods. Staff are never touched.',
    needs: 'Needs Message Content Intent switched on in the Discord Developer Portal (Bot page), and the bot needs Manage Messages and Timeout Members. Restart the bot after switching this on.',
    commands: [],
    defaults: { timeoutMinutes: 60, freeRobux: true, newLinks: false, newLinkDays: 0, alertChannelId: '', allowList: '' },
    fields: [
      { key: 'timeoutMinutes', type: 'number', min: 0, max: 10080, label: 'Time out the poster for this many minutes (0 = just delete)' },
      { key: 'freeRobux', type: 'toggle', label: 'Also catch "free Robux" style messages' },
      { key: 'newLinkDays', type: 'number', min: 0, max: 365, label: 'Delete any link from accounts that joined the server less than this many days ago (0 = off)' },
      { key: 'alertChannelId', type: 'channel', label: 'Tell mods here (empty = the log channel)' },
      { key: 'allowList', type: 'textarea', max: 1000, label: 'Websites that are always fine (one per line)', help: 'e.g. youtube.com, tiktok.com. Real roblox.com links are always fine.' },
    ],
  },
  playercount: {
    title: 'Live player count',
    about: 'Renames a channel to show how many people are in the cafe right now, e.g. "☕ 42 in the cafe". Updates every 10 minutes (Discord allows no more).',
    needs: 'Make a voice channel nobody can join (deny Connect for @everyone), then pick it here. The bot needs Manage Channels.',
    commands: [],
    defaults: { channelId: '', format: '☕ {count} in the cafe', closedText: '☕ Cafe closed' },
    fields: [
      { key: 'channelId', type: 'channel', label: 'Channel to rename', required: true },
      { key: 'format', type: 'text', max: 90, label: 'Name ({count} = players)' },
      { key: 'closedText', type: 'text', max: 90, label: 'Name when nobody is playing (empty = use the line above)' },
    ],
  },
  gameupdates: {
    title: 'Game update posts',
    about: 'When you publish an update to a game, the bot posts "The cafe has been updated!" with a link to play.',
    needs: '',
    commands: [],
    defaults: { channelId: '', message: 'The cafe has been updated! Rejoin to get the newest version. ☕', ping: '' },
    fields: [
      { key: 'channelId', type: 'channel', label: 'Post here', required: true },
      { key: 'message', type: 'textarea', max: 500, label: 'Message' },
      { key: 'ping', type: 'role', label: 'Ping this role (optional)' },
    ],
  },
  giveaways: {
    title: 'Giveaways',
    about: '/giveaway start: posts a giveaway with an Enter button and draws the winners when it ends. Can require /verify and being in the group. /giveaway reroll draws again.',
    needs: '',
    commands: ['giveaway'],
    defaults: { mustVerify: true, mustBeInGroup: true, minDays: 0 },
    fields: [
      { key: 'mustVerify', type: 'toggle', label: 'People must have used /verify to enter' },
      { key: 'mustBeInGroup', type: 'toggle', label: 'People must be in the Roblox group to enter' },
      { key: 'minDays', type: 'number', min: 0, max: 365, label: 'People must have been in this Discord server for this many days (0 = any)' },
    ],
  },
  invites: {
    title: 'Invite tracker',
    about: 'Works out who invited each new member. /invites shows your invites and the top inviters. Leavers and fake accounts (younger than the limit below) don\'t count.',
    needs: 'Needs Server Members Intent in the Discord Developer Portal, and Manage Server for the bot (to read invite links). Restart the bot after switching this on.',
    commands: ['invites'],
    defaults: { channelId: '', minAccountDays: 7 },
    fields: [
      { key: 'channelId', type: 'channel', label: 'Post "X was invited by Y" here (empty = don\'t post)' },
      { key: 'minAccountDays', type: 'number', min: 0, max: 365, label: 'Only count Discord accounts older than this many days' },
    ],
  },
  birthdays: {
    title: 'Birthdays',
    about: '/birthday set: members save their birthday (day and month only). The bot wishes them happy birthday on the day.',
    needs: '',
    commands: ['birthday'],
    defaults: { channelId: '', time: '09:00', roleId: '' },
    fields: [
      { key: 'channelId', type: 'channel', label: 'Post birthdays here', required: true },
      { key: 'time', type: 'time', label: 'Time (UK)' },
      { key: 'roleId', type: 'role', label: 'Birthday role for the day (optional)' },
    ],
  },
  reviews: {
    title: 'Customer reviews',
    about: '/review: players give the cafe 1 to 5 stars and a comment, posted in a reviews channel. One review per person every 30 days. Mods can remove a review.',
    needs: '',
    commands: ['review'],
    defaults: { channelId: '', mustVerify: true },
    fields: [
      { key: 'channelId', type: 'channel', label: 'Post reviews here', required: true },
      { key: 'mustVerify', type: 'toggle', label: 'Only people who used /verify can review' },
    ],
  },
  milestones: {
    title: 'Milestones',
    about: 'Posts a celebration when the group or this Discord server reaches a member milestone, or a game reaches a visits milestone.',
    needs: '',
    commands: [],
    defaults: { channelId: '', groupStep: 1000, discordStep: 500, visitsStep: 100000 },
    fields: [
      { key: 'channelId', type: 'channel', label: 'Post here', required: true },
      { key: 'groupStep', type: 'number', min: 0, max: 10000000, label: 'Every this many group members (0 = off)' },
      { key: 'discordStep', type: 'number', min: 0, max: 10000000, label: 'Every this many Discord members (0 = off)' },
      { key: 'visitsStep', type: 'number', min: 0, max: 1000000000, label: 'Every this many game visits (0 = off)' },
    ],
  },
  boosters: {
    title: 'Booster perks',
    about: 'Thanks people who boost this Discord server, and (with the BoosterPerks game script) gives them a "Server Booster" tag in the game while they boost. They need to have used /verify.',
    needs: 'Needs Server Members Intent in the Discord Developer Portal. For the in-game tag: add BoosterPerks.rbxmx to each game and fill in ROBLOX_API_KEY with data store access.',
    commands: [],
    defaults: { channelId: '', thanks: 'Thank you {user} for boosting the server! 💜', gameTag: true },
    fields: [
      { key: 'channelId', type: 'channel', label: 'Say thank you here (empty = don\'t post)' },
      { key: 'thanks', type: 'text', max: 200, label: 'Thank you message ({user} = them)' },
      { key: 'gameTag', type: 'toggle', label: 'Give boosters a tag in the game' },
    ],
  },
  raidguard: {
    title: 'Raid protection',
    about: 'If lots of accounts join in a short time, the bot raises the server\'s verification level, times out the new accounts, and alerts mods. It goes back to normal by itself.',
    needs: 'Needs Server Members Intent in the Discord Developer Portal, and Manage Server and Timeout Members for the bot. Restart the bot after switching this on.',
    commands: ['raid'],
    defaults: { joins: 10, seconds: 60, lockMinutes: 30, timeoutNew: true, alertChannelId: '' },
    fields: [
      { key: 'joins', type: 'number', min: 3, max: 200, label: 'Lock down after this many joins…' },
      { key: 'seconds', type: 'number', min: 10, max: 3600, label: '…within this many seconds' },
      { key: 'lockMinutes', type: 'number', min: 5, max: 1440, label: 'Stay locked for this many minutes' },
      { key: 'timeoutNew', type: 'toggle', label: 'Time out accounts that join during a lockdown' },
      { key: 'alertChannelId', type: 'channel', label: 'Alert mods here (empty = the log channel)' },
    ],
  },
  rankwatch: {
    shared: true,
    title: 'Rank watch',
    about: 'Checks the Roblox group\'s audit log and alerts you when anyone changes ranks, bans or removes members on the Roblox website instead of through the bot. A sudden burst might mean a hacked account.',
    needs: 'The bot\'s Roblox account needs permission to view the group audit log.',
    commands: [],
    defaults: { channelId: '', ignore: '', dmOwner: true, burst: 5 },
    fields: [
      { key: 'channelId', type: 'channel', label: 'Alert here (empty = the log channel)' },
      { key: 'ignore', type: 'text', max: 300, label: 'Roblox usernames to ignore, e.g. you (comma-separated)' },
      { key: 'burst', type: 'number', min: 0, max: 100, label: 'Warn loudly if one person does this many in 10 minutes (0 = off)' },
      { key: 'dmOwner', type: 'toggle', label: 'Also DM the owner (needs the owner dashboard account linked to Discord)' },
    ],
  },
  staffneeded: {
    shared: true,
    title: '"Staff needed" ping',
    about: 'When the game is busy but few staff are in it, pings the staff who said they\'re on call (/staff oncall) and, if you pick one, a role. At most once an hour.',
    needs: 'Uses Shift attendance staff ranks. The live list of who is in the game needs GameModeration in the game.',
    commands: [],
    defaults: { channelId: '', minPlayers: 15, maxStaff: 1, roleId: '', cooldown: 60, quietFrom: '23:00', quietTo: '08:00' },
    fields: [
      { key: 'channelId', type: 'channel', label: 'Ping here', required: true },
      { key: 'minPlayers', type: 'number', min: 1, max: 500, label: 'When at least this many players are in the game…' },
      { key: 'maxStaff', type: 'number', min: 0, max: 50, label: '…and this many staff or fewer' },
      { key: 'roleId', type: 'role', label: 'Also ping this role (optional)' },
      { key: 'cooldown', type: 'number', min: 15, max: 1440, label: 'Wait at least this many minutes between pings' },
      { key: 'quietFrom', type: 'time', label: 'No pings from (UK)', optional: true },
      { key: 'quietTo', type: 'time', label: 'No pings until (UK)', optional: true },
    ],
  },
  translate: {
    shared: true,
    title: 'Translation',
    about: 'Right-click (or press and hold) any message > Apps > Translate to English. /translate turns your reply into another language. Only you see the translation.',
    needs: 'Needs a free DeepL API key: sign up at deepl.com/pro-api (Free plan), copy the key, and add DEEPL_API_KEY=your-key to settings.txt. Restart the bot.',
    commands: ['translate', 'Translate to English'],
    defaults: {},
    fields: [],
  },
  sales: {
    shared: true,
    title: 'Sales tracker',
    about: 'Counts game pass and item sales (Robux) per day, week and month, and the best sellers. Shown on the Stats page. Only the owner and admins (accounts that can manage staff accounts) see it.',
    needs: 'The bot\'s Roblox account needs permission to view the group\'s funds (Roblox group > Configure > Roles > the bot\'s rank > "View group funds").',
    commands: [],
    defaults: { dailyChannelId: '' },
    fields: [{ key: 'dailyChannelId', type: 'channel', label: 'Post yesterday\'s sales here each morning (empty = off; pick a private channel)' }],
  },
  owneralerts: {
    shared: true,
    title: 'Owner alerts',
    about: 'Sends you (the owner) a Discord DM and a phone notification whenever someone else changes settings, add-ons or staff accounts on the dashboard, or several failed logins happen.',
    needs: 'Link the owner dashboard account to your Discord (My account page). For phone notifications, turn them on in My account.',
    commands: [],
    defaults: { settings: true, accounts: true, failedLogins: 5 },
    fields: [
      { key: 'settings', type: 'toggle', label: 'Changes to settings and add-ons' },
      { key: 'accounts', type: 'toggle', label: 'Changes to staff accounts' },
      { key: 'failedLogins', type: 'number', min: 0, max: 100, label: 'Failed logins in an hour before telling you (0 = off)' },
    ],
  },
  banmessages: {
    shared: true,
    title: 'Ban messages',
    builtIn: true,
    about: 'When someone is banned from the group or the game on the dashboard, the bot tells them in a Discord DM, with how long it lasts. /groupban, /grouptempban, /gameban and /ban already do this by themselves. The message never mentions the dashboard.',
    needs: 'Only reaches people who linked their Roblox account with /verify, share a server with the bot and have their DMs open.',
    commands: [],
    defaults: { group: true, game: true, showReason: true, showWho: false, extra: '' },
    fields: [
      { key: 'group', type: 'toggle', label: 'Tell them about group bans' },
      { key: 'game', type: 'toggle', label: 'Tell them about game bans' },
      { key: 'showReason', type: 'toggle', label: 'Include the reason for group bans', help: 'The same as /groupban does. The reason for a game ban is always staff-only: they see your message to them instead.' },
      { key: 'showWho', type: 'toggle', label: 'Say which staff member banned them' },
      { key: 'extra', type: 'textarea', max: 300, label: 'Extra line at the end (optional)', help: 'For example, how to appeal.' },
    ],
  },
  bulkbans: {
    shared: true,
    title: 'Bulk bans for staff',
    about: 'Lets staff use the Bulk bans box on the Group & ranks page. While this is off, only the owner can use it.',
    needs: 'Each person also needs the Bulk actions tick-box and the matching ban tick-box (Staff accounts > Edit access).',
    commands: [],
    defaults: {},
    fields: [],
  },
  gamewatch: {
    shared: true,
    title: 'Game health check',
    about: 'Every 3 hours the bot checks each of your games: Roblox can find it, the API key can still read its data stores and bans, and (when people are playing) its servers are reporting in, so the game scripts are running. If something stops working (or works again), it posts in your log channel and DMs the owner. Nothing in the game is changed.',
    needs: 'ROBLOX_API_KEY and ROBLOX_UNIVERSE_ID in settings.txt.',
    commands: [],
    defaults: {},
    fields: [],
  },
  gamepanellog: {
    title: 'In-game panel actions in the Bot log',
    about: 'When moderators use the in-game admin panel, its webhook posts in your log channel. With this on, the bot also puts those posts in the Bot log and copies them to any "copy every log" channel (like the HR server).',
    needs: 'The AdminPanel script\'s LOG_WEBHOOK_URL must be a webhook for your log channel. Needs Message Content Intent (Discord Developer Portal > Bot). Restart the bot after switching this on.',
    commands: [],
    defaults: {},
    fields: [],
  },
  discordlogs: {
    title: 'Discord logs',
    about: 'Logs deleted and edited messages, joins and leaves, nickname and role changes, voice channel moves, and channels or roles being made or deleted.',
    needs: 'Message text needs Message Content Intent, joins/leaves and member changes need Server Members Intent (Discord Developer Portal > Bot). Restart the bot after switching this on. Pick a channel only staff can see.',
    commands: [],
    defaults: { channelId: '', messages: true, joins: true, members: true, voice: false, server: true },
    fields: [
      { key: 'channelId', type: 'channel', label: 'Log channel', required: true },
      { key: 'messages', type: 'toggle', label: 'Deleted and edited messages' },
      { key: 'joins', type: 'toggle', label: 'Joins and leaves' },
      { key: 'members', type: 'toggle', label: 'Nickname and role changes' },
      { key: 'voice', type: 'toggle', label: 'Voice channel joins and moves' },
      { key: 'server', type: 'toggle', label: 'Channels and roles made or deleted' },
    ],
  },
  wallguard: {
    shared: true,
    title: 'Group wall guard',
    about: 'Checks the Roblox group wall every few minutes and deletes scam posts (fake Roblox links, "free Robux"), the same way the scam link blocker does in Discord.',
    needs: 'The bot\'s Roblox rank needs "Delete group wall posts" (Roblox group > Configure Group > Roles).',
    commands: [],
    defaults: { channelId: '', noLinks: false, cleanOld: false },
    fields: [
      { key: 'channelId', type: 'channel', label: 'Tell mods here (empty = the log channel)' },
      { key: 'noLinks', type: 'toggle', label: 'Delete every post with a link in it, not just scams' },
      { key: 'cleanOld', type: 'toggle', label: 'Also check the posts already on the wall when switched on' },
    ],
  },
  temproles: {
    shared: true,
    title: 'Temporary ranks and roles',
    about: '/temp rank gives someone a group rank for a set time (e.g. Event Helper for 7d), then puts their old rank back. /temp role does the same for a Discord role.',
    needs: '',
    commands: ['temp'],
    defaults: {},
    fields: [],
  },
  rolepanels: {
    title: 'Role buttons',
    about: '/rolepanel posts buttons members press to get or remove roles, e.g. Game Updates, Events, Giveaways. Roles with moderator powers can\'t be added.',
    needs: 'The bot\'s role must be above the roles in Server Settings > Roles.',
    commands: ['rolepanel'],
    defaults: {},
    fields: [],
  },
  sticky: {
    title: 'Sticky messages',
    about: '/sticky set keeps a message at the bottom of a channel (e.g. rules for #trading). It moves back down after people chat.',
    needs: '',
    commands: ['sticky'],
    defaults: {},
    fields: [],
  },
  faq: {
    title: 'FAQ answers',
    about: 'When someone asks a common question, the bot answers it (at most once every 10 minutes per channel).',
    needs: 'Needs Message Content Intent (Discord Developer Portal > Bot). Restart the bot after switching this on.',
    commands: [],
    defaults: { answers: 'apply, application, join staff | You can apply to be staff with /apply!\nopen, opening + time, shift + when | Check the shift times in #shifts, or use /sessions.', channelIds: [] },
    fields: [
      { key: 'answers', type: 'textarea', max: 4000, label: 'Questions and answers (one per line)', help: 'Words to look for, separated by commas, then | then the answer. Use + for words that must all appear, e.g. "shift + when". Example:  apply, application | You can apply with /apply!' },
      { key: 'channelIds', type: 'channels', label: 'Only in these channels (empty = everywhere)', optional: true },
    ],
  },
  starboard: {
    title: 'Starboard',
    about: 'Messages that get enough ⭐ reactions are copied to a "starboard" channel, e.g. the best cafe photos.',
    needs: '',
    commands: [],
    defaults: { channelId: '', needed: 5, emoji: '⭐' },
    fields: [
      { key: 'channelId', type: 'channel', label: 'Starboard channel', required: true },
      { key: 'needed', type: 'number', min: 1, max: 100, label: 'Reactions needed' },
      { key: 'emoji', type: 'text', max: 10, label: 'Emoji' },
    ],
  },
  levels: {
    title: 'Chat levels',
    about: 'Members earn XP for chatting (once a minute, so spam doesn\'t help) and level up. /level shows yours and the top 10. Optional roles for levels.',
    needs: '',
    commands: ['level'],
    defaults: { announce: true, channelId: '', rewards: '', noXpChannelIds: [] },
    fields: [
      { key: 'announce', type: 'toggle', label: 'Announce level-ups' },
      { key: 'channelId', type: 'channel', label: 'Announce here (empty = where they chatted)' },
      { key: 'rewards', type: 'textarea', max: 1000, label: 'Roles for levels (one per line)', help: 'Level, then the role\'s exact name. Example:  5: Regular   20: Cafe Legend' },
      { key: 'noXpChannelIds', type: 'channels', label: 'No XP in these channels (e.g. spam or bot channels)', optional: true },
    ],
  },
  spamguard: {
    title: 'Spam guard',
    about: 'Removes mass pings, the same message over and over, and message floods, then times out whoever did it. Staff are never touched.',
    needs: 'Needs Message Content Intent (Discord Developer Portal > Bot), and Timeout Members and Manage Messages for the bot. Restart the bot after switching this on.',
    commands: [],
    defaults: { maxMentions: 6, repeats: 4, flood: 8, timeoutMinutes: 10, alertChannelId: '' },
    fields: [
      { key: 'maxMentions', type: 'number', min: 0, max: 50, label: 'Mentions in one message (0 = off)' },
      { key: 'repeats', type: 'number', min: 0, max: 20, label: 'Same message this many times in 30 seconds (0 = off)' },
      { key: 'flood', type: 'number', min: 0, max: 50, label: 'This many messages in 10 seconds (0 = off)' },
      { key: 'timeoutMinutes', type: 'number', min: 0, max: 10080, label: 'Time out for this many minutes (0 = just delete)' },
      { key: 'alertChannelId', type: 'channel', label: 'Tell mods here (empty = the log channel)' },
    ],
  },
  qotd: {
    title: 'Question of the day',
    about: 'Posts a fun question every day (a different one each day until all have been asked), with an optional thread for answers.',
    needs: '',
    commands: [],
    defaults: { channelId: '', time: '17:00', questions: "What's your favourite drink at the cafe?\nIf you could add one thing to the menu, what would it be?\nWhat's the best Roblox game you played this week?", thread: true, roleId: '' },
    fields: [
      { key: 'channelId', type: 'channel', label: 'Post here', required: true },
      { key: 'time', type: 'time', label: 'Time (UK)' },
      { key: 'questions', type: 'textarea', max: 20000, label: 'Questions (one per line)' },
      { key: 'thread', type: 'toggle', label: 'Start a thread for answers' },
      { key: 'roleId', type: 'role', label: 'Ping this role (optional)' },
    ],
  },
  reminders: {
    shared: true,
    title: 'Reminders',
    about: '/remindme: anyone can ask the bot to DM them a reminder later, e.g. "in 2h: host the training".',
    needs: '',
    commands: ['remindme'],
    defaults: {},
    fields: [],
  },
  channelhours: {
    title: 'Channel opening hours',
    about: '/channelhours set opens and closes a channel at set times each day, e.g. #applications open 18:00 to 21:00.',
    needs: 'The bot needs Manage Channels.',
    commands: ['channelhours'],
    defaults: {},
    fields: [],
  },
  ticketnudge: {
    shared: true,
    title: 'Ticket reminders',
    about: 'If a ticket has been waiting for a staff reply for too long, the bot pings staff in the ticket.',
    needs: 'Uses the Tickets add-on.',
    commands: [],
    defaults: { hours: 6, roleId: '' },
    fields: [
      { key: 'hours', type: 'number', min: 1, max: 168, label: 'Remind after this many hours without a staff reply' },
      { key: 'roleId', type: 'role', label: 'Ping this role (optional)' },
    ],
  },
  shiftboard: {
    title: 'Upcoming shifts board',
    about: 'One message in a channel that always shows the next 7 days of shifts and trainings, who has claimed each spot, and which spots are still open.',
    needs: '',
    commands: [],
    defaults: { channelId: '' },
    fields: [{ key: 'channelId', type: 'channel', label: 'Channel for the board', required: true }],
  },
  statchannels: {
    title: 'Stat channels',
    about: 'Channels whose names show live numbers: Discord members, Roblox group members and server boosts. Updated every 10 minutes.',
    needs: 'Make voice channels nobody can join (deny Connect for @everyone), then pick them here. The bot needs Manage Channels.',
    commands: [],
    defaults: { membersChannelId: '', membersFormat: '👥 Members: {count}', groupChannelId: '', groupFormat: '🎮 Group: {count}', boostsChannelId: '', boostsFormat: '💜 Boosts: {count}' },
    fields: [
      { key: 'membersChannelId', type: 'channel', label: 'Discord members channel (optional)' },
      { key: 'membersFormat', type: 'text', max: 90, label: 'Name' },
      { key: 'groupChannelId', type: 'channel', label: 'Group members channel (optional)' },
      { key: 'groupFormat', type: 'text', max: 90, label: 'Name' },
      { key: 'boostsChannelId', type: 'channel', label: 'Boosts channel (optional)' },
      { key: 'boostsFormat', type: 'text', max: 90, label: 'Name' },
    ],
  },
  doublepoints: {
    shared: true,
    title: 'Points boosts',
    about: 'Double (or more) points at set times, e.g. Saturday evenings. Announced in Discord and the game. /doublepoints starts a one-off boost.',
    needs: 'The game needs the latest PointsAndRanks script (it reads the boost).',
    commands: ['doublepoints'],
    defaults: { schedule: '', channelId: '', roleId: '' },
    fields: [
      { key: 'schedule', type: 'textarea', max: 1000, label: 'When (one per line, UK time)', help: 'Days, times and the boost. Examples:  sat 18:00-22:00 x2   weekends 12:00-14:00 x1.5   every day 20:00-21:00 x2' },
      { key: 'channelId', type: 'channel', label: 'Announce here (optional)' },
      { key: 'roleId', type: 'role', label: 'Ping this role (optional)' },
    ],
  },
  weeklyreport: {
    shared: true,
    title: 'Weekly owner report',
    about: 'Every week, the owner gets a DM: group and Discord member changes, staff hours, top staff, strikes and bans, tickets, sales, the busiest dashboard accounts, and anything that needs fixing (Roblox login, game checks, backups, a second copy of the bot, a failed update).',
    needs: 'Link the owner dashboard account to your Roblox account (My account), and use /verify in Discord.',
    commands: [],
    defaults: { day: '0', time: '18:00', extraIds: '' },
    fields: [
      { key: 'day', type: 'select', label: 'Day', options: [['1', 'Monday'], ['2', 'Tuesday'], ['3', 'Wednesday'], ['4', 'Thursday'], ['5', 'Friday'], ['6', 'Saturday'], ['0', 'Sunday']] },
      { key: 'time', type: 'time', label: 'Time (UK)' },
      { key: 'extraIds', type: 'text', max: 300, label: 'Also send to these Discord user IDs (optional, comma-separated)' },
    ],
  },
  statuspage: {
    shared: true,
    title: 'Public cafe status page',
    about: 'A simple public web page anyone can open: open or quiet, players, next shifts, group members and a Discord link. It has nothing to do with the staff dashboard and doesn\'t link to it.',
    needs: 'Needs Tailscale Funnel on (like the dashboard). The address is shown on the Admin log page once this is on.',
    commands: [],
    defaults: { title: '', message: '', discordInvite: '' },
    fields: [
      { key: 'title', type: 'text', max: 60, label: 'Title (empty = the group name)' },
      { key: 'message', type: 'text', max: 200, label: 'A short message (optional)' },
      { key: 'discordInvite', type: 'text', max: 100, label: 'Discord invite link (optional, e.g. https://discord.gg/abc)' },
    ],
  },
  cases: {
    shared: true,
    title: 'Case numbers',
    about: 'Every ban, kick, strike, warning, timeout and unban gets a case number in the log channel (e.g. "Case #142"). /case 142 shows it, and /case user:name lists someone\'s cases.',
    needs: '',
    commands: ['case'],
    defaults: {},
    fields: [],
  },
  twoperson: {
    shared: true,
    title: 'Two-person approval',
    about: 'Big actions on the dashboard wait for a second person (with the same permission) to approve them on the Approvals page. Stops one hacked or angry account doing lots of damage. Requests run out after 24 hours.',
    needs: 'Covers actions on the dashboard. Switch on "Discord commands too" to also cover /groupban, /grouptempban, /gameban, /groupkick and /setrank.',
    commands: [],
    defaults: { bans: true, bulk: true, shutdown: false, kicks: false, minRank: 0, ownerToo: false, discordToo: false },
    fields: [
      { key: 'bans', type: 'toggle', label: 'Group and game bans' },
      { key: 'bulk', type: 'toggle', label: 'Bulk actions (rank, ban or unban many players, accept or decline every join request)' },
      { key: 'shutdown', type: 'toggle', label: 'Restarting all game servers' },
      { key: 'kicks', type: 'toggle', label: 'Group kicks' },
      { key: 'minRank', type: 'number', min: 0, max: 254, label: 'Ranking someone to this rank number or higher (0 = off)' },
      { key: 'ownerToo', type: 'toggle', label: 'The owner account needs approval too' },
      { key: 'discordToo', type: 'toggle', label: 'Discord commands need approval too', help: 'The same rules for /groupban, /grouptempban, /gameban, /groupkick and /setrank. The command waits for a second person on the Approvals page.' },
    ],
  },
  inactivecheck: {
    shared: true,
    title: 'Inactive staff check',
    about: 'Once a week, lists staff who have had no shifts, no orders (CafeExtras) and no Discord messages for a while. Staff on leave are left out.',
    needs: 'Discord messages are only counted from when this is switched on.',
    commands: [],
    defaults: { channelId: '', day: '1', time: '18:00', days: 14, minRank: 0, dmThem: false },
    fields: [
      { key: 'channelId', type: 'channel', label: 'Post the list here (empty = the managers channel or log channel)' },
      { key: 'day', type: 'select', label: 'Day', options: DAYS },
      { key: 'time', type: 'time', label: 'Time (UK)' },
      { key: 'days', type: 'number', min: 3, max: 90, label: 'Inactive after this many days' },
      { key: 'minRank', type: 'number', min: 0, max: 254, label: 'Only check staff at this rank number or higher (0 = all staff)' },
      { key: 'dmThem', type: 'toggle', label: 'Also send them a friendly "we miss you" DM' },
    ],
  },
  promosuggest: {
    shared: true,
    title: 'Promotion suggestions',
    about: 'Once a week, finds staff who meet everything on their next-rank checklist (Staff care add-on) and adds a promotion request for each. You still approve or deny them.',
    needs: 'Needs the Staff care add-on with rank requirements filled in.',
    commands: [],
    defaults: { channelId: '', day: '1', time: '18:30' },
    fields: [
      { key: 'channelId', type: 'channel', label: 'Post who is ready here (empty = the managers channel or log channel)' },
      { key: 'day', type: 'select', label: 'Day', options: DAYS },
      { key: 'time', type: 'time', label: 'Time (UK)' },
    ],
  },
  computerhealth: {
    shared: true,
    title: 'Mac Mini health',
    about: 'Tells you (log channel and a DM) when the Mac Mini is low on disk space, when the bot keeps crashing and restarting, or when copying backups to iCloud fails.',
    needs: '',
    commands: [],
    defaults: { diskGb: 5 },
    fields: [{ key: 'diskGb', type: 'number', min: 0, max: 500, label: 'Warn when free disk space is below this many GB (0 = off)' }],
  },
  advent: {
    shared: true,
    title: 'Advent calendar',
    about: 'A message with a button to open a door each day (1 to 24 December). Each door gives cafe points, with a bigger prize on the last day and a bonus for opening every door.',
    needs: 'People need to have used /verify. Points need ROBLOX_API_KEY and the PointsAndRanks game script.',
    commands: [],
    defaults: { channelId: '', month: 12, firstDay: 1, lastDay: 24, points: 10, lastDayPoints: 50, allDoorsBonus: 100 },
    fields: [
      { key: 'channelId', type: 'channel', label: 'Channel for the calendar', required: true },
      { key: 'points', type: 'number', min: 0, max: 10000, label: 'Cafe points per door' },
      { key: 'lastDayPoints', type: 'number', min: 0, max: 100000, label: 'Cafe points for the last door' },
      { key: 'allDoorsBonus', type: 'number', min: 0, max: 100000, label: 'Bonus for opening every door' },
      { key: 'firstDay', type: 'number', min: 1, max: 31, label: 'First door (day of the month)' },
      { key: 'lastDay', type: 'number', min: 1, max: 31, label: 'Last door (day of the month)' },
      { key: 'month', type: 'number', min: 1, max: 12, label: 'Month (12 = December)' },
    ],
  },
  specials: {
    shared: true,
    title: 'Specials board',
    about: 'Set today\'s specials on the Games & servers page. They show on a board in the game (a part called SpecialsBoard) and in a Discord message that updates itself.',
    needs: 'Needs ROBLOX_API_KEY and the newest CafeExtras game script.',
    commands: [],
    defaults: { channelId: '' },
    fields: [{ key: 'channelId', type: 'channel', label: 'Show the specials in this channel (optional)' }],
  },
  partners: {
    shared: true,
    title: 'Partnerships',
    about: 'Keep your partner groups and servers on the Partners page. The bot posts their ads on a schedule and reminds you before a partnership is due for renewal.',
    needs: '',
    commands: [],
    defaults: { channelId: '', reminderChannelId: '', remindDays: 3 },
    fields: [
      { key: 'channelId', type: 'channel', label: 'Post partner ads here' },
      { key: 'reminderChannelId', type: 'channel', label: 'Renewal reminders here (empty = the log channel)' },
      { key: 'remindDays', type: 'number', min: 1, max: 30, label: 'Remind this many days before renewal' },
    ],
  },
  gate: {
    title: 'New member check',
    about: 'New members press a button and answer an easy sum before they get the member role. Keeps bot accounts out. Can remove people who never finish it.',
    needs: 'Make a role (e.g. Member) and set your channels so only that role can see them. Leave one channel everyone can see, and pick it below. Needs Server Members Intent (Discord Developer Portal > Bot) and a restart.',
    commands: [],
    defaults: { channelId: '', roleId: '', kickHours: 0 },
    fields: [
      { key: 'channelId', type: 'channel', label: 'Channel for the check (everyone can see it)', required: true },
      { key: 'roleId', type: 'role', label: 'Role to give when they pass', required: true },
      { key: 'kickHours', type: 'number', min: 0, max: 168, label: 'Remove people who have not passed after this many hours (0 = never)' },
    ],
  },
  bugs: {
    shared: true,
    title: 'Bug reports',
    about: 'Players report bugs with /bug (with an optional screenshot). Reports go to your staff channel with Fixed and Close buttons, and to the Bug reports page here.',
    needs: '',
    commands: ['bug'],
    defaults: { channelId: '', dmFixed: true },
    fields: [
      { key: 'channelId', type: 'channel', label: 'Staff channel for bug reports', required: true },
      { key: 'dmFixed', type: 'toggle', label: 'DM the reporter when their bug is fixed' },
    ],
  },
  modmail: {
    shared: true,
    title: 'Modmail',
    about: 'Members DM the bot to talk to staff privately. Each conversation gets its own staff channel; whatever staff type there is sent back to them as a DM (start a message with = for a staff-only note).',
    needs: 'Needs Message Content Intent (Discord Developer Portal > Bot) and a restart. The bot needs Manage Channels.',
    commands: [],
    defaults: { categoryId: '', roleId: '', staffRoleIds: [], anonymous: false },
    fields: [
      { key: 'categoryId', type: 'category', label: 'Category for modmail channels', required: true },
      { key: 'staffRoleIds', type: 'roles', label: 'Staff who can see modmail (empty = your mod and ranking roles)' },
      { key: 'roleId', type: 'role', label: 'Ping this role for new modmail (optional)' },
      { key: 'anonymous', type: 'toggle', label: 'Replies show as "Staff team" instead of the staff member\'s name' },
    ],
  },
  restarts: {
    shared: true,
    title: 'Scheduled restarts',
    about: 'Book game server restarts on the Games & servers page (once, daily or weekly). Players get warnings in the game 10, 5 and 1 minutes before, then the usual countdown.',
    needs: 'Needs ROBLOX_API_KEY and the GameModeration game script.',
    commands: [],
    defaults: { discordChannelId: '' },
    fields: [{ key: 'discordChannelId', type: 'channel', label: 'Also say it in this Discord channel 10 minutes before (optional)' }],
  },
  stafflock: {
    shared: true,
    title: 'Staff-only mode',
    about: '/gamelock on (or the button on Games & servers) lets only staff join the game, e.g. for training or fixing something. /gamelock off opens it again.',
    needs: 'Needs ROBLOX_API_KEY and the newest GameModeration game script.',
    commands: ['gamelock'],
    defaults: { minRank: 0, kickNow: true, message: '' },
    fields: [
      { key: 'minRank', type: 'number', min: 0, max: 255, label: 'Lowest rank number that can join while locked', required: true },
      { key: 'kickNow', type: 'toggle', label: 'Send customers already in the game out when it locks' },
      { key: 'message', type: 'text', max: 150, label: 'What customers see (optional)' },
    ],
  },
  appeals: {
    shared: true,
    title: 'Ban appeals',
    about: 'Members appeal a ban with /appeal or the buttons in an appeals channel. Each appeal goes to your staff channel with Accept and Deny buttons, and to the Ban appeals page here. Deciding in either place updates both, unbans them (if ticked below) and DMs them the answer.',
    needs: 'Game and group appeals need the person to have linked their Roblox account with /verify. Game unbans need ROBLOX_API_KEY.',
    commands: ['appeal'],
    defaults: { channelId: '', panelChannelId: '', roleId: '', allowGame: true, allowGroup: true, allowDiscord: false, autoUnban: true, cooldownDays: 14 },
    fields: [
      { key: 'channelId', type: 'channel', label: 'Staff channel for new appeals' },
      { key: 'roleId', type: 'role', label: 'Ping this role for new appeals (optional)' },
      { key: 'panelChannelId', type: 'channel', label: 'Post an "Appeal a ban" message with buttons here (optional)' },
      { key: 'allowGame', type: 'toggle', label: 'Allow game ban appeals' },
      { key: 'allowGroup', type: 'toggle', label: 'Allow group ban appeals' },
      { key: 'allowDiscord', type: 'toggle', label: 'Allow Discord server ban appeals', help: 'Banned people can only appeal from another server the bot is in (for example an appeals server added on the Servers page).' },
      { key: 'autoUnban', type: 'toggle', label: 'Unban them automatically when an appeal is accepted' },
      { key: 'cooldownDays', type: 'number', min: 0, max: 365, label: 'After a denied appeal, wait this many days before they can appeal again' },
    ],
  },
  livecafe: {
    shared: true,
    title: 'Live cafe board and waiting alerts',
    about: 'A Discord message that updates every minute: players and staff in each server, orders each staff member has done this shift, and orders waiting. Pings staff when customers have waited too long.',
    needs: 'Needs the CafeExtras script in your games, and ROBLOX_API_KEY with data store access.',
    commands: [],
    defaults: { channelId: '', alertChannelId: '', roleId: '', cooldown: 20 },
    fields: [
      { key: 'channelId', type: 'channel', label: 'Live board channel (optional)' },
      { key: 'alertChannelId', type: 'channel', label: '"Customers waiting" alerts here (optional)' },
      { key: 'roleId', type: 'role', label: 'Also ping this role (on-call staff are always pinged)' },
      { key: 'cooldown', type: 'number', min: 5, max: 240, label: 'Wait at least this many minutes between alerts' },
    ],
  },
  privacy: {
    shared: true,
    title: 'My data',
    about: '/mydata shows members what the bot keeps about them, with a button to delete the optional bits (birthday, chat level, reviews, reminders, staff directory details). Moderation records are kept.',
    needs: '',
    commands: ['mydata'],
    defaults: {},
    fields: [],
  },
  dailyreport: {
    shared: true,
    title: 'Daily cafe report',
    about: 'Every morning, posts yesterday\'s numbers in a staff channel: orders, most players at once, busiest hour, average rating, top staff, order mistakes logged and progress on your goals. Orders, hours and ratings need the CafeStats game script.',
    needs: 'Put CafeStats in your cafe game for the order numbers (see the game files).',
    commands: [],
    defaults: { channelId: '', time: '09:00' },
    fields: [
      { key: 'channelId', type: 'channel', label: 'Post in', required: true },
      { key: 'time', type: 'time', label: 'Time (UK)' },
    ],
  },
  modalerts: {
    shared: true,
    title: 'Moderation alerts',
    about: 'Posts a message when a temporary ban (group or game) ends within a day, so staff can check it, and when a player gets 3 or more warnings, kicks, bans or strikes in 30 days.',
    needs: '',
    commands: [],
    defaults: { channelId: '', banReminders: true, repeatOffenders: true, min: 3 },
    fields: [
      { key: 'channelId', type: 'channel', label: 'Post in (empty = the log channel)' },
      { key: 'banReminders', type: 'toggle', label: 'Ban ending reminders' },
      { key: 'repeatOffenders', type: 'toggle', label: 'Repeat offender alerts' },
      { key: 'min', type: 'number', min: 2, max: 20, label: 'Repeat offender: how many in 30 days' },
    ],
  },
  playerhistory: {
    shared: true,
    title: 'Player count history',
    about: 'Every 10 minutes, notes how many people are in each of your games, for the player chart and busiest hours on the Cafe page (kept for 30 days). Once a day, also notes your group and Discord member counts for the growth chart on the Analytics page.',
    needs: 'GameModeration in each game.',
    commands: [],
    defaults: {},
    fields: [],
  },
  health: {
    shared: true, // one setting for every Discord server
    title: 'Health alerts',
    builtIn: true,
    about: 'Checks every 15 minutes that the Roblox cookie and API key still work (and the key\'s group access, if you gave it some). If one stops (or starts working again), it posts in your log channel (and the Bot log and any "copy every log" channel), DMs the owner and the people below, and sends the owner a phone notification if they\'ve switched those on.',
    needs: '',
    commands: [],
    defaults: { dmIds: '', dmOwner: true },
    fields: [
      { key: 'dmOwner', type: 'toggle', label: 'DM the owner too', help: 'Uses the Discord account linked to the owner login.' },
      { key: 'dmIds', type: 'text', max: 200, label: 'Discord user IDs to DM (optional)', help: 'Right-click your name > Copy User ID. Separate several with commas.' },
    ],
  },
};

const SNOWFLAKE = /^\d{15,25}$/;

function clean(def, key, value) {
  const f = def.fields.find((x) => x.key === key);
  if (!f) throw new UserError(`Unknown setting "${key}".`);
  const label = f.label.replace(/\s*\(.*\)$/, '');
  switch (f.type) {
    case 'toggle':
      return value === true || value === 'true';
    case 'channel':
    case 'category':
    case 'role': {
      const v = String(value || '').trim();
      if (v && !SNOWFLAKE.test(v)) throw new UserError(`${label}: pick one from the list.`);
      return v;
    }
    case 'roles':
    case 'channels': {
      const list = (Array.isArray(value) ? value : String(value || '').split(',')).map((x) => String(x).trim()).filter(Boolean);
      if (list.some((x) => !SNOWFLAKE.test(x))) throw new UserError(`${label}: pick ${f.type} from the list.`);
      return [...new Set(list)].slice(0, f.type === 'channels' ? 50 : 20);
    }
    case 'number': {
      const n = Number(value);
      if (!Number.isInteger(n) || n < f.min || n > f.max) throw new UserError(`${label} must be a whole number from ${f.min} to ${f.max}.`);
      return n;
    }
    case 'text':
    case 'textarea': {
      const v = String(value ?? '').replace(f.type === 'text' ? /\s+/g : /\r/g, f.type === 'text' ? ' ' : '').trim();
      if (v.length > (f.max || 200)) throw new UserError(`${label} can be up to ${f.max || 200} characters.`);
      return v;
    }
    case 'select': {
      const v = String(value);
      if (!f.options.some(([k]) => k === v)) throw new UserError(`${label}: pick one of the options.`);
      return v;
    }
    case 'time': {
      const v = String(value || '').trim();
      if (!v && f.optional) return '';
      if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(v)) throw new UserError(`${label} should look like 18:00.`);
      return v;
    }
    case 'rolemap': {
      const out = {};
      for (const [rank, role] of Object.entries(value && typeof value === 'object' ? value : {})) {
        const r = Number(rank);
        const id = String(role || '').trim();
        if (!id) continue;
        if (!Number.isInteger(r) || r < 0 || r > 255 || !SNOWFLAKE.test(id)) throw new UserError(`${label}: pick roles from the list.`);
        out[String(r)] = id;
      }
      return out;
    }
    case 'lines': {
      const list = (Array.isArray(value) ? value : String(value || '').split('\n')).map((x) => String(x).replace(/\s+/g, ' ').trim()).filter(Boolean);
      if (!list.length) throw new UserError(`${label}: add at least one.`);
      if (list.length > f.max) throw new UserError(`${label}: up to ${f.max}.`);
      const long = list.find((x) => x.length > f.maxLength);
      if (long) throw new UserError(`"${long.slice(0, 30)}…" is too long. Discord allows ${f.maxLength} characters for each question.`);
      return list;
    }
    default:
      throw new UserError(`Unknown setting type for "${key}".`);
  }
}

/** The add-on with that name (v52: only real ones, so an odd name can't reach JavaScript's own things). */
const defOf = (name) => (Object.prototype.hasOwnProperty.call(ADDONS, name) ? ADDONS[name] : undefined);

class AddonStore {
  constructor(file = path.join(DATA_DIR, 'addons.json')) {
    this.file = file;
    const saved = readJson(file, {});
    this.data = saved && typeof saved === 'object' && !Array.isArray(saved) ? saved : {};
  }

  save() {
    writeJson(this.file, this.data);
  }

  enabled(name) {
    const def = defOf(name);
    if (!def) return false;
    const saved = this.data[name];
    if (saved && typeof saved.enabled === 'boolean') return saved.enabled;
    return Boolean(def.builtIn); // built-in ones start on, add-ons start off
  }

  settings(name) {
    const def = defOf(name);
    if (!def) return {};
    const saved = (this.data[name] && this.data[name].settings) || {};
    return { ...JSON.parse(JSON.stringify(def.defaults)), ...saved };
  }

  /** Changes an add-on. patch = { enabled?, settings? }. Returns { enabled, settings }. */
  update(name, { enabled, settings } = {}) {
    const def = defOf(name);
    if (!def) throw new UserError('That add-on does not exist.');
    const next = this.settings(name);
    if (settings && typeof settings === 'object') {
      for (const [key, value] of Object.entries(settings)) next[key] = clean(def, key, value);
    }
    const on = typeof enabled === 'boolean' ? enabled : this.enabled(name);
    if (on) {
      const missing = def.fields.find((f) => f.required && !next[f.key]);
      if (missing) throw new UserError(`${def.title}: set "${missing.label}" before turning it on.`);
    }
    this.data[name] = { enabled: on, settings: next };
    this.save();
    return { enabled: on, settings: next };
  }
}

/**
 * Add-on settings for an extra Discord server. Shared add-ons (attendance, shift points,
 * backups, health) always use the main server's settings.
 */
class ServerAddonStore extends AddonStore {
  constructor(file, main) {
    super(file);
    this.main = main;
  }

  enabled(name) {
    const def = defOf(name);
    if (def && def.shared) return this.main.enabled(name);
    if (!def) return false;
    const saved = this.data[name];
    return Boolean(saved && saved.enabled === true); // extra servers start with everything off
  }

  settings(name) {
    const def = defOf(name);
    if (def && def.shared) return this.main.settings(name);
    return super.settings(name);
  }

  update(name, patch) {
    const def = defOf(name);
    if (def && def.shared) throw new UserError(`${def.title} is shared by all your servers. Change it with the main server picked.`);
    return super.update(name, patch);
  }
}

/** Which add-on a slash command belongs to, if any. */
function addonOfCommand(commandName) {
  for (const [name, def] of Object.entries(ADDONS)) if (def.commands.includes(commandName)) return name;
  return null;
}

module.exports = { ADDONS, AddonStore, ServerAddonStore, addonOfCommand, DAYS };
