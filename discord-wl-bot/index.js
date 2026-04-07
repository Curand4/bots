require('dotenv').config();
const {
  Client,
  GatewayIntentBits,
  Partials,
  Collection,
  ChannelType,
  PermissionsBitField,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  EmbedBuilder,
  ModalBuilder,
  TextInputBuilder,
  TextInputStyle,
  StringSelectMenuBuilder
} = require('discord.js');
const { REST, Routes } = require('discord.js');

const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMessages,
    GatewayIntentBits.GuildMembers,
    GatewayIntentBits.MessageContent
  ],
  partials: [Partials.Channel]
});

// Coleção de comandos
client.commands = new Collection();

// Comandos slash
const commands = [
  {
    name: 'reenviar-wl',
    description: 'Reenvia o botão de whitelist na sala atual',
    default_member_permissions: '0'
  },
  {
    name: 'setup-wl',
    description: 'Configura o sistema de whitelist no canal atual',
    default_member_permissions: '0'
  },
  {
    name: 'destravar-wl',
    description: 'Destrava uma whitelist que travou no meio do processo',
    options: [
      {
        name: 'usuario',
        description: 'Usuário para destravar (ID ou @menção)',
        type: 6, // USER
        required: false
      }
    ],
    default_member_permissions: '0'
  },
  {
    name: 'wl-ativas',
    description: 'Lista todas as whitelists ativas no momento',
    default_member_permissions: '0'
  },
  {
    name: 'limpar-wl',
    description: 'Limpa mensagens do bot no canal atual',
    options: [
      {
        name: 'quantidade',
        description: 'Número de mensagens para limpar (padrão: 20)',
        type: 4, // INTEGER
        required: false,
        min_value: 1,
        max_value: 100
      }
    ],
    default_member_permissions: '0'
  },
  {
    name: 'aprovar-manual',
    description: 'Aprova manualmente um usuário sem ele fazer a whitelist',
    options: [
      {
        name: 'usuario',
        description: 'Usuário para aprovar (ID ou @menção)',
        type: 6, // USER
        required: true
      },
      {
        name: 'motivo',
        description: 'Motivo da aprovação manual',
        type: 3, // STRING
        required: true,
        max_length: 1000
      }
    ],
    // default_member_permissions: '0'
  }
];

// Registrar comandos
for (const command of commands) {
  client.commands.set(command.name, command);
}

const questions = require('./config/questions');

// Função para limitar texto
function truncateText(text, maxLength = 4000) {
  if (text.length <= maxLength) return text;
  return text.substring(0, maxLength - 3) + '...';
}

// NOVA FUNÇÃO: Envia aplicação em múltiplas mensagens se necessário
async function sendApplicationToStaff(memberUsername, respostas, staffChannel, memberId) {
  try {
    // Dividir respostas em partes menores
    const maxEmbedLength = 4096;
    
    // Criar texto básico das respostas
    let respostaText = respostas.map(r => {
      const question = r.question.length > 200 ? r.question.substring(0, 197) + '...' : r.question;
      const answer = r.answer.length > 1000 ? r.answer.substring(0, 997) + '...' : r.answer;
      return `**${question}**\n${answer}`;
    }).join('\n\n');
    
    // Se o texto for muito longo, dividir em múltiplas mensagens
    if (respostaText.length > maxEmbedLength) {
      const chunks = [];
      let currentChunk = '';
      const lines = respostaText.split('\n\n');
      
      for (const line of lines) {
        if ((currentChunk + line + '\n\n').length > maxEmbedLength) {
          chunks.push(currentChunk);
          currentChunk = line + '\n\n';
        } else {
          currentChunk += line + '\n\n';
        }
      }
      
      if (currentChunk) {
        chunks.push(currentChunk);
      }
      
      // Enviar cada parte como uma mensagem separada
      for (let i = 0; i < chunks.length; i++) {
        const embed = new EmbedBuilder()
          .setColor('Blue')
          .setTimestamp();
        
        if (i === 0) {
          embed.setTitle(`📥 Nova aplicação de ${memberUsername}`);
          embed.setDescription(chunks[i].trim());
        } else {
          embed.setTitle(`📥 Aplicação de ${memberUsername} (Parte ${i + 1})`);
          embed.setDescription(chunks[i].trim());
        }
        
        // Apenas a última mensagem terá os botões
        if (i === chunks.length - 1) {
          const row = new ActionRowBuilder().addComponents(
            new ButtonBuilder()
              .setCustomId(`approve_${memberId}`)
              .setLabel('✅ Aprovar')
              .setStyle(ButtonStyle.Success),
            new ButtonBuilder()
              .setCustomId(`reject_${memberId}`)
              .setLabel('❌ Reprovar')
              .setStyle(ButtonStyle.Danger)
          );
          
          await staffChannel.send({ embeds: [embed], components: [row] });
        } else {
          await staffChannel.send({ embeds: [embed] });
        }
      }
    } else {
      // Se couber em uma mensagem só
      const embed = new EmbedBuilder()
        .setTitle(`📥 Nova aplicação de ${memberUsername}`)
        .setDescription(respostaText)
        .setColor('Blue')
        .setTimestamp();
      
      const row = new ActionRowBuilder().addComponents(
        new ButtonBuilder()
          .setCustomId(`approve_${memberId}`)
          .setLabel('✅ Aprovar')
          .setStyle(ButtonStyle.Success),
        new ButtonBuilder()
          .setCustomId(`reject_${memberId}`)
          .setLabel('❌ Reprovar')
          .setStyle(ButtonStyle.Danger)
      );
      
      await staffChannel.send({ embeds: [embed], components: [row] });
    }
    
    return true;
  } catch (error) {
    console.error('Erro ao enviar aplicação para staff:', error);
    return false;
  }
}

// Função antiga mantida para compatibilidade (pode ser removida se não for usada)
function createApplicationEmbeds(memberUsername, respostas) {
  const embeds = [];
  
  // Converter respostas em texto, limitando cada resposta
  const respostaText = respostas.map(r => {
    const question = r.question.length > 200 ? r.question.substring(0, 197) + '...' : r.question;
    const answer = r.answer.length > 1000 ? r.answer.substring(0, 997) + '...' : r.answer;
    return `**${question}**\n${answer}`;
  }).join('\n\n');
  
  // Se for muito longo, dividir em múltiplos embeds
  if (respostaText.length > 4096) {
    const chunks = [];
    let currentChunk = '';
    
    // Dividir por perguntas para manter a estrutura
    const perguntaBlocks = respostaText.split('\n\n');
    
    for (const block of perguntaBlocks) {
      if ((currentChunk + block + '\n\n').length > 4096) {
        chunks.push(currentChunk);
        currentChunk = block + '\n\n';
      } else {
        currentChunk += block + '\n\n';
      }
    }
    
    if (currentChunk) {
      chunks.push(currentChunk);
    }
    
    // Criar embeds para cada chunk
    chunks.forEach((chunk, index) => {
      const embed = new EmbedBuilder()
        .setColor('Blue')
        .setTimestamp();
      
      if (index === 0) {
        embed.setTitle(`📥 Nova aplicação de ${memberUsername}`);
      } else {
        embed.setTitle(`📥 Aplicação de ${memberUsername} (Parte ${index + 1})`);
      }
      
      embed.setDescription(chunk.trim());
      embeds.push(embed);
    });
  } else {
    // Se couber em um só embed
    embeds.push(
      new EmbedBuilder()
        .setTitle(`📥 Nova aplicação de ${memberUsername}`)
        .setDescription(respostaText)
        .setColor('Blue')
        .setTimestamp()
    );
  }
  
  return embeds;
}

async function startWhitelistFlow(channel, user) {
  const answers = [];

  for (const [index, q] of questions.entries()) {
    if (q.type === 'text') {
      try {
        await channel.send(`**Pergunta ${index + 1}:** ${q.question}`);
      } catch (error) {
        if (error.code === 10003) {
          console.log('Canal deletado antes de enviar a pergunta. Abortando whitelist.');
          return null;
        }
        throw error;
      }

      const collected = await channel.awaitMessages({
        filter: m => m.author.id === user.id,
        max: 1,
        time: 10 * 60_000,
        errors: ['time']
      }).catch(() => null);

      if (!collected?.first()) {
        try {
          await channel.send('⏰ Tempo esgotado. Tente novamente mais tarde.');
        } catch (error) {
          if (error.code === 10003) {
            console.log('Canal deletado ao tentar enviar tempo esgotado.');
          } else {
            throw error;
          }
        }
        // Deletar canal se tempo esgotado
        setTimeout(() => {
          channel.delete().catch(console.error);
        }, 5000);

        return null;
      }

      // Limitar resposta para evitar problemas
      const answer = collected.first().content;
      const limitedAnswer = answer.length > 1000 ? answer.substring(0, 997) + '...' : answer;
      answers.push({ question: q.question, answer: limitedAnswer });
    }

    if (q.type === 'select') {
      const select = new StringSelectMenuBuilder()
        .setCustomId(`select_${index}`)
        .setPlaceholder('Selecione uma opção...')
        .addOptions(
          q.options.map(opt => ({
            label: opt,
            value: opt
          }))
        );

      const row = new ActionRowBuilder().addComponents(select);

      try {
        await channel.send({
          content: `**Pergunta ${index + 1}:** ${q.question}`,
          components: [row]
        });
      } catch (error) {
        if (error.code === 10003) {
          console.log('Canal deletado antes de enviar a pergunta select. Abortando whitelist.');
          return null;
        }
        throw error;
      }

      const selectInteraction = await channel.awaitMessageComponent({
        filter: i => i.user.id === user.id,
        time: 10 * 60_000
      }).catch(() => null);

      if (!selectInteraction) {
        try {
          await channel.send('⏰ Tempo esgotado. Tente novamente mais tarde.');
        } catch (error) {
          if (error.code === 10003) {
            console.log('Canal deletado ao tentar enviar tempo esgotado.');
          } else {
            throw error;
          }
        }
        setTimeout(() => {
          channel.delete().catch(console.error);
        }, 5000);
        return null;
      }

      await selectInteraction.deferUpdate();
      answers.push({ question: q.question, answer: selectInteraction.values[0] });
    }
  }

  try {
    await channel.send('✅ Obrigado! Suas respostas foram enviadas para análise.');
  } catch (error) {
    if (error.code === 10003) {
      console.log('Canal deletado antes de enviar mensagem final de agradecimento.');
    } else {
      throw error;
    }
  }

  return answers;
}

client.once('ready', async () => {
  console.log(`✅ Bot conectado como ${client.user.tag}`);

  // Registrar comandos slash
  try {
    const rest = new REST({ version: '10' }).setToken(process.env.DISCORD_TOKEN);
    
    console.log('🔄 Registrando comandos slash...');
    
    await rest.put(
      Routes.applicationGuildCommands(client.user.id, process.env.GUILD_ID),
      { body: commands }
    );
    
    console.log('✅ Comandos slash registrados com sucesso!');
  } catch (error) {
    console.error('❌ Erro ao registrar comandos:', error);
  }

  const guild = await client.guilds.fetch(process.env.GUILD_ID);
  const wlChannel = guild.channels.cache.get(process.env.WHITELIST_CHANNEL_ID);

  if (!wlChannel) {
    console.error('❌ Canal de whitelist não encontrado.');
    return;
  }

  // Apagar mensagens antigas e enviar nova
  try {
    const messages = await wlChannel.messages.fetch({ limit: 10 });
    const botMessages = messages.filter(msg => msg.author.id === client.user.id);
    
    for (const msg of botMessages.values()) {
      await msg.delete().catch(() => {});
    }

    const row = new ActionRowBuilder().addComponents(
      new ButtonBuilder()
        .setCustomId('start_whitelist')
        .setLabel('📝 Iniciar Whitelist')
        .setStyle(ButtonStyle.Primary)
    );

    await wlChannel.send({
      content: '**Clique no botão abaixo para iniciar sua whitelist:**',
      components: [row]
    });
    
    console.log('✅ Botão de whitelist configurado no canal principal.');
  } catch (error) {
    console.error('❌ Erro ao configurar canal de whitelist:', error);
  }
});

client.on('interactionCreate', async interaction => {
  // Comandos slash
  if (interaction.isChatInputCommand()) {

    if (!interaction.member.roles.cache.has(process.env.STAFF_ROLE_ID)) {
      return interaction.reply({ 
        content: '❌ Você não tem permissão para usar este comando.', 
        ephemeral: true 
      });
    }
    const command = client.commands.get(interaction.commandName);
    
    if (!command) return;

    try {
      // Verificar se é staff
      // if (!interaction.member.roles.cache.has(process.env.STAFF_ROLE_ID)) {
      //   return interaction.reply({ 
      //     content: '❌ Você não tem permissão para usar este comando.', 
      //     ephemeral: true 
      //   });
      // }

      // Comando: reenviar-wl
      if (interaction.commandName === 'reenviar-wl') {
        await interaction.deferReply({ ephemeral: true });
        
        const channel = interaction.channel;
        
        // Verificar se é um canal de whitelist
        if (!channel.name.startsWith('wl-')) {
          return interaction.editReply({
            content: '❌ Este comando só pode ser usado em canais de whitelist.'
          });
        }

        // Buscar usuário pelo nome do canal
        const username = channel.name.replace('wl-', '');
        
        // Apagar mensagens antigas do bot
        const messages = await channel.messages.fetch({ limit: 20 });
        const botMessages = messages.filter(msg => msg.author.id === client.user.id);
        
        if (botMessages.size > 0) {
          try {
            await channel.bulkDelete(botMessages);
          } catch {
            // Se não puder deletar em massa, tentar uma por uma
            for (const msg of botMessages.values()) {
              await msg.delete().catch(() => {});
            }
          }
        }

        // Enviar nova mensagem com o botão
        const row = new ActionRowBuilder().addComponents(
          new ButtonBuilder()
            .setCustomId('start_whitelist')
            .setLabel('📝 Iniciar Whitelist')
            .setStyle(ButtonStyle.Primary)
        );

        await channel.send({
          content: `Olá <@!${channel.topic?.split(':')[1] || username}>, o botão foi reenviado!\n\n**Clique abaixo para iniciar sua whitelist:**`,
          components: [row]
        });

        await interaction.editReply({
          content: '✅ Botão de whitelist reenviado com sucesso!'
        });
      }
      // Comando: aprovar-manual
      else if (interaction.commandName === 'aprovar-manual') {
        await interaction.deferReply({ ephemeral: true });
        
        const guild = interaction.guild;
        const usuario = interaction.options.getUser('usuario');
        const motivo = interaction.options.getString('motivo');
        
        if (!usuario) {
          return interaction.editReply('❌ Usuário não encontrado.');
        }
        
        const member = await guild.members.fetch(usuario.id).catch(() => null);
        
        if (!member) {
          return interaction.editReply('❌ Membro não encontrado no servidor.');
        }
        
        // Verificar se já tem o cargo aprovado
        if (member.roles.cache.has(process.env.APPROVED_ROLE_ID)) {
          return interaction.editReply(`✅ ${member.user.username} já está aprovado.`);
        }
        
        try {
          // Adicionar cargo aprovado e remover cargo pendente (se tiver)
          await member.roles.add(process.env.APPROVED_ROLE_ID);
          
          if (process.env.REMOVE_ROLE_ID) {
            await member.roles.remove(process.env.REMOVE_ROLE_ID).catch(() => {});
          }
          
          // Enviar DM para o membro aprovado
          try {
            await member.send(`🎉 **Você foi aprovado manualmente na whitelist!**\n\n**Motivo:** ${motivo}\n\nBem-vindo ao servidor!`);
          } catch {
            console.log(`Não foi possível enviar DM para ${member.user.tag}`);
          }
          
          // Envia log para o canal de resultados
          // const logChannel = guild.channels.cache.get(process.env.RESULTS_LOG_CHANNEL_ID);
          // if (logChannel && logChannel.isTextBased()) {
          //   const logEmbed = new EmbedBuilder()
          //     .setTitle('✅ Aprovação Manual')
          //     .setColor('Green')
          //     .addFields(
          //       { name: 'Usuário', value: `<@${member.id}> (${member.user.username})`, inline: true },
          //       { name: 'Status', value: '✅ Aprovado', inline: true },
          //       // { name: 'Responsável', value: `<@${interaction.user.id}>`, inline: true },
          //       { name: 'Motivo', value: motivo.length > 1024 ? motivo.substring(0, 1021) + '...' : motivo }
          //     )
          //     .setTimestamp();
            
          //   await logChannel.send({ embeds: [logEmbed] });
          // }
          
          // Criar embed para o canal de staff (opcional)
          const staffChannel = guild.channels.cache.get(process.env.STAFF_CHANNEL_ID);
          if (staffChannel && staffChannel.isTextBased()) {
            const staffEmbed = new EmbedBuilder()
              .setTitle('📝 Aprovação Manual Realizada')
              .setColor('Green')
              .addFields(
                { name: 'Usuário Aprovado', value: `<@${member.id}> (${member.user.username})` },
                { name: 'Staff Responsável', value: `<@${interaction.user.id}>` },
                { name: 'Motivo', value: motivo },
                { name: 'Data/Hora', value: new Date().toLocaleString('pt-BR') }
              )
              .setFooter({ text: 'Aprovação manual realizada' })
              .setTimestamp();
            
            await staffChannel.send({ embeds: [staffEmbed] });
          }
          
          await interaction.editReply(`✅ ${member.user.username} foi aprovado manualmente com sucesso!`);
          
          // Log no console
          console.log(`✅ Aprovação manual: ${member.user.username} aprovado por ${interaction.user.tag}`);
          
        } catch (error) {
          console.error('Erro na aprovação manual:', error);
          await interaction.editReply('❌ Erro ao aprovar o usuário. Verifique as permissões do bot.');
        }
      }

      // Comando: setup-wl
      else if (interaction.commandName === 'setup-wl') {
        await interaction.deferReply({ ephemeral: true });
        
        const channel = interaction.channel;
        
        // Apagar mensagens antigas do bot
        const messages = await channel.messages.fetch({ limit: 20 });
        const botMessages = messages.filter(msg => msg.author.id === client.user.id);
        
        if (botMessages.size > 0) {
          try {
            await channel.bulkDelete(botMessages);
          } catch {
            for (const msg of botMessages.values()) {
              await msg.delete().catch(() => {});
            }
          }
        }

        // Enviar nova mensagem com o botão
        const row = new ActionRowBuilder().addComponents(
          new ButtonBuilder()
            .setCustomId('start_whitelist')
            .setLabel('📝 Iniciar Whitelist')
            .setStyle(ButtonStyle.Primary)
        );

        await channel.send({
          content: '**Clique no botão abaixo para iniciar sua whitelist:**',
          components: [row]
        });

        await interaction.editReply({
          content: '✅ Sistema de whitelist configurado neste canal!'
        });
      }

      // Comando: destravar-wl
      else if (interaction.commandName === 'destravar-wl') {
        await interaction.deferReply({ ephemeral: true });
        
        const guild = interaction.guild;
        const usuarioOption = interaction.options.getUser('usuario');
        const channel = interaction.channel;
        
        // Se especificar usuário, cria novo canal
        if (usuarioOption) {
          const member = await guild.members.fetch(usuarioOption.id).catch(() => null);
          
          if (!member) {
            return interaction.editReply('❌ Usuário não encontrado.');
          }
          
          // Verificar se já tem canal aberto
          const existingChannel = guild.channels.cache.find(
            ch => ch.name === `wl-${member.user.username.toLowerCase()}` && ch.parentId === process.env.WL_CATEGORY_ID
          );
          
          if (existingChannel) {
            return interaction.editReply(`✅ ${member.user.username} já tem um canal ativo: <#${existingChannel.id}>`);
          }
          
          // Criar novo canal
          const wlChannel = await guild.channels.create({
            name: `wl-${member.user.username}`,
            type: ChannelType.GuildText,
            parent: process.env.WL_CATEGORY_ID,
            permissionOverwrites: [
              {
                id: guild.roles.everyone,
                deny: [PermissionsBitField.Flags.ViewChannel]
              },
              {
                id: member.user.id,
                allow: [PermissionsBitField.Flags.ViewChannel, PermissionsBitField.Flags.SendMessages]
              },
              {
                id: process.env.STAFF_ROLE_ID,
                allow: [PermissionsBitField.Flags.ViewChannel, PermissionsBitField.Flags.SendMessages]
              }
            ]
          });
          
          const row = new ActionRowBuilder().addComponents(
            new ButtonBuilder()
              .setCustomId('start_whitelist')
              .setLabel('📝 Iniciar Whitelist')
              .setStyle(ButtonStyle.Primary)
          );
          
          await wlChannel.send({
            content: `Olá ${member}, vamos começar sua whitelist!\n\n**Clique no botão abaixo para iniciar:**`,
            components: [row]
          });
          
          await interaction.editReply(`✅ Novo canal criado para ${member.user.username}: <#${wlChannel.id}>`);
        } else {
          // SEM especificar usuário: ENVIA a WL que não foi enviada no canal atual
          if (!channel.name.startsWith('wl-')) {
            return interaction.editReply('❌ Este comando só pode ser usado em canais de whitelist ou especificando um usuário.');
          }
          
          // Extrair username do nome do canal
          const username = channel.name.replace('wl-', '');
          
          // Encontrar o membro pelo username
          const member = guild.members.cache.find(m => 
            m.user.username.toLowerCase() === username.toLowerCase() ||
            m.displayName.toLowerCase() === username.toLowerCase()
          );
          
          if (!member) {
            return interaction.editReply('❌ Não foi possível encontrar o usuário deste canal.');
          }
          
          // Verificar se já completou a whitelist
          const messages = await channel.messages.fetch({ limit: 50 });
          const hasCompleted = messages.some(msg => msg.content.includes('Obrigado! Suas respostas foram enviadas'));
          
          if (!hasCompleted) {
            return interaction.editReply('❌ Este canal ainda não completou a whitelist. Use `/reenviar-wl` para reiniciar.');
          }
          
          // Buscar TODAS as respostas existentes
          let respostas = [];
          const questionMessages = messages.filter(msg => 
            msg.author.id === client.user.id && 
            msg.content.includes('**Pergunta')
          ).sort((a, b) => a.createdTimestamp - b.createdTimestamp);
          
          // Tentar reconstruir respostas
          for (const qMsg of questionMessages.values()) {
            const match = qMsg.content.match(/\*\*Pergunta \d+:\*\* (.+)/);
            if (match) {
              // Procurar resposta do usuário após esta mensagem
              const userResponses = messages.filter(m => 
                m.author.id === member.user.id &&
                m.createdTimestamp > qMsg.createdTimestamp &&
                !m.content.startsWith('**Pergunta') &&
                (!m.components || m.components.length === 0)
              ).sort((a, b) => a.createdTimestamp - b.createdTimestamp);
              
              if (userResponses.size > 0) {
                const firstResponse = userResponses.first();
                respostas.push({
                  question: match[1],
                  answer: firstResponse.content.length > 1000 ? firstResponse.content.substring(0, 997) + '...' : firstResponse.content
                });
              }
            }
          }
          
          // Verificar se encontrou respostas das perguntas de seleção
          const selectInteractions = messages.filter(msg => 
            msg.components && msg.components.length > 0
          );
          
          if (respostas.length < questions.length && selectInteractions.size > 0) {
            // Buscar interações de seleção
            const interactionMessages = await channel.awaitMessages({
              filter: m => m.author.id === member.user.id && m.content === '', // Mensagens de interação
              max: selectInteractions.size,
              time: 1000
            }).catch(() => new Collection());
            
            // Adicionar respostas de seleção
            selectInteractions.forEach((selectMsg, index) => {
              const question = questions.find(q => 
                selectMsg.content.includes(q.question.substring(0, 50)) // Busca parcial
              );
              
              if (question) {
                respostas.push({
                  question: question.question,
                  answer: question.options[0] || 'Selecionado' // Placeholder
                });
              }
            });
          }
          
          if (respostas.length === 0) {
            return interaction.editReply('❌ Não foi possível encontrar respostas neste canal.');
          }
          
          // Enviar para avaliação
          const staffChannel = guild.channels.cache.get(process.env.STAFF_CHANNEL_ID);
          
          if (!staffChannel) {
            return interaction.editReply('❌ Canal de staff não encontrado.');
          }
          
          // USAR A NOVA FUNÇÃO sendApplicationToStaff
          const success = await sendApplicationToStaff(member.user.username, respostas, staffChannel, member.user.id);
          
          if (!success) {
            return interaction.editReply('❌ Erro ao enviar para avaliação. As respostas podem ser muito longas.');
          }
          
          // Notificar no canal
          await channel.send('✅ Suas respostas foram enviadas para avaliação! Este canal será deletado em 5 segundos.');
          
          setTimeout(() => {
            channel.delete().catch(console.error);
          }, 5000);
          
          await interaction.editReply('✅ Whitelist enviada para avaliação com sucesso!');
          
          // Log no console
          console.log(`📤 WL enviada manualmente: ${member.user.username} (${respostas.length}/${questions.length} respostas)`);
        }
      }

      // Comando: wl-ativas
      else if (interaction.commandName === 'wl-ativas') {
        await interaction.deferReply({ ephemeral: true });
        
        const guild = interaction.guild;
        const wlCategory = guild.channels.cache.get(process.env.WL_CATEGORY_ID);
        
        if (!wlCategory) {
          return interaction.editReply('❌ Categoria de whitelist não encontrada.');
        }
        
        const wlChannels = wlCategory.children.cache.filter(ch => 
          ch.name.startsWith('wl-') && ch.type === ChannelType.GuildText
        );
        
        if (wlChannels.size === 0) {
          return interaction.editReply('❌ Nenhuma whitelist ativa no momento.');
        }
        
        const embed = new EmbedBuilder()
          .setTitle('📋 Whitelists Ativas')
          .setColor('Blue')
          .setTimestamp();
        
        let description = '';
        
        for (const [_, channel] of wlChannels) {
          const username = channel.name.replace('wl-', '');
          const member = guild.members.cache.find(m => 
            m.user.username.toLowerCase() === username.toLowerCase()
          );
          
          const messages = await channel.messages.fetch({ limit: 5 }).catch(() => new Collection());
          const lastMessage = messages.first();
          const lastActivity = lastMessage ? `<t:${Math.floor(lastMessage.createdTimestamp / 1000)}:R>` : 'Nenhuma atividade';
          const hasCompleted = messages.some(m => m.content.includes('Obrigado!'));
          
          description += `• **${username}** - <#${channel.id}>\n`;
          description += `  👤 ${member ? `<@${member.id}>` : 'Não encontrado'}\n`;
          description += `  ⏰ Última atividade: ${lastActivity}\n`;
          description += `  📝 Status: ${hasCompleted ? '✅ Completa (aguardando envio)' : '🔄 Em andamento'}\n\n`;
        }
        
        embed.setDescription(description.length > 4096 ? description.substring(0, 4093) + '...' : description);
        
        await interaction.editReply({ embeds: [embed] });
      }

      // Comando: limpar-wl
      else if (interaction.commandName === 'limpar-wl') {
        await interaction.deferReply({ ephemeral: true });
        
        const channel = interaction.channel;
        const quantidade = interaction.options.getInteger('quantidade') || 20;
        
        if (quantidade > 100) {
          return interaction.editReply('❌ Máximo de 100 mensagens por vez.');
        }
        
        const messages = await channel.messages.fetch({ limit: quantidade });
        const botMessages = messages.filter(msg => msg.author.id === client.user.id);
        
        if (botMessages.size === 0) {
          return interaction.editReply('❌ Nenhuma mensagem do bot para limpar.');
        }
        
        try {
          await channel.bulkDelete(botMessages);
          await interaction.editReply(`✅ ${botMessages.size} mensagens do bot limpas.`);
        } catch (error) {
          await interaction.editReply('❌ Erro ao limpar mensagens. Algumas podem ser muito antigas.');
        }
      }

    } catch (error) {
      console.error('Erro ao executar comando:', error);
      await interaction.reply({ 
        content: '❌ Ocorreu um erro ao executar o comando.', 
        ephemeral: true 
      }).catch(() => {});
    }
  }

  // Botões de whitelist
  if (interaction.isButton()) {
    const [action, userId] = interaction.customId.split('_');

    if (interaction.customId === 'start_whitelist') {
      const guild = interaction.guild;
      const member = interaction.member;

      if (!member.roles.cache.has(process.env.REMOVE_ROLE_ID)) {
        return interaction.reply({ content: '❌ Você não tem permissão para iniciar a whitelist.', ephemeral: true });
      }

      const existingChannel = guild.channels.cache.find(
        ch => ch.name === `wl-${member.user.username.toLowerCase()}`
      );
      if (existingChannel) {
        await interaction.reply({ content: `Você já tem um canal aberto: <#${existingChannel.id}>`, ephemeral: true });
        return;
      }

      const wlChannel = await guild.channels.create({
        name: `wl-${member.user.username}`,
        type: ChannelType.GuildText,
        parent: process.env.WL_CATEGORY_ID,
        permissionOverwrites: [
          {
            id: guild.roles.everyone,
            deny: [PermissionsBitField.Flags.ViewChannel]
          },
          {
            id: member.user.id,
            allow: [PermissionsBitField.Flags.ViewChannel, PermissionsBitField.Flags.SendMessages]
          },
          {
            id: process.env.STAFF_ROLE_ID,
            allow: [PermissionsBitField.Flags.ViewChannel, PermissionsBitField.Flags.SendMessages]
          }
        ]
      });

      await interaction.reply({ content: `✅ Canal criado: <#${wlChannel.id}>`, ephemeral: true });
      await wlChannel.send(`Olá ${member}, bem-vindo à whitelist! Vamos começar sua aplicação.`);

      const respostas = await startWhitelistFlow(wlChannel, member.user);
      if (!respostas) return;

      const staffChannel = guild.channels.cache.get(process.env.STAFF_CHANNEL_ID);
      if (!staffChannel) return;

      // USAR A NOVA FUNÇÃO sendApplicationToStaff
      const success = await sendApplicationToStaff(member.user.username, respostas, staffChannel, member.user.id);
      
      if (!success) {
        await wlChannel.send('❌ Erro ao enviar suas respostas. Entre em contato com a staff.');
        return;
      }

      await wlChannel.delete().catch(console.error);
    }

    // Modal de aprovação/reprovação
    if (action === 'approve' || action === 'reject') {
      const modal = new ModalBuilder()
        .setCustomId(`${action}_modal_${userId}`)
        .setTitle(action === 'approve' ? 'Motivo da Aprovação' : 'Motivo da Reprovação')
        .addComponents(
          new ActionRowBuilder().addComponents(
            new TextInputBuilder()
              .setCustomId('reason_input')
              .setLabel('Escreva o motivo:')
              .setStyle(TextInputStyle.Paragraph)
              .setRequired(true)
              .setMaxLength(1000)
          )
        );

      await interaction.showModal(modal);
    }
  }

  if (interaction.isModalSubmit()) {
    const [action, , targetUserId] = interaction.customId.split('_');
    const reason = interaction.fields.getTextInputValue('reason_input');
    const guild = interaction.guild;
    const member = await guild.members.fetch(targetUserId).catch(() => null);

    if (!member) {
      return interaction.reply({ content: 'Usuário não encontrado.', ephemeral: true });
    }

    // Responder rápido
    await interaction.deferReply({ ephemeral: true });

    // Buscar mensagem original da staff para editar
    const message = interaction.message ?? interaction.channel.messages.cache.find(m => 
      m.components.length > 0 &&
      m.components[0].components.some(b => b.customId?.endsWith(targetUserId))
    );

    if (action === 'approve') {
      await member.roles.add(process.env.APPROVED_ROLE_ID);
      await member.roles.remove(process.env.REMOVE_ROLE_ID);

      if (message) {
        // Limitar motivo se for muito longo
        const limitedReason = reason.length > 1024 ? reason.substring(0, 1021) + '...' : reason;
        
        // Criar novo embed mantendo as informações originais
        const originalEmbeds = message.embeds;
        const updatedEmbeds = [];
        
        // Atualizar apenas o primeiro embed com status
        if (originalEmbeds.length > 0) {
          const firstEmbed = EmbedBuilder.from(originalEmbeds[0])
            .setColor('Green')
            .addFields(
              { name: 'Status', value: `✅ Aprovado por <@${interaction.user.id}>` },
              { name: 'Motivo', value: limitedReason }
            );
          updatedEmbeds.push(firstEmbed);
          
          // Adicionar os outros embeds sem alterações
          for (let i = 1; i < originalEmbeds.length; i++) {
            updatedEmbeds.push(EmbedBuilder.from(originalEmbeds[i]));
          }
        }

        const disabledRow = new ActionRowBuilder().addComponents(
          message.components[0].components.map(btn => ButtonBuilder.from(btn).setDisabled(true))
        );

        await message.edit({ embeds: updatedEmbeds, components: [disabledRow] });
      }

      // Envia DM para o membro aprovado
      try {
        await member.send(`🎉 Parabéns! Você foi aprovado na whitelist.\n\n**Motivo:** ${reason}`);
      } catch {
        console.log(`Não foi possível enviar DM para ${member.user.tag}`);
      }

      // Envia log para o canal de resultados
      const logChannel = guild.channels.cache.get(process.env.RESULTS_LOG_CHANNEL_ID);
      if (logChannel && logChannel.isTextBased()) {
        const logEmbed = new EmbedBuilder()
          .setTitle('✅ Whitelist Aprovada')
          .setColor('Green')
          .addFields(
            { name: 'Usuário', value: `<@${member.id}> (${member.user.username})`, inline: true },
            { name: 'Status', value: '✅ Aprovado', inline: true },
            // { name: 'Responsável', value: `<@${interaction.user.id}>`, inline: true },
            { name: 'Motivo', value: reason.length > 1024 ? reason.substring(0, 1021) + '...' : reason }
          )
          .setTimestamp();

        await logChannel.send({ embeds: [logEmbed] });
      }

      await interaction.editReply(`✅ Você aprovou ${member.user.username} com sucesso.`);
    } else if (action === 'reject') {
      if (message) {
        // Limitar motivo se for muito longo
        const limitedReason = reason.length > 1024 ? reason.substring(0, 1021) + '...' : reason;
        
        // Criar novo embed mantendo as informações originais
        const originalEmbeds = message.embeds;
        const updatedEmbeds = [];
        
        // Atualizar apenas o primeiro embed com status
        if (originalEmbeds.length > 0) {
          const firstEmbed = EmbedBuilder.from(originalEmbeds[0])
            .setColor('Red')
            .addFields(
              { name: 'Status', value: `❌ Reprovado por <@${interaction.user.id}>` },
              { name: 'Motivo', value: limitedReason }
            );
          updatedEmbeds.push(firstEmbed);
          
          // Adicionar os outros embeds sem alterações
          for (let i = 1; i < originalEmbeds.length; i++) {
            updatedEmbeds.push(EmbedBuilder.from(originalEmbeds[i]));
          }
        }

        const disabledRow = new ActionRowBuilder().addComponents(
          message.components[0].components.map(btn => ButtonBuilder.from(btn).setDisabled(true))
        );

        await message.edit({ embeds: updatedEmbeds, components: [disabledRow] });
      }

      // Envia DM para o membro reprovado
      try {
        await member.send(`😔 Você foi reprovado na whitelist.\n\n**Motivo:** ${reason}\n\nVocê pode tentar novamente mais tarde.`);
      } catch {
        console.log(`Não foi possível enviar DM para ${member.user.tag}`);
      }

      // Envia log para o canal de resultados
      const logChannel = guild.channels.cache.get(process.env.RESULTS_LOG_CHANNEL_ID);
      if (logChannel && logChannel.isTextBased()) {
        const logEmbed = new EmbedBuilder()
          .setTitle('❌ Whitelist Reprovada')
          .setColor('Red')
          .addFields(
            { name: 'Usuário', value: `<@${member.id}> (${member.user.username})`, inline: true },
            { name: 'Status', value: '❌ Reprovado', inline: true },
            // { name: 'Responsável', value: `<@${interaction.user.id}>`, inline: true },
            { name: 'Motivo', value: reason.length > 1024 ? reason.substring(0, 1021) + '...' : reason }
          )
          .setTimestamp();

        await logChannel.send({ embeds: [logEmbed] });
      }

      await interaction.editReply(`❌ Você reprovou ${member.user.username}.`);
    }
  }
});

client.login(process.env.DISCORD_TOKEN);