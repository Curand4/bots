require('dotenv').config();
const { 
  Client, 
  GatewayIntentBits, 
  Partials, 
  ActionRowBuilder, 
  StringSelectMenuBuilder, 
  ButtonBuilder, 
  ButtonStyle,
  PermissionsBitField,
  ModalBuilder,
  TextInputBuilder,
  TextInputStyle,
  InteractionType
} = require('discord.js');

const config = require('./config');

const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMessages,
    GatewayIntentBits.MessageContent,
    GatewayIntentBits.GuildMembers
  ],
  partials: [Partials.Channel]
});

// Map para armazenar a mensagem de resposta staff de cada canal
const staffReplyMessages = new Map();

client.once('ready', async () => {
  console.log(`✅ Bot logado como ${client.user.tag}`);

  try {
    const guild = await client.guilds.fetch(process.env.GUILD_ID);
    
    // Verificar categoria
    const category = guild.channels.cache.get(process.env.CATEGORY_ID);
    if (!category || category.type !== 4) {
      console.error('❌ Categoria de tickets inválida ou não encontrada.');
      return;
    }

    // Verificar canal do menu
    const ticketMenuChannel = guild.channels.cache.get(process.env.TICKET_MENU_CHANNEL_ID);
    if (!ticketMenuChannel) {
      console.error('❌ Canal do menu de tickets não encontrado.');
      return;
    }

    // Limpar mensagens antigas do bot (apenas no canal de menu)
    try {
      const messages = await ticketMenuChannel.messages.fetch({ limit: 50 });
      const botMessages = messages.filter(m => m.author.id === client.user.id);
      
      if (botMessages.size > 0) {
        await ticketMenuChannel.bulkDelete(botMessages);
        console.log(`🗑️ ${botMessages.size} mensagens antigas deletadas`);
      }
    } catch (error) {
      console.log('⚠️ Não foi possível deletar mensagens antigas (pode ser devido a permissões ou idade das mensagens)');
    }

    // Criar o menu de seleção
    const selectMenu = new StringSelectMenuBuilder()
      .setCustomId('select_ticket_type')
      .setPlaceholder('Selecione o tipo de ticket')
      .addOptions(config.ticketTypes.map(t => ({
        label: t.label,
        value: t.value
      })));

    const row = new ActionRowBuilder().addComponents(selectMenu);

    // Enviar mensagem com o menu
    await ticketMenuChannel.send({
      content: '📬 **Bem-vindo ao suporte da IMAGINE!**\n\nPara que possamos te ajudar da melhor forma possível, selecione abaixo o motivo do seu atendimento. Nossa equipe estará pronta para te responder o mais rápido possível! 💬👇',
      components: [row]
    });

    console.log('✅ Menu de tickets configurado com sucesso!');
  } catch (error) {
    console.error('❌ Erro ao configurar o bot:', error);
  }
});

// Função para enviar/atualizar a mensagem de resposta staff
async function sendOrUpdateStaffReplyMessage(channel) {
  // Buscar e deletar TODAS as mensagens do bot que contenham o botão staff
  try {
    const messages = await channel.messages.fetch({ limit: 50 });
    const botMessagesWithStaffButton = messages.filter(m => 
      m.author.id === client.user.id && 
      m.components.length > 0 &&
      m.components.some(row => 
        row.components.some(component => 
          component.customId === 'staff_reply_button'
        )
      )
    );
    
    // Deletar todas as mensagens com botão staff encontradas
    for (const [_, msg] of botMessagesWithStaffButton) {
      await msg.delete().catch(() => {});
    }
    
    // Também tentar deletar pela referência do Map (caso exista)
    const previousMessageId = staffReplyMessages.get(channel.id);
    if (previousMessageId && !botMessagesWithStaffButton.has(previousMessageId)) {
      try {
        const previousMessage = await channel.messages.fetch(previousMessageId);
        await previousMessage.delete();
      } catch (error) {
        // Mensagem já foi deletada ou não existe mais
      }
    }
  } catch (error) {
    // Erro ao buscar mensagens, continuar mesmo assim
  }

  // Criar botão de resposta staff
  const staffButton = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId('staff_reply_button')
      .setLabel('!')
      .setStyle(ButtonStyle.Success)
  );

  // Enviar nova mensagem
  const message = await channel.send({
    content: '\u200B', // Zero-width space (invisível)
    components: [staffButton]
  });

  // Salvar ID da nova mensagem
  staffReplyMessages.set(channel.id, message.id);
}

client.on('interactionCreate', async interaction => {
  try {
    // Menu de seleção de tipo de ticket
    if (interaction.isStringSelectMenu() && interaction.customId === 'select_ticket_type') {
      const guild = interaction.guild;
      const member = interaction.member;
      const ticketTypeValue = interaction.values[0];
      const ticketType = config.ticketTypes.find(t => t.value === ticketTypeValue);

      if (!ticketType) {
        return interaction.reply({ content: '❌ Tipo de ticket inválido.', ephemeral: true });
      }

      // Verificar se usuário já tem ticket aberto
      const existingChannel = guild.channels.cache.find(ch => 
        ch.parentId === process.env.CATEGORY_ID && 
        ch.name.startsWith(`${config.TICKET_CHANNEL_PREFIX}-${ticketType.value}-${member.user.username.toLowerCase()}`)
      );

      if (existingChannel) {
        return interaction.reply({ 
          content: `❌ Você já tem um ticket aberto: <#${existingChannel.id}>`, 
          ephemeral: true 
        });
      }

      // Verificar se o usuário tem cargo staff para criar tickets administrativos
      if (ticketType.value === 'admin' && !member.roles.cache.has(process.env.STAFF_ROLE_ID)) {
        return interaction.reply({ 
          content: '❌ Apenas membros da staff podem criar tickets administrativos.', 
          ephemeral: true 
        });
      }

      // Criar canal do ticket
      const channelName = `${config.TICKET_CHANNEL_PREFIX}-${ticketType.value}-${member.user.username}`.toLowerCase().slice(0, 100);
      
      const channel = await guild.channels.create({
        name: channelName,
        type: 0, // Text channel
        parent: process.env.CATEGORY_ID,
        topic: `ticket_owner:${member.id}`,
        permissionOverwrites: [
          {
            id: guild.roles.everyone,
            deny: [PermissionsBitField.Flags.ViewChannel]
          },
          {
            id: member.id,
            allow: [
              PermissionsBitField.Flags.ViewChannel,
              PermissionsBitField.Flags.SendMessages,
              PermissionsBitField.Flags.ReadMessageHistory,
              PermissionsBitField.Flags.AttachFiles,
              PermissionsBitField.Flags.EmbedLinks
            ]
          },
          {
            id: process.env.STAFF_ROLE_ID,
            allow: [
              PermissionsBitField.Flags.ViewChannel,
              PermissionsBitField.Flags.SendMessages,
              PermissionsBitField.Flags.ReadMessageHistory,
              PermissionsBitField.Flags.ManageMessages,
              PermissionsBitField.Flags.AttachFiles,
              PermissionsBitField.Flags.EmbedLinks,
              PermissionsBitField.Flags.ManageChannels
            ]
          },
          {
            id: client.user.id,
            allow: [
              PermissionsBitField.Flags.ViewChannel,
              PermissionsBitField.Flags.SendMessages,
              PermissionsBitField.Flags.ReadMessageHistory,
              PermissionsBitField.Flags.EmbedLinks,
              PermissionsBitField.Flags.AttachFiles
            ]
          }
        ]
      });

      // Criar botões do ticket
      const buttons = new ActionRowBuilder().addComponents(
        new ButtonBuilder()
          .setCustomId(config.BUTTONS.POKE)
          .setLabel('🔔 Poke')
          .setStyle(ButtonStyle.Secondary),
        new ButtonBuilder()
          .setCustomId(config.BUTTONS.CLOSE)
          .setLabel('🔒 Finalizar Ticket')
          .setStyle(ButtonStyle.Danger),
        new ButtonBuilder()
          .setCustomId(config.BUTTONS.ADD_USER)
          .setLabel('➕ Adicionar Usuário')
          .setStyle(ButtonStyle.Primary),
        new ButtonBuilder()
          .setCustomId(config.BUTTONS.REMOVE_USER)
          .setLabel('➖ Remover Usuário')
          .setStyle(ButtonStyle.Secondary)
      );

      // Enviar mensagem inicial no canal do ticket
      await channel.send({
        content: `📨 **Ticket de ${ticketType.label}**\n\nOlá ${member}, seu ticket foi criado com sucesso!\n\n🔸 **Dono do ticket:** ${member.user.tag}\n🔸 **Tipo:** ${ticketType.label}\n🔸 **Data:** ${new Date().toLocaleString('pt-BR')}\n\nPor favor, descreva detalhadamente o motivo do seu ticket. A equipe de suporte responderá em breve.`,
        components: [buttons]
      });

      // Enviar mensagem de resposta staff (visível apenas para staff)
      await sendOrUpdateStaffReplyMessage(channel);

      // Responder ao usuário
      await interaction.reply({ 
        content: `✅ Ticket criado com sucesso: <#${channel.id}>`, 
        ephemeral: true 
      });

      // Log no canal de logs
      const logChannel = guild.channels.cache.get(process.env.LOG_CHANNEL_ID);
      if (logChannel) {
        await logChannel.send({
          content: `📥 **Novo Ticket Criado**\n👤 **Usuário:** ${member.user.tag} (${member.id})\n📋 **Tipo:** ${ticketType.label}\n🔗 **Canal:** <#${channel.id}>\n⏰ **Horário:** ${new Date().toLocaleString('pt-BR')}`
        });
      }
    }

    // Botão de resposta staff - abre o modal
    if (interaction.isButton() && interaction.customId === 'staff_reply_button') {
      // Verificar permissão
      if (!interaction.member.roles.cache.has(process.env.STAFF_ROLE_ID)) {
        return interaction.reply({ 
          content: '❌ Apenas membros da staff podem usar este botão.', 
          ephemeral: true 
        });
      }

      // Criar o modal
      const modal = new ModalBuilder()
        .setCustomId('staff_reply_modal')
        .setTitle('Responder como Bot');

      // Criar o campo de texto para a resposta
      const responseInput = new TextInputBuilder()
        .setCustomId('staff_reply_text')
        .setLabel('Mensagem de resposta')
        .setStyle(TextInputStyle.Paragraph)
        .setPlaceholder('Digite aqui a resposta que será enviada em nome do bot...')
        .setRequired(true)
        .setMaxLength(2000);

      const actionRow = new ActionRowBuilder().addComponents(responseInput);
      modal.addComponents(actionRow);

      // Mostrar o modal
      await interaction.showModal(modal);
    }

    // Submissão do modal de resposta staff
    if (interaction.type === InteractionType.ModalSubmit && interaction.customId === 'staff_reply_modal') {
      const responseText = interaction.fields.getTextInputValue('staff_reply_text');
      const channel = interaction.channel;
      const staffMember = interaction.member;

      // Enviar a mensagem em nome do bot (sem identificação do staff)
      await channel.send({
        content: responseText
      });

      // Responder com deferUpdate - fecha o modal silenciosamente
      await interaction.deferUpdate();

      // Log no canal de logs - registrando quem realmente enviou
      const logChannel = channel.guild.channels.cache.get(process.env.LOG_CHANNEL_ID);
      if (logChannel) {
        await logChannel.send({
          content: `🤖 **Resposta em nome do Bot**\n👤 **Staff:** ${staffMember.user.tag} (${staffMember.id})\n🔗 **Ticket:** <#${channel.id}>\n📝 **Conteúdo:** ${responseText.slice(0, 1000)}${responseText.length > 1000 ? '...' : ''}\n⏰ **Horário:** ${new Date().toLocaleString('pt-BR')}`
        });
      }

      // Atualizar a mensagem de resposta staff para o final novamente
      await sendOrUpdateStaffReplyMessage(channel);
    }

    // Botões do ticket
    if (interaction.isButton()) {
      const guild = interaction.guild;
      const member = interaction.member;
      const channel = interaction.channel;

      // Verificar se é um canal de ticket
      if (!channel.parentId === process.env.CATEGORY_ID) {
        return;
      }

      // Botão Poke
      if (interaction.customId === config.BUTTONS.POKE) {
        // Verificar permissão
        if (!member.roles.cache.has(process.env.STAFF_ROLE_ID)) {
          return interaction.reply({ content: '❌ Apenas membros da staff podem usar este botão.', ephemeral: true });
        }

        const ownerId = channel.topic?.split(':')[1];
        if (!ownerId) {
          return interaction.reply({ content: '❌ Não foi possível identificar o dono do ticket.', ephemeral: true });
        }

        try {
          const owner = await guild.members.fetch(ownerId);
          await owner.send({
            content: `🔔 **Poke da Equipe IMAGINE**\n\nVocê recebeu um alerta da equipe em seu ticket!\n🔗 **Ticket:** <#${channel.id}>\n📅 **Horário:** ${new Date().toLocaleString('pt-BR')}\n\nPor favor, verifique seu ticket assim que possível.`
          });
          await interaction.reply({ content: `✅ Poke enviado para ${owner.user.tag} via DM.`, ephemeral: true });
        } catch (error) {
          await interaction.reply({ 
            content: `❌ Não foi possível enviar DM para o dono do ticket. As DMs podem estar bloqueadas.`, 
            ephemeral: true 
          });
        }
      }

      // Botão Fechar
      if (interaction.customId === config.BUTTONS.CLOSE) {
        // Verificar permissão
        if (!member.roles.cache.has(process.env.STAFF_ROLE_ID)) {
          return interaction.reply({ content: '❌ Apenas membros da staff podem fechar tickets.', ephemeral: true });
        }

        // Pedir confirmação
        const confirmRow = new ActionRowBuilder().addComponents(
          new ButtonBuilder()
            .setCustomId('confirm_close')
            .setLabel('✅ Sim, fechar ticket')
            .setStyle(ButtonStyle.Danger),
          new ButtonBuilder()
            .setCustomId('cancel_close')
            .setLabel('❌ Cancelar')
            .setStyle(ButtonStyle.Secondary)
        );

        await interaction.reply({
          content: '⚠️ **Tem certeza que deseja fechar este ticket?**\n\nO conteúdo será salvo nos logs e o canal será deletado.',
          components: [confirmRow],
          ephemeral: true
        });
      }

      // Confirmação de fechamento
      if (interaction.customId === 'confirm_close' || interaction.customId === 'cancel_close') {
        if (interaction.customId === 'cancel_close') {
          return interaction.update({ content: '❌ Fechamento cancelado.', components: [], ephemeral: true });
        }

        // Salvar logs
        const logChannel = guild.channels.cache.get(process.env.LOG_CHANNEL_ID);
        if (logChannel) {
          const messages = await channel.messages.fetch({ limit: 100 });
          const sortedMessages = messages.sort((a, b) => a.createdTimestamp - b.createdTimestamp);

          let logContent = `📋 **LOG DO TICKET - ${channel.name}**\n\n`;
          logContent += `👤 **Fechado por:** ${member.user.tag}\n`;
          logContent += `⏰ **Data:** ${new Date().toLocaleString('pt-BR')}\n\n`;
          logContent += `📝 **Histórico:**\n\n`;

          sortedMessages.forEach(msg => {
            const time = new Date(msg.createdTimestamp).toLocaleString('pt-BR');
            const author = msg.author.tag;
            const content = msg.content || (msg.attachments.size > 0 ? `[${msg.attachments.size} anexo(s)]` : '[Mensagem sem conteúdo]');
            logContent += `[${time}] ${author}: ${content}\n`;
          });

          const chunks = chunkString(logContent, 1900);
          for (const chunk of chunks) {
            await logChannel.send(`\`\`\`\n${chunk}\n\`\`\``);
          }
        }

        // Limpar a mensagem staff do mapa antes de deletar o canal
        staffReplyMessages.delete(channel.id);

        await interaction.update({ content: '✅ Ticket fechado e logs salvos. O canal será deletado em 5 segundos...', components: [], ephemeral: true });
        
        setTimeout(async () => {
          try {
            await channel.delete();
          } catch (error) {
            console.error('Erro ao deletar canal:', error);
          }
        }, 5000);
      }

      // Botão Adicionar Usuário
      if (interaction.customId === config.BUTTONS.ADD_USER) {
        if (!member.roles.cache.has(process.env.STAFF_ROLE_ID)) {
          return interaction.reply({ content: '❌ Apenas membros da staff podem adicionar usuários.', ephemeral: true });
        }

        await interaction.reply({ 
          content: '👤 **Adicionar Usuário ao Ticket**\n\nPor favor, envie o **ID**, **@menção** ou **nome do usuário** que deseja adicionar.\n\n⚠️ *Tempo limite: 30 segundos*', 
          ephemeral: true 
        });

        const filter = m => m.author.id === interaction.user.id;
        const collector = channel.createMessageCollector({ filter, time: 30000, max: 1 });

        collector.on('collect', async message => {
          const content = message.content;
          let userId = content.replace(/[^0-9]/g, '');

          // Se não encontrou ID na menção, tentar buscar por nome
          if (!userId) {
            const memberByName = guild.members.cache.find(m => 
              m.user.username.toLowerCase().includes(content.toLowerCase()) ||
              m.user.tag.toLowerCase().includes(content.toLowerCase())
            );
            userId = memberByName?.id;
          }

          if (!userId) {
            return message.reply('❌ Usuário não encontrado. Certifique-se de usar ID, @menção ou nome exato.');
          }

          try {
            const memberToAdd = await guild.members.fetch(userId);
            await channel.permissionOverwrites.create(memberToAdd, {
              ViewChannel: true,
              SendMessages: true,
              ReadMessageHistory: true
            });

            await message.reply(`✅ ${memberToAdd.user.tag} foi adicionado ao ticket!`);
            await message.delete().catch(() => {});
          } catch (error) {
            await message.reply('❌ Erro ao adicionar usuário. Verifique se o ID/nome está correto.');
          }
        });
      }

      // Botão Remover Usuário
      if (interaction.customId === config.BUTTONS.REMOVE_USER) {
        if (!member.roles.cache.has(process.env.STAFF_ROLE_ID)) {
          return interaction.reply({ content: '❌ Apenas membros da staff podem remover usuários.', ephemeral: true });
        }

        await interaction.reply({ 
          content: '👤 **Remover Usuário do Ticket**\n\nPor favor, envie o **ID**, **@menção** ou **nome do usuário** que deseja remover.\n\n⚠️ *Tempo limite: 30 segundos*', 
          ephemeral: true 
        });

        const filter = m => m.author.id === interaction.user.id;
        const collector = channel.createMessageCollector({ filter, time: 30000, max: 1 });

        collector.on('collect', async message => {
          const content = message.content;
          let userId = content.replace(/[^0-9]/g, '');

          if (!userId) {
            const memberByName = guild.members.cache.find(m => 
              m.user.username.toLowerCase().includes(content.toLowerCase()) ||
              m.user.tag.toLowerCase().includes(content.toLowerCase())
            );
            userId = memberByName?.id;
          }

          if (!userId) {
            return message.reply('❌ Usuário não encontrado.');
          }

          try {
            const memberToRemove = await guild.members.fetch(userId);
            await channel.permissionOverwrites.delete(memberToRemove);
            await message.reply(`✅ ${memberToRemove.user.tag} foi removido do ticket!`);
            await message.delete().catch(() => {});
          } catch (error) {
            await message.reply('❌ Erro ao remover usuário.');
          }
        });
      }
    }
  } catch (error) {
    console.error('❌ Erro no interactionCreate:', error);
    
    if (interaction.isRepliable()) {
      await interaction.reply({ 
        content: '❌ Ocorreu um erro ao processar sua solicitação.', 
        ephemeral: true 
      }).catch(() => {});
    }
  }
});

// Evento para garantir que a mensagem staff fique sempre no final
client.on('messageCreate', async message => {
  // Ignorar mensagens do bot, DMs e mensagens fora de tickets
  if (message.author.bot) return;
  if (!message.guild) return;
  if (!message.channel.parentId) return;
  if (message.channel.parentId !== process.env.CATEGORY_ID) return;

  // Verificar se existe uma mensagem staff neste canal
  const staffMessageId = staffReplyMessages.get(message.channel.id);
  if (!staffMessageId) return;

  // Se a mensagem não for a mensagem staff, mover ela para o final
  if (message.id !== staffMessageId) {
    await sendOrUpdateStaffReplyMessage(message.channel);
  }
});

function chunkString(str, length) {
  const chunks = [];
  for (let i = 0; i < str.length; i += length) {
    chunks.push(str.substring(i, i + length));
  }
  return chunks;
}

client.login(process.env.DISCORD_TOKEN);