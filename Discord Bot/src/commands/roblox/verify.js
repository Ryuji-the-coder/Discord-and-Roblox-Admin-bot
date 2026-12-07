'use strict';

const { ActionRowBuilder, ButtonBuilder, ButtonStyle, ComponentType, SlashCommandBuilder, InteractionContextType, MessageFlags } = require('discord.js');
const { findUser } = require('../../robloxActions');
const { UserError } = require('../../errors');
const { COLORS, embed, robloxName, sendLog } = require('../../util');

const { makeCode, codeIsInProfile } = require('../../robloxProof');

const WAIT_MS = 10 * 60_000;

module.exports = {
  access: 'everyone',
  data: new SlashCommandBuilder()
    .setName('verify')
    .setDescription('Link your Discord account to your Roblox account')
    .setContexts(InteractionContextType.Guild)
    .addStringOption((o) => o.setName('username').setDescription('Your Roblox username').setRequired(true).setMaxLength(40)),

  async execute(interaction, ctx) {
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    const user = await findUser(ctx, interaction.options.getString('username', true));
    await require('../../addons/altCheck').checkRobloxAge(ctx, user.id); // New account warnings add-on (if on)

    const takenBy = ctx.links.findByRoblox(user.id);
    if (takenBy && takenBy !== interaction.user.id) {
      throw new UserError(`${robloxName(user)} is already linked to a different Discord account. Ask a moderator to run /unverify on that account first.`);
    }

    const code = makeCode();
    const row = new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId('check').setLabel("I've added it").setStyle(ButtonStyle.Success),
      new ButtonBuilder().setCustomId('cancel').setLabel('Cancel').setStyle(ButtonStyle.Secondary),
    );
    const steps = [
      `You're linking to ${robloxName(user)}.`,
      '',
      '**1.** On roblox.com, log in as that account and open your **Profile**.',
      '**2.** Click the pencil next to **About**, paste this code anywhere in it, and click **Save**:',
      `\`\`\`\n${code}\n\`\`\``,
      "**3.** Come back here and click **I've added it**.",
      '',
      'You can delete the code from your profile once you are linked. This expires in 10 minutes.',
    ].join('\n');
    const message = await interaction.editReply({ embeds: [embed(COLORS.info, 'Link your Roblox account', steps)], components: [row] });

    const deadline = Date.now() + WAIT_MS;
    for (let attempt = 0; attempt < 20 && Date.now() < deadline; attempt++) {
      let click;
      try {
        click = await message.awaitMessageComponent({ componentType: ComponentType.Button, time: deadline - Date.now() });
      } catch {
        break;
      }
      await click.deferUpdate();
      if (click.customId === 'cancel') {
        await interaction.editReply({ embeds: [embed(COLORS.neutral, 'Cancelled', 'Nothing was linked.')], components: [] });
        return;
      }

      if (!(await codeIsInProfile(ctx, user.id, code))) {
        await interaction.editReply({
          embeds: [embed(COLORS.warn, "Code not found yet", `${steps}\n\n**I can't see the code in that profile's About yet.** Check it saved, wait a few seconds, then click **I've added it** again.`)],
          components: [row],
        });
        continue;
      }

      await require('../../plus').safety.checkReverify(ctx, interaction.client, interaction.user.id, user); // ban dodging check (New account warnings add-on)
      ctx.links.set(interaction.user.id, { robloxId: user.id, name: user.name });
      // Role sync add-on: give their rank's Discord role straight away
      let roles = '';
      if (ctx.addons && ctx.servers) {
        // Role sync add-on: roles in every server where it's on (e.g. a main server and an HR server)
        const { syncEverywhere } = require('../../addons/roleSync');
        const all = await syncEverywhere(ctx, interaction.client, interaction.user.id).catch(() => []);
        const done = all.filter((r) => r.added.length || r.nickname);
        if (done.length) roles = `\nYour roles were updated for your rank (${done[0].rankName})${done.map((r) => (r.added.length ? `\n• ${r.guild}: ${r.added.join(', ')}` : '')).join('')}`;
      } else if (ctx.addons && ctx.addons.enabled('rolesync')) {
        const { syncMember } = require('../../addons/roleSync');
        const r = await syncMember(ctx, interaction.guild, interaction.user.id).catch(() => null);
        if (r && (r.added.length || r.nickname)) roles = `\nYour roles were updated for your rank (${r.rankName})${r.added.length ? `: ${r.added.join(', ')}` : ''}.`;
      }
      await interaction.editReply({
        embeds: [embed(COLORS.ok, 'Linked', `Your Discord account is now linked to ${robloxName(user)}. You can remove the code from your profile.${roles}`)],
        components: [],
      });
      await sendLog(ctx, interaction, { action: 'Accounts linked', target: `${robloxName(user)}\nID ${user.id}`, details: `<@${interaction.user.id}> verified as this Roblox account`, color: COLORS.ok });
      return;
    }
    await interaction.editReply({ embeds: [embed(COLORS.neutral, 'Timed out', 'Nothing was linked. Run /verify again when you are ready.')], components: [] }).catch(() => {});
  },
};
